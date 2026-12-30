<?php
/** Each failure stops a PHP process of its own; this one reads what was left in the database. */
if ( isset( $argv[2] ) ) {
	$GLOBALS['results'] = null;
	$_SERVER['HTTP_HOST'] = 'localhost';
	$_SERVER['REQUEST_METHOD'] = 'GET';
	require $argv[1] . '/wp-load.php';
	$GLOBALS['results'] = null;
	eval( base64_decode( $argv[2] ) );
	exit;
}
require __DIR__ . '/lib.php';

function crash( string $code ): string {
	global $argv;
	exec( escapeshellarg( PHP_BINARY ) . ( php_ini_loaded_file() ? ' -c ' . escapeshellarg( php_ini_loaded_file() ) : '' ) . ' -d display_errors=0 -d memory_limit=96M ' . escapeshellarg( __FILE__ ) . ' ' . escapeshellarg( $argv[1] ) . ' ' . base64_encode( $code ) . ' 2>&1', $out );
	return implode( "\n", $out );
}

test( 'memory exhausted', function () {
	clean();
	crash( 'J365TP\Report::memory();' );
	$seen = occurrences( [ 'php' ] );
	if ( ! shutdown_runs_after_memory_ends() ) {
		same( [], array_keys( $seen ), 'this PHP ends the process at once: nothing can be written' );
		return;
	}
	same( [ 'php | jornada365-tenant-portal/includes/class-report.php:17 | Fatal memória' ], array_keys( $seen ) );
	ok( str_starts_with( reset( $seen )['detail']['message'], 'Allowed memory size of ' ) );
} );

test( 'time exhausted', function () {
	clean();
	crash( 'J365TP\Report::time();' );
	$seen = array_keys( occurrences( [ 'php' ] ) );
	ok( 1 === count( $seen ) && preg_match( '/class-report\.php:2\d \| Fatal tempo$/', $seen[0] ), show( $seen ) );
} );

test( 'an exception nobody caught: its text stays out', function () {
	clean();
	crash( 'J365TP\Report::uncaught();' );
	same( [ 'php | jornada365-tenant-portal/includes/class-report.php:27 | Fatal DomainException' ], array_keys( occurrences( [ 'php' ] ) ) );
	no_secrets( everything_stored() );
} );

test( 'an error inside WordPress points to the line of the portal that caused it', function () {
	clean();
	crash( 'J365TP\Report::inside_wordpress();' );
	$seen = array_keys( occurrences( [ 'php' ] ) );
	ok( 1 === count( $seen ) && preg_match( '/^php \| jornada365-tenant-portal\/includes\/class-report\.php:3\d \| Fatal TypeError$/', $seen[0] ), show( $seen ) );
	no_secrets( everything_stored() );
} );

test( 'a fatal error of another plugin is registered too', function () {
	clean();
	crash( 'require_once ABSPATH . "wp-admin/includes/file.php"; get_file_data( [], [] );' );
	$seen = array_keys( occurrences( [ 'php' ] ) );
	ok( 1 === count( $seen ) && str_contains( $seen[0], 'wp-includes/' ), show( $seen ) );
} );

test( 'a report that dies is marked, even when the portal says it after everybody else', function () {
	clean();
	crash( 'J365TP\Telemetry::emit( "job_start", [ "report" => "identity", "run" => "dddddddddddd" ] ); J365TP\Report::crash_announced_late( "dddddddddddd" );' );
	if ( ! shutdown_runs_after_memory_ends() ) {
		same( [], runs(), 'this PHP ends the process at once: the portal reports the report as interrupted on the next poll' );
		return;
	}
	$r = runs()[0];
	same( [ 'identity', 'crash', 'memory', '2.1.0' ], [ $r['report'], $r['outcome'], $r['code'], $r['version'] ] );
	ok( isset( occurrences()['job | identity | interrompido memory'] ) );
} );
