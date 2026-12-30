<?php
/** The last one: removes the plugin's data. */
require __DIR__ . '/lib.php';
use J365TD\Installer;

test( 'uninstalling leaves nothing behind', function () {
	global $wpdb;
	$GLOBALS['answers'] = [ '/status/run' => [ 200, [ 'collector' => '1' ] ] ];
	$made = J365TD\Access::create();
	J365TD\Scrubber::organization( 'x' );
	update_option( 'j365td_settings', [ 'days' => 3 ] );
	same( [], Installer::missing_tables() );
	ok( wp_next_scheduled( Installer::CRON ) );

	define( 'WP_UNINSTALL_PLUGIN', PLUGIN );
	require WP_PLUGIN_DIR . '/jornada365-tenant-diagnostics/uninstall.php';

	same( 2, count( Installer::missing_tables() ) );
	same( [], $wpdb->get_col( "SELECT option_name FROM {$wpdb->options} WHERE option_name LIKE 'j365td%' OR option_name LIKE '%_transient_j365td%'" ) );
	same( [ false, null, false, false ], [ wp_next_scheduled( Installer::CRON ), get_role( Installer::ROLE ), get_role( 'administrator' )->has_cap( Installer::CAPABILITY ), get_user_by( 'login', $made['login'] ) ] );
	J365TD\Store::event( 'php', 'x', 'y' );
	J365TD\Store::flush(); // a request that was running does not fail without the tables
} );

test( 'and it can be installed again', function () {
	Installer::maybe_upgrade();
	same( [], Installer::missing_tables() );
	ok( get_role( Installer::ROLE )->has_cap( Installer::CAPABILITY ) && ! get_role( Installer::ROLE )->has_cap( 'read' ) );
} );
