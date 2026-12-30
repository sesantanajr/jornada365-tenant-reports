<?php
namespace J365TP\Reports;

use J365TP\Graph_Client;
use J365TP\Graph_Exception;
use J365TP\Graph_Throttled;
use J365TP\Row_Store;
use J365TP\Sku_Catalog;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Contract for chunked reports.
 *
 * step() is called repeatedly with the persisted $state until it returns done=true.
 * Every step must respect $deadline (microtime) and persist progress inside $state.
 */
abstract class Report_Base {

	protected Graph_Client $graph;
	protected string $tenant_id;

	public function __construct( string $tenant_id ) {
		$this->tenant_id = strtolower( $tenant_id );
		$this->graph     = new Graph_Client( $tenant_id );
	}

	/** Bounds Graph retries to the current job step (see Graph_Client::set_deadline). */
	public function set_deadline( float $deadline ): void {
		$this->graph->set_deadline( $deadline );
	}

	/** Jobs that act on behalf of the signed-in admin receive the session (delegated token lookup). */
	public function set_session( array $session ): void {
	}

	/** Notes produced by the Graph client during the last step (e.g. omitted properties). */
	public function graph_notes(): array {
		return $this->graph->take_notes();
	}

	/** What the last step cost in calls to Microsoft Graph (see Graph_Client::take_stats). */
	public function graph_stats(): array {
		return $this->graph->take_stats();
	}

	/** Whitelists & normalizes params. */
	public function normalize_params( array $params ): array {
		return [];
	}

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [] ];
	}

	/**
	 * @return array{state: array, progress: int, total: int, done: bool, message: string}
	 */
	abstract public function step( array $state, array $params, float $deadline ): array;

	/** Builds the final payload (rows + summary) from the accumulated state. */
	abstract public function finalize( array $state, array $params ): array;

	/* ---------------- helpers ---------------- */

	protected function out_of_time( float $deadline ): bool {
		// Leave room for the next HTTP call and for the caller to persist its state.
		return microtime( true ) + 1 >= $deadline;
	}

	/**
	 * Fetch pages of $url into $state[$bucket], resuming from $state["{$bucket}_next"].
	 * Returns true when the collection is exhausted. A bucket that starts as a Row_Store takes
	 * collections of any size; there, a $map that returns null leaves the item out.
	 */
	protected function fetch_collection( array &$state, string $bucket, string $url, float $deadline, array $headers = [], ?callable $map = null, ?callable $collect = null, int $max_pages = 0 ): bool {
		$next_key = $bucket . '_next';
		$done_key = $bucket . '_done';
		if ( ! empty( $state[ $done_key ] ) ) {
			return true;
		}
		$state[ $bucket ] = $state[ $bucket ] ?? [];
		$next             = $state[ $next_key ] ?? $url;
		$pages            = 0;

		while ( $next && ! $this->out_of_time( $deadline ) ) {
			try {
				$data = $this->graph->get( $next, $headers );
				if ( ! isset( $data['value'] ) || ! is_array( $data['value'] ) || ! array_is_list( $data['value'] ) ) {
					throw new Graph_Throttled( 'O Microsoft Graph enviou uma página incompleta. Tentando novamente.', 2, 502, 'network' );
				}
			} catch ( Graph_Throttled $e ) {
				$this->pause_read( $state, $e->retry_after, $e->reason );
				break;
			}
			foreach ( $data['value'] as $item ) {
				$row = $map ? $map( $item ) : $item;
				if ( $collect ) {
					$collect( $state, $row );
				} elseif ( $state[ $bucket ] instanceof Row_Store ) {
					if ( null !== $row ) {
						$state[ $bucket ]->add( $row );
					}
				} else {
					$state[ $bucket ][] = $row;
				}
			}
			$cursor = $data['@odata.nextLink'] ?? null;
			if ( $next === $cursor ) {
				throw new Graph_Exception( 'O Microsoft Graph repetiu a página atual do relatório.', 502, 'paging_loop' );
			}
			$state['_pages_read'] = 1 + (int) ( $state['_pages_read'] ?? 0 );
			$next = is_string( $cursor ) && '' !== $cursor ? $cursor : null;
			if ( $max_pages > 0 && ++$pages >= $max_pages ) {
				break;
			}
		}

		$state[ $next_key ] = $next;
		if ( null === $next ) {
			$state[ $done_key ] = true;
			return true;
		}
		return false;
	}

	/**
	 * Products of the tenant, named and classified, into $state['skus'], and the purchases and trials
	 * behind them into $state['subscriptions']. Returns false while there is more to read.
	 */
	protected function fetch_skus( array &$state, float $deadline, bool $plans = false ): bool {
		if ( ! $this->fetch_collection( $state, 'sku_pages', '/v1.0/subscribedSkus', $deadline ) ) {
			return false;
		}
		try {
			if ( ! $this->fetch_collection( $state, 'subscriptions', '/v1.0/directory/subscriptions', $deadline, [], [ Sku_Catalog::class, 'subscription' ] ) ) {
				return false;
			}
		} catch ( Graph_Exception $e ) {
			$this->optional_error( $state, 'Datas das assinaturas', $e );
		}
		$trials        = Sku_Catalog::trials( $state['subscriptions'] );
		$state['skus'] = [];
		foreach ( $state['sku_pages'] as $page ) {
			$sku = Sku_Catalog::describe( $page, $trials );
			if ( $plans ) {
				$sku['plans'] = array_values( array_filter( array_map(
					static fn( $p ) => Sku_Catalog::plan( (string) ( $p['servicePlanId'] ?? '' ), (string) ( $p['servicePlanName'] ?? '' ) ),
					(array) ( $page['servicePlans'] ?? [] )
				) ) );
			}
			$state['skus'][ $sku['skuId'] ] = $sku;
		}
		unset( $state['sku_pages'], $state['sku_pages_next'], $state['sku_pages_done'], $state['subscriptions_next'], $state['subscriptions_done'] );
		return true;
	}

	/**
	 * Save successful GET sub-responses, then retry only temporary failures on a later step.
	 * The caller must keep its batch window fixed until the helper returns all responses.
	 */
	protected function fetch_batch( array &$state, string $bucket, array $requests ): ?array {
		$completed = $state[ $bucket ] ?? [];
		$pending   = array_values( array_filter( $requests, static fn( $request ) => ! isset( $completed[ (string) $request['id'] ] ) ) );
		try {
			$responses = $this->graph->batch( $pending, false );
		} catch ( Graph_Throttled $e ) {
			$this->pause_read( $state, $e->retry_after, $e->reason );
			return null;
		}

		$retry  = 0;
		$reason = 'network';
		foreach ( $pending as $request ) {
			$id       = (string) $request['id'];
			$response = $responses[ $id ] ?? null;
			if ( null === $response ) {
				$retry = max( 2, $retry );
				continue;
			}
			if ( isset( $response['retryAfter'] ) ) {
				$retry  = max( $retry, (int) $response['retryAfter'] );
				if ( 'throttled' === ( $response['retryReason'] ?? 'throttled' ) ) {
					$reason = 'throttled';
				}
				continue;
			}
			$completed[ $id ] = $response;
		}

		if ( $retry > 0 ) {
			$state[ $bucket ] = $completed;
			$this->pause_read( $state, $retry, $reason );
			return null;
		}

		unset( $state[ $bucket ] );
		return $completed;
	}

	protected function pause_read( array &$state, int $seconds, string $reason ): void {
		$state['_retry_at']     = time() + min( 86400, $seconds );
		$state['_retry_reason'] = $reason;
	}

	protected function warn( array &$state, string $message ): void {
		$state['_warnings']   = $state['_warnings'] ?? [];
		$state['_warnings'][] = $message;
	}

	/** Optional data may be unavailable, but an expired credential must reach the renewal flow. */
	protected function optional_error( array &$state, string $label, Graph_Exception $error ): void {
		if ( 'j365_token' === $error->graph_code() ) {
			throw $error;
		}
		$issue = $error->report_issue();
		$this->warn( $state, $label . ': Microsoft Graph' . ( $issue['status'] ? ' HTTP ' . $issue['status'] : '' ) . ( $issue['code'] ? ' (' . $issue['code'] . ')' : '' ) );
		$state['_issues'][ $label ] = [ 'section' => $label ] + $issue;
	}

	/**
	 * A report made of independent sources says, for each one, whether it was read: "ok", or the
	 * kind of problem that left it out. The page shows that next to what is missing, so one source
	 * the account cannot read does not look like a clean result.
	 */
	protected function source_failed( array &$state, string $source, Graph_Exception $error ): void {
		if ( 'j365_token' === $error->graph_code() ) {
			throw $error;
		}
		$issue = $error->report_issue();
		// PIM and Identity Protection answer 400 or 403 with a code of their own when the license is missing.
		if ( str_contains( $error->graph_code(), 'License' ) ) {
			$issue['kind'] = 'license';
		}
		$state['sources'][ $source ] = $issue;
	}

	protected function source_ok( array &$state, string $source ): void {
		$state['sources'][ $source ] ??= [ 'kind' => 'ok' ];
	}

	/**
	 * One optional GET. Null: the answer has to wait for the next step. False: the source could
	 * not be read, and why is recorded. Otherwise the answer.
	 *
	 * @return array|false|null
	 */
	protected function optional_get( array &$state, string $source, string $url, array $headers = [] ) {
		try {
			$data = $this->graph->get( $url, $headers );
		} catch ( Graph_Throttled $e ) {
			$this->pause_read( $state, $e->retry_after, $e->reason );
			return null;
		} catch ( Graph_Exception $e ) {
			$this->source_failed( $state, $source, $e );
			return false;
		}
		$this->source_ok( $state, $source );
		return $data;
	}

	/**
	 * An optional collection, read for at most $cap pages (0: all of them). Returns true when there
	 * is nothing more to read here: it ended, it reached the cap ($state["{$bucket}_capped"]) or
	 * the source could not be read.
	 */
	protected function optional_collection( array &$state, string $source, string $bucket, string $url, float $deadline, ?callable $map = null, ?callable $collect = null, int $cap = 0, array $headers = [] ): bool {
		$read = (int) ( $state[ $bucket . '_pages' ] ?? 0 );
		$mark = (int) ( $state['_pages_read'] ?? 0 );
		try {
			$done = $this->fetch_collection( $state, $bucket, $url, $deadline, $headers, $map, $collect, $cap > 0 ? max( 1, $cap - $read ) : 0 );
		} catch ( Graph_Exception $e ) {
			$this->source_failed( $state, $source, $e );
			unset( $state[ $bucket . '_next' ], $state[ $bucket . '_pages' ] );
			return true;
		}
		$read += (int) ( $state['_pages_read'] ?? 0 ) - $mark;
		$state[ $bucket . '_pages' ] = $read;
		if ( ! $done && $cap > 0 && $read >= $cap ) {
			$state[ $bucket . '_capped' ] = true;
			$done                         = true;
		}
		if ( $done ) {
			$this->source_ok( $state, $source );
			unset( $state[ $bucket . '_next' ], $state[ $bucket . '_done' ], $state[ $bucket . '_pages' ] );
		}
		return $done;
	}

	/**
	 * The answer to one request of a batch. Null when that request failed; with a source, why is
	 * recorded. A $count comes back as [ 'value' => n ].
	 */
	protected function batch_answer( array &$state, array $responses, string $id, string $source = '' ): ?array {
		$response = $responses[ $id ] ?? null;
		if ( null === $response ) {
			return null;
		}
		$status = (int) ( $response['status'] ?? 0 );
		if ( $status < 200 || $status >= 300 ) {
			if ( '' !== $source ) {
				$error = (array) ( $response['body']['error'] ?? [] );
				$this->source_failed( $state, $source, new Graph_Exception( (string) ( $error['message'] ?? '' ), $status, (string) ( $error['code'] ?? '' ) ) );
			}
			return null;
		}
		if ( '' !== $source ) {
			$this->source_ok( $state, $source );
		}
		$count = Graph_Client::batch_int( $response['body'] ?? null );
		return null !== $count ? [ 'value' => $count ] : (array) ( $response['body'] ?? [] );
	}

	/** Whole days from now until the date. Negative when it has passed, null when there is no date. */
	protected static function days_until( $iso ): ?int {
		$iso = self::ts( $iso );
		$ts  = '' === $iso ? false : strtotime( $iso );
		return false === $ts ? null : (int) floor( ( $ts - time() ) / DAY_IN_SECONDS );
	}

	/**
	 * Normalizes Graph timestamps: never-signed-in values come back as "" or "0001-01-01T00:00:00Z",
	 * which strtotime() would accept as year 1 (≈739,000 days ago).
	 */
	protected static function ts( $value ): string {
		$v = is_string( $value ) ? trim( $value ) : '';
		return ( '' === $v || str_starts_with( $v, '0001-01-01' ) ) ? '' : $v;
	}

	/**
	 * Last time the account really signed in. The other two dates Microsoft keeps also count failed
	 * attempts, so an attacked account would look active. Successful sign-ins are recorded since
	 * December 2023; an attempt from before that is the best that is known about older accounts.
	 */
	protected static function last_sign_in( array $activity ): string {
		$success = self::ts( $activity['lastSuccessfulSignInDateTime'] ?? '' );
		$attempt = max( self::ts( $activity['lastSignInDateTime'] ?? '' ), self::ts( $activity['lastNonInteractiveSignInDateTime'] ?? '' ) );
		return '' !== $success || $attempt >= '2023-12' ? $success : $attempt;
	}

	/** No sign-in for more than $days. An account younger than that still has time to be used. */
	protected static function inactive( string $last_sign_in, string $created, int $days ): bool {
		return ( self::days_since( $last_sign_in ) ?? self::days_since( $created ) ?? $days + 1 ) > $days;
	}

	protected static function days_since( ?string $iso ): ?int {
		$iso = self::ts( $iso );
		if ( '' === $iso ) {
			return null;
		}
		$ts = strtotime( $iso );
		if ( ! $ts ) {
			return null;
		}
		return (int) floor( ( time() - $ts ) / DAY_IN_SECONDS );
	}

	protected static function clamp_days( $value, int $default ): int {
		$v = (int) $value;
		return $v > 0 ? min( 730, $v ) : $default;
	}

	/** Entra ID P1-gated endpoint wrapper: returns null and records a warning when the tenant lacks the license. */
	protected function try_premium( array &$state, callable $fn, string $feature ) {
		try {
			return $fn();
		} catch ( Graph_Exception $e ) {
			if ( $e->is_license_gate() || $e->is_forbidden() ) {
				$this->optional_error( $state, $feature, $e );
				return null;
			}
			throw $e;
		}
	}
}
