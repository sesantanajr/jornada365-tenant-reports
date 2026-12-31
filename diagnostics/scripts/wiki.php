<?php
/**
 * Writes the tables of wiki/O-que-cada-falha-significa.md from the plugin itself, so the wiki and the
 * page in WordPress always say the same.   php scripts/wiki.php
 */
namespace J365TD;

define( 'ABSPATH', __DIR__ );
final class Plugin {
	public const PORTAL = 'jornada365-tenant-portal';
	public static function portal_version(): string { return '3.0.6'; }
}
require dirname( __DIR__ ) . '/wordpress/jornada365-tenant-diagnostics/includes/class-hints.php';

$file  = dirname( __DIR__, 2 ) . '/wiki/O-que-cada-falha-significa.md'; // the wiki of the whole repository
$table = static function ( string $head, array $rows ): string {
	$out = "| {$head} | O que aconteceu | O que fazer |\n| --- | --- | --- |\n";
	foreach ( $rows as $code => [ $meaning, $advice ] ) {
		if ( '' === $meaning ) {
			throw new \RuntimeException( "No explanation for {$code}" );
		}
		$out .= "| `{$code}` | {$meaning} | {$advice} |\n";
	}
	return $out;
};
$explain = static fn( string $kind, array $codes ): array => array_combine( array_keys( $codes ), array_map( static fn( $c ) => Hints::explain( $kind, 'x', $c ), $codes ) );
$all     = ( new \ReflectionClass( Hints::class ) )->getConstants();

$sections = [
	'leitura'    => $table( 'Código', array_intersect_key( $all['PORTAL'], array_flip( [ 'report_identity', 'report_reader', 'report_read_only' ] ) ) ),
	'relatorios' => $table( 'Resultado', $explain( 'job', [ 'faltou memória' => 'interrompido memory', 'passou do tempo' => 'interrompido time', 'encerrado pelo servidor' => 'interrompido killed', 'erro interno' => 'TypeError' ] ) ),
	'microsoft'  => $table( 'Resposta', $explain( 'microsoft', [ '401' => '401', '403' => '403', '403 …NonPremiumTenant…' => '403 Authentication_RequestFromNonPremiumTenantOrB2CTenant', '404' => '404', '429' => '429', '500, 502, 503, 504' => '503', 'outras, de 400 em diante' => '400' ] ) ),
	'login'      => $table( 'Código', array_combine( array_map( static fn( $c ) => 'AADSTS' . $c, array_keys( $all['AADSTS'] ) ), $all['AADSTS'] ) ),
	'rede'       => $table( 'Código', array_combine( array_map( static fn( $c ) => 'cURL ' . $c, array_keys( $all['CURL'] ) ), $all['CURL'] ) ),
	'outras'     => $table( 'Tipo', [ 'Tela' => Hints::explain( 'js', 'x', 'TypeError' ), 'Pedido da tela' => Hints::explain( 'request', 'x', 'TypeError' ), 'Tarefa automática' => Hints::explain( 'cron', 'x', 'RuntimeException' ), 'PHP, erro fatal' => Hints::explain( 'php', 'jornada365-tenant-portal/x.php', 'Fatal' ), 'PHP, aviso' => Hints::explain( 'php', 'jornada365-tenant-portal/x.php', 'Warning' ) ] ),
];
$text = (string) file_get_contents( $file );
foreach ( $sections as $name => $content ) {
	$text = preg_replace_callback( "/(<!-- {$name} -->\n).*?(<!-- fim -->)/s", static fn( $m ) => $m[1] . $content . $m[2], $text, -1, $count );
	if ( 1 !== $count ) {
		throw new \RuntimeException( "The page has no place for {$name}" );
	}
}
file_put_contents( $file, $text );
echo "wiki/O-que-cada-falha-significa.md updated\n";
