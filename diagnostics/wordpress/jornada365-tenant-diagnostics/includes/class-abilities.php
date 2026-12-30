<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * What other programs may ask this site, through the Abilities API of WordPress (6.9 or newer).
 * Everything is read-only and needs the capability of this plugin. The MCP server of Jornada 365
 * reads these addresses: /wp-json/wp-abilities/v1/abilities/jornada365-diagnostics/{name}/run
 */
final class Abilities {

	public const CATEGORY = 'jornada365-diagnostics';
	public const ROUTE    = '/wp-abilities/v1/abilities/' . self::CATEGORY . '/';

	public static function register(): void {
		add_action( 'wp_abilities_api_categories_init', [ self::class, 'category' ] );
		add_action( 'wp_abilities_api_init', [ self::class, 'abilities' ] );
		add_filter( 'rest_post_dispatch', [ self::class, 'finish' ], 10, 3 );
	}

	public static function category(): void {
		wp_register_ability_category( self::CATEGORY, [ 'label' => 'Diagnóstico do Tenant Jornada365', 'description' => 'Saúde, falhas e evidências do portal Tenant Jornada365, somente leitura e sem dados pessoais.' ] );
	}

	public static function abilities(): void {
		$limit = static fn( int $default, int $max ): array => [ 'type' => 'integer', 'minimum' => 1, 'maximum' => $max, 'default' => $default, 'description' => 'Quantidade máxima de itens.' ];
		$word  = static fn( string $text ): array => [ 'type' => 'string', 'pattern' => '^[a-z0-9_]{0,50}$', 'default' => '', 'description' => $text ];

		self::add( 'status', 'Estado do portal', 'Versões, saúde do servidor e totais de relatórios, falhas e consultas à Microsoft no período.', [], static fn( array $in, int $days ): array => Evidence::status( $days ) );

		self::add(
			'runs',
			'Execuções de relatórios',
			'Cada geração de relatório, da mais nova para a mais antiga, com duração, memória, páginas lidas e resultado, e um resumo por relatório.',
			[
				'report'  => $word( 'Somente este relatório, por exemplo identity, devices ou usage. Vazio = todos.' ),
				'outcome' => [ 'type' => 'string', 'enum' => [ '', 'done', 'error', 'crash', 'abandoned', 'running' ], 'default' => '', 'description' => 'Somente este resultado. Vazio = todos.' ],
				'limit'   => $limit( 50, 500 ),
			],
			static fn( array $in, int $days ): array => [ 'reports' => Store::by_report( $days ), 'runs' => Store::runs( $days, $in['limit'], $in['report'], $in['outcome'] ) ]
		);

		self::add( 'failures', 'Falhas', 'Falhas de relatórios, da Microsoft, de PHP, de tela e de tarefas automáticas, agrupadas, com o significado e o que fazer.', [ 'limit' => $limit( 50, 200 ) ], static fn( array $in, int $days ): array => [ 'failures' => Evidence::failures( $days, $in['limit'] ), 'php_log' => Log_Reader::summary( $days ) ] );

		self::add( 'microsoft', 'Consultas à Microsoft', 'Consultas do portal ao Microsoft Graph, ao login e ao Exchange, por endereço: quantidade, tempo, limitações (429) e recusas.', [ 'limit' => $limit( 60, 300 ) ], static fn( array $in, int $days ): array => [ 'calls' => Evidence::microsoft( $days, $in['limit'] ) ] );

		self::add( 'audit', 'Eventos de auditoria', 'Eventos da auditoria do portal, sem pessoas nem endereços IP.', [ 'action' => $word( 'Somente este evento, por exemplo login_error. Vazio = todos.' ), 'limit' => $limit( 60, 300 ) ], static fn( array $in, int $days ): array => [ 'counts' => Portal_Data::audit_counts( $days ), 'recent' => Portal_Data::audit( $days, $in['limit'], $in['action'] ) ] );

		self::add( 'evidence', 'Pacote de evidências', 'Tudo o que é preciso para entender um problema, em um único documento sem dados pessoais.', [], static fn( array $in, int $days ): array => Evidence::build( $days ) );
	}

	private static function add( string $name, string $label, string $description, array $input, callable $answer ): void {
		$input = [ 'days' => [ 'type' => 'integer', 'minimum' => 1, 'maximum' => 90, 'default' => 7, 'description' => 'Período em dias, até o limite guardado pelo plugin.' ] ] + $input;
		$start = array_map( static fn( array $field ) => $field['default'], $input );
		wp_register_ability(
			self::CATEGORY . '/' . $name,
			[
				'label'               => $label,
				'description'         => $description,
				'category'            => self::CATEGORY,
				'input_schema'        => [ 'type' => 'object', 'properties' => $input, 'additionalProperties' => false, 'default' => [] ],
				'output_schema'       => [ 'type' => 'object' ],
				'permission_callback' => [ self::class, 'allowed' ],
				'execute_callback'    => static function ( $given = [] ) use ( $answer, $start ): array {
					$in   = array_merge( $start, is_array( $given ) ? $given : [] );
					$days = Evidence::days( (int) $in['days'] );
					return [ 'period_days' => $days ] + $answer( $in, $days );
				},
				'meta'                => [ 'annotations' => [ 'readonly' => true, 'destructive' => false, 'idempotent' => true ], 'show_in_rest' => true, 'mcp' => [ 'public' => true ] ],
			]
		);
	}

	public static function allowed(): bool {
		return current_user_can( Installer::CAPABILITY ) || current_user_can( 'manage_options' );
	}

	/**
	 * Page caches of servers and plugins may keep any GET, the refusals included: not this one. And a
	 * refusal says whether the credentials arrived, because some hosts drop the header that carries them.
	 */
	public static function finish( $response, $server, $request ) {
		if ( ! $response instanceof \WP_HTTP_Response || ! str_starts_with( (string) $request->get_route(), rtrim( self::ROUTE, '/' ) ) ) {
			return $response;
		}
		defined( 'DONOTCACHEPAGE' ) || define( 'DONOTCACHEPAGE', true );
		do_action( 'litespeed_control_set_nocache', 'jornada365 diagnostics' );
		$response->header( 'Cache-Control', 'no-store, private, max-age=0' );
		$response->header( 'X-LiteSpeed-Cache-Control', 'no-cache' );
		if ( 401 === $response->get_status() ) {
			$arrived = isset( $_SERVER['PHP_AUTH_USER'] );
			$response->set_data(
				[
					'code'    => $arrived ? 'j365td_wrong_credentials' : 'j365td_no_credentials',
					'message' => $arrived ? 'Usuário ou senha de aplicativo incorretos.' : 'O site não recebeu usuário e senha de aplicativo.',
					'data'    => [ 'status' => 401 ],
				]
			);
		}
		return $response;
	}
}
