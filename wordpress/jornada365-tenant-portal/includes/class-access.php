<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * What a signed-in person may open in the portal.
 *
 * Whoever holds one of the allowed directory roles, or approved the app in the last 24 hours, sees
 * everything: Entra ID governs those people. Whoever enters only through the tenant's list of
 * additional users gets the profile an administrator of the tenant gave them: which areas, whether
 * actions and the access log are included, and until when.
 *
 * An entry of the list is tied to the object ID of an account, which never changes hands: the
 * administrator types an address, the tenant's directory says which account it is, and the list keeps
 * the keyed pseudonym of that ID with a masked hint of the address ("ma•••@contoso.com"). No address
 * is kept. An entry made before 3.0.1 was tied to the sign-in name: it keeps what it had and is tied
 * to the account at that person's next sign-in.
 *
 * The pseudonym comes from the keys of wp-config.php. When they change, nobody has the pseudonym of an
 * entry made before any more: it opens nothing, and the list says so (Crypto::key_print()).
 */
final class Access {

	/** Areas of a profile, in the order of the menu, and the reports of each one. */
	public const AREAS = [
		'overview'  => [ 'overview', 'health' ],
		'identity'  => [ 'identity', 'mfa', 'guests', 'privileged', 'risk' ],
		'devices'   => [ 'devices', 'device_compliance', 'devicescore', 'apps', 'app_devices', 'managed_apps', 'app_assignments', 'intune_assignments', 'app_failures' ],
		'security'  => [ 'posture', 'defender', 'aigov', 'copilot', 'changes', 'ca', 'authpolicies', 'appsec', 'securescore', 'identityscore' ],
		'licensing' => [ 'licensing', 'usage' ],
		'exchange'  => [ 'mailboxes', 'storage' ],
		'directory' => [ 'groups', 'domains' ],
	];

	public const MAX_USERS = 200;

	/** How many addresses one request may ask the directory about. */
	public const MAX_AT_ONCE = 20;

	/** How far ahead an access may be dated. */
	private const MAX_YEARS = 5;

	private const GUID = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/D';

	/** Everything, for people Entra ID governs and for entries older than profiles. */
	private static function everything( string $via ): array {
		return [ 'via' => $via, 'full' => true, 'areas' => [ '*' ], 'actions' => true, 'audit' => true, 'until' => '' ];
	}

	/** Nothing: a session whose reason to be here could not be found again. */
	private static function nothing(): array {
		return [ 'via' => 'none', 'full' => false, 'areas' => [], 'actions' => false, 'audit' => false, 'until' => '' ];
	}

	/**
	 * The access of a session, read again on every request: a profile changed by an administrator
	 * applies on the next click of the person it is about.
	 *
	 * @return array{via:string, full:bool, areas:string[], actions:bool, audit:bool, until:string}
	 */
	public static function of( array $session ): array {
		$tenant = is_array( $session['tenant'] ?? null ) ? $session['tenant'] : ( Tenant_Repository::get( (string) ( $session['tenant_id'] ?? '' ) ) ?? [] );
		$upn    = (string) ( $session['upn'] ?? '' );
		if ( Rest_Api::has_role( (array) ( $session['roles'] ?? [] ), Settings::allowed_roles() ) ) {
			return self::everything( 'role' );
		}
		if ( Authorization::is_consenter( $tenant, $upn ) ) {
			return self::everything( 'consenter' );
		}
		$entry = self::entry( $tenant, $upn, (string) ( $session['user_oid'] ?? '' ) );
		if ( null === $entry || self::expired( $entry ) ) {
			return self::nothing();
		}
		if ( $entry['legacy'] ) {
			return self::everything( 'list' );
		}
		return [
			'via'     => 'list',
			'full'    => false,
			'areas'   => $entry['areas'],
			'actions' => $entry['actions'],
			'audit'   => $entry['audit'],
			'until'   => $entry['until'],
		];
	}

	public static function area_of( string $report ): string {
		foreach ( self::AREAS as $area => $reports ) {
			if ( in_array( $report, $reports, true ) ) {
				return $area;
			}
		}
		return '';
	}

	public static function has_area( array $access, string $area ): bool {
		$areas = (array) ( $access['areas'] ?? [] );
		return in_array( '*', $areas, true ) || ( '' !== $area && in_array( $area, $areas, true ) );
	}

	/** A report, or an action job ("act_…"), of this access. A report of no area is nobody's but the full access's. */
	public static function can_report( array $access, string $type ): bool {
		if ( str_starts_with( $type, 'act_' ) ) {
			return ! empty( $access['actions'] );
		}
		return ! empty( $access['full'] ) || self::has_area( $access, self::area_of( $type ) );
	}

	/** The enabled modules this access reaches: the menu of the portal is drawn from this list. */
	public static function reports( array $access, array $active ): array {
		return array_values( array_filter( $active, static fn( $type ) => self::can_report( $access, (string) $type ) ) );
	}

	/** What the browser is told about the signed-in person's own access. */
	public static function public_view( array $access ): array {
		return [
			'via'     => (string) $access['via'],
			'full'    => (bool) $access['full'],
			'areas'   => array_values( (array) $access['areas'] ),
			'actions' => (bool) $access['actions'],
			'audit'   => (bool) $access['audit'],
			'until'   => (string) $access['until'],
		];
	}

	/* ------------------------------------------------------------ the list */

	/**
	 * An address as it was typed, or '' when it is not one. Nothing is repaired: a typing mistake must
	 * not become the address of somebody else.
	 */
	public static function address( string $typed ): string {
		$value = strtolower( trim( $typed ) );
		return '' !== $value && strlen( $value ) <= 254 && is_email( $value ) && sanitize_email( $value ) === $value ? $value : '';
	}

	/** "maria.silva@contoso.com" → "ma•••@contoso.com": enough to recognize an entry, not to rebuild the address. */
	public static function hint( string $upn ): string {
		$upn = strtolower( trim( $upn ) );
		$at  = strrpos( $upn, '@' );
		if ( false === $at || $at < 1 ) {
			return '';
		}
		$local = substr( $upn, 0, $at );
		return mb_substr( $local, 0, mb_strlen( $local ) > 3 ? 2 : 1 ) . '•••' . mb_substr( substr( $upn, $at ), 0, 120 );
	}

	/** Name of an entry for the browser: it says nothing about the pseudonym it comes from. */
	public static function entry_id( string $uid ): string {
		return substr( hash( 'sha256', 'j365tp-extra|' . $uid ), 0, 16 );
	}

	/** The key of an entry tied to an account: the pseudonym of its object ID. '' when that is not an ID. */
	public static function account_uid( string $oid ): string {
		$oid = strtolower( trim( $oid ) );
		return preg_match( self::GUID, $oid ) ? Privacy::uid( $oid ) : '';
	}

	/** Pseudonyms on the list of a tenant. */
	public static function uids( array $tenant ): array {
		return Privacy::uids( (array) Tenant_Repository::get_setting( $tenant, 'extra_users', [] ) );
	}

	/** Profiles of a tenant, by pseudonym. Only entries still on the list count. */
	public static function profiles( array $tenant ): array {
		$stored = Tenant_Repository::get_setting( $tenant, 'extra_access', [] );
		$out    = [];
		foreach ( self::uids( $tenant ) as $uid ) {
			$out[ $uid ] = self::read( is_array( $stored ) && is_array( $stored[ $uid ] ?? null ) ? $stored[ $uid ] : null );
		}
		return $out;
	}

	/**
	 * The entry of an account, or null when it is not on the list.
	 *
	 * The object ID is what counts. The sign-in name finds only an entry made before 3.0.1, which
	 * Authorization then ties to the account (bind()).
	 *
	 * @return array|null the profile, with "uid" (its key in the list)
	 */
	public static function entry( array $tenant, string $upn, string $oid = '' ): ?array {
		$profiles = self::profiles( $tenant );
		$keys     = [ [ self::account_uid( $oid ), true ], [ '' === trim( $upn ) ? '' : Privacy::uid( $upn ), false ] ];
		foreach ( $keys as [ $uid, $bound ] ) {
			if ( '' !== $uid && isset( $profiles[ $uid ] ) && $profiles[ $uid ]['areas'] && $bound === $profiles[ $uid ]['bound'] ) {
				return $profiles[ $uid ] + [ 'uid' => $uid ];
			}
		}
		return null;
	}

	/**
	 * A stored profile as the rest of the portal reads it. An entry with no profile opens nothing: when
	 * the profile cannot be read, the person is not let further in than an administrator decided.
	 */
	private static function read( ?array $stored ): array {
		$stored ??= [ 'areas' => [] ];
		$areas    = array_values( array_intersect( array_merge( [ '*' ], array_keys( self::AREAS ) ), array_map( 'strval', (array) ( $stored['areas'] ?? [] ) ) ) );
		return [
			'legacy'  => ! empty( $stored['legacy'] ),
			'bound'   => ! empty( $stored['oid'] ),
			'guest'   => ! empty( $stored['guest'] ),
			'areas'   => in_array( '*', $areas, true ) ? [ '*' ] : $areas,
			'actions' => ! empty( $stored['actions'] ),
			'audit'   => ! empty( $stored['audit'] ),
			'until'   => self::date( (string) ( $stored['until'] ?? '' ) ),
			'hint'    => mb_substr( (string) ( $stored['hint'] ?? '' ), 0, 140 ),
			'at'      => self::date( (string) ( $stored['at'] ?? '' ) ),
			'by'      => str_starts_with( (string) ( $stored['by'] ?? '' ), 'h:' ) ? (string) $stored['by'] : '',
			'key'     => preg_match( '/^[0-9a-f]{8}$/D', (string) ( $stored['key'] ?? '' ) ) ? (string) $stored['key'] : '',
		];
	}

	private static function date( string $value ): string {
		$m = [];
		return preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/D', $value, $m ) && checkdate( (int) $m[2], (int) $m[3], (int) $m[1] ) ? $value : '';
	}

	/** An access with a date is good through that day (UTC). */
	public static function expired( array $profile, ?int $now = null ): bool {
		$until = self::date( (string) ( $profile['until'] ?? '' ) );
		return '' !== $until && ( $now ?? time() ) >= strtotime( $until . ' 00:00:00 UTC' ) + DAY_IN_SECONDS;
	}

	/**
	 * A profile as an administrator sent it, ready to be stored.
	 *
	 * @throws \InvalidArgumentException with a text for the administrator
	 */
	public static function clean( $input, ?int $now = null ): array {
		if ( ! is_array( $input ) ) {
			throw new \InvalidArgumentException( 'Perfil de acesso inválido.' );
		}
		$asked = array_map( 'strval', is_array( $input['areas'] ?? null ) ? $input['areas'] : [] );
		$known = array_keys( self::AREAS );
		if ( array_diff( $asked, array_merge( [ '*' ], $known ) ) ) {
			throw new \InvalidArgumentException( 'Área desconhecida no perfil de acesso.' );
		}
		$areas = in_array( '*', $asked, true ) || ! array_diff( $known, $asked ) ? [ '*' ] : array_values( array_intersect( $known, $asked ) );
		if ( ! $areas ) {
			throw new \InvalidArgumentException( 'Escolha ao menos uma área para este acesso.' );
		}
		$until = (string) ( $input['until'] ?? '' );
		if ( '' !== $until ) {
			$now ??= time();
			if ( '' === self::date( $until ) || $until < gmdate( 'Y-m-d', $now ) || $until > gmdate( 'Y-m-d', $now + self::MAX_YEARS * YEAR_IN_SECONDS ) ) {
				throw new \InvalidArgumentException( 'Informe uma data de validade de hoje até cinco anos à frente, ou deixe em branco.' );
			}
		}
		return [ 'areas' => $areas, 'actions' => ! empty( $input['actions'] ), 'audit' => ! empty( $input['audit'] ), 'until' => $until ];
	}

	/**
	 * The list as an administrator of the tenant sees it: a hint, never an address or a pseudonym.
	 *
	 * @param string $viewer sign-in name of who is looking, to tell "you" from "another administrator"
	 * @return array<int, array{id:string, hint:string, legacy:bool, bound:bool, guest:bool, areas:string[], actions:bool, audit:bool, until:string, expired:bool, stale:bool, added:string, by:string}>
	 *         "stale": given under other keys of wp-config.php, so it opens nothing until it is given again
	 */
	public static function listing( array $tenant, ?int $now = null, string $viewer = '' ): array {
		$me  = '' === trim( $viewer ) ? '' : Privacy::uid( $viewer );
		$out = [];
		foreach ( self::profiles( $tenant ) as $uid => $p ) {
			$out[] = [
				'id'      => self::entry_id( $uid ),
				'hint'    => $p['hint'],
				'legacy'  => $p['legacy'],
				'bound'   => $p['bound'],
				'guest'   => $p['guest'],
				'areas'   => $p['areas'],
				'actions' => $p['actions'],
				'audit'   => $p['audit'],
				'until'   => $p['until'],
				'expired' => self::expired( $p, $now ),
				'stale'   => '' !== $p['key'] && ! hash_equals( Crypto::key_print(), $p['key'] ),
				'added'   => $p['at'],
				'by'      => '' === $p['by'] ? '' : ( '' !== $me && hash_equals( $p['by'], $me ) ? 'you' : 'other' ),
			];
		}
		return $out;
	}

	/**
	 * The list after a change asked by an administrator.
	 *
	 * $change:
	 *  - add: accounts, each [ 'oid' => object ID, 'upn' => the address typed, 'guest' => bool, 'names' => the
	 *    names an entry made before 3.0.1 may be under ], with profile;
	 *  - update: entry ids (from listing()), with profile;
	 *  - remove_ids: entry ids; remove_accounts: object IDs; remove: addresses of entries made before 3.0.1;
	 *  - clear; by: sign-in name of who asks.
	 * Returns the two settings to store, what changed and which entries, for the audit.
	 *
	 * @return array{extra_users: string[], extra_access: array<string, array>, changed: string[], entries: string[]}
	 * @throws \InvalidArgumentException with a text for the administrator
	 */
	public static function change( array $tenant, array $change, ?int $now = null ): array {
		$now   ??= time();
		$uids    = self::uids( $tenant );
		$stored  = Tenant_Repository::get_setting( $tenant, 'extra_access', [] );
		$access  = array_intersect_key( is_array( $stored ) ? $stored : [], array_flip( $uids ) );
		$changed = [];
		$entries = [];
		$profile = array_key_exists( 'profile', $change ) ? self::clean( $change['profile'], $now ) : null;
		$list    = static fn( $value ): array => is_array( $value ) ? $value : [];
		$by_id   = static function ( array $ids ) use ( &$uids ): array {
			$ids = array_map( 'strval', $ids );
			return array_values( array_filter( $uids, static fn( $uid ) => in_array( self::entry_id( $uid ), $ids, true ) ) );
		};
		$drop    = static function ( array $gone ) use ( &$uids, &$access, &$entries ): bool {
			$gone    = array_values( array_intersect( $uids, $gone ) );
			$uids    = array_values( array_diff( $uids, $gone ) );
			$access  = array_diff_key( $access, array_flip( $gone ) );
			$entries = array_merge( $entries, array_map( [ self::class, 'entry_id' ], $gone ) );
			return (bool) $gone;
		};

		if ( ! empty( $change['clear'] ) ) {
			$drop( $uids );
			$changed[] = 'extra_users_clear';
		}
		if ( isset( $change['remove'] ) || isset( $change['remove_ids'] ) || isset( $change['remove_accounts'] ) ) {
			$gone = array_merge(
				Privacy::uids( array_filter( array_map( static fn( $a ) => self::address( (string) $a ), $list( $change['remove'] ?? [] ) ) ) ),
				array_filter( array_map( static fn( $oid ) => self::account_uid( (string) $oid ), $list( $change['remove_accounts'] ?? [] ) ) ),
				$by_id( $list( $change['remove_ids'] ?? [] ) )
			);
			if ( $drop( $gone ) ) {
				$changed[] = 'extra_users_remove';
			}
		}
		if ( isset( $change['update'] ) ) {
			if ( null === $profile ) {
				throw new \InvalidArgumentException( 'Perfil de acesso inválido.' );
			}
			$targets = $by_id( $list( $change['update'] ) );
			foreach ( $targets as $uid ) {
				// Whoever reviews an entry older than profiles gives it one: it stops being "what it always had".
				$kept           = array_intersect_key( is_array( $access[ $uid ] ?? null ) ? $access[ $uid ] : [], array_flip( [ 'hint', 'at', 'by', 'guest', 'oid', 'key' ] ) );
				$access[ $uid ] = $profile + $kept + [ 'hint' => '', 'at' => gmdate( 'Y-m-d', $now ) ];
				$entries[]      = self::entry_id( $uid );
			}
			if ( $targets ) {
				$changed[] = 'extra_users_update';
			}
		}
		if ( isset( $change['add'] ) ) {
			$accounts = [];
			foreach ( $list( $change['add'] ) as $account ) {
				$uid = is_array( $account ) ? self::account_uid( (string) ( $account['oid'] ?? '' ) ) : '';
				if ( '' === $uid ) {
					throw new \InvalidArgumentException( 'Informe ao menos um UPN válido.' );
				}
				$accounts[ $uid ] = $account;
			}
			if ( ! $accounts ) {
				throw new \InvalidArgumentException( 'Informe ao menos um UPN válido.' );
			}
			if ( null === $profile ) {
				throw new \InvalidArgumentException( 'Perfil de acesso inválido.' );
			}
			$by = '' === trim( (string) ( $change['by'] ?? '' ) ) ? '' : Privacy::uid( (string) $change['by'] );
			foreach ( $accounts as $uid => $account ) {
				$typed = self::address( (string) ( $account['upn'] ?? '' ) );
				$names = array_filter( array_map( static fn( $name ) => self::address( (string) $name ), array_merge( [ $typed ], $list( $account['names'] ?? [] ) ) ) );
				// The same person, on the list since before 3.0.1 by the sign-in name: this entry takes its place.
				// Left beside the new one, the old entry would open everything again when the new one is removed.
				foreach ( Privacy::uids( $names ) as $old ) {
					if ( in_array( $old, $uids, true ) && empty( $access[ $old ]['oid'] ) ) {
						$uids = array_values( array_diff( $uids, [ $old ] ) );
						unset( $access[ $old ] );
					}
				}
				if ( ! in_array( $uid, $uids, true ) ) {
					if ( count( $uids ) >= self::MAX_USERS ) {
						throw new \InvalidArgumentException( 'A lista de acessos adicionais chegou ao limite de 200 pessoas.' );
					}
					$uids[] = $uid;
				}
				// Adding an account that is already on the list gives it the new profile.
				$access[ $uid ] = $profile + [ 'hint' => self::hint( $typed ), 'at' => gmdate( 'Y-m-d', $now ), 'by' => $by, 'guest' => ! empty( $account['guest'] ), 'oid' => true, 'key' => Crypto::key_print() ];
				$entries[]      = self::entry_id( $uid );
			}
			$changed[] = 'extra_users_add';
		}
		return [ 'extra_users' => array_values( $uids ), 'extra_access' => $access, 'changed' => $changed, 'entries' => array_values( array_unique( $entries ) ) ];
	}

	/**
	 * Ties an entry found by the sign-in name to the account that has just proved it. From here on the
	 * name can change hands, and the access does not follow it. When the account has an entry of its own
	 * already, the one by the name goes. A change made to the list meanwhile wins: the list is read again.
	 */
	public static function bind( string $tenant_id, string $upn, string $oid, int $tries = 3 ): void {
		$tenant = Tenant_Repository::get( $tenant_id ) ?? [];
		$old    = '' === trim( $upn ) ? '' : Privacy::uid( $upn );
		$new    = self::account_uid( $oid );
		$uids   = self::uids( $tenant );
		$stored = Tenant_Repository::get_setting( $tenant, 'extra_access', [] );
		if ( '' === $old || '' === $new || ! in_array( $old, $uids, true ) || ! is_array( $stored ) || ! is_array( $stored[ $old ] ?? null ) || ! empty( $stored[ $old ]['oid'] ) ) {
			return;
		}
		$profile = $stored[ $old ];
		unset( $stored[ $old ] );
		$uids = array_values( array_diff( $uids, [ $old ] ) );
		if ( ! in_array( $new, $uids, true ) ) {
			$uids[]         = $new;
			$stored[ $new ] = [ 'oid' => true, 'key' => Crypto::key_print(), 'hint' => '' !== (string) ( $profile['hint'] ?? '' ) ? (string) $profile['hint'] : self::hint( $upn ) ] + $profile;
		}
		if ( null === Tenant_Repository::update_settings( $tenant_id, [ 'extra_users' => $uids, 'extra_access' => $stored ], (int) ( $tenant['settings']['_rev'] ?? 0 ) ) && $tries > 1 ) {
			self::bind( $tenant_id, $upn, $oid, $tries - 1 );
		}
	}

	/**
	 * 3.0.1: an entry made before profiles gets, in writing, what it always had (everything). From here
	 * on an entry without a profile opens nothing. False when the database did not keep one of the
	 * lists: it can run again as many times as needed.
	 */
	public static function adopt_old_entries( int $tries = 3 ): bool {
		$done = true;
		foreach ( Tenant_Repository::all() as $tenant ) {
			$stored  = Tenant_Repository::get_setting( $tenant, 'extra_access', [] );
			$stored  = is_array( $stored ) ? $stored : [];
			$missing = array_diff( self::uids( $tenant ), array_keys( $stored ) );
			foreach ( $missing as $uid ) {
				$stored[ $uid ] = [ 'areas' => [ '*' ], 'actions' => true, 'audit' => true, 'until' => '', 'hint' => '', 'at' => '', 'legacy' => true ];
			}
			if ( $missing && null === Tenant_Repository::update_settings( (string) $tenant['tenant_id'], [ 'extra_access' => $stored ], (int) ( $tenant['settings']['_rev'] ?? 0 ) ) ) {
				$done = false;
			}
		}
		return $done || ( $tries > 1 && self::adopt_old_entries( $tries - 1 ) );
	}
}
