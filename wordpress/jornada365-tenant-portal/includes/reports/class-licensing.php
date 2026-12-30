<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Row_Store;
use J365TP\Sku_Catalog;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Licensing & cost optimization: SKUs with Microsoft's product names, assignment, waste (disabled,
 * inactive or guest accounts holding paid licenses), overlapping licenses (a user holding a product
 * that another of their products already includes), subscription dates and failed group-based
 * assignments. Free, trial and non-seat SKUs stay out of the paid totals.
 */
final class Licensing extends Report_Base {

	private const STATUS = [
		'Enabled'   => 'Ativa',
		'Warning'   => 'Em aviso (expirando)',
		'Suspended' => 'Suspensa',
		'Deleted'   => 'Excluída',
		'LockedOut' => 'Bloqueada',
	];

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'premium' => true, 'users' => new Row_Store(), 'failed' => [] ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			if ( ! $this->fetch_skus( $state, $deadline, true ) ) {
				return [ 'state' => $state, 'progress' => count( $state['sku_pages'] ), 'total' => 0, 'done' => false, 'message' => 'Carregando catálogo de licenças…' ];
			}
			$state['phase'] = 1;
		}

		if ( 1 === $state['phase'] ) {
			// Only the people who have a license: a directory can have many times more accounts.
			$select = 'id,displayName,userPrincipalName,accountEnabled,assignedLicenses,licenseAssignmentStates,userType,createdDateTime' . ( $state['premium'] ? ',signInActivity' : '' );
			$url    = '/v1.0/users?$filter=' . rawurlencode( 'assignedLicenses/$count ne 0' ) . '&$count=true&$select=' . $select . '&$top=' . ( $state['premium'] ? 500 : 999 );
			try {
				$done = $this->fetch_collection( $state, 'users', $url, $deadline, [ 'ConsistencyLevel' => 'eventual' ], static fn( $u ) => self::map_user( $u ) );
			} catch ( Graph_Exception $e ) {
				if ( $state['premium'] && 0 === count( $state['users'] ) && ( $e->is_license_gate() || $e->is_forbidden() || 400 === $e->getCode() ) ) {
					$state['premium'] = false;
					unset( $state['users_next'], $state['users_done'] );
					return [ 'state' => $state, 'progress' => 0, 'total' => 0, 'done' => false, 'message' => 'Repetindo sem signInActivity…' ];
				}
				throw $e;
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['users'] ), 'total' => 0, 'done' => false, 'message' => sprintf( '%d usuários com licença…', count( $state['users'] ) ) ];
			}
			$state['phase'] = 2;
		}

		if ( 2 === $state['phase'] ) {
			try {
				if ( ! $this->read_failed_assignments( $state, $deadline ) ) {
					return [ 'state' => $state, 'progress' => count( $state['users'] ), 'total' => 0, 'done' => false, 'message' => 'Verificando falhas de licenciamento por grupo…' ];
				}
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Falhas de licenciamento por grupo', $e );
				$state['failed'] = null;
			}
			$state['phase'] = 3;
		}

		return [ 'state' => $state, 'progress' => count( $state['users'] ), 'total' => count( $state['users'] ), 'done' => true, 'message' => 'Concluído' ];
	}

	/** People whose group gives them a license that Microsoft could not assign. They may have no license at all. */
	private function read_failed_assignments( array &$state, float $deadline ): bool {
		if ( ! $this->fetch_collection( $state, 'error_groups', '/v1.0/groups?$filter=' . rawurlencode( 'hasMembersWithLicenseErrors eq true' ) . '&$select=id,displayName', $deadline ) ) {
			return false;
		}
		while ( $state['error_groups'] ) {
			$group = $state['error_groups'][0];
			$url   = '/v1.0/groups/' . rawurlencode( (string) $group['id'] ) . '/membersWithLicenseErrors/microsoft.graph.user?$select=id,displayName,userPrincipalName,licenseAssignmentStates';
			if ( ! $this->fetch_collection( $state, 'error_members', $url, $deadline ) ) {
				return false;
			}
			foreach ( $state['error_members'] as $u ) {
				foreach ( (array) ( $u['licenseAssignmentStates'] ?? [] ) as $a ) {
					if ( ( $a['assignedByGroup'] ?? null ) === $group['id'] && in_array( $a['state'] ?? '', [ 'Error', 'ActiveWithError' ], true ) ) {
						$state['failed'][] = [
							'displayName' => (string) ( $u['displayName'] ?? '' ),
							'upn'         => (string) ( $u['userPrincipalName'] ?? '' ),
							'group'       => (string) ( $group['displayName'] ?? '' ),
							'skuId'       => strtolower( (string) ( $a['skuId'] ?? '' ) ),
							'error'       => (string) ( $a['error'] ?? '' ),
							'since'       => (string) ( $a['lastUpdatedDateTime'] ?? '' ),
						];
					}
				}
			}
			array_shift( $state['error_groups'] );
			unset( $state['error_members'], $state['error_members_next'], $state['error_members_done'] );
		}
		return true;
	}

	/** Disabled service plans are kept as a count per SKU, and the origin of each license as direct, group or both. */
	public static function map_user( array $u ): ?array {
		$lic = (array) ( $u['assignedLicenses'] ?? [] );
		if ( ! $lic ) {
			return null;
		}
		$ids = [];
		$dis = [];
		foreach ( $lic as $l ) {
			$id    = strtolower( (string) ( $l['skuId'] ?? '' ) );
			$ids[] = $id;
			if ( ! empty( $l['disabledPlans'] ) ) {
				$dis[ $id ] = count( (array) $l['disabledPlans'] );
			}
		}
		$from = [];
		foreach ( (array) ( $u['licenseAssignmentStates'] ?? [] ) as $a ) {
			if ( in_array( $a['state'] ?? '', [ 'Active', 'ActiveWithError' ], true ) ) {
				$from[ strtolower( (string) ( $a['skuId'] ?? '' ) ) ][ empty( $a['assignedByGroup'] ) ? 'direct' : 'group' ] = true;
			}
		}
		return [
			'displayName' => (string) ( $u['displayName'] ?? '' ),
			'upn'         => (string) ( $u['userPrincipalName'] ?? '' ),
			'enabled'     => (bool) ( $u['accountEnabled'] ?? false ),
			'userType'    => (string) ( $u['userType'] ?? 'Member' ),
			'created'     => (string) ( $u['createdDateTime'] ?? '' ),
			'skuIds'      => $ids,
			'disabled'    => $dis,
			'from'        => $from,
			'lastSignIn'  => self::last_sign_in( (array) ( $u['signInActivity'] ?? [] ) ),
		];
	}

	public function finalize( array $state, array $params ): array {
		$skus     = $state['skus'];
		$inactive = (int) \J365TP\Settings::get( 'inactive_days', 90 );
		$paid     = static fn( string $id ) => 'paid' === ( $skus[ $id ]['kind'] ?? '' );
		$label    = static fn( string $id ) => $skus[ $id ]['name'] ?? Sku_Catalog::name( $id );

		$summary = [
			'skus'             => 0,
			'freeSkus'         => 0,
			'reviewSkus'       => 0,
			'totalEnabled'     => 0,
			'totalConsumed'    => 0,
			'totalAvailable'   => 0,
			'nearCapacity'     => 0,
			'overAssigned'     => 0,
			'unused'           => 0,
			'expiring'         => 0,
			'disabledLicensed' => 0,
			'inactiveLicensed' => 0,
			'guestsLicensed'   => 0,
			'wasteSeats'       => 0,
			'overlapUsers'     => 0,
			'overlapSeats'     => 0,
			'bothOrigins'      => 0,
			'failed'           => null === $state['failed'] ? null : count( $state['failed'] ),
		];

		$waste    = new Row_Store();
		$overlaps = new Row_Store();
		$direct   = [];
		$group    = [];
		foreach ( $state['users'] as $u ) {
			$both = false;
			foreach ( $u['from'] as $id => $origin ) {
				$direct[ $id ] = ( $direct[ $id ] ?? 0 ) + (int) isset( $origin['direct'] );
				$group[ $id ]  = ( $group[ $id ] ?? 0 ) + (int) isset( $origin['group'] );
				$both          = $both || isset( $origin['direct'], $origin['group'] );
			}
			$summary['bothOrigins'] += (int) $both;

			$mine = array_values( array_filter( $u['skuIds'], $paid ) );
			if ( ! $mine ) {
				continue;
			}
			$names = array_map( $label, $mine );
			$days  = self::days_since( $u['lastSignIn'] );
			$flags = [];
			if ( ! $u['enabled'] ) {
				$flags[] = 'Desabilitado';
				$summary['disabledLicensed']++;
			}
			if ( 'Guest' === $u['userType'] ) {
				$flags[] = 'Convidado';
				$summary['guestsLicensed']++;
			}
			if ( $state['premium'] && self::inactive( $u['lastSignIn'], $u['created'], $inactive ) ) {
				$flags[] = null === $days ? 'Nunca logou' : sprintf( 'Inativo %dd', $days );
				$summary['inactiveLicensed']++;
			}
			if ( $flags ) {
				$summary['wasteSeats'] += count( $names );
				$waste->add( [
					'displayName' => $u['displayName'],
					'upn'         => $u['upn'],
					'licenses'    => $names,
					'seats'       => count( $names ),
					'reason'      => implode( ' · ', $flags ),
					'enabled'     => $u['enabled'],
					'lastSignIn'  => $u['lastSignIn'],
				] );
			}

			// Overlaps: a product the user also gets inside another of their products.
			$extra = [];
			foreach ( $mine as $inner ) {
				foreach ( $mine as $outer ) {
					if ( $inner !== $outer && Sku_Catalog::includes( $skus[ $outer ]['part'], $skus[ $inner ]['part'] ) ) {
						$extra[] = [
							'redundant' => $label( $inner ),
							'coveredBy' => $label( $outer ),
							'check'     => isset( $u['disabled'][ $outer ] ), // service plans disabled in the larger product
						];
						break;
					}
				}
			}
			if ( $extra ) {
				$summary['overlapUsers']++;
				$summary['overlapSeats'] += count( $extra );
				$overlaps->add( [
					'displayName' => $u['displayName'],
					'upn'         => $u['upn'],
					'redundant'   => array_column( $extra, 'redundant' ),
					'coveredBy'   => array_values( array_unique( array_column( $extra, 'coveredBy' ) ) ),
					'seats'       => count( $extra ),
					'check'       => in_array( true, array_column( $extra, 'check' ), true ),
					'enabled'     => $u['enabled'],
				] );
			}
		}

		$rows = [];
		foreach ( $skus as $id => $sku ) {
			// Licenses in the grace period after the end of a subscription still work.
			$usable    = $sku['enabled'] + $sku['warning'];
			$available = $usable - $sku['consumed'];
			$used      = $usable > 0 ? (int) round( 100 * $sku['consumed'] / $usable ) : 0;
			$rows[]    = [
				'name'        => $sku['name'],
				'part'        => $sku['part'],
				'skuId'       => $id,
				'kind'        => $sku['kind'],
				'consumed'    => $sku['consumed'],
				'enabled'     => $sku['enabled'],
				'available'   => $available,
				'warning'     => $sku['warning'],
				'suspended'   => $sku['suspended'],
				'status'      => $sku['status'],
				'statusLabel' => self::STATUS[ $sku['status'] ] ?? $sku['status'],
				'appliesTo'   => $sku['appliesTo'],
				'plans'       => count( $sku['plans'] ),
				'planNames'   => $sku['plans'],
				'pctUsed'     => $used,
				'direct'      => $direct[ $id ] ?? 0,
				'group'       => $group[ $id ] ?? 0,
			];
			$summary['expiring'] += (int) in_array( $sku['status'], [ 'Warning', 'Suspended', 'LockedOut' ], true );
			if ( 'paid' !== $sku['kind'] ) {
				$summary[ 'review' === $sku['kind'] ? 'reviewSkus' : 'freeSkus' ]++;
				continue;
			}
			$summary['skus']++;
			$summary['totalEnabled']   += $usable;
			$summary['totalConsumed']  += $sku['consumed'];
			$summary['totalAvailable'] += $available;
			$summary['nearCapacity']   += (int) ( $usable > 0 && $available >= 0 && $used >= 95 );
			$summary['overAssigned']   += (int) ( $available < 0 );
			$summary['unused']         += (int) ( $usable > 0 && 0 === $sku['consumed'] );
		}
		usort( $rows, static fn( $a, $b ) => [ 'paid' !== $a['kind'], 'review' !== $a['kind'], -$a['consumed'] ] <=> [ 'paid' !== $b['kind'], 'review' !== $b['kind'], -$b['consumed'] ] );

		$failed = $state['failed'];
		foreach ( $failed ?? [] as $i => $f ) {
			$failed[ $i ]['product'] = $label( $f['skuId'] );
		}

		return [
			'rows'          => $rows,
			'waste'         => $waste->sorted( 'seats' ),
			'overlaps'      => $overlaps->sorted( 'seats' ),
			'subscriptions' => self::subscriptions( $state['subscriptions'], $skus ),
			'failed'        => $failed,
			'summary'       => $summary,
			'_meta'         => [ 'rows' => count( $rows ), 'premium' => (bool) $state['premium'], 'inactive_days' => $inactive, 'catalog' => Sku_Catalog::version() ],
		];
	}

	/** Purchases and trials behind the products, the closest date first. */
	private static function subscriptions( array $list, array $skus ): array {
		$rows = [];
		foreach ( $list as $s ) {
			$rows[] = [
				'name'        => $skus[ $s['skuId'] ]['name'] ?? Sku_Catalog::name( $s['skuId'], $s['part'] ),
				'part'        => $s['part'],
				'kind'        => $skus[ $s['skuId'] ]['kind'] ?? '',
				'trial'       => $s['trial'],
				'status'      => $s['status'],
				'statusLabel' => self::STATUS[ $s['status'] ] ?? $s['status'],
				'units'       => $s['units'],
				'created'     => $s['created'],
				'next'        => $s['next'],
				'days'        => $s['next'] ? (int) ceil( ( strtotime( $s['next'] ) - time() ) / DAY_IN_SECONDS ) : null,
			];
		}
		usort( $rows, static fn( $a, $b ) => [ null === $a['days'], $a['days'] ] <=> [ null === $b['days'], $b['days'] ] );
		return $rows;
	}
}
