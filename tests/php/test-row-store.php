<?php
/** The compressed large-table representation must be invisible to consumers. */
use J365TP\{Report_Cache, Row_Store, Stored_Result};

require __DIR__ . '/lib.php';

test( 'sorting spans full and partial blocks and preserves ties, empty rows and escaping', function () {
	foreach ( [ 0, 1, 499, 500, 501, 1001 ] as $length ) {
		$store = new Row_Store();
		$input = [];
		for ( $i = 0; $i < $length; ++$i ) {
			$row = [ 'id' => $i, 'used' => $i % 7, 'label' => "Ação \"∆\"\n,]}/", 'more' => [ null, false, [ 'a' => 'ç' ] ] ];
			$store->add( $row );
			$input[] = $row;
		}
		$sorted = $store->sorted( 'used' );
		same( $input, iterator_to_array( $store ), 'unchanged source' );
		usort( $input, static fn( $a, $b ) => $b['used'] <=> $a['used'] );
		same( $length, count( $sorted ) );
		same( $input, iterator_to_array( $sorted ), 'stable order' );
		$saved    = Report_Cache::encode( [ 'rows' => $sorted ] );
		$restored = Row_Store::restore( Report_Cache::decode( $saved ) )['rows'];
		$restored->add( [ 'id' => 'last' ] );
		$input[] = [ 'id' => 'last' ];
		same( $input, delivered( [ 'rows' => $restored ] )['rows'], 'checkpoint and append' );
	}
} );

test( 'the streamed JSON is byte-identical, including multi-byte text across block boundaries', function () {
	$store = new Row_Store();
	for ( $i = 0; $i < 4000; ++$i ) {
		$store->add( [ 'name' => "🟢 ação $i", 'value' => hash( 'sha256', (string) $i ) ] );
	}
	$compressed = Report_Cache::document( [ 'rows' => $store, 'info' => 'fim' ] );
	ok( strlen( $compressed ) > 65536, 'multiple compressed blocks' );
	$result = new Stored_Result( $compressed );
	for ( $i = 0; $i < 2; ++$i ) {
		ob_start();
		$result->send();
		same( gzuncompress( $compressed ), ob_get_clean(), 'repeatable delivery' );
	}
} );
