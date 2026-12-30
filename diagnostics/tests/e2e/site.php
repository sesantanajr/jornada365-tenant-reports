<?php
/** Prepares the WordPress of the end-to-end test. Called by run.mjs: php site.php <WordPress> activate|open|close */
[ , $site, $step ]         = $argv;
$_SERVER['HTTP_HOST']      = (string) parse_url( getenv( 'J365_E2E_URL' ), PHP_URL_HOST ) . ':' . parse_url( getenv( 'J365_E2E_URL' ), PHP_URL_PORT );
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REMOTE_ADDR']    = '127.0.0.1';
require $site . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
require_once ABSPATH . 'wp-admin/includes/user.php';

const PLUGINS = [ 'jornada365-tenant-portal/jornada365-tenant-portal.php', 'jornada365-tenant-diagnostics/jornada365-tenant-diagnostics.php' ];

/** The answer to run.mjs. An error of the database never passes in silence. */
function answer( array $data = [] ): void {
	// Before it creates a table, WordPress (dbDelta) asks MySQL to describe it and keeps the "no such table" answer.
	$errors = array_filter(
		(array) ( $GLOBALS['EZSQL_ERROR'] ?? [] ),
		static fn( $e ) => ! preg_match( '/^DESCRIBE \S+;?$/', trim( (string) $e['query'] ) )
	);
	foreach ( $errors as $e ) {
		fwrite( STDERR, 'Database: ' . wp_strip_all_tags( (string) $e['error_str'] ) . "\n  " . $e['query'] . "\n" );
	}
	if ( $errors ) {
		exit( 1 );
	}
	echo wp_json_encode( (object) $data );
	exit;
}

if ( 'activate' === $step ) {
	global $wpdb;
	deactivate_plugins( PLUGINS, true );
	// The other tests leave simpler tables in the place of the ones of the portal: start as a new site.
	foreach ( $wpdb->get_col( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $wpdb->prefix . 'j365' ) . '%' ) ) as $table ) {
		$wpdb->query( "DROP TABLE `{$table}`" );
	}
	foreach ( PLUGINS as $file ) {
		$error = activate_plugin( $file );
		if ( is_wp_error( $error ) ) {
			fwrite( STDERR, $file . ': ' . $error->get_error_message() . "\n" );
			exit( 1 );
		}
	}
	if ( ! get_option( 'permalink_structure' ) ) {
		$GLOBALS['wp_rewrite']->set_permalink_structure( '/%postname%/' );
	}
	answer();
}

if ( 'close' === $step ) {
	J365TD\Access::revoke();
	answer();
}

// Two reports, as the portal announces them: one ends, the other is refused for lack of a license.
$say = static fn( string $event, array $data ) => do_action( 'j365tp_event', $event, $data + [ 'version' => J365TP_VERSION ] );
$say( 'job_start', [ 'report' => 'identity', 'run' => 'e2e000000001' ] );
$say( 'job_step', [ 'report' => 'identity', 'run' => 'e2e000000001', 'status' => 'done', 'ms' => 900, 'peak_mb' => 40, 'pages' => 3 ] );
$say( 'job_done', [ 'report' => 'identity', 'run' => 'e2e000000001', 'rows' => 37150, 'seconds' => 12 ] );
$say( 'job_start', [ 'report' => 'risk', 'run' => 'e2e000000002' ] );
$say( 'job_error', [ 'report' => 'risk', 'run' => 'e2e000000002', 'kind' => 'license', 'status' => 403, 'code' => 'Authentication_RequestFromNonPremiumTenantOrB2CTenant' ] );
J365TD\Store::flush();

$made = J365TD\Access::create();
if ( is_wp_error( $made ) ) {
	fwrite( STDERR, $made->get_error_message() . "\n" );
	exit( 1 );
}
answer( $made + [ 'portal' => J365TP_VERSION, 'collector' => J365TD_VERSION, 'secrets' => [ (string) get_option( 'admin_email' ), untrailingslashit( ABSPATH ) ] ] );
