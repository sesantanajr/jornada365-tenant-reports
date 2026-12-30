<?php
/** What Microsoft sends, for the tests and for the demonstration site. Nothing here needs the WordPress stand-ins. */

const TENANT = '11111111-1111-4111-8111-111111111111';
const OID    = '22222222-2222-4222-8222-222222222222';
const APP_ID = '33333333-3333-4333-8333-333333333333';

function guid( string $seed ): string { $h = md5( $seed ); return substr( $h, 0, 8 ) . '-' . substr( $h, 8, 4 ) . '-4' . substr( $h, 13, 3 ) . '-8' . substr( $h, 17, 3 ) . '-' . substr( $h, 20, 12 ); }
function days_ago( float $n ): string { return gmdate( 'Y-m-d\TH:i:s\Z', (int) ( time() - $n * DAY_IN_SECONDS ) ); }

/** Delegated token without a signature: the plugin reads the claims, Microsoft checks the signature. */
function token( array $claims = [] ): string {
	$b64 = static fn( $x ) => rtrim( strtr( base64_encode( $x ), '+/', '-_' ), '=' );
	return $b64( '{"alg":"none"}' ) . '.' . $b64( json_encode( $claims + [ 'aud' => 'https://graph.microsoft.com', 'tid' => TENANT, 'oid' => OID, 'appid' => APP_ID, 'scp' => 'Directory.Read.All', 'exp' => time() + DAY_IN_SECONDS ] ) ) . '.x';
}

/** An answer in the shape of wp_remote_request(). */
function http( int $code, $body = '', array $headers = [] ): array {
	return [ 'response' => [ 'code' => $code ], 'body' => is_string( $body ) ? $body : json_encode( $body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ), 'headers' => $headers ];
}

/** A usage report in CSV, with the byte order mark and the headers Microsoft sends. */
function csv( array $headers, array $rows ): string {
	return "\xEF\xBB\xBF" . implode( "\r\n", array_map( static fn( $r ) => implode( ',', $r ), array_merge( [ $headers ], $rows ) ) ) . "\r\n";
}

/**
 * Microsoft Graph with fixed answers: [ 'part of the URL' => body | callable( $url, $args ) | http( … ) ].
 * The first part found in the URL wins; anything else answers an empty collection.
 */
function microsoft( array $routes, ?Closure $seen = null ): Closure {
	$ask = static function ( string $method, string $url, array $args ) use ( &$ask, $routes, $seen ) {
		if ( $seen ) {
			$seen( $method . ' ' . $url );
		}
		if ( str_contains( $url, '/$batch' ) ) {
			$out = [];
			foreach ( json_decode( $args['body'], true )['requests'] as $q ) {
				$r     = $ask( $q['method'] ?? 'GET', 'https://graph.microsoft.com/v1.0' . rawurldecode( $q['url'] ), $q );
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
	return $ask;
}
