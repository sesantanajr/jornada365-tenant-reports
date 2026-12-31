<?php
/**
 * Plugin Name:       Tenant Jornada365 Diagnóstico
 * Plugin URI:        https://github.com/sesantanajr/jornada365-tenant-reports/tree/main/diagnostics
 * Description:       Registra o que acontece no portal Tenant Jornada365 (duração e falhas dos relatórios, respostas da Microsoft, erros de PHP e de tela), confere a saúde do servidor e gera um pacote de evidências sem dados pessoais. Também cria um acesso somente leitura para o servidor MCP da Jornada 365.
 * Version:           3.0.6
 * Requires at least: 6.9
 * Requires PHP:      8.1
 * Author:            Sérgio Sant'Ana Júnior – Jornada 365
 * Author URI:        https://jornada365.cloud
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
 * Update URI:        https://github.com/sesantanajr/jornada365-tenant-reports/tree/main/diagnostics
 * Text Domain:       jornada365-tenant-diagnostics
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'J365TD_VERSION', '3.0.6' );
define( 'J365TD_FILE', __FILE__ );
define( 'J365TD_DIR', plugin_dir_path( __FILE__ ) );
define( 'J365TD_URL', plugin_dir_url( __FILE__ ) );

if ( version_compare( PHP_VERSION, '8.1', '<' ) ) {
	add_action(
		'admin_notices',
		static function (): void {
			echo '<div class="notice notice-error"><p><strong>Tenant Jornada365 Diagnóstico:</strong> requer PHP 8.1 ou superior.</p></div>';
		}
	);
	return;
}

spl_autoload_register(
	static function ( string $class ): void {
		if ( ! str_starts_with( $class, 'J365TD\\' ) ) {
			return;
		}
		$path = J365TD_DIR . 'includes/class-' . strtolower( str_replace( [ 'J365TD\\', '_' ], [ '', '-' ], $class ) ) . '.php';
		if ( is_readable( $path ) ) {
			require_once $path;
		}
	}
);

register_activation_hook( __FILE__, [ 'J365TD\\Installer', 'activate' ] );
register_deactivation_hook( __FILE__, [ 'J365TD\\Installer', 'deactivate' ] );

// This file loads before the portal (alphabetical order): errors of the portal's own loading are seen too.
J365TD\Collector::register();
add_action( 'plugins_loaded', [ 'J365TD\\Plugin', 'boot' ], 5 );
