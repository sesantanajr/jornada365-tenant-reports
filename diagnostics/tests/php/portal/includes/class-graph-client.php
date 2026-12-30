<?php
namespace J365TP;

final class Graph_Client {
	public static function get( string $url, array $args = [] ) {
		return wp_remote_request( $url, $args + [ 'headers' => [ 'Authorization' => 'Bearer segredo-token-123' ] ] );
	}
}
