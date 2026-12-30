<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Connected tenants (one row per Entra tenant that granted admin consent).
 *
 * Data minimization: only the tenant ID, its status (for operator revocation), dates and the
 * tenant's own portal preferences are kept. Organization name/domain are never stored (they are
 * read live from Microsoft Graph at sign-in); people are stored only as keyed pseudonyms.
 */
final class Tenant_Repository {

	public static function get( string $tenant_id ): ?array {
		global $wpdb;
		$table = Installer::table( 'tenants' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE tenant_id = %s", strtolower( $tenant_id ) ), ARRAY_A );
		if ( ! $row ) {
			return null;
		}
		$row['settings'] = json_decode( (string) $row['settings'], true ) ?: [];
		return $row;
	}

	public static function all(): array {
		global $wpdb;
		$table = Installer::table( 'tenants' );
		$rows  = $wpdb->get_results( "SELECT * FROM {$table} ORDER BY consented_at DESC", ARRAY_A ) ?: [];
		foreach ( $rows as &$row ) {
			$row['settings'] = json_decode( (string) $row['settings'], true ) ?: [];
		}
		return $rows;
	}

	public static function upsert( string $tenant_id, array $fields ): void {
		unset( $fields['display_name'], $fields['default_domain'] ); // never stored
		if ( isset( $fields['consented_by'] ) ) {
			$fields['consented_by'] = Privacy::uid( (string) $fields['consented_by'] );
		}
		global $wpdb;
		$table     = Installer::table( 'tenants' );
		$tenant_id = strtolower( $tenant_id );
		$now       = gmdate( 'Y-m-d H:i:s' );
		$existing  = self::get( $tenant_id );

		if ( isset( $fields['settings'] ) && is_array( $fields['settings'] ) ) {
			$fields['settings'] = wp_json_encode( $fields['settings'] );
		}
		$fields['updated_at'] = $now;

		if ( $existing ) {
			$wpdb->update( $table, $fields, [ 'tenant_id' => $tenant_id ] );
		} else {
			$fields['tenant_id']  = $tenant_id;
			$fields['created_at'] = $now;
			$fields['status']     = $fields['status'] ?? 'active';
			$wpdb->insert( $table, $fields );
		}
	}

	public static function set_status( string $tenant_id, string $status ): void {
		self::upsert( $tenant_id, [ 'status' => $status ] );
		if ( 'active' !== $status ) {
			Identity_History::disable( $tenant_id );
			Session::destroy_for_tenant( $tenant_id );
			Token_Service::forget( $tenant_id );
		}
	}

	public static function delete( string $tenant_id ): void {
		global $wpdb;
		$tenant_id = strtolower( $tenant_id );
		Tenant_Logo::forget( $tenant_id );
		Token_Service::forget( $tenant_id );
		foreach ( [ 'tenants', 'jobs', 'app_allowlist', 'identity_history' ] as $t ) {
			$wpdb->delete( Installer::table( $t ), [ 'tenant_id' => $tenant_id ] );
		}
	}

	public static function touch_login( string $tenant_id ): void {
		self::upsert( $tenant_id, [ 'last_login_at' => gmdate( 'Y-m-d 00:00:00' ) ] ); // day precision only
	}

	public static function get_setting( array $tenant, string $key, $fallback ) {
		return $tenant['settings'][ $key ] ?? $fallback;
	}

	/** Per-tenant model: client ID of the tenant's own "Tenant Jornada365" app ('' = not connected). */
	public static function client_id( ?array $tenant ): string {
		$id = strtolower( (string) ( $tenant['settings']['client_id'] ?? '' ) );
		return preg_match( '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id ) ? $id : '';
	}

	/**
	 * Per-tenant model: records the tenant's own app (public identifiers only — no secret exists).
	 *
	 * @param string $mode auto (created by the portal) | manual (created by the admin in Entra)
	 * @return bool whether the database kept it. Without the app, every call of the portal is refused.
	 */
	public static function register_app( string $tenant_id, string $client_id, string $object_id, string $by_upn, string $mode ): bool {
		$tenant = self::get( $tenant_id );
		$app    = [
			'client_id'     => strtolower( $client_id ),
			'app_object_id' => strtolower( $object_id ),
			'app_mode'      => in_array( $mode, [ 'auto', 'manual' ], true ) ? $mode : 'auto',
			'app_signature' => Settings::app_signature(),
			'app_at'        => gmdate( 'Y-m-d H:i:s' ),
		];
		$fields = [];
		if ( ! $tenant || 'revoked' !== (string) $tenant['status'] ) {
			$fields['status'] = 'active'; // an operator revocation is never undone by a reconnection
		}
		if ( ! $tenant || '' === (string) ( $tenant['consented_by'] ?? '' ) ) {
			$fields['consented_at'] = gmdate( 'Y-m-d H:i:s' );
			$fields['consented_by'] = $by_upn; // stored as a pseudonym by upsert()
		}
		if ( ! $tenant ) {
			self::upsert( $tenant_id, $fields + [ 'settings' => $app ] );
			return '' !== $app['client_id'] && self::client_id( self::get( $tenant_id ) ) === $app['client_id'];
		}
		self::upsert( $tenant_id, $fields );
		// Over the settings as they are at this instant: a preference changed meanwhile is kept.
		return null !== self::update_settings( $tenant_id, $app );
	}

	/**
	 * Merges a patch into the settings of a tenant and returns them, or null when nothing was written.
	 *
	 * The write happens only over the settings that were read. If someone else changed them in between
	 * (since the revision in $if_rev, or during this call), the caller gets null and reads again,
	 * instead of undoing that change without noticing.
	 */
	public static function update_settings( string $tenant_id, array $patch, ?int $if_rev = null ): ?array {
		global $wpdb;
		$table     = Installer::table( 'tenants' );
		$tenant_id = strtolower( $tenant_id );
		for ( $try = 0; $try < 3; $try++ ) {
			$raw = $wpdb->get_var( $wpdb->prepare( "SELECT settings FROM {$table} WHERE tenant_id = %s", $tenant_id ) );
			if ( null === $raw ) {
				// A tenant recorded by the model before 1.2 has no settings yet.
				$wpdb->query( $wpdb->prepare( "UPDATE {$table} SET settings = '{}' WHERE tenant_id = %s AND settings IS NULL", $tenant_id ) );
				$raw = $wpdb->get_var( $wpdb->prepare( "SELECT settings FROM {$table} WHERE tenant_id = %s", $tenant_id ) );
				if ( null === $raw ) {
					return null; // no such tenant
				}
			}
			$current = json_decode( (string) $raw, true ) ?: [];
			$rev     = (int) ( $current['_rev'] ?? 0 );
			if ( null !== $if_rev && $if_rev !== $rev ) {
				return null;
			}
			$settings = [ '_rev' => $rev + 1 ] + array_merge( $current, $patch );
			if ( isset( $settings['extra_users'] ) ) {
				$settings['extra_users'] = Privacy::uids( (array) $settings['extra_users'] ); // pseudonyms only
			}
			if ( isset( $settings['extra_access'] ) ) {
				// A profile belongs to an entry of the list: none outlives the entry it was written for.
				$settings['extra_access'] = array_intersect_key( (array) $settings['extra_access'], array_flip( (array) ( $settings['extra_users'] ?? [] ) ) );
			}
			$done = $wpdb->update( $table, [ 'settings' => wp_json_encode( $settings ), 'updated_at' => gmdate( 'Y-m-d H:i:s' ) ], [ 'tenant_id' => $tenant_id, 'settings' => (string) $raw ] );
			if ( 1 === $done ) {
				return $settings;
			}
			if ( false === $done || null !== $if_rev ) {
				return null;
			}
		}
		return null;
	}

	/**
	 * Who may run actions in this tenant (decided by a Global Administrator / Privileged Role Administrator):
	 *  roles — only Entra roles that already include the Intune/Exchange RBAC (default, least privilege)
	 *  rbac  — anyone authorized in the portal; Microsoft enforces each person's Intune/Exchange RBAC
	 *          (e.g. Intune Help Desk Operator limited by scope tags, Exchange custom role groups)
	 *  off   — actions disabled for the tenant
	 */
	public const ACTION_SCOPES = [ 'roles', 'rbac', 'off' ];

	public static function action_scope( ?array $tenant ): string {
		$v = (string) ( $tenant['settings']['actions_scope'] ?? 'roles' );
		return in_array( $v, self::ACTION_SCOPES, true ) ? $v : 'roles';
	}

	/**
	 * Settings as exposed to the portal. Pseudonyms are never returned: everyone learns how many additional
	 * people there are, and whoever may manage the access also gets the list, by masked hint. The prices
	 * of the licenses go only to who can open the licensing report.
	 */
	public static function public_settings( array $tenant, bool $with_access = false, string $viewer = '', bool $with_licensing = false ): array {
		$s = array_merge( [ 'auto_approve_intune_apps' => true, 'trust_microsoft_publisher' => false, 'extra_users' => [] ], $tenant['settings'] ?? [] );
		return [
			'auto_approve_intune_apps'  => (bool) $s['auto_approve_intune_apps'],
			'recognize_windows_components' => (bool) ( $s['recognize_windows_components'] ?? true ),
			'trust_microsoft_publisher' => (bool) $s['trust_microsoft_publisher'],
			'extra_users_count'         => count( (array) $s['extra_users'] ),
			'actions_scope'             => self::action_scope( $tenant ),
		] + ( $with_access ? [ 'extra_users' => Access::listing( $tenant, null, $viewer ) ] : [] )
			+ ( $with_licensing ? [ License_Pricing::KEY => License_Pricing::shown( $tenant ) ] : [] );
	}
}
