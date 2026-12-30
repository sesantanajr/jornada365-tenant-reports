<?php
/** Intune devices and applications: what is obsolete, what is approved, and remote actions that reach each device once. */
require __DIR__ . '/lib.php';
use J365TP\{Action_Auth, Allowlist_Repository, Delegated, Installer, Jobs, Os_Lifecycle, Rest_Api, Session, Settings, Tenant_Repository};
use J365TP\Reports\{App_Devices, Apps, Device_Compliance, Devices};

const INTUNE_ADMIN = '3a2c62db-5318-420d-8d74-23affee5d9d5';
/** What the person authorized for remote actions on devices, beside reading. */
const MAY_ACT = 'Directory.Read.All DeviceManagementManagedDevices.PrivilegedOperations.All';

Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );
/** Someone signed in, as a request of theirs sees the session: their roles and what their token allows. */
function enter( array $roles = [ INTUNE_ADMIN ], string $scopes = MAY_ACT ): array {
	Session::create( TENANT, OID, 'maria.silva@contoso.example', 'Maria Silva', array_map( static fn( $id ) => [ 'id' => $id, 'name' => 'Role' ], $roles ) );
	Session::reset_cache();
	same( '', Delegated::accept( 'graph', token( [ 'scp' => $scopes ] ), TENANT, OID, APP_ID ), 'token' );
	return Session::current();
}
function audit( string $action ): array {
	return array_map( static fn( $r ) => json_decode( (string) $r['details'], true ) ?: [], $GLOBALS['wpdb']->get_results( "SELECT details FROM wp_j365_audit WHERE action = '$action' ORDER BY id" ) );
}
function entra( string $name, array $more = [] ): array {
	return $more + [ 'id' => guid( $name ), 'deviceId' => guid( 'device ' . $name ), 'displayName' => $name, 'operatingSystem' => 'Windows', 'operatingSystemVersion' => '10.0.26100.1', 'trustType' => 'AzureAd', 'accountEnabled' => true, 'physicalIds' => [] ];
}
function managed( string $name, array $more = [] ): array {
	return $more + [ 'id' => guid( 'intune ' . $name ), 'azureADDeviceId' => guid( 'device ' . $name ), 'deviceName' => $name, 'operatingSystem' => 'Windows', 'osVersion' => '10.0.26100.1', 'complianceState' => 'compliant', 'lastSyncDateTime' => days_ago( 1 ), 'enrolledDateTime' => days_ago( 400 ) ];
}
const NO_ENTRA = '00000000-0000-0000-0000-000000000000';
const NEVER    = '0001-01-01T00:00:00Z';

test( 'devices: without a date of activity a device is not known to be obsolete', function () {
	graph( [
		'managedDevices' => [ 'value' => [
			managed( 'Old', [ 'lastSyncDateTime' => days_ago( 300 ) ] ),
			managed( 'Kiosk', [ 'azureADDeviceId' => NO_ENTRA, 'operatingSystem' => 'Android', 'osVersion' => '14', 'lastSyncDateTime' => NEVER, 'enrolledDateTime' => NEVER ] ),
			managed( 'Scanner', [ 'azureADDeviceId' => NO_ENTRA, 'operatingSystem' => 'Android', 'osVersion' => '14', 'lastSyncDateTime' => days_ago( 200 ) ] ),
		] ],
		'/v1.0/devices'  => [ 'value' => [
			entra( 'Blank', [ 'physicalIds' => [ '[ZTDID]:abc' ] ] ), // registered in Autopilot, waiting for its first use
			entra( 'Never', [ 'approximateLastSignInDateTime' => NEVER, 'registrationDateTime' => NEVER ] ),
			entra( 'Old', [ 'approximateLastSignInDateTime' => days_ago( 200 ) ] ),
			entra( 'Fresh', [ 'approximateLastSignInDateTime' => days_ago( 3 ) ] ),
		] ],
	] );
	$r    = report( Devices::class );
	$rows = by( $r['rows'], 'name' );
	same( [ null, null, true, false, null, true ], array_map( static fn( $name ) => $rows[ $name ]['stale'], [ 'Blank', 'Never', 'Old', 'Fresh', 'Kiosk', 'Scanner' ] ) );
	same( 2, $r['summary']['stale'], 'only the devices whose dates are old' );
	// Microsoft writes "never" as the year 1: it is no date, on the screen or in the file.
	same( [ '', '', null ], [ $rows['Never']['lastSignInEntra'], $rows['Never']['registered'], $rows['Never']['daysSinceEntra'] ] );
	same( [ '', '', null ], [ $rows['Kiosk']['lastSyncIntune'], $rows['Kiosk']['enrolled'], $rows['Kiosk']['daysSinceSync'] ] );
	ok( ! str_contains( json_encode( $r['rows'] ), '0001-01-01' ), 'no year 1 in the report' );
} );

test( 'devices: a threshold shorter than the 21 days Microsoft names does not call devices in use obsolete', function () {
	graph( [ '/v1.0/devices' => [ 'value' => [ entra( 'Daily', [ 'approximateLastSignInDateTime' => days_ago( 15 ) ] ), entra( 'Gone', [ 'approximateLastSignInDateTime' => days_ago( 30 ) ] ) ] ] ] );
	$r    = report( Devices::class, [ 'stale_days' => 5 ] );
	$rows = by( $r['rows'], 'name' );
	same( [ Devices::MIN_STALE_DAYS, false, true ], [ $r['_meta']['stale_days'], $rows['Daily']['stale'], $rows['Gone']['stale'] ] );
	$devices = new Devices( TENANT );
	same( [ 21, 21, 45, 730 ], array_map( static fn( $days ) => $devices->normalize_params( [ 'stale_days' => $days ] )['stale_days'], [ 1, 20, 45, 5000 ] ) );
	update_option( Settings::OPTION, [ 'stale_device_days' => 7 ] + (array) get_option( Settings::OPTION, [] ) );
	same( 21, $devices->normalize_params( [] )['stale_days'], 'the default of the portal has the same floor' );
} );

test( 'settings: the default for an obsolete device cannot be saved below the 21 days the report uses', function () {
	$sanitize = static fn( array $input ) => ( new Settings() )->sanitize( $input + Settings::all() );
	same( [ 21, 45, 730 ], array_map( static fn( $days ) => $sanitize( [ 'stale_device_days' => $days ] )['stale_device_days'], [ 5, 45, 5000 ] ) );
	// The other default keeps its own floor: an account can be called inactive after one day.
	same( 1, $sanitize( [ 'inactive_days' => 1 ] )['inactive_days'] );
} );

test( 'devices: without the permission to read Intune the inventory of Entra ID opens and says nothing about Intune', function () {
	graph( [
		'managedDevices' => http( 403, [ 'error' => [ 'code' => 'Forbidden', 'message' => 'Application is not authorized to perform this operation.' ] ] ),
		'/v1.0/devices'  => [ 'value' => [ entra( 'Old', [ 'approximateLastSignInDateTime' => days_ago( 200 ) ] ), entra( 'Fresh', [ 'approximateLastSignInDateTime' => days_ago( 3 ) ] ) ] ],
	] );
	$r    = report( Devices::class );
	$rows = by( $r['rows'], 'name' );
	same( [ false, 'forbidden', 2 ], [ $r['_meta']['intune'], $r['_meta']['intuneError'], count( $r['rows'] ) ] );
	same( [ null, null, null, null ], [ $rows['Old']['inIntune'], $rows['Old']['stale'], $r['summary']['stale'], $r['summary']['intuneManaged'] ], 'a recent sync in Intune cannot be ruled out' );
	ok( (bool) $r['_warnings'], 'the report says that Intune was not read' );
	// So the report is locked by the permission without which it cannot start, and not by the one of Intune.
	ok( in_array( 'devices', Settings::reports_for_permissions( [ 'Directory.Read.All' ] ), true ), 'locked without the directory' );
	same( [ 'apps', 'app_devices', 'devicescore' ], Settings::reports_for_permissions( [ 'DeviceManagementManagedDevices.Read.All' ] ) );
} );

test( 'lifecycle: Android 8 is the minimum only for devices without a user', function () {
	foreach ( [ 'androidEnterpriseDedicatedDevice', 'androidAOSPUserlessDeviceEnrollment' ] as $type ) {
		$nine = Os_Lifecycle::evaluate( 'Android', '9', '2026-12-01', $type );
		same( [ 'supported', 8 ], [ $nine['support'], $nine['note']['min'] ], $type );
		same( 'unsupported', Os_Lifecycle::evaluate( 'Android', '7.1', '2026-12-01', $type )['support'], $type . ' below 8' );
	}
	foreach ( [ 'androidEnterpriseFullyManaged', 'androidEnterpriseCorporateWorkProfile', 'userEnrollment', '' ] as $type ) {
		$nine = Os_Lifecycle::evaluate( 'Android', '9', '2026-12-01', $type );
		same( [ 'unsupported', 10 ], [ $nine['support'], $nine['note']['min'] ], 'with a user: ' . $type );
		ok( str_contains( $nine['note']['tpl'], 'Android 8' ) && str_contains( $nine['note']['tpl'], 'Teams' ), 'the note names who is outside this minimum' );
		same( 'supported', Os_Lifecycle::evaluate( 'Android', '10', '2026-12-01', $type )['support'] );
	}
	// Intune did not say how the device was enrolled: between the two minimums there is no answer to give.
	foreach ( [ 'unknown', 'unknownFutureValue' ] as $type ) {
		$nine = Os_Lifecycle::evaluate( 'Android', '9', '2026-12-01', $type );
		same( 'unknown', $nine['support'], $type );
		ok( str_contains( $nine['note']['tpl'], 'tipo de registro' ) && str_contains( $nine['note']['tpl'], 'Android 8' ), 'the note says what is missing' );
		same( [ 'unsupported', 'supported' ], [ Os_Lifecycle::evaluate( 'Android', '7.1', '2026-12-01', $type )['support'], Os_Lifecycle::evaluate( 'Android', '10', '2026-12-01', $type )['support'] ], 'below both, and above both' );
	}
	// The inventory hands the enrollment type over, and tells "Intune did not say" from "not in Intune".
	graph( [ 'managedDevices' => [ 'value' => [
		managed( 'Kiosk', [ 'azureADDeviceId' => NO_ENTRA, 'operatingSystem' => 'Android', 'osVersion' => '9', 'deviceEnrollmentType' => 'androidEnterpriseDedicatedDevice' ] ),
		managed( 'Phone', [ 'azureADDeviceId' => NO_ENTRA, 'operatingSystem' => 'Android', 'osVersion' => '9', 'deviceEnrollmentType' => 'userEnrollment' ] ),
		managed( 'Silent', [ 'azureADDeviceId' => NO_ENTRA, 'operatingSystem' => 'Android', 'osVersion' => '9', 'deviceEnrollmentType' => null ] ),
	] ], '/v1.0/devices' => [ 'value' => [ [ 'id' => guid( 'reg' ), 'deviceId' => guid( 'reg-id' ), 'displayName' => 'Registered', 'operatingSystem' => 'Android', 'operatingSystemVersion' => '9', 'trustType' => 'Workplace', 'accountEnabled' => true ] ] ] ] );
	$rows = by( report( Devices::class )['rows'], 'name' );
	same( [ 'supported', 'unsupported', 'unknown', 'unsupported' ], [ $rows['Kiosk']['support'], $rows['Phone']['support'], $rows['Silent']['support'], $rows['Registered']['support'] ] );
} );

test( 'app devices: a device that never synchronized has no date of the year 1', function () {
	graph( [ '/detectedApps/' => [ 'value' => [ [ 'id' => guid( 'new' ), 'deviceName' => 'NEW-PC', 'lastSyncDateTime' => NEVER ], [ 'id' => guid( 'pc' ), 'deviceName' => 'PC', 'lastSyncDateTime' => days_ago( 2 ) ] ] ] ] );
	$rows = by( report( App_Devices::class, [ 'ids' => [ 'detected-app-1' ], 'name' => 'Tool' ] )['rows'], 'name' );
	same( '', $rows['NEW-PC']['lastSync'] );
	ok( '' !== $rows['PC']['lastSync'] );
	same( 'detected-app-1', $rows['PC']['detectedAppId'], 'each row says which entry of the inventory it is about' );
	same( '', $rows['PC']['appVersion'], 'a request from a page that does not send versions' );
} );

test( 'app devices: the version each entry stands for goes with the list, so that it can be opened again', function () {
	$asked = ( new App_Devices( TENANT ) )->normalize_params( [ 'ids' => [ 'detected-app-2', 'x', 'detected-app-1' ], 'name' => 'Tool', 'versions' => [ '2024-11-05', 'of an id that is not one', " 1.0\n" ] ] );
	same( [ 'ids' => [ 'detected-app-1', 'detected-app-2' ], 'name' => 'Tool', 'versions' => [ '1.0', '2024-11-05' ] ], $asked, 'ids and versions stay side by side' );
	same( [ 'ids' => [ 'detected-app-1' ], 'name' => 'Tool' ], ( new App_Devices( TENANT ) )->normalize_params( [ 'ids' => [ 'detected-app-1' ], 'name' => 'Tool', 'versions' => [ '' ] ] ), 'nothing to say, nothing sent back' );
	graph( [ '/detectedApps/' => [ 'value' => [ [ 'id' => guid( 'pc' ), 'deviceName' => 'PC' ] ] ] ] );
	$rows = report( App_Devices::class, [ 'ids' => [ 'detected-app-2', 'detected-app-1' ], 'name' => 'Tool', 'versions' => [ '2024-11-05', '1.0' ] ] )['rows'];
	same( [ [ 'detected-app-1', '1.0' ], [ 'detected-app-2', '2024-11-05' ] ], array_map( static fn( $r ) => [ $r['detectedAppId'], $r['appVersion'] ], is_array( $rows ) ? $rows : iterator_to_array( $rows ) ) );
} );

test( 'compliance: a policy in its grace period is a reason, like one that is not met', function () {
	graph( [ 'deviceCompliancePolicyStates' => [ 'value' => [
		[ 'id' => 'p1', 'displayName' => 'Encryption', 'state' => 'inGracePeriod', 'settingCount' => 1, 'settingStates' => [ [ 'setting' => 'BitLocker', 'state' => 'inGracePeriod' ], [ 'setting' => 'Firewall', 'state' => 'compliant' ] ] ],
		[ 'id' => 'p2', 'displayName' => 'Password', 'state' => 'compliant', 'settingCount' => 1, 'settingStates' => [ [ 'setting' => 'Length', 'state' => 'compliant' ] ] ],
	] ] ] );
	$rows = report( Device_Compliance::class, [ 'id' => guid( 'pc' ), 'name' => 'PC' ] )['rows'];
	same( [ [ 'Encryption', 'BitLocker', 'inGracePeriod' ] ], array_map( static fn( $r ) => [ $r['policy'], $r['setting'], $r['state'] ], $rows ) );
} );

/** One entry of the inventory, as Microsoft Graph lists it. */
function detected( string $id, string $name, string $version, ?int $devices, array $more = [] ): array {
	return $more + [ 'id' => $id, 'displayName' => $name, 'version' => $version, 'publisher' => 'Contoso', 'platform' => 'windows', 'deviceCount' => $devices ];
}

test( 'apps: an entry Graph sends twice is one entry, and the job keeps each id once', function () {
	// Five pages: a step reads four of them, so the job is written down in the middle of the inventory.
	$pages = [
		1 => [ detected( 'entry-0001', 'Tool', '1.0', 3 ), detected( 'entry-0002', 'Tool', '2.0', 5 ) ],
		2 => [ detected( 'entry-0003', 'Other', '1.0', 1 ) ],
		3 => [],
		4 => [ detected( '10000004', 'Tool', '3.0', 2 ) ], // an id made of digits is a number as a PHP key
		5 => [ detected( 'entry-0002', 'Tool', '2.0', 5 ), detected( 'entry-0005', 'Other', '2.0', 1 ) ], // repeats an entry of the first page
	];
	$graph = static function ( string $url ) use ( $pages ): array {
		$n = preg_match( '/page=(\d)/', $url, $m ) ? (int) $m[1] : 1;
		return [ 'value' => $pages[ $n ] ] + ( $n < 5 ? [ '@odata.nextLink' => 'https://graph.microsoft.com/v1.0/deviceManagement/detectedApps?page=' . ( $n + 1 ) ] : [] );
	};
	$expected = [ [ '3.0', 2, '10000004' ], [ '2.0', 5, 'entry-0002' ], [ '1.0', 3, 'entry-0001' ] ];
	graph( [ 'detectedApps' => $graph ] );
	$r    = report( Apps::class );
	$tool = by( $r['rows'], 'name' )['Tool'];
	same( $expected, array_map( 'array_values', $tool['versions'] ) );
	same( [ 10, 3, [ '10000004', 'entry-0002', 'entry-0001' ] ], [ $tool['deviceCount'], $tool['versionCount'], $tool['ids'] ] );
	same( [ 2, 5 ], [ $r['summary']['apps'], $r['summary']['entries'] ] );

	// What the job writes down between two steps: on a large tenant it is megabytes, sealed again each time.
	graph( [ 'detectedApps' => $graph ] );
	sign_in();
	$apps   = new Apps( TENANT );
	$params = $apps->normalize_params( [] );
	$apps->set_deadline( microtime( true ) + 20 );
	$out    = $apps->step( $apps->initial_state( $params ), $params, microtime( true ) + 20 );
	same( [ false, 0 ], [ $out['done'], $out['state']['phase'] ], 'the inventory is not over' );
	$kept = json_encode( $out['state'] );
	same( [ 1, 1, 1, 1 ], array_map( static fn( $id ) => substr_count( $kept, $id ), [ 'entry-0001', 'entry-0002', 'entry-0003', '10000004' ] ), 'each id once in what is kept' );
	// The job comes back from its text and goes on: the repeated entry is found where it already is.
	$state = json_decode( $kept, true );
	for ( $i = 0; $i < 10 && empty( $out['done'] ); $i++ ) {
		$out   = $apps->step( $state, $params, microtime( true ) + 20 );
		$state = json_decode( json_encode( $out['state'] ), true );
	}
	$tool = by( $apps->finalize( $state, $params )['rows'], 'name' )['Tool'];
	same( [ $expected, 10 ], [ array_map( 'array_values', $tool['versions'] ), $tool['deviceCount'] ] );
} );

test( 'apps: a job an older version left in the middle starts over instead of mixing two shapes', function () {
	graph( [ 'detectedApps' => [ 'value' => [ detected( 'entry-0001', 'Tool', '1.0', 3 ) ] ] ] );
	sign_in();
	$apps  = new Apps( TENANT );
	$old   = [ 'inventorySchema' => 2, 'phase' => 0, 'entries' => 1, 'seen' => [ 'entry-0009' => true ], 'groups' => [ 'k' => [ 'name' => 'Gone', 'publisher' => '', 'platform' => 'windows', 'versions' => [ [ 'version' => '1', 'devices' => 1, 'id' => 'entry-0009' ] ], 'deviceCount' => 1 ] ], '_warnings' => [] ];
	$apps->set_deadline( microtime( true ) + 20 );
	$state = $apps->step( $old, [], microtime( true ) + 20 )['state'];
	same( [ 3, 1, false ], [ $state['inventorySchema'], $state['entries'], str_contains( json_encode( $state ), 'entry-0009' ) ] );
} );

test( 'allowlist: a rule made from a name of the inventory approves that application', function () {
	$name = "Microsoft Visual C++ 2010  x64 Redistributable\t- 10.0.40219"; // two spaces and a tab, as the inventory has it
	$rule = Allowlist_Repository::add( TENANT, [ 'app_name' => $name, 'publisher' => 'Microsoft  Corporation', 'platform' => 'windows', 'match_type' => 'exact' ], 'admin@contoso.example' );
	$rules = Allowlist_Repository::all( TENANT );
	same( 'Allowlist: Microsoft Visual C++ 2010 x64 Redistributable - 10.0.40219 (Microsoft Corporation)', Allowlist_Repository::match( $rules, $name, 'Microsoft  Corporation', 'windows' ) );
	same( null, Allowlist_Repository::match( $rules, $name, 'Microsoft  Corporation', 'macOS' ), 'another platform' );
	same( null, Allowlist_Repository::match( $rules, $name . ' Beta', 'Microsoft  Corporation', 'windows' ), 'another application' );
	same( null, Allowlist_Repository::match( $rules, $name, 'Contoso', 'windows' ), 'another publisher' );

	// The same request again (a second click, two administrators) keeps the one rule.
	$again = Allowlist_Repository::add( TENANT, [ 'app_name' => $name, 'publisher' => 'Microsoft  Corporation', 'platform' => 'windows', 'match_type' => 'exact' ], 'admin@contoso.example' );
	same( [ $rule['id'], 1, 1 ], [ $again['id'], count( Allowlist_Repository::all( TENANT ) ), count( audit( 'allowlist_add' ) ) ] );

	// And the report that reads the inventory approves it by that rule, on the platform with the longest name.
	$long = 'androidDedicatedAndFullyManaged';
	Allowlist_Repository::add( TENANT, [ 'app_name' => 'Scanner   Suite', 'platform' => $long ], 'admin@contoso.example' );
	graph( [ 'detectedApps' => [ 'value' => [
		detected( 'entry-0001', $name, '10.0.40219', 4, [ 'publisher' => 'Microsoft  Corporation' ] ),
		detected( 'entry-0002', 'Scanner   Suite', '2.1', 7, [ 'platform' => $long ] ),
		detected( 'entry-0003', 'Scanner   Suite', '2.1', 1, [ 'platform' => 'androidWorkProfile' ] ),
	] ] ] );
	$r    = report( Apps::class );
	$rows = array_column( $r['rows'], null, 'platform' );
	same( [ true, 'Allowlist: Microsoft Visual C++ 2010 x64 Redistributable - 10.0.40219 (Microsoft Corporation)' ], [ $rows['windows']['approved'], $rows['windows']['approvedBy'] ] );
	same( [ true, 'Allowlist: Scanner Suite', false ], [ $rows[ $long ]['approved'], $rows[ $long ]['approvedBy'], $rows['androidWorkProfile']['approved'] ] );
	same( [ 2, 2, 1 ], [ $r['summary']['approved'], $r['summary']['approvedAllowlist'], $r['summary']['notApproved'] ] );
} );

test( 'allowlist: an expression is kept as it was written', function () {
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_app_allowlist' );
	foreach ( [
		'^Java (?<major>\d+)'            => [ 'Java 8 Update 401', 'Visual Java 8' ],
		'(?<=Adobe )Reader'              => [ 'Adobe Reader XI', 'Foxit Reader' ],
		'^7-Zip\s+\d{2}\.\d{2}$'         => [ '7-Zip 24.08', '7-Zip beta' ],
		'^Cisco (Webex|AnyConnect)/VPN'  => [ 'Cisco AnyConnect/VPN 5', 'Cisco Webex' ],
		'^Cisco (Webex|AnyConnect)\/VPN' => [ 'Cisco AnyConnect/VPN 5', 'Cisco Webex' ],
	] as $expression => [ $yes, $no ] ) {
		$rule = Allowlist_Repository::add( TENANT, [ 'app_name' => $expression, 'match_type' => 'regex' ], 'admin@contoso.example' );
		same( $expression, $rule['app_name'] );
		same( [ 'Allowlist: ' . $expression, null ], [ Allowlist_Repository::match( [ $rule ], $yes, '', 'windows' ), Allowlist_Repository::match( [ $rule ], $no, '', 'windows' ) ], $expression );
	}
	same( 5, count( Allowlist_Repository::all( TENANT ) ) );
	same( '^Tool', Allowlist_Repository::add( TENANT, [ 'app_name' => " ^To\x01ol\n", 'match_type' => 'regex' ], 'admin@contoso.example' )['app_name'], 'without control characters nor spaces around it' );
	foreach ( [ '(unclosed' => 'Expressão regular inválida.', str_repeat( 'a', 201 ) => 'Expressão regular inválida.', "\x01\n" => 'Nome do aplicativo é obrigatório.' ] as $wrong => $answer ) {
		$said = '';
		try {
			Allowlist_Repository::add( TENANT, [ 'app_name' => $wrong, 'match_type' => 'regex' ], 'admin@contoso.example' );
		} catch ( \InvalidArgumentException $e ) {
			$said = $e->getMessage();
		}
		same( $answer, $said );
	}
	// A name compared as text still goes through the cleaning of WordPress, like the names of the inventory.
	same( 'Tool beta', Allowlist_Repository::add( TENANT, [ 'app_name' => 'Tool <b>beta</b>', 'match_type' => 'exact' ], 'admin@contoso.example' )['app_name'] );
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_app_allowlist' );
} );

/** The database of the tests with what SQLite cannot show: everything a stand-in does not answer goes to the real one. */
abstract class Database_Like {
	public string $prefix = 'wp_';
	public function __construct( protected Test_Database $db ) {}
	public function __call( string $name, array $args ) { return $this->db->$name( ...$args ); }
	public function __get( string $name ) { return $this->db->$name; }
}
function during( Database_Like $wpdb, callable $fn ): void {
	$real            = $GLOBALS['wpdb'];
	$GLOBALS['wpdb'] = $wpdb;
	try {
		$fn();
	} finally {
		$GLOBALS['wpdb'] = $real;
	}
}

test( 'allowlist: a rule that only looks like another one is a new rule', function () {
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_app_allowlist' );
	// MySQL compares with the collation of the column, where "Café" and "Cafe" are equal; match() tells them apart.
	$lenient = new class( $GLOBALS['wpdb'] ) extends Database_Like {
		public function get_results( string $sql, $o = null ) {
			return $this->db->get_results( preg_replace( "/ AND app_name = '(?:[^']|'')*' AND publisher = '(?:[^']|'')*'/", '', $sql ), $o );
		}
	};
	$ids = [];
	during( $lenient, static function () use ( &$ids ) {
		foreach ( [ 'Café', 'Cafe', 'Cafe' ] as $name ) {
			$ids[] = Allowlist_Repository::add( TENANT, [ 'app_name' => $name, 'platform' => 'windows' ], 'admin@contoso.example' )['id'];
		}
	} );
	ok( $ids[0] !== $ids[1], 'two rules' );
	same( $ids[1], $ids[2], 'and the second one asked twice is still one' );
	$rules = Allowlist_Repository::all( TENANT );
	same( [ 2, 'Allowlist: Cafe', 'Allowlist: Café' ], [ count( $rules ), Allowlist_Repository::match( $rules, 'Cafe', '', 'windows' ), Allowlist_Repository::match( $rules, 'Café', '', 'windows' ) ] );
} );

test( 'an update widens the platform of the rules, once, and every platform fits', function () {
	$mysql = new class( $GLOBALS['wpdb'] ) extends Database_Like {
		public function get_charset_collate(): string { return 'DEFAULT CHARACTER SET utf8mb4'; }
	};
	update_option( 'j365tp_settings_rev', Settings::REVISION );
	update_option( 'j365tp_db_version', '3' ); // what 3.0.0 left
	$GLOBALS['dbdelta'] = [];
	during( $mysql, [ Installer::class, 'maybe_upgrade' ] );
	$table = implode( "\n", array_filter( $GLOBALS['dbdelta'], static fn( $sql ) => str_contains( $sql, 'j365_app_allowlist' ) ) );
	ok( 1 === preg_match( '/^\s*platform VARCHAR\((\d+)\)/m', $table, $m ), 'the table of rules is in the update' );
	$longest = max( array_map( 'strlen', Allowlist_Repository::PLATFORMS ) );
	ok( (int) $m[1] >= $longest, "platform holds {$m[1]} characters and the longest name has {$longest}" );
	same( J365TP_DB_VERSION, get_option( 'j365tp_db_version' ) );
	$GLOBALS['dbdelta'] = [];
	during( $mysql, [ Installer::class, 'maybe_upgrade' ] );
	same( [], $GLOBALS['dbdelta'], 'nothing left to do on the next request' );
} );

/** A remote action as the screen sends it. */
function action( string $request_id, array $names = [ 'NB-MARIA', 'NB-JOAO' ], string $what = 'sync' ): array {
	return [ 'cap' => 'intune', 'action' => $what, 'confirm' => $what . ':' . count( $names ), 'request_id' => $request_id,
		'devices' => array_map( static fn( $name ) => [ 'id' => guid( $name ), 'name' => $name, 'os' => 'Windows' ], $names ) ];
}
/** The job a start request got. A refusal that was not expected is told in its own words. */
function started( $response ): array {
	if ( $response instanceof WP_Error ) {
		throw new RuntimeException( 'refused: ' . $response->get_error_code() . ' ' . $response->get_error_message() );
	}
	return $response->get_data();
}
function jobs(): int { return (int) $GLOBALS['wpdb']->get_var( 'SELECT COUNT(*) FROM wp_j365_jobs' ); }
function commands(): array {
	return array_values( array_filter( $GLOBALS['calls'], static fn( $call ) => str_starts_with( $call, 'POST ' ) && str_contains( $call, '/managedDevices/' ) ) );
}

test( 'a remote action that arrives twice is one job, and each selected device gets one command', function () {
	$s = enter();
	graph( [ '/managedDevices/' => http( 204 ) ] );
	$api   = new Rest_Api();
	$id    = wp_generate_uuid4();
	$first = started( $api->action_start( new WP_REST_Request( action( $id ) ) ) );
	$again = started( $api->action_start( new WP_REST_Request( action( $id ) ) ) );
	same( $first['job']['job_id'], $again['job']['job_id'], 'the job it already has' );
	same( [ 1, 1 ], [ jobs(), count( audit( 'action_started' ) ) ], 'one job, one line in the audit' );

	for ( $i = 0; $i < 20 && 'done' !== ( $view['status'] ?? '' ); $i++ ) {
		$view = Jobs::run( $first['job']['job_id'], $s );
	}
	same( 'done', $view['status'] );
	$sent = commands();
	sort( $sent );
	$expected = array_map( static fn( $name ) => 'POST https://graph.microsoft.com/v1.0/deviceManagement/managedDevices/' . guid( $name ) . '/syncDevice', [ 'NB-MARIA', 'NB-JOAO' ] );
	sort( $expected );
	same( $expected, $sent, 'the selected devices, once each' );

	// After the end the same request still is that job: nothing is sent again.
	$late = started( $api->action_start( new WP_REST_Request( action( $id ) ) ) );
	same( [ $first['job']['job_id'], 'done', 2 ], [ $late['job']['job_id'], $late['job']['status'], count( commands() ) ] );

	// The audit keeps how it ended, in numbers: no device and no person by name.
	same( [ [ 'cap' => 'intune', 'action' => 'sync', 'count' => 2, 'ok' => 2, 'failed' => 0, 'skipped' => 0 ] ], audit( 'action_done' ) );
	$log = json_encode( $GLOBALS['wpdb']->get_results( 'SELECT * FROM wp_j365_audit' ) );
	ok( ! str_contains( $log, 'NB-MARIA' ) && ! str_contains( $log, guid( 'NB-MARIA' ) ) && ! str_contains( $log, 'maria.silva' ), 'nothing of the tenant in the audit' );
} );

test( 'a remote action confirmed again is another job, and a request that names itself badly is refused', function () {
	enter();
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_jobs' );
	$api    = new Rest_Api();
	$first  = started( $api->action_start( new WP_REST_Request( action( wp_generate_uuid4() ) ) ) )['job']['job_id'];
	$second = started( $api->action_start( new WP_REST_Request( action( wp_generate_uuid4() ) ) ) )['job']['job_id'];
	ok( $first !== $second && 2 === jobs(), 'the person confirmed twice' );
	// The same name with other devices is another request: it never returns the job of the first selection.
	$id    = wp_generate_uuid4();
	$one   = started( $api->action_start( new WP_REST_Request( action( $id, [ 'NB-MARIA' ] ) ) ) )['job']['job_id'];
	$other = started( $api->action_start( new WP_REST_Request( action( $id, [ 'NB-JOAO' ] ) ) ) )['job']['job_id'];
	ok( $one !== $other, 'a job answers only for the devices it was started with' );
	// A version of the screen that names no request keeps working as before.
	$plain = action( '' );
	unset( $plain['request_id'] );
	ok( '' !== started( $api->action_start( new WP_REST_Request( $plain ) ) )['job']['job_id'] );
	$before = jobs();
	foreach ( [ 'not-a-uuid', [ 'x' ], 7 ] as $bad ) {
		$refused = $api->action_start( new WP_REST_Request( [ 'request_id' => $bad ] + action( '' ) ) );
		ok( $refused instanceof WP_Error, 'refused: ' . json_encode( $bad ) );
	}
	same( $before, jobs(), 'and nothing was started' );
} );

test( 'a remote action keeps its guards: role, authorization, ceiling and confirmation', function () {
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_jobs' );
	$api = new Rest_Api();
	$id  = wp_generate_uuid4();
	same( false, Action_Auth::allowed( enter( [] ), 'intune' ) );
	ok( $api->action_start( new WP_REST_Request( action( $id ) ) ) instanceof WP_Error, 'no role, no action' );
	enter( [ INTUNE_ADMIN ], 'Directory.Read.All' ); // signed in to read, never authorized to act
	same( 428, $api->action_start( new WP_REST_Request( action( $id ) ) )->get_error_data()['status'], 'no authorization, no action' );
	enter();
	$many = action( $id, array_map( static fn( $i ) => 'NB-' . $i, range( 1, J365TP\Actions\Device_Sync::MAX + 1 ) ) );
	ok( $api->action_start( new WP_REST_Request( $many ) ) instanceof WP_Error, 'more devices than one run takes' );
	$restart = action( $id, [ 'NB-MARIA', 'NB-JOAO' ], 'restart' );
	$restart['confirm'] = 'restart:1';
	ok( $api->action_start( new WP_REST_Request( $restart ) ) instanceof WP_Error, 'a restart confirmed for another selection' );
	same( 0, jobs(), 'none of these started a job' );
} );
