<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Microsoft Graph client for tenant and delegated reports.
 * - Automatic paging via @odata.nextLink
 * - Resume transient read failures with Retry-After or bounded backoff
 * - JSON $batch helper (20 requests per call)
 * - Time budget awareness for chunked jobs
 */
final class Graph_Client {

	private string $tenant_id;
	private int $max_retries = 5;
	private const RETRYABLE_READ_STATUS = [ 408, 429, 500, 502, 503, 504 ];
	/** Human-readable notes about automatic adaptations (e.g. a property unavailable in v1.0). */
	private array $notes = [];
	/** Calls made since the last take_stats(): how many, how many were refused or asked to wait, bytes and time. */
	private array $stats = [ 'requests' => 0, 'throttled' => 0, 'failed' => 0, 'bytes' => 0, 'ms' => 0 ];
	/** End of the current job step (microtime). Waits that would run past it are handed back to the job. */
	private float $deadline = 0.0;

	// The explicit action token and the optional confidential report identity
	// are mutually exclusive. A normal client keeps the site's existing model.
	private ?Report_Identity $identity = null;
	private bool $report_read = false;
	private int $interactive_reads = 0;
	private ?string $delegated;

	public function __construct( string $tenant_id, ?string $delegated_token = null ) {
		$this->tenant_id = strtolower( $tenant_id );
		$this->delegated = $delegated_token;
	}

	public function use_report_identity( Report_Identity $identity ): void {
		if ( null !== $this->delegated || null !== $this->identity || $identity->tenant_id() !== $this->tenant_id ) {
			throw new \InvalidArgumentException( 'Identidade de leitura incompatível.' );
		}
		$this->identity = $identity;
		$this->report_read = true;
	}

	private function read_token( bool $force = false ): string {
		return $this->identity ? $this->identity->token( $force ) : Token_Service::acquire( $this->tenant_id, $force );
	}

	/** Keep explicitly delegated sources separate, including retries of a single subrequest. */
	private static function needs_user( string $path ): bool {
		$resource = (string) wp_parse_url( self::versioned( $path ), PHP_URL_PATH );
		return '/v1.0/directory/onPremisesSynchronization' === $resource
			|| (bool) preg_match( '~/deviceCompliancePolicyStates(?:/|$)~i', $resource )
			|| (bool) preg_match( '~^/v1\.0/reports/authenticationMethods/usersRegisteredByFeature(?:\(|$)~D', $resource );
	}

	private function interactive(): self {
		++$this->interactive_reads;
		$other = new self( $this->tenant_id );
		$other->report_read = true;
		$other->set_deadline( $this->deadline );
		return $other;
	}

	private function merge_stats( self $other ): void {
		foreach ( $other->take_stats() as $key => $value ) {
			$this->stats[ $key ] += $value;
		}
		$this->notes = array_merge( $this->notes, $other->take_notes() );
	}

	public function used_interactive_read(): bool {
		return $this->interactive_reads > 0;
	}

	/** Only stable service codes reach a report, even when the service echoes request data. */
	private static function report_error( int $status, mixed $error ): array {
		$code = $error['code'] ?? null;
		$known = [
			'InvalidAuthenticationToken', 'Authorization_RequestDenied', 'AccessDenied', 'Forbidden',
			'ErrorAccessDenied', 'Authentication_RequestFromNonPremiumTenantOrB2CTenant', 'LicenseRestriction',
			'Request_ResourceNotFound', 'ResourceNotFound', 'Request_UnsupportedQuery', 'NotFound',
			'Request_BadRequest', 'BadRequest', 'TooManyRequests', 'ServiceUnavailable', 'InternalServerError',
		];
		$code = in_array( $code, $known, true ) ? $code : 'HTTP_' . $status;
		return [ 'code' => $code, 'message' => sprintf( 'Microsoft Graph — HTTP %d (%s).', $status, $code ) ];
	}

	/** A transport plugin may return a WP_Error or throw with the request URL in its message. */
	private function send( string $url, array $args, bool $download = false ) {
		try {
			$response = $download ? wp_safe_remote_get( $url, $args ) : wp_remote_request( $url, $args );
		} catch ( \Throwable $e ) {
			if ( ! $this->report_read ) {
				throw $e;
			}
			throw new Graph_Exception( 'Falha na conexão com o Microsoft Graph.', 0, 'network' );
		}
		if ( $this->report_read && is_wp_error( $response ) ) {
			return new \WP_Error( 'network', 'Falha na conexão com o Microsoft Graph.' );
		}
		return $response;
	}

	public function tenant_id(): string {
		return $this->tenant_id;
	}

	/**
	 * Bounds retries/backoff to the job step: when Graph throttles (429/503/504) and the wait would
	 * overrun the step, a "throttled" Graph_Exception is thrown instead of sleeping, so the job keeps
	 * its progress and resumes on the next poll (no request runs into proxy/CDN timeouts).
	 */
	public function set_deadline( float $deadline ): void {
		$this->deadline = $deadline;
	}

	/**
	 * For a call someone is waiting for (a sign-in, a click): Graph gets this many seconds in all. A
	 * pause or an outage is then reported at once (Graph_Throttled) instead of being waited out with
	 * the request, and the PHP worker, held for up to a minute.
	 */
	public function within( float $seconds ): self {
		$this->deadline = microtime( true ) + max( 1.0, $seconds );
		return $this;
	}

	private function can_wait( int $seconds ): bool {
		return $this->deadline <= 0 || microtime( true ) + $seconds <= $this->deadline + 20;
	}

	private function http_timeout( bool $read = true, int $default = 90 ): int {
		if ( $this->deadline <= 0 ) {
			return $default;
		}
		if ( ! $read ) {
			return (int) max( 20, min( $default, ceil( $this->deadline + 40 - microtime( true ) ) ) );
		}
		$seconds = (int) floor( $this->deadline - microtime( true ) );
		if ( $seconds < 1 ) {
			throw new Graph_Throttled( 'A leitura continua no próximo passo do relatório.', 1, 0, 'budget' );
		}
		return min( $default, $seconds );
	}

	private static function retry_delay( string $header, int $fallback ): int {
		$header = trim( $header );
		if ( ctype_digit( $header ) ) {
			return max( 1, (int) $header );
		}
		$timestamp = '' !== $header ? strtotime( $header ) : false;
		return false === $timestamp ? $fallback : max( 1, $timestamp - time() );
	}

	private static function retry_interval( array $headers ): int {
		$headers = array_change_key_case( $headers, CASE_LOWER );
		return self::retry_delay( (string) ( $headers['retry-after'] ?? '' ), 2 );
	}

	public function take_stats(): array {
		$stats       = $this->stats;
		$this->stats = array_fill_keys( array_keys( $stats ), 0 );
		return $stats;
	}

	/** Include every HTTP hop, retries and CSV downloads, with no URLs, bodies or headers in telemetry. */
	private function record_response( $response, float $sent ): void {
		$this->stats['requests']++;
		$this->stats['ms'] += (int) round( ( microtime( true ) - $sent ) * 1000 );
		if ( is_wp_error( $response ) ) {
			$this->stats['failed']++;
			return;
		}
		$status = (int) wp_remote_retrieve_response_code( $response );
		$this->stats['bytes'] += strlen( (string) wp_remote_retrieve_body( $response ) );
		if ( 429 === $status ) {
			$this->stats['throttled']++;
		} elseif ( $status >= 400 ) {
			$this->stats['failed']++;
		}
	}

	public function take_notes(): array {
		$n           = array_values( array_unique( $this->notes ) );
		$this->notes = [];
		return $n;
	}

	/**
	 * Without this preference Graph answers "unknownFutureValue" for every enum member added after the
	 * API version was published. Preferences share one header, separated by commas.
	 */
	private static function prefer_enums( array $headers ): array {
		foreach ( $headers as $name => $value ) {
			if ( 0 === strcasecmp( (string) $name, 'Prefer' ) ) {
				$value = trim( (string) $value );
				if ( false === stripos( $value, 'include-unknown-enum-members' ) ) {
					$headers[ $name ] = ( '' === $value ? '' : $value . ', ' ) . 'include-unknown-enum-members';
				}
				return $headers;
			}
		}
		$headers['Prefer'] = 'include-unknown-enum-members';
		return $headers;
	}

	/**
	 * A 401 is about the token only when Microsoft says so: the error code InvalidAuthenticationToken, or
	 * a WWW-Authenticate challenge with invalid_token or insufficient_claims (a session revoked under
	 * Continuous Access Evaluation). A service that answers 401 for reasons of its own leaves the token
	 * as good as it was: renewing it, or signing in again, would only repeat the refusal.
	 *
	 * @param mixed $error     The "error" object of the answer.
	 * @param mixed $challenge The WWW-Authenticate header: one text, or a list of them.
	 */
	private static function token_refused( $error, $challenge ): bool {
		for ( $depth = 0; is_array( $error ) && $depth < 5; $depth++ ) {
			if ( is_string( $error['code'] ?? null ) && 0 === strcasecmp( $error['code'], 'InvalidAuthenticationToken' ) ) {
				return true;
			}
			$error = $error['innerError'] ?? $error['innererror'] ?? null;
		}
		$challenge = implode( ', ', array_filter( (array) $challenge, 'is_string' ) );
		return (bool) preg_match( '/\berror\s*=\s*"?(?:invalid_token|insufficient_claims)\b/i', $challenge );
	}

	/** Batch sub-request URLs are relative to the API version. */
	private static function versioned( string $url ): string {
		return ( str_starts_with( $url, '/v1.0/' ) || str_starts_with( $url, '/beta/' ) || str_starts_with( $url, 'https://' ) ) ? $url : '/v1.0/' . ltrim( $url, '/' );
	}

	private function url( string $path_or_url ): string {
		if ( str_starts_with( $path_or_url, 'https://' ) ) {
			$parts = wp_parse_url( $path_or_url );
			$graph = wp_parse_url( Token_Service::GRAPH, PHP_URL_HOST );
			if ( strtolower( $parts['host'] ?? '' ) !== strtolower( $graph )
				|| 443 !== ( $parts['port'] ?? 443 )
				|| isset( $parts['user'] ) || isset( $parts['pass'] ) || isset( $parts['fragment'] ) ) {
				throw new Graph_Exception( 'A origem da próxima página do Microsoft Graph é inválida.', 502, 'bad_nextlink' );
			}
			return $path_or_url;
		}
		return Token_Service::GRAPH . '/' . ltrim( $path_or_url, '/' );
	}

	/**
	 * Single GET returning decoded JSON.
	 */
	public function get( string $path, array $headers = [] ): array {
		return $this->request( 'GET', $path, null, $headers );
	}

	public function post( string $path, array $body, array $headers = [] ): array {
		return $this->request( 'POST', $path, $body, $headers );
	}

	/** Microsoft Graph exposes this read-only lookup as a POST. */
	public function get_directory_objects( array $ids, array $types ): array {
		return $this->request( 'POST', '/v1.0/directoryObjects/getByIds', [ 'ids' => $ids, 'types' => $types ], [], true );
	}

	/** These two Intune reporting actions read data. Replaying their POST after a timeout is safe. */
	public function intune_install_report( array $body, bool $per_device ): array {
		// Keep the two Intune report POSTs delegated pending app-only validation.
		if ( $this->identity ) {
			$user = $this->interactive();
			try {
				return $user->intune_install_report( $body, $per_device );
			} finally {
				$this->merge_stats( $user );
			}
		}
		$path = $per_device ? '/v1.0/deviceManagement/reports/microsoft.graph.retrieveDeviceAppInstallationStatusReport'
			: '/beta/deviceManagement/reports/microsoft.graph.getAppsInstallSummaryReport';
		return $this->request( 'POST', $path, $body, [ 'Accept' => '*/*', 'Accept-Language' => 'en-US' ], true );
	}

	/** PATCH (204 No Content returns an empty array). Used only with delegated tokens (actions). */
	public function patch( string $path, array $body, array $headers = [] ): array {
		return $this->request( 'PATCH', $path, $body, $headers );
	}

	/**
	 * Follows @odata.nextLink until exhausted or until $max_pages reached.
	 * Returns [ 'value' => [...], 'nextLink' => string|null ].
	 */
	public function get_pages( string $path, array $headers = [], int $max_pages = 0, ?callable $on_page = null ): array {
		$all   = [];
		$next  = $path;
		$pages = 0;
		while ( $next ) {
			$data  = $this->get( $next, $headers );
			$items = $data['value'] ?? [];
			if ( $on_page ) {
				$on_page( $items );
			} else {
				foreach ( $items as $item ) {
					$all[] = $item;
				}
			}
			$pages++;
			$next = $data['@odata.nextLink'] ?? null;
			if ( $max_pages > 0 && $pages >= $max_pages ) {
				break;
			}
		}
		return [ 'value' => $all, 'nextLink' => $next ];
	}

	/**
	 * Convenience: everything from a collection.
	 */
	public function get_all( string $path, array $headers = [] ): array {
		return $this->get_pages( $path, $headers )['value'];
	}

	/**
	 * JSON batch. $requests = [ ['id'=>'1','method'=>'GET','url'=>'/groups/x/members/$count','headers'=>[...]] ... ]
	 * Returns map id => ['status'=>int,'body'=>mixed].
	 */
	/**
	 * @param bool $retry_throttled Retry 429/503/504 sub-requests one by one (reads). Write actions pass
	 *                              false: they get the status back and queue those items themselves.
	 */
	public function batch( array $requests, bool $retry_throttled = true ): array {
		$results = [];
		if ( $this->identity ) {
			// Validate the entire batch before sending any part of it.
			$delegated = $application = [];
			foreach ( $requests as $request ) {
				if ( 'GET' !== strtoupper( $request['method'] ?? '' ) ) {
					throw new Graph_Exception( 'O aplicativo de relatórios aceita somente leitura.', 403, 'report_read_only' );
				}
				if ( self::needs_user( (string) $request['url'] ) ) {
					$delegated[] = $request;
				} else {
					$application[] = $request;
				}
			}
			if ( $delegated ) {
				$user = $this->interactive();
				try {
					$results = $user->batch( $delegated, $retry_throttled );
				} finally {
					$this->merge_stats( $user );
				}
			}
			$requests = $application;
		}
		foreach ( array_chunk( $requests, 20 ) as $chunk ) {
			// Each request of a batch carries its own headers: the preference goes in every one of them.
			$payload = [ 'requests' => array_map( static fn( $req ) => array_merge( $req, [ 'headers' => self::prefer_enums( (array) ( $req['headers'] ?? [] ) ) ] ), array_values( $chunk ) ) ];
			// A JSON batch submitted by POST is retryable as a read when it contains only GETs.
			$read    = ! array_filter( $chunk, static fn( $req ) => 'GET' !== strtoupper( $req['method'] ?? 'GET' ) );
			$data    = $this->request( 'POST', '/v1.0/$batch', $payload, [], $read );
			$refused = false;
			foreach ( $data['responses'] ?? [] as $resp ) {
				$id             = (string) ( $resp['id'] ?? '' );
				$results[ $id ] = [
					'status' => (int) ( $resp['status'] ?? 0 ),
					'body'   => $resp['body'] ?? null,
				];
				$status = $results[ $id ]['status'];
				if ( $this->report_read && ( $status < 200 || $status >= 300 ) ) {
					$results[ $id ]['body'] = [ 'error' => self::report_error( $status, $resp['body']['error'] ?? null ) ];
				}
				if ( in_array( $status, $read ? self::RETRYABLE_READ_STATUS : [ 429, 503, 504 ], true ) ) {
					$results[ $id ]['retryAfter'] = self::retry_interval( (array) ( $resp['headers'] ?? [] ) );
					$results[ $id ]['retryReason'] = 429 === $status ? 'throttled' : 'network';
				}
				if ( 401 === $status && ! $refused ) {
					$sent    = array_change_key_case( (array) ( $resp['headers'] ?? [] ), CASE_LOWER );
					$refused = self::token_refused( is_array( $resp['body'] ?? null ) ? ( $resp['body']['error'] ?? null ) : null, $sent['www-authenticate'] ?? '' );
				}
			}
			// One service refusing the token (Intune does it when it is not set up) must not discard the
			// answers of the others. When every request is refused and Microsoft names the token, the
			// token itself is the problem.
			if ( ! $this->identity && $read && $refused && Settings::per_tenant() && [ 401 ] === array_values( array_unique( array_column( $results, 'status' ) ) ) ) {
				throw new Graph_Exception( 'A autorização da Microsoft expirou ou foi revogada. A página vai renová-la.', 401, 'j365_token' );
			}
			// Job reports save completed responses and retry the throttled subset in a later poll.
			foreach ( $retry_throttled && $read && $this->deadline <= 0 ? $chunk : [] as $req ) {
				$id = (string) $req['id'];
				if ( isset( $results[ $id ]['retryAfter'] ) ) {
					usleep( 1500000 );
					try {
						$single         = $this->request( $req['method'] ?? 'GET', self::versioned( (string) $req['url'] ), $req['body'] ?? null, $req['headers'] ?? [] );
						$results[ $id ] = [ 'status' => 200, 'body' => $single ];
					} catch ( Graph_Exception $e ) {
						$results[ $id ] = [ 'status' => $e->getCode(), 'body' => [ 'error' => [ 'message' => $e->getMessage() ] ] ];
					}
				}
			}
		}
		return $results;
	}

	private function request( string $method, string $path, ?array $body, array $headers, bool $read_batch = false ): array {
		$attempt = 0;
		$read    = 'GET' === $method || $read_batch;
		if ( $this->report_read && ! $read ) {
			throw new Graph_Exception( 'O aplicativo de relatórios aceita somente leitura.', 403, 'report_read_only' );
		}
		if ( $this->identity && 'GET' === $method && self::needs_user( $path ) ) {
			$user = $this->interactive();
			try {
				return $user->get( $path, $headers );
			} finally {
				$this->merge_stats( $user );
			}
		}
		$token = $this->delegated ?? $this->read_token();

		while ( true ) {
			$attempt++;
			$args = [
				'method'      => $method,
				'timeout'     => $this->http_timeout( $read ),
				'redirection' => 0,
				'headers' => self::prefer_enums( array_merge(
					[
						'Authorization' => 'Bearer ' . $token,
						'Accept'        => 'application/json',
						'User-Agent'    => 'Jornada365-TenantPortal/' . J365TP_VERSION,
					],
					$headers
				) ),
			];
			if ( null !== $body ) {
				$args['headers']['Content-Type'] = 'application/json';
				$args['body']                    = wp_json_encode( $body );
			}

			$sent     = microtime( true );
			$response = $this->send( $this->url( $path ), $args );
			$this->record_response( $response, $sent );

			if ( is_wp_error( $response ) ) {
				if ( ! $read ) {
					throw new Graph_Exception( 'A Microsoft não confirmou o resultado da ação. Verifique o estado antes de repeti-la.', 0, 'action_unconfirmed' );
				}
				if ( $read && $this->deadline > 0 ) {
					throw new Graph_Throttled( 'A conexão com o Microsoft Graph falhou. O relatório tentará novamente.', 2, 0, 'network' );
				}
				// Brief blips are retried inside the step; persistent DNS/TLS/firewall failures fail the job.
				$wait = min( 30, 2 ** $attempt );
				if ( $attempt <= $this->max_retries && $this->can_wait( $wait ) ) {
					sleep( $wait );
					continue;
				}
				throw new Graph_Exception( 'Falha de rede ao chamar o Graph: ' . $response->get_error_message(), 0, 'network' );
			}

			$status = (int) wp_remote_retrieve_response_code( $response );
			$raw    = (string) wp_remote_retrieve_body( $response );

			if ( $status >= 200 && $status < 300 ) {
				if ( '' === trim( $raw ) && ( ! $read || 204 === $status ) ) {
					return [];
				}
				$decoded = json_decode( $raw, true );
				if ( ! is_array( $decoded ) ) {
					// Graph count endpoints return a bare integer. A gateway can also return
					// a truncated JSON body or an HTML error document with HTTP 200.
					if ( ctype_digit( trim( $raw ) ) ) {
						return [ 'value' => (int) trim( $raw ) ];
					}
					if ( $read && $this->deadline > 0 ) {
						throw new Graph_Throttled( 'O Microsoft Graph enviou uma resposta incompleta. Tentando novamente.', 2, 502, 'network' );
					}
					throw new Graph_Exception( 'O Microsoft Graph enviou uma resposta inválida.', 502, 'invalid_response' );
				}
				return $decoded;
			}

			if ( 401 === $status && null !== $this->delegated ) {
				throw new Graph_Exception( 'Sua autorização para executar ações expirou. Autorize novamente.', 401, 'action_token_expired' );
			}
			if ( 401 === $status && ! $this->identity && Settings::per_tenant() ) {
				// Delegated token expired or revoked (CAE): the browser renews it and repeats the call.
				// Any other 401 is this service's own refusal and is reported as such, further down.
				if ( self::token_refused( json_decode( $raw, true )['error'] ?? null, wp_remote_retrieve_header( $response, 'www-authenticate' ) ) ) {
					throw new Graph_Exception( 'A autorização da Microsoft expirou ou foi revogada. A página vai renová-la.', 401, 'j365_token' );
				}
			} elseif ( 401 === $status && $attempt <= 2 ) {
				$token = $this->read_token( true );
				continue;
			}

			if ( ! $read && ( 408 === $status || $status >= 500 ) ) {
				throw new Graph_Exception( 'A Microsoft não confirmou o resultado da ação. Verifique o estado antes de repeti-la.', $status, 'action_unconfirmed' );
			}
			if ( in_array( $status, $read ? self::RETRYABLE_READ_STATUS : [ 429 ], true ) && $attempt <= $this->max_retries ) {
				$retry_after = self::retry_delay( (string) wp_remote_retrieve_header( $response, 'retry-after' ), 2 ** $attempt );
				$wait        = min( 60, $retry_after );
				if ( $this->deadline > 0 ) {
					throw new Graph_Throttled( 'A consulta ao Microsoft Graph continuará automaticamente.', $retry_after, $status, 429 === $status ? 'throttled' : 'network' );
				}
				if ( ! $this->can_wait( $wait ) ) {
					throw new Graph_Throttled( 'O Microsoft Graph pediu uma pausa (limite de requisições). O relatório continua automaticamente.', max( $wait, $retry_after ), $status );
				}
				sleep( $wait );
				continue;
			}

			$error   = json_decode( $raw, true )['error'] ?? [];
			$message = is_string( $error['message'] ?? null ) ? $error['message'] : $raw;

			// Self-healing $select: a property that does not exist in this API version (schema drift,
			// beta-only fields) is removed and the call retried, instead of failing the whole report.
			if ( 400 === $status && $attempt <= 4 && preg_match( "/Could not find a property named '([^']+)'/", $message, $m ) ) {
				$fixed = self::strip_select( $path, $m[1] );
				if ( null !== $fixed ) {
					$this->notes[] = sprintf( 'Propriedade "%s" indisponível nesta versão do Microsoft Graph — coluna omitida.', $m[1] );
					$path          = $fixed;
					continue;
				}
			}
			if ( $this->report_read ) {
				$safe = self::report_error( $status, $error );
				throw new Graph_Exception( $safe['message'], $status, $safe['code'] );
			}
			$code = (string) ( $error['code'] ?? 'HTTP_' . $status );
			throw new Graph_Exception( $this->humanize( $status, $code, $message, $path ), $status, $code );
		}
	}

	/**
	 * Microsoft 365 usage reports on v1.0 answer "302 Found" with a pre-authenticated CSV download URL
	 * ($format=application/json is beta-only). The redirect is followed manually so the Graph token is
	 * never sent to the download host. Returns the rows keyed by camelCase column names, which match the
	 * JSON property names of the same report (e.g. "User Principal Name" → userPrincipalName).
	 */
	public function get_report_csv( string $path, array $columns = [] ): Row_Store {
		$attempt = 0;
		$token   = $this->read_token();
		$ua      = 'Jornada365-TenantPortal/' . J365TP_VERSION;
		while ( true ) {
			$attempt++;
			$sent = microtime( true );
			$res = $this->send( $this->url( $path ), [ 'method' => 'GET', 'timeout' => $this->http_timeout(), 'redirection' => 0, 'headers' => self::prefer_enums( [ 'Authorization' => 'Bearer ' . $token, 'User-Agent' => $ua ] ) ] );
			$this->record_response( $res, $sent );
			if ( is_wp_error( $res ) ) {
				if ( $this->deadline > 0 ) {
					throw new Graph_Throttled( 'A conexão com o Microsoft Graph falhou. O relatório tentará novamente.', 2, 0, 'network' );
				}
				if ( $attempt <= 3 && $this->can_wait( min( 20, 2 ** $attempt ) ) ) {
					sleep( min( 20, 2 ** $attempt ) );
					continue;
				}
				throw new Graph_Exception( 'Falha de rede ao chamar o Graph: ' . $res->get_error_message(), 0, 'network' );
			}
			$status = (int) wp_remote_retrieve_response_code( $res );
			if ( in_array( $status, [ 301, 302, 303, 307, 308 ], true ) ) {
				return self::parse_csv( $this->download_report( (string) wp_remote_retrieve_header( $res, 'location' ), $ua ), $columns, $this->deadline > 0 );
			}
			$raw = (string) wp_remote_retrieve_body( $res );
			if ( 200 === $status ) {
				$json = json_decode( $raw, true );
				if ( is_array( $json ) && isset( $json['value'] ) && is_array( $json['value'] ) ) {
					$keys = array_flip( $columns );
					$rows = new Row_Store();
					foreach ( $json['value'] as $row ) {
						$rows->add( $keys ? array_intersect_key( (array) $row, $keys ) : (array) $row );
					}
					return $rows;
				}
				return self::parse_csv( $raw, $columns, $this->deadline > 0 );
			}
			if ( 401 === $status && ! $this->identity && Settings::per_tenant() ) {
				if ( self::token_refused( json_decode( $raw, true )['error'] ?? null, wp_remote_retrieve_header( $res, 'www-authenticate' ) ) ) {
					throw new Graph_Exception( 'A autorização da Microsoft expirou ou foi revogada. A página vai renová-la.', 401, 'j365_token' );
				}
			} elseif ( 401 === $status && $attempt <= 2 ) {
				$token = $this->read_token( true );
				continue;
			}
			if ( in_array( $status, self::RETRYABLE_READ_STATUS, true ) && $attempt <= $this->max_retries ) {
				$retry_after = self::retry_delay( (string) wp_remote_retrieve_header( $res, 'retry-after' ), 2 ** $attempt );
				$wait        = min( 60, $retry_after );
				if ( $this->deadline > 0 ) {
					throw new Graph_Throttled( 'A consulta ao Microsoft Graph continuará automaticamente.', $retry_after, $status, 429 === $status ? 'throttled' : 'network' );
				}
				if ( ! $this->can_wait( $wait ) ) {
					throw new Graph_Throttled( 'O Microsoft Graph pediu uma pausa (limite de requisições). O relatório continua automaticamente.', max( $wait, $retry_after ), $status );
				}
				sleep( $wait );
				continue;
			}
			$error = json_decode( $raw, true )['error'] ?? [];
			if ( $this->report_read ) {
				$safe = self::report_error( $status, $error );
				throw new Graph_Exception( $safe['message'], $status, $safe['code'] );
			}
			$code  = (string) ( $error['code'] ?? 'HTTP_' . $status );
			throw new Graph_Exception( $this->humanize( $status, $code, (string) ( $error['message'] ?? mb_substr( $raw, 0, 300 ) ), $path ), $status, $code );
		}
	}

	private function download_report( string $location, string $user_agent ): string {
		// Validate each pre-authorized hop. Graph authorization stays on the initial request.
		for ( $hops = 0; $hops <= 3; $hops++ ) {
			if ( ! preg_match( '#^https://[a-z0-9.-]+\.[a-z]{2,}(?::443)?/#i', $location ) ) {
				break;
			}
			// The file comes in one piece and a new try starts from the first byte, so it gets the time a
			// change gets (up to 40 s past the step, still under the job lock), not what is left of the step.
			$sent = microtime( true );
			$response = $this->send( $location, [ 'timeout' => $this->http_timeout( false, 120 ), 'redirection' => 0, 'headers' => [ 'User-Agent' => $user_agent ] ], true );
			$this->record_response( $response, $sent );
			if ( is_wp_error( $response ) ) {
				if ( $this->deadline > 0 ) {
					throw new Graph_Throttled( 'A conexão foi interrompida ao baixar o relatório. Tentando novamente.', 2, 0, 'network' );
				}
				throw new Graph_Exception( 'Falha ao baixar o relatório de uso: ' . $response->get_error_message(), 0, 'network' );
			}
			$status = (int) wp_remote_retrieve_response_code( $response );
			if ( 200 === $status ) {
				return (string) wp_remote_retrieve_body( $response );
			}
			if ( in_array( $status, [ 301, 302, 303, 307, 308 ], true ) ) {
				$location = \WP_Http::make_absolute_url( (string) wp_remote_retrieve_header( $response, 'location' ), $location );
				continue;
			}
			if ( $this->deadline > 0 && in_array( $status, self::RETRYABLE_READ_STATUS, true ) ) {
				$pause = self::retry_delay( (string) wp_remote_retrieve_header( $response, 'retry-after' ), 2 );
				throw new Graph_Throttled( 'O download do relatório continuará automaticamente.', $pause, $status, 429 === $status ? 'throttled' : 'network' );
			}
			throw new Graph_Exception( 'Download do relatório de uso falhou (HTTP ' . $status . ').', $status, 'download_failed' );
		}
		throw new Graph_Exception( 'Redirecionamento inesperado ao baixar o relatório de uso.', 502, 'bad_redirect' );
	}

	/** RFC 4180 CSV (UTF-8, optional BOM, quoted fields) → list of rows keyed by camelCase headers. */
	public static function parse_csv( string $csv, array $columns = [], bool $expect_report = false ): Row_Store {
		// In memory only: php://temp would write the names in the report to a file on the server.
		$fh = fopen( 'php://memory', 'r+' );
		fwrite( $fh, $csv );
		fseek( $fh, str_starts_with( $csv, "\xEF\xBB\xBF" ) ? 3 : 0 );
		unset( $csv );
		$head = fgetcsv( $fh, 0, ',', '"', '' );
		$keys = is_array( $head ) && [ null ] !== $head ? array_map( [ self::class, 'camel' ], $head ) : [];
		if ( $columns ) {
			$keys = array_intersect( $keys, $columns );
		}
		if ( $expect_report && ! $keys ) {
			fclose( $fh );
			throw new Graph_Throttled( 'O arquivo recebido não contém o cabeçalho do relatório. Tentando novamente.', 2, 502, 'network' );
		}
		$rows = new Row_Store();
		while ( false !== ( $line = fgetcsv( $fh, 0, ',', '"', '' ) ) ) {
			if ( [ null ] === $line ) {
				continue; // blank line
			}
			$row = [];
			foreach ( $keys as $i => $k ) {
				$row[ $k ] = $line[ $i ] ?? '';
			}
			$rows->add( $row );
		}
		fclose( $fh );
		return $rows;
	}

	/** "User Principal Name" → userPrincipalName, "OneDrive Last Activity Date" → oneDriveLastActivityDate. */
	public static function camel( string $header ): string {
		$words = preg_split( '/[^A-Za-z0-9]+/', trim( $header ), -1, PREG_SPLIT_NO_EMPTY ) ?: [];
		$out   = '';
		foreach ( $words as $i => $w ) {
			$out .= 0 === $i ? lcfirst( $w ) : ucfirst( $w );
		}
		return $out;
	}

	/** Intune can return a single entity directly or inside value. Lists are not entities. */
	public static function entity( $data ): array {
		if ( ! is_array( $data ) ) {
			return [];
		}
		$item = array_key_exists( 'value', $data ) ? $data['value'] : $data;
		return is_array( $item ) && ! array_is_list( $item ) ? $item : [];
	}

	/**
	 * Integer body of a $count sub-response inside $batch: a JSON number, a numeric string or a
	 * base64-encoded text/plain body, depending on the gateway. Null when it isn't a count.
	 */
	public static function batch_int( $body ): ?int {
		if ( is_int( $body ) ) {
			return $body >= 0 ? $body : null;
		}
		if ( is_float( $body ) ) {
			return $body >= 0 && $body < PHP_INT_MAX && floor( $body ) === $body ? (int) $body : null;
		}
		if ( is_array( $body ) && isset( $body['value'] ) && ! is_array( $body['value'] ) ) {
			return self::batch_int( $body['value'] );
		}
		if ( is_string( $body ) ) {
			$digits = trim( $body );
			if ( ! ctype_digit( $digits ) ) {
				$decoded = base64_decode( $digits, true );
				$digits  = false !== $decoded ? trim( $decoded ) : '';
			}
			if ( ctype_digit( $digits ) ) {
				$count = filter_var( ltrim( $digits, '0' ) ?: '0', FILTER_VALIDATE_INT );
				return false === $count ? null : $count;
			}
		}
		return null;
	}

	/** Removes $prop from the $select (and $expand selects) of $path; null when not present. */
	public static function strip_select( string $path, string $prop ): ?string {
		$parts = explode( '?', $path, 2 );
		if ( 2 !== count( $parts ) ) {
			return null;
		}
		$changed = false;
		$query   = preg_replace_callback(
			'/(\$select=)([^&]*)/',
			function ( $m ) use ( $prop, &$changed ) {
				$decoded = rawurldecode( $m[2] );
				$fields  = array_map( 'trim', explode( ',', $decoded ) );
				$kept    = array_values( array_filter( $fields, fn( $f ) => strcasecmp( $f, $prop ) !== 0 ) );
				if ( count( $kept ) === count( $fields ) || ! $kept ) {
					return $m[0];
				}
				$changed = true;
				return $m[1] . implode( ',', $kept );
			},
			$parts[1]
		);
		return $changed ? $parts[0] . '?' . $query : null;
	}

	private function humanize( int $status, string $code, string $message, string $path ): string {
		if ( 403 === $status ) {
			return sprintf( 'Microsoft Graph — HTTP 403 (%s).', $code );
		}
		if ( 404 === $status && str_contains( $path, 'deviceManagement' ) ) {
			return sprintf( 'Microsoft Intune — HTTP 404 (%s).', $code );
		}
		return sprintf( 'Graph %d %s: %s', $status, $code, mb_substr( $message, 0, 300 ) );
	}

}
