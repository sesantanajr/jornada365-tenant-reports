<?php
namespace J365TP\Reports;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Microsoft Defender XDR: the incidents that are open, the alerts of the last 30 days with the
 * MITRE ATT&CK techniques behind them, and the phishing simulations.
 * SecurityIncident.Read.All, SecurityAlert.Read.All and AttackSimulation.Read.All.
 */
final class Defender extends Report_Base {

	/** Days of alerts in UTC, today included. */
	private const DAYS = 30;
	/**
	 * States of an incident somebody still has to deal with. "unknownFutureValue" is how
	 * "awaitingAction" reaches a caller that did not ask Microsoft Graph for the newer states.
	 */
	private const OPEN = [ 'active', 'inProgress', 'awaitingAction', 'unknownFutureValue' ];
	/** Alerts read: pages of 100. The summary covers all of them, the table the most severe. */
	private const ALERT_PAGES = 30;
	private const ALERT_ROWS = 300;
	private const SEVERITY = [ 'high' => 4, 'medium' => 3, 'low' => 2, 'informational' => 1 ];

	public function initial_state( array $params ): array {
		return [
			'phase'     => 0,
			'_warnings' => [],
			'sources'   => [],
			'incidents' => [],
			'alerts'    => [],
			'seen'      => [ 'total' => 0, 'severity' => [], 'status' => [], 'source' => [], 'day' => [], 'technique' => [], 'category' => [] ],
			// Whole days in UTC, so that every alert read falls on a day of the chart.
			'since'     => gmdate( 'Y-m-d\T00:00:00\Z', time() - ( self::DAYS - 1 ) * DAY_IN_SECONDS ),
		];
	}

	public function step( array $state, array $params, float $deadline ): array {
		$since = $state['since'];
		// Open incidents of any age, then the ones of the period, closed or not. "awaitingAction"
		// joined the states after their sentinel: Microsoft documents the state, not that every caller
		// may filter by it. That list is tried and may be refused on its own: the incidents of the
		// period bring the ones in that state either way, and the page says which of the two it got.
		$lists = [
			[ 'active', "status eq 'active'", 'defender' ],
			[ 'inProgress', "status eq 'inProgress'", 'defender' ],
			[ 'awaiting', "status eq 'awaitingAction'", '_awaiting' ],
			[ 'recent', 'createdDateTime ge ' . $since, 'defender' ],
		];
		while ( $state['phase'] < 4 ) {
			[ $bucket, $filter, $source ] = $lists[ $state['phase'] ];
			if ( 'ok' !== ( $state['sources']['defender']['kind'] ?? 'ok' ) ) {
				$state['phase'] = 4;
				break;
			}
			$only    = 'awaiting' === $bucket ? [ 'awaitingAction', 'unknownFutureValue' ] : [];
			$collect = static function ( array &$state, array $incident ) use ( $only ): void {
				$id = (string) ( $incident['id'] ?? '' );
				// An answer that ignored the filter must not bring old closed incidents to the page.
				if ( '' !== $id && ( ! $only || in_array( (string) ( $incident['status'] ?? '' ), $only, true ) ) ) {
					$state['incidents'][ $id ] = self::incident( $incident );
				}
			};
			if ( ! $this->optional_collection( $state, $source, 'list_' . $bucket, '/v1.0/security/incidents?$top=50&$filter=' . rawurlencode( $filter ), $deadline, null, $collect, 20 ) ) {
				if ( '_awaiting' !== $source || ! Signals::gave_up( $state, 'awaiting' ) ) {
					return $this->pending( $state, 'Lendo os incidentes…' );
				}
				$state['sources']['_awaiting'] = [ 'kind' => 'temporary' ];
				unset( $state[ 'list_' . $bucket . '_next' ], $state[ 'list_' . $bucket . '_pages' ], $state[ 'list_' . $bucket . '_done' ] );
			}
			if ( '_awaiting' === $source ) {
				$state['awaitingUnread'] = 'ok' !== ( $state['sources']['_awaiting']['kind'] ?? '' );
				unset( $state['sources']['_awaiting'] );
			}
			$state['incidentsCapped'] = ! empty( $state['incidentsCapped'] ) || ! empty( $state[ 'list_' . $bucket . '_capped' ] );
			unset( $state[ 'list_' . $bucket ], $state[ 'list_' . $bucket . '_capped' ] );
			$state['phase']++;
		}

		if ( 4 === $state['phase'] ) {
			$collect = static function ( array &$state, array $alert ): void {
				$row  = self::alert( $alert );
				$seen = &$state['seen'];
				$seen['total']++;
				foreach ( [ 'severity' => $row['severity'], 'status' => $row['status'], 'source' => $row['source'], 'day' => substr( $row['created'], 0, 10 ), 'category' => $row['category'] ] as $group => $key ) {
					if ( '' !== $key ) {
						$seen[ $group ][ $key ] = 1 + (int) ( $seen[ $group ][ $key ] ?? 0 );
					}
				}
				foreach ( $row['techniques'] as $technique ) {
					if ( isset( $seen['technique'][ $technique ] ) || count( $seen['technique'] ) < 300 ) {
						$seen['technique'][ $technique ] = 1 + (int) ( $seen['technique'][ $technique ] ?? 0 );
					}
				}
				// The table keeps the most severe alerts, and among those the latest.
				$state['alerts'][] = $row;
				if ( count( $state['alerts'] ) > 2 * self::ALERT_ROWS ) {
					$state['alerts'] = self::worst( $state['alerts'] );
				}
			};
			$url = '/v1.0/security/alerts_v2?$top=100&$filter=' . rawurlencode( 'createdDateTime ge ' . $since );
			if ( ! $this->optional_collection( $state, 'alerts', 'list_alerts', $url, $deadline, null, $collect, self::ALERT_PAGES ) ) {
				return $this->pending( $state, 'Lendo os alertas…' );
			}
			$state['alertsCapped'] = ! empty( $state['list_alerts_capped'] );
			unset( $state['list_alerts'], $state['list_alerts_capped'] );
			$state['phase'] = 5;
		}

		if ( 5 === $state['phase'] ) {
			$map = static fn( array $simulation ): array => [
				'name'      => (string) ( $simulation['displayName'] ?? '' ),
				'status'    => (string) ( $simulation['status'] ?? '' ),
				'technique' => (string) ( $simulation['attackTechnique'] ?? '' ),
				'launched'  => self::ts( $simulation['launchDateTime'] ?? '' ),
				'completed' => self::ts( $simulation['completionDateTime'] ?? '' ),
			];
			// The latest first, so that a long list cut short still holds the period the summary is about.
			$ordered = empty( $state['simulationsUnordered'] );
			$url     = '/v1.0/security/attackSimulation/simulations' . ( $ordered ? '?$orderby=' . rawurlencode( 'launchDateTime desc' ) : '' );
			if ( ! $this->optional_collection( $state, 'simulations', 'simulations', $url, $deadline, $map, null, 5 ) ) {
				return $this->pending( $state, 'Lendo as simulações de ataque…' );
			}
			$problem = (array) ( $state['sources']['simulations'] ?? [] );
			if ( $ordered && 'ok' !== ( $problem['kind'] ?? '' ) && 400 === (int) ( $problem['status'] ?? 0 ) ) {
				// Microsoft Graph refused the order: the list is read as it comes.
				unset( $state['sources']['simulations'], $state['simulations'] );
				$state['simulationsUnordered'] = true;
				return $this->pending( $state, 'Lendo as simulações de ataque…' );
			}
			$state['simulationsCapped'] = ! empty( $state['simulations_capped'] );
			unset( $state['simulations_capped'] );
			$state['phase'] = 6;
		}

		if ( 6 === $state['phase'] && 'ok' === ( $state['sources']['simulations']['kind'] ?? '' ) ) {
			$state['offenders'] ??= [];
			$map = static fn( array $row ): array => [
				'name'  => (string) ( $row['attackSimulationUser']['displayName'] ?? '' ),
				'mail'  => (string) ( $row['attackSimulationUser']['email'] ?? '' ),
				'count' => (int) ( $row['repeatOffenceCount'] ?? 0 ),
			];
			// The simulations themselves were read: this list is an extra, and may be refused on its own.
			if ( ! $this->optional_collection( $state, 'offenders', 'offenders', '/v1.0/reports/security/getAttackSimulationRepeatOffenders', $deadline, $map, null, 3 ) ) {
				return $this->pending( $state, 'Lendo quem reincide nas simulações…' );
			}
			unset( $state['offenders_capped'] );
		}
		$state['phase'] = 7;
		return [ 'state' => $state, 'progress' => 7, 'total' => 7, 'done' => true, 'message' => 'Concluído' ];
	}

	private function pending( array $state, string $message ): array {
		return [ 'state' => $state, 'progress' => $state['phase'], 'total' => 7, 'done' => false, 'message' => $message ];
	}

	private static function incident( array $incident ): array {
		return [
			'id'             => (string) ( $incident['id'] ?? '' ),
			'name'           => (string) ( $incident['displayName'] ?? '' ),
			'severity'       => strtolower( (string) ( $incident['severity'] ?? '' ) ),
			'status'         => (string) ( $incident['status'] ?? '' ),
			'owner'          => (string) ( $incident['assignedTo'] ?? '' ),
			'classification' => (string) ( $incident['classification'] ?? '' ),
			'determination'  => (string) ( $incident['determination'] ?? '' ),
			'created'        => self::ts( $incident['createdDateTime'] ?? '' ),
			'updated'        => self::ts( $incident['lastUpdateDateTime'] ?? '' ),
			'url'            => self::portal_url( $incident['incidentWebUrl'] ?? '' ),
		];
	}

	private static function alert( array $alert ): array {
		$categories = array_values( array_filter( array_map( 'strval', (array) ( $alert['categories'] ?? [] ) ) ) );
		return [
			'title'      => (string) ( $alert['title'] ?? '' ),
			'severity'   => strtolower( (string) ( $alert['severity'] ?? '' ) ),
			'status'     => (string) ( $alert['status'] ?? '' ),
			'source'     => (string) ( $alert['serviceSource'] ?? '' ),
			'category'   => (string) ( $categories[0] ?? $alert['category'] ?? '' ),
			'techniques' => array_values( array_unique( array_filter( array_map( 'strval', (array) ( $alert['mitreTechniques'] ?? [] ) ) ) ) ),
			'created'    => self::ts( $alert['createdDateTime'] ?? '' ),
			'incidentId' => (string) ( $alert['incidentId'] ?? '' ),
			'url'        => self::portal_url( $alert['alertWebUrl'] ?? '' ),
		];
	}

	/** Only links to Microsoft's own security portal are passed on to the page. */
	private static function portal_url( $url ): string {
		$url  = is_string( $url ) ? $url : '';
		$host = strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) );
		return 'https' === wp_parse_url( $url, PHP_URL_SCHEME ) && ( 'security.microsoft.com' === $host || str_ends_with( $host, '.security.microsoft.com' ) ) ? $url : '';
	}

	private static function worst( array $alerts ): array {
		usort( $alerts, static fn( $a, $b ) => [ self::SEVERITY[ $b['severity'] ] ?? 0, $b['created'] ] <=> [ self::SEVERITY[ $a['severity'] ] ?? 0, $a['created'] ] );
		return array_slice( $alerts, 0, self::ALERT_ROWS );
	}

	public function finalize( array $state, array $params ): array {
		$sources   = (array) ( $state['sources'] ?? [] );
		$incidents = array_values( (array) ( $state['incidents'] ?? [] ) );
		$summary   = [ 'open' => 0, 'high' => 0, 'unassigned' => 0, 'stale' => 0, 'resolved' => 0, 'oldestDays' => 0, 'bySeverity' => [], 'byStatus' => [] ];
		foreach ( $incidents as &$incident ) {
			$incident['ageDays'] = self::days_since( $incident['created'] );
			$incident['open']    = in_array( $incident['status'], self::OPEN, true );
			$summary['byStatus'][ $incident['status'] ] = 1 + (int) ( $summary['byStatus'][ $incident['status'] ] ?? 0 );
			if ( ! $incident['open'] ) {
				$summary['resolved'] += 'resolved' === $incident['status'] ? 1 : 0;
				continue;
			}
			$summary['open']++;
			$summary['bySeverity'][ $incident['severity'] ] = 1 + (int) ( $summary['bySeverity'][ $incident['severity'] ] ?? 0 );
			$summary['high']       += 'high' === $incident['severity'] ? 1 : 0;
			$summary['unassigned'] += '' === trim( $incident['owner'] ) ? 1 : 0;
			$summary['stale']      += (int) $incident['ageDays'] > 7 ? 1 : 0;
			$summary['oldestDays']  = max( $summary['oldestDays'], (int) $incident['ageDays'] );
		}
		unset( $incident );
		usort( $incidents, static fn( $a, $b ) => [ $b['open'], self::SEVERITY[ $b['severity'] ] ?? 0, $b['created'] ] <=> [ $a['open'], self::SEVERITY[ $a['severity'] ] ?? 0, $a['created'] ] );

		$seen = (array) ( $state['seen'] ?? [] );
		$days = [];
		for ( $i = self::DAYS - 1; $i >= 0; $i-- ) {
			$day    = gmdate( 'Y-m-d', time() - $i * DAY_IN_SECONDS );
			$days[] = [ 'date' => $day, 'alerts' => (int) ( $seen['day'][ $day ] ?? 0 ) ];
		}
		$top = static function ( array $counts, int $limit, string $key ): array {
			arsort( $counts );
			$out = [];
			foreach ( array_slice( $counts, 0, $limit, true ) as $name => $count ) {
				$out[] = [ $key => (string) $name, 'count' => (int) $count ];
			}
			return $out;
		};

		$simulations = (array) ( $state['simulations'] ?? [] );
		usort( $simulations, static fn( $a, $b ) => $b['launched'] <=> $a['launched'] );
		$offenders = (array) ( $state['offenders'] ?? [] );
		usort( $offenders, static fn( $a, $b ) => $b['count'] <=> $a['count'] );

		return [
			'incidents'       => $incidents,
			// awaitingUnread: the incidents waiting for action could not be asked for by themselves, so
			// the page has only the ones created in the period.
			'incidentSummary' => $summary + [ 'capped' => ! empty( $state['incidentsCapped'] ), 'awaitingUnread' => ! empty( $state['awaitingUnread'] ) ],
			'alerts'          => self::worst( (array) ( $state['alerts'] ?? [] ) ),
			'alertSummary'    => [
				'total'      => (int) ( $seen['total'] ?? 0 ),
				'days'       => self::DAYS,
				'bySeverity' => (array) ( $seen['severity'] ?? [] ),
				'byStatus'   => (array) ( $seen['status'] ?? [] ),
				'bySource'   => $top( (array) ( $seen['source'] ?? [] ), 12, 'source' ),
				'byCategory' => $top( (array) ( $seen['category'] ?? [] ), 10, 'category' ),
				'techniques' => $top( (array) ( $seen['technique'] ?? [] ), 15, 'technique' ),
				'byDay'      => $days,
				'capped'     => ! empty( $state['alertsCapped'] ),
			],
			'simulations'     => array_slice( $simulations, 0, 100 ),
			'simulationSummary' => [
				'total'     => count( $simulations ),
				'last90'    => count( array_filter( $simulations, static fn( $s ) => in_array( strtolower( $s['status'] ), [ 'running', 'succeeded' ], true ) && null !== self::days_since( $s['launched'] ) && self::days_since( $s['launched'] ) <= 90 ) ),
				'offenders' => count( $offenders ),
				// More simulations than were read: the page says so next to the numbers.
				'capped'    => ! empty( $state['simulationsCapped'] ),
				// Read in the order Microsoft Graph chose: a recent simulation may be in the part not read.
				'unordered' => ! empty( $state['simulationsUnordered'] ),
			],
			'offenders'       => array_slice( $offenders, 0, 50 ),
			// Who repeats is asked for only after the simulations were read, and may be refused on its own.
			'sources'         => Signals::sources( $sources, array_merge( [ 'defender', 'alerts', 'simulations' ], isset( $sources['offenders'] ) ? [ 'offenders' ] : [] ) ),
			'_meta'           => [ 'rows' => count( $incidents ) + (int) ( $seen['total'] ?? 0 ) ],
		];
	}
}
