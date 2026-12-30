<?php
require __DIR__ . '/lib.php';
use J365TP\Report;
use J365TP\Telemetry;

const RUN = 'aaaaaaaaaaaa';
clean();

test( 'a call of the portal is registered with the line that asked for it', function () {
	$GLOBALS['answers'] = [ '/v1.0/users' => [ 200, [ 'value' => [ [ 'mail' => 'maria.silva@contoso.example' ] ] ] ] ];
	Report::ask( 'https://graph.microsoft.com/v1.0/users/maria.silva@contoso.example?$search=segredo' );
	Report::ask( 'https://graph.microsoft.com/v1.0/users/11111111-2222-3333-4444-555555555555' );
	$seen = occurrences( [ 'graph' ] );
	same( [ 'graph | GET graph /v1.0/users/{…} | 200' ], array_keys( $seen ) );
	$row = $seen['graph | GET graph /v1.0/users/{…} | 200'];
	same( 2, $row['hits'], 'the same call is one row' );
	same( [ 'source' => 'includes/class-report.php:6' ], $row['detail'] );
	no_secrets( everything_stored() );
} );

test( 'calls of other plugins and calls to other services are not registered', function () {
	clean();
	$GLOBALS['answers'] = [ 'https://' => [ 200, '{}' ] ];
	wp_remote_get( 'https://graph.microsoft.com/v1.0/users' );
	Report::ask( 'https://contoso.example/api' );
	same( [], occurrences() );
} );

test( 'a refusal carries what the support of Microsoft asks for, and nothing else', function () {
	clean();
	$GLOBALS['answers'] = [
		'/groups' => [ 429, [ 'error' => [ 'code' => 'TooManyRequests', 'message' => 'maria' ] ], [ 'Retry-After' => '17', 'request-id' => 'abcdefab-1234-1234-1234-abcdefabcdef' ] ],
		'/devices' => [ 503, '<html>maria</html>', [ 'request-id' => 'maria', 'Retry-After' => 'maria' ] ],
		'/token'  => [ 400, [ 'error' => 'invalid_grant', 'error_description' => 'AADSTS50173: maria' ] ],
		'/domains' => new WP_Error( 'http_request_failed', 'cURL error 28: maria' ),
	];
	foreach ( [ 'https://graph.microsoft.com/v1.0/groups', 'https://graph.microsoft.com/v1.0/devices', 'https://login.microsoftonline.com/contoso.example/oauth2/v2.0/token', 'https://graph.microsoft.com/v1.0/domains' ] as $url ) {
		Report::ask( $url, [ 'method' => 'POST', 'body' => 'refresh_token=segredo' ] );
	}
	$seen = occurrences( [ 'graph' ] );
	same( [ 'request_id' => 'abcdefab-1234-1234-1234-abcdefabcdef', 'retry_after' => 17 ], array_slice( $seen['graph | POST graph /v1.0/groups | 429 TooManyRequests']['detail'], 1 ) );
	same( [ 'source' ], array_keys( $seen['graph | POST graph /v1.0/devices | 503']['detail'] ) );
	ok( isset( $seen['graph | POST login /{…}/oauth2/v2.0/token | 400 invalid_grant AADSTS50173'], $seen['graph | POST graph /v1.0/domains | cURL 28'] ), show( array_keys( $seen ) ) );
	no_secrets( everything_stored() );
} );

test( 'refusals inside a batch are counted, although the batch answers 200', function () {
	clean();
	$GLOBALS['answers'] = [ '$batch' => [ 200, [ 'responses' => [ [ 'id' => '1', 'status' => 200, 'body' => [ 'value' => [ 'maria' ] ] ], [ 'id' => '2', 'status' => 429 ], [ 'id' => '3', 'status' => 429 ], [ 'id' => '4', 'status' => 403 ] ] ] ] ];
	Telemetry::emit( 'job_start', [ 'report' => 'groups', 'run' => RUN ] );
	Report::ask( 'https://graph.microsoft.com/v1.0/$batch', [ 'method' => 'POST' ] );
	Telemetry::emit( 'job_step', [ 'report' => 'groups', 'run' => RUN, 'status' => 'running', 'ms' => 40, 'peak_mb' => 12, 'pages' => 1 ] );
	$seen = occurrences( [ 'graph' ] );
	same( 2, $seen['graph | POST graph /v1.0/$batch | 429 em lote']['hits'] );
	same( 1, $seen['graph | POST graph /v1.0/$batch | 403 em lote']['hits'] );
	same( [ 1, 2 ], [ runs()[0]['calls'], runs()[0]['throttled'] ] );
	$calls = J365TD\Evidence::microsoft( 7 );
	same( [ 1, 2, 3 ], [ $calls[0]['calls'], $calls[0]['throttled'], $calls[0]['failed'] ], 'parts of a batch are not calls' );
	no_secrets( everything_stored() );
} );

test( 'a report adds up its steps and its calls', function () {
	clean();
	$GLOBALS['answers'] = [ '/users' => [ 200, '{}' ], '/risky' => [ 403, '{}' ], '/branding' => [ 404, '{}' ] ];
	Telemetry::emit( 'job_start', [ 'report' => 'identity', 'run' => RUN ] );
	foreach ( [ [ 100, 30, 2 ], [ 250, 44, 5 ], [ 50, 41, 7 ] ] as [ $ms, $mb, $pages ] ) {
		Report::ask( 'https://graph.microsoft.com/v1.0/users' );
		Report::ask( 'https://graph.microsoft.com/v1.0/organization/x/branding' );
		Telemetry::emit( 'job_step', [ 'report' => 'identity', 'run' => RUN, 'status' => 'running', 'ms' => $ms, 'peak_mb' => $mb, 'pages' => $pages ] );
		J365TD\Store::flush(); // each step is a request of its own
	}
	same( 'running', runs()[0]['outcome'] );
	Report::ask( 'https://graph.microsoft.com/v1.0/riskyUsers' );
	$GLOBALS['answers']['/risky'] = [ 403, '{}' ];
	Telemetry::emit( 'job_step', [ 'report' => 'identity', 'run' => RUN, 'status' => 'done', 'ms' => 10, 'peak_mb' => 20, 'pages' => 8 ] );
	Telemetry::emit( 'job_done', [ 'report' => 'identity', 'run' => RUN, 'rows' => 37150, 'seconds' => 90 ] );
	$r = runs()[0];
	same( [ 'done', 4, 8, 37150, 7, 1, 410, 44, '2.1.0' ], [ $r['outcome'], $r['steps'], $r['pages'], $r['rows'], $r['calls'], $r['failed_calls'], $r['work_ms'], $r['peak_mb'], $r['version'] ] );
} );

test( 'a report that does not say how many rows it has is not said to have none', function () {
	clean();
	// The real portal announces "rows" as null for a report that is not one list, such as the managed apps.
	foreach ( [ 'managed_apps' => [ RUN, null ], 'groups' => [ 'bbbbbbbbbbbb', 0 ], 'mfa' => [ 'cccccccccccc', '12' ] ] as $report => [ $run, $rows ] ) {
		Telemetry::emit( 'job_start', [ 'report' => $report, 'run' => $run ] );
		J365TD\Store::flush(); // the end comes in another request
		Telemetry::emit( 'job_done', [ 'report' => $report, 'run' => $run, 'rows' => $rows, 'seconds' => 3 ] );
	}
	Telemetry::emit( 'job_start', [ 'report' => 'devices', 'run' => 'dddddddddddd' ] );
	Telemetry::emit( 'job_error', [ 'report' => 'devices', 'run' => 'dddddddddddd', 'kind' => 'access', 'status' => 403, 'code' => 'Forbidden' ] );
	$expected = [ 'devices' => null, 'groups' => 0, 'managed_apps' => null, 'mfa' => 12 ];
	$rows     = array_column( runs(), 'rows', 'report' );
	$largest  = array_column( J365TD\Store::by_report( 7 ), 'max_rows', 'report' );
	ksort( $rows );
	ksort( $largest );
	same( $expected, $rows, 'of each report' );
	same( $expected, $largest, 'the largest of each type' );
	same( [ 'done', 'done', 'done', 'error' ], [ runs( 'managed_apps' )[0]['outcome'], runs( 'groups' )[0]['outcome'], runs( 'mfa' )[0]['outcome'], runs( 'devices' )[0]['outcome'] ] );
} );

test( 'failures of reports, of the browser and of the maintenance', function () {
	clean();
	Telemetry::emit( 'job_error', [ 'report' => 'risk', 'run' => RUN, 'kind' => 'license', 'status' => 403, 'code' => 'Authentication_RequestFromNonPremiumTenantOrB2CTenant' ] );
	Telemetry::emit( 'job_error', [ 'report' => 'usage', 'run' => 'bbbbbbbbbbbb', 'class' => 'J365TP\\Graph\\TypeError', 'where' => 'class-usage.php:60' ] );
	Telemetry::emit( 'job_crash', [ 'report' => 'devices', 'run' => 'cccccccccccc', 'reason' => 'memory', 'limit' => '128M' ] );
	Telemetry::emit( 'client_error', [ 'class' => 'TypeError', 'where' => 'portal.js:120:15', 'view' => 'users' ] );
	Telemetry::emit( 'maintenance_error', [ 'step' => 'brand', 'class' => 'Error', 'where' => 'class-brand.php:9' ] );
	Telemetry::emit( 'request_error', [ 'class' => 'J365TP\\Reports\\TypeError', 'where' => 'class-rest-api.php:412' ] );
	$seen = array_keys( occurrences() );
	sort( $seen );
	same( [
		'cron | brand | Error class-brand.php:9',
		'job | devices | interrompido memory',
		'job | risk | 403 Authentication_RequestFromNonPremiumTenantOrB2CTenant',
		'job | usage | TypeError class-usage.php:60',
		'js | portal.js:120:15 | TypeError',
		'request | class-rest-api.php:412 | TypeError',
	], $seen );
	same( [ 'crash' => 'memory', 'error' => 'TypeError class-usage.php:60' ], array_column( array_filter( runs(), static fn( $r ) => 'risk' !== $r['report'] ), 'code', 'outcome' ) );
	foreach ( J365TD\Evidence::failures( 7 ) as $f ) {
		ok( '' !== $f['meaning'] && '' !== $f['advice'], 'explained: ' . show( $f ) );
	}
} );

test( 'a report the portal ended is explained by the code of the portal, and nothing promises another attempt', function () {
	clean();
	// As the portal announces them: in front of a code of its own, the number is not an answer of Microsoft.
	$ended = [
		[ 'health', 'host_limit', 503, 'host_budget', 'hospedagem' ],
		[ 'defender', 'explained', 429, 'read_retries_exhausted', 'depois de várias tentativas' ],
		[ 'posture', 'explained', 503, 'read_retries_exhausted', 'depois de várias tentativas' ],
		[ 'identity', 'temporary', 0, 'network', 'A conexão com a Microsoft falhou' ],
		[ 'act_sync', 'temporary', 503, 'action_unconfirmed', 'não confirmou o resultado' ],
		[ 'act_archive', 'authorization', 401, 'action_token_expired', 'autoriza de novo' ],
		[ 'usage', 'temporary', 502, 'bad_redirect', 'não esperava' ],
		[ 'app_failures', 'temporary', 502, 'intune_report_schema', 'não esperava' ],
		[ 'groups', 'temporary', 503, 'UnknownError', 'O relatório foi encerrado' ],
		[ 'devices', 'temporary', 429, 'TooManyRequests', 'O relatório foi encerrado' ],
	];
	foreach ( $ended as $i => [ $report, $kind, $status, $code ] ) {
		Telemetry::emit( 'job_error', [ 'report' => $report, 'kind' => $kind, 'status' => $status, 'code' => $code, 'run' => sprintf( '%012x', $i + 1 ) ] );
	}
	J365TD\Store::flush();
	$failures = array_column( J365TD\Evidence::failures( 7 ), null, 'name' );
	same( [], array_values( array_diff( array_column( $ended, 0 ), array_keys( $failures ) ) ), 'every one is a failure of its report' );
	foreach ( $ended as [ $report, , , $code, $says ] ) {
		$text = $failures[ $report ]['meaning'] . ' ' . $failures[ $report ]['advice'];
		ok( str_contains( $text, $says ), $code . ': ' . $text );
		ok( ! preg_match( '/tenta de novo sozinho|continua sozinho|erro interno/', $text ), $code . ': ' . $text );
	}
	same( [ 'Saúde dos serviços', 'Incidentes e alertas', 'Ataque e defesa' ], [ $failures['health']['label'], $failures['defender']['label'], $failures['posture']['label'] ], 'the names the portal gives to its reports' );
	// A call that Microsoft refused is still tried again by the portal: that advice did not change.
	ok( str_starts_with( J365TD\Hints::explain( 'graph', 'GET graph /v1.0/users', '503' )[1], 'O portal tenta de novo sozinho.' ) );
	ok( str_starts_with( J365TD\Hints::explain( 'graph', 'GET graph /v1.0/users', '429 TooManyRequests' )[1], 'O portal espera e continua sozinho.' ) );
} );

test( 'strange data in an event is dropped', function () {
	clean();
	foreach ( [ 'maria.silva@contoso.example', [ 'maria' ], null, new stdClass(), '<b>maria</b>', "identity\nmaria" ] as $bad ) {
		foreach ( [ 'job_start', 'job_step', 'job_done', 'job_error', 'job_crash', 'client_error', 'maintenance_error', 'request_error', 'unknown' ] as $event ) {
			do_action( 'j365tp_event', $event, [ 'report' => $bad, 'run' => is_string( $bad ) ? $bad : 'x', 'code' => $bad, 'class' => $bad, 'where' => $bad, 'view' => $bad, 'reason' => $bad, 'limit' => $bad, 'step' => $bad, 'version' => $bad, 'ms' => $bad ] );
		}
	}
	do_action( 'j365tp_event', 'job_start', 'maria' );
	same( [], runs() );
	no_secrets( everything_stored() );
} );

test( 'a warning in the portal is registered without the data in its text, and the former handler still runs', function () {
	clean();
	$before = J365TD\Store::occurrences( 7 );
	same( [], $before );
	Report::warn( [] );
	Report::warn( [] );
	Report::quiet( [] );
	trigger_error( 'maria', E_USER_NOTICE ); // not in a file of the portal
	$seen = occurrences( [ 'php' ] );
	same( [ 'php | jornada365-tenant-portal/includes/class-report.php:9 | Warning' ], array_keys( $seen ) );
	$row = reset( $seen );
	same( [ 2, 'Undefined array key "…"' ], [ $row['hits'], $row['detail']['message'] ] );
} );

test( 'turned off, nothing is registered', function () {
	clean();
	remove_all_actions( 'j365tp_event' );
	$had = has_action( 'http_api_debug', [ J365TD\Collector::class, 'call_ended' ] );
	same( 10, $had );
	remove_action( 'http_api_debug', [ J365TD\Collector::class, 'call_ended' ] );
	update_option( 'j365td_settings', [ 'collect' => false, 'days' => 14 ] );
	J365TD\Collector::register();
	ok( ! has_action( 'j365tp_event' ) && ! has_action( 'http_api_debug', [ J365TD\Collector::class, 'call_ended' ] ) );
	delete_option( 'j365td_settings' );
} );
