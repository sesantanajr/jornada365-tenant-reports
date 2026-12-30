<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * A long list kept compressed. Rows go in and come out one at a time, so a tenant with a hundred
 * thousand accounts takes a few megabytes instead of all the memory PHP has. It works with count()
 * and foreach, and can be part of a checkpoint or of a finished report like any other value.
 */
final class Row_Store implements \Countable, \IteratorAggregate, \JsonSerializable {

	private const PART = 500;
	private const MARK = '@rows';

	/** Compressed JSON lists of up to PART rows. */
	private array $parts = [];
	/** Rows waiting for a full part. */
	private array $open = [];
	private int $count  = 0;

	public function add( array $row ): void {
		$this->open[] = $row;
		++$this->count;
		if ( count( $this->open ) >= self::PART ) {
			$this->pack();
		}
	}

	public function count(): int {
		return $this->count;
	}

	public function getIterator(): \Generator {
		foreach ( $this->parts as $part ) {
			$rows = Report_Cache::decode( $part );
			if ( null === $rows ) {
				throw new \RuntimeException( 'Os dados temporários deste relatório estão danificados. Gere novamente.' );
			}
			foreach ( $rows as $row ) {
				yield $row;
			}
		}
		foreach ( $this->open as $row ) {
			yield $row;
		}
	}

	/** The same rows from the largest to the smallest $field. */
	public function sorted( string $field ): self {
		$order = [];
		$json  = [];
		foreach ( $this as $row ) {
			$order[] = $row[ $field ];
			$json[]  = Report_Cache::json( $row );
		}
		arsort( $order );
		// The values already are JSON. Reassemble them in order, avoiding a second
		// decode/encode cycle per row and an additional array of all the keys.
		$sorted = new self();
		$chunk  = [];
		foreach ( $order as $i => $unused ) {
			$chunk[] = $json[ $i ];
			unset( $json[ $i ] );
			++$sorted->count;
			if ( self::PART === count( $chunk ) || $sorted->count === $this->count ) {
				$sorted->parts[] = Report_Cache::compress( '[' . implode( ',', $chunk ) . ']' );
				$chunk           = [];
			}
		}
		return $sorted;
	}

	/** JSON text of the whole list, in pieces. */
	public function pieces(): \Generator {
		$this->pack();
		$glue = '[';
		foreach ( $this->parts as $part ) {
			yield $glue . substr( (string) gzuncompress( $part ), 1, -1 );
			$glue = ',';
		}
		yield '[' === $glue ? '[]' : ']';
	}

	/** Shape used inside a checkpoint; see restore(). */
	public function jsonSerialize(): array {
		$this->pack();
		return [ self::MARK => $this->count, 'parts' => array_map( 'base64_encode', $this->parts ) ];
	}

	/** Turns the lists of a decoded checkpoint back into stores. */
	public static function restore( array $state ): array {
		foreach ( $state as $key => $value ) {
			if ( is_array( $value ) && isset( $value[ self::MARK ] ) ) {
				$store         = new self();
				$store->count  = (int) $value[ self::MARK ];
				$store->parts  = array_map( 'base64_decode', $value['parts'] );
				$state[ $key ] = $store;
			}
		}
		return $state;
	}

	private function pack(): void {
		if ( $this->open ) {
			$this->parts[] = Report_Cache::encode( $this->open );
			$this->open    = [];
		}
	}
}
