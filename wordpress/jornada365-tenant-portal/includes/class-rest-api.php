<?php
namespace J365TP;

use WP_Error;
use WP_REST_Request;
use WP_REST_Response;
use WP_REST_Server;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * REST API consumed by the portal front-end: /wp-json/j365/v1/…
 * Every route requires a valid portal session (cookie) + CSRF nonce header.
 */
final class Rest_Api {

	public const NS = 'j365/v1';

	public function register(): void {
		add_action( 'rest_api_init', [ $this, 'routes' ] );
		add_filter( 'rest_post_dispatch', [ $this, 'no_allow_header' ], 9, 3 );
		add_filter( 'rest_post_dispatch', [ $this, 'no_store' ], 10, 3 );
		add_filter( 'rest_post_dispatch', [ $this, 'retry_after' ], 10, 3 );
		add_filter( 'rest_pre_serve_request', [ $this, 'send_result' ], 10, 3 );
	}

	/** A finished report goes to the browser as it is unpacked, without ever being whole in memory. */
	public function send_result( $served, $response, $request ) {
		$result = $response->get_data();
		if ( $served || ! $result instanceof Stored_Result || 'HEAD' === $request->get_method() ) {
			return $served;
		}
		$result->send();
		return true;
	}

	/**
	 * WordPress runs every permission callback of the route a second time to build an "Allow" header
	 * the portal does not use. Here that would count twice in the limits and ask Microsoft again.
	 */
	public function no_allow_header( $response, $server, $request ) {
		if ( str_starts_with( (string) $request->get_route(), '/' . self::NS . '/' ) ) {
			remove_filter( 'rest_post_dispatch', 'rest_send_allow_header', 10 );
		}
		return $response;
	}

	/** Report data must never be cached by browsers or intermediaries. */
	public function no_store( $response, $server, $request ) {
		if ( $response instanceof WP_REST_Response && str_starts_with( (string) $request->get_route(), '/' . self::NS ) ) {
			$response->header( 'Cache-Control', 'no-store, max-age=0' );
			$response->header( 'Pragma', 'no-cache' );
			$response->header( 'X-Content-Type-Options', 'nosniff' );
			$response->header( 'Referrer-Policy', 'no-referrer' );
		}
		return $response;
	}

	/**
	 * An answer that asks to wait says for how long where the browser reads it: the Retry-After header.
	 * Without it a refused request is repeated too soon, and the wait is given up too early.
	 */
	public function retry_after( $response, $server, $request ) {
		if ( $response instanceof WP_REST_Response && str_starts_with( (string) $request->get_route(), '/' . self::NS . '/' ) ) {
			$body = $response->get_data();
			$wait = is_array( $body ) && is_array( $body['data'] ?? null ) ? (int) ( $body['data']['retry_after'] ?? 0 ) : 0;
			if ( $wait > 0 ) {
				$response->header( 'Retry-After', (string) min( DAY_IN_SECONDS, $wait ) );
			}
		}
		return $response;
	}

	public function routes(): void {
		$auth = [ $this, 'authorize' ];
		$change = [ $this, 'authorize_change' ];

		register_rest_route( self::NS, '/me', [ 'methods' => WP_REST_Server::READABLE, 'callback' => [ $this, 'me' ], 'permission_callback' => $auth ] );
		register_rest_route( self::NS, '/tenant/logo', [
			[ 'methods' => WP_REST_Server::READABLE, 'callback' => [ $this, 'tenant_logo' ], 'permission_callback' => $auth ],
			[ 'methods' => [ 'POST', 'DELETE' ], 'callback' => [ $this, 'configure_tenant_logo' ], 'permission_callback' => $change ],
		] );
		register_rest_route( self::NS, '/reports/(?P<type>[a-z_]+)', [ 'methods' => WP_REST_Server::CREATABLE, 'callback' => [ $this, 'start_report' ], 'permission_callback' => $auth ] );
		register_rest_route( self::NS, '/jobs/(?P<id>[0-9a-f-]{36})/run', [ 'methods' => WP_REST_Server::CREATABLE, 'callback' => [ $this, 'run_job' ], 'permission_callback' => $auth ] );
		register_rest_route( self::NS, '/jobs', [ 'methods' => WP_REST_Server::READABLE, 'callback' => [ $this, 'list_report_jobs' ], 'permission_callback' => $auth ] );
		register_rest_route( self::NS, '/jobs/(?P<id>[0-9a-f-]{36})/discard', [ 'methods' => WP_REST_Server::CREATABLE, 'callback' => [ $this, 'discard_report_job' ], 'permission_callback' => $auth ] );
		register_rest_route( self::NS, '/jobs/(?P<id>[0-9a-f-]{36})/result', [ 'methods' => WP_REST_Server::READABLE, 'callback' => [ $this, 'job_result' ], 'permission_callback' => $auth ] );
		register_rest_route( self::NS, '/allowlist', [
			[ 'methods' => WP_REST_Server::READABLE, 'callback' => [ $this, 'allowlist_get' ], 'permission_callback' => $auth ],
			[ 'methods' => WP_REST_Server::CREATABLE, 'callback' => [ $this, 'allowlist_add' ], 'permission_callback' => $change ],
		] );
		register_rest_route( self::NS, '/allowlist/(?P<id>\d+)', [ 'methods' => WP_REST_Server::DELETABLE, 'callback' => [ $this, 'allowlist_delete' ], 'permission_callback' => $change ] );
		register_rest_route( self::NS, '/tenant/settings', [ 'methods' => 'PATCH', 'callback' => [ $this, 'tenant_settings' ], 'permission_callback' => $change ] );
		register_rest_route( self::NS, '/tenant/identity-score-history', [
			[ 'methods' => WP_REST_Server::READABLE, 'callback' => [ $this, 'identity_history_status' ], 'permission_callback' => $auth ],
			[ 'methods' => 'PATCH', 'callback' => [ $this, 'identity_history_change' ], 'permission_callback' => $change ],
		] );
		register_rest_route( self::NS, '/audit', [ 'methods' => WP_REST_Server::READABLE, 'callback' => [ $this, 'audit' ], 'permission_callback' => $auth ] );
		register_rest_route( self::NS, '/client-error', [ 'methods' => WP_REST_Server::CREATABLE, 'callback' => [ Telemetry::class, 'rest_client_error' ], 'permission_callback' => $auth ] );
		// Actions (delegated, run as the signed-in admin): roles re-verified live before every start.
		register_rest_route( self::NS, '/actions', [ 'methods' => WP_REST_Server::READABLE, 'callback' => [ $this, 'actions_status' ], 'permission_callback' => $auth ] );
		register_rest_route( self::NS, '/actions/(?P<cap>intune|exchange)', [ 'methods' => WP_REST_Server::CREATABLE, 'callback' => [ $this, 'action_start' ], 'permission_callback' => $change ] );
		register_rest_route( self::NS, '/actions/reports', [ 'methods' => WP_REST_Server::CREATABLE, 'callback' => [ $this, 'report_names' ], 'permission_callback' => $change ] );

		// Per-tenant model: tenant discovery + sign-in with the tenant's own app, and the public
		// "connect your tenant" flow that creates that app in the customer's tenant.
		Spa_Auth::routes();
		Onboarding::routes();
		if ( ! Settings::per_tenant() ) {
			// Classic multi-tenant model only: in-portal registration of the publisher app (WordPress
			// administrators) and operator diagnostics with its app-only token. The per-tenant model has
			// no app in the publisher tenant, so these endpoints do not exist there.
			Bootstrap::routes();
			Diagnostics::routes();
		}
	}

	/**
	 * Permission callback: portal session + CSRF nonce.
	 */
	public function authorize( WP_REST_Request $request ) {
		$session = Session::current();
		if ( ! $session ) {
			return new WP_Error( 'j365_unauthenticated', 'Sessão expirada. Entre novamente.', [ 'status' => 401 ] );
		}
		$nonce    = (string) $request->get_header( 'x-j365-nonce' );
		$expected = Session::csrf_token();
		if ( '' === $nonce || '' === $expected || ! hash_equals( $expected, $nonce ) ) {
			return new WP_Error( 'j365_csrf', 'Token CSRF inválido. Recarregue a página.', [ 'status' => 403 ] );
		}
		if ( ! Rate_Limiter::allow( 'api:' . $session['tenant_id'], 600, 60 ) ) {
			return new WP_Error( 'j365_rate', 'Limite de requisições excedido.', [ 'status' => 429, 'retry_after' => 30 ] ); // the count starts again within a minute
		}
		// Per-tenant model: every call carries the admin's delegated token(s) for the tenant's own app.
		if ( Settings::per_tenant() && ! Delegated::capture( $session['tenant_id'], $session['user_oid'], Tenant_Repository::client_id( $session['tenant'] ) ) ) {
			return new WP_Error( 'j365_token', 'Renovando a autorização da Microsoft…', [ 'status' => 401, 'reason' => Delegated::error() ] );
		}
		// Zero Trust: account state and directory roles are re-verified in the user's tenant every
		// 15 minutes. Graph outages get a bounded grace period; past it no call is served (fail closed).
		if ( time() >= (int) $session['recheck_at'] ) {
			$auth = Authorization::evaluate( $session['tenant_id'], $session['user_oid'], $session['upn'], $session['tenant'] );
			if ( ! empty( $auth['graph_error'] ) ) {
				$refused = (int) ( $auth['graph_status'] ?? 0 );
				if ( 403 === $refused ) {
					// Refused: the account or its roles can no longer be read. The portal cannot say that the
					// person still belongs here, so the session ends.
					Audit::log( 'session_recheck_failed', $session['tenant_id'], $session['upn'], [ 'reason' => 'forbidden', 'ms' => (string) ( $auth['graph_code'] ?? '' ) ] );
					Session::destroy();
					return new WP_Error( 'j365_unauthenticated', 'O Microsoft Graph recusou a leitura da sua conta e das suas funções. Entre novamente.', [ 'status' => 401 ] );
				}
				if ( 401 === $refused && Settings::per_tenant() ) {
					// Microsoft refused the token this request carries. That is not an outage and gets no
					// grace: the browser fetches a new token and repeats the call, and a session whose
					// owner can no longer get one receives nothing.
					return new WP_Error( 'j365_token', 'Renovando a autorização da Microsoft…', [ 'status' => 401, 'reason' => 'refused' ] );
				}
				// Out of reach (a pause, a failure of the service or of the network): a bounded grace. Past it
				// no call is served until Entra ID confirms the person, and each one asks again: whoever comes
				// back from a meeting does not lose the session, and the reports under way, to one bad moment.
				if ( time() - (int) $session['roles_at'] > Session::ROLE_GRACE ) {
					return new WP_Error( 'j365_role_check', 'Não foi possível confirmar sua função no Entra ID agora. Tente novamente.', [ 'status' => 503 ] );
				}
				Session::defer_role_check( 60 );
			} elseif ( ! $auth['allowed'] || self::revoked_in_entra( $auth, $session ) ) {
				return self::end_session( $auth, $session );
			} else {
				Session::refresh_roles( $auth['roles'] );
			}
		}
		return true;
	}

	/** Directory roles (template IDs) allowed to change who can use the portal for the tenant. */
	public const MANAGE_ACCESS_ROLES = [
		'62e90394-69f5-4237-9190-012177145e10', // Global Administrator
		'e8611ab8-c189-46e8-94e1-60213ab1f814', // Privileged Role Administrator
	];
	/** Directory roles allowed to change app homologation (allowlist, Intune/publisher rules). */
	public const MANAGE_APPS_ROLES = [
		'62e90394-69f5-4237-9190-012177145e10', // Global Administrator
		'3a2c62db-5318-420d-8d74-23affee5d9d5', // Intune Administrator
		'194ae4cb-b126-40b2-bd5b-6091b380977d', // Security Administrator
	];

	/** "Revoke sessions" in Entra ID after this portal session was issued (60 s clock tolerance). */
	private static function revoked_in_entra( array $auth, array $session ): bool {
		$from = (int) ( $auth['valid_from'] ?? 0 );
		return $from > 0 && (int) ( $session['issued_at'] ?? 0 ) > 0 && $from > (int) $session['issued_at'] + 60;
	}

	/** Ends the session of someone the tenant no longer lets in, and says why. */
	private static function end_session( array $auth, array $session, array $details = [] ): WP_Error {
		$allowed = (bool) $auth['allowed'];
		$ended   = 'access_expired' === ( $auth['code'] ?? '' );
		Audit::log( $allowed ? 'session_revoked_entra' : 'session_revoked_role', $session['tenant_id'], $session['upn'], $details + ( $ended ? [ 'reason' => 'access_expired' ] : [] ) );
		Session::destroy();
		$said = match ( true ) {
			$allowed => 'Suas sessões foram revogadas no Entra ID. Entre novamente.',
			$ended   => 'O acesso adicional da sua conta a este portal terminou. Peça a um Global Administrator ou Privileged Role Administrator para renová-lo.',
			default  => 'Sua conta ou função de diretório não permite mais o acesso. Entre novamente.',
		};
		return new WP_Error( 'j365_unauthenticated', $said, [ 'status' => 401 ] );
	}

	/** @param array $roles [['id' => templateId, 'name' => …]] */
	public static function has_role( array $roles, array $allowed ): bool {
		foreach ( $roles as $r ) {
			if ( in_array( strtolower( (string) ( $r['id'] ?? '' ) ), $allowed, true ) ) {
				return true;
			}
		}
		return false;
	}

	public static function capabilities( array $roles ): array {
		return [
			'manageBrand'     => self::has_role( $roles, self::MANAGE_BRAND_ROLES ),
			'manageAccess'    => self::has_role( $roles, self::MANAGE_ACCESS_ROLES ),
			'manageApps'      => self::has_role( $roles, self::MANAGE_APPS_ROLES ),
			'updateTenantApp' => self::has_role( $roles, array_keys( Settings::CONNECT_ROLES ) ),
		];
	}

	/**
	 * Changes always re-verify the directory roles live in the user's tenant (no 15-minute grace):
	 * readers, extra users and a consenter whose role was removed cannot change anything.
	 */
	public function authorize_change( WP_REST_Request $request ) {
		$ok = $this->authorize( $request );
		if ( true !== $ok ) {
			return $ok;
		}
		$s    = Session::current();
		$auth = Authorization::evaluate( $s['tenant_id'], $s['user_oid'], $s['upn'], $s['tenant'] );
		if ( ! empty( $auth['graph_error'] ) ) {
			if ( 401 === (int) ( $auth['graph_status'] ?? 0 ) && Settings::per_tenant() ) {
				return new WP_Error( 'j365_token', 'Renovando a autorização da Microsoft…', [ 'status' => 401, 'reason' => 'refused' ] );
			}
			return new WP_Error( 'j365_role_check', 'Não foi possível confirmar sua função no Entra ID agora. Tente novamente.', [ 'status' => 503 ] );
		}
		if ( ! $auth['allowed'] || self::revoked_in_entra( $auth, $s ) ) {
			return self::end_session( $auth, $s, [ 'on' => 'change' ] );
		}
		Session::refresh_roles( $auth['roles'] );
		return true;
	}

	private function forbid_change( string $what ): WP_Error {
		return new WP_Error( 'j365_forbidden', $what, [ 'status' => 403 ] );
	}

	/** An additional person asked for something outside the profile an administrator gave them. */
	private function outside_profile(): WP_Error {
		return new WP_Error( 'j365_outside_profile', 'O seu acesso a este portal não inclui esta área. Um Global Administrator ou Privileged Role Administrator pode ajustar o seu perfil em Configurações → Acesso adicional.', [ 'status' => 403 ] );
	}

	/** Null when the job is of an area this session reaches. Only a limited profile pays for the lookup. */
	private function job_outside_profile( string $job_id, array $s ): ?WP_Error {
		$access = Access::of( $s );
		if ( $access['full'] ) {
			return null;
		}
		$row = Jobs::get( $job_id, $s, false );
		return $row && ! Access::can_report( $access, (string) $row['job_type'] ) ? $this->outside_profile() : null;
	}

	private function session(): array {
		return Session::current();
	}

	private function error( \Throwable $e ): WP_Error {
		if ( $e instanceof Graph_Throttled ) {
			// Asked from a click, not from a report that can wait: say so now, and let the person repeat it.
			return new WP_Error( 'j365_busy', 'O Microsoft Graph não respondeu a tempo. Tente de novo em instantes.', [ 'status' => 503, 'retry_after' => $e->retry_after ] );
		}
		if ( $e instanceof Graph_Exception && 'j365_token' === $e->graph_code() ) {
			// The browser renews the admin's delegated token and repeats the call (per-tenant model).
			return new WP_Error( 'j365_token', $e->getMessage(), [ 'status' => 401 ] );
		}
		$status = $e instanceof \InvalidArgumentException ? 400 : ( $e instanceof Graph_Exception && $e->getCode() >= 400 && $e->getCode() < 600 ? $e->getCode() : 500 );
		// A refusal of Microsoft is not one of the portal: 401 and 403 here would end the session on the screen.
		$data    = [ 'status' => in_array( $status, [ 401, 403 ], true ) ? 424 : $status ];
		$message = $e->getMessage();
		if ( $e instanceof Graph_Exception ) {
			$data['failure'] = $e->report_issue();
			if ( 'job_capacity' === $e->graph_code() ) {
				$data['retry_after'] = 10; // a place is free as soon as one of the person's reports ends
			}
		} elseif ( Jobs::explains( $e ) ) {
			$data['failure'] = [ 'kind' => 'explained' ];
		} else {
			// A message of PHP itself (a TypeError, for one) names files of the server: it stays here. Its
			// class and line go to the audit log, where the operator finds them by the time of the failure.
			$trace = Telemetry::trace( $e );
			Telemetry::emit( 'request_error', $trace );
			$s = Session::current();
			if ( $s && Rate_Limiter::allow( 'request-error:' . $s['tenant_id'], 20, 300 ) ) {
				Audit::log( 'request_error', $s['tenant_id'], $s['upn'], $trace );
			}
			$message = 'O portal encontrou um erro ao atender este pedido. Tente novamente; se repetir, informe o horário ao operador do portal.';
		}
		return new WP_Error( 'j365_error', $message, $data );
	}

	public const MANAGE_BRAND_ROLES = [
		'62e90394-69f5-4237-9190-012177145e10', // Global Administrator
		'92ed04bf-c94a-4b82-9729-b799a7a4c178', // Organizational Branding Administrator
	];

	public function tenant_logo( WP_REST_Request $request ): WP_REST_Response {
		return new WP_REST_Response( Tenant_Logo::resolve( $this->session()['tenant_id'], (string) $request->get_header( 'x-j365-lang' ) ) );
	}

	public function configure_tenant_logo( WP_REST_Request $request ) {
		$s = $this->session();
		if ( ! self::has_role( $s['roles'], self::MANAGE_BRAND_ROLES ) ) {
			return $this->forbid_change( 'Somente administradores da marca ou administradores globais podem alterar o logotipo deste tenant.' );
		}
		$remove = 'DELETE' === $request->get_method();
		if ( $remove ) {
			Tenant_Logo::forget( $s['tenant_id'] );
		} else {
			$body = $request->get_json_params();
			if ( ! is_string( $body['data'] ?? null ) || ! Tenant_Logo::configure( $s['tenant_id'], $body['data'] ) ) {
				return new WP_Error( 'j365_logo', 'Não foi possível salvar o logotipo. Use PNG ou JPEG de até 64 KiB e 512 × 512 pixels.', [ 'status' => 400 ] );
			}
		}
		Audit::log( 'tenant_settings', $s['tenant_id'], $s['upn'], [ 'changed' => [ $remove ? 'brand_removed' : 'brand_saved' ] ] );
		return new WP_REST_Response( [ 'configured' => ! $remove ] );
	}

	public function identity_history_status() {
		$s = $this->session();
		if ( ! Access::has_area( Access::of( $s ), 'security' ) ) {
			return $this->outside_profile();
		}
		return new WP_REST_Response( Identity_History::status( $s['tenant_id'] ) );
	}

	public function identity_history_change( WP_REST_Request $request ) {
		$s = $this->session();
		if ( ! self::has_role( $s['roles'], self::MANAGE_ACCESS_ROLES ) ) {
			return $this->forbid_change( 'Somente um administrador global ou de funções privilegiadas pode alterar o histórico do tenant.' );
		}
		$args = $request->get_json_params();
		if ( is_array( $args ) && [ 'scheduled' ] === array_keys( $args ) && is_bool( $args['scheduled'] ) ) {
			if ( ! Identity_Score_Schedule::change( $s['tenant_id'], $args['scheduled'] ) ) {
				return $this->forbid_change( 'O agendamento requer histórico ativo e permissão de aplicativo para ler as recomendações neste tenant.' );
			}
			return $this->identity_history_status();
		}
		if ( ! is_array( $args ) || [ 'enabled' ] !== array_keys( $args ) || ! is_bool( $args['enabled'] ) ) {
			return new WP_Error( 'j365_history_input', 'Opção de histórico inválida.', [ 'status' => 400 ] );
		}
		if ( $args['enabled'] && ! in_array( 'identityscore', Settings::active_reports(), true ) ) {
			return $this->forbid_change( 'Habilite o módulo Identity Score antes de ativar o histórico.' );
		}
		$ok = $args['enabled'] ? Identity_History::enable( $s['tenant_id'] ) : Identity_History::disable( $s['tenant_id'] );
		if ( ! $ok ) {
			return new WP_Error( 'j365_history_write', 'Não foi possível alterar o histórico do tenant.', [ 'status' => 503 ] );
		}
		return $this->identity_history_status();
	}

	public function me(): WP_REST_Response {
		$s      = $this->session();
		$tenant = $s['tenant'];
		$you    = '' !== (string) ( $tenant['consented_by'] ?? '' ) && hash_equals( (string) $tenant['consented_by'], Privacy::uid( $s['upn'] ) );
		$access = Access::of( $s );
		$can    = self::capabilities( $s['roles'] );
		$apps   = Report_Identity::reports( $s );
		$hidden = array_diff( Report_Identity::exclusive( $s['tenant_id'] ), $apps );
		return new WP_REST_Response(
			[
				'user'     => [ 'oid' => $s['user_oid'], 'upn' => $s['upn'], 'name' => $s['display_name'], 'roles' => $s['roles'], 'can' => $can, 'access' => Access::public_view( $access ) ],
				'tenant'   => [
					'id'             => $s['tenant_id'],
					'name'           => (string) ( $s['org']['name'] ?? '' ),
					'domain'         => (string) ( $s['org']['domain'] ?? '' ),
					'consentedAt'    => $tenant['consented_at'],
					'consentedByYou' => $you,
					'settings'       => Tenant_Repository::public_settings( $tenant, $can['manageAccess'], $s['upn'], Access::can_report( $access, 'licensing' ) ),
					'app'            => Settings::per_tenant() ? [ 'clientId' => Tenant_Repository::client_id( $tenant ) ] : null,
				],
				'defaults' => [
					'inactive_days'     => (int) Settings::get( 'inactive_days', 90 ),
					'stale_device_days' => (int) Settings::get( 'stale_device_days', 90 ),
				],
				'privacy'  => [
					'auditDays'       => Audit::retention_days(),
					'jobTtlMinutes'   => (int) ( Jobs::TTL / MINUTE_IN_SECONDS ),
					'roleCheckMinutes' => (int) ( Session::ROLE_RECHECK / MINUTE_IN_SECONDS ),
				],
				'session'  => [ 'expiresAt' => $s['expires_at'], 'idleMinutes' => Session::idle_minutes() ],
				'reports'  => Access::reports( $access, array_values( array_diff( Settings::active_reports(), $hidden ) ) ),
				'modules'  => Settings::enabled_modules(),
				'actions'  => Action_Auth::status( $s ),
				'permissions' => self::permission_status( $s['tenant_id'], $apps ),
			]
		);
	}

	public function start_report( WP_REST_Request $request ) {
		$s      = $this->session();
		$type   = sanitize_key( $request['type'] );
		$body   = (array) ( $request->get_json_params() ?: [] );
		$params = is_array( $body['params'] ?? null ) ? $body['params'] : [];
		if ( ! Access::can_report( Access::of( $s ), $type ) ) {
			// Only a report that exists is written down, and a person who insists does not fill the log.
			if ( isset( Jobs::registry()[ $type ] ) && Rate_Limiter::allow( 'report-denied:' . $s['tenant_id'], 20, 300 ) ) {
				Audit::log( 'report_denied', $s['tenant_id'], $s['upn'], [ 'report' => $type ] );
			}
			return $this->outside_profile();
		}
		try {
			$request_id = $body['request_id'] ?? '';
			if ( ! is_string( $request_id ) ) {
				throw new \InvalidArgumentException( 'Identificador de solicitação inválido.' );
			}
			return new WP_REST_Response( Jobs::start( $s, $type, $params, false, $request_id ) );
		} catch ( \Throwable $e ) {
			return $this->error( $e );
		}
	}

	public function run_job( WP_REST_Request $request ) {
		$s = $this->session();
		// A profile narrowed while a report was being read stops the reading as well.
		$denied = $this->job_outside_profile( (string) $request['id'], $s );
		if ( $denied ) {
			return $denied;
		}
		try {
			return new WP_REST_Response( Jobs::run( (string) $request['id'], $s, '1' === (string) $request->get_header( 'x-j365-report-only' ), true === $request->get_param( 'resume' ) ) );
		} catch ( \Throwable $e ) {
			return $this->error( $e );
		}
	}

	public function list_report_jobs() {
		try {
			$s      = $this->session();
			$access = Access::of( $s );
			return new WP_REST_Response( [ 'jobs' => array_values( array_filter( Jobs::reports_for_session( $s ), static fn( $job ) => Access::can_report( $access, (string) $job['type'] ) ) ) ] );
		} catch ( \Throwable $e ) {
			return $this->error( $e );
		}
	}

	public function discard_report_job( WP_REST_Request $request ) {
		try {
			if ( Jobs::discard_report( (string) $request['id'], $this->session() ) ) {
				return new WP_REST_Response( [ 'discarded' => true ] );
			}
			return new WP_Error( 'j365_not_found', 'Relatório indisponível nesta sessão.', [ 'status' => 404 ] );
		} catch ( \Throwable $e ) {
			return $this->error( $e );
		}
	}

	public function job_result( WP_REST_Request $request ) {
		$s      = $this->session();
		$denied = $this->job_outside_profile( (string) $request['id'], $s );
		if ( $denied ) {
			return $denied;
		}
		$result = Jobs::result( (string) $request['id'], $s, '1' === (string) $request->get_header( 'x-j365-report-only' ) );
		if ( null === $result ) {
			return new WP_Error( 'j365_not_ready', 'O resultado já foi entregue a outra aba, foi descartado ou expirou. Gere o relatório novamente.', [ 'status' => 404, 'failure' => [ 'kind' => 'explained' ] ] );
		}
		return new WP_REST_Response( $result );
	}

	public function allowlist_get() {
		$s     = $this->session();
		if ( ! Access::has_area( Access::of( $s ), 'devices' ) ) {
			return $this->outside_profile();
		}
		$me    = Privacy::uid( $s['upn'] );
		$rules = array_map(
			function ( $r ) use ( $me ) {
				$r['created_by'] = ( '' !== (string) $r['created_by'] && hash_equals( Privacy::uid( (string) $r['created_by'] ), $me ) ) ? 'you' : '';
				return $r;
			},
			Allowlist_Repository::all( $s['tenant_id'] )
		);
		return new WP_REST_Response( [ 'rules' => $rules ] );
	}

	public function allowlist_add( WP_REST_Request $request ) {
		$s = $this->session();
		if ( ! self::has_role( $s['roles'], self::MANAGE_APPS_ROLES ) ) {
			return $this->forbid_change( 'Somente Global Administrator, Intune Administrator ou Security Administrator (atribuição ativa) podem homologar aplicativos.' );
		}
		try {
			$rule = Allowlist_Repository::add( $s['tenant_id'], (array) ( $request->get_json_params() ?: [] ), $s['upn'] );
			$rule['created_by'] = 'you';
			return new WP_REST_Response( [ 'rule' => $rule ], 201 );
		} catch ( \Throwable $e ) {
			return $this->error( $e );
		}
	}

	public function allowlist_delete( WP_REST_Request $request ) {
		$s  = $this->session();
		if ( ! self::has_role( $s['roles'], self::MANAGE_APPS_ROLES ) ) {
			return $this->forbid_change( 'Somente Global Administrator, Intune Administrator ou Security Administrator (atribuição ativa) podem homologar aplicativos.' );
		}
		$ok = Allowlist_Repository::remove( $s['tenant_id'], (int) $request['id'], $s['upn'] );
		return $ok ? new WP_REST_Response( [ 'deleted' => true ] ) : new WP_Error( 'j365_not_found', 'Regra não encontrada.', [ 'status' => 404 ] );
	}

	/**
	 * Tenant preferences. Additional people are stored only as keyed pseudonyms, each with the profile an
	 * administrator gave it (Access): extra_users_add and extra_users_remove (UPN lists),
	 * extra_users_remove_ids and extra_users_update (entries of the list), extra_users_clear (bool), and
	 * extra_access, the profile for what is added or updated.
	 */
	public function tenant_settings( WP_REST_Request $request ) {
		$s       = $this->session();
		$body    = (array) ( $request->get_json_params() ?: [] );
		$tenant  = Tenant_Repository::get( $s['tenant_id'] );
		$patch   = [];
		$changed = [];
		foreach ( [ 'auto_approve_intune_apps', 'trust_microsoft_publisher', 'recognize_windows_components' ] as $k ) {
			if ( array_key_exists( $k, $body ) ) {
				$patch[ $k ] = (bool) $body[ $k ];
				$changed[]   = $k;
			}
		}
		if ( $changed && ! self::has_role( $s['roles'], self::MANAGE_APPS_ROLES ) ) {
			return $this->forbid_change( 'Somente Global Administrator, Intune Administrator ou Security Administrator (atribuição ativa) podem alterar as regras de homologação.' );
		}
		$list_change    = ! empty( $body['extra_users_clear'] ) || isset( $body['extra_users_add'] ) || isset( $body['extra_users_remove'] ) || isset( $body['extra_users_remove_ids'] ) || isset( $body['extra_users_update'] );
		$touches_access = $list_change || isset( $body['actions_scope'] );
		if ( isset( $body['actions_scope'] ) ) {
			if ( ! in_array( (string) $body['actions_scope'], Tenant_Repository::ACTION_SCOPES, true ) ) {
				return new WP_Error( 'j365_bad_request', 'Valor inválido para quem pode executar ações.', [ 'status' => 400 ] );
			}
			$patch['actions_scope'] = (string) $body['actions_scope'];
			$changed[]              = 'actions_scope:' . $patch['actions_scope'];
		}
		if ( $touches_access && ! self::has_role( $s['roles'], self::MANAGE_ACCESS_ROLES ) ) {
			return $this->forbid_change( 'Somente Global Administrator ou Privileged Role Administrator (atribuição ativa) podem liberar acesso a outros usuários ou mudar quem executa ações.' );
		}
		$details = [];
		if ( $list_change ) {
			$change = array_filter( [
				'clear'      => ! empty( $body['extra_users_clear'] ),
				'remove_ids' => $body['extra_users_remove_ids'] ?? null,
				'update'     => $body['extra_users_update'] ?? null,
			], static fn( $v ) => null !== $v && false !== $v ) + [ 'by' => $s['upn'] ];
			$typed  = [ 'add' => self::typed( $body['extra_users_add'] ?? null ), 'remove' => self::typed( $body['extra_users_remove'] ?? null ) ];
			foreach ( $typed as $addresses ) {
				if ( $addresses && $addresses['invalid'] ) {
					return new WP_Error( 'j365_bad_request', 'Há endereços inválidos na lista. Confira e tente de novo: nenhum acesso foi alterado.', [ 'status' => 400, 'addresses' => $addresses['invalid'] ] );
				}
			}
			if ( $typed['add'] && count( $typed['add']['valid'] ) > Access::MAX_AT_ONCE ) {
				return new WP_Error( 'j365_bad_request', 'Libere no máximo 20 endereços por vez.', [ 'status' => 400 ] );
			}
			if ( $typed['add'] || isset( $change['update'] ) ) {
				// A front-end older than profiles sends none: reading of every area, and nothing else.
				$change['profile'] = $body['extra_access'] ?? [ 'areas' => [ '*' ] ];
			}
			try {
				if ( $typed['add'] ) {
					// The tenant's directory says which account each address is: the access follows the
					// account, so it does not pass to whoever gets the address later.
					$found = self::accounts( $s['tenant_id'], $typed['add']['valid'] );
					if ( $found['unknown'] ) {
						return new WP_Error( 'j365_not_found', 'Estas contas não foram encontradas no diretório deste tenant. Nenhum acesso foi alterado.', [ 'status' => 404, 'addresses' => $found['unknown'] ] );
					}
					$change['add'] = $found['accounts'];
				}
				if ( $typed['remove'] ) {
					// An entry made before 3.0.1 is found by a name of the account, the others by the account itself.
					$gone                      = self::accounts( $s['tenant_id'], $typed['remove']['valid'] )['accounts'];
					$change['remove']          = array_merge( $typed['remove']['valid'], ...array_column( $gone, 'names' ) );
					$change['remove_accounts'] = array_column( $gone, 'oid' );
				}
				$list = Access::change( $tenant ?? [], $change );
			} catch ( \InvalidArgumentException $e ) {
				return new WP_Error( 'j365_bad_request', $e->getMessage(), [ 'status' => 400 ] );
			} catch ( Graph_Exception | Graph_Throttled $e ) {
				return $this->error( $e );
			}
			if ( $list['changed'] ) {
				$patch['extra_users']  = $list['extra_users'];
				$patch['extra_access'] = $list['extra_access'];
				$changed               = array_merge( $changed, $list['changed'] );
				if ( isset( $change['profile'] ) ) {
					$profile = Access::clean( $change['profile'] );
					$details = [ 'areas' => $profile['areas'], 'actions' => $profile['actions'], 'audit' => $profile['audit'], 'until' => $profile['until'] ];
				}
				// Which entries (their names in the list, which say nothing about the person) and whether
				// the administrator let their own account in: a role held for an hour can leave an access behind.
				$details['entries'] = $list['entries'];
				$details['people']  = count( $list['extra_users'] );
				if ( in_array( strtolower( (string) $s['user_oid'] ), array_column( (array) ( $change['add'] ?? [] ), 'oid' ), true ) ) {
					$details['self'] = true;
				}
			}
		}
		$shown = static fn() => Tenant_Repository::public_settings( Tenant_Repository::get( $s['tenant_id'] ) ?? [], self::has_role( $s['roles'], self::MANAGE_ACCESS_ROLES ), $s['upn'], Access::can_report( Access::of( $s ), 'licensing' ) );
		if ( array_key_exists( License_Pricing::KEY, $body ) ) {
			// Unit prices and the class of each product, typed by the organization (Microsoft Graph has no
			// price list). The audit says how many entries changed: never a price, never a product.
			if ( ! self::has_role( $s['roles'], self::MANAGE_ACCESS_ROLES ) ) {
				return $this->forbid_change( 'Somente Global Administrator ou Privileged Role Administrator (atribuição ativa) podem registrar preços e classificar as licenças.' );
			}
			try {
				$pricing = License_Pricing::change( $tenant, $body[ License_Pricing::KEY ] );
			} catch ( \InvalidArgumentException $e ) {
				return new WP_Error( 'j365_bad_request', $e->getMessage(), [ 'status' => 400 ] );
			}
			if ( $pricing['count'] ) {
				$patch[ License_Pricing::KEY ] = $pricing['value'];
				$changed[]                    = License_Pricing::KEY;
				$details['count']             = $pricing['count'];
			} elseif ( ! $patch ) {
				return new WP_REST_Response( [ 'settings' => $shown() ] ); // what was sent is what is stored: nothing to write
			}
		}
		if ( ! $patch ) {
			return new WP_Error( 'j365_bad_request', $list_change ? 'Nenhum acesso da lista corresponde ao que foi informado.' : 'Nenhuma configuração válida informada.', [ 'status' => $list_change ? 404 : 400 ] );
		}
		// Written only over the settings this request read: two administrators changing them at once
		// never undo each other's change without noticing.
		if ( null === Tenant_Repository::update_settings( $s['tenant_id'], $patch, (int) ( $tenant['settings']['_rev'] ?? 0 ) ) ) {
			return new WP_Error( 'j365_conflict', 'As configurações deste tenant mudaram enquanto você editava, ou não puderam ser gravadas. Recarregue a página e tente de novo.', [ 'status' => 409 ] );
		}
		Audit::log( 'tenant_settings', $s['tenant_id'], $s['upn'], [ 'changed' => $changed ] + $details );
		return new WP_REST_Response( [ 'settings' => $shown() ] );
	}

	/**
	 * Addresses an administrator typed, apart: the ones that are addresses and the ones that are not.
	 * Null when the request brought no such list.
	 *
	 * @return array{valid: string[], invalid: string[]}|null
	 */
	private static function typed( $list ): ?array {
		if ( ! is_array( $list ) ) {
			return null;
		}
		$out = [ 'valid' => [], 'invalid' => [] ];
		foreach ( $list as $item ) {
			$text = trim( (string) ( is_scalar( $item ) ? $item : '' ) );
			if ( '' === $text ) {
				continue;
			}
			$address = Access::address( $text );
			if ( '' === $address ) {
				$out['invalid'][] = mb_substr( $text, 0, 120 );
			} elseif ( ! in_array( $address, $out['valid'], true ) ) {
				$out['valid'][] = $address;
			}
		}
		return $out;
	}

	/**
	 * The accounts behind addresses, as the tenant's directory knows them: by sign-in name or, for a
	 * guest, by the address of the home organization. "names" are the names an entry made before 3.0.1
	 * may be under: it was made with the sign-in name, which may not be the address typed now.
	 *
	 * @return array{accounts: array<int, array{upn:string, oid:string, guest:bool, names:string[]}>, unknown: string[]}
	 * @throws Graph_Exception
	 */
	private static function accounts( string $tenant_id, array $addresses ): array {
		$graph = ( new Graph_Client( $tenant_id ) )->within( 20 );
		$out   = [ 'accounts' => [], 'unknown' => [] ];
		foreach ( $addresses as $address ) {
			$quoted = str_replace( "'", "''", $address );
			$found  = (array) ( $graph->get( '/v1.0/users?$filter=' . rawurlencode( "userPrincipalName eq '{$quoted}' or mail eq '{$quoted}'" ) . '&$select=id,userPrincipalName,userType&$top=5' )['value'] ?? [] );
			// The sign-in name is unique; a mail address may, rarely, be on two accounts.
			$named  = array_values( array_filter( $found, static fn( $u ) => strtolower( (string) ( $u['userPrincipalName'] ?? '' ) ) === $address ) );
			$one    = 1 === count( $named ) ? $named[0] : ( 1 === count( $found ) ? $found[0] : null );
			$oid    = strtolower( (string) ( $one['id'] ?? '' ) );
			if ( '' === Access::account_uid( $oid ) ) {
				$out['unknown'][] = $address;
				continue;
			}
			$out['accounts'][] = [
				'upn'   => $address,
				'oid'   => $oid,
				'guest' => 'guest' === strtolower( (string) ( $one['userType'] ?? '' ) ),
				'names' => array_values( array_unique( array_filter( [ $address, Access::address( (string) ( $one['userPrincipalName'] ?? '' ) ) ] ) ) ),
			];
		}
		return $out;
	}

	/** What the tenant approved vs what the enabled modules need (banner + locked reports in the UI). */
	private static function permission_status( string $tenant_id, array $apps = [] ): array {
		try {
			$c = Token_Service::consent_state( $tenant_id, false );
		} catch ( \Throwable $e ) {
			return [ 'state' => 'error', 'missing' => [], 'blocked' => [], 'applicationReports' => $apps ];
		}
		return [
			'state'      => $c['state'],
			'missing'    => 'error' === $c['state'] ? [] : $c['missing'],
			'blocked'    => 'error' === $c['state'] ? [] : array_values( array_diff( Settings::reports_for_permissions( $c['missing'] ), $apps ) ),
			'applicationReports' => $apps,
			// What each missing permission is for, so that the request for it can say so.
			'details'    => 'error' === $c['state'] ? [] : array_map( [ Settings::class, 'describe_permission' ], $c['missing'] ),
			// Per-tenant model: missing permissions are fixed by "Atualizar o aplicativo" (connect flow).
			'approveUrl' => Settings::per_tenant() ? Spa_Auth::connect_url( $tenant_id ) : add_query_arg( [ 't' => $tenant_id ], Request::route_url( 'consent/start' ) ),
			'mode'       => Settings::per_tenant() ? 'per_tenant' : 'multi',
		];
	}

	public function actions_status(): WP_REST_Response {
		return new WP_REST_Response( [ 'actions' => Action_Auth::status( $this->session() ) ] );
	}

	/**
	 * Null when this session may use the action; else the answer that says why not.
	 *
	 * @param string $role What to say when a role is what is missing.
	 */
	private static function action_refused( array $s, string $cap, string $role ): ?WP_Error {
		$why = Action_Auth::refusal( $s, $cap );
		if ( '' === $why ) {
			return null;
		}
		return 'disabled' === $why
			? new WP_Error( 'j365_action_disabled', Action_Auth::MESSAGES['disabled'], [ 'status' => 404 ] )
			: new WP_Error( 'j365_forbidden', 'forbidden' === $why ? $role : Action_Auth::MESSAGES[ $why ], [ 'status' => 403 ] );
	}

	/**
	 * Starts an action job. Requires: actions module on, an allowed Entra role (checked live by the
	 * permission callback) and a delegated authorization from the popup (428 asks the browser for it).
	 */
	public function action_start( WP_REST_Request $request ) {
		$s       = $this->session();
		$cap     = (string) $request['cap'];
		$refused = self::action_refused( $s, $cap, 'Esta ação requer uma destas funções (atribuição ativa): ' . implode( ', ', Action_Auth::role_names( $cap ) ) . '. Um Global Administrator pode liberar o uso com o RBAC do Intune/Exchange em Configurações → Ações.' );
		if ( $refused ) {
			return $refused;
		}
		// The delegated token must outlast the whole job (it is never refreshed in the background).
		$body = (array) ( $request->get_json_params() ?: [] );
		if ( 'intune' === $cap ) {
			$what  = Actions\Device_Sync::action_key( (string) ( $body['action'] ?? 'sync' ) );
			$count = min( Actions\Device_Sync::MAX, count( (array) ( $body['devices'] ?? [] ) ) );
			$need  = 90 + Actions\Device_Sync::estimate( $count );
		} else {
			$what  = Actions\Mailbox_Archive::op_key( (string) ( $body['op'] ?? 'enable' ) );
			$count = min( Actions\Mailbox_Archive::MAX, count( (array) ( $body['mailboxes'] ?? [] ) ) );
			$need  = 90 + Actions\Mailbox_Archive::estimate( $count, ! empty( $body['autoExpand'] ), ! array_key_exists( 'mfa', $body ) || ! empty( $body['mfa'] ), $what );
		}
		if ( '' === $what ) {
			return new WP_Error( 'j365_error', 'Ação desconhecida.', [ 'status' => 400 ] );
		}
		// Classic model: the stored token must outlast the job. Per-tenant model: the browser renews the
		// delegated token before every step, so only a valid token with the right scope is required.
		$need = Settings::per_tenant() ? 60 : min( 3000, $need );
		if ( Action_Token::remaining( $s, $cap ) < $need ) {
			return new WP_Error( 'j365_action_auth', 'Autorize a ação com a sua conta Microsoft.', [ 'status' => 428, 'need' => $need ] );
		}
		$type = 'intune' === $cap ? 'act_sync' : 'act_archive';
		try {
			// The request names itself (request_id): when it arrives twice, the second gets the job of the first.
			$request_id = $body['request_id'] ?? '';
			if ( ! is_string( $request_id ) ) {
				throw new \InvalidArgumentException( 'Identificador de solicitação inválido.' );
			}
			$job = Jobs::start( $s, $type, $body, true, $request_id );
		} catch ( \Throwable $e ) {
			return $this->error( $e );
		}
		if ( empty( $job['repeated'] ) ) {
			Audit::log( 'action_started', $s['tenant_id'], $s['upn'], [ 'cap' => $cap, 'action' => $what, 'count' => $count, 'autoExpand' => ! empty( $body['autoExpand'] ) ] );
		}
		return new WP_REST_Response( $job );
	}

	/**
	 * Shows (or conceals again) user, group and site names in this tenant's Microsoft 365 usage reports:
	 * PATCH /admin/reportSettings with the signed-in admin's delegated token (ReportSettings.ReadWrite.All).
	 * Tenant-wide privacy setting of the Microsoft 365 admin center — Microsoft audits the change too
	 * (UpdatedCFRPrivacySettings). Synchronous: one call, no job.
	 */
	public function report_names( WP_REST_Request $request ) {
		$body = (array) ( $request->get_json_params() ?: [] );
		// Explicit intent only: a missing or malformed value never reveals names by default.
		if ( ! isset( $body['conceal'] ) || ! is_bool( $body['conceal'] ) ) {
			return new WP_Error( 'j365_error', 'Parâmetro inválido.', [ 'status' => 400 ] );
		}
		$out = self::apply_report_names( $this->session(), $body['conceal'] );
		return $out instanceof WP_Error ? $out : new WP_REST_Response( $out );
	}

	/** @return array|WP_Error ['ok' => true, 'concealed' => bool] */
	public static function apply_report_names( array $s, bool $conceal ) {
		$cap     = 'reports';
		$refused = self::action_refused( $s, $cap, 'Esta configuração do tenant só pode ser alterada por um Global Administrator (atribuição ativa).' );
		if ( $refused ) {
			return $refused;
		}
		$token = Action_Token::get( $s, $cap );
		if ( ! $token || Action_Token::remaining( $s, $cap ) < 30 ) {
			return new WP_Error( 'j365_action_auth', 'Autorize a ação com a sua conta Microsoft.', [ 'status' => 428, 'need' => 60 ] );
		}
		// Someone is waiting for this click: a pause asked by Microsoft is told at once, not slept through.
		$graph = ( new Graph_Client( $s['tenant_id'], $token ) )->within( 20 );
		try {
			$graph->patch( '/v1.0/admin/reportSettings', [ 'displayConcealedNames' => $conceal ] );
		} catch ( Graph_Throttled $e ) {
			// Refused before it ran: nothing changed, and repeating it is safe.
			Audit::log( 'report_names_failed', $s['tenant_id'], $s['upn'], [ 'conceal' => $conceal, 'status' => $e->getCode() ] );
			return new WP_Error( 'j365_busy', 'O Microsoft Graph não respondeu a tempo. Tente de novo em instantes.', [ 'status' => 503, 'retry_after' => $e->retry_after ] );
		} catch ( Graph_Exception $e ) {
			Audit::log( 'report_names_failed', $s['tenant_id'], $s['upn'], [ 'conceal' => $conceal, 'status' => $e->getCode() ] );
			if ( 'action_token_expired' === $e->graph_code() ) {
				return new WP_Error( 'j365_action_auth', 'Autorize a ação com a sua conta Microsoft.', [ 'status' => 428, 'need' => 60 ] );
			}
			$msg = 403 === $e->getCode() ? 'A Microsoft recusou a alteração: sua conta precisa da função Global Administrator ativa.' : $e->getMessage();
			return new WP_Error( 'j365_error', $msg, [ 'status' => 403 === $e->getCode() ? 424 : 502 ] );
		}
		// The change is done; reading it back only confirms it (a failed read is not a failed change).
		try {
			$now = $graph->get( '/v1.0/admin/reportSettings' );
		} catch ( \Throwable $e ) {
			$now = [];
		}
		$concealed = array_key_exists( 'displayConcealedNames', $now ) ? (bool) $now['displayConcealedNames'] : $conceal;
		Audit::log( $concealed ? 'report_names_concealed' : 'report_names_shown', $s['tenant_id'], $s['upn'] );
		return [ 'ok' => true, 'concealed' => $concealed ];
	}

	public function audit( WP_REST_Request $request ) {
		$s = $this->session();
		if ( empty( Access::of( $s )['audit'] ) ) {
			return $this->outside_profile();
		}
		$filters = [];
		foreach ( [ 'after', 'until', 'cursor' ] as $key ) {
			$value = $request->get_param( $key ) ?? '0';
			if ( ! is_scalar( $value ) || ! ctype_digit( (string) $value ) || strlen( (string) $value ) > ( 'cursor' === $key ? 18 : 10 ) ) {
				return new WP_Error( 'invalid_filter', 'Filtro de auditoria inválido.', [ 'status' => 400 ] );
			}
			$filters[ $key ] = (int) $value;
		}
		$filters['actor'] = $request->get_param( 'actor' ) ?? '';
		$filters['action'] = $request->get_param( 'action' ) ?? '';
		if ( ! in_array( $filters['actor'], [ '', 'you', 'other', 'system' ], true ) ||
			! is_string( $filters['action'] ) || ! preg_match( '/^[a-z0-9_]{0,60}$/D', $filters['action'] ) ||
			( $filters['until'] && $filters['after'] >= $filters['until'] ) ) {
			return new WP_Error( 'invalid_filter', 'Filtro de auditoria inválido.', [ 'status' => 400 ] );
		}
		$page = Audit::for_tenant( $s['tenant_id'], Privacy::uid( $s['upn'] ), $filters );
		return new WP_REST_Response( $page + [ 'retentionDays' => Audit::retention_days() ] );
	}
}
