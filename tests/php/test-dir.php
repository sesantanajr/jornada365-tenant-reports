<?php
/** Directory and policies: what was not read is told as not read, and a missing role is not a missing license. */
require __DIR__ . '/lib.php';
use J365TP\Reports\{App_Security, Auth_Policies, Conditional_Access, Guests, Privileged, Risk};

const GA         = '62e90394-69f5-4237-9190-012177145e10';
const NO_PREMIUM = [ 'error' => [ 'code' => 'Authentication_RequestFromNonPremiumTenantOrB2CTenant', 'message' => 'Neither tenant is B2C or tenant doesn\'t have premium license' ] ];
const NO_ROLE    = [ 'error' => [ 'code' => 'Authorization_RequestDenied', 'message' => 'Insufficient privileges to complete the operation.' ] ];
const NO_PIM     = [ 'error' => [ 'code' => 'AadPremiumLicenseRequired', 'message' => 'The tenant needs to have Microsoft Entra ID P2 or Microsoft Entra ID Governance license.' ] ];

/** One role assignment as the PIM schedules and the plain list both send it. */
function assignment( string $who, string $role = GA, string $type = 'user', array $more = [] ): array {
	return $more + [ 'id' => guid( $who . $role ), 'roleDefinitionId' => $role, 'principalId' => guid( $who ), 'assignmentType' => 'Assigned', 'principal' => [ '@odata.type' => '#microsoft.graph.' . $type, 'id' => guid( $who ), 'displayName' => ucfirst( $who ), 'userPrincipalName' => $who . '@contoso.example' ] ];
}
/** A tenant with two administrators and one person who can activate the role. Routes given first win. */
function admins( array $routes = [] ): void {
	graph( $routes + [
		'roleDefinitions'                  => [ 'value' => [ [ 'id' => GA, 'displayName' => 'Global Administrator', 'isBuiltIn' => true, 'templateId' => GA, 'isPrivileged' => true ] ] ],
		'roleAssignmentScheduleInstances'  => [ 'value' => [ assignment( 'ana' ), assignment( 'bia' ) ] ],
		'roleEligibilityScheduleInstances' => [ 'value' => [ assignment( 'caio' ) ] ],
		'userRegistrationDetails'          => static fn( $url ) => [ 'id' => basename( $url ), 'isMfaRegistered' => true ],
	] );
}
function warned( array $report, string $part ): bool {
	return (bool) array_filter( $report['_warnings'], static fn( $w ) => str_contains( $w, $part ) );
}

test( 'privileged: a registration report that was refused is not zero administrators without MFA', function () {
	admins( [ 'userRegistrationDetails' => http( 403, NO_PREMIUM ) ] );
	$r = report( Privileged::class );
	same( [ null, 3, 0 ], [ $r['summary']['adminsNoMfa'], $r['summary']['mfaTargets'], $r['summary']['mfaChecked'] ] );
	same( [ null, null, null ], array_column( $r['rows'], 'mfa' ) );
	ok( warned( $r, 'requer Entra ID P1 ou P2' ), 'the license is named when the license is the cause' );
	ok( ! warned( $r, 'Reports Reader' ) );

	admins( [ 'userRegistrationDetails' => http( 403, NO_ROLE ) ] );
	$r = report( Privileged::class );
	same( null, $r['summary']['adminsNoMfa'] );
	ok( warned( $r, 'Reports Reader, Security Reader, Security Administrator ou Global Reader' ), 'the roles are named when the role is the cause' );
	ok( ! warned( $r, 'Entra ID P1' ), 'and no license is blamed' );
} );

test( 'privileged: a partial reading of MFA shows what is known and never a zero', function () {
	// Microsoft keeps no registration record for a disabled account.
	$details = static fn( bool $ana ) => static fn( $url ) => str_contains( $url, guid( 'bia' ) ) ? http( 404, [ 'error' => [ 'code' => 'ResourceNotFound', 'message' => 'not found' ] ] ) : [ 'id' => basename( $url ), 'isMfaRegistered' => $ana || ! str_contains( $url, guid( 'ana' ) ) ];
	admins( [ 'userRegistrationDetails' => $details( true ) ] );
	$r = report( Privileged::class );
	same( [ null, 3, 2 ], [ $r['summary']['adminsNoMfa'], $r['summary']['mfaTargets'], $r['summary']['mfaChecked'] ], 'nobody known without MFA, one person unread' );
	ok( warned( $r, 'parte dos administradores' ) );

	admins( [ 'userRegistrationDetails' => $details( false ) ] );
	$r = report( Privileged::class );
	same( [ 1, 3, 2 ], [ $r['summary']['adminsNoMfa'], $r['summary']['mfaTargets'], $r['summary']['mfaChecked'] ], 'a known case is not hidden' );

	admins();
	$r = report( Privileged::class );
	same( [ 0, 3, 3, [] ], [ $r['summary']['adminsNoMfa'], $r['summary']['mfaTargets'], $r['summary']['mfaChecked'], $r['_warnings'] ], 'zero when everybody was read' );
} );

test( 'privileged: PIM refused for lack of a role is not told as a missing license', function () {
	$plain = [ 'roleAssignments' => [ 'value' => [ assignment( 'ana' ), assignment( 'bia' ) ] ] ];
	admins( $plain + [ 'ScheduleInstances' => http( 403, NO_ROLE ) ] );
	$r = report( Privileged::class );
	$s = $r['summary'];
	same( [ false, 'access', 'access' ], [ $s['pim'], $s['pimIssue'], $s['eligibleIssue'] ] );
	same( [ 2, null, null, null, null, null ], [ $s['active'], $s['eligible'], $s['standing'], $s['standingPrivileged'], $s['activated'], $s['globalAdminsEligible'] ], 'what PIM would say stays unread' );
	same( [ 'Ativa (duração não lida)' ], array_values( array_unique( array_column( $r['rows'], 'kind' ) ) ), 'an assignment read without PIM is not called permanent' );
	ok( warned( $r, 'Global Reader, Security Reader, Security Operator, Security Administrator ou Privileged Role Administrator' ), 'the roles that read PIM are named' );
	ok( ! warned( $r, 'PIM indisponível neste tenant' ), 'the tenant is not said to be without PIM' );

	// The code Microsoft gives, or only its words: either one is the license.
	$worded = [ 'error' => [ 'code' => 'BadRequest', 'message' => NO_PIM['error']['message'] ] ];
	foreach ( [ NO_PIM, $worded ] as $answer ) {
		admins( $plain + [ 'ScheduleInstances' => http( 400, $answer ) ] );
		$r = report( Privileged::class );
		$s = $r['summary'];
		same( [ false, 'license', 'license' ], [ $s['pim'], $s['pimIssue'], $s['eligibleIssue'] ] );
		same( [ 2, null, 2, 2 ], [ $s['active'], $s['eligible'], $s['standing'], $s['standingPrivileged'] ], 'without PIM every assignment is permanent' );
		same( [ 'Permanente' ], array_values( array_unique( array_column( $r['rows'], 'kind' ) ) ) );
		ok( warned( $r, 'requer Entra ID P2 ou Governance' ) );
	}

	admins( $plain + [ 'ScheduleInstances' => http( 400, [ 'error' => [ 'code' => 'BadRequest', 'message' => 'Unexpected segment.' ] ] ) ] );
	$r = report( Privileged::class );
	same( [ 'unavailable', null, [ 'Ativa (duração não lida)' ] ], [ $r['summary']['pimIssue'], $r['summary']['standing'], array_values( array_unique( array_column( $r['rows'], 'kind' ) ) ) ], 'an answer that names no cause blames none' );
	ok( warned( $r, 'não entregou as atribuições do PIM' ) && ! warned( $r, 'Entra ID P2' ) );
} );

test( 'privileged: eligible assignments that were not read are not zero', function () {
	admins( [ 'roleEligibilityScheduleInstances' => http( 403, NO_ROLE ) ] );
	$r = report( Privileged::class );
	$s = $r['summary'];
	same( [ true, '', 'access', null, null, 2 ], [ $s['pim'], $s['pimIssue'], $s['eligibleIssue'], $s['eligible'], $s['globalAdminsEligible'], $s['standing'] ] );
	ok( warned( $r, 'As atribuições elegíveis não foram lidas: o Microsoft Graph recusou o acesso ao PIM' ) );

	admins();
	$s = report( Privileged::class )['summary'];
	same( [ '', 1, 1, 2 ], [ $s['eligibleIssue'], $s['eligible'], $s['globalAdminsEligible'], $s['globalAdmins'] ] );
} );

test( 'privileged: who can activate Global Administrator is counted apart, and nobody twice', function () {
	$group = guid( 'admins' );
	admins( [
		'roleAssignmentScheduleInstances'  => [ 'value' => [ assignment( 'ana' ), assignment( 'admins', GA, 'group' ) ] ],
		'roleEligibilityScheduleInstances' => [ 'value' => [ assignment( 'ana' ), assignment( 'caio' ), assignment( 'dora' ) ] ],
		$group . '/members'                => [ 'value' => [ [ '@odata.type' => '#microsoft.graph.user', 'id' => guid( 'ana' ), 'displayName' => 'Ana', 'userPrincipalName' => 'ana@contoso.example' ], [ '@odata.type' => '#microsoft.graph.user', 'id' => guid( 'bia' ), 'displayName' => 'Bia', 'userPrincipalName' => 'bia@contoso.example' ] ] ],
	] );
	$s = report( Privileged::class )['summary'];
	same( [ 2, 2 ], [ $s['globalAdmins'], $s['globalAdminsEligible'] ], 'ana holds the role directly and by the group: once. She is not counted again as eligible' );
} );

test( 'privileged: Microsoft classifies the roles in v1.0, and the documented list answers where it does not', function () {
	$custom = guid( 'custom role' );
	$quiet  = guid( 'quiet role' );
	$intune = '3a2c62db-5318-420d-8d74-23affee5d9d5';
	$roles  = [ [ 'id' => $custom, 'displayName' => 'Helpdesk plus', 'isBuiltIn' => false, 'isPrivileged' => true ], [ 'id' => $quiet, 'displayName' => 'Readers', 'isBuiltIn' => false, 'isPrivileged' => false ], [ 'id' => $intune, 'displayName' => 'Intune Administrator', 'isBuiltIn' => true, 'templateId' => $intune, 'isPrivileged' => null ] ];
	$held   = [ 'value' => [ assignment( 'ana', $custom ), assignment( 'bia', $quiet ), assignment( 'caio', $intune ) ] ];
	admins( [ 'roleDefinitions' => [ 'value' => $roles ], 'roleAssignmentScheduleInstances' => $held ] );
	$r = report( Privileged::class );
	$flags = static fn( array $report ) => array_map( static fn( $role ) => by( $report['rows'], 'role' )[ $role ]['privileged'], [ 'Helpdesk plus', 'Readers', 'Intune Administrator' ] );
	same( [ true, false, true ], $flags( $r ) );
	same( [], array_values( array_filter( $GLOBALS['calls'], static fn( $c ) => str_contains( $c, '/beta/' ) ) ), 'no beta call' );
	ok( (bool) array_filter( $GLOBALS['calls'], static fn( $c ) => str_contains( $c, 'roleDefinitions' ) && str_contains( $c, 'isPrivileged' ) ), 'the property is asked for' );

	// A cloud that refuses the property: the report still comes, classified by the documented list.
	admins( [ 'roleDefinitions' => static fn( $url ) => str_contains( $url, 'isPrivileged' ) ? http( 400, [ 'error' => [ 'code' => 'BadRequest', 'message' => 'Could not find a property named isPrivileged' ] ] ) : [ 'value' => array_map( static fn( $d ) => array_diff_key( $d, [ 'isPrivileged' => 1 ] ), $roles ) ], 'roleAssignmentScheduleInstances' => $held ] );
	$r = report( Privileged::class );
	same( [ false, false, true ], $flags( $r ) );
} );

/** The refusal a report ends with. */
function refused( string $class ): ?J365TP\Graph_Exception {
	try {
		report( $class );
	} catch ( J365TP\Graph_Exception $e ) {
		return $e;
	}
	return null;
}

test( 'conditional access: a refusal names its cause, the license or the role', function () {
	graph( [ 'conditionalAccess/policies' => http( 403, NO_PREMIUM ) ] );
	$e = refused( Conditional_Access::class );
	same( [ 403, 'Authentication_RequestFromNonPremiumTenantOrB2CTenant' ], [ $e->getCode(), $e->graph_code() ], 'the status and the code are kept for the notice' );
	ok( str_contains( $e->getMessage(), 'requer Entra ID P1' ) && ! str_contains( $e->getMessage(), 'função' ), 'the license, and no role' );

	graph( [ 'conditionalAccess/policies' => http( 403, NO_ROLE ) ] );
	$e = refused( Conditional_Access::class );
	same( [ 403, 'Authorization_RequestDenied' ], [ $e->getCode(), $e->graph_code() ] );
	ok( str_contains( $e->getMessage(), 'Security Reader, Security Administrator, Global Reader ou Conditional Access Administrator' ), 'the roles that read the policies are named' );
	ok( ! str_contains( $e->getMessage(), 'Entra ID P1' ), 'and no license is blamed' );
} );

test( 'conditional access: what a policy is about reaches its row', function () {
	$sent   = [];
	$robot  = guid( 'robot' );
	$policy = static fn( string $name, array $conditions, array $grant ) => [
		'id' => guid( $name ), 'displayName' => $name, 'state' => 'enabled',
		'conditions'    => $conditions + [ 'users' => [ 'includeUsers' => [ 'All' ] ], 'applications' => [ 'includeApplications' => [ 'All' ] ], 'clientAppTypes' => [ 'all' ] ],
		'grantControls' => [ 'operator' => 'OR' ] + $grant,
	];
	graph( [
		'conditionalAccess/policies' => static function ( $url, $args ) use ( &$sent, $policy, $robot ) {
			$sent = (array) ( $args['headers'] ?? [] );
			return [ 'value' => [
				$policy( 'device code', [ 'authenticationFlows' => [ 'transferMethods' => 'deviceCodeFlow,authenticationTransfer' ] ], [ 'builtInControls' => [ 'block' ] ] ),
				$policy( 'workloads', [
					'users'              => [ 'includeUsers' => [ 'None' ] ],
					'clientApplications' => [ 'includeServicePrincipals' => [ 'ServicePrincipalsInMyTenant' ], 'excludeServicePrincipals' => [ $robot ], 'servicePrincipalFilter' => [ 'mode' => 'exclude', 'rule' => 'CustomSecurityAttribute.Engineering.Project -eq "X"' ] ],
					'servicePrincipalRiskLevels' => [ 'high' ],
				], [ 'builtInControls' => [ 'block' ] ] ),
				$policy( 'remediation', [ 'userRiskLevels' => [ 'high' ] ], [ 'builtInControls' => [ 'riskRemediation' ] ] ),
				$policy( 'newer', [], [ 'builtInControls' => [ 'unknownFutureValue', 'mfa' ], 'customAuthenticationFactors' => [ guid( 'provider' ) ] ] ),
			] ];
		},
		'getByIds' => [ 'value' => [ [ '@odata.type' => '#microsoft.graph.servicePrincipal', 'id' => $robot, 'displayName' => 'Robot' ] ] ],
	] );
	$r    = report( Conditional_Access::class );
	$rows = by( $r['rows'], 'name' );
	same( 'include-unknown-enum-members', $sent['Prefer'] ?? '', 'asked with the header that brings the newer controls by name' );
	same( [ [ 'deviceCodeFlow', 'authenticationTransfer' ], [] ], [ $rows['device code']['authFlows'], $rows['remediation']['authFlows'] ], 'a policy about the device code flow says so' );
	same(
		[ [ 'Todas as entidades de serviço do tenant' ], [ 'Robot' ], 'exclude: CustomSecurityAttribute.Engineering.Project -eq "X"', [ 'high' ] ],
		[ $rows['workloads']['includeWorkloads'], $rows['workloads']['excludeWorkloads'], $rows['workloads']['workloadFilter'], $rows['workloads']['servicePrincipalRisk'] ],
		'a policy for workload identities names its service principals'
	);
	same( [ 'Exigir remediação de risco' ], $rows['remediation']['grantControls'] );
	same( [ 'Controle não reconhecido', 'Exigir MFA', 'Controle personalizado' ], $rows['newer']['grantControls'], 'a control is never "unknown" without saying what is unknown' );
	same( [ false, false, true ], [ $rows['remediation']['requiresMfa'], $rows['device code']['requiresMfa'], $rows['newer']['requiresMfa'] ] );
	same( [ 1, 3 ], [ $r['summary']['requireMfa'], $r['summary']['noExclusions'] ], 'a policy that leaves a service principal out has an exclusion' );
} );

test( 'applications: a permission that decides who holds a role is of high impact', function () {
	$deciding = [ 'RoleManagement.ReadWrite.Directory', 'RoleAssignmentSchedule.ReadWrite.Directory', 'RoleEligibilitySchedule.ReadWrite.Directory', 'RoleManagementPolicy.ReadWrite.Directory', 'PrivilegedAccess.ReadWrite.AzureADGroup', 'UserAuthenticationMethod.ReadWrite.All', 'Domain.ReadWrite.All', 'Policy.ReadWrite.PermissionGrant', 'AppRoleAssignment.ReadWrite.All' ];
	same( $deciding, array_values( array_filter( $deciding, [ App_Security::class, 'risky' ] ) ) );
	$reading = [ 'RoleManagement.Read.Directory', 'RoleAssignmentSchedule.Read.Directory', 'RoleEligibilitySchedule.Read.Directory', 'RoleManagementPolicy.Read.Directory', 'PrivilegedAccess.Read.AzureADGroup', 'Policy.Read.All', 'Domain.Read.All', 'User.Read.All', 'Directory.Read.All' ];
	same( [], array_values( array_filter( $reading, [ App_Security::class, 'risky' ] ) ), 'reading is not deciding' );
} );

test( 'applications: a consent whose application left the directory gets no invented name, and disabled apps are counted', function () {
	$sp = static fn( string $name, bool $enabled ) => [ 'id' => guid( $name ), 'appId' => guid( 'app ' . $name ), 'displayName' => $name, 'accountEnabled' => $enabled, 'servicePrincipalType' => 'Application', 'appOwnerOrganizationId' => TENANT, 'passwordCredentials' => [], 'keyCredentials' => [] ];
	graph( [
		"(appId='"                => http( 404, [ 'error' => [ 'code' => 'Request_ResourceNotFound', 'message' => 'gone' ] ] ),
		'oauth2PermissionGrants'  => [ 'value' => [ [ 'clientId' => guid( 'left' ), 'consentType' => 'AllPrincipals', 'scope' => 'User.Read' ] ] ],
		'/v1.0/servicePrincipals' => [ 'value' => [ $sp( 'On', true ), $sp( 'Off', false ) ] ],
	] );
	$r = report( App_Security::class );
	same( [ '', '', guid( 'left' ) ], [ $r['consents'][0]['client'], $r['consents'][0]['from'], $r['consents'][0]['clientId'] ] );
	same( [ 2, 1 ], [ $r['summary']['enterpriseApps'], $r['summary']['disabledApps'] ] );
} );

test( 'guests: a last sign-in that was not read says why, and its numbers are not zero', function () {
	$guest  = static fn( string $who, float $age ) => [ 'id' => guid( $who ), 'displayName' => ucfirst( $who ), 'userPrincipalName' => $who . '_fabrikam.example#EXT#@contoso.onmicrosoft.com', 'mail' => $who . '@fabrikam.example', 'accountEnabled' => true, 'createdDateTime' => days_ago( $age ), 'externalUserState' => 'Accepted' ];
	$list   = [ 'value' => [ $guest( 'old', 500 ), $guest( 'new', 2 ) ] ];
	$tenant = static fn( ?array $refusal ) => [ '/v1.0/users' => static fn( $url ) => $refusal && str_contains( $url, 'signInActivity' ) ? $refusal : $list ];

	graph( $tenant( null ) );
	$r = report( Guests::class );
	same( [ true, '', 1, 2 ], [ $r['_meta']['premium'], $r['_meta']['signInIssue'], $r['summary']['stale'], $r['summary']['neverSignIn'] ] );
	same( [ 500, 2 ], array_column( $r['rows'], 'daysSinceCreated' ), 'the age of the account goes with each guest' );

	$refusals = [ 'license' => http( 403, NO_PREMIUM ), 'access' => http( 403, NO_ROLE ), 'unavailable' => http( 400, [ 'error' => [ 'code' => 'BadRequest', 'message' => 'Invalid property.' ] ] ) ];
	foreach ( $refusals as $why => $refusal ) {
		graph( $tenant( $refusal ) );
		$r = report( Guests::class );
		same( [ false, $why, null, null, 2 ], [ $r['_meta']['premium'], $r['_meta']['signInIssue'], $r['summary']['stale'], $r['summary']['neverSignIn'], $r['summary']['total'] ], $why );
		same( [ false, false ], array_column( $r['rows'], 'stale' ), 'nobody is called stale without the date' );
	}
} );

test( 'authentication policies: external methods have a name, exclusions are listed and the policies in force are counted', function () {
	$pilots = guid( 'pilots' );
	$spare  = guid( 'break glass' );
	$duo    = guid( 'duo' );
	$routes = [
		'identitySecurityDefaultsEnforcementPolicy' => [ 'isEnabled' => false ],
		'authenticationMethodsPolicy'               => [ 'policyVersion' => '1.5', 'authenticationMethodConfigurations' => [
			[ '@odata.type' => '#microsoft.graph.fido2AuthenticationMethodConfiguration', 'id' => 'Fido2', 'state' => 'enabled', 'includeTargets' => [ [ 'targetType' => 'group', 'id' => 'all_users' ] ], 'excludeTargets' => [ [ 'targetType' => 'group', 'id' => $spare ] ] ],
			[ '@odata.type' => '#microsoft.graph.externalAuthenticationMethodConfiguration', 'id' => $duo, 'displayName' => 'Duo', 'state' => 'enabled', 'includeTargets' => [ [ 'targetType' => 'group', 'id' => $pilots ] ], 'excludeTargets' => [] ],
		] ],
		'getByIds'                                  => [ 'value' => [ [ 'id' => $pilots, 'displayName' => 'Pilots' ], [ 'id' => $spare, 'displayName' => 'Break glass' ] ] ],
		'conditionalAccess/policies'                => [ 'value' => [ [ 'state' => 'enabled' ], [ 'state' => 'enabled' ], [ 'state' => 'disabled' ], [ 'state' => 'enabledForReportingButNotEnforced' ] ] ],
	];
	graph( $routes );
	$r = report( Auth_Policies::class );
	$m = by( $r['methods'], 'id' );
	same( [ false, '', [ 'Todos os usuários' ], [ 'Grupo: Break glass' ] ], [ $m['Fido2']['external'], $m['Fido2']['name'], $m['Fido2']['targets'], $m['Fido2']['excluded'] ], 'who is left out of a method is listed' );
	same( [ true, 'Duo', [ 'Grupo: Pilots' ], [] ], [ $m[ $duo ]['external'], $m[ $duo ]['name'], $m[ $duo ]['targets'], $m[ $duo ]['excluded'] ], 'an external method carries the name the organization gave it' );
	same( [ 2, '1.5' ], [ $r['caEnabled'], $r['policyVersion'] ], 'only the policies in force count' );

	graph( [ 'conditionalAccess/policies' => [ 'value' => [ [ 'state' => 'enabledForReportingButNotEnforced' ] ] ] ] + $routes );
	same( 0, report( Auth_Policies::class )['caEnabled'], 'a policy in report-only mode protects nobody' );

	graph( [ 'identitySecurityDefaultsEnforcementPolicy' => [ 'isEnabled' => true ] ] + $routes );
	same( null, report( Auth_Policies::class )['caEnabled'], 'not counted when security defaults are on' );

	graph( [ 'conditionalAccess/policies' => http( 403, NO_ROLE ) ] + $routes );
	$r = report( Auth_Policies::class );
	same( [ null, null ], [ $r['caEnabled'], $r['legacyAuth'] ], 'a refusal is not "no policy"' );
} );
