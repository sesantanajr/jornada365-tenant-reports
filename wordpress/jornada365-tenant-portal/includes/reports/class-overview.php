<?php
namespace J365TP\Reports;

use J365TP\Graph_Client;
use J365TP\Graph_Exception;
use J365TP\License_Pricing;
use J365TP\Settings;
use J365TP\Sku_Catalog;
use J365TP\Spa_Auth;
use J365TP\Tenant_Repository;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Lightweight tenant snapshot for the dashboard landing (single step).
 */
final class Overview extends Report_Base {

	public function step( array $state, array $params, float $deadline ): array {
		$h   = [ 'ConsistencyLevel' => 'eventual' ];
		$out = $state['out'] ?? [ 'org' => [], 'counts' => [], 'domains' => [], 'licenses' => [] ];

		if ( ! isset( $state['out'] ) ) {
			try {
				$org        = $this->graph->get( '/v1.0/organization?$select=id,displayName,verifiedDomains,createdDateTime,countryLetterCode,tenantType,onPremisesSyncEnabled,onPremisesLastSyncDateTime' );
				$o          = $org['value'][0] ?? [];
				$out['org'] = [
					'id'            => (string) ( $o['id'] ?? '' ),
					'name'          => (string) ( $o['displayName'] ?? '' ),
					'country'       => (string) ( $o['countryLetterCode'] ?? '' ),
					'created'       => (string) ( $o['createdDateTime'] ?? '' ),
					'tenantType'    => (string) ( $o['tenantType'] ?? '' ),
					'adSync'        => array_key_exists( 'onPremisesSyncEnabled', $o ) ? (bool) $o['onPremisesSyncEnabled'] : null,
					'adLastSync'    => (string) ( $o['onPremisesLastSyncDateTime'] ?? '' ),
				];
				foreach ( (array) ( $o['verifiedDomains'] ?? [] ) as $d ) {
					$out['domains'][] = [ 'name' => (string) $d['name'], 'default' => (bool) ( $d['isDefault'] ?? false ), 'type' => (string) ( $d['type'] ?? '' ) ];
				}
				$out['sources']['organization'] = [ 'status' => $o ? 'ok' : 'unavailable', 'checked_at' => gmdate( 'c' ) ];
				if ( ! $o ) {
					$this->warn( $state, 'A organização não foi retornada pelo diretório.' );
				}
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Organização', $e );
				$out['sources']['organization'] = [ 'status' => 'unavailable', 'checked_at' => gmdate( 'c' ) ];
			}
			$state['out'] = $out;
		}

		$counts = [
			'users'     => '/v1.0/users/$count',
			'guests'    => '/v1.0/users/$count?$filter=userType eq \'Guest\'',
			'disabled'  => '/v1.0/users/$count?$filter=accountEnabled eq false',
			'groups'    => '/v1.0/groups/$count',
			'devices'   => '/v1.0/devices/$count',
			'apps'      => '/v1.0/applications/$count',
			'sps'       => '/v1.0/servicePrincipals/$count',
		];
		$requests = [];
		foreach ( $counts as $k => $url ) {
			$requests[] = [ 'id' => $k, 'method' => 'GET', 'url' => str_replace( '/v1.0', '', $url ), 'headers' => $h ];
		}
		$requests[] = [ 'id' => 'ca', 'method' => 'GET', 'url' => '/identity/conditionalAccess/policies?$select=id,state' ];
		// $count isn't documented for Intune collections; the overview singleton has the enrolled total.
		$requests[] = [ 'id' => 'intune', 'method' => 'GET', 'url' => '/deviceManagement/managedDeviceOverview' ];
		$requests[] = [ 'id' => 'skus', 'method' => 'GET', 'url' => '/subscribedSkus?$select=skuId,skuPartNumber,consumedUnits,prepaidUnits,capabilityStatus,appliesTo' ];
		$requests[] = [ 'id' => 'subscriptions', 'method' => 'GET', 'url' => '/directory/subscriptions' ];
		$requests[] = [ 'id' => 'defaults', 'method' => 'GET', 'url' => '/policies/identitySecurityDefaultsEnforcementPolicy?$select=isEnabled' ];

		$client     = Settings::per_tenant() ? Tenant_Repository::client_id( Tenant_Repository::get( $this->tenant_id ) ) : '';
		if ( '' !== $client ) {
			$requests[] = [ 'id' => 'portal', 'method' => 'GET', 'url' => "/applications(appId='{$client}')?\$select=id,appId,passwordCredentials,keyCredentials,web,spa,publicClient,isFallbackPublicClient" ];
			$requests[] = [ 'id' => 'federated', 'method' => 'GET', 'url' => "/applications(appId='{$client}')/federatedIdentityCredentials?\$select=id" ];
		}

		$res = $this->fetch_batch( $state, '_overview_batch', $requests );
		$checked = gmdate( 'c' );
		// A retry can finish much later than the already completed members of the batch.
		foreach ( array_keys( $res ?? $state['_overview_batch'] ?? [] ) as $id ) {
			$state['checked'][ $id ] ??= $checked;
		}
		if ( null === $res ) {
			return [ 'state' => $state, 'progress' => 0, 'total' => 1, 'done' => false, 'message' => 'Carregando o resumo do tenant…' ];
		}
		foreach ( array_keys( $counts ) as $k ) {
			$r                    = $res[ $k ] ?? null;
			$out['counts'][ $k ]  = ( $r && 200 === $r['status'] ) ? Graph_Client::batch_int( $r['body'] ) : null;
		}
		$known   = count( array_filter( $out['counts'], static fn( $count ) => null !== $count ) );
		$directory_checks = array_intersect_key( $state['checked'], $counts );
		$out['sources']['directory'] = [ 'status' => count( $counts ) === $known ? 'ok' : ( $known ? 'partial' : 'unavailable' ), 'checked_at' => $directory_checks ? max( $directory_checks ) : $checked ];
		if ( count( $counts ) !== $known ) {
			$this->warn( $state, 'Algumas contagens do diretório não foram retornadas.' );
		}

		// The landing stays at one organization request plus one batch. A first page cannot certify a tenant total.
		$ca = $res['ca'] ?? [];
		$ca_status = self::collection_status( $ca );
		$out['sources']['ca'] = [ 'status' => $ca_status, 'checked_at' => $state['checked']['ca'] ?? $checked ];
		$policies = 'ok' === $ca_status ? $ca['body']['value'] : null;
		$out['counts']['caTotal'] = null === $policies ? null : count( $policies );
		foreach ( [ 'caEnabled' => 'enabled', 'caReportOnly' => 'enabledForReportingButNotEnforced', 'caDisabled' => 'disabled' ] as $key => $policy_state ) {
			$out['counts'][ $key ] = null === $policies ? null : count( array_filter( $policies, static fn( $policy ) => $policy_state === ( $policy['state'] ?? '' ) ) );
		}
		if ( 'partial' === $ca_status ) {
			$this->warn( $state, 'A consulta rápida recebeu uma página de políticas. Consulte o relatório de Acesso Condicional para os totais.' );
		} elseif ( 'unavailable' === $ca_status ) {
			$this->source_error( $state, 'Acesso Condicional', $ca );
		}

		// Without policies in force this decides whether anything asks for MFA. Optional: null is "unknown".
		$defaults                = 200 === ( $res['defaults']['status'] ?? 0 ) ? ( $res['defaults']['body']['isEnabled'] ?? null ) : null;
		$out['securityDefaults'] = is_bool( $defaults ) ? $defaults : null;

		$out['portalApp'] = 200 === ( $res['portal']['status'] ?? 0 ) ? self::portal_app( (array) $res['portal']['body'], $res['federated'] ?? [] ) : null;

		$it = $res['intune'] ?? [];
		$devices = Graph_Client::entity( $it['body'] ?? null );
		$out['counts']['intuneDevices'] = 200 === ( $it['status'] ?? 0 ) ? Graph_Client::batch_int( $devices['enrolledDeviceCount'] ?? null ) : null;
		$out['sources']['intune'] = [ 'status' => null === $out['counts']['intuneDevices'] ? 'unavailable' : 'ok', 'checked_at' => $state['checked']['intune'] ?? $checked ];
		if ( null === $out['counts']['intuneDevices'] ) {
			$this->source_error( $state, 'Intune', $it );
		}

		$sk = $res['skus'] ?? [];
		$sku_status = self::collection_status( $sk );
		$out['sources']['licenses'] = [ 'status' => $sku_status, 'checked_at' => $state['checked']['skus'] ?? $checked ];
		if ( 'partial' === $sku_status ) {
			$this->warn( $state, 'A lista de produtos está parcial. Consulte o relatório de licenças para todas as assinaturas.' );
		} elseif ( 'unavailable' === $sku_status ) {
			$this->source_error( $state, 'Licenças', $sk );
		}
		if ( 'unavailable' !== $sku_status ) {
			// The same reading as the licensing report (Report_Base::fetch_skus()): without the whole list of
			// subscriptions nobody knows which products are trials nor what ends soon, and half a list would
			// turn a purchase into a trial. The products then say that their type was not read.
			$sb   = (array) ( $res['subscriptions'] ?? [] );
			$read = 'ok' === self::collection_status( $sb );
			if ( ! $read ) {
				$this->source_error( $state, 'Tipo e datas das assinaturas', $sb );
			}
			$subscriptions = $read ? array_map( [ Sku_Catalog::class, 'subscription' ], $sb['body']['value'] ) : [];
			$trials        = $read ? Sku_Catalog::trials( $subscriptions ) : null;
			$classes       = License_Pricing::classes( $this->tenant_id );
			$kinds         = [];
			foreach ( $sk['body']['value'] ?? [] as $s ) {
				$sku                     = Sku_Catalog::describe( $s, $trials, $classes );
				// No seat is in force once the subscription of a product ended.
				$ended                   = Sku_Catalog::ended( $sku );
				$kinds[ $sku['skuId'] ]  = $sku['kind'];
				$out['licenses'][]       = [
					'sku'       => $sku['name'],
					'part'      => $sku['part'],
					'kind'      => $sku['kind'],
					'why'       => $sku['why'],
					'unclassed' => $sku['unclassed'],
					'seat'      => Sku_Catalog::seat( $sku['kind'] ) && ! $ended,
					'state'     => $ended ? 'ended' : 'active',
					'consumed'  => $sku['consumed'],
					'enabled'   => $sku['enabled'] + $sku['warning'], // the grace period still counts
					'status'    => $sku['status'],
				];
			}
			usort( $out['licenses'], static fn( $a, $b ) => [ ! $a['seat'], 'paid' !== $a['kind'], -$a['consumed'] ] <=> [ ! $b['seat'], 'paid' !== $b['kind'], -$b['consumed'] ] );

			// Not read is not "nothing ends in the next 30 days".
			$out['renewals'] = $read ? [] : null;
			foreach ( $subscriptions as $s ) {
				$days = '' !== $s['next'] ? (int) ceil( ( strtotime( $s['next'] ) - time() ) / DAY_IN_SECONDS ) : null;
				if ( null !== $days && $days >= 0 && $days <= 30 && in_array( $s['status'], [ 'Enabled', 'Warning' ], true ) && in_array( $kinds[ $s['skuId'] ] ?? '', [ 'paid', 'trial', 'dev', 'review' ], true ) ) {
					$out['renewals'][] = [ 'name' => Sku_Catalog::name( $s['skuId'], $s['part'] ), 'trial' => $s['trial'], 'units' => $s['units'], 'next' => $s['next'], 'days' => $days ];
				}
			}
			if ( $read ) {
				usort( $out['renewals'], static fn( $a, $b ) => $a['days'] <=> $b['days'] );
			}
		}

		$state['out'] = $out;
		return [ 'state' => $state, 'progress' => 1, 'total' => 1, 'done' => true, 'message' => 'Concluído' ];
	}

	/**
	 * What the portal's own app in the tenant has and the portal never puts there: it signs people in
	 * with PKCE at one address, without any credential.
	 */
	private static function portal_app( array $app, array $federated ): array {
		$ours      = rtrim( Spa_Auth::redirect_uri(), '/' );
		$addresses = array_merge( (array) ( $app['spa']['redirectUris'] ?? [] ), (array) ( $app['web']['redirectUris'] ?? [] ), (array) ( $app['publicClient']['redirectUris'] ?? [] ) );
		return [
			'secrets'      => count( (array) ( $app['passwordCredentials'] ?? [] ) ),
			'certificates' => count( (array) ( $app['keyCredentials'] ?? [] ) ),
			'federated'    => 200 === ( $federated['status'] ?? 0 ) ? count( (array) ( $federated['body']['value'] ?? [] ) ) : null,
			'addresses'    => array_values( array_filter( array_unique( array_map( 'strval', $addresses ) ), static fn( $url ) => rtrim( $url, '/' ) !== $ours ) ),
			'publicClient' => ! empty( $app['isFallbackPublicClient'] ),
		];
	}

	private static function collection_status( array $response ): string {
		if ( 200 !== ( $response['status'] ?? 0 ) || ! is_array( $response['body']['value'] ?? null ) ) {
			return 'unavailable';
		}
		return empty( $response['body']['@odata.nextLink'] ) ? 'ok' : 'partial';
	}

	private function source_error( array &$state, string $label, array $response ): void {
		$status = (int) ( $response['status'] ?? 0 );
		if ( $status >= 400 ) {
			$this->optional_error( $state, $label, new Graph_Exception( $label, $status, (string) ( $response['body']['error']['code'] ?? '' ) ) );
		} else {
			// No error to quote: the answer came without what was asked for, or did not come at all.
			$this->warn( $state, $label . ': a Microsoft não devolveu os dados esperados.' );
		}
	}

	public function finalize( array $state, array $params ): array {
		$out          = $state['out'];
		$out['_meta'] = [ 'rows' => 1 ];
		return $out;
	}
}
