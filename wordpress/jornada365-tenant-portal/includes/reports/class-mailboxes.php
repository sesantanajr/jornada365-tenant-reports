<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Row_Store;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Exchange Online mailboxes: size against the quotas (warning / prohibit send / prohibit send and
 * receive), archive status and whether the license allows auto-expanding archiving.
 *
 * Sources: getMailboxUsageDetail (Reports.Read.All, CSV via 302) + licenses of each user and the
 * service plans of each product (Directory.Read.All).
 */
final class Mailboxes extends Report_Base {

	/**
	 * Service plans that include auto-expanding archiving: Exchange Online Plan 2 (also in Microsoft 365
	 * E3/E5, A3/A5, G3/G5) or the Exchange Online Archiving add-on (e.g. Business Premium, or Plan 1 + EOA).
	 * EXCHANGE_S_ARCHIVE (archiving for Exchange Server, on-premises mailboxes) is deliberately excluded.
	 */
	public const EXPAND_PLANS = '/^EXCHANGE_S_(ENTERPRISE|ARCHIVE_ADDON)(_GOV)?$/';
	/** Plans with an Exchange Online mailbox that includes an archive mailbox. */
	private const ARCHIVE_PLANS = '/^EXCHANGE_S_(ENTERPRISE|STANDARD|ARCHIVE_ADDON|ESSENTIALS)(_GOV|_MIDMARKET)?$/';
	private const EXPAND  = 1;
	private const ARCHIVE = 2;

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'mbx' => new Row_Store(), 'licensed' => new Row_Store(), 'complete' => false ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			try {
				$state['mbx'] = $this->graph->get_report_csv(
					"/v1.0/reports/getMailboxUsageDetail(period='D7')",
					[ 'userPrincipalName', 'displayName', 'isDeleted', 'createdDate', 'lastActivityDate', 'itemCount', 'storageUsedByte', 'issueWarningQuotaByte', 'prohibitSendQuotaByte', 'prohibitSendReceiveQuotaByte', 'deletedItemSizeByte', 'hasArchive', 'recipientType', 'reportRefreshDate' ]
				);
			} catch ( Graph_Exception $e ) {
				if ( $e->is_forbidden() ) {
					throw new Graph_Exception( 'Relatório de caixas de correio indisponível: ' . $e->getMessage() . ' (requer Reports.Read.All).', $e->getCode(), $e->graph_code() );
				}
				throw $e;
			}
			$state['phase'] = 1;
			return [ 'state' => $state, 'progress' => 1, 'total' => 2, 'done' => false, 'message' => sprintf( '%d caixas de correio…', count( $state['mbx'] ) ) ];
		}

		if ( 1 === $state['phase'] ) {
			// Licenses → archive / auto-expanding eligibility. The plans come once per product, not
			// once per user (assignedPlans has more than a hundred entries for each person).
			try {
				$done = $this->fetch_collection( $state, 'products', '/v1.0/subscribedSkus?$select=skuId,capabilityStatus,servicePlans', $deadline, [], [ self::class, 'exchange_plans' ] )
					&& $this->read_licensed( $state, $deadline );
				$state['complete'] = $done;
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Licenças', $e );
				$done = true;
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => 1, 'total' => 2, 'done' => false, 'message' => sprintf( '%d usuários com licença…', count( $state['licensed'] ) ) ];
			}
			$state['phase'] = 2;
		}
		return [ 'state' => $state, 'progress' => 2, 'total' => 2, 'done' => true, 'message' => 'Concluído' ];
	}

	/** Service plan ID => EXPAND and/or ARCHIVE, for the plans of a product that matter here. */
	public static function exchange_plans( array $sku ): array {
		$plans  = [];
		$active = in_array( $sku['capabilityStatus'] ?? '', [ 'Enabled', 'Warning' ], true );
		foreach ( $active ? (array) ( $sku['servicePlans'] ?? [] ) : [] as $p ) {
			$name  = strtoupper( (string) ( $p['servicePlanName'] ?? '' ) );
			$flags = ( preg_match( self::EXPAND_PLANS, $name ) ? self::EXPAND : 0 ) | ( preg_match( self::ARCHIVE_PLANS, $name ) ? self::ARCHIVE : 0 );
			if ( $flags ) {
				$plans[ strtolower( (string) $p['servicePlanId'] ) ] = $flags;
			}
		}
		return [ 'skuId' => strtolower( (string) ( $sku['skuId'] ?? '' ) ), 'plans' => $plans ];
	}

	/** What the licenses of each user allow, without the plans an administrator turned off. */
	private function read_licensed( array &$state, float $deadline ): bool {
		$products = array_column( $state['products'], 'plans', 'skuId' );
		$url      = '/v1.0/users?$filter=' . rawurlencode( 'assignedLicenses/$count ne 0' ) . '&$count=true&$select=userPrincipalName,assignedLicenses&$top=999';
		return $this->fetch_collection( $state, 'licensed', $url, $deadline, [ 'ConsistencyLevel' => 'eventual' ], static function ( array $u ) use ( $products ): array {
			$flags = 0;
			foreach ( (array) ( $u['assignedLicenses'] ?? [] ) as $l ) {
				$off = array_flip( array_map( 'strtolower', (array) ( $l['disabledPlans'] ?? [] ) ) );
				foreach ( array_diff_key( $products[ strtolower( (string) ( $l['skuId'] ?? '' ) ) ] ?? [], $off ) as $flag ) {
					$flags |= $flag;
				}
			}
			return [ 'u' => strtolower( (string) ( $u['userPrincipalName'] ?? '' ) ), 'flags' => $flags ];
		} );
	}

	public function finalize( array $state, array $params ): array {
		$licensed = [];
		foreach ( $state['licensed'] as $u ) {
			$licensed[ $u['u'] ] = $u['flags'];
		}
		$rows      = new Row_Store();
		$concealed = false;
		$refresh   = '';
		$summary   = array_fill_keys( [ 'total', 'used', 'warning', 'sendBlocked', 'blocked', 'near', 'withArchive', 'noArchive', 'nearNoArchive', 'expandEligible' ], 0 );
		foreach ( $state['mbx'] as $m ) {
			if ( self::truthy( $m['isDeleted'] ?? null ) ) {
				continue;
			}
			$upn  = (string) ( $m['userPrincipalName'] ?? '' );
			$hide = Usage::concealed_id( $upn );
			$concealed = $concealed || $hide;
			$refresh   = $refresh ?: (string) ( $m['reportRefreshDate'] ?? '' );
			$used = (float) ( $m['storageUsedByte'] ?? 0 );
			$warn = (float) ( $m['issueWarningQuotaByte'] ?? 0 );
			$send = (float) ( $m['prohibitSendQuotaByte'] ?? 0 );
			$full = (float) ( $m['prohibitSendReceiveQuotaByte'] ?? 0 );
			$cap  = $full > 0 ? $full : $send;
			$pct  = $cap > 0 ? round( 100 * $used / $cap, 1 ) : null;
			$st   = match ( true ) {
				$full > 0 && $used >= $full => 'blocked',
				$send > 0 && $used >= $send => 'send_blocked',
				$warn > 0 && $used >= $warn => 'warning',
				default                     => 'ok',
			};
			// Not in the complete list of licensed users: no license. Otherwise it is not known.
			$flags = $hide || ! $state['complete'] ? null : ( $licensed[ strtolower( $upn ) ] ?? 0 );
			$row   = [
				'upn'          => $upn,
				'displayName'  => (string) ( $m['displayName'] ?? '' ),
				'type'         => (string) ( $m['recipientType'] ?? '' ),
				'lastActivity' => (string) ( $m['lastActivityDate'] ?? '' ),
				'items'        => (int) ( $m['itemCount'] ?? 0 ),
				'used'         => $used,
				'warnQuota'    => $warn,
				'sendQuota'    => $send,
				'fullQuota'    => $full,
				'pct'          => $pct,
				'quota'        => $st,
				'deletedSize'  => (float) ( $m['deletedItemSizeByte'] ?? 0 ),
				'hasArchive'   => self::truthy( $m['hasArchive'] ?? null ),
				'expandOk'     => null === $flags ? null : (bool) ( $flags & self::EXPAND ),
				'archiveOk'    => null === $flags ? null : (bool) ( $flags & self::ARCHIVE ),
				'concealed'    => $hide,
			];
			$rows->add( $row );

			$near = null !== $pct && $pct >= 80;
			$summary['total']++;
			$summary['used']           += $used;
			$summary['warning']        += (int) ( 'warning' === $st );
			$summary['sendBlocked']    += (int) ( 'send_blocked' === $st );
			$summary['blocked']        += (int) ( 'blocked' === $st );
			$summary['near']           += (int) $near;
			$summary['withArchive']    += (int) $row['hasArchive'];
			$summary['noArchive']      += (int) ! $row['hasArchive'];
			$summary['nearNoArchive']  += (int) ( $near && ! $row['hasArchive'] );
			$summary['expandEligible'] += (int) $row['expandOk'];
		}
		$summary['refreshDate'] = $refresh;
		return [
			'rows'    => $rows->sorted( 'used' ),
			'summary' => $summary,
			'_meta'   => [ 'rows' => count( $rows ), 'concealed' => $concealed, 'warnings' => $state['_warnings'] ?? [] ],
		];
	}

	private static function truthy( $v ): bool {
		return true === $v || 1 === $v || ( is_string( $v ) && in_array( strtolower( trim( $v ) ), [ 'true', '1', 'yes' ], true ) );
	}
}
