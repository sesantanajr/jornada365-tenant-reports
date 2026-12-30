<?php
/** What an anonymous visitor can write, and what the database keeps about people. */
require __DIR__ . '/lib.php';
use J365TP\{Allowlist_Repository, Audit, Rate_Limiter, Spa_Auth};

test( 'operator audit: enforce retention before cron, filter, and page by ID despite concurrent events', function () {
	$old = $GLOBALS['wpdb'];
	$db  = $GLOBALS['wpdb'] = new Test_Database();
	try {
		$db->insert( 'wp_j365_audit', [ 'action' => 'expired', 'ts' => gmdate( 'Y-m-d H:i:s', time() - 31 * DAY_IN_SECONDS ) ] );
		for ( $i = 0; $i < 51; $i++ ) {
			Audit::log( 'report_done', TENANT );
		}
		Audit::log( 'login_success', TENANT );
		$first = Audit::operator_page( 999, 'report_done', 0 );
		same( Audit::retention_days(), $first['days'] );
		same( [ 'login_success' => 1, 'report_done' => 51 ], $first['counts'] );
		same( 50, count( $first['rows'] ) );
		same( 3, $first['next'] );
		Audit::log( 'report_done', TENANT );
		$last = Audit::operator_page( 7, 'report_done', $first['next'] );
		same( [ 2 ], array_column( $last['rows'], 'id' ) );
		same( null, $last['next'] );
		same( [], Audit::operator_page( 1, 'report_error', 0 )['rows'] );
		same( 50, count( Audit::operator_page( 7, '', 0 )['rows'] ) );
	} finally {
		$GLOBALS['wpdb'] = $old;
	}
} );

$fail = static fn( array $p ) => Spa_Auth::rest_fail( new WP_REST_Request( $p ) );

test( 'sign-in failures stop writing after the limit', function () use ( $fail ) {
	$_SERVER['REMOTE_ADDR'] = '203.0.113.10';
	$codes = [];
	for ( $i = 0; $i < 60; $i++ ) {
		$codes[] = $fail( [ 'error' => 'access_denied', 'tid' => TENANT ] )->get_status();
	}
	$pages = count( array_filter( array_keys( $GLOBALS['options'] ), static fn( $k ) => str_contains( $k, 'j365tp_prob_' ) ) );
	same( 20, $pages, 'problem pages stored' );
	same( 40, count( array_filter( $codes, static fn( $c ) => 429 === $c ) ), 'refused' );
	same( 20, (int) $GLOBALS['wpdb']->get_var( 'SELECT COUNT(*) FROM wp_j365_audit' ), 'audit rows' );
} );

test( 'an anonymous failure is never recorded in a tenant\'s audit', function () {
	same( 0, (int) $GLOBALS['wpdb']->get_var( "SELECT COUNT(*) FROM wp_j365_audit WHERE tenant_id <> ''" ) );
} );

test( 'the problem page record is encrypted', function () {
	Spa_Auth::problem( 'no_role', [ 'upn' => 'maria@contoso.example', 'name' => 'Maria Souza' ] );
	$stored = json_encode( $GLOBALS['options'] );
	ok( ! str_contains( $stored, 'maria@' ) && ! str_contains( $stored, 'Souza' ), 'no personal data in clear' );
} );

test( 'visitors behind IPv4-mapped addresses have their own limits', function () {
	$_SERVER['REMOTE_ADDR'] = '::ffff:198.51.100.1';
	ok( Rate_Limiter::allow( 'mapped', 1, 60 ) );
	ok( ! Rate_Limiter::allow( 'mapped', 1, 60 ), 'same visitor' );
	$_SERVER['REMOTE_ADDR'] = '::ffff:198.51.100.2';
	ok( Rate_Limiter::allow( 'mapped', 1, 60 ), 'another visitor' );
} );

test( 'the limiter key does not reveal the address', function () {
	$_SERVER['REMOTE_ADDR'] = '203.0.113.99';
	Rate_Limiter::allow( 'probe', 5, 60 );
	ok( ! isset( $GLOBALS['options'][ '_transient_j365tp_rl_' . md5( 'probe|203.0.113.99' ) ] ) );
} );

test( 'app rules are limited in number and in matching time', function () {
	$slow = [ [ 'platform' => 'any', 'match_type' => 'regex', 'app_name' => '^(a+)+$', 'publisher' => '' ] ];
	$from = microtime( true );
	for ( $i = 0; $i < 200; $i++ ) {
		same( null, Allowlist_Repository::match( $slow, str_repeat( 'a', 60 ) . '!' . $i, '', 'windows' ) );
	}
	ok( microtime( true ) - $from < 2, 'slow expression took ' . round( microtime( true ) - $from, 2 ) . ' s' );
	same( 'Allowlist: ^chrome', Allowlist_Repository::match( [ [ 'platform' => 'any', 'match_type' => 'regex', 'app_name' => '^chrome', 'publisher' => '' ] ], 'Chrome 130', '', 'windows' ) );
	for ( $i = 0; $i < Allowlist_Repository::MAX_RULES; $i++ ) {
		$GLOBALS['wpdb']->insert( 'wp_j365_app_allowlist', [ 'tenant_id' => TENANT, 'app_name' => 'App ' . $i ] );
	}
	try {
		Allowlist_Repository::add( TENANT, [ 'app_name' => 'One more' ], 'admin@contoso.example' );
		ok( false, 'the limit must refuse the rule' );
	} catch ( InvalidArgumentException $e ) {
		ok( str_contains( $e->getMessage(), '500' ) );
	}
} );
