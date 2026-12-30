<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Row_Store;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * App governance: expiring secrets/certificates (App Registrations + Service Principals),
 * delegated consents and application permissions with the risky ones flagged, and enterprise-app
 * inventory. Application.Read.All (+ Directory.Read.All for grants).
 */
final class App_Security extends Report_Base {

	/**
	 * Reads or sends mail, reads the company's files or chats, changes things for the whole tenant, or
	 * decides who holds a role: the PIM permissions (RoleAssignmentSchedule, RoleEligibilitySchedule,
	 * RoleManagementPolicy) can make anybody a Global Administrator, like RoleManagement.ReadWrite.Directory.
	 */
	private const RISKY = '/^mail\.(read|readwrite|send)(\.shared|\.all)?$|^mailboxsettings\.readwrite|^smtp\.send|^full_access_as_|^exchange\.manage'
		. '|^mailboxitem\.(read|export|importexport)(\.all)?$|^(imap|pop)\.accessasapp$'
		. '|^(files|sites|channelmessage)\.read\.all$|^chat\.read(write)?(\.all)?$'
		. '|\.(readwrite|fullcontrol|manage|accessasuser|privilegedoperations)\.all$'
		. '|^(rolemanagement\w*|roleassignmentschedule|roleeligibilityschedule|privileged\w+|policy|approleassignment|delegatedpermissiongrant)\.readwrite/';
	/** Tenants where Microsoft registers its own applications. */
	public const MICROSOFT = [ 'f8cdef31-a31e-4b4a-93e4-5f571e91255a', '72f988bf-86f1-41af-91ab-2d7cd011db47' ];
	/** APIs whose application permissions are listed. "Attack and defense" reads the same ones. */
	public const APIS = [
		'00000003-0000-0000-c000-000000000000' => 'Microsoft Graph',
		'00000002-0000-0ff1-ce00-000000000000' => 'Exchange Online',
		'00000003-0000-0ff1-ce00-000000000000' => 'SharePoint Online',
	];

	public static function risky( string $permission ): bool {
		return (bool) preg_match( self::RISKY, strtolower( $permission ) );
	}

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'creds' => [], 'grants' => [], 'sps' => new Row_Store(), 'permissions' => [] ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		// Phase 0: App Registrations -> credential expiry.
		if ( 0 === $state['phase'] ) {
			$done = $this->fetch_collection( $state, 'apps_raw', '/v1.0/applications?$select=id,appId,displayName,passwordCredentials,keyCredentials&$top=200', $deadline, [], function ( $a ) {
				$this->collect_creds( $a, 'App Registration' );
				return null;
			} );
			// Only credentials and the cursor are needed for subsequent pages.
			$state['apps_seen'] = ( $state['apps_seen'] ?? 0 ) + count( $state['apps_raw'] ?? [] );
			unset( $state['apps_raw'] );
			$state['creds'] = array_merge( $state['creds'], $this->flush_creds() );
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => $state['apps_seen'], 'total' => 0, 'done' => false, 'message' => 'App Registrations…' ];
			}
			$state['phase'] = 1;
		}

		// Phase 1: Service Principals (enterprise apps) inventory + SP credentials.
		if ( 1 === $state['phase'] ) {
			$done = $this->fetch_collection( $state, 'sps', '/v1.0/servicePrincipals?$select=id,appId,displayName,accountEnabled,appOwnerOrganizationId,servicePrincipalType,passwordCredentials,keyCredentials&$top=500', $deadline, [], function ( $sp ) {
				$managed = 'ManagedIdentity' === ( $sp['servicePrincipalType'] ?? '' );
				$owner   = strtolower( (string) ( $sp['appOwnerOrganizationId'] ?? '' ) );
				if ( ! $managed ) { // Microsoft renews the certificates of managed identities by itself
					$this->collect_creds( $sp, 'Service Principal' );
				}
				return [
					'id'      => strtolower( (string) $sp['id'] ),
					'name'    => (string) ( $sp['displayName'] ?? '' ),
					'enabled' => (bool) ( $sp['accountEnabled'] ?? true ),
					'from'    => match ( true ) {
						$managed                                 => 'managed',
						'' === $owner                            => '',
						$owner === $this->tenant_id              => 'tenant',
						in_array( $owner, self::MICROSOFT, true ) => 'microsoft',
						default                                  => 'external',
					},
				];
			} );
			$state['creds'] = array_merge( $state['creds'], $this->flush_creds() );
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['sps'] ), 'total' => 0, 'done' => false, 'message' => 'Enterprise apps…' ];
			}
			$state['phase'] = 2;
		}

		// Phase 2: OAuth2 delegated permission grants.
		if ( 2 === $state['phase'] ) {
			try {
				// Only $filter is documented for this list on v1.0 — page with nextLink, no $top.
				$done = $this->fetch_collection( $state, 'grants', '/v1.0/oauth2PermissionGrants', $deadline, [], fn( $g ) => [
					'clientId'    => strtolower( (string) ( $g['clientId'] ?? '' ) ),
					'consentType' => (string) ( $g['consentType'] ?? '' ),
					'scope'       => trim( (string) ( $g['scope'] ?? '' ) ),
				] );
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Consentimentos OAuth (oauth2PermissionGrants)', $e );
				$state['grantsIncomplete'] = true;
				$done            = true;
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['grants'] ), 'total' => 0, 'done' => false, 'message' => 'Consentimentos OAuth…' ];
			}
			$state['phase'] = 3;
		}

		// Phase 3: application permissions, which work with nobody signed in.
		if ( 3 === $state['phase'] ) {
			foreach ( self::APIS as $id => $api ) {
				if ( isset( $state['apis'][ $id ] ) ) {
					continue;
				}
				try {
					if ( ! isset( $state['api_roles'] ) ) {
						$sp                 = $this->graph->get( "/v1.0/servicePrincipals(appId='{$id}')?\$select=id,appRoles" );
						$state['api_roles'] = array_column( (array) ( $sp['appRoles'] ?? [] ), 'value', 'id' );
					}
					$roles = $state['api_roles'];
					$done  = $this->fetch_collection( $state, 'permissions', "/v1.0/servicePrincipals(appId='{$id}')/appRoleAssignedTo?\$top=999", $deadline, [], static fn( $a ) => 'ServicePrincipal' !== ( $a['principalType'] ?? '' ) ? null : [
						'app'   => strtolower( (string) ( $a['principalId'] ?? '' ) ),
						'name'  => (string) ( $a['principalDisplayName'] ?? '' ),
						'api'   => $api,
						'role'  => (string) ( $roles[ $a['appRoleId'] ?? '' ] ?? '' ),
						'since' => (string) ( $a['createdDateTime'] ?? '' ),
					] );
				} catch ( Graph_Exception $e ) {
					if ( 404 !== $e->getCode() ) { // 404: this tenant does not use the service
						$this->optional_error( $state, 'Permissões de aplicativo', $e );
						$state['permissionsIncomplete'] = true;
					}
					$done = true;
				}
				if ( ! $done ) {
					return [ 'state' => $state, 'progress' => count( $state['permissions'] ), 'total' => 0, 'done' => false, 'message' => 'Permissões de aplicativo…' ];
				}
				$state['apis'][ $id ] = true;
				unset( $state['api_roles'], $state['permissions_next'], $state['permissions_done'] );
			}
			$state['phase'] = 4;
		}

		return [ 'state' => $state, 'progress' => count( $state['creds'] ), 'total' => count( $state['creds'] ), 'done' => true, 'message' => 'Concluído' ];
	}

	/** Instance buffer used during a step (never persisted directly). */
	private array $cred_buffer = [];

	private function collect_creds( array $object, string $kind ): void {
		$seen = [];
		foreach ( [ 'keyCredentials' => 'Certificado', 'passwordCredentials' => 'Secret' ] as $property => $type ) {
			foreach ( $object[ $property ] ?? [] as $credential ) {
				// One SAML certificate is stored three times (sign, verify and its password) with the same identifier.
				$certificate = 'Service Principal' === $kind ? (string) ( $credential['customKeyIdentifier'] ?? '' ) : '';
				if ( isset( $seen[ $certificate ] ) ) {
					continue;
				}
				if ( '' !== $certificate ) {
					$seen[ $certificate ] = true;
				}
				$this->cred_buffer[] = [
					'owner'       => (string) ( $object['displayName'] ?? '' ),
					'ownerType'   => $kind,
					'objectId'    => strtolower( (string) ( $object['id'] ?? '' ) ),
					'appId'       => strtolower( (string) ( $object['appId'] ?? '' ) ),
					'credType'    => $type,
					'credentialId' => (string) ( $credential['keyId'] ?? '' ),
					'displayName' => (string) ( $credential['displayName'] ?? '' ),
					'start'       => (string) ( $credential['startDateTime'] ?? '' ),
					'end'         => (string) ( $credential['endDateTime'] ?? '' ),
				];
			}
		}
	}

	private function flush_creds(): array {
		$b                 = $this->cred_buffer;
		$this->cred_buffer = [];
		return $b;
	}

	/** Aggregate deadlines per directory object and credential type, using one reference time for all pages. */
	private static function rotation_plan( array &$credentials, int $now ): array {
		$groups = [];
		foreach ( $credentials as $i => &$row ) {
			$end  = strtotime( $row['end'] );
			$days = false === $end ? null : (int) ceil( ( $end - $now ) / DAY_IN_SECONDS );
			if ( false !== $end && $end <= $now ) {
				$days = min( -1, (int) floor( ( $end - $now ) / DAY_IN_SECONDS ) );
			}
			$row['daysToExpiry'] = $days;
			$row['status']       = null === $days ? 'sem validade' : ( $days < 0 ? 'expirado' : ( $days <= 30 ? 'expira <30d' : ( $days <= 90 ? 'expira <90d' : 'ok' ) ) );
			// Older in-flight jobs contain appId but do not yet have the directory object ID.
			$object = ( $row['objectId'] ?? '' ) ?: ( $row['appId'] ?: 'row-' . $i );
			$key    = $row['ownerType'] . '|' . $object . '|' . $row['credType'];
			$groups[ $key ] ??= [
				'owner' => $row['owner'], 'ownerType' => $row['ownerType'], 'objectId' => $row['objectId'] ?? '',
				'appId' => $row['appId'], 'credType' => $row['credType'], 'expired' => 0, 'within7' => 0,
				'within30' => 0, 'within90' => 0, 'longValid' => 0, 'nextExpiry' => '',
			];
			$group = &$groups[ $key ];
			if ( null === $days ) {
				continue;
			}
			if ( $days < 0 ) {
				++$group['expired'];
			} elseif ( $days <= 90 ) {
				$bucket = $days <= 7 ? 'within7' : ( $days <= 30 ? 'within30' : 'within90' );
				++$group[ $bucket ];
				$utc = gmdate( 'Y-m-d\TH:i:s\Z', $end );
				if ( '' === $group['nextExpiry'] || $utc < $group['nextExpiry'] ) {
					$group['nextExpiry'] = $utc;
				}
			} else {
				$start = strtotime( $row['start'] );
				if ( false !== $start && $start <= $now ) {
					++$group['longValid'];
				}
			}
		}
		unset( $row, $group );
		$queue = array_values( array_filter( $groups, static fn( $g ) => $g['expired'] + $g['within7'] + $g['within30'] + $g['within90'] > 0 ) );
		usort( $queue, static fn( $a, $b ) => [ $a['longValid'] > 0, $a['nextExpiry'] ?: '9999', -$a['expired'], $a['owner'] ] <=> [ $b['longValid'] > 0, $b['nextExpiry'] ?: '9999', -$b['expired'], $b['owner'] ] );
		return $queue;
	}

	public function finalize( array $state, array $params ): array {
		// Merge any creds collected during phase 0 (apps) that weren't flushed.
		$creds = $state['creds'];
		if ( $this->cred_buffer ) {
			$creds = array_merge( $creds, $this->flush_creds() );
		}
		$rotation = self::rotation_plan( $creds, time() );
		usort( $creds, fn( $a, $b ) => ( $a['daysToExpiry'] ?? PHP_INT_MAX ) <=> ( $b['daysToExpiry'] ?? PHP_INT_MAX ) );

		$apps = [];
		$from = [ 'external' => 0 ];
		$off  = 0;
		foreach ( $state['sps'] as $sp ) {
			$apps[ $sp['id'] ]   = [ $sp['name'], $sp['from'] ];
			$from[ $sp['from'] ] = ( $from[ $sp['from'] ] ?? 0 ) + 1;
			$off                += (int) ! $sp['enabled'];
		}

		// Aggregate delegated consents per client.
		$by_client = [];
		foreach ( $state['grants'] ?? [] as $g ) {
			$cid = $g['clientId'];
			if ( ! isset( $by_client[ $cid ] ) ) {
				$by_client[ $cid ] = [ 'scopes' => [], 'allPrincipals' => false, 'principals' => 0 ];
			}
			foreach ( preg_split( '/\s+/', strtolower( $g['scope'] ) ) as $sc ) {
				if ( '' !== $sc ) {
					$by_client[ $cid ]['scopes'][ $sc ] = true;
				}
			}
			if ( 'AllPrincipals' === $g['consentType'] ) {
				$by_client[ $cid ]['allPrincipals'] = true;
			} else {
				$by_client[ $cid ]['principals']++;
			}
		}
		$consents = [];
		foreach ( $by_client as $cid => $info ) {
			$scopes = array_keys( $info['scopes'] );
			$risky  = array_values( array_filter( $scopes, [ self::class, 'risky' ] ) );
			$consents[] = [
				'client'        => $apps[ $cid ][0] ?? '', // not in the directory any more: the page says so in its own language
				'from'          => $apps[ $cid ][1] ?? '',
				'clientId'      => $cid,
				'scopeCount'    => count( $scopes ),
				'scopes'        => $scopes,
				'risky'         => $risky,
				'tenantWide'    => $info['allPrincipals'],
				'userGrants'    => $info['principals'],
			];
		}
		usort( $consents, fn( $a, $b ) => count( $b['risky'] ) <=> count( $a['risky'] ) ?: $b['scopeCount'] <=> $a['scopeCount'] );

		$permissions = [];
		foreach ( array_filter( $state['permissions'] ) as $p ) {
			$permissions[ $p['app'] ] ??= [ 'app' => $apps[ $p['app'] ][0] ?? $p['name'], 'from' => $apps[ $p['app'] ][1] ?? '', 'objectId' => $p['app'], 'permissions' => [], 'risky' => [], 'since' => '' ];
			$row   = &$permissions[ $p['app'] ];
			$label = $p['api'] . ': ' . ( $p['role'] ?: '?' );
			$row['permissions'][] = $label;
			if ( self::risky( $p['role'] ) ) {
				$row['risky'][] = $label;
			}
			$row['since'] = max( $row['since'], $p['since'] ); // the newest permission
			unset( $row );
		}
		$permissions = array_values( $permissions );
		usort( $permissions, fn( $a, $b ) => [ count( $b['risky'] ), count( $b['permissions'] ) ] <=> [ count( $a['risky'] ), count( $a['permissions'] ) ] );

		$summary    = [
			'enterpriseApps'  => count( $apps ),
			'thirdParty'      => $from['external'],
			'disabledApps'    => $off,
			'credsTotal'      => count( $creds ),
			'credsUndated'    => count( array_filter( $creds, fn( $c ) => null === $c['daysToExpiry'] ) ),
			'credsExpired'    => count( array_filter( $creds, fn( $c ) => null !== $c['daysToExpiry'] && $c['daysToExpiry'] < 0 ) ),
			'creds30'         => count( array_filter( $creds, fn( $c ) => null !== $c['daysToExpiry'] && $c['daysToExpiry'] >= 0 && $c['daysToExpiry'] <= 30 ) ),
			'consents'        => count( $consents ),
			'riskyConsents'   => count( array_filter( $consents, fn( $c ) => $c['risky'] ) ),
			'tenantWideConsents' => count( array_filter( $consents, fn( $c ) => $c['tenantWide'] ) ),
			'appPermissions'  => count( $permissions ),
			'riskyAppPermissions' => count( array_filter( $permissions, fn( $p ) => $p['risky'] ) ),
		];
		if ( ! empty( $state['permissionsIncomplete'] ) ) {
			$summary['appPermissions'] = $summary['riskyAppPermissions'] = null;
		}
		if ( ! empty( $state['grantsIncomplete'] ) ) {
			foreach ( [ 'consents', 'riskyConsents', 'tenantWideConsents' ] as $metric ) {
				$summary[ $metric ] = null;
			}
		}

		return [
			'rows'     => $creds,
			'rotation' => $rotation,
			'consents' => $consents,
			'permissions' => $permissions,
			'summary'  => $summary,
			'_meta'    => [ 'rows' => count( $creds ) ],
		];
	}
}
