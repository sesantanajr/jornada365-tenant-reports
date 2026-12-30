<?php
/** Local measurement with synthetic rows. PHP 8.2+ supports resetting the memory peak. */
use J365TP\{Report_Cache, Row_Store, Stored_Result};

require __DIR__ . '/wordpress.php';
if ( ! function_exists( 'memory_reset_peak_usage' ) ) {
	exit( "Use PHP 8.2 or newer for this measurement.\n" );
}

$rows = new Row_Store();
for ( $i = 0; $i < 60000; ++$i ) {
	$rows->add( [ 'id' => hash( 'sha256', (string) $i ), 'name' => "Conta $i", 'used' => ( $i * 7919 ) % 123456 ] );
}
memory_reset_peak_usage();
$before = memory_get_usage();
$start  = hrtime( true );
$sorted = $rows->sorted( 'used' );
$ms     = ( hrtime( true ) - $start ) / 1e6;
printf( "Sort: %.1f ms, %d extra peak bytes\n", $ms, memory_get_peak_usage() - $before );

$document = Report_Cache::document( [ 'rows' => $sorted ] );
$result   = new Stored_Result( $document );
$hash     = hash_init( 'sha256' );
// Discard sent bytes after checking them. Do not accumulate a second document in the measuring tool.
ob_start( static function ( $chunk ) use ( $hash ) {
	hash_update( $hash, $chunk );
	return '';
}, 1 );
memory_reset_peak_usage();
$before = memory_get_usage();
$result->send();
$peak = memory_get_peak_usage() - $before;
ob_end_flush();
printf( "Send: %d compressed bytes, %d extra peak bytes, %s\n", strlen( $document ), $peak, hash_final( $hash ) );
