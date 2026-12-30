<?php
/** Attack and defense, Defender and service health: what is collected, what is left out and what survives a refusal. */
require __DIR__ . '/lib.php';
require __DIR__ . '/tenant.php';
use J365TP\{Installer, Jobs, Settings, Tenant_Repository};
use J365TP\Reports\{Defender, Posture, Service_Health, Signals};

/** The fictional organization, with some answers replaced. */
function northwind( array $first = [], string $scenario = 'complete' ): void {
	graph( $first + Fictional_Tenant::routes( $scenario ) );
}
function refuse( int $status = 403, string $code = 'Forbidden', array $headers = [] ): array {
	return http( $status, [ 'error' => [ 'code' => $code, 'message' => 'no' ] ], $headers );
}

test( 'posture: the facts of every area arrive, with no name of a person', function () {
	northwind();
	$r = report( Posture::class );
	$f = $r['facts'];
	same( [ 'users' => 66, 'capable' => 54, 'admins' => 6, 'adminsCapable' => 5 ], $f['mfa'] );
	same( [ 4, 3, 8 ], [ $f['roles']['globalAdminsSynced'], $f['roles']['privilegedEligible'], count( $f['ca'] ) ] );
	// two hold the role directly, four through a group (one of them is one of the two), one can activate it in PIM
	same( [ 6, 1 ], [ $f['roles']['globalAdmins'], $f['roles']['globalAdminsEligible'] ], 'each account once, whoever can activate the role included' );
	same( [ 'tier0' => 1, 'tier0Names' => [ 'Payroll Sync' ], 'dataAccess' => 1, 'dataNames' => [ 'Backup 365' ], 'riskyGrants' => 1, 'unidentified' => 0 ], $f['apps'] );
	same( [ 'appleTokens' => 3, 'personalWindowsBlocked' => false, 'apnsDays' => 12, 'vppMinDays' => 21, 'vppInvalid' => 0, 'depMinDays' => 140 ], $f['intune'] );
	same( [ 'guestRole' => 'guest', 'invites' => 'everyone', 'userConsent' => 'low', 'createApps' => true ], $f['authorization'] );
	// the same incidents the Defender screen calls open: active and in progress
	same( [ 'incidentsOpen' => 6, 'incidentsHigh' => 2, 'incidentsUnassigned' => 3, 'incidentsStale' => 3, 'capped' => false ], $f['defender'] );
	same( [ 'high' => 1, 'medium' => 1, 'low' => 1, 'compromised' => 1 ], $f['riskyUsers'] );
	same( 'phishing-resistant', $f['ca'][0]['strength'], 'a strength made by the tenant is read by what it allows' );
	same( [ true, false ], [ $f['sync']['passwordHashSync'], $f['sync']['blockHardMatch'] ] );
	ok( $f['laps']['devices'] < $f['laps']['windows'] );
	same( [], array_filter( $r['sources'], static fn( $s ) => 'ok' !== $s['kind'] ), 'every source was read' );
	ok( ! preg_match( '/@northwind|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}(?<!62e90394-69f5-4237-9190-012177145e10)(?<!e8611ab8-c189-46e8-94e1-60213ab1f814)/', json_encode( $r ) ), 'no account, no identifier of an object' );
} );

test( 'posture: password spraying is one address against many accounts', function () {
	northwind();
	$s = report( Posture::class )['signIns'];
	same( [ 95, 6, 2, 38 ], [ $s['invalidPassword'], $s['lockouts'], $s['sprayIps'], $s['sprayTopUsers'] ] );
	same( [ '198.51.100.23', 38, 38 ], [ $s['addresses'][0]['address'], $s['addresses'][0]['attempts'], $s['addresses'][0]['users'] ] );
	same( [ '198.51.100.77', 26, 13 ], [ $s['addresses'][1]['address'], $s['addresses'][1]['attempts'], $s['addresses'][1]['users'] ] );
	same( 95, array_sum( array_column( $s['byDay'], 'failures' ) ), 'every failure falls on a day of the chart' );
	same( 'Office 365 Exchange Online', $s['apps'][0]['app'] );
	// one person who mistypes four times from home is not an attack
	same( 1, $s['addresses'][2]['users'] );
} );

test( 'posture: a tenant without licenses or permissions still gets a report', function () {
	northwind( [], 'basic' );
	$r = report( Posture::class );
	same( true, $r['facts']['securityDefaults'] );
	ok( ! isset( $r['facts']['ca'] ) && ! isset( $r['facts']['apps'] ) && ! isset( $r['facts']['signIns'] ), 'what was not read is absent, not zero' );
	same( [ 'access', 'license', 'license', 'access', 'ok' ], array_map( static fn( $k ) => $r['sources'][ $k ]['kind'], [ 'ca', 'pim', 'signIns', 'defender', 'roles' ] ) );
	same( [ 'SecurityIncident.Read.All', 'Security Reader' ], [ $r['sources']['defender']['permission'], $r['sources']['defender']['requires'] ] );
	same( null, $r['signIns'] );
} );

test( 'posture: a pause of Microsoft Graph loses nothing', function () {
	$refused = 0;
	northwind( [ 'conditionalAccess/policies' => static function ( string $url, array $args ) use ( &$refused ) {
		return $refused++ ? ( new Fictional_Tenant() )->answer( rawurldecode( $url ), $args ) : refuse( 429, 'TooManyRequests', [ 'retry-after' => '3' ] );
	} ] );
	$r = report( Posture::class );
	ok( $r['_steps'] > 1, 'the report waited' );
	same( [ 8, 'ok', 66 ], [ count( $r['facts']['ca'] ), $r['sources']['ca']['kind'], $r['facts']['mfa']['users'] ] );
} );

test( 'posture: a cloud-only tenant has no synchronization to explain', function () {
	northwind( [ '/organization' => [ 'value' => [ [ 'id' => TENANT, 'onPremisesSyncEnabled' => null ] ] ] ] );
	$r = report( Posture::class );
	same( false, $r['facts']['org']['hybrid'] );
	ok( ! isset( $r['facts']['sync'] ) && ! isset( $r['sources']['sync'] ) );
} );

test( 'posture: a list of LAPS cut short says nothing instead of a low number', function () {
	$page = [ 'value' => [ [ 'id' => 'a' ] ], '@odata.nextLink' => 'https://graph.microsoft.com/v1.0/directory/deviceLocalCredentials?$skiptoken=x' ];
	northwind( [ 'deviceLocalCredentials' => $page ] );
	ok( ! isset( report( Posture::class )['facts']['laps'] ) );
} );

test( 'signals: a policy that leaves a place or a platform out is narrowed', function () {
	$policy = static fn( array $conditions ) => Signals::policy( [ 'state' => 'enabled', 'conditions' => $conditions + [ 'users' => [ 'includeUsers' => [ 'All' ] ], 'applications' => [ 'includeApplications' => [ 'All' ] ] ], 'grantControls' => [ 'builtInControls' => [ 'mfa' ] ] ], [] );
	same( [ false, true, true, true, false ], [
		$policy( [] )['narrowed'],
		$policy( [ 'locations' => [ 'includeLocations' => [ 'All' ], 'excludeLocations' => [ 'AllTrusted' ] ] ] )['narrowed'],
		$policy( [ 'platforms' => [ 'includePlatforms' => [ 'windows' ] ] ] )['narrowed'],
		$policy( [ 'devices' => [ 'deviceFilter' => [ 'mode' => 'exclude', 'rule' => 'x' ] ] ] )['narrowed'],
		$policy( [ 'platforms' => [ 'includePlatforms' => [ 'all' ] ] ] )['narrowed'],
	] );
	same( [ 'deviceCodeFlow', 'authenticationTransfer' ], $policy( [ 'authenticationFlows' => [ 'transferMethods' => 'deviceCodeFlow,authenticationTransfer' ] ] )['flows'] );
	same( 'all', Signals::authorization( [ 'defaultUserRolePermissions' => [ 'permissionGrantPoliciesAssigned' => [ 'ManagePermissionGrantsForSelf.microsoft-user-default-legacy' ] ] ] )['userConsent'] );
	same( 'none', Signals::authorization( [ 'defaultUserRolePermissions' => [ 'permissionGrantPoliciesAssigned' => [ 'ManagePermissionGrantsForOwnedResource.microsoft-dynamically-managed-permissions-for-team' ] ] ] )['userConsent'] );
	same( null, Signals::personal_windows_blocked( [ [ '@odata.type' => '#microsoft.graph.deviceEnrollmentLimitConfiguration' ] ] ) );
} );

test( 'defender: incidents are counted once, the open ones first', function () {
	northwind();
	$r = report( Defender::class );
	same( 9, count( $r['incidents'] ), 'active, in progress and recent, merged by identifier' );
	same( [ 'open' => 6, 'high' => 2, 'unassigned' => 3, 'stale' => 3, 'resolved' => 2, 'oldestDays' => 44 ], array_intersect_key( $r['incidentSummary'], array_flip( [ 'open', 'high', 'unassigned', 'stale', 'resolved', 'oldestDays' ] ) ) );
	same( [ true, 'high' ], [ $r['incidents'][0]['open'], $r['incidents'][0]['severity'] ] );
	same( false, end( $r['incidents'] )['open'] );
	same( [ 46, 46, 46 ], [ $r['alertSummary']['total'], array_sum( $r['alertSummary']['bySeverity'] ), array_sum( array_column( $r['alertSummary']['byDay'], 'alerts' ) ) ] );
	same( 'T1110.003', $r['alertSummary']['techniques'][0]['technique'] );
	same( [ 3, 1, 3 ], [ $r['simulationSummary']['total'], $r['simulationSummary']['last90'], count( $r['offenders'] ) ] );
} );

test( 'defender: only links to the Microsoft portal are passed on, and alerts alone are enough', function () {
	northwind( [
		'/security/incidents' => refuse(),
		'alerts_v2'           => [ 'value' => [
			[ 'title' => 'a', 'severity' => 'high', 'createdDateTime' => days_ago( 1 ), 'alertWebUrl' => 'https://security.microsoft.com.evil.example/alerts/1' ],
			[ 'title' => 'b', 'severity' => 'low', 'createdDateTime' => days_ago( 2 ), 'alertWebUrl' => 'javascript:alert(1)' ],
			[ 'title' => 'c', 'severity' => 'medium', 'createdDateTime' => days_ago( 3 ), 'alertWebUrl' => 'https://security.microsoft.com/alerts/3', 'mitreTechniques' => [ 'T1566', 'T1566' ] ],
		] ],
	] );
	$r = report( Defender::class );
	same( [ '', 'https://security.microsoft.com/alerts/3', '' ], array_column( $r['alerts'], 'url' ) );
	same( [ 'access', 'ok' ], [ $r['sources']['defender']['kind'], $r['sources']['alerts']['kind'] ] );
	same( [ [ 'technique' => 'T1566', 'count' => 1 ] ], $r['alertSummary']['techniques'] );
	same( 1, count( array_filter( $GLOBALS['calls'], static fn( $c ) => str_contains( $c, '/security/incidents' ) ) ), 'a refused list is not asked for three times' );
} );

test( 'health: open issues, with or without the filter of Microsoft Graph', function () {
	northwind();
	$with = report( Service_Health::class );
	northwind( [ 'isResolved' => refuse( 400, 'BadRequest' ) ] );
	$without = report( Service_Health::class );
	same( [ 'EX1042017', 'IT1039551', 'MO1038810' ], array_column( $with['issues'], 'id' ) );
	same( array_column( $with['issues'], 'id' ), array_column( $without['issues'], 'id' ) );
	same( 'ok', $without['sources']['health']['kind'] );
	same( [ 'services' => 11, 'degraded' => 2, 'incidents' => 1, 'advisories' => 2, 'expiring' => 2 ], array_intersect_key( $with['summary'], array_flip( [ 'services', 'degraded', 'incidents', 'advisories', 'expiring' ] ) ) );
	same( false, $with['services'][0]['healthy'], 'what is degraded comes first' );
	ok( ! str_contains( $with['issues'][0]['impact'], '<' ), 'the text of Microsoft arrives without markup' );
} );

test( 'health: the tokens of Apple by what expires first, and a tenant without Apple devices', function () {
	northwind();
	$r = report( Service_Health::class );
	same( [ [ 'apns', 12 ], [ 'vpp', 21 ], [ 'dep', 140 ] ], array_map( static fn( $t ) => [ $t['kind'], $t['days'] ], $r['intune']['tokens'] ) );
	northwind( [], 'empty' );
	$r = report( Service_Health::class );
	same( [ [], 'ok' ], [ $r['intune']['tokens'], $r['sources']['intune']['kind'] ] );
} );

test( 'permissions: a report is out only when nothing of it can be read', function () {
	$defender = Settings::MODULES['defender']['permissions'];
	same( [], Settings::reports_for_permissions( [ 'SecurityAlert.Read.All', 'AttackSimulation.Read.All' ] ) );
	same( [ 'defender' ], Settings::reports_for_permissions( $defender ) );
	same( [ 'health' ], Settings::reports_for_permissions( Settings::MODULES['services']['permissions'] ) );
	ok( in_array( 'posture', Settings::active_reports(), true ) && ! in_array( 'posture', Settings::reports_for_permissions( Settings::active_permissions() ), true ), 'attack and defense opens with whatever can be read' );
	$described = Settings::describe_permission( 'SecurityIncident.Read.All' );
	ok( '' !== $described['why'] && '' !== $described['unlocks'] && str_contains( $described['module'], 'Defender' ) );
	foreach ( Settings::active_permissions() as $permission ) {
		ok( isset( Settings::PERMISSION_WHY[ $permission ] ), "$permission is explained" );
	}
} );

test( 'upgrade: an installation that chose its modules gets the new ones', function () {
	update_option( Settings::OPTION, [ 'enabled_modules' => [ 'usage' ] ] + (array) get_option( Settings::OPTION, [] ) );
	update_option( 'j365tp_settings_rev', 11 );
	update_option( 'j365tp_db_version', J365TP_DB_VERSION );
	Installer::maybe_upgrade();
	same( [ 'usage', 'defender', 'services' ], get_option( Settings::OPTION )['enabled_modules'] );
	same( Settings::REVISION, (int) get_option( 'j365tp_settings_rev' ) );
	ok( in_array( 'SecurityIncident.Read.All', Settings::active_permissions(), true ) );
} );

test( 'telemetry: every report says what its collection cost', function () {
	northwind();
	// What goes inside a batch is one request to Microsoft Graph, not sixteen.
	$graph = $GLOBALS['http'];
	$sent  = 0;
	$GLOBALS['http'] = static function ( ...$call ) use ( $graph, &$sent ) {
		$sent++;
		return $graph( ...$call );
	};
	Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'admin@northwind.example', 'auto' );
	sign_in();
	$job = Jobs::start( session(), 'posture', [] )['job'];
	for ( $i = 0; $i < 40 && ! in_array( $job['status'], [ 'done', 'error' ], true ); $i++ ) {
		$job = Jobs::run( $job['job_id'], session() );
	}
	same( 'done', $job['status'] );
	$t = Jobs::result( $job['job_id'], session() )->jsonSerialize()['_meta']['telemetry'];
	same( $sent, $t['requests'], 'every request to Microsoft Graph is counted' );
	ok( $sent < count( $GLOBALS['calls'] ), 'batches were used' );
	ok( $t['steps'] >= 1 && $t['bytes'] > 1000 && 0 === $t['throttled'] && isset( $t['seconds'], $t['graphMs'] ) );
} );

test( 'defender: what belongs to the tenant keeps a name the screens never translate', function () {
	northwind();
	$out = report( Defender::class );
	ok( array_key_exists( 'owner', $out['incidents'][0] ) && ! array_key_exists( 'assignedTo', $out['incidents'][0] ), 'the person in charge of an incident is "owner"' );
	ok( array_key_exists( 'mail', $out['offenders'][0] ) && ! array_key_exists( 'email', $out['offenders'][0] ), 'the address of a person is "mail"' );
} );

test( 'the page loads every script that brings screens, and lets the analysis engine run', function () {
	$plugin = dirname( __DIR__, 2 ) . '/wordpress/jornada365-tenant-portal';
	ok( str_contains( (string) file_get_contents( "$plugin/templates/app.php" ), 'foreach ( Shortcode::scripts( (bool) $j365_session ) as $j365_js )' ), 'the page takes its scripts from one list' );
	$page = J365TP\Shortcode::scripts( true );
	// xlsx.js is fetched when a workbook is asked for; everything else must be on the page, portal.js last.
	$files = array_map( static fn( $f ) => str_replace( [ "$plugin/assets/js/", '.js' ], '', $f ), array_merge( glob( "$plugin/assets/js/*.js" ), glob( "$plugin/assets/js/views/*.js" ) ) );
	same( [], array_values( array_diff( $files, $page, [ 'xlsx' ] ) ), 'scripts of the plugin the page does not load' );
	same( [], array_values( array_diff( $page, $files ) ), 'scripts the page asks for and the plugin does not have' );
	same( 'portal', end( $page ), 'portal.js runs after the screens it installs' );
	same( [ 'core', 'auth', 'finder', 'landing' ], J365TP\Shortcode::scripts( false ), 'a visitor gets the public home alone' );
	$shortcode = (string) file_get_contents( "$plugin/includes/class-shortcode.php" );
	$public = J365TP\Shortcode::policy( false );
	$private = J365TP\Shortcode::policy( true );
	ok( ! str_contains( $public, 'wasm-unsafe-eval' ) );
	same( str_replace( " 'wasm-unsafe-eval'", '', $private ), $public );
	ok( str_contains( $private, "'wasm-unsafe-eval'" ) );
	foreach ( [ "frame-ancestors 'none'", "base-uri 'none'", "worker-src 'none'", "script-src-attr 'none'", "frame-src 'none'", "object-src 'none'", "script-src 'self' 'nonce-" ] as $directive ) {
		ok( str_contains( $public, $directive ), $directive );
	}
	ok( str_contains( $shortcode, 'Referrer-Policy: no-referrer' ) );
	ok( ! str_contains( $shortcode, "'unsafe-eval'" ), 'no eval of text' );
	ok( filesize( "$plugin/assets/wasm/j365-engine.wasm" ) > 50000, 'the engine is in the package' );
	ok( str_contains( $shortcode, "assets/wasm/j365-engine.wasm?ver=" ), 'the page knows where the engine is' );
} );

test( 'sign-in: a new version never sends who signs in to ask for consent', function () {
	$config = J365TP\Spa_Auth::client_config();
	same( [ 'openid', 'profile', 'email', 'offline_access', 'https://graph.microsoft.com/.default' ], $config['loginScopes'], 'what the tenant granted, whatever it is' );
	same( count( Settings::graph_scopes() ) + 4, count( $config['scopes'] ), 'the consent of a manual connection still names every permission' );
	ok( in_array( 'https://graph.microsoft.com/SecurityIncident.Read.All', $config['scopes'], true ) );
} );
