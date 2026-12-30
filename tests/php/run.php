<?php
/**
 * Runs every test-*.php in its own process, inside a real WordPress made for tests.
 *
 *   php tests/php/run.php <folder of WordPress> [part of a file name]
 *
 * The site must have WP_ENVIRONMENT_TYPE "local": the tests replace the portal by a stand-in,
 * write to the database and remove the plugin.
 */
$site = rtrim( str_replace( '\\', '/', $argv[1] ?? (string) getenv( 'WP_PATH' ) ), '/' );
if ( '' === $site || ! is_file( $site . '/wp-load.php' ) ) {
	fwrite( STDERR, "Usage: php tests/php/run.php <folder of WordPress> [part of a file name]\n" );
	exit( 2 );
}
if ( ! preg_match( "/WP_ENVIRONMENT_TYPE'\s*,\s*'local'/", (string) file_get_contents( $site . '/wp-config.php' ) ) ) {
	fwrite( STDERR, "This site is not marked as local (WP_ENVIRONMENT_TYPE). Nothing was done.\n" );
	exit( 2 );
}

function copy_tree( string $from, string $to ): void {
	is_dir( $to ) || mkdir( $to, 0777, true );
	foreach ( scandir( $from ) as $name ) {
		if ( '.' !== $name[0] ) {
			is_dir( "$from/$name" ) ? copy_tree( "$from/$name", "$to/$name" ) : copy( "$from/$name", "$to/$name" );
		}
	}
}
copy_tree( dirname( __DIR__, 2 ) . '/wordpress/jornada365-tenant-diagnostics', $site . '/wp-content/plugins/jornada365-tenant-diagnostics' );
copy_tree( __DIR__ . '/portal', $site . '/wp-content/plugins/jornada365-tenant-portal' );

$failed = 0;
$total  = 0;
$php    = escapeshellarg( PHP_BINARY ) . ( php_ini_loaded_file() ? ' -c ' . escapeshellarg( php_ini_loaded_file() ) : '' );
foreach ( glob( __DIR__ . '/test-*.php' ) as $file ) {
	if ( isset( $argv[2] ) && ! str_contains( basename( $file ), $argv[2] ) ) {
		continue;
	}
	$out = [];
	exec( $php . ' ' . escapeshellarg( $file ) . ' ' . escapeshellarg( $site ) . ' 2>&1', $out );
	$result = json_decode( (string) end( $out ), true );
	if ( ! is_array( $result ) || ( ! $result['ok'] && ! $result['failed'] ) ) {
		echo '✗ ', basename( $file ), " stopped\n      ", implode( "\n      ", array_slice( $out, -12 ) ), "\n";
		++$failed;
		continue;
	}
	$total  += $result['ok'];
	$failed += count( $result['failed'] );
	echo $result['failed'] ? '✗ ' : '✓ ', basename( $file ), ' (', $result['ok'], ")\n";
	foreach ( $result['failed'] as $f ) {
		echo '    ✗ ', $f, "\n";
	}
}
echo "\n", $total, ' passed, ', $failed, " failed\n";
exit( $failed ? 1 : 0 );
