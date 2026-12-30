<?php
namespace J365TP\Reports;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Seven UTC calendar days, including today. Keep aggregate counts only, never actors, targets or changes. */
final class Directory_Changes extends Report_Base {

	/** Bound the cost on shared hosting and mark incomplete coverage in both the screen and export. */
	private const MAX_PAGES = 40;

	public function initial_state( array $params ): array {
		$now  = time();
		$days = [];
		for ( $i = 6; $i >= 0; --$i ) {
			$date = gmdate( 'Y-m-d', $now - $i * DAY_IN_SECONDS );
			$days[ $date ] = [ 'date' => $date, 'success' => 0, 'failure' => 0, 'other' => 0 ];
		}
		return [
			'from' => array_key_first( $days ) . 'T00:00:00Z', 'to' => gmdate( 'Y-m-d\TH:i:s\Z', $now ),
			'days' => $days, 'operations' => [], 'sources' => [], 'skipped' => 0,
		] + parent::initial_state( $params );
	}

	private static function count_event( array &$state, array $event ): void {
		$time = self::ts( $event['activityDateTime'] ?? '' );
		$ts   = '' === $time ? false : strtotime( $time );
		$day  = false === $ts ? '' : gmdate( 'Y-m-d', $ts );
		if ( ! isset( $state['days'][ $day ] ) || gmdate( 'Y-m-d\TH:i:s\Z', $ts ) > $state['to'] ) {
			++$state['skipped'];
			return;
		}
		$category = (string) ( $event['category'] ?? '' );
		$action   = (string) ( $event['activityDisplayName'] ?? '' );
		$result   = match ( $event['result'] ?? '' ) {
			'success' => 'success',
			'failure', 'timeout' => 'failure',
			default => 'other',
		};
		$key = $category . "\0" . $action;
		$state['operations'][ $key ] ??= [
			'category' => $category, 'action' => $action, 'total' => 0, 'success' => 0, 'failure' => 0, 'other' => 0, 'last' => '',
		];
		$row = &$state['operations'][ $key ];
		++$row['total'];
		++$row[ $result ];
		++$state['days'][ $day ][ $result ];
		$row['last'] = max( $row['last'], gmdate( 'Y-m-d\TH:i:s\Z', $ts ) );
	}

	public function step( array $state, array $params, float $deadline ): array {
		$range = 'activityDateTime ge ' . $state['from'] . ' and activityDateTime le ' . $state['to'];
		$url   = '/v1.0/auditLogs/directoryAudits?$top=250&$filter=' . rawurlencode( $range );
		$done  = $this->optional_collection( $state, 'changes', 'events', $url, $deadline, null, self::count_event(...), self::MAX_PAGES );
		return [ 'state' => $state, 'done' => $done, 'progress' => array_sum( array_column( $state['operations'], 'total' ) ), 'total' => 0, 'message' => 'Microsoft Entra ID' ];
	}

	public function finalize( array $state, array $params ): array {
		$sources = Signals::sources( $state['sources'], [ 'changes' ] );
		$out     = [ 'from' => $state['from'], 'to' => $state['to'], 'sources' => $sources, 'skipped' => $state['skipped'] ];
		if ( 'ok' !== $sources['changes']['kind'] ) {
			return $out + [ 'summary' => null, 'rows' => [], 'days' => [] ];
		}
		if ( ! empty( $state['events_capped'] ) ) {
			$out['sources']['changes']['kind'] = 'partial';
		} elseif ( $state['skipped'] ) {
			$out['sources']['changes']['kind'] = 'partial';
			$out['sources']['changes']['cause'] = 'invalidRows';
		}
		$rows = array_values( $state['operations'] );
		usort( $rows, static fn( $a, $b ) => [ $b['failure'], $b['total'] ] <=> [ $a['failure'], $a['total'] ] );
		$summary = [];
		foreach ( [ 'total', 'success', 'failure', 'other' ] as $key ) {
			$summary[ $key ] = array_sum( array_column( $rows, $key ) );
		}
		return $out + [ 'summary' => $summary, 'rows' => $rows, 'days' => array_values( $state['days'] ) ];
	}
}
