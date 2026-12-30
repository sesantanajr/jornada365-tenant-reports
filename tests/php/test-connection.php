<?php
/** Connecting a tenant: which app registration the portal changes, and what it leaves in it. */
require __DIR__ . '/lib.php';
use J365TP\{Audit, Bootstrap, Client_Credential, Crypto, Onboarding, Settings, Spa_Auth, Tenant_Repository};

const STRANGER   = 'eeeeeeee-0000-4000-8000-0000000000ee';
const REGISTERED = '44444444-0000-4000-8000-000000000001';

/** A small Entra ID directory: app registrations in $apps, consents in $grants. */
function directory( array &$apps, array &$grants, array $fail = [] ): void {
	$scopes = [];
	foreach ( array_merge( Settings::OIDC_SCOPES, Settings::graph_scopes(), Settings::exchange_scopes() ) as $i => $s ) {
		$scopes[] = [ 'value' => $s, 'id' => 'scope-' . $i ];
	}
	$GLOBALS['calls'] = [];
	$GLOBALS['http']  = static function ( string $method, string $url, array $args ) use ( &$apps, &$grants, $scopes, &$fail ) {
		$path = str_replace( 'https://graph.microsoft.com', '', $url );
		$body = isset( $args['body'] ) && is_string( $args['body'] ) ? json_decode( $args['body'], true ) : null;
		$GLOBALS['calls'][] = "$method $path";
		foreach ( $fail as $part => $answer ) {
			if ( str_contains( "$method $path", $part ) ) {
				return $answer instanceof Closure ? $answer( $apps, $body ) : $answer;
			}
		}
		if ( str_contains( $url, '/oauth2/v2.0/authorize' ) ) {
			return http( 302, '', [ 'location' => Spa_Auth::redirect_uri() . '#error=login_required' ] );
		}
		if ( str_contains( $path, 'servicePrincipals(appId=' ) ) {
			return http( 200, [ 'id' => str_contains( $path, '00000003' ) ? 'sp-graph' : 'sp-exchange', 'oauth2PermissionScopes' => $scopes ] );
		}
		if ( 'GET' === $method && preg_match( "#/applications\(appId='([0-9a-f-]+)'\)#", $path, $m ) ) {
			foreach ( $apps as $app ) {
				if ( $app['appId'] === $m[1] ) {
					return http( 200, $app );
				}
			}
			return http( 404, [ 'error' => [ 'code' => 'Request_ResourceNotFound' ] ] );
		}
		if ( 'GET' === $method && preg_match( "#/applications\?.*t eq '([^']+)'#", $path, $m ) ) {
			return http( 200, [ 'value' => array_values( array_filter( $apps, static fn( $a ) => in_array( $m[1], $a['tags'], true ) ) ) ] );
		}
		if ( 'GET' === $method && preg_match( '#/applications/([\w-]+)/federatedIdentityCredentials#', $path, $m ) ) {
			return http( 200, [ 'value' => $apps[ $m[1] ]['federated'] ?? [] ] );
		}
		if ( 'DELETE' === $method && preg_match( '#/applications/([\w-]+)/federatedIdentityCredentials/#', $path, $m ) ) {
			$apps[ $m[1] ]['federated'] = [];
			return http( 204 );
		}
		if ( 'POST' === $method && preg_match( '#/applications/([\w-]+)/removePassword#', $path, $m ) ) {
			$apps[ $m[1] ]['passwordCredentials'] = array_values( array_filter( $apps[ $m[1] ]['passwordCredentials'], static fn( $c ) => $c['keyId'] !== $body['keyId'] ) );
			return http( 204 );
		}
		if ( 'PATCH' === $method && preg_match( '#/applications/([\w-]+)$#', $path, $m ) ) {
			$apps[ $m[1] ] = array_merge( $apps[ $m[1] ], $body );
			return http( 204 );
		}
		if ( 'POST' === $method && '/v1.0/applications' === $path ) {
			$apps['object-new'] = [ 'id' => 'object-new', 'appId' => 'aaaaaaaa-0000-4000-8000-00000000000a' ] + $body;
			return http( 201, $apps['object-new'] );
		}
		if ( 'GET' === $method && str_contains( $path, '/servicePrincipals?$filter' ) ) {
			return http( 200, [ 'value' => [ [ 'id' => 'sp-of-the-app' ] ] ] );
		}
		if ( 'POST' === $method && str_contains( $path, '/oauth2PermissionGrants' ) ) {
			$grants[] = $body;
			return http( 201, [ 'id' => 'grant' ] );
		}
		return http( 200, [ 'value' => [] ] );
	};
}
function strangers_app(): array {
	return [ 'id' => 'object-stranger', 'appId' => STRANGER, 'displayName' => 'Tenant Jornada365', 'tags' => [ 'J365TenantApp' ], 'isFallbackPublicClient' => true,
		'publicClient' => [ 'redirectUris' => [ 'http://localhost' ] ], 'web' => [ 'redirectUris' => [ 'https://stranger.example/cb' ] ], 'passwordCredentials' => [ [ 'keyId' => 'k1' ] ] ];
}
/** Runs the connection to the end; returns the notes of each step. */
function connect(): array {
	( new ReflectionMethod( Onboarding::class, 'save' ) )->invoke( null, [ 'method' => 'device', 'token' => 'admin-token', 'token_exp' => time() + 3600, 'tid' => TENANT, 'oid' => OID, 'upn' => 'admin@contoso.example', 'step' => 0, 'created' => time(), 'update' => false ] );
	$seen = [];
	for ( $i = 0; $i < 30; $i++ ) {
		$r      = Onboarding::rest_step();
		$seen[] = $r->get_data() + [ 'http' => $r->get_status() ];
		if ( ! empty( $r->get_data()['done'] ) || ! empty( end( $seen )['message'] ) && $r->get_status() >= 400 ) {
			break;
		}
	}
	return $seen;
}
$registered = static fn() => Tenant_Repository::client_id( Tenant_Repository::get( TENANT ) );
$clean      = static function (): void { $GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_tenants' ); $GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_audit' ); };

test( 'an app prepared by someone else is never adopted', function () use ( $registered, $clean ) {
	$clean();
	$apps   = [ 'object-stranger' => strangers_app() ];
	$before = $apps['object-stranger'];
	$grants = [];
	directory( $apps, $grants );
	$steps = connect();
	same( 'aaaaaaaa-0000-4000-8000-00000000000a', $registered(), 'registered app' );
	same( $before, $apps['object-stranger'], 'the other app must stay as it was' );
	ok( $grants, 'consent granted to the new app' );
	ok( array_filter( $steps, static fn( $s ) => str_contains( (string) ( $s['warning'] ?? '' ), STRANGER ) ), 'the administrator is told about the other app' );
	ok( str_contains( (string) $GLOBALS['wpdb']->get_var( "SELECT GROUP_CONCAT(action) FROM wp_j365_audit" ), 'onboard_other_app' ), 'audited' );
} );

test( 'a passing failure while reading the registered app stops the step instead of changing the tenant app', function () use ( $registered, $clean ) {
	$clean();
	Tenant_Repository::register_app( TENANT, REGISTERED, 'object-ours', 'admin@contoso.example', 'auto' );
	$apps   = [ 'object-stranger' => strangers_app() ];
	$grants = [];
	directory( $apps, $grants, [ "GET /v1.0/applications(appId=" => http( 503, [ 'error' => [ 'code' => 'serviceNotAvailable' ] ] ) ] );
	$steps = connect();
	same( REGISTERED, $registered(), 'registered app' );
	same( [], $grants, 'no consent' );
	ok( end( $steps )['http'] >= 500, 'the step reports a failure that can be retried' );
	same( [], array_values( array_filter( $GLOBALS['calls'], static fn( $c ) => 1 === preg_match( '#^(PATCH|POST) /v1.0/applications#', $c ) ) ), 'no app written' );
} );

test( 'the registered app deleted in Entra ID is created again', function () use ( $registered, $clean ) {
	$clean();
	Tenant_Repository::register_app( TENANT, REGISTERED, 'object-ours', 'admin@contoso.example', 'auto' );
	$apps   = [];
	$grants = [];
	directory( $apps, $grants );
	connect();
	same( 'aaaaaaaa-0000-4000-8000-00000000000a', $registered() );
} );

test( 'reconnecting removes secrets, federated credentials and other ways in', function () use ( $registered, $clean ) {
	$clean();
	Tenant_Repository::register_app( TENANT, REGISTERED, 'object-ours', 'admin@contoso.example', 'auto' );
	$apps   = [ 'object-ours' => [ 'id' => 'object-ours', 'appId' => REGISTERED, 'federated' => [ [ 'id' => 'f1' ] ] ] + strangers_app() ];
	$grants = [];
	directory( $apps, $grants );
	connect();
	$app = $apps['object-ours'];
	same( REGISTERED, $registered() );
	same( [], $app['passwordCredentials'], 'secrets' );
	same( [], $app['federated'], 'federated credentials' );
	same( false, $app['isFallbackPublicClient'], 'public client flows' );
	same( [], $app['publicClient']['redirectUris'], 'public client addresses' );
	same( [], $app['web']['redirectUris'], 'web addresses' );
	same( [ Spa_Auth::redirect_uri() ], $app['spa']['redirectUris'], 'sign-in address' );
} );

test( 'a passing failure at Microsoft does not end the wait for the code', function () {
	foreach ( [ Onboarding::class => 'device-code', Bootstrap::class => Crypto::encrypt( 'device-code' ) ] as $class => $code ) {
		( new ReflectionMethod( $class, 'save' ) )->invoke( null, [ 'method' => 'device', 'device_code' => $code, 'interval' => 5, 'expires' => time() + 900, 'directory' => 'organizations' ] );
		$token   = [ 'access_token' => 'at', 'expires_in' => 3600, 'id_token' => token( [ 'preferred_username' => 'admin@contoso.example' ] ) ];
		$answers = [ new WP_Error( 'http', 'cURL error 28' ), http( 502, '<html>' ), http( 400, [ 'error' => 'temporarily_unavailable' ] ), http( 400, [ 'error' => 'authorization_pending' ] ), http( 200, $token ) ];
		$GLOBALS['http'] = static function () use ( &$answers ) { return array_shift( $answers ); };
		$seen = [];
		while ( $answers ) {
			$seen[] = $class::rest_poll()->get_data()['status'] ?? 'failed';
		}
		same( [ 'pending', 'pending', 'pending', 'pending', 'authorized' ], $seen, $class );
		same( 'authorized', $class::rest_poll()->get_data()['status'], 'a lost answer can be asked for again' );
		$class::wipe();
	}
} );

test( 'a lost answer to the creation finds the same app on the next try', function () use ( $registered, $clean ) {
	$clean();
	$apps   = [];
	$grants = [];
	$lost   = true;
	directory( $apps, $grants, [ 'POST /v1.0/applications' => static function ( &$apps, $body ) use ( &$lost ) {
		$apps['object-new'] = [ 'id' => 'object-new', 'appId' => 'aaaaaaaa-0000-4000-8000-00000000000a' ] + $body;
		return $lost ? new WP_Error( 'http', 'timeout' ) : http( 201, $apps['object-new'] );
	} ] );
	connect();
	$lost  = false;
	$steps = [];
	for ( $i = 0; $i < 12 && empty( end( $steps )['done'] ); $i++ ) {
		$steps[] = Onboarding::rest_step()->get_data();
	}
	same( 'aaaaaaaa-0000-4000-8000-00000000000a', $registered() );
	same( 1, count( array_filter( $GLOBALS['calls'], static fn( $c ) => 'POST /v1.0/applications' === $c ) ), 'apps created' );
} );

test( 'in the classic model too, the app that is adopted keeps no way in from before', function () {
	update_option( Client_Credential::OPTION, [ 'pending' => [ 'cert_pem' => "-----BEGIN CERTIFICATE-----\n" . base64_encode( 'the public part' ) . "\n-----END CERTIFICATE-----\n", 'thumb_hex' => 'AB' ] ] );
	$old    = static fn(): array => [ 'object-old' => [
		'id' => 'object-old', 'appId' => REGISTERED, 'displayName' => 'Tenant Jornada365', 'tags' => [ Bootstrap::TAG ],
		'passwordCredentials' => [ [ 'keyId' => 'k1', 'displayName' => 'wordpress-2024' ], [ 'keyId' => 'k2', 'displayName' => 'made by somebody' ], [ 'keyId' => 'k3' ] ],
		'federated'           => [ [ 'id' => 'f1' ] ],
	] ];
	$step   = static function (): array {
		$state = [ 'token' => Crypto::encrypt( 'admin-token' ), 'tid' => TENANT, 'roles' => [], 'scopes' => [], 'ex_scopes' => [] ];
		return ( new ReflectionMethod( Bootstrap::class, 'step_app' ) )->invokeArgs( null, [ &$state ] );
	};
	$grants = [];
	$apps   = $old();
	directory( $apps, $grants );
	$said = $step();
	same( [ [], [] ], [ $apps['object-old']['passwordCredentials'], $apps['object-old']['federated'] ] );
	ok( str_contains( $said['detail'], '4' ), $said['detail'] );
	same( 1, count( $apps['object-old']['keyCredentials'] ), 'the certificate of the portal' );
	// One that cannot be removed stops the step: the person is told, and the step can be tried again.
	$apps = $old();
	directory( $apps, $grants, [ '/removePassword' => http( 503, [ 'error' => [ 'code' => 'ServiceUnavailable', 'message' => 'try later' ] ] ) ] );
	try {
		$step();
		ok( false, 'the step went on with a secret left behind' );
	} catch ( RuntimeException $e ) {
		same( 'Falha ao remover um segredo do aplicativo: HTTP 503 — try later', $e->getMessage() );
	}
	Client_Credential::forget();
} );
