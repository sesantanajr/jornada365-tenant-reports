<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Row_Store;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * OneDrive accounts and SharePoint sites by storage: used vs allocated, near/at the limit and
 * the largest consumers (Top N chosen in the browser). Reports.Read.All, CSV via 302.
 */
final class Storage extends Report_Base {

	/**
	 * 25600 GB: the most SharePoint accepts as the limit of a site, and what every site gets while the
	 * organization leaves the limits to SharePoint. A site at this value has no limit of its own: what
	 * holds it is the storage of the whole organization, which the usage reports do not carry.
	 */
	private const SITE_MAX = 27487790694400.0;
	/** From this share of the 25 TB on, the most a site can hold is a limit to look at. */
	private const SITE_MAX_NEAR = 80;

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'od' => new Row_Store(), 'sp' => new Row_Store() ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			try {
				$state['od'] = $this->graph->get_report_csv(
					"/v1.0/reports/getOneDriveUsageAccountDetail(period='D7')",
					[ 'ownerPrincipalName', 'ownerDisplayName', 'siteUrl', 'siteURL', 'isDeleted', 'lastActivityDate', 'fileCount', 'activeFileCount', 'storageUsedByte', 'storageAllocatedByte', 'reportRefreshDate' ]
				);
			} catch ( Graph_Exception $e ) {
				if ( $e->is_forbidden() ) {
					throw new Graph_Exception( 'Relatório de armazenamento indisponível: ' . $e->getMessage() . ' (requer Reports.Read.All).', $e->getCode(), $e->graph_code() );
				}
				throw $e;
			}
			$state['phase'] = 1;
			return [ 'state' => $state, 'progress' => 1, 'total' => 2, 'done' => false, 'message' => sprintf( '%d contas do OneDrive…', count( $state['od'] ) ) ];
		}
		if ( 1 === $state['phase'] ) {
			try {
				$state['sp'] = $this->graph->get_report_csv(
					"/v1.0/reports/getSharePointSiteUsageDetail(period='D7')",
					[ 'siteId', 'siteUrl', 'siteURL', 'ownerDisplayName', 'ownerPrincipalName', 'isDeleted', 'lastActivityDate', 'fileCount', 'activeFileCount', 'pageViewCount', 'storageUsedByte', 'storageAllocatedByte', 'rootWebTemplate' ]
				);
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Armazenamento do SharePoint', $e );
				$state['spIncomplete'] = true;
			}
			$state['phase'] = 2;
		}
		return [ 'state' => $state, 'progress' => 2, 'total' => 2, 'done' => true, 'message' => 'Concluído' ];
	}

	public function finalize( array $state, array $params ): array {
		$concealed = false;
		$refresh   = '';
		$summary   = array_fill_keys( [ 'odAccounts', 'odUsed', 'odNear', 'odFull', 'odEmpty', 'spSites', 'spUsed', 'spNear', 'spMaxed', 'spInactive' ], 0 );
		$od        = new Row_Store();
		foreach ( $state['od'] as $r ) {
			if ( self::truthy( $r['isDeleted'] ?? null ) ) {
				continue;
			}
			$upn       = (string) ( $r['ownerPrincipalName'] ?? '' );
			$hide      = Usage::concealed_id( $upn );
			$concealed = $concealed || $hide;
			$refresh   = $refresh ?: (string) ( $r['reportRefreshDate'] ?? '' );
			$used      = (float) ( $r['storageUsedByte'] ?? 0 );
			$alloc     = (float) ( $r['storageAllocatedByte'] ?? 0 );
			$pct       = $alloc > 0 ? round( 100 * $used / $alloc, 1 ) : null;
			$summary['odAccounts']++;
			$summary['odUsed']  += $used;
			$summary['odNear']  += (int) ( null !== $pct && $pct >= 90 );
			$summary['odFull']  += (int) ( null !== $pct && $pct >= 100 );
			$summary['odEmpty'] += (int) ( 0 === (int) ( $r['fileCount'] ?? 0 ) );
			$od->add( [
				'upn'          => $upn,
				'displayName'  => (string) ( $r['ownerDisplayName'] ?? '' ),
				'url'          => self::site_url( $r ),
				'lastActivity' => (string) ( $r['lastActivityDate'] ?? '' ),
				'files'        => (int) ( $r['fileCount'] ?? 0 ),
				'activeFiles'  => (int) ( $r['activeFileCount'] ?? 0 ),
				'used'         => $used,
				'allocated'    => $alloc,
				'pct'          => $pct,
				'concealed'    => $hide,
			] );
		}
		$sp = new Row_Store();
		foreach ( $state['sp'] as $r ) {
			if ( self::truthy( $r['isDeleted'] ?? null ) ) {
				continue;
			}
			$used  = (float) ( $r['storageUsedByte'] ?? 0 );
			$alloc = (float) ( $r['storageAllocatedByte'] ?? 0 );
			$pct   = $alloc > 0 ? round( 100 * $used / $alloc, 1 ) : null;
			if ( $alloc >= self::SITE_MAX && $pct < self::SITE_MAX_NEAR ) {
				$pct = null;
			}
			$last  = (string) ( $r['lastActivityDate'] ?? '' );
			$url   = self::site_url( $r );
			// A tenant without OneDrive accounts still has its site owners concealed.
			$concealed = $concealed || Usage::concealed_id( (string) ( $r['ownerPrincipalName'] ?? '' ) );
			$summary['spSites']++;
			$summary['spUsed']     += $used;
			$summary['spNear']     += (int) ( null !== $pct && $pct >= 90 );
			$summary['spMaxed']    += (int) ( $alloc >= self::SITE_MAX );
			$summary['spInactive'] += (int) ( '' === $last || ( strtotime( $last ) ?: 0 ) < time() - 180 * DAY_IN_SECONDS );
			$sp->add( [
				'siteId'       => self::site_id( $r ),
				'url'          => $url,
				'owner'        => (string) ( $r['ownerDisplayName'] ?? '' ),
				'ownerUpn'     => (string) ( $r['ownerPrincipalName'] ?? '' ),
				'template'     => (string) ( $r['rootWebTemplate'] ?? '' ),
				'lastActivity' => $last,
				'files'        => (int) ( $r['fileCount'] ?? 0 ),
				'views'        => (int) ( $r['pageViewCount'] ?? 0 ),
				'used'         => $used,
				'allocated'    => $alloc,
				'pct'          => $pct,
			] );
		}
		$summary['refreshDate'] = $refresh;
		if ( ! empty( $state['spIncomplete'] ) ) {
			foreach ( [ 'spSites', 'spUsed', 'spNear', 'spMaxed', 'spInactive' ] as $metric ) {
				$summary[ $metric ] = null;
			}
		}
		return [
			'onedrive'   => $od->sorted( 'used' ),
			'sharepoint' => $sp->sorted( 'used' ),
			'summary'    => $summary,
			'_meta'      => [ 'rows' => count( $od ) + count( $sp ), 'concealed' => $concealed, 'warnings' => $state['_warnings'] ?? [] ],
		];
	}

	/** CSV column "Site URL" arrives as siteURL (camelCase keeps the acronym); JSON uses siteUrl. */
	private static function site_url( array $r ): string {
		$url = (string) ( $r['siteUrl'] ?? $r['siteURL'] ?? '' );
		return preg_match( '#^https://#i', $url ) ? $url : '';
	}

	/**
	 * "Site Id" tells one site from another when Microsoft sends no address (names concealed, or the
	 * column simply empty). Only a real identifier counts: the same zeros in every row name no site.
	 */
	private static function site_id( array $r ): string {
		$id = strtolower( trim( (string) ( $r['siteId'] ?? '' ) ) );
		return preg_match( '/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/D', $id ) && '' !== trim( $id, '0-' ) ? $id : '';
	}

	private static function truthy( $v ): bool {
		return true === $v || 1 === $v || ( is_string( $v ) && in_array( strtolower( trim( $v ) ), [ 'true', '1', 'yes' ], true ) );
	}
}
