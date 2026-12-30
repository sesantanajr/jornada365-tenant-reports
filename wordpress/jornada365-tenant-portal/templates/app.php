<?php
/**
 * Standalone full-screen app shell for the public portal (no theme chrome).
 *
 * @package J365TP
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

use J365TP\Shortcode;
use J365TP\Settings;
use J365TP\Session;
use J365TP\I18n;
use J365TP\Brand;
use J365TP\Request;

$j365_brand   = Settings::brand_name();
$j365_nonce   = Shortcode::csp_nonce();
$j365_session = Session::current();
$j365_ver     = J365TP_ASSET_VERSION;
$j365_title   = $j365_brand . ' · ' . I18n::t( 'Raio-X do seu tenant Microsoft 365' );
$j365_page_id = get_queried_object_id();
$j365_url     = ( $j365_page_id ? get_permalink( $j365_page_id ) : false ) ?: Request::portal_url();
$j365_thumb   = $j365_page_id ? get_post_thumbnail_id( $j365_page_id ) : 0;
$j365_image   = $j365_thumb ? wp_get_attachment_image_src( $j365_thumb, 'full' ) : false;
$j365_alt     = $j365_image ? trim( (string) get_post_meta( $j365_thumb, '_wp_attachment_image_alt', true ) ) : '';
if ( ! $j365_image ) {
	$j365_image = [ add_query_arg( 'ver', $j365_ver, J365TP_URL . 'assets/img/portal-share.jpg' ), 1200, 627 ];
}
$j365_css     = add_query_arg( 'ver', $j365_ver, J365TP_URL . 'assets/css/portal.css' );
$j365_desc    = I18n::t( 'Conecte o tenant Microsoft 365 da sua organização e gere relatórios de identidade, MFA, dispositivos, Acesso Condicional, licenças, segurança de aplicativos e uso — somente leitura, via Microsoft Graph.' );
$j365_icon    = Brand::favicon_url() ?: J365TP_URL . 'assets/img/tenant.svg';
$j365_theme   = isset( $_COOKIE['j365_theme'] ) && in_array( $_COOKIE['j365_theme'], [ 'light', 'dark' ], true ) ? (string) $_COOKIE['j365_theme'] : '';
// The public home and the portal wait for the texts of their language (J.whenReady), so the page reads
// them from the file the browser keeps instead of carrying them in every answer.
$j365_dict    = Shortcode::late_dictionary( true );
?><!doctype html>
<html lang="<?php echo esc_attr( I18n::html_lang() ); ?>" data-theme="<?php echo 'dark' === $j365_theme ? 'dark' : 'light'; ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title><?php echo esc_html( $j365_title ); ?></title>
<meta name="description" content="<?php echo esc_attr( $j365_desc ); ?>">
<meta name="robots" content="<?php echo get_option( 'blog_public' ) ? 'index,follow' : 'noindex,nofollow'; ?>">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="<?php echo 'dark' === $j365_theme ? '#030d1b' : '#f4f8fc'; ?>">
<meta property="og:title" content="<?php echo esc_attr( $j365_title ); ?>">
<meta property="og:description" content="<?php echo esc_attr( $j365_desc ); ?>">
<meta property="og:type" content="website">
<meta property="og:url" content="<?php echo esc_url( $j365_url ); ?>">
<meta property="og:image" content="<?php echo esc_url( $j365_image[0] ); ?>">
<?php if ( $j365_image[1] > 0 && $j365_image[2] > 0 ) : ?>
<meta property="og:image:width" content="<?php echo (int) $j365_image[1]; ?>">
<meta property="og:image:height" content="<?php echo (int) $j365_image[2]; ?>">
<?php endif; ?>
<meta property="og:image:alt" content="<?php echo esc_attr( '' !== $j365_alt ? $j365_alt : $j365_title ); ?>">
<?php foreach ( I18n::LANGS as $j365_code => $j365_l ) : ?>
<link rel="alternate" hreflang="<?php echo esc_attr( $j365_l['html'] ); ?>" href="<?php echo esc_url( add_query_arg( 'lang', $j365_code, \J365TP\Request::portal_url() ) ); ?>">
<?php endforeach; ?>
<link rel="icon" href="<?php echo esc_attr( $j365_icon ); ?>">
<link rel="preload" href="<?php echo esc_url( J365TP_URL . 'assets/fonts/inter-var.woff2' ); ?>" as="font" type="font/woff2" crossorigin>
<?php if ( '' !== $j365_dict ) : ?>
<link rel="preload" href="<?php echo esc_url( $j365_dict ); ?>" as="fetch" crossorigin>
<?php endif; ?>
<link rel="stylesheet" href="<?php echo esc_url( $j365_css ); ?>">
<?php if ( $j365_session ) : ?>
<?php foreach ( [ 'workspace', 'intelligence', 'overview' ] as $j365_sheet ) : ?>
<link rel="stylesheet" href="<?php echo esc_url( add_query_arg( 'ver', $j365_ver, J365TP_URL . 'assets/css/' . $j365_sheet . '.css' ) ); ?>">
<?php endforeach; ?>
<?php else : ?>
<link rel="preload" as="image" href="<?php echo esc_url( J365TP_URL . 'assets/img/strata-1984.webp' ); ?>" media="(min-width: 901px)">
<link rel="preload" as="image" href="<?php echo esc_url( J365TP_URL . 'assets/img/strata-900.webp' ); ?>" media="(max-width: 900px)">
<?php endif; ?>
<script nonce="<?php echo esc_attr( $j365_nonce ); ?>">(function(d){try{var m=d.cookie.match(/(?:^|; )j365_theme=(light|dark)/);d.documentElement.dataset.theme=m&&m[1]==='dark'?'dark':'light';}catch(e){}})(document);window.J365TP = <?php echo Shortcode::config_json( $j365_dict ); // phpcs:ignore WordPress.Security.EscapeOutput -- JSON with HEX flags ?>;</script>
<?php foreach ( Shortcode::scripts( (bool) $j365_session ) as $j365_js ) : ?>
<script src="<?php echo esc_url( add_query_arg( 'ver', $j365_ver, J365TP_URL . 'assets/js/' . $j365_js . '.js' ) ); ?>" defer></script>
<?php endforeach; ?>
</head>
<body class="j365-body">
<div id="j365tp-app" class="j365tp" data-authenticated="<?php echo $j365_session ? '1' : '0'; ?>">
	<noscript><main class="sp"><div class="sp-card"><h1><?php echo esc_html( I18n::t( 'JavaScript necessário' ) ); ?></h1><p class="lead"><?php echo esc_html( I18n::t( 'Este portal requer JavaScript habilitado no navegador.' ) ); ?></p></div></main></noscript>
	<div class="j365tp-boot" aria-live="polite"><span class="spinner" aria-hidden="true"></span><?php echo esc_html( I18n::t( 'Carregando…' ) ); ?></div>
</div>
</body>
</html>
