<?php
namespace J365TP;

final class Telemetry {
	public static function emit( string $event, array $data = [] ): void {
		do_action( 'j365tp_event', $event, $data + [ 'version' => J365TP_VERSION ] );
	}
}
