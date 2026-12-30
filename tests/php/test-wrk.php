<?php
/** Scores and workloads: the Secure Score history, the mailbox actions, the names in usage reports and their files. */
require __DIR__ . '/lib.php';
use J365TP\{Delegated, Rest_Api, Session, Tenant_Repository};
use J365TP\Actions\Mailbox_Archive;
use J365TP\Reports\{Mailboxes, Secure_Score, Storage};

const GLOBAL_ADMIN = '62e90394-69f5-4237-9190-012177145e10';

Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );
/** A Global Administrator signed in, with the tokens this request carries (none for Exchange unless asked). */
$admin = static function ( string $scopes = 'Directory.Read.All ReportSettings.ReadWrite.All', bool $exchange = false, array $roles = [ GLOBAL_ADMIN ] ): array {
	Session::create( TENANT, OID, 'admin@contoso.example', 'Pessoa', array_map( static fn( $id ) => [ 'id' => $id, 'name' => 'Role' ], $roles ) );
	Session::reset_cache();
	Delegated::capture( TENANT, OID, APP_ID ); // forgets the tokens of the test before
	same( '', Delegated::accept( 'graph', token( [ 'scp' => $scopes ] ), TENANT, OID, APP_ID ), 'token' );
	if ( $exchange ) {
		same( '', Delegated::accept( 'exo', token( [ 'aud' => 'https://outlook.office365.com', 'scp' => 'Exchange.Manage' ] ), TENANT, OID, APP_ID ), 'Exchange token' );
	}
	return Session::current();
};
/** The calls made to one address of Microsoft. */
$asked = static fn( string $part ): array => array_values( array_filter( $GLOBALS['calls'], static fn( $call ) => str_contains( $call, $part ) ) );

/* ------------------------------------------------------------------ Secure Score */

/**
 * Secure Score as Microsoft keeps it: one snapshot a day, newest first, read with $top and $skip.
 * $older answers the pages after the first one, when a test wants them to fail.
 */
$scores = static function ( int $days, $older = null ): Closure {
	$all = [];
	for ( $i = 0; $i < $days; $i++ ) {
		$day   = gmdate( 'Y-m-d', time() - $i * DAY_IN_SECONDS );
		$all[] = [
			'id' => TENANT . '_' . $day, 'createdDateTime' => $day . 'T00:00:00Z', 'currentScore' => 300 - $i, 'maxScore' => 400, 'activeUserCount' => 10, 'licensedUserCount' => 12,
			'controlScores' => [ [ 'controlName' => 'MFARegistrationV2', 'controlCategory' => 'Identity', 'score' => 3, 'description' => '<p>Register</p>' ] ],
		];
	}
	return static function ( string $url ) use ( $all, $older ) {
		parse_str( (string) parse_url( $url, PHP_URL_QUERY ), $q );
		$skip = (int) ( $q['$skip'] ?? 0 );
		if ( $skip > 0 && null !== $older ) {
			return $older;
		}
		return [ 'value' => array_slice( $all, $skip, (int) ( $q['$top'] ?? 100 ) ) ];
	};
};
$profiles = [ 'value' => [ [ 'id' => 'MFARegistrationV2', 'title' => 'MFA for all', 'controlCategory' => 'Identity', 'maxScore' => 9, 'remediation' => '<p>Open <a href="https://entra.microsoft.com">Entra</a> and require it.</p>', 'userImpact' => 'Low' ] ] ];
$incomplete = 'Histórico do Secure Score incompleto';

test( 'Secure Score: the trend covers the days Microsoft keeps, in pages no larger than the first', function () use ( $scores, $profiles, $asked ) {
	graph( [ 'security/secureScores?' => $scores( 90 ), 'secureScoreControlProfiles' => $profiles ] );
	$r     = report( Secure_Score::class );
	$dates = array_map( static fn( $day ) => substr( $day['date'], 0, 10 ), $r['trend'] );
	same( 90, count( $r['trend'] ), 'every day' );
	same( [ gmdate( 'Y-m-d', time() - 89 * DAY_IN_SECONDS ), gmdate( 'Y-m-d' ) ], [ $dates[0], $dates[89] ], 'oldest first' );
	same( 90, count( array_unique( $dates ) ), 'each day once' );
	same( [ 211, 400 ], [ $r['trend'][0]['current'], $r['trend'][0]['max'] ] );
	same( [ 300, gmdate( 'Y-m-d' ) . 'T00:00:00Z', 1 ], [ (int) $r['summary']['current'], $r['summary']['date'], $r['summary']['controls'] ], 'the newest day is the score' );
	$calls = $asked( 'security/secureScores?' );
	same( 12, count( $calls ) );
	same( [], array_values( array_filter( $calls, static fn( $call ) => ! str_contains( $call, '$top=8' ) ) ), 'eight days a call, as the report always asked' );
	same( [], $r['_warnings'] );
} );

test( 'Secure Score: a short history costs no further call, and a service that ignores $skip repeats no day', function () use ( $scores, $profiles, $asked ) {
	graph( [ 'security/secureScores?' => $scores( 5 ), 'secureScoreControlProfiles' => $profiles ] );
	$r = report( Secure_Score::class );
	same( [ 5, 1 ], [ count( $r['trend'] ), count( $asked( 'security/secureScores?' ) ) ] );

	$same = $scores( 8 )( 'https://graph.microsoft.com/v1.0/security/secureScores?$top=8' );
	graph( [ 'security/secureScores?' => $same, 'secureScoreControlProfiles' => $profiles ] );
	$r = report( Secure_Score::class );
	same( [ 8, 2, [] ], [ count( $r['trend'] ), count( $asked( 'security/secureScores?' ) ), $r['_warnings'] ] );
} );

test( 'Secure Score: the older days are a chart, never the reason a report stops', function () use ( $scores, $profiles, $asked, $incomplete ) {
	// Refused: the report ends with the days it has, and says so.
	graph( [ 'security/secureScores?' => $scores( 90, http( 403, [ 'error' => [ 'code' => 'Forbidden', 'message' => 'no' ] ] ) ), 'secureScoreControlProfiles' => $profiles ] );
	$r = report( Secure_Score::class );
	same( [ 8, 1, 2 ], [ count( $r['trend'] ), count( $r['rows'] ), count( $asked( 'security/secureScores?' ) ) ] );
	same( 1, count( $r['_warnings'] ) );
	ok( str_starts_with( $r['_warnings'][0], $incomplete . ': Microsoft Graph HTTP 403' ), 'said, with what Microsoft answered: ' . $r['_warnings'][0] );

	// Asked to wait: two more tries, then the same.
	graph( [ 'security/secureScores?' => $scores( 90, http( 429, '', [ 'retry-after' => '3' ] ) ), 'secureScoreControlProfiles' => $profiles ] );
	$r = report( Secure_Score::class );
	same( [ 8, 1, 4 ], [ count( $r['trend'] ), count( $r['rows'] ), count( $asked( 'security/secureScores?' ) ) ] );
	same( 1, count( $r['_warnings'] ) );
	ok( str_starts_with( $r['_warnings'][0], $incomplete . ': ' ), 'said' );

	// A wait longer than the time these days are given is not waited at all.
	graph( [ 'security/secureScores?' => $scores( 90, http( 429, '', [ 'retry-after' => '600' ] ) ), 'secureScoreControlProfiles' => $profiles ] );
	$r = report( Secure_Score::class );
	same( [ 8, 2, 1 ], [ count( $r['trend'] ), count( $asked( 'security/secureScores?' ) ), count( $r['_warnings'] ) ] );
} );

test( 'Secure Score: the history has a time limit, and a report started before the update ends as it was', function () use ( $scores, $profiles, $asked, $incomplete ) {
	sign_in();
	$day   = [ 'date' => gmdate( 'Y-m-d' ) . 'T00:00:00Z', 'current' => 300, 'max' => 400 ];
	$saved = [ 'phase' => 1, '_warnings' => [], 'latest' => [ 'createdDateTime' => $day['date'], 'currentScore' => 300, 'maxScore' => 400 ], 'trend' => [ $day ] ];
	$step  = static function ( array $state ): array {
		$report = new Secure_Score( TENANT );
		$report->set_deadline( microtime( true ) + 20 );
		return $report->step( $state, [], microtime( true ) + 20 );
	};

	graph( [ 'security/secureScores?' => $scores( 90 ), 'secureScoreControlProfiles' => $profiles ] );
	$out = $step( $saved + [ 'trend_skip' => 8, 'trend_until' => time() - 1 ] );
	same( [ true, [] ], [ $out['done'], $asked( 'security/secureScores?' ) ], 'out of time: no further call' );
	ok( str_starts_with( $out['state']['_warnings'][0] ?? '', $incomplete . ': ' ), 'said' );

	graph( [ 'security/secureScores?' => $scores( 90 ), 'secureScoreControlProfiles' => $profiles ] );
	$out = $step( $saved ); // version 3.0.0 kept the profiles in phase 1
	same( [ true, [], [] ], [ $out['done'], $asked( 'security/secureScores?' ), $out['state']['_warnings'] ] );
	same( [ 'mfaregistrationv2' ], array_keys( $out['state']['profiles'] ) );
} );

test( 'Secure Score: the remediation is text, like the description', function () use ( $scores, $profiles ) {
	graph( [ 'security/secureScores?' => $scores( 2 ), 'secureScoreControlProfiles' => $profiles ] );
	$r = report( Secure_Score::class );
	same( [ 'Open Entra and require it.', 'Register' ], [ $r['rows'][0]['remediation'], $r['rows'][0]['description'] ] );
} );

/* ------------------------------------------------------------------ mailbox actions */

$box = static fn( string $upn ): array => [ 'upn' => $upn, 'name' => ucfirst( strtok( $upn, '@' ) ), 'eligible' => false ];
/** Exchange Online answering every cmdlet with success; $ran receives [ cmdlet, mailbox ]. */
$exchange = static function ( array &$ran ): void {
	graph( [ 'InvokeCommand' => static function ( string $url, array $args ) use ( &$ran ) {
		$input = json_decode( $args['body'], true )['CmdletInput'];
		$ran[] = [ $input['CmdletName'], $input['Parameters']['Identity'] ?? '' ];
		return [ 'value' => [] ];
	} ] );
};
/** Runs an archive action to its end, as the job does, and returns its result. */
$archive = static function ( array $session, array $params ): array {
	$action = new Mailbox_Archive( TENANT );
	$action->set_session( $session );
	$params = $action->normalize_params( $params );
	$state  = $action->initial_state( $params );
	for ( $i = 0; $i < 50; $i++ ) {
		$deadline = microtime( true ) + 20;
		$action->set_deadline( $deadline );
		$out   = $action->step( $state, $params, $deadline );
		$state = $out['state'];
		if ( $out['done'] ) {
			return $action->finalize( $state, $params );
		}
	}
	throw new RuntimeException( 'the action never finished' );
};

test( 'mailbox actions: an address of a short domain is an address', function () use ( $box ) {
	$sent = [ 'ana@x.br', 'ana@ab.br', 'ana@on.com.br', 'ana@gov.br', 'ana@empresa.com.br', 'ana@a.b.br', 'ana@up.pt', 'ana@x.co.uk', 'ana@bbc.co.uk', 'ana@hp.com', 'ana@xp.inc', "d'avila@contoso.onmicrosoft.com", 'Ana.Maria@Empresa.COM.BR' ];
	$p    = ( new Mailbox_Archive( TENANT ) )->normalize_params( [ 'op' => 'process', 'mailboxes' => array_map( $box, $sent ) ] );
	same( array_map( 'strtolower', $sent ), array_column( $p['mailboxes'], 'upn' ) );
	same( [], $p['rejected'] );
} );

test( 'mailbox actions: what is not an address is named in the result, and nothing runs on it', function () use ( $admin, $box, $exchange, $archive ) {
	$ran = [];
	$exchange( $ran );
	$bad = [ 'sem-arroba', 'ana@contoso', 'ana maria@contoso.example', '"ana"@contoso.example', '<ana@contoso.example>', 'ana@contoso.example.', 'ana@@contoso.example', '' ];
	$res = $archive( $admin( 'Directory.Read.All', true ), [ 'op' => 'process', 'mailboxes' => array_merge( [ $box( 'ana@empresa.com.br' ) ], array_map( $box, $bad ), [ $box( 'ANA@empresa.com.br' ), 'bia@x.br', [ 'upn' => [ 'x' ] ] ] ) ] );
	same( [ [ 'Start-ManagedFolderAssistant', 'ana@empresa.com.br' ], [ 'Start-ManagedFolderAssistant', 'bia@x.br' ] ], $ran, 'only the two mailboxes, once each' );
	$rows = by( $res['rows'], 'upn' );
	same( [ true, false ], [ $rows['ana@empresa.com.br']['ok'], $rows['ana@empresa.com.br']['skipped'] ] );
	foreach ( array_filter( $bad ) as $address ) {
		same( [ false, true, 'Endereço não reconhecido: nada foi executado nesta caixa.' ], [ $rows[ strip_tags( $address ) ]['ok'] ?? null, $rows[ strip_tags( $address ) ]['skipped'] ?? null, $rows[ strip_tags( $address ) ]['message'] ?? null ], $address );
	}
	same( [ 11, 2, 0, 9, 2 ], [ $res['summary']['total'], $res['summary']['ok'], $res['summary']['failed'], $res['summary']['skipped'], $res['summary']['processed'] ] );
	same( count( $res['rows'] ), $res['summary']['total'], 'the total is the lines shown' );
} );

test( 'mailbox actions: more than the ceiling is refused whole, and the ceiling itself runs whole', function () use ( $box ) {
	$many   = static fn( int $n ): array => array_map( static fn( $i ) => $box( 'caixa' . $i . '@contoso.example' ), range( 1, $n ) );
	$action = new Mailbox_Archive( TENANT );
	same( Mailbox_Archive::MAX, count( $action->normalize_params( [ 'op' => 'process', 'mailboxes' => $many( Mailbox_Archive::MAX ) ] )['mailboxes'] ) );
	$refused = '';
	try {
		$action->normalize_params( [ 'op' => 'process', 'mailboxes' => $many( Mailbox_Archive::MAX + 1 ) ] );
	} catch ( InvalidArgumentException $e ) {
		$refused = $e->getMessage();
	}
	same( 'Selecione no máximo 200 caixas de correio por execução.', $refused );
	same( 200, Mailbox_Archive::MAX );
} );

test( 'mailbox actions: the guards stay — confirmation bound to the selection, authorization, role', function () use ( $admin, $box, $exchange, $archive ) {
	$two    = [ $box( 'ana@contoso.example' ), $box( 'bia@contoso.example' ) ];
	$action = new Mailbox_Archive( TENANT );
	$throws = static function ( array $params ) use ( $action ): bool {
		try {
			$action->normalize_params( $params );
		} catch ( InvalidArgumentException $e ) {
			return true;
		}
		return false;
	};
	same( [ true, true, false ], [ $throws( [ 'op' => 'disable', 'mailboxes' => $two ] ), $throws( [ 'op' => 'disable', 'mailboxes' => $two, 'confirm' => 'disable-archive:1' ] ), $throws( [ 'op' => 'disable', 'mailboxes' => $two, 'confirm' => 'disable-archive:2' ] ) ] );
	same( [ true, false ], [ $throws( [ 'op' => 'enable', 'autoExpand' => true, 'mailboxes' => $two, 'confirm' => 'auto-expand:3' ] ), $throws( [ 'op' => 'enable', 'autoExpand' => true, 'mailboxes' => $two, 'confirm' => 'auto-expand:2' ] ) ] );
	same( [ true, true ], [ $throws( [ 'op' => 'purge', 'mailboxes' => $two ] ), $throws( [ 'op' => 'process', 'mailboxes' => [ 'nobody' ] ] ) ] );

	// Without the Exchange authorization of this request nothing is sent.
	$ran = [];
	$exchange( $ran );
	$res = $archive( $admin( 'Directory.Read.All', false ), [ 'op' => 'process', 'mailboxes' => $two ] );
	same( [ [], 'auth', 2, 0 ], [ $ran, $res['summary']['halted'], $res['summary']['skipped'], $res['summary']['ok'] ] );

	// Nor for an account whose role does not include the action.
	$res = $archive( $admin( 'Directory.Read.All', true, [ 'f2ef992c-3afb-46b9-b7cf-a126ee74c451' ] ), [ 'op' => 'process', 'mailboxes' => $two ] );
	same( [ [], 'off', 2 ], [ $ran, $res['summary']['halted'], $res['summary']['skipped'] ] );
} );

/* ------------------------------------------------------------------ names in the usage reports */

test( 'names in usage reports: a pause asked by Microsoft is answered at once', function () use ( $admin ) {
	$session = $admin();
	$sent    = [];
	graph( [ 'admin/reportSettings' => static function ( string $url, array $args ) use ( &$sent ) {
		$sent[] = $args['method'];
		return http( 429, [ 'error' => [ 'code' => 'TooManyRequests', 'message' => 'wait' ] ], [ 'retry-after' => '2' ] );
	} ] );
	$start = microtime( true );
	$out   = Rest_Api::apply_report_names( $session, false );
	ok( $out instanceof WP_Error, 'not done' );
	same( [ 'j365_busy', 503, 2 ], [ $out->get_error_code(), $out->get_error_data()['status'], $out->get_error_data()['retry_after'] ] );
	ok( microtime( true ) - $start < 1.5, 'nobody waits for the pause' );
	same( [ 'PATCH' ], $sent, 'asked once' );
	$log = json_decode( (string) $GLOBALS['wpdb']->get_var( "SELECT details FROM wp_j365_audit WHERE action = 'report_names_failed' ORDER BY id DESC LIMIT 1" ), true );
	same( [ false, 429 ], [ $log['conceal'] ?? null, $log['status'] ?? null ] );
} );

test( 'names in usage reports: the change has a deadline, and the guards stay', function () use ( $admin ) {
	$sent  = [];
	$graph = static function () use ( &$sent ): void {
		$sent = [];
		graph( [ 'admin/reportSettings' => static function ( string $url, array $args ) use ( &$sent ) {
			$sent[] = [ $args['method'], $args['timeout'] ];
			return 'PATCH' === $args['method'] ? http( 204 ) : [ 'displayConcealedNames' => true ];
		} ] );
	};
	$graph();
	same( [ 'ok' => true, 'concealed' => true ], Rest_Api::apply_report_names( $admin(), true ) );
	same( [ 'PATCH', 'GET' ], array_column( $sent, 0 ) );
	ok( $sent[0][1] <= 60 && $sent[1][1] <= 20, 'neither call holds the click: ' . json_encode( $sent ) );

	$graph();
	$out = Rest_Api::apply_report_names( $admin( 'Directory.Read.All' ), false );
	same( [ 'j365_action_auth', 428, [] ], [ $out->get_error_code(), $out->get_error_data()['status'], $sent ], 'no authorization for this setting: nothing sent' );
	$out = Rest_Api::apply_report_names( $admin( 'Directory.Read.All ReportSettings.ReadWrite.All', false, [ '29232cdf-9323-42fd-ade2-1d097af3e4de' ] ), false );
	same( [ 'j365_forbidden', 403, [] ], [ $out->get_error_code(), $out->get_error_data()['status'], $sent ], 'not a Global Administrator: nothing sent' );
} );

/* ------------------------------------------------------------------ usage report files */

/** Answers a usage report the way Microsoft does: a redirect to a CSV file. */
$download = static fn( string $name, $file ) => [ $name . '(' => http( 302, '', [ 'location' => 'https://reports.example.com/' . $name ] ), 'reports.example.com/' . $name => $file ];

test( 'usage reports: the file has the time of one piece to arrive, not what is left of the step', function () use ( $download ) {
	$timeouts = [];
	$csv      = csv(
		[ 'Report Refresh Date', 'User Principal Name', 'Display Name', 'Is Deleted', 'Last Activity Date', 'Item Count', 'Storage Used (Byte)', 'Issue Warning Quota (Byte)', 'Prohibit Send Quota (Byte)', 'Prohibit Send/Receive Quota (Byte)', 'Deleted Item Size (Byte)', 'Has Archive', 'Recipient Type' ],
		[ [ '2026-01-10', 'ana@contoso.example', 'Ana', 'False', '2026-01-09', 100, 5, 98, 99, 100, 0, 'False', 'Shared' ] ]
	);
	graph( $download( 'getMailboxUsageDetail', static function ( string $url, array $args ) use ( &$timeouts, $csv ) {
		$timeouts[] = $args['timeout'];
		return http( 200, $csv );
	} ) );
	$r = report( Mailboxes::class );
	same( [ 1, 'Shared' ], [ count( $r['rows'] ), $r['rows'][0]['type'] ] );
	same( 1, count( $timeouts ) );
	ok( $timeouts[0] >= 40 && $timeouts[0] <= 60, 'longer than a step (20 s), shorter than the lock of the job (90 s): ' . $timeouts[0] );
} );

test( 'storage: a SharePoint site keeps an identifier when Microsoft sends no address', function () use ( $download ) {
	$day   = gmdate( 'Y-m-d', time() - 2 * DAY_IN_SECONDS );
	$owner = strtoupper( md5( 'owner' ) ); // a concealed name
	$site  = static fn( string $id, string $url, string $who, int $used ) => [ $day, $id, $url, $who, 'False', $day, 5, 1, 9, 2, $used, 100, 'Group', $who, 7 ];
	graph(
		$download( 'getOneDriveUsageAccountDetail', http( 200, csv( [ 'Report Refresh Date', 'Site URL', 'Owner Display Name', 'Is Deleted', 'Last Activity Date', 'File Count', 'Active File Count', 'Storage Used (Byte)', 'Storage Allocated (Byte)', 'Owner Principal Name' ], [] ) ) )
		+ $download( 'getSharePointSiteUsageDetail', http( 200, csv(
			[ 'Report Refresh Date', 'Site Id', 'Site URL', 'Owner Display Name', 'Is Deleted', 'Last Activity Date', 'File Count', 'Active File Count', 'Page View Count', 'Visited Page Count', 'Storage Used (Byte)', 'Storage Allocated (Byte)', 'Root Web Template', 'Owner Principal Name', 'Report Period' ],
			[ $site( strtoupper( guid( 'site-a' ) ), '', $owner, 90 ), $site( '00000000-0000-0000-0000-000000000000', '', $owner, 80 ), $site( 'unknown', '', $owner, 70 ), $site( guid( 'site-d' ), 'https://contoso.example/d', 'd@contoso.example', 60 ) ]
		) ) )
	);
	$s = report( Storage::class );
	same( [ guid( 'site-a' ), '', '', guid( 'site-d' ) ], array_column( $s['sharepoint'], 'siteId' ), 'only a real identifier' );
	same( [ '', '', '', 'https://contoso.example/d' ], array_column( $s['sharepoint'], 'url' ) );
	same( [ true, 4, 0 ], [ $s['_meta']['concealed'], $s['summary']['spSites'], $s['summary']['odAccounts'] ], 'concealed, though no OneDrive account says so' );
} );

test( 'storage: a site at the most SharePoint accepts has no limit of its own, and is counted as such', function () use ( $download ) {
	$day  = gmdate( 'Y-m-d', time() - 2 * DAY_IN_SECONDS );
	$most = '27487790694400'; // 25600 GB
	$site = static fn( string $name, string $used, string $limit ) => [ $day, guid( $name ), 'https://contoso.example/' . $name, 'Owner', 'False', $day, 5, 1, 9, 2, $used, $limit, 'Group', 'o@contoso.example', 7 ];
	$read = static function ( $sharepoint ) use ( $download ) {
		graph(
			$download( 'getOneDriveUsageAccountDetail', http( 200, csv( [ 'Report Refresh Date', 'Site URL', 'Owner Display Name', 'Is Deleted', 'Last Activity Date', 'File Count', 'Active File Count', 'Storage Used (Byte)', 'Storage Allocated (Byte)', 'Owner Principal Name' ], [] ) ) )
			+ ( is_array( $sharepoint ) && isset( $sharepoint['response'] ) ? [ 'getSharePointSiteUsageDetail(' => $sharepoint ] : $download( 'getSharePointSiteUsageDetail', http( 200, csv(
				[ 'Report Refresh Date', 'Site Id', 'Site URL', 'Owner Display Name', 'Is Deleted', 'Last Activity Date', 'File Count', 'Active File Count', 'Page View Count', 'Visited Page Count', 'Storage Used (Byte)', 'Storage Allocated (Byte)', 'Root Web Template', 'Owner Principal Name', 'Report Period' ],
				$sharepoint
			) ) ) )
		);
		$r = report( Storage::class );
		return $r['summary'] + [ 'pct' => array_column( is_array( $r['sharepoint'] ) ? $r['sharepoint'] : iterator_to_array( $r['sharepoint'] ), 'pct', 'url' ) ];
	};
	$left = $read( [ $site( 'a', '1099511627776', $most ), $site( 'b', '5', $most ), $site( 'c', '95', '100' ) ] );
	same( [ 3, 1, 2 ], [ $left['spSites'], $left['spNear'], $left['spMaxed'] ], 'two sites left at the maximum; the one with a limit of its own is near it' );
	same( [ null, null, 95 ], [ $left['pct']['https://contoso.example/a'], $left['pct']['https://contoso.example/b'], $left['pct']['https://contoso.example/c'] ], 'a share of 25 TB says nothing of a site without a limit' );
	$full = $read( [ $site( 'a', '26388279066624', $most ) ] ); // 24 of the 25 TB
	same( [ 1, 96 ], [ $full['spNear'], $full['pct']['https://contoso.example/a'] ], 'until it comes near the most a site can hold' );
	$own = $read( [ $site( 'a', '5', '1099511627776' ), $site( 'b', '5', '0' ) ] );
	same( [ 2, 0, 0 ], [ $own['spSites'], $own['spNear'], $own['spMaxed'] ], 'a limit below the maximum, or none sent, is not counted' );
	$none = $read( http( 403, [ 'error' => [ 'code' => 'S2SUnauthorized', 'message' => 'Refused.' ] ] ) );
	same( [ null, null, null ], [ $none['spSites'], $none['spNear'], $none['spMaxed'] ], 'not read is not zero' );
} );

test( 'mailbox actions: the hint about Exchange RBAC is never cut, whatever the length of the answer', function () {
	$hint  = ' (verifique o RBAC do Exchange da sua conta: Recipient Management ou Organization Management)';
	$error = static fn( string $text, int $status ) => J365TP\Exchange_Client::error_message( [ 'error' => [ 'message' => $text ] ], '', $status );
	same( 'Access denied' . $hint, $error( 'Access denied', 403 ) );
	$long = $error( str_repeat( 'x', 600 ), 403 );
	same( [ 400, true ], [ mb_strlen( $long ), str_ends_with( $long, $hint ) ], 'the answer of Exchange is what gives way' );
	same( 'Acesso negado pelo Exchange Online (RBAC da sua conta).', $error( '', 403 ) );
	same( 'Mailbox not found', $error( 'Mailbox not found', 404 ), 'no hint where the role is not the cause' );
} );
