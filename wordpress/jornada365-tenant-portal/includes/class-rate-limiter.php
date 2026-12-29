<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Fixed-window rate limiter backed by transients (object cache when available).
 */
final class Rate_Limiter {

	/**
	 * @return bool true when the request is allowed.
	 */
	public static function allow( string $bucket, int $limit, int $window_seconds ): bool {
		// Keyed hash: the stored name must not reveal the address (IPv4 space is small enough to try).
		$key   = 'j365tp_rl_' . substr( hash_hmac( 'sha256', $bucket . '|' . self::client_key( Request::client_ip() ), Crypto::subkey( 'rate-limit' ) ), 0, 32 );
		$state = get_transient( $key );
		if ( ! is_array( $state ) || ( $state['reset'] ?? 0 ) < time() ) {
			$state = [ 'count' => 0, 'reset' => time() + $window_seconds ];
		}
		$state['count']++;
		set_transient( $key, $state, max( 1, $state['reset'] - time() ) );
		return $state['count'] <= $limit;
	}

	/** IPv4 per address; IPv6 per /64 (one subscriber/LAN usually owns a whole /64). */
	public static function client_key( string $ip ): string {
		if ( filter_var( $ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 ) ) {
			$bin = inet_pton( $ip );
			if ( false !== $bin ) {
				// ::ffff:a.b.c.d is an IPv4 visitor; as a /64 every one of them would share one limit.
				if ( str_starts_with( $bin, str_repeat( "\0", 10 ) . "\xff\xff" ) ) {
					return (string) inet_ntop( substr( $bin, 12 ) );
				}
				return bin2hex( substr( $bin, 0, 8 ) ) . '::/64';
			}
		}
		return $ip;
	}
}
