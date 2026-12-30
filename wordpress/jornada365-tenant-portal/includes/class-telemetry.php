<?php
namespace J365TP;

use WP_REST_Request;
use WP_REST_Response;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * What happens inside the portal, for whoever operates the site. Nothing is stored here: a plugin
 * that wants the events listens to the j365tp_event action. They carry codes, counts and times;
 * never names, addresses, tenant IDs, report content, tokens or error messages.
 */
final class Telemetry {

	public static function active(): bool {
		return (bool) has_action( 'j365tp_event' );
	}

	public static function emit( string $event, array $data = [] ): void {
		try {
			do_action( 'j365tp_event', $event, $data + [ 'version' => J365TP_VERSION ] );
		} catch ( \Throwable $e ) {
			return; // a listener must never break a report
		}
	}

	/** Code that puts the steps of one report together. It does not lead back to the job. */
	public static function run( string $job_id ): string {
		return substr( hash( 'sha256', $job_id ), 0, 12 );
	}

	/** Where a failure happened. The message stays out because it may carry data. */
	public static function trace( \Throwable $e ): array {
		return [ 'class' => get_class( $e ), 'where' => basename( $e->getFile() ) . ':' . $e->getLine() ];
	}

	/**
	 * Script error in the signed-in portal: type, file and line of our own scripts, and the screen.
	 * The browser sends it only when someone listens to the events.
	 */
	public static function rest_client_error( WP_REST_Request $request ): WP_REST_Response {
		$name  = (string) $request->get_param( 'name' );
		$where = (string) $request->get_param( 'where' );
		$view  = (string) $request->get_param( 'view' );
		if ( self::active() && preg_match( '/^[A-Za-z]{1,40}$/D', $name ) && preg_match( '/^(core|auth|landing|portal|xlsx|' . implode( '|', Shortcode::VIEWS ) . ')\.js:\d{1,6}:\d{1,6}$/D', $where )
			&& Rate_Limiter::allow( 'client-error', 20, 600 ) ) {
			self::emit( 'client_error', [ 'class' => $name, 'where' => $where, 'view' => preg_match( '/^[a-z_-]{1,40}$/D', $view ) ? $view : '' ] );
		}
		return new WP_REST_Response( null, 204 );
	}
}
