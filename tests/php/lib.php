<?php
/** Shared by every test file: WordPress stand-ins, a signed-in session and the report runner. */
ob_start(); // cookies need untouched headers
require __DIR__ . '/wordpress.php';
require __DIR__ . '/database.php';
require __DIR__ . '/microsoft.php';
$GLOBALS['wpdb'] = new Test_Database();

$GLOBALS['results'] = [ 'ok' => 0, 'failed' => [] ];
function test( string $name, callable $fn ): void {
	try {
		$fn();
		$GLOBALS['results']['ok']++;
	} catch ( Throwable $e ) {
		$GLOBALS['results']['failed'][] = $name . "\n      " . $e->getMessage() . ' (' . basename( $e->getFile() ) . ':' . $e->getLine() . ')';
	}
}
function show( $v ): string { return mb_strimwidth( (string) json_encode( $v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR ), 0, 600, '…' ); }
function same( $expected, $actual, string $what = '' ): void {
	if ( $expected !== $actual ) {
		throw new RuntimeException( ( $what ? $what . ': ' : '' ) . 'expected ' . show( $expected ) . ', got ' . show( $actual ) );
	}
}
function ok( $value, string $what = 'condition' ): void { same( true, (bool) $value, $what ); }
register_shutdown_function( static function (): void {
	$r = $GLOBALS['results'];
	if ( null === $r ) {
		return; // a process that a test started: exit() here would stop the plugin's own shutdown function
	}
	ob_end_clean();
	// A fatal error ends the file in the middle: the tests after it never ran, and that is a failure.
	$last  = error_get_last();
	$fatal = $last && ( $last['type'] & ( E_ERROR | E_PARSE | E_CORE_ERROR | E_COMPILE_ERROR | E_USER_ERROR ) ) ? $last['message'] . ' (' . basename( $last['file'] ) . ':' . $last['line'] . ')' : '';
	if ( '' !== $fatal ) {
		$r['failed'][] = 'the file stopped: ' . $fatal;
	}
	echo json_encode( $r + [ 'fatal' => $fatal ] ), "\n";
	exit( $r['failed'] ? 1 : 0 );
} );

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

function sign_in(): void { same( '', J365TP\Delegated::accept( 'graph', token(), TENANT, OID, APP_ID ), 'token' ); }
function session( string $owner = 'owner' ): array {
	return [ 'tenant_id' => TENANT, 'user_oid' => OID, 'upn' => 'admin@contoso.example', 'owner' => $owner, 'data_key' => str_repeat( 'k', 32 ), 'roles' => [], 'sid' => 'sid', 'org' => [] ];
}

/** Microsoft Graph with fixed answers (see microsoft()). Every call is written down in $GLOBALS['calls']. */
function graph( array $routes ): void {
	$GLOBALS['calls'] = [];
	$GLOBALS['http']  = microsoft( $routes, static function ( string $call ): void { $GLOBALS['calls'][] = $call; } );
}
/** The report as the browser receives it, whatever the server keeps long lists in. */
function delivered( array $payload ): array {
	if ( ! method_exists( J365TP\Report_Cache::class, 'document' ) ) {
		return $payload;
	}
	$out = J365TP\Report_Cache::decode( J365TP\Report_Cache::document( $payload ) );
	ok( ! str_contains( json_encode( $out ), '@rows' ), 'no internal shape reaches the browser' );
	return $out;
}

/** The rows of a list, by one of their fields. */
function by( array $rows, string $field ): array { return array_column( $rows, null, $field ); }

/** Runs a report class to the end, without the jobs table. */
function report( string $class, array $params = [] ): array {
	sign_in();
	$r      = new $class( TENANT );
	$params = $r->normalize_params( $params );
	$state  = $r->initial_state( $params );
	for ( $i = 0; $i < 300; $i++ ) {
		$deadline = microtime( true ) + 20;
		$r->set_deadline( $deadline );
		$out   = $r->step( $state, $params, $deadline );
		$state = $out['state'];
		unset( $state['_retry_at'], $state['_retry_reason'] );
		if ( ! empty( $out['done'] ) ) {
			return delivered( $r->finalize( $state, $params ) ) + [ '_warnings' => $state['_warnings'] ?? [], '_steps' => $i + 1 ];
		}
	}
	throw new RuntimeException( 'the report never finished' );
}
