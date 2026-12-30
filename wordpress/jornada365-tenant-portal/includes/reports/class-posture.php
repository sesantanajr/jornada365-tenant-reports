<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Graph_Throttled;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Attack and defense: collects, from every area of the tenant, the facts an attacker would look
 * for. The page hands them to the analysis engine (engine/, WebAssembly), which says what is
 * exposed, how it would be used, how to detect it and how to close it.
 *
 * Every source is optional. One the account cannot read is reported as not collected, and the
 * rest of the report stands.
 */
final class Posture extends Report_Base {

	private const GRAPH = '00000003-0000-0000-c000-000000000000';
	private const EVENTUAL = [ 'ConsistencyLevel' => 'eventual' ];
	/** Sign-ins read for each kind of failure: pages of 1,000. */
	private const SIGN_IN_PAGES = 5;
	/** Windows computers looked up in Windows LAPS: pages of 999. */
	private const LAPS_PAGES = 10;
	/** Addresses kept while reading sign-ins, and the users counted for each. */
	private const ADDRESSES = 300;
	private const USERS_PER_ADDRESS = 100;
	/** From how many different users an address has to fail to look like password spraying. */
	private const SPRAY_USERS = 10;
	private const DAYS = 7;

	private const PHASES = [
		'basics'      => 'Lendo as políticas do tenant…',
		'policies'    => 'Lendo o Acesso Condicional…',
		'roles'       => 'Lendo as funções administrativas…',
		'admins'      => 'Conferindo os administradores globais…',
		'eligible'    => 'Conferindo o PIM…',
		'risky'       => 'Lendo os usuários em risco…',
		'permissions' => 'Lendo as permissões dos aplicativos…',
		'grants'      => 'Lendo os consentimentos…',
		'owners'      => 'Identificando os aplicativos…',
		'tokens'      => 'Lendo os tokens da Apple…',
		'laps'        => 'Conferindo o Windows LAPS…',
		'incidents'   => 'Lendo os incidentes do Defender…',
		'simulations' => 'Lendo as simulações de ataque…',
		'failures'    => 'Lendo as falhas de entrada…',
		'lockouts'    => 'Lendo os bloqueios de conta…',
	];

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'facts' => [], 'sources' => [], 'since' => gmdate( 'Y-m-d\T00:00:00\Z', time() - self::DAYS * DAY_IN_SECONDS ) ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		$names = array_keys( self::PHASES );
		$total = count( $names );
		while ( $state['phase'] < $total ) {
			$name = $names[ $state['phase'] ];
			if ( ! $this->{ 'read_' . $name }( $state, $deadline ) ) {
				break;
			}
			$state['phase']++;
			if ( $this->out_of_time( $deadline ) ) {
				break;
			}
		}
		$done = $state['phase'] >= $total;
		return [
			'state'    => $state,
			'progress' => $state['phase'],
			'total'    => $total,
			'done'     => $done,
			'message'  => $done ? 'Concluído' : self::PHASES[ $names[ $state['phase'] ] ],
		];
	}

	/* ------------------------------------------------------------------ one batch, many answers */

	private function read_basics( array &$state, float $deadline ): bool {
		$features = "/reports/authenticationMethods/usersRegisteredByFeature(includedUserTypes='all',includedUserRoles='%s')";
		$requests = [
			'defaults'      => '/policies/identitySecurityDefaultsEnforcementPolicy?$select=isEnabled',
			'methods'       => '/policies/authenticationMethodsPolicy',
			'authorization' => '/policies/authorizationPolicy',
			'workflow'      => '/policies/adminConsentRequestPolicy',
			'organization'  => '/organization?$select=id,onPremisesSyncEnabled',
			'registered'    => sprintf( $features, 'all' ),
			'admins'        => sprintf( $features, 'privilegedAdmin' ),
			'score'         => '/security/secureScores?$top=1',
			'domains'       => '/domains?$select=id,authenticationType',
			'strengths'     => '/policies/authenticationStrengthPolicies?$select=id,allowedCombinations',
			'sharepoint'    => '/admin/sharepoint/settings',
			'apns'          => '/deviceManagement/applePushNotificationCertificate',
			'vpp'           => '/deviceAppManagement/vppTokens',
			'enrollment'    => '/deviceManagement/deviceEnrollmentConfigurations',
			'sync'          => '/directory/onPremisesSynchronization',
			'windows'       => '/devices/$count?$filter=' . rawurlencode( "operatingSystem eq 'Windows' and accountEnabled eq true" ),
		];
		$batch = [];
		foreach ( $requests as $id => $url ) {
			$batch[] = [ 'id' => $id, 'method' => 'GET', 'url' => $url ] + ( 'windows' === $id ? [ 'headers' => self::EVENTUAL ] : [] );
		}
		$answers = $this->fetch_batch( $state, '_basics', $batch );
		if ( null === $answers ) {
			return false;
		}
		$facts = &$state['facts'];

		$defaults = $this->batch_answer( $state, $answers, 'defaults' );
		if ( null !== $defaults ) {
			$facts['securityDefaults'] = (bool) ( $defaults['isEnabled'] ?? false );
		}
		$methods = $this->batch_answer( $state, $answers, 'methods', 'authMethods' );
		if ( null !== $methods ) {
			$facts['authMethods'] = Signals::methods( $methods );
		}
		$authorization = $this->batch_answer( $state, $answers, 'authorization', 'authorization' );
		if ( null !== $authorization ) {
			$facts['authorization'] = Signals::authorization( $authorization );
			$workflow               = $this->batch_answer( $state, $answers, 'workflow' );
			if ( null !== $workflow ) {
				$facts['adminConsentWorkflow'] = (bool) ( $workflow['isEnabled'] ?? false );
			}
		}
		$organization = $this->batch_answer( $state, $answers, 'organization' );
		$hybrid       = ! empty( $organization['value'][0]['onPremisesSyncEnabled'] );
		if ( null !== $organization ) {
			$facts['org'] = [ 'hybrid' => $hybrid ];
		}
		$registered = $this->batch_answer( $state, $answers, 'registered', 'mfa' );
		if ( null !== $registered ) {
			[ $users, $capable ] = Signals::registered( $registered );
			$facts['mfa']        = [ 'users' => $users, 'capable' => $capable ];
			$admins              = $this->batch_answer( $state, $answers, 'admins' );
			if ( null !== $admins ) {
				[ $facts['mfa']['admins'], $facts['mfa']['adminsCapable'] ] = Signals::registered( $admins );
			}
		}
		$score  = $this->batch_answer( $state, $answers, 'score', 'secureScore' );
		$latest = (array) ( $score['value'][0] ?? [] );
		if ( is_numeric( $latest['currentScore'] ?? null ) && (float) ( $latest['maxScore'] ?? 0 ) > 0 ) {
			$facts['secureScore'] = [ 'pct' => round( 100 * (float) $latest['currentScore'] / (float) $latest['maxScore'], 1 ) ];
		}
		$domains = $this->batch_answer( $state, $answers, 'domains', 'domains' );
		if ( null !== $domains ) {
			$facts['domains'] = [ 'federated' => count( array_filter( (array) ( $domains['value'] ?? [] ), static fn( $d ) => 'federated' === strtolower( (string) ( $d['authenticationType'] ?? '' ) ) ) ) ];
		}
		$strengths          = $this->batch_answer( $state, $answers, 'strengths' );
		$state['strengths'] = Signals::strengths( (array) ( $strengths['value'] ?? [] ) );

		$sharepoint = $this->batch_answer( $state, $answers, 'sharepoint', 'sharepoint' );
		if ( null !== $sharepoint ) {
			$facts['sharepoint'] = Signals::sharepoint( $sharepoint );
		}

		// Intune: a tenant with no Apple certificate answers 404, and that is not a failure to read.
		$enrollment = $this->batch_answer( $state, $answers, 'enrollment', 'intune' );
		if ( null !== $enrollment ) {
			$blocked         = Signals::personal_windows_blocked( (array) ( $enrollment['value'] ?? [] ) );
			$facts['intune'] = null === $blocked ? [] : [ 'personalWindowsBlocked' => $blocked ];
			$apns            = $this->batch_answer( $state, $answers, 'apns' );
			$days            = self::days_until( $apns['expirationDateTime'] ?? '' );
			if ( null !== $days ) {
				$facts['intune']['apnsDays'] = $days;
			}
			$vpp  = $this->batch_answer( $state, $answers, 'vpp' );
			$days = array_filter( array_map( static fn( $token ) => self::days_until( $token['expirationDateTime'] ?? '' ), (array) ( $vpp['value'] ?? [] ) ), 'is_int' );
			if ( $days ) {
				$facts['intune']['vppMinDays'] = min( $days );
			}
		}

		// Only a tenant that synchronizes has these protections to check.
		if ( $hybrid ) {
			$sync = $this->batch_answer( $state, $answers, 'sync', 'sync' );
			if ( null !== $sync ) {
				$facts['sync'] = Signals::sync( $sync );
			}
		}
		$windows = $this->batch_answer( $state, $answers, 'windows' );
		if ( null !== $windows && is_int( $windows['value'] ?? null ) ) {
			$state['windows'] = $windows['value'];
		}
		return true;
	}

	/* ------------------------------------------------------------------ identity */

	private function read_policies( array &$state, float $deadline ): bool {
		$strengths = (array) ( $state['strengths'] ?? [] );
		if ( ! $this->optional_collection( $state, 'ca', 'policies', '/v1.0/identity/conditionalAccess/policies?$select=state,conditions,grantControls', $deadline, static fn( $policy ) => Signals::policy( $policy, $strengths ) ) ) {
			return false;
		}
		if ( 'ok' === ( $state['sources']['ca']['kind'] ?? '' ) ) {
			$state['facts']['ca'] = $state['policies'];
		}
		unset( $state['policies'], $state['strengths'] );
		return true;
	}

	private function read_roles( array &$state, float $deadline ): bool {
		$state['admins'] ??= [ 'users' => [], 'groups' => [], 'apps' => [], 'active' => 0 ];
		$collect = static function ( array &$state, array $assignment ): void {
			$role = strtolower( (string) ( $assignment['roleDefinitionId'] ?? '' ) );
			$id   = strtolower( (string) ( $assignment['principalId'] ?? '' ) );
			$type = strtolower( str_replace( '#microsoft.graph.', '', (string) ( $assignment['principal']['@odata.type'] ?? '' ) ) );
			if ( '' === $id ) {
				return;
			}
			if ( 'serviceprincipal' === $type ) {
				if ( in_array( $role, Signals::CONTROL_ROLES, true ) ) {
					$state['admins']['apps'][ $id ] = true;
				}
				return;
			}
			if ( Privileged::is_privileged_template( $role ) ) {
				$state['admins']['active']++;
			}
			if ( Signals::GLOBAL_ADMIN === $role ) {
				$state['admins'][ 'group' === $type ? 'groups' : 'users' ][ $id ] = true;
			}
		};
		if ( ! $this->optional_collection( $state, 'roles', 'assignments', '/v1.0/roleManagement/directory/roleAssignments?$expand=principal', $deadline, null, $collect ) ) {
			return false;
		}
		unset( $state['assignments'] );
		return true;
	}

	/** Global administrators: how many accounts, counting who is in a group, and how many come from the on-premises AD. */
	private function read_admins( array &$state, float $deadline ): bool {
		if ( 'ok' !== ( $state['sources']['roles']['kind'] ?? '' ) ) {
			unset( $state['admins'] );
			return true;
		}
		$admins   = $state['admins'];
		$users    = array_slice( array_keys( $admins['users'] ), 0, 150 );
		$groups   = array_slice( array_keys( $admins['groups'] ), 0, 5 );
		$requests = [];
		foreach ( array_chunk( $users, 15 ) as $i => $chunk ) {
			$filter     = "id in ('" . implode( "','", $chunk ) . "')";
			$requests[] = [ 'id' => 'u' . $i, 'method' => 'GET', 'url' => '/users?$select=id,onPremisesSyncEnabled&$top=999&$filter=' . rawurlencode( $filter ) ];
		}
		foreach ( $groups as $i => $group ) {
			$requests[] = [ 'id' => 'g' . $i, 'method' => 'GET', 'url' => '/groups/' . rawurlencode( $group ) . '/transitiveMembers/microsoft.graph.user/$count', 'headers' => self::EVENTUAL ];
		}
		$answers = $requests ? $this->fetch_batch( $state, '_admins', $requests ) : [];
		if ( null === $answers ) {
			return false;
		}
		$count  = count( $admins['users'] );
		$synced = 0;
		foreach ( array_keys( $answers ) as $id ) {
			$answer = $this->batch_answer( $state, $answers, (string) $id );
			if ( null === $answer ) {
				continue;
			}
			if ( 'g' === $id[0] ) {
				$count += (int) ( $answer['value'] ?? 0 );
				continue;
			}
			$synced += count( array_filter( (array) ( $answer['value'] ?? [] ), static fn( $user ) => ! empty( $user['onPremisesSyncEnabled'] ) && isset( $admins['users'][ strtolower( (string) ( $user['id'] ?? '' ) ) ] ) ) );
		}
		$state['facts']['roles'] = [
			'globalAdmins'               => $count,
			'globalAdminsSynced'         => $synced,
			'servicePrincipalsPrivileged' => count( $admins['apps'] ),
			'privilegedActive'           => $admins['active'],
		];
		unset( $state['admins'] );
		return true;
	}

	private function read_eligible( array &$state, float $deadline ): bool {
		if ( ! isset( $state['facts']['roles'] ) ) {
			return true;
		}
		$answer = $this->optional_get( $state, 'pim', '/v1.0/roleManagement/directory/roleEligibilityScheduleInstances?$select=id' );
		if ( null === $answer ) {
			return false;
		}
		if ( false !== $answer ) {
			$state['facts']['roles']['privilegedEligible'] = count( (array) ( $answer['value'] ?? [] ) );
		}
		return true;
	}

	private function read_risky( array &$state, float $deadline ): bool {
		$state['risk'] ??= [ 'high' => 0, 'medium' => 0, 'low' => 0, 'compromised' => 0 ];
		$collect = static function ( array &$state, array $user ): void {
			if ( ! empty( $user['isDeleted'] ) ) {
				return; // a deleted account cannot sign in
			}
			if ( 'confirmedCompromised' === ( $user['riskState'] ?? '' ) ) {
				$state['risk']['compromised']++;
				return;
			}
			$level = strtolower( (string) ( $user['riskLevel'] ?? '' ) );
			if ( isset( $state['risk'][ $level ] ) ) {
				$state['risk'][ $level ]++;
			}
		};
		$url = '/v1.0/identityProtection/riskyUsers?$filter=' . rawurlencode( "riskState eq 'atRisk' or riskState eq 'confirmedCompromised'" ) . '&$top=500';
		if ( ! $this->optional_collection( $state, 'riskyUsers', 'risky', $url, $deadline, null, $collect, 20 ) ) {
			return false;
		}
		if ( 'ok' === ( $state['sources']['riskyUsers']['kind'] ?? '' ) ) {
			$state['facts']['riskyUsers'] = $state['risk'];
		}
		unset( $state['risk'], $state['risky'], $state['risky_capped'] );
		return true;
	}

	/* ------------------------------------------------------------------ applications */

	private function read_permissions( array &$state, float $deadline ): bool {
		if ( ! isset( $state['app_roles'] ) ) {
			$api = $this->optional_get( $state, 'apps', "/v1.0/servicePrincipals(appId='" . self::GRAPH . "')?\$select=id,appRoles" );
			if ( null === $api ) {
				return false;
			}
			if ( false === $api ) {
				return true;
			}
			$watched = array_merge( Signals::TIER0, Signals::DATA );
			$state['app_roles'] = [];
			foreach ( (array) ( $api['appRoles'] ?? [] ) as $role ) {
				$value = strtolower( (string) ( $role['value'] ?? '' ) );
				if ( in_array( $value, $watched, true ) ) {
					$state['app_roles'][ strtolower( (string) ( $role['id'] ?? '' ) ) ] = $value;
				}
			}
			$state['flagged'] = [];
		}
		$collect = static function ( array &$state, array $assignment ): void {
			$role = $state['app_roles'][ strtolower( (string) ( $assignment['appRoleId'] ?? '' ) ) ] ?? '';
			$id   = strtolower( (string) ( $assignment['principalId'] ?? '' ) );
			if ( '' === $role || '' === $id || 'ServicePrincipal' !== ( $assignment['principalType'] ?? '' ) ) {
				return;
			}
			$kind = in_array( $role, Signals::TIER0, true ) ? 'tier0' : 'data';
			$state['flagged'][ $id ][ $kind ] = true;
		};
		if ( ! $this->optional_collection( $state, 'apps', 'assigned', "/v1.0/servicePrincipals(appId='" . self::GRAPH . "')/appRoleAssignedTo?\$top=999", $deadline, null, $collect ) ) {
			return false;
		}
		unset( $state['assigned'], $state['app_roles'] );
		return true;
	}

	private function read_grants( array &$state, float $deadline ): bool {
		if ( 'ok' !== ( $state['sources']['apps']['kind'] ?? '' ) ) {
			return true;
		}
		$collect = static function ( array &$state, array $grant ): void {
			$id = strtolower( (string) ( $grant['clientId'] ?? '' ) );
			if ( '' === $id || 'AllPrincipals' !== ( $grant['consentType'] ?? '' ) ) {
				return;
			}
			foreach ( preg_split( '/\s+/', trim( (string) ( $grant['scope'] ?? '' ) ) ) as $scope ) {
				if ( '' !== $scope && App_Security::risky( $scope ) ) {
					$state['flagged'][ $id ]['grant'] = true;
					return;
				}
			}
		};
		// Only $filter is documented for this list on v1.0: page with nextLink, no $top.
		if ( ! $this->optional_collection( $state, 'apps', 'consents', '/v1.0/oauth2PermissionGrants', $deadline, null, $collect ) ) {
			return false;
		}
		unset( $state['consents'] );
		return true;
	}

	/** Whose applications those are: the tenant's own, Microsoft's or somebody else's. */
	private function read_owners( array &$state, float $deadline ): bool {
		if ( 'ok' !== ( $state['sources']['apps']['kind'] ?? '' ) ) {
			unset( $state['flagged'] );
			return true;
		}
		$flagged  = (array) ( $state['flagged'] ?? [] );
		$requests = [];
		foreach ( array_slice( array_keys( $flagged ), 0, 100 ) as $id ) {
			$requests[] = [ 'id' => $id, 'method' => 'GET', 'url' => '/servicePrincipals/' . rawurlencode( (string) $id ) . '?$select=id,displayName,appOwnerOrganizationId' ];
		}
		$answers = $requests ? $this->fetch_batch( $state, '_owners', $requests ) : [];
		if ( null === $answers ) {
			return false;
		}
		$apps = [ 'tier0' => 0, 'tier0Names' => [], 'dataAccess' => 0, 'dataNames' => [], 'riskyGrants' => 0 ];
		foreach ( $flagged as $id => $kinds ) {
			$app   = $this->batch_answer( $state, $answers, (string) $id ) ?? [];
			$owner = strtolower( (string) ( $app['appOwnerOrganizationId'] ?? '' ) );
			$name  = (string) ( $app['displayName'] ?? '' );
			if ( in_array( $owner, App_Security::MICROSOFT, true ) ) {
				continue; // Microsoft's own services
			}
			$external = '' !== $owner && $owner !== $this->tenant_id;
			if ( ! empty( $kinds['tier0'] ) ) {
				$apps['tier0']++;
				$apps['tier0Names'][] = $name;
			}
			if ( ! empty( $kinds['data'] ) && $external ) {
				$apps['dataAccess']++;
				$apps['dataNames'][] = $name;
			}
			if ( ! empty( $kinds['grant'] ) && $external ) {
				$apps['riskyGrants']++;
			}
		}
		foreach ( [ 'tier0Names', 'dataNames' ] as $list ) {
			$apps[ $list ] = array_slice( array_values( array_filter( $apps[ $list ] ) ), 0, 5 );
		}
		$state['facts']['apps'] = $apps;
		unset( $state['flagged'] );
		return true;
	}

	/* ------------------------------------------------------------------ devices */

	private function read_tokens( array &$state, float $deadline ): bool {
		if ( ! isset( $state['facts']['intune'] ) ) {
			return true;
		}
		// Enrollment program tokens exist only in the beta version of Microsoft Graph.
		try {
			$answer = $this->graph->get( '/beta/deviceManagement/depOnboardingSettings?$select=id,tokenExpirationDateTime' );
		} catch ( Graph_Throttled $e ) {
			$this->pause_read( $state, $e->retry_after, $e->reason );
			return false;
		} catch ( Graph_Exception $e ) {
			if ( 'j365_token' === $e->graph_code() ) {
				throw $e;
			}
			return true; // the certificate and the app tokens were read; this one is a bonus
		}
		$days = array_filter( array_map( static fn( $token ) => self::days_until( $token['tokenExpirationDateTime'] ?? '' ), (array) ( $answer['value'] ?? [] ) ), 'is_int' );
		if ( $days ) {
			$state['facts']['intune']['depMinDays'] = min( $days );
		}
		return true;
	}

	private function read_laps( array &$state, float $deadline ): bool {
		$state['laps_count'] ??= 0;
		$collect = static function ( array &$state, array $device ): void {
			$state['laps_count']++;
		};
		if ( ! $this->optional_collection( $state, 'laps', 'laps', '/v1.0/directory/deviceLocalCredentials?$select=id&$top=999', $deadline, null, $collect, self::LAPS_PAGES ) ) {
			return false;
		}
		// With the list cut short the number would be too low: better to say nothing.
		if ( 'ok' === ( $state['sources']['laps']['kind'] ?? '' ) && empty( $state['laps_capped'] ) && isset( $state['windows'] ) ) {
			$state['facts']['laps'] = [ 'devices' => $state['laps_count'], 'windows' => $state['windows'] ];
		}
		unset( $state['laps'], $state['laps_count'], $state['laps_capped'], $state['windows'] );
		return true;
	}

	/* ------------------------------------------------------------------ detection and response */

	private function read_incidents( array &$state, float $deadline ): bool {
		$state['open'] ??= [ 'active' => 0, 'high' => 0, 'unassigned' => 0, 'stale' => 0 ];
		$collect = static function ( array &$state, array $incident ): void {
			$state['open']['active']++;
			$state['open']['high']       += 'high' === strtolower( (string) ( $incident['severity'] ?? '' ) ) ? 1 : 0;
			$state['open']['unassigned'] += '' === trim( (string) ( $incident['assignedTo'] ?? '' ) ) ? 1 : 0;
			$state['open']['stale']      += ( self::days_since( $incident['createdDateTime'] ?? '' ) ?? 0 ) > 7 ? 1 : 0;
		};
		$url = '/v1.0/security/incidents?$filter=' . rawurlencode( "status eq 'active'" ) . '&$top=50';
		if ( ! $this->optional_collection( $state, 'defender', 'incidents', $url, $deadline, null, $collect, 20 ) ) {
			return false;
		}
		if ( 'ok' === ( $state['sources']['defender']['kind'] ?? '' ) ) {
			$open                      = $state['open'];
			$state['facts']['defender'] = [ 'incidentsActive' => $open['active'], 'incidentsHigh' => $open['high'], 'incidentsUnassigned' => $open['unassigned'], 'incidentsStale' => $open['stale'] ];
		}
		unset( $state['open'], $state['incidents'], $state['incidents_capped'] );
		return true;
	}

	private function read_simulations( array &$state, float $deadline ): bool {
		$state['recent'] ??= 0;
		$collect = static function ( array &$state, array $simulation ): void {
			$ran  = in_array( strtolower( (string) ( $simulation['status'] ?? '' ) ), [ 'running', 'succeeded' ], true );
			$days = self::days_since( $simulation['launchDateTime'] ?? '' );
			if ( $ran && null !== $days && $days <= 90 ) {
				$state['recent']++;
			}
		};
		if ( ! $this->optional_collection( $state, 'simulations', 'simulations', '/v1.0/security/attackSimulation/simulations', $deadline, null, $collect, 5 ) ) {
			return false;
		}
		if ( 'ok' === ( $state['sources']['simulations']['kind'] ?? '' ) ) {
			$state['facts']['simulations'] = [ 'last90' => $state['recent'] ];
		}
		unset( $state['recent'], $state['simulations'], $state['simulations_capped'] );
		return true;
	}

	/** Invalid passwords (50126): who tried, from where, on which day. */
	private function read_failures( array &$state, float $deadline ): bool {
		return $this->read_sign_ins( $state, $deadline, 'failures', 50126, self::SIGN_IN_PAGES );
	}

	/** Accounts locked after too many attempts (50053). */
	private function read_lockouts( array &$state, float $deadline ): bool {
		if ( 'ok' !== ( $state['sources']['signIns']['kind'] ?? '' ) ) {
			return true;
		}
		return $this->read_sign_ins( $state, $deadline, 'lockouts', 50053, 2 );
	}

	private function read_sign_ins( array &$state, float $deadline, string $bucket, int $code, int $pages ): bool {
		$state['attempts'] ??= [ 'failures' => 0, 'lockouts' => 0, 'days' => [], 'addresses' => [], 'apps' => [], 'capped' => false ];
		$collect = static function ( array &$state, array $event ) use ( $bucket ): void {
			$seen = &$state['attempts'];
			$seen[ $bucket ]++;
			$day = substr( (string) ( $event['createdDateTime'] ?? '' ), 0, 10 );
			if ( '' !== $day ) {
				$seen['days'][ $day ][ $bucket ] = 1 + (int) ( $seen['days'][ $day ][ $bucket ] ?? 0 );
			}
			if ( 'failures' !== $bucket ) {
				return;
			}
			$app = (string) ( $event['appDisplayName'] ?? '' );
			if ( '' !== $app && ( isset( $seen['apps'][ $app ] ) || count( $seen['apps'] ) < 200 ) ) {
				$seen['apps'][ $app ] = 1 + (int) ( $seen['apps'][ $app ] ?? 0 );
			}
			$address = (string) ( $event['ipAddress'] ?? '' );
			if ( '' === $address || ( ! isset( $seen['addresses'][ $address ] ) && count( $seen['addresses'] ) >= self::ADDRESSES ) ) {
				return;
			}
			$entry = $seen['addresses'][ $address ] ?? [ 'n' => 0, 'c' => (string) ( $event['location']['countryOrRegion'] ?? '' ), 'u' => [] ];
			$entry['n']++;
			// Users are only counted: a short fingerprint tells one from another without keeping who they are.
			$user = substr( md5( strtolower( (string) ( $event['userId'] ?? $event['userPrincipalName'] ?? '' ) ) ), 0, 8 );
			if ( count( $entry['u'] ) < self::USERS_PER_ADDRESS ) {
				$entry['u'][ $user ] = 1;
			}
			$seen['addresses'][ $address ] = $entry;
		};
		$filter = 'createdDateTime ge ' . $state['since'] . ' and status/errorCode eq ' . $code;
		if ( ! $this->optional_collection( $state, 'signIns', $bucket, '/v1.0/auditLogs/signIns?$top=1000&$filter=' . rawurlencode( $filter ), $deadline, null, $collect, $pages ) ) {
			return false;
		}
		$state['attempts']['capped'] = $state['attempts']['capped'] || ! empty( $state[ $bucket . '_capped' ] );
		unset( $state[ $bucket ], $state[ $bucket . '_capped' ] );
		return true;
	}

	/* ------------------------------------------------------------------ the report */

	public function finalize( array $state, array $params ): array {
		$facts   = (array) ( $state['facts'] ?? [] );
		$sources = (array) ( $state['sources'] ?? [] );
		$out     = [ 'signIns' => null ];

		if ( 'ok' === ( $sources['signIns']['kind'] ?? '' ) && isset( $state['attempts'] ) ) {
			$seen      = $state['attempts'];
			$addresses = [];
			foreach ( $seen['addresses'] as $address => $entry ) {
				$addresses[] = [ 'address' => (string) $address, 'country' => $entry['c'], 'attempts' => $entry['n'], 'users' => count( $entry['u'] ) ];
			}
			usort( $addresses, static fn( $a, $b ) => [ $b['users'], $b['attempts'] ] <=> [ $a['users'], $a['attempts'] ] );
			$spray = array_values( array_filter( $addresses, static fn( $a ) => $a['users'] >= self::SPRAY_USERS ) );
			$days  = [];
			for ( $i = self::DAYS; $i >= 0; $i-- ) {
				$day    = gmdate( 'Y-m-d', time() - $i * DAY_IN_SECONDS );
				$days[] = [ 'date' => $day, 'failures' => (int) ( $seen['days'][ $day ]['failures'] ?? 0 ), 'lockouts' => (int) ( $seen['days'][ $day ]['lockouts'] ?? 0 ) ];
			}
			arsort( $seen['apps'] );
			$apps = [];
			foreach ( array_slice( $seen['apps'], 0, 8, true ) as $app => $count ) {
				$apps[] = [ 'app' => (string) $app, 'attempts' => $count ];
			}
			$facts['signIns'] = [
				'days'            => self::DAYS,
				'invalidPassword' => $seen['failures'],
				'lockouts'        => $seen['lockouts'],
				'sprayIps'        => count( $spray ),
				'sprayTopUsers'   => $spray[0]['users'] ?? 0,
			];
			$out['signIns']   = $facts['signIns'] + [
				'byDay'     => $days,
				'addresses' => array_slice( $addresses, 0, 15 ),
				'apps'      => $apps,
				'capped'    => (bool) $seen['capped'],
				'threshold' => self::SPRAY_USERS,
			];
		}

		$out['facts']   = $facts;
		$out['sources'] = Signals::sources( $sources, [ 'ca', 'mfa', 'authMethods', 'roles', 'pim', 'riskyUsers', 'authorization', 'domains', 'sync', 'apps', 'intune', 'laps', 'sharepoint', 'defender', 'secureScore', 'simulations', 'signIns' ] );
		// A cloud-only tenant has no synchronization to read, and Security Defaults stand in for Conditional Access.
		if ( empty( $facts['org']['hybrid'] ) ) {
			unset( $out['sources']['sync'] );
		}
		$out['_meta'] = [ 'rows' => count( $facts ) ];
		return $out;
	}
}
