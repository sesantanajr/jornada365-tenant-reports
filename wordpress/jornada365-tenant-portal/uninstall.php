<?php
/**
 * Uninstall: remove tables, options, transients, scheduled events and the images of the brand, on
 * every site of a network. Runs only when the plugin is deleted via WP admin.
 */
if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

/** Everything this plugin keeps for the current site. */
function j365tp_uninstall_site(): void {
	global $wpdb;
	foreach ( [ 'tenants', 'sessions', 'jobs', 'cache', 'app_allowlist', 'audit', 'identity_history' ] as $t ) {
		$wpdb->query( 'DROP TABLE IF EXISTS ' . $wpdb->prefix . 'j365_' . $t ); // phpcs:ignore WordPress.DB.PreparedSQL
	}
	delete_option( 'j365tp_settings' );
	delete_option( 'j365tp_db_version' );
	foreach ( [ 'j365tp_credential', 'j365tp_brand', 'j365tp_settings_rev', 'j365tp_setup_code', 'j365tp_purge_page_cache', 'j365tp_page_cache_purged_at', 'j365tp_sku_catalog', 'j365tp_maintenance' ] as $o ) { // includes the encrypted certificate private key
		delete_option( $o );
	}
	// The transients with a fixed name go through WordPress, which also reaches an object cache. The
	// others are named after a hash: they leave the options table here and expire by themselves elsewhere.
	foreach ( [ 'j365tp_jwks', 'j365tp_jwks_fresh', 'j365tp_db_retry', 'j365tp_rules_retry' ] as $t ) {
		delete_transient( $t );
	}
	$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE '_transient_j365tp_%' OR option_name LIKE '_transient_timeout_j365tp_%'" );
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( 'j365tp_brand_' ) . '%' ) );
	wp_clear_scheduled_hook( 'j365tp_hourly_maintenance' );
	wp_clear_scheduled_hook( 'j365tp_identity_score_work' );
	wp_clear_scheduled_hook( 'j365tp_brand_refresh' );

	// The images made from the logo (uploads/j365tp-brand/): the files, then the folder when nothing else is in it.
	$uploads = wp_get_upload_dir();
	$dir     = empty( $uploads['basedir'] ) ? '' : rtrim( (string) $uploads['basedir'], '/\\' ) . '/j365tp-brand';
	if ( '' !== $dir && is_dir( $dir ) && ! is_link( $dir ) ) {
		foreach ( (array) scandir( $dir ) as $name ) {
			if ( is_file( $dir . '/' . $name ) || is_link( $dir . '/' . $name ) ) {
				wp_delete_file( $dir . '/' . $name );
			}
		}
		if ( 2 === count( (array) scandir( $dir ) ) ) {
			rmdir( $dir );
		}
	}
}

if ( is_multisite() ) {
	foreach ( get_sites( [ 'fields' => 'ids', 'number' => 0 ] ) as $j365tp_site ) {
		switch_to_blog( (int) $j365tp_site );
		j365tp_uninstall_site();
		restore_current_blog();
	}
} else {
	j365tp_uninstall_site();
}
delete_site_transient( 'j365tp_release' );
