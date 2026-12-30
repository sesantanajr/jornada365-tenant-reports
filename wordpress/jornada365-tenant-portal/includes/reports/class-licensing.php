<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Row_Store;
use J365TP\Sku_Catalog;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Licensing & cost optimization: SKUs with Microsoft's product names, assignment, licenses to review
 * (disabled, inactive or guest accounts holding one), overlapping licenses (a user holding a product
 * that another of their products already includes), subscription dates and failed group-based
 * assignments.
 *
 * The totals count seats: products with a limited number of licenses assigned to people, which are
 * the paid ones, the trials and the developer pack (Sku_Catalog::SEAT_KINDS). The paid part of each
 * total is kept beside it. Free products with unlimited units and products of the organization
 * (capacity, storage) stay out, and so does a product whose subscription ended: its licenses are
 * still assigned, but there is no seat left to count, to exceed or to recover.
 *
 * Nothing here has a price: Microsoft Graph has no price list. The screen multiplies these seats by
 * the unit prices an administrator recorded (License_Pricing).
 */
final class Licensing extends Report_Base {

	private const STATUS = [
		'Enabled'   => 'Ativa',
		'Warning'   => 'Em aviso (expirando)',
		'Suspended' => 'Suspensa',
		'Deleted'   => 'Excluída',
		'LockedOut' => 'Bloqueada',
	];
	/** A subscription that ends within this many days is about to end. */
	private const SOON_DAYS = 30;
	/**
	 * Exchange Online Plan 1, Plan 2 and Archiving. A shared mailbox needs one of them to pass 50 GB, to
	 * have an archive or a litigation hold, and its account is blocked from signing in on purpose.
	 */
	private const MAILBOX_RX = '/^EXCHANGE(STANDARD|ENTERPRISE|ARCHIVE)/i';

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'premium' => true, 'activity' => 'ok', 'users' => new Row_Store(), 'failed' => [] ];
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
					// Two causes, and the screen names the one that happened: the tenant has no Entra ID P1/P2,
					// or Microsoft refused this read to the signed-in account.
					$state['activity'] = $e->is_license_gate() ? 'license' : 'refused';
					if ( 'refused' === $state['activity'] ) {
						$this->optional_error( $state, 'Último login das contas', $e );
					}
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
		// Without the subscriptions a trial of a paid product looks like a purchase.
		$unread   = ! empty( $state['subscriptions_unread'] );
		// The subscription of the product ended (suspended, then locked out, then deleted): Microsoft still
		// lists the product and the licenses that were assigned, and no seat of it is in force.
		$ended    = array_map( [ Sku_Catalog::class, 'ended' ], $skus );
		$kind  = static fn( string $id ) => (string) ( $skus[ $id ]['kind'] ?? '' );
		$seat  = static fn( string $id ) => Sku_Catalog::seat( $kind( $id ) ) && ! $ended[ $id ];
		$label = static fn( string $id ) => $skus[ $id ]['name'] ?? Sku_Catalog::name( $id );

		$summary = [
			'skus'             => 0,
			'paidSkus'         => 0,
			'trialSkus'        => 0,
			'freeSkus'         => 0,
			'freeConsumed'     => 0,
			'ignoredSkus'      => 0,
			'reviewSkus'       => 0,
			'totalEnabled'     => 0,
			'totalConsumed'    => 0,
			'totalAvailable'   => 0,
			'paidEnabled'      => 0,
			'paidConsumed'     => 0,
			'nearCapacity'     => 0,
			'overAssigned'     => 0,
			'unused'           => 0,
			'endedSkus'        => 0,
			'endedAssigned'    => 0,
			'warningSkus'      => 0,
			'expiring'         => null,
			'disabledLicensed' => 0,
			'inactiveLicensed' => 0,
			'guestsLicensed'   => 0,
			'wasteAccounts'    => 0,
			'wasteSeats'       => 0,
			'paidWasteSeats'   => 0,
			'sharedAccounts'   => 0,
			'sharedSeats'      => 0,
			'overlapUsers'     => 0,
			'overlapSeats'     => 0,
			'recoverableSeats' => 0,
			'bothOrigins'      => 0,
			'failed'           => null === $state['failed'] ? null : count( $state['failed'] ),
		];

		$waste    = new Row_Store();
		$overlaps = new Row_Store();
		$direct   = [];
		$group    = [];
		// Seats of each product that the lists below point at, each license counted once.
		$recover  = [];
		foreach ( $state['users'] as $u ) {
			$both = false;
			foreach ( $u['from'] as $id => $origin ) {
				$direct[ $id ] = ( $direct[ $id ] ?? 0 ) + (int) isset( $origin['direct'] );
				$group[ $id ]  = ( $group[ $id ] ?? 0 ) + (int) isset( $origin['group'] );
				$both          = $both || isset( $origin['direct'], $origin['group'] );
			}
			$summary['bothOrigins'] += (int) $both;

			$mine = array_values( array_filter( $u['skuIds'], $seat ) );
			if ( ! $mine ) {
				continue;
			}
			$names = array_map( $label, $mine );
			$paid  = count( array_filter( $mine, static fn( $id ) => 'paid' === $kind( $id ) ) );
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
			// Microsoft Graph does not say which accounts are shared mailboxes. A disabled account whose
			// seats are all Exchange Online plans looks like one, and removing its license would cut the
			// mailbox: it is listed for a person to confirm, out of what the report calls recoverable.
			$shared = ! $u['enabled'] && ! array_filter( $mine, static fn( $id ) => ! preg_match( self::MAILBOX_RX, $skus[ $id ]['part'] ) );
			if ( $flags ) {
				if ( $shared ) {
					array_unshift( $flags, 'Possível caixa compartilhada' );
					$summary['sharedAccounts']++;
					$summary['sharedSeats'] += count( $mine );
				} else {
					$summary['wasteAccounts']++;
					$summary['wasteSeats']     += count( $mine );
					$summary['paidWasteSeats'] += $paid;
					foreach ( $mine as $id ) {
						$recover[ $id ] = ( $recover[ $id ] ?? 0 ) + 1;
					}
				}
				$waste->add( [
					'displayName' => $u['displayName'],
					'upn'         => $u['upn'],
					'licenses'    => $names,
					'skuIds'      => $mine,
					'seats'       => count( $mine ),
					'paidSeats'   => $unread ? null : $paid,
					'reason'      => implode( ' · ', $flags ),
					'shared'      => $shared,
					'enabled'     => $u['enabled'],
					'lastSignIn'  => $u['lastSignIn'],
				] );
			}

			// Overlaps: a product the user also gets inside another of their products. A trial is no
			// reason to remove a license: it ends.
			$extra = [];
			foreach ( $mine as $inner ) {
				foreach ( $mine as $outer ) {
					if ( $inner !== $outer && 'trial' !== $kind( $outer )
						&& ( isset( $state['suites'][ $outer ][ $inner ] ) || Sku_Catalog::includes( $skus[ $outer ]['part'], $skus[ $inner ]['part'] ) ) ) {
						$extra[] = [
							'id'        => $inner,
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
					'displayName'  => $u['displayName'],
					'upn'          => $u['upn'],
					'redundant'    => array_column( $extra, 'redundant' ),
					'redundantIds' => array_column( $extra, 'id' ),
					'coveredBy'    => array_values( array_unique( array_column( $extra, 'coveredBy' ) ) ),
					'seats'        => count( $extra ),
					'check'        => in_array( true, array_column( $extra, 'check' ), true ),
					'enabled'      => $u['enabled'],
				] );
				// Every license of an account in the list to review is already counted there.
				if ( ! $flags || $shared ) {
					foreach ( $extra as $x ) {
						$recover[ $x['id'] ] = ( $recover[ $x['id'] ] ?? 0 ) + 1;
					}
				}
			}
		}

		$rows = [];
		foreach ( $skus as $id => $sku ) {
			$is_seat   = Sku_Catalog::seat( $sku['kind'] );
			$live      = $is_seat && ! $ended[ $id ];
			// Licenses in the grace period after the end of a subscription still work.
			$usable    = $sku['enabled'] + $sku['warning'];
			$available = $ended[ $id ] ? 0 : $usable - $sku['consumed'];
			// A share of no unit is not a number: "0%" beside licenses in excess would be false.
			$used      = $usable > 0 ? (int) round( 100 * $sku['consumed'] / $usable ) : null;
			$row       = [
				'name'        => $sku['name'],
				'part'        => $sku['part'],
				'skuId'       => $id,
				'kind'        => $sku['kind'],
				'why'         => $sku['why'] ?? '',
				'auto'        => $sku['auto'] ?? $sku['kind'],
				'unclassed'   => ! empty( $sku['unclassed'] ),
				'seat'        => $is_seat,
				'state'       => $ended[ $id ] ? 'ended' : 'active',
				'consumed'    => $sku['consumed'],
				'enabled'     => $sku['enabled'],
				'available'   => $available,
				'warning'     => $sku['warning'],
				'suspended'   => $sku['suspended'],
				'lockedOut'   => $sku['lockedOut'] ?? 0,
				'status'      => $sku['status'],
				'statusLabel' => self::STATUS[ $sku['status'] ] ?? $sku['status'],
				'appliesTo'   => $sku['appliesTo'],
				'plans'       => count( $sku['plans'] ),
				'planNames'   => $sku['plans'],
				'pctUsed'     => $used,
				// The screen opens these lists from the numbers below: one rule, written once.
				'near'        => $live && $usable > 0 && $available >= 0 && $used >= 95,
				'over'        => $live && $available < 0,
				'unused'      => $live && $usable > 0 && 0 === $sku['consumed'],
				'recoverable' => $recover[ $id ] ?? 0,
				'direct'      => $direct[ $id ] ?? 0,
				'group'       => $group[ $id ] ?? 0,
			];
			$rows[]    = $row;
			$ignored   = 'ignored' === $sku['kind'];
			$summary['reviewSkus']    += (int) $row['unclassed'];
			$summary['endedSkus']     += (int) ( $ended[ $id ] && ! $ignored );
			$summary['endedAssigned'] += $ended[ $id ] && ! $ignored ? $sku['consumed'] : 0;
			$summary['warningSkus']   += (int) ( 'Warning' === $sku['status'] && ! in_array( $sku['kind'], [ 'free', 'ignored' ], true ) );
			if ( ! $is_seat ) {
				// What waits for somebody to class it ("review") is counted above, in reviewSkus.
				$summary['ignoredSkus'] += (int) $ignored;
				$summary['freeSkus']    += (int) in_array( $sku['kind'], [ 'free', 'nonseat' ], true );
				// People do hold licenses of the free products: how many is said apart from the seats.
				$summary['freeConsumed'] += 'free' === $sku['kind'] && ! $ended[ $id ] ? $sku['consumed'] : 0;
				continue;
			}
			$summary['skus']++;
			$summary[ 'paid' === $sku['kind'] ? 'paidSkus' : 'trialSkus' ]++;
			if ( ! $live ) {
				continue;
			}
			$summary['totalEnabled']   += $usable;
			$summary['totalConsumed']  += $sku['consumed'];
			$summary['totalAvailable'] += $available;
			if ( 'paid' === $sku['kind'] ) {
				$summary['paidEnabled']  += $usable;
				$summary['paidConsumed'] += $sku['consumed'];
			}
			$summary['nearCapacity'] += (int) $row['near'];
			$summary['overAssigned'] += (int) $row['over'];
			$summary['unused']       += (int) $row['unused'];
		}
		usort( $rows, static fn( $a, $b ) => [ ! $a['seat'], 'paid' !== $a['kind'], 'review' !== $a['kind'], -$a['consumed'] ] <=> [ ! $b['seat'], 'paid' !== $b['kind'], 'review' !== $b['kind'], -$b['consumed'] ] );
		$summary['recoverableSeats'] = array_sum( $recover );

		$subscriptions = self::subscriptions( $state['subscriptions'], $skus );
		if ( $unread ) {
			// Not read is not zero: how much of each total was bought is not known.
			foreach ( [ 'paidSkus', 'trialSkus', 'paidEnabled', 'paidConsumed', 'paidWasteSeats' ] as $key ) {
				$summary[ $key ] = null;
			}
		} else {
			$summary['expiring'] = count( array_filter( array_column( $subscriptions, 'soon' ) ) );
		}

		$failed = $state['failed'];
		foreach ( $failed ?? [] as $i => $f ) {
			$failed[ $i ]['product'] = $label( $f['skuId'] );
		}

		return [
			'rows'          => $rows,
			'waste'         => $waste->sorted( 'seats' ),
			'overlaps'      => $overlaps->sorted( 'seats' ),
			'subscriptions' => $subscriptions,
			'failed'        => $failed,
			'summary'       => $summary,
			'_meta'         => [
				'rows'          => count( $rows ),
				'premium'       => (bool) $state['premium'],
				// Why the last sign-in is missing: "license" (no Entra ID P1/P2) or "refused" (Microsoft said no).
				'activity'      => $state['premium'] ? 'ok' : ( $state['activity'] ?? 'license' ),
				'subscriptions' => ! $unread,
				'inactive_days' => $inactive,
				'soon_days'     => self::SOON_DAYS,
				'catalog'       => Sku_Catalog::version(),
				'catalogStale'  => Sku_Catalog::refresh_failed(),
			],
		];
	}

	/**
	 * Purchases and trials behind the products, the closest date first. "soon" marks the ones about to
	 * end: in the grace period after their end, or active with at most SOON_DAYS left. A free product
	 * and one the administrators chose to ignore are never in that count.
	 */
	private static function subscriptions( array $list, array $skus ): array {
		$rows = [];
		foreach ( $list as $s ) {
			$kind   = $skus[ $s['skuId'] ]['kind'] ?? '';
			$days   = $s['next'] ? (int) ceil( ( strtotime( $s['next'] ) - time() ) / DAY_IN_SECONDS ) : null;
			$rows[] = [
				'name'        => $skus[ $s['skuId'] ]['name'] ?? Sku_Catalog::name( $s['skuId'], $s['part'] ),
				'part'        => $s['part'],
				'kind'        => $kind,
				'trial'       => $s['trial'],
				'status'      => $s['status'],
				'statusLabel' => self::STATUS[ $s['status'] ] ?? $s['status'],
				'units'       => $s['units'],
				'created'     => $s['created'],
				'next'        => $s['next'],
				'days'        => $days,
				'soon'        => ! in_array( $kind, [ 'free', 'ignored' ], true )
					&& ( 'Warning' === $s['status'] || ( 'Enabled' === $s['status'] && null !== $days && $days >= 0 && $days <= self::SOON_DAYS ) ),
			];
		}
		usort( $rows, static fn( $a, $b ) => [ null === $a['days'], $a['days'] ] <=> [ null === $b['days'], $b['days'] ] );
		return $rows;
	}
}
