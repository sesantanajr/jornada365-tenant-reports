<?php
/** What the documentation promises is what the code does: permissions, version and files of the release. */
require __DIR__ . '/lib.php';
use J365TP\Settings;

const REPO = __DIR__ . '/../..';

test( 'the wiki lists every permission the portal can ask for, and no other', function () {
	$page   = file_get_contents( REPO . '/wiki/Permissoes.md' );
	$asked  = array_merge( Settings::OIDC_SCOPES, [ 'User.Read' ], Settings::BASE_PERMISSIONS );
	foreach ( Settings::MODULES as $module ) {
		$asked = array_merge( $asked, $module['permissions'], ...array_values( (array) ( $module['delegated'] ?? [] ) ) );
	}
	preg_match_all( '/`([A-Za-z_]+(?:\.[A-Za-z]+)*)`/', $page, $found );
	same( [], array_values( array_diff( $asked, $found[1] ) ), 'asked by the portal and missing in the wiki' );
	same( [], array_values( array_diff( $found[1], $asked ) ), 'in the wiki and not asked by the portal' );
	foreach ( array_keys( Settings::PERMISSION_UNLOCKS ) as $new ) {
		$version = 'AgentIdentity.Read.All' === $new ? '3.0.2' : '3.0.0';
		$section = explode( "\n## ", explode( '## Novas na versão ' . $version, $page )[1] ?? '' )[0];
		ok( str_contains( $section, "`$new`" ), "$new is documented for $version" );
	}
} );

test( 'the roles that connect a tenant are the ones the wiki names', function () {
	$page = file_get_contents( REPO . '/wiki/Conectar-o-tenant.md' );
	foreach ( Settings::CONNECT_ROLES as $role ) {
		ok( str_contains( $page, "**$role**" ), $role );
	}
	foreach ( Settings::DEFAULT_ROLE_TEMPLATES as $role ) {
		ok( str_contains( $page, $role ), $role );
	}
} );

test( 'every piece of the release has the version of the portal, and its notes', function () {
	$notes = file_get_contents( REPO . '/wordpress/jornada365-tenant-portal/readme.txt' );
	ok( str_contains( $notes, "\n= " . J365TP_VERSION . " =\n" ), 'readme.txt has the notes of ' . J365TP_VERSION );
	same( J365TP_VERSION, json_decode( file_get_contents( REPO . '/diagnostics/package.json' ), true )['version'], 'diagnostics/package.json' );
	ok( str_contains( file_get_contents( REPO . '/diagnostics/CHANGELOG.md' ), "\n## " . J365TP_VERSION . "\n" ), 'diagnostics/CHANGELOG.md' );
	ok( str_contains( file_get_contents( REPO . '/wiki/Home.md' ), 'Novidades da versão ' . J365TP_VERSION ), 'wiki/Home.md' );
} );

test( 'every picture and page the documentation points to exists', function () {
	$pages = array_merge( glob( REPO . '/wiki/*.md' ), [ REPO . '/README.md' ] );
	$names = array_map( static fn( $f ) => basename( $f, '.md' ), glob( REPO . '/wiki/*.md' ) );
	foreach ( $pages as $file ) {
		$text = file_get_contents( $file );
		$wiki = str_contains( $file, '/wiki/' );
		preg_match_all( '~https://raw\.githubusercontent\.com/sesantanajr/jornada365-tenant-reports/main/([^)\s]+)~', $text, $raw );
		preg_match_all( '~\]\(((?:docs|diagnostics|wordpress)/[^)#?\s]+)~', $text, $local );
		foreach ( array_merge( $raw[1], $wiki ? [] : $local[1] ) as $path ) {
			ok( file_exists( REPO . '/' . $path ), basename( $file ) . ' → ' . $path );
		}
		preg_match_all( '~https://github\.com/sesantanajr/jornada365-tenant-reports/wiki/([A-Za-z0-9_-]+)~', $text, $far );
		preg_match_all( '~\]\(([A-Za-z][A-Za-z0-9_-]*)(?:#[^)]*)?\)~', $wiki ? $text : '', $near );
		foreach ( array_merge( $far[1], $near[1] ) as $page ) {
			ok( in_array( $page, $names, true ), basename( $file ) . ' → wiki page ' . $page );
		}
	}
} );
