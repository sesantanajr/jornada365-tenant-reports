<?php
require __DIR__ . '/lib.php';

use J365TD\Admin_Page;

const TABS = [ 'resumo', 'falhas', 'microsoft', 'mcp', 'config' ];
$portal    = getenv( 'TEST_PORTAL' ) ?: '2.1.0';

// Any notice of PHP is a failure of the test, and wp_die() is an exception.
set_error_handler( static function ( $level, $message, $file, $line ) {
	throw new ErrorException( $message, 0, $level, $file, $line );
} );
add_filter( 'wp_die_handler', static fn() => static function ( $message ) { throw new DomainException( wp_strip_all_tags( is_wp_error( $message ) ? $message->get_error_message() : (string) $message ) ); } );

function visit( string $tab, array $post = [], int $user = 1 ): string {
	wp_set_current_user( $user );
	$_GET                      = [ 'page' => 'j365td', 'tab' => $tab ];
	$_POST                     = $post;
	$_REQUEST                  = $_GET + $post;
	$_SERVER['REQUEST_METHOD'] = $post ? 'POST' : 'GET';
	$level = ob_get_level();
	ob_start();
	try {
		Admin_Page::handle();
		Admin_Page::render();
		return (string) ob_get_contents();
	} finally {
		while ( ob_get_level() > $level ) {
			ob_end_clean();
		}
		$_SERVER['REQUEST_METHOD'] = 'GET';
	}
}
function text( string $html ): string { return trim( (string) preg_replace( '/\s+/u', ' ', wp_strip_all_tags( $html ) ) ); }

test( "portal $portal: every tab opens without records", function () use ( $portal ) {
	clean();
	foreach ( TABS as $tab ) {
		ok( str_contains( visit( $tab ), 'Falhas e evidências do portal' ), $tab );
	}
	$expected = [ '2.1.0' => 'Nenhum relatório gerado no período.', '2.0.0' => 'O portal 2.0.0 não informa as gerações.', 'none' => 'Nenhum relatório gerado no período.' ][ $portal ];
	ok( str_contains( text( visit( 'resumo' ) ), $expected ), $expected );
} );

test( "portal $portal: every tab opens with failures of each kind, the worst first", function () {
	clean();
	foreach ( [ 'job_start' => [], 'job_error' => [ 'kind' => 'graph', 'status' => 400, 'code' => 'BadRequest' ] ] as $event => $data ) {
		do_action( 'j365tp_event', $event, $data + [ 'report' => 'licensing', 'run' => 'aaaaaaaaaaaa', 'version' => '2.1.0' ] );
	}
	do_action( 'j365tp_event', 'client_error', [ 'class' => 'TypeError', 'where' => 'portal.js:1:2', 'view' => 'users', 'version' => '2.1.0' ] );
	do_action( 'j365tp_event', 'maintenance_error', [ 'step' => 'sku_catalog', 'class' => 'RuntimeException', 'where' => 'class-sku-catalog.php:88', 'version' => '2.1.0' ] );
	J365TD\Store::flush();
	foreach ( TABS as $tab ) {
		$html = visit( $tab );
		no_secrets( $html );
		same( substr_count( $html, '<table' ), substr_count( $html, '</table>' ), $tab );
	}
	preg_match_all( '/<li><span class="j365td-badge is-(\w+)/', visit( 'resumo' ), $m );
	$rank   = array_map( static fn( string $s ): int => array_search( $s, [ 'critical', 'warning', 'info' ], true ), $m[1] );
	$sorted = $rank;
	sort( $sorted );
	ok( count( $rank ) >= 2, 'something to do' );
	same( $sorted, $rank, 'order' );
} );

test( "portal $portal: the page is where people look for it", function () use ( $portal ) {
	same( 'none' === $portal ? admin_url( 'tools.php?page=j365td' ) : admin_url( 'admin.php?page=j365td' ), Admin_Page::url() );
} );

if ( '2.1.0' === $portal ) {
	test( 'settings need the form of the page, and stay within limits', function () {
		$nonce = [ '_wpnonce' => ( wp_set_current_user( 1 ) ? wp_create_nonce( 'j365td' ) : '' ) ];
		ok( str_contains( visit( 'config', $nonce + [ 'do' => 'settings', 'collect' => '1', 'days' => '900' ] ), 'Configurações salvas.' ) );
		same( [ 'collect' => true, 'days' => 90 ], get_option( 'j365td_settings' ) );
		try {
			visit( 'config', [ 'do' => 'settings', 'days' => '1', '_wpnonce' => 'x' ] );
			throw new RuntimeException( 'accepted without the form' );
		} catch ( DomainException $e ) {
			same( 90, get_option( 'j365td_settings' )['days'] );
		}
		delete_option( 'j365td_settings' );
	} );

	test( 'rows the portal did not say are a dash on the page, and a report without rows has zero', function () {
		clean();
		foreach ( [ 'managed_apps' => [ 'aaaaaaaaaaa1', null ], 'groups' => [ 'aaaaaaaaaaa2', 0 ], 'identity' => [ 'aaaaaaaaaaa3', 1 ] ] as $report => [ $run, $rows ] ) {
			do_action( 'j365tp_event', 'job_start', [ 'report' => $report, 'run' => $run, 'version' => '2.1.0' ] );
			do_action( 'j365tp_event', 'job_done', [ 'report' => $report, 'run' => $run, 'rows' => $rows, 'seconds' => 1, 'version' => '2.1.0' ] );
		}
		J365TD\Store::flush();
		$html = visit( 'resumo' );
		$last = static fn( string $label ): string => preg_match( '#<tr><td>' . preg_quote( $label, '#' ) . '</td>.*?<td>([^<]*)</td></tr>#s', $html, $m ) ? $m[1] : 'no row';
		same( [ '—', '0 linhas', '1 linha' ], [ $last( 'Apps gerenciados' ), $last( 'Grupos' ), $last( 'Usuários' ) ], 'the largest result of each report' );
	} );

	test( 'only an administrator sees the page', function () {
		$id = wp_insert_user( [ 'user_login' => 'editora', 'user_pass' => wp_generate_password(), 'role' => 'editor' ] );
		try {
			ok( ! str_contains( visit( 'resumo', [], $id ), 'j365td-tiles' ), 'content for an editor' );
		} catch ( DomainException $e ) {
			ok( true );
		} finally {
			wp_delete_user( $id );
		}
	} );

	// The same page with an older portal and without any.
	foreach ( [ '2.0.0', 'none' ] as $other ) {
		putenv( "TEST_PORTAL=$other" );
		exec( escapeshellarg( PHP_BINARY ) . ( php_ini_loaded_file() ? ' -c ' . escapeshellarg( php_ini_loaded_file() ) : '' ) . ' ' . escapeshellarg( __FILE__ ) . ' ' . escapeshellarg( $site ) . ' 2>&1', $out );
		$result = json_decode( (string) end( $out ), true );
		test( "portal $other", static fn() => same( [], $result['failed'] ?? $out ) );
		$GLOBALS['results']['ok'] += ( $result['ok'] ?? 0 ) - 1;
	}
	putenv( 'TEST_PORTAL' );
}
clean();
