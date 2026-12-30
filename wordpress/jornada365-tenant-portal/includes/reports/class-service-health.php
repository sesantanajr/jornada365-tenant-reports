<?php
namespace J365TP\Reports;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Health of the services: what Microsoft reports as degraded, and the parts of the tenant that
 * stop working quietly when nobody looks: Apple certificates and tokens in Intune, the
 * synchronization with the on-premises Active Directory, sharing in SharePoint and Windows LAPS.
 */
final class Service_Health extends Report_Base {

	private const EVENTUAL = [ 'ConsistencyLevel' => 'eventual' ];
	/** Issues read when Microsoft Graph does not filter the open ones: pages of up to 1,000. */
	private const ISSUE_PAGES = 10;

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'sources' => [], 'out' => [] ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			if ( ! $this->read_settings( $state ) ) {
				return $this->pending( $state, 'Lendo as configurações dos serviços…' );
			}
			$state['phase'] = 1;
		}

		if ( 1 === $state['phase'] ) {
			$map = static fn( array $service ): array => [
				'service' => (string) ( $service['service'] ?? '' ),
				'status'  => (string) ( $service['status'] ?? '' ),
			];
			if ( ! $this->optional_collection( $state, 'health', 'services', '/v1.0/admin/serviceAnnouncement/healthOverviews', $deadline, $map ) ) {
				return $this->pending( $state, 'Lendo a saúde dos serviços…' );
			}
			$state['phase'] = 'ok' === ( $state['sources']['health']['kind'] ?? '' ) ? 2 : 4;
		}

		// Open issues. The filter is tried first; when Microsoft Graph refuses it, the latest
		// issues are read and the open ones are kept here.
		if ( 2 === $state['phase'] || 3 === $state['phase'] ) {
			$filtered = 2 === $state['phase'];
			$collect  = static function ( array &$state, array $issue ): void {
				if ( empty( $issue['isResolved'] ) ) {
					$state['issues'][] = self::issue( $issue );
				}
			};
			$state['issues'] ??= [];
			$url              = '/v1.0/admin/serviceAnnouncement/issues' . ( $filtered ? '?$filter=' . rawurlencode( 'isResolved eq false' ) : '' );
			if ( ! $this->optional_collection( $state, 'issues', 'issue_pages', $url, $deadline, null, $collect, self::ISSUE_PAGES, [ 'Prefer' => 'odata.maxpagesize=1000' ] ) ) {
				return $this->pending( $state, 'Lendo os avisos em aberto…' );
			}
			$problem = (array) ( $state['sources']['issues'] ?? [] );
			if ( $filtered && 'ok' !== ( $problem['kind'] ?? '' ) && 400 === (int) ( $problem['status'] ?? 0 ) ) {
				unset( $state['sources']['issues'], $state['issue_pages'] );
				$state['issues'] = [];
				$state['phase']  = 3;
				return $this->pending( $state, 'Lendo os avisos em aberto…' );
			}
			$state['issuesCapped'] = ! empty( $state['issue_pages_capped'] );
			unset( $state['issue_pages'], $state['issue_pages_capped'] );
			$state['phase'] = 4;
		}

		if ( 4 === $state['phase'] && isset( $state['out']['intune'] ) ) {
			// Enrollment program tokens exist only in the beta version of Microsoft Graph.
			$answer = $this->optional_get( $state, 'dep', '/beta/deviceManagement/depOnboardingSettings?$select=id,tokenName,tokenExpirationDateTime,appleIdentifier' );
			if ( null === $answer ) {
				return $this->pending( $state, 'Lendo os tokens da Apple…' );
			}
			foreach ( false === $answer ? [] : (array) ( $answer['value'] ?? [] ) as $token ) {
				$state['out']['intune']['tokens'][] = self::token( 'dep', (string) ( $token['tokenName'] ?? '' ), $token['tokenExpirationDateTime'] ?? '', '' );
			}
		}
		$state['phase'] = 5;

		$state['laps_count'] ??= 0;
		$collect = static function ( array &$state, array $device ): void {
			$state['laps_count']++;
		};
		if ( ! $this->optional_collection( $state, 'laps', 'laps', '/v1.0/directory/deviceLocalCredentials?$select=id&$top=999', $deadline, null, $collect, 10 ) ) {
			return $this->pending( $state, 'Conferindo o Windows LAPS…' );
		}
		if ( 'ok' === ( $state['sources']['laps']['kind'] ?? '' ) ) {
			$state['out']['laps'] = [ 'devices' => $state['laps_count'], 'windows' => $state['windows'] ?? null, 'capped' => ! empty( $state['laps_capped'] ) ];
		}
		unset( $state['laps'], $state['laps_count'], $state['laps_capped'], $state['windows'] );
		return [ 'state' => $state, 'progress' => 6, 'total' => 6, 'done' => true, 'message' => 'Concluído' ];
	}

	private function pending( array $state, string $message ): array {
		return [ 'state' => $state, 'progress' => (int) $state['phase'], 'total' => 6, 'done' => false, 'message' => $message ];
	}

	private function read_settings( array &$state ): bool {
		$requests = [
			'organization' => '/organization?$select=id,onPremisesSyncEnabled,onPremisesLastSyncDateTime',
			'sharepoint'   => '/admin/sharepoint/settings',
			'apns'         => '/deviceManagement/applePushNotificationCertificate',
			'vpp'          => '/deviceAppManagement/vppTokens',
			'enrollment'   => '/deviceManagement/deviceEnrollmentConfigurations',
			'sync'         => '/directory/onPremisesSynchronization',
			'windows'      => '/devices/$count?$filter=' . rawurlencode( "operatingSystem eq 'Windows' and accountEnabled eq true" ),
		];
		$batch = [];
		foreach ( $requests as $id => $url ) {
			$batch[] = [ 'id' => $id, 'method' => 'GET', 'url' => $url ] + ( 'windows' === $id ? [ 'headers' => self::EVENTUAL ] : [] );
		}
		$answers = $this->fetch_batch( $state, '_settings', $batch );
		if ( null === $answers ) {
			return false;
		}
		$out = &$state['out'];

		$organization = $this->batch_answer( $state, $answers, 'organization' );
		$tenant       = (array) ( $organization['value'][0] ?? [] );
		$hybrid       = ! empty( $tenant['onPremisesSyncEnabled'] );
		$out['sync']  = [ 'hybrid' => $hybrid, 'lastSync' => self::ts( $tenant['onPremisesLastSyncDateTime'] ?? '' ) ];
		if ( $hybrid ) {
			$sync = $this->batch_answer( $state, $answers, 'sync', 'sync' );
			if ( null !== $sync ) {
				$out['sync'] += Signals::sync( $sync );
			}
		}

		$sharepoint = $this->batch_answer( $state, $answers, 'sharepoint', 'sharepoint' );
		if ( null !== $sharepoint ) {
			$out['sharepoint'] = Signals::sharepoint( $sharepoint );
		}

		// A tenant that manages no Apple device answers 404 for the certificate: nothing to renew.
		$enrollment = $this->batch_answer( $state, $answers, 'enrollment', 'intune' );
		if ( null !== $enrollment ) {
			$out['intune'] = [ 'personalWindowsBlocked' => Signals::personal_windows_blocked( (array) ( $enrollment['value'] ?? [] ) ), 'tokens' => [] ];
			$apns          = $this->batch_answer( $state, $answers, 'apns' );
			if ( null !== $apns && '' !== self::ts( $apns['expirationDateTime'] ?? '' ) ) {
				$out['intune']['tokens'][] = self::token( 'apns', (string) ( $apns['appleIdentifier'] ?? '' ), $apns['expirationDateTime'], '' );
			}
			$vpp = $this->batch_answer( $state, $answers, 'vpp' );
			foreach ( (array) ( $vpp['value'] ?? [] ) as $token ) {
				$out['intune']['tokens'][] = self::token( 'vpp', (string) ( $token['organizationName'] ?? $token['displayName'] ?? '' ), $token['expirationDateTime'] ?? '', (string) ( $token['state'] ?? '' ) );
			}
		}

		$windows = $this->batch_answer( $state, $answers, 'windows' );
		if ( null !== $windows && is_int( $windows['value'] ?? null ) ) {
			$state['windows'] = $windows['value'];
		}
		return true;
	}

	private static function token( string $kind, string $name, $expires, string $state ): array {
		$expires = self::ts( $expires );
		return [ 'kind' => $kind, 'name' => $name, 'expires' => $expires, 'days' => self::days_until( $expires ), 'state' => $state ];
	}

	private static function issue( array $issue ): array {
		return [
			'id'             => (string) ( $issue['id'] ?? '' ),
			'title'          => (string) ( $issue['title'] ?? '' ),
			'service'        => (string) ( $issue['service'] ?? '' ),
			'feature'        => (string) ( $issue['feature'] ?? '' ),
			'classification' => strtolower( (string) ( $issue['classification'] ?? '' ) ),
			'status'         => (string) ( $issue['status'] ?? '' ),
			'started'        => self::ts( $issue['startDateTime'] ?? '' ),
			'updated'        => self::ts( $issue['lastModifiedDateTime'] ?? '' ),
			'impact'         => mb_substr( trim( wp_strip_all_tags( (string) ( $issue['impactDescription'] ?? '' ) ) ), 0, 400 ),
		];
	}

	public function finalize( array $state, array $params ): array {
		$out      = (array) ( $state['out'] ?? [] );
		$sources  = (array) ( $state['sources'] ?? [] );
		$services = (array) ( $state['services'] ?? [] );
		foreach ( $services as &$service ) {
			$service['healthy'] = 'serviceoperational' === strtolower( $service['status'] );
		}
		unset( $service );
		usort( $services, static fn( $a, $b ) => [ $a['healthy'], $a['service'] ] <=> [ $b['healthy'], $b['service'] ] );

		$issues = (array) ( $state['issues'] ?? [] );
		usort( $issues, static fn( $a, $b ) => [ 'incident' === $b['classification'], $b['updated'] ] <=> [ 'incident' === $a['classification'], $a['updated'] ] );
		foreach ( $issues as &$issue ) {
			$issue['ageDays'] = self::days_since( $issue['started'] );
		}
		unset( $issue );

		$tokens = (array) ( $out['intune']['tokens'] ?? [] );
		usort( $tokens, static fn( $a, $b ) => ( $a['days'] ?? PHP_INT_MAX ) <=> ( $b['days'] ?? PHP_INT_MAX ) );
		if ( isset( $out['intune'] ) ) {
			$out['intune']['tokens'] = $tokens;
		}
		if ( isset( $out['sync']['lastSync'] ) && '' !== $out['sync']['lastSync'] ) {
			$out['sync']['lastSyncHours'] = max( 0, (int) floor( ( time() - (int) strtotime( $out['sync']['lastSync'] ) ) / HOUR_IN_SECONDS ) );
		}

		// The filter and its fallback are one source for the page: the open issues.
		if ( isset( $sources['issues'] ) && 'ok' !== ( $sources['issues']['kind'] ?? '' ) && 'ok' === ( $sources['health']['kind'] ?? '' ) ) {
			$sources['health'] = $sources['issues'];
		}
		$expected = [ 'health', 'intune', 'sharepoint', 'laps' ];
		if ( ! empty( $out['sync']['hybrid'] ) ) {
			$expected[] = 'sync';
		}

		return $out + [
			'services'     => $services,
			'issues'       => $issues,
			'summary'      => [
				'services'     => count( $services ),
				'degraded'     => count( array_filter( $services, static fn( $s ) => ! $s['healthy'] ) ),
				'incidents'    => count( array_filter( $issues, static fn( $i ) => 'incident' === $i['classification'] ) ),
				'advisories'   => count( array_filter( $issues, static fn( $i ) => 'incident' !== $i['classification'] ) ),
				'expiring'     => count( array_filter( $tokens, static fn( $t ) => null !== $t['days'] && $t['days'] < 30 ) ),
				'issuesCapped' => ! empty( $state['issuesCapped'] ),
			],
			'sources'      => Signals::sources( $sources, $expected ),
			'_meta'        => [ 'rows' => count( $services ) + count( $issues ) + count( $tokens ) ],
		];
	}
}
