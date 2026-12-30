<?php
/**
 * Version 3.0.1, the core of the server: what goes to Microsoft Graph, a report that meets failures,
 * what a job tells the browser, the audit log and the limits of the public endpoints.
 */
require __DIR__ . '/lib.php';
use J365TP\{Access, Action_Auth, Audit, Delegated, Graph_Client, Graph_Exception, Jobs, Maintenance, Rest_Api, Session, Tenant_Repository};
use J365TP\Reports\Guests;

const GLOBAL_ADMIN = '62e90394-69f5-4237-9190-012177145e10';

function job_row( string $id ): ?array { return $GLOBALS['wpdb']->get_row( "SELECT * FROM wp_j365_jobs WHERE job_id = '$id'" ); }
function set_job( string $id, array $values ): void { $GLOBALS['wpdb']->update( 'wp_j365_jobs', $values, [ 'job_id' => $id ] ); }
function long_ago( int $seconds ): string { return gmdate( 'Y-m-d H:i:s', time() - $seconds ); }
function start( string $report ): string { sign_in(); return Jobs::start( session(), $report, [] )['job']['job_id']; }
/** Runs the job until it ends or asks to wait; a wait is forgotten so the test does not sleep. */
function finish( string $id ): array {
	for ( $i = 0; $i < 60; $i++ ) {
		$view = Jobs::run( $id, session() );
		if ( in_array( $view['status'], [ 'done', 'error', 'paused' ], true ) ) {
			return $view;
		}
		if ( isset( $view['retryAfter'] ) ) {
			$GLOBALS['waits'][] = [ $view['retryAfter'], $view['waitReason'] ];
			forget_wait( $id );
		}
	}
	throw new RuntimeException( 'the job never ended' );
}
function forget_wait( string $id ): void {
	$key = session()['data_key'];
	$box = J365TP\Report_Cache::decode( J365TP\Crypto::open( job_row( $id )['state'], $key ) );
	unset( $box['state']['_retry_at'] );
	set_job( $id, [ 'state' => J365TP\Crypto::seal( J365TP\Report_Cache::encode( $box ), $key ) ] );
}
function users( int $from, int $n ): array {
	return array_map( static fn( $i ) => [ 'id' => guid( "u$i" ), 'displayName' => "User $i", 'userPrincipalName' => "u$i@contoso.example", 'accountEnabled' => true, 'userType' => 'Guest', 'createdDateTime' => days_ago( 5 ) ], range( $from, $from + $n - 1 ) );
}
/** What the audit log holds about one event, oldest first. */
function logged( string $event ): array {
	return array_map( static fn( $r ) => (array) json_decode( (string) $r['details'], true ), $GLOBALS['wpdb']->get_results( "SELECT details FROM wp_j365_audit WHERE action = '$event' ORDER BY id" ) );
}
/** How many times Microsoft Graph was asked for an address that contains the text. */
function asked( string $part ): int { return count( array_filter( $GLOBALS['calls'], static fn( $call ) => str_contains( $call, $part ) ) ); }
/** WordPress removes the expired transients with this function; here it only counts the calls. */
function delete_expired_transients(): void { $GLOBALS['swept'] = 1 + ( $GLOBALS['swept'] ?? 0 ); }

$GLOBALS['events'] = [];
add_action( 'j365tp_event', static function ( $event, $data ) { $GLOBALS['events'][] = [ $event, $data ]; }, 10, 2 );
Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );

/* ------------------------------------------------------------ what goes to Microsoft Graph */

test( 'every request to Microsoft Graph asks for the enum members added after the API version', function () {
	sign_in();
	$sent = [];
	$note = static function ( string $url, array $args ) use ( &$sent ) {
		$sent[] = $args['headers'] ?? [];
		return [ 'value' => [] ];
	};
	graph( [ '/v1.0/' => $note ] );
	$client = ( new Graph_Client( TENANT ) )->within( 20 );
	$prefer = static fn( array $headers ) => array_values( array_filter( $headers, static fn( $name ) => 0 === strcasecmp( (string) $name, 'Prefer' ), ARRAY_FILTER_USE_KEY ) );

	$client->get( '/v1.0/organization' );
	same( [ 'include-unknown-enum-members' ], $prefer( $sent[0] ) );
	$client->get( '/v1.0/users', [ 'ConsistencyLevel' => 'eventual', 'Prefer' => 'odata.maxpagesize=999' ] );
	same( [ 'eventual', [ 'odata.maxpagesize=999, include-unknown-enum-members' ] ], [ $sent[1]['ConsistencyLevel'], $prefer( $sent[1] ) ], 'preferences share one header' );
	$client->get( '/v1.0/users', [ 'prefer' => 'include-unknown-enum-members' ] );
	same( [ 'include-unknown-enum-members' ], $prefer( $sent[2] ), 'once, however the caller wrote the name of the header' );
	$client->get_report_csv( "/v1.0/reports/getOffice365ActiveUserDetail(period='D7')" );
	same( [ 'include-unknown-enum-members' ], $prefer( $sent[3] ), 'the usage reports' );

	// A batch: the request that carries it, and each request inside it.
	$sent  = [];
	$inner = $GLOBALS['http'];
	$outer = [];
	$GLOBALS['http'] = static function ( string $method, string $url, array $args ) use ( $inner, &$outer ) {
		if ( str_contains( $url, '/$batch' ) ) {
			$outer = $args['headers'];
		}
		return $inner( $method, $url, $args );
	};
	$client->batch( [
		[ 'id' => 'count', 'method' => 'GET', 'url' => '/users/$count', 'headers' => [ 'ConsistencyLevel' => 'eventual' ] ],
		[ 'id' => 'plain', 'method' => 'GET', 'url' => '/organization' ],
		[ 'id' => 'zone', 'method' => 'GET', 'url' => '/me/events', 'headers' => [ 'Prefer' => 'outlook.timezone="UTC"' ] ],
	], false );
	same( [ 'include-unknown-enum-members' ], $prefer( $outer ) );
	same( [ [ 'ConsistencyLevel' => 'eventual', 'Prefer' => 'include-unknown-enum-members' ], [ 'Prefer' => 'include-unknown-enum-members' ], [ 'Prefer' => 'outlook.timezone="UTC", include-unknown-enum-members' ] ], $sent );
} );

test( 'a refusal of one service is not an expired sign-in', function () {
	sign_in();
	$refusal = static fn( string $code, array $headers = [], array $more = [] ) => http( 401, [ 'error' => [ 'code' => $code, 'message' => 'no' ] + $more ], $headers );
	/** "status code" of the error a call ends with. */
	$ends = static function ( array $routes, callable $call ): string {
		graph( $routes );
		try {
			$call( ( new Graph_Client( TENANT ) )->within( 20 ) );
		} catch ( Graph_Exception $e ) {
			return $e->getCode() . ' ' . $e->graph_code();
		}
		return 'answered';
	};
	$get = static fn( array $answer ) => $ends( [ '/deviceManagement/' => $answer ], static fn( $graph ) => $graph->get( '/v1.0/deviceManagement/managedDevices' ) );
	same( '401 Unauthorized', $get( $refusal( 'Unauthorized' ) ), 'Intune that is not set up answers 401 with a token that works everywhere else' );
	same( '401 j365_token', $get( $refusal( 'InvalidAuthenticationToken' ) ), 'Microsoft names the token' );
	same( '401 j365_token', $get( $refusal( 'Unauthorized', [], [ 'innerError' => [ 'code' => 'InvalidAuthenticationToken' ] ] ) ), 'in the inner error' );
	same( '401 j365_token', $get( $refusal( 'Unauthorized', [ 'www-authenticate' => 'Bearer realm="", error="insufficient_claims", claims="eyJhY2Nlc3NfdG9rZW4iOnt9fQ=="' ] ) ), 'a session revoked under Continuous Access Evaluation' );
	same( '401 j365_token', $get( $refusal( 'Unauthorized', [ 'www-authenticate' => 'Bearer error="invalid_token", error_description="The access token expired"' ] ) ) );
	same( '401 Unauthorized', $get( $refusal( 'Unauthorized', [ 'www-authenticate' => 'Bearer realm="", authorization_uri="https://login.microsoftonline.com/common/oauth2/authorize"' ] ) ), 'a challenge that names no error' );

	$csv = static fn( array $answer ) => $ends( [ 'getOffice365ActiveUserDetail' => $answer ], static fn( $graph ) => $graph->get_report_csv( "/v1.0/reports/getOffice365ActiveUserDetail(period='D7')" ) );
	same( [ '401 Unauthorized', '401 j365_token' ], [ $csv( $refusal( 'Unauthorized' ) ), $csv( $refusal( 'InvalidAuthenticationToken' ) ) ], 'the usage reports' );

	$batch = static function ( array $answers ) use ( $ends, &$statuses ): string {
		$requests = array_map( static fn( $id ) => [ 'id' => (string) $id, 'method' => 'GET', 'url' => '/service-' . $id ], array_keys( $answers ) );
		return $ends( array_combine( array_map( static fn( $id ) => '/v1.0/service-' . $id, array_keys( $answers ) ), $answers ), static function ( $graph ) use ( $requests, &$statuses ) {
			$statuses = array_column( $graph->batch( $requests, false ), 'status' );
		} );
	};
	same( [ 'answered', [ 401, 401 ] ], [ $batch( [ 'a' => $refusal( 'Unauthorized' ), 'b' => $refusal( 'Unauthorized' ) ] ), $statuses ], 'two services, each refusing for its own reasons' );
	same( '401 j365_token', $batch( [ 'a' => $refusal( 'InvalidAuthenticationToken' ), 'b' => $refusal( 'InvalidAuthenticationToken' ) ] ) );
	same( [ 'answered', [ 401, 200 ] ], [ $batch( [ 'a' => $refusal( 'InvalidAuthenticationToken' ), 'b' => [ 'value' => [] ] ] ), $statuses ], 'one answer arrived: the others are kept' );

	// In a report: the user reads that the service refused, and the page asks for no sign-in.
	graph( [ '/v1.0/users' => $refusal( 'Unauthorized' ) ] );
	$view = Jobs::run( start( 'guests' ), session() );
	same( [ 'error', 'authorization', 401 ], [ $view['status'], $view['failure']['kind'], $view['failure']['status'] ] );
	graph( [ '/v1.0/users' => $refusal( 'InvalidAuthenticationToken' ) ] );
	$id = start( 'guests' );
	try {
		Jobs::run( $id, session() );
		ok( false, 'the browser must be told to renew the token' );
	} catch ( Graph_Exception $e ) {
		same( [ 'j365_token', 'pending' ], [ $e->graph_code(), job_row( $id )['status'] ], 'the step is repeated with the new token' );
	}
} );

/* ------------------------------------------------------------ a report that meets failures */

$tenant = [ '/organization' => [ 'value' => [ [ 'id' => TENANT, 'displayName' => 'Contoso' ] ] ], '/$count' => static fn() => http( 200, '42' ) ];
$down   = http( 503, [ 'error' => [ 'code' => 'ServiceUnavailable', 'message' => 'later' ] ], [ 'retry-after' => '1' ] );
/** The overview after its job ended, and the waits the browser was asked for. */
$overview = static function (): array {
	$GLOBALS['waits'] = [];
	$id   = start( 'overview' );
	$view = finish( $id );
	same( 'done', $view['status'], (string) $view['message'] );
	return Jobs::result( $id, session() )->jsonSerialize();
};

test( 'one source that keeps failing leaves the report without it, and the report ends', function () use ( $tenant, $down, $overview ) {
	graph( [ 'managedDeviceOverview' => $down ] + $tenant );
	$r = $overview();
	same( [ 42, null, 'unavailable', 'ok' ], [ $r['counts']['users'], $r['counts']['intuneDevices'], $r['sources']['intune']['status'], $r['sources']['directory']['status'] ] );
	same( [ 3, 1, 1 ], [ asked( 'managedDeviceOverview' ), asked( '/subscribedSkus' ), asked( '/v1.0/groups/$count' ) ], 'three tries for the one that fails; what was answered is asked for once' );
	same( [ 'network', 'network' ], array_column( $GLOBALS['waits'], 1 ) );
	ok( str_contains( json_encode( $r['_meta'], JSON_UNESCAPED_UNICODE ), 'Intune' ), 'the report says which source it could not read' );

	// The same when Microsoft leaves one answer out of the batch.
	$inner = microsoft( $tenant, static function ( string $call ): void { $GLOBALS['calls'][] = $call; } );
	$GLOBALS['calls'] = [];
	$GLOBALS['http']  = static function ( string $method, string $url, array $args ) use ( $inner ) {
		$answer = $inner( $method, $url, $args );
		if ( str_contains( $url, '/$batch' ) ) {
			$body           = json_decode( $answer['body'], true );
			$answer['body'] = json_encode( [ 'responses' => array_values( array_filter( $body['responses'], static fn( $one ) => 'intune' !== $one['id'] ) ) ] );
		}
		return $answer;
	};
	$r = $overview();
	same( [ 42, null, 'unavailable' ], [ $r['counts']['users'], $r['counts']['intuneDevices'], $r['sources']['intune']['status'] ] );
	same( [ 3, 1 ], [ asked( '/$batch' ), asked( '/subscribedSkus' ) ] );
} );

test( 'a pause Microsoft asks for is waited for as many times as it asks', function () use ( $tenant, $overview ) {
	$calls = 0;
	graph( [ 'managedDeviceOverview' => static function () use ( &$calls ) {
		return ++$calls <= 5 ? http( 429, [ 'error' => [ 'code' => 'TooManyRequests', 'message' => 'slow down' ] ], [ 'retry-after' => '7' ] ) : [ 'enrolledDeviceCount' => 12 ];
	} ] + $tenant );
	$r = $overview();
	same( [ 12, 'ok' ], [ $r['counts']['intuneDevices'], $r['sources']['intune']['status'] ] );
	same( [ 'throttled', 'throttled', 'throttled', 'throttled', 'throttled' ], array_column( $GLOBALS['waits'], 1 ) );
	ok( min( array_column( $GLOBALS['waits'], 0 ) ) >= 7, 'never sooner than Microsoft said' );
	same( 1, asked( '/subscribedSkus' ) );
} );

test( 'connections that failed before count: the report still ends without the failing source', function () use ( $tenant, $down, $overview ) {
	$inner  = microsoft( [ 'managedDeviceOverview' => $down ] + $tenant );
	$failed = 0;
	$GLOBALS['http'] = static function ( string $method, string $url, array $args ) use ( $inner, &$failed ) {
		return str_contains( $url, '/$batch' ) && ++$failed <= 2 ? new WP_Error( 'http_request_failed', 'cURL error 28' ) : $inner( $method, $url, $args );
	};
	$r = $overview();
	same( [ 42, null, 'unavailable' ], [ $r['counts']['users'], $r['counts']['intuneDevices'], $r['sources']['intune']['status'] ] );
	same( 3, count( $GLOBALS['waits'] ), 'the fourth wait in a row would have ended the whole report' );
} );

test( 'a page is not started with less time than the slowest page took', function () {
	sign_in();
	$page = static fn( int $from, string $next = '' ) => [ 'value' => users( $from, 3 ) ] + ( '' === $next ? [] : [ '@odata.nextLink' => 'https://graph.microsoft.com/v1.0/users?page=' . $next ] );
	$step = static function ( array $state, float $seconds ): array {
		$report   = new Guests( TENANT );
		$deadline = microtime( true ) + $seconds;
		$report->set_deadline( $deadline );
		return $report->step( $state, [], $deadline );
	};
	$new = ( new Guests( TENANT ) )->initial_state( [] );

	graph( [ 'page=2' => $page( 3 ), '/v1.0/users' => static function () use ( $page ) {
		usleep( 800000 );
		return $page( 0, '2' );
	} ] );
	$out = $step( $new, 1.9 ); // after the first page about 1.1 s are left: more than the old margin of one second
	same( 1, count( $GLOBALS['calls'] ), 'a second page of 0.8 s would be cut by the end of the step' );
	ok( $out['state']['_page_seconds'] >= 0.8, 'the slowest page goes on to the next step' );
	same( [ false, 'https://graph.microsoft.com/v1.0/users?page=2' ], [ $out['done'], $out['state']['guests_next'] ], 'the reading continues from where it stopped' );
	ok( ! isset( $out['state']['_retry_at'] ), 'and nobody is told of a failed connection' );
	$out = $step( $out['state'], 20 );
	same( [ true, 6 ], [ $out['done'], count( $out['state']['guests'] ) ] );

	// What the step before measured holds for the first page of this one.
	graph( [ '/v1.0/users' => $page( 0 ) ] );
	$out = $step( [ '_page_seconds' => 4.0 ] + $new, 5 );
	same( [ [], false ], [ $GLOBALS['calls'], $out['done'] ], 'pages of four seconds, five left' );
	// A page slower than a step can wait for never stops the reading: half a step is room enough.
	$out = $step( [ '_page_seconds' => 100.0 ] + $new, 12 );
	same( [ 1, true ], [ count( $GLOBALS['calls'] ), $out['done'] ] );
} );

/* ------------------------------------------------------------ what a job tells the browser */

test( 'a step another request is working on is not a pause of Microsoft', function () {
	graph( [ '/v1.0/users' => [ 'value' => users( 0, 3 ) ] ] );
	$id = start( 'guests' );
	set_job( $id, [ 'status' => 'running', 'updated_at' => long_ago( 30 ) ] );
	$view = Jobs::run( $id, session() );
	same( [ 'running', 2, 'budget' ], [ $view['status'], $view['retryAfter'], $view['waitReason'] ], 'the pace of the portal: the screen announces no time of resumption' );
} );

test( 'a query that vanished while its step ran says what to do', function () {
	graph( [ '/v1.0/users' => static function () use ( &$id ) {
		$GLOBALS['wpdb']->query( "DELETE FROM wp_j365_jobs WHERE job_id = '$id'" ); // discarded in another tab
		return [ 'value' => users( 0, 3 ) ];
	} ] );
	$id   = start( 'guests' );
	$view = Jobs::run( $id, session() );
	same( [ $id, 'guests', 'error', 0, 0 ], [ $view['job_id'], $view['type'], $view['status'], $view['progress'], $view['total'] ] );
	same( [ [ 'kind' => 'explained' ], 'Esta consulta foi descartada ou expirou. Gere o relatório novamente.' ], [ $view['failure'], $view['message'] ] );
} );

test( 'a read resumed before the end of its wait says that it waits, not that it stopped', function () {
	graph( [ '/v1.0/users' => http( 429, [ 'error' => [ 'code' => 'TooManyRequests', 'message' => 'slow down' ] ], [ 'retry-after' => '120' ] ) ] );
	$id   = start( 'guests' );
	$view = Jobs::run( $id, session() );
	same( [ 'pending', 'throttled' ], [ $view['status'], $view['waitReason'] ] );
	set_job( $id, [ 'status' => 'paused', 'message' => 'Coleta pausada. Retome em Meus relatórios a partir do último ponto salvo.' ] );
	$view = Jobs::run( $id, session(), true, true ); // "Retomar relatório"
	same( [ 'pending', 'O Microsoft Graph pediu uma pausa. Continuando…', 'throttled' ], [ $view['status'], $view['message'], $view['waitReason'] ] );
	ok( $view['retryAfter'] > 100, 'the pause Microsoft asked for still holds' );
	same( 'O Microsoft Graph pediu uma pausa. Continuando…', job_row( $id )['message'], 'the list of the session says the same' );
} );

test( 'a result past its time is gone, whoever asks', function () {
	graph( [ '/v1.0/users' => [ 'value' => users( 0, 3 ) ] ] );
	$id = start( 'guests' );
	finish( $id );
	ok( null !== Jobs::result( $id, session() ) );
	set_job( $id, [ 'updated_at' => long_ago( Jobs::TTL + 5 ) ] ); // the purge has not run yet
	same( null, Jobs::result( $id, session() ) );
} );

test( 'an error of PHP itself does not reach the browser', function () {
	graph( [ '/v1.0/users' => static function () {
		throw new TypeError( 'strlen(): Argument #1 ($string) must be of type string, array given, called in /var/www/html/wp-content/plugins/portal/includes/class-x.php on line 12' );
	} ] );
	$id   = start( 'guests' );
	$view = Jobs::run( $id, session() );
	same( [ 'error', 'A consulta não foi concluída.' ], [ $view['status'], $view['message'] ] );
	$log = logged( 'report_error' );
	same( [ 'guests', 'TypeError' ], [ end( $log )['report'], end( $log )['class'] ], 'the operator finds the class and the line in the log' );
	ok( ! str_contains( json_encode( [ $view, $log, job_row( $id ) ] ), '/var/www' ) );
} );

test( 'the reports a person may have in progress count in every session, and only while somebody follows them', function () {
	graph( [] );
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_jobs' );
	$ids = [];
	for ( $i = 0; $i < Jobs::MAX_ACTIVE; $i++ ) {
		$ids[] = start( 'guests' );
	}
	$refused = static function ( array $session ): bool {
		try {
			Jobs::start( $session, 'guests', [] );
			return false;
		} catch ( Graph_Exception $e ) {
			same( [ 429, 'job_capacity', 'explained' ], [ $e->getCode(), $e->graph_code(), $e->report_issue()['kind'] ] );
			return true;
		}
	};
	ok( $refused( session() ), 'the ninth' );
	ok( $refused( session( 'another tab' ) ), 'another session of the same person is the same person' );
	ok( ! $refused( [ 'user_oid' => guid( 'colleague' ), 'owner' => 'colleague' ] + session() ), 'a colleague has places of their own' );
	// A closed tab asks no more: after three minutes its reports take no place.
	set_job( $ids[0], [ 'updated_at' => long_ago( 200 ) ] );
	set_job( $ids[1], [ 'updated_at' => long_ago( 200 ) ] );
	same( [ false, false, true ], [ $refused( session() ), $refused( session() ), $refused( session() ) ], 'two places came back' );
	ok( null !== job_row( $ids[0] ), 'what was left behind stays until its time ends: it can still be resumed' );
	$row = job_row( $ids[2] );
	ok( 36 === strlen( (string) $row['params'] ) && ! str_contains( json_encode( $row ), OID ), 'the person is a pseudonym in the table' );
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_jobs' );
} );

/* ------------------------------------------------------------ the audit log */

test( 'throwing a query away is written down; receiving a finished report is not', function () {
	graph( [ '/v1.0/users' => [ 'value' => users( 0, 3 ) ] ] );
	$id = start( 'guests' );
	ok( Jobs::discard_report( $id, session() ) );
	same( [ [ 'report' => 'guests' ] ], logged( 'report_discard' ) );
	$id = start( 'guests' );
	finish( $id );
	ok( Jobs::discard_report( $id, session() ) ); // the browser confirms that the report arrived
	same( false, Jobs::discard_report( $id, session() ) );
	same( 1, count( logged( 'report_discard' ) ) );
} );

test( 'a remote action is logged as an action, with its outcome in numbers', function () {
	same( '', Delegated::accept( 'graph', token( [ 'scp' => 'Directory.Read.All ' . implode( ' ', Action_Auth::CAPS['intune']['scopes'] ) ] ), TENANT, OID, APP_ID ), 'token' );
	$admin   = [ 'roles' => [ [ 'id' => GLOBAL_ADMIN, 'name' => 'Global Administrator' ] ] ] + session();
	$devices = array_map( static fn( $name ) => [ 'id' => guid( $name ), 'name' => 'PC-' . $name, 'os' => 'Windows' ], [ 'one', 'two', 'gone' ] );
	$before  = [ count( logged( 'report_start' ) ), count( logged( 'report_done' ) ), count( logged( 'report_error' ) ) ];

	graph( [ guid( 'gone' ) . '/syncDevice' => http( 404, [ 'error' => [ 'code' => 'ResourceNotFound', 'message' => 'not here' ] ] ), '/syncDevice' => http( 204 ) ] );
	$id = Jobs::start( $admin, 'act_sync', [ 'devices' => $devices, 'action' => 'sync' ], true )['job']['job_id'];
	same( 'done', Jobs::run( $id, $admin )['status'] );
	same( [ [ 'cap' => 'intune', 'action' => 'sync', 'count' => 3, 'ok' => 2, 'failed' => 1, 'skipped' => 0 ] ], logged( 'action_done' ) );

	// Without the authorization nothing is sent: the log says how many were left and why.
	sign_in();
	$id = Jobs::start( $admin, 'act_sync', [ 'devices' => $devices, 'action' => 'sync' ], true )['job']['job_id'];
	same( 'done', Jobs::run( $id, $admin )['status'] );
	same( [ 'cap' => 'intune', 'action' => 'sync', 'count' => 3, 'ok' => 0, 'failed' => 0, 'skipped' => 3, 'halted' => 'auth' ], logged( 'action_done' )[1] );

	// An action the portal itself broke: its own event, and a text that sends the person to check Microsoft 365.
	same( '', Delegated::accept( 'graph', token( [ 'scp' => 'Directory.Read.All ' . implode( ' ', Action_Auth::CAPS['intune']['scopes'] ) ] ), TENANT, OID, APP_ID ), 'token' );
	graph( [ '/syncDevice' => static function () {
		throw new TypeError( 'internal detail of /var/www/html' );
	} ] );
	$id   = Jobs::start( $admin, 'act_sync', [ 'devices' => $devices, 'action' => 'sync' ], true )['job']['job_id'];
	$view = Jobs::run( $id, $admin );
	same( [ 'error', 'A ação foi interrompida por um erro do portal. Confira o estado no Microsoft 365 antes de executá-la novamente.' ], [ $view['status'], $view['message'] ] );
	same( [ 'intune', 'TypeError' ], [ logged( 'action_error' )[0]['cap'], logged( 'action_error' )[0]['class'] ] );

	same( $before, [ count( logged( 'report_start' ) ), count( logged( 'report_done' ) ), count( logged( 'report_error' ) ) ], 'nothing of it is logged as a report' );
	$all = json_encode( $GLOBALS['wpdb']->get_results( 'SELECT * FROM wp_j365_audit' ) );
	ok( ! str_contains( $all, guid( 'one' ) ) && ! str_contains( $all, 'PC-one' ), 'which devices is data of the tenant: it stays out of the log' );
	sign_in();
} );

test( 'what anyone can cause on the public pages does not fill the log', function () {
	$rows = static fn( string $where ) => (int) $GLOBALS['wpdb']->get_var( "SELECT COUNT(*) FROM wp_j365_audit WHERE $where" );
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_audit' );
	for ( $i = 0; $i < Audit::ANONYMOUS_PER_HOUR + 40; $i++ ) {
		Audit::log( 'login_error', '', '', [ 'error' => 'state' ] );
	}
	same( [ Audit::ANONYMOUS_PER_HOUR, 1 ], [ $rows( "action = 'login_error'" ), $rows( "action = 'audit_ceiling'" ) ], 'one row says that the log is incomplete' );
	same( [ 'limit' => Audit::ANONYMOUS_PER_HOUR ], logged( 'audit_ceiling' )[0] );
	Audit::log( 'login', TENANT, 'admin@contoso.example' );
	same( 1, $rows( "action = 'login'" ), 'what a signed-in person does is always written' );
	$GLOBALS['wpdb']->query( "UPDATE wp_j365_audit SET ts = '" . long_ago( 2 * HOUR_IN_SECONDS ) . "'" );
	Audit::log( 'login_error', '', '', [ 'error' => 'state' ] );
	same( Audit::ANONYMOUS_PER_HOUR + 1, $rows( "action = 'login_error'" ), 'an hour later there is room again' );
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_audit' );
} );

/* ------------------------------------------------------------ maintenance */

test( 'what a report left behind leaves when its time ends, even without WP-Cron', function () {
	graph( [] );
	$id = start( 'guests' );
	set_job( $id, [ 'updated_at' => long_ago( Jobs::TTL + 60 ) ] );
	$GLOBALS['swept'] = 0;
	update_option( Maintenance::LAST_RUN, [ 'purge' => time() - 60, 'jobs' => time() - 60 ] );
	Maintenance::purge_if_overdue();
	ok( null !== job_row( $id ), 'looked at a minute ago' );
	update_option( Maintenance::LAST_RUN, [ 'purge' => time() - 20 * MINUTE_IN_SECONDS, 'jobs' => time() - 20 * MINUTE_IN_SECONDS ] );
	Maintenance::purge_if_overdue();
	same( [ null, 0 ], [ job_row( $id ), $GLOBALS['swept'] ], 'the fifteen minutes ended; the rest of the cleanup keeps its two hours' );
	update_option( Maintenance::LAST_RUN, [ 'purge' => time() - 3 * HOUR_IN_SECONDS ] );
	Maintenance::purge_if_overdue();
	same( 1, $GLOBALS['swept'], 'expired limits and single-use marks leave with the rest' );
	( new Maintenance() )->run();
	same( 2, $GLOBALS['swept'], 'and with the hourly task' );
} );

/* ------------------------------------------------------------ the REST API */

$api = new Rest_Api();
/** Someone signed in, as a request of theirs sees the session. */
$enter = static function ( string $upn, array $roles, string $account = OID ): array {
	Session::create( TENANT, $account, $upn, 'Pessoa', array_map( static fn( $id ) => [ 'id' => $id, 'name' => 'Role' ], $roles ) );
	Session::reset_cache();
	same( '', Delegated::accept( 'graph', token( [ 'oid' => $account ] ), TENANT, $account, APP_ID ), 'token' );
	return Session::current();
};
/** The answer WordPress makes of an error of a route, and then hands to the filters. */
$sent = static function ( WP_Error $error, string $route = 'jobs' ) use ( $api ): WP_REST_Response {
	$request  = new class( '/' . Rest_Api::NS . '/' . $route ) {
		public function __construct( private string $route ) {}
		public function get_route(): string { return $this->route; }
	};
	$response = new WP_REST_Response( [ 'code' => $error->get_error_code(), 'message' => $error->get_error_message(), 'data' => $error->get_error_data() ], (int) $error->get_error_data()['status'] );
	return $api->retry_after( $response, null, $request );
};

test( 'an answer that asks to wait says for how long where the browser reads it', function () use ( $api, $enter, $sent ) {
	graph( [] );
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_jobs' );
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	for ( $i = 0; $i < Jobs::MAX_ACTIVE; $i++ ) {
		ok( $api->start_report( new WP_REST_Request( [ 'type' => 'guests' ] ) ) instanceof WP_REST_Response );
	}
	$full = $api->start_report( new WP_REST_Request( [ 'type' => 'guests' ] ) );
	same( [ 'j365_error', 429, 10, 'explained' ], [ $full->get_error_code(), $full->get_error_data()['status'], $full->get_error_data()['retry_after'], $full->get_error_data()['failure']['kind'] ] );
	same( [ 'Retry-After' => '10' ], $sent( $full )->headers );
	same( [ 'Retry-After' => '30' ], $sent( new WP_Error( 'j365_rate', 'Limite de requisições excedido.', [ 'status' => 429, 'retry_after' => 30 ] ) )->headers );
	same( [ 'Retry-After' => (string) DAY_IN_SECONDS ], $sent( new WP_Error( 'j365_busy', 'x', [ 'status' => 503, 'retry_after' => 9999999 ] ) )->headers, 'never longer than a day' );
	same( [], $sent( new WP_Error( 'j365_error', 'x', [ 'status' => 400 ] ) )->headers, 'only an answer that asks to wait' );
	// Answers of other plugins, and those that are not a list of fields, are left as they are.
	$other = new class() {
		public function get_route(): string { return '/wp/v2/posts'; }
	};
	same( [], $api->retry_after( new WP_REST_Response( [ 'data' => [ 'retry_after' => 30 ] ], 429 ), null, $other )->headers );
	same( [], $sent( new WP_Error( 'x', 'x', [ 'status' => 429, 'retry_after' => 'soon' ] ) )->headers );
	$GLOBALS['wpdb']->query( 'DELETE FROM wp_j365_jobs' );
} );

test( 'a failure inside the portal is not shown as it came', function () use ( $api, $enter ) {
	graph( [] );
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$job = $api->start_report( new WP_REST_Request( [ 'type' => 'guests' ] ) )->get_data()['job'];
	$GLOBALS['wpdb']->before = static function ( string $sql ) {
		if ( str_contains( $sql, 'DELETE FROM wp_j365_jobs WHERE job_id' ) ) {
			$GLOBALS['wpdb']->before = null;
			throw new TypeError( 'Jobs::x(): Argument #1 must be of type array, called in /var/www/html/wp-content/plugins/portal/includes/class-jobs.php on line 9' );
		}
	};
	$GLOBALS['events'] = [];
	$answer = $api->discard_report_job( new WP_REST_Request( [ 'id' => $job['job_id'] ] ) );
	same( [ 'j365_error', 500 ], [ $answer->get_error_code(), $answer->get_error_data()['status'] ] );
	same( 'O portal encontrou um erro ao atender este pedido. Tente novamente; se repetir, informe o horário ao operador do portal.', $answer->get_error_message() );
	same( [ 'request_error', 'TypeError' ], [ $GLOBALS['events'][0][0], $GLOBALS['events'][0][1]['class'] ], 'whoever listens to the events gets the class and the line' );
	$log = logged( 'request_error' );
	same( [ 1, 'TypeError', 1 ], [ count( $log ), $log[0]['class'], preg_match( '/^test-cor\.php:\d+$/', $log[0]['where'] ) ], 'and the operator finds them in the audit, by the time the person tells' );
	ok( ! str_contains( json_encode( [ $answer, $GLOBALS['events'], $GLOBALS['wpdb']->get_results( "SELECT * FROM wp_j365_audit WHERE action = 'request_error'" ) ] ), '/var/www' ) );
	// What the portal wrote for the user still arrives as written.
	$answer = $api->start_report( new WP_REST_Request( [ 'type' => 'guests', 'request_id' => 'not a uuid' ] ) );
	same( [ 400, 'Identificador de solicitação inválido.', [ 'kind' => 'explained' ] ], [ $answer->get_error_data()['status'], $answer->get_error_message(), $answer->get_error_data()['failure'] ] );
} );

test( 'a refusal of Microsoft outside a report does not end the session on the screen', function () use ( $api, $enter ) {
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$add = static fn() => $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'carla@contoso.example' ], 'extra_access' => [ 'areas' => [ 'devices' ] ] ] ) );
	graph( [ '/v1.0/users' => http( 401, [ 'error' => [ 'code' => 'Unauthorized', 'message' => 'no' ] ] ) ] );
	$answer = $add();
	same( [ 'j365_error', 424, 'authorization' ], [ $answer->get_error_code(), $answer->get_error_data()['status'], $answer->get_error_data()['failure']['kind'] ], 'a 401 of the portal itself is what sends the browser to the sign-in page' );
	graph( [ '/v1.0/users' => http( 401, [ 'error' => [ 'code' => 'InvalidAuthenticationToken', 'message' => 'no' ] ] ) ] );
	$answer = $add();
	same( [ 'j365_token', 401 ], [ $answer->get_error_code(), $answer->get_error_data()['status'] ], 'the browser renews the token and repeats the call' );
} );

test( 'a refused report is written down when it exists, and a person who insists does not fill the log', function () use ( $api, $enter ) {
	graph( [] );
	$account = guid( 'bruno@contoso.example' );
	$list    = Access::change( Tenant_Repository::get( TENANT ), [ 'add' => [ [ 'oid' => $account, 'upn' => 'bruno@contoso.example', 'guest' => false ] ], 'profile' => [ 'areas' => [ 'devices' ] ] ] );
	Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $list['extra_users'], 'extra_access' => $list['extra_access'] ] );
	$enter( 'bruno@contoso.example', [], $account );
	same( 'j365_outside_profile', $api->start_report( new WP_REST_Request( [ 'type' => 'no_such_report' ] ) )->get_error_code() );
	same( [], logged( 'report_denied' ), 'a name that is no report' );
	for ( $i = 0; $i < 25; $i++ ) {
		same( 'j365_outside_profile', $api->start_report( new WP_REST_Request( [ 'type' => 'licensing' ] ) )->get_error_code() );
	}
	same( 20, count( logged( 'report_denied' ) ) );
	same( [ 'report' => 'licensing' ], logged( 'report_denied' )[0] );
} );

test( 'a report that lists rows says how many, even when it does not count them itself', function () {
	same( 7, Jobs::row_count( [ '_meta' => [ 'rows' => 7 ], 'rows' => [ 1, 2 ] ] ), 'what the report says comes first' );
	same( 2, Jobs::row_count( [ 'rows' => [ [ 'id' => 'a' ], [ 'id' => 'b' ] ], 'summary' => [] ] ) );
	same( 0, Jobs::row_count( [ 'rows' => [] ] ), 'an empty list is a zero that was said' );
	same( null, Jobs::row_count( [ 'summary' => [ 'total' => 3 ] ] ), 'no list: not said' );
	same( null, Jobs::row_count( [ 'rows' => [ 'windows' => [], 'ios' => [] ] ] ), 'groups by name are not a list of rows' );
} );

test( 'a result that is no longer there says what happened to it, instead of sending the person to the operator', function () use ( $api, $enter ) {
	$enter( 'ana@contoso.example', [ GLOBAL_ADMIN ] );
	$gone = $api->job_result( new WP_REST_Request( [ 'id' => guid( 'delivered to another tab' ) ] ) );
	same( [ 'j365_not_ready', 404, [ 'kind' => 'explained' ] ], [ $gone->get_error_code(), $gone->get_error_data()['status'], $gone->get_error_data()['failure'] ?? null ] );
	same( 'O resultado já foi entregue a outra aba, foi descartado ou expirou. Gere o relatório novamente.', $gone->get_error_message() );
} );
