<?php
/**
 * The portal without Microsoft: every request to Microsoft is answered by the fictional organization
 * of the tests (tests/php/tenant.php). Useful to see a change working and to take pictures.
 *
 * It opens the portal without a password, so it only works in a WordPress on your own computer: the
 * environment type must be 'local' and the address must be a loopback address with HTTPS.
 *
 * Usage: create wp-content/mu-plugins/demo.php with the line below, activate the plugin and open
 * https://localhost/?j365demo=signin (add &scenario=basic or &scenario=empty for the other tenants,
 * and &upgrade=1 for a tenant whose app still has only the permissions of the previous version).
 *
 *     <?php require '/path/to/the/repository/tests/demo/demo.php';
 */
if ( ! defined( 'ABSPATH' ) || 'local' !== wp_get_environment_type() || ! in_array( wp_parse_url( home_url(), PHP_URL_HOST ), [ 'localhost', '127.0.0.1' ], true ) ) {
	return;
}
require_once __DIR__ . '/../php/microsoft.php';
require_once __DIR__ . '/../php/tenant.php';

/** The signed-in administrator, who is not one of the fictional employees. */
const DEMO_UPN  = 'alice.abbott@northwind.example';
const DEMO_NAME = 'Alice Abbott';

function demo_scenario(): string { return (string) get_option( 'j365demo_scenario', 'complete' ); }

add_filter( 'pre_http_request', static function ( $answer, array $args, string $url ) {
	static $graph = null;
	$host = (string) wp_parse_url( $url, PHP_URL_HOST );
	// Without the portal there is nothing to demonstrate: the site works as if this file were not here.
	if ( false !== $answer || ! class_exists( J365TP\Spa_Auth::class, false ) || in_array( $host, [ 'localhost', '127.0.0.1' ], true ) ) {
		return $answer;
	}
	if ( 'login.microsoftonline.com' === $host && str_ends_with( $url, '/v2.0/.well-known/openid-configuration' ) ) {
		$answer = http( 200, [ 'issuer' => 'https://login.microsoftonline.com/' . TENANT . '/v2.0' ] );
	} elseif ( in_array( $host, [ 'graph.microsoft.com', 'reports.example.com' ], true ) ) {
		$graph ??= microsoft( [
			'/users/' . OID . '/transitiveMemberOf' => [ 'value' => [ [ 'id' => guid( 'global administrator' ), 'displayName' => 'Global Administrator', 'roleTemplateId' => '62e90394-69f5-4237-9190-012177145e10' ] ] ],
			'/users/' . OID . '?'                   => [ 'id' => OID, 'accountEnabled' => true, 'signInSessionsValidFromDateTime' => days_ago( 30 ) ],
			"/applications(appId='"                 => [ 'id' => guid( 'portal app' ), 'appId' => APP_ID, 'signInAudience' => 'AzureADMyOrg', 'spa' => [ 'redirectUris' => [ J365TP\Spa_Auth::redirect_uri() ] ], 'passwordCredentials' => [], 'keyCredentials' => [] ],
			"/organization/" . TENANT . '/branding' => http( 404, [ 'error' => [ 'code' => 'ResourceNotFound', 'message' => 'No branding.' ] ] ),
		] + Fictional_Tenant::routes( demo_scenario() ) );
		$answer = $graph( $args['method'] ?? 'GET', $url, $args );
	} else {
		return new WP_Error( 'demo_offline', 'The demonstration does not use the network.' );
	}
	return is_wp_error( $answer ) ? $answer : $answer + [ 'cookies' => [], 'filename' => null ];
}, 10, 3 );

add_action( 'template_redirect', static function (): void {
	if ( 'signin' !== ( $_GET['j365demo'] ?? '' ) || ! class_exists( J365TP\Session::class ) ) {
		return;
	}
	$scenario = (string) ( $_GET['scenario'] ?? 'complete' );
	update_option( 'j365demo_scenario', in_array( $scenario, [ 'basic', 'empty' ], true ) ? $scenario : 'complete', false );
	J365TP\Tenant_Repository::register_app( TENANT, APP_ID, guid( 'portal app' ), DEMO_UPN, 'auto' );
	J365TP\Session::create( TENANT, OID, DEMO_UPN, DEMO_NAME, [ [ 'id' => '62e90394-69f5-4237-9190-012177145e10', 'name' => 'Global Administrator' ] ], [ 'name' => 'Northwind Traders', 'domain' => 'northwind.example' ] );
	$granted = J365TP\Settings::graph_scopes();
	if ( ! empty( $_GET['upgrade'] ) ) {
		$granted = array_values( array_diff( $granted, array_keys( J365TP\Settings::PERMISSION_UNLOCKS ) ) );
	}
	$scopes = implode( ' ', $granted );
	$state  = [
		'tid' => TENANT, 'clientId' => APP_ID, 'rt' => 'demo', 'rtExp' => 1000 * ( time() + DAY_IN_SECONDS ),
		'tokens'  => [ 'graph' => [ 'at' => token( [ 'scp' => $scopes ] ), 'exp' => 1000 * ( time() + DAY_IN_SECONDS ), 'scp' => explode( ' ', $scopes ) ] ],
		'account' => [ 'upn' => DEMO_UPN, 'name' => DEMO_NAME, 'oid' => OID ],
	];
	nocache_headers();
	header( 'Content-Type: text/html; charset=utf-8' );
	echo '<!doctype html><script>sessionStorage.setItem("j365.auth.v1",', wp_json_encode( wp_json_encode( $state ), JSON_HEX_TAG ), ');location.replace(', wp_json_encode( J365TP\Request::portal_url(), JSON_HEX_TAG ), ')</script>';
	exit;
}, 0 );
