<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Optional confidential client for specific read jobs. The interactive app, session checks
 * and actions keep their existing identities. Selection uses only the server-side session
 * and an operator-maintained constant, never a credential or an app ID from a request.
 */
final class Report_Identity {
	private const GUID = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/D';

	/** Narrower grants than the defaults, for operators provisioning only selected reads. */
	private const READ_ROLES = [
		'User.Read.All', 'GroupMember.Read.All', 'Group.Read.All', 'Member.Read.Hidden',
		'Device.Read.All', 'Organization.Read.All', 'LicenseAssignment.Read.All', 'Domain.Read.All',
		'RoleManagement.Read.Directory', 'RoleEligibilitySchedule.Read.Directory', 'RoleAssignmentSchedule.Read.Directory',
		'Policy.Read.AuthenticationMethod',
	];

	/** Request-local only. No token is part of a job, session, option or transient. */
	private static array $tokens = [];

	private function __construct(
		private readonly string $tenant,
		private readonly string $client,
		private readonly array $sources, // names of local environment variables only
		private readonly string $reader,
		private readonly string $report
	) {}

	private static function id( mixed $value ): string {
		$id = is_string( $value ) ? strtolower( $value ) : '';
		return preg_match( self::GUID, $id ) && '00000000-0000-0000-0000-000000000000' !== $id ? $id : '';
	}

	/** Reject the entire entry on unknown fields, a wildcard, an action or a malformed list. */
	private static function entry( mixed $raw ): ?array {
		if ( ! is_array( $raw ) || array_diff( array_keys( $raw ), [ 'client_id', 'secret_env', 'cert_env', 'key_env', 'readers', 'reports', 'exclusive' ] )
			|| ( array_key_exists( 'exclusive', $raw ) && ! is_bool( $raw['exclusive'] ) ) ) {
			return null;
		}
		$sources = array_intersect_key( $raw, array_flip( [ 'secret_env', 'cert_env', 'key_env' ] ) );
		foreach ( $sources as $name ) {
			if ( ! is_string( $name ) || ! preg_match( '/^J365TP_[A-Z0-9_]{1,120}$/D', $name ) ) {
				return null;
			}
		}
		// Exactly one method. Never fall back to a secret when a certificate cannot be used.
		if ( isset( $sources['secret_env'] ) ? 1 !== count( $sources )
			: ( ! isset( $sources['cert_env'], $sources['key_env'] ) || $sources['key_env'] === $sources['cert_env'] ) ) {
			return null;
		}
		$client = self::id( $raw['client_id'] ?? null );
		if ( '' === $client ) {
			return null;
		}
		foreach ( [ 'reports', 'readers' ] as $key ) {
			if ( ! is_array( $raw[ $key ] ?? null ) || ! $raw[ $key ] || ! array_is_list( $raw[ $key ] ) ) {
				return null;
			}
		}
		$readers = array_map( [ self::class, 'id' ], $raw['readers'] );
		if ( in_array( '', $readers, true ) ) {
			return null;
		}
		$registry = Jobs::registry();
		foreach ( $raw['reports'] as $report ) {
			if ( ! is_string( $report ) || ! isset( $registry[ $report ] ) || in_array( $report, [ 'app_failures', 'device_compliance' ], true ) ) {
				return null;
			}
		}
		return [
			'client_id'  => $client,
			'sources'    => $sources,
			'readers'    => $readers,
			'reports'    => array_values( array_unique( $raw['reports'] ) ),
			'exclusive'  => $raw['exclusive'] ?? false,
		];
	}

	/** Normalize keys before matching. Two differently cased keys for one tenant are ambiguous. */
	private static function configured(): array {
		if ( ! defined( 'J365TP_REPORT_APPS' ) || ! Settings::per_tenant() ) {
			return [];
		}
		static $parsed = null;
		if ( null !== $parsed ) {
			return $parsed;
		}
		$raw = \J365TP_REPORT_APPS;
		if ( ! is_array( $raw ) ) {
			return [ null ];
		}
		$apps = [];
		foreach ( $raw as $key => $value ) {
			$tid = self::id( $key );
			if ( '' === $tid || '9188040d-6c67-4c5b-b112-36a304b66dad' === $tid ) {
				$apps[] = null;
			} elseif ( array_key_exists( $tid, $apps ) ) {
				$apps[ $tid ] = null;
				$apps[] = null;
			} else {
				$apps[ $tid ] = self::entry( $value );
			}
		}
		$parsed = $apps;
		return $parsed;
	}

	/** Before first connection there may be no registered SPA yet. Never consult another tenant. */
	public static function exclusive( string $tenant_id ): array {
		$tid = self::id( $tenant_id );
		$app = self::configured()[ $tid ] ?? null;
		if ( ! $app || ! $app['exclusive'] || ! Settings::tenant_allowed( $tid ) ) {
			return [];
		}
		$tenant = Tenant_Repository::get( $tid );
		return Tenant_Repository::client_id( $tenant ) === $app['client_id'] ? [] : $app['reports'];
	}

	private static function selected( array $session ): ?array {
		$tid = self::id( $session['tenant_id'] ?? null );
		$app = self::configured()[ $tid ] ?? null;
		$oid = self::id( $session['user_oid'] ?? null );
		if ( ! $app || ! in_array( $oid, $app['readers'], true ) || ! Settings::tenant_allowed( $tid ) ) {
			return null;
		}
		$tenant = $session['tenant'] ?? Tenant_Repository::get( $tid );
		if ( ! is_array( $tenant ) || $tid !== self::id( $tenant['tenant_id'] ?? null ) || 'active' !== ( $tenant['status'] ?? null ) ) {
			return null;
		}
		$spa = Tenant_Repository::client_id( $tenant );
		if ( '' === $spa || $spa === $app['client_id'] ) {
			return null;
		}
		$session['tenant'] = $tenant;
		$active = array_intersect( $app['reports'], Settings::active_reports() );
		$app['reports'] = Access::reports( Access::of( $session ), $active );
		return $app;
	}

	public static function reports( array $session ): array {
		return self::selected( $session )['reports'] ?? [];
	}

	public static function for_session( array $session, string $report ): ?self {
		$app = self::selected( $session );
		if ( ! $app || ! in_array( $report, $app['reports'], true ) ) {
			return null;
		}
		// Missing credentials fail at token acquisition. They never switch the job to a delegated read.
		return new self( strtolower( $session['tenant_id'] ), $app['client_id'], $app['sources'], strtolower( $session['user_oid'] ), $report );
	}

	/** Validate in memory only. Restrict OpenSSL to literal PEM, never filenames, URLs or bundles. */
	private static function credential( array $sources ): ?array {
		if ( isset( $sources['secret_env'] ) ) {
			$secret = (string) getenv( $sources['secret_env'], true );
			return '' === trim( $secret ) ? null : [ 'client_secret' => $secret ];
		}
		$cert = trim( (string) getenv( $sources['cert_env'], true ) );
		$key  = trim( (string) getenv( $sources['key_env'], true ) );
		if ( ! preg_match( '~\A-----BEGIN CERTIFICATE-----\s+[a-zA-Z0-9+/=\s]+-----END CERTIFICATE-----\z~', $cert )
			|| ! preg_match( '~\A-----BEGIN (?:RSA )?PRIVATE KEY-----\s+[a-zA-Z0-9+/=\s]+-----END (?:RSA )?PRIVATE KEY-----\z~', $key ) ) {
			return null;
		}
		try {
			$x509 = @openssl_x509_read( $cert );
			$private = @openssl_pkey_get_private( $key );
			if ( ! $x509 || ! $private || ! @openssl_x509_check_private_key( $x509, $private ) ) {
				return null;
			}
			$dates = openssl_x509_parse( $x509 );
			$public = openssl_pkey_get_details( openssl_pkey_get_public( $x509 ) );
			$now = time();
			if ( ! isset( $dates['validFrom_time_t'], $dates['validTo_time_t'] )
				|| $now < $dates['validFrom_time_t'] || $now >= $dates['validTo_time_t']
				|| OPENSSL_KEYTYPE_RSA !== ( $public['type'] ?? null ) || ( $public['bits'] ?? 0 ) < 2048 ) {
				return null;
			}
			// Same thumbprints as Client_Credential::generate(), over the certificate in DER.
			$der = Client_Credential::pem_to_der( $cert );
			return [
				'key_pem' => $key,
				'cert' => [
					'x5t'      => Client_Credential::b64url( sha1( $der, true ) ),
					'x5t_s256' => Client_Credential::b64url( hash( 'sha256', $der, true ) ),
				],
			];
		} catch ( \Throwable $e ) {
			return null;
		}
	}

	/** Local configuration only. This never contacts Microsoft and never discloses identifiers. */
	public static function summary(): array {
		$counts = [ 'enabled' => 0, 'invalid' => 0 ];
		foreach ( self::configured() as $tid => $app ) {
			if ( ! $app || ! Settings::tenant_allowed( $tid )
				|| Tenant_Repository::client_id( Tenant_Repository::get( $tid ) ) === $app['client_id']
				|| null === self::credential( $app['sources'] ) ) {
				$counts['invalid']++;
			} else {
				$counts['enabled']++;
			}
		}
		return $counts;
	}

	public function tenant_id(): string {
		return $this->tenant;
	}

	/** Stable across secret rotation, different for every tenant, app, account and report. */
	public function binding(): string {
		return hash( 'sha256', implode( '|', [ 'report-v1', $this->tenant, $this->client, $this->reader, $this->report ] ) );
	}

	private static function unavailable(): Graph_Exception {
		return new Graph_Exception( 'Não foi possível autorizar o aplicativo de leitura deste relatório. Peça ao administrador para verificar a configuração e o consentimento.', 502, 'report_identity' );
	}

	/**
	 * Graph may issue opaque tokens. The fixed TLS endpoint and the Graph client's read-only
	 * paths are authoritative. Reject contradictory claims and unexpected grants when visible.
	 */
	private function check_claims( string $token ): void {
		$parts = explode( '.', $token );
		if ( 3 !== count( $parts ) ) {
			return;
		}
		$claims = json_decode( Jwt::b64url_decode( $parts[1] ), true );
		if ( ! is_array( $claims ) ) {
			return;
		}
		foreach ( [ 'tid' => $this->tenant, 'appid' => $this->client, 'azp' => $this->client ] as $key => $expected ) {
			if ( array_key_exists( $key, $claims ) && self::id( $claims[ $key ] ) !== $expected ) {
				throw self::unavailable();
			}
		}
		if ( ! empty( $claims['scp'] ) || ! is_array( $claims['roles'] ?? null ) || ! $claims['roles']
			|| ( isset( $claims['aud'] ) && ! in_array( $claims['aud'], [ Token_Service::GRAPH, Token_Service::GRAPH . '/', '00000003-0000-0000-c000-000000000000' ], true ) ) ) {
			throw self::unavailable();
		}
		$reads = array_merge( self::READ_ROLES, Settings::BASE_PERMISSIONS, ...array_column( Settings::MODULES, 'permissions' ) );
		foreach ( $claims['roles'] as $role ) {
			if ( ! in_array( $role, $reads, true ) || 'OnPremDirectorySynchronization.Read.All' === $role ) {
				throw self::unavailable();
			}
		}
	}

	public function token( bool $force = false ): string {
		$key = $this->binding();
		if ( ! $force && ( self::$tokens[ $key ]['until'] ?? 0 ) > time() + 60 ) {
			return self::$tokens[ $key ]['value'];
		}
		unset( self::$tokens[ $key ] );
		$credential = self::credential( $this->sources );
		if ( null === $credential ) {
			throw self::unavailable();
		}
		$url = Token_Service::AUTHORITY . '/' . $this->tenant . '/oauth2/v2.0/token';
		try {
			$auth = isset( $credential['cert'] ) ? [
				'client_assertion_type' => Client_Credential::ASSERTION_TYPE,
				'client_assertion' => Client_Credential::assertion( $this->client, $url, $credential['cert'], $credential['key_pem'], 'PS256' ),
			] : [ 'client_secret' => $credential['client_secret'] ];
			$response = wp_remote_post(
				$url,
				[
					'timeout'     => 10,
					'redirection' => 0,
					'sslverify'   => true,
					'headers'     => [ 'Accept' => 'application/json' ],
					'body'        => [
						'grant_type'    => 'client_credentials',
						'client_id'     => $this->client,
						'scope'         => Token_Service::GRAPH . '/.default',
					] + $auth,
				]
			);
		} catch ( \Throwable $e ) {
			throw self::unavailable();
		}
		if ( is_wp_error( $response ) || 200 !== (int) wp_remote_retrieve_response_code( $response ) ) {
			throw self::unavailable();
		}
		$body = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		$token = $body['access_token'] ?? null;
		$life = $body['expires_in'] ?? 0;
		if ( ! is_string( $token ) || '' === $token || preg_match( '/[\x00-\x20\x7f]/', $token )
			|| ! is_numeric( $life ) || (int) $life < 20 || ! empty( $body['error'] )
			|| ( isset( $body['token_type'] ) && ( ! is_string( $body['token_type'] ) || 0 !== strcasecmp( $body['token_type'], 'Bearer' ) ) ) ) {
			throw self::unavailable();
		}
		$this->check_claims( $token );
		self::$tokens[ $key ] = [ 'value' => $token, 'until' => time() + (int) $life ];
		return $token;
	}
}
