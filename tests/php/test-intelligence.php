<?php
/** Graph v1.0 reporting contracts with fictional records only. */
require __DIR__ . '/lib.php';
require __DIR__ . '/tenant.php';

use J365TP\{Access, Graph_Client, Graph_Throttled, Jobs, Settings};
use J365TP\Reports\{AI_Governance, Copilot, Directory_Changes};

test( 'AI and audit reports share the security profile, without implicit consent to agent inventory', function () {
	foreach ( [ 'aigov', 'copilot', 'changes' ] as $id ) {
		same( 'security', Access::area_of( $id ) );
		ok( Access::can_report( [ 'areas' => [ 'security' ] ], $id ) );
		ok( ! Access::can_report( [ 'areas' => [ 'licensing', 'directory' ] ], $id ) );
		ok( Jobs::report_class( $id ) );
	}
	ok( ! in_array( 'AgentIdentity.Read.All', Settings::graph_scopes(), true ) );
	same( [], Settings::reports_for_permissions( [ 'AgentIdentity.Read.All' ] ) );
	ok( in_array( 'copilot', Settings::reports_for_permissions( [ 'Reports.Read.All' ] ), true ) );
	ok( in_array( 'changes', Settings::reports_for_permissions( [ 'AuditLog.Read.All' ] ), true ) );
	graph( Fictional_Tenant::routes() );
	$r = report( AI_Governance::class );
	ok( ! isset( $r['sources']['agents'] ) );
	ok( ! str_contains( implode( "\n", $GLOBALS['calls'] ), 'microsoft.graph.agentIdentity' ) );
	same( [ [ 'tenant', 1, 'Backup 365' ], [ 'individual', 2, 'Travel Portal' ] ],
		array_map( static fn( $r ) => [ $r['mode'], $r['grants'], $r['name'] ], $r['rows'] ) );
	$before = Settings::graph_scopes();
	update_option( Settings::OPTION, [ 'enabled_modules' => array_keys( Settings::MODULES ) ] );
	same( [ 'AgentIdentity.Read.All' ], array_values( array_diff( Settings::graph_scopes(), $before ) ) );
	$r = report( AI_Governance::class );
	same( [ 'enabled', 'enabled', 'disabled' ], array_column( $r['agents'], 'state' ) );
	update_option( Settings::OPTION, [] );
} );

test( 'AI inventory filters by resource and permission, ignores unrelated grants, and never keeps the consenting person', function () {
	$resource = guid( 'graph resource' );
	$client   = guid( 'app' );
	$grant    = [ 'resourceId' => $resource, 'clientId' => $client, 'consentType' => 'Principal', 'principalId' => guid( 'private identity' ), 'scope' => 'AiEnterpriseInteraction.Read Mail.Read' ];
	graph( [
		'/appRoleAssignedTo' => [ 'value' => [
			[ 'appRoleId' => 'r', 'principalType' => 'ServicePrincipal', 'principalId' => $client, 'principalDisplayName' => 'Payroll' ],
			[ 'appRoleId' => 'x', 'principalType' => 'ServicePrincipal', 'principalId' => guid( 'unrelated' ), 'principalDisplayName' => 'Copilot' ],
			[ 'appRoleId' => 'r', 'principalType' => 'User', 'principalId' => guid( 'private identity' ) ],
		] ],
		'/servicePrincipals(' => [ 'id' => $resource, 'appRoles' => [ [ 'id' => 'r', 'value' => 'AiEnterpriseInteraction.Read.All' ], [ 'id' => 'x', 'value' => 'Files.Read.All' ] ] ],
		'/oauth2PermissionGrants' => [ 'value' => [ $grant, [ 'resourceId' => guid( 'other service' ) ] + $grant, [ 'scope' => 'Mail.Read' ] + $grant ] ],
		'/admin/sharepoint' => http( 403, [ 'error' => [ 'code' => 'Forbidden' ] ] ),
		'/authorizationPolicy' => [ 'defaultUserRolePermissions' => [ 'permissionGrantPoliciesAssigned' => [ 'ManagePermissionGrantsForSelf.custom' ] ] ],
	] );
	$r = report( AI_Governance::class );
	same( [ 'application', 'individual' ], array_column( $r['rows'], 'mode' ) );
	same( [ 1, 1 ], array_column( $r['rows'], 'grants' ) );
	same( [ 'access', null, 'scoped', 1 ], [ $r['sources']['sharepoint']['kind'], $r['sharing'], $r['consent'], $r['skipped'] ] );
	ok( ! str_contains( json_encode( $r ), $grant['principalId'] ) );
	ok( ! str_contains( json_encode( $r ), 'Mail.Read' ) );
} );

test( 'an interrupted AI source keeps its evidence and names the refusal behind partial coverage', function () {
	$resource = guid( 'graph' );
	$client   = guid( 'client' );
	graph( [
		'/authorizationPolicy' => [ 'defaultUserRolePermissions' => [] ],
		'/sharepoint/settings' => [ 'value' => [] ],
		'/appRoleAssignedTo' => [ 'value' => [ [ 'principalType' => 'ServicePrincipal', 'appRoleId' => 'r', 'principalId' => $client ] ] ],
		'/servicePrincipals(' => [ 'id' => $resource, 'appRoles' => [ [ 'id' => 'r', 'value' => 'AgentInstance.ReadWrite.All' ] ] ],
		'/oauth2PermissionGrants' => [ 'value' => [ [ 'resourceId' => $resource, 'clientId' => $client, 'consentType' => 'Principal', 'scope' => 'AiEnterpriseInteraction.Read' ] ],
			'@odata.nextLink' => 'https://graph.microsoft.com/v1.0/nextgrants' ],
		'/nextgrants' => http( 403, [ 'error' => [ 'code' => 'Forbidden' ] ] ),
	] );
	$r = report( AI_Governance::class );
	same( [ 'unread', 'unread' ], [ $r['sources']['authorization']['kind'], $r['sources']['sharepoint']['kind'] ] );
	same( [ 'AgentInstance.ReadWrite.All', 'AiEnterpriseInteraction.Read' ], array_column( $r['rows'], 'permission' ) );
	$source = $r['sources']['aiGrants'];
	same( [ 'partial', 'access', 403 ], [ $source['kind'], $source['cause'], $source['status'] ] );
} );

test( 'the Copilot summary reads v2 CSV with mixed case and punctuation and keeps zero separate from missing', function () {
	$body = csv(
		[ 'Report Refresh Date', 'Report Period', 'Any App Enabled Users', 'Any App Active Users', 'Powerpoint Enabled Users', 'PowerPoint Active Users',
			'EDGE ENABLED USERS', 'Edge Active Users', 'Microsoft 365 Copilot Enabled Users', 'Microsoft 365 Copilot Active Users',
			'Copilot Chat (work) Enabled Users', 'Copilot Chat (work) Active Users', 'Copilot Chat (web) Enabled Users', 'Copilot Chat (web) Active Users',
			'Microsoft 365 Copilot Chat Enabled Users', 'Microsoft 365 Copilot Chat Active Users', 'Total prompts submitted' ],
		[ [ '2026-12-21', 28, 12, 9, 12, 6, 10, 0, 0, 0, 10, '', 10, 11, 8, 3, 8911 ] ]
	);
	graph( [ "getMicrosoft365CopilotUserCountSummary(period='D28')" => http( 200, $body ) ] );
	$r = report( Copilot::class );
	same( [ 'enabled' => 12, 'active' => 9, 'inactive' => 3, 'rate' => 75 ], $r['summary'] );
	$apps = by( $r['rows'], 'app' );
	same( 50, $apps['PowerPoint']['rate'] );
	same( 0, $apps['Edge']['rate'] );
	same( null, $apps['Microsoft 365 Copilot']['rate'] );
	same( null, $apps['Copilot Chat (work)']['active'] );
	same( null, $apps['Copilot Chat (web)']['inactive'] );
	same( 37.5, $apps['Microsoft 365 Copilot Chat']['rate'] );
	ok( ! str_contains( json_encode( $r ), '8911' ) );
	same( 1, count( $GLOBALS['calls'] ) );
} );

test( 'Copilot JSON selects the 28 day parent total rather than adding app counts', function () {
	graph( [ '/copilot/reports' => [ 'value' => [ [ 'reportRefreshDate' => '2026-03-12', 'adoptionByProduct' => [
		[ 'reportPeriod' => 7, 'anyAppEnabledUsers' => 10, 'anyAppActiveUsers' => 0 ],
		[ 'reportPeriod' => 28, 'anyAppEnabledUsers' => 10, 'anyAppActiveUsers' => 5, 'wordEnabledUsers' => 10, 'wordActiveUsers' => 5, 'excelEnabledUsers' => 10, 'excelActiveUsers' => 4 ],
	] ] ] ] ] );
	$r = report( Copilot::class );
	same( [ 5, 50, '2026-03-12' ], [ $r['summary']['active'], $r['summary']['rate'], $r['refreshed'] ] );
	graph( Fictional_Tenant::routes( 'empty' ) );
	same( null, report( Copilot::class )['summary'] );
} );

test( 'CSV telemetry includes redirect, download, body bytes, throttles and resets without recording URLs', function () {
	sign_in();
	$body = csv( [ 'Item' ], [ [ 'A' ] ] );
	graph( [ '/reports/example' => http( 302, '', [ 'location' => 'https://reports.example.com/download?private' ] ), '/download' => http( 200, $body ) ] );
	$client = new Graph_Client( TENANT );
	$client->set_deadline( microtime( true ) + 20 );
	$client->get_report_csv( '/v1.0/reports/example' );
	$stats = $client->take_stats();
	same( [ 2, strlen( $body ), 0 ], [ $stats['requests'], $stats['bytes'], $stats['failed'] ] );
	ok( ! str_contains( json_encode( $stats ), 'private' ) );
	graph( [ '/reports/example' => http( 429, '', [ 'retry-after' => '3' ] ) ] );
	try {
		$client->get_report_csv( '/v1.0/reports/example' );
		throw new RuntimeException( 'expected a pause' );
	} catch ( Graph_Throttled $e ) {
		$stats = $client->take_stats();
		same( [ 1, 1, 0, 0 ], [ $stats['requests'], $stats['throttled'], $stats['failed'], $stats['bytes'] ] );
	}
} );

test( 'directory audit groups by category and activity, with seven UTC dates and no actor or target', function () {
	$event = [ 'activityDateTime' => days_ago( 1 ), 'category' => 'Policy', 'activityDisplayName' => 'Update', 'result' => 'success',
		'initiatedBy' => [ 'user' => [ 'displayName' => 'Private actor' ] ], 'targetResources' => [ [ 'displayName' => 'Private target' ] ] ];
	graph( [
		'/auditLogs/directoryAudits' => [ 'value' => [ $event, [ 'result' => 'timeout' ] + $event ], '@odata.nextLink' => 'https://graph.microsoft.com/v1.0/page2' ],
		'/page2' => [ 'value' => [ [ 'category' => 'RoleManagement', 'result' => 'unknownFutureValue' ] + $event, [ 'activityDateTime' => days_ago( 8 ) ] + $event ] ],
	] );
	$r = report( Directory_Changes::class );
	same( [ 3, 1, 1, 1 ], array_values( $r['summary'] ) );
	same( [ 7, 1, 2 ], [ count( $r['days'] ), $r['skipped'], count( $r['rows'] ) ] );
	ok( ! str_contains( json_encode( $r ), 'Private' ) );
	graph( [ '/auditLogs/directoryAudits' => http( 403, [ 'error' => [ 'code' => 'Forbidden' ] ] ) ] );
	$r = report( Directory_Changes::class );
	same( [ 'access', null ], [ $r['sources']['changes']['kind'], $r['summary'] ] );
} );

test( 'a capped audit is a sample', function () {
	$page = 0;
	graph( [ '/auditLogs/directoryAudits' => static function () use ( &$page ) {
		return [ 'value' => [ [ 'activityDateTime' => days_ago( 1 ), 'category' => 'Policy', 'activityDisplayName' => 'Create', 'result' => 'success' ] ],
			'@odata.nextLink' => 'https://graph.microsoft.com/v1.0/auditLogs/directoryAudits?page=' . ++$page ];
	} ] );
	$r = report( Directory_Changes::class );
	same( [ 40, 'partial' ], [ $r['summary']['total'], $r['sources']['changes']['kind'] ] );
} );
