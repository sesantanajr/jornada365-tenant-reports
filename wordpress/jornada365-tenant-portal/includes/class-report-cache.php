<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Compact JSON codec of what a job keeps between its steps. Nothing is cached: a job holds its
 * encrypted checkpoint until the result is collected.
 */
final class Report_Cache {

	public static function json( $data ): string {
		$json = wp_json_encode( $data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE );
		if ( ! is_string( $json ) ) {
			throw new \RuntimeException( 'Não foi possível preparar os dados temporários deste relatório.' );
		}
		return $json;
	}

	public static function encode( array $data ): string {
		return self::compress( self::json( $data ) );
	}

	/** A checkpoint or a part assembled from rows already encoded by json(). */
	public static function compress( string $json ): string {
		return (string) gzcompress( $json, 3 );
	}

	/** Finished report: one JSON document, compressed while it is written. Long lists go in a part at a time. */
	public static function document( array $payload ): string {
		$deflate = deflate_init( ZLIB_ENCODING_DEFLATE, [ 'level' => 3 ] );
		$out     = '';
		$glue    = '{';
		foreach ( $payload as $key => $value ) {
			$out .= deflate_add( $deflate, $glue . self::json( (string) $key ) . ':', ZLIB_NO_FLUSH );
			foreach ( $value instanceof Row_Store ? $value->pieces() : [ self::json( $value ) ] as $piece ) {
				$out .= deflate_add( $deflate, $piece, ZLIB_NO_FLUSH );
			}
			$glue = ',';
		}
		return $out . deflate_add( $deflate, '{' === $glue ? '{}' : '}', ZLIB_FINISH );
	}

	public static function decode( string $blob ): ?array {
		if ( '' === $blob ) {
			return null;
		}
		$json = @gzuncompress( $blob ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( false === $json ) {
			return null;
		}
		$data = json_decode( $json, true );
		return is_array( $data ) ? $data : null;
	}
}
