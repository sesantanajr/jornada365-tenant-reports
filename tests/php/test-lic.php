<?php
/** Licensing: what counts as a seat, the states of a subscription, what to review, and the prices an organization records. */
require __DIR__ . '/lib.php';
use J365TP\{Access, Delegated, License_Pricing, Rest_Api, Session, Sku_Catalog, Tenant_Repository};
use J365TP\Reports\{Identity, Licensing, Overview};

const E3       = '05e9a617-0261-4cee-bb44-138d3ef5d965';
const E5       = '06ebc4ee-1bb5-47dd-8120-11324bc54e06';
const EMS      = 'efccb6f7-5641-4e0e-bd10-b4976e1bf68e';
const STREAM   = '1f2f344a-700d-42c9-9427-5cea1d5d7ba6';
const VIRAL    = 'dcb1a3ae-b33f-4487-846a-a640262fadf4'; // POWERAPPS_VIRAL, "Microsoft Power Apps Plan 2 Trial"
const FLOW     = 'f30db892-07e9-47e9-837c-80727f46fd3d'; // FLOW_FREE
const TEAMS_X  = '710779e8-3d4a-4c88-adb9-386c958d1fdf'; // TEAMS_EXPLORATORY
const EXO_P1   = '4b9405b0-7788-4568-add1-99614e613b69'; // EXCHANGESTANDARD
const EXO_P2   = '19ec0d23-8335-4cbd-94ac-6050e30712fa'; // EXCHANGEENTERPRISE
const EXO_ARCH = 'ee02fd1b-340e-4a4b-b355-4a514e4c8943'; // EXCHANGEARCHIVE_ADDON
const GLOBAL_ADMIN  = '62e90394-69f5-4237-9190-012177145e10';
const GLOBAL_READER = 'f2ef992c-3afb-46b9-b7cf-a126ee74c451';
const INTUNE_ADMIN  = '3a2c62db-5318-420d-8d74-23affee5d9d5';

function sku( string $id, string $part, int $consumed, int $enabled, array $more = [] ): array {
	return $more + [ 'skuId' => $id, 'skuPartNumber' => $part, 'consumedUnits' => $consumed, 'capabilityStatus' => 'Enabled', 'appliesTo' => 'User', 'prepaidUnits' => [ 'enabled' => $enabled, 'warning' => 0, 'suspended' => 0, 'lockedOut' => 0 ], 'servicePlans' => [] ];
}
/** A product whose units are all in one state of the life of a subscription. */
function sku_in( string $state, string $status, string $id, string $part, int $consumed, int $units ): array {
	return sku( $id, $part, $consumed, 0, [ 'capabilityStatus' => $status, 'prepaidUnits' => [ $state => $units ] + [ 'enabled' => 0, 'warning' => 0, 'suspended' => 0, 'lockedOut' => 0 ] ] );
}
function person( string $who, array $licenses = [ E3 ], array $more = [] ): array {
	return $more + [ 'id' => guid( $who ), 'displayName' => ucfirst( $who ), 'userPrincipalName' => $who . '@contoso.example', 'accountEnabled' => true, 'userType' => 'Member', 'createdDateTime' => days_ago( 900 ),
		'assignedLicenses' => array_map( static fn( $id ) => [ 'skuId' => $id, 'disabledPlans' => [] ], $licenses ) ];
}
/** The account signed in yesterday, or never (null). */
function seen( ?float $days = 1 ): array {
	$date = null === $days ? null : days_ago( $days );
	return [ 'signInActivity' => [ 'lastSignInDateTime' => $date, 'lastNonInteractiveSignInDateTime' => $date, 'lastSuccessfulSignInDateTime' => $date ] ];
}
function subscription( string $sku, string $part, bool $trial, string $status = 'Enabled', ?float $days_left = 200, int $units = 25 ): array {
	return [ 'id' => guid( "subscription $part $status $days_left" ), 'skuId' => $sku, 'skuPartNumber' => $part, 'isTrial' => $trial, 'status' => $status, 'totalLicenses' => $units, 'createdDateTime' => days_ago( 300 ), 'nextLifecycleDateTime' => null === $days_left ? null : days_ago( -$days_left ) ];
}
$denied = static fn( string $code = 'Authorization_RequestDenied', int $status = 403 ) => http( $status, [ 'error' => [ 'code' => $code, 'message' => 'no' ] ] );
$kinds  = static fn( array $r, array $ids ): array => array_map( static fn( $id ) => [ by( $r['rows'], 'skuId' )[ $id ]['kind'], by( $r['rows'], 'skuId' )[ $id ]['why'] ], $ids );

/* ------------------------------------------------------------ what counts as a seat */

test( 'a self-service trial with ten thousand units is not a pool of seats somebody bought', function () use ( $kinds ) {
	$describe = static fn( array $sku, ?array $trials = [] ) => array_values( array_intersect_key( Sku_Catalog::describe( $sku, $trials ), [ 'kind' => 1, 'why' => 1 ] ) );
	same( [ 'free', 'selfservice' ], $describe( sku( VIRAL, 'POWERAPPS_VIRAL', 3, 10000 ) ) );
	same( [ 'free', 'selfservice' ], $describe( sku( TEAMS_X, 'TEAMS_EXPLORATORY', 40, 1000000 ) ) );
	same( [ 'trial', 'name' ], $describe( sku( TEAMS_X, 'TEAMS_EXPLORATORY', 40, 100 ) ), 'a trial with a hundred units runs out like a paid product' );
	same( [ 'free', 'name' ], $describe( sku( FLOW, 'FLOW_FREE', 12, 10000 ) ) );
	same( [ 'trial', 'subscription' ], $describe( sku( E5, 'SPE_E5', 2, 25 ), [ E5 => true ] ) );
	same( [ 'free', 'selfservice' ], $describe( sku( E5, 'SPE_E5', 2, 10000 ), [ E5 => true ] ), 'whatever the name, when Microsoft says every subscription of it is a trial' );
	same( [ 'trial', 'subscription' ], $describe( sku( E5, 'SPE_E5', 9000, 12000 ), [ E5 => true ] ), 'a large organization with its people on a trial has seats that run out: they do not vanish from the totals' );
	same( [ 'free', 'selfservice' ], $describe( sku( guid( 'offer of last week' ), 'BRAND_NEW_OFFER', 900, 10000 ), [ guid( 'offer of last week' ) => true ] ), 'a trial the catalog does not know proves nothing by being used' );
	same( [ 'free', 'selfservice' ], $describe( sku( TEAMS_X, 'TEAMS_EXPLORATORY', 9000, 1000000 ) ), 'and an offer that is a trial by its name is one however many people use it' );
	same( [ 'free', 'selfservice' ], $describe( sku_in( 'suspended', 'Suspended', VIRAL, 'POWERAPPS_VIRAL', 3, 10000 ) ), 'and the class does not change on the day the trial ends' );
	same( [ 'paid', 'catalog' ], $describe( sku( E3, 'SPE_E3', 9000, 12000 ) ), 'a large organization does buy ten thousand seats' );

	graph( [
		'subscribedSkus' => [ 'value' => [ sku( E3, 'SPE_E3', 20, 25 ), sku( VIRAL, 'POWERAPPS_VIRAL', 3, 10000 ), sku( TEAMS_X, 'TEAMS_EXPLORATORY', 40, 100 ), sku( FLOW, 'FLOW_FREE', 12, 10000 ) ] ],
		'/v1.0/users'    => [ 'value' => [ person( 'ana', [ E3, VIRAL, FLOW ], [ 'accountEnabled' => false ] ) ] ],
	] );
	$r = report( Licensing::class );
	$s = $r['summary'];
	same( [ [ 'paid', 'catalog' ], [ 'free', 'selfservice' ], [ 'trial', 'name' ], [ 'free', 'name' ] ], $kinds( $r, [ E3, VIRAL, TEAMS_X, FLOW ] ) );
	same( [ 2, 125, 60, 65, 2 ], [ $s['skus'], $s['totalEnabled'], $s['totalConsumed'], $s['totalAvailable'], $s['freeSkus'] ], 'ten thousand units of a viral trial are not seats' );
	same( [ 1, [ 'Microsoft 365 E3' ] ], [ $s['wasteSeats'], $r['waste'][0]['licenses'] ], 'and holding one is no seat to recover' );

	sign_in();
	graph( [ 'subscribedSkus' => [ 'value' => [ sku( E3, 'SPE_E3', 20, 25 ), sku( VIRAL, 'POWERAPPS_VIRAL', 3, 10000 ) ] ], '/v1.0/users' => [ 'value' => [ person( 'ana', [ VIRAL ] ), person( 'bia', [ E3 ] ) ] ] ] );
	$people = by( report( Identity::class )['rows'], 'upn' );
	same( [ false, true ], [ $people['ana@contoso.example']['seatLicense'], $people['bia@contoso.example']['seatLicense'] ], 'the identity report reads the same classification' );
} );

test( 'an organization with free products only has no seats, and the licenses people hold are counted apart', function () {
	graph( [
		'subscribedSkus' => [ 'value' => [ sku( FLOW, 'FLOW_FREE', 12, 10000 ), sku( VIRAL, 'POWERAPPS_VIRAL', 3, 10000 ), sku( STREAM, 'STREAM', 7, 1000000 ), sku( guid( 'capacity' ), 'CDS_DB_CAPACITY', 5, 40, [ 'appliesTo' => 'Company' ] ),
			sku_in( 'suspended', 'Suspended', TEAMS_X, 'TEAMS_EXPLORATORY', 9, 1000000 ) ] ],
		'/v1.0/users'    => [ 'value' => [ person( 'ana', [ FLOW, STREAM ], seen() ) ] ],
	] );
	$s = report( Licensing::class )['summary'];
	same( [ 0, 0, 0, 0 ], [ $s['skus'], $s['totalEnabled'], $s['totalConsumed'], $s['wasteSeats'] ] );
	same( [ 5, 22 ], [ $s['freeSkus'], $s['freeConsumed'] ], 'the units of the organization and the ones of an offer that ended are not licenses people hold' );
} );

test( 'a product the catalog does not know counts as seats until somebody classes it', function () use ( $kinds ) {
	$new = guid( 'launched last week' );
	$big = guid( 'unknown and huge' );
	$all = [ sku( E3, 'SPE_E3', 3, 10 ), sku( $new, 'BRAND_NEW_PRODUCT', 4, 50 ), sku( $big, 'BRAND_NEW_OFFER', 4, 10000 ), sku( EMS, 'EMS', 1, 250000 ) ];
	graph( [ 'subscribedSkus' => [ 'value' => $all ], '/v1.0/users' => [ 'value' => [ person( 'ana', [ $new ], [ 'accountEnabled' => false ] ) ] ] ] );
	$r    = report( Licensing::class );
	$rows = by( $r['rows'], 'skuId' );
	same( [ [ 'paid', 'catalog' ], [ 'paid', 'unknown' ], [ 'review', 'unknown' ], [ 'review', 'volume' ] ], $kinds( $r, [ E3, $new, $big, EMS ] ) );
	same( [ false, true, true, true ], array_map( static fn( $id ) => $rows[ $id ]['unclassed'], [ E3, $new, $big, EMS ] ) );
	same( [ true, true, false, false ], array_map( static fn( $id ) => $rows[ $id ]['seat'], [ E3, $new, $big, EMS ] ) );
	same( [ 2, 60, 7, 53, 3 ], [ $r['summary']['skus'], $r['summary']['totalEnabled'], $r['summary']['totalConsumed'], $r['summary']['totalAvailable'], $r['summary']['reviewSkus'] ] );
	same( [ 1, 1 ], [ $r['summary']['wasteSeats'], $rows[ $new ]['recoverable'] ], 'its licenses are seats like the others' );
	same( 3, count( array_filter( $r['rows'], static fn( $row ) => $row['unclassed'] ) ), 'the number "A classificar" opens these rows' );
	ok( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $r['_meta']['catalog'] ), 'the screen says of which day the catalog is' );
	same( false, $r['_meta']['catalogStale'] );
	update_option( Sku_Catalog::OPTION, [ 'skus' => [], 'plans' => [], 'v' => '', 'fetched' => time(), 'error' => 'HTTP 503' ] );
	same( true, Sku_Catalog::refresh_failed(), 'and whether the weekly refresh of the catalog failed' );
	delete_option( Sku_Catalog::OPTION );
} );

test( 'an administrator of the tenant classes a product, and every report follows', function () use ( $kinds ) {
	Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );
	$new = guid( 'launched last week' );
	$big = guid( 'unknown and huge' );
	$all = [ sku( E3, 'SPE_E3', 3, 10 ), sku( E5, 'SPE_E5', 1, 5 ), sku( $new, 'BRAND_NEW_PRODUCT', 4, 50 ), sku( $big, 'BRAND_NEW_OFFER', 4, 10000 ), sku( STREAM, 'STREAM', 7, 1000000 ) ];
	Tenant_Repository::update_settings( TENANT, [ 'licensing' => [ 'currency' => 'BRL', 'prices' => [], 'classes' => [ $new => 'free', $big => 'paid', E5 => 'ignore', STREAM => 'trial', E3 => 'not a class' ] ] ] );
	graph( [ 'subscribedSkus' => [ 'value' => $all ], '/v1.0/users' => [ 'value' => [ person( 'ana', [ E5 ], [ 'accountEnabled' => false ] ), person( 'bia', [ $new ] ) ] ] ] );
	$r    = report( Licensing::class );
	$rows = by( $r['rows'], 'skuId' );
	same( [ [ 'paid', 'catalog' ], [ 'ignored', 'admin' ], [ 'free', 'admin' ], [ 'paid', 'admin' ], [ 'trial', 'admin' ] ], $kinds( $r, [ E3, E5, $new, $big, STREAM ] ) );
	same( [ 'paid', 'paid', 'paid', 'review', 'free' ], array_map( static fn( $id ) => $rows[ $id ]['auto'], [ E3, E5, $new, $big, STREAM ] ), 'what the product would be without the decision' );
	same( [ 0, 1, 0, 0 ], [ $r['summary']['reviewSkus'], $r['summary']['ignoredSkus'], $r['summary']['wasteSeats'], count( $r['waste'] ) ], 'a product that is ignored is in no number' );
	same( [ 3, 1010010, 14 ], [ $r['summary']['skus'], $r['summary']['totalEnabled'], $r['summary']['totalConsumed'] ] );
	$people = by( report( Identity::class )['rows'], 'upn' );
	same( [ false, false ], [ $people['ana@contoso.example']['seatLicense'], $people['bia@contoso.example']['seatLicense'] ] );
	Tenant_Repository::update_settings( TENANT, [ 'licensing' => [] ] );
} );

test( 'the overview and the users report count the seats the licensing report counts', function () use ( $denied ) {
	Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );
	$new  = guid( 'launched last week' );
	$skus = [ sku( E3, 'SPE_E3', 8, 10 ), sku_in( 'suspended', 'Suspended', E5, 'SPE_E5', 14, 25 ), sku( $new, 'BRAND_NEW_PRODUCT', 4, 50 ), sku( STREAM, 'STREAM', 7, 1000000 ), sku( EMS, 'EMS', 2, 30 ) ];
	Tenant_Repository::update_settings( TENANT, [ 'licensing' => [ 'currency' => 'BRL', 'prices' => [], 'classes' => [ EMS => 'ignore' ] ] ] );
	try {
		$tenant = [
			'/organization'            => [ 'value' => [ [ 'id' => TENANT, 'displayName' => 'Contoso', 'verifiedDomains' => [ [ 'name' => 'contoso.example', 'isDefault' => true ] ] ] ] ],
			'/subscribedSkus'          => [ 'value' => $skus ],
			'/directory/subscriptions' => [ 'value' => [ subscription( E3, 'SPE_E3', false, 'Enabled', 12 ), subscription( E5, 'SPE_E5', false, 'Suspended', 5 ), subscription( EMS, 'EMS', false, 'Enabled', 3 ) ] ],
			'/$count'                  => static fn() => http( 200, '42' ),
		];
		graph( $tenant );
		$r = report( Overview::class );
		$l = by( $r['licenses'], 'part' );
		$of = static fn( string $key ) => array_map( static fn( $part ) => $l[ $part ][ $key ], [ 'SPE_E3', 'SPE_E5', 'BRAND_NEW_PRODUCT', 'STREAM', 'EMS' ] );
		same( [ true, false, true, false, false ], $of( 'seat' ), 'an ended subscription and a product the administrators ignore have no seat' );
		same( [ 'active', 'ended', 'active', 'active', 'active' ], $of( 'state' ) );
		same( [ 'paid', 'paid', 'paid', 'free', 'ignored' ], $of( 'kind' ) );
		same( [ false, false, true, false, false ], $of( 'unclassed' ), 'a product the catalog does not know counts, and is flagged' );
		same( [ 'Microsoft 365 E3' ], array_column( $r['renewals'], 'name' ), 'the end of an ignored product is no news' );

		// The subscriptions could not be read: nobody knows what is a trial, nor what ends soon.
		sign_in();
		graph( [ '/directory/subscriptions' => $denied() ] + $tenant );
		$r = report( Overview::class );
		same( [ 'paid', 'unread' ], [ by( $r['licenses'], 'part' )['SPE_E3']['kind'], by( $r['licenses'], 'part' )['SPE_E3']['why'] ] );
		same( null, $r['renewals'], 'not read is not "nothing ends in the next 30 days"' );
		ok( (bool) array_filter( $r['_warnings'], static fn( $w ) => str_contains( $w, 'Tipo e datas das assinaturas' ) ), 'and the page says that it was not read' );

		// Half a list is not used either.
		sign_in();
		graph( [ '/directory/subscriptions' => [ 'value' => [ subscription( E3, 'SPE_E3', true ) ], '@odata.nextLink' => 'https://graph.microsoft.com/v1.0/directory/subscriptions?$skiptoken=x' ] ] + $tenant );
		$r = report( Overview::class );
		same( [ [ 'paid', 'unread' ], null ], [ [ by( $r['licenses'], 'part' )['SPE_E3']['kind'], by( $r['licenses'], 'part' )['SPE_E3']['why'] ], $r['renewals'] ] );

		sign_in();
		graph( [ 'subscribedSkus' => [ 'value' => $skus ], '/v1.0/users' => [ 'value' => [ person( 'ana', [ E5 ] ), person( 'bia', [ E3 ] ), person( 'caio', [ EMS ] ), person( 'duda', [ E5, E3 ] ) ] ] ] );
		$people = by( report( Identity::class )['rows'], 'upn' );
		$who    = static fn( string $key ) => array_map( static fn( $name ) => $people[ $name . '@contoso.example' ][ $key ], [ 'ana', 'bia', 'caio', 'duda' ] );
		same( [ false, true, false, true ], $who( 'seatLicense' ), 'a license of an ended subscription occupies no seat' );
		same( [ false, true, false, true ], $who( 'paidLicense' ) );
	} finally {
		Tenant_Repository::update_settings( TENANT, [ 'licensing' => [] ] ); // a failure here must not class the products of the next tests
	}
} );

/* ------------------------------------------------------------ states of a subscription */

test( 'a subscription that ended is a state of its own, not licenses in excess', function () {
	$locked = guid( 'cancelled' );
	graph( [
		'subscribedSkus' => [ 'value' => [
			sku( E3, 'SPE_E3', 8, 10 ),
			sku_in( 'suspended', 'Suspended', E5, 'SPE_E5', 14, 25 ),
			sku_in( 'lockedOut', 'LockedOut', EMS, 'EMS', 2, 30 ),
			sku_in( 'warning', 'Warning', EXO_P1, 'EXCHANGESTANDARD', 6, 5 ),
			sku_in( 'suspended', 'Suspended', STREAM, 'STREAM', 3, 1000000 ),
		] ],
		'/v1.0/users'    => [ 'value' => [ person( 'ana', [ E5 ], [ 'accountEnabled' => false ] ), person( 'bia', [ E3, EMS ], [ 'accountEnabled' => false ] ), person( 'caio', [ E5, E3 ], seen() ) ] ],
	] );
	$r    = report( Licensing::class );
	$s    = $r['summary'];
	$rows = by( $r['rows'], 'skuId' );
	same( [ 'active', 'ended', 'ended', 'active', 'ended' ], array_map( static fn( $id ) => $rows[ $id ]['state'], [ E3, E5, EMS, EXO_P1, STREAM ] ) );
	same( [ 0, null, false, 25, 0 ], [ $rows[ E5 ]['available'], $rows[ E5 ]['pctUsed'], $rows[ E5 ]['over'], $rows[ E5 ]['suspended'], $rows[ E5 ]['lockedOut'] ], 'no seat to count, to exceed or to use' );
	same( [ 0, 30 ], [ $rows[ EMS ]['available'], $rows[ EMS ]['lockedOut'] ], 'the units of a cancelled subscription are read' );
	same( [ -1, true, 120 ], [ $rows[ EXO_P1 ]['available'], $rows[ EXO_P1 ]['over'], $rows[ EXO_P1 ]['pctUsed'] ], 'the grace period still counts, and it can be exceeded' );
	same( [ 15, 14, 1, 1 ], [ $s['totalEnabled'], $s['totalConsumed'], $s['totalAvailable'], $s['overAssigned'] ], 'the totals are of the seats in force' );
	same( [ 3, 19 ], [ $s['endedSkus'], $s['endedAssigned'] ], 'what is still assigned to an ended subscription has its own number' );
	same( [ 4, 1 ], [ $s['skus'], $s['warningSkus'] ], 'the product is still listed' );
	same( [ [ 'bia@contoso.example' ], [ [ 'Microsoft 365 E3' ] ], 1, 1 ], [ array_column( $r['waste'], 'upn' ), array_column( $r['waste'], 'licenses' ), $s['wasteSeats'], $s['disabledLicensed'] ], 'a license of an ended subscription is no seat to recover' );
	same( [ 0, [] ], [ $s['overlapSeats'], $r['overlaps'] ], 'and an ended product covers nothing' );

	// One rule, written once, for the other reports that count seats (the overview).
	$state = static fn( array $sku ) => Sku_Catalog::ended( Sku_Catalog::describe( $sku ) );
	same( [ false, true, true, false ], array_map( $state, [ sku( E3, 'SPE_E3', 8, 10 ), sku_in( 'suspended', 'Suspended', E5, 'SPE_E5', 14, 25 ), sku( E5, 'SPE_E5', 14, 0, [ 'capabilityStatus' => 'Deleted' ] ), sku_in( 'warning', 'Warning', EXO_P1, 'EXCHANGESTANDARD', 6, 5 ) ] ) );
	same( false, $state( sku( E3, 'SPE_E3', 8, 10, [ 'prepaidUnits' => [ 'enabled' => 10, 'warning' => 0, 'suspended' => 5, 'lockedOut' => 0 ] ] ) ), 'one subscription of two ended: the product goes on with the other' );
	same( false, $state( sku( E3, 'SPE_E3', 2, 0 ) ), 'no unit and nothing ended: the licenses are in excess' );
} );

test( 'a trial does not become a purchase on the day its subscription is locked out', function () use ( $kinds ) {
	$trials = static fn( array ...$list ) => Sku_Catalog::trials( array_map( [ Sku_Catalog::class, 'subscription' ], $list ) );
	same( [ E5 => true ], $trials( subscription( E5, 'SPE_E5', true, 'LockedOut', -40 ) ) );
	same( [ E5 => true ], $trials( subscription( E5, 'SPE_E5', true, 'Deleted', -200 ), subscription( E5, 'SPE_E5', true, 'LockedOut', -40 ) ) );
	same( [], $trials( subscription( E5, 'SPE_E5', true, 'LockedOut', -40 ), subscription( E5, 'SPE_E5', false, 'Enabled', 300 ) ), 'the organization bought it afterwards' );
	same( [ E5 => true ], $trials( subscription( E5, 'SPE_E5', false, 'Deleted', -400 ), subscription( E5, 'SPE_E5', true, 'Enabled', 20 ) ), 'a purchase that is over says nothing about the trial of today' );
	same( [], $trials( subscription( E5, 'SPE_E5', false, 'LockedOut', -40 ) ) );

	graph( [
		'subscribedSkus'           => [ 'value' => [ sku( E3, 'SPE_E3', 8, 10 ), sku_in( 'lockedOut', 'LockedOut', E5, 'SPE_E5', 14, 25 ) ] ],
		'/directory/subscriptions' => [ 'value' => [ subscription( E3, 'SPE_E3', false ), subscription( E5, 'SPE_E5', true, 'LockedOut', -40 ) ] ],
	] );
	$r = report( Licensing::class );
	same( [ [ 'paid', 'catalog' ], [ 'trial', 'subscription' ] ], $kinds( $r, [ E3, E5 ] ) );
	same( [ 'ended', 1, 1, 1, 0 ], [ by( $r['rows'], 'skuId' )[ E5 ]['state'], $r['summary']['paidSkus'], $r['summary']['trialSkus'], $r['summary']['endedSkus'], $r['summary']['expiring'] ] );
} );

test( 'licenses of a product without any unit are in excess, and a share of no unit is not a number', function () {
	graph( [ 'subscribedSkus' => [ 'value' => [ sku( E3, 'SPE_E3', 8, 10 ), sku( E5, 'SPE_E5', 2, 0 ), sku( EMS, 'EMS', 0, 0 ) ] ] ] );
	$r    = report( Licensing::class );
	$s    = $r['summary'];
	$rows = by( $r['rows'], 'skuId' );
	same( [ 'active', -2, true, null ], [ $rows[ E5 ]['state'], $rows[ E5 ]['available'], $rows[ E5 ]['over'], $rows[ E5 ]['pctUsed'] ], 'never "0% in use" beside two licenses in excess' );
	same( [ 'active', 0, false, false, false, null ], [ $rows[ EMS ]['state'], $rows[ EMS ]['available'], $rows[ EMS ]['over'], $rows[ EMS ]['near'], $rows[ EMS ]['unused'], $rows[ EMS ]['pctUsed'] ] );
	same( [ 80, false ], [ $rows[ E3 ]['pctUsed'], $rows[ E3 ]['near'] ] );
	same( [ 3, 10, 10, 0, 1, 0, 0 ], [ $s['skus'], $s['totalEnabled'], $s['totalConsumed'], $s['totalAvailable'], $s['overAssigned'], $s['unused'], $s['endedSkus'] ] );
} );

test( 'the subscriptions about to end are counted once each, by their own status and date', function () {
	$capacity = 'e612d426-6bc3-4181-9658-91aa906b0ac0';
	graph( [
		'subscribedSkus'           => [ 'value' => [ sku( E3, 'SPE_E3', 3, 100 ), sku( E5, 'SPE_E5', 2, 25 ), sku( FLOW, 'FLOW_FREE', 9, 10000 ), sku( EMS, 'EMS', 0, 0, [ 'capabilityStatus' => 'Suspended', 'prepaidUnits' => [ 'enabled' => 0, 'warning' => 0, 'suspended' => 10, 'lockedOut' => 0 ] ] ), sku( $capacity, 'CDS_DB_CAPACITY', 0, 40, [ 'appliesTo' => 'Company' ] ) ] ],
		'/directory/subscriptions' => [ 'value' => [
			subscription( E3, 'SPE_E3', false, 'Enabled', 200 ),
			subscription( E3, 'SPE_E3', false, 'Enabled', 30 ),
			subscription( E3, 'SPE_E3', false, 'Enabled', 31 ),
			subscription( E3, 'SPE_E3', false, 'Warning', 55 ),
			subscription( E5, 'SPE_E5', true, 'Enabled', 4 ),
			subscription( E5, 'SPE_E5', true, 'Enabled', null ),
			subscription( FLOW, 'FLOW_FREE', false, 'Enabled', 2 ),
			subscription( EMS, 'EMS', false, 'Suspended', 12 ),
			subscription( EMS, 'EMS', false, 'LockedOut', 3 ),
			subscription( $capacity, 'CDS_DB_CAPACITY', false, 'Enabled', 9 ),
		] ],
	] );
	$r    = report( Licensing::class );
	$soon = array_values( array_filter( $r['subscriptions'], static fn( $s ) => $s['soon'] ) );
	same( [ [ 'SPE_E5', 4 ], [ 'CDS_DB_CAPACITY', 9 ], [ 'SPE_E3', 30 ], [ 'SPE_E3', 55 ] ], array_map( static fn( $s ) => [ $s['part'], $s['days'] ], $soon ), 'in the grace period, or active with at most thirty days left' );
	same( [ 4, 30, 1, 0, true ], [ $r['summary']['expiring'], $r['_meta']['soon_days'], $r['summary']['endedSkus'], $r['summary']['warningSkus'], $r['_meta']['subscriptions'] ], 'what already ended is counted as ended, not as about to end' );
	same( 10, count( $r['subscriptions'] ) );
} );

test( 'when the subscriptions cannot be read, the type of a product is not read: it does not become paid', function () use ( $denied, $kinds ) {
	$skus = [ sku( E3, 'SPE_E3', 3, 100 ), sku( E5, 'SPE_E5', 2, 25 ), sku( TEAMS_X, 'TEAMS_EXPLORATORY', 1, 100 ), sku( STREAM, 'STREAM', 7, 1000000 ) ];
	graph( [ 'subscribedSkus' => [ 'value' => $skus ], '/directory/subscriptions' => $denied(), '/v1.0/users' => [ 'value' => [ person( 'ana', [ E3 ], [ 'accountEnabled' => false ] ) ] ] ] );
	$r = report( Licensing::class );
	$s = $r['summary'];
	same( [ [ 'paid', 'unread' ], [ 'paid', 'unread' ], [ 'trial', 'name' ], [ 'free', 'name' ] ], $kinds( $r, [ E3, E5, TEAMS_X, STREAM ] ), 'what the name says is still known' );
	same( [ false, [], null ], [ $r['_meta']['subscriptions'], $r['subscriptions'], $s['expiring'] ], 'no date was read: that is not "none about to end"' );
	same( [ null, null, null, null, null ], [ $s['paidSkus'], $s['trialSkus'], $s['paidEnabled'], $s['paidConsumed'], $s['paidWasteSeats'] ], 'how much was bought is not known' );
	same( [ 3, 225, 6, 1, null ], [ $s['skus'], $s['totalEnabled'], $s['totalConsumed'], $s['wasteSeats'], $r['waste'][0]['paidSeats'] ], 'the seats are still counted' );
	same( [ 'Tipo e datas das assinaturas: Microsoft Graph HTTP 403 (Authorization_RequestDenied)' ], $r['_warnings'] );

	// The second page fails: the first one said that E5 is a trial and E3 a purchase. Half a list proves neither.
	$pages = 0;
	graph( [
		'subscribedSkus'           => [ 'value' => $skus ],
		'/directory/subscriptions' => static function () use ( &$pages, $denied ) {
			return 0 === $pages++ ? [ 'value' => [ subscription( E5, 'SPE_E5', true ) ], '@odata.nextLink' => 'https://graph.microsoft.com/v1.0/directory/subscriptions?$skiptoken=2' ] : $denied( 'Authorization_RequestDenied' );
		},
	] );
	$r = report( Licensing::class );
	same( [ [ 'paid', 'unread' ], [ 'paid', 'unread' ] ], $kinds( $r, [ E3, E5 ] ) );
	same( [ false, [], 2 ], [ $r['_meta']['subscriptions'], $r['subscriptions'], $pages ] );

	graph( [ 'subscribedSkus' => [ 'value' => $skus ], '/directory/subscriptions' => [ 'value' => [ subscription( E5, 'SPE_E5', true ) ] ] ] );
	$r = report( Licensing::class );
	same( [ [ 'paid', 'catalog' ], [ 'trial', 'subscription' ] ], $kinds( $r, [ E3, E5 ] ), 'read, the same products have their type' );
	same( [ true, 1, 2 ], [ $r['_meta']['subscriptions'], $r['summary']['paidSkus'], $r['summary']['trialSkus'] ] );
} );

/* ------------------------------------------------------------ what to review */

test( 'a disabled account that holds only Exchange Online may be a shared mailbox: it is listed to confirm, not as recoverable', function () {
	graph( [
		'subscribedSkus' => [ 'value' => [ sku( E3, 'SPE_E3', 3, 10 ), sku( EXO_P2, 'EXCHANGEENTERPRISE', 3, 10 ), sku( EXO_P1, 'EXCHANGESTANDARD', 1, 10 ), sku( EXO_ARCH, 'EXCHANGEARCHIVE_ADDON', 1, 10 ), sku( FLOW, 'FLOW_FREE', 2, 10000 ) ] ],
		'/v1.0/users'    => [ 'value' => [
			person( 'finance', [ EXO_P2, FLOW ], [ 'accountEnabled' => false ] ),             // a shared mailbox above 50 GB
			person( 'legal', [ EXO_P1, EXO_ARCH ], [ 'accountEnabled' => false ] ),            // one with an archive
			person( 'left', [ E3 ], [ 'accountEnabled' => false ] ),                           // somebody who left
			person( 'left-too', [ E3, EXO_P2 ], [ 'accountEnabled' => false ] ),               // more than a mailbox
			person( 'quiet', [ EXO_P2 ], seen( 400 ) ),                                        // enabled: a person, not a shared mailbox
			person( 'active', [ E3 ], seen() ),
		] ],
	] );
	$r    = report( Licensing::class );
	$s    = $r['summary'];
	$list = by( $r['waste'], 'upn' );
	same( [ 'finance@contoso.example', 'left-too@contoso.example', 'left@contoso.example', 'legal@contoso.example', 'quiet@contoso.example' ], ( static function ( array $upns ) { sort( $upns ); return $upns; } )( array_keys( $list ) ) );
	same( [ true, true, false, false, false ], array_map( static fn( $who ) => $list[ "$who@contoso.example" ]['shared'], [ 'finance', 'legal', 'left', 'left-too', 'quiet' ] ) );
	same( 'Possível caixa compartilhada · Desabilitado · Nunca logou', $list['finance@contoso.example']['reason'] );
	same( 'Desabilitado · Nunca logou', $list['left@contoso.example']['reason'] );
	same( [ 2, 3 ], [ $s['sharedAccounts'], $s['sharedSeats'] ] );
	same( [ 3, 4, 4 ], [ $s['wasteAccounts'], $s['wasteSeats'], $s['paidWasteSeats'] ], 'what the report calls recoverable leaves the possible shared mailboxes out' );
	same( [ 4, 5 ], [ $s['disabledLicensed'], $s['inactiveLicensed'] ], 'they are still disabled accounts with a license' );
	same( $s['wasteAccounts'], count( array_filter( $r['waste'], static fn( $row ) => ! $row['shared'] ) ), 'the number opens as many rows as it says' );
	same( $s['disabledLicensed'], count( array_filter( $r['waste'], static fn( $row ) => ! $row['enabled'] ) ) );
	same( [ [ EXO_P2 ], [ EXO_P1, EXO_ARCH ] ], [ $list['finance@contoso.example']['skuIds'], $list['legal@contoso.example']['skuIds'] ], 'each row says which products it holds, for the price' );
	$rows = by( $r['rows'], 'skuId' );
	same( [ 2, 2, 0, 0 ], array_map( static fn( $id ) => $rows[ $id ]['recoverable'], [ E3, EXO_P2, EXO_P1, EXO_ARCH ] ) );
	same( 4, $s['recoverableSeats'] );
} );

test( 'the seats to recover count each license once, whether an account or an overlap points at it', function () {
	graph( [
		'subscribedSkus' => [ 'value' => [ sku( E5, 'SPE_E5', 3, 10 ), sku( E3, 'SPE_E3', 3, 10 ), sku( EMS, 'EMS', 2, 10 ) ] ],
		'/v1.0/users'    => [ 'value' => [
			person( 'left', [ E5, E3, EMS ], [ 'accountEnabled' => false ] ), // three seats, two of them also redundant
			person( 'works', [ E5, E3 ], seen() ),                            // one redundant seat
			person( 'fine', [ E3 ], seen() ),
		] ],
	] );
	$r    = report( Licensing::class );
	$rows = by( $r['rows'], 'skuId' );
	same( [ 3, 3, 4 ], [ $r['summary']['wasteSeats'], $r['summary']['overlapSeats'], $r['summary']['recoverableSeats'] ], 'three of the account that left, and one overlap of who works' );
	same( [ 1, 2, 1 ], array_map( static fn( $id ) => $rows[ $id ]['recoverable'], [ E5, E3, EMS ] ) );
	same( [ [ E3, EMS ], [ E3 ] ], array_column( $r['overlaps'], 'redundantIds' ) );
} );

test( 'a product whose services are all inside a suite overlaps it, by what Microsoft lists for the tenant today', function () {
	$services = static fn( string ...$codes ): array => [ 'servicePlans' => array_map( static fn( $code ) => [
		'servicePlanId'      => 'EXCHANGE_S_FOUNDATION' === $code ? '113feb6c-3fe4-4440-bddc-54d774bf0318' : guid( 'plan ' . ltrim( $code, '-' ) ),
		'servicePlanName'    => ltrim( $code, '-' ),
		'provisioningStatus' => '-' === $code[0] ? 'Disabled' : 'Success',
		'appliesTo'          => 'User',
	], $codes ) ];
	$product  = static fn( string $part, string ...$codes ): array => sku( guid( $part ), $part, 1, 10, $services( ...$codes ) );
	$products = [
		$product( 'NEXT_SUITE', 'EXCHANGE_S_ENTERPRISE', 'SHAREPOINTENTERPRISE', 'TEAMS1', 'ATP_ENTERPRISE', 'AAD_PREMIUM', 'INTUNE_A', 'MCOEV', '-MCOMEETADV' ),
		$product( 'NEXT_SUITE_AGAIN', 'EXCHANGE_S_ENTERPRISE', 'SHAREPOINTENTERPRISE', 'TEAMS1', 'ATP_ENTERPRISE', 'AAD_PREMIUM', 'INTUNE_A', 'MCOEV', 'MCOMEETADV' ),
		$product( 'NEXT_IDENTITY', 'AAD_PREMIUM', 'INTUNE_A', 'RMS_S_PREMIUM' ),
		$product( 'NEXT_DEFENDER', 'ATP_ENTERPRISE' ),
		$product( 'NEXT_ENTRA', 'AAD_PREMIUM', 'EXCHANGE_S_FOUNDATION' ),
		$product( 'NEXT_CONFERENCE', 'MCOMEETADV' ),
		$product( 'Microsoft_Teams_Rooms_Next', 'TEAMS1', 'INTUNE_A', 'AAD_PREMIUM', 'MCOEV' ),
		$product( 'CPC_NEXT_1', 'CPC_1' ),
		$product( 'CPC_NEXT_2', 'CPC_1', 'CPC_2' ),
		$product( 'PROJECT_PLAN5_NEXT', 'PROJECT_CLIENT_SUBSCRIPTION' ),
		$product( 'PROJECT_PLAN3_NEXT', 'PROJECT_CLIENT_SUBSCRIPTION', 'PROJECT_P3' ),
		$product( 'NEXT_NOTHING', 'EXCHANGE_S_FOUNDATION' ),
		sku( guid( 'NEXT_UNTOLD' ), 'NEXT_UNTOLD', 1, 10 ),
	];
	$inside = [];
	foreach ( Sku_Catalog::suites( $products ) as $suite => $list ) {
		$part            = by( $products, 'skuId' );
		$inside[ $part[ $suite ]['skuPartNumber'] ] = array_map( static fn( $id ) => $part[ $id ]['skuPartNumber'], array_keys( $list ) );
	}
	same( [
		'NEXT_SUITE'       => [ 'NEXT_DEFENDER', 'NEXT_ENTRA' ], // a service the tenant has off is not given: no conference
		'NEXT_SUITE_AGAIN' => [ 'NEXT_DEFENDER', 'NEXT_ENTRA', 'NEXT_CONFERENCE' ],
		'NEXT_IDENTITY'    => [ 'NEXT_ENTRA' ],
	], $inside, 'neither a room, nor a virtual desktop, nor two products of one service, nor the same services twice' );

	graph( [
		'subscribedSkus' => [ 'value' => $products ],
		'/users?'        => [ 'value' => [
			person( 'ana', [ guid( 'NEXT_SUITE' ), guid( 'NEXT_DEFENDER' ) ], seen() ),
			person( 'bia', [ guid( 'NEXT_DEFENDER' ), guid( 'NEXT_ENTRA' ) ], seen() ),
			person( 'caio', [ guid( 'Microsoft_Teams_Rooms_Next' ), guid( 'NEXT_SUITE' ) ], seen() ),
		] ],
	] );
	$r = report( Licensing::class );
	same( [ [ 'Ana', [ guid( 'NEXT_DEFENDER' ) ] ] ], array_map( static fn( $o ) => [ $o['displayName'], $o['redundantIds'] ], $r['overlaps'] ) );
} );

test( 'a missing license and a refused read are told apart when the last sign-in cannot be read', function () use ( $denied ) {
	$users = static fn( $refusal ) => static fn( string $url ) => str_contains( $url, 'signInActivity' ) ? $refusal : [ 'value' => [ person( 'ana', [ E3 ], [ 'accountEnabled' => false ] ), person( 'bia' ) ] ];
	$skus  = [ 'value' => [ sku( E3, 'SPE_E3', 2, 10 ) ] ];

	graph( [ 'subscribedSkus' => $skus, '/v1.0/users' => $users( $denied( 'Authentication_RequestFromNonPremiumTenantOrB2CTenant' ) ) ] );
	$r = report( Licensing::class );
	same( [ false, 'license', [], 1, 0 ], [ $r['_meta']['premium'], $r['_meta']['activity'], $r['_warnings'], $r['summary']['wasteSeats'], $r['summary']['inactiveLicensed'] ], 'the tenant has no Entra ID P1/P2' );

	graph( [ 'subscribedSkus' => $skus, '/v1.0/users' => $users( $denied() ) ] );
	$r = report( Licensing::class );
	same( [ false, 'refused', 1 ], [ $r['_meta']['premium'], $r['_meta']['activity'], $r['summary']['wasteSeats'] ], 'Microsoft refused the read: nobody said that a license is missing' );
	same( [ 'Último login das contas: Microsoft Graph HTTP 403 (Authorization_RequestDenied)' ], $r['_warnings'] );

	graph( [ 'subscribedSkus' => $skus, '/v1.0/users' => $users( $denied( 'BadRequest', 400 ) ) ] );
	same( 'refused', report( Licensing::class )['_meta']['activity'] );

	graph( [ 'subscribedSkus' => $skus, '/v1.0/users' => [ 'value' => [ person( 'ana', [ E3 ], seen( 400 ) ) ] ] ] );
	$r = report( Licensing::class );
	same( [ true, 'ok', 1 ], [ $r['_meta']['premium'], $r['_meta']['activity'], $r['summary']['inactiveLicensed'] ] );
} );

/* ------------------------------------------------------------ prices and classes of the organization */

Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );
$tenant = static fn(): array => Tenant_Repository::get( TENANT );
$enter  = static function ( string $upn, array $roles = [] ): array {
	$account = guid( strtolower( $upn ) );
	Session::create( TENANT, $account, $upn, 'Pessoa', array_map( static fn( $id ) => [ 'id' => $id, 'name' => 'Role' ], $roles ) );
	Session::reset_cache();
	same( '', Delegated::accept( 'graph', token( [ 'oid' => $account ] ), TENANT, $account, APP_ID ), 'token' );
	return Session::current();
};
$api    = new Rest_Api();
$send   = static fn( $licensing ) => $api->tenant_settings( new WP_REST_Request( [ 'licensing' => $licensing ] ) );
$stored = static fn(): array => License_Pricing::of( $tenant() );
$audits = static fn(): array => array_map( static fn( $row ) => json_decode( (string) $row['details'], true ), $GLOBALS['wpdb']->get_results( "SELECT details FROM wp_j365_audit WHERE action = 'tenant_settings' ORDER BY id" ) );

test( 'only who manages the access of the tenant records prices, and the log says how many, never which', function () use ( $enter, $send, $stored, $audits ) {
	$body = [ 'currency' => 'USD', 'prices' => [ E3 => 36.5, strtoupper( E5 ) => 57 ], 'classes' => [ EMS => 'ignore' ] ];
	foreach ( [ [], [ GLOBAL_READER ], [ INTUNE_ADMIN ] ] as $roles ) {
		$enter( 'someone@contoso.example', $roles );
		$no = $send( $body );
		same( [ 'j365_forbidden', 403 ], [ $no->get_error_code(), $no->get_error_data()['status'] ] );
	}
	same( [ 'currency' => 'BRL', 'prices' => [], 'classes' => [] ], $stored() );
	same( [], $audits(), 'a refusal changes nothing and logs no change' );

	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$shown = $send( $body )->get_data()['settings']['licensing'];
	same( [ 'currency' => 'USD', 'prices' => [ E3 => 36.5, E5 => 57.0 ], 'classes' => [ EMS => 'ignore' ] ], $stored() );
	same( [ 'USD', License_Pricing::CURRENCIES, [ E3 => 36.5, E5 => 57.0 ], [ EMS => 'ignore' ] ], [ $shown['currency'], $shown['currencies'], (array) $shown['prices'], (array) $shown['classes'] ] );
	same( [ [ 'changed' => [ 'licensing' ], 'count' => 4 ] ], $audits(), 'the currency, two prices and one class' );
	$raw = (string) $GLOBALS['wpdb']->get_var( "SELECT details FROM wp_j365_audit WHERE action = 'tenant_settings' ORDER BY id DESC LIMIT 1" );
	ok( ! preg_match( '/36\.5|57|USD|ignore|' . E3 . '|' . EMS . '/i', $raw ), 'no price, no product and no class in the log: ' . $raw );

	// Only what is sent changes: a price recorded by another administrator stays.
	$send( [ 'prices' => [ E5 => null, EMS => 9.9999 ], 'classes' => [ EMS => '', E3 => 'paid' ] ] );
	same( [ 'currency' => 'USD', 'prices' => [ E3 => 36.5, EMS => 9.9999 ], 'classes' => [ E3 => 'paid' ] ], $stored() );
	same( 4, $audits()[1]['count'] );

	// What is already stored needs no write and leaves no line in the log.
	$again = $send( [ 'currency' => 'USD', 'prices' => [ E3 => 36.5 ], 'classes' => [ E3 => 'paid', E5 => '' ] ] );
	same( [ 200, [ E3 => 36.5, EMS => 9.9999 ] ], [ $again->status, (array) $again->get_data()['settings']['licensing']['prices'] ] );
	same( 2, count( $audits() ) );
} );

test( 'a price list is checked whole: one wrong entry and nothing is recorded', function () use ( $enter, $send, $stored, $audits ) {
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$before = $stored();
	$logged = count( $audits() );
	$many   = static fn( int $n, $value ) => array_combine( array_map( static fn( $i ) => guid( "product $i" ), range( 1, $n ) ), array_fill( 0, $n, $value ) );
	$wrong  = [
		'a text instead of a list'      => 'BRL',
		'a key that does not exist'     => [ 'currency' => 'BRL', 'discount' => 10 ],
		'a currency out of the list'    => [ 'currency' => 'BTC' ],
		'a currency in small letters'   => [ 'currency' => 'brl' ],
		'prices that are not a list'    => [ 'prices' => 12 ],
		'a product that is not a GUID'  => [ 'prices' => [ 'SPE_E3' => 10 ] ],
		'a GUID with something after'   => [ 'prices' => [ E3 . "\n" => 10 ] ],
		'a price typed as text'         => [ 'prices' => [ E3 => '10' ] ],
		'a negative price'              => [ 'prices' => [ E3 => -0.01 ] ],
		'a price above the limit'       => [ 'prices' => [ E3 => 1000000 ] ],
		'five decimal places'           => [ 'prices' => [ E3 => 1.00001 ] ],
		'a price that is not a number'  => [ 'prices' => [ E3 => [ 10 ] ] ],
		'true as a price'               => [ 'prices' => [ E3 => true ] ],
		'a class that does not exist'   => [ 'classes' => [ E3 => 'nonseat' ] ],
		'a class that is not a text'    => [ 'classes' => [ E3 => 1 ] ],
		'one good price and a bad one'  => [ 'prices' => [ E5 => 80, E3 => 'x' ] ],
		'more than 300 products'        => [ 'prices' => $many( 301, 1 ) ],
		'more than 300 classes'         => [ 'classes' => $many( 301, 'free' ) ],
	];
	foreach ( $wrong as $what => $body ) {
		$no = $send( $body );
		same( [ 'j365_bad_request', 400 ], [ $no instanceof WP_Error ? $no->get_error_code() : 'accepted', $no instanceof WP_Error ? $no->get_error_data()['status'] : 200 ], $what );
	}
	same( $before, $stored() );
	same( $logged, count( $audits() ) );

	// The limits themselves are accepted, and a price is kept exactly as typed.
	$send( [ 'prices' => [ E3 => 0, E5 => 999999.9999, EMS => 0.0001, STREAM => 19.99 ] ] );
	same( [ E3 => 0.0, EMS => 0.0001, E5 => 999999.9999, STREAM => 19.99 ], $stored()['prices'] );
	// 300 products are stored. The next one is refused even when it comes alone, and enters when another leaves.
	$send( [ 'prices' => $many( 296, 1.5 ) ] );
	same( 300, count( $stored()['prices'] ) );
	same( 'j365_bad_request', $send( [ 'prices' => [ guid( 'one more' ) => 1 ] ] )->get_error_code() );
	$send( [ 'prices' => [ guid( 'product 1' ) => null, guid( 'one more' ) => 1 ] ] );
	same( [ 300, 1.0, false ], [ count( $stored()['prices'] ), $stored()['prices'][ guid( 'one more' ) ], isset( $stored()['prices'][ guid( 'product 1' ) ] ) ] );
	// What is stored is read with the same rules: anything else is left out.
	Tenant_Repository::update_settings( TENANT, [ 'licensing' => [ 'currency' => 'XXX', 'prices' => [ E3 => 12, 'x' => 1, E5 => -1, EMS => '7' ], 'classes' => [ E3 => 'paid', E5 => 'huh' ] ] ] );
	same( [ 'currency' => 'BRL', 'prices' => [ E3 => 12.0 ], 'classes' => [ E3 => 'paid' ] ], $stored() );
} );

test( 'two administrators recording prices at once never undo each other', function () use ( $enter, $send, $stored, $audits ) {
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	Tenant_Repository::update_settings( TENANT, [ 'licensing' => [ 'currency' => 'BRL', 'prices' => [ E3 => 10.0 ], 'classes' => [] ] ] );
	$db     = $GLOBALS['wpdb'];
	$logged = count( $audits() );
	$db->before = static function ( string $sql ) use ( $db ): void {
		if ( str_starts_with( $sql, 'UPDATE wp_j365_tenants' ) ) {
			$db->before = null;
			Tenant_Repository::update_settings( TENANT, [ 'licensing' => [ 'currency' => 'BRL', 'prices' => [ E3 => 10.0, E5 => 50.0 ], 'classes' => [] ] ] ); // another request, in between
		}
	};
	$conflict = $send( [ 'prices' => [ EMS => 7 ] ] );
	same( [ 'j365_conflict', 409 ], [ $conflict->get_error_code(), $conflict->get_error_data()['status'] ] );
	same( [ E3 => 10.0, E5 => 50.0 ], $stored()['prices'], 'the price of the other administrator is there, and this one was not written over it' );
	same( $logged, count( $audits() ), 'a change that was not written is not in the log' );
	$send( [ 'prices' => [ EMS => 7 ] ] );
	same( [ E3 => 10.0, E5 => 50.0, EMS => 7.0 ], $stored()['prices'], 'asked again, it joins what was recorded meanwhile' );
} );

test( 'the prices reach only who can open the licensing report', function () use ( $enter, $api, $tenant ) {
	same( false, array_key_exists( 'licensing', Tenant_Repository::public_settings( $tenant() ) ), 'not sent unless asked' );
	same( true, array_key_exists( 'licensing', Tenant_Repository::public_settings( $tenant(), false, '', true ) ) );
	$list = Access::change( $tenant(), [ 'add' => [ [ 'oid' => guid( 'devices@contoso.example' ), 'upn' => 'devices@contoso.example', 'guest' => false ], [ 'oid' => guid( 'costs@contoso.example' ), 'upn' => 'costs@contoso.example', 'guest' => false ] ], 'profile' => [ 'areas' => [ 'devices' ] ], 'by' => 'admin@contoso.example' ] );
	Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $list['extra_users'], 'extra_access' => $list['extra_access'] ] );
	$entry = by( Access::listing( $tenant() ), 'hint' )['co•••@contoso.example'];
	$list  = Access::change( $tenant(), [ 'update' => [ $entry['id'] ], 'profile' => [ 'areas' => [ 'licensing' ] ], 'by' => 'admin@contoso.example' ] );
	Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $list['extra_users'], 'extra_access' => $list['extra_access'] ] );
	$sees = static function ( string $upn, array $roles = [] ) use ( $enter, $api ): bool {
		$enter( $upn, $roles );
		return array_key_exists( 'licensing', $api->me()->get_data()['tenant']['settings'] );
	};
	same( [ false, true, true ], [ $sees( 'devices@contoso.example' ), $sees( 'costs@contoso.example' ), $sees( 'admin@contoso.example', [ GLOBAL_ADMIN ] ) ] );
	$enter( 'admin@contoso.example', [ INTUNE_ADMIN ] );
	$kept = $api->tenant_settings( new WP_REST_Request( [ 'trust_microsoft_publisher' => true ] ) )->get_data()['settings'];
	same( true, array_key_exists( 'licensing', $kept ), 'saving another setting does not take the prices away from the screen' );
} );
