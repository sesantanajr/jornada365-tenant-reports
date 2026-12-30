<?php
/** The job engine: pauses of Microsoft Graph, workers that die and the delivery to the browser. */
require __DIR__ . '/lib.php';
use J365TP\{Installer, Jobs, Stored_Result};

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
/** Another request comes first, right before the write that contains the text. */
function before( string $text, callable $then ): void {
	$GLOBALS['wpdb']->before = static function ( string $sql ) use ( $text, $then ) {
		if ( str_contains( $sql, $text ) ) {
			$GLOBALS['wpdb']->before = null;
			$then();
		}
	};
}
function next_second(): void {
	for ( $now = time(); time() === $now; ) {
		usleep( 2000 );
	}
}
/** 90 seconds went by and the job is somebody else's now, or was closed. */
function taken( string $id, string $status ): void { set_job( $id, [ 'status' => $status, 'state' => 'theirs', 'updated_at' => long_ago( -5 ) ] ); }
/** The job after its process, a real one, ran out of memory. */
function crash( string $taken = '' ): array {
	$file = sys_get_temp_dir() . '/j365tp-test-' . getmypid() . '.sqlite';
	$ini  = php_ini_loaded_file();
	exec( escapeshellarg( PHP_BINARY ) . ( $ini ? ' -c ' . escapeshellarg( $ini ) : '' ) . ' ' . escapeshellarg( __FILE__ ) . ' crash ' . escapeshellarg( $file ) . " $taken 2>&1", $out, $code );
	ok( str_contains( implode( "\n", $out ), 'Allowed memory size' ), 'the child died: ' . implode( ' ', array_slice( $out, -3 ) ) );
	$GLOBALS['child_said'] = 'PHP ' . PHP_VERSION . ', exit ' . $code . ', the child said: ' . implode( ' | ', array_slice( $out, -12 ) );
	$row = ( new Test_Database( $file ) )->get_row( 'SELECT * FROM wp_j365_jobs' );
	@unlink( $file );
	return $row;
}
$GLOBALS['events'] = [];
add_action( 'j365tp_event', static function ( $event, $data ) { $GLOBALS['events'][] = [ $event, $data ]; }, 10, 2 );

if ( 'crash' === ( $argv[1] ?? '' ) ) { // child process of the test about fatal errors
	$GLOBALS['wpdb']    = new Test_Database( $argv[2] );
	$GLOBALS['results'] = null;
	ini_set( 'memory_limit', '64M' );
	graph( [ '/v1.0/users' => static function () use ( &$id, $argv ) {
		if ( isset( $argv[3] ) ) {
			taken( $id, $argv[3] );
		}
		$hog = [];
		while ( true ) {
			$hog[] = str_repeat( 'x', 100000 );
		}
	} ] );
	$id = start( 'guests' );
	register_shutdown_function( static function () {
		fwrite( STDERR, "\n[first] used=" . memory_get_usage() . ' real=' . memory_get_usage( true ) . ' limit=' . ini_get( 'memory_limit' ) . ' display=' . ini_get( 'display_errors' ) . ' ob=' . ob_get_level() . ' last=' . substr( (string) ( error_get_last()['message'] ?? 'none' ), 0, 30 ) );
		register_shutdown_function( static function () {
			fwrite( STDERR, "\n[last] used=" . memory_get_usage() . ' real=' . memory_get_usage( true ) . ' row=' . json_encode( $GLOBALS['wpdb']->get_row( 'SELECT status, cache_key, updated_at FROM wp_j365_jobs' ) ) );
		} );
	} );
	Jobs::run( $id, session() );
	exit;
}

test( 'a report read in pages, with pauses of Microsoft Graph, has every row once', function () {
	$refused = 0;
	graph( [
		'page=3' => static function () use ( &$refused ) {
			return $refused++ ? [ 'value' => users( 1000, 3 ) ] : http( 429, [ 'error' => [ 'code' => 'TooManyRequests', 'message' => 'slow down' ] ], [ 'retry-after' => '7' ] );
		},
		'page=2'      => [ 'value' => users( 500, 500 ), '@odata.nextLink' => 'https://graph.microsoft.com/v1.0/users?page=3' ],
		'/v1.0/users' => [ 'value' => users( 0, 500 ), '@odata.nextLink' => 'https://graph.microsoft.com/v1.0/users?page=2' ],
	] );
	$GLOBALS['waits'] = [];
	$id = start( 'guests' );
	same( 'done', finish( $id )['status'] );
	same( [ [ 7, 'throttled' ] ], $GLOBALS['waits'], 'waits as long as Microsoft asked' );
	$rows = Jobs::result( $id, session() )->jsonSerialize()['rows'];
	same( [ 1003, 1003 ], [ count( $rows ), count( array_unique( array_column( $rows, 'id' ) ) ) ] );
} );

test( 'a pause in the middle of a step starts the step again, without repeated rows', function () {
	$calls = 0;
	graph( [
		'/appRoleAssignedTo' => [ 'value' => [] ],
		"(appId='" => static function () use ( &$calls ) {
			return 1 === ++$calls ? http( 503, [ 'error' => [ 'code' => 'ServiceUnavailable', 'message' => 'later' ] ], [ 'retry-after' => '2' ] ) : [ 'id' => guid( 'api' ), 'appRoles' => [] ];
		},
		'/v1.0/servicePrincipals' => [ 'value' => array_map( static fn( $i ) => [ 'id' => guid( "sp$i" ), 'displayName' => "App $i", 'accountEnabled' => true ], range( 1, 40 ) ) ],
	] );
	$id = start( 'appsec' );
	same( 'done', finish( $id )['status'] );
	same( 40, Jobs::result( $id, session() )->jsonSerialize()['summary']['enterpriseApps'] );
} );

test( 'a step whose worker vanished runs once more; the second time the user is told', function () {
	graph( [ '/v1.0/users' => [ 'value' => users( 0, 3 ) ] ] );
	$id = start( 'guests' );
	set_job( $id, [ 'status' => 'running', 'updated_at' => long_ago( 30 ) ] );
	same( 'running', Jobs::run( $id, session() )['status'], 'still somebody else\'s' );
	set_job( $id, [ 'updated_at' => long_ago( 120 ) ] );
	same( 'done', Jobs::run( $id, session() )['status'] );

	$id = start( 'guests' );
	set_job( $id, [ 'status' => 'running', 'cache_key' => 'retry', 'updated_at' => long_ago( 120 ) ] );
	$view = Jobs::run( $id, session() );
	same( 'error', $view['status'] );
	ok( str_contains( $view['message'], 'interrompeu' ), $view['message'] );
	same( [ 'error', null ], [ job_row( $id )['status'], job_row( $id )['state'] ] );
	same( [ 'job_crash', 'killed' ], [ end( $GLOBALS['events'] )[0], end( $GLOBALS['events'] )[1]['reason'] ] );
} );

test( 'out of memory: the user reads why, and no data stays behind', function () {
	$row = crash();
	same( [ 'error', null ], [ $row['status'], null === $row['state'] ? null : 'kept' ], $GLOBALS['child_said'] );
	ok( str_contains( $row['message'], 'sem memória' ) && str_contains( $row['message'], '64M' ), $row['message'] );
} );

test( 'a worker that dies late does not touch the job of the next one', function () {
	foreach ( [ 'running', 'done' ] as $status ) {
		$row = crash( $status );
		same( [ $status, 'theirs' ], [ $row['status'], $row['state'] ] );
	}
} );

test( 'a worker that ends late only saves a finished report', function () {
	$error = static fn( int $status, array $headers = [] ) => http( $status, [ 'error' => [ 'code' => 'Test', 'message' => 'no' ] ], $headers );
	$cases = [
		'progress' => [ $error( 400 ), 'running' ], // tries again without a field of the paid plan
		'pause'    => [ $error( 429, [ 'retry-after' => '7' ] ), 'done' ],
		'token'    => [ $error( 401 ), 'running' ],
		'error'    => [ $error( 404 ), 'done' ],
	];
	foreach ( $cases + [ 'report' => [ [ 'value' => users( 0, 3 ) ], 'error' ] ] as $what => [ $answer, $status ] ) {
		graph( [ '/v1.0/users' => static function () use ( &$id, $answer, $status ) {
			taken( $id, $status );
			return $answer;
		} ] );
		$id = start( 'guests' );
		try {
			Jobs::run( $id, session() );
		} catch ( J365TP\Graph_Exception $e ) {
			same( 'j365_token', $e->graph_code() );
		}
		$got[ $what ] = [ job_row( $id )['status'], 'theirs' === job_row( $id )['state'] ? 'theirs' : 'mine' ];
		Jobs::discard_report( $id, session() );
	}
	same( array_map( static fn( $case ) => [ $case[1], 'theirs' ], $cases ) + [ 'report' => [ 'done', 'mine' ] ], $got );
} );

test( 'a report saved while a poll was giving it up is delivered', function () {
	graph( [ '/v1.0/users' => [ 'value' => users( 0, 3 ) ] ] );
	$id = start( 'guests' );
	finish( $id );
	$saved = job_row( $id );
	set_job( $id, [ 'status' => 'running', 'cache_key' => 'retry', 'updated_at' => long_ago( 120 ) ] );
	$GLOBALS['events'] = [];
	before( "= 'error'", static fn() => set_job( $id, $saved ) );
	same( 'done', Jobs::run( $id, session() )['status'] );
	same( 3, count( Jobs::result( $id, session() )->jsonSerialize()['rows'] ) );
	same( [], $GLOBALS['events'], 'nothing crashed' );
} );

test( 'the second try is not skipped when the clock ticks during the check', function () {
	graph( [ '/v1.0/users' => [ 'value' => users( 0, 3 ) ] ] );
	$id = start( 'guests' );
	next_second();
	set_job( $id, [ 'status' => 'running', 'updated_at' => long_ago( 90 ) ] );
	before( 'cache_key = CASE', 'next_second' );
	same( 'running', Jobs::run( $id, session() )['status'], 'not due yet' );
	same( 'done', Jobs::run( $id, session() )['status'], 'due now' );
} );

test( 'the result stays until the browser confirms it', function () {
	graph( [ '/v1.0/users' => [ 'value' => users( 0, 1200 ) ] ] );
	$id    = start( 'guests' );
	finish( $id );
	$first = Jobs::result( $id, session() );
	ok( $first instanceof Stored_Result );
	ob_start();
	$first->send();
	$sent = json_decode( ob_get_clean(), true );
	same( 1200, count( $sent['rows'] ) );
	same( $sent, Jobs::result( $id, session() )->jsonSerialize(), 'the connection dropped: ask again' );
	same( null, Jobs::result( $id, session( 'somebody else' ) ), 'only for the session that asked for it' );
	ok( Jobs::discard_report( $id, session() ) );
	same( [ null, null ], [ Jobs::result( $id, session() ), job_row( $id ) ] );
} );

test( 'an error that names somebody is kept sealed', function () {
	graph( [ '/v1.0/users' => http( 400, [ 'error' => [ 'code' => 'BadRequest', 'message' => 'Object of maria.silva@contoso.example is not valid' ] ] ) ] );
	$before = count( $GLOBALS['events'] );
	$id   = start( 'guests' );
	$view = finish( $id );
	same( 'error', $view['status'] );
	ok( str_contains( $view['message'], 'maria.silva' ), 'the user sees the reason' );
	ok( ! str_contains( json_encode( job_row( $id ) ), 'maria' ), 'the database does not' );
	$event = end( $GLOBALS['events'] );
	ok( ! str_contains( json_encode( $GLOBALS['events'] ), 'maria' ), 'neither do the events' );
	ok( ! str_contains( json_encode( $GLOBALS['wpdb']->get_results( 'SELECT * FROM wp_j365_audit' ) ), 'maria' ), 'nor the audit' );
	same( [ 'job_step', 'error' ], [ $event[0], $event[1]['status'] ] );
	$mine = array_slice( $GLOBALS['events'], $before );
	same( [ 'job_start', 'job_step', 'job_error' ], array_values( array_unique( array_column( $mine, 0 ) ) ) );
	same( [ substr( hash( 'sha256', $id ), 0, 12 ) ], array_values( array_unique( array_column( array_column( $mine, 1 ), 'run' ) ) ), 'one code puts the events of a report together' );
} );

test( 'an update drops the reports kept in the old format and leaves the actions', function () {
	graph( [] );
	$read = start( 'guests' );
	$GLOBALS['wpdb']->insert( 'wp_j365_jobs', [ 'job_id' => 'action', 'job_type' => 'act_sync', 'status' => 'running', 'updated_at' => long_ago( 5 ), 'created_at' => long_ago( 5 ) ] );
	Installer::migrate_settings();
	same( [ null, 'running' ], [ job_row( $read ), job_row( 'action' )['status'] ] );
} );
