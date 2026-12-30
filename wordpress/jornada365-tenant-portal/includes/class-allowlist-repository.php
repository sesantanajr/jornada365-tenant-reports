<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Per-tenant list of approved (homologated) applications.
 */
final class Allowlist_Repository {

	public const PLATFORMS   = [ 'any', 'windows', 'windowsMobile', 'windowsHolographic', 'macOS', 'iOS', 'iPadOS', 'androidOSP',
		'androidDeviceAdministrator', 'androidWorkProfile', 'androidDedicatedAndFullyManaged', 'chromeOS', 'linux', 'other', 'unknown', 'unknownFutureValue' ];
	public const MATCH_TYPES = [ 'exact', 'contains', 'prefix', 'regex' ];
	/** Every rule is tried against every app of the inventory. */
	public const MAX_RULES = 500;

	public static function all( string $tenant_id ): array {
		global $wpdb;
		$table = Installer::table( 'app_allowlist' );
		return $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE tenant_id = %s ORDER BY app_name ASC", strtolower( $tenant_id ) ), ARRAY_A ) ?: [];
	}

	public static function add( string $tenant_id, array $data, string $actor ): array {
		global $wpdb;
		$platforms = array_combine( array_map( 'strtolower', self::PLATFORMS ), self::PLATFORMS );
		$platform = strtolower( trim( (string) ( $data['platform'] ?? 'any' ) ) );
		if ( ! isset( $platforms[ $platform ] ) ) {
			throw new \InvalidArgumentException( 'Plataforma não reconhecida para esta regra.' );
		}
		$match_type = in_array( $data['match_type'] ?? '', self::MATCH_TYPES, true ) ? $data['match_type'] : 'exact';
		$row = [
			'tenant_id'  => strtolower( $tenant_id ),
			'app_name'   => 'regex' === $match_type ? self::expression( $data['app_name'] ?? '' ) : self::stored( $data['app_name'] ?? '' ),
			'publisher'  => self::stored( $data['publisher'] ?? '' ),
			'platform'   => $platforms[ $platform ],
			'match_type' => $match_type,
			'notes'      => mb_substr( sanitize_text_field( $data['notes'] ?? '' ), 0, 500 ),
			'created_by' => Privacy::uid( $actor ), // pseudonym only
			'created_at' => gmdate( 'Y-m-d H:i:s' ),
		];
		if ( '' === $row['app_name'] ) {
			throw new \InvalidArgumentException( 'Nome do aplicativo é obrigatório.' );
		}
		if ( 'regex' === $row['match_type'] && ( mb_strlen( $row['app_name'] ) > 200 || false === @preg_match( self::pattern( $row['app_name'] ), '' ) ) ) {
			throw new \InvalidArgumentException( 'Expressão regular inválida.' );
		}
		$table = Installer::table( 'app_allowlist' );
		// Asking again for a rule that exists (a second click, two administrators) keeps the one rule:
		// a copy approves nothing more and only takes the tenant closer to the limit.
		$found = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE tenant_id = %s AND app_name = %s AND publisher = %s AND platform = %s AND match_type = %s ORDER BY id ASC", $row['tenant_id'], $row['app_name'], $row['publisher'], $row['platform'], $row['match_type'] ), ARRAY_A ) ?: [];
		foreach ( $found as $same ) {
			// The database compares as its collation says ("Café" is "Cafe" there) and match() does not:
			// only the very same text is the same rule.
			if ( $same['app_name'] === $row['app_name'] && $same['publisher'] === $row['publisher'] ) {
				$same['id'] = (int) $same['id'];
				return $same;
			}
		}
		if ( (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE tenant_id = %s", $row['tenant_id'] ) ) >= self::MAX_RULES ) {
			throw new \InvalidArgumentException( 'Este tenant chegou ao limite de 500 regras. Remova regras antigas para criar outras.' );
		}
		if ( false === $wpdb->insert( Installer::table( 'app_allowlist' ), $row ) ) {
			throw new \RuntimeException( 'Não foi possível salvar a regra de homologação.' );
		}
		$row['id'] = (int) $wpdb->insert_id;
		Audit::log( 'allowlist_add', $tenant_id, $actor, $row );
		return $row;
	}

	public static function remove( string $tenant_id, int $id, string $actor ): bool {
		global $wpdb;
		$deleted = $wpdb->delete( Installer::table( 'app_allowlist' ), [ 'id' => $id, 'tenant_id' => strtolower( $tenant_id ) ] );
		if ( $deleted ) {
			Audit::log( 'allowlist_remove', $tenant_id, $actor, [ 'id' => $id ] );
		}
		return (bool) $deleted;
	}

	/**
	 * A name as a rule keeps it. What the inventory reports goes through the same steps before it is
	 * compared: Microsoft sends names with two spaces in a row, and a rule made from such a name would
	 * never be equal to it again.
	 */
	private static function stored( $value ): string {
		return mb_substr( sanitize_text_field( $value ), 0, 255 );
	}

	/**
	 * An expression as it was written: the cleaning of WordPress takes "(?<name>" for an HTML tag. Only
	 * control characters are left out, and pattern() counts on that.
	 */
	private static function expression( $value ): string {
		return is_string( $value ) ? trim( (string) preg_replace( '/[\x00-\x1F\x7F]+/u', '', $value ) ) : '';
	}

	/**
	 * The match limit stops expressions such as (a+)+$ from holding the server for seconds per app. The
	 * delimiter is a character no expression has, so that a "/" in the rule needs no treatment.
	 */
	private static function pattern( string $rule ): string {
		return "\x01(*LIMIT_MATCH=20000)" . $rule . "\x01iu";
	}

	/**
	 * @return string|null matching rule description, or null when not approved.
	 */
	public static function match( array $rules, string $name, string $publisher, string $platform ): ?string {
		if ( ! $rules ) {
			return null;
		}
		$name = self::stored( $name );
		$n    = mb_strtolower( $name );
		$p    = mb_strtolower( self::stored( $publisher ) );
		foreach ( $rules as $rule ) {
			if ( 'any' !== $rule['platform'] && strcasecmp( $rule['platform'], $platform ) !== 0 ) {
				continue;
			}
			$rn = mb_strtolower( trim( (string) $rule['app_name'] ) );
			$ok = match ( $rule['match_type'] ) {
				'contains' => '' !== $rn && str_contains( $n, $rn ),
				'prefix'   => '' !== $rn && str_starts_with( $n, $rn ),
				'regex'    => (bool) @preg_match( self::pattern( (string) $rule['app_name'] ), $name ),
				default    => $n === $rn,
			};
			if ( ! $ok ) {
				continue;
			}
			$rp = mb_strtolower( trim( (string) $rule['publisher'] ) );
			if ( '' !== $rp && ! str_contains( $p, $rp ) ) {
				continue;
			}
			return 'Allowlist: ' . $rule['app_name'] . ( '' !== $rp ? ' (' . $rule['publisher'] . ')' : '' );
		}
		return null;
	}
}
