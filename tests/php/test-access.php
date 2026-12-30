<?php
/** What an additional person may open: the profile an administrator of the tenant gave their account. */
require __DIR__ . '/lib.php';
use J365TP\{Access, Action_Auth, Authorization, Crypto, Delegated, Jobs, Rest_Api, Session, Settings, Tenant_Repository};

const GLOBAL_ADMIN  = '62e90394-69f5-4237-9190-012177145e10';
const GLOBAL_READER = 'f2ef992c-3afb-46b9-b7cf-a126ee74c451';
const INTUNE_ADMIN  = '3a2c62db-5318-420d-8d74-23affee5d9d5';
const HELPDESK      = '729827e3-9c14-49f7-bb1b-9608f156bbb8';

Tenant_Repository::register_app( TENANT, APP_ID, 'object', 'owner@contoso.example', 'auto' );
$tenant = static fn(): array => Tenant_Repository::get( TENANT );
/** The ID of the account an address has in these tests. */
$oid = static fn( string $upn ): string => guid( strtolower( $upn ) );
/** The list after a change, stored as the portal stores it. An address stands for its account. */
$change = static function ( array $change ) use ( $tenant, $oid ): array {
	foreach ( (array) ( $change['add'] ?? [] ) as $i => $who ) {
		$change['add'][ $i ] = is_array( $who ) ? $who : [ 'oid' => $oid( $who ), 'upn' => $who, 'guest' => false ];
	}
	$list = Access::change( $tenant(), $change );
	Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $list['extra_users'], 'extra_access' => $list['extra_access'] ] );
	return $list['changed'];
};
/** Someone signed in, as a request of theirs sees the session: the account of the address, unless another is given. */
$enter = static function ( string $upn, array $roles = [], ?string $account = null ) use ( $oid ): array {
	$account ??= $oid( $upn );
	Session::create( TENANT, $account, $upn, 'Pessoa', array_map( static fn( $id ) => [ 'id' => $id, 'name' => 'Role' ], $roles ) );
	Session::reset_cache();
	same( '', Delegated::accept( 'graph', token( [ 'oid' => $account ] ), TENANT, $account, APP_ID ), 'token' );
	return Session::current();
};
/** An account of the tenant's directory, and the directory answering who an address is. */
$person    = static fn( string $upn, array $more = [] ): array => array_merge( [ 'id' => $oid( $upn ), 'userPrincipalName' => $upn, 'mail' => $upn, 'userType' => 'Member' ], $more );
$directory = static function ( array $people ): void {
	graph( [
		'/v1.0/users?$filter=' => static function ( string $url ) use ( $people ): array {
			preg_match( "/userPrincipalName eq '((?:[^']|'')*)' or mail eq/", $url, $m );
			$asked = str_replace( "''", "'", $m[1] ?? '' );
			return [ 'value' => array_values( array_filter( $people, static fn( $p ) => in_array( $asked, [ strtolower( $p['userPrincipalName'] ), strtolower( (string) $p['mail'] ) ], true ) ) ) ];
		},
	] );
};
/** Entra ID answering the check of an account that is enabled and holds no role. */
$entra = static function (): void {
	graph( [ '/transitiveMemberOf/' => [ 'value' => [] ], '/v1.0/users/' => [ 'accountEnabled' => true ] ] );
};
$api   = new Rest_Api();
$only  = static fn( array $areas, array $more = [] ): array => [ 'areas' => $areas ] + $more;
$today = gmdate( 'Y-m-d' );
$hints = static fn(): array => by( Access::listing( $tenant() ), 'hint' );

test( 'every report belongs to one area, and every area holds only reports', function () {
	$areas = array_merge( ...array_values( Access::AREAS ) );
	same( [], array_values( array_diff( array_keys( Jobs::registry() ), $areas ) ), 'reports of no area' );
	same( [], array_values( array_diff( $areas, array_keys( Jobs::registry() ) ) ), 'areas with something that is not a report' );
	same( count( $areas ), count( array_unique( $areas ) ), 'a report in two areas' );
} );

test( 'the list keeps a hint of each address, never the address or the ID of the account', function () use ( $change, $only, $tenant, $oid ) {
	same( 'ma•••@contoso.example', Access::hint( 'Maria.Silva@contoso.example' ) );
	same( 'a•••@contoso.example', Access::hint( 'ab@contoso.example' ) );
	same( '', Access::hint( 'no-address' ) );
	same( [ 'extra_users_add' ], $change( [ 'add' => [ 'maria.silva@contoso.example' ], 'profile' => $only( [ 'devices' ] ), 'by' => 'Admin@contoso.example' ] ) );
	$stored = (string) $GLOBALS['wpdb']->get_var( 'SELECT settings FROM wp_j365_tenants' );
	ok( ! str_contains( $stored, 'maria.silva' ) && ! str_contains( $stored, 'silva@' ) && ! str_contains( $stored, 'admin@' ), 'no address in the database' );
	ok( ! str_contains( $stored, $oid( 'maria.silva@contoso.example' ) ), 'nor the ID of the account' );
	ok( str_contains( $stored, 'ma\u2022\u2022\u2022@contoso.example' ) || str_contains( $stored, 'ma•••@contoso.example' ), 'the hint is there' );
	$entry = Access::listing( $tenant(), null, 'admin@contoso.example' )[0];
	same( [ true, false, false, 'you' ], [ $entry['bound'], $entry['guest'], $entry['legacy'], $entry['by'] ] );
	same( 'other', Access::listing( $tenant(), null, 'another.admin@contoso.example' )[0]['by'] );
} );

test( 'what is typed is an address or is refused: nothing is repaired into somebody else', function () {
	same(
		[ 'maria@contoso.example', "o'brien@contoso.example", 'eva_partner.example#ext#@contoso.onmicrosoft.example', '', '', '', '' ],
		array_map( [ Access::class, 'address' ], [ ' Maria@Contoso.example ', "O'Brien@contoso.example", 'eva_partner.example#EXT#@contoso.onmicrosoft.example', 'maria(@contoso.example', 'maria@contoso', 'not-an-address', '' ] )
	);
	same( [ '', '' ], [ Access::account_uid( 'maria@contoso.example' ), Access::account_uid( '' ) ], 'an address is never taken for the ID of an account' );
} );

test( 'a profile limits an additional person to its areas', function () use ( $enter ) {
	$access = Access::of( $enter( 'maria.silva@contoso.example' ) );
	same( [ 'list', false, [ 'devices' ], false, false ], [ $access['via'], $access['full'], $access['areas'], $access['actions'], $access['audit'] ] );
	same( [ true, true, false, false, false, false ], array_map( static fn( $t ) => Access::can_report( $access, $t ), [ 'devices', 'app_failures', 'identity', 'overview', 'act_sync', 'a_report_of_a_later_version' ] ) );
	same( [ 'devices', 'apps' ], Access::reports( $access, [ 'overview', 'identity', 'devices', 'apps', 'licensing', 'act_sync' ] ) );
} );

test( 'the access follows the account, not the address', function () use ( $enter, $oid, $tenant, $entra ) {
	// The first account was removed and its sign-in name given to somebody else.
	$newcomer = $oid( 'who got the address later' );
	same( [ 'none', [] ], array_values( array_intersect_key( Access::of( $enter( 'maria.silva@contoso.example', [], $newcomer ) ), [ 'via' => 1, 'areas' => 1 ] ) ) );
	$entra();
	same( [ false, 'role_missing' ], array_values( array_intersect_key( Authorization::evaluate( TENANT, $newcomer, 'maria.silva@contoso.example', $tenant() ), [ 'allowed' => 1, 'code' => 1 ] ) ) );
	// Maria gets a new sign-in name: she is the same account.
	$renamed = $enter( 'maria.souza@contoso.example', [], $oid( 'maria.silva@contoso.example' ) );
	same( [ 'list', [ 'devices' ] ], array_values( array_intersect_key( Access::of( $renamed ), [ 'via' => 1, 'areas' => 1 ] ) ) );
	same( true, Authorization::evaluate( TENANT, $oid( 'maria.silva@contoso.example' ), 'maria.souza@contoso.example', $tenant() )['allowed'] );
} );

test( 'a directory role the portal accepts always sees everything', function () use ( $enter ) {
	$access = Access::of( $enter( 'maria.silva@contoso.example', [ GLOBAL_READER ] ) );
	same( [ 'role', true ], [ $access['via'], $access['full'] ] );
	ok( Access::can_report( $access, 'identity' ) && Access::can_report( $access, 'a_report_of_a_later_version' ) );
} );

test( 'someone with no reason to be in the portal reaches nothing', function () use ( $enter ) {
	$access = Access::of( $enter( 'stranger@contoso.example', [ HELPDESK ] ) );
	same( [ 'none', false, [] ], [ $access['via'], $access['full'], $access['areas'] ] );
	ok( ! Access::can_report( $access, 'overview' ) && ! Access::can_report( $access, 'act_sync' ) );
} );

test( 'an entry older than profiles keeps what it had, and is tied to the account at the next sign-in', function () use ( $enter, $tenant, $oid, $entra, $hints ) {
	// As 3.0.0 left it: the pseudonym of the sign-in name on the list, and no profile.
	Tenant_Repository::update_settings( TENANT, [ 'extra_users' => array_merge( Access::uids( $tenant() ), [ 'old@contoso.example' ] ) ] );
	same( 'none', Access::of( $enter( 'old@contoso.example' ) )['via'], 'an entry with no profile opens nothing' );
	Access::adopt_old_entries(); // what the update to 3.0.1 does, once
	$access = Access::of( $enter( 'old@contoso.example' ) );
	same( [ 'list', true, [ '*' ], true, true ], [ $access['via'], $access['full'], $access['areas'], $access['actions'], $access['audit'] ] );
	same( [ true, false, [ '*' ], false ], array_values( array_intersect_key( $hints()[''], [ 'legacy' => 1, 'bound' => 1, 'areas' => 1, 'expired' => 1 ] ) ) );
	same( [ 'devices' ], $hints()['ma•••@contoso.example']['areas'], 'the entries that have a profile are left alone' );

	// The check of the account at the sign-in ties the entry to the account that proved the name.
	$entra();
	same( true, Authorization::evaluate( TENANT, $oid( 'old@contoso.example' ), 'old@contoso.example', $tenant() )['allowed'] );
	same( [ true, true ], array_values( array_intersect_key( $hints()['o•••@contoso.example'], [ 'legacy' => 1, 'bound' => 1 ] ) ) );
	same( 2, count( Access::listing( $tenant() ) ) );
	same( 'list', Access::of( $enter( 'old@contoso.example' ) )['via'] );
	$newcomer = $oid( 'who got the address later' );
	same( 'none', Access::of( $enter( 'old@contoso.example', [], $newcomer ) )['via'], 'from here on the name alone opens nothing' );
	same( false, Authorization::evaluate( TENANT, $newcomer, 'old@contoso.example', $tenant() )['allowed'] );
} );

test( 'adding an account again gives its entry the new profile', function () use ( $change, $enter, $tenant, $only, $hints ) {
	$change( [ 'add' => [ 'old@contoso.example' ], 'profile' => $only( [ 'licensing', 'exchange' ], [ 'audit' => true ] ) ] );
	$access = Access::of( $enter( 'old@contoso.example' ) );
	same( [ false, [ 'licensing', 'exchange' ], false, true ], [ $access['full'], $access['areas'], $access['actions'], $access['audit'] ] );
	same( 2, count( Access::listing( $tenant() ) ) );
	same( false, $hints()['o•••@contoso.example']['legacy'], 'reviewed by an administrator: no longer "what it always had"' );

	// Someone still known only by the name, added again by an administrator: one entry, now of the account.
	Tenant_Repository::update_settings( TENANT, [ 'extra_users' => array_merge( Access::uids( $tenant() ), [ 'nora@contoso.example' ] ) ] );
	Access::adopt_old_entries();
	same( 3, count( Access::listing( $tenant() ) ) );
	$change( [ 'add' => [ 'nora@contoso.example' ], 'profile' => $only( [ 'identity' ] ) ] );
	same( 3, count( Access::listing( $tenant() ) ) );
	same( [ false, true, [ 'identity' ] ], array_values( array_intersect_key( $hints()['no•••@contoso.example'], [ 'legacy' => 1, 'bound' => 1, 'areas' => 1 ] ) ) );
	same( [ 'extra_users_remove' ], $change( [ 'remove_ids' => [ $hints()['no•••@contoso.example']['id'] ] ] ) );
} );

test( 'every area chosen is the same as all of them, later ones included', function () {
	same( [ '*' ], Access::clean( [ 'areas' => array_keys( Access::AREAS ) ] )['areas'] );
	same( [ '*' ], Access::clean( [ 'areas' => [ '*', 'devices' ] ] )['areas'] );
	same( [ 'identity', 'security' ], Access::clean( [ 'areas' => [ 'security', 'identity' ] ] )['areas'], 'in the order of the menu' );
} );

test( 'a profile with no area, an unknown area or a wrong date is refused', function () use ( $today ) {
	foreach ( [ [ 'areas' => [] ], [ 'areas' => [ 'payroll' ] ], 'devices', [ 'areas' => [ 'devices' ], 'until' => '2026-02-30' ], [ 'areas' => [ 'devices' ], 'until' => gmdate( 'Y-m-d', time() - 2 * DAY_IN_SECONDS ) ], [ 'areas' => [ 'devices' ], 'until' => '2099-01-01' ] ] as $bad ) {
		try {
			Access::clean( $bad );
			ok( false, 'accepted ' . show( $bad ) );
		} catch ( InvalidArgumentException $e ) {
			ok( '' !== $e->getMessage() );
		}
	}
	same( $today, Access::clean( [ 'areas' => [ 'devices' ], 'until' => $today ] )['until'], 'today is still a valid last day' );
} );

test( 'an access with a date is good through that day and ends after it', function () use ( $change, $enter, $tenant, $today, $only, $oid, $entra, $hints ) {
	$day = strtotime( '2027-03-10 00:00:00 UTC' );
	same( [ false, false, true ], [ Access::expired( [ 'until' => '2027-03-10' ], $day ), Access::expired( [ 'until' => '2027-03-10' ], $day + DAY_IN_SECONDS - 1 ), Access::expired( [ 'until' => '2027-03-10' ], $day + DAY_IN_SECONDS ) ] );
	same( false, Access::expired( [ 'until' => '' ] ) );
	$change( [ 'add' => [ 'auditor@contoso.example' ], 'profile' => $only( [ 'security' ], [ 'until' => $today ] ) ] );
	same( [ 'security' ], Access::of( $enter( 'auditor@contoso.example' ) )['areas'] );
	// The day passes: the stored date is now yesterday's.
	$settings = $tenant()['settings'];
	foreach ( $settings['extra_access'] as $uid => $p ) {
		if ( 'au•••@contoso.example' === $p['hint'] ) {
			$settings['extra_access'][ $uid ]['until'] = gmdate( 'Y-m-d', time() - DAY_IN_SECONDS );
		}
	}
	Tenant_Repository::update_settings( TENANT, [ 'extra_access' => $settings['extra_access'] ] );
	same( [ 'none', [] ], array_values( array_intersect_key( Access::of( $enter( 'auditor@contoso.example' ) ), [ 'via' => 1, 'areas' => 1 ] ) ) );
	same( true, $hints()['au•••@contoso.example']['expired'] );
	$entra();
	same( [ false, 'access_expired' ], array_values( array_intersect_key( Authorization::evaluate( TENANT, $oid( 'auditor@contoso.example' ), 'auditor@contoso.example', $tenant() ), [ 'allowed' => 1, 'code' => 1 ] ) ), 'the sign-in says why' );
} );

test( 'the list changes by entry, by account and by address, and a profile never outlives its entry', function () use ( $change, $tenant, $only, $oid, $hints ) {
	$entries = $hints();
	same( [ 'extra_users_update' ], $change( [ 'update' => [ $entries['ma•••@contoso.example']['id'] ], 'profile' => $only( [ 'devices', 'identity' ], [ 'actions' => true ] ) ] ) );
	$maria = $hints()['ma•••@contoso.example'];
	same( [ [ 'identity', 'devices' ], true, false, true ], [ $maria['areas'], $maria['actions'], $maria['audit'], $maria['bound'] ] );
	same( [], $change( [ 'update' => [ 'not-an-entry' ], 'profile' => $only( [ 'devices' ] ) ] ), 'an entry that is not there' );
	same( [], $change( [ 'remove_accounts' => [ $oid( 'nobody@contoso.example' ) ], 'remove' => [ 'nobody@contoso.example' ] ] ), 'an account that is not there' );
	same( [ 'extra_users_remove' ], $change( [ 'remove_ids' => [ $entries['au•••@contoso.example']['id'] ] ] ) );
	same( [ 'extra_users_remove' ], $change( [ 'remove_accounts' => [ strtoupper( $oid( 'old@contoso.example' ) ) ] ] ) );
	same( [ 1, 1 ], [ count( $tenant()['settings']['extra_users'] ), count( $tenant()['settings']['extra_access'] ) ] );
	// An entry older than 3.0.1 that nobody tied to an account yet leaves by its address.
	Tenant_Repository::update_settings( TENANT, [ 'extra_users' => array_merge( Access::uids( $tenant() ), [ 'nora@contoso.example' ] ) ] );
	same( [ 'extra_users_remove' ], $change( [ 'remove' => [ ' NORA@contoso.example ' ] ] ) );
	try {
		$change( [ 'add' => array_map( static fn( $i ) => "p$i@contoso.example", range( 1, Access::MAX_USERS ) ), 'profile' => $only( [ '*' ] ) ] );
		ok( false, 'the limit must refuse' );
	} catch ( InvalidArgumentException $e ) {
		ok( str_contains( $e->getMessage(), '200' ) );
	}
	same( 1, count( $tenant()['settings']['extra_users'] ), 'a refused change stores nothing' );
} );

test( 'the server refuses a report outside the profile, and writes it down', function () use ( $api, $enter ) {
	$enter( 'maria.silva@contoso.example' ); // identity and devices, with actions
	$denied = $api->start_report( new WP_REST_Request( [ 'type' => 'licensing' ] ) );
	same( [ 'j365_outside_profile', 403 ], [ $denied->get_error_code(), $denied->get_error_data()['status'] ] );
	same( 1, (int) $GLOBALS['wpdb']->get_var( "SELECT COUNT(*) FROM wp_j365_audit WHERE action = 'report_denied'" ) );
	$started = $api->start_report( new WP_REST_Request( [ 'type' => 'devices' ] ) );
	ok( $started instanceof WP_REST_Response, 'a report of the profile starts' );
	$job = $started->get_data()['job'];
	same( 'devices', $job['type'] );
	same( [ 'devices' ], array_column( $api->list_report_jobs()->get_data()['jobs'], 'type' ) );
	same( 'j365_outside_profile', $api->audit( new WP_REST_Request() )->get_error_code(), 'the access log is not in this profile' );
	same( 'j365_outside_profile', $api->identity_history_status()->get_error_code() );
	ok( $api->allowlist_get() instanceof WP_REST_Response, 'the app rules belong to the devices area' );
} );

test( 'a profile narrowed while a report is being read stops the reading', function () use ( $api, $enter, $change, $hints ) {
	$enter( 'maria.silva@contoso.example' );
	$job = $api->start_report( new WP_REST_Request( [ 'type' => 'identity' ] ) )->get_data()['job'];
	same( [ 'identity' ], array_column( $api->list_report_jobs()->get_data()['jobs'], 'type' ) );
	$change( [ 'update' => [ $hints()['ma•••@contoso.example']['id'] ], 'profile' => [ 'areas' => [ 'devices' ] ] ] );
	Session::reset_cache(); // the next request of the same session
	same( 'j365_outside_profile', $api->run_job( new WP_REST_Request( [ 'id' => $job['job_id'] ] ) )->get_error_code() );
	same( 'j365_outside_profile', $api->job_result( new WP_REST_Request( [ 'id' => $job['job_id'] ] ) )->get_error_code() );
	same( [], array_column( $api->list_report_jobs()->get_data()['jobs'], 'type' ), 'and it leaves the list of reports of the session' );
} );

test( 'only who may manage the access changes the list, and only they see it', function () use ( $api, $enter, $tenant, $today, $directory, $person, $oid ) {
	$directory( [ $person( 'bruno@contoso.example' ), $person( 'carla@contoso.example' ), $person( 'admin@contoso.example' ) ] );
	$enter( 'maria.silva@contoso.example' );
	$body = [ 'extra_users_add' => [ ' Bruno@contoso.example ' ], 'extra_access' => [ 'areas' => [ 'licensing' ], 'audit' => true, 'until' => $today ] ];
	same( 'j365_forbidden', $api->tenant_settings( new WP_REST_Request( $body ) )->get_error_code() );
	$enter( 'reader@contoso.example', [ GLOBAL_READER ] );
	same( 'j365_forbidden', $api->tenant_settings( new WP_REST_Request( $body ) )->get_error_code(), 'reading everything is not managing the access' );
	same( [], $GLOBALS['calls'], 'and the directory is not asked for who may not ask' );

	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$settings = $api->tenant_settings( new WP_REST_Request( $body ) )->get_data()['settings'];
	same( 2, $settings['extra_users_count'] );
	$bruno = by( $settings['extra_users'], 'hint' )['br•••@contoso.example'];
	same(
		[ [ 'licensing' ], false, true, $today, false, false, $today, true, false, 'you' ],
		[ $bruno['areas'], $bruno['actions'], $bruno['audit'], $bruno['until'], $bruno['expired'], $bruno['legacy'], $bruno['added'], $bruno['bound'], $bruno['guest'], $bruno['by'] ]
	);
	$sent = json_encode( $settings );
	ok( ! str_contains( $sent, 'h:' ) && ! str_contains( $sent, 'bruno@' ) && ! str_contains( $sent, $oid( 'bruno@contoso.example' ) ), 'neither the pseudonym, the address nor the ID of the account leaves the server' );
	ok( ! array_key_exists( '_rev', $settings ), 'nor the bookkeeping of the settings' );

	same( 400, $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'carla@contoso.example' ], 'extra_access' => [ 'areas' => [] ] ] ) )->get_error_data()['status'] );
	$typo = $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'carla@contoso.example', 'carla(@contoso.example' ], 'extra_access' => [ 'areas' => [ 'devices' ] ] ] ) );
	same( [ 'j365_bad_request', 400, [ 'carla(@contoso.example' ] ], [ $typo->get_error_code(), $typo->get_error_data()['status'], $typo->get_error_data()['addresses'] ] );
	$ghost = $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'carla@contoso.example', 'ghost@contoso.example' ], 'extra_access' => [ 'areas' => [ 'devices' ] ] ] ) );
	same( [ 'j365_not_found', 404, [ 'ghost@contoso.example' ] ], [ $ghost->get_error_code(), $ghost->get_error_data()['status'], $ghost->get_error_data()['addresses'] ] );
	same( 2, count( $tenant()['settings']['extra_users'] ), 'when one address is not an account, nobody is added' );
	same( 400, $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => array_map( static fn( $i ) => "p$i@contoso.example", range( 0, Access::MAX_AT_ONCE ) ) ] ) )->get_error_data()['status'], 'a request asks the directory about a few addresses, not hundreds' );
	same( 404, $api->tenant_settings( new WP_REST_Request( [ 'extra_users_remove' => [ 'nobody@contoso.example' ] ] ) )->get_error_data()['status'], 'removing who is not there is not a success' );

	$after = $api->tenant_settings( new WP_REST_Request( [ 'extra_users_update' => [ $bruno['id'] ], 'extra_access' => [ 'areas' => [ '*' ], 'actions' => true ] ] ) )->get_data()['settings'];
	same( [ [ '*' ], true, false, '' ], array_values( array_intersect_key( by( $after['extra_users'], 'hint' )['br•••@contoso.example'], [ 'areas' => 1, 'actions' => 1, 'audit' => 1, 'until' => 1 ] ) ) );
	$log = static fn(): array => json_decode( (string) $GLOBALS['wpdb']->get_var( "SELECT details FROM wp_j365_audit WHERE action = 'tenant_settings' ORDER BY id DESC LIMIT 1" ), true );
	same( [ [ 'extra_users_update' ], [ '*' ], true, 2, [ $bruno['id'] ], false ], [ $log()['changed'], $log()['areas'], $log()['actions'], $log()['people'], $log()['entries'], isset( $log()['self'] ) ] );

	// An administrator who lets their own account in: allowed, and written down as such.
	$mine = $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'admin@contoso.example' ], 'extra_access' => [ 'areas' => [ '*' ], 'actions' => true, 'audit' => true ] ] ) )->get_data()['settings'];
	same( [ 3, true ], [ $mine['extra_users_count'], $log()['self'] ] );

	// By the address, the directory says which account leaves the list.
	same( 2, $api->tenant_settings( new WP_REST_Request( [ 'extra_users_remove' => [ 'ADMIN@contoso.example' ] ] ) )->get_data()['settings']['extra_users_count'] );
	same( 1, $api->tenant_settings( new WP_REST_Request( [ 'extra_users_remove_ids' => [ $bruno['id'] ] ] ) )->get_data()['settings']['extra_users_count'] );
	same( 0, $api->tenant_settings( new WP_REST_Request( [ 'extra_users_clear' => true ] ) )->get_data()['settings']['extra_users_count'] );
	same( [], $tenant()['settings']['extra_access'] );
} );

test( 'a guest is found by the address of the home organization, and two accounts with one address are nobody', function () use ( $api, $enter, $directory, $person, $oid ) {
	$guest = [ 'id' => $oid( 'the guest account' ), 'userPrincipalName' => 'eva_partner.example#EXT#@contoso.onmicrosoft.example', 'mail' => 'eva@partner.example', 'userType' => 'Guest' ];
	$directory( [ $guest, $person( 'x1@contoso.example', [ 'mail' => 'shared@contoso.example' ] ), $person( 'x2@contoso.example', [ 'mail' => 'shared@contoso.example' ] ) ] );
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$list = $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'eva@partner.example' ], 'extra_access' => [ 'areas' => [ 'security' ] ] ] ) )->get_data()['settings']['extra_users'];
	same( [ true, true ], array_values( array_intersect_key( by( $list, 'hint' )['e•••@partner.example'], [ 'guest' => 1, 'bound' => 1 ] ) ) );
	same( 404, $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'shared@contoso.example' ] ] ) )->get_error_data()['status'], 'the portal does not guess between two accounts' );
	// Whatever name her token brings, the account is what counts.
	same( [ 'security' ], Access::of( $enter( 'eva@partner.example', [], $guest['id'] ) )['areas'] );
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	same( 0, $api->tenant_settings( new WP_REST_Request( [ 'extra_users_remove' => [ 'eva@partner.example' ] ] ) )->get_data()['settings']['extra_users_count'] );
} );

test( 'an entry from before 3.0.1 never outlives the removal of the person, whichever address was typed', function () use ( $api, $enter, $directory, $person, $tenant, $oid, $only, $entra ) {
	// The sign-in name and the mail address differ, as in most hybrid tenants. 3.0.0 kept the sign-in name.
	$name  = 'maria.silva@contoso.onmicrosoft.example';
	$mail  = 'maria@contoso.example';
	$maria = $oid( $name );
	$kept  = $tenant()['settings'];
	$old   = static function () use ( $name, $directory, $person, $mail, $enter ): void {
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => [ $name ], 'extra_access' => [] ] );
		Access::adopt_old_entries();
		$directory( [ $person( $name, [ 'mail' => $mail ] ) ] );
		$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	};
	$ask = static fn( array $body ) => $api->tenant_settings( new WP_REST_Request( $body ) );
	try {
		// Given a narrow profile by the mail address, the entry with everything is replaced and not kept beside it.
		$old();
		$list = $ask( [ 'extra_users_add' => [ $mail ], 'extra_access' => $only( [ 'licensing' ] ) ] )->get_data()['settings']['extra_users'];
		same( [ [ 'ma•••@contoso.example', false, [ 'licensing' ] ] ], array_map( static fn( $e ) => [ $e['hint'], $e['legacy'], $e['areas'] ], $list ) );
		same( 0, $ask( [ 'extra_users_remove_ids' => [ $list[0]['id'] ] ] )->get_data()['settings']['extra_users_count'] );
		same( 'none', Access::of( $enter( $name, [], $maria ) )['via'], 'removed is removed' );
		$entra();
		same( false, Authorization::evaluate( TENANT, $maria, $name, $tenant() )['allowed'] );

		// "Remover pelo endereço" finds that entry by the mail address too.
		$old();
		same( 0, $ask( [ 'extra_users_remove' => [ $mail ] ] )->get_data()['settings']['extra_users_count'] );

		// A list that already has both entries loses the old one the next time the person is checked.
		$old();
		$uid    = Access::account_uid( $maria );
		$stored = $tenant()['settings']['extra_access'];
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => [ $name, $uid ], 'extra_access' => $stored + [ $uid => $only( [ 'devices' ] ) + [ 'oid' => true ] ] ] );
		$entra();
		same( true, Authorization::evaluate( TENANT, $maria, $name, $tenant() )['allowed'] );
		same( [ [ 'devices' ] ], array_column( Access::listing( $tenant() ), 'areas' ) );
	} finally {
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $kept['extra_users'] ?? [], 'extra_access' => $kept['extra_access'] ?? [] ] );
	}
} );

test( 'when the directory does not answer, the list stays as it was and the person is told to try again', function () use ( $api, $enter, $tenant ) {
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	graph( [ '/v1.0/users?$filter=' => http( 503, 'Service Unavailable' ) ] );
	$started = microtime( true );
	$busy    = $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'bruno@contoso.example' ] ] ) );
	same( [ 'j365_busy', 503 ], [ $busy->get_error_code(), $busy->get_error_data()['status'] ] );
	ok( microtime( true ) - $started < 3, 'nobody waits while the call is repeated' );
	same( [], $tenant()['settings']['extra_users'] );
} );

test( 'two changes to the settings at once never undo each other', function () use ( $api, $enter, $tenant ) {
	$db      = $GLOBALS['wpdb'];
	$between = static function ( array $patch ) use ( $db ): void {
		$db->before = static function ( string $sql ) use ( $db, $patch ): void {
			if ( str_starts_with( $sql, 'UPDATE wp_j365_tenants' ) ) {
				$db->before = null;
				Tenant_Repository::update_settings( TENANT, $patch ); // another request, in between
			}
		};
	};
	$kept = static fn( array $keys ): array => array_values( array_intersect_key( $tenant()['settings'], array_flip( $keys ) ) );
	// A change the portal makes on its own (tying an entry to its account, for instance) reads again and applies.
	$between( [ 'trust_microsoft_publisher' => true ] );
	$after = Tenant_Repository::update_settings( TENANT, [ 'actions_scope' => 'off' ] );
	same( [ true, 'off' ], [ $after['trust_microsoft_publisher'], $after['actions_scope'] ] );
	same( [ true, 'off' ], [ $tenant()['settings']['trust_microsoft_publisher'], $tenant()['settings']['actions_scope'] ] );
	// A change an administrator asks for is refused instead: they see the other change before deciding again.
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$rows = static fn(): int => (int) $db->get_var( "SELECT COUNT(*) FROM wp_j365_audit WHERE action = 'tenant_settings'" );
	$was  = $rows();
	$between( [ 'recognize_windows_components' => false ] );
	$conflict = $api->tenant_settings( new WP_REST_Request( [ 'actions_scope' => 'roles' ] ) );
	same( [ 'j365_conflict', 409 ], [ $conflict->get_error_code(), $conflict->get_error_data()['status'] ] );
	same( [ 'off', false ], [ $tenant()['settings']['actions_scope'], $tenant()['settings']['recognize_windows_components'] ] );
	same( $was, $rows(), 'a change that was not written is not in the log' );
	same( 'roles', $api->tenant_settings( new WP_REST_Request( [ 'actions_scope' => 'roles' ] ) )->get_data()['settings']['actions_scope'], 'asked again, it applies' );
	same( $was + 1, $rows() );
	same( null, Tenant_Repository::update_settings( '99999999-9999-4999-8999-999999999999', [ 'actions_scope' => 'off' ] ), 'a tenant that is not connected has no settings to change' );
} );

test( 'tying an entry to its account does not undo what an administrator did to the list meanwhile', function () use ( $tenant, $oid, $only ) {
	$db      = $GLOBALS['wpdb'];
	$kept    = $tenant()['settings'];
	$start   = static function (): void {
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => [ 'maria@contoso.example', 'joao@contoso.example' ], 'extra_access' => [] ] );
		Access::adopt_old_entries();
	};
	$between = static function ( callable $other ) use ( $db ): void {
		$db->before = static function ( string $sql ) use ( $db, $other ): void {
			if ( str_starts_with( $sql, 'UPDATE wp_j365_tenants' ) ) {
				$db->before = null;
				$other(); // another request, between the reading and the writing
			}
		};
	};
	$save    = static function ( array $change ) use ( $tenant ): void {
		$now  = $tenant();
		$list = Access::change( $now, $change );
		ok( null !== Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $list['extra_users'], 'extra_access' => $list['extra_access'] ], (int) $now['settings']['_rev'] ), 'the administrator is told that it was saved' );
	};
	$has     = static fn( string $upn ): bool => null !== Access::entry( $tenant(), $upn, $oid( $upn ) );
	try {
		$start();
		$between( static fn() => $save( [ 'remove' => [ 'maria@contoso.example' ] ] ) );
		Access::bind( TENANT, 'maria@contoso.example', $oid( 'maria@contoso.example' ) );
		same( [ false, true ], [ $has( 'maria@contoso.example' ), $has( 'joao@contoso.example' ) ], 'removed is removed' );

		$start();
		$between( static fn() => $save( [ 'add' => [ [ 'oid' => $oid( 'rita@contoso.example' ), 'upn' => 'rita@contoso.example', 'guest' => false ] ], 'profile' => $only( [ 'devices' ] ) ] ) );
		Access::bind( TENANT, 'maria@contoso.example', $oid( 'maria@contoso.example' ) );
		same( [ true, true, true ], array_map( $has, [ 'rita@contoso.example', 'maria@contoso.example', 'joao@contoso.example' ] ), 'added is there' );

		$start();
		$between( static fn() => Access::bind( TENANT, 'joao@contoso.example', $oid( 'joao@contoso.example' ) ) );
		Access::bind( TENANT, 'maria@contoso.example', $oid( 'maria@contoso.example' ) );
		same( [ true, true ], array_column( Access::listing( $tenant() ), 'bound' ), 'two people at the same moment' );
	} finally {
		$db->before = null;
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $kept['extra_users'] ?? [], 'extra_access' => $kept['extra_access'] ?? [] ] );
	}
} );

test( 'a front-end older than profiles adds reading of every area and nothing else', function () use ( $api, $enter, $directory, $person ) {
	$directory( [ $person( 'dora@contoso.example' ) ] );
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$entry = $api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'dora@contoso.example' ] ] ) )->get_data()['settings']['extra_users'][0];
	same( [ [ '*' ], false, false, '' ], [ $entry['areas'], $entry['actions'], $entry['audit'], $entry['until'] ] );
	same( false, Access::of( $enter( 'dora@contoso.example' ) )['full'] );
} );

test( 'actions reach an additional person only when the profile includes them, whatever else they hold', function () use ( $api, $enter, $directory, $person ) {
	$directory( [ $person( 'dora@contoso.example' ) ] );
	Tenant_Repository::update_settings( TENANT, [ 'actions_scope' => 'rbac' ] );
	$dora = $enter( 'dora@contoso.example' );
	same( [ false, false, false ], array_map( static fn( $cap ) => Action_Auth::allowed( $dora, $cap ), [ 'intune', 'exchange', 'reports' ] ) );
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'dora@contoso.example' ], 'extra_access' => [ 'areas' => [ 'devices' ], 'actions' => true ] ] ) );
	$dora = $enter( 'dora@contoso.example' );
	same( [ true, true, false ], array_map( static fn( $cap ) => Action_Auth::allowed( $dora, $cap ), [ 'intune', 'exchange', 'reports' ] ), 'the report privacy setting has no RBAC of its own' );
	$reader = $enter( 'reader@contoso.example', [ GLOBAL_READER ] );
	same( [ true, false ], [ Action_Auth::allowed( $reader, 'intune' ), Action_Auth::allowed( $reader, 'reports' ) ] );
	Tenant_Repository::update_settings( TENANT, [ 'actions_scope' => 'roles' ] );
	same( false, Action_Auth::allowed( $enter( 'dora@contoso.example' ), 'intune' ), 'the tenant asks for a role' );
	same( true, Action_Auth::allowed( $enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] ), 'reports' ) );

	// This portal lets in fewer roles than usual, and someone holding one of the others is on the list
	// with a profile that has no actions: the role does not go around the profile, at the start of an
	// action as at each of its steps.
	$saved = get_option( Settings::OPTION, [] );
	update_option( Settings::OPTION, [ 'allowed_roles' => [ GLOBAL_ADMIN ] ] + (array) $saved );
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'dora@contoso.example' ], 'extra_access' => [ 'areas' => [ 'devices' ] ] ] ) );
	$dora = $enter( 'dora@contoso.example', [ INTUNE_ADMIN ] );
	same( [ 'list', false ], [ Access::of( $dora )['via'], Access::of( $dora )['actions'] ] );
	same( [ false, false ], [ Action_Auth::allowed( $dora, 'intune' ), Access::can_report( Access::of( $dora ), 'act_sync' ) ] );
	update_option( Settings::OPTION, $saved );
} );

test( 'without actions in the profile the answer names the profile, not a role that would not help', function () use ( $api, $enter, $directory, $person ) {
	$directory( [ $person( 'dora@contoso.example' ) ] );
	$enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] );
	$api->tenant_settings( new WP_REST_Request( [ 'extra_users_add' => [ 'dora@contoso.example' ], 'extra_access' => [ 'areas' => [ 'devices', 'exchange' ] ] ] ) );
	$dora = $enter( 'dora@contoso.example' );
	foreach ( [ 'intune', 'exchange', 'reports' ] as $cap ) {
		same( 'profile', Action_Auth::refusal( $dora, $cap ), $cap );
		$refused = 'reports' === $cap ? Rest_Api::apply_report_names( $dora, false ) : $api->action_start( new WP_REST_Request( [ 'cap' => $cap ] ) );
		same( [ 'j365_forbidden', 403 ], [ $refused->get_error_code(), $refused->get_error_data()['status'] ], $cap );
		ok( str_contains( $refused->get_error_message(), 'não inclui ações' ) && ! str_contains( $refused->get_error_message(), 'atribuição ativa' ), $refused->get_error_message() );
	}
	ok( str_contains( Action_Auth::MESSAGES['profile'] ?? '', 'não inclui ações' ), 'the authorization window says the same' );
	// Someone the portal lets in by a role, without the one the action asks for: there a role is what is missing.
	$reader = $enter( 'reader@contoso.example', [ GLOBAL_READER ] );
	same( [ 'forbidden', '' ], [ Action_Auth::refusal( $reader, 'intune' ), Action_Auth::refusal( $enter( 'admin@contoso.example', [ GLOBAL_ADMIN ] ), 'intune' ) ] );
	$enter( 'reader@contoso.example', [ GLOBAL_READER ] );
	ok( str_contains( $api->action_start( new WP_REST_Request( [ 'cap' => 'intune' ] ) )->get_error_message(), 'atribuição ativa' ) );
	// What closes the actions for everybody comes first.
	$dora = $enter( 'dora@contoso.example' );
	Tenant_Repository::update_settings( TENANT, [ 'actions_scope' => 'off' ] );
	same( 'tenant_off', Action_Auth::refusal( $dora, 'intune' ) );
	Tenant_Repository::update_settings( TENANT, [ 'actions_scope' => 'roles' ] );
	same( 'disabled', Action_Auth::refusal( $dora, 'no-such-service' ) );
} );

test( 'an access given under other keys of WordPress says that it no longer opens anything', function () use ( $change, $only, $tenant, $oid, $hints, $enter ) {
	$kept = $tenant()['settings'];
	try {
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => [], 'extra_access' => [] ] );
		$change( [ 'add' => [ 'maria.silva@contoso.example', 'bruno@contoso.example' ], 'profile' => $only( [ 'devices' ] ) ] );
		same( [ false, false ], array_column( Access::listing( $tenant() ), 'stale' ) );
		$print = Crypto::key_print();
		ok( 1 === preg_match( '/^[0-9a-f]{8}$/D', $print ), 'a short print, which is not the key' );
		same( [ $print, $print ], array_column( array_values( $tenant()['settings']['extra_access'] ), 'key' ) );
		// The keys of wp-config.php change. Each entry was written under the ones before: its pseudonym is nobody's now.
		$access = $tenant()['settings']['extra_access'];
		$maria  = Access::account_uid( $oid( 'maria.silva@contoso.example' ) );
		$old    = 'h:' . str_repeat( 'a', 24 );
		$access = [ $old => [ 'key' => '00000000' ] + $access[ $maria ] ] + array_diff_key( $access, [ $maria => 1 ] );
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => array_keys( $access ), 'extra_access' => $access ] );
		same( [ true, false ], [ $hints()['ma•••@contoso.example']['stale'], $hints()['br•••@contoso.example']['stale'] ] );
		same( 'none', Access::of( $enter( 'maria.silva@contoso.example' ) )['via'] );
		// Editing its profile does not bring it back, and the list goes on saying so.
		$change( [ 'update' => [ $hints()['ma•••@contoso.example']['id'] ], 'profile' => $only( [ 'identity' ] ) ] );
		same( true, $hints()['ma•••@contoso.example']['stale'] );
		// Removed and granted again, it opens.
		$change( [ 'remove_ids' => [ $hints()['ma•••@contoso.example']['id'] ] ] );
		$change( [ 'add' => [ 'maria.silva@contoso.example' ], 'profile' => $only( [ 'identity' ] ) ] );
		same( [ false, [ 'identity' ] ], [ $hints()['ma•••@contoso.example']['stale'], Access::of( $enter( 'maria.silva@contoso.example' ) )['areas'] ] );
		// An entry of 3.0.0 has no print: nothing is said about it until the sign-in ties it to the account.
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => [ 'old@contoso.example' ], 'extra_access' => [] ] );
		Access::adopt_old_entries();
		same( [ false ], array_column( Access::listing( $tenant() ), 'stale' ) );
		Access::bind( TENANT, 'old@contoso.example', $oid( 'old@contoso.example' ) );
		same( [ $print ], array_column( array_values( $tenant()['settings']['extra_access'] ), 'key' ) );
	} finally {
		Tenant_Repository::update_settings( TENANT, [ 'extra_users' => $kept['extra_users'] ?? [], 'extra_access' => $kept['extra_access'] ?? [] ] );
	}
} );
