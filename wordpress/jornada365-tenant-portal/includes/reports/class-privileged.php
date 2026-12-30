<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Privileged access: active (standing) vs PIM-eligible role assignments, resolved to
 * principals and roles, flagging standing admins and admins without MFA. What could not be read
 * stays unread in the summary (null) with its reason: a missing role is not a missing license.
 */
final class Privileged extends Report_Base {

	use Group_Members;

	/**
	 * Built-in roles carrying the PRIVILEGED label in Microsoft Entra (template IDs from
	 * learn.microsoft.com/entra/identity/role-based-access-control/permissions-reference).
	 * unifiedRoleDefinition.isPrivileged (v1.0) also classifies custom roles. It is null when Microsoft
	 * has no classification to give, and then this list is what answers.
	 */
	private const PRIVILEGED = [
		'db506228-d27e-4b7d-95e5-295956d6615f' => 'Agent ID Administrator',
		'd2562ede-74db-457e-a7b6-544e236ebb61' => 'AI Administrator',
		'1fe13547-53f6-408d-ac04-7f8eed167b38' => 'AI Reader',
		'9b895d92-2cd3-44c7-9d02-a6ac2d5ea5c3' => 'Application Administrator',
		'cf1c38e5-3621-4004-a7cb-879624dced7c' => 'Application Developer',
		'ecb2c6bf-0ab6-418e-bd87-7986f8d63bbe' => 'Attribute Provisioning Administrator',
		'422218e4-db15-4ef9-bbe0-8afb41546d79' => 'Attribute Provisioning Reader',
		'c4e39bd9-1100-46d3-8c65-fb160da0071f' => 'Authentication Administrator',
		'25a516ed-2fa0-40ea-a2d0-12923a21473a' => 'Authentication Extensibility Administrator',
		'0b00bede-4072-4d22-b441-e7df02a1ef63' => 'Authentication Extensibility Password Administrator',
		'aaf43236-0c0d-4d5f-883a-6955382ac081' => 'B2C IEF Keyset Administrator',
		'158c047a-c907-4556-b7ef-446551a6b5f7' => 'Cloud Application Administrator',
		'7698a772-787b-4ac8-901f-60d6b08affd2' => 'Cloud Device Administrator',
		'b1be1c3e-b65d-4f19-8427-f6fa0d97feb9' => 'Conditional Access Administrator',
		'9360feb5-f418-4baa-8175-e2a00bac4301' => 'Directory Writers',
		'8329153b-31d0-4727-b945-745eb3bc5f31' => 'Domain Name Administrator',
		'58f930cc-fcf4-4152-852c-1d7dbf502139' => 'Entra SOC Identity Responder',
		'be2f45a1-457d-42af-a067-6ec1fa63bc45' => 'External Identity Provider Administrator',
		'62e90394-69f5-4237-9190-012177145e10' => 'Global Administrator',
		'f2ef992c-3afb-46b9-b7cf-a126ee74c451' => 'Global Reader',
		'729827e3-9c14-49f7-bb1b-9608f156bbb8' => 'Helpdesk Administrator',
		'8ac3fc64-6eca-42ea-9e69-59f4c7b60eb2' => 'Hybrid Identity Administrator',
		'45d8d3c5-c802-45c6-b32a-1d70b5e1e86e' => 'Identity Governance Administrator',
		'3a2c62db-5318-420d-8d74-23affee5d9d5' => 'Intune Administrator',
		'59d46f88-662b-457b-bceb-5c3809e5908f' => 'Lifecycle Workflows Administrator',
		'4ba39ca4-527c-499a-b93d-d9b492c50246' => 'Partner Tier1 Support',
		'e00e864a-17c5-4a4b-9c06-f5b95a8d5bd8' => 'Partner Tier2 Support',
		'966707d0-3269-4727-9be2-8c3a10f19b9d' => 'Password Administrator',
		'7be44c8a-adaf-4e2a-84d6-ab2649e08a13' => 'Privileged Authentication Administrator',
		'e8611ab8-c189-46e8-94e1-60213ab1f814' => 'Privileged Role Administrator',
		'194ae4cb-b126-40b2-bd5b-6091b380977d' => 'Security Administrator',
		'5f2222b1-57c3-48ba-8ad5-d4759f1fde6f' => 'Security Operator',
		'5d6b6bb7-de71-4623-b4af-96380a352509' => 'Security Reader',
		'1981f584-96e9-4a6f-95b0-f522373f8fae' => 'Tenant Governance Administrator',
		'fe930be7-5e62-47db-91af-98c3a49a38b1' => 'User Administrator',
	];

	public static function is_privileged_template( string $id ): bool {
		return isset( self::PRIVILEGED[ strtolower( $id ) ] );
	}

	/**
	 * What the page is told when a read is refused, by Report_Base::refusal(). The roles are the ones
	 * Microsoft Learn lists for delegated access to each read.
	 */
	private const PIM_UNREAD = [
		'license'     => 'PIM indisponível neste tenant (requer Entra ID P2 ou Governance) — exibindo as atribuições diretas.',
		// A refusal without a code of its own does not say which requirement is missing: both are named.
		'access'      => 'O Microsoft Graph recusou a leitura do PIM. Além da licença (Entra ID P2 ou Entra ID Governance), no acesso delegado a sua conta precisa de uma função que o leia, como Global Reader, Security Reader, Security Operator, Security Administrator ou Privileged Role Administrator. O relatório mostra as atribuições ativas sem dizer quais são permanentes e não inclui quem é apenas elegível.',
		'unavailable' => 'O Microsoft Graph não entregou as atribuições do PIM. O relatório mostra as atribuições ativas sem dizer quais são permanentes e não inclui quem é apenas elegível.',
	];
	private const ELIGIBLE_UNREAD = [
		'license'     => 'As atribuições elegíveis não foram lidas: o PIM requer Entra ID P2 ou Entra ID Governance.',
		'access'      => 'As atribuições elegíveis não foram lidas: o Microsoft Graph recusou o acesso ao PIM. No acesso delegado, a sua conta precisa de uma função que o leia, como Global Reader, Security Reader, Security Operator, Security Administrator ou Privileged Role Administrator.',
		'unavailable' => 'As atribuições elegíveis (PIM) não foram lidas. Quem é apenas elegível a uma função não aparece neste relatório.',
	];
	private const MFA_UNREAD = [
		'license'     => 'O registro de MFA dos administradores não foi lido: este relatório da Microsoft requer Entra ID P1 ou P2.',
		'access'      => 'O registro de MFA dos administradores não foi lido: o Microsoft Graph recusou o acesso. No acesso delegado, a sua conta precisa de uma função que leia esse relatório, como Reports Reader, Security Reader, Security Administrator ou Global Reader.',
		'unavailable' => 'O registro de MFA de parte dos administradores não foi lido; a coluna MFA mostra um travessão para quem ficou sem resposta. A Microsoft não fornece esse registro para contas desabilitadas.',
	];

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'active' => [], 'eligible' => [], 'roles' => [], 'principals' => [], 'pim' => true, 'pim_issue' => '', 'eligible_issue' => '' ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			// Role definitions (built-in + custom). For built-in roles id == templateId.
			try {
				$done = $this->fetch_collection( $state, 'role_definitions', '/v1.0/roleManagement/directory/roleDefinitions?$select=id,displayName,isBuiltIn,templateId' . ( empty( $state['plain_definitions'] ) ? ',isPrivileged' : '' ), $deadline );
			} catch ( Graph_Exception $e ) {
				// A cloud that does not know isPrivileged yet refuses the $select: the documented list still answers.
				if ( 400 !== $e->getCode() || ! empty( $state['plain_definitions'] ) || ! empty( $state['role_definitions'] ) ) {
					throw $e;
				}
				$state['plain_definitions'] = true;
				unset( $state['role_definitions'], $state['role_definitions_next'], $state['role_definitions_done'] );
				$done = false;
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['role_definitions'] ?? [] ), 'total' => 0, 'done' => false, 'message' => 'Carregando definições de funções…' ];
			}
			foreach ( $state['role_definitions'] as $d ) {
				$id  = strtolower( (string) $d['id'] );
				$tpl = strtolower( (string) ( $d['templateId'] ?? '' ) );
				$state['roles'][ $id ] = [
					'name'       => (string) $d['displayName'],
					'builtIn'    => (bool) ( $d['isBuiltIn'] ?? true ),
					// Either source is enough: a role is never shown as less sensitive than one of them says.
					'privileged' => true === ( $d['isPrivileged'] ?? null ) || self::is_privileged_template( $id ) || ( '' !== $tpl && self::is_privileged_template( $tpl ) ),
				];
			}
			unset( $state['role_definitions'], $state['role_definitions_next'], $state['role_definitions_done'], $state['plain_definitions'] );
			$state['phase'] = 1;
		}

		if ( 1 === $state['phase'] ) {
			// Active assignments. PIM schedule instances need Entra ID P2/Governance and a role that reads
			// PIM. Without them the plain role assignments are read: all permanent when the tenant has no
			// PIM, of unknown duration when it is the account that cannot read it.
			$pim    = (bool) $state['pim'];
			$source = $pim ? 'active' : ( 'license' === ( $state['pim_issue'] ?? 'license' ) ? 'direct' : 'unread' );
			try {
				$done = $this->fetch_collection( $state, 'active', '/v1.0/roleManagement/directory/' . ( $pim ? 'roleAssignmentScheduleInstances' : 'roleAssignments' ) . '?$expand=principal', $deadline, [], fn( $a ) => $this->map_assignment( $a, $source ) );
			} catch ( Graph_Exception $e ) {
				if ( ! $pim || ! empty( $state['active'] ) || ! ( $e->is_license_gate() || $e->is_forbidden() || 400 === $e->getCode() ) ) {
					throw $e;
				}
				$state['pim']       = false;
				$state['pim_issue'] = self::refusal( $e );
				$this->warn( $state, self::PIM_UNREAD[ $state['pim_issue'] ] );
				$state['active'] = [];
				unset( $state['active_next'], $state['active_done'] );
				return [ 'state' => $state, 'progress' => 0, 'total' => 0, 'done' => false, 'message' => 'Atribuições de funções…' ];
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['active'] ), 'total' => 0, 'done' => false, 'message' => 'Atribuições ativas…' ];
			}
			$state['phase'] = $state['pim'] ? 2 : 3;
		}

		if ( 2 === $state['phase'] ) {
			// PIM-eligible assignments.
			try {
				$done = $this->fetch_collection( $state, 'eligible', '/v1.0/roleManagement/directory/roleEligibilityScheduleInstances?$expand=principal', $deadline, [], fn( $a ) => $this->map_assignment( $a, 'eligible' ) );
			} catch ( Graph_Exception $e ) {
				if ( 'j365_token' === $e->graph_code() ) {
					throw $e;
				}
				// Part of a list would read as the whole of it: what was not read stays unread.
				$state['eligible_issue'] = self::refusal( $e );
				$this->warn( $state, self::ELIGIBLE_UNREAD[ $state['eligible_issue'] ] );
				$state['eligible'] = [];
				$done              = true;
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['eligible'] ), 'total' => 0, 'done' => false, 'message' => 'Atribuições elegíveis…' ];
			}
			$state['phase'] = 3;
		}

		if ( 3 === $state['phase'] ) {
			$groups = [];
			foreach ( array_merge( $state['active'], $state['eligible'] ) as $a ) {
				if ( 'group' === $a['principalType'] ) {
					$groups[ $a['principalId'] ] = true;
				}
			}
			if ( ! $this->read_group_members( $state, array_keys( $groups ), $deadline ) ) {
				return [ 'state' => $state, 'progress' => count( $state['group_members'] ), 'total' => count( $groups ), 'done' => false, 'message' => 'Lendo os membros dos grupos com funções…' ];
			}
			foreach ( [ 'active', 'eligible' ] as $bucket ) {
				$state[ $bucket ] = self::with_members( $state[ $bucket ], $state['group_members'] );
			}
			$state['groups'] = count( $groups );
			unset( $state['group_members'] );
			$state['phase'] = 4;
		}

		if ( 4 === $state['phase'] ) {
			if ( ! $this->read_mfa_registrations( $state, $deadline ) ) {
				return [ 'state' => $state, 'progress' => $state['mfa_offset'], 'total' => count( $state['mfa_targets'] ), 'done' => false, 'message' => 'Verificando MFA dos usuários com atribuições…' ];
			}
			$state['phase'] = 5;
		}

		return [ 'state' => $state, 'progress' => count( $state['active'] ) + count( $state['eligible'] ), 'total' => count( $state['active'] ) + count( $state['eligible'] ), 'done' => true, 'message' => 'Concluído' ];
	}

	/**
	 * Replaces a group with the people in it, who are the ones holding the role. A group stays in the
	 * list only when nobody is known inside it.
	 */
	private static function with_members( array $assignments, array $members ): array {
		$out = [];
		foreach ( $assignments as $a ) {
			$inside = 'group' === $a['principalType'] ? ( $members[ $a['principalId'] ] ?? [] ) : [];
			if ( ! $inside ) {
				$out[] = $a + [ 'via' => '' ];
			}
			foreach ( $inside as $member ) {
				$out[] = array_merge( $a, $member, [ 'via' => $a['name'] ] );
			}
		}
		return $out;
	}

	/**
	 * Only fetch registrations for the distinct users this report will include. Somebody left without
	 * an answer stays out of $state['mfa'], and the summary then says the reading is partial.
	 */
	private function read_mfa_registrations( array &$state, float $deadline ): bool {
		if ( ! isset( $state['mfa_targets'] ) ) {
			$targets = [];
			foreach ( [ 'active', 'eligible' ] as $bucket ) {
				foreach ( $state[ $bucket ] as $assignment ) {
					$principal = $assignment['principalId'];
					if ( 'user' === $assignment['principalType']
						&& preg_match( '/\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/i', $principal ) ) {
						$targets[ $principal ] = true;
					}
				}
			}
			$state['mfa_targets'] = array_keys( $targets );
			$state['mfa_offset']  = 0;
			$state['mfa']         = [];
		}

		$total = count( $state['mfa_targets'] );
		while ( $state['mfa_offset'] < $total && ! $this->out_of_time( $deadline ) ) {
			$targets = array_slice( $state['mfa_targets'], $state['mfa_offset'], 20 );
			$requests = array_map( static fn( $id ) => [ 'id' => $id, 'method' => 'GET', 'url' => '/reports/authenticationMethods/userRegistrationDetails/' . $id ], $targets );
			try {
				$responses = $this->fetch_batch( $state, '_privileged_mfa_batch', $requests );
			} catch ( Graph_Exception $e ) {
				if ( 'j365_token' === $e->graph_code() ) {
					throw $e;
				}
				$this->warn( $state, self::MFA_UNREAD[ self::refusal( $e ) ] );
				return true;
			}
			if ( null === $responses ) {
				return false;
			}
			$refused = null;
			foreach ( $responses as $id => $response ) {
				$body = $response['body'] ?? null;
				if ( 200 === $response['status'] && isset( $body['isMfaRegistered'] ) && is_bool( $body['isMfaRegistered'] ) ) {
					$state['mfa'][ $id ] = $body['isMfaRegistered'];
				} elseif ( 403 === $response['status'] ) {
					$error   = (array) ( $body['error'] ?? [] );
					$refused = self::refusal( new Graph_Exception( (string) ( $error['message'] ?? '' ), 403, (string) ( $error['code'] ?? '' ) ) );
				}
			}
			if ( null !== $refused ) {
				// The same answer waits for everybody else: one refusal ends the reading.
				$this->warn( $state, self::MFA_UNREAD[ $refused ] );
				return true;
			}
			$state['mfa_offset'] += count( $targets );
		}
		if ( $state['mfa_offset'] >= $total && count( $state['mfa'] ) < $total ) {
			$this->warn( $state, self::MFA_UNREAD['unavailable'] );
		}
		return $state['mfa_offset'] >= $total;
	}

	/**
	 * Permanente = assigned with no end date; Temporário = assigned with an end; Ativado = PIM just-in-time.
	 * A tenant without PIM has only permanent assignments ("direct"). Where PIM exists and the account
	 * cannot read it ("unread"), an assignment is only known to be active.
	 */
	private static function kind_of( array $a, string $source ): string {
		if ( 'eligible' === $source ) {
			return 'Elegível (PIM)';
		}
		if ( 'unread' === $source ) {
			return 'Ativa (duração não lida)';
		}
		if ( 'Activated' === (string) ( $a['assignmentType'] ?? '' ) ) {
			return 'Ativado (PIM)';
		}
		return empty( $a['endDateTime'] ) ? 'Permanente' : 'Temporário';
	}

	private function map_assignment( array $a, string $source ): array {
		$p    = $a['principal'] ?? [];
		$type = str_replace( '#microsoft.graph.', '', (string) ( $p['@odata.type'] ?? '' ) );
		return [
			'kind'         => self::kind_of( $a, $source ),
			'source'       => 'eligible' === $source ? 'eligible' : 'active',
			'roleId'       => strtolower( (string) ( $a['roleDefinitionId'] ?? '' ) ),
			'principalId'  => strtolower( (string) ( $a['principalId'] ?? ( $p['id'] ?? '' ) ) ),
			'principalType' => $type ?: 'unknown',
			'name'         => (string) ( $p['displayName'] ?? '' ),
			'upn'          => (string) ( $p['userPrincipalName'] ?? '' ),
			'start'        => (string) ( $a['startDateTime'] ?? '' ),
			'end'          => (string) ( $a['endDateTime'] ?? '' ),
			'memberType'   => (string) ( $a['memberType'] ?? '' ),
			'scope'        => (string) ( $a['directoryScopeId'] ?? '/' ),
		];
	}

	public function finalize( array $state, array $params ): array {
		$roles = $state['roles'] ?? [];
		$mfa   = $state['mfa'] ?? [];
		$rows  = [];
		$pim   = (bool) ( $state['pim'] ?? false );
		// Why the schedules of PIM were not read, and why the eligible assignments were not: '' when they were.
		$pim_issue      = $pim ? '' : (string) ( ( $state['pim_issue'] ?? '' ) ?: 'license' );
		$eligible_issue = $pim ? (string) ( $state['eligible_issue'] ?? '' ) : $pim_issue;
		$summary = [
			'active' => 0, 'eligible' => 0, 'standing' => 0, 'activated' => 0, 'standingPrivileged' => 0, 'adminsNoMfa' => 0, 'mfaTargets' => 0, 'mfaChecked' => 0,
			'uniquePrincipals' => 0, 'groupsAssigned' => 0, 'spAssigned' => 0, 'globalAdmins' => 0, 'globalAdminsEligible' => 0,
			'pim' => $pim, 'pimIssue' => $pim_issue, 'eligibleIssue' => $eligible_issue, 'byRole' => [],
		];
		$no_mfa  = [];
		$seen    = [];
		$global  = [];
		$waiting = []; // people who can activate Global Administrator
		$people  = []; // the users whose MFA registration this report asks for

		foreach ( array_merge( $state['active'] ?? [], $state['eligible'] ?? [] ) as $a ) {
			$role            = $roles[ $a['roleId'] ] ?? [ 'name' => $a['roleId'], 'privileged' => self::is_privileged_template( $a['roleId'] ) ];
			$is_user         = 'user' === $a['principalType'];
			$mfaReg          = $is_user ? ( $mfa[ $a['principalId'] ] ?? null ) : null;
			$standing        = 'Permanente' === $a['kind'];
			$eligible        = 'eligible' === ( $a['source'] ?? '' ) || 'Elegível (PIM)' === $a['kind'];
			$rows[]          = array_merge( $a, [
				'role'       => $role['name'],
				'privileged' => $role['privileged'],
				'mfa'        => $mfaReg,
			] );

			$summary[ $eligible ? 'eligible' : 'active' ]++;
			if ( $standing ) {
				$summary['standing']++;
			}
			if ( 'Ativado (PIM)' === $a['kind'] ) {
				$summary['activated']++;
			}
			if ( $standing && $role['privileged'] ) {
				$summary['standingPrivileged']++;
			}
			if ( '62e90394-69f5-4237-9190-012177145e10' === $a['roleId'] ) {
				if ( $eligible ) {
					$waiting[ $a['principalId'] ] = true;
				} else {
					$global[ $a['principalId'] ] = true;
				}
			}
			if ( $is_user && preg_match( '/\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/i', $a['principalId'] ) ) {
				$people[ $a['principalId'] ] = true;
			}
			if ( $is_user && false === $mfaReg && ! isset( $no_mfa[ $a['principalId'] ] ) ) {
				$no_mfa[ $a['principalId'] ] = true; // count people, not assignments
				$summary['adminsNoMfa']++;
			}
			$summary['spAssigned']     += 'servicePrincipal' === $a['principalType'] ? 1 : 0;
			$seen[ $a['principalId'] ] = true;
			$summary['byRole'][ $role['name'] ] = ( $summary['byRole'][ $role['name'] ] ?? 0 ) + 1;
		}
		$summary['uniquePrincipals'] = count( $seen );
		$summary['globalAdmins']     = count( $global );
		$summary['groupsAssigned']   = $state['groups'] ?? 0;
		// Somebody who already holds the role is not counted again as able to activate it.
		$summary['globalAdminsEligible'] = count( array_diff_key( $waiting, $global ) );
		$summary['mfaTargets']           = count( $people );
		$summary['mfaChecked']           = count( array_intersect_key( $people, $mfa ) );
		// A zero is only true when everybody was read. A known case is still shown when the reading is partial.
		if ( 0 === $summary['adminsNoMfa'] && $summary['mfaChecked'] < $summary['mfaTargets'] ) {
			$summary['adminsNoMfa'] = null;
		}
		if ( '' !== $eligible_issue ) {
			$summary['eligible']             = null;
			$summary['globalAdminsEligible'] = null;
		}
		// Plain role assignments do not say which ones are permanent when PIM exists and was not read.
		if ( ! $pim && 'license' !== $pim_issue ) {
			$summary['standing']           = null;
			$summary['activated']          = null;
			$summary['standingPrivileged'] = null;
		}
		arsort( $summary['byRole'] );
		usort( $rows, fn( $a, $b ) => [ $b['privileged'], $a['kind'] ] <=> [ $a['privileged'], $b['kind'] ] ?: strcmp( $a['role'], $b['role'] ) );

		return [ 'rows' => $rows, 'summary' => $summary, '_meta' => [ 'rows' => count( $rows ) ] ];
	}
}
