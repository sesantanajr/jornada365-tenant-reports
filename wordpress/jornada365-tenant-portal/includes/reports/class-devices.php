<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Report_Cache;
use J365TP\Row_Store;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Devices: Entra ID device objects joined with Intune managed devices.
 * Classification: Híbrido (Hybrid Entra joined) / Entra joined (cloud-only) / Registrado (BYOD) / Obsoleto.
 */
final class Devices extends Report_Base {

	// Microsoft Graph v1.0 schemas only (managedDevice has no joinType/autopilotEnrolled in v1.0).
	private const ENTRA_SELECT  = 'id,deviceId,displayName,operatingSystem,operatingSystemVersion,trustType,approximateLastSignInDateTime,accountEnabled,isCompliant,isManaged,registrationDateTime,profileType,deviceOwnership,managementType,onPremisesSyncEnabled,manufacturer,model,enrollmentProfileName,physicalIds';
	private const INTUNE_SELECT = 'id,azureADDeviceId,deviceName,operatingSystem,osVersion,complianceState,lastSyncDateTime,managementAgent,enrolledDateTime,userPrincipalName,model,manufacturer,serialNumber,isEncrypted,azureADRegistered,deviceEnrollmentType,managedDeviceOwnerType,deviceCategoryDisplayName,isSupervised';

	/** Join type as Intune names it, derived from the Entra trustType (managedDevice.joinType is beta-only). */
	private static function join_type( string $trust, ?array $m = null ): string {
		return match ( $trust ) {
			'ServerAd'  => 'hybridAzureADJoined',
			'AzureAd'   => 'azureADJoined',
			'Workplace' => 'azureADRegistered',
			default     => ( $m && ! empty( $m['azureADRegistered'] ) ) ? 'azureADRegistered' : '',
		};
	}

	/**
	 * Keeps only what the report uses. physicalIds is reduced to an Autopilot flag: devices registered
	 * with Windows Autopilot carry a "[ZTDID]:" physical id (same rule used by Autopilot dynamic groups),
	 * so no extra permission (DeviceManagementServiceConfig) is needed.
	 */
	private static function compact_entra( array $d ): array {
		$autopilot = false;
		foreach ( (array) ( $d['physicalIds'] ?? [] ) as $pid ) {
			if ( 0 === stripos( (string) $pid, '[ZTDID]' ) ) {
				$autopilot = true;
				break;
			}
		}
		unset( $d['physicalIds'], $d['@odata.type'] );
		$d['_autopilot'] = $autopilot;
		return $d;
	}

	/**
	 * Entra ID writes the activity date of a device again only when it is more than 14 days old, give
	 * or take 5: Microsoft says a date younger than 21 days does not show that a device stopped being
	 * used. A shorter threshold would call devices in daily use obsolete.
	 */
	public const MIN_STALE_DAYS = 21;

	public function normalize_params( array $params ): array {
		return [ 'stale_days' => max( self::MIN_STALE_DAYS, self::clamp_days( $params['stale_days'] ?? 0, (int) \J365TP\Settings::get( 'stale_device_days', 90 ) ) ) ];
	}

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'intune' => true, 'entra' => new Row_Store(), 'intune_devices' => new Row_Store() ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			$done = $this->fetch_collection( $state, 'entra', '/v1.0/devices?$select=' . self::ENTRA_SELECT . '&$top=999', $deadline, [], static fn( array $d ): array => self::compact_entra( $d ) );
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['entra'] ), 'total' => 0, 'done' => false, 'message' => sprintf( '%d dispositivos do Entra ID…', count( $state['entra'] ) ) ];
			}
			$state['phase'] = 1;
		}

		if ( 1 === $state['phase'] ) {
			if ( $state['intune'] ) {
				try {
					$done = $this->fetch_collection( $state, 'intune_devices', '/v1.0/deviceManagement/managedDevices?$select=' . self::INTUNE_SELECT . '&$top=1000', $deadline );
				} catch ( Graph_Exception $e ) {
					// 403/404: permission or service missing; 400 "Request not applicable to target tenant": no Intune licence.
					$no_intune = 400 === $e->getCode() && (bool) preg_match( '/not applicable|not licensed|no license|licen[cs]/i', $e->getMessage() );
					if ( ( in_array( $e->getCode(), [ 403, 404 ], true ) || $no_intune ) && 0 === count( $state['intune_devices'] ) ) {
						$state['intune_error'] = $no_intune ? 'license' : ( 403 === $e->getCode() ? 'forbidden' : 'unavailable' );
						$this->optional_error( $state, 'Intune', $e );
						$state['intune'] = false;
						$done            = true;
					} else {
						throw $e;
					}
				}
				if ( ! $done ) {
					return [ 'state' => $state, 'progress' => count( $state['entra'] ) + count( $state['intune_devices'] ), 'total' => 0, 'done' => false, 'message' => sprintf( '%d dispositivos do Intune…', count( $state['intune_devices'] ) ) ];
				}
			}
			$state['phase'] = 2;
		}

		$n = count( $state['entra'] ) + count( $state['intune_devices'] );
		return [ 'state' => $state, 'progress' => $n, 'total' => $n, 'done' => true, 'message' => 'Concluído' ];
	}

	public function finalize( array $state, array $params ): array {
		$stale_days = (int) $params['stale_days'];
		// JSON of each managed device, by Entra device ID. Those enrolled without one (userless
		// Android/AOSP, failed registration…) are kept by Intune ID.
		$intune     = [];
		$intune_available = ! empty( $state['intune'] );
		$enrollments = [];
		foreach ( $state['intune_devices'] as $d ) {
			$id = strtolower( (string) ( $d['id'] ?? '' ) );
			if ( '' === $id || isset( $enrollments[ $id ] ) ) {
				continue;
			}
			$enrollments[ $id ] = true;
			$key = strtolower( (string) ( $d['azureADDeviceId'] ?? '' ) );
			if ( '' === $key || '00000000-0000-0000-0000-000000000000' === $key ) {
				$key = 'intune:' . $id;
			}
			// Re-enrolling a device can leave older Intune records for the same Entra ID.
			// Use the latest sync, then enrollment and ID, independently of Graph page order.
			if ( ! isset( $intune[ $key ] ) || self::enrollment_order( $d ) > self::enrollment_order( json_decode( $intune[ $key ], true ) ) ) {
				$intune[ $key ] = Report_Cache::json( $d );
			}
		}
		$managed_count    = count( $intune );
		$enrollment_count = count( $enrollments );
		unset( $enrollments );

		$rows          = new Row_Store();
		$unknown_stale = false;
		$summary = [
			'total'          => 0,
			'hybrid'         => 0,
			'entraJoined'    => 0,
			'registered'     => 0,
			'stale'          => 0,
			'disabled'       => 0,
			'intuneManaged'  => 0,
			'notInIntune'    => 0,
			'nonCompliant'   => 0,
			'intuneStale'    => 0,
			'intuneOrphans'  => 0,
			'byOs'           => [],
			'byTrust'        => [],
			'byPlatform'     => [],
			'byRelease'      => [],
			'bySupport'      => [],
			'unencrypted'    => 0,
			'personal'       => 0,
		];

		$seen_entra = [];
		foreach ( $state['entra'] as $d ) {
			$object_id = strtolower( (string) ( $d['id'] ?? '' ) );
			if ( '' === $object_id || isset( $seen_entra[ $object_id ] ) ) {
				continue;
			}
			$seen_entra[ $object_id ] = true;
			$trust = (string) ( $d['trustType'] ?? '' );
			$class = match ( $trust ) {
				'ServerAd'  => 'Híbrido (Hybrid Entra joined)',
				'AzureAd'   => 'Cloud-only (Entra joined)',
				'Workplace' => 'Registrado (Entra registered)',
				default     => 'Desconhecido',
			};
			// ts(): Microsoft writes "never" as 0001-01-01, which is not a date to show or to export.
			$last_entra = self::ts( $d['approximateLastSignInDateTime'] ?? '' );
			$key        = strtolower( (string) ( $d['deviceId'] ?? '' ) );
			$m          = isset( $intune[ $key ] ) ? json_decode( $intune[ $key ], true ) : null;
			unset( $intune[ $key ] ); // what is left at the end has no device in Entra ID
			$last_sync   = $m ? self::ts( $m['lastSyncDateTime'] ?? '' ) : '';
			$days_entra  = self::days_since( $last_entra );
			$days_sync   = self::days_since( $last_sync );
			$stale       = self::stale( $days_entra, $days_sync, $stale_days );
			if ( $stale && ! $intune_available ) {
				$stale         = null; // A recent Intune sync cannot be ruled out without access to Intune.
				$unknown_stale = true;
			}
			$enrollment_profile = (string) ( $d['enrollmentProfileName'] ?? '' );

			$row = [
				'id'               => (string) $d['id'],
				'deviceId'         => (string) ( $d['deviceId'] ?? '' ),
				'name'             => (string) ( ( $d['displayName'] ?? '' ) ?: ( $m['deviceName'] ?? '' ) ),
				'trustType'        => $trust,
				'classification'   => $class,
				'enabled'          => $d['accountEnabled'] ?? null,
				'lastSignInEntra'  => $last_entra,
				'daysSinceEntra'   => $days_entra,
				'registered'       => self::ts( $d['registrationDateTime'] ?? '' ),
				'compliantEntra'   => $d['isCompliant'] ?? null,
				'managedEntra'     => $d['isManaged'] ?? null,
				'ownership'        => (string) ( $d['deviceOwnership'] ?? ( $m['managedDeviceOwnerType'] ?? '' ) ),
				'managementType'   => (string) ( $d['managementType'] ?? '' ),
				'profileType'      => (string) ( $d['profileType'] ?? '' ),
				'syncedFromAd'     => ! empty( $d['onPremisesSyncEnabled'] ),
				'manufacturer'     => (string) ( $d['manufacturer'] ?? ( $m['manufacturer'] ?? '' ) ),
				'model'            => (string) ( $d['model'] ?? ( $m['model'] ?? '' ) ),
				'enrollmentProfile' => $enrollment_profile,
				'inIntune'         => $intune_available ? (bool) $m : null,
				'intuneId'         => $m ? (string) $m['id'] : '',
				'compliance'       => $m ? (string) ( $m['complianceState'] ?? '' ) : '',
				'lastSyncIntune'   => $last_sync,
				'daysSinceSync'    => $days_sync,
				'joinType'         => self::join_type( $trust, $m ),
				'managementAgent'  => $m ? (string) ( $m['managementAgent'] ?? '' ) : '',
				'enrolled'         => $m ? self::ts( $m['enrolledDateTime'] ?? '' ) : '',
				'enrollmentType'   => $m ? (string) ( $m['deviceEnrollmentType'] ?? '' ) : '',
				'primaryUser'      => $m ? (string) ( $m['userPrincipalName'] ?? '' ) : '',
				'serial'           => $m ? (string) ( $m['serialNumber'] ?? '' ) : '',
				'encrypted'        => $m['isEncrypted'] ?? null,
				// Apple and Android devices have enrollment profiles too; only Windows has Autopilot.
				'autopilot'        => ! empty( $d['_autopilot'] ) || ( '' !== $enrollment_profile && 0 === stripos( (string) ( $d['operatingSystem'] ?? '' ), 'Windows' ) ),
				'category'         => $m ? (string) ( $m['deviceCategoryDisplayName'] ?? '' ) : '',
				'supervised'       => $m['isSupervised'] ?? null,
				'stale'            => $stale,
			];
			$row    = self::with_lifecycle( $row, (string) ( $d['operatingSystem'] ?? '' ), $m ? (string) ( $m['operatingSystem'] ?? '' ) : '', $m ? (string) ( $m['osVersion'] ?? '' ) : '', (string) ( $d['operatingSystemVersion'] ?? '' ) );
			$rows->add( $row );
			self::tally( $summary, $row, $stale_days );

			$summary['total']++;
			if ( 'ServerAd' === $trust ) {
				$summary['hybrid']++;
			} elseif ( 'AzureAd' === $trust ) {
				$summary['entraJoined']++;
			} elseif ( 'Workplace' === $trust ) {
				$summary['registered']++;
			}
			if ( false === $row['enabled'] ) {
				$summary['disabled']++;
			}
			$summary['byTrust'][ $class ]              = ( $summary['byTrust'][ $class ] ?? 0 ) + 1;
		}

		// Intune devices with no matching Entra object (orphans), including those enrolled without an Entra device id.
		foreach ( $intune as $json ) {
			$m = json_decode( $json, true );
			$summary['intuneOrphans']++;
			$last_sync = self::ts( $m['lastSyncDateTime'] ?? '' );
			$days_sync = self::days_since( $last_sync );
			$row       = [
				'id'               => 'intune:' . $m['id'],
				'deviceId'         => (string) ( $m['azureADDeviceId'] ?? '' ),
				'name'             => (string) ( $m['deviceName'] ?? '' ),
				'os'               => (string) ( $m['operatingSystem'] ?? '' ),
				'osVersion'        => (string) ( $m['osVersion'] ?? '' ),
				'trustType'        => '',
				'classification'   => 'Somente Intune (sem objeto no Entra)',
				'enabled'          => null,
				'lastSignInEntra'  => '',
				'daysSinceEntra'   => null,
				'registered'       => '',
				'compliantEntra'   => null,
				'managedEntra'     => null,
				'ownership'        => (string) ( $m['managedDeviceOwnerType'] ?? '' ),
				'managementType'   => '',
				'profileType'      => '',
				'syncedFromAd'     => null,
				'manufacturer'     => (string) ( $m['manufacturer'] ?? '' ),
				'model'            => (string) ( $m['model'] ?? '' ),
				'enrollmentProfile' => '',
				'inIntune'         => true,
				'intuneId'         => (string) $m['id'],
				'compliance'       => (string) ( $m['complianceState'] ?? '' ),
				'lastSyncIntune'   => $last_sync,
				'daysSinceSync'    => $days_sync,
				'joinType'         => self::join_type( '', $m ),
				'managementAgent'  => (string) ( $m['managementAgent'] ?? '' ),
				'enrolled'         => self::ts( $m['enrolledDateTime'] ?? '' ),
				'enrollmentType'   => (string) ( $m['deviceEnrollmentType'] ?? '' ),
				'primaryUser'      => (string) ( $m['userPrincipalName'] ?? '' ),
				'serial'           => (string) ( $m['serialNumber'] ?? '' ),
				'encrypted'        => $m['isEncrypted'] ?? null,
				'autopilot'        => null,
				'category'         => (string) ( $m['deviceCategoryDisplayName'] ?? '' ),
				'supervised'       => $m['isSupervised'] ?? null,
				'stale'            => self::stale( null, $days_sync, $stale_days ),
			];
			$row    = self::with_lifecycle( $row, '', (string) ( $m['operatingSystem'] ?? '' ), (string) ( $m['osVersion'] ?? '' ), '' );
			$rows->add( $row );
			self::tally( $summary, $row, $stale_days );
		}
		arsort( $summary['byOs'] );
		arsort( $summary['byPlatform'] );
		arsort( $summary['byRelease'] );
		if ( ! $intune_available ) {
			foreach ( [ 'intuneManaged', 'notInIntune', 'nonCompliant', 'intuneStale', 'intuneOrphans', 'unencrypted' ] as $key ) {
				$summary[ $key ] = null;
			}
			if ( $unknown_stale ) {
				$summary['stale'] = null;
			}
		}

		return [
			'rows'    => $rows,
			'summary' => $summary,
			'_meta'   => [ 'rows' => count( $rows ), 'intune' => $intune_available, 'intuneError' => (string) ( $state['intune_error'] ?? '' ), 'intuneCount' => $intune_available ? $managed_count : null, 'previousEnrollments' => $intune_available ? $enrollment_count - $managed_count : null, 'stale_days' => $stale_days, 'lifecycleAsOf' => \J365TP\Os_Lifecycle::AS_OF ],
		];
	}

	/**
	 * Platform and OS support status. Intune's osVersion is the most precise ("10.0.22631.4317");
	 * the Entra name may carry the edition for devices synced from AD ("Windows 11 Enterprise").
	 */
	private static function with_lifecycle( array $row, string $entra_os, string $intune_os, string $intune_ver, string $entra_ver ): array {
		$name = '' !== $entra_os ? $entra_os : $intune_os;
		$row['os'] = $name;
		$row['osVersion'] = '' !== $intune_ver ? $intune_ver : $entra_ver;
		$lc                 = \J365TP\Os_Lifecycle::evaluate( $name, $row['osVersion'], '', (string) $row['enrollmentType'] ?: ( $row['inIntune'] ? 'unknown' : '' ) );
		$row['platform']    = $lc['platform'];
		$row['osBuild']     = $lc['reportedBuild'] ?? '';
		$row['osRelease']   = $lc['release'];
		$row['support']     = $lc['support'];
		$row['supportEnd']  = $lc['supportEnd'];
		$row['supportNote'] = $lc['note'];
		return $row;
	}

	/**
	 * Obsolete: every activity date there is on record is older than the limit. With no date at all the
	 * answer is not known (null). Microsoft warns that devices in use can have a blank date, and one
	 * registered in Autopilot waits for its first use exactly like that.
	 */
	private static function stale( ?int $days_entra, ?int $days_sync, int $limit ): ?bool {
		if ( null === $days_entra && null === $days_sync ) {
			return null;
		}
		return ( null === $days_entra || $days_entra > $limit ) && ( null === $days_sync || $days_sync > $limit );
	}

	private static function enrollment_order( array $device ): array {
		return [ strtotime( $device['lastSyncDateTime'] ?? '' ) ?: 0, strtotime( $device['enrolledDateTime'] ?? '' ) ?: 0, (string) $device['id'] ];
	}

	private static function tally( array &$summary, array $row, int $stale_days ): void {
		$os = $row['os'] ?: 'Desconhecido';
		$summary['byOs'][ $os ] = ( $summary['byOs'][ $os ] ?? 0 ) + 1;
		if ( $row['stale'] ) {
			$summary['stale']++;
		}
		if ( $row['inIntune'] ) {
			$summary['intuneManaged']++;
			if ( 'noncompliant' === strtolower( $row['compliance'] ) ) {
				$summary['nonCompliant']++;
			}
			if ( null === $row['daysSinceSync'] || $row['daysSinceSync'] > $stale_days ) {
				$summary['intuneStale']++;
			}
		} elseif ( false === $row['inIntune'] ) {
			$summary['notInIntune']++;
		}
		$summary['byPlatform'][ $row['platform'] ] = ( $summary['byPlatform'][ $row['platform'] ] ?? 0 ) + 1;
		$summary['bySupport'][ $row['support'] ]   = ( $summary['bySupport'][ $row['support'] ] ?? 0 ) + 1;
		if ( '' !== $row['osRelease'] ) {
			$summary['byRelease'][ $row['osRelease'] ] = ( $summary['byRelease'][ $row['osRelease'] ] ?? 0 ) + 1;
		}
		if ( false === $row['encrypted'] ) {
			$summary['unencrypted']++;
		}
		if ( 'personal' === strtolower( (string) $row['ownership'] ) ) {
			$summary['personal']++;
		}
	}
}
