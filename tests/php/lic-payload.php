<?php
/**
 * The licensing report of an organization made for tests/js/lic.test.js, as the browser receives it,
 * with what its administrators recorded in "Preços e classificação". It has every state the screen
 * tells apart: a viral trial, a product the catalog does not know, an ended subscription, a grace
 * period, a possible shared mailbox, an ignored product and a product of the organization.
 * Usage: php tests/php/lic-payload.php   (prints one JSON document: report, settings, ids)
 */
require __DIR__ . '/lib.php';
use J365TP\{Jobs, License_Pricing, Tenant_Repository};

$GLOBALS['results'] = null; // not a test file

$ids = [
	'e3' => '05e9a617-0261-4cee-bb44-138d3ef5d965', 'e5' => '06ebc4ee-1bb5-47dd-8120-11324bc54e06', 'ems' => 'efccb6f7-5641-4e0e-bd10-b4976e1bf68e',
	'exo1' => '4b9405b0-7788-4568-add1-99614e613b69', 'exo2' => '19ec0d23-8335-4cbd-94ac-6050e30712fa', 'archive' => 'ee02fd1b-340e-4a4b-b355-4a514e4c8943',
	'viral' => 'dcb1a3ae-b33f-4487-846a-a640262fadf4', 'flow' => 'f30db892-07e9-47e9-837c-80727f46fd3d', 'teams' => '710779e8-3d4a-4c88-adb9-386c958d1fdf',
	'capacity' => 'e612d426-6bc3-4181-9658-91aa906b0ac0', 'new' => guid( 'launched last week' ), 'huge' => guid( 'unknown and huge' ),
];
$sku    = static fn( string $key, string $part, int $consumed, array $units, string $status = 'Enabled', string $applies = 'User' ): array => [
	'skuId' => $ids[ $key ], 'skuPartNumber' => $part, 'consumedUnits' => $consumed, 'capabilityStatus' => $status, 'appliesTo' => $applies,
	'prepaidUnits' => $units + [ 'enabled' => 0, 'warning' => 0, 'suspended' => 0, 'lockedOut' => 0 ], 'servicePlans' => [],
];
$bought = static fn( string $key, string $part, bool $trial, string $status, float $days_left, int $units ): array => [
	'id' => guid( "subscription $key" ), 'skuId' => $ids[ $key ], 'skuPartNumber' => $part, 'isTrial' => $trial, 'status' => $status, 'totalLicenses' => $units,
	'createdDateTime' => days_ago( 300 ), 'nextLifecycleDateTime' => days_ago( -$days_left ),
];
$seen   = static fn( ?float $days ): array => [ 'signInActivity' => array_fill_keys( [ 'lastSignInDateTime', 'lastNonInteractiveSignInDateTime', 'lastSuccessfulSignInDateTime' ], null === $days ? null : days_ago( $days ) ) ];
$person = static fn( string $who, array $licenses, ?float $days = 1, array $more = [] ): array => $more + $seen( $days ) + [
	'id' => guid( $who ), 'displayName' => ucfirst( $who ), 'userPrincipalName' => $who . '@contoso.example', 'accountEnabled' => true, 'userType' => 'Member', 'createdDateTime' => days_ago( 900 ),
	'assignedLicenses' => array_map( static fn( $key ) => [ 'skuId' => $ids[ $key ], 'disabledPlans' => [] ], $licenses ),
];
$off    = [ 'accountEnabled' => false ];
$group  = guid( 'group that gives E5' );

graph( [
	'subscribedSkus'              => [ 'value' => [
		$sku( 'e3', 'SPE_E3', 20, [ 'enabled' => 25 ] ), $sku( 'e5', 'SPE_E5', 2, [ 'enabled' => 25 ] ), $sku( 'ems', 'EMS', 12, [ 'enabled' => 10 ] ),
		$sku( 'exo2', 'EXCHANGEENTERPRISE', 5, [ 'enabled' => 5 ] ), $sku( 'exo1', 'EXCHANGESTANDARD', 3, [ 'warning' => 4 ], 'Warning' ),
		$sku( 'archive', 'EXCHANGEARCHIVE_ADDON', 3, [ 'suspended' => 5 ], 'Suspended' ), $sku( 'viral', 'POWERAPPS_VIRAL', 3, [ 'enabled' => 10000 ] ),
		$sku( 'flow', 'FLOW_FREE', 12, [ 'enabled' => 10000 ] ), $sku( 'teams', 'TEAMS_EXPLORATORY', 40, [ 'enabled' => 100 ] ),
		$sku( 'capacity', 'CDS_DB_CAPACITY', 0, [ 'enabled' => 40 ], 'Enabled', 'Company' ), $sku( 'new', 'BRAND_NEW_PRODUCT', 4, [ 'enabled' => 50 ] ),
		$sku( 'huge', 'BRAND_NEW_OFFER', 4, [ 'enabled' => 10000 ] ),
	] ],
	'/directory/subscriptions'    => [ 'value' => [
		$bought( 'e3', 'SPE_E3', false, 'Enabled', 200, 25 ), $bought( 'e5', 'SPE_E5', true, 'Enabled', 12, 25 ), $bought( 'ems', 'EMS', false, 'Enabled', 20, 10 ),
		$bought( 'exo2', 'EXCHANGEENTERPRISE', false, 'Enabled', 300, 5 ), $bought( 'exo1', 'EXCHANGESTANDARD', false, 'Warning', -5, 4 ),
		$bought( 'archive', 'EXCHANGEARCHIVE_ADDON', false, 'Suspended', -40, 5 ), $bought( 'teams', 'TEAMS_EXPLORATORY', true, 'Enabled', 10, 100 ),
		$bought( 'new', 'BRAND_NEW_PRODUCT', false, 'Enabled', 100, 50 ),
	] ],
	'membersWithLicenseErrors'    => [ 'value' => [ [ 'id' => guid( 'left out' ), 'displayName' => 'Left out', 'userPrincipalName' => 'left.out@contoso.example',
		'licenseAssignmentStates' => [ [ 'skuId' => $ids['e5'], 'assignedByGroup' => $group, 'state' => 'Error', 'error' => 'CountViolation', 'lastUpdatedDateTime' => days_ago( 3 ) ] ] ] ] ],
	'hasMembersWithLicenseErrors' => [ 'value' => [ [ 'id' => $group, 'displayName' => 'Licenças E5' ] ] ],
	'/v1.0/users'                 => [ 'value' => [
		$person( 'ana', [ 'e3' ], 1, [ 'licenseAssignmentStates' => [ [ 'skuId' => $ids['e3'], 'state' => 'Active', 'assignedByGroup' => null ], [ 'skuId' => $ids['e3'], 'state' => 'Active', 'assignedByGroup' => $group ] ] ] ),
		$person( 'bia', [ 'e3', 'ems' ] ),                 // overlap
		$person( 'caio', [ 'e3', 'ems' ], 1, $off ),       // disabled, and an overlap that is counted once
		$person( 'dani', [ 'exo2' ], null, $off ),         // looks like a shared mailbox
		$person( 'edu', [ 'e5' ], 2, [ 'userType' => 'Guest' ] ),
		$person( 'fabi', [ 'e3' ], null ),                 // never signed in
		$person( 'gabi', [ 'e3' ], 200 ),                  // inactive
		$person( 'hugo', [ 'archive' ] ),                  // a license of a subscription that ended
		$person( 'iris', [ 'new' ], 1, $off ),             // a product without a price
		$person( 'joao', [ 'teams', 'viral' ], 1, $off ),  // nothing that counts as a seat
		$person( 'kai', [ 'exo1' ] ),
	] ],
] );
Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'admin@contoso.example', 'auto' );
Tenant_Repository::update_settings( TENANT, [ License_Pricing::KEY => [
	'currency' => 'BRL',
	'prices'   => [ $ids['e3'] => 153.5, $ids['ems'] => 55.1234, $ids['exo2'] => 42, $ids['capacity'] => 200, $ids['archive'] => 10 ],
	'classes'  => [ $ids['teams'] => 'ignore' ],
] ] );

sign_in();
$job = Jobs::start( session(), 'licensing', [] )['job'];
for ( $i = 0; $i < 80 && ! in_array( $job['status'], [ 'done', 'error' ], true ); $i++ ) {
	$job = Jobs::run( $job['job_id'], session() );
}
if ( 'done' !== $job['status'] ) {
	fwrite( STDERR, 'the report did not finish: ' . ( $job['message'] ?? '' ) . "\n" );
	exit( 1 );
}
$report = Jobs::result( $job['job_id'], session() )->jsonSerialize();
while ( ob_get_level() ) { ob_end_clean(); }
echo json_encode( [ 'report' => $report, 'settings' => License_Pricing::shown( Tenant_Repository::get( TENANT ) ), 'ids' => $ids ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR ), "\n";
