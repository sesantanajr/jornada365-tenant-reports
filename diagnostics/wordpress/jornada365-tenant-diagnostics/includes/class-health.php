<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Is the server ready for the portal? Each check says what it found and what to do about it. */
final class Health {

	/** Last day of security fixes: https://www.php.net/supported-versions.php */
	private const PHP_SECURITY_END = [ '8.1' => '2025-12-31', '8.2' => '2026-12-31', '8.3' => '2027-12-31', '8.4' => '2028-12-31', '8.5' => '2029-12-31', '8.6' => '2030-12-31' ];

	/** Extensions the portal uses, and what for. */
	private const EXTENSIONS = [ 'sodium' => 'criptografia das sessões', 'openssl' => 'validação do login da Microsoft', 'zlib' => 'compressão dos relatórios', 'mbstring' => 'textos com acentos', 'curl' => 'consultas à Microsoft', 'gd' => 'logotipos' ];

	/**
	 * @param bool $deep Also the checks that make this site call itself.
	 * @return array<int, array{id: string, label: string, status: string, value: string, advice: string}>
	 */
	public static function checks( bool $deep = false ): array {
		$checks = [];
		foreach ( [ 'portal', 'php', 'extensions', 'memory', 'time_limit', 'cron', 'tables', 'https', 'permalinks', 'packet', 'page_cache', 'debug', 'conflicts', 'old_connector', 'events', 'application_passwords' ] as $name ) {
			$checks[] = self::run( $name );
		}
		if ( $deep ) {
			foreach ( [ 'live_page', 'log_exposed' ] as $name ) {
				$checks[] = self::run( $name );
			}
		}
		return array_values( array_filter( $checks ) );
	}

	/** A check that fails to run is one line of the result, not a broken page. */
	private static function run( string $name ): ?array {
		try {
			$r = self::$name();
		} catch ( \Throwable $e ) {
			$r = [ $name, 'info', 'não foi possível conferir', '' ];
		}
		return $r ? [ 'id' => $name, 'label' => $r[0], 'status' => $r[1], 'value' => (string) $r[2], 'advice' => 'good' === $r[1] ? '' : (string) ( $r[3] ?? '' ) ] : null;
	}

	/** How many checks are in each state. */
	public static function count( array $checks ): array {
		return array_count_values( array_column( $checks, 'status' ) ) + [ 'critical' => 0, 'warning' => 0, 'good' => 0, 'info' => 0 ];
	}

	private static function portal(): array {
		$version = Plugin::portal_version();
		if ( '' === $version ) {
			return [ 'Portal Tenant Jornada365', 'critical', 'não está ativo', 'Instale e ative o plugin Tenant Jornada365.' ];
		}
		return version_compare( $version, '2.1.0', '<' )
			? [ 'Portal Tenant Jornada365', 'critical', 'versão ' . $version, 'Atualize para a versão 2.1.0 ou superior: ela traz correções de segurança e informa a duração, a memória e as falhas de cada relatório.' ]
			: [ 'Portal Tenant Jornada365', 'good', 'versão ' . $version ];
	}

	private static function php(): array {
		return self::php_support( PHP_VERSION, time() );
	}

	/** Warns two months before the version stops receiving security fixes. */
	public static function php_support( string $version, int $now ): array {
		$branch = implode( '.', array_slice( explode( '.', $version ), 0, 2 ) );
		$end    = self::PHP_SECURITY_END[ $branch ] ?? '';
		if ( '' === $end || $now < strtotime( $end . ' UTC' ) - 60 * DAY_IN_SECONDS ) {
			return [ 'Versão do PHP', 'good', $version ];
		}
		$date = implode( '/', array_reverse( explode( '-', $end ) ) );
		return [ 'Versão do PHP', 'warning', $version, 'O PHP ' . $branch . ( $now > strtotime( $end . ' 23:59:59 UTC' ) ? ' não recebe correções de segurança desde ' : ' recebe correções de segurança só até ' ) . $date . '. Mude para uma versão mais nova no painel da hospedagem.' ];
	}

	private static function extensions(): array {
		$missing = array_filter( self::EXTENSIONS, static fn( string $name ): bool => ! extension_loaded( $name ), ARRAY_FILTER_USE_KEY );
		return $missing
			? [ 'Extensões do PHP', isset( $missing['sodium'] ) || isset( $missing['openssl'] ) || isset( $missing['zlib'] ) ? 'critical' : 'warning', 'faltam: ' . implode( ', ', array_map( static fn( string $k, string $v ): string => "$k ($v)", array_keys( $missing ), $missing ) ), 'Ative as extensões no painel da hospedagem.' ]
			: [ 'Extensões do PHP', 'good', implode( ', ', array_keys( self::EXTENSIONS ) ) ];
	}

	private static function memory(): array {
		$limit = wp_convert_hr_to_bytes( (string) ini_get( 'memory_limit' ) );
		$peak  = array_reduce( Store::by_report( Store::days_kept() ), static fn( int $max, array $r ): int => max( $max, $r['max_peak_mb'] ), 0 );
		$text  = ( $limit <= 0 ? 'sem limite' : size_format( $limit ) ) . ( $peak ? ' · maior uso medido: ' . $peak . ' MB' : '' );
		if ( $limit <= 0 ) {
			return [ 'Memória do PHP', 'good', $text ];
		}
		$mb = $limit / MB_IN_BYTES;
		if ( $mb < 256 || $peak > 0.85 * $mb ) {
			return [ 'Memória do PHP', $mb < 128 || $peak > 0.95 * $mb ? 'critical' : 'warning', $text, 'Aumente o memory_limit para 512M no painel da hospedagem: relatórios de tenants grandes podem parar no meio.' ];
		}
		return [ 'Memória do PHP', 'good', $text ];
	}

	private static function time_limit(): array {
		$seconds = (int) ini_get( 'max_execution_time' );
		return [ 'Tempo máximo do PHP', 0 === $seconds || $seconds >= 60 ? 'good' : ( $seconds >= 30 ? 'info' : 'warning' ), 0 === $seconds ? 'sem limite' : $seconds . ' s', 'Cada etapa de um relatório usa até 20 segundos. Com 60 segundos ou mais há folga para respostas lentas da Microsoft.' ];
	}

	private static function cron(): ?array {
		if ( '' === Plugin::portal_version() ) {
			return null;
		}
		$next = wp_next_scheduled( 'j365tp_hourly_maintenance' );
		if ( ! $next ) {
			return [ 'Tarefas automáticas (WP-Cron)', 'critical', 'sem agendamento', 'Desative e ative o plugin Tenant Jornada365 para criar o agendamento.' ];
		}
		$late = time() - $next;
		$last = Portal_Data::maintenance()['last_cron'];
		$text = ( $last ? 'última execução: ' . wp_date( 'd/m/Y H:i', (int) strtotime( $last ) ) : 'nenhuma execução registrada' ) . ( $late > 0 ? ' · atraso: ' . human_time_diff( $next ) : '' );
		if ( $late <= 3 * HOUR_IN_SECONDS ) {
			return [ 'Tarefas automáticas (WP-Cron)', $last ? 'good' : 'info', $text, 'A tarefa roda de hora em hora. O portal registra as execuções a partir da versão 2.1.0.' ];
		}
		return [ 'Tarefas automáticas (WP-Cron)', 'warning', $text, 'O WP-Cron não está rodando. Crie no painel da hospedagem uma tarefa a cada 15 minutos que abra ' . site_url( 'wp-cron.php?doing_wp_cron' ) . '.' ];
	}

	private static function tables(): array {
		$missing = Installer::missing_tables();
		if ( class_exists( '\\J365TP\\Installer' ) && method_exists( '\\J365TP\\Installer', 'missing_tables' ) ) {
			$missing = array_merge( $missing, \J365TP\Installer::missing_tables() );
		}
		return [ 'Tabelas no banco de dados', $missing ? 'critical' : 'good', $missing ? 'faltam: ' . implode( ', ', $missing ) : 'todas presentes', 'Desative e ative o plugin correspondente para criar as tabelas.' ];
	}

	private static function https(): array {
		$ok = str_starts_with( home_url(), 'https://' ) && str_starts_with( site_url(), 'https://' );
		return [ 'HTTPS', $ok ? 'good' : 'critical', $ok ? 'ativo' : 'o endereço do site não usa https', 'O login da Microsoft exige HTTPS. Ajuste os endereços em Configurações → Geral.' ];
	}

	private static function permalinks(): array {
		$rules = get_option( 'rewrite_rules' );
		if ( '' === (string) get_option( 'permalink_structure' ) ) {
			return [ 'Links permanentes', 'critical', 'estrutura simples', 'Escolha qualquer outra opção em Configurações → Links permanentes: as páginas de login do portal dependem disso.' ];
		}
		$has = is_array( $rules ) && (bool) preg_grep( '#^\^?j365/#', array_keys( $rules ) );
		return '' === Plugin::portal_version() || $has ? [ 'Links permanentes', 'good', (string) get_option( 'permalink_structure' ) ] : [ 'Links permanentes', 'warning', 'as rotas do portal não estão gravadas', 'Abra Configurações → Links permanentes e clique em Salvar.' ];
	}

	/** A large report is one row of the database: the server must accept a row of that size. */
	private static function packet(): ?array {
		global $wpdb;
		$row   = $wpdb->get_row( "SHOW VARIABLES LIKE 'max_allowed_packet'", ARRAY_N );
		$bytes = (int) ( $row[1] ?? 0 );
		if ( $bytes <= 0 ) {
			return null;
		}
		return [ 'Tamanho máximo de gravação do banco', $bytes >= 32 * MB_IN_BYTES ? 'good' : ( $bytes >= 16 * MB_IN_BYTES ? 'info' : 'warning' ), size_format( $bytes ), 'Relatórios de tenants com dezenas de milhares de contas podem passar desse tamanho. Peça à hospedagem max_allowed_packet de 64 MB.' ];
	}

	private static function page_cache(): array {
		$found = class_exists( '\\J365TP\\Page_Cache' ) ? \J365TP\Page_Cache::detected() : [];
		$found = array_values( array_filter( $found, 'is_string' ) );
		if ( count( $found ) > 1 ) {
			return [ 'Cache de página', 'warning', implode( ', ', $found ), 'Mantenha só um plugin de cache de página. Dois ao mesmo tempo guardam cópias que nenhum deles limpa.' ];
		}
		return [ 'Cache de página', $found ? 'info' : 'good', $found ? $found[0] : 'nenhum plugin detectado', 'O portal já pede para não ser guardado. Confira se as páginas do portal e /wp-json/ estão na lista de exclusões do plugin de cache.' ];
	}

	private static function debug(): array {
		$shown = defined( 'WP_DEBUG' ) && WP_DEBUG && ( ! defined( 'WP_DEBUG_DISPLAY' ) || WP_DEBUG_DISPLAY );
		$local = in_array( wp_get_environment_type(), [ 'local', 'development' ], true );
		return $shown && ! $local
			? [ 'Mensagens de erro para visitantes', 'warning', 'WP_DEBUG_DISPLAY ligado', 'Em produção, defina WP_DEBUG_DISPLAY como false no wp-config.php: as mensagens mostram caminhos do servidor.' ]
			: [ 'Mensagens de erro para visitantes', 'good', 'ocultas' ];
	}

	private static function conflicts(): array {
		$active = (array) get_option( 'active_plugins', [] );
		$known  = [
			'wp-content-copy-protector' => 'WP Content Copy Protection (bloqueia seleção e cópia de texto nas telas do portal)',
			'wp-super-cache'            => 'WP Super Cache (use só o cache do servidor)',
		];
		$found  = array_filter( $known, static fn( string $slug ): bool => (bool) array_filter( $active, static fn( $p ): bool => str_starts_with( (string) $p, $slug . '/' ) ), ARRAY_FILTER_USE_KEY );
		return [ 'Plugins que atrapalham o portal', $found ? 'warning' : 'good', $found ? implode( '; ', $found ) : 'nenhum conhecido', 'Desative o plugin e confira o portal. Veja a página de plugins recomendados na documentação.' ];
	}

	/** Roles left by the first connector plugins, removed from the site without cleaning up. */
	private static function old_connector(): ?array {
		$left = array_values( array_filter( [ 'j365_connector_reader', 'j365_connector_editor' ], static fn( string $r ): bool => (bool) get_role( $r ) ) );
		if ( ! $left ) {
			return null;
		}
		$users = count( get_users( [ 'role__in' => $left, 'fields' => 'ID', 'number' => 50 ] ) );
		return [ 'Restos do conector antigo', 'warning', 'funções: ' . implode( ', ', $left ) . ' · contas: ' . $users, 'Em Usuários, exclua as contas com essas funções ou revogue as senhas de aplicativo delas.' ];
	}

	private static function events(): ?array {
		if ( '' === Plugin::portal_version() ) {
			return null;
		}
		$saved = get_option( 'j365td_settings', [] );
		if ( is_array( $saved ) && ! ( $saved['collect'] ?? true ) ) {
			return [ 'Coleta deste plugin', 'info', 'desligada', 'Ligue a coleta na aba Configurações.' ];
		}
		return Plugin::portal_reports_events()
			? [ 'Coleta deste plugin', 'good', 'relatórios, Microsoft, PHP e navegador' ]
			: [ 'Coleta deste plugin', 'warning', 'Microsoft e PHP', 'Esta versão do portal não informa a duração dos relatórios nem os erros de tela. Atualize o portal para a versão 2.1.0.' ];
	}

	private static function application_passwords(): array {
		$ok = wp_is_application_passwords_available();
		return [ 'Senhas de aplicativo', $ok ? 'good' : 'warning', $ok ? 'disponíveis' : 'desativadas', 'O acesso do MCP usa senhas de aplicativo. Confira se um plugin de segurança as desativou.' ];
	}

	/** The page that ends the sign-in must never come from a cache. */
	private static function live_page(): ?array {
		if ( ! class_exists( '\\J365TP\\Page_Cache' ) ) {
			return null;
		}
		$r = \J365TP\Page_Cache::self_test();
		return [ 'Página de retorno do login', null === $r['ok'] ? 'info' : ( $r['ok'] ? 'good' : 'critical' ), $r['ok'] ? 'gerada na hora' : ( null === $r['ok'] ? 'o servidor não consegue chamar a si mesmo' : 'veio do cache ou não respondeu' ), 'Em Tenant Jornada365 → Diagnóstico, clique em "Limpar cache de página".' ];
	}

	/** An error log anyone can download. */
	private static function log_exposed(): array {
		$file = WP_CONTENT_DIR . '/debug.log';
		if ( ! is_file( $file ) ) {
			return [ 'Registro de erros público', 'good', 'não existe debug.log em wp-content' ];
		}
		$r    = wp_remote_head( content_url( 'debug.log' ), [ 'timeout' => 8, 'redirection' => 0, 'sslverify' => (bool) apply_filters( 'https_local_ssl_verify', false ) ] );
		$code = is_wp_error( $r ) ? 0 : (int) wp_remote_retrieve_response_code( $r );
		return 200 === $code
			? [ 'Registro de erros público', 'critical', 'qualquer pessoa pode baixar wp-content/debug.log', 'Apague o arquivo e, no wp-config.php, aponte WP_DEBUG_LOG para um caminho fora da pasta pública.' ]
			: [ 'Registro de erros público', 'good', 'debug.log existe e não é público' ];
	}
}
