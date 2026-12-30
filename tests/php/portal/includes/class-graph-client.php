<?php
namespace J365TP;

final class Telemetry {
	public static function emit( string $event, array $data = [] ): void {
		do_action( 'j365tp_event', $event, $data + [ 'version' => J365TP_VERSION ] );
	}
}

final class Graph_Client {
	public static function get( string $url, array $args = [] ) {
		return wp_remote_request( $url, $args + [ 'headers' => [ 'Authorization' => 'Bearer segredo-token-123' ] ] );
	}
}
