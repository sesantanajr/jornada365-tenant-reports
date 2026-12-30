<?php
/** Shared by every test file: a real WordPress, the plugin, and a stand-in for the portal and for the network. */
ob_start();
$site                      = $argv[1];
$_SERVER['HTTP_HOST']      = 'localhost';
$_SERVER['HTTPS']          = 'on';
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REMOTE_ADDR']    = '127.0.0.1';
define( 'WP_ADMIN', false );
require $site . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
require_once ABSPATH . 'wp-admin/includes/user.php';

const PORTAL = 'jornada365-tenant-portal/jornada365-tenant-portal.php';
const PLUGIN = 'jornada365-tenant-diagnostics/jornada365-tenant-diagnostics.php';

if ( ! is_plugin_active( PORTAL ) || ! is_plugin_active( PLUGIN ) ) {
	activate_plugin( PORTAL );
	activate_plugin( PLUGIN );
	// The plugins of this request are the ones that were active when it started: start again.
	$GLOBALS['results'] = null;
	ob_end_clean();
	passthru( escapeshellarg( PHP_BINARY ) . ( php_ini_loaded_file() ? ' -c ' . escapeshellarg( php_ini_loaded_file() ) : '' ) . ' ' . escapeshellarg( $argv[0] ) . ' ' . escapeshellarg( $site ), $code );
	exit( $code );
}

$GLOBALS['results'] = [ 'ok' => 0, 'failed' => [] ];
function test( string $name, callable $fn ): void {
	try {
		$fn();
		$GLOBALS['results']['ok']++;
	} catch ( Throwable $e ) {
		$GLOBALS['results']['failed'][] = $name . "\n      " . $e->getMessage() . ' (' . basename( $e->getFile() ) . ':' . $e->getLine() . ')';
	}
}
function show( $v ): string { return mb_strimwidth( (string) json_encode( $v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR ), 0, 700, '…' ); }
function same( $expected, $actual, string $what = '' ): void {
	if ( $expected !== $actual ) {
		throw new RuntimeException( ( $what ? $what . ': ' : '' ) . 'expected ' . show( $expected ) . ', got ' . show( $actual ) );
	}
}
function ok( $value, string $what = 'condition' ): void { same( true, (bool) $value, $what ); }
register_shutdown_function( static function (): void {
	if ( null === $GLOBALS['results'] ) {
		return;
	}
	while ( ob_get_level() ) {
		ob_end_clean();
	}
	echo json_encode( $GLOBALS['results'] + [ 'fatal' => error_get_last()['message'] ?? '' ] ), "\n";
} );

/** Answers for the network: address fragment => [ status, body, headers ] or WP_Error. */
$GLOBALS['answers'] = [];
add_filter( 'pre_http_request', static function ( $answer, $args, $url ) {
	foreach ( $GLOBALS['answers'] as $part => $a ) {
		if ( str_contains( $url, $part ) ) {
			$r = is_wp_error( $a ) ? $a : [ 'headers' => new WpOrg\Requests\Utility\CaseInsensitiveDictionary( $a[2] ?? [] ), 'body' => is_string( $a[1] ?? '' ) ? ( $a[1] ?? '' ) : json_encode( $a[1] ), 'response' => [ 'code' => $a[0], 'message' => '' ], 'cookies' => [], 'filename' => null ];
			do_action( 'http_api_debug', $r, 'response', 'test', $args, $url ); // what WordPress does after a real call
			return $r;
		}
	}
	return new WP_Error( 'http_request_failed', 'No answer prepared for ' . $url );
}, PHP_INT_MAX, 3 );

/**
 * Whether this PHP still runs shutdown functions after the memory limit is reached. Most do. Some builds
 * end the process at once with exit code 1 (seen: PHP 8.1.34 for Ubuntu), and then no plugin can write anything.
 */
function shutdown_runs_after_memory_ends(): bool {
	static $answer = null;
	if ( null === $answer ) {
		$file = tempnam( sys_get_temp_dir(), 'j365' );
		file_put_contents( $file, '<?php register_shutdown_function( static function () { fwrite( STDERR, "alive" ); } ); ini_set( "memory_limit", "32M" ); $x = []; while ( true ) { $x[] = str_repeat( "x", 100000 + count( $x ) % 2 ); }' );
		exec( escapeshellarg( PHP_BINARY ) . ' -n ' . escapeshellarg( $file ) . ' 2>&1', $out );
		unlink( $file );
		$answer = str_contains( implode( '', $out ), 'alive' );
	}
	return $answer;
}

function clean(): void { J365TD\Store::flush(); J365TD\Store::delete_before( 0 ); }
/** Occurrences as "kind | name | code" => row. */
function occurrences( array $kinds = [] ): array {
	J365TD\Store::flush();
	$out = [];
	foreach ( J365TD\Store::occurrences( 7, $kinds ) as $e ) {
		$out[ $e['kind'] . ' | ' . $e['name'] . ' | ' . $e['code'] ] = $e;
	}
	return $out;
}
function runs( string $report = '' ): array { J365TD\Store::flush(); return J365TD\Store::runs( 7, 100, $report ); }
/** Everything the plugin keeps in the database, as one text. */
function everything_stored(): string {
	global $wpdb;
	J365TD\Store::flush();
	return json_encode( [ $wpdb->get_results( "SELECT * FROM {$wpdb->prefix}j365td_events" ), $wpdb->get_results( "SELECT * FROM {$wpdb->prefix}j365td_runs" ) ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
}
/** Nothing of a person, a tenant or a session may be in the text. */
function no_secrets( string $text ): void {
	foreach ( [ 'maria', 'contoso', 'segredo', 'Bearer', '11111111-2222', '203.0.113' ] as $word ) {
		ok( ! str_contains( $text, $word ), '"' . $word . '" is not in ' . mb_strimwidth( $text, max( 0, (int) mb_strpos( $text, $word ) - 80 ), 200, '…' ) );
	}
}
