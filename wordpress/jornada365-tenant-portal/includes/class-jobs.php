<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Chunked report execution without keeping tenant data on the server.
 *
 * Large tenants cannot be read inside a single PHP request, so a job keeps its progress between
 * HTTP calls. That progress (parameters, partial rows and the final result) is encrypted with the
 * DATA KEY of the user's session — a key that exists only inside the user's encrypted session
 * cookie — so the server alone cannot read it. The row is bound to that session, deleted as soon
 * as the browser confirms it has the result, and purged after 15 minutes in any case. There is no
 * report cache on the server: results live only in the user's browser tab.
 */
final class Jobs {

	/** Seconds of work per run() call. Keep below PHP max_execution_time and proxy timeouts. */
	public const STEP_BUDGET = 20;
	/** A step marked running is only re-claimed after this long (longer than the longest step: budget + bounded HTTP waits). */
	private const LOCK_SECONDS = 90;
	public const TTL         = 15 * MINUTE_IN_SECONDS;
	/** Reports a person may have in progress at once, in every session (keeps the work bounded). */
	public const MAX_ACTIVE  = 8;
	/** What a read that stopped tells the user; a resumed one that still waits replaces it (see run()). */
	private const PAUSED = 'Coleta pausada. Retome em Meus relatórios a partir do último ponto salvo.';
	private const MAX_REPORT_RETRIES = 30;

	/** Step in progress, so that a fatal error of PHP can be recorded; see crashed(). */
	private static ?array $current = null;
	/** Given back when PHP runs out of memory. Without it there is no room to record the failure. */
	private static string $spare = '';

	public static function registry(): array {
		return [
			'overview'     => Reports\Overview::class,
			'identity'     => Reports\Identity::class,
			'mfa'          => Reports\Mfa::class,
			'devices'      => Reports\Devices::class,
			'device_compliance' => Reports\Device_Compliance::class,
			'devicescore'       => Reports\Device_Score::class,
			'apps'         => Reports\Apps::class,
			'app_devices'  => Reports\App_Devices::class,
			'managed_apps' => Reports\Managed_Apps::class,
			'app_assignments' => Reports\App_Assignments::class,
			'intune_assignments' => Reports\Intune_Assignments::class,
			'app_failures' => Reports\App_Failures::class,
			'ca'           => Reports\Conditional_Access::class,
			'groups'       => Reports\Groups::class,
			'licensing'    => Reports\Licensing::class,
			'guests'       => Reports\Guests::class,
			'domains'      => Reports\Domains::class,
			'authpolicies' => Reports\Auth_Policies::class,
			'privileged'   => Reports\Privileged::class,
			'risk'         => Reports\Risk::class,
			'appsec'       => Reports\App_Security::class,
			'securescore'  => Reports\Secure_Score::class,
			'identityscore' => Reports\Identity_Score::class,
			'usage'        => Reports\Usage::class,
			'mailboxes'    => Reports\Mailboxes::class,
			'storage'      => Reports\Storage::class,
			'posture'      => Reports\Posture::class,
			'defender'     => Reports\Defender::class,
			'aigov'        => Reports\AI_Governance::class,
			'copilot'      => Reports\Copilot::class,
			'changes'      => Reports\Directory_Changes::class,
			'health'       => Reports\Service_Health::class,
		];
	}

	/** Jobs that change something in the tenant: started only by the role-gated /actions endpoints. */
	public static function action_registry(): array {
		return [
			'act_sync'    => Actions\Device_Sync::class,
			'act_archive' => Actions\Mailbox_Archive::class,
		];
	}

	public static function action_class( string $type ): ?string {
		if ( ! in_array( $type, Settings::active_reports(), true ) ) {
			return null;
		}
		$class = self::action_registry()[ $type ] ?? null;
		return $class && class_exists( $class ) ? $class : null;
	}

	public static function report_class( string $type ): ?string {
		// Only allow reports whose module is enabled (defense in depth beyond the UI).
		if ( ! in_array( $type, Settings::active_reports(), true ) ) {
			return null;
		}
		$class = self::registry()[ $type ] ?? null;
		return $class && class_exists( $class ) ? $class : null;
	}

	private static function seal( array $data, string $key ): string {
		return Crypto::seal( Report_Cache::encode( $data ), $key );
	}

	private static function open( ?string $blob, string $key ): ?array {
		$raw = Crypto::open( (string) $blob, $key );
		return null === $raw ? null : Report_Cache::decode( $raw );
	}

	/**
	 * @param array $session Session::current() view (tenant_id, owner, data_key, …)
	 */
	public static function start( array $session, string $type, array $params, bool $action = false, string $request_id = '' ): array {
		$class = $action ? self::action_class( $type ) : self::report_class( $type );
		if ( ! $class ) {
			throw new \InvalidArgumentException( $action ? 'Ação indisponível.' : 'Relatório desconhecido.' );
		}
		self::purge_old();
		global $wpdb;
		$table  = Installer::table( 'jobs' );
		/** @var Reports\Report_Base $report */
		$report = new $class( $session['tenant_id'] );
		$identity = $action ? null : Report_Identity::for_session( $session, $type );
		if ( ! $action && ! $identity && in_array( $type, Report_Identity::exclusive( $session['tenant_id'] ), true ) ) {
			throw new Graph_Exception( 'Seu perfil não tem acesso à leitura por aplicativo deste relatório.', 403, 'report_reader' );
		}
		$params = $report->normalize_params( $params );

		// Actions too: the same request arriving twice gets the job it already has ('repeated'), so the
		// devices or mailboxes receive each command once.
		$deduplicate = '' !== $request_id;
		if ( $deduplicate ) {
			if ( ! wp_is_uuid( $request_id, 4 ) ) {
				throw new \InvalidArgumentException( 'Identificador de solicitação inválido.' );
			}
			// A lost start response can be retried with the same UUID. Bind its job ID to
			// the session and normalized query so another user or report cannot claim it.
			$hash   = hash_hmac( 'sha256', wp_json_encode( [ strtolower( $request_id ), $type, $params ] ), $session['data_key'] );
			$job_id = sprintf( '%s-%s-8%s-8%s-%s', substr( $hash, 0, 8 ), substr( $hash, 8, 4 ), substr( $hash, 12, 3 ), substr( $hash, 15, 3 ), substr( $hash, 18, 12 ) );
			$row    = self::get( $job_id, $session, false );
			if ( $row ) {
				return [ 'job' => self::public_view( $row, $session ), 'repeated' => true ];
			}
		} else {
			$job_id = wp_generate_uuid4();
		}
		// A job nobody asked about for this long was left behind (a closed tab, a screen that was left):
		// it takes no place while it waits to be purged. The sessions of one person count together.
		$person = self::person( $session );
		$active = (int) $wpdb->get_var( $wpdb->prepare(
			"SELECT COUNT(*) FROM {$table} WHERE tenant_id = %s AND (user_oid = %s OR params = %s) AND status IN ('pending','running','paused') AND updated_at >= %s",
			strtolower( $session['tenant_id'] ), $session['owner'], $person, gmdate( 'Y-m-d H:i:s', time() - 2 * self::LOCK_SECONDS )
		) );
		if ( $active >= self::MAX_ACTIVE ) {
			// The oldest job may be processing a request or waiting for Graph's Retry-After.
			// Keep its progress and let the new report retry when there is capacity.
			throw new Graph_Exception( 'Há várias consultas em andamento. Aguarde a conclusão e tente novamente.', 429, 'job_capacity' );
		}
		$now = gmdate( 'Y-m-d H:i:s' );
		$initial = $report->initial_state( $params );
		if ( 'identityscore' === $type && ! $action ) {
			$initial['_historyGeneration'] = Identity_History::generation( $session['tenant_id'] );
		}
		$row = [
			'job_id'     => $job_id,
			'tenant_id'  => strtolower( $session['tenant_id'] ),
			'user_oid'   => $session['owner'],
			'job_type'   => $type,
			'params'     => $person, // the parameters of the job are sealed in its state
			'state'      => self::seal( [ 'params' => $params, 'state' => $initial, 'binding' => $identity?->binding() ], $session['data_key'] ),
			'status'     => 'pending',
			'progress'   => 0,
			'total'      => 0,
			'message'    => 'Iniciando…',
			'cache_key'  => null,
			'created_at' => $now,
			'updated_at' => $now,
		];
		$previous = $deduplicate ? $wpdb->suppress_errors( true ) : null;
		try {
			$created = $wpdb->insert( $table, $row );
		} finally {
			if ( $deduplicate ) {
				$wpdb->suppress_errors( $previous );
			}
		}
		if ( false === $created ) {
			// A simultaneous retry can win the primary-key insert between SELECT and INSERT.
			$row = $deduplicate ? self::get( $job_id, $session, false ) : null;
			if ( $row ) {
				return [ 'job' => self::public_view( $row, $session ), 'repeated' => true ];
			}
			throw new \RuntimeException( 'Não foi possível iniciar o relatório. Verifique o banco de dados do WordPress.' );
		}
		if ( ! $action ) {
			// The route of an action logs its start, with the service, the operation and how many targets.
			Audit::log( 'report_start', $session['tenant_id'], $session['upn'], [ 'report' => $type ] );
		}
		Telemetry::emit( 'job_start', [ 'report' => $type, 'run' => Telemetry::run( $job_id ) ] );
		return [ 'job' => self::public_view( $row, $session ) ];
	}

	/**
	 * The person behind a session, as a keyed pseudonym that says nothing outside this table. A job
	 * belongs to one session (user_oid holds the code of the session); this is what lets the cap count
	 * the other sessions of the same person.
	 */
	private static function person( array $session ): string {
		return substr( hash_hmac( 'sha256', strtolower( $session['tenant_id'] . '|' . $session['user_oid'] ), Crypto::subkey( 'job-person' ) ), 0, 36 );
	}

	/** What a read that waits tells the user, by the reason of the wait. */
	private static function waiting( string $reason ): string {
		return 'network' === $reason ? 'A conexão falhou. Tentando novamente…' : ( 'budget' === $reason ? 'Retomando a coleta…' : 'O Microsoft Graph pediu uma pausa. Continuando…' );
	}

	/** A job is only visible to the session that created it. */
	public static function get( string $job_id, array $session, bool $with_state = true ): ?array {
		global $wpdb;
		$table = Installer::table( 'jobs' );
		// A status response only needs the encrypted payload for its small terminal error details.
		$fields = $with_state ? '*' : "job_id, job_type, status, progress, total, message, updated_at, CASE WHEN status = 'error' THEN state END AS state";
		$row   = $wpdb->get_row(
			$wpdb->prepare( "SELECT {$fields} FROM {$table} WHERE job_id = %s AND tenant_id = %s AND user_oid = %s", $job_id, strtolower( $session['tenant_id'] ), $session['owner'] ),
			ARRAY_A
		);
		return $row ?: null;
	}

	public static function public_view( array $row, ?array $session = null ): array {
		$view = [
			'job_id'   => $row['job_id'],
			'type'     => $row['job_type'],
			'status'   => $row['status'],
			'progress' => (int) $row['progress'],
			'total'    => (int) $row['total'],
			'message'  => $row['message'],
		];
		if ( 'error' === $row['status'] && ! empty( $row['state'] ) && ! empty( $session['data_key'] ) ) {
			$data            = self::open( $row['state'], $session['data_key'] );
			$view['message'] = $data['message'] ?? $view['message'];
			if ( isset( $data['failure'] ) && is_array( $data['failure'] ) ) {
				$view['failure'] = $data['failure'];
			}
		} elseif ( 'error' === $row['status'] ) {
			$view['failure'] = [ 'kind' => 'explained' ]; // written by interrupted()
		}
		return $view;
	}

	/**
	 * How many rows a finished report has, for the audit log and for who measures the portal: what the
	 * report says, or the length of the list it shows. Null when it neither says nor lists.
	 */
	public static function row_count( array $payload ): ?int {
		$said = $payload['_meta']['rows'] ?? null;
		if ( is_numeric( $said ) ) {
			return (int) $said;
		}
		$rows = $payload['rows'] ?? null;
		return is_array( $rows ) && array_is_list( $rows ) ? count( $rows ) : null;
	}

	/** The portal's own errors carry a text meant for the user; other classes carry PHP internals. */
	public static function explains( \Throwable $e ): bool {
		return in_array( get_class( $e ), [ \RuntimeException::class, \InvalidArgumentException::class ], true );
	}

	/** List metadata only. The encrypted report can be much larger than the list itself. */
	public static function reports_for_session( array $session ): array {
		global $wpdb;
		$table = Installer::table( 'jobs' );
		$types = array_values( array_intersect( array_keys( self::registry() ), Settings::active_reports() ) );
		if ( ! $types ) {
			return [];
		}
		$placeholders = implode( ', ', array_fill( 0, count( $types ), '%s' ) );
		$cutoff = gmdate( 'Y-m-d H:i:s', time() - self::TTL );
		$rows = $wpdb->get_results( $wpdb->prepare(
			"SELECT job_id, job_type, status, progress, total, message, updated_at, CASE WHEN status = 'error' THEN state END AS state FROM {$table}
			 WHERE tenant_id = %s AND user_oid = %s AND updated_at >= %s AND job_type IN ({$placeholders})
			 ORDER BY CASE WHEN status IN ('pending','running','paused') THEN 0 ELSE 1 END, updated_at DESC, job_id DESC LIMIT 50",
			array_merge( [ strtolower( $session['tenant_id'] ), $session['owner'], $cutoff ], $types )
		), ARRAY_A );
		if ( $wpdb->last_error ) {
			throw new \RuntimeException( 'Não foi possível consultar os relatórios da sessão.' );
		}
		return array_map( static function ( array $row ) use ( $session ): array {
			return self::public_view( $row, $session ) + [ 'updatedAt' => str_replace( ' ', 'T', $row['updated_at'] ) . 'Z' ];
		}, $rows );
	}

	/**
	 * Removes a report of this session, or an action that already ended. A running worker can only
	 * UPDATE the row; it cannot recreate it.
	 */
	public static function discard_report( string $job_id, array $session ): bool {
		global $wpdb;
		$table = Installer::table( 'jobs' );
		$types = array_keys( self::registry() );
		$placeholders = implode( ', ', array_fill( 0, count( $types ), '%s' ) );
		$before = self::get( $job_id, $session, false );
		$count = $wpdb->query( $wpdb->prepare(
			"DELETE FROM {$table} WHERE job_id = %s AND tenant_id = %s AND user_oid = %s AND (job_type IN ({$placeholders}) OR status IN ('done','error'))",
			array_merge( [ $job_id, strtolower( $session['tenant_id'] ), $session['owner'] ], $types )
		) );
		if ( false === $count ) {
			throw new \RuntimeException( 'Não foi possível descartar o relatório.' );
		}
		// The browser also calls this to confirm that a finished report arrived: that is a delivery.
		// What the log names is a query thrown away before it ended.
		if ( 1 === $count && $before && in_array( $before['status'], [ 'pending', 'running', 'paused' ], true ) ) {
			Audit::log( 'report_discard', $session['tenant_id'], $session['upn'], [ 'report' => $before['job_type'] ] );
		}
		return 1 === $count;
	}

	/**
	 * Executes one time-boxed step.
	 */
	public static function run( string $job_id, array $session, bool $reports_only = false, bool $resume = false ): array {
		global $wpdb;
		$table = Installer::table( 'jobs' );
		// The activity UI can resume reads only. Check this inside the lease claim,
		// before an action could run, even if the client submits a different id.
		$read_guard = '';
		if ( $reports_only ) {
			$types = array_values( array_intersect( array_keys( self::registry() ), Settings::active_reports() ) );
			if ( ! $types ) {
				throw new \InvalidArgumentException( 'Relatório indisponível nesta sessão.' );
			}
			$placeholders = implode( ', ', array_fill( 0, count( $types ), '%s' ) );
			$read_guard = " AND job_type IN ({$placeholders}) AND updated_at >= %s";
		}
		// Load the state after acquiring the lease. Loading it before the UPDATE could replay
		// old progress if another request completed a step between the SELECT and the claim.
		// A step whose worker disappeared runs once more (cache_key marks it, and must be set
		// before status). If that one disappears too, the third would have the same end.
		$claimable = $reports_only && $resume ? "status IN ('pending','paused')" : "status = 'pending'";
		$stale   = gmdate( 'Y-m-d H:i:s', time() - self::LOCK_SECONDS ); // one value: the check below must agree with the claim
		$actions = array_keys( self::action_registry() ); // an action is never sent twice
		$never   = implode( ', ', array_fill( 0, count( $actions ), '%s' ) );
		$claimed = $wpdb->query(
			$wpdb->prepare(
				"UPDATE {$table} SET cache_key = CASE WHEN status = 'running' THEN 'retry' END, status = 'running', updated_at = %s WHERE job_id = %s AND tenant_id = %s AND user_oid = %s AND ({$claimable} OR (status = 'running' AND cache_key IS NULL AND job_type NOT IN ({$never}) AND updated_at < %s)){$read_guard}",
				array_merge( [
					gmdate( 'Y-m-d H:i:s' ), $job_id, strtolower( $session['tenant_id'] ), $session['owner'],
				], $actions, [
					$stale,
				], $reports_only ? array_merge( $types, [ gmdate( 'Y-m-d H:i:s', time() - self::TTL ) ] ) : [] )
			)
		);
		if ( false === $claimed ) {
			throw new \RuntimeException( 'Não foi possível processar o relatório. Verifique o banco de dados do WordPress.' );
		}
		$row = self::get( $job_id, $session, (bool) $claimed );
		if ( ! $row ) {
			throw new \InvalidArgumentException( 'Relatório não encontrado (expirado ou de outra sessão). Gere novamente.' );
		}
		if ( $reports_only && ( ! in_array( $row['job_type'], $types, true ) || strtotime( $row['updated_at'] . ' UTC' ) < time() - self::TTL ) ) {
			throw new \InvalidArgumentException( 'Relatório indisponível nesta sessão.' );
		}
		if ( ! $claimed ) {
			// An abandoned write might already have reached Microsoft Graph or Exchange. Its lease
			// is never re-acquired. Stop polling and let the user check the operation remotely.
			if ( 'running' === $row['status'] && $row['updated_at'] < $stale ) {
				$message = self::interrupted( $row, 'killed' );
				// Its worker may have saved it at the last moment: then that is the answer.
				$row = self::get( $job_id, $session, false ) ?? [ 'status' => 'error', 'message' => $message ] + $row;
			}
			// Another request is working on this step. When to ask again is the portal's own pace ("budget"),
			// not a pause Microsoft asked for: the browser announces no time of resumption for it.
			return self::public_view( $row, $session ) + ( 'running' === $row['status'] ? [ 'retryAfter' => 2, 'waitReason' => 'budget' ] : [] );
		}
		self::guard( $row );

		$box = self::open( $row['state'], $session['data_key'] );
		if ( null === $box ) {
			$wpdb->delete( $table, [ 'job_id' => $job_id ] );
			self::$current = null;
			throw new \InvalidArgumentException( 'Não foi possível abrir os dados temporários deste relatório. Execute novamente.' );
		}
		$class = self::report_class( $row['job_type'] ) ?? self::action_class( $row['job_type'] );
		if ( ! $class ) {
			$wpdb->delete( $table, [ 'job_id' => $job_id ] );
			self::$current = null;
			throw new \InvalidArgumentException( 'Relatório ou ação indisponível.' );
		}
		/** @var Reports\Report_Base $report */
		$report = new $class( $session['tenant_id'] );
		$report->set_session( $session );
		$params = (array) ( $box['params'] ?? [] );
		$binding = $box['binding'] ?? null;
		$mixed = ! empty( $box['mixed'] );
		$saved_state = (array) ( $box['state'] ?? [] );
		$state       = Row_Store::restore( $saved_state );
		unset( $box, $row['state'] );

		// Graph asked to wait (Retry-After): don't call it again before that, whatever the poll rate.
		$wait = (int) ( $state['_retry_at'] ?? 0 ) - time();
		if ( $wait > 0 ) {
			$reason = $state['_retry_reason'] ?? 'throttled';
			// A read resumed by hand before the end of its wait is waiting now, and continues by itself.
			$values        = [ 'status' => 'pending' ] + ( self::PAUSED === $row['message'] ? [ 'message' => self::waiting( $reason ) ] : [] );
			$saved         = self::release( $row, $values );
			self::$current = null;
			if ( false === $saved ) {
				throw new \RuntimeException( 'Não foi possível salvar o progresso no banco de dados do WordPress.' );
			}
			return self::public_view( $values + $row ) + [ 'retryAfter' => $wait, 'waitReason' => $reason, 'pagesRead' => (int) ( $state['_pages_read'] ?? 0 ) ];
		}
		unset( $state['_retry_at'], $state['_retry_reason'] );
		$retry = 0;
		$is_action = array_key_exists( $row['job_type'], self::action_registry() );
		$previous_phase = $state['phase'] ?? null;
		$previous_pages = (int) ( $state['_pages_read'] ?? 0 );
		$advanced = false;
		$paused   = false;

		$started  = microtime( true );
		$deadline = $started + self::STEP_BUDGET;
		$report->set_deadline( $deadline );

		try {
			// The selected identity is part of the encrypted job. Re-check on every
			// step so a removed reader or client change cannot switch modes mid-read.
			$identity = $is_action ? null : Report_Identity::for_session( $session, $row['job_type'] );
			if ( $binding !== $identity?->binding() || ( ! $is_action && ! $identity && in_array( $row['job_type'], Report_Identity::exclusive( $session['tenant_id'] ), true ) ) ) {
				throw new Graph_Exception( 'A origem de leitura mudou. Inicie um novo relatório.', 403, 'report_reader' );
			}
			if ( $identity ) {
				$report->use_report_identity( $identity );
				$identity->token(); // Fail before an optional source can hide a credential failure.
			}
			try {
				$result = $report->step( $state, $params, $deadline );
			} catch ( Graph_Throttled $e ) {
				if ( $is_action ) {
					throw $e; // A mutating action can only reschedule a request it knows did not run.
				}
				// The step starts over from its checkpoint: the lists in $state may already hold
				// rows of the part that was interrupted.
				$state = $saved_state;
				$state['_retry_at'] = time() + $e->retry_after;
				$state['_retry_reason'] = $e->reason;
				$result = [ 'state' => $state, 'done' => false, 'progress' => $row['progress'], 'total' => $row['total'], 'message' => $e->getMessage() ];
			}
			$state  = $result['state'];
			unset( $result['state'], $saved_state );
			// What the collection cost, kept across steps and shown with the report. A step that was
			// interrupted still made its calls.
			$cost = $state['_telemetry'] ?? [ 'steps' => 0, 'requests' => 0, 'throttled' => 0, 'failed' => 0, 'bytes' => 0, 'graphMs' => 0, 'ms' => 0 ];
			foreach ( $report->graph_stats() as $key => $value ) {
				$key          = 'ms' === $key ? 'graphMs' : $key;
				$cost[ $key ] = (int) ( $cost[ $key ] ?? 0 ) + (int) $value;
			}
			$cost['steps']++;
			$cost['ms']         += (int) round( ( microtime( true ) - $started ) * 1000 );
			$state['_telemetry'] = $cost;
			$advanced = $previous_phase !== ( $state['phase'] ?? null ) || (int) ( $state['_pages_read'] ?? 0 ) > $previous_pages || (int) ( $result['progress'] ?? 0 ) > (int) $row['progress'];
			$retry  = max( 0, (int) ( $state['_retry_at'] ?? 0 ) - time() );
			$reason = $state['_retry_reason'] ?? 'throttled';
			if ( $retry > 0 && ! $is_action ) {
				$attempts   = $advanced ? 1 : 1 + (int) ( $state['_read_retries'] ?? 0 );
				$limit      = 'throttled' === $reason ? self::MAX_REPORT_RETRIES : 3;
				$has_progress = (int) ( $state['_pages_read'] ?? 0 ) > 0 || (int) ( $result['progress'] ?? 0 ) > 0;
				if ( $retry >= self::TTL || ( $attempts > $limit && ! $has_progress ) ) {
					throw new Graph_Exception(
						'budget' === $reason
							? 'A consulta não avançou dentro do tempo de processamento disponível nesta hospedagem.'
							: 'O Microsoft Graph não respondeu após várias tentativas. Gere o relatório novamente mais tarde.',
						'throttled' === $reason ? 429 : 503, 'budget' === $reason ? 'host_budget' : 'read_retries_exhausted'
					);
				}
				$retry = max( $retry, 'budget' === $reason ? 1 : min( 30, 2 ** min( 5, $attempts ) ) );
				// A read that already has pages can be resumed manually from its last cursor.
				// An automatic poll cannot claim a paused job. Retry-After still applies on resume.
				$paused = $attempts > $limit;
				$state['_read_retries'] = $paused ? 0 : $attempts;
				$state['_retry_at']     = time() + $retry;
			} else {
				unset( $state['_read_retries'] );
			}
			$mixed = $mixed || ( $identity && $report->used_interactive_read() );
			foreach ( $report->graph_notes() as $note ) {
				$state['_warnings'][] = $note;
			}

			if ( ! empty( $result['done'] ) ) {
				$payload          = $report->finalize( $state, $params );
				if ( 'identityscore' === $row['job_type'] ) {
					$payload['_historyGeneration'] = $state['_historyGeneration'] ?? '';
					if ( ! $identity && ! Identity_History::collect( $session['tenant_id'], $payload['_historyGeneration'], $payload['history'] ) ) {
						$state['_warnings'][] = 'Não foi possível salvar o fechamento mensal. Atualize o relatório para tentar novamente.';
					}
				}
				$payload['_meta'] = array_merge(
					$payload['_meta'] ?? [],
					[
						'report'       => $row['job_type'],
						'tenant_id'    => strtolower( $session['tenant_id'] ),
						'generated_at' => gmdate( 'c' ),
						'params'       => $params,
						'warnings'     => array_values( array_unique( $state['_warnings'] ?? [] ) ),
						'issues'       => array_values( $state['_issues'] ?? [] ),
						'telemetry'    => $state['_telemetry'] + [ 'pages' => (int) ( $state['_pages_read'] ?? 0 ), 'seconds' => max( 0, time() - (int) strtotime( $row['created_at'] . ' UTC' ) ) ],
						'stored'       => false,
					]
				);
				if ( $identity ) {
					$payload['_meta']['graphAccess'] = $mixed ? 'mixed' : 'application';
				}
				// Kept even if the job was given up or taken over meanwhile: it is complete.
				$saved = $wpdb->update(
					$table,
					[
						'status'     => 'done',
						'cache_key'  => $binding, // completed rows no longer need the running/retry marker
						'progress'   => (int) ( $result['total'] ?? $result['progress'] ?? 0 ),
						'total'      => (int) ( $result['total'] ?? 0 ),
						'message'    => 'Concluído',
						'state'      => Crypto::seal( Report_Cache::document( $payload ), $session['data_key'] ),
						'updated_at' => gmdate( 'Y-m-d H:i:s' ),
					],
					[ 'job_id' => $job_id ]
				);
			} else {
				$saved = self::release(
					$row,
					[
						'status'     => $paused ? 'paused' : 'pending',
						'progress'   => (int) ( $result['progress'] ?? 0 ),
						'total'      => (int) ( $result['total'] ?? 0 ),
						// Pages kept, Graph asked to wait: say so instead of a progress line that looks stuck.
						'message'    => $paused ? self::PAUSED : ( $retry > 0 && 'budget' !== $reason
							? self::waiting( $reason )
							: mb_substr( Privacy::mask_emails( (string) ( $result['message'] ?? '' ) ), 0, 500 ) ),
						'state'      => self::seal( [ 'params' => $params, 'state' => $state, 'binding' => $binding, 'mixed' => $mixed ], $session['data_key'] ),
					]
				);
			}
			if ( false === $saved ) {
				throw new \RuntimeException( $is_action
					? 'Não foi possível salvar o estado da ação. Confira o resultado no Microsoft 365 antes de executá-la novamente.'
					: 'Não foi possível salvar o progresso no banco de dados do WordPress.' );
			}
			if ( $saved && ! empty( $result['done'] ) ) {
				$rows = self::row_count( $payload );
				if ( $is_action ) {
					// The outcome in numbers. Which devices or mailboxes is data of the tenant: it stays out
					// of the log, and Microsoft's own audit has it under the name of who ran the action.
					$sum = (array) ( $payload['summary'] ?? [] );
					Audit::log( 'action_done', $session['tenant_id'], $session['upn'], [ 'cap' => $class::CAP, 'action' => (string) ( $payload['_meta']['op'] ?? $payload['_meta']['action'] ?? '' ), 'count' => (int) ( $sum['total'] ?? 0 ), 'ok' => (int) ( $sum['ok'] ?? 0 ), 'failed' => (int) ( $sum['failed'] ?? 0 ), 'skipped' => (int) ( $sum['skipped'] ?? 0 ) ] + ( empty( $sum['halted'] ) ? [] : [ 'halted' => (string) $sum['halted'] ] ) );
				} else {
					Audit::log( 'report_done', $session['tenant_id'], $session['upn'], [ 'report' => $row['job_type'], 'rows' => $rows ] );
				}
				Telemetry::emit( 'job_done', [ 'report' => $row['job_type'], 'run' => Telemetry::run( $job_id ), 'rows' => $rows, 'seconds' => time() - (int) strtotime( $row['created_at'] . ' UTC' ), 'requests' => (int) ( $state['_telemetry']['requests'] ?? 0 ), 'throttled' => (int) ( $state['_telemetry']['throttled'] ?? 0 ), 'failed' => (int) ( $state['_telemetry']['failed'] ?? 0 ), 'sources_out' => count( array_filter( (array) ( $payload['sources'] ?? [] ), static fn( $source ) => 'ok' !== ( $source['kind'] ?? 'ok' ) ) ) ] );
			}
		} catch ( Graph_Exception $e ) {
			if ( 'j365_token' !== $e->graph_code() ) {
				self::fail( $job_id, $row, $session, $e );
			} else {
				// Per-tenant model: the admin's delegated token expired mid-step. Nothing is lost — the
				// pre-step state stays; the browser renews the token and repeats this step.
				self::release( $row, [ 'status' => 'pending' ] );
				self::$current = null;
				throw $e;
			}
		} catch ( \Throwable $e ) {
			self::fail( $job_id, $row, $session, $e );
		}
		self::$current = null;

		$type = $row['job_type'];
		$row  = self::get( $job_id, $session, false );
		Telemetry::emit( 'job_step', [
			'report'  => $type,
			'run'     => Telemetry::run( $job_id ),
			'status'  => $row['status'] ?? 'gone',
			'ms'      => (int) round( ( microtime( true ) - $started ) * 1000 ),
			'peak_mb' => (int) ceil( memory_get_peak_usage() / MB_IN_BYTES ),
			'pages'   => (int) ( $state['_pages_read'] ?? 0 ),
			'requests' => (int) ( $state['_telemetry']['requests'] ?? 0 ),
		] );
		if ( ! $row ) {
			// Discarded (in "Meus relatórios", or by another tab) or past its time while the step ran.
			// The text says what to do, and "explained" makes the browser show it.
			return [ 'job_id' => $job_id, 'type' => $type, 'status' => 'error', 'progress' => 0, 'total' => 0, 'failure' => [ 'kind' => 'explained' ],
				'message' => $is_action ? 'A ação perdeu a conexão com o portal. Confira o estado no Microsoft 365 antes de executá-la novamente.' : 'Esta consulta foi descartada ou expirou. Gere o relatório novamente.' ];
		}
		$view = self::public_view( $row, $session );
		if ( ! $is_action && 'pending' === $view['status'] ) {
			$view['advanced'] = $advanced;
			$view['pagesRead'] = (int) ( $state['_pages_read'] ?? 0 );
		}
		if ( $retry > 0 && 'pending' === $view['status'] ) {
			$view['retryAfter'] = $retry; // the browser waits before polling again
			$view['waitReason'] = $reason;
		}
		return $view;
	}

	/**
	 * The text of an error can name people, groups or devices of the tenant: it is kept sealed with
	 * the session key, like the report. In clear there are only codes.
	 */
	private static function fail( string $job_id, array $row, array $session, \Throwable $e ): void {
		$graph  = $e instanceof Graph_Exception ? $e->report_issue() : null;
		$action = self::action_registry()[ $row['job_type'] ] ?? null;
		// A message of PHP itself (a TypeError, for one) names files of the server: the browser gets a
		// fixed text, and the class and the line go to the log below.
		$own    = $graph || $e instanceof Graph_Throttled || self::explains( $e );
		$sealed = [ 'message' => $own ? mb_substr( $e->getMessage(), 0, 2000 ) : ( $action ? 'A ação foi interrompida por um erro do portal. Confira o estado no Microsoft 365 antes de executá-la novamente.' : 'A consulta não foi concluída.' ) ];
		if ( $graph && isset( self::registry()[ $row['job_type'] ] ) ) {
			$sealed['failure'] = $graph;
		} elseif ( self::explains( $e ) ) {
			$sealed['failure'] = [ 'kind' => 'explained' ];
		}
		self::release( $row, [ 'status' => 'error', 'message' => 'A consulta não foi concluída.', 'state' => self::seal( $sealed, $session['data_key'] ) ] );
		$details = $graph ?? Telemetry::trace( $e );
		Audit::log( $action ? 'action_error' : 'report_error', $session['tenant_id'], $session['upn'], ( $action ? [ 'cap' => $action::CAP ] : [ 'report' => $row['job_type'] ] ) + $details );
		Telemetry::emit( 'job_error', [ 'report' => $row['job_type'] ] + $details + [ 'run' => Telemetry::run( $job_id ) ] );
	}

	/**
	 * Ends the lease of a worker. One that passes LOCK_SECONDS loses the job to the next worker, which
	 * may even have finished it: then nothing is written. The time of the claim identifies the lease.
	 *
	 * @return int|false Rows changed; 0 when the job is not this worker's any more.
	 */
	private static function release( array $row, array $values ) {
		global $wpdb;
		return $wpdb->update(
			Installer::table( 'jobs' ),
			$values + [ 'updated_at' => gmdate( 'Y-m-d H:i:s' ) ],
			[ 'job_id' => $row['job_id'], 'status' => 'running', 'updated_at' => $row['updated_at'] ]
		);
	}

	/** Records the step that starts now, in case PHP ends the request in the middle of it. */
	private static function guard( array $row ): void {
		static $registered = false;
		if ( ! $registered ) {
			$registered = true;
			register_shutdown_function( [ self::class, 'crashed' ] );
		}
		wp_raise_memory_limit( 'j365tp' );
		ignore_user_abort( true ); // a browser that gives up does not throw away the step: it is saved for the next try
		self::$spare   = str_repeat( ' ', MB_IN_BYTES );
		self::$current = [ 'job_id' => $row['job_id'], 'job_type' => $row['job_type'], 'updated_at' => $row['updated_at'] ];
	}

	/** Shutdown function: a fatal error of PHP during a step becomes an answer the user can read. */
	public static function crashed(): void {
		$row = self::$current;
		if ( ! $row ) {
			return;
		}
		self::$current = null;
		self::$spare   = '';
		$error         = (string) ( error_get_last()['message'] ?? '' );
		$reason        = str_contains( $error, 'memory' ) ? 'memory' : ( str_contains( $error, 'execution time' ) ? 'time' : 'killed' );
		self::interrupted( $row, $reason );
	}

	/** Closes a job whose worker is gone. Returns the explanation for the user. */
	private static function interrupted( array $row, string $reason ): string {
		if ( isset( self::action_registry()[ $row['job_type'] ] ) ) {
			$message = 'A ação perdeu a conexão com o portal. Confira o estado no Microsoft 365 antes de executá-la novamente.';
		} elseif ( 'memory' === $reason ) {
			$message = 'O servidor do portal ficou sem memória para este relatório. O administrador do site precisa aumentar o limite de memória do PHP (hoje: ' . ini_get( 'memory_limit' ) . ').';
		} else {
			$message = 'O servidor do portal interrompeu este relatório. Tente novamente. Se repetir, o administrador do site deve conferir os limites de memória e de tempo do PHP.';
		}
		if ( 0 !== self::release( $row, [ 'status' => 'error', 'message' => $message, 'state' => null ] ) ) {
			Telemetry::emit( 'job_crash', [ 'report' => $row['job_type'], 'run' => Telemetry::run( $row['job_id'] ), 'reason' => $reason, 'limit' => (string) ini_get( 'memory_limit' ) ] );
		}
		return $message;
	}

	/**
	 * The finished report. It stays here until the browser confirms the delivery (discard_report) or
	 * the TTL ends: a connection that drops during the transfer no longer costs the whole report.
	 */
	public static function result( string $job_id, array $session, bool $reports_only = false ): ?Stored_Result {
		wp_raise_memory_limit( 'j365tp' );
		$row = self::get( $job_id, $session );
		if ( ! $row || 'done' !== $row['status'] ) {
			return null;
		}
		// Past its time a result is gone, even when the purge has not removed the row yet.
		if ( strtotime( $row['updated_at'] . ' UTC' ) < time() - self::TTL ) {
			return null;
		}
		if ( $reports_only && ( ! isset( self::registry()[ $row['job_type'] ] )
			|| ! in_array( $row['job_type'], Settings::active_reports(), true ) ) ) {
			return null;
		}
		// A completed application report is still private to the original
		// reader. Older rows had no binding (or the transient retry marker).
		$binding = (string) ( $row['cache_key'] ?? '' );
		if ( '' !== $binding && 'retry' !== $binding ) {
			$identity = Report_Identity::for_session( $session, $row['job_type'] );
			if ( ! $identity || ! hash_equals( $binding, $identity->binding() ) ) {
				return null;
			}
		} elseif ( in_array( $row['job_type'], Report_Identity::exclusive( $session['tenant_id'] ), true ) ) {
			// A completed delegated query predating the exclusive policy must be rerun.
			return null;
		}
		$document = Crypto::open( $row['state'], $session['data_key'] );
		if ( null === $document ) {
			return null;
		}
		if ( 'identityscore' === $row['job_type'] ) {
			$payload    = Report_Cache::decode( $document );
			$generation = $payload['_historyGeneration'] ?? '';
			unset( $payload['_historyGeneration'] );
			if ( in_array( 'identityscore', Settings::active_reports(), true ) ) {
				$payload['tracking'] = Identity_History::status( $session['tenant_id'], $generation );
			}
			$document = Report_Cache::document( $payload );
		}
		return new Stored_Result( $document );
	}

	/** Deletes every job older than the TTL (abandoned tabs, expired sessions). */
	public static function purge_old(): void {
		global $wpdb;
		$table = Installer::table( 'jobs' );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE updated_at < %s", gmdate( 'Y-m-d H:i:s', time() - self::TTL ) ) );
	}
}
