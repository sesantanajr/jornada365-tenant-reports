<?php
/**
 * The few WordPress functions the plugin calls, enough to run its classes from the command line.
 * No network: every HTTP call goes to $GLOBALS['http'], set by each test.
 */
error_reporting( E_ALL );
ini_set( 'display_errors', '1' );
set_error_handler( static function ( int $no, string $msg, string $file, int $line ): bool {
	if ( ! ( error_reporting() & $no ) ) {
		return true; // silenced with @
	}
	throw new ErrorException( $msg, 0, $no, $file, $line );
} );

define( 'ABSPATH', __DIR__ . '/' );
define( 'MINUTE_IN_SECONDS', 60 );
define( 'HOUR_IN_SECONDS', 3600 );
define( 'DAY_IN_SECONDS', 86400 );
define( 'WEEK_IN_SECONDS', 604800 );
define( 'YEAR_IN_SECONDS', 31536000 );
define( 'MB_IN_BYTES', 1048576 );
define( 'ARRAY_A', 'ARRAY_A' );
define( 'AUTH_KEY', 'test-auth-key' );
define( 'SECURE_AUTH_KEY', 'test-secure-auth-key' );
define( 'LOGGED_IN_KEY', 'test-logged-in-key' );

$plugin = getenv( 'J365TP_TEST_PLUGIN' ) ?: dirname( __DIR__, 2 ) . '/wordpress/jornada365-tenant-portal';
define( 'J365TP_FILE', $plugin . '/jornada365-tenant-portal.php' );
define( 'J365TP_DIR', $plugin . '/' );
defined( 'J365TP_URL' ) || define( 'J365TP_URL', 'https://portal.example/wp-content/plugins/jornada365-tenant-portal/' ); // a test may serve the files from elsewhere
define( 'J365TP_VERSION', preg_match( "/J365TP_VERSION', '([^']+)'/", (string) file_get_contents( J365TP_FILE ), $m ) ? $m[1] : '0' );
define( 'J365TP_ASSET_VERSION', J365TP_VERSION );
define( 'J365TP_DB_VERSION', preg_match( "/J365TP_DB_VERSION', '([^']+)'/", (string) file_get_contents( J365TP_FILE ), $m ) ? $m[1] : '0' );

spl_autoload_register( static function ( string $class ): void {
	if ( 0 !== strpos( $class, 'J365TP\\' ) ) {
		return;
	}
	$parts = explode( '\\', substr( $class, 7 ) );
	$name  = 'class-' . strtolower( str_replace( '_', '-', array_pop( $parts ) ) ) . '.php';
	$path  = J365TP_DIR . 'includes/' . ( $parts ? strtolower( implode( '/', $parts ) ) . '/' : '' ) . $name;
	if ( is_readable( $path ) ) {
		require_once $path;
	}
} );

/* ------------------------------------------------------------ hooks */
$GLOBALS['hooks'] = [];
function add_filter( $tag, $fn, $priority = 10, $args = 1 ) { $GLOBALS['hooks'][ $tag ][ $priority ][] = [ $fn, $args ]; return true; }
function add_shortcode( $tag, $fn ) { $GLOBALS['shortcodes'][ $tag ] = $fn; }
function add_action( $tag, $fn, $priority = 10, $args = 1 ) { return add_filter( $tag, $fn, $priority, $args ); }
function has_filter( $tag ) { return ! empty( $GLOBALS['hooks'][ $tag ] ); }
function has_action( $tag ) { return has_filter( $tag ); }
function remove_all_filters( $tag ) { unset( $GLOBALS['hooks'][ $tag ] ); return true; }
function remove_filter( $tag, $fn, $priority = 10 ) {
	foreach ( $GLOBALS['hooks'][ $tag ][ $priority ] ?? [] as $i => $hook ) {
		if ( $hook[0] === $fn ) {
			unset( $GLOBALS['hooks'][ $tag ][ $priority ][ $i ] );
			return true;
		}
	}
	return false;
}
function apply_filters( $tag, $value, ...$rest ) {
	$list = $GLOBALS['hooks'][ $tag ] ?? [];
	ksort( $list );
	foreach ( $list as $at ) {
		foreach ( $at as [ $fn, $args ] ) {
			$value = $fn( ...array_slice( [ $value, ...$rest ], 0, $args ) );
		}
	}
	return $value;
}
function do_action( $tag, ...$rest ) {
	$list = $GLOBALS['hooks'][ $tag ] ?? [];
	ksort( $list );
	foreach ( $list as $at ) {
		foreach ( $at as [ $fn, $args ] ) {
			$fn( ...array_slice( $rest, 0, $args ) );
		}
	}
}

/* ------------------------------------------------------------ options, transients, time */
$GLOBALS['options'] = [];
function get_option( $k, $d = false ) { return $GLOBALS['options'][ $k ] ?? $d; }
function add_option( $k, $v ) { $GLOBALS['options'][ $k ] ??= $v; return true; }
function delete_option( $k ) { unset( $GLOBALS['options'][ $k ] ); return true; }
function update_option( $k, $v, $autoload = null ) {
	$old = $GLOBALS['options'][ $k ] ?? false;
	$GLOBALS['options'][ $k ] = $v;
	if ( $old !== $v ) {
		do_action( 'update_option_' . $k, $old, $v, $k );
	}
	return $old !== $v;
}
function get_transient( $k ) {
	$t = $GLOBALS['options'][ '_transient_' . $k ] ?? null;
	return $t && $t[1] > time() ? $t[0] : false;
}
function set_transient( $k, $v, $ttl = 0 ) { $GLOBALS['options'][ '_transient_' . $k ] = [ $v, time() + ( $ttl ?: YEAR_IN_SECONDS ) ]; return true; }
function delete_transient( $k ) { unset( $GLOBALS['options'][ '_transient_' . $k ] ); return true; }
function get_site_transient( $k ) { return get_transient( 'site_' . $k ); }
function set_site_transient( $k, $v, $ttl = 0 ) { return set_transient( 'site_' . $k, $v, $ttl ); }
function delete_site_transient( $k ) { return delete_transient( 'site_' . $k ); }
$GLOBALS['cron'] = [];
function wp_next_scheduled( $hook ) { return $GLOBALS['cron'][ $hook ] ?? false; }
function wp_schedule_single_event( $ts, $hook ) { $GLOBALS['cron'][ $hook ] = $ts; return true; }
function wp_schedule_event( $ts, $every, $hook ) { $GLOBALS['cron'][ $hook ] = $ts; return true; }
function wp_clear_scheduled_hook( $hook ) { unset( $GLOBALS['cron'][ $hook ] ); return 1; }
function wp_date( $f, $ts = null ) { return gmdate( $f, $ts ?? time() ); }
function wp_raise_memory_limit( $context = 'admin' ) { return false; }

/* ------------------------------------------------------------ text, URLs */
function __( $s, $d = null ) { return $s; }
function esc_html( $s ) { return htmlspecialchars( (string) $s, ENT_QUOTES ); }
function esc_attr( $s ) { return esc_html( $s ); }
function esc_url( $s ) { return esc_html( $s ); }
function esc_url_raw( $s, $p = null ) { return (string) $s; }
function wpautop( $s ) { return '<p>' . $s . '</p>'; }
function wp_unslash( $v ) { return $v; }
function absint( $n ) { return abs( (int) $n ); }
function sanitize_text_field( $s ) { return trim( preg_replace( '/[\r\n\t ]+/', ' ', strip_tags( (string) $s ) ) ); }
function sanitize_key( $s ) { return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $s ) ); }
function sanitize_email( $s ) { return filter_var( trim( (string) $s ), FILTER_VALIDATE_EMAIL ) ?: ''; }
function wp_strip_all_tags( $s ) { return trim( strip_tags( (string) $s ) ); }
function wp_json_encode( $d, $f = 0, $depth = 512 ) { return json_encode( $d, $f, $depth ); }
function wp_parse_url( $u, $c = -1 ) { return parse_url( (string) $u, $c ); }
function trailingslashit( $s ) { return untrailingslashit( $s ) . '/'; }
function untrailingslashit( $s ) { return rtrim( (string) $s, '/\\' ); }
function esc_textarea( $s ) { return esc_html( $s ); }
function is_email( $s ) { return filter_var( (string) $s, FILTER_VALIDATE_EMAIL ); }
function is_ssl() { return true; }
function status_header( $code ) {}
function nocache_headers() {}
function is_user_logged_in() { return false; }
function current_user_can( $cap ) { return $GLOBALS['administrator'] ?? false; }
function get_current_user_id() { return 0; }
function home_url( $p = '' ) { return 'https://portal.example' . ( '' === $p ? '' : '/' . ltrim( $p, '/' ) ); }
function rest_url( $p = '' ) { return home_url( 'wp-json/' . $p ); }
function admin_url( $p = '' ) { return home_url( 'wp-admin/' . $p ); }
function get_permalink( $id = 0 ) { return $id ? home_url( 'portal/' ) : false; }
function get_post_status( $id = 0 ) { return $id ? 'publish' : false; }
function get_locale() { return $GLOBALS['locale'] ?? 'pt_BR'; }
function plugin_basename( $f ) { return basename( dirname( $f ) ) . '/' . basename( $f ); }
function wp_salt( $x = 'auth' ) { return 'test-salt-' . $x; }
function add_query_arg( ...$a ) {
	[ $new, $url ] = is_array( $a[0] ) ? [ $a[0], $a[1] ] : [ [ $a[0] => $a[1] ], $a[2] ];
	return $new ? $url . ( str_contains( $url, '?' ) ? '&' : '?' ) . http_build_query( $new ) : $url;
}
function wp_is_uuid( $u, $v = null ) {
	return is_string( $u ) && (bool) preg_match( 4 === $v ? '/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/' : '/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/', $u );
}
function wp_generate_uuid4() { $h = bin2hex( random_bytes( 16 ) ); return sprintf( '%s-%s-4%s-8%s-%s', substr( $h, 0, 8 ), substr( $h, 8, 4 ), substr( $h, 13, 3 ), substr( $h, 17, 3 ), substr( $h, 20, 12 ) ); }
$GLOBALS['settings_errors'] = [];
function add_settings_error( $setting, $code, $message, $type = 'error' ) { $GLOBALS['settings_errors'][] = $code; }

/* ------------------------------------------------------------ files */
define( 'TEST_UPLOADS', sys_get_temp_dir() . '/j365tp-tests-' . getmypid() );
function wp_get_upload_dir() { return [ 'basedir' => TEST_UPLOADS, 'baseurl' => home_url( 'wp-content/uploads' ) ]; }
function wp_mkdir_p( $d ) { return is_dir( $d ) || mkdir( $d, 0777, true ); }
function wp_delete_file( $f ) { @unlink( $f ); }
register_shutdown_function( static function (): void {
	foreach ( glob( TEST_UPLOADS . '/*/*' ) ?: [] as $f ) { @unlink( $f ); }
	foreach ( glob( TEST_UPLOADS . '/*' ) ?: [] as $f ) { is_dir( $f ) ? @rmdir( $f ) : @unlink( $f ); }
	@rmdir( TEST_UPLOADS );
} );

/* ------------------------------------------------------------ HTTP and REST */
class WP_Error {
	public function __construct( public $code = '', public $message = '', public $data = null ) {}
	public function get_error_code() { return $this->code; }
	public function get_error_message() { return $this->message; }
	public function get_error_data() { return $this->data; }
}
function is_wp_error( $x ) { return $x instanceof WP_Error; }
class WP_REST_Response {
	public array $headers = [];
	public function __construct( public $data = null, public int $status = 200 ) {}
	public function header( $k, $v ) { $this->headers[ $k ] = $v; }
	public function get_data() { return $this->data; }
	public function get_status() { return $this->status; }
}
class WP_REST_Request implements ArrayAccess {
	public function __construct( private array $params = [], private array $headers = [], private string $method = 'GET' ) {}
	public function get_param( $k ) { return $this->params[ $k ] ?? null; }
	public function get_json_params() { return $this->params; }
	public function get_header( $k ) { return $this->headers[ $k ] ?? null; }
	public function get_method() { return $this->method; }
	public function offsetExists( mixed $k ): bool { return isset( $this->params[ $k ] ); }
	public function offsetGet( mixed $k ): mixed { return $this->params[ $k ] ?? null; }
	public function offsetSet( mixed $k, mixed $v ): void { $this->params[ $k ] = $v; }
	public function offsetUnset( mixed $k ): void { unset( $this->params[ $k ] ); }
}
$GLOBALS['http'] = static function ( string $method, string $url ) { throw new RuntimeException( "unexpected HTTP call: $method $url" ); };
function wp_remote_request( $url, $args = [] ) { return ( $GLOBALS['http'] )( $args['method'] ?? 'GET', rawurldecode( $url ), $args ); }
function wp_remote_get( $url, $args = [] ) { return wp_remote_request( $url, [ 'method' => 'GET' ] + $args ); }
function wp_remote_post( $url, $args = [] ) { return wp_remote_request( $url, [ 'method' => 'POST' ] + $args ); }
function wp_safe_remote_get( $url, $args = [] ) { return wp_remote_get( $url, $args ); }
function wp_safe_remote_request( $url, $args = [] ) { return wp_remote_request( $url, $args ); }
function wp_remote_retrieve_response_code( $r ) { return is_array( $r ) ? ( $r['response']['code'] ?? '' ) : ''; }
function wp_remote_retrieve_body( $r ) { return is_array( $r ) ? ( $r['body'] ?? '' ) : ''; }
function wp_remote_retrieve_headers( $r ) { return is_array( $r ) ? ( $r['headers'] ?? [] ) : []; }
function wp_remote_retrieve_header( $r, $h ) { return is_array( $r ) ? ( $r['headers'][ strtolower( $h ) ] ?? '' ) : ''; }

