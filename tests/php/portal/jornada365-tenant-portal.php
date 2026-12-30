<?php
/**
 * Plugin Name: Tenant Jornada365 (stand-in for the tests)
 * Version:     2.1.0
 *
 * Does on purpose what the real portal may do by accident. With TEST_PORTAL it plays an older
 * version, or no portal at all ("none").
 */
$j365_test_version = getenv( 'TEST_PORTAL' ) ?: '2.1.0';
if ( 'none' === $j365_test_version ) {
	return;
}
define( 'J365TP_VERSION', $j365_test_version );
require __DIR__ . '/includes/class-graph-client.php';
require __DIR__ . '/includes/class-report.php';
if ( version_compare( J365TP_VERSION, '2.1.0', '>=' ) ) {
	require __DIR__ . '/includes/class-telemetry.php';
}
