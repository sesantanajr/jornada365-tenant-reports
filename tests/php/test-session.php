<?php
/** A session is checked again in Entra ID every 15 minutes: what each answer of Microsoft Graph does to it. */
require __DIR__ . '/lib.php';
use J365TP\{Access, Crypto, Rest_Api, Session, Settings, Tenant_Repository};

const GLOBAL_ADMIN  = '62e90394-69f5-4237-9190-012177145e10';
const GLOBAL_READER = 'f2ef992c-3afb-46b9-b7cf-a126ee74c451';

Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );
$api   = new Rest_Api();
$role  = static fn( string $id, string $name = 'Role' ): array => [ 'id' => $id, 'name' => $name ];
/** Ana signs in, and her browser sends the Microsoft token with each call. */
$enter = static function ( array $roles = [ GLOBAL_READER ] ) use ( $role ): void {
	Session::create( TENANT, OID, 'ana@contoso.example', 'Ana', array_map( $role, $roles ) );
	Session::reset_cache();
	$_SERVER['HTTP_X_J365_GRAPH'] = token();
	$GLOBALS['http']              = static function ( string $method, string $url ) { throw new RuntimeException( "unexpected HTTP call: $method $url" ); };
};
/** The same session, later: its last check of the roles was $ago seconds ago. */
$later = static function ( int $ago ): void {
	$key        = Crypto::subkey( 'session' );
	$data       = json_decode( (string) Crypto::open( $_COOKIE[ Session::COOKIE ], $key ), true );
	$data['rc'] = time() - $ago;
	$data['rn'] = $data['rc'] + Session::ROLE_RECHECK;
	$_COOKIE[ Session::COOKIE ] = Crypto::seal( json_encode( $data ), $key );
	Session::reset_cache();
};
$ask    = static fn() => $api->authorize( new WP_REST_Request( [], [ 'x-j365-nonce' => Session::csrf_token() ] ) );
/** Entra ID answering about the account and about its roles. */
$entra  = static function ( $account, $roles = [ 'value' => [] ] ): void {
	graph( [ '/transitiveMemberOf/' => $roles, '/v1.0/users/' => $account ] );
};
$holds  = static fn( string ...$ids ): array => [ 'value' => array_map( static fn( $id ) => [ 'roleTemplateId' => $id, 'displayName' => 'Role' ], $ids ) ];
$logged = static fn( string $action ): array => array_map( static fn( $r ) => json_decode( (string) $r['details'], true ) ?: [], $GLOBALS['wpdb']->get_results( "SELECT details FROM wp_j365_audit WHERE action = '$action' ORDER BY id" ) );
$last   = static fn( string $action ): array => array_slice( $logged( $action ), -1 )[0] ?? [];
$error  = static fn( int $status, string $code ): array => http( $status, [ 'error' => [ 'code' => $code, 'message' => 'refused' ] ] );

test( 'a call needs the session, its own token against forged requests and the token of Microsoft', function () use ( $api, $enter, $ask ) {
	same( 'j365_unauthenticated', $api->authorize( new WP_REST_Request() )->get_error_code() );
	$enter();
	same( 'j365_csrf', $api->authorize( new WP_REST_Request( [], [ 'x-j365-nonce' => 'guessed' ] ) )->get_error_code() );
	unset( $_SERVER['HTTP_X_J365_GRAPH'] );
	same( 'j365_token', $ask()->get_error_code() );
	$_SERVER['HTTP_X_J365_GRAPH'] = token( [ 'oid' => guid( 'somebody else' ) ] );
	same( [ 'j365_token', 'user' ], [ $ask()->get_error_code(), $ask()->get_error_data()['reason'] ] );
	$_SERVER['HTTP_X_J365_GRAPH'] = token();
	same( true, $ask(), 'and within the 15 minutes Entra ID is not asked again' );
} );

test( 'after 15 minutes the account and its roles are read again, and the session follows them', function () use ( $enter, $later, $ask, $entra, $holds ) {
	$enter();
	$later( Session::ROLE_RECHECK + 1 );
	$entra( [ 'accountEnabled' => true ], $holds( GLOBAL_ADMIN ) );
	same( true, $ask() );
	same( [ GLOBAL_ADMIN ], array_column( Session::current()['roles'], 'id' ), 'a role given meanwhile' );
	ok( Session::current()['recheck_at'] > time() + Session::ROLE_RECHECK - 5 );
	same( 2, count( $GLOBALS['calls'] ) );
} );

test( 'a role taken away, an account disabled or sessions revoked in Entra ID end the session', function () use ( $enter, $later, $ask, $entra, $holds, $logged ) {
	foreach ( [
		'role'     => [ [ 'accountEnabled' => true ], $holds(), 'session_revoked_role' ],
		'disabled' => [ [ 'accountEnabled' => false ], $holds( GLOBAL_READER ), 'session_revoked_role' ],
		'revoked'  => [ [ 'accountEnabled' => true, 'signInSessionsValidFromDateTime' => gmdate( 'Y-m-d\TH:i:s\Z', time() + 300 ) ], $holds( GLOBAL_READER ), 'session_revoked_entra' ],
	] as $case => [ $account, $roles, $event ] ) {
		$enter();
		$later( Session::ROLE_RECHECK + 1 );
		$entra( $account, $roles );
		$before = count( $logged( $event ) );
		same( [ 'j365_unauthenticated', 401 ], [ $ask()->get_error_code(), 401 ], $case );
		same( null, Session::current(), $case );
		same( $before + 1, count( $logged( $event ) ), $case );
	}
} );

test( 'a token Microsoft refuses gets no grace: nothing is answered until a good one comes', function () use ( $enter, $later, $ask, $entra, $holds, $error, $last ) {
	$enter();
	$later( Session::ROLE_RECHECK + 1 );
	graph( [ '/v1.0/users/' => $error( 401, 'InvalidAuthenticationToken' ) ] );
	$refused = $ask();
	same( [ 'j365_token', 401, 'refused' ], [ $refused->get_error_code(), $refused->get_error_data()['status'], $refused->get_error_data()['reason'] ] );
	same( 1, count( $GLOBALS['calls'] ), 'the call is not repeated with the same token' );
	ok( null !== Session::current() && Session::current()['recheck_at'] <= time(), 'the session waits, and the next call asks Entra ID again' );
	same( 'j365_token', $ask()->get_error_code(), 'as many times as it is tried' );
	// The browser renewed the token: the same session goes on.
	$entra( [ 'accountEnabled' => true ], $holds( GLOBAL_READER ) );
	same( true, $ask() );
	// However long the person was away: a token that ran out is renewed, and the work goes on.
	$enter();
	$later( Session::ROLE_GRACE + 1 );
	graph( [ '/v1.0/users/' => $error( 401, 'InvalidAuthenticationToken' ) ] );
	same( [ 'j365_token', 'refused' ], [ $ask()->get_error_code(), $ask()->get_error_data()['reason'] ] );
	$entra( [ 'accountEnabled' => true ], $holds( GLOBAL_READER ) );
	same( true, $ask() );
} );

test( 'Graph refusing to read the account or its roles ends the session at once', function () use ( $enter, $later, $ask, $entra, $error, $last ) {
	foreach ( [ 'the account' => [ $error( 403, 'Authorization_RequestDenied' ), [ 'value' => [] ] ], 'the roles' => [ [ 'accountEnabled' => true ], $error( 403, 'Authorization_RequestDenied' ) ] ] as $what => [ $account, $roles ] ) {
		$enter( [ GLOBAL_ADMIN ] );
		$later( Session::ROLE_RECHECK + 1 );
		$entra( $account, $roles );
		$out = $ask();
		same( [ 'j365_unauthenticated', 401 ], [ $out->get_error_code(), $out->get_error_data()['status'] ], $what );
		same( null, Session::current(), $what );
		same( [ 'forbidden', 'Authorization_RequestDenied' ], array_values( array_intersect_key( $last( 'session_recheck_failed' ), [ 'reason' => 1, 'ms' => 1 ] ) ), $what );
	}
} );

test( 'an outage is not a refusal: the session goes on for a while, nobody waits, and then nothing is answered until Entra ID confirms', function () use ( $enter, $later, $ask, $entra, $holds ) {
	foreach ( [ 'unavailable' => http( 503, 'Service Unavailable' ), 'throttled' => http( 429, '', [ 'retry-after' => '30' ] ), 'network' => new WP_Error( 'http_request_failed', 'cURL error 28: Operation timed out' ) ] as $case => $answer ) {
		$enter();
		$later( Session::ROLE_RECHECK + 1 );
		graph( [ '/v1.0/users/' => $answer ] );
		$started = microtime( true );
		same( true, $ask(), $case );
		ok( microtime( true ) - $started < 2, $case . ': the call is not repeated while a person waits' );
		same( 1, count( $GLOBALS['calls'] ), $case );
		ok( Session::current()['recheck_at'] > time() + 30, $case . ': the next check waits a minute' );
		ok( Session::current()['roles_at'] < time() - Session::ROLE_RECHECK, $case . ': and the grace keeps counting from the last good check' );
	}
	// Longer than the grace, as for whoever comes back from a meeting: no call is served, and one bad
	// moment of Microsoft does not throw away the session and the reports under way.
	foreach ( [ 'unavailable' => http( 503, 'Service Unavailable' ), 'throttled' => http( 429, '', [ 'retry-after' => '30' ] ), 'network' => new WP_Error( 'http_request_failed', 'cURL error 28: Operation timed out' ) ] as $case => $answer ) {
		$enter();
		$later( Session::ROLE_GRACE + 1 );
		graph( [ '/v1.0/users/' => $answer ] );
		for ( $i = 0; $i < 2; $i++ ) {
			$closed = $ask();
			same( [ 'j365_role_check', 503 ], [ $closed->get_error_code(), $closed->get_error_data()['status'] ], $case );
		}
		same( 2, count( $GLOBALS['calls'] ), $case . ': every call asks Entra ID again' );
		$entra( [ 'accountEnabled' => true ], $holds( GLOBAL_READER ) );
		same( true, $ask(), $case . ': confirmed, the same session goes on' );
		// And when Entra ID answers that the role is gone, it ends.
		$later( Session::ROLE_GRACE + 1 );
		$entra( [ 'accountEnabled' => true ], $holds() );
		same( 'j365_unauthenticated', $ask()->get_error_code(), $case );
		same( null, Session::current(), $case );
	}
} );

test( 'a change asks Entra ID every time, whatever the session says', function () use ( $api, $enter, $entra, $holds, $error ) {
	$change = static fn() => $api->authorize_change( new WP_REST_Request( [], [ 'x-j365-nonce' => Session::csrf_token() ] ) );
	$enter( [ GLOBAL_ADMIN ] );
	$entra( [ 'accountEnabled' => true ], $holds( GLOBAL_READER ) ); // Global Administrator was removed a minute ago
	same( true, $change() );
	same( [ GLOBAL_READER ], array_column( Session::current()['roles'], 'id' ), 'the session now says what Entra ID says' );
	$entra( [ 'accountEnabled' => true ], $holds() );
	same( 'j365_unauthenticated', $change()->get_error_code() );
	same( null, Session::current() );
	$enter( [ GLOBAL_ADMIN ] );
	graph( [ '/v1.0/users/' => http( 503, 'Service Unavailable' ) ] );
	same( [ 'j365_role_check', 503 ], [ $change()->get_error_code(), $change()->get_error_data()['status'] ], 'an outage changes nothing, and ends nothing' );
	graph( [ '/v1.0/users/' => $error( 401, 'InvalidAuthenticationToken' ) ] );
	same( 'j365_token', $change()->get_error_code() );
	ok( null !== Session::current() );
} );

test( 'someone with many roles keeps in the session the ones that decide the most', function () use ( $role ) {
	$other = array_map( static fn( $i ) => $role( guid( "another role $i" ), "Other $i" ), range( 1, 9 ) );
	$entry = array_values( array_diff( Settings::allowed_roles(), [ GLOBAL_ADMIN, GLOBAL_READER ] ) );
	$roles = array_merge( $other, [ $role( GLOBAL_READER, 'Global Reader' ), $role( '92ed04bf-c94a-4b82-9729-b799a7a4c178', 'Organizational Branding Administrator' ), $role( '158c047a-c907-4556-b7ef-446551a6b5f7', 'Cloud Application Administrator' ), $role( 'e8611ab8-c189-46e8-94e1-60213ab1f814', 'Privileged Role Administrator' ), $role( strtoupper( GLOBAL_ADMIN ), 'Global Administrator' ) ] );
	Session::create( TENANT, OID, 'ana@contoso.example', 'Ana', $roles );
	$kept = Session::current()['roles'];
	same( 8, count( $kept ) );
	same( [ 'Privileged Role Administrator', 'Global Administrator' ], array_column( array_slice( $kept, 0, 2 ), 'name' ), 'who manages the access comes first' );
	same( [ 'Organizational Branding Administrator', 'Cloud Application Administrator' ], array_column( array_slice( $kept, 2, 2 ), 'name' ), 'then what unlocks a function' );
	same( 'Global Reader', $kept[4]['name'], 'then what lets in' );
	$caps = Rest_Api::capabilities( $kept );
	same( [ true, true, true, true ], [ $caps['manageAccess'], $caps['manageBrand'], $caps['updateTenantApp'], $caps['manageApps'] ] );
	ok( $entry, 'the portal accepts other roles too' );
} );

test( 'an additional access that ends with the portal open says that it ended, and who renews it', function () use ( $api, $enter, $later, $ask, $entra, $holds, $logged ) {
	$kept   = Tenant_Repository::get( TENANT )['settings'];
	$change = static fn() => $api->authorize_change( new WP_REST_Request( [], [ 'x-j365-nonce' => Session::csrf_token() ] ) );
	try {
		foreach ( [ 'reading' => $ask, 'changing something' => $change ] as $case => $call ) {
			$list = Access::change( Tenant_Repository::get( TENANT ), [ 'add' => [ [ 'oid' => OID, 'upn' => 'ana@contoso.example', 'guest' => false ] ], 'profile' => [ 'areas' => [ 'devices' ], 'until' => gmdate( 'Y-m-d' ) ] ] );
			foreach ( array_keys( $list['extra_access'] ) as $uid ) {
				$list['extra_access'][ $uid ]['until'] = gmdate( 'Y-m-d', time() - DAY_IN_SECONDS ); // the day passed
			}
			Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $list['extra_users'], 'extra_access' => $list['extra_access'] ] );
			$enter( [] );
			if ( 'reading' === $case ) {
				$later( Session::ROLE_RECHECK + 1 );
			}
			$entra( [ 'accountEnabled' => true ], $holds() );
			$out = $call();
			same(
				[ 'j365_unauthenticated', 401, 'O acesso adicional da sua conta a este portal terminou. Peça a um Global Administrator ou Privileged Role Administrator para renová-lo.' ],
				[ $out->get_error_code(), $out->get_error_data()['status'], $out->get_error_message() ],
				$case
			);
			same( null, Session::current(), $case );
		}
	} finally {
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $kept['extra_users'] ?? [], 'extra_access' => $kept['extra_access'] ?? [] ] );
	}
} );
