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

	/** Application permissions of Microsoft Graph that let an application make itself an administrator. */
	public const TIER0 = [ 'rolemanagement.readwrite.directory', 'approleassignment.readwrite.all', 'application.readwrite.all' ];

	/** Application permissions that read the mail or the files of everybody. */
	public const DATA = [ 'mail.read', 'mail.readwrite', 'files.read.all', 'files.readwrite.all', 'sites.read.all', 'sites.readwrite.all', 'sites.fullcontrol.all' ];

	/** What each source needs: the permission of the application, and the role or license of who reads. */
	public const NEEDS = [
		'ca'            => [ 'Policy.Read.All', 'Entra ID P1' ],
		'mfa'           => [ 'AuditLog.Read.All', 'Reports Reader' ],
		'authMethods'   => [ 'Policy.Read.All', '' ],
		'roles'         => [ 'RoleManagement.Read.All', '' ],
		'pim'           => [ 'RoleManagement.Read.All', 'Entra ID P2' ],
		'riskyUsers'    => [ 'IdentityRiskyUser.Read.All', 'Entra ID P2' ],
		'authorization' => [ 'Policy.Read.All', '' ],
		'domains'       => [ 'Directory.Read.All', '' ],
		'sync'          => [ 'OnPremDirectorySynchronization.Read.All', 'Global Administrator' ],
		'apps'          => [ 'Application.Read.All', '' ],
		'intune'        => [ 'DeviceManagementServiceConfig.Read.All', 'Intune Administrator' ],
		'laps'          => [ 'DeviceLocalCredential.ReadBasic.All', 'Security Reader' ],
		'sharepoint'    => [ 'SharePointTenantSettings.Read.All', 'Global Reader' ],
		'defender'      => [ 'SecurityIncident.Read.All', 'Security Reader' ],
		'alerts'        => [ 'SecurityAlert.Read.All', 'Security Reader' ],
		'secureScore'   => [ 'SecurityEvents.Read.All', 'Security Reader' ],
		'simulations'   => [ 'AttackSimulation.Read.All', 'Security Reader' ],
		'signIns'       => [ 'AuditLog.Read.All', 'Entra ID P1' ],
		'health'        => [ 'ServiceHealth.Read.All', 'Global Reader' ],
	];

	/** The sources as the page receives them: state, and what would unlock each one. */
	public static function sources( array $read, array $expected ): array {
		$out = [];
		foreach ( $expected as $source ) {
			$state          = (array) ( $read[ $source ] ?? [ 'kind' => 'unread' ] );
			[ $scope, $who ] = self::NEEDS[ $source ] ?? [ '', '' ];
			$out[ $source ] = [
				'kind'       => (string) ( $state['kind'] ?? 'unread' ),
				'status'     => (int) ( $state['status'] ?? 0 ),
				'code'       => (string) ( $state['code'] ?? '' ),
				'permission' => $scope,
				'requires'   => $who,
			];
		}
		return $out;
	}

	/** "mfa", "passwordless" or "phishing-resistant" for each strength, built-in or made by the tenant. */
	public static function strengths( array $policies ): array {
		$out = self::STRENGTHS;
		foreach ( $policies as $policy ) {
			$id      = strtolower( (string) ( $policy['id'] ?? '' ) );
			$allowed = array_map( 'strtolower', (array) ( $policy['allowedCombinations'] ?? [] ) );
			if ( '' === $id || isset( $out[ $id ] ) || ! $allowed ) {
				continue;
			}
			$out[ $id ] = array_diff( $allowed, self::PHISHING_RESISTANT ) ? 'mfa' : 'phishing-resistant';
		}
		return $out;
	}

	/** A Conditional Access policy, reduced to what decides whether it protects. */
	public static function policy( array $policy, array $strengths ): array {
		$conditions = (array) ( $policy['conditions'] ?? [] );
		$users      = (array) ( $conditions['users'] ?? [] );
		$grant      = (array) ( $policy['grantControls'] ?? [] );
		$lower      = static fn( $list ) => array_values( array_map( 'strtolower', array_map( 'strval', (array) $list ) ) );
		$some_only  = static function ( $condition, string $what ) use ( $lower ): bool {
			$include = $lower( $condition[ 'include' . $what ] ?? [] );
			return ( $include && ! in_array( 'all', $include, true ) ) || ! empty( $condition[ 'exclude' . $what ] );
		};
		$strength   = strtolower( (string) ( $grant['authenticationStrength']['id'] ?? '' ) );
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
			'strength'   => '' === $strength ? '' : ( $strengths[ $strength ] ?? 'mfa' ),
			'signInRisk' => array_values( array_map( 'strval', (array) ( $conditions['signInRiskLevels'] ?? [] ) ) ),
			'userRisk'   => array_values( array_map( 'strval', (array) ( $conditions['userRiskLevels'] ?? [] ) ) ),
			'clients'    => array_values( array_map( 'strval', (array) ( $conditions['clientAppTypes'] ?? [] ) ) ),
			'flows'      => array_values( array_filter( array_map( 'trim', explode( ',', (string) ( $conditions['authenticationFlows']['transferMethods'] ?? '' ) ) ) ) ),
			'roles'      => $lower( $users['includeRoles'] ?? [] ),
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
