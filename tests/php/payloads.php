<?php
/**
 * Runs every report of the plugin for the fictional organization and saves what the browser receives,
 * one JSON file per report. Usage: php tests/php/payloads.php <folder> [complete|basic|empty] [mark]
 */
require __DIR__ . '/lib.php';
require __DIR__ . '/tenant.php';
use J365TP\{Jobs, Tenant_Repository};

[ , $folder, $scenario, $mark ] = $argv + [ '', '', 'complete', '' ];
$GLOBALS['results'] = null; // not a test file
$device = [ 'id' => guid( 'intune device 7' ), 'name' => 'NW-LT-007' ];
$app    = [ 'id' => guid( 'catalog 0' ), 'name' => 'Google Chrome' ];
$asked  = [];
foreach ( [ 'overview', 'identity', 'mfa', 'guests', 'privileged', 'risk', 'devices', 'devicescore', 'apps', 'managed_apps', 'intune_assignments', 'ca', 'authpolicies', 'appsec', 'securescore', 'identityscore', 'licensing', 'usage', 'mailboxes', 'storage', 'groups', 'domains', 'posture', 'defender', 'aigov', 'copilot', 'changes', 'health' ] as $type ) {
	$asked[ $type ] = [ $type, [] ];
}
$asked += [
	'device_compliance' => [ 'device_compliance', $device ], 'app_devices' => [ 'app_devices', [ 'ids' => [ md5( 'Google Chrome 138.0.7204.101 windows' ) ], 'name' => 'Google Chrome' ] ],
	'app_assignments' => [ 'app_assignments', $app ], 'app_failures' => [ 'app_failures', $app ], 'devicescore.devices' => [ 'devicescore', [ 'section' => 'devices' ] ],
	'devicescore.baseline' => [ 'devicescore', [ 'section' => 'baseline', 'id' => guid( 'baseline 2' ) ] ], 'groups.all' => [ 'groups', [ 'counts' => 'all' ] ], 'groups.one' => [ 'groups', [ 'groupId' => guid( 'group 9' ) ] ],
];
// J365TP_ONLY=posture,health: only those files, for a test that needs a few of them.
$only  = array_filter( explode( ',', (string) getenv( 'J365TP_ONLY' ) ) );
$asked = $only ? array_intersect_key( $asked, array_flip( $only ) ) : $asked;
graph( Fictional_Tenant::routes( $scenario, $mark ) );
if ( 'complete' === $scenario ) {
	update_option( J365TP\Settings::OPTION, [ 'enabled_modules' => array_keys( J365TP\Settings::MODULES ) ] );
}
Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'admin@northwind.example', 'auto' );
$seen = [];
foreach ( $asked as $file => [ $type, $params ] ) {
	sign_in();
	$job = Jobs::start( session(), $type, $params )['job'];
	for ( $i = 0; $i < 80 && ! in_array( $job['status'], [ 'done', 'error' ], true ); $i++ ) {
		$job = Jobs::run( $job['job_id'], session() );
	}
	$out = 'done' === $job['status'] ? Jobs::result( $job['job_id'], session() )->jsonSerialize() : [ '_error' => $job ];
	file_put_contents( "$folder/$file.json", json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR ) );
	$seen[ $file ] = 'done' === $job['status'] ? count( $out['_meta']['warnings'] ?? [] ) : $job['status'] . ': ' . ( $job['message'] ?? '' );
	Jobs::discard_report( $job['job_id'], session() );
}
while ( ob_get_level() ) { ob_end_clean(); }
echo json_encode( $seen, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT ), "\n";
