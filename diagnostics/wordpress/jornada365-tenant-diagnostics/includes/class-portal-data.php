<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Reads the portal's own tables, never writes. Only the columns and the audit details in the lists
 * below leave this class: no person, no address, no text written by somebody, no report content.
 */
final class Portal_Data {

	/**
	 * Audit events that anybody on the internet can cause without ever entering the portal: before the
	 * portal knows who is asking, or with an account of a tenant that is not connected to it. The last
	 * one is the row the portal writes when those events reached their ceiling for the hour.
	 */
	private const UNVERIFIED = [
		'login_error', 'access_problem', 'login_denied_tenant', 'login_tenant_not_connected', 'login_app_unknown',
		'onboard_start', 'onboard_error', 'bootstrap_error', 'consent_error', 'consent_denied_tenant', 'audit_ceiling',
	];

	private static function table( string $name ): string {
		global $wpdb;
		return $wpdb->prefix . 'j365_' . $name;
	}

	private static function has( string $name ): bool {
		global $wpdb;
		static $known = [];
		$table = self::table( $name );
		return $known[ $table ] ??= $table === $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $table ) ) );
	}

	/** Version, settings that change how the portal behaves, and how many tenants it serves. */
	public static function summary(): array {
		$out = [ 'version' => Plugin::portal_version(), 'active' => '' !== Plugin::portal_version(), 'announces_events' => Plugin::portal_reports_events() ];
		if ( class_exists( '\\J365TP\\Settings' ) ) {
			$get              = static fn( string $key ) => \J365TP\Settings::get( $key );
			$out['model']     = \J365TP\Settings::per_tenant() ? 'per_tenant' : 'shared_app';
			$out['reports']   = array_values( array_filter( \J365TP\Settings::active_reports(), static fn( $r ): bool => is_string( $r ) && 1 === preg_match( '/^[a-z0-9_]{1,50}$/D', $r ) ) );
			$out['settings']  = [
				'session_ttl_hours'     => (int) $get( 'session_ttl_hours' ),
				'session_idle_minutes'  => (int) $get( 'session_idle_minutes' ),
				'audit_days'            => (int) $get( 'audit_days' ),
				'trust_cloudflare'      => (bool) $get( 'trust_cloudflare' ),
				'allow_consenter'       => (bool) $get( 'allow_consenter' ),
				'restricted_to_tenants' => '' !== trim( (string) $get( 'allowed_tenants' ) . (string) $get( 'company_tenant_id' ) ),
				'authorized_roles'      => count( (array) $get( 'allowed_roles' ) ),
				'portal_page'           => 'publish' === get_post_status( (int) $get( 'portal_page_id' ) ),
			];
		}
		$out['tenants'] = self::tenants();
		$out['jobs']    = self::jobs();
		return $out;
	}

	/** Tenants by state. */
	public static function tenants(): array {
		global $wpdb;
		if ( ! self::has( 'tenants' ) ) {
			return [];
		}
		$rows = $wpdb->get_results( 'SELECT status, COUNT(*) AS n FROM ' . self::table( 'tenants' ) . ' GROUP BY status', ARRAY_A ) ?: []; // phpcs:ignore WordPress.DB.PreparedSQL
		$out  = [];
		foreach ( $rows as $r ) {
			$out[ Scrubber::code( $r['status'] ) ?: 'other' ] = (int) $r['n'];
		}
		return $out;
	}

	/** Reports the portal is keeping right now, and the size of the largest one. */
	public static function jobs(): array {
		global $wpdb;
		if ( ! self::has( 'jobs' ) ) {
			return [];
		}
		$rows = $wpdb->get_results( 'SELECT status, COUNT(*) AS n, MAX(LENGTH(state)) AS bytes, MIN(updated_at) AS oldest FROM ' . self::table( 'jobs' ) . ' GROUP BY status', ARRAY_A ) ?: []; // phpcs:ignore WordPress.DB.PreparedSQL
		$out  = [];
		foreach ( $rows as $r ) {
			$out[] = [ 'status' => Scrubber::code( $r['status'] ), 'count' => (int) $r['n'], 'largest_kb' => (int) ceil( (int) $r['bytes'] / KB_IN_BYTES ), 'oldest' => Store::iso( $r['oldest'] ) ];
		}
		return $out;
	}

	/** How often each audit event happened. */
	public static function audit_counts( int $days ): array {
		global $wpdb;
		if ( ! self::has( 'audit' ) ) {
			return [];
		}
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT action, COUNT(*) AS n, MAX(ts) AS last_at FROM ' . self::table( 'audit' ) . ' WHERE ts >= %s GROUP BY action ORDER BY n DESC LIMIT 100', gmdate( 'Y-m-d H:i:s', time() - $days * DAY_IN_SECONDS ) ), ARRAY_A ) ?: []; // phpcs:ignore WordPress.DB.PreparedSQL
		$out  = [];
		foreach ( $rows as $r ) {
			$action = Scrubber::code( $r['action'] );
			if ( '' !== $action ) {
				$out[] = [ 'action' => $action, 'count' => (int) $r['n'], 'last_at' => Store::iso( $r['last_at'] ), 'unverified' => in_array( $action, self::UNVERIFIED, true ) ];
			}
		}
		return $out;
	}

	/** The last audit events, without people: who did it stays in the portal. */
	public static function audit( int $days, int $limit = 100, string $action = '' ): array {
		global $wpdb;
		if ( ! self::has( 'audit' ) ) {
			return [];
		}
		$args  = [ gmdate( 'Y-m-d H:i:s', time() - $days * DAY_IN_SECONDS ) ];
		$where = '';
		if ( '' !== $action ) {
			$where  = ' AND action = %s';
			$args[] = $action;
		}
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT ts, tenant_id, action, details FROM ' . self::table( 'audit' ) . ' WHERE ts >= %s' . $where . ' ORDER BY id DESC LIMIT %d', [ ...$args, $limit ] ), ARRAY_A ) ?: []; // phpcs:ignore WordPress.DB.PreparedSQL
		$out  = [];
		foreach ( $rows as $r ) {
			$name  = Scrubber::code( $r['action'] );
			$out[] = array_filter(
				[ 'at' => Store::iso( $r['ts'] ), 'action' => $name, 'organization' => Scrubber::organization( (string) $r['tenant_id'] ), 'unverified' => in_array( $name, self::UNVERIFIED, true ) ] + self::details( (string) $r['details'] ),
				static fn( $v ): bool => '' !== $v && false !== $v && null !== $v
			);
		}
		return $out;
	}

	/** Details that say what happened. A sentence never passes: older versions wrote names in some of them. */
	private static function details( string $json ): array {
		$data = json_decode( $json, true );
		$data = is_array( $data ) ? $data : [];
		$out  = [];
		foreach ( [ 'report', 'code', 'stage', 'reason', 'problem', 'step', 'kind' ] as $key ) {
			$out[ $key ] = Scrubber::code( $data[ $key ] ?? '' );
		}
		foreach ( [ 'rows', 'status', 'ms' ] as $key ) {
			$out[ $key ] = is_numeric( $data[ $key ] ?? null ) ? (int) $data[ $key ] : null;
		}
		$out['version'] = is_string( $data['version'] ?? null ) && preg_match( '/^[\d.]{1,20}$/D', $data['version'] ) ? $data['version'] : '';
		$out['where']   = is_string( $data['where'] ?? null ) && preg_match( '/^[\w.-]{1,60}:\d{1,6}$/D', $data['where'] ) ? $data['where'] : '';
		$out['aadsts']  = preg_match( '/\bAADSTS(\d{4,8})\b/', $json, $m ) ? 'AADSTS' . $m[1] : '';
		return $out;
	}

	/** Last maintenance of the portal: by WP-Cron and by a visit. */
	public static function maintenance(): array {
		$last = get_option( 'j365tp_maintenance', [] );
		$last = is_array( $last ) ? $last : [];
		$next = wp_next_scheduled( 'j365tp_hourly_maintenance' );
		return [
			'last_cron'  => empty( $last['cron'] ) ? '' : gmdate( 'Y-m-d\TH:i:s\Z', (int) $last['cron'] ),
			'last_purge' => empty( $last['purge'] ) ? '' : gmdate( 'Y-m-d\TH:i:s\Z', (int) $last['purge'] ),
			'next'       => $next ? gmdate( 'Y-m-d\TH:i:s\Z', $next ) : '',
		];
	}
}
