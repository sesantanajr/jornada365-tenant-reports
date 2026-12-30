<?php
if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}
foreach ( [ 'installer', 'access', 'updater' ] as $j365td_file ) {
	require_once __DIR__ . '/includes/class-' . $j365td_file . '.php';
}
J365TD\Installer::uninstall();
