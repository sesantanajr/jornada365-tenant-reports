<?php
/**
 * Stand-in for WordPress's wp-admin/includes/upgrade.php. A test watches dbDelta() in one of two
 * ways: a list in $GLOBALS['dbdelta'] receives every statement, a function there is called with each.
 */
function dbDelta( $queries = '', $execute = true ) {
	foreach ( (array) $queries as $sql ) {
		$watch = $GLOBALS['dbdelta'] ?? null;
		if ( $watch instanceof Closure ) {
			$watch( (string) $sql );
		} elseif ( is_array( $watch ) ) {
			$GLOBALS['dbdelta'][] = (string) $sql;
		}
	}
	return [];
}
