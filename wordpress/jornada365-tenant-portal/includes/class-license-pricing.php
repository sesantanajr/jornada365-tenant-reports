<?php
namespace J365TP;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * What an organization records about its own licenses: the price of one unit of each product for a
 * month, the currency of those prices and, where the automatic classification is wrong for it, how a
 * product is to be counted. Microsoft Graph has no price list: every price here was typed by an
 * administrator of the tenant.
 *
 * Kept in the settings of the tenant, under "licensing":
 *   [ 'currency' => 'BRL', 'prices' => [ skuId => 36.5 ], 'classes' => [ skuId => 'paid' ] ]
 */
final class License_Pricing {

	public const KEY = 'licensing';
	/** Currencies an administrator can choose, all with two decimal places. The first one is the default. */
	public const CURRENCIES = [ 'BRL', 'USD', 'EUR', 'GBP', 'ARS', 'COP', 'MXN', 'PEN' ];
	/** How a product is counted: seats that were bought, seats of a trial, free, or left out of everything. */
	public const CLASSES     = [ 'paid', 'trial', 'free', 'ignore' ];
	public const MAX_ENTRIES = 300;
	public const MAX_PRICE   = 999999.9999;
	private const GUID       = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/D';

	/**
	 * What is stored for a tenant, with anything that is not valid left out.
	 *
	 * @return array{currency: string, prices: array<string, float>, classes: array<string, string>}
	 */
	public static function of( ?array $tenant ): array {
		$stored = $tenant['settings'][ self::KEY ] ?? null;
		$stored = is_array( $stored ) ? $stored : [];
		$out    = [ 'currency' => self::CURRENCIES[0], 'prices' => [], 'classes' => [] ];
		if ( in_array( $stored['currency'] ?? null, self::CURRENCIES, true ) ) {
			$out['currency'] = $stored['currency'];
		}
		foreach ( [ 'prices', 'classes' ] as $map ) {
			foreach ( is_array( $stored[ $map ] ?? null ) ? $stored[ $map ] : [] as $id => $value ) {
				$value = 'prices' === $map ? self::price( $value ) : self::class_of( $value );
				if ( null !== $value && false !== $value && preg_match( self::GUID, (string) $id ) && count( $out[ $map ] ) < self::MAX_ENTRIES ) {
					$out[ $map ][ (string) $id ] = $value;
				}
			}
		}
		return $out;
	}

	/** How the administrators of a tenant classed its products (SKU ID => paid | trial | free | ignore). */
	public static function classes( string $tenant_id ): array {
		return self::of( Tenant_Repository::get( $tenant_id ) )['classes'];
	}

	/** What the licensing screen receives: what is stored and the currencies it can offer. */
	public static function shown( ?array $tenant ): array {
		$now = self::of( $tenant );
		return [ 'currency' => $now['currency'], 'currencies' => self::CURRENCIES, 'prices' => (object) $now['prices'], 'classes' => (object) $now['classes'] ];
	}

	/**
	 * What a request changes: "currency" and, by SKU ID, "prices" (a number, or null to forget the price)
	 * and "classes" (one of CLASSES, or '' to go back to the automatic classification). Only what is sent
	 * changes: two administrators who record different products do not undo each other.
	 *
	 * @param mixed $input What the browser sent. Anything that is not exactly this shape is refused whole.
	 * @return array{value: array, count: int} The whole value to store and how many entries changed.
	 * @throws \InvalidArgumentException With the text for the person who typed it.
	 */
	public static function change( ?array $tenant, $input ): array {
		if ( ! is_array( $input ) || array_diff( array_keys( $input ), [ 'currency', 'prices', 'classes' ] ) ) {
			throw new \InvalidArgumentException( 'Preços e classificação em formato inválido.' );
		}
		$now   = self::of( $tenant );
		$count = 0;
		if ( array_key_exists( 'currency', $input ) ) {
			if ( ! in_array( $input['currency'], self::CURRENCIES, true ) ) {
				throw new \InvalidArgumentException( 'Moeda inválida.' );
			}
			$count          += (int) ( $now['currency'] !== $input['currency'] );
			$now['currency'] = $input['currency'];
		}
		foreach ( [ 'prices', 'classes' ] as $map ) {
			if ( ! array_key_exists( $map, $input ) ) {
				continue;
			}
			if ( ! is_array( $input[ $map ] ) ) {
				throw new \InvalidArgumentException( 'Preços e classificação em formato inválido.' );
			}
			if ( count( $input[ $map ] ) > self::MAX_ENTRIES ) {
				throw new \InvalidArgumentException( 'Registre no máximo 300 produtos.' );
			}
			foreach ( $input[ $map ] as $id => $value ) {
				$id = strtolower( (string) $id );
				if ( ! preg_match( self::GUID, $id ) ) {
					throw new \InvalidArgumentException( 'Identificador de produto inválido.' );
				}
				$value = 'prices' === $map ? self::price( $value ) : self::class_of( $value );
				if ( false === $value ) {
					throw new \InvalidArgumentException( 'prices' === $map ? 'Preço inválido: informe um número de 0 a 999.999,9999, com até quatro casas decimais.' : 'Classificação inválida.' );
				}
				$count += (int) ( ( $now[ $map ][ $id ] ?? null ) !== $value );
				if ( null === $value ) {
					unset( $now[ $map ][ $id ] );
				} else {
					$now[ $map ][ $id ] = $value;
				}
			}
			if ( count( $now[ $map ] ) > self::MAX_ENTRIES ) {
				throw new \InvalidArgumentException( 'Registre no máximo 300 produtos.' );
			}
		}
		return [ 'value' => $now, 'count' => $count ];
	}

	/**
	 * A price as it is stored: a number from 0 to MAX_PRICE with at most four decimal places. Null
	 * forgets the price; false is anything else (a text, a negative number, more decimal places).
	 *
	 * @return float|false|null
	 */
	private static function price( $value ) {
		if ( null === $value ) {
			return null;
		}
		if ( ! is_int( $value ) && ! is_float( $value ) ) {
			return false;
		}
		$value = (float) $value;
		if ( ! is_finite( $value ) || $value < 0 || $value > self::MAX_PRICE ) {
			return false;
		}
		// Ten-thousandths, as a whole number. The margin is for what a binary fraction cannot say exactly.
		$scaled = $value * 10000;
		return abs( $scaled - round( $scaled ) ) > 0.0001 ? false : round( $scaled ) / 10000;
	}

	/** @return string|false|null One of CLASSES; null ('' or null) goes back to the automatic classification. */
	private static function class_of( $value ) {
		if ( null === $value || '' === $value ) {
			return null;
		}
		return is_string( $value ) && in_array( $value, self::CLASSES, true ) ? $value : false;
	}
}
