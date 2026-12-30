<?php
/** Numbers of the reports, against a simulated Microsoft Graph. */
require __DIR__ . '/lib.php';
use J365TP\{Spa_Auth, Tenant_Repository};
use J365TP\Reports\{App_Security, Auth_Policies, Conditional_Access, Devices, Domains, Guests, Identity, Licensing, Mailboxes, Mfa, Overview, Privileged, Risk, Storage, Usage};

const E3       = '05e9a617-0261-4cee-bb44-138d3ef5d965';
const E5       = '06ebc4ee-1bb5-47dd-8120-11324bc54e06';
const STREAM   = '1f2f344a-700d-42c9-9427-5cea1d5d7ba6';
const CAPACITY = 'e612d426-6bc3-4181-9658-91aa906b0ac0';
const GLOBAL_ADMIN = '62e90394-69f5-4237-9190-012177145e10';

function sku( string $id, string $part, int $consumed, int $enabled, array $more = [] ): array {
	return $more + [ 'skuId' => $id, 'skuPartNumber' => $part, 'consumedUnits' => $consumed, 'capabilityStatus' => 'Enabled', 'appliesTo' => 'User', 'prepaidUnits' => [ 'enabled' => $enabled, 'warning' => 0, 'suspended' => 0 ], 'servicePlans' => [] ];
}
function person( string $who, array $more = [] ): array {
	return $more + [ 'id' => guid( $who ), 'displayName' => ucfirst( $who ), 'userPrincipalName' => $who . '@contoso.example', 'accountEnabled' => true, 'userType' => 'Member', 'createdDateTime' => days_ago( 900 ), 'assignedLicenses' => [ [ 'skuId' => E3, 'disabledPlans' => [] ] ] ];
}
/** Sign-in dates as Microsoft keeps them: interactive attempt, non-interactive attempt, success. */
function activity( ?float $interactive, ?float $silent, ?float $success ): array {
	$date = static fn( ?float $days ) => null === $days ? null : days_ago( $days );
	return [ 'signInActivity' => [ 'lastSignInDateTime' => $date( $interactive ), 'lastNonInteractiveSignInDateTime' => $date( $silent ), 'lastSuccessfulSignInDateTime' => $date( $success ) ] ];
}
$people = [
	person( 'silent', activity( 200, 1, 1 ) ),      // works every day through an app that renews its own token
	person( 'attacked', activity( 1, null, 400 ) ), // yesterday's attempt was a wrong password
	person( 'hired', [ 'createdDateTime' => days_ago( 1 ) ] ),
	person( 'gone', activity( 300, 300, 300 ) ),
	person( 'never' ),
];

test( 'licensing: only accounts without a successful sign-in are inactive', function () use ( $people ) {
	graph( [ 'subscribedSkus' => [ 'value' => [ sku( E3, 'SPE_E3', 5, 10 ) ] ], '/v1.0/users' => [ 'value' => $people ] ] );
	$r = report( Licensing::class );
	same( [ 'attacked@contoso.example', 'gone@contoso.example', 'never@contoso.example' ], array_column( $r['waste'], 'upn' ) );
	same( [ 'Inativo 400d', 'Inativo 300d', 'Nunca logou' ], array_column( $r['waste'], 'reason' ) );
	same( 3, $r['summary']['inactiveLicensed'] );
	same( 3, $r['summary']['wasteSeats'] );
} );

test( 'licensing: an organization with only trials and the developer pack still has its numbers', function () use ( $people ) {
	$dev = guid( 'developer pack' );
	$license = static fn( array $u, string $sku ) => [ 'assignedLicenses' => [ [ 'skuId' => $sku, 'disabledPlans' => [] ] ] ] + $u;
	graph( [
		'subscribedSkus'           => [ 'value' => [ sku( $dev, 'DEVELOPERPACK_E5', 3, 25 ), sku( E5, 'SPE_E5', 2, 25 ), sku( STREAM, 'STREAM', 17, 1000000 ) ] ],
		'/directory/subscriptions' => [ 'value' => [ [ 'id' => 'b', 'skuId' => E5, 'skuPartNumber' => 'SPE_E5', 'isTrial' => true, 'status' => 'Enabled', 'totalLicenses' => 25, 'createdDateTime' => days_ago( 10 ), 'nextLifecycleDateTime' => days_ago( -20 ) ] ] ],
		'/v1.0/users'              => [ 'value' => [ $license( $people[0], $dev ), $license( $people[3], $dev ), $license( $people[4], E5 ) ] ],
	] );
	$r    = report( Licensing::class );
	$s    = $r['summary'];
	$rows = by( $r['rows'], 'skuId' );
	same( [ 'dev', 'trial', 'free' ], array_map( static fn( $id ) => $rows[ $id ]['kind'], [ $dev, E5, STREAM ] ) );
	same( [ true, true, false ], array_map( static fn( $id ) => $rows[ $id ]['seat'], [ $dev, E5, STREAM ] ) );
	same( [ 2, 0, 2, 1 ], [ $s['skus'], $s['paidSkus'], $s['trialSkus'], $s['freeSkus'] ] );
	same( [ 50, 5, 45, 0, 0 ], [ $s['totalEnabled'], $s['totalConsumed'], $s['totalAvailable'], $s['paidEnabled'], $s['paidConsumed'] ] );
	same( [ 2, 0, 2 ], [ $s['wasteSeats'], $s['paidWasteSeats'], $s['inactiveLicensed'] ], 'the accounts that left still hold a license' );
	same( [ 'gone@contoso.example', 'never@contoso.example' ], array_column( $r['waste'], 'upn' ) );
} );

test( 'licensing: a trial that includes a paid product is no reason to remove the paid one', function () use ( $people ) {
	$both = [ 'assignedLicenses' => [ [ 'skuId' => E3, 'disabledPlans' => [] ], [ 'skuId' => E5, 'disabledPlans' => [] ] ] ] + $people[0];
	$subscription = static fn( bool $trial ) => [ 'value' => [ [ 'id' => 'b', 'skuId' => E5, 'skuPartNumber' => 'SPE_E5', 'isTrial' => $trial, 'status' => 'Enabled', 'totalLicenses' => 25, 'createdDateTime' => days_ago( 10 ), 'nextLifecycleDateTime' => days_ago( -20 ) ] ] ];
	$skus = [ 'value' => [ sku( E3, 'SPE_E3', 1, 10 ), sku( E5, 'SPE_E5', 1, 25 ) ] ];
	graph( [ 'subscribedSkus' => $skus, '/directory/subscriptions' => $subscription( true ), '/v1.0/users' => [ 'value' => [ $both ] ] ] );
	same( 0, report( Licensing::class )['summary']['overlapSeats'] );
	graph( [ 'subscribedSkus' => $skus, '/directory/subscriptions' => $subscription( false ), '/v1.0/users' => [ 'value' => [ $both ] ] ] );
	$r = report( Licensing::class );
	same( [ 1, [ 'Microsoft 365 E3' ], [ 'Microsoft 365 E5' ] ], [ $r['summary']['overlapSeats'], $r['overlaps'][0]['redundant'], $r['overlaps'][0]['coveredBy'] ] );
} );

test( 'licensing: free and capacity products are not seats, a trial is not a paid license, and an unknown product is a seat until it is classed', function () {
	$trial = guid( 'trial of a paid product' );
	graph( [
		'subscribedSkus'          => [ 'value' => [
			sku( E3, 'SPE_E3', 3, 0, [ 'capabilityStatus' => 'Warning', 'prepaidUnits' => [ 'enabled' => 0, 'warning' => 100, 'suspended' => 0 ] ] ),
			sku( E5, 'SPE_E5', 2, 25 ),
			sku( STREAM, 'STREAM', 17, 1000000 ),
			sku( CAPACITY, 'CDS_DB_CAPACITY', 0, 40, [ 'appliesTo' => 'Company' ] ),
			sku( $trial, 'WHO_KNOWS_THIS', 1, 50 ),
		] ],
		'/directory/subscriptions' => [ 'value' => [
			[ 'id' => 'a', 'skuId' => E3, 'skuPartNumber' => 'SPE_E3', 'isTrial' => false, 'status' => 'Warning', 'totalLicenses' => 100, 'createdDateTime' => days_ago( 400 ), 'nextLifecycleDateTime' => days_ago( -12 ) ],
			[ 'id' => 'b', 'skuId' => E5, 'skuPartNumber' => 'SPE_E5', 'isTrial' => true, 'status' => 'Enabled', 'totalLicenses' => 25, 'createdDateTime' => days_ago( 10 ), 'nextLifecycleDateTime' => days_ago( -20 ) ],
		] ],
	] );
	$r    = report( Licensing::class );
	$rows = by( $r['rows'], 'skuId' );
	same( [ 'paid', 'trial', 'free', 'nonseat', 'paid' ], array_map( static fn( $id ) => $rows[ $id ]['kind'], [ E3, E5, STREAM, CAPACITY, $trial ] ) );
	same( 97, $rows[ E3 ]['available'], 'the grace period still counts' );
	same( 3, $rows[ E3 ]['pctUsed'] );
	same( [ 3, 175, 6, 169, 0 ], [ $r['summary']['skus'], $r['summary']['totalEnabled'], $r['summary']['totalConsumed'], $r['summary']['totalAvailable'], $r['summary']['overAssigned'] ] );
	same( [ 2, 1, 150, 4 ], [ $r['summary']['paidSkus'], $r['summary']['trialSkus'], $r['summary']['paidEnabled'], $r['summary']['paidConsumed'] ] );
	same( [ 'catalog', 'subscription', 'name', 'name', 'unknown' ], array_map( static fn( $id ) => $rows[ $id ]['why'], [ E3, E5, STREAM, CAPACITY, $trial ] ) );
	same( [ 1, 2, true ], [ $r['summary']['reviewSkus'], $r['summary']['freeSkus'], $rows[ $trial ]['unclassed'] ], 'fifty units assigned to people are seats: counted, and flagged as not classed yet' );
	same( [ [ 'SPE_E3', 12 ], [ 'SPE_E5', 20 ] ], array_map( static fn( $s ) => [ $s['part'], $s['days'] ], $r['subscriptions'] ) );
	same( [ 'Em aviso (expirando)', false ], [ $r['subscriptions'][0]['statusLabel'], $r['subscriptions'][0]['trial'] ] );
	same( true, $r['subscriptions'][1]['trial'] );
} );

test( 'licensing: where each license comes from and what Microsoft could not assign', function () {
	$state = static fn( ?string $group, string $state = 'Active', string $error = 'None' ) => [ 'skuId' => E3, 'assignedByGroup' => $group, 'state' => $state, 'error' => $error, 'lastUpdatedDateTime' => days_ago( 2 ) ];
	$group = guid( 'group' );
	graph( [
		'subscribedSkus'            => [ 'value' => [ sku( E3, 'SPE_E3', 3, 3 ) ] ],
		'membersWithLicenseErrors'  => [ 'value' => [ person( 'left out', [ 'assignedLicenses' => [], 'licenseAssignmentStates' => [ $state( $group, 'Error', 'CountViolation' ), $state( guid( 'other' ), 'Active' ) ] ] ) ] ],
		'hasMembersWithLicenseErrors' => [ 'value' => [ [ 'id' => $group, 'displayName' => 'Licenças E3' ] ] ],
		'/v1.0/users'               => [ 'value' => [
			person( 'direct', [ 'licenseAssignmentStates' => [ $state( null ) ] ] + activity( 1, 1, 1 ) ),
			person( 'group', [ 'licenseAssignmentStates' => [ $state( $group ) ] ] + activity( 1, 1, 1 ) ),
			person( 'both', [ 'licenseAssignmentStates' => [ $state( null ), $state( $group ) ] ] + activity( 1, 1, 1 ) ),
		] ],
	] );
	$r = report( Licensing::class );
	same( [ 2, 2 ], [ $r['rows'][0]['direct'], $r['rows'][0]['group'] ] );
	same( [ 1, 1 ], [ $r['summary']['bothOrigins'], $r['summary']['failed'] ] );
	same( [ 'left out@contoso.example', 'Licenças E3', 'CountViolation', 'Microsoft 365 E3' ], [ $r['failed'][0]['upn'], $r['failed'][0]['group'], $r['failed'][0]['error'], $r['failed'][0]['product'] ] );
	ok( ! array_filter( $GLOBALS['calls'], static fn( $c ) => str_contains( $c, '/v1.0/users?' ) && ! str_contains( rawurldecode( $c ), 'assignedLicenses/$count' ) ), 'people without a license are not read' );
} );

test( 'licensing: the rest of the report survives when the groups cannot be read', function () {
	graph( [ 'subscribedSkus' => [ 'value' => [ sku( E3, 'SPE_E3', 1, 3 ) ] ], 'subscriptions' => http( 403, [ 'error' => [ 'code' => 'Authorization_RequestDenied', 'message' => 'no' ] ] ), '/v1.0/groups' => http( 403, [ 'error' => [ 'code' => 'Authorization_RequestDenied', 'message' => 'no' ] ] ), '/v1.0/users' => [ 'value' => [ person( 'ana' ) ] ] ] );
	$r = report( Licensing::class );
	same( [ null, null, [] ], [ $r['failed'], $r['summary']['failed'], $r['subscriptions'] ] );
	same( 2, count( $r['_warnings'] ) );
	same( 1, $r['summary']['skus'] );
} );

test( 'identity: roles through groups and roles waiting for activation', function () use ( $people ) {
	$group = guid( 'admins' );
	$route = static fn( string $who, bool $is_group ) => [ 'roleDefinitionId' => strtoupper( GLOBAL_ADMIN ), 'principalId' => guid( $who ), 'principal' => [ '@odata.type' => $is_group ? '#microsoft.graph.group' : '#microsoft.graph.user' ] ];
	graph( [
		'subscribedSkus'                    => [ 'value' => [ sku( E3, 'SPE_E3', 5, 10 ) ] ],
		'roleDefinitions'                   => [ 'value' => [ [ 'id' => GLOBAL_ADMIN, 'displayName' => 'Global Administrator' ] ] ],
		'roleAssignments'                   => [ 'value' => [ $route( 'admins', true ) ] ],
		'roleEligibilityScheduleInstances'  => [ 'value' => [ $route( 'gone', false ) ] ],
		$group . '/members'                 => [ 'value' => [ [ '@odata.type' => '#microsoft.graph.user', 'id' => guid( 'silent' ), 'displayName' => 'Silent', 'userPrincipalName' => 'silent@contoso.example' ] ] ],
		'/v1.0/users'                       => [ 'value' => $people ],
	] );
	$r    = report( Identity::class );
	$rows = by( $r['rows'], 'upn' );
	same( [ 'Global Administrator' ], $rows['silent@contoso.example']['adminRoles'], 'through the group' );
	same( [ [], [ 'Global Administrator' ] ], [ $rows['gone@contoso.example']['adminRoles'], $rows['gone@contoso.example']['eligibleRoles'] ] );
	same( 2, $r['summary']['admins'] );
	same( [ 1, 400, null ], [ $rows['silent@contoso.example']['daysSinceSignIn'], $rows['attacked@contoso.example']['daysSinceSignIn'], $rows['never@contoso.example']['daysSinceSignIn'] ] );
	same( 1, $rows['hired@contoso.example']['daysSinceCreated'] );
	same( [ 5, 5, 2 ], [ $r['summary']['total'], $r['summary']['paidLicensed'], $r['summary']['neverSignIn'] ] );
} );

test( 'identity: still complete without PIM', function () use ( $people ) {
	$no = http( 400, [ 'error' => [ 'code' => 'AadPremiumLicenseRequired', 'message' => 'The tenant needs to have Microsoft Entra ID P2 or Microsoft Entra ID Governance license.' ] ] );
	graph( [
		'roleDefinitions'                  => [ 'value' => [ [ 'id' => GLOBAL_ADMIN, 'displayName' => 'Global Administrator' ] ] ],
		'roleAssignments'                  => [ 'value' => [ [ 'roleDefinitionId' => GLOBAL_ADMIN, 'principalId' => guid( 'gone' ), 'principal' => [ '@odata.type' => '#microsoft.graph.user' ] ] ] ],
		'roleEligibilityScheduleInstances' => $no,
		'/v1.0/users'                      => [ 'value' => $people ],
	] );
	$r = report( Identity::class );
	same( [ 'Global Administrator' ], by( $r['rows'], 'upn' )['gone@contoso.example']['adminRoles'] );
	same( [], $r['_warnings'] );
} );

test( 'guests: an invitation from yesterday is not a stale account', function () {
	$guest = static fn( string $who, array $more ) => $more + person( $who, [ 'userType' => 'Guest', 'externalUserState' => 'Accepted' ] );
	graph( [ '/v1.0/users' => [ 'value' => [
		$guest( 'invited', [ 'createdDateTime' => days_ago( 1 ), 'externalUserState' => 'PendingAcceptance' ] ),
		$guest( 'forgotten', [ 'createdDateTime' => days_ago( 500 ) ] ),
		$guest( 'active', activity( 3, 1, 1 ) ),
	] ] ] );
	$r = report( Guests::class );
	same( [ 3, 1, 1 ], [ $r['summary']['total'], $r['summary']['pending'], $r['summary']['stale'] ] );
	same( [ false, true, false ], array_column( $r['rows'], 'stale' ) );
} );

test( 'privileged: people are counted once and groups become people', function () {
	$group  = guid( 'admins' );
	$assign = static fn( string $who, string $role, string $type = 'user' ) => [ 'id' => guid( $who . $role ), 'roleDefinitionId' => $role, 'principalId' => guid( $who ), 'assignmentType' => 'Assigned', 'principal' => [ '@odata.type' => '#microsoft.graph.' . $type, 'id' => guid( $who ), 'displayName' => ucfirst( $who ), 'userPrincipalName' => $who . '@contoso.example' ] ];
	$intune = '3a2c62db-5318-420d-8d74-23affee5d9d5';
	graph( [
		'/beta/'                           => [ 'value' => [] ],
		'roleDefinitions'                  => [ 'value' => [ [ 'id' => GLOBAL_ADMIN, 'displayName' => 'Global Administrator', 'isBuiltIn' => true, 'templateId' => GLOBAL_ADMIN ], [ 'id' => $intune, 'displayName' => 'Intune Administrator', 'isBuiltIn' => true, 'templateId' => $intune ] ] ],
		'roleAssignmentScheduleInstances'  => [ 'value' => [ $assign( 'ana', GLOBAL_ADMIN ), $assign( 'ana', $intune ), $assign( 'admins', GLOBAL_ADMIN, 'group' ) ] ],
		'roleEligibilityScheduleInstances' => [ 'value' => [ $assign( 'bia', GLOBAL_ADMIN ) ] ],
		$group . '/members'                => [ 'value' => [ [ '@odata.type' => '#microsoft.graph.user', 'id' => guid( 'caio' ), 'displayName' => 'Caio', 'userPrincipalName' => 'caio@contoso.example' ] ] ],
		'userRegistrationDetails'          => static fn( $url ) => [ 'id' => basename( $url ), 'isMfaRegistered' => ! str_contains( $url, guid( 'ana' ) ) ],
	] );
	$r = report( Privileged::class );
	same( 1, $r['summary']['adminsNoMfa'], 'ana, once' );
	$caio = array_values( array_filter( $r['rows'], static fn( $a ) => 'Caio' === $a['name'] ) );
	same( [ 1, 'Admins', 'user' ], [ count( $caio ), $caio[0]['via'], $caio[0]['principalType'] ] );
	same( 1, $r['summary']['groupsAssigned'] );
} );

function policy( array $conditions = [], string $state = 'enabled' ): array {
	return [ 'id' => guid( json_encode( $conditions ) ), 'displayName' => 'Block legacy', 'state' => $state, 'grantControls' => [ 'operator' => 'OR', 'builtInControls' => [ 'block' ] ], 'conditions' => $conditions + [ 'clientAppTypes' => [ 'exchangeActiveSync', 'other' ], 'users' => [ 'includeUsers' => [ 'All' ] ], 'applications' => [ 'includeApplications' => [ 'All' ] ] ] ];
}
test( 'legacy authentication: only a policy for everybody blocks it', function () {
	$level = static fn( array ...$p ) => Conditional_Access::legacy_block( $p );
	same( 'no', $level() );
	same( 'yes', $level( policy() ) );
	same( 'no', $level( policy( [], 'enabledForReportingButNotEnforced' ) ), 'report-only' );
	same( 'exceptions', $level( policy( [ 'users' => [ 'includeUsers' => [ 'All' ], 'excludeUsers' => [ guid( 'emergency' ) ] ] ] ) ) );
	same( 'partial', $level( policy( [ 'users' => [ 'includeUsers' => [], 'includeGroups' => [ guid( 'pilot' ) ] ] ] ) ), 'pilot group' );
	same( 'partial', $level( policy( [ 'locations' => [ 'includeLocations' => [ 'All' ], 'excludeLocations' => [ 'AllTrusted' ] ] ] ) ), 'allowed inside the office' );
	same( 'yes', $level( policy( [ 'locations' => [ 'includeLocations' => [ 'All' ] ] ] ) ) );
	same( 'partial', $level( policy( [ 'clientAppTypes' => [ 'other' ] ] ) ), 'ActiveSync left out' );
	same( 'yes', $level( policy( [ 'clientAppTypes' => [ 'other' ] ] ), policy( [ 'clientAppTypes' => [ 'exchangeActiveSync' ], 'applications' => [ 'includeApplications' => [ '00000002-0000-0ff1-ce00-000000000000' ] ] ] ) ), 'one policy for each' );
	same( 'no', $level( policy( [ 'clientAppTypes' => [ 'all' ] ] ) ), 'a block for every client is another subject' );
} );

test( 'legacy authentication: the same answer in both reports, and security defaults count', function () {
	graph( [ 'conditionalAccess/policies' => [ 'value' => [ policy( [ 'users' => [ 'includeUsers' => [], 'includeGroups' => [ guid( 'pilot' ) ] ] ] ) ] ], 'identitySecurityDefaults' => [ 'isEnabled' => false ] ] );
	same( 'partial', report( Auth_Policies::class )['legacyAuth'] ?? null );
	same( 'partial', report( Conditional_Access::class )['summary']['legacy'] ?? null );
	graph( [ 'conditionalAccess/policies' => http( 403, [ 'error' => [ 'code' => 'AccessDenied', 'message' => 'no' ] ] ), 'identitySecurityDefaults' => [ 'isEnabled' => true ] ] );
	same( 'yes', report( Auth_Policies::class )['legacyAuth'] ?? null );
	graph( [ 'conditionalAccess/policies' => http( 403, [ 'error' => [ 'code' => 'AccessDenied', 'message' => 'no' ] ] ), 'identitySecurityDefaults' => [ 'isEnabled' => false ] ] );
	same( null, report( Auth_Policies::class )['legacyAuth'] ?? null, 'not known' );
} );

test( 'conditional access: names of the locations and MFA required by an authentication strength', function () {
	$policy = static fn( string $name, array $grant, array $more = [] ) => [
		'id' => guid( $name ), 'displayName' => $name, 'state' => 'enabled', 'createdDateTime' => days_ago( 9 ),
		'conditions' => $more + [ 'users' => [ 'includeUsers' => [ 'All' ] ], 'applications' => [ 'includeApplications' => [ 'All' ] ], 'clientAppTypes' => [ 'all' ], 'locations' => [ 'includeLocations' => [ 'All' ], 'excludeLocations' => [ 'AllTrusted' ] ] ],
		'grantControls' => [ 'operator' => 'OR' ] + $grant,
	];
	graph( [ 'conditionalAccess/policies' => [ 'value' => [
		$policy( 'strong', [ 'builtInControls' => [], 'authenticationStrength' => [ 'id' => guid( 's' ), 'displayName' => 'Phishing-resistant MFA', 'requirementsSatisfied' => 'mfa' ] ] ),
		$policy( 'password', [ 'builtInControls' => [], 'authenticationStrength' => [ 'id' => guid( 'p' ), 'displayName' => 'Password only', 'requirementsSatisfied' => 'none' ] ] ),
		$policy( 'described by nobody', [ 'builtInControls' => [], 'authenticationStrength' => [ 'id' => guid( 'x' ) ] ] ),
		$policy( 'built in', [ 'builtInControls' => [], 'authenticationStrength' => [ 'id' => '00000000-0000-0000-0000-000000000002' ] ] ),
		$policy( 'classic', [ 'builtInControls' => [ 'mfa' ] ] ),
		$policy( 'guests out', [ 'builtInControls' => [ 'mfa' ] ], [ 'users' => [ 'includeUsers' => [ 'All' ], 'excludeGuestsOrExternalUsers' => [ 'guestOrExternalUserTypes' => 'b2bCollaborationGuest' ] ] ] ),
	] ], '/v1.0/' => [ 'value' => [] ], '/beta/' => [ 'value' => [] ] ] );
	$r    = report( Conditional_Access::class );
	$rows = by( $r['rows'], 'name' );
	same( [ [ 'Todos os locais' ], 1 ], [ $rows['strong']['locationsInc'], count( $rows['strong']['locationsExc'] ) ], '"All" in a location is not "all users"' );
	same( [ 4, 4, 5 ], [ $r['summary']['requireMfa'], $r['summary']['authStrength'], $r['summary']['noExclusions'] ] );
	same( [ false, false, true ], [ $rows['password']['requiresMfa'], $rows['described by nobody']['requiresMfa'], $rows['built in']['requiresMfa'] ], 'one factor, or a strength nobody describes, is not told as MFA' );
} );

test( 'overview: security defaults protect an organization without policies', function () {
	$policy = static fn( $answer ) => [ '/organization' => [ 'value' => [ [ 'id' => TENANT, 'displayName' => 'Contoso' ] ] ], 'identitySecurityDefaultsEnforcementPolicy' => $answer, '$count' => http( 200, '0' ), '/v1.0/' => [ 'value' => [] ], '/beta/' => [ 'value' => [] ] ];
	foreach ( [ [ [ 'isEnabled' => true ], true ], [ [ 'isEnabled' => false ], false ], [ http( 403, [ 'error' => [ 'code' => 'Forbidden' ] ] ), null ] ] as [ $answer, $expected ] ) {
		graph( $policy( $answer ) );
		same( $expected, report( Overview::class )['securityDefaults'] );
	}
} );

test( 'overview: what the app of the portal has and the portal never puts there', function () {
	Tenant_Repository::register_app( TENANT, APP_ID, 'object-ours', 'admin@contoso.example', 'auto' );
	$ours  = Spa_Auth::redirect_uri();
	$clean = [ 'appId' => APP_ID, 'spa' => [ 'redirectUris' => [ $ours ] ], 'web' => [ 'redirectUris' => [] ], 'publicClient' => [ 'redirectUris' => [] ], 'passwordCredentials' => [], 'keyCredentials' => [], 'isFallbackPublicClient' => false ];
	$dirty = [ 'spa' => [ 'redirectUris' => [ $ours, 'https://stranger.example/a' ] ], 'publicClient' => [ 'redirectUris' => [ 'http://localhost' ] ], 'passwordCredentials' => [ [ 'keyId' => 'k' ] ], 'keyCredentials' => [ [], [] ], 'isFallbackPublicClient' => true ] + $clean;
	$seen  = static function ( $app, array $federated ) {
		graph( [ '/federatedIdentityCredentials' => [ 'value' => $federated ], "/applications(appId='" . APP_ID . "')" => $app, '$count' => http( 200, '0' ), '/organization' => [ 'value' => [ [ 'id' => TENANT ] ] ] ] );
		return report( Overview::class )['portalApp'];
	};
	same( [ 'secrets' => 0, 'certificates' => 0, 'federated' => 0, 'addresses' => [], 'publicClient' => false ], $seen( $clean, [] ) );
	same( [ 'secrets' => 1, 'certificates' => 2, 'federated' => 1, 'addresses' => [ 'https://stranger.example/a', 'http://localhost' ], 'publicClient' => true ], $seen( $dirty, [ [ 'id' => 'f' ] ] ) );
	same( null, $seen( http( 403, [ 'error' => [ 'code' => 'Forbidden' ] ] ), [] ) );
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_tenants' );
} );

test( 'applications: certificates counted once and Microsoft\'s own apps left out', function () {
	$soon  = days_ago( -10 );
	$cert  = static fn( string $usage ) => [ 'customKeyIdentifier' => 'AbC=', 'displayName' => 'CN=SAML', 'endDateTime' => $soon, 'keyId' => guid( $usage ), 'usage' => $usage, 'type' => 'AsymmetricX509Cert' ];
	$sp    = static fn( string $name, array $more ) => $more + [ 'id' => guid( $name ), 'appId' => guid( 'app ' . $name ), 'displayName' => $name, 'accountEnabled' => true, 'servicePrincipalType' => 'Application', 'passwordCredentials' => [], 'keyCredentials' => [] ];
	$graph = '00000003-0000-0000-c000-000000000000';
	graph( [
		"(appId='{$graph}')/appRoleAssignedTo" => [ 'value' => [
			[ 'appRoleId' => 'r1', 'principalId' => guid( 'Backup' ), 'principalDisplayName' => 'Backup', 'principalType' => 'ServicePrincipal', 'createdDateTime' => days_ago( 5 ) ],
			[ 'appRoleId' => 'r2', 'principalId' => guid( 'Backup' ), 'principalDisplayName' => 'Backup', 'principalType' => 'ServicePrincipal', 'createdDateTime' => days_ago( 50 ) ],
			[ 'appRoleId' => 'r2', 'principalId' => guid( 'Portal' ), 'principalDisplayName' => 'Portal', 'principalType' => 'ServicePrincipal', 'createdDateTime' => days_ago( 9 ) ],
		] ],
		"(appId='{$graph}')"  => [ 'id' => guid( 'graph' ), 'appRoles' => [ [ 'id' => 'r1', 'value' => 'Mail.ReadWrite' ], [ 'id' => 'r2', 'value' => 'User.Read.All' ] ] ],
		"(appId='"            => http( 404, [ 'error' => [ 'code' => 'Request_ResourceNotFound', 'message' => 'gone' ] ] ),
		'oauth2PermissionGrants' => [ 'value' => [ [ 'clientId' => guid( 'Backup' ), 'consentType' => 'AllPrincipals', 'scope' => ' Policy.ReadWrite.AuthenticationMethod User.Read Files.Read.All ' ] ] ],
		'/v1.0/servicePrincipals' => [ 'value' => [
			$sp( 'Travel', [ 'appOwnerOrganizationId' => guid( 'vendor' ), 'keyCredentials' => [ $cert( 'Sign' ), $cert( 'Verify' ) ], 'passwordCredentials' => [ [ 'customKeyIdentifier' => 'AbC=', 'endDateTime' => $soon, 'keyId' => guid( 'p' ) ] ] ] ),
			$sp( 'Backup', [ 'appOwnerOrganizationId' => guid( 'vendor' ) ] ),
			$sp( 'Portal', [ 'appOwnerOrganizationId' => TENANT ] ),
			$sp( 'Graph Explorer', [ 'appOwnerOrganizationId' => '72f988bf-86f1-41af-91ab-2d7cd011db47' ] ),
			$sp( 'Exchange', [ 'appOwnerOrganizationId' => 'f8cdef31-a31e-4b4a-93e4-5f571e91255a' ] ),
			$sp( 'vm-identity', [ 'servicePrincipalType' => 'ManagedIdentity', 'keyCredentials' => [ [ 'customKeyIdentifier' => 'Zz=', 'endDateTime' => $soon, 'keyId' => guid( 'm' ), 'usage' => 'Verify' ] ] ] ),
		] ],
	] );
	$r = report( App_Security::class );
	same( [ [ 'Travel', 'Certificado' ] ], array_map( static fn( $c ) => [ $c['owner'], $c['credType'] ], $r['rows'] ) );
	same( [ 6, 2 ], [ $r['summary']['enterpriseApps'], $r['summary']['thirdParty'] ] );
	same( [ 'files.read.all', 'policy.readwrite.authenticationmethod' ], ( static function ( $x ) { $x = array_map( 'strtolower', $x ); sort( $x ); return $x; } )( $r['consents'][0]['risky'] ) );
	same( [ [ 'Backup', 'external', 2, [ 'Microsoft Graph: Mail.ReadWrite' ] ], [ 'Portal', 'tenant', 1, [] ] ], array_map( static fn( $p ) => [ $p['app'], $p['from'], count( $p['permissions'] ), $p['risky'] ], $r['permissions'] ) );
	same( [ 2, 1 ], [ $r['summary']['appPermissions'], $r['summary']['riskyAppPermissions'] ] );
	same( [], $r['_warnings'], 'services this tenant does not have are not a failure' );
} );

test( 'risk: deleted accounts leave the list and every detection arrives', function () {
	$detections = [];
	for ( $i = 0; $i < 3500; $i++ ) {
		$detections[] = [ 'id' => guid( "d$i" ), 'userId' => guid( 'ana' ), 'userDisplayName' => 'Ana', 'userPrincipalName' => 'ana@contoso.example', 'riskEventType' => $i % 2 ? 'unfamiliarFeatures' : 'leakedCredentials', 'riskLevel' => 'low', 'riskState' => 'atRisk', 'detectedDateTime' => days_ago( ( $i * 7 % 3500 ) / 100 ) ];
	}
	$user = static fn( string $who, bool $deleted ) => [ 'id' => guid( $who ), 'userDisplayName' => ucfirst( $who ), 'userPrincipalName' => $who . '@contoso.example', 'riskLevel' => 'high', 'riskState' => 'atRisk', 'isDeleted' => $deleted, 'riskLastUpdatedDateTime' => days_ago( 1 ) ];
	graph( [ 'riskyUsers' => [ 'value' => [ $user( 'ana', false ), $user( 'left', true ) ] ], 'riskDetections' => [ 'value' => $detections ] ] );
	$r = report( Risk::class );
	same( [ 'ana@contoso.example' ], array_column( $r['rows'], 'upn' ) );
	same( [ 1, 1, 3500, 3500 ], [ $r['summary']['total'], $r['summary']['high'], $r['summary']['detections'], count( $r['detections'] ) ] );
	same( 3500, array_sum( $r['summary']['byType'] ) );
	$dates = array_column( $r['detections'], 'detected' );
	$order = $dates;
	rsort( $order );
	same( $order, $dates, 'newest first' );
} );

test( 'domains: password validity that was not informed', function () {
	graph( [ '/v1.0/domains' => [ 'value' => [ [ 'id' => 'contoso.example', 'isVerified' => true, 'passwordValidityPeriodInDays' => 2147483647 ], [ 'id' => 'fabrikam.example', 'isVerified' => true, 'passwordValidityPeriodInDays' => null ] ] ] ] );
	$rows = by( report( Domains::class )['rows'], 'name' );
	same( [ 2147483647, null ], [ $rows['contoso.example']['passwordValidity'], $rows['fabrikam.example']['passwordValidity'] ] );
} );

test( 'devices: an Apple enrollment profile is not Autopilot', function () {
	$device = static fn( string $name, string $os, array $more ) => $more + [ 'id' => guid( $name ), 'deviceId' => guid( 'device ' . $name ), 'displayName' => $name, 'operatingSystem' => $os, 'operatingSystemVersion' => '10.0.26100.1', 'trustType' => 'AzureAd', 'approximateLastSignInDateTime' => days_ago( 2 ), 'accountEnabled' => true, 'physicalIds' => [] ];
	graph( [
		'managedDevices' => [ 'value' => [
			[ 'id' => guid( 'old' ), 'azureADDeviceId' => guid( 'device PC' ), 'deviceName' => 'PC', 'operatingSystem' => 'Windows', 'osVersion' => '10.0.19045.1', 'complianceState' => 'noncompliant', 'lastSyncDateTime' => days_ago( 200 ), 'enrolledDateTime' => days_ago( 900 ) ],
			[ 'id' => guid( 'new' ), 'azureADDeviceId' => guid( 'device PC' ), 'deviceName' => 'PC', 'operatingSystem' => 'Windows', 'osVersion' => '10.0.26100.1', 'complianceState' => 'compliant', 'lastSyncDateTime' => days_ago( 1 ), 'enrolledDateTime' => days_ago( 30 ) ],
			[ 'id' => guid( 'kiosk' ), 'azureADDeviceId' => '00000000-0000-0000-0000-000000000000', 'deviceName' => 'Kiosk', 'operatingSystem' => 'Android', 'osVersion' => '14', 'complianceState' => 'compliant', 'lastSyncDateTime' => days_ago( 1 ) ],
		] ],
		'/v1.0/devices'  => [ 'value' => [
			$device( 'iPhone', 'IPhone', [ 'enrollmentProfileName' => 'Corporate iPhones', 'operatingSystemVersion' => '18.1' ] ),
			$device( 'PC', 'Windows', [ 'physicalIds' => [ '[ZTDID]:abc' ] ] ),
			$device( 'Desk', 'Windows', [] ),
		] ],
	] );
	$r    = report( Devices::class );
	$rows = by( $r['rows'], 'name' );
	same( [ false, true, false ], [ $rows['iPhone']['autopilot'], $rows['PC']['autopilot'], $rows['Desk']['autopilot'] ] );
	same( [ guid( 'new' ), 'compliant' ], [ $rows['PC']['intuneId'], $rows['PC']['compliance'] ], 'the latest enrollment' );
	same( [ 4, 2, 1, 1 ], [ $r['summary']['total'] + $r['summary']['intuneOrphans'], $r['summary']['intuneManaged'], $r['summary']['intuneOrphans'], $r['_meta']['previousEnrollments'] ] );
} );

test( 'overview: a refusal from Intune does not end the page', function () {
	$requests = 0;
	graph( [
		'managedDeviceOverview'     => http( 401, [ 'error' => [ 'code' => 'Unauthorized', 'message' => 'no Intune' ] ] ),
		'/organization'             => [ 'value' => [ [ 'id' => TENANT, 'displayName' => 'Contoso', 'verifiedDomains' => [ [ 'name' => 'contoso.example', 'isDefault' => true ] ] ] ] ],
		'/subscribedSkus'           => [ 'value' => [ sku( STREAM, 'STREAM', 17, 1000000 ), sku( E3, 'SPE_E3', 3, 5 ), sku( E5, 'SPE_E5', 1, 25 ) ] ],
		'/directory/subscriptions'  => [ 'value' => [
			[ 'skuId' => E5, 'skuPartNumber' => 'SPE_E5', 'isTrial' => true, 'status' => 'Enabled', 'totalLicenses' => 25, 'nextLifecycleDateTime' => days_ago( -7 ) ],
			[ 'skuId' => E3, 'skuPartNumber' => 'SPE_E3', 'isTrial' => false, 'status' => 'Enabled', 'totalLicenses' => 5, 'nextLifecycleDateTime' => days_ago( -200 ) ],
			[ 'skuId' => STREAM, 'skuPartNumber' => 'STREAM', 'isTrial' => false, 'status' => 'Enabled', 'totalLicenses' => 1000000, 'nextLifecycleDateTime' => days_ago( -7 ) ],
		] ],
		'/$count'                   => static function () { return http( 200, '42' ); },
	] );
	$r = report( Overview::class );
	same( [ 'Contoso', 42, null ], [ $r['org']['name'], $r['counts']['users'], $r['counts']['intuneDevices'] ] );
	same( [ [ 'SPE_E3', 'paid' ], [ 'SPE_E5', 'trial' ], [ 'STREAM', 'free' ] ], array_map( static fn( $l ) => [ $l['part'], $l['kind'] ], $r['licenses'] ) );
	same( [ [ 'Microsoft 365 E5', true, 7 ] ], array_map( static fn( $x ) => [ $x['name'], $x['trial'], $x['days'] ], $r['renewals'] ), 'what ends in the next 30 days' );
	ok( count( $GLOBALS['calls'] ) <= 14, 'one organization request and one batch' );
} );

/** Answers a usage report the way Microsoft does: a redirect to a CSV file. */
$download = static fn( string $name, string $csv ) => [ $name . '(' => http( 302, '', [ 'location' => 'https://reports.example.com/' . $name ] ), 'reports.example.com/' . $name => http( 200, $csv ) ];

test( 'mailboxes: quota, archive and the plans of each license', function () use ( $download ) {
	$gb     = 1073741824;
	$row    = static fn( string $who, float $used, string $archive ) => [ '2026-01-10', $who, ucfirst( strtok( $who, '@' ) ), 'False', '2026-01-09', 100, $used * $gb, 98 * $gb, 99 * $gb, 100 * $gb, 0, $archive, 'User' ];
	$plan   = static fn( string $name ) => [ 'servicePlanId' => guid( $name ), 'servicePlanName' => $name ];
	$p1     = '4b9405b0-7788-4568-add1-99614e613b69';
	graph( $download( 'getMailboxUsageDetail', csv(
		[ 'Report Refresh Date', 'User Principal Name', 'Display Name', 'Is Deleted', 'Last Activity Date', 'Item Count', 'Storage Used (Byte)', 'Issue Warning Quota (Byte)', 'Prohibit Send Quota (Byte)', 'Prohibit Send/Receive Quota (Byte)', 'Deleted Item Size (Byte)', 'Has Archive', 'Recipient Type' ],
		[ $row( 'small@contoso.example', 1, 'False' ), $row( 'full@contoso.example', 100, 'True' ), $row( 'near@contoso.example', 85, 'False' ), $row( 'off@contoso.example', 2, 'False' ), $row( 'shared@contoso.example', 3, 'False' ) ]
	) ) + [
		'subscribedSkus' => [ 'value' => [ sku( E3, 'SPE_E3', 1, 5, [ 'servicePlans' => [ $plan( 'EXCHANGE_S_ENTERPRISE' ) ] ] ), sku( $p1, 'EXCHANGESTANDARD', 1, 5, [ 'servicePlans' => [ $plan( 'EXCHANGE_S_STANDARD' ) ] ] ) ] ],
		'/v1.0/users'    => [ 'value' => [
			person( 'full' ), person( 'near', [ 'assignedLicenses' => [ [ 'skuId' => $p1, 'disabledPlans' => [] ] ] ] ),
			person( 'off', [ 'assignedLicenses' => [ [ 'skuId' => E3, 'disabledPlans' => [ guid( 'EXCHANGE_S_ENTERPRISE' ) ] ] ] ] ),
		] ],
	] );
	$r = report( Mailboxes::class );
	same( [ 'full', 'near', 'shared', 'off', 'small' ], array_map( static fn( $m ) => strtok( $m['upn'], '@' ), $r['rows'] ), 'largest first' );
	same( [ 'blocked', 'ok' ], [ $r['rows'][0]['quota'], $r['rows'][1]['quota'] ] );
	same( [ [ true, true ], [ false, true ], [ false, false ], [ false, false ] ], array_map( static fn( $m ) => [ $m['expandOk'], $m['archiveOk'] ], array_slice( $r['rows'], 0, 4 ) ) );
	same( [ 5, 2, 1, 1, 1 ], [ $r['summary']['total'], $r['summary']['near'], $r['summary']['blocked'], $r['summary']['nearNoArchive'], $r['summary']['expandEligible'] ] );
} );

test( 'usage and storage: totals and order', function () use ( $download ) {
	$day = gmdate( 'Y-m-d', time() - 2 * DAY_IN_SECONDS );
	$old = gmdate( 'Y-m-d', time() - 80 * DAY_IN_SECONDS );
	graph( $download( 'getOffice365ActiveUserDetail', csv(
		[ 'Report Refresh Date', 'User Principal Name', 'Display Name', 'Is Deleted', 'Has Exchange License', 'Has OneDrive License', 'Has SharePoint License', 'Has Teams License', 'Exchange Last Activity Date', 'OneDrive Last Activity Date', 'SharePoint Last Activity Date', 'Teams Last Activity Date', 'Assigned Products' ],
		[ [ $day, 'ana@contoso.example', 'Ana', 'False', 'True', 'True', 'True', 'True', $day, $old, '', $day, 'MICROSOFT 365 E3' ], [ $day, 'bia@contoso.example', 'Bia', 'False', 'True', 'False', 'False', 'True', $old, '', '', '', 'MICROSOFT 365 E3' ], [ $day, 'x@contoso.example', 'X', 'True', 'False', 'False', 'False', 'False', '', '', '', '', '' ] ]
	) ) + $download( 'getTeamsUserActivityUserDetail', csv( [ 'Report Refresh Date', 'User Principal Name', 'Last Activity Date', 'Team Chat Message Count', 'Private Chat Message Count', 'Call Count', 'Meeting Count' ], [ [ $day, 'ANA@contoso.example', $day, 10, 20, 3, 4 ] ] ) )
	+ $download( 'getOneDriveUsageAccountDetail', csv( [ 'Report Refresh Date', 'Site URL', 'Owner Display Name', 'Is Deleted', 'Last Activity Date', 'File Count', 'Active File Count', 'Storage Used (Byte)', 'Storage Allocated (Byte)', 'Owner Principal Name' ], [ [ $day, 'https://contoso-my.example/a', 'Ana', 'False', $day, 0, 0, 5, 100, 'ana@contoso.example' ], [ $day, 'https://contoso-my.example/b', 'Bia', 'False', $day, 9, 1, 95, 100, 'bia@contoso.example' ] ] ) )
	+ $download( 'getSharePointSiteUsageDetail', csv( [ 'Report Refresh Date', 'Site URL', 'Owner Display Name', 'Is Deleted', 'Last Activity Date', 'File Count', 'Active File Count', 'Page View Count', 'Storage Used (Byte)', 'Storage Allocated (Byte)', 'Root Web Template', 'Owner Principal Name' ], [ [ $day, 'https://contoso.example/s1', 'S1', 'False', '', 1, 0, 0, 7, 100, 'Group', 's1@contoso.example' ], [ $day, 'https://contoso.example/s2', 'S2', 'False', $day, 1, 0, 3, 70, 100, 'Group', 's2@contoso.example' ] ] ) ) );
	$u = report( Usage::class, [ 'period' => 'D30' ] );
	same( [ 2, 1, 1, 1 ], [ $u['summary']['users'], $u['summary']['activeUsers'], $u['summary']['licensedNoActivity'], $u['summary']['deleted'] ] );
	same( [ 30, 4, 'Microsoft 365 E3' ], [ $u['rows'][0]['teamsMessages'], $u['rows'][0]['teamsMeetings'], $u['rows'][0]['products'][0] ] );
	$s = report( Storage::class );
	same( [ 'Bia', 'Ana' ], array_column( $s['onedrive'], 'displayName' ) );
	same( [ 'https://contoso.example/s2', 'https://contoso.example/s1' ], array_column( $s['sharepoint'], 'url' ) );
	same( [ 2, 1, 1, 2, 1 ], [ $s['summary']['odAccounts'], $s['summary']['odNear'], $s['summary']['odEmpty'], $s['summary']['spSites'], $s['summary']['spInactive'] ] );
	same( 100, (int) $s['summary']['odUsed'] );
} );

test( 'mfa: administrators without MFA', function () {
	$row = static fn( string $who, bool $admin, bool $mfa, array $methods ) => [ 'id' => guid( $who ), 'userPrincipalName' => $who . '@contoso.example', 'userDisplayName' => ucfirst( $who ), 'userType' => 'member', 'isAdmin' => $admin, 'isMfaRegistered' => $mfa, 'isMfaCapable' => $mfa, 'methodsRegistered' => $methods ];
	graph( [ 'userRegistrationDetails' => [ 'value' => [ $row( 'ana', true, false, [] ), $row( 'bia', false, true, [ 'mobilePhone' ] ), $row( 'caio', true, true, [ 'fido2SecurityKey', 'mobilePhone' ] ) ] ] ] );
	$r = report( Mfa::class );
	same( [ 3, 2, 1, 1, 1 ], [ $r['summary']['total'], $r['summary']['admins'], $r['summary']['adminsNoMfa'], $r['summary']['weakOnly'], $r['summary']['phishingResistant'] ] );
	same( [ 'Crítico', 'Médio', 'Baixo' ], array_column( $r['rows'], 'risk' ) );
} );
