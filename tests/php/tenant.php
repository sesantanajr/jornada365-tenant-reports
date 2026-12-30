<?php
/**
 * Northwind Traders, a fictional organization inside a simulated Microsoft Graph. The tests of the
 * screens, the local WordPress and the pictures of the documentation read it. Nothing here is real.
 *
 * Scenarios: 'complete'; 'basic', without Entra ID P1/P2 and without Intune, where most optional
 * queries are refused; and 'empty', where every collection is empty.
 */
final class Fictional_Tenant {
	private const E3 = '05e9a617-0261-4cee-bb44-138d3ef5d965';
	private const E5 = '06ebc4ee-1bb5-47dd-8120-11324bc54e06';
	private const P1 = '4b9405b0-7788-4568-add1-99614e613b69'; // Exchange Online (Plan 1)
	private const FLOW = 'f30db892-07e9-47e9-837c-80727f46fd3d';
	private const STREAM = '1f2f344a-700d-42c9-9427-5cea1d5d7ba6';
	private const CAPACITY = 'e612d426-6bc3-4181-9658-91aa906b0ac0';
	private const ROLES = [
		'62e90394-69f5-4237-9190-012177145e10' => 'Global Administrator', 'e8611ab8-c189-46e8-94e1-60213ab1f814' => 'Privileged Role Administrator',
		'3a2c62db-5318-420d-8d74-23affee5d9d5' => 'Intune Administrator', '29232cdf-9323-42fd-ade2-1d097af3e4de' => 'Exchange Administrator',
		'fe930be7-5e62-47db-91af-98c3a49a38b1' => 'User Administrator', '5d6b6bb7-de71-4623-b4af-96380a352509' => 'Security Reader',
	];
	private const FIRST = [ 'Alice', 'Bruno', 'Carla', 'Daniel', 'Elena', 'Felix', 'Grace', 'Hugo', 'Irene', 'Jonas', 'Karina', 'Leo', 'Marta', 'Nuno', 'Olivia', 'Pedro', 'Quinn', 'Rosa', 'Samir', 'Tania', 'Ugo', 'Vera', 'Wanda', 'Yuri' ];
	private const LAST  = [ 'Abbott', 'Barros', 'Costa', 'Duarte', 'Ekberg', 'Fontes', 'Garcia', 'Holt', 'Ivanov', 'Jensen', 'Kapoor', 'Lima', 'Moreau', 'Novak', 'Okafor', 'Prado', 'Rossi', 'Silva', 'Tanaka', 'Urban', 'Weber', 'Zhou' ];
	private const TEAMS = [ 'Finance', 'Sales', 'Logistics', 'IT', 'Human Resources', 'Legal' ];

	private array $users;
	private array $groups;
	private array $devices;

	public function __construct( private string $scenario = 'complete', private string $mark = '', private string $tenant = TENANT, private string $domain = 'northwind.example', private int $members = 66 ) {
		$this->users   = 'empty' === $scenario ? [] : $this->people();
		$this->groups  = 'empty' === $scenario ? [] : $this->teams();
		$this->devices = 'empty' === $scenario ? [] : $this->computers();
	}

	/** A name that belongs to the organization. A test can mark it to tell it from the words of the portal. */
	private function own( string $name ): string { return $name . $this->mark; }
	private static function no( int $status, string $code, string $message = 'The fictional tenant refuses this query.' ): array { return http( $status, [ 'error' => [ 'code' => $code, 'message' => $message ] ] ); }
	private static function page( array $rows ): array { return [ 'value' => array_values( $rows ) ]; }

	/* ------------------------------------------------------------------ people, groups and devices */

	private function people(): array {
		$out = [];
		for ( $i = 0; $i < $this->members + 18; $i++ ) {
			$guest  = $i >= $this->members;
			$name   = self::FIRST[ $i % 24 ] . ' ' . self::LAST[ ( $i * 5 + intdiv( $i, 24 ) ) % 22 ];
			$alias  = strtolower( str_replace( ' ', '.', $name ) );
			$outside = [ 'fabrikam.example', 'adatum.example', 'tailspin.example' ][ $i % 3 ];
			$days   = 0 === $i % 11 ? null : ( 0 === $i % 7 ? 95 + 9 * $i : $i % 13 );
			$sync   = ! $guest && $i % 5 < 3;
			$out[]  = [
				'id' => guid( "user $i" ), 'displayName' => $this->own( $name ), 'userType' => $guest ? 'Guest' : 'Member',
				'userPrincipalName' => $guest ? str_replace( '@', '_', "$alias@$outside" ) . "#EXT#@{$this->domain}" : "$alias@{$this->domain}",
				'mail' => $guest ? ( $i % 6 ? "$alias@$outside" : null ) : "$alias@{$this->domain}",
				'accountEnabled' => 0 !== $i % 8, 'createdDateTime' => days_ago( 3 + $i * 17 ), 'usageLocation' => $guest ? null : [ 'BR', 'PT', 'US' ][ $i % 3 ],
				'onPremisesSyncEnabled' => $sync ?: null, 'onPremisesLastSyncDateTime' => $sync ? days_ago( 0.02 ) : null,
				'assignedLicenses' => $this->licenses( $i, $guest ), 'licenseAssignmentStates' => $this->origins( $i, $guest ),
				'jobTitle' => $guest ? null : $this->own( [ 'Analyst', 'Manager', 'Specialist' ][ $i % 3 ] ), 'department' => $guest || 0 === $i % 10 ? null : $this->own( self::TEAMS[ $i % 6 ] ),
				'companyName' => $guest ? null : $this->own( 'Northwind Traders' ),
				'externalUserState' => $guest ? ( $i % 4 ? 'Accepted' : 'PendingAcceptance' ) : null, 'externalUserStateChangeDateTime' => $guest ? days_ago( $i ) : null,
				'lastPasswordChangeDateTime' => $guest ? null : days_ago( 5 + $i * 11 ),
				'signInActivity' => [ 'lastSignInDateTime' => null === $days ? null : days_ago( $days + 2 ), 'lastNonInteractiveSignInDateTime' => null === $days ? null : days_ago( $days ), 'lastSuccessfulSignInDateTime' => null === $days ? null : days_ago( $days ) ],
			];
		}
		return $out;
	}
	private function licenses( int $i, bool $guest ): array {
		$list = $guest || 0 === $i % 9 ? [] : [ $i % 6 ? self::E3 : self::E5 ];
		if ( ! $guest && 0 === $i % 14 ) { $list[] = self::P1; } // paid twice: the plan is already in the E3/E5
		if ( ! $guest && 0 === $i % 4 ) { $list[] = self::FLOW; }
		return array_map( static fn( $id ) => [ 'skuId' => $id, 'disabledPlans' => self::E3 === $id && 0 === $i % 17 ? [ guid( 'EXCHANGE_S_ENTERPRISE' ) ] : [] ], $list );
	}
	private function origins( int $i, bool $guest ): array {
		$out = [];
		foreach ( $this->licenses( $i, $guest ) as $l ) {
			foreach ( 0 === $i % 10 ? [ null, guid( 'group 4' ) ] : [ $i % 3 ? guid( 'group 4' ) : null ] as $from ) {
				$out[] = [ 'skuId' => $l['skuId'], 'assignedByGroup' => $from, 'state' => 'Active', 'error' => 'None', 'lastUpdatedDateTime' => days_ago( 20 ) ];
			}
		}
		return $out;
	}
	private function teams(): array {
		$names = [ 'All Employees', 'Emergency Access', 'Directory Administrators', 'VPN Users', 'Licenses E3', 'Pilot Ring', 'Kiosk Devices', 'Warehouse Tablets', 'Finance', 'Sales', 'Logistics', 'IT', 'Legal', 'Newsletter', 'Suppliers', 'Project Aurora', 'Project Boreal', 'Print Operators', 'Travel', 'Meeting Rooms', 'Archive 2021', 'Interns', 'Night Shift', 'Security Reviewers', 'Marketing', 'Support Tier 1', 'Support Tier 2', 'Executives' ];
		$out   = [];
		foreach ( $names as $i => $name ) {
			$unified = $i >= 8 && $i <= 16 && 13 !== $i;
			$dynamic = in_array( $i, [ 0, 6, 9 ], true );
			$synced  = in_array( $i, [ 3, 17, 20 ], true );
			$out[]   = [
				'id' => guid( "group $i" ), 'displayName' => $this->own( $name ), 'description' => $i % 3 ? $this->own( "About $name" ) : null,
				'mail' => $unified || 13 === $i ? strtolower( str_replace( ' ', '.', $name ) ) . '@' . $this->domain : null, 'mailEnabled' => $unified || 13 === $i || 17 === $i, 'securityEnabled' => ! $unified && 13 !== $i,
				'groupTypes' => array_merge( $unified ? [ 'Unified' ] : [], $dynamic ? [ 'DynamicMembership' ] : [] ),
				'membershipRule' => $dynamic ? '(user.accountEnabled -eq true)' : null, 'membershipRuleProcessingState' => $dynamic ? ( 6 === $i ? 'Paused' : 'On' ) : null,
				'onPremisesSyncEnabled' => $synced ?: null, 'onPremisesDomainName' => $synced ? 'corp.northwind.example' : null, 'onPremisesLastSyncDateTime' => $synced ? days_ago( 0.1 ) : null,
				'createdDateTime' => days_ago( 40 * ( $i + 1 ) ), 'visibility' => $unified ? ( $i % 2 ? 'Private' : 'Public' ) : null, 'isAssignableToRole' => 2 === $i ?: null,
				'resourceProvisioningOptions' => $unified && $i % 2 ? [ 'Team' ] : [], 'expirationDateTime' => 15 === $i ? days_ago( -25 ) : null,
			];
		}
		return $out;
	}
	private function computers(): array {
		$kinds = [
			[ 'Windows', '10.0.26100.4652', 'Dell Inc.', 'Latitude 7450', 'NW-LT' ], [ 'Windows', '10.0.22631.5624', 'LENOVO', 'ThinkPad T14', 'NW-LT' ], [ 'Windows', '10.0.19045.6093', 'HP', 'EliteBook 840', 'NW-LT' ],
			[ 'MacMDM', '15.5', 'Apple Inc.', 'MacBook Pro', 'NW-MAC' ], [ 'IPhone', '18.5', 'Apple', 'iPhone 15', 'NW-PH' ], [ 'Android', '15', 'Samsung', 'Galaxy S24', 'NW-PH' ], [ 'Windows', '10.0.17763.7558', 'Dell Inc.', 'OptiPlex 7010', 'NW-PC' ],
		];
		$out = [];
		for ( $i = 0; $i < 60; $i++ ) {
			[ $os, $version, $maker, $model, $prefix ] = $kinds[ $i % 7 ];
			$trust = 'Windows' === $os ? [ 'AzureAd', 'ServerAd', 'AzureAd', 'Workplace' ][ $i % 4 ] : ( 'MacMDM' === $os ? 'AzureAd' : 'Workplace' );
			$out[] = [
				'id' => guid( "entra device $i" ), 'deviceId' => guid( "device $i" ), 'displayName' => $this->own( sprintf( '%s-%03d', $prefix, $i ) ), 'operatingSystem' => $os, 'operatingSystemVersion' => $version, 'trustType' => $trust,
				'approximateLastSignInDateTime' => 0 === $i % 19 ? null : days_ago( 0 === $i % 9 ? 100 + $i * 4 : $i % 12 ), 'accountEnabled' => 0 !== $i % 16, 'isCompliant' => 0 === $i % 5 ? null : 0 !== $i % 4, 'isManaged' => 0 !== $i % 5,
				'registrationDateTime' => days_ago( 30 + $i * 9 ), 'profileType' => 'RegisteredDevice', 'deviceOwnership' => $i % 6 ? 'Company' : 'Personal', 'managementType' => $i % 5 ? 'MDM' : null, 'onPremisesSyncEnabled' => 'ServerAd' === $trust ?: null,
				'manufacturer' => $maker, 'model' => $model, 'enrollmentProfileName' => 'IPhone' === $os ? $this->own( 'Corporate iPhones' ) : null, 'physicalIds' => 'Windows' === $os && 0 === $i % 3 ? [ '[ZTDID]:' . guid( "pilot $i" ) ] : [],
			];
		}
		return $out;
	}
	private function managed(): array {
		$out = [];
		foreach ( $this->devices as $i => $d ) {
			if ( 0 === $i % 5 ) { continue; }
			$user  = $this->users[ $i % $this->members ];
			$out[] = [
				'id' => guid( "intune device $i" ), 'azureADDeviceId' => $d['deviceId'], 'deviceName' => $d['displayName'], 'operatingSystem' => [ 'MacMDM' => 'macOS', 'IPhone' => 'iOS' ][ $d['operatingSystem'] ] ?? $d['operatingSystem'], 'osVersion' => $d['operatingSystemVersion'],
				'complianceState' => [ 'noncompliant', 'compliant', 'compliant', 'inGracePeriod', 'compliant', 'unknown', 'compliant' ][ $i % 7 ], 'lastSyncDateTime' => days_ago( 0 === $i % 9 ? 60 + $i : $i % 6 ), 'managementAgent' => 'ServerAd' === $d['trustType'] ? 'configurationManagerClientMdm' : 'mdm',
				'enrolledDateTime' => days_ago( 30 + $i * 8 ), 'userPrincipalName' => $user['userPrincipalName'], 'userDisplayName' => $user['displayName'], 'model' => $d['model'], 'manufacturer' => $d['manufacturer'], 'serialNumber' => sprintf( 'SN%06d', 4711 * $i ),
				'isEncrypted' => 0 !== $i % 6, 'azureADRegistered' => true, 'deviceEnrollmentType' => 'Windows' === $d['operatingSystem'] ? 'windowsAzureADJoin' : 'userEnrollment', 'managedDeviceOwnerType' => $i % 6 ? 'company' : 'personal',
				'deviceCategoryDisplayName' => $i % 4 ? $this->own( 'Office' ) : 'Unassigned', 'isSupervised' => 'IPhone' === $d['operatingSystem'],
			];
		}
		// Enrolled in Intune and unknown to Entra ID.
		$out[] = [ 'id' => guid( 'intune kiosk' ), 'azureADDeviceId' => '00000000-0000-0000-0000-000000000000', 'deviceName' => $this->own( 'NW-KIOSK-01' ), 'operatingSystem' => 'Android', 'osVersion' => '14', 'complianceState' => 'configManager', 'lastSyncDateTime' => '0001-01-01T00:00:00Z', 'enrolledDateTime' => days_ago( 300 ), 'managementAgent' => 'mdm' ];
		return $out;
	}

	/* ------------------------------------------------------------------ licenses and roles */

	private function skus(): array {
		$plan = static fn( string $name ) => [ 'servicePlanId' => guid( $name ), 'servicePlanName' => $name ];
		$sku  = static fn( string $id, string $part, int $used, int $enabled, array $plans = [], array $more = [] ) => $more + [ 'skuId' => $id, 'skuPartNumber' => $part, 'consumedUnits' => $used, 'capabilityStatus' => 'Enabled', 'appliesTo' => 'User', 'prepaidUnits' => [ 'enabled' => $enabled, 'warning' => 0, 'suspended' => 0 ], 'servicePlans' => array_map( $plan, $plans ) ];
		$used = array_count_values( array_merge( ...array_map( static fn( $u ) => array_column( $u['assignedLicenses'], 'skuId' ), $this->users ) ) );
		return [
			$sku( self::E3, 'SPE_E3', $used[ self::E3 ], 60, [ 'EXCHANGE_S_ENTERPRISE', 'TEAMS1', 'SHAREPOINTENTERPRISE' ] ),
			$sku( self::E5, 'SPE_E5', $used[ self::E5 ], 10, [ 'EXCHANGE_S_ENTERPRISE', 'TEAMS1', 'AAD_PREMIUM_P2' ] ),
			$sku( self::P1, 'EXCHANGESTANDARD', $used[ self::P1 ], 4, [ 'EXCHANGE_S_STANDARD' ], [ 'capabilityStatus' => 'Warning', 'prepaidUnits' => [ 'enabled' => 0, 'warning' => 4, 'suspended' => 0 ] ] ),
			$sku( self::FLOW, 'FLOW_FREE', $used[ self::FLOW ], 10000, [ 'FLOW_P2_VIRAL' ] ), $sku( self::STREAM, 'STREAM', 0, 1000000 ),
			$sku( self::CAPACITY, 'CDS_DB_CAPACITY', 0, 40, [], [ 'appliesTo' => 'Company' ] ), $sku( guid( 'new product' ), 'NEW_PRODUCT_WITHOUT_NAME', 1, 5 ),
		];
	}
	private function subscriptions(): array {
		$s = static fn( string $sku, string $part, bool $trial, string $status, int $units, ?float $next ) => [ 'id' => guid( "subscription $part" ), 'skuId' => $sku, 'skuPartNumber' => $part, 'isTrial' => $trial, 'status' => $status, 'totalLicenses' => $units, 'createdDateTime' => days_ago( 380 ), 'nextLifecycleDateTime' => null === $next ? null : days_ago( -$next ) ];
		return [ $s( self::E3, 'SPE_E3', false, 'Enabled', 60, 190 ), $s( self::E5, 'SPE_E5', true, 'Enabled', 10, 12 ), $s( self::P1, 'EXCHANGESTANDARD', false, 'Warning', 4, 21 ), $s( self::FLOW, 'FLOW_FREE', false, 'Enabled', 10000, null ) ];
	}
	private function role( int $n, string $role, string $kind = 'user', array $more = [] ): array {
		$who = 'group' === $kind ? $this->groups[ $n ] : ( 'servicePrincipal' === $kind ? [ 'id' => guid( "sp $n" ), 'displayName' => $this->own( $this->apps()[ $n ][0] ) ] : $this->users[ $n ] );
		return $more + [ 'id' => guid( "$kind $n $role" ), 'roleDefinitionId' => $role, 'principalId' => $who['id'], 'directoryScopeId' => '/', 'assignmentType' => 'Assigned', 'memberType' => 'Direct', 'startDateTime' => days_ago( 200 + $n ), 'endDateTime' => null,
			'principal' => [ '@odata.type' => "#microsoft.graph.$kind", 'id' => $who['id'], 'displayName' => $who['displayName'] ] + ( isset( $who['userPrincipalName'] ) ? [ 'userPrincipalName' => $who['userPrincipalName'] ] : [] ) ];
	}
	private function active_roles(): array {
		[ $global, $privileged, $intune, $exchange, $people, $reader ] = array_keys( self::ROLES );
		return [
			$this->role( 1, $global ), $this->role( 2, $global ), $this->role( 1, $intune ), $this->role( 2, $global, 'group' ), $this->role( 1, $exchange, 'servicePrincipal' ), $this->role( 3, $privileged ), $this->role( 9, $people ),
			$this->role( 4, $intune, 'user', [ 'assignmentType' => 'Activated', 'endDateTime' => days_ago( -0.2 ) ] ), $this->role( 5, $reader, 'user', [ 'endDateTime' => days_ago( -45 ), 'directoryScopeId' => '/administrativeUnits/' . guid( 'unit' ) ] ),
		];
	}
	private function eligible_roles(): array {
		[ $global, , $intune ] = array_keys( self::ROLES );
		return [ $this->role( 4, $intune ), $this->role( 6, $global, 'user', [ 'endDateTime' => days_ago( -160 ) ] ), $this->role( 5, $intune, 'group' ) ];
	}

	/* ------------------------------------------------------------------ Conditional Access, methods and applications */

	private function policies(): array {
		[ $global, $privileged ] = array_keys( self::ROLES );
		$p = fn( int $n, string $name, string $state, array $conditions, ?array $grant, ?array $session = null ) => [
			'id' => guid( "policy $n" ), 'displayName' => $this->own( sprintf( 'CA%03d %s', $n, $name ) ), 'state' => $state, 'createdDateTime' => days_ago( 400 - $n ), 'modifiedDateTime' => 4 === $n ? null : days_ago( 30 * $n ),
			'conditions' => $conditions + [ 'clientAppTypes' => [ 'all' ], 'users' => [ 'includeUsers' => [ 'All' ] ], 'applications' => [ 'includeApplications' => [ 'All' ] ] ],
			'grantControls' => $grant ? $grant + [ 'operator' => 'OR', 'builtInControls' => [] ] : null, 'sessionControls' => $session,
		];
		$emergency = [ 'excludeGroups' => [ guid( 'group 1' ) ] ];
		return [
			$p( 1, 'Phishing-resistant MFA for administrators', 'enabled', [ 'users' => [ 'includeRoles' => [ $global, $privileged ] ] + $emergency ], [ 'authenticationStrength' => [ 'id' => guid( 'strength' ), 'displayName' => 'Phishing-resistant MFA', 'requirementsSatisfied' => 'mfa' ] ] ),
			$p( 2, 'MFA for everyone', 'enabledForReportingButNotEnforced', [ 'users' => [ 'includeUsers' => [ 'All' ], 'excludeUsers' => [ guid( 'user 2' ), guid( 'deleted user' ) ] ] ], [ 'builtInControls' => [ 'mfa' ] ] ),
			$p( 3, 'Block legacy authentication', 'enabled', [ 'clientAppTypes' => [ 'exchangeActiveSync', 'other' ], 'users' => [ 'includeUsers' => [ 'All' ] ] + $emergency ], [ 'builtInControls' => [ 'block' ] ] ),
			$p( 4, 'Compliant device for Exchange', 'enabled', [ 'applications' => [ 'includeApplications' => [ '00000002-0000-0ff1-ce00-000000000000', guid( 'app 1' ) ], 'excludeApplications' => [ guid( 'app 2' ) ] ], 'platforms' => [ 'includePlatforms' => [ 'windows', 'macOS' ] ], 'devices' => [ 'deviceFilter' => [ 'mode' => 'exclude', 'rule' => 'device.model -startsWith "Kiosk"' ] ] ], [ 'operator' => 'AND', 'builtInControls' => [ 'compliantDevice', 'domainJoinedDevice' ], 'termsOfUse' => [ guid( 'terms' ) ] ] ),
			$p( 5, 'Block outside of Brazil', 'disabled', [ 'locations' => [ 'includeLocations' => [ 'All' ], 'excludeLocations' => [ guid( 'location 0' ), 'AllTrusted' ] ] ], [ 'builtInControls' => [ 'block' ] ] ),
			$p( 6, 'Guests', 'enabledForReportingButNotEnforced', [ 'users' => [ 'includeGuestsOrExternalUsers' => [ 'guestOrExternalUserTypes' => 'b2bCollaborationGuest,b2bCollaborationMember', 'externalTenants' => [ 'membershipKind' => 'all' ] ] ] ], [ 'builtInControls' => [ 'mfa' ] ], [ 'persistentBrowser' => [ 'isEnabled' => true, 'mode' => 'never' ], 'signInFrequency' => [ 'isEnabled' => true, 'type' => 'hours', 'value' => 8 ] ] ),
			$p( 7, 'High sign-in risk', 'enabled', [ 'signInRiskLevels' => [ 'high' ], 'userRiskLevels' => [ 'medium', 'high' ] ], [ 'operator' => 'AND', 'builtInControls' => [ 'mfa', 'passwordChange' ] ], [ 'signInFrequency' => [ 'isEnabled' => true, 'frequencyInterval' => 'everyTime' ] ] ),
			$p( 8, 'Security information', 'enabledForReportingButNotEnforced', [ 'applications' => [ 'includeApplications' => [], 'includeUserActions' => [ 'urn:user:registersecurityinfo' ] ] ], null, [ 'cloudAppSecurity' => [ 'isEnabled' => true, 'cloudAppSecurityType' => 'monitorOnly' ], 'applicationEnforcedRestrictions' => [ 'isEnabled' => true ] ] ),
		];
	}
	private function methods(): array {
		$m = static fn( string $id, string $state, array $targets = [] ) => [ 'id' => $id, 'state' => $state, 'includeTargets' => $targets ];
		return [
			$m( 'Fido2', 'enabled', [ [ 'targetType' => 'group', 'id' => guid( 'group 2' ) ] ] ), $m( 'MicrosoftAuthenticator', 'enabled', [ [ 'targetType' => 'group', 'id' => 'all_users' ] ] ), $m( 'Sms', 'enabled', [ [ 'targetType' => 'group', 'id' => guid( 'group 25' ) ], [ 'targetType' => 'user', 'id' => guid( 'user 3' ) ] ] ),
			$m( 'TemporaryAccessPass', 'enabled', [ [ 'targetType' => 'group', 'id' => 'all_users' ] ] ), $m( 'SoftwareOath', 'disabled' ), $m( 'Voice', 'disabled' ), $m( 'Email', 'enabled' ), $m( 'X509Certificate', 'disabled' ),
		];
	}
	/** Name, owner and state of the enterprise applications. */
	private function apps(): array {
		$microsoft = 'f8cdef31-a31e-4b4a-93e4-5f571e91255a';
		return [ [ 'Tenant Reports', $this->tenant, true ], [ 'Backup 365', guid( 'vendor a' ), true ], [ 'Travel Portal', guid( 'vendor b' ), true ], [ 'Payroll Sync', $this->tenant, true ], [ 'Old CRM', guid( 'vendor c' ), false ], [ 'Office 365 Exchange Online', $microsoft, true ], [ 'Microsoft Graph', $microsoft, true ], [ 'build-agent', null, true ] ];
	}
	private function credential( string $seed, float $start, ?float $end, array $more = [] ): array { return $more + [ 'keyId' => guid( $seed ), 'displayName' => $this->own( $seed ), 'startDateTime' => days_ago( $start ), 'endDateTime' => null === $end ? null : days_ago( -$end ) ]; }
	private function registrations(): array {
		$app = fn( int $n, string $name, array $secrets, array $certificates = [] ) => [ 'id' => guid( "registration $n" ), 'appId' => guid( "app $n" ), 'displayName' => $this->own( $name ), 'passwordCredentials' => $secrets, 'keyCredentials' => $certificates ];
		return [
			$app( 0, 'Tenant Reports', [] ), $app( 3, 'Payroll Sync', [ $this->credential( 'payroll 2024', 500, -20 ), $this->credential( 'payroll 2025', 300, 5 ) ] ),
			$app( 10, 'Intranet', [ $this->credential( 'intranet', 200, 25 ) ], [ $this->credential( 'intranet certificate', 100, 260 ) ] ), $app( 11, 'Warehouse API', [ $this->credential( 'warehouse', 90, 80 ), $this->credential( 'without end', 90, null ) ] ),
			$app( 12, 'Badge Printing', [], [ $this->credential( 'badge certificate', 900, -170 ) ] ),
		];
	}
	private function service_principals(): array {
		$out = [];
		foreach ( $this->apps() as $n => [ $name, $owner, $enabled ] ) {
			$sso   = 2 === $n ? [ $this->credential( 'CN=Travel', 330, 12, [ 'customKeyIdentifier' => 'AbC=' ] ) ] : [];
			$out[] = [ 'id' => guid( "sp $n" ), 'appId' => guid( "app $n" ), 'displayName' => $this->own( $name ), 'accountEnabled' => $enabled, 'appOwnerOrganizationId' => $owner, 'servicePrincipalType' => null === $owner ? 'ManagedIdentity' : 'Application', 'passwordCredentials' => [], 'keyCredentials' => $sso ];
		}
		return $out;
	}
	private function registrations_of_mfa(): array {
		$out = [];
		foreach ( $this->users as $i => $u ) {
			if ( ! $u['accountEnabled'] ) { continue; }
			$methods = [ [ 'microsoftAuthenticatorPush', 'mobilePhone' ], [ 'mobilePhone' ], [], [ 'fido2SecurityKey', 'microsoftAuthenticatorPush' ], [ 'windowsHelloForBusiness' ], [ 'softwareOneTimePasscode', 'email' ] ][ $i % 6 ];
			$out[]   = [
				'id' => $u['id'], 'userPrincipalName' => $u['userPrincipalName'], 'userDisplayName' => $u['displayName'], 'userType' => strtolower( $u['userType'] ), 'isAdmin' => $i >= 1 && $i <= 9, 'isMfaRegistered' => (bool) $methods, 'isMfaCapable' => (bool) $methods && 0 !== $i % 5,
				'isPasswordlessCapable' => in_array( $i % 6, [ 3, 4 ], true ), 'isSsprRegistered' => 0 === $i % 2, 'isSsprEnabled' => 0 === $i % 3, 'isSsprCapable' => 0 === $i % 6, 'isSystemPreferredAuthenticationMethodEnabled' => 0 !== $i % 4,
				'systemPreferredAuthenticationMethods' => $methods ? [ [ 'PhoneAppNotification', 'Sms', '', 'Fido2', 'WindowsHelloForBusiness', 'PhoneAppOTP' ][ $i % 6 ] ] : [], 'userPreferredMethodForSecondaryAuthentication' => [ 'push', 'sms', 'none', 'push', 'none', 'oath' ][ $i % 6 ], 'methodsRegistered' => $methods, 'lastUpdatedDateTime' => days_ago( $i ),
			];
		}
		return $out;
	}

	/* ------------------------------------------------------------------ Intune */

	private function detected(): array {
		$a = static fn( string $name, string $version, string $publisher, string $platform, int $devices ) => [ 'id' => md5( "$name $version $platform" ), 'displayName' => $name, 'version' => $version, 'publisher' => $publisher, 'platform' => $platform, 'deviceCount' => $devices ];
		return [
			$a( 'Google Chrome', '138.0.7204.101', 'Google LLC', 'windows', 24 ), $a( 'Google Chrome', '137.0.7151.120', 'Google LLC', 'windows', 7 ), $a( 'Google Chrome', '126.0.6478.61', 'Google LLC', 'windows', 1 ), $a( '7-Zip 24.09 (x64)', '24.09', 'Igor Pavlov', 'windows', 18 ),
			$a( 'TeamViewer', '15.66.5', 'TeamViewer', 'windows', 4 ), $a( 'Contoso VPN Client', '4.2.0', 'Contoso', 'windows', 31 ), $a( 'Microsoft Edge', '138.0.3351.83', 'Microsoft Corporation', 'windows', 33 ), $a( 'Slack', '4.44.65', 'Slack Technologies', 'macOS', 6 ),
			$a( 'com.spotify.client', '9.0.58', '', 'ios', 5 ), $a( 'Unknown tool', '', '', 'unknown', 2 ), $a( 'BitTorrent', '7.11.0', 'Rainberry Inc.', 'windows', 1 ),
		];
	}
	private function catalog(): array {
		$a = fn( int $n, string $type, string $name, string $publisher, string $state = 'published' ) => [ '@odata.type' => "#microsoft.graph.$type", 'id' => guid( "catalog $n" ), 'displayName' => $name, 'publisher' => $publisher, 'publishingState' => $state, 'lastModifiedDateTime' => days_ago( 20 + 9 * $n ) ];
		return [
			$a( 0, 'win32LobApp', 'Google Chrome', 'Google LLC' ), $a( 1, 'winGetApp', '7-Zip 24.09 (x64)', 'Igor Pavlov' ), $a( 2, 'officeSuiteApp', 'Microsoft 365 Apps', 'Microsoft' ), $a( 3, 'iosStoreApp', 'Microsoft Teams', 'Microsoft Corporation' ),
			$a( 4, 'androidManagedStoreApp', 'Microsoft Outlook', 'Microsoft Corporation' ), $a( 5, 'macOSLobApp', 'Slack', 'Slack Technologies' ), $a( 6, 'webApp', $this->own( 'Intranet' ), $this->own( 'Northwind' ) ), $a( 7, 'win32LobApp', $this->own( 'Label Printer' ), $this->own( 'Northwind' ), 'processing' ),
		];
	}
	private function assignments( int $n ): array {
		$t = static fn( string $kind, array $more = [] ) => [ '@odata.type' => "#microsoft.graph.$kind", 'deviceAndAppManagementAssignmentFilterId' => null, 'deviceAndAppManagementAssignmentFilterType' => 'none' ] + $more;
		$filter = [ 'deviceAndAppManagementAssignmentFilterId' => guid( 'filter' ), 'deviceAndAppManagementAssignmentFilterType' => 'include' ];
		$list = [
			[ [ 'required', $t( 'groupAssignmentTarget', [ 'groupId' => guid( 'group 0' ) ] ) ], [ 'required', $t( 'exclusionGroupAssignmentTarget', [ 'groupId' => guid( 'group 6' ) ] ) ] ], [ [ 'available', $t( 'allLicensedUsersAssignmentTarget' ) ] ],
			[ [ 'required', $filter + $t( 'allDevicesAssignmentTarget' ) ] ], [ [ 'availableWithoutEnrollment', $t( 'groupAssignmentTarget', [ 'groupId' => guid( 'group 9' ) ] ) ] ], [ [ 'uninstall', $t( 'groupAssignmentTarget', [ 'groupId' => guid( 'deleted group' ) ] ) ] ],
		][ $n ] ?? [];
		return array_map( static fn( $x, $k ) => [ 'id' => guid( "assignment $n $k" ), 'intent' => $x[0], 'target' => $x[1] ], $list, array_keys( $list ) );
	}
	private static function intune_report( array $columns, array $rows, array $args ): array {
		$ask  = json_decode( $args['body'], true );
		$skip = $ask['skip'] ?? 0;
		return [ 'TotalRowCount' => count( $rows ), 'Schema' => array_map( static fn( $c ) => [ 'Column' => $c, 'PropertyType' => 'String' ], $columns ), 'Values' => array_slice( $rows, $skip, $ask['top'] ?? 50 ) ];
	}
	private function install_failures(): array {
		$rows = [];
		foreach ( [ 'Failed', 'Uninstall failed', 'Installed', 'Failed', 'Pending', 'Something new' ] as $k => $state ) {
			$d      = $this->managed()[ $k ];
			$rows[] = [ $d['id'], $d['deviceName'], $d['userPrincipalName'], '138.0', 2, 2, 'The application was not detected after installation completed successfully', -2016345060, '0x87D1041C', days_ago( $k + 1 ), $state ];
		}
		return $rows;
	}
	private function compliance(): array {
		$setting = static fn( string $name, string $state, string $code = '0', string $text = '' ) => [ 'setting' => $name, 'settingName' => $name, 'state' => $state, 'instanceDisplayName' => null, 'errorCode' => $code, 'errorDescription' => $text ];
		return [
			[ 'id' => guid( 'compliance 1' ), 'displayName' => $this->own( 'Windows baseline' ), 'state' => 'nonCompliant', 'settingCount' => 3, 'settingStates' => [ $setting( 'Windows10CompliancePolicy.BitLockerEnabled', 'nonCompliant', '-2016345112', 'Syncml(404)' ), $setting( 'Windows10CompliancePolicy.SecureBootEnabled', 'compliant' ), $setting( 'Windows10CompliancePolicy.OsMinimumVersion', 'error', '65001' ) ] ],
			[ 'id' => guid( 'compliance 2' ), 'displayName' => $this->own( 'Antivirus' ), 'state' => 'compliant', 'settingCount' => 1, 'settingStates' => [] ], [ 'id' => guid( 'compliance 3' ), 'displayName' => $this->own( 'Firewall' ), 'state' => 'conflict', 'settingCount' => 0, 'settingStates' => [] ],
		];
	}
	private static function experience(): array {
		return [ 'overallScore' => 71, 'state' => 'meetingGoals', 'deviceBootPerformanceOverallScore' => 62, 'deviceBootPerformanceHealthState' => 'needsAttention', 'appHealthOverallScore' => 88, 'appHealthState' => 'meetingGoals', 'workFromAnywhereOverallScore' => 74, 'workFromAnywhereHealthState' => 'meetingGoals', 'batteryHealthOverallScore' => 0, 'batteryHealthState' => 'insufficientData' ];
	}
	private function baselines(): array {
		$category = static fn( int $score ) => [ 'overallScore' => $score, 'state' => 'meetingGoals' ];
		return [
			[ 'id' => guid( 'baseline 1' ), 'displayName' => 'Commercial median', 'overallScore' => 50, 'isBuiltIn' => true, 'createdDateTime' => '0001-01-01T00:00:00Z', 'deviceBootPerformanceMetrics' => $category( 50 ), 'appHealthMetrics' => $category( 50 ), 'workFromAnywhereMetrics' => $category( 50 ), 'resourcePerformanceMetrics' => $category( 50 ), 'batteryHealthMetrics' => $category( 50 ) ],
			[ 'id' => guid( 'baseline 2' ), 'displayName' => $this->own( 'Before the refresh' ), 'overallScore' => 58, 'isBuiltIn' => false, 'createdDateTime' => days_ago( 120 ), 'deviceBootPerformanceMetrics' => $category( 47 ), 'appHealthMetrics' => $category( 70 ), 'workFromAnywhereMetrics' => $category( 60 ), 'resourcePerformanceMetrics' => $category( 55 ), 'batteryHealthMetrics' => $category( 81 ) ],
		];
	}
	private function device_scores(): array {
		$out = [];
		foreach ( $this->managed() as $k => $d ) {
			if ( 'Windows' !== $d['operatingSystem'] ) { continue; }
			$known = 0 !== $k % 6;
			$out[] = [ 'id' => $d['id'], 'deviceName' => $d['deviceName'], 'manufacturer' => $d['manufacturer'], 'model' => $d['model'], 'healthStatus' => $known ? ( $k % 4 ? 'meetingGoals' : 'needsAttention' ) : 'insufficientData', 'endpointAnalyticsScore' => 40 + $k, 'startupPerformanceScore' => 30 + $k, 'appReliabilityScore' => 60 + $k % 40, 'workFromAnywhereScore' => 55, 'batteryHealthScore' => null ];
		}
		return $out;
	}

	/* ------------------------------------------------------------------ scores, risk and usage */

	private function secure_scores(): array {
		$control = static fn( string $name, string $category, float $score ) => [ 'controlName' => $name, 'controlCategory' => $category, 'score' => $score, 'description' => '<p>What to do about ' . $name . '</p>' ];
		$out     = [];
		for ( $i = 0; $i < 8; $i++ ) {
			$out[] = [ 'createdDateTime' => days_ago( $i ), 'currentScore' => 212.4 - 3 * $i, 'maxScore' => 340, 'activeUserCount' => 58, 'licensedUserCount' => 60, 'controlScores' => [ $control( 'AdminMFAV2', 'Identity', 10 ), $control( 'BlockLegacyAuthentication', 'Identity', 4 ), $control( 'dlp_datalossprevention', 'Data', 0 ), $control( 'mdo_safelinks', 'Apps', 9 ), $control( 'scid_2021', 'Device', 0 ), $control( 'not_in_the_catalog', 'Apps', 3 ), $control( 'retired', 'Apps', 1 ) ] ];
		}
		return $out;
	}
	private function control_profiles(): array {
		$p = static fn( string $id, string $title, string $category, float $max, array $more = [] ) => $more + [ 'id' => $id, 'title' => $title, 'controlCategory' => $category, 'maxScore' => $max, 'remediation' => "Steps for $title", 'userImpact' => 'Low', 'tier' => 'Core', 'deprecated' => false, 'controlStateUpdates' => [] ];
		return [
			$p( 'AdminMFAV2', 'Ensure multifactor authentication is enabled for all users in administrative roles', 'Identity', 10 ), $p( 'BlockLegacyAuthentication', 'Enable Conditional Access policies to block legacy authentication', 'Identity', 8 ), $p( 'dlp_datalossprevention', 'Ensure DLP policies are enabled', 'Data', 5, [ 'controlStateUpdates' => [ [ 'state' => 'Ignored', 'updatedDateTime' => days_ago( 60 ) ] ] ] ),
			$p( 'mdo_safelinks', 'Create Safe Links policies', 'Apps', 9 ), $p( 'scid_2021', 'Turn on Firewall in macOS', 'Device', 7, [ 'controlStateUpdates' => [ [ 'state' => 'ThirdParty', 'updatedDateTime' => days_ago( 9 ) ] ] ] ), $p( 'retired', 'Retired control', 'Apps', 2, [ 'deprecated' => true ] ),
		];
	}
	private static function identity_scores(): array {
		$out = [];
		for ( $i = 0; $i < 75; $i++ ) {
			$out[] = [ 'createDateTime' => days_ago( $i + 1 ), 'tenantScore' => 31 - intdiv( $i, 9 ), 'tenantMaxScore' => 54 ]; // Int64 in Microsoft Graph
		}
		return $out;
	}
	private static function recommendations(): array {
		$r = static fn( string $name, string $status, string $priority, ?float $current, ?float $max ) => [ 'displayName' => $name, 'status' => $status, 'priority' => $priority, 'currentScore' => $current, 'maxScore' => $max, 'lastCheckedDateTime' => days_ago( 1 ), 'lastModifiedDateTime' => days_ago( 40 ) ];
		return [ $r( 'Require multifactor authentication for administrative roles', 'active', 'high', 7, 10 ), $r( 'Do not expire passwords', 'completedBySystem', 'medium', 8, 8 ), $r( 'Protect all users with a user risk policy', 'postponed', 'high', 0, 7 ), $r( 'Designate more than one Global Administrator', 'dismissed', 'low', null, null ) ];
	}
	private function risky_users(): array {
		$out = [];
		foreach ( [ [ 10, 'high', 'atRisk', 'none' ], [ 13, 'medium', 'atRisk', 'none' ], [ 17, 'low', 'atRisk', 'none' ], [ 19, 'high', 'confirmedCompromised', 'adminConfirmedUserCompromised' ] ] as [ $n, $level, $state, $detail ] ) {
			$u     = $this->users[ $n ];
			$out[] = [ 'id' => $u['id'], 'userDisplayName' => $u['displayName'], 'userPrincipalName' => $u['userPrincipalName'], 'riskLevel' => $level, 'riskState' => $state, 'riskDetail' => $detail, 'isDeleted' => false, 'riskLastUpdatedDateTime' => days_ago( $n / 9 ) ];
		}
		return $out;
	}
	private function detections(): array {
		$out = [];
		foreach ( [ 'unfamiliarFeatures', 'leakedCredentials', 'anonymizedIPAddress', 'unlikelyTravel', 'passwordSpray', 'maliciousIPAddress', 'investigationsThreatIntelligence' ] as $k => $type ) {
			$u     = $this->users[ 10 + $k ];
			$out[] = [ 'id' => guid( "detection $k" ), 'userId' => $u['id'], 'userDisplayName' => $u['displayName'], 'userPrincipalName' => $u['userPrincipalName'], 'riskEventType' => $type, 'riskLevel' => [ 'low', 'medium', 'high', 'hidden' ][ $k % 4 ], 'riskState' => [ 'atRisk', 'remediated', 'dismissed' ][ $k % 3 ], 'detectedDateTime' => days_ago( $k * 2 + 0.5 ), 'ipAddress' => '203.0.113.' . ( 10 + $k ), 'location' => $k % 3 ? [ 'city' => 'Lisbon', 'countryOrRegion' => 'PT' ] : null, 'detectionTimingType' => $k % 2 ? 'offline' : 'realtime' ];
		}
		return $out;
	}
	/* ------------------------------------------------------------------ Defender, service health and sign-ins */

	/** Incidents of Microsoft Defender XDR. A filter of the request on the state is obeyed. */
	private function incidents( string $url ): array {
		$out = [];
		foreach ( [
			[ 'Multi-stage incident involving Initial access & Credential access', 'high', 'active', '', 2 ], [ 'Password spray from an anonymous address', 'high', 'active', 'soc@northwind.example', 0.4 ],
			[ 'Suspicious inbox forwarding rule', 'medium', 'active', '', 11 ], [ 'Unfamiliar sign-in properties', 'low', 'active', '', 19 ], [ 'Malware prevented on one endpoint', 'informational', 'inProgress', 'soc@northwind.example', 3 ],
			[ 'Mass download by a single user', 'medium', 'inProgress', 'soc@northwind.example', 44 ], [ 'Phish delivered and removed', 'medium', 'resolved', 'soc@northwind.example', 6 ],
			[ 'Email reported by user as phish', 'low', 'resolved', 'soc@northwind.example', 9 ], [ 'Old consent investigation', 'high', 'resolved', 'soc@northwind.example', 70 ], [ 'Merged into another incident', 'low', 'redirected', '', 5 ],
		] as $n => [ $name, $severity, $status, $owner, $age ] ) {
			$out[] = [
				'id' => (string) ( 4100 + $n ), 'displayName' => $this->own( $name ), 'severity' => $severity, 'status' => $status, 'assignedTo' => '' === $owner ? null : $owner,
				'classification' => 'resolved' === $status ? [ 'truePositive', 'falsePositive', 'informationalExpectedActivity' ][ $n % 3 ] : 'unknown', 'determination' => 'resolved' === $status ? 'phishing' : 'unknown',
				'createdDateTime' => days_ago( $age ), 'lastUpdateDateTime' => days_ago( $age / 3 ), 'incidentWebUrl' => 'https://security.microsoft.com/incidents/' . ( 4100 + $n ) . '?tid=' . $this->tenant,
			];
		}
		if ( preg_match( "/status eq '(\w+)'/", $url, $m ) ) {
			return array_filter( $out, static fn( $i ) => $i['status'] === $m[1] );
		}
		return str_contains( $url, 'createdDateTime ge' ) ? array_filter( $out, static fn( $i ) => strtotime( $i['createdDateTime'] ) > time() - 30 * DAY_IN_SECONDS ) : $out;
	}
	private function alerts(): array {
		$kinds = [
			[ 'Password spray attack detected', 'high', 'azureAdIdentityProtection', 'CredentialAccess', [ 'T1110.003' ] ], [ 'Suspicious inbox manipulation rule', 'medium', 'microsoftDefenderForCloudApps', 'Persistence', [ 'T1137.005', 'T1114.003' ] ],
			[ 'Email messages containing malicious URL removed after delivery', 'informational', 'microsoftDefenderForOffice365', 'InitialAccess', [ 'T1566.002' ] ], [ 'Suspicious PowerShell command line', 'medium', 'microsoftDefenderForEndpoint', 'Execution', [ 'T1059.001' ] ],
			[ 'Unfamiliar sign-in properties', 'low', 'azureAdIdentityProtection', 'InitialAccess', [ 'T1078.004' ] ], [ 'Suspected overpass-the-hash attack', 'high', 'microsoftDefenderForIdentity', 'LateralMovement', [ 'T1550.002' ] ],
			[ 'Unusual addition of credentials to an OAuth app', 'medium', 'microsoftAppGovernance', 'Persistence', [ 'T1098.001' ] ], [ 'DLP policy match for a document shared externally', 'low', 'dataLossPrevention', 'Exfiltration', [] ],
		];
		$out = [];
		for ( $i = 0; $i < 46; $i++ ) {
			[ $title, $severity, $source, $category, $techniques ] = $kinds[ ( $i * 3 + intdiv( $i, 5 ) ) % 8 ];
			$out[] = [
				'id' => 'da' . guid( "alert $i" ), 'title' => $title, 'severity' => $severity, 'status' => [ 'new', 'inProgress', 'resolved', 'resolved' ][ $i % 4 ], 'serviceSource' => $source, 'category' => $category, 'mitreTechniques' => $techniques,
				'createdDateTime' => days_ago( ( $i * 7 % 29 ) + 0.3 ), 'incidentId' => (string) ( 4100 + $i % 9 ), 'alertWebUrl' => 'https://security.microsoft.com/alerts/da' . guid( "alert $i" ) . '?tid=' . $this->tenant,
			];
		}
		return $out;
	}
	private function simulations(): array {
		$s = fn( int $n, string $name, string $status, string $technique, ?float $launched, ?float $done ) => [ 'id' => guid( "simulation $n" ), 'displayName' => $this->own( $name ), 'status' => $status, 'attackTechnique' => $technique, 'attackType' => 'social', 'launchDateTime' => null === $launched ? null : days_ago( $launched ), 'completionDateTime' => null === $done ? null : days_ago( $done ) ];
		return [ $s( 0, 'Quarterly credential harvest', 'succeeded', 'credentialHarvesting', 41, 34 ), $s( 1, 'Invoice attachment', 'succeeded', 'attachmentMalware', 210, 200 ), $s( 2, 'QR code pilot', 'draft', 'linkInAttachment', null, null ) ];
	}
	private function offenders(): array {
		return array_map( fn( int $n ) => [ 'repeatOffenceCount' => 5 - $n % 3, 'attackSimulationUser' => [ 'userId' => $this->users[ $n ]['id'], 'displayName' => $this->users[ $n ]['displayName'], 'email' => $this->users[ $n ]['mail'] ] ], [ 14, 22, 31 ] );
	}
	/** Failed sign-ins of the week. Two addresses try one password against many accounts; the rest is people mistyping. */
	private function sign_ins( string $url ): array {
		$out   = [];
		$event = function ( int $n, int $user, string $address, string $country, int $code, string $app ) use ( &$out ): void {
			$u     = $this->users[ $user % $this->members ];
			$out[] = [ 'id' => guid( "sign-in $code $n" ), 'createdDateTime' => days_ago( ( $n * 5 % 13 ) * 0.45 + 0.1 ), 'userId' => $u['id'], 'userPrincipalName' => $u['userPrincipalName'], 'ipAddress' => $address, 'appDisplayName' => $app, 'clientAppUsed' => 'Browser', 'location' => [ 'city' => null, 'countryOrRegion' => $country ], 'status' => [ 'errorCode' => $code, 'failureReason' => 'x' ] ];
		};
		if ( str_contains( $url, 'errorCode eq 0' ) ) {
			return [];
		}
		if ( str_contains( $url, 'errorCode eq 50053' ) ) {
			foreach ( [ 3, 3, 3, 17, 17, 40 ] as $n => $user ) {
				$event( $n, $user, '198.51.100.23', 'NL', 50053, 'Office 365 Exchange Online' );
			}
			return $out;
		}
		for ( $n = 0; $n < 38; $n++ ) {
			$event( $n, $n, '198.51.100.23', 'NL', 50126, 'Office 365 Exchange Online' );
		}
		for ( $n = 0; $n < 26; $n++ ) {
			$event( 100 + $n, $n % 13, '198.51.100.77', 'RO', 50126, 'Azure Active Directory PowerShell' );
		}
		for ( $n = 0; $n < 31; $n++ ) {
			$event( 200 + $n, 20 + $n % 9, '203.0.113.' . ( 40 + $n % 9 ), 'BR', 50126, [ 'Microsoft Teams', 'Office 365 SharePoint Online', 'One Outlook Web' ][ $n % 3 ] );
		}
		return $out;
	}
	private static function services(): array {
		$out = [];
		foreach ( [ 'Exchange Online' => 'serviceDegradation', 'Microsoft Teams' => 'serviceOperational', 'SharePoint Online' => 'serviceOperational', 'OneDrive for Business' => 'serviceOperational', 'Microsoft Intune' => 'extendedRecovery', 'Microsoft Entra' => 'serviceOperational', 'Microsoft Defender XDR' => 'serviceOperational', 'Microsoft Purview' => 'serviceOperational', 'Microsoft 365 apps' => 'serviceOperational', 'Power Platform' => 'serviceOperational', 'Microsoft Copilot (Microsoft 365)' => 'serviceOperational' ] as $service => $status ) {
			$out[] = [ 'id' => str_replace( ' ', '', $service ), 'service' => $service, 'status' => $status ];
		}
		return $out;
	}
	private static function service_issues( string $url ): array {
		$i = static fn( string $id, string $title, string $service, string $feature, string $class, string $status, float $age, bool $resolved ) => [ 'id' => $id, 'title' => $title, 'service' => $service, 'feature' => $feature, 'classification' => $class, 'status' => $status, 'isResolved' => $resolved, 'origin' => 'microsoft', 'startDateTime' => days_ago( $age ), 'endDateTime' => $resolved ? days_ago( $age - 1 ) : null, 'lastModifiedDateTime' => days_ago( $age / 6 ), 'impactDescription' => 'Users may be affected: <b>' . strtolower( $title ) . '</b>.' ];
		$all = [
			$i( 'EX1042017', 'Delays when sending email to external recipients', 'Exchange Online', 'E-Mail timely delivery', 'incident', 'serviceDegradation', 0.3, false ), $i( 'IT1039551', 'Device check-in is slower than expected', 'Microsoft Intune', 'Device management', 'advisory', 'extendedRecovery', 2.5, false ),
			$i( 'MO1038810', 'Usage reports are delayed', 'Microsoft 365 suite', 'Reporting', 'advisory', 'investigating', 6, false ), $i( 'TM1031120', 'Meeting recordings were unavailable', 'Microsoft Teams', 'Meetings', 'incident', 'serviceRestored', 14, true ), $i( 'SP1029876', 'Search results were incomplete', 'SharePoint Online', 'Search', 'advisory', 'postIncidentReviewPublished', 23, true ),
		];
		return str_contains( $url, 'isResolved eq false' ) ? array_filter( $all, static fn( $issue ) => ! $issue['isResolved'] ) : $all;
	}

	private function csv_of( string $report ): string {
		$gb   = 1073741824;
		$day  = static fn( float $ago ) => gmdate( 'Y-m-d', (int) ( time() - ( $ago + 2 ) * DAY_IN_SECONDS ) );
		$bool = static fn( bool $b ) => $b ? 'True' : 'False';
		$rows = [];
		foreach ( $this->users as $i => $u ) {
			if ( 'Guest' === $u['userType'] ) { continue; }
			// Organizations can hide names in these reports: Microsoft then sends a code instead of the address.
			$upn  = 'basic' === $this->scenario ? strtoupper( md5( $u['id'] ) ) : $u['userPrincipalName'];
			$name = 'basic' === $this->scenario ? strtoupper( md5( $u['displayName'] ) ) : $u['displayName'];
			$has  = (bool) $u['assignedLicenses'];
			$last = $i % 6 ? $day( $i % 9 ) : ( $i % 4 ? $day( 70 + $i ) : '' );
			$used = [ 1.5, 12, 40, 62, 23, 8, 71, 91, 99.6, 34, 55 ][ $i % 11 ];
			$rows[] = match ( $report ) {
				'getOffice365ActiveUserDetail' => [ $day( 0 ), $upn, $name, 'False', $bool( $has ), $bool( $has ), $bool( $has && 0 !== $i % 7 ), $bool( $has ), $last, $i % 3 ? $last : '', $i % 5 ? $last : '', $i % 4 ? $last : '', $has ? 'MICROSOFT 365 E3+POWER AUTOMATE FREE' : '' ],
				'getTeamsUserActivityUserDetail' => [ $day( 0 ), $upn, $last, 12 * ( $i % 5 ), 30 * ( $i % 4 ), $i % 3, $i % 8 ],
				'getMailboxUsageDetail' => [ $day( 0 ), $upn, $name, 'False', $last, 800 * $i, round( $used * $gb ), 98 * $gb, 99 * $gb, 100 * $gb, round( 0.2 * $gb ), $bool( 0 === $i % 4 ), $i % 9 ? 'User' : 'Shared' ],
				'getOneDriveUsageAccountDetail' => [ $day( 0 ), 'https://northwind-my.example/personal/' . $i, $name, 'False', $last, 0 === $i % 10 ? 0 : 90 * $i, $i, round( $used * 10 * $gb ), 1024 * $gb, $upn ],
				default => [ $day( 0 ), "https://northwind.example/sites/site$i", $this->own( self::TEAMS[ $i % 6 ] . ' ' . $i ), 'False', $last, 40 * $i, $i, 12 * $i, round( $used * 20 * $gb ), 2048 * $gb, [ 'Group', 'Team Site', 'Communication Site' ][ $i % 3 ], $upn ],
			};
		}
		return csv( [
			'getOffice365ActiveUserDetail' => [ 'Report Refresh Date', 'User Principal Name', 'Display Name', 'Is Deleted', 'Has Exchange License', 'Has OneDrive License', 'Has SharePoint License', 'Has Teams License', 'Exchange Last Activity Date', 'OneDrive Last Activity Date', 'SharePoint Last Activity Date', 'Teams Last Activity Date', 'Assigned Products' ],
			'getTeamsUserActivityUserDetail' => [ 'Report Refresh Date', 'User Principal Name', 'Last Activity Date', 'Team Chat Message Count', 'Private Chat Message Count', 'Call Count', 'Meeting Count' ],
			'getMailboxUsageDetail' => [ 'Report Refresh Date', 'User Principal Name', 'Display Name', 'Is Deleted', 'Last Activity Date', 'Item Count', 'Storage Used (Byte)', 'Issue Warning Quota (Byte)', 'Prohibit Send Quota (Byte)', 'Prohibit Send/Receive Quota (Byte)', 'Deleted Item Size (Byte)', 'Has Archive', 'Recipient Type' ],
			'getOneDriveUsageAccountDetail' => [ 'Report Refresh Date', 'Site URL', 'Owner Display Name', 'Is Deleted', 'Last Activity Date', 'File Count', 'Active File Count', 'Storage Used (Byte)', 'Storage Allocated (Byte)', 'Owner Principal Name' ],
			'getSharePointSiteUsageDetail' => [ 'Report Refresh Date', 'Site URL', 'Owner Display Name', 'Is Deleted', 'Last Activity Date', 'File Count', 'Active File Count', 'Page View Count', 'Storage Used (Byte)', 'Storage Allocated (Byte)', 'Root Web Template', 'Owner Principal Name' ],
		][ $report ], $rows );
	}

	/* ------------------------------------------------------------------ answers */

	private function copilot(): array {
		$counts = [ 'Any App' => 28, 'Copilot Chat' => 24, 'Microsoft Teams' => 21, 'Word' => 18,
			'Outlook' => 14, 'PowerPoint' => 9, 'Excel' => 7, 'OneNote' => 2, 'Loop' => 0 ];
		$head = [ 'Report Refresh Date', 'Report Period' ];
		$row  = [ substr( days_ago( 2 ), 0, 10 ), 28 ];
		foreach ( $counts as $app => $active ) {
			array_push( $head, "$app Enabled Users", "$app Active Users" );
			array_push( $row, 36, $active );
		}
		return http( 200, csv( $head, 'empty' === $this->scenario ? [] : [ $row ] ) );
	}

	private function directory_changes( string $url ): array {
		$operations = [
			[ 'ApplicationManagement', 'Add service principal' ], [ 'RoleManagement', 'Add member to role' ],
			[ 'GroupManagement', 'Add member to group' ], [ 'Policy', 'Update Conditional Access policy' ],
			[ 'UserManagement', 'Update user' ], [ 'ApplicationManagement', 'Consent to application' ],
		];
		$out = [];
		// The fixture may be requested a second (or a UTC midnight) after the report was started.
		$until = preg_match( '/activityDateTime le ([0-9T:Z-]+)/', $url, $match ) ? strtotime( $match[1] ) : time();
		foreach ( [ 32, 16, 27, 21, 29, 18, 12 ] as $day => $number ) {
			$timestamp = gmdate( 'Y-m-d\TH:i:s\Z', $until - $day * DAY_IN_SECONDS );
			for ( $n = 0; $n < $number; ++$n ) {
				[ $category, $action ] = $operations[ ( $day + $n ) % count( $operations ) ];
				$out[] = [ 'id' => guid( "$action-$day-$n" ), 'category' => $category, 'activityDisplayName' => $action, 'activityDateTime' => $timestamp, 'result' => 1 === $n % 13 ? 'failure' : 'success' ];
			}
		}
		return $out;
	}

	/** The answer to one request, as body or as http( … ). $url is already decoded. */
	public function answer( string $url, array $args = [] ): array {
		$path  = (string) preg_replace( '#^https://graph\.microsoft\.com/(v1\.0|beta)|\?.*$#', '', $url );
		$basic = 'basic' === $this->scenario;
		if ( str_starts_with( $path, '/copilot/reports/getMicrosoft365CopilotUserCountSummary(' ) ) {
			return $basic ? self::no( 403, 'Forbidden' ) : $this->copilot();
		}
		if ( preg_match( '#reports/(get\w+)\(#', $path, $m ) ) {
			return $basic && 'getSharePointSiteUsageDetail' === $m[1] ? self::no( 403, 'S2SUnauthorized' ) : http( 302, '', [ 'location' => 'https://reports.example.com/' . $m[1] ] );
		}
		if ( preg_match( '#^https://reports\.example\.com/(\w+)#', $url, $m ) ) {
			return http( 200, $this->csv_of( $m[1] ) );
		}
		if ( $basic ) {
			$refused = match ( true ) {
				str_contains( $url, 'signInActivity' ), str_contains( $path, 'authenticationMethods/userRegistrationDetails' ) => self::no( 403, 'Authentication_RequestFromNonPremiumTenantOrB2CTenant' ),
				str_contains( $path, 'EligibilitySchedule' ), str_contains( $path, 'AssignmentSchedule' ) => self::no( 400, 'AadPremiumLicenseRequired' ),
				str_contains( $path, '/auditLogs/signIns' ) => self::no( 403, 'Authentication_RequestFromNonPremiumTenantOrB2CTenant' ),
				(bool) preg_match( '#deviceManagement|deviceAppManagement|identityProtection|^/directory/|secureScoreControl|oauth2|conditionalAccess|policies/authorization|appRoleAssignedTo|LicenseErrors|^/security/(incidents|alerts|attackSimulation)|^/admin/|usersRegisteredByFeature|Simulation#', "$path $url" ) => self::no( 403, 'Forbidden' ),
				default => null,
			};
			if ( $refused ) {
				return $refused;
			}
		}
		return $this->collection( $path, $url, $args );
	}

	private function collection( string $path, string $url, array $args ): array {
		$empty    = 'empty' === $this->scenario;
		if ( '/oauth2PermissionGrants' === $path && str_contains( $url, 'resourceId eq' ) ) {
			$graph = guid( '00000003-0000-0000-c000-000000000000' );
			return self::page( $empty ? [] : [
				[ 'resourceId' => $graph, 'clientId' => guid( 'sp 2' ), 'consentType' => 'Principal', 'scope' => 'User.Read AiEnterpriseInteraction.Read' ],
				[ 'resourceId' => $graph, 'clientId' => guid( 'sp 2' ), 'consentType' => 'Principal', 'scope' => 'AiEnterpriseInteraction.Read' ],
				[ 'resourceId' => $graph, 'clientId' => guid( 'sp 1' ), 'consentType' => 'AllPrincipals', 'scope' => 'AiEnterpriseInteraction.Read' ],
			] );
		}
		$licensed = array_filter( $this->users, static fn( $u ) => (bool) $u['assignedLicenses'] );
		$id       = strtolower( explode( '/', $path )[2] ?? '' );
		if ( str_ends_with( $path, '/$count' ) ) {
			return http( 200, (string) $this->count( $path, $url, $id ) );
		}
		if ( str_contains( $path, 'getByIds' ) ) {
			$ids  = json_decode( $args['body'] ?? '[]', true )['ids'] ?? [];
			$find = static fn( array $rows, string $type ) => array_map( static fn( $r ) => [ '@odata.type' => "#microsoft.graph.$type", 'id' => $r['id'], 'displayName' => $r['displayName'] ] + ( 'user' === $type ? [ 'userPrincipalName' => $r['userPrincipalName'] ] : [] ), array_values( array_filter( $rows, static fn( $r ) => in_array( $r['id'], $ids, true ) ) ) );
			return self::page( array_merge( $find( $this->users, 'user' ), $find( $this->groups, 'group' ), $find( $this->service_principals(), 'servicePrincipal' ) ) );
		}
		if ( str_starts_with( $path, '/reports/authenticationMethods/userRegistrationDetails/' ) ) {
			$user = array_values( array_filter( $this->registrations_of_mfa(), static fn( $r ) => str_ends_with( $path, $r['id'] ) ) );
			return $user[0] ?? self::no( 404, 'Request_ResourceNotFound' );
		}
		$rows = match ( true ) {
			'/organization' === $path => [ [ 'id' => $this->tenant, 'displayName' => $this->own( 'Northwind Traders' ), 'countryLetterCode' => 'BR', 'createdDateTime' => days_ago( 3100 ), 'tenantType' => 'AAD', 'onPremisesSyncEnabled' => true, 'onPremisesLastSyncDateTime' => days_ago( 0.02 ), 'verifiedDomains' => [ [ 'name' => $this->domain, 'isDefault' => true, 'type' => 'Managed' ], [ 'name' => 'northwind.onmicrosoft.com', 'isDefault' => false, 'type' => 'Managed' ] ] ] ],
			str_starts_with( $path, '/users' ) => str_contains( $url, "userType eq 'Guest'" ) ? array_filter( $this->users, static fn( $u ) => 'Guest' === $u['userType'] ) : ( str_contains( $url, 'assignedLicenses/$count' ) ? $licensed : $this->users ),
			str_contains( $path, 'membersWithLicenseErrors' ) => $empty ? [] : [ [ 'licenseAssignmentStates' => [ [ 'skuId' => self::E5, 'assignedByGroup' => guid( 'group 4' ), 'state' => 'Error', 'error' => 'CountViolation', 'lastUpdatedDateTime' => days_ago( 3 ) ] ] ] + $this->users[9], [ 'licenseAssignmentStates' => [ [ 'skuId' => self::P1, 'assignedByGroup' => guid( 'group 4' ), 'state' => 'Error', 'error' => 'MutuallyExclusiveViolation', 'lastUpdatedDateTime' => days_ago( 8 ) ] ] ] + $this->users[12] ],
			str_starts_with( $path, '/groups/' ) && str_ends_with( $path, '/members' ) => array_map( static fn( $u ) => [ '@odata.type' => '#microsoft.graph.user', 'id' => $u['id'], 'displayName' => $u['displayName'], 'userPrincipalName' => $u['userPrincipalName'] ], array_slice( $this->users, 6, 3 ) ),
			str_starts_with( $path, '/groups/' ) && str_ends_with( $path, '/transitiveMembers/microsoft.graph.user' ) => in_array( $id, [ guid( 'group 6' ), guid( 'group 20' ) ], true ) ? [] : array_map( static fn( $u ) => [ 'id' => $u['id'], 'onPremisesSyncEnabled' => $u['onPremisesSyncEnabled'] ], array_slice( $this->users, 2, 4 ) ),
			'/groups' === $path => str_contains( $url, 'hasMembersWithLicenseErrors' ) ? array_slice( $this->groups, 4, 1 ) : $this->groups,
			'/subscribedSkus' === $path => $empty ? [] : $this->skus(), '/directory/subscriptions' === $path => $empty ? [] : $this->subscriptions(),
			'/domains' === $path => [ [ 'id' => $this->domain, 'isDefault' => true, 'isInitial' => false, 'isVerified' => true, 'isRoot' => true, 'authenticationType' => 'Managed', 'supportedServices' => [ 'Email', 'OfficeCommunicationsOnline' ], 'isAdminManaged' => true, 'passwordValidityPeriodInDays' => 2147483647 ], [ 'id' => 'northwind.onmicrosoft.com', 'isInitial' => true, 'isVerified' => true, 'isRoot' => true, 'authenticationType' => 'Managed', 'supportedServices' => [], 'isAdminManaged' => true, 'passwordValidityPeriodInDays' => null ], [ 'id' => 'stores.northwind.example', 'isVerified' => true, 'authenticationType' => 'Federated', 'supportedServices' => [ 'Email' ], 'isAdminManaged' => true, 'passwordValidityPeriodInDays' => 90 ], [ 'id' => 'northwind-new.example', 'isVerified' => false, 'authenticationType' => 'Managed', 'supportedServices' => [] ] ],
			'/devices' === $path => $this->devices,
			str_starts_with( $path, '/deviceManagement/detectedApps/' ) => $empty ? [] : array_slice( $this->managed(), 0, 4 ), '/deviceManagement/detectedApps' === $path => $empty ? [] : $this->detected(),
			str_ends_with( $path, '/deviceCompliancePolicyStates' ) => $empty ? [] : $this->compliance(), '/deviceManagement/managedDevices' === $path => $empty ? [] : $this->managed(),
			'/deviceAppManagement/mobileApps' === $path => $empty ? [] : $this->catalog(),
			str_ends_with( $path, '/assignments' ) => $this->assignments( (int) array_search( strtolower( explode( '/', $path )[3] ), array_column( $this->catalog(), 'id' ), true ) ),
			str_ends_with( $path, 'AnalyticsBaselines' ) => $empty ? [] : $this->baselines(), str_ends_with( $path, 'AnalyticsDeviceScores' ) => $empty ? [] : $this->device_scores(),
			str_contains( $path, 'roleDefinitions' ) => array_map( static fn( $id, $name ) => [ 'id' => $id, 'displayName' => $name, 'isBuiltIn' => true, 'templateId' => $id, 'isPrivileged' => in_array( $id, array_slice( array_keys( self::ROLES ), 0, 5 ), true ) ], array_keys( self::ROLES ), self::ROLES ),
			str_contains( $path, 'EligibilitySchedule' ) => $empty ? [] : $this->eligible_roles(), str_contains( $path, 'roleAssignment' ) => $empty ? [] : $this->active_roles(),
			'/directoryRoles' === $path => [],
			str_ends_with( $path, 'conditionalAccess/policies' ) => $empty ? [] : $this->policies(), str_ends_with( $path, 'namedLocations' ) => [ [ 'id' => guid( 'location 0' ), 'displayName' => $this->own( 'Head office' ) ] ],
			str_ends_with( $path, 'authenticationStrengthPolicies' ) => [ [ 'id' => guid( 'strength' ), 'displayName' => 'Phishing-resistant MFA', 'policyType' => 'custom', 'allowedCombinations' => [ 'fido2', 'windowsHelloForBusiness' ] ] ], '/directoryRoleTemplates' === $path => array_map( static fn( $id, $name ) => [ 'id' => $id, 'displayName' => $name ], array_keys( self::ROLES ), self::ROLES ),
			str_ends_with( $path, 'appRoleAssignedTo' ) => $empty || ! str_contains( $path, '00000003-0000-0000-c000' ) ? [] : [ [ 'appRoleId' => 'r1', 'principalId' => guid( 'sp 1' ), 'principalDisplayName' => $this->own( 'Backup 365' ), 'principalType' => 'ServicePrincipal', 'createdDateTime' => days_ago( 50 ) ], [ 'appRoleId' => 'r2', 'principalId' => guid( 'sp 3' ), 'principalDisplayName' => $this->own( 'Payroll Sync' ), 'principalType' => 'ServicePrincipal', 'createdDateTime' => days_ago( 9 ) ], [ 'appRoleId' => 'r3', 'principalId' => guid( 'sp 7' ), 'principalDisplayName' => $this->own( 'build-agent' ), 'principalType' => 'ServicePrincipal', 'createdDateTime' => days_ago( 90 ) ], [ 'appRoleId' => 'r4', 'principalId' => guid( 'sp 3' ), 'principalDisplayName' => $this->own( 'Payroll Sync' ), 'principalType' => 'ServicePrincipal', 'createdDateTime' => days_ago( 300 ) ] ],
			'/servicePrincipals' === $path => $empty ? [] : $this->service_principals(), '/applications' === $path => $empty ? [] : $this->registrations(),
			str_ends_with( $path, '/federatedIdentityCredentials' ) => [],
			'/oauth2PermissionGrants' === $path => $empty ? [] : [ [ 'clientId' => guid( 'sp 0' ), 'consentType' => 'AllPrincipals', 'scope' => 'User.Read Directory.Read.All openid profile' ], [ 'clientId' => guid( 'sp 1' ), 'consentType' => 'AllPrincipals', 'scope' => ' Files.Read.All Mail.ReadWrite' ], [ 'clientId' => guid( 'sp 2' ), 'consentType' => 'Principal', 'principalId' => guid( 'user 1' ), 'scope' => 'User.Read' ], [ 'clientId' => guid( 'sp 2' ), 'consentType' => 'Principal', 'principalId' => guid( 'user 2' ), 'scope' => 'User.Read Calendars.Read' ], [ 'clientId' => guid( 'removed app' ), 'consentType' => 'Principal', 'scope' => 'User.Read' ] ],
			'/reports/authenticationMethods/userRegistrationDetails' === $path => $this->registrations_of_mfa(),
			'/identityProtection/riskyUsers' === $path => $empty ? [] : $this->risky_users(), '/identityProtection/riskDetections' === $path => $empty ? [] : $this->detections(),
			'/security/secureScores' === $path => $empty ? [] : $this->secure_scores(), '/security/secureScoreControlProfiles' === $path => $empty ? [] : $this->control_profiles(),
			str_ends_with( $path, 'tenantSecureScores' ) => $empty ? [] : self::identity_scores(), '/directory/recommendations' === $path => $empty ? [] : self::recommendations(),
			'/security/incidents' === $path => $empty ? [] : $this->incidents( $url ), '/security/alerts_v2' === $path => $empty ? [] : $this->alerts(),
			'/security/attackSimulation/simulations' === $path => $empty ? [] : $this->simulations(), str_ends_with( $path, 'getAttackSimulationRepeatOffenders' ) => $empty ? [] : $this->offenders(),
			'/auditLogs/signIns' === $path => $empty ? [] : $this->sign_ins( $url ),
			'/auditLogs/directoryAudits' === $path => $empty ? [] : $this->directory_changes( $url ),
			'/servicePrincipals/microsoft.graph.agentIdentity' === $path => $empty ? [] : array_map( fn( $n, $name ) => [
				'id' => guid( "agent $n" ), 'displayName' => $this->own( $name ), 'accountEnabled' => 2 !== $n,
				'createdDateTime' => days_ago( 42 + 9 * $n ), 'agentIdentityBlueprintId' => guid( 'blueprint ' . ( $n % 2 ) ),
			], [ 0, 1, 2 ], [ 'Travel Desk', 'IT Helpdesk', 'Payroll Assistant' ] ),
			str_ends_with( $path, 'serviceAnnouncement/healthOverviews' ) => self::services(), str_ends_with( $path, 'serviceAnnouncement/issues' ) => $empty ? [] : self::service_issues( $url ),
			'/deviceAppManagement/vppTokens' === $path => $empty ? [] : [ [ 'id' => guid( 'vpp' ), 'organizationName' => $this->own( 'Northwind Traders' ), 'appleId' => 'apps@' . $this->domain, 'state' => 'valid', 'expirationDateTime' => days_ago( -21.5 ) ] ],
			'/deviceManagement/depOnboardingSettings' === $path => $empty ? [] : [ [ 'id' => guid( 'dep' ), 'tokenName' => $this->own( 'Apple Business Manager' ), 'appleIdentifier' => 'devices@' . $this->domain, 'tokenExpirationDateTime' => days_ago( -140.5 ) ] ],
			'/deviceManagement/deviceEnrollmentConfigurations' === $path => [
				[ '@odata.type' => '#microsoft.graph.deviceEnrollmentLimitConfiguration', 'id' => guid( 'limit' ) . '_DefaultLimit', 'priority' => 0, 'limit' => 5 ],
				[ '@odata.type' => '#microsoft.graph.deviceEnrollmentPlatformRestrictionsConfiguration', 'id' => guid( 'restriction' ) . '_DefaultPlatformRestrictions', 'priority' => 0, 'windowsRestriction' => [ 'platformBlocked' => false, 'personalDeviceEnrollmentBlocked' => false ], 'iosRestriction' => [ 'platformBlocked' => false, 'personalDeviceEnrollmentBlocked' => true ] ],
			],
			'/directory/onPremisesSynchronization' === $path => [ [ 'id' => $this->tenant, 'features' => [ 'passwordSyncEnabled' => true, 'blockSoftMatchEnabled' => false, 'blockCloudObjectTakeoverThroughHardMatchEnabled' => false ] ] ],
			'/directory/deviceLocalCredentials' === $path => array_map( static fn( $d ) => [ 'id' => $d['deviceId'], 'deviceName' => $d['displayName'], 'lastBackupDateTime' => days_ago( 4 ), 'refreshDateTime' => days_ago( -26 ) ], array_values( array_filter( $this->devices, static fn( $d ) => 'Windows' === $d['operatingSystem'] && 'ServerAd' !== $d['trustType'] && $d['accountEnabled'] ) ) ),
			default => null,
		};
		return null !== $rows ? self::page( $rows ) : $this->single( $path, $id, $args );
	}

	private function count( string $path, string $url, string $id ): int {
		if ( str_starts_with( $path, '/groups/' ) && '$count' !== $id ) {
			$n = crc32( $id );
			return match ( true ) { str_contains( $path, '/owners/' ) => $n % 3, $id === guid( 'group 20' ) => 0, str_contains( $path, 'graph.user' ) => $id === guid( 'group 6' ) ? 0 : 5 + $n % 20, str_contains( $path, 'graph.group' ) => $n % 5 ? 0 : 1, str_contains( $path, 'graph.device' ) => $id === guid( 'group 6' ) ? 12 : 0, default => ( $id === guid( 'group 6' ) ? 12 : 5 + $n % 20 ) + ( $n % 5 ? 0 : 1 ) };
		}
		return match ( true ) {
			str_contains( $url, "userType eq 'Guest'" ) => count( array_filter( $this->users, static fn( $u ) => 'Guest' === $u['userType'] ) ), str_contains( $url, 'accountEnabled eq false' ) => count( array_filter( $this->users, static fn( $u ) => ! $u['accountEnabled'] ) ),
			str_starts_with( $path, '/users' ) => count( $this->users ), str_starts_with( $path, '/groups' ) => count( $this->groups ),
			str_starts_with( $path, '/devices' ) && str_contains( $url, "operatingSystem eq 'Windows'" ) => count( array_filter( $this->devices, static fn( $d ) => 'Windows' === $d['operatingSystem'] && $d['accountEnabled'] ) ), str_starts_with( $path, '/devices' ) => count( $this->devices ), 'empty' === $this->scenario => 0, str_starts_with( $path, '/applications' ) => count( $this->registrations() ), default => count( $this->apps() ),
		};
	}

	/** Objects that are not lists. */
	private function single( string $path, string $id, array $args ): array {
		$empty = 'empty' === $this->scenario;
		if ( str_starts_with( $path, '/groups/' ) ) {
			return array_column( $this->groups, null, 'id' )[ $id ] ?? self::no( 404, 'Request_ResourceNotFound' );
		}
		if ( ! $empty && preg_match( '#AnalyticsBaselines/([^/]+)(?:/(\w+))?$#', $path, $m ) ) {
			$baseline = array_column( $this->baselines(), null, 'id' )[ strtolower( $m[1] ) ] ?? null;
			return ( isset( $m[2] ) ? $baseline[ $m[2] ] ?? null : $baseline ) ?? self::no( 404, 'NotFound' );
		}
		if ( preg_match( '#^/servicePrincipals/([0-9a-f-]{36})$#', $path, $m ) ) {
			return array_column( $this->service_principals(), null, 'id' )[ $m[1] ] ?? self::no( 404, 'Request_ResourceNotFound' );
		}
		if ( str_contains( $path, 'usersRegisteredByFeature' ) ) {
			$members            = count( array_filter( $this->users, static fn( $u ) => 'Member' === $u['userType'] ) );
			[ $total, $capable ] = str_contains( $path, 'privilegedAdmin' ) ? [ $empty ? 0 : 6, $empty ? 0 : 5 ] : [ $members, (int) floor( $members * 0.82 ) ];
			return [ 'totalUserCount' => $total, 'userRegistrationFeatureCounts' => [ [ 'feature' => 'ssprRegistered', 'userCount' => (int) floor( $total / 2 ) ], [ 'feature' => 'mfaCapable', 'userCount' => $capable ], [ 'feature' => 'passwordlessCapable', 'userCount' => (int) floor( $capable / 6 ) ] ] ];
		}
		return match ( true ) {
			str_ends_with( $path, 'adminConsentRequestPolicy' ) => [ 'isEnabled' => false, 'notifyReviewers' => false, 'reviewers' => [] ],
			'/admin/sharepoint/settings' === $path => [ 'sharingCapability' => $empty ? 'disabled' : 'externalUserAndGuestSharing', 'sharingDomainRestrictionMode' => 'none', 'isResharingByExternalUsersEnabled' => ! $empty, 'isLegacyAuthProtocolsEnabled' => false, 'isUnmanagedSyncAppForTenantRestricted' => false, 'idleSessionSignOut' => [ 'isEnabled' => false, 'warnAfterInSeconds' => 0, 'signOutAfterInSeconds' => 0 ] ],
			str_ends_with( $path, 'applePushNotificationCertificate' ) => $empty ? self::no( 404, 'ResourceNotFound' ) : [ 'id' => guid( 'apns' ), 'appleIdentifier' => 'mdm@' . $this->domain, 'topicIdentifier' => 'com.apple.mgmt.External.' . guid( 'topic' ), 'expirationDateTime' => days_ago( -12.5 ), 'lastModifiedDateTime' => days_ago( 353 ) ],
			str_ends_with( $path, 'managedDeviceOverview' ) => [ 'enrolledDeviceCount' => $empty ? 0 : count( $this->managed() ) ],
			str_ends_with( $path, 'AnalyticsOverview' ) => $empty ? [] : self::experience(),
			str_ends_with( $path, 'getAppsInstallSummaryReport' ) => self::intune_report( [ 'ApplicationId', 'FailedDeviceCount' ], $empty ? [] : [ [ guid( 'catalog 0' ), 3 ], [ guid( 'catalog 1' ), 0 ], [ guid( 'catalog 2' ), 1 ] ], $args ),
			str_ends_with( $path, 'retrieveDeviceAppInstallationStatusReport' ) => self::intune_report( [ 'DeviceId', 'DeviceName', 'UserPrincipalName', 'AppVersion', 'AppInstallState', 'InstallState', 'AppInstallStateDetails', 'ErrorCode', 'HexErrorCode', 'LastModifiedDateTime', 'AppInstallState_loc' ], $empty ? [] : $this->install_failures(), $args ),
			str_ends_with( $path, 'identitySecurityDefaultsEnforcementPolicy' ) => [ 'isEnabled' => 'basic' === $this->scenario ],
			str_ends_with( $path, 'authenticationMethodsPolicy' ) => [ 'policyVersion' => '1.5', 'authenticationMethodConfigurations' => $empty ? [] : $this->methods() ],
			str_starts_with( $path, "/applications(appId='" ) => [ 'appId' => APP_ID, 'spa' => [ 'redirectUris' => [ J365TP\Spa_Auth::redirect_uri() ] ], 'passwordCredentials' => $empty ? [] : [ [ 'keyId' => guid( 'secret' ) ] ] ],
			str_ends_with( $path, 'authorizationPolicy' ) => $empty ? [] : [ 'allowedToSignUpEmailBasedSubscriptions' => true, 'allowedToUseSSPR' => true, 'allowEmailVerifiedUsersToJoinOrganization' => false, 'guestUserRoleId' => '10dae51f-b6af-4016-8d66-8c2a99b929b3', 'allowInvitesFrom' => 'everyone', 'blockMsolPowerShell' => false, 'defaultUserRolePermissions' => [ 'allowedToCreateApps' => true, 'allowedToCreateSecurityGroups' => false, 'allowedToReadOtherUsers' => true, 'permissionGrantPoliciesAssigned' => [ 'ManagePermissionGrantsForSelf.microsoft-user-default-low' ] ] ],
			(bool) preg_match( "#^/servicePrincipals\(appId='([^']+)'\)$#", $path, $m ) => $empty ? self::no( 404, 'Request_ResourceNotFound' ) : [ 'id' => guid( $m[1] ), 'appRoles' => [ [ 'id' => 'r1', 'value' => 'Mail.ReadWrite' ], [ 'id' => 'r2', 'value' => 'User.Read.All' ], [ 'id' => 'r3', 'value' => 'Directory.ReadWrite.All' ], [ 'id' => 'r4', 'value' => 'RoleManagement.ReadWrite.Directory' ] ] ],
			default => self::no( 404, 'Request_ResourceNotFound', 'The fictional tenant does not know ' . $path ),
		};
	}

	/** Answers for graph() of lib.php. */
	public static function routes( string $scenario = 'complete', string $mark = '' ): array {
		$tenant = new self( $scenario, $mark );
		return [ '' => static fn( string $url, array $args ) => $tenant->answer( rawurldecode( $url ), $args ) ];
	}
}
