<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** One line in Tools → Site Health, so that the site's owner sees a problem without opening the plugin. */
final class Site_Health {

	public static function register(): void {
		add_filter(
			'site_status_tests',
			static function ( array $tests ): array {
				$tests['direct']['j365td'] = [ 'label' => 'Portal Tenant Jornada365', 'test' => [ self::class, 'test' ] ];
				return $tests;
			}
		);
	}

	public static function test(): array {
		$bad   = array_values( array_filter( Health::checks(), static fn( array $c ): bool => in_array( $c['status'], [ 'critical', 'warning' ], true ) ) );
		$worst = in_array( 'critical', array_column( $bad, 'status' ), true );
		$items = implode( '', array_map( static fn( array $c ): string => '<li><strong>' . esc_html( $c['label'] ) . ':</strong> ' . esc_html( $c['value'] . '. ' . $c['advice'] ) . '</li>', $bad ) );
		return [
			'label'       => $bad ? 'O servidor precisa de ajustes para o portal Tenant Jornada365' : 'O servidor está pronto para o portal Tenant Jornada365',
			'status'      => $worst ? 'critical' : ( $bad ? 'recommended' : 'good' ),
			'badge'       => [ 'label' => 'Jornada 365', 'color' => 'blue' ],
			'description' => $bad ? '<ul>' . $items . '</ul>' : '<p>Versões, memória, tarefas automáticas, tabelas e HTTPS conferidos.</p>',
			'actions'     => '<p><a href="' . esc_url( Admin_Page::url() ) . '">Abrir o diagnóstico do portal</a></p>',
			'test'        => 'j365td',
		];
	}
}
