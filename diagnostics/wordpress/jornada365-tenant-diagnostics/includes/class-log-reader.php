<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Error log of PHP: what happened before this plugin was installed. Only the end of the file is
 * read, nothing is stored, and each line is reduced to level, file, line and the engine's own words.
 */
final class Log_Reader {

	private const TAIL = 1048576;

	/** Logs of this site that PHP can read. */
	public static function files(): array {
		$found = [];
		$debug = defined( 'WP_DEBUG_LOG' ) ? WP_DEBUG_LOG : false;
		foreach ( [ is_string( $debug ) ? $debug : '', WP_CONTENT_DIR . '/debug.log', (string) ini_get( 'error_log' ), ABSPATH . 'error_log', ABSPATH . 'wp-admin/error_log' ] as $file ) {
			if ( '' !== $file && 'syslog' !== $file && @is_file( $file ) && @is_readable( $file ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
				$found[ (string) realpath( $file ) ] = true;
			}
		}
		return array_keys( $found );
	}

	/** Errors of the portal, fatal errors of anyone and database errors caused by the portal. */
	public static function summary( int $days ): array {
		$since = time() - $days * DAY_IN_SECONDS;
		$found = [];
		foreach ( self::files() as $file ) {
			foreach ( self::lines( $file ) as $line ) {
				$entry = self::parse( $line );
				if ( ! $entry || $entry['time'] < $since ) {
					continue;
				}
				$key           = $entry['name'] . '|' . $entry['code'];
				$seen          = $found[ $key ] ?? [ 'name' => $entry['name'], 'code' => $entry['code'], 'message' => $entry['message'], 'hits' => 0, 'first' => $entry['time'], 'last' => 0 ];
				$seen['first'] = min( $seen['first'], $entry['time'] );
				$seen['last']  = max( $seen['last'], $entry['time'] );
				++$seen['hits'];
				$found[ $key ] = $seen;
			}
		}
		usort( $found, static fn( array $a, array $b ): int => [ $b['hits'], $b['last'] ] <=> [ $a['hits'], $a['last'] ] );
		return array_map(
			static fn( array $x ): array => [ 'name' => $x['name'], 'code' => $x['code'], 'message' => $x['message'], 'hits' => $x['hits'], 'first_at' => gmdate( 'Y-m-d\TH:i:s\Z', $x['first'] ), 'last_at' => gmdate( 'Y-m-d\TH:i:s\Z', $x['last'] ) ],
			array_slice( $found, 0, 50 )
		);
	}

	private static function lines( string $file ): \Generator {
		$h = @fopen( $file, 'rb' ); // phpcs:ignore WordPress
		if ( ! $h ) {
			return;
		}
		$size = (int) filesize( $file );
		if ( $size > self::TAIL ) {
			fseek( $h, -self::TAIL, SEEK_END );
			fgets( $h, 65536 ); // the first line is probably cut
		}
		while ( false !== ( $line = fgets( $h, 65536 ) ) ) {
			yield $line;
		}
		fclose( $h ); // phpcs:ignore WordPress
	}

	/** @return array{time: int, name: string, code: string, message: string}|null */
	public static function parse( string $line ): ?array {
		if ( ! preg_match( '/^\[([^\]]{10,40})\] (.+)$/s', rtrim( $line ), $m ) ) {
			return null; // continuation of the previous line (stack trace)
		}
		$time = (int) strtotime( $m[1] );
		$text = $m[2];
		if ( str_starts_with( $text, 'WordPress database error ' ) ) {
			if ( ! str_contains( $text, 'J365TP\\' ) && ! str_contains( $text, 'J365TD\\' ) && ! preg_match( '/\bj365(td)?_\w+/', $text ) ) {
				return null;
			}
			return [ 'time' => $time, 'name' => 'banco de dados', 'code' => 'Database', 'message' => Scrubber::message( substr( $text, 25 ) ) ];
		}
		if ( ! preg_match( '/^PHP (Fatal error|Parse error|Warning|Notice|Deprecated|Recoverable fatal error):\s+(.*?) in (.+?)(?: on line |:)(\d+)\s*$/s', $text, $e ) ) {
			return null;
		}
		$fatal = (bool) preg_match( '/fatal|parse/i', $e[1] );
		if ( ! $fatal && ! Scrubber::is_ours( $e[3] ) ) {
			return null;
		}
		$uncaught = preg_match( '/^Uncaught ([\w\\\\]+)/', $e[2], $u ) ? substr( (string) strrchr( '\\' . $u[1], '\\' ), 1 ) : '';
		return [
			'time'    => $time,
			'name'    => Scrubber::place( $e[3], (int) $e[4] ) ?: 'fora do WordPress',
			'code'    => trim( ( $fatal ? 'Fatal' : $e[1] ) . ' ' . $uncaught ),
			'message' => '' === $uncaught ? Scrubber::message( $e[2] ) : '',
		];
	}
}
