<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Graph_Throttled;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Microsoft Secure Score: latest score, trend, and control profiles with current state.
 * SecurityEvents.Read.All.
 */
final class Secure_Score extends Report_Base {

	/**
	 * Microsoft keeps 90 days of Secure Score, newest first, and each day carries the score of every
	 * control (this API documents $top and $skip, and no $select). The first call is the one this
	 * report always made; the older days come in pages of the same size, so no answer is larger
	 * than the one the report cannot do without.
	 */
	private const TREND_PAGE = 8;
	private const TREND_DAYS = 90;
	/** The older days only feed a chart: this is all the time they may add to the report. */
	private const TREND_SECONDS = 40;

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			try {
				$scores = $this->graph->get( '/v1.0/security/secureScores?$top=' . self::TREND_PAGE );
			} catch ( Graph_Exception $e ) {
				if ( $e->is_forbidden() ) {
					throw new Graph_Exception( 'Secure Score indisponível: ' . $e->getMessage() . ' (requer SecurityEvents.Read.All).', $e->getCode(), $e->graph_code() );
				}
				throw $e;
			}
			$list = $scores['value'] ?? [];
			$state['latest'] = $list[0] ?? [];
			$state['trend']  = [];
			self::add_days( $state['trend'], $list );
			// A full page: there may be older days.
			$state['trend_skip']  = count( $list ) >= self::TREND_PAGE ? self::TREND_PAGE : 0;
			$state['trend_until'] = time() + self::TREND_SECONDS;
			$state['phase']       = 1;
		}
		if ( 1 === $state['phase'] ) {
			if ( ! $this->older_days( $state, $deadline ) ) {
				return [ 'state' => $state, 'progress' => count( $state['trend'] ), 'total' => 0, 'done' => false, 'message' => 'Carregando o histórico do Secure Score…' ];
			}
			$state['phase'] = 2;
		}
		try {
			$done = $this->fetch_collection(
				$state, 'profile_rows', '/v1.0/security/secureScoreControlProfiles', $deadline, [],
				static fn( $p ) => [
					'id'          => strtolower( (string) $p['id'] ),
					'title'       => (string) ( $p['title'] ?? $p['id'] ),
					'category'    => (string) ( $p['controlCategory'] ?? '' ),
					'maxScore'    => (float) ( $p['maxScore'] ?? 0 ),
					'remediation' => wp_strip_all_tags( (string) ( $p['remediation'] ?? '' ) ), // Microsoft writes it in HTML
					'userImpact'  => (string) ( $p['userImpact'] ?? '' ),
					'tier'        => (string) ( $p['tier'] ?? '' ),
					'deprecated'  => ! empty( $p['deprecated'] ),
					'override'    => self::override_state( (array) ( $p['controlStateUpdates'] ?? [] ) ),
				]
			);
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['profile_rows'] ), 'total' => 0, 'done' => false, 'message' => 'Carregando perfis de controle do Secure Score…' ];
			}
		} catch ( Graph_Exception $e ) {
			$this->optional_error( $state, 'Perfis de controle', $e );
		}
		$state['profiles'] = array_column( $state['profile_rows'] ?? [], null, 'id' );
		unset( $state['profile_rows'], $state['profile_rows_next'], $state['profile_rows_done'] );
		return [ 'state' => $state, 'progress' => 1, 'total' => 1, 'done' => true, 'message' => 'Concluído' ];
	}

	/**
	 * Keeps the date and the points of each day of a page: the controls are only read from the newest
	 * day. One measurement a day; returns how many days were new.
	 */
	private static function add_days( array &$trend, array $page ): int {
		$seen = array_flip( array_map( static fn( $day ) => substr( (string) $day['date'], 0, 10 ), $trend ) );
		$new  = 0;
		foreach ( $page as $s ) {
			$date = (string) ( $s['createdDateTime'] ?? '' );
			if ( isset( $seen[ substr( $date, 0, 10 ) ] ) ) {
				continue;
			}
			$seen[ substr( $date, 0, 10 ) ] = true;
			$trend[] = [ 'date' => $date, 'current' => $s['currentScore'] ?? null, 'max' => $s['maxScore'] ?? null ];
			$new++;
		}
		return $new;
	}

	/**
	 * The days before the first page. The report is whole without them: when Microsoft does not hand
	 * them over, it ends with the days it has and says so, instead of stopping for a chart.
	 * False: there is more to read in the next step.
	 */
	private function older_days( array &$state, float $deadline ): bool {
		$until = (int) ( $state['trend_until'] ?? 0 );
		$short = false;
		while ( ( $skip = (int) ( $state['trend_skip'] ?? 0 ) ) > 0 && $skip < self::TREND_DAYS ) {
			if ( time() >= $until ) {
				$short = true;
				break;
			}
			// A call cut short by the end of the step would count as a failure of Microsoft.
			if ( microtime( true ) + 5 >= $deadline ) {
				return false;
			}
			try {
				$page = $this->graph->get( '/v1.0/security/secureScores?$top=' . self::TREND_PAGE . '&$skip=' . $skip );
			} catch ( Graph_Throttled $e ) {
				// Asked to wait: twice in a row at most, and only while the wait fits in that time.
				$tries = 1 + (int) ( $state['trend_tries'] ?? 0 );
				if ( $tries > 2 || time() + $e->retry_after >= $until ) {
					$short = true;
					break;
				}
				$state['trend_tries'] = $tries;
				$this->pause_read( $state, $e->retry_after, $e->reason );
				return false;
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Histórico do Secure Score incompleto', $e );
				break;
			}
			$list = is_array( $page['value'] ?? null ) ? $page['value'] : [];
			unset( $page );
			$new = self::add_days( $state['trend'], $list );
			$state['_pages_read'] = 1 + (int) ( $state['_pages_read'] ?? 0 );
			unset( $state['trend_tries'] );
			// A short page is the last one. A page without a new day would repeat forever.
			$state['trend_skip'] = count( $list ) >= self::TREND_PAGE && $new > 0 ? $skip + self::TREND_PAGE : 0;
			unset( $list );
		}
		if ( $short ) {
			$this->warn( $state, 'Histórico do Secure Score incompleto: a Microsoft não entregou os dias mais antigos nesta consulta. A evolução mostra os dias recebidos.' );
		}
		unset( $state['trend_skip'], $state['trend_tries'], $state['trend_until'] );
		return true;
	}

	/** Latest admin decision on the control (Ignored = risk accepted, ThirdParty, Reviewed); '' = default. */
	private static function override_state( array $updates ): string {
		$last = '';
		$when = '';
		foreach ( $updates as $u ) {
			$d = (string) ( $u['updatedDateTime'] ?? '' );
			if ( '' === $when || strcmp( $d, $when ) >= 0 ) {
				$when = $d;
				$last = (string) ( $u['state'] ?? '' );
			}
		}
		return match ( strtolower( $last ) ) {
			'ignored'    => 'Risco aceito',
			'thirdparty' => 'Resolvido por terceiro',
			'reviewed'   => 'Revisado',
			default      => '',
		};
	}

	/** controlScore in v1.0 has no implementationStatus: derive it from score vs. the profile maxScore. */
	private static function status( float $score, float $max ): string {
		if ( $max > 0 && $score >= $max ) {
			return 'Concluído';
		}
		return $score > 0 ? 'Parcial' : 'Pendente';
	}

	public function finalize( array $state, array $params ): array {
		$latest   = $state['latest'] ?? [];
		$profiles = $state['profiles'] ?? [];
		$current  = is_numeric( $latest['currentScore'] ?? null ) ? (float) $latest['currentScore'] : null;
		$max      = is_numeric( $latest['maxScore'] ?? null ) ? (float) $latest['maxScore'] : null;

		$controls = [];
		$byCat    = [];
		foreach ( (array) ( $latest['controlScores'] ?? [] ) as $c ) {
			$name     = strtolower( (string) ( $c['controlName'] ?? '' ) );
			$prof     = $profiles[ $name ] ?? [];
			if ( ! empty( $prof['deprecated'] ) ) {
				continue;
			}
			$score    = (float) ( $c['score'] ?? 0 );
			$maxc     = (float) ( $prof['maxScore'] ?? 0 );
			$cat      = (string) ( $c['controlCategory'] ?? ( $prof['category'] ?? '' ) );
			$controls[] = [
				'name'        => $prof['title'] ?? ( $c['controlName'] ?? '' ),
				'category'    => $cat,
				'score'       => $score,
				'max'         => $maxc,
				'gap'         => max( 0, $maxc - $score ),
				'implemented' => $maxc > 0 ? (int) round( 100 * $score / $maxc ) : null,
				'state'       => ( $prof['override'] ?? '' ) ?: self::status( $score, $maxc ),
				'description' => wp_strip_all_tags( (string) ( $c['description'] ?? '' ) ),
				'remediation' => $prof['remediation'] ?? '',
				'userImpact'  => $prof['userImpact'] ?? '',
			];
			$byCat[ $cat ] = ( $byCat[ $cat ] ?? 0 ) + $score;
		}
		usort( $controls, fn( $a, $b ) => $b['gap'] <=> $a['gap'] );
		arsort( $byCat );
		// Oldest first, whatever the order of the pages.
		$trend = array_values( (array) ( $state['trend'] ?? [] ) );
		usort( $trend, static fn( $a, $b ) => strcmp( (string) $a['date'], (string) $b['date'] ) );

		return [
			'summary' => [
				'current'    => $current,
				'max'        => $max,
				'percent'    => null !== $current && $max > 0 ? round( 100 * $current / $max, 1 ) : null,
				'date'       => (string) ( $latest['createdDateTime'] ?? '' ),
				'activeUsers' => isset( $latest['activeUserCount'] ) ? (int) $latest['activeUserCount'] : null,
				'licensedUsers' => isset( $latest['licensedUserCount'] ) ? (int) $latest['licensedUserCount'] : null,
				'controls'   => count( $controls ),
				'byCategory' => $byCat,
			],
			'trend'   => $trend,
			'rows'    => $controls,
			'_meta'   => [ 'rows' => count( $controls ) ],
		];
	}
}
