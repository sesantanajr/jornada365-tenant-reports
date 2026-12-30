<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * What was observed. During a request everything stays in memory and is added up; the database gets
 * it once, at the end. A request in which nothing happened writes nothing.
 */
final class Store {

	/** @var array<string, array> Occurrences of this request, by fingerprint. */
	private static array $events = [];
	/** @var array<string, array> Reports this request worked on, by their code. */
	private static array $runs = [];
	private static bool $ended = false;

	/** Report left behind: nobody worked on it for this long (the portal gives up after 15 minutes). */
	private const ABANDONED = 15 * MINUTE_IN_SECONDS;

	/** @param string $kind graph, php, js, request, cron or job. */
	public static function event( string $kind, string $name, string $code = '', int $ms = 0, array $detail = [], int $hits = 1 ): void {
		$name = mb_substr( $name, 0, 190 );
		$code = mb_substr( $code, 0, 80 );
		$key  = md5( $kind . '|' . $name . '|' . $code );
		$seen = self::$events[ $key ] ?? [ 'kind' => $kind, 'name' => $name, 'code' => $code, 'hits' => 0, 'total_ms' => 0, 'max_ms' => 0, 'detail' => [] ];

		$seen['hits']     += $hits;
		$seen['total_ms'] += $ms;
		$seen['max_ms']    = max( $seen['max_ms'], $ms );
		$seen['detail']    = array_filter( $detail, static fn( $v ): bool => null !== $v && '' !== $v ) ?: $seen['detail'];
		self::$events[ $key ] = $seen;
		if ( self::$ended ) {
			self::flush(); // PHP is closing: the portal tells about a report that crashed after everybody else
		}
	}

	/** Adds to a report: numbers in $add are summed, $max keeps the largest, $set replaces. */
	public static function run( string $run, string $report, array $add = [], array $max = [], array $set = [] ): void {
		if ( ! preg_match( '/^[0-9a-f]{12}$/D', $run ) || ! preg_match( '/^[a-z0-9_]{1,50}$/D', $report ) ) {
			return;
		}
		$seen = self::$runs[ $run ] ?? [ 'report' => $report, 'add' => [], 'max' => [], 'set' => [] ];
		foreach ( $add as $field => $n ) {
			$seen['add'][ $field ] = ( $seen['add'][ $field ] ?? 0 ) + $n;
		}
		foreach ( $max as $field => $n ) {
			$seen['max'][ $field ] = max( $seen['max'][ $field ] ?? 0, $n );
		}
		$seen['set']       = $set + $seen['set'];
		self::$runs[ $run ] = $seen;
		if ( self::$ended ) {
			self::flush();
		}
	}

	/** End of the request. Never raises an error: diagnostics must not break the site. */
	public static function flush(): void {
		self::$ended = true;
		$events      = self::$events;
		$runs        = self::$runs;
		self::$events = [];
		self::$runs   = [];
		if ( ! $events && ! $runs ) {
			return;
		}
		global $wpdb;
		if ( ! $wpdb instanceof \wpdb || ! $wpdb->ready ) {
			return;
		}
		$quiet = $wpdb->suppress_errors( true );
		try {
			foreach ( $events as $key => $e ) {
				self::write_event( $key, $e );
			}
			foreach ( $runs as $run => $r ) {
				self::write_run( (string) $run, $r );
			}
		} catch ( \Throwable $e ) {
			unset( $e );
		}
		$wpdb->suppress_errors( $quiet );
	}

	private static function write_event( string $key, array $e ): void {
		global $wpdb;
		$now = gmdate( 'Y-m-d H:i:s' );
		// phpcs:disable WordPress.DB.PreparedSQL
		$wpdb->query(
			$wpdb->prepare(
				'INSERT INTO ' . Installer::table( 'events' ) . ' (day, fingerprint, kind, name, code, hits, total_ms, max_ms, detail, first_at, last_at)
				VALUES (%s, %s, %s, %s, %s, %d, %d, %d, %s, %s, %s)
				ON DUPLICATE KEY UPDATE hits = hits + VALUES(hits), total_ms = total_ms + VALUES(total_ms), max_ms = GREATEST(max_ms, VALUES(max_ms)), detail = VALUES(detail), last_at = VALUES(last_at)',
				substr( $now, 0, 10 ),
				$key,
				$e['kind'],
				$e['name'],
				$e['code'],
				$e['hits'],
				$e['total_ms'],
				$e['max_ms'],
				$e['detail'] ? (string) wp_json_encode( $e['detail'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) : '',
				$now,
				$now
			)
		);
		// phpcs:enable
	}

	private static function write_run( string $run, array $r ): void {
		global $wpdb;
		$now    = gmdate( 'Y-m-d H:i:s' );
		$fields = [ 'run' => $run, 'report' => $r['report'], 'started_at' => $now, 'updated_at' => $now ] + $r['set'] + $r['add'] + $r['max'];
		$update = [ 'updated_at = VALUES(updated_at)' ];
		foreach ( array_keys( $r['set'] ) as $f ) {
			$update[] = "{$f} = VALUES({$f})";
		}
		foreach ( array_keys( $r['add'] ) as $f ) {
			$update[] = "{$f} = {$f} + VALUES({$f})";
		}
		foreach ( array_keys( $r['max'] ) as $f ) {
			$update[] = "{$f} = GREATEST(COALESCE({$f}, 0), VALUES({$f}))"; // result_rows is NULL until the portal says it
		}
		$types = array_map( static fn( $v ): string => is_int( $v ) ? '%d' : '%s', $fields );
		// The field names come from this plugin (see Collector); only the values are data.
		// phpcs:disable WordPress.DB.PreparedSQL
		$wpdb->query(
			$wpdb->prepare(
				'INSERT INTO ' . Installer::table( 'runs' ) . ' (' . implode( ', ', array_keys( $fields ) ) . ') VALUES (' . implode( ', ', $types ) . ')
				ON DUPLICATE KEY UPDATE ' . implode( ', ', $update ),
				array_values( $fields )
			)
		);
		// phpcs:enable
	}

	/** Occurrences of the last days, the same ones added up. $kinds limits which. */
	public static function occurrences( int $days, array $kinds = [], int $limit = 200 ): array {
		global $wpdb;
		$where = $kinds ? ' AND kind IN (' . implode( ',', array_fill( 0, count( $kinds ), '%s' ) ) . ')' : '';
		// phpcs:disable WordPress.DB.PreparedSQL
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				'SELECT kind, name, code, SUM(hits) AS hits, SUM(total_ms) AS total_ms, MAX(max_ms) AS max_ms, MIN(first_at) AS first_at, MAX(last_at) AS last_at, MAX(id) AS last_id
				FROM ' . Installer::table( 'events' ) . ' WHERE day >= %s' . $where . '
				GROUP BY fingerprint, kind, name, code ORDER BY hits DESC, last_at DESC LIMIT %d',
				[ self::since( $days ), ...$kinds, $limit ]
			),
			ARRAY_A
		) ?: [];
		$ids     = array_filter( array_map( 'intval', array_column( $rows, 'last_id' ) ) );
		$details = $ids ? $wpdb->get_results( 'SELECT id, detail FROM ' . Installer::table( 'events' ) . ' WHERE id IN (' . implode( ',', $ids ) . ')', OBJECT_K ) : [];
		// phpcs:enable
		$out = [];
		foreach ( $rows as $r ) {
			$out[] = [
				'kind'     => $r['kind'],
				'name'     => $r['name'],
				'code'     => $r['code'],
				'hits'     => (int) $r['hits'],
				'avg_ms'   => (int) round( $r['total_ms'] / max( 1, $r['hits'] ) ),
				'max_ms'   => (int) $r['max_ms'],
				'first_at' => self::iso( $r['first_at'] ),
				'last_at'  => self::iso( $r['last_at'] ),
				'detail'   => json_decode( (string) ( $details[ $r['last_id'] ]->detail ?? '' ), true ) ?: [],
			];
		}
		return $out;
	}

	/** Reports of the last days, the newest first. */
	public static function runs( int $days, int $limit = 200, string $report = '', string $outcome = '' ): array {
		global $wpdb;
		$where = '';
		$args  = [ gmdate( 'Y-m-d H:i:s', time() - $days * DAY_IN_SECONDS ) ];
		if ( '' !== $report ) {
			$where .= ' AND report = %s';
			$args[] = $report;
		}
		// phpcs:disable WordPress.DB.PreparedSQL
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . Installer::table( 'runs' ) . ' WHERE started_at >= %s' . $where . ' ORDER BY started_at DESC, run DESC LIMIT %d', [ ...$args, '' === $outcome ? $limit : 5000 ] ), ARRAY_A ) ?: [];
		// phpcs:enable
		$out = [];
		foreach ( $rows as $r ) {
			$quiet = time() - (int) strtotime( $r['updated_at'] . ' UTC' );
			$state = 'running' === $r['outcome'] && $quiet > self::ABANDONED ? 'abandoned' : $r['outcome'];
			if ( '' !== $outcome && $outcome !== $state ) {
				continue;
			}
			$out[] = [
				'run'          => $r['run'],
				'report'       => $r['report'],
				'label'        => Hints::report( $r['report'] ),
				'outcome'      => $state,
				'code'         => $r['code'],
				'seconds'      => (int) strtotime( $r['updated_at'] ) - (int) strtotime( $r['started_at'] ),
				'steps'        => (int) $r['steps'],
				'pages'        => (int) $r['pages'],
				'rows'         => null === $r['result_rows'] ? null : (int) $r['result_rows'], // null: the portal did not say
				'calls'        => (int) $r['calls'],
				'throttled'    => (int) $r['throttled'],
				'failed_calls' => (int) $r['failed_calls'],
				'work_ms'      => (int) $r['work_ms'],
				'calls_ms'     => (int) $r['calls_ms'],
				'peak_mb'      => (int) $r['peak_mb'],
				'version'      => $r['version'],
				'started_at'   => self::iso( $r['started_at'] ),
				'updated_at'   => self::iso( $r['updated_at'] ),
			];
			if ( count( $out ) >= $limit ) {
				break;
			}
		}
		return $out;
	}

	/** One line per report: how often it ran, how it ended, how long it took and how much memory it needed. */
	public static function by_report( int $days ): array {
		$groups = [];
		foreach ( self::runs( $days, 5000 ) as $r ) {
			$groups[ $r['report'] ][] = $r;
		}
		$out = [];
		foreach ( $groups as $report => $runs ) {
			$done   = array_values( array_filter( $runs, static fn( array $r ): bool => 'done' === $r['outcome'] ) );
			$bad    = array_values( array_filter( $runs, static fn( array $r ): bool => in_array( $r['outcome'], [ 'error', 'crash' ], true ) ) );
			$counts = array_count_values( array_column( $runs, 'outcome' ) );
			$rows   = array_filter( array_column( $runs, 'rows' ), 'is_int' );
			$out[]  = [
				'report'       => (string) $report,
				'label'        => Hints::report( (string) $report ),
				'runs'         => count( $runs ),
				'done'         => $counts['done'] ?? 0,
				'error'        => $counts['error'] ?? 0,
				'crash'        => $counts['crash'] ?? 0,
				'abandoned'    => $counts['abandoned'] ?? 0,
				'running'      => $counts['running'] ?? 0,
				'median_s'     => self::percentile( array_column( $done, 'seconds' ), 50 ),
				'p95_s'        => self::percentile( array_column( $done, 'seconds' ), 95 ),
				'max_rows'     => $rows ? max( $rows ) : null,
				'max_peak_mb'  => max( array_column( $runs, 'peak_mb' ) ),
				'throttled'    => array_sum( array_column( $runs, 'throttled' ) ),
				'last_failure' => $bad ? [ 'outcome' => $bad[0]['outcome'], 'code' => $bad[0]['code'], 'at' => $bad[0]['updated_at'] ] : null,
			];
		}
		usort( $out, static fn( array $a, array $b ): int => [ $b['crash'] + $b['error'], $b['runs'] ] <=> [ $a['crash'] + $a['error'], $a['runs'] ] );
		return $out;
	}

	private static function percentile( array $values, int $p ): ?int {
		if ( ! $values ) {
			return null;
		}
		sort( $values );
		return (int) $values[ (int) max( 0, ceil( $p / 100 * count( $values ) ) - 1 ) ];
	}

	public static function days_kept(): int {
		$saved = get_option( 'j365td_settings', [] );
		return max( 1, min( 90, (int) ( is_array( $saved ) ? ( $saved['days'] ?? 14 ) : 14 ) ) );
	}

	/** Daily cleanup. */
	public static function purge(): void {
		self::delete_before( self::days_kept() );
	}

	/** Deletes what is older than $days; 0 deletes everything. */
	public static function delete_before( int $days ): void {
		global $wpdb;
		// phpcs:disable WordPress.DB.PreparedSQL
		if ( $days <= 0 ) {
			$wpdb->query( 'DELETE FROM ' . Installer::table( 'events' ) );
			$wpdb->query( 'DELETE FROM ' . Installer::table( 'runs' ) );
			return;
		}
		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . Installer::table( 'events' ) . ' WHERE day < %s', self::since( $days ) ) );
		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . Installer::table( 'runs' ) . ' WHERE started_at < %s', self::since( $days ) . ' 00:00:00' ) );
		// phpcs:enable
	}

	private static function since( int $days ): string {
		return gmdate( 'Y-m-d', time() - $days * DAY_IN_SECONDS );
	}

	public static function iso( ?string $utc ): string {
		return $utc ? gmdate( 'Y-m-d\TH:i:s\Z', (int) strtotime( $utc . ' UTC' ) ) : '';
	}
}
