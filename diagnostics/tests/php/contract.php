<?php
/**
 * What the diagnostics reads from the portal, compared with the portal of this repository. The other
 * tests use a stand-in for the portal: this comparison is what keeps the stand-in honest. Nothing of
 * the portal is loaded, its files are read as text, so a difference shows up here before it reaches a site.
 *
 * Each problem says what to change. When the portal changed on purpose, the change goes in the plugin
 * (a name in Hints, a word in Scrubber) or, when this file reads the portal the wrong way, here.
 *
 * It is part of the tests (test-portal-contract.php) and also runs by itself, without WordPress:
 *
 *   php tests/php/contract.php [folder of the portal]
 *
 * @return string[] What does not match, in words. Empty when everything matches.
 */
function portal_contract( string $portal ): array {
	$problems = [];
	$files    = [];
	if ( is_dir( $portal . '/includes' ) ) {
		foreach ( new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $portal . '/includes', FilesystemIterator::SKIP_DOTS ) ) as $file ) {
			if ( 'php' === $file->getExtension() ) {
				$files[ str_replace( '\\', '/', substr( $file->getPathname(), strlen( $portal ) + 1 ) ) ] = (string) file_get_contents( $file->getPathname() );
			}
		}
	}
	$files['jornada365-tenant-portal.php'] = is_file( $portal . '/jornada365-tenant-portal.php' ) ? (string) file_get_contents( $portal . '/jornada365-tenant-portal.php' ) : '';
	if ( count( $files ) < 20 || '' === $files['jornada365-tenant-portal.php'] ) {
		return [ 'The portal was not found in ' . $portal . ': this test compares the diagnostics with wordpress/jornada365-tenant-portal of the same repository.' ];
	}
	ksort( $files );
	$all   = implode( "\n", $files );
	$const = static fn( string $class, string $name ) => ( new ReflectionClass( $class ) )->getConstant( $name );

	// 1. What the plugin calls or reads by its name. A name that changes in the portal ends a page of the plugin.
	$needs = [
		'jornada365-tenant-portal.php'           => [ "define( 'J365TP_VERSION'," => 'Plugin::portal_version()', "define( 'J365TP_ASSET_VERSION', J365TP_VERSION )" => 'the version the MCP reads in the address of the scripts (outside.js)' ],
		'includes/class-telemetry.php'           => [ 'final class Telemetry' => 'Plugin::portal_reports_events()', "do_action( 'j365tp_event', \$event, \$data" => 'Collector::portal_event()', "'class' => get_class( \$e ), 'where' =>" => 'the place of an error, in Collector::portal_event()' ],
		'includes/class-graph-exception.php'     => [ "'kind' => \$kind, 'status' => \$status, 'code' => \$code" => 'the code of a report that failed, in Collector::portal_event()' ],
		'includes/class-settings.php'            => [ 'public static function get(' => 'Portal_Data::summary()', 'public static function per_tenant(' => 'Portal_Data::summary()', 'public static function active_reports(' => 'Portal_Data::summary()' ],
		'includes/class-installer.php'           => [ 'public static function missing_tables(' => 'Health::tables()', "'hourly', 'j365tp_hourly_maintenance' )" => 'Health::cron()' ],
		'includes/class-page-cache.php'          => [ 'public static function detected(): array' => 'Health::page_cache()', 'public static function self_test(): array' => 'Health::live_page()', "return [ 'ok' => " => 'Health::live_page()' ],
		'includes/class-maintenance.php'         => [ "LAST_RUN = 'j365tp_maintenance'" => 'Portal_Data::maintenance()', "'cron' => time()" => 'Portal_Data::maintenance()', "'purge' => time()" => 'Portal_Data::maintenance()' ],
		'includes/class-jobs.php'                => [ 'public const STEP_BUDGET = 20;' => 'the 20 seconds of a step, in the advice of Health::time_limit()', '$e->report_issue()' => 'the code of a report that failed, in Collector::portal_event()', 'Telemetry::trace( $e )' => 'the place of an error, in Collector::portal_event()' ],
		'includes/class-router.php'              => [ "J365TP_URL . 'assets/css/portal.css'" => 'how the MCP knows a page written by the portal (outside.js)', 'j365/(auth|consent)/' => 'the address of the sign-in return page the MCP asks for (outside.js)' ],
		'includes/class-admin-ui.php'            => [ "self::CAP, 'j365tp'," => 'the menu of the portal, where Admin_Page::menu() puts the page' ],
		'includes/class-graph-client.php'        => [],
		'includes/class-exchange-client.php'     => [],
		'includes/reports/class-report-base.php' => [], // these three are skipped by their names when Collector::source() looks for who asked
	];
	foreach ( [ 'session_ttl_hours', 'session_idle_minutes', 'audit_days', 'trust_cloudflare', 'allow_consenter', 'allowed_tenants', 'company_tenant_id', 'allowed_roles', 'portal_page_id' ] as $setting ) {
		$needs['includes/class-settings.php'][ "'" . $setting . "'" ] = 'Portal_Data::summary()';
	}
	foreach ( $needs as $file => $texts ) {
		if ( ! isset( $files[ $file ] ) ) {
			$problems[] = "The portal has no {$file} any more, and the diagnostics counts on it.";
			continue;
		}
		$written = (string) preg_replace( '/\s+/', ' ', $files[ $file ] ); // however the portal lines its code up
		foreach ( $texts as $text => $reader ) {
			if ( ! str_contains( $written, $text ) ) {
				$problems[] = "{$file} of the portal no longer has \"{$text}\": it is read by {$reader}.";
			}
		}
	}
	// The columns Portal_Data reads.
	foreach ( [ 'tenants' => [ 'status' ], 'jobs' => [ 'status', 'state', 'updated_at' ], 'audit' => [ 'id', 'ts', 'tenant_id', 'action', 'details' ] ] as $table => $columns ) {
		$create = preg_match( '/CREATE TABLE \{\$' . $table . '\} \((.*?)\) \{\$charset\}/s', $files['includes/class-installer.php'] ?? '', $m ) ? $m[1] : '';
		foreach ( $columns as $column ) {
			if ( ! preg_match( '/^\s*' . $column . ' [A-Z]/m', $create ) ) {
				$problems[] = "The table j365_{$table} of the portal has no column \"{$column}\" (includes/class-installer.php): Portal_Data reads it.";
			}
		}
	}

	// 2. Every report and every action has a name for people.
	preg_match_all( '/function (?:action_)?registry\(\): array \{\s*return \[(.*?)\];/s', $files['includes/class-jobs.php'] ?? '', $lists );
	preg_match_all( "/'([a-z0-9_]+)'\s*=>/", implode( "\n", $lists[1] ), $types );
	if ( count( $types[1] ) < 10 ) {
		$problems[] = 'The list of reports of the portal was not found (Jobs::registry() in includes/class-jobs.php).';
	}
	foreach ( $types[1] as $type ) {
		if ( J365TD\Hints::report( $type ) === $type ) {
			$problems[] = "The portal has the report \"{$type}\": give it its name in Hints::report().";
		}
	}

	// 3. A report nobody works on is given up by the portal and called abandoned by the plugin after the same time.
	$ttl = preg_match( '/const TTL\s*=\s*(\d+) \* MINUTE_IN_SECONDS;/', $files['includes/class-jobs.php'] ?? '', $m ) ? 60 * (int) $m[1] : 0;
	if ( $ttl !== $const( J365TD\Store::class, 'ABANDONED' ) ) {
		$problems[] = "The portal gives up on a report after {$ttl} seconds (Jobs::TTL) and the plugin calls it abandoned after " . $const( J365TD\Store::class, 'ABANDONED' ) . ' (Store::ABANDONED).';
	}

	// 4. The events, and in each one the fields the collector reads.
	$events = [
		'job_start' => [ 'report', 'run' ], 'job_step' => [ 'report', 'run', 'ms', 'peak_mb', 'pages' ], 'job_done' => [ 'report', 'run', 'rows' ], 'job_error' => [ 'run' ],
		'job_crash' => [ 'report', 'run', 'reason', 'limit' ], 'maintenance_error' => [ 'step' ], 'client_error' => [ 'class', 'where', 'view' ],
		'request_error' => [], // its fields are those of Telemetry::trace(), checked above
	];
	foreach ( $events as $event => $fields ) {
		if ( ! preg_match( "/::emit\( '{$event}',(.*?)\);/s", $all, $m ) ) {
			$problems[] = "The portal no longer announces \"{$event}\" (Telemetry::emit): Collector::portal_event() listens to it.";
			continue;
		}
		foreach ( $fields as $field ) {
			if ( ! str_contains( $m[1], "'{$field}'" ) ) {
				$problems[] = "The portal announces \"{$event}\" without \"{$field}\": Collector::portal_event() reads it.";
			}
		}
	}

	// 5. The codes with which the portal itself ends a report or an action: each one explained, and each
	// explanation still of a code the portal gives. They are the words in lower case written where the portal
	// makes a Graph_Exception: the codes of Microsoft come in variables or have capital letters.
	$explained = array_keys( $const( J365TD\Hints::class, 'PORTAL' ) );
	$unneeded  = [ 'j365_token', 'job_capacity', 'download_failed' ]; // the page renews the access and repeats; refused before a report starts; explained by the number in front of it
	preg_match_all( '/new Graph_Exception\(.*?\);/s', $all, $made );
	preg_match_all( "/(?<![\[\w])'([a-z][a-z0-9_]+)'(?!\s*(?:\]|[=!]==?))/", implode( "\n", $made[0] ), $own );
	$own = array_unique( $own[1] );
	if ( count( $made[0] ) < 20 ) {
		$problems[] = 'Only ' . count( $made[0] ) . ' places where the portal makes a Graph_Exception were found: this file no longer reads them the way the portal writes them.';
	}
	foreach ( array_diff( $own, $explained, $unneeded ) as $code ) {
		$problems[] = "The portal ends a report with the code \"{$code}\": explain it in Hints::PORTAL, or list it in this file among the ones that need no explanation.";
	}
	foreach ( array_diff( $explained, $own ) as $code ) {
		$problems[] = "Hints::PORTAL explains \"{$code}\", a code with which the portal no longer ends a report.";
	}

	// 6. Addresses: the name of each resource the portal asks Microsoft for is a word the Scrubber keeps.
	$kept  = static fn( string $word ): bool => 'graph /{…}' !== J365TD\Scrubber::address( 'https://graph.microsoft.com/' . rawurlencode( $word ) );
	$begun = static fn( string $word ): bool => (bool) array_filter( $const( J365TD\Scrubber::class, 'WORDS' ), static fn( string $known ): bool => str_starts_with( $known, $word ) );
	$check = static function ( string $path, string $file, bool $whole ) use ( $kept, $begun, &$problems ): void {
		$parts = array_values( array_filter( explode( '/', $path ), 'strlen' ) );
		foreach ( $parts as $i => $part ) {
			$word = (string) strstr( $part . '(', '(', true );
			$last = $i === count( $parts ) - 1 && ! $whole && $word === $part; // the address may go on in the code that follows
			if ( ! $kept( $word ) && ! ( $last && $begun( $word ) ) ) {
				$problems[] = "{$file} of the portal asks for {$path}: \"{$word}\" is not in Scrubber::WORDS, so this address would be kept as {…}. Add it only if it is the name of a resource, never something a tenant chooses.";
			}
		}
	};
	$seen = 0;
	foreach ( $files as $file => $text ) {
		preg_match_all( '~[\'"](/(?:v1\.0|beta)/[^\'"?]*)([\'"?])~', $text, $paths, PREG_SET_ORDER );
		foreach ( $paths as [ , $path, $end ] ) {
			if ( ! str_contains( $path, '$metadata' ) ) { // the name of a schema in an answer, not an address
				$check( $path, $file, '?' === $end );
				++$seen;
			}
		}
		// A constant with the beginning of an address, completed where it is used: self::ROOT . 'ScoreHistory'.
		preg_match_all( '~const (\w+)\s*=\s*\'(/(?:v1\.0|beta)/[^\'?]*)\';~', $text, $starts, PREG_SET_ORDER );
		foreach ( $starts as [ , $name, $start ] ) {
			preg_match_all( '/self::' . $name . ' \. (\'\w+\'|\([^()]*\))/', $text, $uses );
			preg_match_all( "/'(\w+)'/", implode( ' ', $uses[1] ), $ends );
			foreach ( array_unique( $ends[1] ) as $rest ) {
				$check( $start . $rest, $file, true );
			}
		}
	}
	if ( $seen < 50 ) {
		$problems[] = "Only {$seen} addresses of Microsoft Graph were found in the portal: this file no longer reads them the way the portal writes them.";
	}

	// 7. Audit: an event written without tenant and without person is one anybody can cause, and every marked event still exists.
	$unverified  = $const( J365TD\Portal_Data::class, 'UNVERIFIED' );
	$by_the_site = []; // events without tenant and person that only the site itself writes (a scheduled task, the panel): none today
	preg_match_all( "/Audit::log\( '([a-z_]+)', '', '',/", $all, $anonymous );
	// Audit::log() itself replaces such an event by another one when there were too many of them in the hour.
	preg_match_all( "/\\\$action\s*=\s*'([a-z_]+)';/", $files['includes/class-audit.php'] ?? '', $replaced );
	foreach ( array_diff( array_unique( array_merge( $anonymous[1], $replaced[1] ) ), $unverified, $by_the_site ) as $action ) {
		$problems[] = "The portal writes the audit event \"{$action}\" without tenant and without person: if a visitor can cause it, add it to Portal_Data::UNVERIFIED; if only the site itself writes it, list it in this file.";
	}
	foreach ( $unverified as $action ) {
		if ( ! str_contains( $all, "Audit::log( '{$action}'" ) && ! in_array( $action, $replaced[1], true ) ) {
			$problems[] = "Portal_Data::UNVERIFIED marks \"{$action}\", an audit event the portal no longer writes.";
		}
	}
	return $problems;
}

// Asked for by itself: the few things of WordPress the classes need, and the answer in words.
if ( 'cli' === PHP_SAPI && __FILE__ === ( get_included_files()[0] ?? '' ) ) {
	define( 'ABSPATH', __DIR__ . '/' );
	define( 'MINUTE_IN_SECONDS', 60 );
	function wp_parse_url( $url, $component = -1 ) {
		return parse_url( $url, $component );
	}
	foreach ( [ 'hints', 'scrubber', 'store', 'portal-data' ] as $class ) {
		require dirname( __DIR__, 2 ) . '/wordpress/jornada365-tenant-diagnostics/includes/class-' . $class . '.php';
	}
	$problems = portal_contract( rtrim( str_replace( '\\', '/', $argv[1] ?? dirname( __DIR__, 3 ) . '/wordpress/jornada365-tenant-portal' ), '/' ) );
	echo $problems ? count( $problems ) . " difference(s) between the plugin and the portal:\n  - " . implode( "\n  - ", $problems ) . "\n" : "The plugin and the portal agree.\n";
	exit( $problems ? 1 : 0 );
}
