<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** A finished report, still compressed. It reaches the browser without ever being whole in memory. */
final class Stored_Result implements \JsonSerializable {

	public function __construct( private string $compressed ) {}

	/** Writes the JSON document to the response, a block at a time. */
	public function send(): void {
		$inflate = inflate_init( ZLIB_ENCODING_DEFLATE );
		foreach ( str_split( $this->compressed, 65536 ) as $block ) {
			echo inflate_add( $inflate, $block ); // phpcs:ignore WordPress.Security.EscapeOutput -- JSON response
		}
	}

	/** For code that asks for the data instead of serving it. */
	public function jsonSerialize(): ?array {
		return Report_Cache::decode( $this->compressed );
	}
}
