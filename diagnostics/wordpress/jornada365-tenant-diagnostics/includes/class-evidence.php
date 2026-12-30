<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** The evidence file: everything someone needs to understand a problem, without personal data. */
final class Evidence {

	public const SCHEMA = 'jornada365/evidence@1';

	public static function build( int $days, bool $deep = false ): array {
		$days     = self::days( $days );
		$failures = self::failures( $days );
		return [
			'schema'       => self::SCHEMA,
			'generated_at' => gmdate( 'Y-m-d\TH:i:s\Z' ),
			'period_days'  => $days,
			'collector'    => [ 'version' => J365TD_VERSION, 'days_kept' => Store::days_kept() ],
			'site'         => self::site(),
			'portal'       => Portal_Data::summary() + [ 'maintenance' => Portal_Data::maintenance() ],
			'health'       => self::health( $deep ),
			'reports'      => Store::by_report( $days ),
			'runs'         => Store::runs( $days, 100 ),
			'failures'     => $failures,
			'microsoft'    => self::microsoft( $days ),
			'php_log'      => Log_Reader::summary( $days ),
			'audit'        => [ 'counts' => Portal_Data::audit_counts( $days ), 'recent' => Portal_Data::audit( $days, 60 ) ],
			'privacy'      => 'Sem nomes, e-mails, endereços IP, IDs de tenant, conteúdo de relatórios, senhas ou tokens. As organizações aparecem com um código que só este site sabe calcular.',
		];
	}

	/** Period the caller asked for, within what is kept. */
	public static function days( int $days ): int {
		return max( 1, min( Store::days_kept(), $days ) );
	}

	/** Versions and limits of the server. */
	public static function site(): array {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
		$updates = get_site_transient( 'update_plugins' );
		$plugins = [];
		foreach ( get_plugins() as $file => $p ) {
			if ( is_plugin_active( $file ) ) {
				$plugins[] = [ 'name' => wp_strip_all_tags( (string) $p['Name'] ), 'version' => (string) $p['Version'], 'update' => (string) ( $updates->response[ $file ]->new_version ?? '' ) ];
			}
		}
		$theme = wp_get_theme();
		return [
			'wordpress'          => get_bloginfo( 'version' ),
			'php'                => PHP_VERSION,
			'php_sapi'           => PHP_SAPI,
			'memory_limit'       => (string) ini_get( 'memory_limit' ),
			'max_execution_time' => (int) ini_get( 'max_execution_time' ),
			'database'           => preg_replace( '/[^\w. -]/', '', (string) $wpdb->db_server_info() ),
			'server'             => (string) preg_replace( '#^([A-Za-z-]+(/[\d.]+)?).*$#', '$1', sanitize_text_field( wp_unslash( (string) ( $_SERVER['SERVER_SOFTWARE'] ?? '' ) ) ) ),
			'locale'             => get_locale(),
			'timezone'           => wp_timezone_string(),
			'environment'        => wp_get_environment_type(),
			'multisite'          => is_multisite(),
			'object_cache'       => (bool) wp_using_ext_object_cache(),
			'theme'              => [ 'name' => wp_strip_all_tags( (string) $theme->get( 'Name' ) ), 'version' => (string) $theme->get( 'Version' ) ],
			'plugins'            => $plugins,
		];
	}

	/** What went wrong, the most frequent first, with its explanation. */
	public static function failures( int $days, int $limit = 100 ): array {
		$out = [];
		foreach ( Store::occurrences( $days, [], 500 ) as $e ) {
			if ( 'graph' === $e['kind'] && ! Hints::is_failure( $e['name'], $e['code'] ) ) {
				continue; // an answer, not a failure
			}
			[ $meaning, $advice ] = Hints::explain( $e['kind'], $e['name'], $e['code'] );
			$out[] = [ 'kind' => $e['kind'], 'name' => $e['name'], 'label' => 'job' === $e['kind'] ? Hints::report( $e['name'] ) : $e['name'], 'code' => $e['code'], 'hits' => $e['hits'], 'first_at' => $e['first_at'], 'last_at' => $e['last_at'], 'meaning' => $meaning, 'advice' => $advice, 'detail' => $e['detail'] ];
			if ( count( $out ) >= $limit ) {
				break;
			}
		}
		return $out;
	}

	/** Calls to Microsoft by address: how many, how slow and how many were refused. */
	public static function microsoft( int $days, int $limit = 60 ): array {
		$by = [];
		foreach ( Store::occurrences( $days, [ 'graph' ], 2000 ) as $e ) {
			$x           = $by[ $e['name'] ] ?? [ 'call' => $e['name'], 'calls' => 0, 'avg_ms' => 0, 'max_ms' => 0, 'throttled' => 0, 'failed' => 0, 'answers' => [], 'source' => '' ];
			$part        = str_contains( $e['code'], ' em lote' ); // part of a batch that already counted as a call
			$x['calls'] += $part ? 0 : $e['hits'];
			$x['avg_ms'] += $e['avg_ms'] * $e['hits'];
			$x['max_ms']  = max( $x['max_ms'], $e['max_ms'] );
			$x['throttled'] += str_starts_with( $e['code'], '429' ) ? $e['hits'] : 0;
			$x['failed']    += Hints::is_failure( $e['name'], $e['code'] ) ? $e['hits'] : 0;
			$x['answers'][ $e['code'] ] = $e['hits'];
			$x['source']    = (string) ( $e['detail']['source'] ?? $x['source'] );
			$by[ $e['name'] ] = $x;
		}
		foreach ( $by as &$x ) {
			$x['avg_ms'] = (int) round( $x['avg_ms'] / max( 1, $x['calls'] ) );
			arsort( $x['answers'] );
		}
		unset( $x );
		usort( $by, static fn( array $a, array $b ): int => [ $b['failed'], $b['calls'] * $b['avg_ms'] ] <=> [ $a['failed'], $a['calls'] * $a['avg_ms'] ] );
		return array_slice( $by, 0, $limit );
	}

	/** The health checks as they leave the site: on the page some of them name its address, here none does. */
	private static function health( bool $deep = false ): array {
		$addresses = array_unique( [ untrailingslashit( site_url() ), untrailingslashit( home_url() ) ] );
		return array_map(
			static function ( array $check ) use ( $addresses ): array {
				foreach ( $check as $key => $value ) {
					if ( is_string( $value ) ) {
						$check[ $key ] = str_replace( $addresses, '(endereço do site)', $value );
					}
				}
				return $check;
			},
			Health::checks( $deep )
		);
	}

	/** Short answer to "how is the portal?". */
	public static function status( int $days ): array {
		$days    = self::days( $days );
		$checks  = self::health();
		$reports = Store::by_report( $days );
		$sum     = static fn( string $key ): int => (int) array_sum( array_column( $reports, $key ) );
		$calls   = self::microsoft( $days, 2000 );
		return [
			'generated_at' => gmdate( 'Y-m-d\TH:i:s\Z' ),
			'period_days'  => $days,
			'collector'    => J365TD_VERSION,
			'portal'       => Portal_Data::summary() + [ 'maintenance' => Portal_Data::maintenance() ],
			'site'         => array_diff_key( self::site(), [ 'plugins' => 0 ] ),
			'health'       => [ 'count' => Health::count( $checks ), 'attention' => array_values( array_filter( $checks, static fn( array $c ): bool => in_array( $c['status'], [ 'critical', 'warning' ], true ) ) ) ],
			'reports'      => [ 'runs' => $sum( 'runs' ), 'done' => $sum( 'done' ), 'error' => $sum( 'error' ), 'crash' => $sum( 'crash' ), 'abandoned' => $sum( 'abandoned' ) ],
			'microsoft'    => [ 'calls' => (int) array_sum( array_column( $calls, 'calls' ) ), 'throttled' => (int) array_sum( array_column( $calls, 'throttled' ) ), 'failed' => (int) array_sum( array_column( $calls, 'failed' ) ) ],
		];
	}
}
