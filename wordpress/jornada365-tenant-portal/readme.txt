=== Tenant Jornada365 ===
Contributors: jornada365
Tags: microsoft 365, entra id, intune, microsoft graph, reports
Requires at least: 6.4
Tested up to: 7.2
Requires PHP: 8.1
Stable tag: 3.0.6
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

Portal open source de relatórios Microsoft 365, Entra ID e Intune. Cada organização conecta seu próprio tenant e pode hospedar o portal no WordPress.

== Description ==
O serviço da Jornada 365 está disponível gratuitamente para todos em [tenant.jornada365.cloud](https://tenant.jornada365.cloud/). Sua empresa também pode modificar o código aberto, personalizar a marca e o login e hospedar o portal no próprio WordPress.

Um administrador com função de registro e consentimento conecta a empresa pelo portal. O aplicativo de página única é registrado no diretório da empresa. Por padrão, os relatórios usam as permissões delegadas da conta que entra. Uma organização pode habilitar um aplicativo de leitura separado para relatórios e leitores específicos. Os módulos de ação habilitados requerem permissões adicionais. O portal oferece relatórios de identidade, MFA, contas inativas, dispositivos (híbridos, cloud-only, obsoletos, suporte do SO, filtro por plataforma), aplicativos e versões (com homologação), Acesso Condicional, grupos, licenciamento & custo, colaboração externa (convidados), domínios, políticas de autenticação, acessos privilegiados (PIM), risco (Identity Protection), consentimentos/credenciais de apps, Secure Score, uso do M365, caixas de correio (cotas e arquivamento) e OneDrive/SharePoint (limites e Top N).

Soluções com a conta de quem clica (permissões delegadas, RBAC da Microsoft): ações remotas do Intune (sincronizar, reiniciar, verificação e atualização do Microsoft Defender), arquivamento de caixas (ativar ou desativar o arquivo morto, expansão automática e sincronização imediata) e exibição dos nomes nos relatórios de uso. Exportação Excel nativa com resumo executivo, gráficos e tabelas filtráveis, gerada no navegador. O WordPress guarda configurações, auditoria limitada e estado temporário dos relatórios em processamento. Se o tenant optar, também armazena a imagem alternativa da organização e os fechamentos mensais do Identity Score por até 24 meses.

== Installation ==
1. Baixe jornada365-tenant-portal.zip nos [lançamentos do projeto](https://github.com/sesantanajr/jornada365-tenant-reports/releases). No WordPress, abra Plugins → Adicionar plugin → Enviar plugin, selecione o ZIP e ative.
2. Nada a registrar no seu próprio tenant: em wp-admin → Tenant Jornada365 → Assistente, confira o retorno do login (SPA) em HTTPS e clique em "Testar conexão com a Microsoft".
3. O administrador de cada empresa abre o portal → "Entrar com Microsoft 365" → informa o e-mail → "Sou administrador: conectar o tenant". Com um Global Administrator, Cloud Application Administrator ou Application Administrator, o portal cria o app no tenant dele, aprova as permissões delegadas e entra (código da Microsoft, navegador ou criação manual).
4. Depois disso, quem tem uma função autorizada no tenant entra com o app do próprio tenant.

== External services ==
O login usa o Microsoft Entra ID. Ao entrar, a organização fornece sua identidade à Microsoft e aprova as permissões do aplicativo do seu diretório. Ao gerar um relatório, o WordPress envia a consulta ao Microsoft Graph com a credencial delegada do usuário ou, em leituras configuradas pelo administrador, com uma identidade de aplicativo da organização. Os dados consultados dependem do relatório escolhido. As ações de Intune e Exchange enviam à Microsoft a operação e os recursos selecionados quando o usuário a confirma. O catálogo de nomes de licenças pode consultar periodicamente a lista pública da Microsoft. Consulte a [política de privacidade da Microsoft](https://privacy.microsoft.com/pt-br/privacystatement) e os [termos dos produtos](https://www.microsoft.com/licensing/terms/).

== Changelog ==
= 3.0.6 =
**Análise de resultados e Microsoft Graph**

* Analise todos os resultados filtrados por categoria, selecione uma barra para ver os registros e exporte o recorte atual. A visão geral, a análise das tabelas e a geração do Excel agora usam TypeScript estrito.
* O motor local Rust/WebAssembly calcula distribuições e ordena categorias repetidas. O portal continua funcionando com JavaScript quando o navegador bloqueia o módulo.
* O administrador pode habilitar uma identidade de leitura do Graph por organização, relatório e leitor. O recurso começa desligado. O login e as ações permanecem delegados. A instalação não concede permissões.
* [Instruções, cobertura e limites](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/graph-aplicativo.md).

**Results analysis and Microsoft Graph**

* Explore filtered results across pages, drill into a category and export the subset. Strict TypeScript for tables, overview and workbooks. Rust/WebAssembly handles category counts and ordering with a JavaScript fallback.
* Optional per-tenant, reader and report allowlists for Graph application reads. Sign-in and actions remain delegated. Updating does not grant permissions.

= 3.0.5 =
**Edição independente e WordPress**

* Novo servidor ASP.NET Core 10 com aplicação React e TypeScript, motor Rust/WebAssembly, catálogo de 23 relatórios de leitura e exportação CSV. Funciona também sem WordPress.
* O administrador pode associar um domínio HTTPS a cada organização nas configurações do plugin. A edição independente usa login próprio e não recebe a sessão do WordPress.
* A atualização do plugin preserva as funções atuais. Instale o ZIP do portal no WordPress. O arquivo jornada365-standalone.zip é uma aplicação separada para um servidor .NET 10.
* [Guia de implantação, escopos e limites](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/independente.md).

**Standalone edition and WordPress**

* New ASP.NET Core 10 service with React, TypeScript and local Rust/WebAssembly processing. Read-only Graph reports, CSV export and an offline demo.
* Optional, tenant-specific link from WordPress. Existing users and permissions stay in place. The standalone ZIP requires a separate runtime and a dedicated Entra web registration for live access.

= 3.0.4 =
**Gráficos, filtros e relatórios**

* Os anéis de Dispositivos compartilham a mesma linha, mesmo quando a quantidade de itens da legenda varia. Use a legenda ou o segmento correspondente para abrir um filtro disponível.
* Em Grupos, as distribuições por tipo, origem e associação reúnem quantidade e percentual. Os filtros continuam disponíveis.
* A Visão geral alinha as barras de contas e licenças. Para um produto com capacidade conhecida, compara atribuições com licenças habilitadas.
* O portal usa componentes de gráficos em TypeScript e o motor Rust/WebAssembly 1.3.0 para filtros combinados em grandes inventários compatíveis. A alternativa em JavaScript continua disponível.
* Esta versão mantém os escopos da 3.0.3 e a instalação em um único plugin. [Guia técnico](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/avaliacao-3.0.4.md).

**Charts and reports**

* Device rings stay aligned across different legend sizes. Group breakdowns link directly to the underlying rows. The overview compares a single license product with its capacity when available.
* Typed chart components and Rust/WebAssembly 1.3.0 for large, multi-filter tables. No new permissions or server requirements.

= 3.0.3 =
**Portal e relatórios**

* Nova entrada com prévia separada do acesso à conta. O catálogo tem filtros por área e compartilha a busca local em TypeScript com o menu do portal.
* A visão geral destaca licenças e pontos de atenção. Segurança e IA apresenta prioridades de revisão, cobertura por produto no Copilot e distribuição de falhas no Entra.
* Rust e WebAssembly 1.2.0 também ordenam datas ISO em tabelas grandes. O navegador continua usando JavaScript quando necessário.
* O portal carrega os estilos dos relatórios somente após a entrada, restringe o envio das credenciais de Exchange e permite esquecer a última conta no navegador.
* Não há novas permissões, serviços de servidor ou plugins obrigatórios. [Guia da versão](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Portal-Instalar-e-atualizar).

**Portal and reports**

* New public home, interactive examples, profile-aware search, executive overview and clearer AI, Copilot and Entra reports.
* Faster local ISO date sorting with Rust and WebAssembly 1.2.0. JavaScript remains available. Report styles load only in the signed-in workspace.
* Exchange credentials are restricted to mailbox actions. No additional consent, server runtime or companion plugin required.

= 3.0.2 =
**Segurança e IA**

* Consulte o uso do Microsoft 365 Copilot por aplicativo, revise permissões relacionadas à IA e acompanhe alterações do diretório nos últimos sete dias UTC.
* O inventário de identidades de agentes do Entra é opcional e vem desligado. O novo escopo de leitura AgentIdentity.Read.All só é solicitado se o operador habilitar esse módulo. A atualização não concede permissões.
* A página de entrada traz uma prévia com dados fictícios e pesquisa de relatórios. A ordenação numérica de tabelas grandes aproveita o motor Rust/WebAssembly e continua funcionando em JavaScript sem ele.
* A auditoria do WordPress permite filtrar eventos por período e navegar pelo histórico retido. A verificação e o Excel destacam fontes incompletas. A telemetria dos relatórios CSV inclui as transferências e os limites de taxa.
* Guia de implantação e limites das fontes em [Segurança e IA](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Seguranca-e-IA).

**Security and AI**

* Review Copilot usage by app, AI permissions and seven UTC days of Entra directory changes. Agent identity inventory is off by default. Only enabling that module adds the read-only AgentIdentity.Read.All scope to the request.
* The redesigned public page includes sample data and report search. Large numeric tables can use the Rust/WebAssembly engine with a JavaScript fallback.

= 3.0.1 =
English

Every report of version 3.0.0 was reviewed. This version corrects what did not work or could mislead, adds what was missing and asks for no new Microsoft Graph permission.

* Licensing counts every seat. Trials and the Microsoft 365 Developer Program pack were left out of the totals, so an organization with only those products saw zeros. Each number now shows its paid part and each product says why it has its type. Free products, very large self-service trials and ended subscriptions are told apart, and an organization with free products only is told why its totals are zero.
* New: what the licenses cost. An administrator of the tenant records the price of each product, because Microsoft Graph has no price list, and the screen shows the monthly, idle and recoverable cost by product and by account. The prices stay in the settings of the tenant.
* Overlapping licenses are found by comparing the services of the products of the tenant, and no longer by a short list of names.
* New: access profiles for additional people. The administrator chooses the areas each person opens, whether actions and the access log are included, and the last day. The access follows the account in the directory, not the address that was typed. What is outside the profile is refused and recorded.
* New screen, Report check. It runs the reports one at a time and says which are complete, which have limitations and what the others need: a permission, a role or a license. The result can be exported.
* What could not be read no longer looks like good news. A missing role, a missing license and a service that did not answer are told apart, and the number is a dash instead of a zero on the screen, in the charts and in Excel.
* MFA and administrators. Members and guests have separate totals, a person who is Global Administrator twice counts once, and the screen says when the eligible administrators (PIM) could not be read.
* Attack and defense. A control that was not evaluated says why and never appears as safe. Exclusions, trusted locations and authentication strengths are part of the evaluation.
* Service health no longer counts recovered services as degraded, and incidents that wait for an action count as open.
* Devices and applications. Sync, and Restart where Intune supports it, are offered for Android Enterprise. A device without an activity date is no longer called obsolete. The inventory says what the support of the systems asks to be done and opens those devices. Approval rules match the names of the inventory.
* Mailboxes. Actions on more than 200 mailboxes run in parts instead of failing, and each mailbox shows whether its license includes an archive.
* Scores. The Identity Score shows 4, 12 or 24 months, and the Microsoft Secure Score up to 90 days.
* Interface. Every screen follows one design. Numbers are in groups and open the rows they count, chart colors were checked for color blindness, texts have more contrast, and keyboard and phone use were corrected. Printing and saving as PDF bring every column and the whole list, up to 500 rows.
* Excel brings the security screens, the same percentages and warnings as the screen, and the time zone of the dates. The executive summary prints on A4 with one page for each area.
* Sign-in and session. The portal works in several tabs, says why a session ended and ends it when Microsoft refuses the account. A passing failure of Microsoft no longer signs anybody out. Access, session and update checks were reinforced.
* The public page lists only the reports of the modules that are on, the newest ones included. The shortcode, on a page that is not the page of the portal, is now a button that opens it.
* The screens are files of their own, one for each area, loaded only after the sign-in. The public page loads about 480 KB less of scripts (before compression).
* Diagnostics and MCP server. The failures, reports and Microsoft resources of version 3 have names and explanations, and a number that was not informed is no longer a zero.

Português do Brasil

Todos os relatórios da versão 3.0.0 foram revistos. Esta versão corrige o que não funcionava ou podia enganar, acrescenta o que faltava e não pede nenhuma permissão nova do Microsoft Graph.

* O licenciamento conta todos os lugares. Avaliações e o pacote do Microsoft 365 Developer Program ficavam fora dos totais, e uma organização que só tinha esses produtos via tudo zerado. Agora cada número mostra a parte paga e cada produto diz por que tem o tipo que tem. Produtos gratuitos, avaliações enormes de autoatendimento e assinaturas encerradas aparecem separados, e quem só tem produtos gratuitos lê na tela por que os totais são zero.
* Novo: quanto custam as licenças. Um administrador do tenant registra o preço de cada produto, porque o Microsoft Graph não tem tabela de preços, e a tela mostra o custo mensal, o ocioso e o recuperável por produto e por conta. Os preços ficam nas configurações do tenant.
* Licenças sobrepostas são encontradas comparando os serviços dos produtos do tenant, e não mais por uma lista curta de nomes.
* Novo: perfis de acesso para usuários adicionais. O administrador escolhe as áreas que cada pessoa abre, se ela executa ações e vê o registro de acessos, e o último dia. O acesso acompanha a conta no diretório, e não o endereço digitado. O que está fora do perfil é recusado e registrado.
* Nova tela, Verificação dos relatórios. Ela gera os relatórios um a um e diz quais vieram completos, quais têm limitações e o que falta nos outros: uma permissão, uma função ou uma licença. O resultado pode ser exportado.
* O que não pôde ser lido não parece mais boa notícia. Função ausente, licença ausente e serviço que não respondeu aparecem separados, e o número é um traço, e não um zero, na tela, nos gráficos e no Excel.
* MFA e administradores. Membros e convidados têm totais próprios, quem é Global Administrator por dois caminhos conta uma vez, e a tela avisa quando os administradores elegíveis (PIM) não puderam ser lidos.
* Ataque e defesa. Um controle que não foi avaliado diz o motivo e nunca aparece como seguro. Exclusões, locais confiáveis e forças de autenticação entram na avaliação.
* Saúde dos serviços não conta mais como degradado um serviço que já se recuperou, e incidentes que aguardam uma ação contam como abertos.
* Dispositivos e aplicativos. Sincronizar, e Reiniciar onde o Intune permite, são oferecidos para o Android Enterprise. Um dispositivo sem data de atividade não é mais chamado de obsoleto. O inventário diz o que o suporte dos sistemas pede e abre os dispositivos de cada caso. As regras de homologação reconhecem os nomes do inventário.
* Caixas de correio. Ações em mais de 200 caixas são feitas em partes, em vez de falhar, e cada caixa mostra se a licença inclui arquivo morto.
* Pontuações. O Identity Score mostra 4, 12 ou 24 meses, e o Microsoft Secure Score até 90 dias.
* Interface. Todas as telas seguem um só desenho. Os números ficam em grupos e abrem as linhas que contam, as cores dos gráficos foram conferidas para daltonismo, os textos têm mais contraste, e o uso por teclado e no celular foi corrigido. A impressão e o PDF trazem todas as colunas e a lista inteira, até 500 linhas.
* O Excel traz as telas de segurança, os mesmos percentuais e avisos da tela e o fuso horário das datas. O resumo executivo sai em A4, com uma página para cada área.
* Entrada e sessão. O portal funciona em várias abas, diz por que uma sessão terminou e a encerra quando a Microsoft recusa a conta. Uma falha passageira da Microsoft não tira mais ninguém do portal. As verificações de acesso, de sessão e de atualização foram reforçadas.
* A página pública lista só os relatórios dos módulos ligados, inclusive os mais novos. O shortcode, em uma página que não é a do portal, agora é um botão que o abre.
* As telas passaram a ser arquivos próprios, um por área, carregados só depois da entrada. A página pública carrega cerca de 480 KB de scripts a menos (sem compressão).
* Diagnóstico e servidor MCP. As falhas, os relatórios e os recursos da Microsoft da versão 3 têm nome e explicação, e um número que não foi informado não vira mais zero.

= 3.0.0 =
English

* New screen, Attack and defense. It shows how an attacker would reach the data with what is exposed today, as attack paths that close when one link is fixed, and checks 43 controls of Microsoft Entra ID, Conditional Access, applications, Intune, SharePoint and directory synchronization. Each control brings what was found, how an attacker uses it, how to detect it (with a KQL query for Microsoft Sentinel), how to fix it and its MITRE ATT&CK techniques.
* Sign-in telemetry: failures and lockouts by day, legacy protocols and addresses that try many accounts (password spraying).
* New screen, Incidents and alerts: Microsoft Defender XDR incidents by severity, owner and age, alerts by product and technique, attack simulations and the people who fall for them again.
* New screen, Service health: Microsoft 365 services and open issues, Apple certificates and tokens of Intune by expiry date, Windows LAPS coverage, protections of the directory synchronization and the sharing settings of SharePoint and OneDrive.
* The analysis runs in the browser, in an engine written in Rust and compiled to WebAssembly. The tenant data is not sent anywhere to be analyzed.
* Eight new read-only permissions. The app of a tenant that is already connected changes only after an administrator confirms it in the portal: a dialog lists each permission and what it unlocks. Without them, everything that worked keeps working.
* Signing in no longer asks Microsoft for each permission by name, so a new version never stops at Microsoft a person who is not an administrator.
* Every report shows what its collection cost: calls to Microsoft Graph, pauses asked by Microsoft, volume and time.
* The history of Microsoft Secure Score is a line chart with a scale. Charts, colors and the overview were refined, and every new screen works on a phone and in the dark theme.
* The diagnostics plugin and the MCP server are now part of this project and are published in the same release.

Português do Brasil

* Nova tela, Ataque e defesa. Mostra como um invasor chegaria aos dados com o que está exposto hoje, em caminhos de ataque que se fecham quando um elo é corrigido, e confere 43 controles do Microsoft Entra ID, Acesso Condicional, aplicativos, Intune, SharePoint e sincronização do diretório. Cada controle traz o que foi encontrado, como um invasor usa, como detectar (com consulta KQL para o Microsoft Sentinel), como corrigir e as técnicas do MITRE ATT&CK.
* Telemetria de entradas: falhas e bloqueios por dia, protocolos legados e endereços que tentam muitas contas (pulverização de senhas).
* Nova tela, Incidentes e alertas: incidentes do Microsoft Defender XDR por severidade, responsável e idade, alertas por produto e técnica, simulações de ataque e quem reincide.
* Nova tela, Saúde dos serviços: serviços do Microsoft 365 e avisos em aberto, certificados e tokens da Apple no Intune por vencimento, cobertura do Windows LAPS, proteções da sincronização do diretório e compartilhamento do SharePoint e do OneDrive.
* A análise roda no navegador, em um motor escrito em Rust e compilado para WebAssembly. Os dados do tenant não são enviados a nenhum lugar para serem analisados.
* Oito novas permissões, todas de leitura. O aplicativo de um tenant já conectado só muda depois que um administrador confirma no portal: uma janela lista cada permissão e o que ela libera. Sem elas, tudo o que já funcionava continua funcionando.
* A entrada não pede mais cada permissão pelo nome à Microsoft, então uma versão nova nunca barra na Microsoft quem não é administrador.
* Todo relatório mostra quanto custou a coleta: chamadas ao Microsoft Graph, pausas pedidas pela Microsoft, volume e tempo.
* O histórico do Microsoft Secure Score é um gráfico de linha com escala. Gráficos, cores e a visão geral foram refinados, e todas as telas novas funcionam no celular e no tema escuro.
* O plugin de diagnóstico e o servidor MCP agora fazem parte deste projeto e são publicados no mesmo lançamento.

= 2.1.0 =
English

* Security update, recommended for every installation. The portal works only with the app registered for each tenant and removes credentials and addresses it did not create when that app is updated. The Overview warns when it finds them.
* Large tenants need much less server memory. If the host stops a report, the screen says why. A finished report stays on the server until the browser confirms that it arrived.
* A lost connection no longer repeats a remote action, discards a result or ends the connection of a tenant by code.
* Corrected numbers. Inactivity uses the last successful sign-in. Administrators include eligible accounts and members of groups. Paid license totals leave out free and capacity products. Legacy authentication counts as blocked only when everyone is covered. Information that could not be read appears as unavailable, never as secure.
* New information: end dates of subscriptions and trials, licenses assigned directly or by a group with their errors, applications that have access without a user, and locations of Conditional Access policies.
* Search finds the text shown on the screen. Names, versions and numbers are sorted as people read them. Changing the language keeps search, order and page. The page keeps responding while Excel and CSV files are created, and their names carry the local date.
* Risk levels, detections and the state of invitations appear in words instead of the codes used by Microsoft.
* WordPress: updates from the Plugins screen with a verified download, checks for scheduled tasks and portal tables in Diagnostics, and a message when a setting is refused.

Português do Brasil

* Atualização de segurança, recomendada para todas as instalações. O portal trabalha somente com o aplicativo registrado para cada tenant e, ao atualizar esse aplicativo, remove credenciais e endereços que ele não criou. A Visão geral avisa quando os encontra.
* Tenants grandes exigem muito menos memória do servidor. Se a hospedagem interromper um relatório, a tela informa o motivo. O relatório pronto fica no servidor até o navegador confirmar o recebimento.
* Uma queda de conexão não repete mais uma ação remota, não descarta o resultado e não encerra a conexão de um tenant por código.
* Números corrigidos. A inatividade usa o último login bem-sucedido. Os administradores incluem contas elegíveis e membros de grupos. O total de licenças pagas exclui produtos gratuitos e de capacidade. A autenticação legada só aparece como bloqueada quando todos estão cobertos. A informação que não pôde ser lida aparece como indisponível, nunca como segura.
* Novas informações: fim de assinaturas e avaliações, licenças atribuídas diretamente ou por grupo com os erros de cada uma, aplicativos com acesso sem usuário e locais das políticas de Acesso Condicional.
* A busca encontra o texto que aparece na tela. Nomes, versões e números seguem a ordem de leitura. Trocar o idioma mantém busca, ordem e página. A página continua respondendo enquanto o Excel e o CSV são gerados, e o nome do arquivo usa a data local.
* Os níveis de risco, as detecções e a situação dos convites aparecem por extenso, em vez dos códigos usados pela Microsoft.
* WordPress: atualização pela tela de Plugins com download verificado, conferência de tarefas agendadas e das tabelas do portal no Diagnóstico e aviso quando uma configuração é recusada.

= 2.0.0 =
English

* The Overview opens with the blue glass banner. Its toolbar brings together paid seat assignments, the generation time and Excel export. The directory, Conditional Access and license charts link to their reports and adapt to narrow screens.
* The Intune device count now accepts the documented Graph response wrapper and distinguishes a measured zero from an unavailable count.
* The public portal provides a landscape link preview. WordPress site owners can customize it with the portal page’s featured image.

Português do Brasil

* A Visão geral ganhou o banner com barras de vidro azuis. A faixa de indicadores reúne as licenças pagas atribuídas, a hora da consulta e a exportação para Excel. Os gráficos de identidade, Acesso Condicional e licenças levam aos relatórios detalhados e se adaptam ao celular.
* A contagem de dispositivos do Intune também reconhece o formato de resposta documentado pelo Graph e distingue zero dispositivos de uma contagem indisponível.
* O link público do portal ganhou uma prévia horizontal. Quem hospeda o WordPress pode personalizá-la com a imagem destacada da página.

= 1.9.0 =
English

* Open the groups inventory as soon as the directory pages arrive. Request member and owner counts for one group or the entire inventory when needed. Interrupted reads with saved pages can resume from My reports.
* Endpoint Analytics reads the current summary, dated measurements and comparison baselines independently. If a baseline list omits its scores, the portal can read the reference and its categories by ID.
* Identity Score and its Excel report cover the current UTC month and the three preceding months, with measured points and percentages.
* Microsoft 365 adoption compares active users with the users licensed for each service. The sign-in page includes a responsive layout and keyboard-accessible controls.

Português do Brasil

* Abra o inventário de grupos assim que as páginas do diretório chegarem. Consulte membros e proprietários de um grupo ou solicite a contagem completa quando precisar. Leituras interrompidas com páginas salvas podem ser retomadas em Meus relatórios.
* O Endpoint Analytics consulta separadamente o resumo atual, as medições datadas e as referências de comparação. Quando a lista de referências omite os valores, o portal pode buscar a referência e suas categorias pelo identificador.
* O Identity Score e o Excel exibem o mês atual em UTC e os três anteriores, com os pontos e percentuais medidos.
* A adoção do Microsoft 365 compara os usuários ativos com os licenciados de cada serviço. A página de login tem um novo layout responsivo e controles acessíveis por teclado.

= 1.8.0 =
English

* Filter Intune applications and catalog assignments by platform and review deployment targets in plain language. Discovered applications show the evidence used for approval.
* If Intune cannot return the current Endpoint Analytics overview, the portal looks for the latest dated historical measurement and explains access or collection requirements.
* Restore earlier Entra Identity Score observations from tenant-tagged CSV files as well as portal JSON archives. The coverage note identifies gaps in the selected period.
* User account charts and the license ranking now adapt to the report width. Report searches reuse results in the current tab and show progress during service throttling.

Português do Brasil

* Filtre aplicativos e atribuições do Intune por plataforma e consulte os destinos da implantação em linguagem simples. Aplicativos descobertos mostram o critério de homologação.
* Quando o Intune não fornece o resumo atual do Endpoint Analytics, o portal consulta a medição histórica mais recente com a data e explica os requisitos de acesso ou coleta.
* Recupere medições anteriores do Identity Score por CSV com o ID do tenant ou por arquivos JSON do portal. O relatório indica a cobertura e as lacunas no período selecionado.
* Os gráficos de contas e o ranking de licenças se adaptam à largura do relatório. As pesquisas reaproveitam resultados na aba e o portal indica o progresso durante pausas do serviço.

= 1.7.0 =
English

* Explore device experience scores from Microsoft Intune Endpoint Analytics. Review available measurements and open individual devices for details.
* Identity Score opens on a 24-month calendar, with exact points, source coverage and visible gaps. Combine earlier tenant archives or enable daily WP-Cron collection on an authorized multi-tenant installation.
* Find reports by name or section in the sidebar. Updated report headers, charts and responsive typography improve readability across screen sizes.
* The public sign-in page opens directly on the form. Switching email addresses restores the sign-in action.

Português do Brasil

* Consulte a experiência dos dispositivos no Microsoft Intune Endpoint Analytics e abra os detalhes das medições disponíveis por dispositivo.
* O Identity Score abre em 24 meses e mostra pontos, fontes e lacunas. É possível combinar arquivos anteriores do tenant ou ativar a coleta diária por WP-Cron em uma instalação multitenant autorizada.
* Localize relatórios pelo nome ou pela seção no menu. Cabeçalhos, gráficos e indicadores se adaptam à largura da tela.
* A página pública abre diretamente no formulário. Trocar de e-mail volta a habilitar o botão de entrada.

= 1.6.0 =
English

* Overview charts compare directory accounts, Conditional Access policy states and the most assigned paid licenses. Open the underlying report or check source availability and collection times.
* The tenant header checks Microsoft Entra branding by locale. Settings shows its source and lets an authorized tenant administrator set a private fallback image.
* Organizations can opt in to retain actual monthly Identity Score measurements for 24 months. Each authorized report collects the available observations. A separate company-run collector supports unattended collection.
* Report headers, tables and charts use a quieter palette. Storage figures use the same type and baseline as counts. Mailbox quota indicators now filter the matching mailboxes by exact quota state.

Português do Brasil

* A Visão geral compara contas do diretório, políticas de Acesso Condicional e produtos pagos com mais atribuições. Cada gráfico dá acesso ao relatório, com horários e disponibilidade das fontes.
* O cabeçalho consulta a marca do Entra no idioma da sessão. Em Configurações é possível conferir sua origem e cadastrar uma imagem alternativa como administrador autorizado do tenant.
* Cada empresa pode ativar a retenção de medições mensais reais do Identity Score por até 24 meses. A coleta ocorre ao gerar o relatório. Um coletor separado permite agendamento pela empresa.
* Os relatórios têm uma nova paleta e escala tipográfica consistente. Volumes de armazenamento e contagens ficam alinhados. Os indicadores de cota abrem as caixas de correio correspondentes ao estado selecionado.

= 1.5.0 =
English

* My reports now offers a report picker and shows delivered results separately from requests awaiting attention. Results appear as background queries finish.
* The tenant header loads the organization's Microsoft Entra branding when available and uses initials as a fallback.
* Identity Score shows points, percentage and monthly observations for periods up to 24 months. Import and export the tenant's history file locally to extend coverage across visits.
* Report access messages explain relevant permissions, roles and licenses. The Risk report distinguishes unavailable data from confirmed counts.
* Reused date and storage-size formatters reduce repeated work in table rendering. CSV and Excel apply the search text even when a download starts immediately after typing.

Português do Brasil

* Em Meus relatórios, escolha o que consultar e acompanhe separadamente os resultados entregues e as consultas pendentes. Um resultado aparece assim que a consulta termina.
* O cabeçalho exibe a marca da organização configurada no Microsoft Entra quando disponível. As iniciais continuam como alternativa.
* O Identity Score mostra pontos, percentual e evolução mensal em períodos de até 24 meses. Salve e importe o arquivo de histórico do tenant para ampliar a cobertura entre consultas.
* As mensagens de acesso explicam permissões, funções e licenças pertinentes. O relatório de Risco distingue dados indisponíveis de contagens confirmadas.
* A interface reutiliza a formatação de datas e volumes de armazenamento. CSV e Excel consideram o texto da pesquisa mesmo quando a exportação começa logo após digitar.

= 1.4.1 =
English

* Find Identity Score directly below Secure Score, including after an upgrade. Open the entry to review the score or see which configuration or consent is needed.
* Compare aligned metric cards across reports. Managed apps uses the full summary row and puts assignments and device failures in the first columns.
* Use the browser's Back and Forward buttons between reports and jump to a section in tenant settings. The header gives more space to the organization name.
* OneDrive quota health uses only accounts with a known quota. The chart identifies accounts without a measurement.

Português do Brasil

* O Identity Score aparece logo abaixo de Secure Score, inclusive após uma atualização. Abra o item para consultar a pontuação ou conferir a configuração ou o consentimento necessário.
* Os indicadores ficaram alinhados nos relatórios. Em Apps gerenciados, os cartões ocupam a largura do painel e as primeiras colunas dão acesso às atribuições e aos dispositivos com falha.
* Os botões Voltar e Avançar do navegador percorrem os relatórios. Em Configurações, é possível ir diretamente à seção desejada. O cabeçalho dá mais espaço ao nome da organização.
* O indicador de cotas do OneDrive considera apenas as contas com medição. O gráfico identifica as contas sem cota informada.

= 1.4.0 =
English

* Inspect Intune application assignments, failure counts and affected devices, and open policy details for a noncompliant device. Filter the device inventory by OS release and build.
* Identity Score shows the dated Microsoft Entra score and recommendations. This optional module requires DirectoryRecommendations.Read.All and uses Microsoft Graph beta.
* Filter the portal audit by date, actor and action, load earlier events and export the selection.
* Collapse or expand the navigation, reach the last columns of wide reports, and compare charts using consistent percentages.

Português do Brasil

* Consulte atribuições de aplicativos, falhas e dispositivos afetados no Intune. Abra os detalhes de um dispositivo não conforme e filtre o inventário por versão e build do sistema.
* O Identity Score reúne a pontuação por data e as recomendações do Microsoft Entra. O módulo opcional usa DirectoryRecommendations.Read.All e o Microsoft Graph beta.
* Filtre a auditoria do portal por data, ator e ação, carregue eventos anteriores e exporte a seleção.
* Recolha ou expanda a navegação, acesse as últimas colunas de relatórios largos e compare gráficos com percentuais consistentes.

= 1.3.0 =
English

* Resume, open or discard your own report jobs from My reports.
* Review application secret and certificate renewals in 7-, 30- and 90-day windows. Credentials without an expiration date are shown separately.
* Executive Excel workbooks include linked summaries and data sheets, a filterable findings and warnings register and native charts. CSV uses the selected locale.
* The GitHub README includes English and Brazilian Portuguese instructions, screenshots and example workbooks. The hosted portal is free and companies can customize and host the open-source plugin.

Português do Brasil

* Em Meus relatórios, retome consultas da sua sessão, abra resultados prontos ou descarte trabalhos de leitura.
* Revise vencimentos de segredos e certificados por aplicação e por objeto em janelas de 7, 30 e 90 dias. Credenciais sem data de validade têm uma categoria própria.
* O Excel executivo reúne as observações e falhas de coleta em uma aba filtrável, com links entre capa, resumo e detalhes. O CSV usa os separadores do idioma escolhido.
* Documentação em inglês e português brasileiro, com capturas da mesma tela nos dois idiomas e instruções para usar o serviço gratuito ou personalizar uma instalação própria.

= 1.2.3 =
* Recupera falhas temporárias ao iniciar um relatório e retoma leituras paginadas do Graph a partir do progresso salvo.
* Mostra quando os dados foram gerados, preserva a tabela em caso de falha na atualização e mantém o botão de limpar filtros visível no celular.
* Permite ordenar pelo teclado e informa a direção da ordenação aos leitores de tela.
* Usa os salts do WordPress em hospedagens que os mantêm no banco. Nessas instalações, pode ser necessário entrar novamente após atualizar.
* A distribuição inclui um instalador do portal publicado nos lançamentos do GitHub.

= 1.2.2 =
* Relatórios com chamadas de leitura limitadas por etapa, retomada após limites da Microsoft e consultas complementares mais seletivas.
* Tempo de espera e recuperação de erro na interface, com cancelamento da espera e melhorias para tabelas em telas menores.
* Login corporativo opcional, associado ao diretório Microsoft Entra da empresa, com texto de botão e atalho de entrada ajustáveis.
* Página inicial identifica o projeto como código aberto e inclui o link para o repositório.

= 1.2.1 =
* Distribuição pública baseada no Tenant Jornada365 1.2.0, com login pelo aplicativo de cada tenant, relatórios, ações delegadas e Excel executivo.
* Verifica o emissor da chave de assinatura de tokens Entra ID.
* Evita dependências de branding do site de origem em novas instalações.
* Reforça o escape de texto semelhante a fórmulas em CSV, inclusive com prefixos Unicode e caracteres de controle.

= 1.2.0 =
* Novo modelo por tenant: o app "Tenant Jornada365" é criado dentro do tenant de cada cliente (single-tenant, aplicativo de página única, sem segredo e sem certificado). O portal não usa mais nenhum aplicativo no tenant da Jornada 365.
* Assistente "Conectar o tenant" no próprio portal: código da Microsoft (Microsoft Graph Command Line Tools, só Application.ReadWrite.All + DelegatedPermissionGrant.ReadWrite.All), entrada pelo navegador ou criação manual; cria o registro, o aplicativo empresarial e a aprovação delegada para a organização, espera a Microsoft publicar o app e entra.
* Login com código de autorização + PKCE resgatado no navegador; tokens só na aba (sessionStorage), enviados a cada chamada e conferidos no servidor (audiência, tenant, usuário, app, escopos, validade) — nunca armazenados. Renovação silenciosa quando o token expira, inclusive no meio de um relatório.
* Descoberta do tenant pelo e-mail (metadados OpenID públicos); contas pessoais e domínios sem tenant explicados na hora.
* Proteções: nonce do ID token amarrado a um cookie de uso único (também no servidor), app de outro diretório nunca é vinculado, troca do app registrado só por quem gerencia aplicativos no tenant.
* Aviso "Atualizar o aplicativo" quando uma versão ou módulo pede permissões novas; páginas de diagnóstico para tenant não conectado, app diferente, app de outro diretório e app excluído.
* wp-admin: Assistente do modelo por tenant (link de conexão, retorno SPA, escopos, tenants conectados, teste de conexão com a Microsoft) e "Esquecer o aplicativo anterior" (remove Client ID, certificado e secret do modelo antigo).

= 1.1.0 =
* Console executivo: cabeçalho com indicador de saúde em anel em cada relatório, gráficos de rosca e barras que filtram a tabela, indicadores com % do total, Visão geral por área e botão "Excel executivo" no topo.
* Contas inativas: quem nunca fez login só conta se a conta foi criada antes do período; faixa de inatividade, logins interativo/não interativo, dias desde a criação, licença paga, último sync do AD e ação recomendada por conta. Sem Entra ID P1/P2 nenhuma conta é marcada como inativa (o dado de login não existe) e o relatório explica o motivo.
* Exportação completa: todos os campos lidos pelo servidor vão para o Excel/CSV em todos os relatórios (inclusive "Dispositivos com o app", agora com conformidade, propriedade e tipo de registro legíveis e filtros).
* Excel com o logo da Jornada 365, capa do relatório executivo (indicadores por área, pontos de atenção, índice), destaques por gravidade, distribuições automáticas com gráficos e uma planilha por tabela.

= 1.0.0 =
Primeira versão de produção. Consolida as versões de pré-produção e acrescenta:
* Soluções, não só relatórios: Ações em dispositivos (sincronizar, reiniciar, verificação rápida/completa e atualização do Microsoft Defender) por plataforma, em 1 ou vários dispositivos, com elegibilidade conforme a documentação da Microsoft (reinício: Windows, macOS, iOS/iPadOS supervisionado e Android corporativo; Defender: Windows) e ações direto no detalhe do dispositivo.
* Plataformas sempre visíveis (Windows, macOS, iOS/iPadOS, Android, Linux) nos filtros de Dispositivos e de Ações; dispositivos do Intune sem ID do Entra (Android dedicado/AOSP) passam a aparecer; diagnóstico claro quando o Intune não devolve dispositivos (licença, permissão ou registro).
* Arquivamento: ativar ou desativar o arquivo morto (confirmação digitada, exigida também pelo servidor), expansão automática, sincronização imediata (Managed Folder Assistant), correção automática de arquivo desativado há mais de 30 dias, "Resolver agora" nas caixas lotadas e scripts PowerShell por operação.
* Nomes reais nos relatórios de uso: um clique (Global Administrator) altera a configuração de privacidade dos relatórios do tenant pela Microsoft Graph; reversível em Configurações → Privacidade dos relatórios.
* Excel nativo (sem CDN): resumo com indicadores e gráficos, tabela do Excel com filtros, cores por status e barras de dados; Relatório executivo com várias áreas em uma pasta de trabalho. CSP restrita ao próprio site.
* Interface refinada (painéis, indicadores, seletor de ações, estados vazios, banners) em claro/escuro e celular; PT-BR, ES e EN.
* Segurança: cada capacidade de ação pede só o próprio escopo delegado (Intune, Exchange, relatórios); nova permissão delegada ReportSettings.ReadWrite.All (aprovação única pelo administrador).
* Ações destrutivas ou irreversíveis (reiniciar, verificação completa, desativar arquivo, expansão automática) exigem no servidor a confirmação vinculada à seleção; a licença da expansão automática é conferida pelo servidor antes de cada caixa; o claim scp do token delegado é verificado ao autorizar; limites por execução (1.000 dispositivos, 200 caixas) recusados em vez de truncados.

== Upgrade Notice ==
= 1.2.0 =
Modelo por tenant: cada cliente conecta o próprio tenant e o app é criado no tenant dele. Envie o zip e escolha "Substituir a atual pela enviada". Depois: Assistente → "Esquecer o aplicativo anterior" e exclua o registro antigo no Entra ID do tenant da Jornada 365. Tenants que aprovaram o app antigo conectam de novo pelo portal (1 minuto).

= 1.1.0 =
Interface executiva e Excel com logo. Envie o zip e escolha "Substituir a atual pela enviada"; não há nova permissão.

= 1.0.0 =
Primeira versão de produção. Ao enviar sobre uma versão 2.x, escolha "Substituir a atual pela enviada"; depois, wp-admin → Tenant Jornada365 → Assistente → Atualizar o aplicativo (nova permissão delegada ReportSettings.ReadWrite.All).
