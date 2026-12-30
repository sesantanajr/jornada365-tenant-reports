<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Conditional Access policies with every GUID resolved to a display name.
 */
final class Conditional_Access extends Report_Base {

	private const WELL_KNOWN_APPS = [
		'all'                                  => 'Todos os aplicativos na nuvem',
		'office365'                            => 'Office 365',
		'microsoftadminportals'                => 'Microsoft Admin Portals',
		'none'                                 => 'Nenhum',
		'00000002-0000-0ff1-ce00-000000000000' => 'Office 365 Exchange Online',
		'00000003-0000-0ff1-ce00-000000000000' => 'Office 365 SharePoint Online',
		'00000003-0000-0000-c000-000000000000' => 'Microsoft Graph',
		'797f4846-ba00-4fd7-ba43-dac1f8f63013' => 'Windows Azure Service Management API',
		'0000000a-0000-0000-c000-000000000000' => 'Microsoft Intune',
		'd4ebce55-015a-49b5-a083-c84d1797ae8c' => 'Microsoft Intune Enrollment',
		'cc15fd57-2c6c-4117-a88c-83b1d56b4bbe' => 'Microsoft Teams Services',
		'1fec8e78-bce4-4aaf-ab1b-5451cc387264' => 'Microsoft Teams',
		'c44b4083-3bb0-49c1-b47d-974e53cbdf3c' => 'Azure Portal',
		'0000000c-0000-0000-c000-000000000000' => 'Microsoft App Access Panel',
	];

	private const WELL_KNOWN_PRINCIPALS = [
		'all'                 => 'Todos os usuários',
		'none'                => 'Nenhum',
		'guestsorexternalusers' => 'Convidados ou usuários externos',
	];

	private const WELL_KNOWN_LOCATIONS = [
		'all'                 => 'Todos os locais',
		'alltrusted'          => 'Todos os locais confiáveis',
		'allcompliantnetwork' => 'Rede compatível (Global Secure Access)',
	];

	/**
	 * How far the policies in force block legacy authentication, which cannot ask for MFA: "yes",
	 * "exceptions" (everybody but the excluded accounts), "partial" or "no". Microsoft's policy covers
	 * all users, all resources and both kinds of legacy client; Exchange ActiveSync only exists in
	 * Exchange Online.
	 */
	public static function legacy_block( array $policies ): string {
		$level = [ 'exchangeActiveSync' => 0, 'other' => 0 ];
		foreach ( $policies as $p ) {
			if ( 'enabled' !== ( $p['state'] ?? '' ) || ! in_array( 'block', (array) ( $p['grantControls']['builtInControls'] ?? [] ), true ) ) {
				continue;
			}
			$c        = (array) ( $p['conditions'] ?? [] );
			$users    = (array) ( $c['users'] ?? [] );
			$apps     = array_map( 'strtolower', (array) ( $c['applications']['includeApplications'] ?? [] ) );
			$everyone = in_array( 'all', array_map( 'strtolower', (array) ( $users['includeUsers'] ?? [] ) ), true );
			$narrowed = ! empty( $c['signInRiskLevels'] ) || ! empty( $c['userRiskLevels'] ) || ! empty( $c['insiderRiskLevels'] )
				|| ! empty( $c['devices']['deviceFilter'] ) || ! empty( $c['authenticationFlows'] )
				|| self::some_only( $c['platforms'] ?? null, 'Platforms' ) || self::some_only( $c['locations'] ?? null, 'Locations' );
			$excluded = ! empty( $users['excludeUsers'] ) || ! empty( $users['excludeGroups'] ) || ! empty( $users['excludeRoles'] )
				|| ! empty( $users['excludeGuestsOrExternalUsers'] ) || ! empty( $c['applications']['excludeApplications'] );
			foreach ( array_keys( $level ) as $client ) {
				if ( ! in_array( $client, (array) ( $c['clientAppTypes'] ?? [] ), true ) ) {
					continue;
				}
				$everything = in_array( 'all', $apps, true )
					|| ( 'exchangeActiveSync' === $client && array_intersect( [ 'office365', '00000002-0000-0ff1-ce00-000000000000' ], $apps ) );
				$level[ $client ] = max( $level[ $client ], ! $everyone || ! $everything || $narrowed ? 1 : ( $excluded ? 2 : 3 ) );
			}
		}
		return [ max( $level ) ? 'partial' : 'no', 'partial', 'exceptions', 'yes' ][ min( $level ) ];
	}

	/** A platform or location condition that leaves something out. */
	private static function some_only( ?array $condition, string $what ): bool {
		$include = array_map( 'strtolower', (array) ( $condition[ 'include' . $what ] ?? [] ) );
		return ( $include && ! in_array( 'all', $include, true ) ) || ! empty( $condition[ 'exclude' . $what ] );
	}

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [] ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			try {
				// Without this header Microsoft answers "unknownFutureValue" for the members added to a list
				// after it was published, such as the grant control riskRemediation.
				if ( ! $this->fetch_collection( $state, 'policies', '/v1.0/identity/conditionalAccess/policies', $deadline, [ 'Prefer' => 'include-unknown-enum-members' ] ) ) {
					return $this->pending( $state, 'Carregando políticas de Acesso Condicional…' );
				}
			} catch ( Graph_Exception $e ) {
				// The words follow the cause: a missing role is not told as a missing license. The roles
				// are the ones Microsoft Learn lists for delegated access to "List policies".
				if ( $e->is_license_gate() ) {
					throw new Graph_Exception( 'O Acesso Condicional requer Entra ID P1 ou uma licença que o inclua.', $e->getCode(), $e->graph_code() );
				}
				if ( $e->is_forbidden() ) {
					throw new Graph_Exception( 'O Microsoft Graph recusou a leitura das políticas de Acesso Condicional. No acesso delegado, a sua conta precisa de uma função que as leia, como Security Reader, Security Administrator, Global Reader ou Conditional Access Administrator.', $e->getCode(), $e->graph_code() );
				}
				throw $e;
			}

			$lookups = [
				'locations' => [ '/v1.0/identity/conditionalAccess/namedLocations?$select=id,displayName', 'Locais nomeados' ],
				'strengths' => [ '/v1.0/policies/authenticationStrengthPolicies', 'Intensidades de autenticação' ],
				'roles'     => [ '/v1.0/directoryRoleTemplates', 'Modelos de função' ],
			];
			foreach ( $lookups as $key => [ $url, $label ] ) {
				if ( isset( $state[ $key ] ) ) {
					continue;
				}
				try {
					if ( ! $this->fetch_collection( $state, 'lookup_rows', $url, $deadline, [], static fn( $row ) => [ 'id' => strtolower( (string) $row['id'] ), 'name' => (string) ( $row['displayName'] ?? $row['id'] ) ] ) ) {
						return $this->pending( $state, 'Carregando ' . $label . '…' );
					}
				} catch ( Graph_Exception $e ) {
					$this->optional_error( $state, $label, $e );
				}
				$state[ $key ] = array_column( $state['lookup_rows'], 'name', 'id' );
				unset( $state['lookup_rows'], $state['lookup_rows_next'], $state['lookup_rows_done'] );
			}
			$state['phase'] = 1;
		}

		if ( ! isset( $state['principal_ids'] ) ) {
			// Collect GUIDs for users/groups and app IDs.
			$principals = [];
			$apps       = [];
			foreach ( $state['policies'] as $p ) {
				$c = $p['conditions'] ?? [];
				foreach ( [ 'includeUsers', 'excludeUsers', 'includeGroups', 'excludeGroups' ] as $k ) {
					foreach ( (array) ( $c['users'][ $k ] ?? [] ) as $id ) {
						if ( self::is_guid( $id ) ) {
							$principals[ strtolower( $id ) ] = true;
						}
					}
				}
				// A policy for workload identities names service principals where the others name users.
				foreach ( [ 'includeServicePrincipals', 'excludeServicePrincipals' ] as $k ) {
					foreach ( (array) ( $c['clientApplications'][ $k ] ?? [] ) as $id ) {
						if ( self::is_guid( $id ) ) {
							$principals[ strtolower( $id ) ] = true;
						}
					}
				}
				foreach ( [ 'includeApplications', 'excludeApplications' ] as $k ) {
					foreach ( (array) ( $c['applications'][ $k ] ?? [] ) as $id ) {
						if ( self::is_guid( $id ) && ! isset( self::WELL_KNOWN_APPS[ strtolower( $id ) ] ) ) {
							$apps[ strtolower( $id ) ] = true;
						}
					}
				}
			}

			$state['principal_ids'] = array_keys( $principals );
			$state['app_ids']       = array_keys( $apps );
			$state['principal_idx'] = 0;
			$state['app_idx']       = 0;
			$state['names']         = [];
			$state['appnames']      = [];
		}

		// Save each completed name lookup. Tenants with many targeted apps can span several steps.
		try {
			while ( $state['principal_idx'] < count( $state['principal_ids'] ) && ! $this->out_of_time( $deadline ) ) {
				$chunk = array_slice( $state['principal_ids'], $state['principal_idx'], 1000 );
				try {
					$res = $this->graph->get_directory_objects( $chunk, [ 'user', 'group', 'directoryRole', 'servicePrincipal' ] );
					foreach ( $res['value'] ?? [] as $o ) {
						$name = (string) ( $o['displayName'] ?? $o['userPrincipalName'] ?? $o['id'] );
						if ( '#microsoft.graph.user' === ( $o['@odata.type'] ?? '' ) && ! empty( $o['userPrincipalName'] ) ) {
							$name .= ' <' . $o['userPrincipalName'] . '>';
						}
						$state['names'][ strtolower( (string) $o['id'] ) ] = $name;
					}
				} catch ( Graph_Exception $e ) {
					$this->optional_error( $state, 'Resolução de nomes (getByIds)', $e );
				}
				$state['principal_idx'] += count( $chunk );
			}
			while ( $state['app_idx'] < count( $state['app_ids'] ) && ! $this->out_of_time( $deadline ) ) {
				$chunk  = array_slice( $state['app_ids'], $state['app_idx'], 15 );
				$filter = implode( ',', array_map( static fn( $id ) => "'" . $id . "'", $chunk ) );
				try {
					$res = $this->graph->get( '/v1.0/servicePrincipals?$select=appId,displayName&$filter=appId in (' . rawurlencode( $filter ) . ')' );
					foreach ( $res['value'] ?? [] as $sp ) {
						$state['appnames'][ strtolower( (string) $sp['appId'] ) ] = (string) $sp['displayName'];
					}
				} catch ( Graph_Exception $e ) {
					$this->optional_error( $state, 'Resolução de aplicativos', $e );
				}
				$state['app_idx'] += count( $chunk );
			}
		} catch ( \J365TP\Graph_Throttled $error ) {
			$this->pause_read( $state, $error->retry_after, $error->reason );
		}
		if ( $state['principal_idx'] < count( $state['principal_ids'] ) || $state['app_idx'] < count( $state['app_ids'] ) ) {
			return $this->pending( $state, 'Resolvendo nomes nas políticas…' );
		}

		$n = count( $state['policies'] );
		return [ 'state' => $state, 'progress' => $n, 'total' => $n, 'done' => true, 'message' => 'Concluído' ];
	}


	private function pending( array $state, string $message ): array {
		$progress = count( $state['policies'] ?? [] ) + count( $state['lookup_rows'] ?? [] )
			+ count( $state['locations'] ?? [] ) + count( $state['strengths'] ?? [] ) + count( $state['roles'] ?? [] )
			+ ( $state['principal_idx'] ?? 0 ) + ( $state['app_idx'] ?? 0 );
		return [ 'state' => $state, 'progress' => $progress, 'total' => 0, 'done' => false, 'message' => $message ];
	}

	public function finalize( array $state, array $params ): array {
		$rows    = [];
		$summary = [ 'total' => 0, 'enabled' => 0, 'reportOnly' => 0, 'disabled' => 0, 'requireMfa' => 0, 'authStrength' => 0, 'requireCompliant' => 0, 'noExclusions' => 0 ];

		foreach ( $state['policies'] as $p ) {
			$c  = $p['conditions'] ?? [];
			$g  = $p['grantControls'] ?? [];
			$s  = $p['sessionControls'] ?? [];
			$st = (string) ( $p['state'] ?? '' );

			$built_in = (array) ( $g['builtInControls'] ?? [] );
			$strength = $g['authenticationStrength']['id'] ?? null;
			$controls = array_map( fn( $b ) => self::label_control( $b ), $built_in );
			if ( $strength ) {
				$controls[] = 'Authentication Strength: ' . ( $state['strengths'][ strtolower( $strength ) ] ?? ( $g['authenticationStrength']['displayName'] ?? $strength ) );
			}
			foreach ( (array) ( $g['termsOfUse'] ?? [] ) as $t ) {
				$controls[] = 'Termos de uso';
			}
			// Microsoft gives the ID of a custom control and no name for it.
			foreach ( (array) ( $g['customAuthenticationFactors'] ?? [] ) as $t ) {
				$controls[] = 'Controle personalizado';
			}

			$session = [];
			if ( ! empty( $s['signInFrequency']['isEnabled'] ) ) {
				$sf        = $s['signInFrequency'];
				// The value goes as Microsoft writes it; the page says it in its own language.
				$session[] = 'Sign-in frequency: ' . ( 'everyTime' === ( $sf['frequencyInterval'] ?? '' ) ? 'everyTime' : ( $sf['value'] ?? '' ) . ' ' . ( $sf['type'] ?? '' ) );
			}
			if ( ! empty( $s['persistentBrowser']['isEnabled'] ) ) {
				$session[] = 'Persistent browser: ' . ( $s['persistentBrowser']['mode'] ?? '' );
			}
			if ( ! empty( $s['cloudAppSecurity']['isEnabled'] ) ) {
				$session[] = 'Defender for Cloud Apps: ' . ( $s['cloudAppSecurity']['cloudAppSecurityType'] ?? '' );
			}
			if ( ! empty( $s['applicationEnforcedRestrictions']['isEnabled'] ) ) {
				$session[] = 'App enforced restrictions';
			}
			if ( ! empty( $s['disableResilienceDefaults'] ) ) {
				$session[] = 'Resilience defaults desativado';
			}

			$users     = $c['users'] ?? [];
			$workloads = (array) ( $c['clientApplications'] ?? [] );
			$row       = [
				'id'             => (string) $p['id'],
				'name'           => (string) ( $p['displayName'] ?? '' ),
				'state'          => $st,
				'stateLabel'     => [ 'enabled' => 'Ativada', 'disabled' => 'Desativada', 'enabledForReportingButNotEnforced' => 'Somente relatório' ][ $st ] ?? $st,
				'created'        => (string) ( $p['createdDateTime'] ?? '' ),
				'modified'       => (string) ( $p['modifiedDateTime'] ?? '' ),
				'includeUsers'   => $this->names( $users['includeUsers'] ?? [], $state ),
				'excludeUsers'   => $this->names( $users['excludeUsers'] ?? [], $state ),
				'includeGroups'  => $this->names( $users['includeGroups'] ?? [], $state ),
				'excludeGroups'  => $this->names( $users['excludeGroups'] ?? [], $state ),
				'includeRoles'   => $this->roles( $users['includeRoles'] ?? [], $state ),
				'excludeRoles'   => $this->roles( $users['excludeRoles'] ?? [], $state ),
				'includeGuests'  => $this->guests( $users['includeGuestsOrExternalUsers'] ?? null ),
				'excludeGuests'  => $this->guests( $users['excludeGuestsOrExternalUsers'] ?? null ),
				'includeWorkloads' => $this->workloads( (array) ( $workloads['includeServicePrincipals'] ?? [] ), $state ),
				'excludeWorkloads' => $this->workloads( (array) ( $workloads['excludeServicePrincipals'] ?? [] ), $state ),
				'workloadFilter' => isset( $workloads['servicePrincipalFilter']['rule'] ) ? ( ( $workloads['servicePrincipalFilter']['mode'] ?? '' ) . ': ' . $workloads['servicePrincipalFilter']['rule'] ) : '',
				'includeApps'    => $this->apps( $c['applications']['includeApplications'] ?? [], $state ),
				'excludeApps'    => $this->apps( $c['applications']['excludeApplications'] ?? [], $state ),
				'userActions'    => (array) ( $c['applications']['includeUserActions'] ?? [] ),
				'authContexts'   => (array) ( $c['applications']['includeAuthenticationContextClassReferences'] ?? [] ),
				'clientAppTypes' => (array) ( $c['clientAppTypes'] ?? [] ),
				// One or more of deviceCodeFlow and authenticationTransfer, in one string: without it a policy
				// that blocks the device code flow reads as "everybody, every application, block".
				'authFlows'      => array_values( array_diff( array_filter( array_map( 'trim', explode( ',', (string) ( $c['authenticationFlows']['transferMethods'] ?? '' ) ) ) ), [ 'none' ] ) ),
				'platformsInc'   => (array) ( $c['platforms']['includePlatforms'] ?? [] ),
				'platformsExc'   => (array) ( $c['platforms']['excludePlatforms'] ?? [] ),
				'locationsInc'   => $this->locations( $c['locations']['includeLocations'] ?? [], $state ),
				'locationsExc'   => $this->locations( $c['locations']['excludeLocations'] ?? [], $state ),
				'signInRisk'     => (array) ( $c['signInRiskLevels'] ?? [] ),
				'userRisk'       => (array) ( $c['userRiskLevels'] ?? [] ),
				'servicePrincipalRisk' => (array) ( $c['servicePrincipalRiskLevels'] ?? [] ),
				'insiderRisk'    => (string) ( $c['insiderRiskLevels'] ?? '' ),
				'deviceFilter'   => isset( $c['devices']['deviceFilter'] ) ? ( $c['devices']['deviceFilter']['mode'] . ': ' . $c['devices']['deviceFilter']['rule'] ) : '',
				'grantOperator'  => (string) ( $g['operator'] ?? '' ),
				'grantControls'  => $controls,
				// A custom strength can accept a single factor. The one nobody describes is not counted as MFA, here and in "Ataque e defesa".
				'requiresMfa'    => in_array( 'mfa', $built_in, true ) || ( $strength && ! in_array( Signals::asked( (array) $g['authenticationStrength'] ), [ 'none', 'unknown' ], true ) ),
				'sessionControls' => $session,
			];
			$rows[] = $row;

			$summary['total']++;
			$summary[ [ 'enabled' => 'enabled', 'disabled' => 'disabled', 'enabledForReportingButNotEnforced' => 'reportOnly' ][ $st ] ?? 'disabled' ]++;
			if ( 'enabled' === $st ) {
				if ( $row['requiresMfa'] ) {
					$summary['requireMfa']++;
				}
				if ( $strength ) {
					$summary['authStrength']++;
				}
				if ( in_array( 'compliantDevice', $built_in, true ) ) {
					$summary['requireCompliant']++;
				}
				if ( empty( $row['excludeUsers'] ) && empty( $row['excludeGroups'] ) && empty( $row['excludeRoles'] ) && '' === $row['excludeGuests'] && empty( $row['excludeWorkloads'] ) ) {
					$summary['noExclusions']++;
				}
			}
		}
		usort( $rows, fn( $a, $b ) => strcmp( $a['name'], $b['name'] ) );
		$summary['legacy'] = self::legacy_block( $state['policies'] );

		return [ 'rows' => $rows, 'summary' => $summary, '_meta' => [ 'rows' => count( $rows ) ] ];
	}

	private function names( array $ids, array $state ): array {
		return array_map( fn( $id ) => self::WELL_KNOWN_PRINCIPALS[ strtolower( $id ) ] ?? ( $state['names'][ strtolower( $id ) ] ?? $id ), $ids );
	}

	private function roles( array $ids, array $state ): array {
		return array_map( fn( $id ) => $state['roles'][ strtolower( $id ) ] ?? $id, $ids );
	}

	/** Service principals of a policy for workload identities, by name. */
	private function workloads( array $ids, array $state ): array {
		return array_map( fn( $id ) => 'serviceprincipalsinmytenant' === strtolower( (string) $id ) ? 'Todas as entidades de serviço do tenant' : ( $state['names'][ strtolower( (string) $id ) ] ?? $id ), $ids );
	}

	private function apps( array $ids, array $state ): array {
		return array_map( fn( $id ) => self::WELL_KNOWN_APPS[ strtolower( $id ) ] ?? ( $state['appnames'][ strtolower( $id ) ] ?? $id ), $ids );
	}

	private function locations( array $ids, array $state ): array {
		return array_map( fn( $id ) => self::WELL_KNOWN_LOCATIONS[ strtolower( $id ) ] ?? ( $state['locations'][ strtolower( $id ) ] ?? $id ), $ids );
	}

	private function guests( ?array $g ): string {
		if ( ! $g ) {
			return '';
		}
		return (string) ( $g['guestOrExternalUserTypes'] ?? '' ) . ( ! empty( $g['externalTenants']['membershipKind'] ) ? ' (' . $g['externalTenants']['membershipKind'] . ')' : '' );
	}

	private static function label_control( string $c ): string {
		return [
			'block'                        => 'Bloquear',
			'mfa'                          => 'Exigir MFA',
			'compliantDevice'              => 'Dispositivo em conformidade',
			'domainJoinedDevice'           => 'Hybrid Entra joined',
			'approvedApplication'          => 'Aplicativo cliente aprovado',
			'compliantApplication'         => 'App protection policy',
			'passwordChange'               => 'Troca de senha',
			'riskRemediation'              => 'Exigir remediação de risco',
			// What Microsoft sends for a control newer than the list it was asked with.
			'unknownFutureValue'           => 'Controle não reconhecido',
		][ $c ] ?? $c;
	}

	private static function is_guid( $v ): bool {
		return is_string( $v ) && (bool) preg_match( '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v );
	}
}
