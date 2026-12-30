<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * A directory role given to a group belongs to everybody inside it. Groups that can hold roles
 * cannot contain other groups, so one level is enough.
 */
trait Group_Members {

	/**
	 * Reads who is in each group into $state['group_members'] (group ID => list of members).
	 * Returns false while there is more to read.
	 */
	protected function read_group_members( array &$state, array $groups, float $deadline ): bool {
		$state['group_members'] = $state['group_members'] ?? [];
		foreach ( $groups as $id ) {
			if ( isset( $state['group_members'][ $id ] ) ) {
				continue;
			}
			try {
				$done = $this->fetch_collection( $state, 'members', '/v1.0/groups/' . rawurlencode( $id ) . '/members?$select=id,displayName,userPrincipalName&$top=999', $deadline, [],
					static fn( array $m ): array => [
						'principalId'   => strtolower( (string) ( $m['id'] ?? '' ) ),
						'principalType' => str_replace( '#microsoft.graph.', '', (string) ( $m['@odata.type'] ?? '' ) ),
						'name'          => (string) ( $m['displayName'] ?? '' ),
						'upn'           => (string) ( $m['userPrincipalName'] ?? '' ),
					] );
			} catch ( Graph_Exception $e ) {
				$this->optional_error( $state, 'Membros dos grupos com funções administrativas', $e );
				$state['members'] = [];
				$done             = true;
			}
			if ( ! $done ) {
				return false;
			}
			$state['group_members'][ $id ] = $state['members'];
			unset( $state['members'], $state['members_next'], $state['members_done'] );
		}
		return true;
	}
}
