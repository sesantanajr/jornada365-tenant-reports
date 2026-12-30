<?php
/** Signing in from several tabs, the roles that enter, and what the public addresses of the portal accept. */
require __DIR__ . '/lib.php';
use J365TP\{Access, Audit, Bootstrap, Brand, Crypto, I18n, Installer, Onboarding, Plugin, Privacy, Rate_Limiter, Request, Router, Session, Settings, Shortcode, Spa_Auth, Tenant_Repository, Updater};

const GLOBAL_ADMIN  = '62e90394-69f5-4237-9190-012177145e10';
const GLOBAL_READER = 'f2ef992c-3afb-46b9-b7cf-a126ee74c451';
const BIA           = '55555555-5555-4555-8555-555555555555';
/** The roles that sign in by default since 3.0.1, as Microsoft Learn lists them ("Microsoft Entra built-in roles"). */
const NEW_ROLES     = [
	'e8611ab8-c189-46e8-94e1-60213ab1f814' => 'Privileged Role Administrator',
	'158c047a-c907-4556-b7ef-446551a6b5f7' => 'Cloud Application Administrator',
];
/** Has a function in the portal (the logo) and reads nothing of the tenant by its role: whoever hosts the portal lets it in. */
const BRANDING      = '92ed04bf-c94a-4b82-9729-b799a7a4c178';

/* WordPress functions that only these tests reach. */
function is_singular( $type = '' ) { return ! empty( $GLOBALS['page'] ); }
function get_queried_object_id() { return (int) ( $GLOBALS['page'] ?? 0 ); }
function get_post_field( $field, $id = 0 ) { return $GLOBALS['pages'][ $id ] ?? ''; }
function has_shortcode( $content, $tag ) { return str_contains( (string) $content, '[' . $tag ); }
function flush_rewrite_rules( $hard = true ) { $GLOBALS['flushed'] = ( $GLOBALS['flushed'] ?? 0 ) + 1; }
function download_url( $url, $timeout = 300 ) {
	$file = tempnam( sys_get_temp_dir(), 'j365' );
	file_put_contents( $file, $GLOBALS['download'] );
	return $file;
}

Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );

/** Each test is a visitor with an address of its own, so the limits of one do not count for the next. */
function visitor( int $n ): void {
	$_SERVER['REMOTE_ADDR'] = '203.0.113.' . $n;
}
/** The key Microsoft signs with, for these tests: the plugin reads the public half at the address of the keys. */
function signing_key(): array {
	static $key = null;
	if ( null === $key ) {
		$config = tempnam( sys_get_temp_dir(), 'j365' );
		file_put_contents( $config, "[req]\ndistinguished_name = dn\n[dn]\n" );
		$private = openssl_pkey_new( [ 'private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA, 'config' => $config ] );
		unlink( $config );
		if ( false === $private ) {
			throw new RuntimeException( 'no RSA key: ' . openssl_error_string() );
		}
		$rsa = openssl_pkey_get_details( $private )['rsa'];
		$key = [ 'private' => $private, 'jwk' => [ 'kty' => 'RSA', 'use' => 'sig', 'kid' => 'key-1', 'n' => b64url( $rsa['n'] ), 'e' => b64url( $rsa['e'] ), 'issuer' => 'https://login.microsoftonline.com/{tenantid}/v2.0' ] ];
	}
	return $key;
}
function b64url( string $bytes ): string { return rtrim( strtr( base64_encode( $bytes ), '+/', '-_' ), '=' ); }
/** An ID token as Microsoft issues it for the tenant's app, for the attempt that has this nonce. */
function id_token( string $nonce, array $claims = [], string $kid = 'key-1' ): string {
	$head = b64url( (string) json_encode( [ 'typ' => 'JWT', 'alg' => 'RS256', 'kid' => $kid ] ) );
	$body = b64url( (string) json_encode( $claims + [ 'iss' => 'https://login.microsoftonline.com/' . TENANT . '/v2.0', 'aud' => APP_ID, 'tid' => TENANT, 'oid' => OID, 'nonce' => $nonce, 'iat' => time(), 'nbf' => time() - 5, 'exp' => time() + 3600, 'preferred_username' => 'ana@contoso.example', 'name' => 'Ana' ] ) );
	openssl_sign( $head . '.' . $body, $signature, signing_key()['private'], OPENSSL_ALGO_SHA256 );
	return $head . '.' . $body . '.' . b64url( $signature );
}
/** Microsoft: its keys, and Entra ID answering about the account and the roles it holds. */
function entra( array $roles = [ GLOBAL_READER ], array $first = [] ): void {
	graph( $first + [
		'/discovery/v2.0/keys' => [ 'keys' => [ signing_key()['jwk'] ] ],
		'/transitiveMemberOf/' => [ 'value' => array_map( static fn( $id ) => [ 'roleTemplateId' => $id, 'displayName' => Settings::DEFAULT_ROLE_TEMPLATES[ $id ] ?? 'Role' ], $roles ) ],
		'/v1.0/users/'         => [ 'accountEnabled' => true ],
	] );
}
/** The cookies of the sign-ins this browser has under way. */
function attempts(): array {
	return array_values( array_filter( array_keys( $_COOKIE ), static fn( $name ) => str_starts_with( (string) $name, Spa_Auth::BIND_COOKIE . '_' ) ) );
}
/** A tab asks the portal for a sign-in attempt. */
function begin(): string {
	return (string) Spa_Auth::rest_begin()->get_data()['nonce'];
}
/**
 * The tab comes back from Microsoft and finishes its attempt. $signed is the nonce inside the ID token
 * when it is not the one of the attempt.
 */
function finish( string $nonce, array $claims = [], ?string $signed = null, string $kid = 'key-1' ): array {
	$_SERVER['HTTP_X_J365_GRAPH'] = token( array_intersect_key( $claims, [ 'oid' => 1 ] ) );
	Session::reset_cache(); // another request
	return (array) Spa_Auth::rest_session( new WP_REST_Request( [ 'id_token' => id_token( $signed ?? $nonce, $claims, $kid ), 'client_id' => APP_ID, 'nonce' => $nonce ] ) )->get_data();
}
/** The same session, $seconds later. */
function later( int $seconds ): void {
	$key  = Crypto::subkey( 'session' );
	$data = json_decode( (string) Crypto::open( $_COOKIE[ Session::COOKIE ], $key ), true );
	foreach ( [ 'iat', 'seen', 'rc', 'rn' ] as $moment ) {
		$data[ $moment ] -= $seconds;
	}
	$_COOKIE[ Session::COOKIE ] = Crypto::seal( (string) json_encode( $data ), $key );
	Session::reset_cache();
}
/** PHP code in a process of its own, with the arguments it reads in $argv. Returns what it wrote. */
function in_a_process( string $code, string ...$args ): string {
	$file = tempnam( sys_get_temp_dir(), 'j365' );
	file_put_contents( $file, '<?php ' . $code );
	$ini = php_ini_loaded_file();
	exec( escapeshellarg( PHP_BINARY ) . ( $ini ? ' -c ' . escapeshellarg( $ini ) : '' ) . ' ' . implode( ' ', array_map( 'escapeshellarg', array_merge( [ $file ], $args ) ) ) . ' 2>&1', $out );
	unlink( $file );
	return implode( "\n", $out );
}
/** A piece of the plugin that ends the request (it calls exit), in a request of its own. Returns the page. */
function in_a_request( string $code ): string {
	return in_a_process( 'require ' . var_export( __DIR__ . '/lib.php', true ) . '; $GLOBALS["results"] = null; ' . $code );
}
function forget_limits(): void {
	foreach ( array_keys( $GLOBALS['options'] ) as $name ) {
		if ( str_starts_with( (string) $name, '_transient_j365tp_rl_' ) ) {
			unset( $GLOBALS['options'][ $name ] );
		}
	}
}

/* ------------------------------------------------------------ signing in from several tabs */

test( 'two tabs that sign in at the same time each finish their own attempt', function () {
	visitor( 1 );
	entra();
	$first  = begin();
	$second = begin();
	ok( $first !== $second && Spa_Auth::bind_name( $first ) !== Spa_Auth::bind_name( $second ) );
	same( 2, count( attempts() ), 'a cookie for each attempt' );
	same( true, finish( $second )['ok'] ?? null, 'the second tab' );
	same( true, finish( $first )['ok'] ?? null, 'and the first one, whose attempt nobody wrote over' );
	same( [], attempts(), 'an attempt leaves with its use' );
} );

test( 'an attempt is finished once, by the browser that started it and within its time', function () {
	visitor( 2 );
	entra();
	$nonce = begin();
	$name  = Spa_Auth::bind_name( $nonce );
	$value = $_COOKIE[ $name ];
	same( true, finish( $nonce )['ok'] ?? null );
	$_COOKIE[ $name ] = $value; // the same cookie, sent again
	same( 'state_expired', finish( $nonce )['problem'] ?? null, 'a second use' );

	$nonce = begin();
	unset( $_COOKIE[ Spa_Auth::bind_name( $nonce ) ] );
	same( 'state_expired', finish( $nonce )['problem'] ?? null, 'a browser that does not hold the cookie' );

	// The value carries the moment it was made, and the nonce is made from the value.
	$old = ( time() - 901 ) . '.' . Crypto::random_token( 24 );
	$_COOKIE[ Spa_Auth::bind_name( Spa_Auth::nonce_for( $old ) ) ] = $old;
	same( 'state_expired', finish( Spa_Auth::nonce_for( $old ) )['problem'] ?? null, 'older than fifteen minutes' );
	same( 'state_expired', finish( 'no nonce at all' )['problem'] ?? null );
	same( '', Spa_Auth::bind_name( 'x' ), 'what is not a nonce names no cookie' );

	$mine   = begin();
	$theirs = begin();
	same( 'generic', finish( $mine, [], $theirs )['problem'] ?? null, 'an ID token issued for another attempt' );
	Session::destroy();
} );

test( 'signing in again keeps the session that the tabs already open are using', function () {
	visitor( 3 );
	entra( [ GLOBAL_READER ] );
	same( true, finish( begin() )['ok'] ?? null );
	$before = Session::current();
	$token  = Session::csrf_token();
	later( 600 );
	same( $before['sid'], Session::current()['sid'] );

	entra( [ GLOBAL_READER, GLOBAL_ADMIN ] );
	same( true, finish( begin(), [ 'name' => 'Ana Lima' ] )['ok'] ?? null, 'the second tab' );
	Session::reset_cache();
	$after = Session::current();
	same( [ $before['sid'], $before['data_key'], $before['owner'] ], [ $after['sid'], $after['data_key'], $after['owner'] ], 'the same session, key and jobs' );
	same( $token, Session::csrf_token(), 'so the first tab goes on with the token it holds' );
	ok( $after['issued_at'] > time() - 5 && $after['roles_at'] > time() - 5, 'it carries the moment of this sign-in' );
	$roles = array_column( $after['roles'], 'id' );
	sort( $roles );
	same( [ GLOBAL_ADMIN, GLOBAL_READER ], $roles, 'and the roles it proved' );
	same( 'Ana Lima', $after['display_name'] );
} );

test( 'another person, or another tenant, gets a session of their own and the previous one ends', function () {
	visitor( 4 );
	entra();
	same( true, finish( begin() )['ok'] ?? null );
	$cookie = $_COOKIE[ Session::COOKIE ];
	$ana    = Session::current();
	$token  = Session::csrf_token();
	$person = Session::person_key();

	same( true, finish( begin(), [ 'oid' => BIA, 'preferred_username' => 'bia@contoso.example', 'name' => 'Bia' ] )['ok'] ?? null );
	Session::reset_cache();
	$bia = Session::current();
	same( BIA, $bia['user_oid'] );
	ok( $ana['sid'] !== $bia['sid'] && $ana['data_key'] !== $bia['data_key'] && $token !== Session::csrf_token(), 'nothing of the first session is hers' );
	ok( $person !== Session::person_key() && 32 === strlen( $person ) && ! str_contains( $person, substr( OID, 0, 8 ) ), 'the page tells the two people apart without learning who they are' );

	$_COOKIE[ Session::COOKIE ] = $cookie;
	Session::reset_cache();
	same( null, Session::current(), 'a copy of the first cookie opens nothing' );

	Session::create( TENANT, OID, 'ana@contoso.example', 'Ana', [] );
	$sid = Session::current()['sid'];
	Session::open( guid( 'another tenant' ), OID, 'ana@contoso.example', 'Ana', [] );
	ok( $sid !== Session::current()['sid'], 'the same account in another tenant' );
	Session::destroy();
} );

test( 'a page already open learns the token of the session, and only on the address of the portal', function () {
	visitor( 5 );
	$state = static function ( array $headers = [] ) {
		Session::reset_cache();
		return Spa_Auth::rest_state( new WP_REST_Request( [], $headers ) );
	};
	same( [ 'ok' => false, 'code' => 'signed_out' ], $state()->get_data(), 'nobody signed in' );
	Session::create( TENANT, OID, 'ana@contoso.example', 'Ana', [] );
	$data = $state( [ 'origin' => 'https://portal.example' ] )->get_data();
	same( [ true, Session::csrf_token(), Session::person_key() ], [ $data['ok'], $data['nonce'], $data['person'] ] );
	ok( str_ends_with( $data['logoutUrl'], 'k=' . Session::logout_key() ) );
	foreach ( [ 'https://other.example', 'https://portal.example.other.example', 'http://portal.example', 'null' ] as $origin ) {
		$answer = $state( [ 'origin' => $origin ] );
		same( [ 403, [ 'ok' => false, 'code' => 'origin' ] ], [ $answer->get_status(), $answer->get_data() ], $origin );
	}
	ok( Request::same_origin( 'HTTPS://Portal.Example:443' ) && Request::same_origin( '' ) && ! Request::same_origin( 'https://portal.example:8443' ) );
	Session::destroy();
} );

test( 'a browser carries a handful of unfinished attempts, never a pile', function () {
	visitor( 6 );
	$last = '';
	for ( $i = 0; $i < 12; $i++ ) {
		$last = begin();
	}
	same( 6, count( attempts() ) );
	ok( isset( $_COOKIE[ Spa_Auth::bind_name( $last ) ] ), 'the newest one stays' );
	$_COOKIE['j365tp_spa_0123456789abcdef'] = 'not a value of the portal';
	begin();
	ok( ! isset( $_COOKIE['j365tp_spa_0123456789abcdef'] ), 'and what the portal did not write leaves' );
	foreach ( attempts() as $name ) {
		unset( $_COOKIE[ $name ] );
	}
} );

/* ------------------------------------------------------------ signing out */

test( 'the address that signs out carries the key of its session; without it the person is asked', function () {
	Session::create( TENANT, OID, 'ana@contoso.example', 'Ana', [] );
	$key = Session::logout_key();
	ok( strlen( $key ) >= 32 && str_ends_with( Router::logout_url(), '/j365/auth/logout/?k=' . $key ) );
	same( [ true, false, false, false ], [ Router::may_sign_out( $key ), Router::may_sign_out( '' ), Router::may_sign_out( [ $key ] ), Router::may_sign_out( strrev( $key ) ) ] );
	$page = Router::sign_out_html();
	ok( str_contains( $page, 'Sair do portal?' ) && str_contains( $page, 'k=' . $key ) && str_contains( $page, 'https://portal.example' ), 'the page that asks has the link that signs out' );
	Session::create( TENANT, BIA, 'bia@contoso.example', 'Bia', [] );
	ok( ! Router::may_sign_out( $key ), 'the key of another session ends nothing' );
	Session::destroy();
	same( 'https://portal.example/j365/auth/logout/', Router::logout_url(), 'nobody signed in: nothing to protect' );

	// The whole request: an address that somebody else wrote shows the question and ends nothing.
	$request = static fn( string $key ): string => in_a_request(
		'function get_query_var( $k, $d = "" ) { return "auth/logout"; }'
		. 'function wp_safe_redirect( $to ) { echo "REDIRECT ", $to; }'
		. 'J365TP\Tenant_Repository::register_app( TENANT, APP_ID, "object", "owner@contoso.example", "auto" );'
		. 'J365TP\Session::create( TENANT, OID, "ana@contoso.example", "Ana", [] ); J365TP\Session::reset_cache();'
		. '$_GET["k"] = ' . $key . ';'
		. 'register_shutdown_function( static function () { J365TP\Session::reset_cache(); echo J365TP\Session::current() ? " SESSION-KEPT" : " SESSION-ENDED"; } );'
		. '( new J365TP\Router() )->dispatch();'
	);
	foreach ( [ '"guessed"', '""', '[ "a" ]' ] as $key ) {
		$asked = $request( $key );
		ok( str_contains( $asked, 'Sair do portal?' ) && ! str_contains( $asked, 'REDIRECT' ) && str_ends_with( $asked, 'SESSION-KEPT' ), $key . ': ' . substr( $asked, -300 ) );
	}
	$left = $request( 'J365TP\Session::logout_key()' );
	ok( str_contains( $left, 'REDIRECT https://login.microsoftonline.com/' ) && str_ends_with( $left, 'SESSION-ENDED' ), 'the link of the portal signs out: ' . substr( $left, -300 ) );
} );

test( 'after "Sair" Microsoft gets an address of the application to come back to, and that address leads home', function () {
	$request = static fn( string $route, string $first = '' ): string => in_a_request(
		'function get_query_var( $k, $d = "" ) { return "' . $route . '"; }'
		. 'function wp_safe_redirect( $to ) { echo "REDIRECT ", $to; }'
		. $first
		. '( new J365TP\Router() )->dispatch();'
	);
	$back    = static function ( string $page ): string {
		ok( 1 === preg_match( '#^REDIRECT https://login\.microsoftonline\.com/common/oauth2/v2\.0/logout\?post_logout_redirect_uri=(\S+)$#', trim( $page ), $m ), substr( $page, -300 ) );
		return rawurldecode( $m[1] );
	};
	$one_app = 'add_filter( "j365tp_per_tenant", static fn() => false );';
	// Microsoft returns only to an address registered in the application: each model has its own.
	same( 'https://portal.example/j365/auth/spa/', $back( $request( 'auth/logout' ) ) );
	same( 'https://portal.example/j365/auth/callback/', $back( $request( 'auth/logout', $one_app ) ) );
	same( [ 'https://portal.example/j365/auth/spa/', 'https://portal.example/j365/auth/callback/' ], [ Spa_Auth::redirect_uri(), Request::login_redirect_uri() ] );
	$read = static fn( string $file ): string => (string) file_get_contents( J365TP_DIR . 'includes/' . $file );
	ok( 1 === preg_match( "/'spa'\s*=>\s*\[\s*'redirectUris'\s*=>\s*\[\s*Spa_Auth::redirect_uri\(\)\s*\]/", $read( 'class-onboarding.php' ) ), 'the application of a tenant is registered with that address' );
	ok( 1 === preg_match( "/'redirectUris'\s*=>\s*\[\s*Request::login_redirect_uri\(\)/", $read( 'class-bootstrap.php' ) ), 'and so is the one application of the other model' );

	// Arriving there with nothing to finish leads home (in the per-tenant model the page of the sign-in does it: aut.test.js).
	same( 'REDIRECT ' . Request::portal_url(), trim( $request( 'auth/callback', $one_app ) ) );
	same( 'REDIRECT ' . Request::portal_url(), trim( $request( 'auth/callback' ) ) );
	// An answer of Microsoft is still an answer: it is never taken for an arrival with nothing.
	foreach ( [ '$_GET["code"] = "abc";', '$_GET["state"] = "s";', '$_GET["error"] = "access_denied";' ] as $answer ) {
		$page = $request( 'auth/callback', $one_app . $answer );
		ok( ! str_contains( $page, 'REDIRECT' ) && str_contains( $page, '<title>' ), $answer . ' ' . substr( $page, 0, 200 ) );
	}
} );

/* ------------------------------------------------------------ the roles that enter */

test( 'the roles the portal already gave a function to can sign in', function () {
	foreach ( NEW_ROLES as $id => $name ) {
		same( $name, Settings::DEFAULT_ROLE_TEMPLATES[ $id ] ?? null );
		ok( in_array( $id, Settings::allowed_roles(), true ), $name );
	}
	same( array_keys( NEW_ROLES ), Installer::ROLES_SINCE_3_0_1 );
	same( 14, count( Settings::DEFAULT_ROLE_TEMPLATES ) );
	// Someone who holds only one of them enters, with the function the portal had for that role.
	visitor( 7 );
	foreach ( [ 'e8611ab8-c189-46e8-94e1-60213ab1f814' => 'manageAccess', '158c047a-c907-4556-b7ef-446551a6b5f7' => 'updateTenantApp' ] as $id => $function ) {
		entra( [ $id ] );
		same( true, finish( begin() )['ok'] ?? null, NEW_ROLES[ $id ] );
		same( true, J365TP\Rest_Api::capabilities( Session::current()['roles'] )[ $function ], $function );
	}
	Session::destroy();
} );

test( 'who only looks after the visual identity enters when the host of the portal says so', function () {
	// With application permissions whoever enters reads every report: a role that reads nothing of the
	// tenant is not let in by default, and keeps its function (the logo) once it is.
	ok( ! isset( Settings::DEFAULT_ROLE_TEMPLATES[ BRANDING ] ) && ! in_array( BRANDING, Installer::ROLES_SINCE_3_0_1, true ) );
	ok( in_array( BRANDING, J365TP\Rest_Api::MANAGE_BRAND_ROLES, true ) );
	visitor( 8 );
	entra( [ BRANDING ] );
	same( false, finish( begin() )['ok'] ?? null, 'not by default' );
	$saved = get_option( Settings::OPTION, [] );
	try {
		update_option( Settings::OPTION, [ 'allowed_roles' => array_merge( array_keys( Settings::DEFAULT_ROLE_TEMPLATES ), [ BRANDING ] ) ] + ( is_array( $saved ) ? $saved : [] ) );
		visitor( 9 );
		entra( [ BRANDING ] );
		same( true, finish( begin() )['ok'] ?? null, 'let in by the host' );
		same( true, J365TP\Rest_Api::capabilities( Session::current()['roles'] )['manageBrand'] );
	} finally {
		update_option( Settings::OPTION, $saved );
		Session::destroy();
	}
} );

test( 'upgrade: a site that kept the default list of roles gets the new ones, and a list of its own stays', function () {
	$old     = array_values( array_diff( array_keys( Settings::DEFAULT_ROLE_TEMPLATES ), array_keys( NEW_ROLES ) ) );
	$upgrade = static function ( $roles ): array {
		$saved = (array) get_option( Settings::OPTION, [] );
		unset( $saved['allowed_roles'] );
		update_option( Settings::OPTION, null === $roles ? $saved : [ 'allowed_roles' => $roles ] + $saved );
		update_option( 'j365tp_settings_rev', 13 );
		update_option( 'j365tp_db_version', J365TP_DB_VERSION );
		Installer::maybe_upgrade();
		same( Settings::REVISION, (int) get_option( 'j365tp_settings_rev' ) );
		return (array) get_option( Settings::OPTION );
	};
	same( 12, count( $old ) );
	ok( Settings::REVISION >= 14 );

	$shuffled = array_map( 'strtoupper', array_reverse( $old ) );
	same( array_keys( Settings::DEFAULT_ROLE_TEMPLATES ), $upgrade( $shuffled )['allowed_roles'], 'the default list, in whatever order it was saved' );

	$fewer = [ GLOBAL_ADMIN, GLOBAL_READER ];
	same( $fewer, $upgrade( $fewer )['allowed_roles'], 'a shorter list is a choice' );
	$more = array_merge( $old, [ guid( 'a role of the customer' ) ] );
	same( $more, $upgrade( $more )['allowed_roles'], 'and so is a longer one' );
	same( [], $upgrade( [] )['allowed_roles'], 'even an empty one' );
	ok( ! array_key_exists( 'allowed_roles', $upgrade( null ) ), 'a site that saved no list follows the defaults' );
	foreach ( array_keys( NEW_ROLES ) as $id ) {
		ok( in_array( $id, Settings::allowed_roles(), true ) );
	}
	same( false, Installer::adopt_new_default_roles(), 'nothing to do twice' );
} );

test( 'upgrade: the access given before profiles is written down before the update is taken as done', function () {
	$db    = $GLOBALS['wpdb'];
	$other = '99999999-9999-4999-8999-999999999999';
	$start = static function () use ( $other ): void {
		foreach ( [ TENANT => [ 'maria@contoso.example', 'joao@contoso.example' ], $other => [ 'ana@fabrikam.example' ] ] as $tenant => $people ) {
			Tenant_Repository::upsert( $tenant, [ 'settings' => [ 'client_id' => APP_ID, 'app_mode' => 'auto', 'extra_users' => Privacy::uids( $people ) ] ] );
		}
		update_option( 'j365tp_settings_rev', 12 );
		update_option( 'j365tp_db_version', J365TP_DB_VERSION );
	};
	$enters = static fn( string $tenant, string $upn ): bool => ! empty( Access::entry( Tenant_Repository::get( $tenant ), $upn, guid( $upn ) )['legacy'] );
	$all    = static fn(): array => [ $enters( TENANT, 'maria@contoso.example' ), $enters( TENANT, 'joao@contoso.example' ), $enters( $other, 'ana@fabrikam.example' ) ];
	$rev    = static fn(): int => (int) get_option( 'j365tp_settings_rev' );
	try {
		$start();
		Installer::maybe_upgrade();
		same( [ Settings::REVISION, [ true, true, true ] ], [ $rev(), $all() ] );
		$written = Tenant_Repository::get( TENANT )['settings'];
		update_option( 'j365tp_settings_rev', 12 ); // interrupted before the revision was recorded
		Installer::maybe_upgrade();
		same( $written, Tenant_Repository::get( TENANT )['settings'], 'a second time changes nothing' );

		// The database refuses one write (a deadlock, a connection lost): it is asked again at once.
		$refuse = static function ( int $times ) use ( $db ): void {
			$db->before = static function ( string $sql ) use ( $db, &$times ): void {
				$db->max_packet = str_contains( $sql, 'UPDATE wp_j365_tenants' ) && str_contains( $sql, 'extra_access' ) && $times-- > 0 ? 1 : null;
			};
		};
		$start();
		$refuse( 1 );
		Installer::maybe_upgrade();
		same( [ Settings::REVISION, [ true, true, true ] ], [ $rev(), $all() ] );
		// It refuses for longer: the update is not recorded, and the next visit does it.
		$start();
		$refuse( 100 );
		Installer::maybe_upgrade();
		$db->before = $db->max_packet = null;
		same( 12, $rev(), 'nothing is recorded as done' );
		Installer::maybe_upgrade();
		same( [ Settings::REVISION, [ true, true, true ] ], [ $rev(), $all() ] );

		// Two visitors update at once, and one of the people signs in between them.
		$start();
		$db->before = static function ( string $sql ) use ( $db ): void {
			if ( str_contains( $sql, 'UPDATE wp_j365_tenants' ) && str_contains( $sql, 'extra_access' ) ) {
				$db->before = null;
				Installer::maybe_upgrade();
				Access::bind( TENANT, 'maria@contoso.example', guid( 'maria@contoso.example' ) );
			}
		};
		Installer::maybe_upgrade();
		same( [ true, true, true ], $all() );
	} finally {
		$db->before = $db->max_packet = null;
		Tenant_Repository::delete( $other );
		Tenant_Repository::upsert( TENANT, [ 'settings' => [ 'client_id' => APP_ID, 'app_object_id' => 'object', 'app_mode' => 'auto' ] ] );
	}
} );

test( 'a tenant recorded before it had settings connects as any other', function () {
	visitor( 13 );
	$db    = $GLOBALS['wpdb'];
	$other = '99999999-9999-4999-8999-999999999999';
	try {
		$db->insert( 'wp_j365_tenants', [ 'tenant_id' => $other, 'status' => 'detected', 'created_at' => gmdate( 'Y-m-d H:i:s' ), 'updated_at' => gmdate( 'Y-m-d H:i:s' ) ] );
		same( null, $db->get_var( "SELECT settings FROM wp_j365_tenants WHERE tenant_id = '$other'" ) );
		same( true, Tenant_Repository::register_app( $other, APP_ID, 'object', 'owner@fabrikam.example', 'auto' ) );
		same( [ strtolower( APP_ID ), 'active' ], [ Tenant_Repository::client_id( Tenant_Repository::get( $other ) ), Tenant_Repository::get( $other )['status'] ] );
	} finally {
		Tenant_Repository::delete( $other );
	}
} );

test( 'a connection the database did not keep is not told as made, in the assistant or at the sign-in', function () {
	visitor( 14 );
	$db     = $GLOBALS['wpdb'];
	$kept   = Tenant_Repository::get( TENANT )['settings'];
	$refuse = static function () use ( $db ): void {
		$db->before = static function ( string $sql ) use ( $db ): void {
			$db->max_packet = str_contains( $sql, 'UPDATE wp_j365_tenants' ) && str_contains( $sql, 'client_id' ) ? 1 : null;
		};
	};
	$works  = static function () use ( $db ): void { $db->before = $db->max_packet = null; };
	try {
		Tenant_Repository::upsert( TENANT, [ 'settings' => [ 'client_id' => '' ] ] );
		$step  = new ReflectionMethod( Onboarding::class, 'step_register' );
		$state = [ 'tid' => TENANT, 'app' => [ 'appId' => APP_ID, 'id' => 'object' ], 'upn' => 'admin@contoso.example' ];
		$refuse();
		try {
			$step->invokeArgs( null, [ &$state ] );
			ok( false, 'the step must stop' );
		} catch ( RuntimeException $e ) {
			same( 'Não foi possível gravar a conexão deste tenant no portal. Tente este passo novamente.', $e->getMessage() );
		}
		$works();
		entra( [ GLOBAL_ADMIN ], [ '/v1.0/applications(appId' => [ 'id' => 'object', 'appId' => APP_ID, 'signInAudience' => 'AzureADMyOrg' ] ] );
		$sign = static fn(): array => finish( begin(), [ 'wids' => [ GLOBAL_ADMIN ] ] );
		$refuse();
		$told = $sign();
		$works();
		same( [ false, 'not_recorded' ], [ $told['ok'], $told['problem'] ], 'the person is not sent into a portal that refuses every call' );
		same( true, $sign()['ok'], 'and the next try connects' );
		same( strtolower( APP_ID ), Tenant_Repository::client_id( Tenant_Repository::get( TENANT ) ) );
	} finally {
		$works();
		Session::destroy();
		Tenant_Repository::update_settings( TENANT, $kept );
	}
} );

/* ------------------------------------------------------------ public addresses */

test( 'an address pasted to connect a tenant is tried a few times, then the connection starts again', function () {
	visitor( 8 );
	$asked           = 0;
	$GLOBALS['http'] = static function () use ( &$asked ) {
		$asked++;
		return http( 400, [ 'error' => 'invalid_grant', 'error_description' => 'AADSTS70008: The provided authorization code has expired.' ] );
	};
	$start = Onboarding::rest_start( new WP_REST_Request( [ 'method' => 'browser' ] ) )->get_data();
	parse_str( (string) parse_url( (string) $start['authorizeUrl'], PHP_URL_QUERY ), $sent );
	$paste = static fn( string $url ) => Onboarding::rest_code( new WP_REST_Request( [ 'url' => $url ] ) );
	$right = 'http://localhost/?code=abc&state=' . $sent['state'];
	foreach ( [ 'http://localhost/?code=abc&state=guessed', $right, 'http://localhost/?code[]=a&state[]=b', $right ] as $url ) {
		same( 400, $paste( $url )->get_status() );
	}
	same( 2, $asked, 'Microsoft is asked only about an address of this connection' );
	$fifth = $paste( $right );
	same( [ 409, 'none' ], [ $fifth->get_status(), $fifth->get_data()['code'] ], 'the fifth failure ends the connection' );
	same( [], Onboarding::state() );
	same( 'none', $paste( $right )->get_data()['code'] );
	same( 3, $asked, 'and nothing is left to try against' );

	$codes = [];
	for ( $i = 0; $i < 20; $i++ ) {
		$codes[] = $paste( $right )->get_status();
	}
	same( [ 409 => 14, 429 => 6 ], array_count_values( $codes ), 'twenty in fifteen minutes for one visitor' );
} );

test( 'the steps of a connection have a limit, and a fault of the portal is not told to the visitor', function () {
	visitor( 9 );
	$state = [ 'method' => 'device', 'token' => 'admin-token', 'token_exp' => time() + 3600, 'tid' => TENANT, 'oid' => OID, 'upn' => 'admin@contoso.example', 'step' => 0, 'created' => time(), 'update' => false ];
	( new ReflectionMethod( Onboarding::class, 'save' ) )->invoke( null, $state );
	$GLOBALS['http'] = static function () {
		throw new TypeError( 'strlen(): Argument #1 must be of type string, array given in C:\inetpub\wwwroot\wp-content\plugins\other\file.php' );
	};
	$answer = Onboarding::rest_step();
	same( [ 502, 'Não foi possível concluir este passo. Tente novamente.' ], [ $answer->get_status(), $answer->get_data()['message'] ] );
	$kept = (string) $GLOBALS['wpdb']->get_var( "SELECT details FROM wp_j365_audit WHERE action = 'onboard_error' ORDER BY id DESC LIMIT 1" );
	ok( str_contains( $kept, 'TypeError test-aut.php:' ) && ! str_contains( $kept, 'inetpub' ) && ! str_contains( $kept, 'strlen' ), 'the audit keeps where it happened: ' . $kept );

	// What a step explains itself still reaches the person.
	$GLOBALS['http'] = static fn() => new WP_Error( 'http_request_failed', 'timeout' );
	same( 'Falha de rede ao falar com o Microsoft Graph. Tente este passo novamente.', Onboarding::rest_step()->get_data()['message'] );

	$codes = [];
	for ( $i = 0; $i < 245; $i++ ) {
		$codes[] = Onboarding::rest_step()->get_status();
	}
	same( [ 502 => 238, 429 => 7 ], array_count_values( $codes ) );
	Onboarding::wipe();
} );

test( 'the registration of the application of the portal answers a fault of the portal in the same way', function () {
	$state = [ 'method' => 'device', 'token' => 'admin-token', 'token_exp' => time() + 3600, 'tid' => TENANT, 'oid' => OID, 'upn' => 'admin@contoso.example', 'step' => 0, 'created' => time() ];
	( new ReflectionMethod( Bootstrap::class, 'save' ) )->invoke( null, $state );
	$GLOBALS['http'] = static function () {
		throw new TypeError( 'strlen(): Argument #1 must be of type string, array given in C:\inetpub\wwwroot\wp-content\plugins\other\file.php' );
	};
	$answer = Bootstrap::rest_step();
	same( [ 502, 'Não foi possível concluir este passo. Tente novamente.' ], [ $answer->get_status(), $answer->get_data()['message'] ] );
	$kept = (string) $GLOBALS['wpdb']->get_var( "SELECT details FROM wp_j365_audit WHERE action = 'bootstrap_error' ORDER BY id DESC LIMIT 1" );
	ok( str_contains( $kept, 'TypeError test-aut.php:' ) && ! str_contains( $kept, 'inetpub' ) && ! str_contains( $kept, 'strlen' ), 'the audit keeps where it happened: ' . $kept );

	// What a step explains itself still reaches the administrator of the site.
	$GLOBALS['http'] = static fn() => new WP_Error( 'http_request_failed', 'timeout' );
	$told = Bootstrap::rest_step();
	same( [ 502, 'Falha de rede ao falar com o Microsoft Graph: timeout' ], [ $told->get_status(), $told->get_data()['message'] ] );
	Bootstrap::wipe();
} );

test( 'a token signed by a key nobody knows makes the keys of Microsoft be read once a minute', function () {
	visitor( 10 );
	delete_transient( 'j365tp_jwks' );
	delete_transient( 'j365tp_jwks_fresh' );
	$reads = 0;
	entra( [ GLOBAL_READER ], [ '/discovery/v2.0/keys' => static function () use ( &$reads ) {
		$reads++;
		return [ 'keys' => [ signing_key()['jwk'] ] ];
	} ] );
	for ( $i = 0; $i < 4; $i++ ) {
		same( 'generic', finish( begin(), [], null, 'key-of-nobody' )['problem'] ?? null );
	}
	same( 1, $reads );
	delete_transient( 'j365tp_jwks_fresh' ); // a minute later
	same( 'generic', finish( begin(), [], null, 'key-of-nobody' )['problem'] ?? null );
	same( 2, $reads, 'a new key of Microsoft is found within the minute' );
	same( true, finish( begin() )['ok'] ?? null, 'and a token signed by a key of the list enters' );
	same( 2, $reads );
	Session::destroy();
} );

test( 'what visitors who proved nothing make the server keep has a ceiling for the whole site', function () {
	forget_limits();
	// The rows of the audit have one ceiling, in Audit::log() itself: an hour of them, then one row that says so.
	$GLOBALS['wpdb']->query( "DELETE FROM wp_j365_audit WHERE tenant_id = '' AND actor = ''" );
	$rows  = static fn(): int => (int) $GLOBALS['wpdb']->get_var( "SELECT COUNT(*) FROM wp_j365_audit WHERE tenant_id = ''" );
	$pages = static fn(): int => count( array_filter( array_keys( $GLOBALS['options'] ), static fn( $k ) => str_contains( (string) $k, 'j365tp_prob_' ) ) );
	$had   = [ $rows(), $pages() ];
	$codes = [];
	for ( $i = 0; $i < 330; $i++ ) {
		$_SERVER['REMOTE_ADDR'] = '198.18.' . intdiv( $i, 250 ) . '.' . ( 1 + $i % 250 ); // every call from another address
		$codes[]                = Spa_Auth::rest_fail( new WP_REST_Request( [ 'error' => 'access_denied' ] ) )->get_status();
	}
	same( [ Audit::ANONYMOUS_PER_HOUR + 1, 300 ], [ $rows() - $had[0], $pages() - $had[1] ], 'rows of the audit (and the one that says the log is incomplete) and pages kept' );
	same( 30, count( array_filter( $codes, static fn( $c ) => 429 === $c ) ) );

	// The other things a visitor can ask for share the same ceilings.
	$_SERVER['REMOTE_ADDR'] = '198.18.9.1';
	$expired                = Spa_Auth::rest_session( new WP_REST_Request( [ 'id_token' => 'x', 'client_id' => APP_ID, 'nonce' => 'x' ] ) );
	same( [ 429, 'rate' ], [ $expired->get_status(), $expired->get_data()['code'] ] );
	$GLOBALS['http'] = static fn() => http( 200, [] );
	Onboarding::rest_start( new WP_REST_Request( [ 'method' => 'browser' ] ) );
	Onboarding::wipe();
	same( Audit::ANONYMOUS_PER_HOUR + 1, $rows() - $had[0], 'starting a connection writes no row past the ceiling' );
	ok( ! Rate_Limiter::allow_site( 'anon-problem', 300, 600 ) && Rate_Limiter::allow_site( 'another', 1, 60 ) && ! Rate_Limiter::allow_site( 'another', 1, 60 ) );
	forget_limits();
} );

test( 'asking Microsoft who a domain belongs to has a ceiling for the whole site, and what is known still answers', function () {
	forget_limits();
	$asked           = 0;
	$GLOBALS['http'] = static function () use ( &$asked ) {
		$asked++;
		return http( 400, [ 'error' => 'invalid_tenant' ] );
	};
	$ask   = static fn( string $q ) => Spa_Auth::rest_resolve( new WP_REST_Request( [ 'q' => $q ] ) );
	$codes = [];
	for ( $i = 0; $i < 310; $i++ ) {
		$_SERVER['REMOTE_ADDR'] = '198.19.' . intdiv( $i, 250 ) . '.' . ( 1 + $i % 250 ); // every call from another address
		$answer                 = $ask( "company-$i.example" );
		$codes[]                = $answer->get_status() . ' ' . $answer->get_data()['code'];
	}
	same( [ '200 not_found' => 300, '429 rate' => 10 ], array_count_values( $codes ) );
	same( 300, $asked, 'calls to Microsoft' );
	same( 'Muitas tentativas. Aguarde alguns minutos.', $ask( 'company-305.example' )->get_data()['message'] );
	same( 'not_found', $ask( 'company-0.example' )->get_data()['code'], 'a domain asked about within the hour' );
	same( 'personal', $ask( 'someone@outlook.com' )->get_data()['code'], 'and what needs no question' );
	forget_limits();
} );

test( 'connecting a tenant has a ceiling for the whole site as well, step by step', function () {
	$GLOBALS['http'] = static fn() => http( 400, [ 'error' => 'invalid_request' ] );
	$calls           = [
		'start' => [ 200, static fn() => Onboarding::rest_start( new WP_REST_Request( [ 'method' => 'browser' ] ) ) ],
		'poll'  => [ 6000, static fn() => Onboarding::rest_poll() ],
		'code'  => [ 300, static fn() => Onboarding::rest_code( new WP_REST_Request( [ 'url' => 'http://localhost/?code=a&state=b' ] ) ) ],
		'step'  => [ 5000, static fn() => Onboarding::rest_step() ],
	];
	foreach ( $calls as $name => [ $ceiling, $call ] ) {
		forget_limits();
		visitor( 41 );
		ok( 429 !== $call()->get_status(), $name );
		// Everybody else uses up the rest: this visitor is far from a limit of their own.
		for ( $i = 1; $i < $ceiling; $i++ ) {
			ok( Rate_Limiter::allow_site( 'onb-' . $name, $ceiling, 900 ), "$name: $i of $ceiling" );
		}
		visitor( 42 );
		$answer = $call();
		same( [ 429, 'rate' ], [ $answer->get_status(), $answer->get_data()['code'] ], $name );
	}
	forget_limits();
	Onboarding::wipe();
} );

test( 'the site keeps current the networks whose word about the visitor is taken', function () {
	$_SERVER['HTTP_CF_CONNECTING_IP'] = '203.0.113.77';
	$from                             = static function ( string $address ): string {
		$_SERVER['REMOTE_ADDR'] = $address;
		return Request::client_ip();
	};
	same( '203.0.113.77', $from( '173.245.48.9' ), 'Cloudflare' );
	same( '192.0.2.10', $from( '192.0.2.10' ), 'anybody else is not believed' );
	add_filter( 'j365tp_trusted_proxies', static fn( $ranges ) => array_merge( $ranges, [ '192.0.2.0/24', '2001:db8:1::/48', '0.0.0.0/0', '::/0', '10.0.0.0/7', 'everything', 7, [ '192.0.2.0/24' ] ] ) );
	same( '203.0.113.77', $from( '192.0.2.10' ), 'a network the site added' );
	same( '203.0.113.77', $from( '2001:db8:1::5' ) );
	same( '198.51.100.1', $from( '198.51.100.1' ), 'a range that takes in everybody is left out' );
	same( [ '192.0.2.0/24', '2001:db8:1::/48' ], array_slice( Request::trusted_proxies(), -2 ) );
	remove_all_filters( 'j365tp_trusted_proxies' );
	add_filter( 'j365tp_trusted_proxies', static fn() => 'not a list' );
	same( [], Request::trusted_proxies() );
	same( '173.245.48.9', $from( '173.245.48.9' ), 'a list that cannot be read trusts nobody' );
	remove_all_filters( 'j365tp_trusted_proxies' );
	unset( $_SERVER['HTTP_CF_CONNECTING_IP'] );
} );

/* ------------------------------------------------------------ installing, updating, removing */

test( 'what another plugin hands to a filter of WordPress never stops the page', function () {
	same( null, ( new Shortcode() )->template( null ) );
	same( 'theme.php', ( new Shortcode() )->template( 'theme.php' ) );
	same( [ 'login.microsoftonline.com', 'login.microsoftonline.us' ], Plugin::instance()->allowed_redirect_hosts( null ) );
	same( [ 'example.org', 'login.microsoftonline.com', 'login.microsoftonline.us' ], Plugin::instance()->allowed_redirect_hosts( [ 'example.org' ] ) );
	same( [ Router::QUERY_VAR ], ( new Router() )->query_vars( false ) );
} );

test( 'outside the page of the portal the shortcode is a button that opens it, never the portal', function () {
	$saved            = get_option( Settings::OPTION, [] );
	$draw             = static fn(): string => ( new Shortcode() )->render();
	$GLOBALS['pages'] = [ 5 => 'About us', 7 => 'Welcome [j365_tenant_portal]' ];
	I18n::set( 'pt-BR' );
	try {
		// The page chosen in the settings.
		update_option( Settings::OPTION, [ 'portal_page_id' => 7 ] + (array) $saved );
		$button = $draw();
		ok( str_contains( $button, 'href="https://portal.example/portal/"' ) && str_contains( $button, '>Abrir o portal</a>' ), $button );
		foreach ( [ 'j365tp-app', '<script', 'J365TP', 'restUrl' ] as $part ) {
			ok( ! str_contains( $button, $part ), "the page of the theme gets no $part" );
		}
		// Everybody gets the same copy of a page of the theme: the button speaks the language of the site,
		// not the one of whoever opened the page first.
		I18n::set( 'es' );
		same( $button, $draw() );
		$GLOBALS['locale'] = 'en_US';
		ok( str_contains( $draw(), '>Open the portal</a>' ), $draw() );
		$GLOBALS['locale'] = 'es_ES';
		ok( str_contains( $draw(), '>Abrir el portal</a>' ), $draw() );
		unset( $GLOBALS['locale'] );
		I18n::set( 'pt-BR' );
		// No page chosen: the front page of the site, when it is the one that holds the shortcode.
		update_option( Settings::OPTION, [ 'portal_page_id' => 0 ] + (array) $saved );
		update_option( 'show_on_front', 'page' );
		update_option( 'page_on_front', 7 );
		ok( str_contains( $draw(), 'href="https://portal.example/"' ), $draw() );
		// No page at all: no link that leads nowhere, and the administrator learns where to choose one.
		update_option( 'page_on_front', 5 );
		$visitor = $draw();
		$GLOBALS['administrator'] = true;
		$owner = $draw();
		ok( ! str_contains( $visitor . $owner, 'href' ) && ! str_contains( $visitor, 'Configurações' ) && str_contains( $owner, 'Configurações → Página do portal' ), $visitor . $owner );
		// The page of the portal drawn by something else (a page builder): a link to itself would lead nowhere either.
		update_option( Settings::OPTION, [ 'portal_page_id' => 7 ] + (array) $saved );
		$GLOBALS['page'] = 7;
		ok( ! str_contains( $draw(), 'href' ) && str_contains( $draw(), 'outro plugin' ), $draw() );
	} finally {
		unset( $GLOBALS['page'], $GLOBALS['pages'], $GLOBALS['administrator'], $GLOBALS['locale'] );
		delete_option( 'show_on_front' );
		delete_option( 'page_on_front' );
		update_option( Settings::OPTION, $saved );
	}
} );

test( 'the portal draws its own page whatever another plugin puts in its place', function () {
	( new Shortcode() )->register();
	same( [ PHP_INT_MAX ], array_keys( $GLOBALS['hooks']['template_include'] ) );
	same( [], array_keys( $GLOBALS['hooks']['wp_enqueue_scripts'] ?? [] ), 'and gives the pages of the theme nothing to load' );
	foreach ( [ 'template_include', 'template_redirect' ] as $hook ) {
		remove_all_filters( $hook );
	}
} );

test( 'the page is told which modules this portal has on, and nothing nobody reads', function () {
	$config = Shortcode::config();
	same( Settings::enabled_modules(), $config['modules'] );
	same( [], array_values( array_intersect( [ 'permissions', 'reportCount' ], array_keys( $config ) ) ) );
	ok( ! array_key_exists( 'serverStorage', $config['privacy'] ) );
} );

test( 'the pages of the sign-in carry the name the operator gave the portal', function () {
	$saved = get_option( Settings::OPTION, [] );
	ok( str_contains( Router::brand_html(), 'JORNADA' ) );
	update_option( Settings::OPTION, [ 'brand_name' => 'Portal da Contoso' ] + (array) $saved );
	ok( str_contains( Router::brand_html(), 'Portal da Contoso' ) && ! str_contains( Router::brand_html(), 'JORNADA' ), Router::brand_html() );
	// With a logo of its own the name is what a screen reader says in its place.
	$folder = TEST_UPLOADS . '/' . Brand::DIR;
	wp_mkdir_p( $folder );
	file_put_contents( $folder . '/logo-wordmark.png', 'png' );
	update_option( 'j365tp_brand', [ 'version' => '1', 'files' => [ 'logo-wordmark.png' => 1 ] ] );
	ok( str_contains( Router::brand_html(), 'alt="Portal da Contoso"' ), Router::brand_html() );
	delete_option( 'j365tp_brand' );
	unlink( $folder . '/logo-wordmark.png' );
	update_option( Settings::OPTION, $saved );
} );

test( 'the version of the tables is recorded only when the tables are there', function () {
	$real    = $GLOBALS['wpdb'];
	$refuses = 'wp_j365_audit';
	update_option( 'j365tp_settings_rev', Settings::REVISION );
	$GLOBALS['wpdb'] = new class() {
		public string $prefix   = 'wp_';
		public array $tables    = [];
		public string $platform = 'varchar(30)';
		public function get_charset_collate() { return ''; }
		public function esc_like( $s ) { return $s; }
		public function prepare( string $q, ...$args ) { return vsprintf( str_replace( '%s', "'%s'", $q ), $args ); }
		public function get_var( string $sql ) { return preg_match( "/LIKE '([^']+)'/", $sql, $m ) && in_array( $m[1], $this->tables, true ) ? $m[1] : null; }
		public function get_row( string $sql, $output = null ) { return str_contains( $sql, "'platform'" ) ? [ 'Field' => 'platform', 'Type' => $this->platform ] : null; }
	};
	$GLOBALS['dbdelta'] = static function ( string $sql ) use ( &$refuses ): void {
		if ( preg_match( '/CREATE TABLE (\S+)/', $sql, $m ) && $m[1] !== $refuses ) {
			$GLOBALS['wpdb']->tables[] = $m[1];
		}
	};
	try {
		delete_option( 'j365tp_db_version' );
		delete_transient( 'j365tp_db_retry' );
		same( false, Installer::install_tables(), 'the database refused one of them' );
		same( false, get_option( 'j365tp_db_version' ) );
		same( [ 'wp_j365_audit' ], Installer::missing_tables() );
		$refuses = '';
		same( false, Installer::install_tables(), 'it is not asked again on every page' );
		same( false, get_option( 'j365tp_db_version' ) );
		delete_transient( 'j365tp_db_retry' ); // five minutes later
		same( false, Installer::install_tables(), 'every table is there, and a column still has the size of the version before' );
		same( [ [], [ 'wp_j365_app_allowlist.platform' ] ], [ Installer::missing_tables(), Installer::outdated_columns() ] );
		same( false, get_option( 'j365tp_db_version' ) );
		$GLOBALS['wpdb']->platform = 'varchar(40)';
		delete_transient( 'j365tp_db_retry' );
		Installer::maybe_upgrade();
		same( [ J365TP_DB_VERSION, [], [] ], [ get_option( 'j365tp_db_version' ), Installer::missing_tables(), Installer::outdated_columns() ], 'the next try completes the tables' );
	} finally {
		$GLOBALS['wpdb'] = $real;
		update_option( 'j365tp_db_version', J365TP_DB_VERSION );
	}
} );

test( 'an update or another site of a network gets the hourly cleaning and the addresses of the sign-in', function () {
	wp_clear_scheduled_hook( 'j365tp_hourly_maintenance' );
	Installer::maybe_upgrade();
	ok( wp_next_scheduled( 'j365tp_hourly_maintenance' ) > time(), 'the schedule comes back without an activation' );

	$GLOBALS['flushed'] = 0;
	$rule               = '^j365/(auth|consent)/([a-z]+)/?$';
	delete_option( 'rewrite_rules' );
	Router::keep_rules();
	same( 0, $GLOBALS['flushed'], 'plain permalinks, or rules WordPress is about to write: nothing to do' );
	update_option( 'rewrite_rules', [ $rule => 'index.php?j365_route=$matches[1]/$matches[2]', 'feed/?$' => 'index.php?feed=feed' ] );
	Router::keep_rules();
	same( 0, $GLOBALS['flushed'], 'the rule is there' );
	update_option( 'rewrite_rules', [ 'feed/?$' => 'index.php?feed=feed' ] );
	Router::keep_rules();
	Router::keep_rules();
	same( 1, $GLOBALS['flushed'], 'written again, and not on every page' );
	delete_option( 'rewrite_rules' );
} );

test( 'removing the plugin cleans every site of a network, and the images of the brand', function () {
	$uploads = sys_get_temp_dir() . '/j365tp-uninstall-' . getmypid();
	foreach ( [ 1, 2 ] as $site ) {
		mkdir( "$uploads/$site/j365tp-brand", 0777, true );
		file_put_contents( "$uploads/$site/j365tp-brand/app-icon.png", 'png' );
		file_put_contents( "$uploads/$site/j365tp-brand/logo-wordmark.png", 'png' );
		file_put_contents( "$uploads/$site/kept.txt", 'of the site' );
	}
	mkdir( "$uploads/2/j365tp-brand/of-someone-else" );
	$code = <<<'PHP'
define( 'WP_UNINSTALL_PLUGIN', 'x' ); define( 'ABSPATH', '/' );
$GLOBALS['site'] = 1; $GLOBALS['did'] = [];
function note( $what ) { $GLOBALS['did'][] = $GLOBALS['site'] . ':' . $what; }
function is_multisite() { return true; }
function get_sites( $args ) { return [ '1', '2' ]; }
function switch_to_blog( $id ) { $GLOBALS['site'] = $id; $GLOBALS['wpdb']->prefix = 1 === $id ? 'wp_' : 'wp_' . $id . '_'; $GLOBALS['wpdb']->options = $GLOBALS['wpdb']->prefix . 'options'; }
function restore_current_blog() { switch_to_blog( 1 ); }
function delete_option( $name ) { note( 'option ' . $name ); }
function delete_transient( $name ) { note( 'transient ' . $name ); }
function delete_site_transient( $name ) { note( 'network ' . $name ); }
function wp_clear_scheduled_hook( $name ) { note( 'cron ' . $name ); }
function wp_get_upload_dir() { return [ 'basedir' => $GLOBALS['argv'][2] . '/' . $GLOBALS['site'] . '/' ]; }
function wp_delete_file( $file ) { unlink( $file ); }
$GLOBALS['wpdb'] = new class { public $prefix = 'wp_'; public $options = 'wp_options';
	public function query( $sql ) { note( preg_replace( '/\s+/', ' ', $sql ) ); }
	public function prepare( $sql, $value ) { return str_replace( '%s', "'" . $value . "'", $sql ); }
	public function esc_like( $text ) { return addcslashes( $text, '_%\\' ); } };
require $argv[1];
echo implode( "\n", $GLOBALS['did'] );
PHP;
	$did = in_a_process( $code, J365TP_DIR . 'uninstall.php', $uploads );
	foreach ( [ '1:DROP TABLE IF EXISTS wp_j365_audit', '2:DROP TABLE IF EXISTS wp_2_j365_audit', '2:DROP TABLE IF EXISTS wp_2_j365_tenants', '1:option j365tp_settings', '2:option j365tp_settings', '2:option j365tp_credential',
		'2:cron j365tp_hourly_maintenance', '2:transient j365tp_jwks', "2:DELETE FROM wp_2_options WHERE option_name LIKE '_transient_j365tp_%'", '1:network j365tp_release' ] as $expected ) {
		ok( str_contains( $did, $expected ), $expected . ' in: ' . substr( $did, 0, 400 ) );
	}
	same( 1, substr_count( $did, 'network j365tp_release' ) );
	ok( ! is_dir( "$uploads/1/j365tp-brand" ), 'the folder of the brand leaves with its images' );
	same( [ 'of-someone-else' ], array_values( array_diff( scandir( "$uploads/2/j365tp-brand" ), [ '.', '..' ] ) ), 'what the plugin did not put there stays, and so does its folder' );
	ok( is_file( "$uploads/1/kept.txt" ) && is_file( "$uploads/2/kept.txt" ), 'nothing else of the uploads is touched' );
	rmdir( "$uploads/2/j365tp-brand/of-someone-else" );
	rmdir( "$uploads/2/j365tp-brand" );
	foreach ( [ 1, 2 ] as $site ) {
		unlink( "$uploads/$site/kept.txt" );
		rmdir( "$uploads/$site" );
	}
	rmdir( $uploads );
} );

/* ------------------------------------------------------------ updates */
$release = static fn( array $change = [], array $asset = [] ) => $change + [
	'tag_name' => 'v9.9.9', 'draft' => false, 'prerelease' => false, 'published_at' => '2026-12-30T00:00:00Z', 'body' => 'Notes',
	'assets'   => [ $asset + [ 'name' => 'jornada365-tenant-portal.zip', 'size' => 13, 'digest' => 'sha256:' . hash( 'sha256', 'release bytes' ), 'browser_download_url' => Updater::REPO . '/releases/download/v9.9.9/jornada365-tenant-portal.zip' ] ],
];
/** What WordPress unpacked: a folder with the main file of a plugin in it. */
$unpacked = static function ( string $folder, string $version ): string {
	$dir = sys_get_temp_dir() . '/j365tp-update-' . getmypid() . '/' . $folder;
	is_dir( $dir ) || mkdir( $dir, 0777, true );
	file_put_contents( $dir . '/jornada365-tenant-portal.php', "<?php\n/**\n * Plugin Name: Tenant Jornada365\n * Version: $version\n * Requires PHP: 8.1\n */\n" );
	return $dir . '/';
};
$ours = [ 'plugin' => 'jornada365-tenant-portal/jornada365-tenant-portal.php', 'type' => 'plugin', 'action' => 'update' ];

test( 'the file offered is the one of this release in this repository, of a possible size', function () use ( $release ) {
	same( [ '9.9.9', 13 ], [ Updater::parse( $release() )['version'], Updater::parse( $release() )['size'] ] );
	same( 0, Updater::parse( $release( [], [ 'size' => null ] ) )['size'], 'a release that tells no size is checked by its digest alone' );
	foreach ( [
		'of another release'    => [ 'browser_download_url' => Updater::REPO . '/releases/download/v1.0.0/jornada365-tenant-portal.zip' ],
		'of another repository' => [ 'browser_download_url' => 'https://github.com/someone/jornada365-tenant-reports/releases/download/v9.9.9/jornada365-tenant-portal.zip' ],
		'with more in its path' => [ 'browser_download_url' => Updater::REPO . '/releases/download/v9.9.9/x/../jornada365-tenant-portal.zip' ],
		'under another name'    => [ 'browser_download_url' => Updater::REPO . '/releases/download/v9.9.9/jornada365-tenant-portal-9.9.9.zip' ],
		'empty'                 => [ 'size' => 0 ],
		'too large'             => [ 'size' => 64 * 1024 * 1024 + 1 ],
		'of a size in words'    => [ 'size' => '13' ],
		'without a digest'      => [ 'digest' => '' ],
	] as $what => $asset ) {
		same( [], Updater::parse( $release( [], $asset ) ), $what );
	}
	same( [], Updater::parse( [ 'tag_name' => [ 'v9.9.9' ], 'assets' => [ 'not an asset' ] ] ) );
} );

test( 'an update is installed only when its file was verified and unpacks this plugin in that version', function () use ( $release, $unpacked, $ours ) {
	$GLOBALS['http'] = static fn() => http( 200, $release() );
	$package         = $release()['assets'][0]['browser_download_url'];
	$good            = $unpacked( 'jornada365-tenant-portal', '9.9.9' );
	ok( is_wp_error( Updater::source( $good, '', null, $ours ) ), 'a package that reached WordPress another way was not verified' );
	same( $good, Updater::source( $good, '', null, [ 'plugin' => 'other/other.php' ] ), 'other plugins are not touched' );
	same( $good, Updater::source( $good, '', null, [ 'type' => 'plugin', 'action' => 'install' ] ), 'nor a ZIP sent by hand' );

	$GLOBALS['download'] = 'release bytes!';
	ok( is_wp_error( Updater::download( false, $package ) ), 'a file of another size' );
	$GLOBALS['download'] = 'RELEASE BYTES';
	ok( is_wp_error( Updater::download( false, $package ) ), 'a file of the same size and other contents' );
	ok( is_wp_error( Updater::source( $good, '', null, $ours ) ), 'a refused file verifies nothing' );

	$GLOBALS['download'] = 'release bytes';
	$file                = Updater::download( false, $package );
	same( 'release bytes', is_string( $file ) ? file_get_contents( $file ) : $file->get_error_message() );
	unlink( $file );
	same( $good, Updater::source( $good, '', null, $ours ), 'the plugin, in the version of the release' );
	same( rtrim( $good, '/' ), Updater::source( rtrim( $good, '/' ), '', null, $ours ) );
	foreach ( [
		'another version'            => $unpacked( 'older/jornada365-tenant-portal', '9.9.8' ),
		'another folder'             => $unpacked( 'jornada365-tenant-portal-main', '9.9.9' ),
		'files loose in the package' => $unpacked( 'jornada365-tenant-portal-a1B2c3', '9.9.9' ),
		'no main file'               => sys_get_temp_dir() . '/j365tp-update-' . getmypid() . '/',
	] as $what => $source ) {
		$answer = Updater::source( $source, '', null, $ours );
		ok( is_wp_error( $answer ) && 'j365tp_update' === $answer->get_error_code(), $what );
	}
	$error = new WP_Error( 'unpack', 'x' );
	same( $error, Updater::source( $error, '', null, $ours ), 'an error of WordPress goes on as it came' );
	ok( has_filter( 'upgrader_source_selection' ) || ( Updater::register() || has_filter( 'upgrader_source_selection' ) ), 'WordPress asks before it replaces the plugin' );

	$base = sys_get_temp_dir() . '/j365tp-update-' . getmypid();
	foreach ( [ 'jornada365-tenant-portal', 'older/jornada365-tenant-portal', 'older', 'jornada365-tenant-portal-main', 'jornada365-tenant-portal-a1B2c3' ] as $folder ) {
		@unlink( "$base/$folder/jornada365-tenant-portal.php" );
		@rmdir( "$base/$folder" );
	}
	@rmdir( $base );
} );

test( 'whoever types the address of an organization is not told that the operator suspended it; whoever signs in to it is', function () {
	visitor( 12 );
	entra( [ GLOBAL_READER ], [ '/contoso.example/v2.0/.well-known/openid-configuration' => [ 'issuer' => 'https://login.microsoftonline.com/' . TENANT . '/v2.0' ] ] );
	$typed  = static fn(): array => (array) Spa_Auth::rest_resolve( new WP_REST_Request( [ 'q' => 'ana@contoso.example' ] ) )->get_data();
	$before = $typed();
	same( [ true, TENANT, true, APP_ID, 'ana@contoso.example' ], [ $before['ok'], $before['tenantId'], $before['connected'], $before['clientId'], $before['loginHint'] ] );
	Tenant_Repository::set_status( TENANT, 'revoked' );
	try {
		same( $before, $typed(), 'the same answer as for any organization that is connected' );
		$told = finish( begin() );
		same( [ false, 'tenant_suspended' ], [ $told['ok'], $told['problem'] ] );
	} finally {
		Tenant_Repository::set_status( TENANT, 'active' );
	}
} );

/* ------------------------------------------------------------ the texts of a page */

test( 'a page that waits for its texts reads the dictionary from its file; the others bring it inside', function () {
	$file = J365TP_URL . 'languages/en.json?ver=' . rawurlencode( J365TP_ASSET_VERSION );
	try {
		I18n::set( 'en' );
		same( $file, Shortcode::late_dictionary( true ) );
		same( $file, Shortcode::dictionary_url( 'en' ) );
		same( '', Shortcode::late_dictionary( false ), 'a page that draws at once brings its dictionary' );
		$late   = Shortcode::config( $file );
		$inside = Shortcode::config();
		same( [ null, $file ], [ $late['i18n'], $late['dictUrl'] ] );
		ok( count( (array) $inside['i18n'] ) > 1000 && '' === $inside['dictUrl'] );
		ok( strlen( Shortcode::config_json( $file ) ) * 5 < strlen( Shortcode::config_json() ), 'most of the page was the dictionary' );
		// The address is the one the page asks for when the language changes in place: the browser keeps one copy.
		same( $file, $late['langBase'] . 'en.json?ver=' . rawurlencode( $late['assetVersion'] ) );
		ok( str_contains( (string) file_get_contents( J365TP_DIR . 'assets/js/core.js' ), "(CFG.langBase || '') + code + '.json?ver=' + encodeURIComponent(CFG.assetVersion" ) );
		I18n::set( 'pt-BR' );
		same( '', Shortcode::late_dictionary( true ), 'Portuguese has no dictionary' );
		same( [ [], '' ], [ (array) Shortcode::config()['i18n'], Shortcode::config()['dictUrl'] ] );
	} finally {
		I18n::set( 'pt-BR' );
	}
	// A file that the page could not read from its own address is never asked for.
	$elsewhere = in_a_process( 'define( "J365TP_URL", "https://cdn.example/plugins/jornada365-tenant-portal/" ); require ' . var_export( __DIR__ . '/lib.php', true ) . '; $GLOBALS["results"] = null; J365TP\I18n::set( "en" ); echo "[", J365TP\Shortcode::late_dictionary( true ), "]";' );
	same( '[]', $elsewhere );
} );

test( 'the public home, the page of the sign-in and the signed-in portal ask for the dictionary once', function () {
	$stubs = 'function get_queried_object_id() { return 0; } function get_post_thumbnail_id( $id = 0 ) { return 0; }';
	$home  = static fn( string $lang, string $first = '' ): string => in_a_request( $stubs . $first . 'J365TP\I18n::set( "' . $lang . '" ); include J365TP_DIR . "templates/app.php";' );
	$file  = J365TP_URL . 'languages/en.json?ver=' . rawurlencode( J365TP_ASSET_VERSION );
	$link  = '<link rel="preload" href="' . $file . '" as="fetch" crossorigin>';
	$said  = '"dictUrl":' . json_encode( $file );

	$en = $home( 'en' );
	ok( str_contains( $en, 'data-authenticated="0"' ), substr( $en, 0, 300 ) );
	same( 1, substr_count( $en, $link ) );
	ok( str_contains( $en, $said ) && str_contains( $en, '"i18n":null' ) );
	ok( strlen( $en ) < 60000, 'the page no longer carries the dictionary: ' . strlen( $en ) . ' bytes' );
	$pt = $home( 'pt-BR' );
	ok( ! str_contains( $pt, 'as="fetch"' ) && str_contains( $pt, '"dictUrl":""' ) );
	// Only the font that this page uses is asked for ahead of the style sheet.
	preg_match_all( '#<link rel="preload" href="[^"]*/assets/fonts/([a-z-]+)\.woff2" as="font"#', $en, $fonts );
	same( [ 'inter-var' ], $fonts[1] );

	$spa = in_a_request( 'J365TP\I18n::set( "en" ); J365TP\Spa_Auth::render_page();' );
	same( 1, substr_count( $spa, $link ) );
	ok( str_contains( $spa, $said ) && str_contains( $spa, '"i18n":null' ) );

	// portal.js draws the signed-in page and waits for its texts (J.whenReady): the dictionary is not inside it either.
	$signed = $home( 'en', 'J365TP\Tenant_Repository::register_app( TENANT, APP_ID, "object", "owner@contoso.example", "auto" ); J365TP\Session::create( TENANT, OID, "ana@contoso.example", "Ana", [] ); J365TP\Session::reset_cache();' );
	ok( str_contains( $signed, 'data-authenticated="1"' ), substr( $signed, 0, 300 ) );
	same( 1, substr_count( $signed, $link ) );
	ok( str_contains( $signed, $said ) && str_contains( $signed, '"i18n":null' ) );
	ok( strlen( $signed ) < 60000, 'the signed-in page no longer carries the dictionary: ' . strlen( $signed ) . ' bytes' );
	ok( str_contains( (string) file_get_contents( J365TP_DIR . 'assets/js/portal.js' ), 'J.whenReady(' ), 'a portal that did not wait for its texts would draw its first screen in Portuguese' );
} );

/* ------------------------------------------------------------ the page that finishes a sign-in */

test( 'the page that finishes a sign-in runs the first scripts of every page, from the one list', function () {
	same( Shortcode::SIGN_IN_SCRIPTS, array_slice( Shortcode::scripts( false ), 0, count( Shortcode::SIGN_IN_SCRIPTS ) ) );
	same( Shortcode::SIGN_IN_SCRIPTS, array_slice( Shortcode::scripts( true ), 0, count( Shortcode::SIGN_IN_SCRIPTS ) ) );
	$page = in_a_request( 'J365TP\Spa_Auth::render_page();' );
	preg_match_all( '#<script src="[^"]*/assets/js/([a-z/]+)\.js\?ver=[^"]*" defer></script>#', $page, $m );
	same( Shortcode::SIGN_IN_SCRIPTS, $m[1], substr( $page, 0, 300 ) );
	ok( str_contains( $page, 'id="j365-spa-msg"' ) && str_contains( $page, 'window.J365TP = {' ) );
} );
