<?php
namespace J365TP\Reports;

use J365TP\Graph_Throttled;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** The v1.0 aggregated report. No user detail, conversation, prompt or file is requested. */
final class Copilot extends Report_Base {

	private const APPS = [
		'microsoftTeams' => 'Microsoft Teams', 'word' => 'Word', 'powerPoint' => 'PowerPoint',
		'outlook' => 'Outlook', 'excel' => 'Excel', 'oneNote' => 'OneNote', 'loop' => 'Loop',
		'copilotChat' => 'Copilot Chat', 'edge' => 'Edge', 'microsoft365Copilot' => 'Microsoft 365 Copilot',
		'copilotChatWork' => 'Copilot Chat (work)', 'copilotChatWeb' => 'Copilot Chat (web)',
		'microsoft365CopilotChat' => 'Microsoft 365 Copilot Chat',
	];

	/** Blank columns, a missing period and a real zero are different. */
	private static function counts( array $row, string $prefix ): array {
		$invalid = false;
		$count = static function ( $value ) use ( &$invalid ): ?int {
			if ( null === $value || ( is_string( $value ) && '' === trim( $value ) ) ) {
				return null;
			}
			if ( ! is_string( $value ) && ! is_int( $value ) ) {
				$invalid = true;
				return null;
			}
			// A padded decimal CSV field is still a count. Do not coerce negatives or malformed cells to zero.
			$digits = trim( (string) $value );
			$number = ctype_digit( $digits ) ? filter_var( ltrim( $digits, '0' ) ?: '0', FILTER_VALIDATE_INT ) : false;
			if ( false === $number ) {
				$invalid = true;
				return null;
			}
			return $number;
		};
		$enabled = $count( $row[ $prefix . 'enabledusers' ] ?? null );
		$active  = $count( $row[ $prefix . 'activeusers' ] ?? null );
		$valid   = null !== $enabled && null !== $active && $active <= $enabled;
		return [
			'enabled' => $enabled, 'active' => $active, 'inactive' => $valid ? $enabled - $active : null,
			'rate' => $valid && $enabled ? round( 100 * $active / $enabled, 1 ) : null,
		] + ( $invalid ? [ 'invalid' => true ] : [] );
	}

	public function step( array $state, array $params, float $deadline ): array {
		$done = false;
		if ( ! $this->out_of_time( $deadline ) ) {
			try {
				// v1 returns a CSV stream. Some gateways return the equivalent JSON envelope.
				$report = $this->graph->get_report_csv( "/v1.0/copilot/reports/getMicrosoft365CopilotUserCountSummary(period='D28')" );
				foreach ( $report as $group ) {
					$group = array_change_key_case( $group );
					foreach ( (array) ( $group['adoptionbyproduct'] ?? [ $group ] ) as $row ) {
						// Graph_Client folds CSV punctuation and spaces. PowerPoint, POWERPOINT and Powerpoint
						// are also the same product. Case-fold JSON properties and CSV columns alike.
						$row = array_change_key_case( (array) $row );
						if ( ! in_array( strtoupper( trim( (string) ( $row['reportperiod'] ?? '' ) ) ), [ '28', 'D28' ], true ) ) {
							continue;
						}
						$date = trim( (string) ( $group['reportrefreshdate'] ?? $row['reportrefreshdate'] ?? '' ) );
						if ( ! preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/D', $date, $parts ) || ! checkdate( (int) $parts[2], (int) $parts[3], (int) $parts[1] ) ) {
							$date = '';
						}
						if ( isset( $state['summary'] ) && $date <= $state['date'] ) {
							continue;
						}
						$state['date']    = $date;
						$state['summary'] = self::counts( $row, 'anyapp' );
						$state['rows']    = [];
						foreach ( self::APPS as $key => $name ) {
							$key = strtolower( $key );
							if ( array_key_exists( $key . 'enabledusers', $row ) || array_key_exists( $key . 'activeusers', $row ) ) {
								$state['rows'][] = [ 'app' => $name ] + self::counts( $row, $key );
							}
						}
					}
				}
				$done = true;
			} catch ( Graph_Throttled $e ) {
				$this->pause_read( $state, $e->retry_after, $e->reason );
			}
		}
		return [ 'state' => $state, 'done' => $done, 'progress' => (int) $done, 'total' => 1, 'message' => 'Microsoft 365 Copilot' ];
	}

	public function finalize( array $state, array $params ): array {
		$rows = $state['rows'] ?? [];
		usort( $rows, static fn( $a, $b ) => ( $b['active'] ?? -1 ) <=> ( $a['active'] ?? -1 ) );
		return [ 'summary' => $state['summary'] ?? null, 'refreshed' => $state['date'] ?? '', 'rows' => $rows ];
	}
}
