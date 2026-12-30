<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Hourly housekeeping (WP-Cron). On high-traffic sites, trigger wp-cron from the system cron.
 */
final class Maintenance {

	/** When maintenance last ran: "cron" by WP-Cron, "purge" the removal of expired data (any origin). */
	public const LAST_RUN = 'j365tp_maintenance';
	/** Expired data waits at most this long when WP-Cron is not running. */
	private const OVERDUE = 2 * HOUR_IN_SECONDS;

	public function register(): void {
		add_action( 'j365tp_hourly_maintenance', [ $this, 'run' ] );
		add_action( 'j365tp_identity_score_work', [ Identity_Score_Schedule::class, 'run' ] );
		add_action( 'j365tp_brand_refresh', [ Brand::class, 'refresh' ] );
		add_action( 'shutdown', [ self::class, 'purge_if_overdue' ] );
	}

	/** One step failing never stops the others; expired data goes first. */
	public function run(): void {
		self::mark( [ 'cron' => time(), 'purge' => time(), 'jobs' => time() ] );
		self::steps( self::PURGE + [
			'identity_schedule' => [ Identity_Score_Schedule::class, 'run' ],
			'brand'             => [ self::class, 'retry_brand' ],
			// Microsoft's public license catalog (friendly SKU names): refreshed weekly, built-in copy as fallback.
			'sku_catalog'       => [ Sku_Catalog::class, 'maybe_refresh' ],
		] );
	}

	private const PURGE = [
		'jobs'             => [ Jobs::class, 'purge_old' ],
		'audit'            => [ Audit::class, 'purge' ],
		'identity_history' => [ Identity_History::class, 'purge_expired' ],
		'transients'       => [ self::class, 'expired_transients' ],
	];

	/**
	 * WP-Cron can be off or stuck. The first visit after two hours removes the expired data, once the page
	 * was sent. What a report left behind does not wait that long: it is promised to last Jobs::TTL.
	 */
	public static function purge_if_overdue(): void {
		// The plugin can be deleted while it is loaded ("wp plugin uninstall --deactivate").
		if ( ! is_file( J365TP_FILE ) ) {
			return;
		}
		$last = self::last();
		if ( time() - (int) ( $last['purge'] ?? 0 ) >= self::OVERDUE ) {
			self::mark( [ 'purge' => time(), 'jobs' => time() ] );
			self::steps( self::PURGE );
		} elseif ( time() - (int) ( $last['jobs'] ?? $last['purge'] ?? 0 ) >= Jobs::TTL ) {
			self::mark( [ 'jobs' => time() ] );
			self::steps( [ 'jobs' => self::PURGE['jobs'] ] );
		}
	}

	/**
	 * Limits, ended sessions and single-use marks are transients. Without an object cache each one is two
	 * rows of wp_options, and WordPress removes the expired ones once a day: with many visitors that is a
	 * day of rows. This is the same cleanup of WordPress, done with the rest of the expired data.
	 */
	public static function expired_transients(): void {
		if ( function_exists( 'delete_expired_transients' ) ) {
			delete_expired_transients();
		}
	}

	public static function last(): array {
		$last = get_option( self::LAST_RUN, [] );
		return is_array( $last ) ? $last : [];
	}

	private static function mark( array $times ): void {
		update_option( self::LAST_RUN, array_merge( self::last(), $times ), true );
	}

	private static function steps( array $steps ): void {
		foreach ( $steps as $name => $step ) {
			try {
				$step();
			} catch ( \Throwable $e ) {
				Telemetry::emit( 'maintenance_error', [ 'step' => $name ] + Telemetry::trace( $e ) );
			}
		}
	}

	/** Brand assets missing (e.g. the logo host was unreachable at upgrade time): retry. */
	public static function retry_brand(): void {
		if ( Settings::get( 'logo_source_url' ) && '' === Brand::wordmark_url() && empty( Brand::meta()['origin'] ) ) {
			Brand::refresh_from_url();
		}
	}
}
