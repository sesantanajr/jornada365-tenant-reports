<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Decides what may be stored. Addresses and codes come from lists: a word that is not known becomes
 * "{…}", so an ID, an e-mail address or a name cannot get in by accident.
 */
final class Scrubber {

	/** Words of Microsoft's addresses that say which resource was asked for. */
	private const WORDS = [
		'v1.0', 'beta', '$batch', '$count', '$value', 'delta', 'me', 'content', 'logo',
		'users', 'groups', 'devices', 'domains', 'organization', 'branding', 'localizations', 'applications', 'servicePrincipals', 'directory', 'onPremisesSynchronization', 'subscriptions', 'subscribedSkus',
		'directoryRoles', 'directoryRoleTemplates', 'directoryObjects', 'getByIds', 'administrativeUnits', 'recommendations', 'tenantSecureScores', 'impactedResources', 'deletedItems', 'deviceLocalCredentials',
		'members', 'owners', 'memberOf', 'transitiveMembers', 'transitiveMemberOf', 'membersWithLicenseErrors', 'licenseDetails', 'assignLicense', 'manager',
		'oauth2PermissionGrants', 'appRoleAssignments', 'appRoleAssignedTo', 'federatedIdentityCredentials', 'addPassword', 'removePassword', 'addKey', 'removeKey', 'synchronization',
		'policies', 'authorizationPolicy', 'authenticationMethodsPolicy', 'authenticationStrengthPolicies', 'identitySecurityDefaultsEnforcementPolicy', 'crossTenantAccessPolicy', 'adminConsentRequestPolicy',
		'identity', 'conditionalAccess', 'namedLocations', 'identityProtection', 'riskyUsers', 'riskDetections', 'identityGovernance',
		'roleManagement', 'roleDefinitions', 'roleAssignments', 'roleAssignmentScheduleInstances', 'roleEligibilityScheduleInstances', 'roleEligibilitySchedules', 'roleAssignmentSchedules',
		'security', 'secureScores', 'secureScoreControlProfiles', 'incidents', 'alerts_v2', 'attackSimulation', 'simulations', 'auditLogs', 'signIns', 'directoryAudits',
		'reports', 'authenticationMethods', 'userRegistrationDetails', 'admin', 'reportSettings', 'serviceAnnouncement', 'healthOverviews', 'issues',
		'copilot', 'sharepoint', 'settings',
		'deviceManagement', 'managedDevices', 'managedDeviceOverview', 'detectedApps', 'deviceCompliancePolicies', 'deviceCompliancePolicyStates', 'deviceConfigurations', 'settingStates', 'configurationPolicies', 'depOnboardingSettings',
		'userExperienceAnalyticsOverview', 'userExperienceAnalyticsDeviceScores', 'userExperienceAnalyticsBaselines', 'userExperienceAnalyticsScoreHistory', 'userExperienceAnalyticsAppHealthOverview', 'workFromAnywhereMetrics', 'resourcePerformanceMetrics', 'deviceBootPerformanceMetrics', 'batteryHealthMetrics', 'appHealthMetrics',
		'syncDevice', 'rebootNow', 'windowsDefenderScan', 'windowsDefenderUpdateSignatures', 'deviceAppManagement', 'mobileApps', 'assignments',
		'common', 'organizations', 'consumers', 'oauth2', 'v2.0', 'token', 'devicecode', 'authorize', 'logout', 'discovery', 'keys', '.well-known', 'openid-configuration',
		'adminapi', 'InvokeCommand', 'repos', 'releases', 'latest', 'download',
	];

	/** Address without IDs, names or parameters: "graph /v1.0/users/{…}/memberOf". '' for other services. */
	public static function address( string $url ): string {
		$host = strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) );
		$name = match ( true ) {
			'graph.microsoft.com' === $host       => 'graph',
			'login.microsoftonline.com' === $host => 'login',
			'outlook.office365.com' === $host     => 'exchange',
			'api.github.com' === $host, 'github.com' === $host => 'github',
			1 === preg_match( '/(^|\.)(microsoft\.com|office\.com|office365\.com|office\.net|windows\.net|msauth\.net|msftauth\.net|microsoftonline\.com)$/D', $host ) => 'microsoft',
			default => '',
		};
		if ( '' === $name ) {
			return '';
		}
		if ( 'microsoft' === $name ) {
			return 'microsoft {arquivo}'; // files with a temporary address of their own
		}
		$path = [];
		foreach ( explode( '/', trim( rawurldecode( (string) wp_parse_url( $url, PHP_URL_PATH ) ), '/' ) ) as $part ) {
			$word = (string) strstr( $part . '(', '(', true );
			$safe = in_array( $word, self::WORDS, true ) || preg_match( '/^(microsoft\.graph\.[A-Za-z]{2,60}|get[A-Z][A-Za-z0-9]{2,60})$/D', $word );
			$path[] = ! $safe ? '{…}' : ( $word === $part ? $word : $word . '(…)' );
		}
		return mb_substr( $name . ' /' . implode( '/', $path ), 0, 180 );
	}

	/** Code of an error answer of Microsoft: "429 TooManyRequests", "400 invalid_grant AADSTS700082". */
	public static function answer_code( int $status, string $body ): string {
		$code = (string) $status;
		if ( $status < 400 || strlen( $body ) > 65536 ) {
			return $code;
		}
		$data  = json_decode( $body, true );
		$error = is_array( $data ) ? ( $data['error'] ?? '' ) : '';
		$code .= ' ' . self::code( is_array( $error ) ? ( $error['code'] ?? '' ) : $error );
		if ( preg_match( '/\bAADSTS\d{4,8}\b/', $body, $m ) ) {
			$code .= ' ' . $m[0];
		}
		return trim( mb_substr( trim( $code ), 0, 80 ) );
	}

	/** An identifier such as TooManyRequests or invalid_grant; anything else becomes ''. */
	public static function code( $value ): string {
		return is_string( $value ) && preg_match( '/^[A-Za-z][A-Za-z0-9_.-]{0,70}$/D', $value ) ? $value : '';
	}

	/** Network failure: the number of the cURL error says what happened, the rest is a sentence. */
	public static function network_code( string $message ): string {
		return preg_match( '/cURL error (\d{1,3})/', $message, $m ) ? 'cURL ' . $m[1] : 'rede';
	}

	/** Place in the code: "jornada365-tenant-portal/includes/class-jobs.php:120". '' outside WordPress. */
	public static function place( string $file, int $line ): string {
		$file = str_replace( '\\', '/', $file );
		foreach ( [ WP_PLUGIN_DIR, WPMU_PLUGIN_DIR, WP_CONTENT_DIR, ABSPATH ] as $root ) {
			$root = rtrim( str_replace( '\\', '/', $root ), '/' ) . '/';
			if ( str_starts_with( $file, $root ) ) {
				$short = substr( $file, strlen( $root ) );
				return preg_match( '#^[\w./@+ -]{1,150}$#D', $short ) ? $short . ':' . $line : '';
			}
		}
		return '';
	}

	/** Does the file belong to the portal or to this plugin? */
	public static function is_ours( string $file ): bool {
		return (bool) preg_match( '#[\\\\/]jornada365-tenant-(portal|diagnostics)[\\\\/]#', $file );
	}

	/** Text of a PHP error without what could be data: quoted parts, addresses, long numbers, paths. */
	public static function message( string $text ): string {
		$text = (string) strtok( $text, "\n" );
		$text = preg_replace( '/ for query .*/s', '', $text );
		$text = preg_replace( '/"[^"]*"|\'[^\']*\'|`[^`]*`/', '"…"', (string) $text );
		$text = preg_replace( '#(?:[A-Za-z]:)?[\\\\/][^\s:]*[\\\\/][^\s:]+#', '…', (string) $text );
		$text = preg_replace( '/[^\s@]+@[^\s@]+|[0-9a-f]{8}-[0-9a-f-]{27}|\S{41,}/i', '…', (string) $text );
		return trim( mb_substr( (string) $text, 0, 160 ) );
	}

	/** Same tenant, same code, without saying which tenant: the key never leaves this site. */
	public static function organization( string $tenant_id ): string {
		if ( '' === $tenant_id ) {
			return '';
		}
		$key = (string) get_option( 'j365td_key', '' );
		if ( '' === $key ) {
			$key = wp_generate_password( 64, false );
			update_option( 'j365td_key', $key, false );
		}
		return 'org-' . substr( hash_hmac( 'sha256', strtolower( $tenant_id ), $key ), 0, 8 );
	}
}
