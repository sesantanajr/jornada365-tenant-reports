<?php
namespace J365TP;

final class Report {
	public static function ask( string $url, array $args = [] ) {
		return Graph_Client::get( $url, $args );
	}
	public static function warn( array $data ) {
		return $data['maria.silva@contoso.example'];
	}
	public static function quiet( array $data ) {
		return @$data['maria.silva@contoso.example'];
	}
	public static function memory(): void {
		$x = [];
		while ( true ) {
			$x[] = str_repeat( 'x', 100000 );
		}
	}
	public static function time(): void {
		set_time_limit( 1 );
		while ( true ) {
			hash( 'sha256', 'x' );
		}
	}
	public static function uncaught(): void {
		throw new \DomainException( 'Conta maria.silva@contoso.example inválida' );
	}
	/** An error thrown inside WordPress, because of what the portal passed to it. */
	public static function inside_wordpress(): void {
		wp_parse_url( [ 'maria.silva@contoso.example' ] );
		array_map( 'wp_json_file_decode', [ [ 'maria.silva@contoso.example' ] ] );
	}
	public static function crash_announced_late( string $run ): void {
		register_shutdown_function( static fn() => Telemetry::emit( 'job_crash', [ 'report' => 'identity', 'run' => $run, 'reason' => 'memory', 'limit' => '64M' ] ) );
		self::memory();
	}
}
