<?php
/** Optional links between the WordPress and standalone editions. */
require __DIR__ . '/lib.php';
use J365TP\{Admin_Ui, Session, Settings, Shortcode, Tenant_Repository};

const SECOND = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const FIRST_ORIGIN = 'https://reports-a.example';
const SECOND_ORIGIN = 'https://reports-b.example';
$save = static function ( $lines ): void {
	$GLOBALS['settings_errors'] = [];
	$input = [ 'standalone_origins' => $lines ] + Settings::all();
	update_option( Settings::OPTION, ( new Settings() )->sanitize( $input ) );
};
$enter = static function ( string $tenant ): void {
	Tenant_Repository::register_app( $tenant, APP_ID, 'object', 'owner@contoso.example', 'auto' );
	Session::create( $tenant, OID, 'owner@contoso.example', 'Owner', [] );
	Session::reset_cache();
};

test( 'disabled by default, no settings screen without manage_options', function () {
	same( '', Settings::get( 'standalone_origins' ) );
	same( null, Settings::standalone_link( TENANT ) );
	$GLOBALS['administrator'] = false;
	ob_start();
	( new Admin_Ui() )->page_settings();
	same( '', ob_get_clean() );
} );

test( 'normalizes HTTPS roots and organizational IDs without changing Graph scopes or access', function () use ( $save ) {
	$before = [ Settings::graph_scopes(), Settings::allowed_tenants(), Settings::app_signature() ];
	$save( '  ' . TENANT . " = HTTPS://Reports-A.Example/\r\n\r\n" . strtoupper( SECOND ) . '=' . SECOND_ORIGIN );
	same( [], $GLOBALS['settings_errors'] );
	same( TENANT . '=' . FIRST_ORIGIN . "\n" . SECOND . '=' . SECOND_ORIGIN, Settings::get( 'standalone_origins' ) );
	same( [ 'tenantId' => SECOND, 'origin' => SECOND_ORIGIN ], Settings::standalone_link( strtoupper( SECOND ) ) );
	same( null, Settings::standalone_link( OID ) );
	same( $before, [ Settings::graph_scopes(), Settings::allowed_tenants(), Settings::app_signature() ] );
} );

test( 'one invalid line preserves the previous complete mapping and reports an error', function () use ( $save ) {
	$save( TENANT . '=' . FIRST_ORIGIN );
	$invalid = [
		'common=' . SECOND_ORIGIN, '00000000-0000-0000-0000-000000000000=' . SECOND_ORIGIN,
		'9188040d-6c67-4c5b-b112-36a304b66dad=' . SECOND_ORIGIN, SECOND,
		SECOND . '=' . FIRST_ORIGIN . "\n" . strtoupper( SECOND ) . '=' . SECOND_ORIGIN,
		[ TENANT => FIRST_ORIGIN ], null,
	];
	foreach ( [
		'', 'http://example.com', '//example.com', 'https://user:pw@example.com',
		'https://example.com:443', 'https://example.com:8443', 'https://example.com/dir',
		'https://example.com/?', 'https://example.com#', 'https://example.com?x=1',
		'https://example.com/a/..', 'https://example.com\\', 'https://.example.com',
		'https://reports..example', 'https://exa_mple.com', 'https://localhost',
		'https://127.0.0.1', 'https://[::1]', 'https://example.com.', 'https://-invalid.example',
		'https://' . str_repeat( 'a', 64 ) . '.example',
	] as $url ) {
		$invalid[] = TENANT . '=' . SECOND_ORIGIN . "\n" . SECOND . '=' . $url;
	}
	foreach ( $invalid as $lines ) {
		$save( $lines );
		same( [ 'standalone_origins' ], $GLOBALS['settings_errors'], show( $lines ) );
		same( TENANT . '=' . FIRST_ORIGIN, Settings::get( 'standalone_origins' ) );
	}
} );

test( 'only an authenticated matching tenant receives its origin and no server request is made', function () use ( $save, $enter ) {
	$GLOBALS['http'] = static function () { throw new RuntimeException( 'Unexpected HTTP request' ); };
	$save( TENANT . '=' . FIRST_ORIGIN . "\n" . SECOND . '=' . SECOND_ORIGIN );
	same( null, Shortcode::config()['standalone'] );
	ok( ! str_contains( Shortcode::config_json(), 'reports-a.example' ) );
	foreach ( [ TENANT => FIRST_ORIGIN, SECOND => SECOND_ORIGIN, OID => '' ] as $id => $origin ) {
		$enter( $id );
		$config = Shortcode::config();
		same( true, $config['authenticated'] );
		same( $origin ? [ 'tenantId' => $id, 'origin' => $origin ] : null, $config['standalone'] );
		foreach ( [ FIRST_ORIGIN, SECOND_ORIGIN ] as $candidate ) {
			same( $origin === $candidate, str_contains( Shortcode::config_json(), parse_url( $candidate, PHP_URL_HOST ) ) );
		}
	}
	$enter( TENANT );
	$save( " \n " );
	same( null, Shortcode::config()['standalone'] );
	Settings::update( [ 'standalone_origins' => TENANT . '=http://invalid.example' ] );
	same( null, Shortcode::config()['standalone'], 'stored values are checked again' );
} );
