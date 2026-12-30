<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Listens. Three sources: what the portal announces (action j365tp_event, portal 2.1.0 or newer),
 * the calls WordPress makes to Microsoft for the portal, and errors of PHP. It changes nothing in
 * the portal, in the requests or in the answers.
 */
final class Collector {

	private const FATAL = [ E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR, E_RECOVERABLE_ERROR ];

	private const LEVELS = [
		E_WARNING => 'Warning', E_NOTICE => 'Notice', E_DEPRECATED => 'Deprecated', E_USER_WARNING => 'Warning', E_USER_NOTICE => 'Notice',
		E_USER_DEPRECATED => 'Deprecated', E_CORE_WARNING => 'Warning', E_COMPILE_WARNING => 'Warning', E_RECOVERABLE_ERROR => 'Error',
	];

	/** Memory given back when PHP runs out of it, so that the reason can still be written down. */
	private static ?string $spare = null;
	private static float $asked_at = 0.0;
	/** @var callable|null */
	private static $previous_handler = null;
	/** Calls of this request: they belong to the report the portal announces at the end of the step. */
	private static array $calls = [ 'calls' => 0, 'throttled' => 0, 'failed_calls' => 0, 'calls_ms' => 0 ];

	public static function register(): void {
		$saved = get_option( 'j365td_settings', [] );
		if ( is_array( $saved ) && ! ( $saved['collect'] ?? true ) ) {
			return;
		}
		self::$spare = str_repeat( ' ', 512 * KB_IN_BYTES );
		add_action( 'j365tp_event', [ self::class, 'portal_event' ], 10, 2 );
		add_filter( 'http_request_args', [ self::class, 'call_started' ], PHP_INT_MAX );
		add_action( 'http_api_debug', [ self::class, 'call_ended' ], 10, 5 );
		self::$previous_handler = set_error_handler( [ self::class, 'php_error' ] ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions
		register_shutdown_function( [ self::class, 'request_ended' ] );
	}

	/* ------------------------------------------------------------------ the portal's own events */

	public static function portal_event( $event, $data = [] ): void {
		$data   = is_array( $data ) ? $data : [];
		$text   = static fn( string $key ): string => Scrubber::code( $data[ $key ] ?? '' );
		$number = static fn( string $key ): int => is_numeric( $data[ $key ] ?? null ) ? max( 0, (int) $data[ $key ] ) : 0;
		$place  = is_string( $data['where'] ?? null ) && preg_match( '/^[\w.-]{1,60}:\d{1,6}(:\d{1,6})?$/D', $data['where'] ) ? $data['where'] : '';
		$report = $text( 'report' );
		$run    = (string) ( $data['run'] ?? '' );
		$set    = array_filter( [ 'version' => is_string( $data['version'] ?? null ) && preg_match( '/^[\d.]{1,20}$/D', $data['version'] ) ? $data['version'] : '' ] );

		switch ( $event ) {
			case 'job_start':
				self::take_calls(); // made before the report, by the sign-in check for example
				Store::run( $run, $report, [], [], $set );
				break;
			case 'job_step':
				Store::run( $run, $report, [ 'steps' => 1, 'work_ms' => $number( 'ms' ) ] + self::take_calls(), [ 'peak_mb' => $number( 'peak_mb' ), 'pages' => $number( 'pages' ) ], $set );
				break;
			case 'job_done':
				// Not every report says how many rows it has. Then nothing is kept, and it reads as "not said", never as zero.
				Store::run( $run, $report, [], is_numeric( $data['rows'] ?? null ) ? [ 'result_rows' => $number( 'rows' ) ] : [], [ 'outcome' => 'done', 'code' => '' ] + $set );
				break;
			case 'job_error':
				$code = $number( 'status' ) || $text( 'code' ) ? trim( ( $number( 'status' ) ?: '' ) . ' ' . $text( 'code' ) ) : trim( self::short_class( $data['class'] ?? '' ) . ' ' . $place );
				Store::run( $run, $report, [], [], [ 'outcome' => 'error', 'code' => $code ] + $set );
				Store::event( 'job', $report, $code, 0, [ 'reason' => $text( 'kind' ) ] + $set );
				break;
			case 'job_crash':
				$limit = is_string( $data['limit'] ?? null ) && preg_match( '/^-?\d{1,12}[KMG]?$/iD', $data['limit'] ) ? $data['limit'] : '';
				Store::run( $run, $report, self::take_calls(), [], [ 'outcome' => 'crash', 'code' => $text( 'reason' ) ] + $set );
				Store::event( 'job', $report, 'interrompido ' . $text( 'reason' ), 0, [ 'memory_limit' => $limit ] + $set );
				break;
			case 'maintenance_error':
				Store::event( 'cron', $text( 'step' ), trim( self::short_class( $data['class'] ?? '' ) . ' ' . $place ), 0, $set );
				break;
			case 'client_error':
				Store::event( 'js', $place, $text( 'class' ), 0, [ 'view' => $text( 'view' ) ] + $set );
				break;
			case 'request_error':
				// Portal 3.0.1: a request of a screen that the portal could not answer. The person read a notice
				// without the message of PHP; the class and the place are what tells one failure from another.
				Store::event( 'request', $place, self::short_class( $data['class'] ?? '' ), 0, $set );
				break;
		}
	}

	private static function take_calls(): array {
		$calls       = self::$calls;
		self::$calls = array_map( static fn(): int => 0, $calls );
		return $calls;
	}

	private static function short_class( $name ): string {
		$name = is_string( $name ) ? $name : '';
		return Scrubber::code( (string) substr( (string) strrchr( '\\' . $name, '\\' ), 1 ) );
	}

	/* ---------------------------------------------------------------------- calls to Microsoft */

	/** Filter used only as a clock: the arguments (tokens included) go back untouched and are not read. */
	public static function call_started( $args ) {
		self::$asked_at = microtime( true );
		return $args;
	}

	public static function call_ended( $response, $context = '', $class = '', $args = [], $url = '' ): void {
		$ms             = self::$asked_at > 0 ? (int) round( ( microtime( true ) - self::$asked_at ) * 1000 ) : 0;
		self::$asked_at = 0.0;
		$address        = Scrubber::address( (string) $url );
		$source         = '' === $address ? null : self::source();
		if ( null === $source ) {
			return; // another service, or another plugin talking to Microsoft
		}
		$method = is_array( $args ) ? strtoupper( Scrubber::code( $args['method'] ?? 'GET' ) ) : 'GET';
		$name   = $method . ' ' . $address;
		$detail = [ 'source' => $source ];
		if ( is_wp_error( $response ) ) {
			$code = Scrubber::network_code( $response->get_error_message() );
			Store::event( 'graph', $name, $code, $ms, $detail );
		} else {
			$status = (int) wp_remote_retrieve_response_code( $response );
			$body   = $status >= 400 || str_ends_with( $address, '/$batch' ) ? (string) wp_remote_retrieve_body( $response ) : '';
			$code   = Scrubber::answer_code( $status, $body );
			if ( $status >= 400 ) {
				$id     = (string) ( wp_remote_retrieve_header( $response, 'request-id' ) ?: wp_remote_retrieve_header( $response, 'x-ms-request-id' ) );
				$wait   = (string) wp_remote_retrieve_header( $response, 'retry-after' );
				$detail += [
					'request_id'  => preg_match( '/^[0-9a-f-]{36}$/iD', $id ) ? $id : null, // what Microsoft's support asks for
					'retry_after' => ctype_digit( $wait ) ? (int) $wait : null,
				];
			}
			Store::event( 'graph', $name, $code, $ms, $detail );
			// A batch answers 200 even when some of its parts were refused.
			if ( '' !== $body && $status < 400 && preg_match_all( '/"status"\s*:\s*([45]\d\d)\b/', substr( $body, 0, 2 * MB_IN_BYTES ), $m ) ) {
				foreach ( array_count_values( $m[1] ) as $part => $hits ) {
					Store::event( 'graph', $name, $part . ' em lote', 0, $detail, $hits );
				}
				self::$calls['throttled'] += count( array_keys( $m[1], '429', true ) );
			}
		}
		++self::$calls['calls'];
		self::$calls['calls_ms']     += $ms;
		self::$calls['throttled']    += str_starts_with( $code, '429' ) ? 1 : 0;
		self::$calls['failed_calls'] += Hints::is_failure( $name, $code ) ? 1 : 0;
	}

	/** Line of the portal that asked for the call; null when it was not the portal. */
	private static function source(): ?string {
		$last = null;
		foreach ( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS, 25 ) as $frame ) { // phpcs:ignore WordPress.PHP.DevelopmentFunctions
			$file = (string) ( $frame['file'] ?? '' );
			if ( ! preg_match( '#[\\\\/]' . Plugin::PORTAL . '[\\\\/](.+)$#', $file, $m ) ) {
				continue;
			}
			$last = str_replace( '\\', '/', $m[1] ) . ':' . (int) $frame['line'];
			if ( ! preg_match( '#class-(graph-client|exchange-client|report-base)\.php$#', $m[1] ) ) {
				break; // the report itself, not the code every report shares
			}
		}
		return $last;
	}

	/* -------------------------------------------------------------------------- errors of PHP */

	/** Warnings and notices in the portal's files. The site's own error handling goes on as before. */
	public static function php_error( $type, $message, $file = '', $line = 0, ...$more ) {
		try {
			if ( ( error_reporting() & $type ) && Scrubber::is_ours( (string) $file ) ) { // phpcs:ignore WordPress.PHP.DevelopmentFunctions
				$own = $type & ( E_USER_WARNING | E_USER_NOTICE | E_USER_DEPRECATED | E_USER_ERROR );
				Store::event( 'php', Scrubber::place( (string) $file, (int) $line ), self::LEVELS[ $type ] ?? 'Error', 0, [ 'message' => $own ? '' : Scrubber::message( (string) $message ) ] );
			}
		} catch ( \Throwable $e ) {
			unset( $e );
		}
		return self::$previous_handler ? call_user_func( self::$previous_handler, $type, $message, $file, $line, ...$more ) : false;
	}

	/** Runs when PHP ends the request, also after a fatal error. */
	public static function request_ended(): void {
		self::$spare = null;
		$error       = error_get_last();
		if ( $error && in_array( $error['type'], self::FATAL, true ) ) {
			$limit = wp_convert_hr_to_bytes( (string) ini_get( 'memory_limit' ) );
			if ( $limit > 0 && memory_get_usage( true ) > $limit - 8 * MB_IN_BYTES ) {
				@ini_set( 'memory_limit', (string) ( memory_get_usage( true ) + 16 * MB_IN_BYTES ) ); // phpcs:ignore WordPress.PHP
			}
			self::fatal( $error );
		}
		Store::flush();
	}

	private static function fatal( array $error ): void {
		$text = (string) $error['message'];
		$file = (string) $error['file'];
		$line = (int) $error['line'];
		// An exception that nobody caught: its text stays out, because it may name people.
		$uncaught = preg_match( '/^Uncaught ([\w\\\\]+)/', $text, $m ) ? self::short_class( $m[1] ) : '';
		if ( ! Scrubber::is_ours( $file ) && preg_match( '#\#\d+ (\S*[\\\\/]' . Plugin::PORTAL . '[\\\\/][^\s(]+\.php)\((\d+)\)#', $text, $m ) ) {
			[ $file, $line ] = [ $m[1], (int) $m[2] ]; // thrown in WordPress, called by the portal
		}
		$code = match ( true ) {
			str_contains( $text, 'Allowed memory size' )     => 'Fatal memória',
			str_contains( $text, 'Maximum execution time' )  => 'Fatal tempo',
			default                                          => trim( 'Fatal ' . $uncaught ),
		};
		Store::event( 'php', Scrubber::place( $file, $line ) ?: 'fora do WordPress', $code, 0, [ 'message' => '' === $uncaught ? Scrubber::message( $text ) : '' ] );
	}
}
