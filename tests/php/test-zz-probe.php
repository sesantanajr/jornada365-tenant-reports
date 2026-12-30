<?php
/** Temporary: what PHP does after it runs out of memory, in this environment. Removed once understood. */
require __DIR__ . '/lib.php';

test( 'probe', function () {
	$ran   = 'register_shutdown_function( function () { fwrite( STDERR, "[ran used=" . memory_get_usage() . " real=" . memory_get_usage( true ) . "]" ); } );';
	$hog   = '$x = []; while ( true ) { $x[] = str_repeat( "x", 100000 + count( $x ) % 2 ); }';
	$cases = [
		'base'      => [ '', "$ran ini_set( 'memory_limit', '64M' ); $hog" ],
		'flag'      => [ '-d memory_limit=64M', "$ran $hog" ],
		'ob'        => [ '', "ob_start(); $ran ini_set( 'memory_limit', '64M' ); $hog" ],
		'big'       => [ '', "$ran ini_set( 'memory_limit', '64M' ); \$x = []; while ( true ) { \$x[] = str_repeat( 'x', 3000000 + count( \$x ) % 2 ); }" ],
		'small'     => [ '', "$ran ini_set( 'memory_limit', '64M' ); \$x = []; while ( true ) { \$x[] = str_repeat( 'x', 100 + count( \$x ) % 2 ); }" ],
		'noini'     => [ '-n', "$ran ini_set( 'memory_limit', '64M' ); $hog" ],
		'function'  => [ '', "$ran ini_set( 'memory_limit', '64M' ); function hog() { $hog } hog();" ],
		'spare'     => [ '', "\$spare = str_repeat( ' ', 1048576 ); register_shutdown_function( function () { \$GLOBALS['spare'] = ''; \$w = str_repeat( 'w', 300000 ); fwrite( STDERR, '[ran with spare ' . strlen( \$w ) . ']' ); } ); ini_set( 'memory_limit', '64M' ); $hog" ],
		'stderr'    => [ '-d display_errors=stderr', "$ran ini_set( 'memory_limit', '64M' ); $hog" ],
		'nodisplay' => [ '-d display_errors=0 -d log_errors=0', "$ran ini_set( 'memory_limit', '64M' ); $hog" ],
	];
	$ini  = php_ini_loaded_file();
	$seen = [ 'PHP ' . PHP_VERSION . ' ' . PHP_OS_FAMILY . ' ini=' . $ini . ' display=' . ini_get( 'display_errors' ) . ' log=' . ini_get( 'log_errors' ) . ' error_log=' . ini_get( 'error_log' ) . ' ext=' . implode( ',', get_loaded_extensions() ) ];
	foreach ( $cases as $name => [ $flags, $code ] ) {
		$file = sys_get_temp_dir() . '/j365-probe-' . getmypid() . '.php';
		file_put_contents( $file, '<?php ' . $code );
		$out = [];
		exec( escapeshellarg( PHP_BINARY ) . ( $ini && '-n' !== $flags ? ' -c ' . escapeshellarg( $ini ) : '' ) . " $flags " . escapeshellarg( $file ) . ' 2>&1', $out, $exit );
		@unlink( $file );
		$all    = preg_replace( '/\s+/', ' ', implode( ' ', $out ) );
		$seen[] = "$name: exit $exit: " . ( preg_match( '/tried to allocate \d+/', $all, $m ) ? $m[0] : 'no fatal shown' ) . ( substr_count( $all, 'Allowed memory' ) > 1 ? ' (twice)' : '' ) . ' | ' . ( preg_match( '/\[ran[^\]]*\]/', $all, $m ) ? $m[0] : 'SHUTDOWN FUNCTION DID NOT RUN' ) . ' | ...' . substr( $all, -90 );
	}
	throw new RuntimeException( implode( "\n      ", $seen ) );
} );
