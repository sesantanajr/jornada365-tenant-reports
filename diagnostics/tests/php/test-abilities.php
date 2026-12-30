<?php
require __DIR__ . '/lib.php';
use J365TD\Access;

const BASE = '/wp-abilities/v1/abilities/jornada365-diagnostics/';

/** Asks the REST API the way the MCP server does. */
function rest( string $path, array $input = [], string $method = 'GET' ): WP_REST_Response {
	$request = new WP_REST_Request( $method, str_starts_with( $path, '/' ) ? $path : BASE . $path . '/run' );
	$input && $request->set_query_params( [ 'input' => array_map( 'strval', $input ) ] );
	$server = rest_get_server();
	return apply_filters( 'rest_post_dispatch', rest_ensure_response( $server->dispatch( $request ) ), $server, $request );
}
function account( string $role ): int {
	$login = 'teste_' . $role;
	return username_exists( $login ) ?: wp_insert_user( [ 'user_login' => $login, 'user_pass' => wp_generate_password(), 'role' => $role ] );
}
/** The tables of the portal, with what must never leave the site. The real ones may be there, from another test. */
function portal_tables(): void {
	global $wpdb;
	foreach ( [ 'audit', 'tenants', 'jobs' ] as $t ) {
		$wpdb->query( "DROP TABLE IF EXISTS {$wpdb->prefix}j365_{$t}" );
	}
	$wpdb->query( "CREATE TABLE {$wpdb->prefix}j365_audit (id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, ts DATETIME NOT NULL, tenant_id CHAR(36), actor VARCHAR(190), action VARCHAR(60), details LONGTEXT, ip VARCHAR(45), PRIMARY KEY (id))" );
	$wpdb->query( "CREATE TABLE {$wpdb->prefix}j365_tenants (tenant_id CHAR(36) NOT NULL, display_name VARCHAR(190), status VARCHAR(20), PRIMARY KEY (tenant_id))" );
	$wpdb->query( "CREATE TABLE {$wpdb->prefix}j365_jobs (id CHAR(36) NOT NULL, status VARCHAR(20), state LONGBLOB, updated_at DATETIME, PRIMARY KEY (id))" );
	$tenant = '11111111-2222-3333-4444-555555555555';
	$row    = static fn( string $action, array $details ) => $wpdb->insert( $wpdb->prefix . 'j365_audit', [ 'ts' => gmdate( 'Y-m-d H:i:s' ), 'tenant_id' => $tenant, 'actor' => 'maria.silva@contoso.example', 'action' => $action, 'details' => json_encode( $details ), 'ip' => '203.0.113.9' ] );
	$row( 'report_done', [ 'report' => 'identity', 'rows' => 37150, 'version' => '2.1.0' ] );
	$row( 'login_error', [ 'error' => 'AADSTS50105: maria.silva@contoso.example', 'stage' => 'token', 'description' => 'maria' ] );
	$row( 'allowlist_add', [ 'name' => 'maria', 'reason' => 'pedido da maria', 'app' => $tenant ] );
	$row( 'report_error', [ 'report' => 'maria silva', 'code' => 'Conta maria', 'status' => '403', 'where' => 'class-graph-client.php:12', 'class' => 'maria silva' ] );
	$row( '<b>maria</b>', [] );
	$wpdb->insert( $wpdb->prefix . 'j365_tenants', [ 'tenant_id' => $tenant, 'display_name' => 'Contoso maria', 'status' => 'active' ] );
	$wpdb->insert( $wpdb->prefix . 'j365_jobs', [ 'id' => $tenant, 'status' => 'running', 'state' => str_repeat( 'segredo', 1000 ), 'updated_at' => gmdate( 'Y-m-d H:i:s' ) ] );
}

portal_tables();
clean();
$all = [ 'status', 'runs', 'failures', 'microsoft', 'audit', 'evidence' ];

test( 'without the capability nothing opens', function () use ( $all ) {
	foreach ( [ 0, account( 'subscriber' ), account( 'editor' ) ] as $user ) {
		wp_set_current_user( $user );
		foreach ( $all as $name ) {
			$r = rest( $name );
			same( $user ? [ 403, 'rest_ability_cannot_execute' ] : [ 401, 'j365td_no_credentials' ], [ $r->get_status(), $r->get_data()['code'] ], $name );
			same( [ 'no-store, private, max-age=0', 'no-cache' ], [ $r->get_headers()['Cache-Control'], $r->get_headers()['X-LiteSpeed-Cache-Control'] ], 'a refusal is not cached' );
		}
	}
} );

test( 'a wrong password is not confused with a server that drops the credentials', function () {
	wp_set_current_user( 0 );
	$_SERVER['PHP_AUTH_USER'] = 'j365-mcp-abc123';
	same( 'j365td_wrong_credentials', rest( 'status' )->get_data()['code'] );
	unset( $_SERVER['PHP_AUTH_USER'] );
} );

test( 'the administrator and the account of the MCP read everything', function () use ( $all ) {
	foreach ( [ account( 'administrator' ), account( 'j365td_reader' ) ] as $user ) {
		wp_set_current_user( $user );
		foreach ( $all as $name ) {
			$r = rest( $name, [ 'days' => 3 ] );
			same( 200, $r->get_status(), $name . ' ' . show( $r->get_data() ) );
			same( 3, $r->get_data()['period_days'], $name );
			same( 'no-store, private, max-age=0', $r->get_headers()['Cache-Control'] );
		}
	}
} );

test( 'no person, tenant, address or text written by somebody leaves the site', function () use ( $all ) {
	wp_set_current_user( account( 'j365td_reader' ) );
	foreach ( $all as $name ) {
		no_secrets( json_encode( rest( $name )->get_data(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
	}
	$recent = array_column( rest( 'audit' )->get_data()['recent'], null, 'action' );
	same( [ 'report_error', 'allowlist_add', 'login_error', 'report_done' ], array_values( array_filter( array_keys( $recent ) ) ) );
	same( [ 'identity', 37150, '2.1.0' ], [ $recent['report_done']['report'], $recent['report_done']['rows'], $recent['report_done']['version'] ] );
	same( [ 'token', 'AADSTS50105', true ], [ $recent['login_error']['stage'], $recent['login_error']['aadsts'], $recent['login_error']['unverified'] ] );
	same( [ 'at', 'action', 'organization' ], array_keys( $recent['allowlist_add'] ) );
	same( [ 'at', 'action', 'organization', 'status', 'where' ], array_keys( $recent['report_error'] ) );
	same( [ 'active' => 1 ], rest( 'status' )->get_data()['portal']['tenants'] );
	same( 7, rest( 'status' )->get_data()['portal']['jobs'][0]['largest_kb'] );
} );

test( 'filters and limits', function () {
	wp_set_current_user( account( 'administrator' ) );
	same( [ 'login_error' ], array_column( rest( 'audit', [ 'action' => 'login_error' ] )->get_data()['recent'], 'action' ) );
	same( 1, count( rest( 'audit', [ 'limit' => 1 ] )->get_data()['recent'] ) );
	foreach ( [ [ 'days' => 0 ], [ 'days' => 91 ], [ 'days' => 'x' ], [ 'limit' => 100000 ], [ 'action' => "x' OR 1=1" ], [ 'other' => 1 ] ] as $bad ) {
		same( 400, rest( 'audit', $bad )->get_status(), show( $bad ) );
	}
	same( 405, rest( 'status', [], 'POST' )->get_status() );
	update_option( 'j365td_settings', [ 'collect' => true, 'days' => 5 ] );
	same( 5, rest( 'status', [ 'days' => 90 ] )->get_data()['period_days'], 'never more than what is kept' );
	delete_option( 'j365td_settings' );
} );

test( 'what any visitor can cause is marked as not verified, in both ways of connecting a tenant', function () {
	global $wpdb;
	wp_set_current_user( account( 'administrator' ) );
	$audit    = $wpdb->prefix . 'j365_audit';
	$stranger = '99999999-2222-3333-4444-555555555555';
	// As the portal writes them: starting to connect a tenant identifies nobody; the others come with an account of a tenant that is not connected.
	$events = [ 'onboard_start' => '', 'audit_ceiling' => '', 'login_app_unknown' => $stranger, 'consent_denied_tenant' => $stranger, 'login_denied_role' => '11111111-2222-3333-4444-555555555555' ];
	foreach ( $events as $action => $tenant ) {
		$wpdb->insert( $audit, [ 'ts' => gmdate( 'Y-m-d H:i:s' ), 'tenant_id' => $tenant, 'actor' => '' === $tenant ? '' : 'maria.silva@contoso.example', 'action' => $action, 'details' => '{}', 'ip' => '203.0.113.9' ] );
	}
	$answer = rest( 'audit' )->get_data();
	$counts = array_column( $answer['counts'], 'unverified', 'action' );
	$recent = array_column( $answer['recent'], null, 'action' );
	$wpdb->query( "DELETE FROM {$audit} WHERE action IN ('" . implode( "','", array_keys( $events ) ) . "')" );
	foreach ( [ 'onboard_start' => true, 'audit_ceiling' => true, 'login_app_unknown' => true, 'consent_denied_tenant' => true, 'login_denied_role' => false, 'login_error' => true, 'report_done' => false ] as $action => $marked ) {
		same( $marked, $counts[ $action ], $action . ' in the totals' );
		same( $marked, $recent[ $action ]['unverified'] ?? false, $action . ' in the list' );
	}
	no_secrets( json_encode( $answer, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
} );

test( 'the account of the MCP opens nothing else', function () {
	$id = account( 'j365td_reader' );
	wp_set_current_user( $id );
	foreach ( [ '/', '/wp/v2/users/me', '/wp/v2/posts', '/wp/v2/settings', '/wp-abilities/v1/abilities', '/wp-abilities/v1/abilities/core/get-site-info/run', '/batch/v1' ] as $path ) {
		same( [ 403, 'j365td_only_diagnostics' ], [ rest( $path )->get_status(), rest( $path )->get_data()['code'] ], $path );
	}
	foreach ( [ 'read', 'edit_posts', 'manage_options', 'list_users' ] as $cap ) {
		ok( ! current_user_can( $cap ), $cap );
	}
	ok( ! current_user_can( 'edit_user', $id ) && ! current_user_can( 'create_app_password', $id ), 'cannot give itself new passwords' );
	wp_set_password( 'conhecida-1234', $id );
	$r = wp_authenticate( 'teste_j365td_reader', 'conhecida-1234' );
	ok( is_wp_error( $r ) && 'j365td_no_panel' === $r->get_error_code(), 'cannot sign in with a password' );
	wp_set_current_user( account( 'administrator' ) );
	ok( current_user_can( 'edit_user', get_current_user_id() ), 'other accounts are not affected' );
	same( 200, rest( '/wp/v2/users/me' )->get_status() );
} );

test( 'the access is created, tested, renewed and removed', function () {
	Access::revoke();
	same( null, Access::current() );
	$sent = [];
	add_filter( 'pre_http_request', $spy = static function ( $a, $args, $url ) use ( &$sent ) { $sent[] = [ $url, $args['headers']['Authorization'] ?? '', $args['sslverify'] ]; return $a; }, 1, 3 );
	$GLOBALS['answers'] = [ '/status/run' => [ 200, [ 'collector' => '1.0.0' ] ] ];
	$first = Access::create();
	ok( is_array( $first ), show( $first ) );
	same( true, $first['test']['ok'] );
	same( [ rest_url( 'wp-abilities/v1/abilities/jornada365-diagnostics/status/run' ), 'Basic ' . base64_encode( $first['login'] . ':' . str_replace( ' ', '', $first['password'] ) ), true ], $sent[0] );
	remove_filter( 'pre_http_request', $spy, 1 );
	$user = get_user_by( 'login', $first['login'] );
	same( [ [ 'j365td_reader' ], '' ], [ array_values( $user->roles ), $user->user_email ] );
	add_filter( 'application_password_is_api_request', '__return_true' );
	same( $user->ID, wp_authenticate_application_password( null, $first['login'], $first['password'] )->ID, 'WordPress accepts it' );
	ok( ! str_contains( serialize( wp_load_alloptions() ) . serialize( get_option( 'j365td_access' ) ), str_replace( ' ', '', $first['password'] ) ), 'the password is not kept' );

	$GLOBALS['answers'] = [ '/status/run' => [ 401, [ 'code' => 'j365td_no_credentials' ] ] ];
	$second = Access::create();
	same( $first['login'], $second['login'] );
	ok( is_wp_error( wp_authenticate_application_password( null, $first['login'], $first['password'] ) ), 'the former password stopped working' );
	ok( false === $second['test']['ok'] && str_contains( $second['test']['detail'], 'Authorization' ) );
	$GLOBALS['answers'] = [ '/status/run' => [ 403, '<html>', [ 'cf-mitigated' => 'challenge' ] ] ];
	ok( str_contains( Access::create()['test']['detail'], 'Cloudflare' ) );
	$GLOBALS['answers'] = [ '/status/run' => new WP_Error( 'x', 'cURL error 60' ) ];
	same( null, Access::create()['test']['ok'] );
	same( 1, count( WP_Application_Passwords::get_user_application_passwords( $user->ID ) ) );

	Access::revoke();
	same( [ null, false ], [ Access::current(), get_user_by( 'login', $first['login'] ) ] );
	add_filter( 'wp_is_application_passwords_available', '__return_false' );
	ok( is_wp_error( Access::create() ) );
} );
