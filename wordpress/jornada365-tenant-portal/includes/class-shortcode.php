<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Portal front-end.
 *
 * The page that holds [j365_tenant_portal] (or the page selected in Settings) is rendered as a
 * standalone full-screen app (templates/app.php): no theme header or footer, and nothing of the site
 * beside the tokens of whoever signed in. Anywhere else (a post, a widget, a page builder) the
 * shortcode is a button that opens that page: the portal is never drawn inside a page of the theme.
 */
final class Shortcode {

	private static ?string $csp_nonce = null;

	public function register(): void {
		add_shortcode( 'j365_tenant_portal', [ $this, 'render' ] );
		add_action( 'template_redirect', [ $this, 'no_cache_for_portal' ] );
		// The last word: a page builder that hands over a template of its own would leave the page without the portal.
		add_filter( 'template_include', [ $this, 'template' ], PHP_INT_MAX );
	}

	/**
	 * The screens of the portal, one file per area (assets/js/views), in the order the page runs them:
	 * admin.js reopens panels that the packs before it make.
	 */
	public const VIEWS = [ 'overview', 'identity', 'devices', 'directory', 'licensing', 'scores', 'workloads', 'security', 'admin', 'selfcheck' ];

	/** What the page that finishes a sign-in runs: the first scripts of every page, and no screen. */
	public const SIGN_IN_SCRIPTS = [ 'core', 'auth' ];

	/**
	 * Scripts of the page, in the order they run. A visitor gets the public home alone; the portal
	 * (its screens, then portal.js, which installs them) comes with the session.
	 *
	 * @return string[] Paths under assets/js, without the extension.
	 */
	public static function scripts( bool $signed_in ): array {
		$scripts = array_merge( self::SIGN_IN_SCRIPTS, [ 'finder', 'landing' ] );
		if ( $signed_in ) {
			$scripts[] = 'charts';
			$scripts[] = 'tables';
			foreach ( self::VIEWS as $view ) {
				$scripts[] = 'views/' . $view;
			}
			$scripts[] = 'portal';
		}
		return $scripts;
	}

	public static function is_portal_request(): bool {
		if ( ! is_singular( 'page' ) ) {
			return false;
		}
		$id  = (int) get_queried_object_id();
		$pid = (int) Settings::get( 'portal_page_id', 0 );
		if ( $pid > 0 && $id === $pid ) {
			return true;
		}
		return self::holds_portal( $id );
	}

	private static function holds_portal( int $page ): bool {
		return has_shortcode( (string) get_post_field( 'post_content', $page ), 'j365_tenant_portal' );
	}

	/** The portal page must never be served from page caches (WP-Optimize, LiteSpeed, Cloudflare APO…). */
	public function no_cache_for_portal(): void {
		if ( ! self::is_portal_request() ) {
			return;
		}
		Page_Cache::bypass();
	}

	/** A filter of WordPress: what another plugin handed over comes untyped, and goes on as it came. */
	public function template( $template ) {
		if ( ! self::is_portal_request() ) {
			return $template;
		}
		self::security_headers( (bool) Session::current() );
		I18n::current(); // resolve (and persist ?lang=) before any output
		return J365TP_DIR . 'templates/app.php';
	}

	public static function csp_nonce(): string {
		if ( null === self::$csp_nonce ) {
			self::$csp_nonce = Crypto::random_token( 16 );
		}
		return self::$csp_nonce;
	}

	/**
	 * Strict headers for the standalone app. Only same-origin XHR; scripts only from this site and the
	 * inline config (nonce) — the Excel engine is the plugin's own file (assets/js/xlsx.js), no CDN.
	 */
	public static function security_headers( bool $workspace = false ): void {
		if ( headers_sent() ) {
			return;
		}
		header( 'Content-Security-Policy: ' . self::policy( $workspace ) );
		header( 'X-Frame-Options: DENY' );
		header( 'X-Content-Type-Options: nosniff' );
		header( 'Referrer-Policy: no-referrer' );
		header( 'Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()' );
	}

	/** Only the signed-in report workspace executes the local analysis engine. */
	public static function policy( bool $workspace ): string {
		$n    = self::csp_nonce();
		$wasm = $workspace ? " 'wasm-unsafe-eval'" : '';
		return "default-src 'self'; script-src 'self' 'nonce-{$n}'{$wasm}; script-src-attr 'none'; frame-src 'none'; worker-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://login.microsoftonline.com; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://login.microsoftonline.com; object-src 'none'";
	}

	/** The versioned address of a dictionary: the same one core.js asks for when the language changes in place. */
	public static function dictionary_url( string $lang ): string {
		return J365TP_URL . 'languages/' . $lang . '.json?ver=' . rawurlencode( J365TP_ASSET_VERSION );
	}

	/**
	 * The address a page reads the dictionary of its language from, or '' when the dictionary goes inside
	 * the page. The page is never stored by the browser and the file is: a page whose first screen waits
	 * for the texts reads the file. Portuguese has no dictionary, and a file that is missing, or that this
	 * page could not read from its own address, is never asked for.
	 */
	public static function late_dictionary( bool $page_waits ): string {
		$lang = I18n::current();
		if ( ! $page_waits || 'pt-BR' === $lang || ! is_readable( J365TP_DIR . 'languages/' . $lang . '.json' ) || ! Request::same_origin( J365TP_URL ) ) {
			return '';
		}
		return self::dictionary_url( $lang );
	}

	/**
	 * Runtime configuration handed to the front-end.
	 *
	 * @param string $dictionary What late_dictionary() answered for this page.
	 */
	public static function config( string $dictionary = '' ): array {
		$session    = Session::current();
		$per_tenant = Settings::per_tenant();
		$can_setup  = ! $per_tenant && Bootstrap::can(); // per-tenant model: nothing to register here
		$configured = Settings::is_configured();
		$forced     = $can_setup && isset( $_GET['j365_setup'] ); // phpcs:ignore WordPress.Security.NonceVerification -- opens a dialog only
		return [
			'restUrl'          => esc_url_raw( rest_url( Rest_Api::NS . '/' ) ),
			'nonce'            => $session ? Session::csrf_token() : '',
			// Whose session the page was drawn for: the page adopts a newer CSRF token only of the same person.
			'person'           => Session::person_key(),
			'loginUrl'         => $per_tenant ? Spa_Auth::signin_url() : Request::login_url(),
			'tenancy'          => $per_tenant ? 'per_tenant' : 'multi',
			'spa'              => $per_tenant ? Spa_Auth::client_config() : null,
			// Signed-in tab without tokens (new tab, 24-hour limit): silent renewal with the tenant's own app.
			'account'          => $per_tenant && $session ? [ 'tenantId' => $session['tenant_id'], 'clientId' => Tenant_Repository::client_id( $session['tenant'] ?? null ), 'upn' => $session['upn'] ] : null,
			'logoutUrl'        => Router::logout_url(),
			'consentUrl'       => Request::route_url( 'consent/start' ),
			'modulesUrl'       => $session ? admin_url( 'admin.php?page=j365tp-settings#j365-report-modules' ) : '',
			'canManageModules' => $session && current_user_can( 'manage_options' ),
			'brand'            => Settings::brand_name(),
			'appName'          => Settings::APP_NAME,
			'privacyUrl'       => (string) Settings::get( 'privacy_url' ),
			'termsUrl'         => (string) Settings::get( 'terms_url', '' ),
			'support'          => (string) Settings::get( 'support_email' ),
			'configured'       => $configured,
			'authenticated'    => (bool) $session,
			'standalone'       => $session ? Settings::standalone_link( $session['tenant_id'] ) : null,
			'permissionGroups' => Settings::permission_groups(),
			'modules'          => Settings::enabled_modules(), // the public home shows the reports this portal has
			'logo'             => [ 'light' => Brand::wordmark_url(), 'dark' => Brand::wordmark_dark_url() ],
			'iconUrl'          => Brand::icon_url(),
			'welcome'          => isset( $_GET['welcome'] ) && $session, // phpcs:ignore WordPress.Security.NonceVerification -- display only
			'lang'             => I18n::current(),
			'intl'             => I18n::intl(),
			'langs'            => I18n::languages(),
			'i18n'             => '' === $dictionary ? (object) I18n::dict() : null,
			'dictUrl'          => $dictionary,
			'setup'            => $can_setup ? [
				'can'      => true,
				'nonce'    => wp_create_nonce( 'wp_rest' ),
				'forced'   => $forced,
				'autoOpen' => $forced,
			] : [ 'can' => false ], // the (possibly hidden) wp-login URL is never exposed to visitors
			'assetsUrl'        => J365TP_URL . 'assets/',
			// The analysis engine (Rust, WebAssembly) runs in the browser: see engine/ in the repository.
			'engineUrl'        => J365TP_URL . 'assets/wasm/j365-engine.wasm?ver=' . rawurlencode( J365TP_ASSET_VERSION ),
			'langBase'         => J365TP_URL . 'languages/', // dictionaries fetched on an in-place language switch
			'actionUrl'        => Request::route_url( 'auth/action' ), // delegated authorization popup for actions
			'actionKey'        => $session ? Action_Auth::start_key( $session ) : '', // binds the popup to this session (CSRF)
			'creator'          => [
				'name'  => Settings::CREATOR_NAME,
				'url'   => Settings::CREATOR_LINKEDIN,
				'photo' => J365TP_URL . 'assets/img/creator.webp',
				'thumb' => J365TP_URL . 'assets/img/creator-96.webp',
			],
			'privacy'          => [
				'jobTtlMinutes'  => (int) ( Jobs::TTL / MINUTE_IN_SECONDS ),
				'auditDays'      => Audit::retention_days(),
				'roleCheckMinutes' => (int) ( Session::ROLE_RECHECK / MINUTE_IN_SECONDS ),
			],
			'telemetry'        => $session && Telemetry::active(), // someone on this site collects script errors
			'version'          => J365TP_VERSION,
			'assetVersion'     => J365TP_ASSET_VERSION,
		];
	}

	public static function config_json( string $dictionary = '' ): string {
		return (string) wp_json_encode( self::config( $dictionary ), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE );
	}

	/**
	 * The shortcode outside the page of the portal: a button, in the style of the theme, that opens it.
	 * Every visitor may get the same stored copy of that page, so the texts are in the language of the site.
	 */
	public function render(): string {
		$t       = static fn( string $text ): string => esc_html( I18n::lookup( $text, I18n::of_site() ) );
		$manages = current_user_can( 'manage_options' );
		if ( self::is_portal_request() ) {
			// This is the page of the portal, and something else is drawing it: a button to itself leads nowhere.
			return '<p>' . $t( $manages ? 'O portal não abriu aqui porque outro plugin está desenhando esta página. Tire a página dele ou escolha outra em Tenant Jornada365 → Configurações → Página do portal.' : 'Não foi possível abrir o portal nesta página. Avise quem administra o site.' ) . '</p>';
		}
		$address = self::address();
		if ( '' === $address ) {
			return '<p>' . $t( $manages ? 'O portal ainda não tem uma página. Escolha ou crie uma em Tenant Jornada365 → Configurações → Página do portal.' : 'O portal ainda não tem uma página neste site.' ) . '</p>';
		}
		return '<p><a class="wp-element-button button" href="' . esc_url( $address ) . '">' . $t( 'Abrir o portal' ) . '</a></p>';
	}

	/** The page of the portal: the one chosen in the settings or, without it, the front page that holds the shortcode. */
	private static function address(): string {
		if ( (int) Settings::get( 'portal_page_id', 0 ) > 0 ) {
			return Request::portal_url();
		}
		$front = 'page' === get_option( 'show_on_front' ) ? (int) get_option( 'page_on_front' ) : 0;
		return $front > 0 && self::holds_portal( $front ) ? home_url( '/' ) : '';
	}
}
