<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Tables, the read-only role, the daily cleanup, and their removal. */
final class Installer {

	public const CRON       = 'j365td_daily';
	public const ROLE       = 'j365td_reader';
	public const CAPABILITY = 'j365td_read';
	private const DB        = '2';

	public static function table( string $name ): string {
		global $wpdb;
		return $wpdb->prefix . 'j365td_' . $name;
	}

	public static function activate(): void {
		self::create_tables();
		self::create_role();
		update_option( 'j365td_db', self::DB );
		if ( ! wp_next_scheduled( self::CRON ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', self::CRON );
		}
	}

	public static function deactivate(): void {
		wp_clear_scheduled_hook( self::CRON );
	}

	/** An update by file replacement does not run the activation hook. */
	public static function maybe_upgrade(): void {
		if ( self::DB !== get_option( 'j365td_db' ) ) {
			self::activate();
		}
	}

	private static function create_role(): void {
		// Only this capability: without "read", the account cannot open the WordPress panel.
		remove_role( self::ROLE );
		add_role( self::ROLE, 'Leitor do diagnóstico (MCP)', [ self::CAPABILITY => true ] );
		$admin = get_role( 'administrator' );
		if ( $admin && ! $admin->has_cap( self::CAPABILITY ) ) {
			$admin->add_cap( self::CAPABILITY );
		}
	}

	private static function create_tables(): void {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$charset = $wpdb->get_charset_collate();
		$events  = self::table( 'events' );
		$runs    = self::table( 'runs' );
		// One row per day and kind of occurrence: a problem that repeats a thousand times is one row.
		dbDelta(
			"CREATE TABLE {$events} (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			day DATE NOT NULL,
			fingerprint CHAR(32) NOT NULL,
			kind VARCHAR(12) NOT NULL,
			name VARCHAR(190) NOT NULL,
			code VARCHAR(80) NOT NULL DEFAULT '',
			hits INT UNSIGNED NOT NULL DEFAULT 0,
			total_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
			max_ms INT UNSIGNED NOT NULL DEFAULT 0,
			detail TEXT NULL,
			first_at DATETIME NOT NULL,
			last_at DATETIME NOT NULL,
			PRIMARY KEY  (id),
			UNIQUE KEY occurrence (day, fingerprint),
			KEY kind_day (kind, day)
		) {$charset};"
		);
		dbDelta(
			"CREATE TABLE {$runs} (
			run CHAR(12) NOT NULL,
			report VARCHAR(50) NOT NULL DEFAULT '',
			outcome VARCHAR(10) NOT NULL DEFAULT 'running',
			code VARCHAR(80) NOT NULL DEFAULT '',
			steps INT UNSIGNED NOT NULL DEFAULT 0,
			pages INT UNSIGNED NOT NULL DEFAULT 0,
			result_rows INT UNSIGNED NULL,
			calls INT UNSIGNED NOT NULL DEFAULT 0,
			throttled INT UNSIGNED NOT NULL DEFAULT 0,
			failed_calls INT UNSIGNED NOT NULL DEFAULT 0,
			work_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
			calls_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
			peak_mb INT UNSIGNED NOT NULL DEFAULT 0,
			version VARCHAR(20) NOT NULL DEFAULT '',
			started_at DATETIME NOT NULL,
			updated_at DATETIME NOT NULL,
			PRIMARY KEY  (run),
			KEY started_at (started_at)
		) {$charset};"
		);
		// Tables of version 1: the number of rows was 0 when the portal had not said it. dbDelta does not
		// change whether a column accepts NULL, and those zeros cannot be told from a real one: they
		// become "not said".
		if ( '1' === get_option( 'j365td_db' ) && false !== $wpdb->query( "ALTER TABLE {$runs} MODIFY result_rows INT UNSIGNED NULL DEFAULT NULL" ) ) { // phpcs:ignore WordPress.DB.PreparedSQL
			$wpdb->query( "UPDATE {$runs} SET result_rows = NULL WHERE result_rows = 0" ); // phpcs:ignore WordPress.DB.PreparedSQL
		}
	}

	/** Tables that should exist and do not. */
	public static function missing_tables(): array {
		global $wpdb;
		return array_values(
			array_filter(
				[ self::table( 'events' ), self::table( 'runs' ) ],
				static fn( string $t ): bool => $t !== $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $t ) ) )
			)
		);
	}

	/** Leaves nothing behind: tables, settings, role, capability, schedule and the account of the MCP. */
	public static function uninstall(): void {
		global $wpdb;
		Access::revoke();
		wp_clear_scheduled_hook( self::CRON );
		foreach ( [ 'events', 'runs' ] as $name ) {
			$wpdb->query( 'DROP TABLE IF EXISTS ' . self::table( $name ) ); // phpcs:ignore WordPress.DB.PreparedSQL
		}
		remove_role( self::ROLE );
		$admin = get_role( 'administrator' );
		if ( $admin ) {
			$admin->remove_cap( self::CAPABILITY );
		}
		foreach ( [ 'j365td_db', 'j365td_settings', 'j365td_key', 'j365td_access' ] as $option ) {
			delete_option( $option );
		}
		delete_site_transient( Updater::CACHE );
	}
}
