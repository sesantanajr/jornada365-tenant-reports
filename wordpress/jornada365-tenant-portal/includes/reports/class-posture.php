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
 * rest of the report stands. A fact is sent only when it is whole: a number that leaves somebody
 * out is withheld, and the source says why.
 */
final class Posture extends Report_Base {

	private const GRAPH = '00000003-0000-0000-c000-000000000000';
	private const EVENTUAL = [ 'ConsistencyLevel' => 'eventual' ];
	/** Sign-ins read for each kind of failure: pages of 1,000. */
	private const SIGN_IN_PAGES = 5;
	/** Windows computers looked up in Windows LAPS when Microsoft Graph does not count them: pages of 999. */
	private const LAPS_PAGES = 10;
	/** Users counted for each address. Every address is kept: a reading has at most 5,000 sign-ins. */
	private const USERS_PER_ADDRESS = 100;
	/** From how many different users an address has to fail to look like password spraying. */
	private const SPRAY_USERS = 10;
	/** Suspect addresses whose successful sign-ins are looked up, and how many are read for each. */
	private const CHECKED = 5;
	private const SUCCESSES = 100;
	/** Days of sign-ins in UTC, today included. */
	private const DAYS = 7;
	/** Groups whose accounts are counted: those the policies exclude, and those that hold Global Administrator. */
	private const GROUPS = 60;
	private const ADMIN_GROUPS = 20;
	/**
	 * Accounts read from each excluded group. More than the two a policy may leave out (the
	 * emergency accounts) is all the engine needs to know, so the first few say it.
	 */
	private const EXCLUDED = 10;
	/** Accounts with the role whose origin is looked up. */
	private const ADMINS = 150;
	/** Flagged applications identified in one request, and in all. */
	private const OWNERS = 100;
	private const OWNERS_MAX = 1000;
	/** Open incidents read for each state: pages of 50. */
	private const INCIDENT_PAGES = 20;

	private const PHASES = [
		'basics'      => 'Lendo as políticas do tenant…',
		'policies'    => 'Lendo o Acesso Condicional…',
		'exclusions'  => 'Contando quem as políticas deixam de fora…',
		'roles'       => 'Lendo as funções administrativas…',
		'eligible'    => 'Conferindo o PIM…',
		'admins'      => 'Conferindo os administradores globais…',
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
		'locations'   => 'Lendo os locais confiáveis…',
		'successes'   => 'Conferindo os endereços suspeitos…',
	];

	public function initial_state( array $params ): array {
		// Whole days in UTC, so that every sign-in read falls on a day of the chart.
		return [ 'phase' => 0, '_warnings' => [], 'facts' => [], 'sources' => [], 'since' => gmdate( 'Y-m-d\T00:00:00\Z', time() - ( self::DAYS - 1 ) * DAY_IN_SECONDS ) ];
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

	/**
	 * A source of which only a part was read: it has more items than the portal asks for at once.
	 * A failure already recorded for it says more, and stays.
	 */
	private function source_partial( array &$state, string $source ): void {
		if ( 'ok' === ( $state['sources'][ $source ]['kind'] ?? 'ok' ) ) {
			$state['sources'][ $source ] = [ 'kind' => 'partial', 'status' => 0, 'code' => '' ];
		}
	}

	/**
	 * The answer to a request that a tenant without the thing answers with 404. [ answer, failed ]:
	 * a 404 is an empty answer and not a failure; any other refusal is recorded for the source.
	 */
	private function answer_or_none( array &$state, array $answers, string $id, string $source ): array {
		$missing = 404 === (int) ( $answers[ $id ]['status'] ?? 0 );
		$answer  = $this->batch_answer( $state, $answers, $id, $missing ? '' : $source );
		return [ $answer, null === $answer && ! $missing ];
	}

	/* ------------------------------------------------------------------ one batch, many answers */

	private function read_basics( array &$state, float $deadline ): bool {
		// Guests do not register methods in this tenant: counted, they would lower the coverage of the members.
		$features = "/reports/authenticationMethods/usersRegisteredByFeature(includedUserTypes='%s',includedUserRoles='%s')";
		$requests = [
			'defaults'      => '/policies/identitySecurityDefaultsEnforcementPolicy?$select=isEnabled',
			'methods'       => '/policies/authenticationMethodsPolicy',
			'authorization' => '/policies/authorizationPolicy',
			'workflow'      => '/policies/adminConsentRequestPolicy',
			'organization'  => '/organization?$select=id,onPremisesSyncEnabled',
			'registered'    => sprintf( $features, 'member', 'all' ),
			'admins'        => sprintf( $features, 'all', 'privilegedAdmin' ),
			'score'         => '/security/secureScores?$top=1',
			'domains'       => '/domains?$select=id,authenticationType',
			'strengths'     => '/policies/authenticationStrengthPolicies',
			'sharepoint'    => '/admin/sharepoint/settings',
			'apns'          => '/deviceManagement/applePushNotificationCertificate',
			'vpp'           => '/deviceAppManagement/vppTokens',
			'enrollment'    => '/deviceManagement/deviceEnrollmentConfigurations',
			'sync'          => '/directory/onPremisesSynchronization',
			// Computers that Windows LAPS can cover: joined to Microsoft Entra or to the domain. A personal
			// computer that was only registered has no local administrator password to back up.
			'windows'       => '/devices/$count?$filter=' . rawurlencode( "operatingSystem eq 'Windows' and accountEnabled eq true and trustType in ('AzureAd','ServerAd')" ),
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

		// Security Defaults stand in for the basic policies: not knowing them, nothing is said about Conditional Access.
		$defaults = $this->batch_answer( $state, $answers, 'defaults', 'ca' );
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
		}
		$workflow = $this->batch_answer( $state, $answers, 'workflow', 'authorization' );
		if ( null !== $workflow ) {
			$facts['adminConsentWorkflow'] = (bool) ( $workflow['isEnabled'] ?? false );
		}
		// Whether the tenant synchronizes decides which controls apply: not read, it is not assumed.
		$organization = $this->batch_answer( $state, $answers, 'organization', 'sync' );
		$hybrid       = ! empty( $organization['value'][0]['onPremisesSyncEnabled'] );
		if ( null !== $organization ) {
			$facts['org'] = [ 'hybrid' => $hybrid ];
		}
		$registered = $this->batch_answer( $state, $answers, 'registered', 'mfa' );
		if ( null !== $registered ) {
			[ $users, $capable ] = Signals::registered( $registered );
			$facts['mfa']        = [ 'users' => $users, 'capable' => $capable ];
			$admins              = $this->batch_answer( $state, $answers, 'admins', 'mfa' );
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
		// Kept apart from the sources of the page: it only matters when a policy uses a strength made by the tenant.
		$strengths          = $this->batch_answer( $state, $answers, 'strengths', '_strengths' );
		$state['strengths'] = Signals::strengths( (array) ( $strengths['value'] ?? [] ) );

		$sharepoint = $this->batch_answer( $state, $answers, 'sharepoint', 'sharepoint' );
		if ( null !== $sharepoint ) {
			$facts['sharepoint'] = Signals::sharepoint( $sharepoint );
		}

		// Intune: a tenant with no Apple certificate answers 404, and that is not a failure to read.
		$enrollment = $this->batch_answer( $state, $answers, 'enrollment', 'intune' );
		if ( null !== $enrollment ) {
			$intune  = [ 'appleTokens' => 0 ];
			$blocked = Signals::personal_windows_blocked( (array) ( $enrollment['value'] ?? [] ) );
			if ( null !== $blocked ) {
				$intune['personalWindowsBlocked'] = $blocked;
			}
			[ $apns, $unread ] = $this->answer_or_none( $state, $answers, 'apns', 'intune' );
			$days              = self::days_until( $apns['expirationDateTime'] ?? '' );
			if ( null !== $days ) {
				$intune['apnsDays'] = $days;
				$intune['appleTokens']++;
			}
			[ $vpp, $failed ] = $this->answer_or_none( $state, $answers, 'vpp', 'intune' );
			$tokens           = (array) ( $vpp['value'] ?? [] );
			$days             = array_filter( array_map( static fn( $token ) => self::days_until( $token['expirationDateTime'] ?? '' ), $tokens ), 'is_int' );
			if ( $days ) {
				$intune['vppMinDays'] = min( $days );
			}
			if ( null !== $vpp ) {
				$intune['appleTokens'] += count( $tokens );
				// Apple stops accepting a token before its date: when it is revoked, or moved to another MDM.
				$intune['vppInvalid'] = count( array_filter( $tokens, static fn( $token ) => in_array( strtolower( (string) ( $token['state'] ?? '' ) ), [ 'expired', 'invalid', 'assignedtoexternalmdm' ], true ) ) );
			}
			if ( $unread || $failed ) {
				$intune['tokensUnread'] = true;
			}
			$facts['intune'] = $intune;
		}

		// Only a tenant that synchronizes has these protections to check.
		if ( $hybrid ) {
			$sync = $this->batch_answer( $state, $answers, 'sync', 'sync' );
			if ( null !== $sync ) {
				$facts['sync'] = Signals::sync( $sync );
			}
		}
		$windows = $this->batch_answer( $state, $answers, 'windows', 'laps' );
		if ( null !== $windows && is_int( $windows['value'] ?? null ) ) {
			$state['windows'] = $windows['value'];
		}
		return true;
	}

	/* ------------------------------------------------------------------ identity */

	private function read_policies( array &$state, float $deadline ): bool {
		$strengths     = (array) ( $state['strengths'] ?? [] );
		$state['ca'] ??= [ 'facts' => [], 'left' => [], 'blocking' => [], 'unknown' => false ];
		$collect       = static function ( array &$state, array $policy ) use ( $strengths ): void {
			$fact  = Signals::policy( $policy, $strengths );
			$on    = 'enabled' === $fact['state'];
			$users = (array) ( $policy['conditions']['users'] ?? [] );
			$ids   = static fn( $list ) => array_values( array_unique( array_map( 'strtolower', array_filter( (array) $list, 'is_string' ) ) ) );
			$ca    = &$state['ca'];
			$ca['facts'][] = $fact;
			$ca['unknown'] = $ca['unknown'] || ( $on && 'unknown' === $fact['strength'] );
			// Who a policy in force leaves out through groups stays here, to be counted: the page
			// receives how many accounts that is, never which groups or which accounts.
			$groups        = $on ? $ids( $users['excludeGroups'] ?? [] ) : [];
			$ca['left'][]  = [ 'groups' => $groups, 'users' => $groups ? $ids( $users['excludeUsers'] ?? [] ) : [] ];
			if ( $on && in_array( 'block', $fact['controls'], true ) ) {
				$ca['blocking'][] = [ 'state' => 'enabled', 'conditions' => (array) ( $policy['conditions'] ?? [] ), 'grantControls' => [ 'builtInControls' => [ 'block' ] ] ];
			}
		};
		// The whole policy: the strength of a grant is a relationship, and a $select of properties may leave it out.
		if ( ! $this->optional_collection( $state, 'ca', 'ca_pages', '/v1.0/identity/conditionalAccess/policies', $deadline, null, $collect ) ) {
			return false;
		}
		$unreadable = (array) ( $state['sources']['_strengths'] ?? [] );
		unset( $state['ca_pages'], $state['strengths'], $state['sources']['_strengths'] );
		if ( 'ok' !== ( $state['sources']['ca']['kind'] ?? '' ) ) {
			unset( $state['ca'] );
			return true;
		}
		// A policy in force uses a strength that neither the list of strengths nor the policy itself
		// describes: nobody can tell what that policy asks for, so nothing is said about Conditional
		// Access. When the list was refused, that refusal is the reason shown.
		if ( $state['ca']['unknown'] ) {
			if ( 'ok' !== ( $unreadable['kind'] ?? 'ok' ) ) {
				$state['sources']['ca'] = $unreadable;
			}
			unset( $state['ca'] );
		}
		return true;
	}

	/**
	 * How many accounts each policy in force leaves out through its excluded groups, and how far
	 * legacy authentication is blocked: the two things about the policies that take more than one policy to tell.
	 */
	private function read_exclusions( array &$state, float $deadline ): bool {
		if ( ! isset( $state['ca'] ) ) {
			return true;
		}
		$left     = (array) $state['ca']['left'];
		$ids      = array_values( array_unique( array_merge( [], ...array_column( $left, 'groups' ) ) ) );
		$asked    = array_slice( $ids, 0, self::GROUPS );
		$requests = [];
		foreach ( $asked as $i => $group ) {
			$requests[] = [ 'id' => 'x' . $i, 'method' => 'GET', 'url' => '/groups/' . rawurlencode( $group ) . '/transitiveMembers/microsoft.graph.user?$count=true&$select=id&$top=' . self::EXCLUDED, 'headers' => self::EVENTUAL ];
		}
		$answers = $requests ? $this->fetch_batch( $state, '_exclusions', $requests ) : [];
		if ( null === $answers ) {
			return false;
		}
		// For each group: the accounts read from it, and how many it holds when that is more than were read.
		$held = [];
		foreach ( $asked as $i => $group ) {
			[ $answer, $failed ] = $this->answer_or_none( $state, $answers, 'x' . $i, 'directory' );
			if ( $failed ) {
				continue;
			}
			// A group that no longer exists (404) excludes nobody.
			$accounts = array_values( array_filter( array_map( static fn( $user ) => strtolower( (string) ( $user['id'] ?? '' ) ), (array) ( $answer['value'] ?? [] ) ) ) );
			$total    = is_int( $answer['@odata.count'] ?? null ) ? $answer['@odata.count'] : count( $accounts );
			$more     = ! empty( $answer['@odata.nextLink'] ) || $total > count( $accounts );
			$held[ $group ] = [ $accounts, $more ? max( $total, count( $accounts ) + 1 ) : 0 ];
		}
		if ( count( $ids ) > count( $asked ) ) {
			$this->source_partial( $state, 'directory' );
		}
		foreach ( $state['ca']['facts'] as $i => &$fact ) {
			$groups = (array) ( $left[ $i ]['groups'] ?? [] );
			if ( ! $groups ) {
				continue;
			}
			if ( array_diff( $groups, array_map( 'strval', array_keys( $held ) ) ) ) {
				continue; // one of the groups could not be read: "members" stays null, and the engine does not answer for this policy
			}
			$accounts = [];
			$largest  = 0;
			foreach ( $groups as $group ) {
				$accounts += array_fill_keys( $held[ $group ][0], true );
				$largest   = max( $largest, $held[ $group ][1] );
			}
			// An account the policy also excludes by name is one account, and is already counted there.
			$others = count( array_diff_key( $accounts, array_fill_keys( (array) ( $left[ $i ]['users'] ?? [] ), true ) ) );
			$fact['excluded']['members'] = max( $others, $largest );
		}
		unset( $fact );
		$state['facts']['ca']          = $state['ca']['facts'];
		// The same answer the Conditional Access report gives: the two screens cannot disagree.
		$state['facts']['legacyBlock'] = Conditional_Access::legacy_block( $state['ca']['blocking'] );
		unset( $state['ca'] );
		return true;
	}

	private function read_roles( array &$state, float $deadline ): bool {
		$state['admins'] ??= [ 'users' => [], 'groups' => [], 'apps' => [], 'active' => 0, 'role_groups' => [] ];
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
				if ( 'group' === $type ) {
					$state['admins']['role_groups'][ $id ] = true;
				}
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

	/** Who can activate a role in PIM. Only privileged roles count, and the whole list is read. */
	private function read_eligible( array &$state, float $deadline ): bool {
		$state['eligible'] ??= [ 'users' => [], 'groups' => [], 'count' => 0, 'role_groups' => [] ];
		$collect = static function ( array &$state, array $instance ): void {
			$role = strtolower( (string) ( $instance['roleDefinitionId'] ?? '' ) );
			$id   = strtolower( (string) ( $instance['principalId'] ?? '' ) );
			$type = strtolower( str_replace( '#microsoft.graph.', '', (string) ( $instance['principal']['@odata.type'] ?? '' ) ) );
			if ( '' === $id || ! Privileged::is_privileged_template( $role ) ) {
				return;
			}
			$state['eligible']['count']++;
			if ( 'group' === $type ) {
				$state['eligible']['role_groups'][ $id ] = true;
			}
			if ( Signals::GLOBAL_ADMIN === $role ) {
				$state['eligible'][ 'group' === $type ? 'groups' : 'users' ][ $id ] = true;
			}
		};
		if ( ! $this->optional_collection( $state, 'pim', 'eligibilities', '/v1.0/roleManagement/directory/roleEligibilityScheduleInstances?$expand=principal', $deadline, null, $collect ) ) {
			return false;
		}
		unset( $state['eligibilities'] );
		return true;
	}

	/**
	 * Global administrators: every account that holds the role or can activate it, each one counted
	 * once, whether the role comes directly or through a group, and how many come from the on-premises AD.
	 */
	private function read_admins( array &$state, float $deadline ): bool {
		if ( 'ok' !== ( $state['sources']['roles']['kind'] ?? '' ) ) {
			unset( $state['admins'], $state['eligible'] );
			return true;
		}
		$admins   = $state['admins'];
		$pim      = (string) ( $state['sources']['pim']['kind'] ?? '' );
		// A list of eligibilities that stopped halfway says nothing.
		$eligible = ( 'ok' === $pim ? (array) ( $state['eligible'] ?? [] ) : [] ) + [ 'users' => [], 'groups' => [], 'count' => 0, 'role_groups' => [] ];
		// Each account: true when it holds the role, false when it can only activate it.
		$holds    = array_fill_keys( array_keys( $eligible['users'] ), false );
		foreach ( array_keys( $admins['users'] ) as $id ) {
			$holds[ $id ] = true;
		}
		$direct   = array_map( 'strval', array_keys( $holds ) );
		$looked   = array_chunk( array_slice( $direct, 0, self::ADMINS ), 15 );
		$groups   = array_map( 'strval', array_keys( $admins['groups'] + $eligible['groups'] ) );
		$asked    = array_slice( $groups, 0, self::ADMIN_GROUPS );
		$requests = [];
		foreach ( $looked as $i => $chunk ) {
			$filter     = "id in ('" . implode( "','", $chunk ) . "')";
			$requests[] = [ 'id' => 'u' . $i, 'method' => 'GET', 'url' => '/users?$select=id,onPremisesSyncEnabled&$top=999&$filter=' . rawurlencode( $filter ) ];
		}
		foreach ( $asked as $i => $group ) {
			// The members themselves, not their number: somebody who is also a direct administrator is one account.
			$requests[] = [ 'id' => 'g' . $i, 'method' => 'GET', 'url' => '/groups/' . rawurlencode( $group ) . '/transitiveMembers/microsoft.graph.user?$count=true&$select=id,onPremisesSyncEnabled&$top=999', 'headers' => self::EVENTUAL ];
		}
		$answers = $requests ? $this->fetch_batch( $state, '_admins', $requests ) : [];
		if ( null === $answers ) {
			return false;
		}
		$synced   = [];
		// Members past the first page of a group are counted without being told apart.
		$beyond   = [ 'active' => 0, 'eligible' => 0 ];
		$complete = count( $groups ) <= count( $asked );
		$origins  = count( $direct ) <= self::ADMINS;
		foreach ( $looked as $i => $chunk ) {
			$answer = $this->batch_answer( $state, $answers, 'u' . $i, 'directory' );
			if ( null === $answer ) {
				$origins = false;
				continue;
			}
			foreach ( (array) ( $answer['value'] ?? [] ) as $user ) {
				$id = strtolower( (string) ( $user['id'] ?? '' ) );
				if ( ! empty( $user['onPremisesSyncEnabled'] ) && in_array( $id, $chunk, true ) ) {
					$synced[ $id ] = true;
				}
			}
		}
		foreach ( $asked as $i => $group ) {
			[ $answer, $failed ] = $this->answer_or_none( $state, $answers, 'g' . $i, 'directory' );
			if ( null === $answer ) {
				$complete = $complete && ! $failed; // a group that no longer exists gives the role to nobody
				continue;
			}
			$active  = isset( $admins['groups'][ $group ] );
			$members = (array) ( $answer['value'] ?? [] );
			foreach ( $members as $user ) {
				$id = strtolower( (string) ( $user['id'] ?? '' ) );
				if ( '' === $id ) {
					continue;
				}
				$holds[ $id ] = $active || ! empty( $holds[ $id ] );
				if ( ! empty( $user['onPremisesSyncEnabled'] ) ) {
					$synced[ $id ] = true;
				}
			}
			if ( ! empty( $answer['@odata.nextLink'] ) ) {
				$origins = false;
				if ( is_int( $answer['@odata.count'] ?? null ) ) {
					$beyond[ $active ? 'active' : 'eligible' ] += max( 0, $answer['@odata.count'] - count( $members ) );
				} else {
					$complete = false;
				}
			}
		}
		$roles = [
			'servicePrincipalsPrivileged' => count( $admins['apps'] ),
			'privilegedActive'           => $admins['active'],
			// Groups that hold a privileged role. Who can join them through PIM for Groups is not read:
			// the page says so instead of counting them as nobody.
			'privilegedGroups'           => count( $admins['role_groups'] + $eligible['role_groups'] ),
		];
		if ( 'ok' === $pim ) {
			$roles['privilegedEligible'] = (int) $eligible['count'];
		}
		if ( $complete ) {
			$roles['globalAdmins'] = count( $holds ) + $beyond['active'] + $beyond['eligible'];
			// Without the license there is no PIM in the tenant, and so nobody eligible.
			if ( 'ok' === $pim || 'license' === $pim ) {
				$roles['globalAdminsEligible'] = count( array_filter( $holds, static fn( $active ) => ! $active ) ) + $beyond['eligible'];
			}
		}
		if ( $complete && $origins ) {
			$roles['globalAdminsSynced'] = count( $synced );
		}
		if ( ! $complete || ! $origins ) {
			$this->source_partial( $state, 'directory' );
		}
		$state['facts']['roles'] = $roles;
		unset( $state['admins'], $state['eligible'] );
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

	/**
	 * Who holds an application permission that leads to administrator or that reads the mail or the
	 * files of everybody, in Microsoft Graph and in the APIs of Exchange Online and SharePoint Online.
	 */
	private function read_permissions( array &$state, float $deadline ): bool {
		$state['flagged'] ??= [];
		$collect = static function ( array &$state, array $assignment ): void {
			$kind = $state['app_roles'][ strtolower( (string) ( $assignment['appRoleId'] ?? '' ) ) ] ?? '';
			$id   = strtolower( (string) ( $assignment['principalId'] ?? '' ) );
			if ( '' !== $kind && '' !== $id && 'ServicePrincipal' === ( $assignment['principalType'] ?? '' ) ) {
				$state['flagged'][ $id ][ $kind ] = true;
			}
		};
		foreach ( array_keys( App_Security::APIS ) as $api ) {
			if ( isset( $state['apis_read'][ $api ] ) ) {
				continue;
			}
			$path = "/v1.0/servicePrincipals(appId='{$api}')";
			if ( ! isset( $state['app_roles'] ) ) {
				try {
					$answer = $this->graph->get( $path . '?$select=id,appRoles' );
				} catch ( Graph_Throttled $e ) {
					$this->pause_read( $state, $e->retry_after, $e->reason );
					return false;
				} catch ( Graph_Exception $e ) {
					if ( self::GRAPH !== $api && $e->resource_missing() ) {
						$state['apis_read'][ $api ] = true; // the tenant does not use that service
						continue;
					}
					$this->source_failed( $state, 'apps', $e );
					return true;
				}
				$state['app_roles'] = [];
				foreach ( (array) ( $answer['appRoles'] ?? [] ) as $role ) {
					$value = strtolower( (string) ( $role['value'] ?? '' ) );
					$kind  = match ( true ) {
						self::GRAPH === $api && in_array( $value, Signals::TIER0, true ) => 'tier0',
						in_array( $value, Signals::DATA, true ) => 'data',
						default => '',
					};
					if ( '' !== $kind ) {
						$state['app_roles'][ strtolower( (string) ( $role['id'] ?? '' ) ) ] = $kind;
					}
				}
			}
			if ( ! $this->optional_collection( $state, 'apps', 'assigned', $path . '/appRoleAssignedTo?$top=999', $deadline, null, $collect ) ) {
				return false;
			}
			unset( $state['assigned'], $state['app_roles'] );
			if ( 'ok' !== ( $state['sources']['apps']['kind'] ?? '' ) ) {
				break; // who holds what is not known in full: nothing is said of the applications
			}
			$state['apis_read'][ $api ] = true;
		}
		unset( $state['apis_read'] );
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

	/**
	 * Whose applications those are: the tenant's own, Microsoft's or somebody else's. One that could
	 * not be identified is counted as that, never as a finding without a name and never as nothing.
	 */
	private function read_owners( array &$state, float $deadline ): bool {
		// Asked before the first lookup only: a lookup that fails later is counted, and the rest goes on.
		if ( ! isset( $state['apps'] ) && 'ok' !== ( $state['sources']['apps']['kind'] ?? '' ) ) {
			unset( $state['flagged'] );
			return true;
		}
		$flagged         = (array) ( $state['flagged'] ?? [] );
		$ids             = array_map( 'strval', array_slice( array_keys( $flagged ), 0, self::OWNERS_MAX ) );
		$state['apps'] ??= [ 'at' => 0, 'tier0' => 0, 'tier0Names' => [], 'dataAccess' => 0, 'dataNames' => [], 'riskyGrants' => 0, 'unidentified' => 0 ];
		while ( $state['apps']['at'] < count( $ids ) ) {
			if ( $this->out_of_time( $deadline ) ) {
				return false;
			}
			$window   = array_slice( $ids, $state['apps']['at'], self::OWNERS );
			$requests = [];
			foreach ( $window as $id ) {
				$requests[] = [ 'id' => $id, 'method' => 'GET', 'url' => '/servicePrincipals/' . rawurlencode( $id ) . '?$select=id,displayName,appOwnerOrganizationId' ];
			}
			$answers = $this->fetch_batch( $state, '_owners', $requests );
			if ( null === $answers ) {
				return false;
			}
			$apps = &$state['apps'];
			foreach ( $window as $id ) {
				[ $app, $failed ] = $this->answer_or_none( $state, $answers, $id, 'apps' );
				if ( null === $app ) {
					$apps['unidentified'] += $failed ? 1 : 0; // answered 404: the application is gone, and so is what it could do
					continue;
				}
				$owner = strtolower( (string) ( $app['appOwnerOrganizationId'] ?? '' ) );
				$name  = (string) ( $app['displayName'] ?? '' );
				if ( in_array( $owner, App_Security::MICROSOFT, true ) ) {
					continue; // Microsoft's own services
				}
				$external = '' !== $owner && $owner !== $this->tenant_id;
				foreach ( [ [ 'tier0', 'tier0', 'tier0Names', true ], [ 'data', 'dataAccess', 'dataNames', $external ], [ 'grant', 'riskyGrants', '', $external ] ] as [ $kind, $count, $names, $applies ] ) {
					if ( empty( $flagged[ $id ][ $kind ] ) || ! $applies ) {
						continue;
					}
					$apps[ $count ]++;
					if ( '' !== $names && '' !== $name && count( $apps[ $names ] ) < 5 ) {
						$apps[ $names ][] = $name;
					}
				}
			}
			$apps['at'] += count( $window );
			unset( $apps );
		}
		$apps = $state['apps'];
		unset( $apps['at'] );
		if ( count( $flagged ) > count( $ids ) ) {
			$apps['unidentified'] += count( $flagged ) - count( $ids );
			$this->source_partial( $state, 'apps' );
		}
		$state['facts']['apps'] = $apps;
		unset( $state['flagged'], $state['apps'] );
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
			if ( ! $e->resource_missing() ) {
				// The certificate and the app tokens were read. Without this list, "no token is about to
				// expire" would be a guess: the engine is told that a part is missing.
				$this->source_failed( $state, 'intune', $e );
				$state['facts']['intune']['tokensUnread'] = true;
			}
			return true;
		}
		$tokens = (array) ( $answer['value'] ?? [] );
		$days   = array_filter( array_map( static fn( $token ) => self::days_until( $token['tokenExpirationDateTime'] ?? '' ), $tokens ), 'is_int' );
		$state['facts']['intune']['appleTokens'] += count( $tokens );
		if ( $days ) {
			$state['facts']['intune']['depMinDays'] = min( $days );
		}
		return true;
	}

	/** How many computers have their local administrator password in Windows LAPS. */
	private function read_laps( array &$state, float $deadline ): bool {
		if ( ! isset( $state['laps_count'] ) ) {
			// Microsoft Graph counts the list: one request, whatever the size of the tenant.
			try {
				$first = $this->graph->get( '/v1.0/directory/deviceLocalCredentials?$select=id&$top=1&$count=true', self::EVENTUAL );
			} catch ( Graph_Throttled $e ) {
				$this->pause_read( $state, $e->retry_after, $e->reason );
				return false;
			} catch ( Graph_Exception $e ) {
				if ( 400 !== $e->getCode() ) {
					$this->source_failed( $state, 'laps', $e );
					unset( $state['windows'] );
					return true;
				}
				$first = []; // the count itself was refused: the list is read page by page
			}
			if ( is_int( $first['@odata.count'] ?? null ) ) {
				$this->source_ok( $state, 'laps' );
				if ( 'ok' === ( $state['sources']['laps']['kind'] ?? '' ) && isset( $state['windows'] ) ) {
					$state['facts']['laps'] = [ 'devices' => $first['@odata.count'], 'windows' => $state['windows'] ];
				}
				unset( $state['windows'] );
				return true;
			}
			$state['laps_count'] = 0;
		}
		$collect = static function ( array &$state, array $device ): void {
			$state['laps_count']++;
		};
		if ( ! $this->optional_collection( $state, 'laps', 'laps', '/v1.0/directory/deviceLocalCredentials?$select=id&$top=999', $deadline, null, $collect, self::LAPS_PAGES ) ) {
			return false;
		}
		// With the list cut short the number would be too low: better to say nothing.
		if ( ! empty( $state['laps_capped'] ) ) {
			$this->source_partial( $state, 'laps' );
		} elseif ( 'ok' === ( $state['sources']['laps']['kind'] ?? '' ) && isset( $state['windows'] ) ) {
			$state['facts']['laps'] = [ 'devices' => $state['laps_count'], 'windows' => $state['windows'] ];
		}
		unset( $state['laps'], $state['laps_count'], $state['laps_capped'], $state['windows'] );
		return true;
	}

	/* ------------------------------------------------------------------ detection and response */

	/**
	 * Open incidents, the same ones the Defender screen counts: active, in progress and waiting for
	 * somebody to act. Microsoft Graph documents the filter for the first two states; the third is
	 * looked for among the incidents of the last 30 days.
	 */
	private function read_incidents( array &$state, float $deadline ): bool {
		$state['open'] ??= [ 'list' => 0, 'open' => 0, 'high' => 0, 'unassigned' => 0, 'stale' => 0, 'capped' => false, 'since' => gmdate( 'Y-m-d\T00:00:00\Z', time() - 30 * DAY_IN_SECONDS ) ];
		// "awaitingAction" joined the states after their sentinel: Microsoft documents the state, not that
		// every caller may filter by it. That list is tried and may be refused on its own; the incidents
		// of the period are looked through for the same state either way, each incident counted once.
		$lists = [ "status eq 'active'", "status eq 'inProgress'", "status eq 'awaitingAction'", 'createdDateTime ge ' . $state['open']['since'] ];
		while ( $state['open']['list'] < count( $lists ) ) {
			$list    = $state['open']['list'];
			$collect = static function ( array &$state, array $incident ) use ( $list ): void {
				if ( $list >= 2 ) {
					$id = (string) ( $incident['id'] ?? '' );
					// "unknownFutureValue" is how "awaitingAction" reaches a caller that did not ask for the newer states.
					if ( isset( $state['open']['ids'][ $id ] ) || ! in_array( (string) ( $incident['status'] ?? '' ), [ 'awaitingAction', 'unknownFutureValue' ], true ) ) {
						return;
					}
					$state['open']['ids'][ $id ] = 1;
				}
				$state['open']['open']++;
				$state['open']['high']       += 'high' === strtolower( (string) ( $incident['severity'] ?? '' ) ) ? 1 : 0;
				$state['open']['unassigned'] += '' === trim( (string) ( $incident['assignedTo'] ?? '' ) ) ? 1 : 0;
				$state['open']['stale']      += ( self::days_since( $incident['createdDateTime'] ?? '' ) ?? 0 ) > 7 ? 1 : 0;
			};
			$url = '/v1.0/security/incidents?$filter=' . rawurlencode( $lists[ $state['open']['list'] ] ) . '&$top=50';
			if ( ! $this->optional_collection( $state, 2 === $list ? '_awaiting' : 'defender', 'incidents', $url, $deadline, null, $collect, self::INCIDENT_PAGES ) ) {
				if ( 2 !== $list || ! Signals::gave_up( $state, 'awaiting' ) ) {
					return false;
				}
				unset( $state['incidents_next'], $state['incidents_pages'], $state['incidents_done'] ); // the next list starts at its own first page
			}
			$state['open']['capped'] = $state['open']['capped'] || ! empty( $state['incidents_capped'] );
			unset( $state['incidents'], $state['incidents_capped'], $state['sources']['_awaiting'] );
			if ( 'ok' !== ( $state['sources']['defender']['kind'] ?? '' ) ) {
				break; // refused once, it is not asked for again
			}
			$state['open']['list']++;
		}
		if ( 'ok' === ( $state['sources']['defender']['kind'] ?? '' ) ) {
			$open                       = $state['open'];
			$state['facts']['defender'] = [ 'incidentsOpen' => $open['open'], 'incidentsHigh' => $open['high'], 'incidentsUnassigned' => $open['unassigned'], 'incidentsStale' => $open['stale'], 'capped' => $open['capped'] ];
		}
		unset( $state['open'] );
		return true;
	}

	/** Simulations launched in the last 90 days. The filter on the date is tried first. */
	private function read_simulations( array &$state, float $deadline ): bool {
		$state['recent'] ??= 0;
		$collect = static function ( array &$state, array $simulation ): void {
			$ran  = in_array( strtolower( (string) ( $simulation['status'] ?? '' ) ), [ 'running', 'succeeded' ], true );
			$days = self::days_since( $simulation['launchDateTime'] ?? '' );
			if ( $ran && null !== $days && $days <= 90 ) {
				$state['recent']++;
			}
		};
		$filtered             = empty( $state['simulations_all'] );
		$state['sim_since'] ??= gmdate( 'Y-m-d\T00:00:00\Z', time() - 91 * DAY_IN_SECONDS );
		$url                  = '/v1.0/security/attackSimulation/simulations' . ( $filtered ? '?$filter=' . rawurlencode( 'launchDateTime ge ' . $state['sim_since'] ) : '' );
		if ( ! $this->optional_collection( $state, 'simulations', 'simulations', $url, $deadline, null, $collect, 5 ) ) {
			return false;
		}
		$problem = (array) ( $state['sources']['simulations'] ?? [] );
		if ( $filtered && 'ok' !== ( $problem['kind'] ?? '' ) && 400 === (int) ( $problem['status'] ?? 0 ) ) {
			// Microsoft Graph refused the filter: the list is read as it comes, and said to be cut short if it is.
			unset( $state['sources']['simulations'], $state['simulations'] );
			$state['simulations_all'] = true;
			$state['recent']          = 0;
			return $this->read_simulations( $state, $deadline );
		}
		if ( 'ok' === ( $problem['kind'] ?? '' ) ) {
			$state['facts']['simulations'] = [ 'last90' => $state['recent'], 'capped' => ! empty( $state['simulations_capped'] ) ];
		}
		unset( $state['recent'], $state['simulations'], $state['simulations_capped'], $state['simulations_all'], $state['sim_since'] );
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
			if ( '' === $address ) {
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

	/** The addresses from which enough different users failed to look like password spraying, the largest first. */
	private static function suspects( array $state ): array {
		$out = [];
		foreach ( (array) ( $state['attempts']['addresses'] ?? [] ) as $address => $entry ) {
			if ( count( $entry['u'] ) >= self::SPRAY_USERS ) {
				$out[ (string) $address ] = count( $entry['u'] );
			}
		}
		arsort( $out );
		return array_map( 'strval', array_keys( $out ) );
	}

	/** Whether the address is inside one of the ranges, written as CIDR in IPv4 or IPv6. */
	private static function inside( string $address, array $ranges ): bool {
		$packed = filter_var( $address, FILTER_VALIDATE_IP ) ? inet_pton( $address ) : false;
		if ( false === $packed ) {
			return false;
		}
		foreach ( $ranges as $range ) {
			[ $network, $bits ] = array_pad( explode( '/', (string) $range, 2 ), 2, '' );
			$base               = filter_var( $network, FILTER_VALIDATE_IP ) ? inet_pton( $network ) : false;
			if ( false === $base || strlen( $base ) !== strlen( $packed ) ) {
				continue;
			}
			$bits  = ctype_digit( $bits ) ? min( 8 * strlen( $base ), (int) $bits ) : 8 * strlen( $base );
			$whole = intdiv( $bits, 8 );
			$rest  = $bits % 8;
			if ( 0 !== strncmp( $packed, $base, $whole ) ) {
				continue;
			}
			if ( 0 === $rest || 0 === ( ( ord( $packed[ $whole ] ) ^ ord( $base[ $whole ] ) ) & ( ( 0xFF << ( 8 - $rest ) ) & 0xFF ) ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * The trusted places of the tenant: the exits of its own offices and of its VPN, where many
	 * accounts mistype a password every week. An address inside one of them is not an attacker.
	 */
	private function read_locations( array &$state, float $deadline ): bool {
		if ( 'ok' !== ( $state['sources']['signIns']['kind'] ?? '' ) || ! self::suspects( $state ) ) {
			return true;
		}
		$state['trusted'] ??= [];
		$collect = static function ( array &$state, array $location ): void {
			if ( empty( $location['isTrusted'] ) ) {
				return; // a list of countries has no such mark, and is never trusted
			}
			foreach ( (array) ( $location['ipRanges'] ?? [] ) as $range ) {
				$cidr = (string) ( $range['cidrAddress'] ?? '' );
				if ( '' !== $cidr && count( $state['trusted'] ) < 2000 ) {
					$state['trusted'][] = $cidr;
				}
			}
		};
		// A source of its own, which the page does not list: what it changes is said next to the addresses.
		if ( ! $this->optional_collection( $state, '_locations', 'places', '/v1.0/identity/conditionalAccess/namedLocations', $deadline, null, $collect, 10 ) ) {
			return false;
		}
		$state['attempts']['placesUnread'] = 'ok' !== ( $state['sources']['_locations']['kind'] ?? '' ) || ! empty( $state['places_capped'] );
		unset( $state['places'], $state['places_capped'], $state['sources']['_locations'] );
		return true;
	}

	/**
	 * Whether the largest suspects are also places where accounts sign in normally. An address that
	 * many different accounts enter through is an exit of the organization; one or two successes
	 * from an address that failed against many are the opposite, and the page says so.
	 */
	private function read_successes( array &$state, float $deadline ): bool {
		if ( 'ok' !== ( $state['sources']['signIns']['kind'] ?? '' ) ) {
			return true;
		}
		$trusted = (array) ( $state['trusted'] ?? [] );
		$asked   = array_slice( array_values( array_filter( self::suspects( $state ), static fn( $address ) => false !== filter_var( $address, FILTER_VALIDATE_IP ) && ! self::inside( $address, $trusted ) ) ), 0, self::CHECKED );
		$state['attempts']['checked'] ??= 0;
		while ( $state['attempts']['checked'] < count( $asked ) ) {
			if ( $this->out_of_time( $deadline ) ) {
				return false;
			}
			$address = $asked[ $state['attempts']['checked'] ];
			$filter  = 'createdDateTime ge ' . $state['since'] . " and ipAddress eq '" . $address . "' and status/errorCode eq 0";
			try {
				$answer = $this->graph->get( '/v1.0/auditLogs/signIns?$top=' . self::SUCCESSES . '&$filter=' . rawurlencode( $filter ) );
			} catch ( Graph_Throttled $e ) {
				$this->pause_read( $state, $e->retry_after, $e->reason );
				if ( ! Signals::gave_up( $state, 'successes' ) ) {
					return false;
				}
				$answer = null; // asked twice and not answered: not checked
			} catch ( Graph_Exception $e ) {
				if ( 'j365_token' === $e->graph_code() ) {
					throw $e;
				}
				$answer = null; // not checked: the address stays a suspect, and the page says it was not checked
			}
			unset( $state['tries']['successes'] ); // the next address has its own two tries
			if ( null !== $answer ) {
				$users = [];
				foreach ( (array) ( $answer['value'] ?? [] ) as $event ) {
					$users[ md5( strtolower( (string) ( $event['userId'] ?? $event['userPrincipalName'] ?? '' ) ) ) ] = true;
				}
				$state['attempts']['addresses'][ $address ]['ok'] = count( $users );
			}
			$state['attempts']['checked']++;
		}
		return true;
	}

	/* ------------------------------------------------------------------ the report */

	public function finalize( array $state, array $params ): array {
		$facts   = (array) ( $state['facts'] ?? [] );
		$sources = (array) ( $state['sources'] ?? [] );
		$out     = [ 'signIns' => null ];

		if ( 'ok' === ( $sources['signIns']['kind'] ?? '' ) && isset( $state['attempts'] ) ) {
			$seen      = $state['attempts'];
			$trusted   = (array) ( $state['trusted'] ?? [] );
			$addresses = [];
			foreach ( $seen['addresses'] as $address => $entry ) {
				$users   = count( $entry['u'] );
				$suspect = $users >= self::SPRAY_USERS;
				$inside  = $suspect && self::inside( (string) $address, $trusted );
				// Accounts that signed in normally from there, when that was looked up.
				$signed  = isset( $entry['ok'] ) ? (int) $entry['ok'] : null;
				$exit    = null !== $signed && $signed >= self::SPRAY_USERS;
				$addresses[] = [
					'address'  => (string) $address,
					'country'  => $entry['c'],
					'attempts' => $entry['n'],
					'users'    => $users,
					'trusted'  => $inside,
					'signedIn' => $signed,
					'spray'    => $suspect && ! $inside && ! $exit,
				];
			}
			usort( $addresses, static fn( $a, $b ) => [ $b['users'], $b['attempts'] ] <=> [ $a['users'], $a['attempts'] ] );
			$spray = array_values( array_filter( $addresses, static fn( $a ) => $a['spray'] ) );
			$days  = [];
			for ( $i = self::DAYS - 1; $i >= 0; $i-- ) {
				$day    = gmdate( 'Y-m-d', time() - $i * DAY_IN_SECONDS );
				$days[] = [ 'date' => $day, 'failures' => (int) ( $seen['days'][ $day ]['failures'] ?? 0 ), 'lockouts' => (int) ( $seen['days'][ $day ]['lockouts'] ?? 0 ) ];
			}
			arsort( $seen['apps'] );
			$apps = [];
			foreach ( array_slice( $seen['apps'], 0, 8, true ) as $app => $count ) {
				$apps[] = [ 'app' => (string) $app, 'attempts' => $count ];
			}
			// The largest addresses, and every one the report accuses: the number above the table opens them all.
			$shown = array_slice( $addresses, 0, 15 );
			foreach ( array_slice( $addresses, 15 ) as $address ) {
				if ( $address['spray'] && count( $shown ) < 100 ) {
					$shown[] = $address;
				}
			}
			$facts['signIns'] = [
				'days'            => self::DAYS,
				'invalidPassword' => $seen['failures'],
				'lockouts'        => $seen['lockouts'],
				'sprayIps'        => count( $spray ),
				'sprayTopUsers'   => $spray[0]['users'] ?? 0,
				// The sample was cut short: finding no address in it does not clear the tenant.
				'capped'          => (bool) $seen['capped'],
			];
			$out['signIns']   = $facts['signIns'] + [
				'byDay'        => $days,
				'addresses'    => $shown,
				'apps'         => $apps,
				'threshold'    => self::SPRAY_USERS,
				// How many of the largest suspects had their successful sign-ins looked up.
				'checked'      => self::CHECKED,
				'placesUnread' => ! empty( $seen['placesUnread'] ),
			];
		}

		$expected = [ 'ca', 'mfa', 'authMethods', 'roles', 'pim', 'riskyUsers', 'authorization', 'domains', 'sync', 'apps', 'intune', 'laps', 'sharepoint', 'defender', 'secureScore', 'simulations', 'signIns' ];
		// The accounts behind groups and roles are looked up only when a policy or a role points at them.
		if ( isset( $sources['directory'] ) ) {
			$expected[] = 'directory';
		}
		$out['facts']   = $facts;
		$out['sources'] = Signals::sources( $sources, $expected );
		// A cloud-only tenant has no synchronization to read.
		if ( false === ( $facts['org']['hybrid'] ?? null ) ) {
			unset( $out['sources']['sync'] );
		}
		$out['_meta'] = [ 'rows' => count( $facts ) ];
		return $out;
	}
}
