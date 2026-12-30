<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Row_Store;
use J365TP\Sku_Catalog;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Identity report: every user with sign-in activity, license, sync source and admin roles.
 * The "inactive accounts (X days)" view is derived from this dataset in the UI.
 */
final class Identity extends Report_Base {

	use Group_Members;

	private const USER_SELECT = 'id,displayName,userPrincipalName,mail,userType,accountEnabled,createdDateTime,onPremisesSyncEnabled,onPremisesLastSyncDateTime,assignedLicenses,jobTitle,department,companyName,externalUserState,lastPasswordChangeDateTime,usageLocation';

	public function normalize_params( array $params ): array {
		return [];
	}

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'premium' => true, 'skus' => [], 'users' => new Row_Store() ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		// Phase 0: SKU catalog.
		if ( 0 === $state['phase'] ) {
			try {
				if ( ! $this->fetch_skus( $state, $deadline ) ) {
					return [ 'state' => $state, 'progress' => 0, 'total' => 0, 'done' => false, 'message' => 'Carregando licenças…' ];
				}
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Licenças', $e );
			}
			$state['phase'] = 1;
		}

		// Phase 1: users (with signInActivity when licensed).
		if ( 1 === $state['phase'] ) {
			$select = self::USER_SELECT . ( $state['premium'] ? ',signInActivity' : '' );
			$top    = $state['premium'] ? 500 : 999;
			$url    = '/v1.0/users?$select=' . $select . '&$top=' . $top;
			try {
				// Save after at most two pages so a disconnected PHP worker has little work to replay.
				$done = $this->fetch_collection( $state, 'users', $url, $deadline, [], [ $this, 'map_user' ], null, 2 );
			} catch ( Graph_Exception $e ) {
				if ( $state['premium'] && ( $e->is_license_gate() || $e->is_forbidden() || 400 === $e->getCode() ) && 0 === count( $state['users'] ) ) {
					$this->warn( $state, 'Atividade de login (signInActivity) indisponível: requer Microsoft Entra ID P1/P2 e AuditLog.Read.All. Relatório de inatividade ficará vazio.' );
					$state['premium'] = false;
					unset( $state['users_next'], $state['users_done'] );
					return [ 'state' => $state, 'progress' => 0, 'total' => 0, 'done' => false, 'message' => 'Repetindo sem signInActivity…' ];
				}
				throw $e;
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['users'] ), 'total' => 0, 'done' => false, 'message' => sprintf( '%d usuários carregados…', count( $state['users'] ) ) ];
			}
			$state['phase'] = 2;
		}

		// Phase 2: directory roles, active and eligible (PIM), given to people or to their groups.
		// directoryRoles?$expand=members is capped at 20 members per role without nextLink, so it is
		// only a fallback.
		if ( 2 === $state['phase'] ) {
			$admins   = [];
			$eligible = [];
			if ( empty( $state['legacy_roles'] ) ) {
				$more = [ 'state' => null, 'progress' => count( $state['users'] ), 'total' => 0, 'done' => false, 'message' => 'Carregando atribuições de funções…' ];
				$map  = static fn( array $a ): array => [
					'role'  => strtolower( (string) ( $a['roleDefinitionId'] ?? '' ) ),
					'who'   => strtolower( (string) ( $a['principalId'] ?? '' ) ),
					'group' => '#microsoft.graph.group' === ( $a['principal']['@odata.type'] ?? '' ),
				];
				try {
					if ( ! $this->fetch_collection( $state, 'role_definitions', '/v1.0/roleManagement/directory/roleDefinitions?$select=id,displayName', $deadline )
						|| ! $this->fetch_collection( $state, 'role_assignments', '/v1.0/roleManagement/directory/roleAssignments?$expand=principal', $deadline, [], $map ) ) {
						return array_merge( $more, [ 'state' => $state ] );
					}
				} catch ( Graph_Exception $e ) {
					if ( 'j365_token' === $e->graph_code() ) {
						throw $e;
					}
					$state['legacy_roles'] = true;
				}
			}
			if ( empty( $state['legacy_roles'] ) ) {
				try {
					if ( ! $this->fetch_collection( $state, 'role_eligible', '/v1.0/roleManagement/directory/roleEligibilityScheduleInstances?$expand=principal', $deadline, [], $map ) ) {
						return array_merge( $more, [ 'state' => $state ] );
					}
				} catch ( Graph_Exception $e ) {
					if ( 'j365_token' === $e->graph_code() ) {
						throw $e;
					}
					$state['role_eligible_done'] = true; // no PIM without Entra ID P2; the privileged access report says so
				}
				$groups = [];
				foreach ( array_merge( $state['role_assignments'], $state['role_eligible'] ) as $a ) {
					if ( $a['group'] ) {
						$groups[ $a['who'] ] = true;
					}
				}
				if ( ! $this->read_group_members( $state, array_keys( $groups ), $deadline ) ) {
					return array_merge( $more, [ 'state' => $state ] );
				}
				$names = [];
				foreach ( $state['role_definitions'] as $d ) {
					$names[ strtolower( (string) $d['id'] ) ] = (string) $d['displayName'];
				}
				$admins   = self::roles_by_person( $state['role_assignments'], $names, $state['group_members'] );
				$eligible = self::roles_by_person( $state['role_eligible'], $names, $state['group_members'] );
			}
			foreach ( [ 'role_definitions', 'role_assignments', 'role_eligible' ] as $bucket ) {
				unset( $state[ $bucket ], $state[ $bucket . '_next' ], $state[ $bucket . '_done' ] );
			}
			unset( $state['group_members'] );
			if ( ! empty( $state['legacy_roles'] ) ) {
				try {
					if ( ! $this->fetch_collection( $state, 'directory_roles', '/v1.0/directoryRoles?$select=id,displayName,roleTemplateId&$expand=members($select=id)', $deadline ) ) {
						return [ 'state' => $state, 'progress' => count( $state['users'] ) + count( $state['directory_roles'] ), 'total' => 0, 'done' => false, 'message' => 'Carregando funções de diretório…' ];
					}
					foreach ( $state['directory_roles'] as $role ) {
						$members = (array) ( $role['members'] ?? [] );
						if ( count( $members ) >= 20 ) {
							$this->warn( $state, sprintf( 'A função "%s" tem 20 ou mais membros; a lista de admins pode estar incompleta.', (string) $role['displayName'] ) );
						}
						foreach ( $members as $m ) {
							$admins[ strtolower( (string) $m['id'] ) ][] = (string) $role['displayName'];
						}
					}
				} catch ( Graph_Exception $e2 ) {
					if ( 'j365_token' === $e2->graph_code() ) {
						throw $e2;
					}
					$this->warn( $state, 'Funções de diretório: ' . $e2->getMessage() );
				}
				unset( $state['directory_roles'], $state['directory_roles_next'], $state['directory_roles_done'] );
			}
			$state['admins']   = $admins;
			$state['eligible'] = $eligible;
			$state['phase']    = 3;
		}

		return [ 'state' => $state, 'progress' => count( $state['users'] ), 'total' => count( $state['users'] ), 'done' => true, 'message' => 'Concluído' ];
	}

	/** Role names of each person: their own and those of the groups they are in. */
	private static function roles_by_person( array $assignments, array $names, array $members ): array {
		$people = [];
		foreach ( $assignments as $a ) {
			$who = $a['group'] ? array_column( $members[ $a['who'] ] ?? [], 'principalId' ) : [ $a['who'] ];
			foreach ( $who as $id ) {
				$people[ $id ][ $names[ $a['role'] ] ?? $a['role'] ] = true;
			}
		}
		return array_map( 'array_keys', $people );
	}

	public function map_user( array $u ): array {
		$sia = (array) ( $u['signInActivity'] ?? [] );
		return [
			'id'             => (string) $u['id'],
			'displayName'    => (string) ( $u['displayName'] ?? '' ),
			'upn'            => (string) ( $u['userPrincipalName'] ?? '' ),
			'mail'           => (string) ( $u['mail'] ?? '' ),
			'userType'       => (string) ( $u['userType'] ?? 'Member' ),
			'enabled'        => (bool) ( $u['accountEnabled'] ?? false ),
			'created'        => (string) ( $u['createdDateTime'] ?? '' ),
			'synced'         => ! empty( $u['onPremisesSyncEnabled'] ),
			'lastSync'       => (string) ( $u['onPremisesLastSyncDateTime'] ?? '' ),
			'skuIds'         => array_map( fn( $l ) => strtolower( (string) $l['skuId'] ), (array) ( $u['assignedLicenses'] ?? [] ) ),
			'jobTitle'       => (string) ( $u['jobTitle'] ?? '' ),
			'department'     => (string) ( $u['department'] ?? '' ),
			'company'        => (string) ( $u['companyName'] ?? '' ),
			'guestState'     => (string) ( $u['externalUserState'] ?? '' ),
			'pwdChanged'     => (string) ( $u['lastPasswordChangeDateTime'] ?? '' ),
			'usageLocation'  => (string) ( $u['usageLocation'] ?? '' ),
			'lastInt'        => self::ts( $sia['lastSignInDateTime'] ?? '' ),
			'lastNonInt'     => self::ts( $sia['lastNonInteractiveSignInDateTime'] ?? '' ),
			'last'           => self::last_sign_in( $sia ),
		];
	}

	public function finalize( array $state, array $params ): array {
		$skus     = $state['skus'];
		$admins   = $state['admins'];
		$eligible = $state['eligible'];
		$rows     = new Row_Store();

		$summary = [
			'total'       => 0,
			'enabled'     => 0,
			'disabled'    => 0,
			'members'     => 0,
			'guests'      => 0,
			'synced'      => 0,
			'cloudOnly'   => 0,
			'licensed'    => 0,
			'unlicensed'  => 0,
			'paidLicensed' => 0,
			'admins'      => 0,
			'neverSignIn' => 0,
			'byLicense'   => [],
		];

		foreach ( $state['users'] as $u ) {
			$lic_names = array_map( static fn( $id ) => $skus[ $id ]['name'] ?? Sku_Catalog::name( $id ), $u['skuIds'] );
			$lic_codes = array_map( static fn( $id ) => $skus[ $id ]['part'] ?? $id, $u['skuIds'] );
			$paid      = (bool) array_filter( $u['skuIds'], static fn( $id ) => 'paid' === ( $skus[ $id ]['kind'] ?? '' ) );
			sort( $lic_names );
			sort( $lic_codes );
			$who = strtolower( $u['id'] );

			$row = [
				'id'                => $u['id'],
				'displayName'       => $u['displayName'],
				'upn'               => $u['upn'],
				'mail'              => $u['mail'],
				'userType'          => $u['userType'],
				'enabled'           => $u['enabled'],
				'source'            => $u['synced'] ? 'AD sincronizado' : 'Cloud-only',
				'created'           => $u['created'],
				'lastSignIn'        => $u['last'],
				'lastInteractive'   => $u['lastInt'],
				'lastNonInteractive' => $u['lastNonInt'],
				'daysSinceSignIn'   => self::days_since( $u['last'] ),
				'daysSinceCreated'  => self::days_since( $u['created'] ),
				'licenses'          => $lic_names,
				'licenseCodes'      => $lic_codes,
				'licensed'          => count( $lic_names ) > 0,
				'paidLicense'       => $paid,
				'adminRoles'        => $admins[ $who ] ?? [],
				'eligibleRoles'     => $eligible[ $who ] ?? [],
				'jobTitle'          => $u['jobTitle'],
				'department'        => $u['department'],
				'company'           => $u['company'],
				'guestState'        => $u['guestState'],
				'pwdChanged'        => $u['pwdChanged'],
				'usageLocation'     => $u['usageLocation'],
				'lastSync'          => $u['lastSync'],
			];
			$rows->add( $row );

			$summary['total']++;
			$summary[ $row['enabled'] ? 'enabled' : 'disabled' ]++;
			$summary[ 'Guest' === $row['userType'] ? 'guests' : 'members' ]++;
			$summary[ $u['synced'] ? 'synced' : 'cloudOnly' ]++;
			$summary[ $row['licensed'] ? 'licensed' : 'unlicensed' ]++;
			if ( $paid ) {
				$summary['paidLicensed']++;
			}
			if ( $row['adminRoles'] || $row['eligibleRoles'] ) {
				$summary['admins']++;
			}
			if ( ! $u['last'] ) {
				$summary['neverSignIn']++;
			}
			foreach ( $lic_names as $ln ) {
				$summary['byLicense'][ $ln ] = ( $summary['byLicense'][ $ln ] ?? 0 ) + 1;
			}
		}
		arsort( $summary['byLicense'] );
		// Without signInActivity (no Entra ID P1/P2) "no sign-in date" means unknown, not "never signed in".
		$premium = (bool) ( $state['premium'] ?? false );
		if ( ! $premium ) {
			$summary['neverSignIn'] = null;
		}

		return [
			'rows'    => $rows,
			'summary' => $summary,
			'skus'    => array_values( $skus ),
			'_meta'   => [
				'rows'    => count( $rows ),
				'premium' => $premium,
			],
		];
	}
}
