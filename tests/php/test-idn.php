<?php
/** Users, inactive accounts, MFA and the overview: what was not read is not a number, and each refusal has its own text. */
require __DIR__ . '/lib.php';
use J365TP\Graph_Exception;
use J365TP\Settings;
use J365TP\Reports\{Identity, Mfa, Overview};

const E3           = '05e9a617-0261-4cee-bb44-138d3ef5d965';
const STREAM       = '1f2f344a-700d-42c9-9427-5cea1d5d7ba6';
const GLOBAL_ADMIN = '62e90394-69f5-4237-9190-012177145e10';
const NO_LICENSE   = 'Authentication_RequestFromNonPremiumTenantOrB2CTenant';

function sku( string $id, string $part, int $consumed, int $enabled ): array {
	return [ 'skuId' => $id, 'skuPartNumber' => $part, 'consumedUnits' => $consumed, 'capabilityStatus' => 'Enabled', 'appliesTo' => 'User', 'prepaidUnits' => [ 'enabled' => $enabled, 'warning' => 0, 'suspended' => 0 ], 'servicePlans' => [] ];
}
function person( string $who, array $more = [] ): array {
	return $more + [ 'id' => guid( $who ), 'displayName' => ucfirst( $who ), 'userPrincipalName' => $who . '@contoso.example', 'accountEnabled' => true, 'userType' => 'Member', 'createdDateTime' => days_ago( 900 ), 'assignedLicenses' => [ [ 'skuId' => E3, 'disabledPlans' => [] ] ] ];
}
function refused( int $status, string $code ): array {
	return http( $status, [ 'error' => [ 'code' => $code, 'message' => 'Text of Microsoft that names admin@contoso.example.' ] ] );
}
/** A line of the registration report, as Microsoft sends it. */
function registration( string $who, string $type, bool $admin, bool $mfa, array $methods ): array {
	return [ 'id' => guid( $who ), 'userPrincipalName' => $who . '@contoso.example', 'userDisplayName' => ucfirst( $who ), 'userType' => $type, 'isAdmin' => $admin, 'isMfaRegistered' => $mfa, 'isMfaCapable' => $mfa, 'isSsprRegistered' => in_array( 'email', $methods, true ), 'methodsRegistered' => $methods ];
}
/** The failure a report ends with. */
function failure( string $class ): Graph_Exception {
	try {
		report( $class );
	} catch ( Graph_Exception $e ) {
		return $e;
	}
	throw new RuntimeException( 'the report did not fail' );
}
/** How many of the notices of a report contain a text. */
function notices( array $r, string $part ): int {
	return count( array_filter( $r['_warnings'], static fn( $w ) => str_contains( $w, $part ) ) );
}
$people = [ person( 'ana' ), person( 'bia' ), person( 'caio', [ 'userType' => 'Guest', 'assignedLicenses' => [] ] ) ];
/** /users that refuses the sign-in dates and answers without them. */
$without_dates = static fn( array $refusal ) => static fn( string $url ) => str_contains( $url, 'signInActivity' ) ? $refusal : [ 'value' => $people ];

test( 'mfa: one meaning for "only weak methods", in every number of the report', function () {
	graph( [ 'userRegistrationDetails' => [ 'value' => [
		registration( 'ana', 'member', true, false, [] ),
		registration( 'eva', 'member', false, false, [ 'email' ] ), // a password reset method is not MFA
		registration( 'bia', 'member', false, true, [ 'mobilePhone' ] ),
		registration( 'caio', 'member', true, true, [ 'fido2SecurityKey', 'mobilePhone' ] ),
		registration( 'dani', 'member', false, true, [ 'microsoftAuthenticatorPush', 'mobilePhone' ] ),
	] ] ] );
	$r    = report( Mfa::class );
	$rows = by( $r['rows'], 'upn' );
	same( [ 'none', 'none', 'weak', 'strong', 'standard' ], array_column( $r['rows'], 'strength' ) );
	same( [ false, false, true, false, false ], array_column( $r['rows'], 'weakOnly' ) );
	same( [ 'none' => 2, 'weak' => 1, 'standard' => 1, 'strong' => 1 ], $r['summary']['strength'] );
	same( [ 1, 1 ], [ $r['summary']['weakOnly'], $r['summary']['strength']['weak'] ], 'the indicator and the chart count the same accounts' );
	same( [ 2, 2 ], [ $r['summary']['mfaNotRegistered'], $r['summary']['strength']['none'] ] );
	same( [ 'Alto', 'Médio' ], [ $rows['eva@contoso.example']['risk'], $rows['bia@contoso.example']['risk'] ] );
} );

test( 'mfa: members and guests are counted apart', function () {
	$rows = [];
	foreach ( [ 'ana', 'bia', 'caio' ] as $who ) {
		$rows[] = registration( $who, 'member', 'ana' === $who, true, [ 'microsoftAuthenticatorPush' ] );
	}
	$rows[] = registration( 'guest1', 'guest', false, false, [] );
	$rows[] = registration( 'guest2', 'guest', true, false, [ 'email' ] );
	$rows[] = registration( 'later', 'unknownFutureValue', false, true, [ 'mobilePhone' ] );
	$rows[] = registration( 'newer', 'externalMember', false, false, [] ); // a type Microsoft may add
	graph( [ 'userRegistrationDetails' => [ 'value' => $rows ] ] );
	$s = report( Mfa::class )['summary'];
	same( [ 7, 4, 3 ], [ $s['total'], $s['mfaRegistered'], $s['mfaNotRegistered'] ], 'every account' );
	same( [ 'member', 'guest', 'other' ], array_keys( $s['byType'] ) );
	[ $members, $guests, $other ] = array_values( $s['byType'] );
	same( [ 3, 3, 0, 1, 0 ], [ $members['total'], $members['mfaRegistered'], $members['mfaNotRegistered'], $members['admins'], $members['adminsNoMfa'] ], 'members' );
	same( [ 2, 0, 2, 1, 1 ], [ $guests['total'], $guests['mfaRegistered'], $guests['mfaNotRegistered'], $guests['admins'], $guests['adminsNoMfa'] ], 'guests' );
	same( [ 2, 1, 1, 1 ], [ $other['total'], $other['mfaRegistered'], $other['mfaNotRegistered'], $other['weakOnly'] ], 'a type the portal does not know is in neither' );
	same( [ 'microsoftAuthenticatorPush' => 3 ], $members['byMethod'] );
	same( [ 'email' => 1 ], $guests['byMethod'] );
	same( [ 'none' => 0, 'weak' => 0, 'standard' => 3, 'strong' => 0 ], $members['strength'] );
	foreach ( [ 'total', 'mfaRegistered', 'mfaNotRegistered', 'mfaCapable', 'passwordless', 'phishingResistant', 'weakOnly', 'adminsNoMfa', 'admins', 'ssprRegistered' ] as $number ) {
		same( $s[ $number ], $members[ $number ] + $guests[ $number ] + $other[ $number ], $number . ' adds up' );
	}
} );

test( 'mfa: a tenant without the license and an account without the role are told different things', function () {
	graph( [ 'userRegistrationDetails' => refused( 403, NO_LICENSE ) ] );
	$license = failure( Mfa::class );
	same( [ 403, NO_LICENSE, 'license' ], [ $license->getCode(), $license->graph_code(), $license->report_issue()['kind'] ] );
	ok( str_contains( $license->getMessage(), 'Microsoft Entra ID P1 ou P2' ), 'the license is named' );
	ok( ! str_contains( $license->getMessage(), 'Reports Reader' ), 'a role is not a license' );

	graph( [ 'userRegistrationDetails' => refused( 403, 'Authorization_RequestDenied' ) ] );
	$role = failure( Mfa::class );
	same( [ 403, 'Authorization_RequestDenied', 'access' ], [ $role->getCode(), $role->graph_code(), $role->report_issue()['kind'] ] );
	foreach ( [ 'AuditLog.Read.All', 'Reports Reader', 'Security Reader', 'Security Administrator', 'Global Reader' ] as $needed ) {
		ok( str_contains( $role->getMessage(), $needed ), $needed . ' is named' );
	}
	ok( ! str_contains( $role->getMessage(), 'P1' ), 'a refusal is not a missing license' );
	foreach ( [ $license, $role ] as $e ) {
		ok( ! str_contains( $e->getMessage(), 'contoso' ) && ! str_contains( $e->getMessage(), 'HTTP' ), 'nothing Microsoft wrote is repeated' );
	}

	graph( [ 'userRegistrationDetails' => refused( 400, 'BadRequest' ) ] );
	$other = failure( Mfa::class );
	same( [ 400, 'request' ], [ $other->getCode(), $other->report_issue()['kind'] ] );
	ok( ! str_contains( $other->getMessage(), 'P1' ) && ! str_contains( $other->getMessage(), 'Reports Reader' ), 'another failure is blamed on neither' );
} );

test( 'identity: why there are no sign-in dates', function () use ( $people, $without_dates ) {
	$read = static function ( $users ) {
		graph( [ 'subscribedSkus' => [ 'value' => [ sku( E3, 'SPE_E3', 2, 10 ) ] ], '/v1.0/users' => $users ] );
		return report( Identity::class );
	};
	$r = $read( [ 'value' => $people ] );
	same( [ true, 'ok', [] ], [ $r['_meta']['premium'], $r['_meta']['signIn'], $r['_warnings'] ] );

	$r = $read( $without_dates( refused( 403, NO_LICENSE ) ) );
	same( [ false, 'license', null, 3 ], [ $r['_meta']['premium'], $r['_meta']['signIn'], $r['summary']['neverSignIn'], $r['summary']['total'] ] );
	same( [ 1, 1, 0 ], [ count( $r['_warnings'] ), notices( $r, 'Microsoft Entra ID P1 ou P2' ), notices( $r, 'Reports Reader' ) ], 'the license, and no role' );

	$r = $read( $without_dates( refused( 403, 'Authorization_RequestDenied' ) ) );
	same( [ false, 'access', null ], [ $r['_meta']['premium'], $r['_meta']['signIn'], $r['summary']['neverSignIn'] ] );
	same( [ 1, 1, 1, 0 ], [ count( $r['_warnings'] ), notices( $r, 'AuditLog.Read.All' ), notices( $r, 'Reports Reader' ), notices( $r, 'P1' ) ], 'the permission and the role, and no license' );

	$r = $read( $without_dates( refused( 400, 'BadRequest' ) ) );
	same( [ false, 'request' ], [ $r['_meta']['premium'], $r['_meta']['signIn'] ] );
	same( [ 1, 0, 0 ], [ count( $r['_warnings'] ), notices( $r, 'P1' ), notices( $r, 'Reports Reader' ) ], 'neither the license nor a role' );
	same( 0, notices( $r, 'contoso' ), 'nothing Microsoft wrote is repeated' );
} );

test( 'identity: without the products of the tenant, who holds a paid license is unknown', function () use ( $people ) {
	graph( [ 'subscribedSkus' => refused( 403, 'Authorization_RequestDenied' ), '/v1.0/users' => [ 'value' => $people ] ] );
	$r = report( Identity::class );
	$s = $r['summary'];
	same( [ null, null ], [ $s['paidLicensed'], $s['seatLicensed'] ], 'not read is not zero' );
	same( [ 3, 2, 1 ], [ $s['total'], $s['licensed'], $s['unlicensed'] ], 'the licenses of each account come with the account' );
	same( [ [ null, null ], [ null, null ], [ null, null ] ], array_map( static fn( $row ) => [ $row['paidLicense'], $row['seatLicense'] ], $r['rows'] ) );
	same( 1, notices( $r, 'Licenças: Microsoft Graph HTTP 403' ) );

	// Read, and nobody holds a paid license: this zero is a fact.
	graph( [ 'subscribedSkus' => [ 'value' => [ sku( STREAM, 'STREAM', 2, 1000000 ) ] ], '/v1.0/users' => [ 'value' => array_map( static fn( $u ) => [ 'assignedLicenses' => [ [ 'skuId' => STREAM, 'disabledPlans' => [] ] ] ] + $u, $people ) ] ] );
	$r = report( Identity::class );
	same( [ 0, 0, 3 ], [ $r['summary']['paidLicensed'], $r['summary']['seatLicensed'], $r['summary']['licensed'] ] );
	same( [ [ false, false ], [ false, false ], [ false, false ] ], array_map( static fn( $row ) => [ $row['paidLicense'], $row['seatLicense'] ], $r['rows'] ) );
} );

test( 'identity: a person with two products of the same name is counted once under it', function () {
	// Microsoft sells "Visio Plan 2" under two codes.
	$two  = [ 'c5928f49-12ba-48f7-ada3-0d743a3601d5' => 'VISIOCLIENT', '38b434d2-a15e-4cde-9a98-e737c75623e1' => 'VISIO_PLAN2_DEPT' ];
	$skus = array_map( static fn( $id, $part ) => sku( $id, $part, 2, 10 ), array_keys( $two ), $two );
	$held = static fn( array $ids ) => [ 'assignedLicenses' => array_map( static fn( $id ) => [ 'skuId' => $id, 'disabledPlans' => [] ], $ids ) ];
	$ids  = array_keys( $two );
	graph( [
		'/subscribedSkus' => [ 'value' => $skus ],
		'/users'          => [ 'value' => [ person( 'ana', $held( $ids ) ), person( 'bia', $held( [ $ids[0] ] ) ), person( 'caio', $held( [ $ids[1] ] ) ), person( 'dani', $held( [] ) ) ] ],
	] );
	$r    = report( Identity::class );
	$name = $r['rows'][0]['licenses'][0];
	same( [ [ $name ], [ $name ], [ $name ], [] ], array_column( $r['rows'], 'licenses' ) );
	same( [ $name => 3 ], $r['summary']['byLicense'], 'three people, as the list this number opens' );
	same( [ 'VISIOCLIENT', 'VISIO_PLAN2_DEPT' ], array_values( array_intersect( [ 'VISIOCLIENT', 'VISIO_PLAN2_DEPT' ], $r['rows'][0]['licenseCodes'] ) ), 'and the codes tell the two apart' );
	same( [ 3, 1 ], [ $r['summary']['licensed'], $r['summary']['unlicensed'] ] );
} );

test( 'identity: roles waiting for activation that were not read are not left out in silence', function () use ( $people ) {
	$read = static function ( $eligible ) use ( $people ) {
		graph( [
			'roleDefinitions'                  => [ 'value' => [ [ 'id' => GLOBAL_ADMIN, 'displayName' => 'Global Administrator' ] ] ],
			'roleAssignments'                  => [ 'value' => [ [ 'roleDefinitionId' => GLOBAL_ADMIN, 'principalId' => guid( 'ana' ), 'principal' => [ '@odata.type' => '#microsoft.graph.user' ] ] ] ],
			'roleEligibilityScheduleInstances' => $eligible,
			'/v1.0/users'                      => [ 'value' => $people ],
		] );
		return report( Identity::class );
	};
	$r = $read( refused( 403, 'UnknownError' ) );
	same( [ 1, 1, 1, 1 ], [ count( $r['_warnings'] ), notices( $r, 'RoleManagement.Read.All' ), notices( $r, 'Privileged Role Administrator' ), notices( $r, 'não aparece como administrador' ) ] );
	same( 1, notices( $r, 'módulo "' . Settings::MODULES['privileged']['label'] . '"' ), 'the module that asks for the permission has the name the settings give it' );
	same( 1, $r['summary']['admins'], 'the active roles were read' );

	$r = $read( refused( 404, 'NotFound' ) );
	same( [ 1, 1, 0 ], [ count( $r['_warnings'] ), notices( $r, 'não aparece como administrador' ), notices( $r, 'RoleManagement.Read.All' ) ] );

	// No Microsoft Entra ID P2: there is no PIM, and nothing is missing.
	same( [], $read( refused( 400, 'AadPremiumLicenseRequired' ) )['_warnings'] );
	same( [], $read( [ 'value' => [] ] )['_warnings'] );
} );

test( 'identity: roles that nobody could read are unknown, not zero administrators', function () use ( $people ) {
	$no = refused( 403, 'Authorization_RequestDenied' );
	graph( [ 'roleDefinitions' => $no, 'roleAssignments' => $no, 'directoryRoles' => $no, '/v1.0/users' => [ 'value' => $people ] ] );
	$r = report( Identity::class );
	same( null, $r['summary']['admins'] );
	same( [ 1, 0 ], [ notices( $r, 'Funções de diretório: Microsoft Graph HTTP 403 (Authorization_RequestDenied)' ), notices( $r, 'contoso' ) ] );
	same( 1, notices( $r, 'funções elegíveis no PIM não foram lidas' ) );

	// The older list of roles answers: the active roles are known, the ones waiting for activation are not.
	graph( [ 'roleDefinitions' => $no, 'roleAssignments' => $no, 'directoryRoles' => [ 'value' => [ [ 'id' => 'r', 'displayName' => 'Global Administrator', 'members' => [ [ 'id' => guid( 'bia' ) ] ] ] ] ], '/v1.0/users' => [ 'value' => $people ] ] );
	$r = report( Identity::class );
	same( [ 1, [ 'Global Administrator' ] ], [ $r['summary']['admins'], by( $r['rows'], 'upn' )['bia@contoso.example']['adminRoles'] ] );
	same( [ 1, 1 ], [ count( $r['_warnings'] ), notices( $r, 'funções elegíveis no PIM não foram lidas' ) ] );
} );

test( 'overview: an answer without the data says so', function () {
	graph( [
		'/organization'               => [ 'value' => [ [ 'id' => TENANT, 'displayName' => 'Contoso' ] ] ],
		'conditionalAccess/policies'  => [ 'unexpected' => true ],
		'managedDeviceOverview'       => [ 'enrolledDeviceCount' => 4 ],
		'/subscribedSkus'             => [ 'value' => [ sku( E3, 'SPE_E3', 3, 5 ) ] ],
		'/$count'                     => http( 200, '7' ),
	] );
	$r = report( Overview::class );
	same( [ 'unavailable', null, null ], [ $r['sources']['ca']['status'], $r['counts']['caTotal'], $r['counts']['caEnabled'] ] );
	same( [ 'Acesso Condicional: a Microsoft não devolveu os dados esperados.' ], $r['_warnings'] );
} );
