<?php
/** End-to-end read routing in the WordPress stand-ins. No network or external credentials. */
require __DIR__ . '/lib.php';
use J365TP\{Crypto, Delegated, Graph_Client, Graph_Exception, Jobs, Report_Cache, Report_Identity, Tenant_Repository};

putenv( 'J365TP_TEST_ROUTE_APP=synthetic-credential' );
define( 'J365TP_REPORT_APPS', [
	TENANT => [
		'client_id'  => guid( 'confidential reporting app' ),
		'secret_env' => 'J365TP_TEST_ROUTE_APP',
		'readers'    => [ OID ],
		'reports'    => [ 'domains', 'usage', 'health', 'posture', 'apps' ],
		'exclusive'  => true,
	],
] );
Tenant_Repository::register_app( TENANT, APP_ID, guid( 'interactive app object' ), 'owner@contoso.example', 'auto' );
sign_in();

function routing_session(): array {
	return [
		'tenant' => Tenant_Repository::get( TENANT ),
		'roles' => [ [ 'id' => 'f2ef992c-3afb-46b9-b7cf-a126ee74c451' ] ],
	] + session();
}

function routing_client( string $type = 'domains' ): Graph_Client {
	$client = new Graph_Client( TENANT );
	$client->use_report_identity( Report_Identity::for_session( routing_session(), $type ) );
	return $client;
}

/** Record the principal and subrequest IDs at the HTTP boundary, without copying any token. */
function routing_http( array $routes ): void {
	$GLOBALS['routes_seen'] = [];
	$GLOBALS['issued'] = 0;
	$graph = microsoft( $routes );
	$GLOBALS['http'] = static function ( $method, $url, $args ) use ( $graph ) {
		if ( 'https://login.microsoftonline.com/' . TENANT . '/oauth2/v2.0/token' === $url ) {
			$GLOBALS['issued']++;
			return http( 200, [ 'access_token' => 'synthetic-read-token', 'expires_in' => 3600 ] );
		}
		$source = match ( $args['headers']['Authorization'] ?? '' ) {
			'Bearer ' . Delegated::graph() => 'interactive',
			'Bearer synthetic-read-token' => 'app',
			'' => 'anonymous',
			default => 'unexpected',
		};
		$batch = str_ends_with( $url, '/$batch' ) ? json_decode( $args['body'], true )['requests'] : [];
		$GLOBALS['routes_seen'][] = [
			'method' => $method, 'url' => $url, 'source' => $source,
			'ids' => array_column( $batch, 'id' ), 'redirects' => $args['redirection'] ?? null,
		];
		return $graph( $method, $url, $args );
	};
}

function routing_error( callable $call, int $status ): Graph_Exception {
	try {
		$call();
	} catch ( Graph_Exception $e ) {
		same( $status, $e->getCode() );
		ok( ! in_array( $e->graph_code(), [ 'j365_token', 'action_token_expired' ], true ), 'no user-token refresh' );
		ok( ! str_contains( $e->getMessage(), 'synthetic-' ), 'no Graph response details' );
		return $e;
	}
	throw new RuntimeException( 'the request should have been denied' );
}

test( 'JSON and CSV use the selected app, and pre-authorized CSV downloads receive no bearer', static function () {
	routing_http( [
		'/v1.0/domains' => [ 'value' => [ [ 'id' => 'contoso.example' ] ] ],
		'/reports/getOffice365' => http( 302, '', [ 'location' => 'https://download.example/report' ] ),
		'https://download.example/report' => http( 200, csv( [ 'User Principal Name', 'Activity' ], [ [ 'user@contoso.example', '4' ] ] ) ),
	] );
	$client = routing_client();
	same( 'contoso.example', $client->get( '/v1.0/domains' )['value'][0]['id'] );
	same( false, $client->used_interactive_read() );
	$csv = routing_client( 'usage' )->get_report_csv( "/v1.0/reports/getOffice365ActiveUserDetail(period='D7')", [ 'activity' ] );
	same( [ [ 'activity' => '4' ] ], iterator_to_array( $csv ) );
	same( [ 'app', 'app', 'anonymous' ], array_column( $GLOBALS['routes_seen'], 'source' ) );
	same( [ 0, 0, 0 ], array_column( $GLOBALS['routes_seen'], 'redirects' ) );
} );

test( 'mixed Graph batch separates delegated-only reads, keeps IDs and merges costs', static function () {
	routing_http( [] );
	$client = routing_client( 'posture' );
	$requests = [
		[ 'id' => 'users', 'method' => 'GET', 'url' => '/users' ],
		[ 'id' => 'sync', 'method' => 'GET', 'url' => '/directory/onPremisesSynchronization?$select=id' ],
		[ 'id' => 'mfa', 'method' => 'GET', 'url' => "/reports/authenticationMethods/usersRegisteredByFeature(includedUserTypes='all',includedUserRoles='all')" ],
		[ 'id' => 'compliance', 'method' => 'GET', 'url' => '/deviceManagement/managedDevices/' . OID . '/deviceCompliancePolicyStates?$select=id' ],
		[ 'id' => 'apps', 'method' => 'GET', 'url' => '/applications' ],
	];
	$result = $client->batch( $requests );
	foreach ( $requests as $request ) {
		same( 200, $result[ $request['id'] ]['status'] );
	}
	$seen = array_column( $GLOBALS['routes_seen'], 'ids', 'source' );
	same( [ 'sync', 'mfa', 'compliance' ], $seen['interactive'] );
	same( [ 'users', 'apps' ], $seen['app'] );
	same( true, $client->used_interactive_read() );
	same( 2, $client->take_stats()['requests'] );
	$client->get( 'https://graph.microsoft.com/v1.0/directory/onPremisesSynchronization?$select=id' );
	$client->get( '/v1.0' . $requests[2]['url'] );
	$client->get( '/v1.0/deviceManagement/managedDevices/' . OID . '/deviceCompliancePolicyStates/policy/settingStates' );
	$client->get( '/v1.0/reports/authenticationMethods/userRegistrationDetails' );
	same( [ 'interactive', 'interactive', 'interactive', 'app' ], array_slice( array_column( $GLOBALS['routes_seen'], 'source' ), 2 ) );
} );

test( 'read POSTs have explicit identities, mutations and mixed write batches never leave the process', static function () {
	routing_http( [] );
	$client = routing_client( 'apps' );
	$client->get_directory_objects( [ OID ], [ 'user' ] );
	$client->intune_install_report( [], false );
	$client->intune_install_report( [], true );
	same( [ 'POST', 'POST', 'POST' ], array_column( $GLOBALS['routes_seen'], 'method' ) );
	same( [ 'app', 'interactive', 'interactive' ], array_column( $GLOBALS['routes_seen'], 'source' ) );
	same( true, $client->used_interactive_read() );
	routing_http( [] );
	$write = [ 'id' => 'write', 'method' => 'PATCH', 'url' => '/users/' . OID ];
	foreach ( [
		static fn() => $client->patch( '/v1.0/users/' . OID, [] ),
		static fn() => $client->post( '/v1.0/users', [] ),
		static fn() => $client->batch( [ [ 'id' => 'sync', 'method' => 'GET', 'url' => '/directory/onPremisesSynchronization' ], $write ] ),
	] as $call ) {
		same( 'report_read_only', routing_error( $call, 403 )->graph_code() );
	}
	same( [], $GLOBALS['routes_seen'] );
	same( 0, $GLOBALS['issued'] );
} );

test( 'a client cannot combine action and report credentials or cross tenants', static function () {
	$app = Report_Identity::for_session( routing_session(), 'domains' );
	foreach ( [ new Graph_Client( TENANT, 'synthetic-action' ), new Graph_Client( guid( 'other' ) ), routing_client() ] as $client ) {
		try {
			$client->use_report_identity( $app );
		} catch ( InvalidArgumentException $e ) {
			continue;
		}
		throw new RuntimeException( 'incompatible identity accepted' );
	}
} );

foreach ( [ 401, 403 ] as $status ) {
	test( "Graph $status never switches app reads to delegated credentials or surfaces response text", static function () use ( $status ) {
		$code = 401 === $status ? 'InvalidAuthenticationToken' : 'Authorization_RequestDenied';
		$reply = http( $status, [ 'error' => [ 'code' => $code, 'message' => 'synthetic-server-detail' ] ] );
		routing_http( [ '/v1.0/domains' => $reply, '/v1.0/reports/' => $reply ] );
		$client = routing_client();
		same( $code, routing_error( static fn() => $client->get( '/v1.0/domains' ), $status )->graph_code() );
		routing_error( static fn() => routing_client( 'usage' )->get_report_csv( '/v1.0/reports/example' ), $status );
		$result = $client->batch( [ [ 'id' => 'one', 'method' => 'GET', 'url' => '/domains' ] ] );
		same( $status, $result['one']['status'] );
		same( $code, $result['one']['body']['error']['code'] );
		same( [ 'app' ], array_values( array_unique( array_column( $GLOBALS['routes_seen'], 'source' ) ) ) );
		if ( 401 === $status ) {
			ok( $GLOBALS['issued'] >= 2, 'refresh the app credentials for JSON and CSV' );
		}
		ok( ! str_contains( json_encode( $result ), 'synthetic-server-detail' ), 'no raw message in the batch result' );
	} );
}

test( 'unrecognized error codes, nested service details and transport exceptions stay private', static function () {
	routing_http( [
		'/v1.0/domains' => http( 400, [ 'error' => [ 'code' => 'synthetic-sensitive', 'message' => 'synthetic-detail', 'innerError' => [ 'trace' => 'synthetic-trace' ] ] ] ),
		'/v1.0/users' => static function () { throw new RuntimeException( 'synthetic-transport' ); },
	] );
	$client = routing_client();
	same( 'HTTP_400', routing_error( static fn() => $client->get( '/v1.0/domains' ), 400 )->graph_code() );
	same( 'network', routing_error( static fn() => $client->get( '/v1.0/users' ), 0 )->graph_code() );
	$batch = $client->batch( [ [ 'id' => 'domains', 'method' => 'GET', 'url' => '/domains' ] ] );
	same( 'HTTP_400', $batch['domains']['body']['error']['code'] );
	ok( ! str_contains( json_encode( $batch ), 'synthetic-' ) );
} );

test( 'a real Domains job seals its binding, verifies the reader again and isolates delivery', static function () {
	routing_http( [ '/v1.0/domains' => [ 'value' => [ [ 'id' => 'contoso.example', 'isVerified' => true ] ] ] ] );
	$s = routing_session();
	$binding = Report_Identity::for_session( $s, 'domains' )->binding();
	$id = Jobs::start( $s, 'domains', [] )['job']['job_id'];
	$row = Jobs::get( $id, $s );
	$saved = Report_Cache::decode( Crypto::open( $row['state'], $s['data_key'] ) );
	same( $binding, $saved['binding'] );
	same( 'done', Jobs::run( $id, $s, true )['status'] );
	same( $binding, Jobs::get( $id, $s )['cache_key'] );
	same( [ 'app' ], array_column( $GLOBALS['routes_seen'], 'source' ) );
	foreach ( [
		[ 'owner' => 'other session' ],
		[ 'data_key' => str_repeat( 'n', 32 ) ],
		[ 'tenant_id' => guid( 'other' ) ],
		[ 'user_oid' => guid( 'not a reader' ) ],
		[ 'roles' => [] ],
	] as $change ) {
		same( null, Jobs::result( $id, $change + $s, true ) );
	}
	$payload = Jobs::result( $id, $s, true )->jsonSerialize();
	same( 'application', $payload['_meta']['graphAccess'] );
	same( 'contoso.example', $payload['rows'][0]['name'] );
	same( 1, $payload['summary']['verified'] );
	$public = json_encode( [ $payload, Jobs::reports_for_session( $s ) ] );
	foreach ( [ $binding, 'synthetic-', 'J365TP_TEST_ROUTE_APP' ] as $marker ) {
		ok( ! str_contains( $public, $marker ), 'identity details stay on the server' );
	}
} );

test( 'an exclusive job cannot start for an unlisted reader or continue after access is removed', static function () {
	routing_http( [] );
	$s = routing_session();
	$other = [ 'user_oid' => guid( 'other' ) ] + $s;
	same( 'report_reader', routing_error( static fn() => Jobs::start( $other, 'domains', [] ), 403 )->graph_code() );
	$id = Jobs::start( $s, 'domains', [] )['job']['job_id'];
	$view = Jobs::run( $id, [ 'roles' => [] ] + $s, true );
	same( 'error', $view['status'] );
	same( 'report_reader', $view['failure']['code'] );
	same( null, Jobs::result( $id, $s ) );
	same( [], $GLOBALS['routes_seen'] );
} );

test( 'the health report carries mixed-read provenance through completion', static function () {
	routing_http( [ '/organization' => [ 'value' => [ [ 'onPremisesSyncEnabled' => true ] ] ] ] );
	$s = routing_session();
	$id = Jobs::start( $s, 'health', [] )['job']['job_id'];
	for ( $i = 0; $i < 15; ++$i ) {
		$view = Jobs::run( $id, $s, true );
		if ( 'pending' !== $view['status'] ) {
			break;
		}
	}
	same( 'done', $view['status'], $view['message'] );
	same( 'mixed', Jobs::result( $id, $s, true )->jsonSerialize()['_meta']['graphAccess'] );
	$delegated = array_values( array_filter( $GLOBALS['routes_seen'], static fn( $r ) => 'interactive' === $r['source'] ) );
	same( [ [ 'sync' ] ], array_column( $delegated, 'ids' ) );
} );
