<?php
namespace J365TD;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** What a failure means and what to do about it, for the page in WordPress and for the evidence file. */
final class Hints {

	/** Sign-in errors of Microsoft Entra ID that the portal meets most often. */
	private const AADSTS = [
		'50011'   => [ 'O endereço de retorno do login não está no aplicativo do tenant.', 'No portal, um administrador do tenant usa "Atualizar o aplicativo". Se o domínio do site mudou, conecte o tenant novamente.' ],
		'50020'   => [ 'A conta não pertence ao tenant em que tentou entrar.', 'Peça à pessoa que entre com a conta corporativa do tenant conectado.' ],
		'50057'   => [ 'A conta usada está desabilitada no Microsoft Entra ID.', 'Confira a conta no Microsoft Entra ID.' ],
		'50076'   => [ 'A Microsoft exigiu MFA nesta etapa.', 'Comportamento normal: a pessoa conclui o MFA e tenta de novo.' ],
		'50079'   => [ 'A conta precisa registrar um método de MFA.', 'A pessoa registra o método em https://aka.ms/mysecurityinfo.' ],
		'50105'   => [ 'O aplicativo exige atribuição e a pessoa não foi atribuída.', 'No Microsoft Entra ID, em Aplicativos empresariais, atribua a pessoa ou o grupo ao aplicativo Tenant Jornada365.' ],
		'50173'   => [ 'A autorização foi revogada (troca de senha ou saída de todas as sessões).', 'A pessoa entra novamente no portal.' ],
		'53003'   => [ 'Uma política de Acesso Condicional bloqueou o login.', 'Veja o registro de entrada no Microsoft Entra ID para descobrir qual política bloqueou.' ],
		'65001'   => [ 'Falta o consentimento do administrador para as permissões do aplicativo.', 'Um administrador do tenant abre o portal e usa "Atualizar o aplicativo".' ],
		'65004'   => [ 'A pessoa recusou o consentimento.', 'Repita a conexão e aceite as permissões na página da Microsoft.' ],
		'700016'  => [ 'O aplicativo não existe mais no tenant.', 'O aplicativo pode ter sido excluído no Microsoft Entra ID. Conecte o tenant novamente.' ],
		'700082'  => [ 'A autorização expirou por falta de uso.', 'A pessoa entra novamente no portal.' ],
		'700084'  => [ 'A autorização do navegador passou das 24 horas permitidas para aplicativos de página única.', 'Comportamento normal: a pessoa entra novamente.' ],
		'90094'   => [ 'O tenant exige aprovação de um administrador.', 'Um administrador do tenant conclui a conexão.' ],
		'7000218' => [ 'A Microsoft tratou o aplicativo como confidencial, e não como página única.', 'Confira no Microsoft Entra ID se o endereço de retorno está na plataforma "Aplicativo de página única".' ],
	];

	private const CURL = [
		'6'  => [ 'O servidor do site não resolveu o endereço da Microsoft (DNS).', 'Peça à hospedagem que confira o DNS do servidor.' ],
		'7'  => [ 'O servidor do site não conseguiu se conectar à Microsoft.', 'Peça à hospedagem que libere saída HTTPS (porta 443) para graph.microsoft.com e login.microsoftonline.com.' ],
		'28' => [ 'A Microsoft não respondeu no tempo esperado.', 'Se for pontual, o portal tenta de novo sozinho. Se for frequente, peça à hospedagem que confira a rede de saída.' ],
		'35' => [ 'A conexão segura (TLS) falhou.', 'Peça à hospedagem que atualize o OpenSSL e o cURL do servidor.' ],
		'56' => [ 'A conexão caiu durante a resposta.', 'Se for pontual, o portal tenta de novo sozinho.' ],
		'60' => [ 'O servidor não reconheceu o certificado da Microsoft.', 'Peça à hospedagem que atualize a lista de autoridades certificadoras (CA) do servidor.' ],
	];

	/** An answer of Microsoft that the portal could not use: cut short, repeated, in another shape or from another place. */
	private const UNEXPECTED = [ 'A Microsoft respondeu de um jeito que o portal não esperava.', 'Gere o relatório de novo. Se a falha se repetir, envie o pacote de evidências ao desenvolvedor do portal: pode ser uma mudança na API.' ];

	/**
	 * Codes the portal itself gives when it ends a report or an action, by the last word of the code
	 * ("503 host_budget"). The number in front of them is not an answer of Microsoft.
	 */
	private const PORTAL = [
		'report_identity'        => [ 'O portal não conseguiu autorizar o aplicativo de leitura da organização.', 'Confira a identidade cadastrada, a validade da credencial no servidor e as permissões de aplicação aprovadas no Microsoft Entra. Não envie chaves, tokens ou segredos ao suporte.' ],
		'report_reader'          => [ 'A identidade de leitura mudou ou a conta perdeu a autorização para continuar a consulta.', 'Confira o perfil e a lista de leitores deste relatório. Se o acesso estiver correto, gere um novo relatório.' ],
		'report_read_only'       => [ 'O portal recusou uma operação incompatível com o aplicativo de leitura.', 'Para ações administrativas, use o fluxo da conta conectada. Se ocorreu durante uma consulta, informe o relatório e o horário ao suporte. Mantenha a aplicação somente para leitura.' ],
		'host_budget'            => [ 'O relatório não avançou dentro do tempo de processamento que a hospedagem dá a cada pedido.', 'Confira com a hospedagem os limites de processamento do plano (CPU e tempo de execução do PHP) e gere o relatório de novo.' ],
		'read_retries_exhausted' => [ 'A Microsoft não atendeu às consultas depois de várias tentativas, e o portal encerrou o relatório.', 'Gere o relatório de novo mais tarde. Se o código começa com 429, evite gerar vários relatórios grandes do mesmo tenant ao mesmo tempo.' ],
		'network'                => [ 'A conexão com a Microsoft falhou.', 'Se for frequente, peça à hospedagem que confira a rede de saída do servidor.' ],
		'action_unconfirmed'     => [ 'A Microsoft não confirmou o resultado de uma ação.', 'Confira o estado no Microsoft 365 antes de repetir: o portal nunca repete uma ação sozinho.' ],
		'action_token_expired'   => [ 'A autorização para executar ações venceu.', 'A pessoa autoriza de novo na tela da ação e repete.' ],
		'no_credential'          => [ 'O portal está sem a credencial do aplicativo.', 'Conclua o Assistente de configuração do Tenant Jornada365 no painel do WordPress.' ],
		'invalid_response'       => self::UNEXPECTED,
		'paging_loop'            => self::UNEXPECTED,
		'bad_nextlink'           => self::UNEXPECTED,
		'bad_redirect'           => self::UNEXPECTED,
		'intune_report_page'     => self::UNEXPECTED,
		'intune_report_schema'   => self::UNEXPECTED,
	];

	/** Is this answer of Microsoft a problem? A tenant without its own branding answers 404, and that is fine. */
	public static function is_failure( string $call, string $code ): bool {
		return ! preg_match( '/^[123]\d\d$/D', $code ) && ! ( str_starts_with( $code, '404' ) && preg_match( '#/(branding|logo|\$value)(/|$)#', $call ) );
	}

	/** @return array{0: string, 1: string} Meaning and advice; empty when there is nothing to explain. */
	public static function explain( string $kind, string $name, string $code ): array {
		if ( preg_match( '/AADSTS(\d+)/', $code, $m ) ) {
			return self::AADSTS[ $m[1] ] ?? [ 'O Microsoft Entra ID recusou o login (AADSTS' . $m[1] . ').', 'Consulte o código em https://login.microsoftonline.com/error?code=' . $m[1] ];
		}
		if ( 'php' === $kind ) {
			return self::php( $name, $code );
		}
		if ( 'js' === $kind ) {
			return [ 'Um script do portal falhou no navegador de alguém.', 'Abra a tela indicada e repita a ação com o console do navegador aberto. Se o arquivo for antigo, limpe o cache do site e do Cloudflare.' ];
		}
		if ( 'request' === $kind ) {
			return [ 'O portal falhou ao atender um pedido de uma tela.', 'A pessoa viu um aviso para tentar de novo. Se a falha se repetir, envie o pacote de evidências ao desenvolvedor do portal: ele traz o arquivo e a linha.' ];
		}
		if ( 'cron' === $kind ) {
			return [ 'Uma etapa da manutenção automática do portal falhou.', 'As outras etapas continuam. Se a falha se repetir por mais de um dia, envie o pacote de evidências ao desenvolvedor.' ];
		}
		if ( preg_match( '/^(interrompido )?(memory|time|killed)$/D', $code, $m ) ) {
			return match ( $m[2] ) {
				'memory' => [ 'O PHP ficou sem memória durante o relatório.', 'Aumente o memory_limit do PHP para 512M no painel da hospedagem.' . ( version_compare( Plugin::portal_version(), '2.1.0', '<' ) ? ' O portal 2.1.0 precisa de muito menos memória que o 2.0.0.' : '' ) ],
				'time'   => [ 'O PHP passou do tempo máximo durante o relatório.', 'Aumente o max_execution_time do PHP para 60 segundos ou mais no painel da hospedagem.' ],
				default  => [ 'O servidor encerrou o PHP no meio do relatório.', 'Confira com a hospedagem os limites de processos e de CPU do plano e o registro de erros do servidor no horário indicado.' ],
			};
		}
		if ( 'rede' === $code || preg_match( '/^cURL (\d+)$/D', $code, $m ) ) {
			return self::CURL[ $m[1] ?? '' ] ?? [ 'A conexão com a Microsoft falhou.', 'Se for frequente, peça à hospedagem que confira a rede de saída do servidor.' ];
		}
		$own = 'job' === $kind ? self::PORTAL[ substr( (string) strrchr( ' ' . $code, ' ' ), 1 ) ] ?? null : null;
		if ( $own ) {
			return $own;
		}
		// A report that ended is not tried again: before giving up, the portal had already waited and repeated.
		$over   = 'job' === $kind ? 'O relatório foi encerrado: gere de novo mais tarde.' : '';
		$status = (int) $code;
		if ( str_contains( $code, 'NonPremiumTenant' ) ) {
			return [ 'O dado exige Microsoft Entra ID P1 ou P2, e o tenant não tem essa licença.', 'Sem ação: o portal mostra o restante do relatório.' ];
		}
		return match ( true ) {
			401 === $status => [ 'A autorização venceu ou foi revogada durante a consulta.', 'Normal quando pontual: a página renova e repete a etapa. Se todas as consultas falharem, a pessoa entra novamente.' ],
			403 === $status => [ 'A Microsoft recusou o acesso ao dado.', 'Falta uma permissão no aplicativo do tenant ou uma função na conta de quem consultou. Um administrador usa "Atualizar o aplicativo" no portal.' ],
			404 === $status => [ 'O item consultado não existe mais ou o serviço não está ativo no tenant.', 'Normal para serviços sem licença, como o Intune.' ],
			408 === $status, 502 === $status, 503 === $status, 504 === $status, 500 === $status => [ 'A Microsoft teve uma falha temporária.', ( $over ?: 'O portal tenta de novo sozinho.' ) . ' Se durar horas, veja a Integridade do serviço no Centro de administração do Microsoft 365.' ],
			429 === $status => [ 'A Microsoft limitou a quantidade de consultas.', ( $over ?: 'O portal espera e continua sozinho.' ) . ' Evite gerar vários relatórios grandes do mesmo tenant ao mesmo tempo.' ],
			$status >= 400  => [ 'A Microsoft recusou a consulta.', 'Pode ser uma mudança na API. Envie o pacote de evidências ao desenvolvedor do portal.' ],
			'' !== $code && 0 === $status && 'job' === $kind => [ 'O portal encontrou um erro interno.', 'Envie o pacote de evidências ao desenvolvedor do portal: ele traz o arquivo e a linha.' ],
			default => [ '', '' ],
		};
	}

	private static function php( string $name, string $code ): array {
		if ( str_contains( $code, 'memória' ) ) {
			return [ 'O PHP ficou sem memória.', 'Aumente o memory_limit do PHP para 512M no painel da hospedagem.' ];
		}
		if ( str_contains( $code, 'tempo' ) ) {
			return [ 'O PHP passou do tempo máximo de execução.', 'Aumente o max_execution_time do PHP para 60 segundos ou mais.' ];
		}
		$who = str_starts_with( $name, Plugin::PORTAL . '/' ) ? 'do portal' : ( str_starts_with( $name, 'jornada365-tenant-diagnostics/' ) ? 'deste plugin de diagnóstico' : 'de outro plugin ou do tema' );
		return str_starts_with( $code, 'Fatal' )
			? [ 'Um erro de PHP no código ' . $who . ' interrompeu uma página.', 'Envie o pacote de evidências ao desenvolvedor: ele traz o arquivo e a linha.' ]
			: [ 'O PHP avisou sobre um ponto do código ' . $who . '.', 'Não interrompe a página. Vale corrigir na próxima versão.' ];
	}

	/** Portuguese names of the reports, for people. */
	public static function report( string $type ): string {
		return [
			'overview' => 'Visão geral', 'identity' => 'Usuários', 'mfa' => 'MFA', 'guests' => 'Convidados', 'privileged' => 'Acessos privilegiados', 'risk' => 'Risco',
			'devices' => 'Dispositivos', 'devicescore' => 'Score dos dispositivos', 'device_compliance' => 'Conformidade de um dispositivo', 'apps' => 'Apps descobertos', 'app_devices' => 'Dispositivos de um app',
			'managed_apps' => 'Apps gerenciados', 'app_assignments' => 'Atribuições de um app', 'app_failures' => 'Falhas de um app', 'intune_assignments' => 'Atribuições do catálogo',
			'ca' => 'Acesso Condicional', 'authpolicies' => 'Políticas de autenticação', 'appsec' => 'Apps e consentimentos', 'securescore' => 'Secure Score', 'identityscore' => 'Identity Score',
			'licensing' => 'Licenciamento', 'usage' => 'Uso do M365', 'mailboxes' => 'Caixas de correio', 'storage' => 'OneDrive e SharePoint', 'groups' => 'Grupos', 'domains' => 'Domínios',
			'posture' => 'Ataque e defesa', 'defender' => 'Incidentes e alertas', 'health' => 'Saúde dos serviços',
			'aigov' => 'Segurança de IA', 'copilot' => 'Uso do Copilot', 'changes' => 'Alterações no Entra',
			'act_sync' => 'Ação em dispositivos', 'act_archive' => 'Ação em caixas de correio',
		][ $type ] ?? $type;
	}
}
