<?php
require __DIR__ . '/lib.php';
require __DIR__ . '/contract.php';

// The other files test the plugin with a stand-in for the portal. This one reads the portal of this repository.
test( 'what the plugin reads from the portal is what the portal of this repository gives', function () {
	$problems = portal_contract( dirname( __DIR__, 3 ) . '/wordpress/jornada365-tenant-portal' );
	if ( $problems ) {
		throw new RuntimeException( count( $problems ) . " difference(s):\n      - " . implode( "\n      - ", $problems ) );
	}
} );
