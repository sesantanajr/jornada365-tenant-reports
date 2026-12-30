<?php
namespace J365TP\Reports;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Turns what Microsoft Graph answers into the facts the security reports work with. Each function
 * takes one answer and keeps only what a decision depends on: no names, no identifiers.
 */
final class Signals {

	public const GLOBAL_ADMIN = '62e90394-69f5-4237-9190-012177145e10';

	/** Built-in authentication strengths of Microsoft Entra. */
	private const STRENGTHS = [
		'00000000-0000-0000-0000-000000000002' => 'mfa',
		'00000000-0000-0000-0000-000000000003' => 'passwordless',
		'00000000-0000-0000-0000-000000000004' => 'phishing-resistant',
	];

	/** Methods that are bound to the real site and cannot be relayed by a page in the middle. */
	private const PHISHING_RESISTANT = [ 'fido2', 'windowshelloforbusiness', 'x509certificatemultifactor' ];

	/**
	 * Roles that change who can do what: an application that holds one acts as an administrator.
	 * Reading roles are left out on purpose, since monitoring tools hold them legitimately.
	 */
	public const CONTROL_ROLES = [
		'62e90394-69f5-4237-9190-012177145e10', // Global Administrator
		'e8611ab8-c189-46e8-94e1-60213ab1f814', // Privileged Role Administrator
		'7be44c8a-adaf-4e2a-84d6-ab2649e08a13', // Privileged Authentication Administrator
		'9b895d92-2cd3-44c7-9d02-a6ac2d5ea5c3', // Application Administrator
		'158c047a-c907-4556-b7ef-446551a6b5f7', // Cloud Application Administrator
		'fe930be7-5e62-47db-91af-98c3a49a38b1', // User Administrator
		'c4e39bd9-1100-46d3-8c65-fb160da0071f', // Authentication Administrator
		'729827e3-9c14-49f7-bb1b-9608f156bbb8', // Helpdesk Administrator
		'966707d0-3269-4727-9be2-8c3a10f19b9d', // Password Administrator
		'194ae4cb-b126-40b2-bd5b-6091b380977d', // Security Administrator
		'b1be1c3e-b65d-4f19-8427-f6fa0d97feb9', // Conditional Access Administrator
		'3a2c62db-5318-420d-8d74-23affee5d9d5', // Intune Administrator
		'8ac3fc64-6eca-42ea-9e69-59f4c7b60eb2', // Hybrid Identity Administrator
		'9360feb5-f418-4baa-8175-e2a00bac4301', // Directory Writers
		'8329153b-31d0-4727-b945-745eb3bc5f31', // Domain Name Administrator
		'be2f45a1-457d-42af-a067-6ec1fa63bc45', // External Identity Provider Administrator
		'e00e864a-17c5-4a4b-9c06-f5b95a8d5bd8', // Partner Tier2 Support
	];

	/**
	 * Application permissions of Microsoft Graph that let an application make itself an administrator:
	 * by assigning a role, by granting itself a permission, by taking over another application, or by
	 * creating an assignment or an eligibility in PIM and changing the rules that would ask for approval.
	 */
	public const TIER0 = [
		'rolemanagement.readwrite.directory',
		'approleassignment.readwrite.all',
		'application.readwrite.all',
		'roleassignmentschedule.readwrite.directory',
		'roleeligibilityschedule.readwrite.directory',
		'rolemanagementpolicy.readwrite.directory',
	];

	/** Application permissions that read the mail or the files of everybody, in Microsoft Graph, Exchange Online and SharePoint Online. */
	public const DATA = [
		'mail.read', 'mail.readwrite', 'mail-advanced.readwrite.all', 'mailboxitem.read.all', 'mailboxitem.export.all', 'mailboxitem.importexport.all', 'full_access_as_app',
		'files.read.all', 'files.readwrite.all', 'sites.read.all', 'sites.readwrite.all', 'sites.manage.all', 'sites.fullcontrol.all',
	];

	/** The role of the accounts that Microsoft Entra Connect uses, which Microsoft tells to leave out of the policies. */
	private const SYNC_ACCOUNTS = 'd29b2b05-8046-44ba-8758-1e26182fcf32';

	/** The kinds of guest and external user a Conditional Access policy can name. */
	private const GUESTS = [ 'internalguest', 'b2bcollaborationguest', 'b2bcollaborationmember', 'b2bdirectconnectuser', 'otherexternaluser', 'serviceprovider' ];

	/**
	 * What each source needs, three different things that are never mixed: the permission of the
	 * application, the least role of who reads, and the license of the tenant.
	 */
	public const NEEDS = [
		'graphResource' => [ 'Directory.Read.All', 'Directory Readers', '' ],
		'aiRoles'       => [ 'Directory.Read.All', 'Directory Readers', '' ],
		'aiGrants'      => [ 'Directory.Read.All', 'Directory Readers', '' ],
		'aiNames'       => [ 'Directory.Read.All', 'Directory Readers', '' ],
		'agents'        => [ 'AgentIdentity.Read.All', 'Agent ID Administrator', '' ],
		'changes'       => [ 'AuditLog.Read.All', 'Reports Reader', '' ],
		'ca'            => [ 'Policy.Read.All', 'Security Reader', 'Microsoft Entra ID P1' ],
		'mfa'           => [ 'AuditLog.Read.All', 'Reports Reader', 'Microsoft Entra ID P1' ],
		'authMethods'   => [ 'Policy.Read.All', 'Global Reader', '' ],
		'roles'         => [ 'RoleManagement.Read.All', '', '' ],
		'pim'           => [ 'RoleManagement.Read.All', 'Security Reader', 'Microsoft Entra ID P2' ],
		'directory'     => [ 'Directory.Read.All', '', '' ],
		'riskyUsers'    => [ 'IdentityRiskyUser.Read.All', 'Security Reader', 'Microsoft Entra ID P2' ],
		'authorization' => [ 'Policy.Read.All', '', '' ],
		'domains'       => [ 'Directory.Read.All', '', '' ],
		'sync'          => [ 'OnPremDirectorySynchronization.Read.All', 'Global Administrator', '' ],
		'apps'          => [ 'Application.Read.All', '', '' ],
		'intune'        => [ 'DeviceManagementServiceConfig.Read.All', 'Intune Administrator', 'Microsoft Intune' ],
		'laps'          => [ 'DeviceLocalCredential.ReadBasic.All', 'Security Reader', '' ],
		'sharepoint'    => [ 'SharePointTenantSettings.Read.All', 'Global Reader', '' ],
		'defender'      => [ 'SecurityIncident.Read.All', 'Security Reader', '' ],
		'alerts'        => [ 'SecurityAlert.Read.All', 'Security Reader', '' ],
		'secureScore'   => [ 'SecurityEvents.Read.All', 'Security Reader', '' ],
		'simulations'   => [ 'AttackSimulation.Read.All', 'Security Reader', 'Microsoft Defender for Office 365 Plan 2' ],
		'offenders'     => [ 'AttackSimulation.Read.All', 'Security Reader', 'Microsoft Defender for Office 365 Plan 2' ],
		'signIns'       => [ 'AuditLog.Read.All', 'Reports Reader', 'Microsoft Entra ID P1' ],
		'health'        => [ 'ServiceHealth.Read.All', 'Global Reader', '' ],
		'issues'        => [ 'ServiceHealth.Read.All', 'Global Reader', '' ],
	];

	/**
	 * A read the page can do without is asked for twice, not for ever: a query Microsoft Graph keeps
	 * failing would hold back everything that is read after it. Called when such a read has just
	 * paused the report; true when that was its second failure, and then the pause is dropped and
	 * the caller goes on without the answer. Running out of time and a pause Microsoft asked for
	 * (429) are not failures: the read goes on in the next step, as any other.
	 */
	public static function gave_up( array &$state, string $read ): bool {
		if ( 'network' !== ( $state['_retry_reason'] ?? '' ) ) {
			return false;
		}
		$state['tries'][ $read ] = 1 + (int) ( $state['tries'][ $read ] ?? 0 );
		if ( $state['tries'][ $read ] < 2 ) {
			return false;
		}
		unset( $state['_retry_at'], $state['_retry_reason'], $state['tries'][ $read ] );
		return true;
	}

	/** The sources as the page receives them: state, and what would unlock each one. */
	public static function sources( array $read, array $expected ): array {
		$out = [];
		foreach ( $expected as $source ) {
			$state                     = (array) ( $read[ $source ] ?? [ 'kind' => 'unread' ] );
			[ $scope, $who, $license ] = self::NEEDS[ $source ] ?? [ '', '', '' ];
			$out[ $source ]            = [
				'kind'       => (string) ( $state['kind'] ?? 'unread' ),
				'status'     => (int) ( $state['status'] ?? 0 ),
				'code'       => (string) ( $state['code'] ?? '' ),
				'permission' => $scope,
				'requires'   => $who,
				'license'    => $license,
			];
		}
		return $out;
	}

	/**
	 * The kinds of guest and external user one side of a policy names ("include" or "exclude").
	 * An inclusion counts only when it is for every tenant the guests come from; an exclusion
	 * counts whatever it is for, since it leaves somebody out either way.
	 */
	private static function guests( array $users, string $side ): array {
		$named = array_map( 'strtolower', array_map( 'strval', (array) ( $users[ $side . 'Users' ] ?? [] ) ) );
		$out   = in_array( 'guestsorexternalusers', $named, true ) ? self::GUESTS : [];
		$scope = (array) ( $users[ $side . 'GuestsOrExternalUsers' ] ?? [] );
		$kinds = array_filter( array_map( 'trim', explode( ',', strtolower( (string) ( $scope['guestOrExternalUserTypes'] ?? '' ) ) ) ), static fn( $kind ) => '' !== $kind && 'none' !== $kind );
		if ( 'include' === $side ) {
			$tenants = (array) ( $scope['externalTenants'] ?? [] );
			if ( $tenants && 'all' !== strtolower( (string) ( $tenants['membershipKind'] ?? '' ) ) ) {
				// Some tenants only: the guests of the other tenants are not asked for anything.
				$kinds = array_intersect( $kinds, [ 'internalguest' ] );
			}
			$kinds = array_intersect( $kinds, self::GUESTS );
		} elseif ( $scope && ! $kinds ) {
			$kinds = [ 'unknown' ];
		}
		return array_values( array_unique( array_merge( $out, $kinds ) ) );
	}

	/**
	 * What one strength asks for. "none": a single factor satisfies it, so it is a strength and it
	 * is not MFA. "phishing-resistant": every combination it allows is bound to the real site.
	 * "mfa": Microsoft says it grants the MFA claim. Null when the strength does not say: a list
	 * of combinations alone does not, since a tenant can allow a password or an SMS by itself.
	 */
	private static function level( array $strength ): ?string {
		$satisfies = strtolower( (string) ( $strength['requirementsSatisfied'] ?? '' ) );
		if ( 'none' === $satisfies ) {
			return 'none';
		}
		$allowed = array_map( 'strtolower', array_map( 'strval', (array) ( $strength['allowedCombinations'] ?? [] ) ) );
		if ( $allowed && ! array_diff( $allowed, self::PHISHING_RESISTANT ) ) {
			return 'phishing-resistant';
		}
		return 'mfa' === $satisfies ? 'mfa' : null;
	}

	/** What the strength of a policy asks for, or "unknown" when nobody describes it: never taken for MFA. */
	public static function asked( array $strength, array $known = self::STRENGTHS ): string {
		return $known[ strtolower( (string) ( $strength['id'] ?? '' ) ) ] ?? self::level( $strength ) ?? 'unknown';
	}

	/** "mfa", "passwordless", "phishing-resistant" or "none" for each strength, built-in or made by the tenant. */
	public static function strengths( array $policies ): array {
		$out = self::STRENGTHS;
		foreach ( $policies as $policy ) {
			$id    = strtolower( (string) ( $policy['id'] ?? '' ) );
			$level = self::level( (array) $policy );
			if ( '' !== $id && ! isset( $out[ $id ] ) && null !== $level ) {
				$out[ $id ] = $level;
			}
		}
		return $out;
	}

	/**
	 * A Conditional Access policy, reduced to what decides whether it protects.
	 * $strengths: what each strength of the tenant asks for. A strength that is not there is read
	 * from the policy itself, which usually repeats it; one that nobody describes is sent as
	 * "unknown", never as MFA.
	 */
	public static function policy( array $policy, array $strengths ): array {
		$conditions = (array) ( $policy['conditions'] ?? [] );
		$users      = (array) ( $conditions['users'] ?? [] );
		$grant      = (array) ( $policy['grantControls'] ?? [] );
		$lower      = static fn( $list ) => array_values( array_map( 'strtolower', array_map( 'strval', (array) $list ) ) );
		$some_only  = static function ( $condition, string $what ) use ( $lower ): bool {
			$include = $lower( $condition[ 'include' . $what ] ?? [] );
			return ( $include && ! in_array( 'all', $include, true ) ) || ! empty( $condition[ 'exclude' . $what ] );
		};
		$inline     = (array) ( $grant['authenticationStrength'] ?? [] );
		// Microsoft's own advice is to leave the accounts of Microsoft Entra Connect out, so their role does not count.
		$roles_out  = array_diff( $lower( $users['excludeRoles'] ?? [] ), [ self::SYNC_ACCOUNTS ] );
		$users_out  = array_diff( $lower( $users['excludeUsers'] ?? [] ), [ 'guestsorexternalusers' ] );
		return [
			'state'      => match ( (string) ( $policy['state'] ?? '' ) ) {
				'enabled'                           => 'enabled',
				'enabledForReportingButNotEnforced' => 'report',
				default                             => 'disabled',
			},
			'allUsers'   => in_array( 'all', $lower( $users['includeUsers'] ?? [] ), true ),
			'allApps'    => in_array( 'all', $lower( $conditions['applications']['includeApplications'] ?? [] ), true ),
			// A place, a platform or a kind of device left out is a way around the policy.
			'narrowed'   => ! empty( $conditions['devices']['deviceFilter'] ) || ! empty( $conditions['insiderRiskLevels'] )
				|| $some_only( (array) ( $conditions['platforms'] ?? [] ), 'Platforms' ) || $some_only( (array) ( $conditions['locations'] ?? [] ), 'Locations' ),
			'controls'   => array_values( array_map( 'strval', (array) ( $grant['builtInControls'] ?? [] ) ) ),
			// AND: every control is required. OR: one of them is enough.
			'operator'   => 'AND' === strtoupper( (string) ( $grant['operator'] ?? '' ) ) ? 'AND' : 'OR',
			// Terms of use and custom controls: in an OR, each is one more way to satisfy the policy.
			'extras'     => count( (array) ( $grant['termsOfUse'] ?? [] ) ) + count( (array) ( $grant['customAuthenticationFactors'] ?? [] ) ),
			// "none": a strength that one factor satisfies. It is not MFA, and in an OR it is a way around the other controls.
			'strength'   => $inline ? self::asked( $inline, $strengths ) : '',
			'signInRisk' => array_values( array_map( 'strval', (array) ( $conditions['signInRiskLevels'] ?? [] ) ) ),
			'userRisk'   => array_values( array_map( 'strval', (array) ( $conditions['userRiskLevels'] ?? [] ) ) ),
			'clients'    => array_values( array_map( 'strval', (array) ( $conditions['clientAppTypes'] ?? [] ) ) ),
			'flows'      => array_values( array_filter( array_map( 'trim', explode( ',', (string) ( $conditions['authenticationFlows']['transferMethods'] ?? '' ) ) ) ) ),
			'roles'      => $lower( $users['includeRoles'] ?? [] ),
			'guests'     => self::guests( $users, 'include' ),
			// Who and what the policy leaves out, as numbers: a policy "for all users" that excludes a
			// large group is not for all users. "members" is how many accounts the excluded groups
			// hold besides those excluded by name, filled in by whoever can count them, and null until then.
			'excluded'   => [
				'users'   => count( $users_out ),
				'groups'  => count( (array) ( $users['excludeGroups'] ?? [] ) ),
				'roles'   => count( $roles_out ),
				'guests'  => self::guests( $users, 'exclude' ),
				'apps'    => count( (array) ( $conditions['applications']['excludeApplications'] ?? [] ) ),
				'members' => empty( $users['excludeGroups'] ) ? 0 : null,
			],
		];
	}

	/** What members and guests may do by default. */
	public static function authorization( array $policy ): array {
		$policy  = isset( $policy['value'][0] ) ? $policy['value'][0] : $policy;
		$default = (array) ( $policy['defaultUserRolePermissions'] ?? [] );
		$grants  = array_map( 'strtolower', array_map( 'strval', (array) ( $default['permissionGrantPoliciesAssigned'] ?? [] ) ) );
		$self    = array_filter( $grants, static fn( $grant ) => str_starts_with( $grant, 'managepermissiongrantsforself.' ) );
		return [
			'guestRole'   => [
				'a0b1b346-4d3e-4e8b-98f8-753987be4970' => 'member',
				'10dae51f-b6af-4016-8d66-8c2a99b929b3' => 'guest',
				'2af84b1e-32c8-42b7-82bc-daa82404023b' => 'restricted',
			][ strtolower( (string) ( $policy['guestUserRoleId'] ?? '' ) ) ] ?? 'guest',
			'invites'     => (string) ( $policy['allowInvitesFrom'] ?? '' ),
			'userConsent' => ! $self ? 'none' : ( in_array( 'managepermissiongrantsforself.microsoft-user-default-legacy', $self, true ) ? 'all' : 'low' ),
			'createApps'  => (bool) ( $default['allowedToCreateApps'] ?? false ),
		];
	}

	/** State of each authentication method, by its name in lower case. */
	public static function methods( array $policy ): array {
		$out = [];
		foreach ( (array) ( $policy['authenticationMethodConfigurations'] ?? [] ) as $method ) {
			$id = strtolower( (string) ( $method['id'] ?? '' ) );
			if ( '' !== $id ) {
				$out[ $id ] = strtolower( (string) ( $method['state'] ?? '' ) );
			}
		}
		return $out;
	}

	/** [ accounts, accounts able to do MFA ] from the registration report. */
	public static function registered( array $report ): array {
		$capable = 0;
		foreach ( (array) ( $report['userRegistrationFeatureCounts'] ?? [] ) as $feature ) {
			if ( 'mfacapable' === strtolower( (string) ( $feature['feature'] ?? '' ) ) ) {
				$capable = (int) ( $feature['userCount'] ?? 0 );
			}
		}
		return [ (int) ( $report['totalUserCount'] ?? 0 ), $capable ];
	}

	/** Sharing settings of SharePoint and OneDrive. */
	public static function sharepoint( array $settings ): array {
		$settings = isset( $settings['value'] ) && is_array( $settings['value'] ) && ! array_is_list( $settings['value'] ) ? $settings['value'] : $settings;
		$flag     = static fn( string $key ) => isset( $settings[ $key ] ) ? (bool) $settings[ $key ] : null;
		return [
			'sharing'                 => (string) ( $settings['sharingCapability'] ?? '' ),
			'domainRestriction'       => (string) ( $settings['sharingDomainRestrictionMode'] ?? '' ),
			'legacyAuth'              => $flag( 'isLegacyAuthProtocolsEnabled' ),
			'unmanagedSyncRestricted' => $flag( 'isUnmanagedSyncAppForTenantRestricted' ),
			'idleSignOut'             => isset( $settings['idleSessionSignOut'] ) ? (bool) ( $settings['idleSessionSignOut']['isEnabled'] ?? false ) : null,
			'reshare'                 => $flag( 'isResharingByExternalUsersEnabled' ),
		];
	}

	/** Protections of the synchronization with the on-premises Active Directory. */
	public static function sync( array $answer ): array {
		$features = (array) ( ( $answer['value'][0] ?? $answer )['features'] ?? [] );
		$flag     = static fn( string $key ) => isset( $features[ $key ] ) ? (bool) $features[ $key ] : null;
		return [
			'passwordHashSync' => $flag( 'passwordSyncEnabled' ),
			'blockHardMatch'   => $flag( 'blockCloudObjectTakeoverThroughHardMatchEnabled' ),
			'blockSoftMatch'   => $flag( 'blockSoftMatchEnabled' ),
		];
	}

	/**
	 * Whether the default enrollment restriction of Intune blocks personal Windows computers.
	 * Null when the list has no platform restriction to read.
	 */
	public static function personal_windows_blocked( array $configurations ): ?bool {
		$chosen = null;
		foreach ( $configurations as $configuration ) {
			if ( ! str_ends_with( strtolower( (string) ( $configuration['@odata.type'] ?? '' ) ), 'deviceenrollmentplatformrestrictionsconfiguration' ) ) {
				continue;
			}
			$default = str_contains( strtolower( (string) ( $configuration['id'] ?? '' ) ), 'defaultplatformrestrictions' ) || 0 === (int) ( $configuration['priority'] ?? -1 );
			if ( null === $chosen || $default ) {
				$chosen = $configuration;
			}
			if ( $default ) {
				break;
			}
		}
		if ( null === $chosen ) {
			return null;
		}
		$windows = (array) ( $chosen['windowsRestriction'] ?? [] );
		return ! empty( $windows['platformBlocked'] ) || ! empty( $windows['personalDeviceEnrollmentBlocked'] );
	}
}
