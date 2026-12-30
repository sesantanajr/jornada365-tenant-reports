<?php
/** Shared by every test file: WordPress stand-ins, a signed-in session and the report runner. */
ob_start(); // cookies need untouched headers
require __DIR__ . '/wordpress.php';
require __DIR__ . '/database.php';
$GLOBALS['wpdb'] = new Test_Database();

const TENANT = '11111111-1111-4111-8111-111111111111';
const OID    = '22222222-2222-4222-8222-222222222222';
const APP_ID = '33333333-3333-4333-8333-333333333333';

$GLOBALS['results'] = [ 'ok' => 0, 'failed' => [] ];
function test( string $name, callable $fn ): void {
	try {
		$fn();
		$GLOBALS['results']['ok']++;
	} catch ( Throwable $e ) {
		$GLOBALS['results']['failed'][] = $name . "\n      " . $e->getMessage() . ' (' . basename( $e->getFile() ) . ':' . $e->getLine() . ')';
	}
}
function show( $v ): string { return mb_strimwidth( (string) json_encode( $v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR ), 0, 600, '…' ); }
function same( $expected, $actual, string $what = '' ): void {
	if ( $expected !== $actual ) {
		throw new RuntimeException( ( $what ? $what . ': ' : '' ) . 'expected ' . show( $expected ) . ', got ' . show( $actual ) );
	}
}
function ok( $value, string $what = 'condition' ): void { same( true, (bool) $value, $what ); }
register_shutdown_function( static function (): void {
	$r = $GLOBALS['results'];
	if ( null === $r ) {
		return; // a process that a test started: exit() here would stop the plugin's own shutdown function
	}
	ob_end_clean();
	echo json_encode( $r + [ 'fatal' => error_get_last()['message'] ?? '' ] ), "\n";
	exit( $r['failed'] ? 1 : 0 );
} );

/** Delegated token without a signature: the plugin reads the claims, Microsoft checks the signature. */
function token( array $claims = [] ): string {
	$b64 = static fn( $x ) => rtrim( strtr( base64_encode( $x ), '+/', '-_' ), '=' );
	return $b64( '{"alg":"none"}' ) . '.' . $b64( json_encode( $claims + [ 'aud' => 'https://graph.microsoft.com', 'tid' => TENANT, 'oid' => OID, 'appid' => APP_ID, 'scp' => 'Directory.Read.All', 'exp' => time() + DAY_IN_SECONDS ] ) ) . '.x';
}
function sign_in(): void { same( '', J365TP\Delegated::accept( 'graph', token(), TENANT, OID, APP_ID ), 'token' ); }
function session( string $owner = 'owner' ): array {
	return [ 'tenant_id' => TENANT, 'user_oid' => OID, 'upn' => 'admin@contoso.example', 'owner' => $owner, 'data_key' => str_repeat( 'k', 32 ), 'roles' => [], 'sid' => 'sid', 'org' => [] ];
}
function guid( string $seed ): string { $h = md5( $seed ); return substr( $h, 0, 8 ) . '-' . substr( $h, 8, 4 ) . '-4' . substr( $h, 13, 3 ) . '-8' . substr( $h, 17, 3 ) . '-' . substr( $h, 20, 12 ); }
function days_ago( float $n ): string { return gmdate( 'Y-m-d\TH:i:s\Z', (int) ( time() - $n * DAY_IN_SECONDS ) ); }

/**
 * Microsoft Graph with fixed answers: [ 'part of the URL' => body | callable( $url, $args ) | http( … ) ].
 * The first part found in the URL wins; anything else answers an empty collection.
 */
function graph( array $routes ): void {
	$GLOBALS['calls'] = [];
	$GLOBALS['http']  = static function ( string $method, string $url, array $args ) use ( $routes ) {
		$GLOBALS['calls'][] = $method . ' ' . $url;
		if ( str_contains( $url, '/$batch' ) ) {
			$out = [];
			foreach ( json_decode( $args['body'], true )['requests'] as $q ) {
				$r     = ( $GLOBALS['http'] )( $q['method'] ?? 'GET', 'https://graph.microsoft.com/v1.0' . rawurldecode( $q['url'] ), $q );
				$out[] = [ 'id' => $q['id'], 'status' => $r['response']['code'], 'headers' => $r['headers'], 'body' => json_decode( $r['body'], true ) ?? $r['body'] ];
			}
			return http( 200, [ 'responses' => $out ] );
		}
		foreach ( $routes as $part => $answer ) {
			if ( str_contains( $url, (string) $part ) ) {
				$answer = $answer instanceof Closure ? $answer( $url, $args ) : $answer;
				return $answer instanceof WP_Error || isset( $answer['response'] ) ? $answer : http( 200, $answer );
			}
		}
		return http( 200, [ 'value' => [] ] );
	};
}
/** The report as the browser receives it, whatever the server keeps long lists in. */
function delivered( array $payload ): array {
	if ( ! method_exists( J365TP\Report_Cache::class, 'document' ) ) {
		return $payload;
	}
	$out = J365TP\Report_Cache::decode( J365TP\Report_Cache::document( $payload ) );
	ok( ! str_contains( json_encode( $out ), '@rows' ), 'no internal shape reaches the browser' );
	return $out;
}
/** A usage report in CSV, with the byte order mark and the headers Microsoft sends. */
function csv( array $headers, array $rows ): string {
	return "\xEF\xBB\xBF" . implode( "\r\n", array_map( static fn( $r ) => implode( ',', $r ), array_merge( [ $headers ], $rows ) ) ) . "\r\n";
}
/** The rows of a list, by one of their fields. */
function by( array $rows, string $field ): array { return array_column( $rows, null, $field ); }

/** Runs a report class to the end, without the jobs table. */
function report( string $class, array $params = [] ): array {
	sign_in();
	$r      = new $class( TENANT );
	$params = $r->normalize_params( $params );
	$state  = $r->initial_state( $params );
	for ( $i = 0; $i < 300; $i++ ) {
		$deadline = microtime( true ) + 20;
		$r->set_deadline( $deadline );
		$out   = $r->step( $state, $params, $deadline );
		$state = $out['state'];
		unset( $state['_retry_at'], $state['_retry_reason'] );
		if ( ! empty( $out['done'] ) ) {
			return delivered( $r->finalize( $state, $params ) ) + [ '_warnings' => $state['_warnings'] ?? [], '_steps' => $i + 1 ];
		}
	}
	throw new RuntimeException( 'the report never finished' );
}
