<?php
namespace J365TP\Reports;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Drill-down: devices where a given detected app (one or more detectedApp IDs = versions) is installed.
 */
final class App_Devices extends Report_Base {

	/**
	 * ids: entries of the inventory. versions: the version each of them stands for, in the same order, as the
	 * page read it. Microsoft Graph does not repeat it with the devices, and without it a device that has two
	 * versions is two equal rows in a list opened again later.
	 */
	public function normalize_params( array $params ): array {
		$text     = static fn( $value ): string => is_scalar( $value ) ? (string) $value : '';
		$versions = array_values( (array) ( $params['versions'] ?? [] ) );
		$entries  = [];
		foreach ( array_values( (array) ( $params['ids'] ?? [] ) ) as $i => $id ) {
			if ( preg_match( '/^[A-Za-z0-9_-]{8,128}$/D', $text( $id ) ) ) {
				$entries[] = [ $text( $id ), mb_substr( sanitize_text_field( $text( $versions[ $i ] ?? '' ) ), 0, 100 ) ];
			}
		}
		usort( $entries, static fn( $a, $b ) => strcmp( $a[0], $b[0] ) );
		$entries = array_slice( $entries, 0, 50 );
		$out     = [ 'ids' => array_column( $entries, 0 ), 'name' => mb_substr( sanitize_text_field( $text( $params['name'] ?? '' ) ), 0, 200 ) ];
		if ( '' !== implode( '', array_column( $entries, 1 ) ) ) {
			$out['versions'] = array_column( $entries, 1 );
		}
		return $out;
	}

	public function initial_state( array $params ): array {
		return [ 'idx' => 0, 'rows' => [], '_warnings' => [] ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		$ids = $params['ids'];
		while ( $state['idx'] < count( $ids ) && ! $this->out_of_time( $deadline ) ) {
			$id      = $ids[ $state['idx'] ];
			$version = (string) ( $params['versions'][ $state['idx'] ] ?? '' );
			$bucket  = 'dev_' . $state['idx'];
			$done    = $this->fetch_collection(
				$state,
				$bucket,
				'/v1.0/deviceManagement/detectedApps/' . rawurlencode( $id ) . '/managedDevices?$select=id,azureADDeviceId,deviceName,userPrincipalName,userDisplayName,operatingSystem,osVersion,complianceState,lastSyncDateTime,model,manufacturer,serialNumber,managedDeviceOwnerType,deviceEnrollmentType&$top=1000',
				$deadline,
				[],
				fn( $d ) => [
					'detectedAppId' => $id,
					'appVersion'    => $version,
					'intuneId'      => (string) $d['id'],
					'name'          => (string) ( $d['deviceName'] ?? '' ),
					'user'          => (string) ( $d['userPrincipalName'] ?? '' ),
					'userName'      => (string) ( $d['userDisplayName'] ?? '' ),
					'os'            => (string) ( $d['operatingSystem'] ?? '' ),
					'osVersion'     => (string) ( $d['osVersion'] ?? '' ),
					'compliance'    => (string) ( $d['complianceState'] ?? '' ),
					'lastSync'      => self::ts( $d['lastSyncDateTime'] ?? '' ), // "never" comes as 0001-01-01
					'model'         => (string) ( $d['model'] ?? '' ),
					'manufacturer'  => (string) ( $d['manufacturer'] ?? '' ),
					'serial'        => (string) ( $d['serialNumber'] ?? '' ),
					'ownership'     => (string) ( $d['managedDeviceOwnerType'] ?? '' ),
					'enrollmentType' => (string) ( $d['deviceEnrollmentType'] ?? '' ), // v1.0 has no managedDevice.joinType
				]
			);
			if ( ! $done ) {
				break;
			}
			foreach ( $state[ $bucket ] as $row ) {
				$state['rows'][] = $row;
			}
			unset( $state[ $bucket ], $state[ $bucket . '_next' ], $state[ $bucket . '_done' ] );
			$state['idx']++;
		}
		$finished = $state['idx'] >= count( $ids );
		return [ 'state' => $state, 'progress' => $state['idx'], 'total' => count( $ids ), 'done' => $finished, 'message' => sprintf( 'Versão %d de %d…', min( $state['idx'] + 1, count( $ids ) ), count( $ids ) ) ];
	}

	public function finalize( array $state, array $params ): array {
		return [
			'rows'  => $state['rows'],
			'app'   => $params['name'],
			'_meta' => [ 'rows' => count( $state['rows'] ) ],
		];
	}
}
