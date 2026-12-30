<?php
/** $wpdb over SQLite, with the same way of building the SQL text WordPress uses. */
final class Test_Database {
	public string $prefix     = 'wp_';
	public string $options    = 'wp_options';
	public string $last_error = '';
	public int $insert_id     = 0;
	/** Simulates MySQL's max_allowed_packet (bytes). */
	public ?int $max_packet = null;
	/** Called with each write before it runs, to put another request in between. */
	public ?Closure $before = null;
	public PDO $pdo;

	public function __construct( string $file = ':memory:' ) {
		$this->pdo = new PDO( 'sqlite:' . $file );
		$this->pdo->setAttribute( PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION );
		$this->pdo->exec( 'PRAGMA journal_mode=MEMORY; PRAGMA synchronous=OFF;' );
		foreach ( [
			'jobs (job_id TEXT PRIMARY KEY, tenant_id TEXT, user_oid TEXT, job_type TEXT, params TEXT, state TEXT, status TEXT, progress INT, total INT, message TEXT, cache_key TEXT, created_at TEXT, updated_at TEXT)',
			'tenants (tenant_id TEXT PRIMARY KEY, display_name TEXT DEFAULT \'\', default_domain TEXT DEFAULT \'\', status TEXT, consented_at TEXT, consented_by TEXT DEFAULT \'\', last_login_at TEXT, settings TEXT, created_at TEXT, updated_at TEXT)',
			'app_allowlist (id INTEGER PRIMARY KEY, tenant_id TEXT, app_name TEXT, publisher TEXT, platform TEXT, match_type TEXT, notes TEXT, created_by TEXT, created_at TEXT)',
			'audit (id INTEGER PRIMARY KEY, ts TEXT, tenant_id TEXT, actor TEXT, action TEXT, details TEXT, ip TEXT)',
			'identity_history (tenant_id TEXT PRIMARY KEY, generation TEXT, revision TEXT, months TEXT, oldest TEXT, collected_at TEXT, schedule_key TEXT, schedule_due INT, schedule_state TEXT, schedule_cursor TEXT)',
		] as $table ) {
			$this->pdo->exec( 'CREATE TABLE IF NOT EXISTS wp_j365_' . $table );
		}
	}
	public function suppress_errors( $x = true ) { return false; }
	public function esc_like( $s ) { return addcslashes( $s, '_%\\' ); }
	private function value( $v ): string { return null === $v ? 'NULL' : "'" . str_replace( "'", "''", (string) $v ) . "'"; }
	private function pairs( array $row, string $glue ): string {
		return implode( $glue, array_map( fn( $k ) => "`$k` = " . $this->value( $row[ $k ] ), array_keys( $row ) ) );
	}
	public function prepare( string $q, ...$args ) {
		$args = 1 === count( $args ) && is_array( $args[0] ) ? $args[0] : $args;
		$q    = preg_replace( '/(?<!%)%s/', "'%s'", str_replace( "'%s'", '%s', $q ) );
		return vsprintf( $q, array_map( static fn( $a ) => is_int( $a ) || is_float( $a ) ? $a : str_replace( "'", "''", (string) $a ), $args ) );
	}
	public function query( string $sql ) {
		$this->last_error = '';
		if ( $this->before ) {
			( $this->before )( $sql );
		}
		if ( null !== $this->max_packet && strlen( $sql ) > $this->max_packet ) {
			$this->last_error = "Got a packet bigger than 'max_allowed_packet' bytes";
			return false;
		}
		return $this->pdo->exec( $sql );
	}
	public function insert( $t, array $row, $format = null ) {
		$done            = $this->query( "INSERT INTO {$t} (`" . implode( '`,`', array_keys( $row ) ) . '`) VALUES (' . implode( ',', array_map( [ $this, 'value' ], $row ) ) . ')' );
		$this->insert_id = (int) $this->pdo->lastInsertId();
		return $done;
	}
	public function update( $t, array $row, array $where ) { return $this->query( "UPDATE {$t} SET " . $this->pairs( $row, ', ' ) . ' WHERE ' . $this->pairs( $where, ' AND ' ) ); }
	public function delete( $t, array $where ) { return $this->query( "DELETE FROM {$t} WHERE " . $this->pairs( $where, ' AND ' ) ); }
	public function get_row( string $sql, $o = null ) {
		// MySQL's "SHOW COLUMNS FROM table LIKE 'name'": answered from the catalog of SQLite.
		if ( preg_match( "/^SHOW COLUMNS FROM (\\w+) LIKE '(\\w+)'$/D", $sql, $m ) ) {
			$sql = "SELECT name AS Field, type AS Type FROM pragma_table_info('{$m[1]}') WHERE name = '{$m[2]}'";
		}
		return $this->pdo->query( $sql )->fetch( PDO::FETCH_ASSOC ) ?: null;
	}
	public function get_var( string $sql ) {
		// MySQL's "SHOW TABLES LIKE 'name'", with the name as esc_like() wrote it: answered from the catalog of SQLite.
		if ( preg_match( "/^SHOW TABLES LIKE '(.*)'$/D", $sql, $m ) ) {
			$sql = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '" . str_replace( "'", "''", stripcslashes( $m[1] ) ) . "'";
		}
		$r = $this->pdo->query( $sql )->fetch( PDO::FETCH_NUM );
		return $r ? $r[0] : null;
	}
	public function get_results( string $sql, $o = null ) { return $this->pdo->query( $sql )->fetchAll( PDO::FETCH_ASSOC ); }
}
