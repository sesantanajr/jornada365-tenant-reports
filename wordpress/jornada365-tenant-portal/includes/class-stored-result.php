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
		$length  = strlen( $this->compressed );
		// str_split() would hold a second copy of the entire compressed document.
		$chunk = 16384;
		for ( $at = 0; $at < $length; $at += $chunk ) {
			$flush = $at + $chunk >= $length ? ZLIB_FINISH : ZLIB_NO_FLUSH;
			echo inflate_add( $inflate, substr( $this->compressed, $at, $chunk ), $flush ); // phpcs:ignore WordPress.Security.EscapeOutput -- JSON response
		}
	}

	/** For code that asks for the data instead of serving it. */
	public function jsonSerialize(): ?array {
		return Report_Cache::decode( $this->compressed );
	}
}
