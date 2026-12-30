<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Puts the pieces together. */
final class Plugin {

	/** Folder of the portal, the plugin this one watches. */
	public const PORTAL = 'jornada365-tenant-portal';

	public static function boot(): void {
		add_action( 'init', [ Installer::class, 'maybe_upgrade' ], 5 );
		add_action( Installer::CRON, [ Store::class, 'purge' ] );
		Abilities::register();
		Access::register();
		Site_Health::register();
		Updater::register();
		if ( is_admin() ) {
			Admin_Page::register();
		}
	}

	/** Version of the active portal, or '' when it is not running. */
	public static function portal_version(): string {
		return defined( 'J365TP_VERSION' ) ? (string) J365TP_VERSION : '';
	}

	/** Before version 2.1.0 the portal does not say when a report starts, ends or fails. */
	public static function portal_reports_events(): bool {
		return class_exists( '\\J365TP\\Telemetry' );
	}
}
