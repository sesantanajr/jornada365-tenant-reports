<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Graph_Throttled;
use J365TP\Settings;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Evidence of AI access in Microsoft Graph. Match the resource AND permission, never app names.
 * The portal asks for none of the interaction permissions it looks for. Neither conversations nor
 * individual consent subjects are included in the report.
 */
final class AI_Governance extends Report_Base {

	private const GRAPH = "/v1.0/servicePrincipals(appId='00000003-0000-0000-c000-000000000000')";
	private const AGENTS = '/v1.0/servicePrincipals/microsoft.graph.agentIdentity?$select=id,displayName,accountEnabled,createdDateTime,agentIdentityBlueprintId&$top=100';
	private const MAX_PAGES = 40;

	public function initial_state( array $params ): array {
		return [
			'sources' => [], 'rows' => [], 'agents' => [], 'roles' => [], 'names' => [],
			'consent' => null, 'sharing' => null, 'skipped' => 0,
		] + parent::initial_state( $params );
	}

	private static function ai_permission( string $name ): bool {
		return 1 === preg_match( '/^(?:AiEnterpriseInteraction|Copilot[A-Za-z0-9_-]*|Agent[A-Za-z0-9_-]+|IdentityRiskyAgent)\.[A-Za-z0-9_.-]+$/iD', $name );
	}

	/** One line per client, scope and mode. Multiple individual consents are counted together. */
	private static function add( array &$state, string $client, string $permission, string $mode ): void {
		if ( '' === $client || '' === $mode ) {
			++$state['skipped'];
			return;
		}
		$key = strtolower( $client . '|' . $permission . '|' . $mode );
		$state['rows'][ $key ] ??= [ 'client' => $client, 'permission' => $permission, 'mode' => $mode, 'grants' => 0 ];
		++$state['rows'][ $key ]['grants'];
	}

	private static function delegated( array &$state, array $grant ): void {
		if ( strtolower( (string) ( $grant['resourceId'] ?? '' ) ) !== $state['resource'] ) {
			++$state['skipped'];
			return;
		}
		$mode = match ( $grant['consentType'] ?? '' ) {
			'AllPrincipals' => 'tenant', 'Principal' => 'individual', default => '',
		};
		foreach ( array_unique( preg_split( '/\s+/', trim( (string) ( $grant['scope'] ?? '' ) ) ) ?: [] ) as $scope ) {
			if ( self::ai_permission( $scope ) ) {
				self::add( $state, strtolower( (string) ( $grant['clientId'] ?? '' ) ), $scope, $mode );
			}
		}
	}

	private static function application( array &$state, array $grant ): void {
		if ( empty( $grant['principalType'] ) ) {
			++$state['skipped'];
			return;
		}
		if ( 'ServicePrincipal' !== $grant['principalType'] ) {
			return;
		}
		$id = (string) ( $grant['appRoleId'] ?? '' );
		if ( ! isset( $state['roles'][ $id ] ) ) {
			++$state['skipped'];
			return;
		}
		$permission = $state['roles'][ $id ];
		if ( self::ai_permission( $permission ) ) {
			$client = strtolower( (string) ( $grant['principalId'] ?? '' ) );
			self::add( $state, $client, $permission, 'application' );
			if ( ! empty( $grant['principalDisplayName'] ) ) {
				$state['names'][ $client ] = (string) $grant['principalDisplayName'];
			}
		}
	}

	private static function agent( array &$state, array $agent ): void {
		if ( empty( $agent['id'] ) ) {
			++$state['skipped'];
			return;
		}
		$id = strtolower( (string) $agent['id'] );
		$state['agents'][ $id ] = [
			'id' => $id, 'name' => (string) ( $agent['displayName'] ?? '' ),
			'created' => self::ts( $agent['createdDateTime'] ?? '' ),
			'state' => match ( $agent['accountEnabled'] ?? null ) {
				true => 'enabled', false => 'disabled', default => 'unknown',
			},
			'blueprint' => (string) ( $agent['agentIdentityBlueprintId'] ?? '' ),
		];
	}

	/** Resolve only clients in the result. A deleted app still has its object ID. */
	private function names( array &$state ): bool {
		$ids = array_diff( array_unique( array_column( $state['rows'], 'client' ) ), array_keys( $state['names'] ) );
		if ( ! $ids ) {
			return true;
		}
		$ids = array_slice( $ids, 0, 500 );
		try {
			$answer = $this->graph->get_directory_objects( $ids, [ 'servicePrincipal' ] );
		} catch ( Graph_Throttled $e ) {
			$this->pause_read( $state, $e->retry_after, $e->reason );
			return false;
		} catch ( Graph_Exception $e ) {
			$this->source_failed( $state, 'aiNames', $e );
			return true;
		}
		$state['names'] += array_fill_keys( $ids, '' );
		foreach ( (array) ( $answer['value'] ?? [] ) as $entry ) {
			$state['names'][ strtolower( (string) ( $entry['id'] ?? '' ) ) ] = (string) ( $entry['displayName'] ?? '' );
		}
		$this->source_ok( $state, 'aiNames' );
		return count( $ids ) < 500;
	}

	private function phase( array &$state, float $deadline ): bool {
		$modules = Settings::enabled_modules();
		switch ( $state['phase'] ) {
			case 0:
				$policy = $this->optional_get( $state, 'authorization', '/v1.0/policies/authorizationPolicy' );
				if ( null === $policy ) {
					return false;
				}
				if ( $policy ) {
					$assigned = ( $policy['value'][0] ?? $policy )['defaultUserRolePermissions']['permissionGrantPoliciesAssigned'] ?? null;
					if ( is_array( $assigned ) ) {
						// A custom policy may grant more than the built-in low-impact policy.
						$state['consent'] = Signals::authorization( $policy )['userConsent'];
						if ( 'low' === $state['consent'] ) {
							$state['consent'] = 'scoped';
						}
					}
				}
				if ( false !== $policy && null === $state['consent'] ) {
					$state['sources']['authorization'] = [ 'kind' => 'unread' ];
				}
				return true;
			case 1:
				if ( ! in_array( 'services', $modules, true ) ) {
					return true;
				}
				$sp = $this->optional_get( $state, 'sharepoint', '/v1.0/admin/sharepoint/settings' );
				if ( $sp ) {
					$state['sharing'] = Signals::sharepoint( $sp )['sharing'] ?: null;
				}
				if ( is_array( $sp ) && null === $state['sharing'] ) {
					$state['sources']['sharepoint'] = [ 'kind' => 'unread' ];
				}
				return null !== $sp;
			case 2:
				$graph = $this->optional_get( $state, 'graphResource', self::GRAPH . '?$select=id,appRoles' );
				if ( null === $graph ) {
					return false;
				}
				if ( is_array( $graph ) && preg_match( '/^[a-f0-9-]{36}$/iD', (string) ( $graph['id'] ?? '' ) ) ) {
					$state['resource'] = strtolower( $graph['id'] );
					$state['roles'] = array_column( (array) ( $graph['appRoles'] ?? [] ), 'value', 'id' );
					if ( ! $state['roles'] ) {
						$state['sources']['aiRoles'] = [ 'kind' => 'unread' ];
					}
				} elseif ( false !== $graph ) {
					$state['sources']['graphResource'] = [ 'kind' => 'unread' ];
				}
				return true;
			case 3:
				if ( empty( $state['resource'] ) ) {
					return true;
				}
				$url = '/v1.0/oauth2PermissionGrants?$filter=' . rawurlencode( "resourceId eq '" . $state['resource'] . "'" );
				return $this->optional_collection( $state, 'aiGrants', 'grants', $url, $deadline, null, self::delegated(...), self::MAX_PAGES );
			case 4:
				$url = self::GRAPH . '/appRoleAssignedTo?$select=principalType,appRoleId,principalId,principalDisplayName';
				return ! $state['roles'] || $this->optional_collection( $state, 'aiRoles', 'assignments', $url, $deadline, null, self::application(...), self::MAX_PAGES );
			case 5:
				return $this->names( $state );
			case 6:
				return ! in_array( 'agents', $modules, true ) || $this->optional_collection( $state, 'agents', 'identities', self::AGENTS, $deadline, null, self::agent(...), self::MAX_PAGES );
		}
		return true;
	}

	public function step( array $state, array $params, float $deadline ): array {
		while ( $state['phase'] < 7 && ! $this->out_of_time( $deadline ) ) {
			if ( ! $this->phase( $state, $deadline ) ) {
				break;
			}
			++$state['phase'];
		}
		return [ 'state' => $state, 'done' => 7 === $state['phase'], 'progress' => $state['phase'], 'total' => 7, 'message' => 'Segurança de IA' ];
	}

	public function finalize( array $state, array $params ): array {
		$sources = Signals::sources( $state['sources'], array_keys( $state['sources'] ) );
		foreach ( [ 'grants' => 'aiGrants', 'assignments' => 'aiRoles', 'identities' => 'agents' ] as $bucket => $id ) {
			if ( ! empty( $state[ $bucket . '_capped' ] ) ) {
				$sources[ $id ]['kind'] = 'partial';
			} elseif ( isset( $sources[ $id ] ) && 'ok' !== $sources[ $id ]['kind'] ) {
				// Preserve both the incomplete result and the actual reason for the interruption.
				$has_rows = 'agents' === $id ? $state['agents'] : array_filter( $state['rows'], static fn( $row ) => ( 'application' === $row['mode'] ) === ( 'aiRoles' === $id ) );
				if ( $has_rows ) {
					$sources[ $id ]['cause'] = $sources[ $id ]['kind'];
					$sources[ $id ]['kind'] = 'partial';
				}
			}
		}
		$rows = [];
		foreach ( $state['rows'] as $row ) {
			$row['name'] = $state['names'][ $row['client'] ] ?? '';
			$rows[] = $row;
		}
		$order = [ 'application' => 0, 'tenant' => 1, 'individual' => 2 ];
		usort( $rows, static fn( $a, $b ) => [ $order[ $a['mode'] ], $a['name'] ] <=> [ $order[ $b['mode'] ], $b['name'] ] );
		return [
			'sources' => $sources, 'rows' => $rows, 'agents' => array_values( $state['agents'] ), 'skipped' => $state['skipped'],
			'consent' => $state['consent'], 'sharing' => $state['sharing'],
		];
	}
}
