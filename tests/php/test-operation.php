<?php
/** Settings, logo, maintenance and updates. */
require __DIR__ . '/lib.php';
use J365TP\{Brand, Installer, Maintenance, Page_Cache, Settings, Telemetry, Updater};

$sanitize = static fn( array $input ) => ( new Settings() )->sanitize( $input + Settings::all() );

test( 'a typing mistake keeps the tenant restriction', function () use ( $sanitize ) {
	update_option( Settings::OPTION, $sanitize( [ 'allowed_tenants' => TENANT ] ) );
	same( [ TENANT ], Settings::allowed_tenants() );
	update_option( Settings::OPTION, $sanitize( [ 'allowed_tenants' => 'contoso.com' ] ) );
	same( [ TENANT ], Settings::allowed_tenants(), 'previous value kept' );
	same( [ 'allowed_tenants' ], $GLOBALS['settings_errors'], 'the operator is told' );
	ok( ! Settings::tenant_allowed( OID ), 'other tenants stay out' );
	update_option( Settings::OPTION, $sanitize( [ 'allowed_tenants' => strtoupper( TENANT ) . "\n" . OID . ';' . OID ] ) );
	same( [ TENANT, OID ], Settings::allowed_tenants(), 'separators, case and repeats' );
	update_option( Settings::OPTION, $sanitize( [ 'allowed_tenants' => '' ] ) );
	same( [], Settings::allowed_tenants(), 'emptied on purpose' );
} );

test( 'changing the portal page clears the page cache', function () use ( $sanitize ) {
	( new Settings() )->register();
	update_option( Page_Cache::PURGE_FLAG, 0 );
	update_option( Settings::OPTION, $sanitize( [ 'inactive_days' => 60 ] ) );
	same( 0, get_option( Page_Cache::PURGE_FLAG ), 'other settings do not' );
	update_option( Settings::OPTION, $sanitize( [ 'portal_page_id' => 7 ] ) );
	same( 1, get_option( Page_Cache::PURGE_FLAG ) );
} );

$png = static function ( int $w, int $h ): string {
	$img = imagecreatetruecolor( $w, $h );
	imagefill( $img, 0, 0, imagecolorallocate( $img, 10, 60, 120 ) );
	ob_start();
	imagepng( $img );
	return (string) ob_get_clean();
};

test( 'a damaged logo is refused and not kept', function () use ( $png ) {
	$dir  = TEST_UPLOADS . '/' . Brand::DIR . '/';
	$good = $png( 400, 200 );
	ok( Brand::store_source( $good, 'upload' )['ok'] );
	same( md5( $good ), md5_file( $dir . 'logo-source.png' ) );
	ok( ! Brand::store_source( substr( $good, 0, 60 ), 'upload' )['ok'], 'truncated file' );
	same( md5( $good ), md5_file( $dir . 'logo-source.png' ), 'the previous logo stays' );
	ok( ! Brand::store_icon( substr( $good, 0, 60 ) )['ok'], 'truncated icon' );
} );

test( 'an image too large to open is refused before opening it', function () {
	$header = "\x89PNG\r\n\x1a\n" . pack( 'N', 13 ) . 'IHDR' . pack( 'NN', 20000, 20000 ) . "\x08\x06\x00\x00\x00" . pack( 'N', 0 );
	$r      = Brand::store_source( $header, 'upload' );
	same( false, $r['ok'] );
	ok( str_contains( $r['message'], '12 megapixels' ), $r['message'] );
} );

test( 'the upgrade does no image work in the visitor\'s request', function () {
	$dir = TEST_UPLOADS . '/' . Brand::DIR . '/';
	file_put_contents( $dir . 'logo-source.png', substr( (string) file_get_contents( $dir . 'logo-source.png' ), 0, 60 ) ); // left by an earlier version
	Installer::migrate_settings();
	ok( wp_next_scheduled( 'j365tp_brand_refresh' ), 'scheduled' );
	Brand::refresh(); // the scheduled task itself survives the damaged file
} );

test( 'a failing maintenance step does not stop the others', function () {
	$events = [];
	add_action( 'j365tp_event', static function ( $e, $d ) use ( &$events ) { $events[] = $d['step'] ?? $e; }, 10, 2 );
	$GLOBALS['wpdb']->pdo->exec( 'DROP TABLE wp_j365_jobs' ); // the first step fails
	$GLOBALS['wpdb']->insert( 'wp_j365_audit', [ 'ts' => gmdate( 'Y-m-d H:i:s', time() - 400 * DAY_IN_SECONDS ), 'action' => 'old' ] );
	$GLOBALS['http'] = static fn() => new WP_Error( 'http', 'offline' );
	( new Maintenance() )->run();
	same( 0, (int) $GLOBALS['wpdb']->get_var( "SELECT COUNT(*) FROM wp_j365_audit WHERE action = 'old'" ), 'expired audit rows' );
	ok( in_array( 'jobs', $events, true ), 'the failure is reported' );
	remove_all_filters( 'j365tp_event' );
} );

test( 'expired data is removed even when WP-Cron is not running', function () {
	$GLOBALS['wpdb'] = new Test_Database();
	$old = static fn() => $GLOBALS['wpdb']->insert( 'wp_j365_audit', [ 'ts' => gmdate( 'Y-m-d H:i:s', time() - 400 * DAY_IN_SECONDS ), 'action' => 'old' ] );
	$left = static fn() => (int) $GLOBALS['wpdb']->get_var( "SELECT COUNT(*) FROM wp_j365_audit WHERE action = 'old'" );
	$old();
	Maintenance::purge_if_overdue();
	same( 1, $left(), 'maintenance ran moments ago' );
	update_option( Maintenance::LAST_RUN, [ 'purge' => time() - 3 * HOUR_IN_SECONDS ] );
	Maintenance::purge_if_overdue();
	same( 0, $left(), 'overdue' );
} );

test( 'removing the plugin while it is loaded leaves nothing to run', function () {
	// "wp plugin uninstall --deactivate" deletes the files and the options before the request ends.
	$code = <<<'PHP'
define( 'ABSPATH', '/' ); define( 'HOUR_IN_SECONDS', 3600 ); define( 'J365TP_FILE', '/removed/plugin.php' );
function get_option( $name, $default ) { return $default; }
function update_option( $name ) { echo 'wrote ', $name, ' '; }
require $argv[1];
J365TP\Maintenance::purge_if_overdue();
echo 'end';
PHP;
	exec( escapeshellarg( PHP_BINARY ) . ' -r ' . escapeshellarg( str_replace( "\n", ' ', $code ) ) . ' ' . escapeshellarg( dirname( J365TP_FILE ) . '/includes/class-maintenance.php' ) . ' 2>&1', $out );
	same( 'end', implode( ' ', $out ) );
} );

test( 'events never carry the error message', function () {
	$t = Telemetry::trace( new RuntimeException( 'maria@contoso.example' ) );
	same( 'RuntimeException', $t['class'] );
	ok( str_starts_with( $t['where'], 'test-operation.php:' ) && ! str_contains( json_encode( $t ), 'maria' ) );
} );

/* ------------------------------------------------------------ updates */
$zip     = 'release bytes';
$release = static fn( array $change = [], array $asset = [] ) => $change + [
	'tag_name' => 'v9.9.9', 'draft' => false, 'prerelease' => false, 'published_at' => '2026-12-29T00:00:00Z', 'body' => 'Notes <b>x</b>',
	'assets'   => [ $asset + [ 'name' => 'jornada365-tenant-portal.zip', 'digest' => 'sha256:' . hash( 'sha256', $zip ), 'browser_download_url' => Updater::REPO . '/releases/download/v9.9.9/jornada365-tenant-portal.zip' ] ],
];

test( 'only a published release with a verifiable ZIP is offered', function () use ( $release ) {
	same( '9.9.9', Updater::parse( $release() )['version'] );
	same( [], Updater::parse( $release( [ 'draft' => true ] ) ), 'draft' );
	same( [], Updater::parse( $release( [ 'prerelease' => true ] ) ), 'pre-release' );
	same( [], Updater::parse( $release( [ 'tag_name' => 'v9.9.9-beta' ] ) ), 'tag' );
	same( [], Updater::parse( $release( [], [ 'digest' => null ] ) ), 'no digest' );
	same( [], Updater::parse( $release( [], [ 'browser_download_url' => 'https://example.com/x.zip' ] ) ), 'another address' );
	same( [], Updater::parse( $release( [], [ 'name' => 'source.zip' ] ) ), 'another file' );
} );

test( 'WordPress receives the update of this plugin only', function () use ( $release ) {
	$GLOBALS['http'] = static fn() => http( 200, $release() );
	same( '9.9.9', Updater::offer( false, [], 'jornada365-tenant-portal/jornada365-tenant-portal.php' )['version'] );
	same( false, Updater::offer( false, [], 'other/other.php' ) );
	same( '<p>Notes &lt;b&gt;x&lt;/b&gt;</p>', Updater::details( false, 'plugin_information', (object) [ 'slug' => 'jornada365-tenant-portal' ] )->sections['changelog'] );
} );

test( 'a package that differs from the published hash is not installed', function () use ( $release, $zip ) {
	$GLOBALS['download'] = $zip;
	function download_url( $url, $timeout = 300 ) { $f = tempnam( sys_get_temp_dir(), 'j365' ); file_put_contents( $f, $GLOBALS['download'] ); return $f; }
	$package = $release()['assets'][0]['browser_download_url'];
	$file    = Updater::download( false, $package );
	same( $zip, is_string( $file ) ? file_get_contents( $file ) : $file->get_error_message() );
	unlink( $file );
	$GLOBALS['download'] = 'tampered';
	ok( is_wp_error( Updater::download( false, $package ) ), 'tampered file' );
	ok( is_wp_error( Updater::download( false, Updater::REPO . '/releases/download/v1.0.0/jornada365-tenant-portal.zip' ) ), 'old release' );
	same( false, Updater::download( false, Updater::REPO . '/releases/download/v9.9.9/jornada365-tenant-diagnostics.zip' ), 'the diagnostics plugin, published in the same release, checks its own file' );
	same( false, Updater::download( false, 'https://downloads.wordpress.org/plugin/x.zip' ), 'other plugins are not touched' );
} );
