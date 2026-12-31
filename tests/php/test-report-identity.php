<?php
/** A synthetic tenant, a separate confidential client and the in-process HTTP mock only. */
require __DIR__ . '/lib.php';
use J365TP\{Access, Graph_Exception, Report_Identity, Settings, Tenant_Repository};

function reader_session( string $tenant = TENANT, string $oid = OID ): array {
	return [
		'tenant_id' => $tenant,
		'tenant'    => Tenant_Repository::get( $tenant ),
		'user_oid'  => $oid,
		'roles'     => [ [ 'id' => 'f2ef992c-3afb-46b9-b7cf-a126ee74c451' ] ],
	] + session();
}

function rejected_token( Report_Identity $app, bool $force = true ): void {
	try {
		$app->token( $force );
	} catch ( Graph_Exception $e ) {
		same( 'report_identity', $e->graph_code() );
		same( 502, $e->getCode() );
		foreach ( [ TENANT, OID, 'J365TP_', 'synthetic-', 'transport-detail', 'token-detail' ] as $marker ) {
			ok( ! str_contains( $e->getMessage(), $marker ), 'no operational details' );
		}
		same( null, $e->getPrevious() );
		return;
	}
	throw new RuntimeException( 'unexpected token' );
}

$second = guid( 'second tenant' );
$conflict = guid( 'conflict with interactive client' );
$missing = guid( 'missing credential' );
$another = guid( 'another reader' );
$client = guid( 'read client' );
foreach ( [ TENANT, $second, $conflict, $missing ] as $tid ) {
	Tenant_Repository::register_app( $tid, APP_ID, guid( 'object' ), 'owner@contoso.example', 'auto' );
}

test( 'no configuration leaves the portal delegated', static function () {
	same( [], Report_Identity::reports( reader_session() ) );
	same( [], Report_Identity::exclusive( TENANT ) );
	same( null, Report_Identity::for_session( reader_session(), 'identity' ) );
	same( [ 'enabled' => 0, 'invalid' => 0 ], Report_Identity::summary() );
} );

$config = [
	'client_id'  => strtoupper( $client ),
	'readers'    => [ OID, strtoupper( $another ) ],
	'reports'    => [ 'identity', 'usage', 'identity' ],
	'secret_env' => 'J365TP_TEST_READ_CLIENT',
];
putenv( 'J365TP_TEST_READ_CLIENT=synthetic-sample' );
putenv( 'J365TP_TEST_ABSENT' );
define( 'J365TP_REPORT_APPS', [
	TENANT => $config,
	strtoupper( $second ) => [ 'exclusive' => true ] + $config,
	$conflict => [ 'exclusive' => true, 'client_id' => APP_ID ] + $config,
	$missing => [ 'exclusive' => true, 'secret_env' => 'J365TP_TEST_ABSENT' ] + $config,
	guid( 'action' ) => [ 'reports' => [ 'identity', 'act_sync' ], 'exclusive' => true ] + $config,
	guid( 'invalid report' ) => [ 'reports' => [ 'unknown' ] ] + $config,
	guid( 'wildcard' ) => [ 'readers' => [ '*' ] ] + $config,
	guid( 'missing prefix' ) => [ 'secret_env' => 'OTHER_TEST_READ_CLIENT' ] + $config,
	guid( 'direct secret' ) => [ 'secret' => 'synthetic-value' ] + $config,
	guid( 'not a boolean' ) => [ 'exclusive' => 'true' ] + $config,
	guid( 'ambiguous' ) => $config,
	strtoupper( guid( 'ambiguous' ) ) => $config,
	'common' => $config,
] );

test( 'only counters are disclosed and exclusive reads survive a missing environment variable', static function () use ( $second, $conflict, $missing ) {
	same( [ 'enabled' => 2, 'invalid' => count( J365TP_REPORT_APPS ) - 2 ], Report_Identity::summary() );
	same( [], Report_Identity::exclusive( TENANT ) );
	same( [ 'identity', 'usage' ], Report_Identity::exclusive( $second ) );
	same( [ 'identity', 'usage' ], Report_Identity::exclusive( $missing ) );
	same( [], Report_Identity::exclusive( $conflict ) );
	same( [], Report_Identity::exclusive( guid( 'action' ) ) );
	same( [], Report_Identity::exclusive( guid( 'not a boolean' ) ) );
	same( null, Report_Identity::for_session( reader_session( $conflict ), 'identity' ) );
} );

test( 'bind selection to a permitted account, active tenant, enabled module and report', static function () use ( $second, $another ) {
	$s = reader_session();
	same( [ 'identity', 'usage' ], Report_Identity::reports( $s ) );
	$identity = Report_Identity::for_session( $s, 'identity' );
	same( TENANT, $identity->tenant_id() );
	same( $identity->binding(), Report_Identity::for_session( reader_session(), 'identity' )->binding() );
	$bindings = [
		$identity->binding(),
		Report_Identity::for_session( $s, 'usage' )->binding(),
		Report_Identity::for_session( reader_session( $second ), 'identity' )->binding(),
		Report_Identity::for_session( reader_session( TENANT, $another ), 'identity' )->binding(),
	];
	same( 4, count( array_unique( $bindings ) ) );
	ok( preg_match( '/^[0-9a-f]{64}$/D', $bindings[0] ) );
	same( null, Report_Identity::for_session( $s, 'act_sync' ) );
	same( null, Report_Identity::for_session( $s, 'overview' ) );
	same( [], Report_Identity::reports( [ 'tenant_id' => $second ] + $s ) );
	same( [], Report_Identity::reports( [ 'user_oid' => guid( 'unlisted' ) ] + $s ) );
	$s['tenant']['status'] = 'revoked';
	same( [], Report_Identity::reports( $s ) );
	$settings = get_option( Settings::OPTION, [] );
	try {
		update_option( Settings::OPTION, [ 'enabled_modules' => [] ] + $settings );
		same( [ 'identity' ], Report_Identity::reports( reader_session() ) );
	} finally {
		update_option( Settings::OPTION, $settings );
	}
} );

test( 'the operator list cannot expand the portal access profile or select a legacy client', static function () {
	$s = reader_session();
	$s['roles'] = [];
	same( [], Report_Identity::reports( $s ) );
	$access = Access::change( $s['tenant'], [
		'add'     => [ [ 'oid' => OID, 'upn' => $s['upn'], 'guest' => false ] ],
		'profile' => [ 'areas' => [ 'identity' ] ],
	] );
	$s['tenant']['settings']['extra_users'] = $access['extra_users'];
	$s['tenant']['settings']['extra_access'] = $access['extra_access'];
	same( [ 'identity' ], Report_Identity::reports( $s ) );
	add_filter( 'j365tp_per_tenant', static fn() => false );
	try {
		same( [], Report_Identity::reports( reader_session() ) );
		same( [ 'enabled' => 0, 'invalid' => 0 ], Report_Identity::summary() );
	} finally {
		remove_all_filters( 'j365tp_per_tenant' );
	}
} );

test( 'tenant-specific endpoint, fixed scope, no redirects, opaque tokens, isolation and forced refresh', static function () use ( $client, $second ) {
	$calls = [];
	$GLOBALS['http'] = static function ( $method, $url, $args ) use ( &$calls ) {
		$calls[] = [ $method, $url, $args ];
		return http( 200, [ 'token_type' => 'Bearer', 'expires_in' => 3600, 'access_token' => 'opaque-' . count( $calls ) ] );
	};
	$app = Report_Identity::for_session( reader_session(), 'identity' );
	same( 'opaque-1', $app->token() );
	same( 'opaque-1', $app->token() );
	same( 'opaque-2', $app->token( true ) );
	same( 'opaque-3', Report_Identity::for_session( reader_session( $second ), 'identity' )->token() );
	same( 'opaque-2', $app->token() );
	same( 3, count( $calls ) );
	foreach ( $calls as $i => [ $method, $url, $args ] ) {
		same( 'POST', $method );
		same( 'https://login.microsoftonline.com/' . ( 2 === $i ? $second : TENANT ) . '/oauth2/v2.0/token', $url );
		same( 0, $args['redirection'] );
		same( true, $args['sslverify'] );
		same( 'client_credentials', $args['body']['grant_type'] );
		same( 'https://graph.microsoft.com/.default', $args['body']['scope'] );
		same( $client, $args['body']['client_id'] );
		same( 'synthetic-sample', $args['body']['client_secret'] );
	}
	ok( ! str_contains( serialize( $app ), 'opaque-' ) );
	ok( ! str_contains( serialize( $app ), 'synthetic-sample' ) );
} );

test( 'transport and credential failures are sanitized and do not fall back to a delegated token', static function () use ( $missing ) {
	sign_in();
	$calls = 0;
	$GLOBALS['http'] = static function () use ( &$calls ) { $calls++; throw new RuntimeException( 'transport-detail' ); };
	rejected_token( Report_Identity::for_session( reader_session( $missing ), 'identity' ) );
	same( 0, $calls );
	$app = Report_Identity::for_session( reader_session(), 'identity' );
	rejected_token( $app );
	rejected_token( $app, false );
	same( 2, $calls, 'failed refresh evicted the cached token' );
	foreach ( [
		new WP_Error( 'failure', 'transport-detail' ),
		http( 302, '', [ 'location' => 'https://other.example' ] ),
		http( 400, [ 'error_description' => 'synthetic-token-detail' ] ),
		http( 200, 'malformed' ),
		http( 200, [ 'access_token' => "token-detail\n", 'expires_in' => 3600 ] ),
		http( 200, [ 'access_token' => 'token-detail', 'expires_in' => 0 ] ),
	] as $response ) {
		$GLOBALS['http'] = static fn() => $response;
		rejected_token( $app );
	}
} );

test( 'visible grants must be read-only and belong to the configured tenant and app', static function () use ( $client, $second ) {
	$app = Report_Identity::for_session( reader_session(), 'identity' );
	$base = [ 'roles' => [ 'Directory.Read.All' ], 'appid' => $client, 'scp' => null ];
	foreach ( [
		[ 'appid' => APP_ID ],
		[ 'tid' => $second ],
		[ 'aud' => 'https://other.example' ],
		[ 'scp' => 'Directory.Read.All' ],
		[ 'roles' => [ 'Directory.Read.All', 'Directory.ReadWrite.All' ] ],
		[ 'roles' => [ 'DeviceManagementManagedDevices.PrivilegedOperations.All' ] ],
		[ 'roles' => [ 'DeviceLocalCredential.Read.All' ] ],
		[ 'roles' => [] ],
	] as $claims ) {
		$GLOBALS['http'] = static fn() => http( 200, [ 'access_token' => token( $claims + $base ), 'expires_in' => 3600 ] );
		rejected_token( $app );
	}
	$value = token( [ 'roles' => [ 'User.Read.All', 'RoleManagement.Read.Directory', 'GroupMember.Read.All', 'Policy.Read.AuthenticationMethod' ] ] + $base );
	$GLOBALS['http'] = static fn() => http( 200, [ 'access_token' => $value, 'expires_in' => 3600 ] );
	same( $value, $app->token( true ) );
} );
