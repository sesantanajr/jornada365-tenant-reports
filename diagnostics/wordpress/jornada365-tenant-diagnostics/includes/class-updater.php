<?php
namespace J365TD;

use WP_Error;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Updates in the WordPress panel, from the official releases on GitHub ("Update URI" in the plugin
 * header). A file is installed only when its SHA-256 matches the one GitHub published for it.
 * The portal, this plugin and the MCP server are published together: one release, one version.
 */
final class Updater {

	public const REPO  = 'https://github.com/sesantanajr/jornada365-tenant-reports';
	public const CACHE = 'j365td_release';
	private const API  = 'https://api.github.com/repos/sesantanajr/jornada365-tenant-reports/releases/latest';
	private const SLUG = 'jornada365-tenant-diagnostics';

	public static function register(): void {
		add_filter( 'update_plugins_github.com', [ self::class, 'offer' ], 10, 3 );
		add_filter( 'plugins_api', [ self::class, 'details' ], 10, 3 );
		add_filter( 'upgrader_pre_download', [ self::class, 'download' ], 10, 2 );
	}

	/** Latest release, or [] when GitHub did not answer or the release has no verifiable ZIP. */
	private static function release( bool $fresh = false ): array {
		$cached = $fresh ? false : get_site_transient( self::CACHE );
		if ( is_array( $cached ) ) {
			return $cached;
		}
		$r       = wp_safe_remote_get( self::API, [ 'timeout' => 10, 'headers' => [ 'Accept' => 'application/vnd.github+json' ] ] );
		$data    = 200 === (int) wp_remote_retrieve_response_code( $r ) ? json_decode( (string) wp_remote_retrieve_body( $r ), true ) : null;
		$release = self::parse( is_array( $data ) ? $data : [] );
		set_site_transient( self::CACHE, $release, $release ? 6 * HOUR_IN_SECONDS : HOUR_IN_SECONDS );
		return $release;
	}

	/** Reads GitHub's answer. A draft, a pre-release or a ZIP without a digest is never offered. */
	public static function parse( array $data ): array {
		$version = preg_match( '/^v?(\d+\.\d+\.\d+)$/D', (string) ( $data['tag_name'] ?? '' ), $m ) ? $m[1] : '';
		if ( '' === $version || ! empty( $data['draft'] ) || ! empty( $data['prerelease'] ) ) {
			return [];
		}
		foreach ( (array) ( $data['assets'] ?? [] ) as $asset ) {
			$url = (string) ( $asset['browser_download_url'] ?? '' );
			if ( self::SLUG . '.zip' === ( $asset['name'] ?? '' )
				&& str_starts_with( $url, self::REPO . '/releases/download/' )
				&& preg_match( '/^sha256:([a-f0-9]{64})$/D', (string) ( $asset['digest'] ?? '' ), $hash ) ) {
				return [
					'version' => $version,
					'package' => $url,
					'sha256'  => $hash[1],
					'url'     => self::REPO . '/releases/tag/' . rawurlencode( (string) $data['tag_name'] ),
					'notes'   => mb_substr( (string) ( $data['body'] ?? '' ), 0, 20000 ),
					'date'    => (string) ( $data['published_at'] ?? '' ),
				];
			}
		}
		return [];
	}

	/** WordPress compares the versions; this only says which one is the latest. */
	public static function offer( $update, $plugin, $file ) {
		$release = plugin_basename( J365TD_FILE ) === $file ? self::release() : [];
		return $release ? [ 'slug' => self::SLUG, 'version' => $release['version'], 'url' => $release['url'], 'package' => $release['package'] ] : $update;
	}

	/** "View version details" in the plugins screen. */
	public static function details( $result, $action, $args ) {
		$release = 'plugin_information' === $action && self::SLUG === ( $args->slug ?? '' ) ? self::release() : [];
		if ( ! $release ) {
			return $result;
		}
		return (object) [
			'name'          => 'Tenant Jornada365 Diagnóstico',
			'slug'          => self::SLUG,
			'version'       => $release['version'],
			'author'        => 'Sérgio Sant&#039;Ana Júnior',
			'homepage'      => self::REPO,
			'download_link' => $release['package'],
			'last_updated'  => $release['date'],
			'sections'      => [ 'changelog' => wpautop( esc_html( $release['notes'] ) ) ],
		];
	}

	/** Downloads the package of this plugin and compares its SHA-256 before WordPress opens the file. */
	public static function download( $reply, $package ) {
		// Only the file of this plugin: the portal is published in the same releases and checks its own.
		if ( false !== $reply || ! is_string( $package ) || ! str_starts_with( $package, self::REPO . '/releases/download/' ) || ! str_ends_with( $package, '/' . self::SLUG . '.zip' ) ) {
			return $reply;
		}
		$release = self::release();
		if ( ( $release['package'] ?? '' ) !== $package ) {
			$release = self::release( true );
		}
		if ( ( $release['package'] ?? '' ) !== $package ) {
			return new WP_Error( 'j365td_update', 'A versão oferecida não é mais a atual. Verifique as atualizações de novo.' );
		}
		$file = download_url( $package, 300 );
		if ( is_wp_error( $file ) ) {
			return $file;
		}
		if ( ! hash_equals( $release['sha256'], (string) hash_file( 'sha256', $file ) ) ) {
			wp_delete_file( $file );
			return new WP_Error( 'j365td_update', 'O arquivo baixado é diferente do publicado (SHA-256). A atualização foi cancelada.' );
		}
		return $file;
	}
}
