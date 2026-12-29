<?php
/** Runs every test-*.php in its own process. Usage: php tests/php/run.php [part of a file name] */
$failed = 0;
$total  = 0;
foreach ( glob( __DIR__ . '/test-*.php' ) as $file ) {
	if ( isset( $argv[1] ) && ! str_contains( basename( $file ), $argv[1] ) ) {
		continue;
	}
	$ini = php_ini_loaded_file();
	$out = [];
	exec( escapeshellarg( PHP_BINARY ) . ( $ini ? ' -c ' . escapeshellarg( $ini ) : '' ) . ' ' . escapeshellarg( $file ) . ' 2>&1', $out );
	$result = json_decode( (string) end( $out ), true );
	if ( ! is_array( $result ) || ( ! $result['ok'] && ! $result['failed'] ) ) {
		echo "✗ ", basename( $file ), " stopped\n      ", implode( "\n      ", array_slice( $out, -12 ) ), "\n";
		$failed++;
		continue;
	}
	$total  += $result['ok'];
	$failed += count( $result['failed'] );
	echo $result['failed'] ? '✗ ' : '✓ ', basename( $file ), ' (', $result['ok'], ")\n";
	foreach ( $result['failed'] as $f ) {
		echo "    ✗ ", $f, "\n";
	}
}
echo "\n", $total, ' passed, ', $failed, " failed\n";
exit( $failed ? 1 : 0 );
