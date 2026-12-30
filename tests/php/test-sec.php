<?php
/** Attack and defense, Defender and service health in 3.0.1: a fact is whole or it is withheld, and the source says why. */
require __DIR__ . '/lib.php';
require __DIR__ . '/tenant.php';
use J365TP\Reports\{App_Security, Conditional_Access, Defender, Posture, Service_Health, Signals};

/** The fictional organization with some answers replaced: the first part found in a URL wins. */
function tenant_with( array $first = [], string $scenario = 'complete' ): void {
	graph( $first + Fictional_Tenant::routes( $scenario ) );
}
function denied( int $status = 403, string $code = 'Forbidden' ): array {
	return http( $status, [ 'error' => [ 'code' => $code, 'message' => 'no' ] ] );
}
/** What the fictional organization answers, for a test that replaces only some of the answers of a list. */
function fictional( string $url, array $args = [] ): array {
	static $tenant = null;
	$tenant      ??= new Fictional_Tenant();
	return $tenant->answer( rawurldecode( $url ), $args );
}
/** The requests sent to Microsoft Graph whose address, as a person reads it, has this part. */
function asked( string $part ): array {
	return array_values( array_filter( array_map( 'rawurldecode', $GLOBALS['calls'] ), static fn( $call ) => str_contains( $call, $part ) ) );
}
/** A list that always has one more page: the same rows, and each time another address for the next page. */
function endless( string $path, array $rows ): callable {
	$page = 0;
	return static function () use ( $path, $rows, &$page ): array {
		return [ 'value' => $rows, '@odata.nextLink' => 'https://graph.microsoft.com/v1.0' . $path . '?$skiptoken=' . ++$page ];
	};
}
/** A Conditional Access policy in force for all users and all applications, with what the test changes. */
function policy_for_all( array $users = [], array $grant = [ 'operator' => 'OR', 'builtInControls' => [ 'mfa' ] ], array $conditions = [] ): array {
	return [ 'id' => 'p' . md5( json_encode( [ $users, $grant, $conditions ] ) ), 'state' => 'enabled', 'conditions' => $conditions + [ 'users' => $users + [ 'includeUsers' => [ 'All' ] ], 'applications' => [ 'includeApplications' => [ 'All' ] ] ], 'grantControls' => $grant ];
}

/* ------------------------------------------------------------------ what a policy is reduced to */

test( 'signals: the operator of a grant and its extra controls reach the engine', function () {
	$grant = static fn( array $controls ) => Signals::policy( policy_for_all( [], $controls ), Signals::strengths( [] ) );
	$or    = $grant( [ 'operator' => 'OR', 'builtInControls' => [ 'compliantDevice', 'domainJoinedDevice', 'mfa' ], 'termsOfUse' => [ 't1' ], 'customAuthenticationFactors' => [ 'c1', 'c2' ] ] );
	same( [ 'OR', 3, [ 'compliantDevice', 'domainJoinedDevice', 'mfa' ], '' ], [ $or['operator'], $or['extras'], $or['controls'], $or['strength'] ] );
	same( [ 'AND', 0 ], [ $grant( [ 'operator' => 'and', 'builtInControls' => [ 'compliantDevice', 'mfa' ] ] )['operator'], $grant( [ 'operator' => 'AND', 'builtInControls' => [ 'mfa' ] ] )['extras'] ] );
	same( 'OR', $grant( [ 'builtInControls' => [ 'mfa' ] ] )['operator'], 'a grant that does not say is read as "one of them"' );
	// The four kinds of client, listed one by one, reach the engine as they are: it knows that four listed is all.
	$clients = [ 'browser', 'mobileAppsAndDesktopClients', 'exchangeActiveSync', 'other' ];
	same( $clients, Signals::policy( policy_for_all( [], [ 'builtInControls' => [ 'mfa' ] ], [ 'clientAppTypes' => $clients ] ), [] )['clients'] );
} );

test( 'signals: who and what a policy leaves out is sent as numbers', function () {
	$sync = 'd29b2b05-8046-44ba-8758-1e26182fcf32'; // Directory Synchronization Accounts
	$fact = Signals::policy( policy_for_all(
		[ 'excludeUsers' => [ 'U1', 'u2' ], 'excludeGroups' => [ 'g1' ], 'excludeRoles' => [ $sync, Signals::GLOBAL_ADMIN ], 'excludeGuestsOrExternalUsers' => [ 'guestOrExternalUserTypes' => 'b2bCollaborationGuest,serviceProvider' ] ],
		[ 'builtInControls' => [ 'mfa' ] ],
		[ 'applications' => [ 'includeApplications' => [ 'All' ], 'excludeApplications' => [ 'a1', 'a2', 'a3' ] ] ]
	), [] );
	// The role of the accounts of Microsoft Entra Connect is the exclusion Microsoft itself recommends: it does not count.
	same( [ 'users' => 2, 'groups' => 1, 'roles' => 1, 'guests' => [ 'b2bcollaborationguest', 'serviceprovider' ], 'apps' => 3, 'members' => null ], $fact['excluded'] );
	same( 0, Signals::policy( policy_for_all(), [] )['excluded']['members'], 'no group left out: nobody to count' );
	$all = Signals::policy( policy_for_all( [ 'excludeUsers' => [ 'GuestsOrExternalUsers' ] ] ), [] )['excluded'];
	same( [ 0, 6 ], [ $all['users'], count( $all['guests'] ) ], 'every kind of guest left out, and that is not an account' );

	// Who a policy names among the guests. For some tenants only, the guests of the others are asked for nothing.
	$guests = static fn( array $scope ) => Signals::policy( policy_for_all( [ 'includeUsers' => [], 'includeGuestsOrExternalUsers' => $scope ] ), [] )['guests'];
	same( [ 'b2bcollaborationguest', 'b2bcollaborationmember' ], $guests( [ 'guestOrExternalUserTypes' => 'b2bCollaborationGuest,b2bCollaborationMember', 'externalTenants' => [ 'membershipKind' => 'all' ] ] ) );
	same( [ 'internalguest' ], $guests( [ 'guestOrExternalUserTypes' => 'internalGuest,b2bCollaborationGuest', 'externalTenants' => [ 'membershipKind' => 'enumerated', 'members' => [ 't1' ] ] ] ) );
	same( [], $guests( [ 'guestOrExternalUserTypes' => 'none' ] ) );
} );

test( 'signals: a strength is MFA only when Microsoft says so', function () {
	$strengths = Signals::strengths( [
		[ 'id' => 'AAAA', 'requirementsSatisfied' => 'none', 'allowedCombinations' => [ 'password', 'sms' ] ],
		[ 'id' => 'bbbb', 'requirementsSatisfied' => 'mfa', 'allowedCombinations' => [ 'password,microsoftAuthenticatorPush', 'fido2' ] ],
		[ 'id' => 'cccc', 'allowedCombinations' => [ 'fido2', 'windowsHelloForBusiness', 'x509CertificateMultiFactor' ] ],
		[ 'id' => 'dddd', 'allowedCombinations' => [ 'password', 'fido2' ] ], // does not say what it satisfies
		[ 'id' => '00000000-0000-0000-0000-000000000004', 'requirementsSatisfied' => 'none' ], // a built-in one is never replaced
	] );
	same( [ 'none', 'mfa', 'phishing-resistant', null, 'phishing-resistant' ], [ $strengths['aaaa'], $strengths['bbbb'], $strengths['cccc'], $strengths['dddd'] ?? null, $strengths['00000000-0000-0000-0000-000000000004'] ] );

	$of = static fn( array $strength, array $known ) => Signals::policy( policy_for_all( [], [ 'operator' => 'OR', 'builtInControls' => [], 'authenticationStrength' => $strength ] ), $known )['strength'];
	same( 'none', $of( [ 'id' => 'AAAA' ], $strengths ), 'a strength one factor satisfies is not MFA' );
	same( 'unknown', $of( [ 'id' => 'zzzz' ], $strengths ), 'a strength nobody describes is not MFA either' );
	same( 'unknown', $of( [ 'id' => 'dddd', 'allowedCombinations' => [ 'password', 'fido2' ] ], $strengths ), 'a list of combinations alone does not say' );
	// The list of strengths could not be read: the policy itself usually repeats what its strength asks for.
	same( [ 'mfa', 'none', 'phishing-resistant' ], [
		$of( [ 'id' => 'zzzz', 'requirementsSatisfied' => 'mfa' ], Signals::strengths( [] ) ),
		$of( [ 'id' => 'zzzz', 'requirementsSatisfied' => 'none' ], Signals::strengths( [] ) ),
		$of( [ 'id' => '00000000-0000-0000-0000-000000000004' ], Signals::strengths( [] ) ),
	] );
	same( '', Signals::policy( policy_for_all(), $strengths )['strength'], 'no strength in the grant' );
} );

test( 'signals: a permission, a role and a license are three different needs', function () {
	$sources = Signals::sources( [ 'pim' => [ 'kind' => 'license', 'status' => 400, 'code' => 'AadPremiumLicenseRequired' ], 'laps' => [ 'kind' => 'access', 'status' => 403, 'code' => 'Forbidden' ] ], [ 'pim', 'laps', 'roles' ] );
	same( [ 'kind' => 'license', 'status' => 400, 'code' => 'AadPremiumLicenseRequired', 'permission' => 'RoleManagement.Read.All', 'requires' => 'Security Reader', 'license' => 'Microsoft Entra ID P2' ], $sources['pim'] );
	same( [ 'DeviceLocalCredential.ReadBasic.All', 'Security Reader', '' ], [ $sources['laps']['permission'], $sources['laps']['requires'], $sources['laps']['license'] ], 'no license is named where none is needed' );
	same( [ 'unread', '' ], [ $sources['roles']['kind'], $sources['roles']['requires'] ], 'a source nobody recorded was not read' );
	foreach ( Signals::NEEDS as $source => $needs ) {
		ok( 3 === count( $needs ) && '' !== $needs[0], "$source names its permission" );
	}
} );

test( 'signals: a read the page can do without is given up at its second failure, never while Microsoft asks to wait', function () {
	$paused = static fn( string $reason ) => [ '_retry_at' => time() + 2, '_retry_reason' => $reason ];
	$state  = $paused( 'network' );
	same( [ false, true ], [ Signals::gave_up( $state, 'extra' ), isset( $state['_retry_at'] ) ], 'the first failure is tried again' );
	$state = $paused( 'network' ) + $state;
	same( [ true, false, false ], [ Signals::gave_up( $state, 'extra' ), isset( $state['_retry_at'] ), isset( $state['tries']['extra'] ) ], 'the second one drops the pause' );
	foreach ( [ 'throttled', 'budget' ] as $reason ) {
		$state = $paused( $reason );
		Signals::gave_up( $state, 'extra' );
		same( [ false, $paused( $reason ) ], [ Signals::gave_up( $state, 'extra' ), $state ], "$reason: the read goes on later" );
	}
} );

/* ------------------------------------------------------------------ Conditional Access */

test( 'posture: a policy in force with a strength nobody can describe withholds Conditional Access', function () {
	$custom = policy_for_all( [], [ 'operator' => 'OR', 'builtInControls' => [], 'authenticationStrength' => [ 'id' => guid( 'custom strength' ) ] ] );
	tenant_with( [ 'authenticationStrengthPolicies' => denied(), 'conditionalAccess/policies' => [ 'value' => [ $custom ] ] ] );
	$r = report( Posture::class );
	ok( ! isset( $r['facts']['ca'] ) && ! isset( $r['facts']['legacyBlock'] ), 'nothing is said about the policies' );
	same( [ 'access', 403 ], [ $r['sources']['ca']['kind'], $r['sources']['ca']['status'] ], 'the refusal of the strengths is the reason shown' );
	ok( ! isset( $r['sources']['_strengths'] ), 'the internal source does not reach the page' );

	// The same refusal with policies that describe their own strength: they are judged.
	tenant_with( [ 'authenticationStrengthPolicies' => denied() ] );
	$r = report( Posture::class );
	same( [ 'ok', 8, 'mfa' ], [ $r['sources']['ca']['kind'], count( $r['facts']['ca'] ), $r['facts']['ca'][0]['strength'] ], 'MFA, as the policy says: not phishing-resistant, which only the list could show' );

	// With the same policy only in report-only mode, nothing depends on that strength.
	tenant_with( [ 'authenticationStrengthPolicies' => denied(), 'conditionalAccess/policies' => [ 'value' => [ [ 'state' => 'enabledForReportingButNotEnforced' ] + $custom ] ] ] );
	$r = report( Posture::class );
	same( [ 'ok', 'unknown' ], [ $r['sources']['ca']['kind'], $r['facts']['ca'][0]['strength'] ] );
} );

test( 'posture: without Security Defaults read nothing is said about Conditional Access', function () {
	tenant_with( [ 'identitySecurityDefaultsEnforcementPolicy' => denied() ] );
	$r = report( Posture::class );
	ok( ! isset( $r['facts']['securityDefaults'] ) && ! isset( $r['facts']['ca'] ) && ! isset( $r['facts']['legacyBlock'] ) );
	same( 'access', $r['sources']['ca']['kind'] );
} );

test( 'posture: legacy authentication is judged once, the way the Conditional Access report judges it', function () {
	tenant_with();
	$report = report( Conditional_Access::class )['summary']['legacy'];
	$fact   = report( Posture::class )['facts']['legacyBlock'];
	same( [ 'exceptions', 'exceptions' ], [ $report, $fact ], 'the two screens cannot disagree' );
	tenant_with( [ 'conditionalAccess/policies' => [ 'value' => [ policy_for_all() ] ] ] );
	same( 'no', report( Posture::class )['facts']['legacyBlock'] );
	$block = policy_for_all( [], [ 'operator' => 'OR', 'builtInControls' => [ 'block' ] ], [ 'clientAppTypes' => [ 'exchangeActiveSync', 'other' ] ] );
	tenant_with( [ 'conditionalAccess/policies' => [ 'value' => [ $block ] ] ] );
	same( 'yes', report( Posture::class )['facts']['legacyBlock'] );
} );

test( 'posture: the accounts a policy leaves out through groups are counted, each account once', function () {
	$members = static fn( array $ids, array $more = [] ) => [ 'value' => array_map( static fn( $id ) => [ 'id' => $id ], $ids ) ] + $more;
	$sent    = [];
	tenant_with( [
		'conditionalAccess/policies'              => [ 'value' => [
			policy_for_all( [ 'excludeGroups' => [ 'g-break-glass' ], 'excludeUsers' => [ 'U1', 'u2' ] ] ), // the group holds the same two accounts
			policy_for_all( [ 'excludeGroups' => [ 'g-break-glass', 'G-PILOT' ] ] ),                       // one account is in both groups
			policy_for_all( [ 'excludeGroups' => [ 'g-large' ] ] ),
			policy_for_all( [ 'excludeGroups' => [ 'g-gone' ] ] ),
			policy_for_all( [ 'excludeGroups' => [ 'g-refused' ], 'excludeUsers' => [ 'u1' ] ] ),
			policy_for_all(),
			[ 'state' => 'disabled' ] + policy_for_all( [ 'excludeGroups' => [ 'g-never-asked' ] ] ),
		] ],
		'/groups/g-break-glass/transitiveMembers' => $members( [ 'u1', 'U2' ] ),
		'/groups/g-pilot/transitiveMembers'       => $members( [ 'u2', 'u3', 'u4' ] ),
		'/groups/g-large/transitiveMembers'       => static function ( string $url, array $args ) use ( &$sent, $members ) {
			$sent = [ $url, $args['headers'] ?? [] ];
			return $members( [ 'a', 'b' ], [ '@odata.count' => 300 ] );
		},
		'/groups/g-gone/transitiveMembers'        => denied( 404, 'Request_ResourceNotFound' ),
		'/groups/g-refused/transitiveMembers'     => denied(),
	] );
	$r = report( Posture::class );
	// 0: the two of the group are the two named. 4: u1, u2, u3 and u4. 300: what Microsoft Graph counted.
	// 0: a group that no longer exists leaves nobody out. null: not read, so the engine does not answer for that policy.
	same( [ 0, 4, 300, 0, null, 0, null ], array_map( static fn( $p ) => $p['excluded']['members'], $r['facts']['ca'] ) );
	same( 'access', $r['sources']['directory']['kind'], 'the group that could not be read is a source that failed' );
	same( [ 'eventual', true, true ], [ $sent[1]['ConsistencyLevel'] ?? '', str_contains( $sent[0], '/microsoft.graph.user?$count=true&$select=id&$top=10' ), [] === asked( 'g-never-asked' ) ], 'accounts only, counted by Microsoft Graph, and only for policies in force' );
	ok( ! preg_match( '/g-break-glass|g-pilot|"u1"|"u3"/', json_encode( $r ) ), 'which groups and which accounts never reach the page' );

	// The fictional organization: two policies leave out the same group of four accounts.
	tenant_with();
	$r = report( Posture::class );
	same( [ 4, 0, 4 ], [ $r['facts']['ca'][0]['excluded']['members'], $r['facts']['ca'][1]['excluded']['members'], $r['facts']['ca'][2]['excluded']['members'] ] );
	same( 'ok', $r['sources']['directory']['kind'] );
} );

/* ------------------------------------------------------------------ administrators and applications */

test( 'posture: without the PIM license nobody is eligible, and without PIM read the number says so', function () {
	tenant_with( [ 'roleEligibilityScheduleInstances' => denied( 400, 'AadPremiumLicenseRequired' ) ] );
	$r = report( Posture::class );
	same( 'license', $r['sources']['pim']['kind'] );
	// two hold the role directly and four through a group; one of the two is also in the group
	same( [ 5, 0, false ], [ $r['facts']['roles']['globalAdmins'], $r['facts']['roles']['globalAdminsEligible'], isset( $r['facts']['roles']['privilegedEligible'] ) ] );

	tenant_with( [ 'roleEligibilityScheduleInstances' => denied() ] );
	$r = report( Posture::class );
	same( 'access', $r['sources']['pim']['kind'] );
	ok( 5 === $r['facts']['roles']['globalAdmins'] && ! isset( $r['facts']['roles']['globalAdminsEligible'] ) && ! isset( $r['facts']['roles']['privilegedEligible'] ), 'who is only eligible was not read: the engine is not told "nobody"' );
} );

test( 'posture: only an eligibility for a privileged role counts, and an account is one account', function () {
	$eligible = static fn( string $role, string $who, string $kind = 'user' ) => [ 'roleDefinitionId' => $role, 'principalId' => $who, 'principal' => [ '@odata.type' => '#microsoft.graph.' . $kind ] ];
	tenant_with( [ 'roleEligibilityScheduleInstances' => [ 'value' => [
		$eligible( 'fe930be7-5e62-47db-91af-98c3a49a38b1', 'u-helpdesk' ),               // User Administrator: privileged
		$eligible( '88d8e3e3-8f55-4a1e-953a-9b9898b8876b', 'u-reader' ),                 // Directory Readers: not privileged
		$eligible( Signals::GLOBAL_ADMIN, 'U-BREAK-GLASS' ), $eligible( Signals::GLOBAL_ADMIN, 'u-break-glass' ), // the same account twice
	] ] ] );
	$roles = report( Posture::class )['facts']['roles'];
	same( [ 3, 6, 1 ], [ $roles['privilegedEligible'], $roles['globalAdmins'], $roles['globalAdminsEligible'] ] );
} );

test( 'posture: when the members of a group of administrators cannot be read, no number is sent', function () {
	tenant_with( [ 'transitiveMembers/microsoft.graph.user?$count=true&$select=id,onPremisesSyncEnabled' => denied() ] );
	$r     = report( Posture::class );
	$roles = $r['facts']['roles'];
	ok( ! isset( $roles['globalAdmins'] ) && ! isset( $roles['globalAdminsEligible'] ) && ! isset( $roles['globalAdminsSynced'] ), 'a number that leaves somebody out is withheld' );
	same( [ 'access', 8, 2 ], [ $r['sources']['directory']['kind'], $roles['privilegedActive'], $roles['privilegedGroups'] ], 'what was read stands' );

	// A group that no longer exists gives the role to nobody: the number is whole.
	tenant_with( [ 'transitiveMembers/microsoft.graph.user?$count=true&$select=id,onPremisesSyncEnabled' => denied( 404, 'Request_ResourceNotFound' ) ] );
	$r = report( Posture::class );
	same( [ 3, 'ok' ], [ $r['facts']['roles']['globalAdmins'], $r['sources']['directory']['kind'] ] );

	// The origin of the direct administrators could not be read: how many there are is still known.
	tenant_with( [ '/users?$select=id,onPremisesSyncEnabled' => denied() ] );
	$r = report( Posture::class );
	ok( 6 === $r['facts']['roles']['globalAdmins'] && ! isset( $r['facts']['roles']['globalAdminsSynced'] ) );
	same( 'access', $r['sources']['directory']['kind'] );
} );

test( 'posture: the permissions that write to PIM are of level 0', function () {
	same( [ 'roleassignmentschedule.readwrite.directory', 'roleeligibilityschedule.readwrite.directory', 'rolemanagementpolicy.readwrite.directory' ], array_slice( Signals::TIER0, 3 ) );
	$names = [ 'pim-a' => 'RoleAssignmentSchedule.ReadWrite.Directory', 'pim-b' => 'RoleEligibilitySchedule.ReadWrite.Directory', 'pim-c' => 'RoleManagementPolicy.ReadWrite.Directory', 'reader' => 'RoleManagement.Read.Directory' ];
	tenant_with( [
		'00000003-0000-0000-c000-000000000000' => static function ( string $url, array $args ) use ( $names ) {
			if ( str_contains( $url, 'appRoleAssignedTo' ) ) {
				return [ 'value' => array_map( static fn( $id ) => [ 'appRoleId' => 'role-' . $id, 'principalId' => 'sp-' . $id, 'principalType' => 'ServicePrincipal' ], array_keys( $names ) ) ];
			}
			return [ 'id' => 'graph', 'appRoles' => array_map( static fn( $id, $value ) => [ 'id' => 'role-' . $id, 'value' => $value ], array_keys( $names ), $names ) ];
		},
		'/servicePrincipals/sp-' => static fn( string $url ) => [ 'id' => 'x', 'displayName' => 'Automation ' . substr( explode( '?', $url )[0], -5 ), 'appOwnerOrganizationId' => TENANT ],
	] );
	$apps = report( Posture::class )['facts']['apps'];
	same( [ 3, [ 'Automation pim-a', 'Automation pim-b', 'Automation pim-c' ] ], [ $apps['tier0'], $apps['tier0Names'] ], 'reading the roles is not writing them' );
} );

test( 'posture: beyond a hundred flagged applications each one is still identified, and what is left over is said', function () {
	$with = static function ( int $apps ): array {
		tenant_with( [
			'00000003-0000-0000-c000-000000000000' => static fn( string $url ) => str_contains( $url, 'appRoleAssignedTo' )
				? [ 'value' => array_map( static fn( $n ) => [ 'appRoleId' => 'role', 'principalId' => sprintf( 'sp-%04d', $n ), 'principalType' => 'ServicePrincipal' ], range( 1, $apps ) ) ]
				: [ 'id' => 'graph', 'appRoles' => [ [ 'id' => 'role', 'value' => 'RoleManagement.ReadWrite.Directory' ] ] ],
			'/servicePrincipals/sp-'               => static fn( string $url ) => [ 'id' => 'x', 'displayName' => 'Automation ' . substr( explode( '?', $url )[0], -4 ), 'appOwnerOrganizationId' => TENANT ],
			'/oauth2PermissionGrants'              => [ 'value' => [] ],
		] );
		$r = report( Posture::class );
		return [ $r['facts']['apps']['tier0'], count( $r['facts']['apps']['tier0Names'] ), $r['facts']['apps']['unidentified'], $r['sources']['apps']['kind'], count( asked( '/servicePrincipals/sp-' ) ) ];
	};
	same( [ 130, 5, 0, 'ok', 130 ], $with( 130 ), 'the 30 after the first hundred are not findings without a name, nor nothing' );
	same( [ 1000, 5, 7, 'partial', 1000 ], $with( 1007 ), 'past a thousand, the rest is counted as not identified and the source says it is partial' );
} );

test( 'posture: mail read through Exchange and files read through SharePoint count like those read through Graph', function () {
	$vendor = guid( 'a vendor' );
	$apis   = [ // API => [ its application permission, who holds it ]
		'00000003-0000-0000-c000-000000000000' => [ 'MailboxItem.ImportExport.All', 'sp-graph' ],
		'00000002-0000-0ff1-ce00-000000000000' => [ 'full_access_as_app', 'sp-exchange' ],
		'00000003-0000-0ff1-ce00-000000000000' => [ 'Sites.FullControl.All', 'sp-files' ],
	];
	$with = static function ( array $changed = [] ) use ( $apis, $vendor ): array {
		$routes = [];
		foreach ( $apis as $api => [ $permission, $app ] ) {
			$routes[ $api ] = static fn( string $url ) => str_contains( $url, 'appRoleAssignedTo' )
				? [ 'value' => [ [ 'appRoleId' => 'role', 'principalId' => $app, 'principalType' => 'ServicePrincipal' ] ] ]
				: [ 'id' => $api, 'appRoles' => [ [ 'id' => 'role', 'value' => $permission ], [ 'id' => 'other', 'value' => 'User.Read.All' ] ] ];
		}
		tenant_with( $changed + $routes + [
			'/servicePrincipals/sp-' => static fn( string $url ) => [ 'id' => 'x', 'displayName' => 'App ' . explode( '?', explode( '/sp-', $url )[1] )[0], 'appOwnerOrganizationId' => $vendor ],
			'/oauth2PermissionGrants' => [ 'value' => [] ],
		] );
		$r = report( Posture::class );
		return [ $r['facts']['apps'] ?? null, $r['sources']['apps']['kind'] ];
	};
	[ $apps, $kind ] = $with();
	sort( $apps['dataNames'] );
	same( [ 3, [ 'App exchange', 'App files', 'App graph' ], 0, 'ok' ], [ $apps['dataAccess'], $apps['dataNames'], $apps['tier0'], $kind ] );

	// A tenant without Exchange Online has no such service: nobody reads through it, and nothing failed.
	[ $apps, $kind ] = $with( [ '00000002-0000-0ff1-ce00-000000000000' => denied( 404, 'Request_ResourceNotFound' ) ] );
	same( [ 2, 'ok' ], [ $apps['dataAccess'], $kind ] );

	// Refused is another matter: who reads the files is not known, and no application is said to be fine.
	[ $apps, $kind ] = $with( [ '00000003-0000-0ff1-ce00-000000000000' => denied() ] );
	same( [ null, 'access' ], [ $apps, $kind ] );
} );

/* ------------------------------------------------------------------ registration, devices */

test( 'posture: guests are left out of the MFA coverage, and each read has the source its controls wait for', function () {
	tenant_with();
	report( Posture::class );
	same( [ 1, 1 ], [ count( asked( "usersRegisteredByFeature(includedUserTypes='member',includedUserRoles='all')" ) ), count( asked( "usersRegisteredByFeature(includedUserTypes='all',includedUserRoles='privilegedAdmin')" ) ) ] );

	tenant_with( [ "includedUserRoles='privilegedAdmin'" => denied(), 'adminConsentRequestPolicy' => denied(), '/organization' => denied() ] );
	$r = report( Posture::class );
	same( [ 'users' => 66, 'capable' => 54 ], $r['facts']['mfa'], 'what was read of the registration stands' );
	same( [ 'access', 'access', 'access' ], [ $r['sources']['mfa']['kind'], $r['sources']['authorization']['kind'], $r['sources']['sync']['kind'] ] );
	ok( isset( $r['facts']['authorization'] ) && ! isset( $r['facts']['adminConsentWorkflow'] ), 'the policy was read, the workflow was not' );
	ok( ! isset( $r['facts']['org'] ) && ! isset( $r['facts']['sync'] ), 'not knowing whether the tenant synchronizes is not "it does not"' );
} );

test( 'posture: the facts of Intune are whole, or say which part is missing', function () {
	// No Apple device at all: a fact with zeros, never an empty one that the engine would call "not collected".
	tenant_with( [ 'applePushNotificationCertificate' => denied( 404, 'ResourceNotFound' ), 'vppTokens' => [ 'value' => [] ], 'depOnboardingSettings' => [ 'value' => [] ] ] );
	$r = report( Posture::class );
	same( [ [ 'appleTokens' => 0, 'personalWindowsBlocked' => false, 'vppInvalid' => 0 ], 'ok' ], [ $r['facts']['intune'], $r['sources']['intune']['kind'] ] );

	// A token Apple no longer accepts, with months left on its date.
	$token = static fn( string $state ) => [ 'id' => 'v', 'organizationName' => 'Northwind', 'state' => $state, 'expirationDateTime' => days_ago( -200.5 ) ];
	tenant_with( [ 'vppTokens' => [ 'value' => [ $token( 'expired' ), $token( 'assignedToExternalMDM' ), $token( 'invalid' ), $token( 'valid' ), $token( 'unknown' ) ] ] ] );
	$intune = report( Posture::class )['facts']['intune'];
	same( [ 3, 200, 7 ], [ $intune['vppInvalid'], $intune['vppMinDays'], $intune['appleTokens'] ] );

	// A list of tokens that was refused: the dates that were read stand, and the fact says a part is missing.
	foreach ( [ 'vppTokens', 'depOnboardingSettings', 'applePushNotificationCertificate' ] as $list ) {
		tenant_with( [ $list => denied() ] );
		$r = report( Posture::class );
		same( [ true, 'access' ], [ $r['facts']['intune']['tokensUnread'] ?? false, $r['sources']['intune']['kind'] ], $list );
	}
	same( 12, $r['facts']['intune']['apnsDays'] ?? 12 );
	tenant_with();
	ok( ! isset( report( Posture::class )['facts']['intune']['tokensUnread'] ) );

	// Without the enrollment settings nothing of Intune was read.
	tenant_with( [ 'deviceEnrollmentConfigurations' => denied() ] );
	$r = report( Posture::class );
	ok( ! isset( $r['facts']['intune'] ) && 'access' === $r['sources']['intune']['kind'] );
} );

test( 'posture and health: Windows LAPS is counted by Microsoft Graph, among the computers it can cover', function () {
	$counted = static fn( string $url ) => str_contains( rawurldecode( $url ), '$count=true' ) ? [ '@odata.count' => 12345, 'value' => [ [ 'id' => 'a' ] ] ] : denied( 400, 'ShouldNotPage' );
	foreach ( [ Posture::class, Service_Health::class ] as $class ) {
		tenant_with( [ 'deviceLocalCredentials' => $counted ] );
		$r    = report( $class );
		$laps = Posture::class === $class ? $r['facts']['laps'] : $r['laps'];
		// More than the 9,990 a list read page by page used to stop at.
		same( [ 12345, 32, 'ok' ], [ $laps['devices'], $laps['windows'], $r['sources']['laps']['kind'] ], $class );
		same( 1, count( asked( 'deviceLocalCredentials' ) ), 'one request, whatever the size of the tenant' );
		// Joined to Microsoft Entra or to the domain: a personal computer that was only registered has no such password.
		same( 1, count( asked( "/devices/\$count?\$filter=operatingSystem eq 'Windows' and accountEnabled eq true and trustType in ('AzureAd','ServerAd')" ) ), $class );

		// Microsoft Graph refuses to count: the list is read page by page, as before.
		tenant_with( [ 'deviceLocalCredentials' => static fn( string $url ) => str_contains( rawurldecode( $url ), '$count=true' ) ? denied( 400, 'Request_UnsupportedQuery' ) : [ 'value' => [ [ 'id' => 'a' ], [ 'id' => 'b' ], [ 'id' => 'c' ] ] ] ] );
		$r    = report( $class );
		$laps = Posture::class === $class ? $r['facts']['laps'] : $r['laps'];
		same( [ 3, 'ok', 2 ], [ $laps['devices'], $r['sources']['laps']['kind'], count( asked( 'deviceLocalCredentials' ) ) ], $class );

		// Refused: no number.
		tenant_with( [ 'deviceLocalCredentials' => denied() ] );
		$r = report( $class );
		ok( 'access' === $r['sources']['laps']['kind'] && ! isset( $r['facts']['laps'] ) && ! isset( $r['laps'] ), $class );
	}
	// The denominator could not be read: no coverage is claimed.
	tenant_with( [ '/devices/$count' => denied() ] );
	$r = report( Posture::class );
	ok( ! isset( $r['facts']['laps'] ) && 'access' === $r['sources']['laps']['kind'] );
} );

/* ------------------------------------------------------------------ detection and response */

test( 'posture and defender: an incident waiting for action is open, and the two screens count the same', function () {
	$incident = static fn( string $id, string $status, string $severity = 'medium', ?string $owner = 'soc@northwind.example', float $age = 1 ) => [ 'id' => $id, 'displayName' => 'Incident ' . $id, 'status' => $status, 'severity' => $severity, 'assignedTo' => $owner, 'createdDateTime' => days_ago( $age ), 'lastUpdateDateTime' => days_ago( 0.5 ) ];
	// What Microsoft Graph answers to the list of the incidents waiting for action is the part nobody could check.
	$lists    = static fn( $awaiting ) => static function ( string $url ) use ( $incident, $awaiting ): array {
		$url = rawurldecode( $url );
		return match ( true ) {
			str_contains( $url, "status eq 'active'" )         => [ 'value' => [ $incident( '1', 'active', 'high', null, 12 ) ] ],
			str_contains( $url, "status eq 'inProgress'" )     => [ 'value' => [ $incident( '2', 'inProgress' ) ] ],
			str_contains( $url, "status eq 'awaitingAction'" ) => $awaiting,
			// The period: the active one again, the two states that wait for action, and one that is closed.
			default                                            => [ 'value' => [ $incident( '1', 'active', 'high', null, 12 ), $incident( '3', 'awaitingAction', 'high', null, 2 ), $incident( '4', 'unknownFutureValue', 'low', 'soc@northwind.example', 9 ), $incident( '5', 'resolved' ) ] ],
		};
	};
	$counted  = static function ( callable $routes ): array {
		tenant_with( [ '/security/incidents' => $routes ] );
		$posture = report( Posture::class );
		tenant_with( [ '/security/incidents' => $routes ] );
		$defender = report( Defender::class );
		$open     = array_column( $defender['incidents'], 'open', 'id' );
		ksort( $open );
		return [ $posture['facts']['defender'], array_intersect_key( $defender['incidentSummary'], array_flip( [ 'open', 'high', 'unassigned', 'stale', 'awaitingUnread' ] ) ), $open, $posture['sources']['defender']['kind'] . ' ' . $defender['sources']['defender']['kind'] ];
	};

	// Refused: the incidents of the period still bring the ones that wait, the source stays read, and the page is told.
	foreach ( [ denied( 400, 'BadRequest' ), denied( 500, 'generalException' ) ] as $refusal ) {
		[ $fact, $summary, $open, $sources ] = $counted( $lists( $refusal ) );
		same( [ 'incidentsOpen' => 4, 'incidentsHigh' => 2, 'incidentsUnassigned' => 2, 'incidentsStale' => 2, 'capped' => false ], $fact );
		same( [ 'open' => 4, 'high' => 2, 'unassigned' => 2, 'stale' => 2, 'awaitingUnread' => true ], $summary );
		same( [ [ 1 => true, 2 => true, 3 => true, 4 => true, 5 => false ], 'ok ok' ], [ $open, $sources ] );
	}

	// Answered: one that has waited for 45 days is open too, and the one of the period is counted once.
	// An answer that ignored the filter does not bring an old closed incident to the page.
	$answer = [ 'value' => [ $incident( '3', 'awaitingAction', 'high', null, 2 ), $incident( '6', 'awaitingAction', 'high', null, 45 ), $incident( '7', 'resolved', 'high', null, 60 ) ] ];
	[ $fact, $summary, $open, $sources ] = $counted( $lists( $answer ) );
	same( [ 'incidentsOpen' => 5, 'incidentsHigh' => 3, 'incidentsUnassigned' => 3, 'incidentsStale' => 3, 'capped' => false ], $fact );
	same( [ 'open' => 5, 'high' => 3, 'unassigned' => 3, 'stale' => 3, 'awaitingUnread' => false ], $summary );
	same( [ [ 1 => true, 2 => true, 3 => true, 4 => true, 5 => false, 6 => true ], 'ok ok' ], [ $open, $sources ] );

	// The fictional organization has none waiting: nothing changes, and nothing is said.
	tenant_with();
	$r = report( Defender::class );
	same( [ 6, false, 4 ], [ $r['incidentSummary']['open'], $r['incidentSummary']['awaitingUnread'], count( asked( '/security/incidents' ) ) ] );
} );

test( 'posture: simulations are asked for by date, and read whole when Microsoft refuses the filter', function () {
	tenant_with();
	$r = report( Posture::class );
	same( [ 'last90' => 1, 'capped' => false ], $r['facts']['simulations'] );
	same( 1, count( asked( 'attackSimulation/simulations?$filter=launchDateTime ge ' ) ) );

	tenant_with( [ 'attackSimulation/simulations' => static fn( string $url, array $args ) => str_contains( rawurldecode( $url ), '$filter' ) ? denied( 400, 'BadRequest' ) : fictional( $url, $args ) ] );
	$r = report( Posture::class );
	same( [ [ 'last90' => 1, 'capped' => false ], 'ok', 2 ], [ $r['facts']['simulations'], $r['sources']['simulations']['kind'], count( asked( 'attackSimulation/simulations' ) ) ] );

	// More simulations than the portal reads: the fact says so, and the engine does not conclude "none" from it.
	tenant_with( [ 'attackSimulation/simulations' => endless( '/security/attackSimulation/simulations', [ [ 'status' => 'draft', 'launchDateTime' => null ] ] ) ] );
	same( [ 'last90' => 0, 'capped' => true ], report( Posture::class )['facts']['simulations'] );
	same( 5, count( asked( 'attackSimulation/simulations' ) ), 'five pages, and no more' );

	tenant_with( [ 'attackSimulation/simulations' => denied() ] );
	$r = report( Posture::class );
	ok( ! isset( $r['facts']['simulations'] ) && 'access' === $r['sources']['simulations']['kind'] );
} );

test( 'defender: the latest simulations first, the chart with the days it says, and who repeats as an extra', function () {
	tenant_with();
	$r = report( Defender::class );
	same( 1, count( asked( 'attackSimulation/simulations?$orderby=launchDateTime desc' ) ) );
	same( [ false, false ], [ $r['simulationSummary']['capped'], $r['simulationSummary']['unordered'] ] );
	same( [ 30, 30, gmdate( 'Y-m-d' ) ], [ $r['alertSummary']['days'], count( $r['alertSummary']['byDay'] ), end( $r['alertSummary']['byDay'] )['date'] ] );
	same( 1, count( asked( 'alerts_v2?$top=100&$filter=createdDateTime ge ' . $r['alertSummary']['byDay'][0]['date'] . 'T00:00:00Z' ) ), 'the reading starts where the chart starts' );
	same( [ 'defender', 'alerts', 'simulations', 'offenders' ], array_keys( $r['sources'] ) );

	// Microsoft Graph refuses the order: the list is read as it comes, and the page is told.
	tenant_with( [ 'attackSimulation/simulations' => static fn( string $url, array $args ) => str_contains( rawurldecode( $url ), '$orderby' ) ? denied( 400, 'BadRequest' ) : fictional( $url, $args ) ] );
	$r = report( Defender::class );
	same( [ 3, true, 'ok' ], [ $r['simulationSummary']['total'], $r['simulationSummary']['unordered'], $r['sources']['simulations']['kind'] ] );

	tenant_with( [ 'attackSimulation/simulations' => endless( '/security/attackSimulation/simulations', [ [ 'displayName' => 's', 'status' => 'succeeded', 'launchDateTime' => days_ago( 3 ) ] ] ) ] );
	$r = report( Defender::class );
	same( [ true, false, 'ok' ], [ $r['simulationSummary']['capped'], $r['simulationSummary']['unordered'], $r['sources']['simulations']['kind'] ] );

	// Who repeats may be refused on its own: the simulations stay, and the source says what happened.
	tenant_with( [ 'getAttackSimulationRepeatOffenders' => denied() ] );
	$r = report( Defender::class );
	same( [ 3, [], 'ok', 'access' ], [ count( $r['simulations'] ), $r['offenders'], $r['sources']['simulations']['kind'], $r['sources']['offenders']['kind'] ] );
	tenant_with( [ 'attackSimulation/simulations' => denied() ] );
	ok( ! isset( report( Defender::class )['sources']['offenders'] ), 'never asked for: not a source that failed' );
} );

/* ------------------------------------------------------------------ sign-ins */

test( 'posture: seven dates of sign-ins, read from where the chart starts', function () {
	tenant_with();
	$r = report( Posture::class );
	$s = $r['signIns'];
	same( [ 7, 7, gmdate( 'Y-m-d' ), 10, 5, false ], [ $s['days'], count( $s['byDay'] ), end( $s['byDay'] )['date'], $s['threshold'], $s['checked'], $s['placesUnread'] ] );
	same( 1, count( asked( '/auditLogs/signIns?$top=1000&$filter=createdDateTime ge ' . $s['byDay'][0]['date'] . 'T00:00:00Z and status/errorCode eq 50126' ) ) );
	same( [ 'days' => 7, 'invalidPassword' => 95, 'lockouts' => 6, 'sprayIps' => 2, 'sprayTopUsers' => 38, 'capped' => false ], $r['facts']['signIns'], 'the engine gets the numbers and whether the sample was cut' );
	same( [ 0, 0, null ], [ $s['addresses'][0]['signedIn'], $s['addresses'][1]['signedIn'], $s['addresses'][2]['signedIn'] ], 'only the suspects are looked up' );
} );

test( 'posture: an address inside a trusted place of the tenant is not accused', function () {
	// 198.51.100.23 is inside the range; 198.51.100.77 is not. A list of countries has no such mark.
	$places = [ 'value' => [
		[ '@odata.type' => '#microsoft.graph.ipNamedLocation', 'isTrusted' => true, 'ipRanges' => [ [ 'cidrAddress' => '198.51.100.0/27' ], [ 'cidrAddress' => '2001:db8::/32' ] ] ],
		[ '@odata.type' => '#microsoft.graph.ipNamedLocation', 'isTrusted' => false, 'ipRanges' => [ [ 'cidrAddress' => '198.51.100.64/26' ] ] ],
		[ '@odata.type' => '#microsoft.graph.countryNamedLocation', 'countriesAndRegions' => [ 'RO' ] ],
	] ];
	tenant_with( [ 'namedLocations' => $places ] );
	$r = report( Posture::class );
	$s = $r['signIns'];
	same( [ [ '198.51.100.23', true, false, null ], [ '198.51.100.77', false, true, 0 ] ], array_map( static fn( $a ) => [ $a['address'], $a['trusted'], $a['spray'], $a['signedIn'] ], array_slice( $s['addresses'], 0, 2 ) ) );
	same( [ 1, 13 ], [ $r['facts']['signIns']['sprayIps'], $r['facts']['signIns']['sprayTopUsers'] ], 'the number and the largest are of the addresses that stay accused' );
	same( [ [], 1 ], [ asked( "ipAddress eq '198.51.100.23'" ), count( asked( "ipAddress eq '198.51.100.77' and status/errorCode eq 0" ) ) ], 'an office is not looked up' );

	// The places could not be read: the addresses stay accused, and the page says an office may be among them.
	tenant_with( [ 'namedLocations' => denied() ] );
	$r = report( Posture::class );
	same( [ true, 2, false ], [ $r['signIns']['placesUnread'], $r['signIns']['sprayIps'], isset( $r['sources']['_locations'] ) ] );
	same( 'ok', $r['sources']['signIns']['kind'], 'the sign-ins themselves were read' );
} );

test( 'posture: an address many accounts sign in through is an exit of the organization, one or two successes are not', function () {
	$success = static function ( string $url, array $args ) {
		$decoded = rawurldecode( $url );
		if ( ! str_contains( $decoded, 'errorCode eq 0' ) ) {
			return fictional( $url, $args );
		}
		$users = str_contains( $decoded, "'198.51.100.23'" ) ? range( 1, 12 ) : [ 1, 2, 2 ];
		return [ 'value' => array_map( static fn( $n ) => [ 'userId' => "account-$n", 'status' => [ 'errorCode' => 0 ] ], $users ) ];
	};
	tenant_with( [ '/auditLogs/signIns' => $success ] );
	$r = report( Posture::class );
	same( [ [ 12, false ], [ 2, true ] ], array_map( static fn( $a ) => [ $a['signedIn'], $a['spray'] ], array_slice( $r['signIns']['addresses'], 0, 2 ) ) );
	same( [ 1, 13 ], [ $r['facts']['signIns']['sprayIps'], $r['facts']['signIns']['sprayTopUsers'] ] );
	ok( ! str_contains( json_encode( $r ), 'account-' ), 'who signed in is counted, never kept' );

	// The successes could not be looked up: the address stays accused, and the page shows it was not checked.
	tenant_with( [ '/auditLogs/signIns' => static fn( string $url, array $args ) => str_contains( rawurldecode( $url ), 'errorCode eq 0' ) ? denied() : fictional( $url, $args ) ] );
	$r = report( Posture::class );
	same( [ [ null, true ], [ null, true ] ], array_map( static fn( $a ) => [ $a['signedIn'], $a['spray'] ], array_slice( $r['signIns']['addresses'], 0, 2 ) ) );
	same( [ 2, 'ok' ], [ $r['facts']['signIns']['sprayIps'], $r['sources']['signIns']['kind'] ] );

	// A lookup Microsoft Graph keeps failing is asked for twice and given up: the report is not held back by it.
	tenant_with( [ '/auditLogs/signIns' => static fn( string $url, array $args ) => str_contains( rawurldecode( $url ), 'errorCode eq 0' ) ? denied( 504, 'UnknownError' ) : fictional( $url, $args ) ] );
	$r = report( Posture::class );
	same( [ [ null, true ], [ null, true ] ], array_map( static fn( $a ) => [ $a['signedIn'], $a['spray'] ], array_slice( $r['signIns']['addresses'], 0, 2 ) ) );
	same( [ 4, 'ok' ], [ count( asked( 'status/errorCode eq 0' ) ), $r['sources']['signIns']['kind'] ], 'two addresses, two tries each' );
} );

test( 'posture: every accused address is on the page, and a sample that was cut says so', function () {
	// Twenty addresses, each against ten accounts: more than the fifteen rows of the table.
	$many = static function ( string $url ) {
		$events = [];
		if ( str_contains( rawurldecode( $url ), 'errorCode eq 50126' ) ) {
			for ( $address = 1; $address <= 20; $address++ ) {
				for ( $user = 1; $user <= 10; $user++ ) {
					$events[] = [ 'createdDateTime' => days_ago( 0.01 ), 'userId' => "u-$address-$user", 'ipAddress' => "203.0.113.$address", 'appDisplayName' => 'Portal', 'location' => [ 'countryOrRegion' => 'BR' ] ];
				}
			}
		}
		return [ 'value' => $events ];
	};
	tenant_with( [ '/auditLogs/signIns' => $many ] );
	$r = report( Posture::class );
	$s = $r['signIns'];
	same( [ 20, 20, 20 ], [ $s['sprayIps'], count( $s['addresses'] ), count( array_filter( $s['addresses'], static fn( $a ) => $a['spray'] ) ) ], 'the number above the table opens as many rows as it says' );
	same( 5, count( array_filter( $s['addresses'], static fn( $a ) => null !== $a['signedIn'] ) ), 'the five largest suspects are looked up, the others are shown as not checked' );
	same( 5, count( asked( 'status/errorCode eq 0' ) ) );

	// The attacker is the last of four hundred addresses, after the homes of people who mistyped a password.
	$late = static function ( string $url ) {
		$events = [];
		if ( str_contains( rawurldecode( $url ), 'errorCode eq 50126' ) ) {
			$event = static fn( string $user, string $address ) => [ 'createdDateTime' => days_ago( 0.01 ), 'userId' => $user, 'ipAddress' => $address, 'appDisplayName' => 'Portal', 'location' => [ 'countryOrRegion' => 'BR' ] ];
			foreach ( range( 1, 400 ) as $n ) {
				$events[] = $event( "home-$n", '2001:db8::' . dechex( $n ) );
			}
			foreach ( range( 1, 40 ) as $n ) {
				$events[] = $event( "victim-$n", '203.0.113.66' );
			}
		}
		return [ 'value' => $events ];
	};
	tenant_with( [ '/auditLogs/signIns' => $late ] );
	$r = report( Posture::class );
	same( [ 1, 40, false ], [ $r['facts']['signIns']['sprayIps'], $r['facts']['signIns']['sprayTopUsers'], $r['facts']['signIns']['capped'] ], 'every address of the reading is counted' );
	same( [ '203.0.113.66', true ], [ $r['signIns']['addresses'][0]['address'], $r['signIns']['addresses'][0]['spray'] ] );

	// A reading that never ends: five pages are read, and the fact carries that it was cut.
	$more = endless( '/auditLogs/signIns', [ [ 'createdDateTime' => days_ago( 0.01 ), 'userId' => 'one', 'ipAddress' => '203.0.113.9' ] ] );
	tenant_with( [ '/auditLogs/signIns' => static fn( string $url ) => str_contains( rawurldecode( $url ), 'errorCode eq 50053' ) ? [ 'value' => [] ] : $more() ] );
	$r = report( Posture::class );
	same( [ 'days' => 7, 'invalidPassword' => 5, 'lockouts' => 0, 'sprayIps' => 0, 'sprayTopUsers' => 0, 'capped' => true ], $r['facts']['signIns'] );
	same( true, $r['signIns']['capped'] );
} );

/* ------------------------------------------------------------------ service health */

test( 'health: a service that is back is healthy, one being looked at is not down', function () {
	$states = [ 'serviceRestored' => 'ok', 'falsePositive' => 'ok', 'postIncidentReviewPublished' => 'ok', 'serviceOperational' => 'ok', 'resolved' => 'ok', 'investigating' => 'warn', 'restoringService' => 'warn', 'extendedRecovery' => 'warn', 'aStateOfNextYear' => 'warn', 'serviceDegradation' => 'danger', 'serviceInterruption' => 'danger' ];
	tenant_with( [ 'healthOverviews' => [ 'value' => array_map( static fn( $status ) => [ 'service' => 'Service ' . $status, 'status' => $status ], array_keys( $states ) ) ] ] );
	$r = report( Service_Health::class );
	$found = array_column( $r['services'], 'state', 'status' );
	ksort( $found );
	ksort( $states );
	same( $states, $found, 'each state in one of three' );
	same( [ 'danger', 'danger', 'warn', 'warn', 'warn', 'warn', 'ok' ], array_slice( array_column( $r['services'], 'state' ), 0, 7 ), 'what is down first, then what is being looked at' );
	same( [ 11, 6, 2 ], [ $r['summary']['services'], $r['summary']['degraded'], $r['summary']['down'] ] );
	same( array_map( static fn( $s ) => 'ok' === $s['state'], $r['services'] ), array_column( $r['services'], 'healthy' ) );
} );

test( 'health: the services stay on the page when the open issues cannot be read', function () {
	tenant_with( [ 'serviceAnnouncement/issues' => denied() ] );
	$r = report( Service_Health::class );
	same( [ 11, [], 'ok', 'access' ], [ count( $r['services'] ), $r['issues'], $r['sources']['health']['kind'], $r['sources']['issues']['kind'] ] );
	same( 2, $r['summary']['degraded'], 'the state of the services is still told' );

	tenant_with( [ 'healthOverviews' => denied() ] );
	$r = report( Service_Health::class );
	same( [ 'access', false, [] ], [ $r['sources']['health']['kind'], isset( $r['sources']['issues'] ), asked( 'serviceAnnouncement/issues' ) ], 'issues are asked for only after the services were read' );
} );

test( 'health: a token Apple refuses comes first, and a list that could not be read is not "no token"', function () {
	$token = static fn( string $name, string $state, float $days ) => [ 'id' => $name, 'organizationName' => $name, 'state' => $state, 'expirationDateTime' => days_ago( -$days ) ];
	tenant_with( [ 'vppTokens' => [ 'value' => [ $token( 'Valid', 'valid', 300.5 ), $token( 'Moved', 'assignedToExternalMDM', 200.5 ), $token( 'Expired', 'expired', 100.5 ) ] ] ] );
	$r = report( Service_Health::class );
	same( [ [ 'Expired', true ], [ 'Moved', true ], [ 'mdm@northwind.example', false ] ], array_map( static fn( $t ) => [ $t['name'], $t['refused'] ], array_slice( $r['intune']['tokens'], 0, 3 ) ) );
	// the two refused and the certificate that expires in 12 days; the valid token of 300 days and the one of 140 are not
	same( [ 3, 5 ], [ $r['summary']['expiring'], count( $r['intune']['tokens'] ) ] );
	ok( ! isset( $r['intune']['tokensUnread'] ) );

	foreach ( [ 'vppTokens', 'depOnboardingSettings', 'applePushNotificationCertificate' ] as $list ) {
		tenant_with( [ $list => denied() ] );
		$r = report( Service_Health::class );
		same( [ true, 'access', 2 ], [ $r['intune']['tokensUnread'] ?? false, $r['sources']['intune']['kind'], count( $r['intune']['tokens'] ) ], $list );
	}
} );

test( 'health: not knowing whether the directory synchronizes is told apart from "it does not"', function () {
	tenant_with( [ '/organization' => denied() ] );
	$r = report( Service_Health::class );
	same( [ null, 'access' ], [ $r['sync']['hybrid'], $r['sources']['sync']['kind'] ] );
	tenant_with( [ '/organization' => [ 'value' => [ [ 'id' => TENANT, 'onPremisesSyncEnabled' => null ] ] ] ] );
	$r = report( Service_Health::class );
	same( [ false, false ], [ $r['sync']['hybrid'], isset( $r['sources']['sync'] ) ], 'a cloud-only tenant has no synchronization to read' );
	tenant_with();
	$r = report( Service_Health::class );
	same( [ true, 'ok', true ], [ $r['sync']['hybrid'], $r['sources']['sync']['kind'], $r['sync']['passwordHashSync'] ] );
} );

/* ------------------------------------------------------------------ what the person reads while waiting */

test( 'every progress message of the three reports has an English and a Spanish text', function () {
	$messages = [];
	foreach ( [ 'posture', 'defender', 'service-health' ] as $file ) {
		preg_match_all( "/'([^'\\n]*…)'/u", (string) file_get_contents( J365TP_DIR . "includes/reports/class-$file.php" ), $found );
		$messages = array_merge( $messages, $found[1] );
	}
	$messages = array_values( array_unique( $messages ) );
	ok( count( $messages ) >= 21, 'the messages are found in the code: ' . count( $messages ) );
	foreach ( [ 'en', 'es' ] as $lang ) {
		$texts = (array) json_decode( (string) file_get_contents( J365TP_DIR . "languages/$lang.json" ), true );
		same( [], array_values( array_filter( $messages, static fn( $m ) => '' === trim( (string) ( $texts[ $m ] ?? '' ) ) || $texts[ $m ] === $m ) ), "without a text in $lang" );
	}
	// And the messages are the ones a person sees: each step of a report answers one of them.
	tenant_with();
	$r     = new Posture( TENANT );
	sign_in();
	$first = $r->step( $r->initial_state( [] ), [], microtime( true ) - 1 );
	ok( in_array( $first['message'], $messages, true ) && 18 === $first['total'], 'the first step of attack and defense: ' . $first['message'] );
} );

test( 'applications: a permission that reads the mail of everybody is marked, whatever API it belongs to', function () {
	foreach ( [ 'Mail.ReadWrite', 'MailboxItem.ImportExport.All', 'MailboxItem.Read.All', 'full_access_as_app', 'IMAP.AccessAsApp', 'POP.AccessAsApp', 'IMAP.AccessAsUser.All', 'SMTP.SendAsApp', 'Sites.FullControl.All', 'Files.Read.All', 'RoleManagement.ReadWrite.Directory' ] as $permission ) {
		same( true, App_Security::risky( $permission ), $permission );
	}
	foreach ( [ 'User.Read', 'openid', 'Sites.Selected', 'MailboxFolder.Read', 'Reports.Read.All', 'Calendars.Read' ] as $permission ) {
		same( false, App_Security::risky( $permission ), $permission );
	}
} );
