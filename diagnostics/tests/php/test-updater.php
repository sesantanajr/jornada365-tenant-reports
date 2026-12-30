<?php
require __DIR__ . '/lib.php';
require_once ABSPATH . 'wp-admin/includes/file.php';
use J365TD\Updater;

function release( array $change = [], array $asset = [] ): array {
	$zip = 'jornada365-tenant-diagnostics.zip';
	return $change + [ 'tag_name' => 'v9.0.0', 'draft' => false, 'prerelease' => false, 'body' => 'Notas <script>', 'published_at' => '2027-01-01T00:00:00Z', 'assets' => [ $asset + [ 'name' => $zip, 'browser_download_url' => Updater::REPO . '/releases/download/v9.0.0/' . $zip, 'digest' => 'sha256:' . hash( 'sha256', 'arquivo' ) ] ] ];
}

test( 'only a complete official release is accepted', function () {
	same( '9.0.0', Updater::parse( release() )['version'] );
	foreach ( [ release( [ 'draft' => true ] ), release( [ 'prerelease' => true ] ), release( [ 'tag_name' => '9.0' ] ), release( [ 'assets' => [] ] ), release( [], [ 'digest' => null ] ), release( [], [ 'name' => 'outro.zip' ] ), release( [], [ 'browser_download_url' => 'https://github.com/outro/repo/releases/download/v9.0.0/x.zip' ] ), [] ] as $bad ) {
		same( [], Updater::parse( $bad ) );
	}
} );

test( 'WordPress receives the update of this plugin and of no other', function () {
	delete_site_transient( Updater::CACHE );
	$GLOBALS['answers'] = [ 'api.github.com' => [ 200, release() ] ];
	same( '9.0.0', apply_filters( 'update_plugins_github.com', false, [], PLUGIN, [] )['version'] );
	same( false, apply_filters( 'update_plugins_github.com', false, [], 'outro/outro.php', [] ) );
	ok( str_contains( apply_filters( 'plugins_api', false, 'plugin_information', (object) [ 'slug' => 'jornada365-tenant-diagnostics' ] )->sections['changelog'], '&lt;script&gt;' ) );
} );

test( 'a file that is not the published one is refused', function () {
	delete_site_transient( Updater::CACHE );
	$url  = release()['assets'][0]['browser_download_url'];
	$give = 'arquivo';
	add_filter( 'pre_http_request', static function ( $a, $args, $address ) use ( $url, &$give ) {
		if ( $address !== $url ) {
			return $a;
		}
		file_put_contents( $args['filename'], $give );
		return [ 'headers' => [], 'body' => '', 'response' => [ 'code' => 200, 'message' => '' ], 'cookies' => [], 'filename' => $args['filename'] ];
	}, PHP_INT_MAX, 3 );
	$file = apply_filters( 'upgrader_pre_download', false, $url );
	ok( is_string( $file ) && 'arquivo' === file_get_contents( $file ), show( $file ) );
	unlink( $file );
	$give = 'outro arquivo';
	ok( is_wp_error( apply_filters( 'upgrader_pre_download', false, $url ) ) );
	ok( is_wp_error( apply_filters( 'upgrader_pre_download', false, Updater::REPO . '/releases/download/v8.0.0/jornada365-tenant-diagnostics.zip' ) ), 'an old address' );
	same( false, apply_filters( 'upgrader_pre_download', false, Updater::REPO . '/releases/download/v9.0.0/jornada365-tenant-portal.zip' ), 'the portal, published in the same release, checks its own file' );
	same( false, apply_filters( 'upgrader_pre_download', false, 'https://downloads.wordpress.org/x.zip' ) );
	delete_site_transient( Updater::CACHE );
} );
