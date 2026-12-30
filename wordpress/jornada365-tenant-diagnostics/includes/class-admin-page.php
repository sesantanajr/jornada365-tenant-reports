<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Tenant Jornada365 → Falhas e evidências, in the WordPress panel (under Tools when the portal is not active). */
final class Admin_Page {

	private const CAP      = 'manage_options';
	private const SLUG     = 'j365td';
	private const TABS     = [ 'resumo' => 'Visão geral', 'falhas' => 'Falhas', 'microsoft' => 'Consultas à Microsoft', 'mcp' => 'MCP e evidências', 'config' => 'Configurações' ];
	private const KINDS    = [ 'job' => 'Relatório', 'graph' => 'Microsoft', 'php' => 'PHP', 'js' => 'Tela', 'cron' => 'Tarefa automática' ];
	private const OUTCOMES = [ 'done' => [ 'Concluído', 'good' ], 'error' => [ 'Erro', 'critical' ], 'crash' => [ 'Interrompido', 'critical' ], 'abandoned' => [ 'Abandonado', 'warning' ], 'running' => [ 'Em andamento', 'info' ] ];
	private const STATES   = [ 'critical' => 'Corrigir', 'warning' => 'Atenção', 'info' => 'Informação', 'good' => 'Certo' ];

	/** Access created in this request. The password exists only here, and on the screen. */
	private static mixed $made = null;
	private static string $done = '';

	public static function register(): void {
		add_action( 'admin_menu', [ self::class, 'menu' ], 20 );
		add_action( 'admin_post_j365td_evidence', [ self::class, 'download' ] );
		add_filter( 'plugin_action_links_' . plugin_basename( J365TD_FILE ), static fn( array $links ): array => array_merge( [ '<a href="' . esc_url( self::url() ) . '">Abrir</a>' ], $links ) );
	}

	public static function url( string $tab = '' ): string {
		return admin_url( ( '' === Plugin::portal_version() ? 'tools.php' : 'admin.php' ) . '?page=' . self::SLUG . ( '' === $tab ? '' : '&tab=' . $tab ) );
	}

	public static function menu(): void {
		$hook = add_submenu_page( '' === Plugin::portal_version() ? 'tools.php' : 'j365tp', 'Falhas e evidências do portal', 'Falhas e evidências', self::CAP, self::SLUG, [ self::class, 'render' ] );
		add_action( 'load-' . $hook, [ self::class, 'handle' ] );
	}

	/** Runs before the page is drawn: styles, and the forms of the page itself. */
	public static function handle(): void {
		add_action(
			'admin_enqueue_scripts',
			static function (): void {
				wp_enqueue_style( 'j365td', J365TD_URL . 'assets/admin.css', [], J365TD_VERSION );
				wp_enqueue_script( 'j365td', J365TD_URL . 'assets/admin.js', [], J365TD_VERSION, [ 'in_footer' => true ] );
			}
		);
		if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? '' ) ) {
			return;
		}
		check_admin_referer( 'j365td' );
		if ( ! current_user_can( self::CAP ) ) {
			wp_die( 'Não autorizado.' );
		}
		switch ( sanitize_key( $_POST['do'] ?? '' ) ) {
			case 'access':
				nocache_headers();
				self::$made = Access::create();
				break;
			case 'revoke':
				Access::revoke();
				self::$done = 'Acesso removido. O servidor MCP não consegue mais ler este site.';
				break;
			case 'settings':
				update_option( 'j365td_settings', [ 'collect' => ! empty( $_POST['collect'] ), 'days' => max( 1, min( 90, absint( $_POST['days'] ?? 14 ) ) ) ] );
				Store::purge();
				self::$done = 'Configurações salvas.';
				break;
			case 'erase':
				Store::delete_before( 0 );
				self::$done = 'Registros apagados.';
				break;
		}
	}

	/** The evidence file, ready to attach to a request for help. */
	public static function download(): void {
		check_admin_referer( 'j365td' );
		if ( ! current_user_can( self::CAP ) ) {
			wp_die( 'Não autorizado.' );
		}
		$json = wp_json_encode( Evidence::build( self::days(), true ), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE );
		nocache_headers();
		header( 'Content-Type: application/json; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename="evidencias-tenant-jornada365-' . wp_date( 'Y-m-d-Hi' ) . '.json"' );
		header( 'X-Content-Type-Options: nosniff' );
		echo $json; // phpcs:ignore WordPress.Security.EscapeOutput -- a JSON file, not a page
		exit;
	}

	private static function days(): int {
		return Evidence::days( absint( $_REQUEST['days'] ?? 7 ) ?: 7 ); // phpcs:ignore WordPress.Security.NonceVerification -- only chooses the period
	}

	/* ------------------------------------------------------------------------------ the page */

	public static function render(): void {
		if ( ! current_user_can( self::CAP ) ) {
			return;
		}
		$tab     = sanitize_key( $_GET['tab'] ?? '' ); // phpcs:ignore WordPress.Security.NonceVerification -- only chooses the tab
		$tab     = isset( self::TABS[ $tab ] ) ? $tab : 'resumo';
		$days    = self::days();
		$version = Plugin::portal_version();
		?>
		<div class="wrap j365td">
			<header class="j365td-top">
				<svg viewBox="0 0 48 32" width="48" height="32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 28h22a9 9 0 0 0 1.4-17.9A13 13 0 0 0 12.6 12 8 8 0 0 0 14 28Z"/><path d="m17 20 4.5 4.5 9-9"/></svg>
				<div>
					<h1>Falhas e evidências do portal</h1>
					<p><?php echo esc_html( '' === $version ? 'O plugin Tenant Jornada365 não está ativo.' : 'Tenant Jornada365 ' . $version . ' · registros dos últimos ' . Store::days_kept() . ' dias' ); ?></p>
				</div>
				<?php if ( in_array( $tab, [ 'resumo', 'falhas', 'microsoft' ], true ) ) : ?>
				<nav class="j365td-days" aria-label="Período">
					<?php foreach ( array_unique( [ 1, 7, Store::days_kept() ] ) as $d ) : ?>
						<?php if ( $d <= Store::days_kept() ) : ?>
						<a href="<?php echo esc_url( self::url( $tab ) . '&days=' . $d ); ?>"<?php echo $d === $days ? ' aria-current="true"' : ''; ?>><?php echo esc_html( 1 === $d ? '24 horas' : $d . ' dias' ); ?></a>
						<?php endif; ?>
					<?php endforeach; ?>
				</nav>
				<?php endif; ?>
			</header>
			<nav class="nav-tab-wrapper" aria-label="Seções">
				<?php foreach ( self::TABS as $key => $label ) : ?>
					<a class="nav-tab<?php echo $key === $tab ? ' nav-tab-active' : ''; ?>" href="<?php echo esc_url( self::url( $key ) . '&days=' . $days ); ?>"<?php echo $key === $tab ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $label ); ?></a>
				<?php endforeach; ?>
			</nav>
			<?php
			if ( '' !== self::$done ) {
				wp_admin_notice( esc_html( self::$done ), [ 'type' => 'success', 'dismissible' => true ] );
			}
			match ( $tab ) {
				'falhas'    => self::failures( $days ),
				'microsoft' => self::microsoft( $days ),
				'mcp'       => self::mcp(),
				'config'    => self::settings(),
				default     => self::overview( $days ),
			};
			?>
		</div>
		<?php
	}

	private static function overview( int $days ): void {
		$checks   = Health::checks();
		$count    = Health::count( $checks );
		$reports  = Store::by_report( $days );
		$failures = Evidence::failures( $days );
		$calls    = Evidence::microsoft( $days, 2000 );
		$sum      = static fn( array $rows, string $key ): int => (int) array_sum( array_column( $rows, $key ) );
		$runs     = $sum( $reports, 'runs' );
		$done     = $sum( $reports, 'done' );
		$broken   = $sum( $reports, 'error' ) + $sum( $reports, 'crash' );
		$asked    = $sum( $calls, 'calls' );
		$slowed   = $sum( $calls, 'throttled' );

		echo '<div class="j365td-tiles">';
		self::tile( 'Relatórios gerados', self::n( $runs ), $runs ? self::n( $done ) . ' concluídos (' . self::n( round( 100 * $done / $runs ) ) . '%)' : 'Nenhum no período', 'info' );
		self::tile( 'Relatórios com falha', self::n( $broken ), $broken ? 'Veja a causa na aba Falhas' : 'Nenhuma falha no período', $broken ? 'critical' : 'good' );
		self::tile( 'Consultas à Microsoft', self::n( $asked ), $slowed ? self::n( $slowed ) . ' limitadas pela Microsoft (429)' : 'Nenhuma limitada pela Microsoft', $slowed ? 'warning' : 'info' );
		self::tile( 'Saúde do servidor', $count['critical'] + $count['warning'] ? self::n( $count['critical'] + $count['warning'] ) : 'Tudo certo', $count['critical'] + $count['warning'] ? 'pontos para ajustar' : self::n( $count['good'] ) . ' itens conferidos', $count['critical'] ? 'critical' : ( $count['warning'] ? 'warning' : 'good' ) );
		echo '</div>';

		$todo = array_filter( $checks, static fn( array $c ): bool => in_array( $c['status'], [ 'critical', 'warning' ], true ) );
		usort( $todo, static fn( array $a, array $b ): int => ( 'critical' === $b['status'] ) <=> ( 'critical' === $a['status'] ) );
		echo '<h2>O que fazer agora</h2>';
		if ( ! $todo && ! $failures ) {
			echo '<p class="j365td-empty">Nada a corrigir no período.</p>';
		} else {
			echo '<ul class="j365td-todo">';
			foreach ( $todo as $c ) {
				self::todo( $c['status'], $c['label'] . ': ' . $c['value'], $c['advice'] );
			}
			foreach ( array_slice( self::causes( $failures ), 0, 6 ) as $c ) {
				self::todo( $c['state'], $c['meaning'], $c['advice'], self::n( $c['hits'] ) . ( 1 === $c['hits'] ? ' vez' : ' vezes' ) . ' · ' . $c['where'] . ( $c['others'] ? ' · e mais ' . self::n( $c['others'] ) : '' ) );
			}
			echo '</ul>';
		}

		echo '<h2>Relatórios</h2>';
		self::table(
			[ 'Relatório', 'Gerações', 'Concluídas', 'Falhas', 'Abandonadas', 'Tempo típico', '5% mais lentas', 'Maior memória', 'Maior resultado' ],
			array_map(
				static fn( array $r ): array => [
					[ 'main' => Hints::report( $r['report'] ), 'sub' => $r['last_failure'] ? 'Última falha: ' . self::when( $r['last_failure']['at'] ) . ' · ' . self::code( $r['last_failure']['code'] ) : '' ],
					self::n( $r['runs'] ),
					self::n( $r['done'] ),
					$r['error'] + $r['crash'] ? [ 'main' => self::n( $r['error'] + $r['crash'] ), 'state' => 'critical' ] : '0',
					self::n( $r['abandoned'] ),
					self::seconds( $r['median_s'] ),
					self::seconds( $r['p95_s'] ),
					$r['max_peak_mb'] ? self::n( $r['max_peak_mb'] ) . ' MB' : '—',
					self::n( $r['max_rows'] ) . ( 1 === $r['max_rows'] ? ' linha' : ' linhas' ),
				],
				$reports
			),
			Plugin::portal_reports_events() || '' === $version = Plugin::portal_version() ? 'Nenhum relatório gerado no período.' : 'O portal ' . $version . ' não informa as gerações. Atualize para a versão 2.1.0 para ver duração, memória e resultado de cada relatório.'
		);

		echo '<h2>Servidor</h2>';
		self::table(
			[ 'Item', 'Situação', 'O que foi encontrado' ],
			array_map( static fn( array $c ): array => [ $c['label'], [ 'main' => self::STATES[ $c['status'] ] ?? '', 'state' => $c['status'] ], [ 'main' => $c['value'], 'sub' => $c['advice'] ] ], $checks ),
			''
		);
	}

	/** Failures with the same explanation become one, the ones that stopped a report first. */
	private static function causes( array $failures ): array {
		$rank = [ 'critical' => 0, 'warning' => 1, 'info' => 2 ];
		$out  = [];
		foreach ( $failures as $f ) {
			$state = match ( true ) {
				'job' === $f['kind'], str_starts_with( $f['code'], 'Fatal' )                              => 'critical',
				'graph' === $f['kind'] && preg_match( '/^(401|408|429|5\d\d|cURL|rede)/', $f['code'] ) === 1 => 'info', // the portal tries again by itself
				default                                                                                   => 'warning',
			};
			$where = self::name( $f ) . ' · ' . self::code( $f['code'] );
			$seen  = $out[ $f['meaning'] ] ?? null;
			if ( '' === $f['advice'] || ( 'php' === $f['kind'] && 'critical' !== $state ) ) {
				continue;
			}
			$first = ! $seen || $rank[ $state ] < $rank[ $seen['state'] ];
			$out[ $f['meaning'] ] = [
				'state'   => $first ? $state : $seen['state'],
				'meaning' => $f['meaning'],
				'advice'  => $f['advice'],
				'where'   => $first ? $where : $seen['where'],
				'hits'    => $f['hits'] + ( $seen['hits'] ?? 0 ),
				'others'  => $seen ? $seen['others'] + 1 : 0,
			];
		}
		usort( $out, static fn( array $a, array $b ): int => [ $rank[ $a['state'] ], $b['hits'] ] <=> [ $rank[ $b['state'] ], $a['hits'] ] );
		return $out;
	}

	private static function failures( int $days ): void {
		echo '<h2>Falhas agrupadas</h2><p>A mesma falha aparece uma vez, com a quantidade e o que fazer.</p>';
		self::table(
			[ 'Falha', 'Onde', 'Vezes', 'Última vez' ],
			array_map(
				static fn( array $f ): array => [
					[ 'main' => '' !== $f['meaning'] ? $f['meaning'] : $f['code'], 'sub' => $f['advice'] ],
					[ 'main' => self::KINDS[ $f['kind'] ] ?? $f['kind'], 'sub' => implode( ' · ', array_filter( [ self::name( $f ), self::code( $f['code'] ), ...self::detail( $f['detail'] ) ] ) ), 'code' => true ],
					self::n( $f['hits'] ),
					self::when( $f['last_at'] ),
				],
				Evidence::failures( $days )
			),
			'Nenhuma falha registrada no período.'
		);

		echo '<h2>Últimas gerações sem sucesso</h2>';
		$bad = array_filter( Store::runs( $days, 500 ), static fn( array $r ): bool => in_array( $r['outcome'], [ 'error', 'crash', 'abandoned' ], true ) );
		self::table(
			[ 'Relatório', 'Resultado', 'Início', 'Duração', 'Etapas', 'Consultas', 'Memória' ],
			array_map(
				static fn( array $r ): array => [
					[ 'main' => Hints::report( $r['report'] ), 'sub' => 'código ' . $r['run'] ],
					[ 'main' => self::OUTCOMES[ $r['outcome'] ][0], 'state' => self::OUTCOMES[ $r['outcome'] ][1], 'sub' => 'abandoned' === $r['outcome'] ? 'A página foi fechada antes do fim' : self::code( $r['code'] ) ],
					self::when( $r['started_at'] ),
					self::seconds( $r['seconds'] ),
					self::n( $r['steps'] ),
					self::n( $r['calls'] ),
					$r['peak_mb'] ? self::n( $r['peak_mb'] ) . ' MB' : '—',
				],
				array_slice( $bad, 0, 30 )
			),
			'Todas as gerações do período terminaram bem.'
		);

		$log = Log_Reader::summary( $days );
		if ( $log ) {
			echo '<h2>Registro de erros do PHP</h2><p>Lido do final do arquivo de log do servidor, inclusive de antes da instalação deste plugin.</p>';
			self::table( [ 'Erro', 'Onde', 'Vezes', 'Última vez' ], array_map( static fn( array $e ): array => [ [ 'main' => $e['code'], 'sub' => $e['message'] ], [ 'main' => '', 'sub' => $e['name'], 'code' => true ], self::n( $e['hits'] ), self::when( $e['last_at'] ) ], $log ), '' );
		}
	}

	private static function microsoft( int $days ): void {
		echo '<h2>Consultas à Microsoft</h2><p>Endereços consultados pelo portal, sem IDs nem parâmetros. Primeiro os que falharam, depois os que mais ocuparam o servidor.</p>';
		self::table(
			[ 'Endereço', 'Consultas', 'Tempo médio', 'Mais lenta', 'Limitadas (429)', 'Recusadas', 'Respostas' ],
			array_map(
				static fn( array $c ): array => [
					[ 'main' => '', 'sub' => $c['call'], 'code' => true ],
					self::n( $c['calls'] ),
					self::n( $c['avg_ms'] ) . ' ms',
					self::n( $c['max_ms'] ) . ' ms',
					$c['throttled'] ? [ 'main' => self::n( $c['throttled'] ), 'state' => 'warning' ] : '0',
					$c['failed'] ? [ 'main' => self::n( $c['failed'] ), 'state' => 'critical' ] : '0',
					implode( ', ', array_map( static fn( $code, int $hits ): string => $code . ' × ' . self::n( $hits ), array_keys( $c['answers'] ), $c['answers'] ) ),
				],
				Evidence::microsoft( $days, 100 )
			),
			'Nenhuma consulta registrada no período.'
		);
	}

	private static function mcp(): void {
		$now = Access::current();
		?>
		<div class="j365td-two">
			<section class="j365td-card">
				<h2>Pacote de evidências</h2>
				<p>Um arquivo com versões, saúde do servidor, falhas, consultas e eventos dos últimos dias. Anexe ao pedir ajuda ou entregue a um assistente de IA para análise.</p>
				<p>Não contém nomes, e-mails, endereços IP, IDs de tenant, conteúdo de relatórios, senhas ou tokens.</p>
				<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
					<?php wp_nonce_field( 'j365td' ); ?>
					<input type="hidden" name="action" value="j365td_evidence">
					<label>Período <select name="days"><?php foreach ( array_unique( [ 1, 7, Store::days_kept() ] ) as $d ) : ?><option value="<?php echo (int) $d; ?>"<?php selected( $d, min( 7, Store::days_kept() ) ); ?>><?php echo esc_html( 1 === $d ? '24 horas' : $d . ' dias' ); ?></option><?php endforeach; ?></select></label>
					<button class="button button-primary">Baixar evidências</button>
				</form>
			</section>
			<section class="j365td-card">
				<h2>Acesso do servidor MCP</h2>
				<p>O servidor MCP da Jornada 365 roda no seu computador e lê este diagnóstico a partir do Claude ou de outro assistente compatível. Ele não altera nada no site.</p>
				<?php if ( is_wp_error( self::$made ) ) : ?>
					<?php wp_admin_notice( esc_html( self::$made->get_error_message() ), [ 'type' => 'error', 'additional_classes' => [ 'inline' ] ] ); ?>
				<?php elseif ( is_array( self::$made ) ) : ?>
					<div class="j365td-secret">
						<p><strong>Copie a senha agora.</strong> Ela não aparece de novo.</p>
						<?php
						self::copy( 'Endereço do site', home_url( '/' ) );
						self::copy( 'Usuário', self::$made['login'] );
						self::copy( 'Senha de aplicativo', self::$made['password'] );
						?>
					</div>
					<?php wp_admin_notice( esc_html( self::$made['test']['detail'] ), [ 'type' => true === self::$made['test']['ok'] ? 'success' : ( null === self::$made['test']['ok'] ? 'info' : 'warning' ), 'additional_classes' => [ 'inline' ] ] ); ?>
				<?php elseif ( $now ) : ?>
					<p>Conta <code><?php echo esc_html( $now['login'] ); ?></code>, criada em <?php echo esc_html( wp_date( 'd/m/Y H:i', $now['created'] ) ); ?>. <?php echo esc_html( $now['used'] ? 'Último uso: ' . wp_date( 'd/m/Y', $now['used'] ) . '.' : 'Ainda não foi usada.' ); ?></p>
				<?php endif; ?>
				<form method="post" action="<?php echo esc_url( self::url( 'mcp' ) ); ?>">
					<?php wp_nonce_field( 'j365td' ); ?>
					<?php if ( $now ) : ?>
						<button class="button" name="do" value="access" data-confirm="A senha atual deixa de funcionar. Criar uma nova?">Criar nova senha</button>
						<button class="button button-link-delete" name="do" value="revoke" data-confirm="O servidor MCP perde o acesso a este site. Remover?">Remover acesso</button>
					<?php else : ?>
						<button class="button button-primary" name="do" value="access">Criar acesso para o MCP</button>
					<?php endif; ?>
				</form>
			</section>
		</div>
		<section class="j365td-card">
			<h2>Como conectar</h2>
			<ol>
				<li>Baixe o arquivo <strong>.mcpb</strong> da <a href="<?php echo esc_url( Updater::REPO . '/releases/latest' ); ?>" target="_blank" rel="noopener">versão mais recente no GitHub</a> e abra com o Claude Desktop.</li>
				<li>Clique em <strong>Criar acesso para o MCP</strong> acima e copie os três valores para a tela de configuração da extensão.</li>
				<li>No Claude, peça: <em>“Verifique o portal e colete as evidências dos últimos 7 dias.”</em></li>
			</ol>
			<p>Para o Claude Code, o VS Code e outros programas, veja o <a href="<?php echo esc_url( Updater::REPO . '/blob/main/docs/mcp.md' ); ?>" target="_blank" rel="noopener">guia do MCP</a>.</p>
		</section>
		<?php
	}

	private static function settings(): void {
		$saved = get_option( 'j365td_settings', [] );
		$saved = is_array( $saved ) ? $saved : [];
		?>
		<form method="post" action="<?php echo esc_url( self::url( 'config' ) ); ?>">
			<?php wp_nonce_field( 'j365td' ); ?>
			<table class="form-table" role="presentation">
				<tr><th scope="row">Coleta</th><td><label><input type="checkbox" name="collect" value="1"<?php checked( $saved['collect'] ?? true ); ?>> Registrar relatórios, consultas à Microsoft e erros do portal</label>
					<p class="description">Desligada, o plugin só confere o servidor e lê a auditoria do portal.</p></td></tr>
				<tr><th scope="row"><label for="j365td-days">Guardar por</label></th><td><input type="number" id="j365td-days" name="days" min="1" max="90" class="small-text" value="<?php echo (int) Store::days_kept(); ?>"> dias
					<p class="description">Registros mais antigos são apagados todos os dias. Cada falha ocupa uma linha por dia, mesmo que se repita.</p></td></tr>
			</table>
			<p class="submit"><button class="button button-primary" name="do" value="settings">Salvar</button>
				<button class="button button-link-delete" name="do" value="erase" data-confirm="Apagar todos os registros deste plugin? A auditoria do portal não muda.">Apagar registros</button></p>
		</form>
		<section class="j365td-card">
			<h2>O que é registrado</h2>
			<ul class="ul-disc">
				<li><strong>Relatórios:</strong> qual foi gerado, duração, etapas, memória, quantidade de linhas e resultado.</li>
				<li><strong>Microsoft:</strong> endereço consultado com os IDs trocados por {…}, tempo, código de resposta e, nas falhas, o request-id que o suporte da Microsoft pede.</li>
				<li><strong>Erros:</strong> arquivo, linha e tipo. Textos entre aspas, e-mails e endereços são retirados antes de gravar.</li>
			</ul>
			<p>Nunca são lidos: nomes de pessoas, conteúdo de relatórios, tokens, senhas, cookies e endereços IP. Nada sai do site sem que você baixe o arquivo ou crie um acesso para o MCP.</p>
		</section>
		<?php
	}

	/* --------------------------------------------------------------------------- small pieces */

	private static function tile( string $label, string $value, string $note, string $state ): void {
		printf( '<div class="j365td-tile is-%s"><span>%s</span><strong>%s</strong><small>%s</small></div>', esc_attr( $state ), esc_html( $label ), esc_html( $value ), esc_html( $note ) );
	}

	private static function todo( string $state, string $title, string $advice, string $where = '' ): void {
		printf( '<li><span class="j365td-badge is-%s">%s</span><div><strong>%s</strong><p>%s</p>%s</div></li>', esc_attr( $state ), esc_html( self::STATES[ $state ] ), esc_html( $title ), esc_html( $advice ), '' === $where ? '' : '<code>' . esc_html( $where ) . '</code>' );
	}

	/** A value with a button to copy it. */
	private static function copy( string $label, string $value ): void {
		printf( '<label class="j365td-copy"><span>%s</span><input type="text" readonly class="code" value="%s"><button type="button" class="button" data-copy>Copiar</button></label>', esc_html( $label ), esc_attr( $value ) );
	}

	/**
	 * Every text is escaped here.
	 *
	 * @param array<int, array<int, string|array{main?: string, sub?: string, state?: string, code?: bool}>> $rows
	 */
	private static function table( array $heads, array $rows, string $empty ): void {
		if ( ! $rows ) {
			echo '<p class="j365td-empty">' . esc_html( $empty ) . '</p>';
			return;
		}
		echo '<div class="j365td-scroll"><table class="widefat striped"><thead><tr>';
		foreach ( $heads as $h ) {
			echo '<th scope="col">' . esc_html( $h ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		foreach ( $rows as $row ) {
			echo '<tr>';
			foreach ( $row as $cell ) {
				$cell = is_array( $cell ) ? $cell : [ 'main' => (string) $cell ];
				$main = esc_html( (string) ( $cell['main'] ?? '' ) );
				$sub  = esc_html( (string) ( $cell['sub'] ?? '' ) );
				echo '<td>' . ( isset( $cell['state'] ) ? '<span class="j365td-badge is-' . esc_attr( $cell['state'] ) . '">' . $main . '</span>' : $main ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped above
				echo '' === $sub ? '' : ( empty( $cell['code'] ) ? '<small>' . $sub . '</small>' : '<code>' . $sub . '</code>' ); // phpcs:ignore WordPress.Security.EscapeOutput -- escaped above
				echo '</td>';
			}
			echo '</tr>';
		}
		echo '</tbody></table></div>';
	}

	private static function name( array $failure ): string {
		return 'job' === $failure['kind'] ? Hints::report( $failure['name'] ) : $failure['name'];
	}

	/** The portal says why a report stopped in one word. */
	private static function code( string $code ): string {
		return [ 'memory' => 'sem memória', 'time' => 'tempo esgotado', 'killed' => 'encerrado pelo servidor' ][ str_replace( 'interrompido ', '', $code ) ] ?? $code;
	}

	/** What a developer needs to find the place. */
	private static function detail( array $detail ): array {
		$names = [ 'view' => 'tela ', 'message' => '', 'source' => '', 'memory_limit' => 'memory_limit ', 'request_id' => 'request-id ' ];
		return array_map( static fn( string $key ): string => $names[ $key ] . $detail[ $key ], array_keys( array_intersect_key( $names, array_filter( $detail ) ) ) );
	}

	private static function n( $number ): string {
		return number_format( (float) $number, 0, ',', '.' );
	}

	private static function seconds( ?int $s ): string {
		return match ( true ) {
			null === $s => '—',
			0 === $s    => '< 1 s',
			$s < 60     => $s . ' s',
			default     => intdiv( $s, 60 ) . ' min ' . ( $s % 60 ) . ' s',
		};
	}

	private static function when( string $iso ): string {
		return '' === $iso ? '—' : (string) wp_date( 'd/m/Y H:i', (int) strtotime( $iso ) );
	}
}
