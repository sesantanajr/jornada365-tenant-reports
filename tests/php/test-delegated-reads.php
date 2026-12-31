<?php
/** Per-tenant delegated consent planning, with no Entra writes or external calls. */
require __DIR__ . '/lib.php';
use J365TP\{Jobs, Report_Identity, Settings, Tenant_Repository};

$reports = array_values( array_diff( array_keys( Jobs::registry() ), [ 'app_failures', 'device_compliance' ] ) );
$partial = guid( 'partial service' );
$pilot   = guid( 'pilot service' );
$invalid = guid( 'unsupported service' );
$setup = static fn( $names, $only = true ) => [
	'readers'    => [ OID ],
	'client_id'  => guid( 'reader' ),
	'secret_env' => 'J365TP_DEMO_READER',
	'reports'    => $names,
	'exclusive'  => $only,
];
define( 'J365TP_REPORT_APPS', [
	TENANT   => $setup( $reports ),
	$partial => $setup( [ 'copilot', 'identityscore' ] ),
	$pilot   => $setup( $reports, false ),
	$invalid => $setup( [ 'copilot', 'app_failures' ] ),
] );
foreach ( [ TENANT, $partial, $pilot, $invalid ] as $tid ) {
	Tenant_Repository::register_app( $tid, APP_ID, guid( 'interactive app object' ), 'owner@contoso.example', 'auto' );
}

test( 'pilot and unknown tenants retain the original consent plan', static function () use ( $pilot, $invalid ) {
	same( Settings::graph_scopes(), Settings::graph_scopes( $pilot ) );
	same( Settings::graph_scopes(), Settings::graph_scopes( guid( 'outside' ) ) );
	same( [], Report_Identity::exclusive( $invalid ) );
	same( Settings::graph_scopes(), Settings::graph_scopes( $invalid ) );
} );

test( 'one migrated consumer never releases a shared permission', static function () use ( $partial ) {
	ok( in_array( 'Reports.Read.All', Settings::graph_scopes( $partial ), true ) );
	ok( ! in_array( 'DirectoryRecommendations.Read.All', Settings::graph_scopes( $partial ), true ) );
	ok( in_array( 'DirectoryRecommendations.Read.All', Settings::graph_scopes(), true ) );
} );

test( 'exclusive reads preserve interactive operations and the remaining delegated sources', static function () {
	$required = Settings::graph_scopes( TENANT );
	foreach ( [ 'User.Read', 'Directory.Read.All', 'AuditLog.Read.All', 'DeviceManagementApps.Read.All', 'OnPremDirectorySynchronization.Read.All', 'DeviceManagementConfiguration.Read.All' ] as $name ) {
		ok( in_array( $name, $required, true ), $name );
	}
	foreach ( [ 'Reports.Read.All', 'SecurityEvents.Read.All', 'Policy.Read.All', 'Application.Read.All' ] as $name ) {
		ok( ! in_array( $name, $required, true ), $name );
	}
	same( [], array_diff( Settings::action_scopes()['graph'] ?? [], $required ) );
	same( [], array_diff( $required, Settings::graph_scopes() ) );
} );

test( 'the session endpoint limits exclusive reports and never exports confidential configuration', static function () {
	$api = new \J365TP\Rest_Api();
	foreach ( [ OID, guid( 'not on the allowlist' ) ] as $account ) {
		\J365TP\Session::create( TENANT, $account, 'reader@contoso.example', 'Reader', [ [ 'id' => 'f2ef992c-3afb-46b9-b7cf-a126ee74c451', 'name' => 'Global Reader' ] ] );
		\J365TP\Session::reset_cache();
		same( '', \J365TP\Delegated::accept( 'graph', token( [ 'oid' => $account ] ), TENANT, $account, APP_ID ) );
		$data = $api->me()->get_data();
		same( OID === $account, in_array( 'copilot', $data['reports'], true ) );
		same( OID === $account, in_array( 'copilot', $data['permissions']['applicationReports'], true ) );
		foreach ( [ guid( 'reader' ), 'J365TP_DEMO_READER', 'secret_env', 'key_env', 'cert_env' ] as $marker ) {
			ok( ! str_contains( wp_json_encode( $data ), $marker ) );
		}
	}
} );
