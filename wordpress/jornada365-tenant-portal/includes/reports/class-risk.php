<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Row_Store;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Identity Protection: risky users (P2) and recent risk detections (P1/P2).
 */
final class Risk extends Report_Base {

	public function initial_state( array $params ): array {
		return [ 'phase' => 0, '_warnings' => [], 'users' => new Row_Store(), 'detections' => new Row_Store() ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		if ( 0 === $state['phase'] ) {
			try {
				$done = $this->fetch_collection( $state, 'users', '/v1.0/identityProtection/riskyUsers?$filter=' . rawurlencode( "riskState eq 'atRisk' or riskState eq 'confirmedCompromised'" ) . '&$top=500', $deadline, [], fn( $u ) => ! empty( $u['isDeleted'] ) ? null : [ // a deleted account cannot sign in
					'id'          => (string) $u['id'],
					'upn'         => (string) ( $u['userPrincipalName'] ?? '' ),
					'displayName' => (string) ( $u['userDisplayName'] ?? '' ),
					'level'       => (string) ( $u['riskLevel'] ?? '' ),
					'state'       => (string) ( $u['riskState'] ?? '' ),
					'detail'      => (string) ( $u['riskDetail'] ?? '' ),
					'updated'     => (string) ( $u['riskLastUpdatedDateTime'] ?? '' ),
				] );
			} catch ( Graph_Exception $e ) {
				if ( ! $e->is_forbidden() && 'Authentication_RequestFromNonPremiumTenantOrB2CTenant' !== $e->graph_code() ) {
					throw $e;
				}
				// Risk detections have separate licensing and consent and may still be readable.
				$this->optional_error( $state, 'Usuários em risco indisponíveis', $e );
				$state['usersIssue'] = $e->report_issue();
				$done = true;
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['users'] ), 'total' => 0, 'done' => false, 'message' => sprintf( '%d usuários de risco…', count( $state['users'] ) ) ];
			}
			$state['phase'] = 1;
		}

		if ( 1 === $state['phase'] ) {
			try {
				$done = $this->fetch_collection( $state, 'detections', '/v1.0/identityProtection/riskDetections?$filter=' . rawurlencode( 'detectedDateTime ge ' . gmdate( 'Y-m-d\\TH:i:s\\Z', time() - 30 * DAY_IN_SECONDS ) ) . '&$top=500', $deadline, [], fn( $d ) => [
					'upn'        => (string) ( $d['userPrincipalName'] ?? '' ),
					'type'       => (string) ( $d['riskEventType'] ?? '' ),
					'level'      => (string) ( $d['riskLevel'] ?? '' ),
					'state'      => (string) ( $d['riskState'] ?? '' ),
					'detected'   => (string) ( $d['detectedDateTime'] ?? '' ),
					'ip'         => (string) ( $d['ipAddress'] ?? '' ),
					'location'   => trim( ( ( $d['location']['city'] ?? '' ) . ' ' . ( $d['location']['countryOrRegion'] ?? '' ) ) ),
					'detectionTiming' => (string) ( $d['detectionTimingType'] ?? '' ),
				] );
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Detecções de risco indisponíveis (IdentityRiskEvent.Read.All)', $e );
				$state['detectionsIncomplete'] = true;
				if ( ! empty( $state['usersIssue'] ) && 0 === count( $state['users'] ) + count( $state['detections'] ) ) {
					$issue = $state['usersIssue'];
					throw new Graph_Exception( 'O Microsoft Graph não disponibilizou as consultas do Identity Protection.', $issue['status'], $issue['code'] );
				}
				$done                = true;
			}
			if ( ! $done ) {
				return [ 'state' => $state, 'progress' => count( $state['detections'] ), 'total' => 0, 'done' => false, 'message' => 'Detecções de risco…' ];
			}
			$state['phase'] = 2;
		}

		$n = count( $state['users'] );
		return [ 'state' => $state, 'progress' => $n, 'total' => $n, 'done' => true, 'message' => 'Concluído' ];
	}

	public function finalize( array $state, array $params ): array {
		$users   = $state['users'];
		$summary = [ 'total' => count( $users ), 'high' => 0, 'medium' => 0, 'low' => 0, 'atRisk' => 0, 'confirmedCompromised' => 0, 'detections' => empty( $state['detectionsIncomplete'] ) ? count( $state['detections'] ) : null, 'byType' => [] ];
		foreach ( $users as $u ) {
			$summary[ $u['level'] ] = ( $summary[ $u['level'] ] ?? 0 ) + 1;
			$summary['atRisk']               += 'atRisk' === $u['state'] ? 1 : 0;
			$summary['confirmedCompromised'] += 'confirmedCompromised' === $u['state'] ? 1 : 0;
		}
		if ( ! empty( $state['usersIssue'] ) ) {
			foreach ( [ 'total', 'high', 'medium', 'low', 'atRisk', 'confirmedCompromised' ] as $metric ) {
				$summary[ $metric ] = null;
			}
		}
		foreach ( $state['detections'] as $d ) {
			$summary['byType'][ $d['type'] ] = ( $summary['byType'][ $d['type'] ] ?? 0 ) + 1;
		}
		arsort( $summary['byType'] );
		$summary['detectionsWindowDays'] = 30;
		// Newest first ($orderby isn't documented on v1.0).
		return [ 'rows' => $users, 'detections' => $state['detections']->sorted( 'detected' ), 'summary' => $summary, '_meta' => [ 'rows' => count( $users ) ] ];
	}
}
