# Avaliação técnica da 3.0.2

Esta página registra mudanças reproduzíveis com dados fictícios. As medições de uma instalação particular ficam fora do repositório.

| Área | Mudança | Como verificar |
| --- | --- | --- |
| Página pública | Prévia interativa e pesquisa em três idiomas | Abra a página sem sessão. Confira MFA, Copilot e Intune, pesquisa e entrada corporativa. O navegador carrega somente core, auth e landing. |
| Segurança e IA | Três relatórios, atalhos por perfil e exportação | Confira o [guia das fontes](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Seguranca-e-IA) e os cenários em `tests/php/test-intelligence.php`. |
| WordPress | A auditoria limitada aos últimos 300 registros passa a ter filtro, contagem e paginação por ID | Verifique a retenção antes de executar o cron e insira eventos entre leituras. Teste em `tests/php/test-privacy.php`. |
| Microsoft Graph | Os indicadores de CSV passam a contar a requisição, redirecionamento, transferência e limites de taxa | Compare a telemetria com o número de respostas do teste, sem guardar endereços de download. |
| Memória e CPU | Envio em blocos e ordenação local de colunas numéricas com Rust/WebAssembly | Consulte [a metodologia e os resultados](desempenho.md). |

## Decisões de arquitetura

O WordPress mantém sessão, autorização, consultas delegadas e persistência temporária. O processamento local de listas usa o módulo Rust já entregue pelo plugin. O servidor não precisa executar outro processo. A ordenação em JavaScript segue disponível durante o carregamento, em colunas mistas ou quando o navegador não consegue executar o módulo.

O escopo de leitura de identidades de agentes fica separado dos módulos padrão. A ampliação de área afeta quem já tem o perfil de segurança, respeitando as funções Microsoft da conta. Confira os perfis antes de publicar a versão em um ambiente com acesso delegado.

## Validação e limites

Em uma instalação local do WordPress 7.2 e PHP 8.5, as telas novas foram exercitadas com o diretório de exemplo. O cenário principal de verificação cobre 29 relatórios. A verificação final em português e inglês apresentou 26 completos e três com limitações. Faltaram alguns registros de MFA de administradores, nomes de grupos em atribuições e a elegibilidade no PIM para Grupos, cuja leitura exigiria uma permissão fora do escopo. A ressalva também aparece no resumo da exportação. Os cenários básico e vazio verificam o comportamento com cobertura menor.

O teste local garante o comportamento diante das respostas simuladas. A disponibilidade real do Graph, as funções, a licença, os limites de requisições e o atraso de cada conjunto de dados variam. Compare uma coleta real com o centro administrativo correspondente antes de tomar decisões sobre contas e licenças.

## Próximas medições

- Comparar o percentil 95 do tempo de geração por relatório com o mesmo volume e perfil. Separar tempo de espera do Graph, processamento em PHP e renderização.
- Medir a proporção de fontes parciais e o atraso entre a data do dado e a consulta. Separar indisponibilidade, ausência de licença e falta de consentimento.
- Avaliar um histórico optativo de indicadores agregados caso haja demanda de comparação de períodos. A versão atual não introduz retenção nova para conteúdo de IA.
