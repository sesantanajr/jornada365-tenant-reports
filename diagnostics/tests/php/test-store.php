<?php
require __DIR__ . '/lib.php';
use J365TD\Evidence;
use J365TD\Health;
use J365TD\Installer;
use J365TD\Store;

/** A report that started some time ago. */
function past( string $run, string $report, string $outcome, int $ago, int $seconds, array $more = [] ): void {
	global $wpdb;
	$wpdb->insert( Installer::table( 'runs' ), $more + [ 'run' => $run, 'report' => $report, 'outcome' => $outcome, 'started_at' => gmdate( 'Y-m-d H:i:s', time() - $ago ), 'updated_at' => gmdate( 'Y-m-d H:i:s', time() - $ago + $seconds ) ] );
}

test( 'reports are summed up by type, the ones with failures first', function () {
	clean();
	foreach ( range( 1, 20 ) as $i ) {
		past( sprintf( '%012x', $i ), 'identity', 'done', 3600 * $i, $i, [ 'peak_mb' => $i, 'result_rows' => 10 * $i ] );
	}
	past( 'aaaaaaaaaaa1', 'usage', 'done', 7200, 5 );
	past( 'aaaaaaaaaaa2', 'usage', 'crash', 3600, 5, [ 'code' => 'memory' ] );
	past( 'aaaaaaaaaaa3', 'usage', 'running', 3600, 60 );
	past( 'aaaaaaaaaaa4', 'usage', 'running', 60, 30 );
	past( 'aaaaaaaaaaa5', 'usage', 'done', 40 * DAY_IN_SECONDS, 5 );
	[ $usage, $identity ] = Store::by_report( 7 );
	same( [ 'usage', 4, 1, 1, 1, 1 ], [ $usage['report'], $usage['runs'], $usage['done'], $usage['crash'], $usage['abandoned'], $usage['running'] ] );
	same( [ 'crash', 'memory' ], [ $usage['last_failure']['outcome'], $usage['last_failure']['code'] ] );
	same( [ 20, 10, 19, 20, 200, null ], [ $identity['runs'], $identity['median_s'], $identity['p95_s'], $identity['max_peak_mb'], $identity['max_rows'], $identity['last_failure'] ] );
	same( null, $usage['max_rows'], 'nobody said how many rows these had' );
	same( [ 'aaaaaaaaaaa3' ], array_column( Store::runs( 7, 50, '', 'abandoned' ), 'run' ) );
	same( 2, count( Store::runs( 7, 2, 'identity' ) ) );
	same( [ 4, 1, 1 ], [ Evidence::status( 7 )['reports']['runs'] - 20, Evidence::status( 7 )['reports']['crash'], Evidence::status( 7 )['reports']['abandoned'] ] );
} );

test( 'tables of version 1 are brought up to date: rows nobody said stop being zero', function () {
	global $wpdb;
	clean();
	$runs = Installer::table( 'runs' );
	$rows = static function () use ( $wpdb, $runs ): array {
		$out = array_column( Store::runs( 7 ), 'rows', 'report' );
		ksort( $out );
		return $out;
	};
	// The column as version 1 created it, with what version 1 wrote: zero for a report without the number.
	$wpdb->query( "ALTER TABLE {$runs} MODIFY result_rows INT UNSIGNED NOT NULL DEFAULT 0" );
	past( 'aaaaaaaaaaa1', 'managed_apps', 'done', 60, 5 );
	past( 'aaaaaaaaaaa2', 'identity', 'done', 60, 5, [ 'result_rows' => 40 ] );
	same( [ 'identity' => 40, 'managed_apps' => 0 ], $rows(), 'as version 1 kept them' );
	update_option( 'j365td_db', '1' );
	Installer::maybe_upgrade();
	ok( '1' !== get_option( 'j365td_db' ), 'the tables have a new version' );
	same( [ 'identity' => 40, 'managed_apps' => null ], $rows(), 'after the update' );
	same( 'YES', $wpdb->get_row( "SHOW COLUMNS FROM {$runs} LIKE 'result_rows'" )->Null, 'the column accepts "not said"' );
	// From then on a zero is a zero: running the installer again does not touch it.
	past( 'aaaaaaaaaaa3', 'groups', 'done', 60, 5, [ 'result_rows' => 0 ] );
	Installer::activate();
	same( [ 'groups' => 0, 'identity' => 40, 'managed_apps' => null ], $rows() );
} );

test( 'a version of PHP is good only while it receives security fixes', function () {
	$state = static fn( string $version, string $day ): string => Health::php_support( $version, (int) strtotime( $day . ' UTC' ) )[1];
	same( [ 'good', 'warning', 'warning', 'warning' ], [ $state( '8.2.10', '2026-06-01' ), $state( '8.2.10', '2026-12-30' ), $state( '8.2.10', '2027-01-02' ), $state( '8.1.34', '2026-12-30' ) ] );
	same( [ 'good', 'good', 'good' ], [ $state( '8.3.38', '2026-12-30' ), $state( '8.5.14', '2027-01-02' ), $state( '9.0.1', '2032-01-01' ) ], 'a version newer than this list' );
	ok( str_contains( Health::php_support( '8.2.10', (int) strtotime( '2026-12-30 UTC' ) )[3], 'até 31/12/2026' ) );
	ok( str_contains( Health::php_support( '8.2.10', (int) strtotime( '2027-01-02 UTC' ) )[3], 'desde 31/12/2026' ) );
} );

test( 'old records are deleted', function () {
	global $wpdb;
	clean();
	past( 'aaaaaaaaaaa1', 'usage', 'done', 20 * DAY_IN_SECONDS, 5 );
	past( 'aaaaaaaaaaa2', 'usage', 'done', 2 * DAY_IN_SECONDS, 5 );
	foreach ( [ 20, 2 ] as $d ) {
		$at = gmdate( 'Y-m-d H:i:s', time() - $d * DAY_IN_SECONDS );
		$wpdb->insert( Installer::table( 'events' ), [ 'day' => substr( $at, 0, 10 ), 'fingerprint' => md5( 'x' ), 'kind' => 'php', 'name' => 'x', 'code' => 'Warning', 'hits' => $d, 'first_at' => $at, 'last_at' => $at ] );
	}
	same( 2, Store::occurrences( 7 )[0]['hits'], 'the period is respected even before the cleanup' );
	same( 22, Store::occurrences( 90 )[0]['hits'], 'the same occurrence of several days is one line' );
	do_action( Installer::CRON );
	same( [ '1', '1' ], [ (string) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . Installer::table( 'events' ) ), (string) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . Installer::table( 'runs' ) ) ] );
} );

test( 'every check of the server answers, and a failing one does not break the others', function () {
	$checks = Health::checks();
	ok( count( $checks ) >= 12, count( $checks ) . ' checks' );
	foreach ( $checks as $c ) {
		same( [ 'id', 'label', 'status', 'value', 'advice' ], array_keys( $c ) );
		ok( in_array( $c['status'], [ 'good', 'warning', 'critical', 'info' ], true ) && 'não foi possível conferir' !== $c['value'], show( $c ) );
		ok( 'good' === $c['status'] || '' !== $c['advice'], 'says what to do: ' . show( $c ) );
	}
	add_role( 'j365_connector_editor', 'antigo' );
	$old = array_column( Health::checks(), null, 'id' )['old_connector'];
	remove_role( 'j365_connector_editor' );
	ok( 'warning' === $old['status'] && str_contains( $old['value'], 'j365_connector_editor' ) );
	ok( ! isset( array_column( Health::checks(), null, 'id' )['old_connector'] ) );
} );

test( 'the evidence is complete and small', function () {
	$e = Evidence::build( 7 );
	same( [ 'schema', 'generated_at', 'period_days', 'collector', 'site', 'portal', 'health', 'reports', 'runs', 'failures', 'microsoft', 'php_log', 'audit', 'privacy' ], array_keys( $e ) );
	ok( ! str_contains( json_encode( $e, JSON_UNESCAPED_SLASHES ), wp_parse_url( home_url(), PHP_URL_HOST ) . '/' ), 'without the address of the site' );
	ok( strlen( json_encode( $e ) ) < 300000 );
} );

test( 'a late WP-Cron: the page names the address to call, the evidence does not', function () {
	$was = _get_cron_array();
	wp_clear_scheduled_hook( 'j365tp_hourly_maintenance' );
	wp_schedule_event( time() - 5 * HOUR_IN_SECONDS, 'hourly', 'j365tp_hourly_maintenance' );
	$host   = (string) wp_parse_url( site_url(), PHP_URL_HOST );
	$advice = static fn( array $checks ): string => implode( ' ', array_column( array_filter( $checks, static fn( array $c ): bool => 'warning' === $c['status'] ), 'advice' ) );
	$page   = $advice( Health::checks() );
	$sent   = json_encode( [ Evidence::build( 7 ), Evidence::status( 7 ) ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
	_set_cron_array( $was );
	ok( str_contains( $page, $host . '/wp-cron.php' ), 'on the page: ' . $page );
	ok( str_contains( $sent, '(endereço do site)/wp-cron.php' ) && ! str_contains( $sent, $host . '/' ), 'in the evidence' );
} );

test( 'only the end of the log is read, and only what concerns the portal', function () {
	$now = gmdate( 'd-M-Y H:i:s' ) . ' UTC';
	$own = WP_PLUGIN_DIR . '/jornada365-tenant-portal/includes/class-jobs.php';
	$p   = static fn( string $line ) => ( $r = J365TD\Log_Reader::parse( $line ) ) ? [ $r['name'], $r['code'], $r['message'] ] : null;
	same( [ 'jornada365-tenant-portal/includes/class-jobs.php:12', 'Warning', 'Undefined array key "…"' ], $p( "[$now] PHP Warning:  Undefined array key \"maria\" in $own on line 12\n" ) );
	same( [ 'jornada365-tenant-portal/includes/class-jobs.php:12', 'Fatal DomainException', '' ], $p( "[$now] PHP Fatal error:  Uncaught DomainException: Conta maria in $own:12" ) );
	same( null, $p( "[$now] PHP Warning:  x in " . ABSPATH . "wp-includes/load.php on line 1" ), 'a warning of others' );
	same( [ 'wp-includes/load.php:1', 'Fatal', 'Allowed memory size of 1 bytes exhausted' ], $p( "[$now] PHP Fatal error:  Allowed memory size of 1 bytes exhausted in " . ABSPATH . 'wp-includes/load.php on line 1' ), 'a fatal error of others' );
	same( [ 'banco de dados', 'Database', 'Table "…" is full' ], $p( "[$now] WordPress database error Table 'wp_j365_jobs' is full for query INSERT INTO wp_j365_jobs VALUES ('maria') made by J365TP\\Jobs::run" ) );
	same( null, $p( "[$now] WordPress database error Duplicate entry 'maria' for query INSERT INTO wp_users" ) );
	same( [ null, null, null ], [ $p( '#0 /x/y.php(3): maria()' ), $p( '' ), $p( "[$now] maria" ) ] );
	same( null, $p( '[' . str_repeat( 'x', 5000 ) . '] y' ) );
} );
