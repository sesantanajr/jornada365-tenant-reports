<?php
namespace J365TD;

use WP_Error;
use WP_User;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The account the MCP server uses. It belongs to nobody, cannot sign in to the panel and opens only
 * the addresses of this plugin. Its application password is shown once and WordPress keeps a hash.
 */
final class Access {

	private const OPTION = 'j365td_access';

	public static function register(): void {
		add_filter( 'wp_authenticate_user', [ self::class, 'no_panel' ] );
		add_filter( 'map_meta_cap', [ self::class, 'no_profile' ], 10, 3 );
		add_filter( 'rest_pre_dispatch', [ self::class, 'only_diagnostics' ], 10, 3 );
	}

	/** The account in use, or null. */
	private static function user(): ?WP_User {
		$saved = get_option( self::OPTION, [] );
		$user  = is_array( $saved ) && ! empty( $saved['user'] ) ? get_userdata( (int) $saved['user'] ) : false;
		return $user && in_array( Installer::ROLE, $user->roles, true ) ? $user : null;
	}

	/** @return array{login: string, created: int, used: int}|null What the page shows about the access. */
	public static function current(): ?array {
		$user = self::user();
		$keys = $user ? \WP_Application_Passwords::get_user_application_passwords( $user->ID ) : [];
		return $keys ? [ 'login' => $user->user_login, 'created' => (int) $keys[0]['created'], 'used' => (int) $keys[0]['last_used'] ] : null;
	}

	/**
	 * Creates the account, or only a new password when it already exists: the former one stops working.
	 *
	 * @return array{login: string, password: string, test: array}|WP_Error
	 */
	public static function create() {
		if ( ! wp_is_application_passwords_available() ) {
			return new WP_Error( 'j365td_access', 'As senhas de aplicativo estão desativadas neste site. Confira se o site usa HTTPS e se um plugin de segurança as desativou.' );
		}
		$user = self::user();
		if ( ! $user ) {
			$id = wp_insert_user(
				[
					'user_login'   => 'j365-mcp-' . strtolower( wp_generate_password( 6, false ) ),
					'user_pass'    => wp_generate_password( 64, true, true ), // nobody knows it, and it opens nothing
					'display_name' => 'MCP Jornada 365 (somente leitura)',
					'role'         => Installer::ROLE,
				]
			);
			if ( is_wp_error( $id ) ) {
				return $id;
			}
			update_option( self::OPTION, [ 'user' => $id ], false );
			$user = get_userdata( $id );
		}
		\WP_Application_Passwords::delete_all_application_passwords( $user->ID );
		$made = \WP_Application_Passwords::create_new_application_password( $user->ID, [ 'name' => 'MCP Jornada 365' ] );
		if ( is_wp_error( $made ) ) {
			return $made;
		}
		return [ 'login' => $user->user_login, 'password' => \WP_Application_Passwords::chunk_password( $made[0] ), 'test' => self::test( $user->user_login, $made[0] ) ];
	}

	/** Removes the account and with it every password. */
	public static function revoke(): void {
		$user = self::user();
		if ( $user ) {
			require_once ABSPATH . 'wp-admin/includes/user.php';
			if ( is_multisite() ) {
				require_once ABSPATH . 'wp-admin/includes/ms.php';
				wpmu_delete_user( $user->ID );
			} else {
				wp_delete_user( $user->ID );
			}
		}
		delete_option( self::OPTION );
	}

	/**
	 * Uses the new password the way the MCP server will: some hosts drop the header that carries it.
	 *
	 * @return array{ok: ?bool, detail: string} ok = null when this site cannot call itself
	 */
	private static function test( string $login, string $password ): array {
		$r = wp_remote_get(
			rest_url( ltrim( Abilities::ROUTE, '/' ) . 'status/run' ),
			[
				'timeout'     => 20,
				'redirection' => 0,
				'sslverify'   => (bool) apply_filters( 'https_local_ssl_verify', true ), // a password goes in this request
				'headers'     => [ 'Authorization' => 'Basic ' . base64_encode( $login . ':' . $password ) ], // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
			]
		);
		if ( is_wp_error( $r ) ) {
			return [ 'ok' => null, 'detail' => 'O servidor não conseguiu chamar o próprio site para testar. Teste pelo MCP, com a ferramenta estado_do_portal.' ];
		}
		$status = (int) wp_remote_retrieve_response_code( $r );
		$body   = json_decode( (string) wp_remote_retrieve_body( $r ), true );
		$code   = is_array( $body ) ? (string) ( $body['code'] ?? '' ) : '';
		if ( 200 === $status && isset( $body['collector'] ) ) {
			return [ 'ok' => true, 'detail' => 'Acesso testado: o site respondeu com a senha nova.' ];
		}
		if ( 'j365td_no_credentials' === $code ) {
			return [ 'ok' => false, 'detail' => 'O servidor descarta o cabeçalho Authorization. Abra Configurações → Links permanentes e clique em Salvar. Se continuar, peça à hospedagem para liberar esse cabeçalho (CGIPassAuth On).' ];
		}
		if ( '' !== (string) wp_remote_retrieve_header( $r, 'cf-mitigated' ) ) {
			return [ 'ok' => null, 'detail' => 'O Cloudflare pediu uma verificação de navegador. No Cloudflare, crie uma regra com a ação Skip para endereços que começam com /wp-json/wp-abilities/. O Bot Fight Mode, do plano gratuito, ignora essa regra: libere o IP do seu computador em IP access rules ou desligue-o.' ];
		}
		return [ 'ok' => false, 'detail' => 'O site respondeu HTTP ' . $status . ( Scrubber::code( $code ) ? ' (' . $code . ')' : '' ) . '. Confira se um plugin de segurança bloqueia a API REST.' ];
	}

	private static function is_reader( $user ): bool {
		$user = $user instanceof WP_User ? $user : get_userdata( (int) $user );
		return $user && [ Installer::ROLE ] === array_values( $user->roles );
	}

	/** Sign-in with a normal password (wp-login.php, XML-RPC) is refused, whatever the password is. */
	public static function no_panel( $user ) {
		return $user instanceof WP_User && self::is_reader( $user ) ? new WP_Error( 'j365td_no_panel', 'Esta conta só funciona com o servidor MCP.' ) : $user;
	}

	/** WordPress lets anyone edit their own profile: here that would allow new passwords. */
	public static function no_profile( $caps, $cap, $user_id ) {
		return 'edit_user' === $cap && self::is_reader( $user_id ) ? [ 'do_not_allow' ] : $caps;
	}

	/** In the REST API the account sees the addresses of this plugin and nothing else. */
	public static function only_diagnostics( $result, $server, $request ) {
		return is_user_logged_in() && self::is_reader( wp_get_current_user() ) && ! str_starts_with( (string) $request->get_route(), Abilities::ROUTE )
			? new WP_Error( 'j365td_only_diagnostics', 'Esta conta só lê o diagnóstico do Tenant Jornada365.', [ 'status' => 403 ] )
			: $result;
	}
}
