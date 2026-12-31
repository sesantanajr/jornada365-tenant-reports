![Jornada 365 · Tenant Reports for Microsoft 365, Entra ID and Intune](docs/assets/capa-tenant-reports.webp)

# Jornada 365 Tenant Reports

[**Abrir o portal**](https://tenant.jornada365.cloud/) · [Português do Brasil](#português-do-brasil) · [English](#english) · [Wiki](https://github.com/sesantanajr/jornada365-tenant-reports/wiki) · [WordPress ZIP](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-portal.zip) · [.NET 10 ZIP](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-standalone.zip) · [Releases](https://github.com/sesantanajr/jornada365-tenant-reports/releases)

**3.0.5** · Microsoft 365, Entra ID, Intune, Defender XDR & Copilot

**WordPress é a instalação principal.** O [plugin 3.0.5](https://github.com/sesantanajr/jornada365-tenant-reports/releases/download/v3.0.5/jornada365-tenant-portal.zip) mantém o login por organização, os perfis de acesso, os relatórios, o Excel executivo e as ações administrativas. A busca e os gráficos em TypeScript e o motor Rust/WebAssembly já vêm compilados no ZIP. Não é preciso instalar .NET, Rust ou Node.js na hospedagem. [Como implantar e validar no WordPress](docs/wordpress-3.0.5.md)

[![Portal WordPress 3.0.5 com a empresa fictícia Northwind Traders e os indicadores do Microsoft 365](docs/assets/wordpress-305.webp)](docs/assets/wordpress-305.webp)

**WordPress is the primary installation.** Install the WordPress ZIP or use the hosted portal. The plugin includes prebuilt TypeScript charts, search and the Rust/WebAssembly engine. All screenshots show a fictional organization.

<details>
<summary>Servidor .NET opcional · Optional standalone server</summary>

O [servidor separado](docs/independente.md) executa 23 relatórios de leitura para um diretório por instância. Sua interface React em português requer a aplicação ASP.NET Core 10. O plugin funciona normalmente com o campo de integração vazio. [Código e testes](standalone/README.md)

The optional ASP.NET Core 10 server provides 23 read-only reports in Brazilian Portuguese. Run `dotnet Jornada365.dll --demo` for a local tour. It uses its own authentication and does not replace the WordPress installation.

[![Edição independente com uma organização fictícia](docs/assets/standalone-305.webp)](docs/assets/standalone-305.webp)
</details>

| [Segurança de IA](#segurança-e-ia) | [Uso do Copilot](docs/assets/copilot-pt-br.webp) | [Alterações no Entra](docs/assets/changes-pt-br.webp) |
| --- | --- | --- |
| [![Revisão de permissões](docs/assets/aigov-pt-br.webp)](docs/assets/aigov-pt-br.webp) | [![Adoção de 28 dias](docs/assets/copilot-pt-br.webp)](docs/assets/copilot-pt-br.webp) | [![Auditoria do diretório](docs/assets/changes-pt-br.webp)](docs/assets/changes-pt-br.webp) |

## English

**WordPress 3.0.5** · Automatic updates use the same plugin archive. Leave the optional instance mapping empty to keep all reports in WordPress.

**Optional hosting** · [Download the standalone server](https://github.com/sesantanajr/jornada365-tenant-reports/releases/download/v3.0.5/jornada365-standalone.zip) and extract it on a machine with ASP.NET Core Runtime 10. Real connections require a dedicated HTTPS origin, a separate Entra Web registration, an explicit reader list and delegated permissions. The WordPress plugin can link each organization to its own instance without forwarding tokens. The report descriptions below refer to WordPress.

**WordPress charts** · Aligned device charts, filterable group distributions and a [tenant overview](docs/assets/overview-en.webp) that shows actual license utilization when one product is available. The new TypeScript charts share data with Excel. Rust 1.3.0 accelerates multi-filter changes in large inventories. [How it works](docs/avaliacao-3.0.4.md)

![Aligned device charts with platform, operating system support and version breakdowns](docs/assets/devices-charts-en.webp)

### Security and AI

- **[AI security](docs/assets/aigov-en.webp)** groups delegated and application permissions on Microsoft Graph. Review grants, sharing settings and optional Entra agent identities. A grant alone cannot establish actual use.
- **[Copilot usage](docs/assets/copilot-en.webp)** compares active and enabled users across 28 days. The overall count comes from Microsoft because individual apps overlap.
- **[Changes in Entra](docs/assets/changes-en.webp)** groups seven UTC calendar days of directory audit events by day, operation, category and outcome. No actor or target details are kept in this report.

The new [sign-in page](docs/assets/public-entry-en.webp) lets visitors search the available reports and explore sample figures before signing in. A TypeScript search module recognizes common abbreviations. Rust and WebAssembly can sort large numeric and ISO date columns locally. [Performance measurements](docs/desempenho.md) · [Release details](docs/avaliacao-3.0.4.md)

### Use the free portal

Open the hosted portal and select **Continue with Microsoft**. On first use, an authorized administrator connects the organization's Microsoft Entra directory and reviews the requested permissions. After setup, people with an allowed role can sign in with their work accounts. Access to individual Microsoft services depends on the organization's licenses and delegated permissions. [Open the portal in English](https://tenant.jornada365.cloud/?lang=en)

### Overview

The banner shows the share of license seats that are assigned and when the summary was generated. Below it are the size of the tenant, what needs attention first and three charts: directory accounts, Conditional Access policy states and the most assigned products. Select a number or a part of a chart to open the rows it counts. The overview links to the AI reports available to your profile, incident response and service health. Expand the collection times to check each source.

When sharing your own installation, set a featured image on the WordPress portal page to customize its link preview. A built-in 1200 × 627 image is available by default.

![Executive Overview showing directory accounts, policy states and the five most assigned products in a fictional tenant.](docs/assets/overview-en.webp)

For the logo beside the company name, open **Settings** in the signed-in portal. The organization logo panel shows the image source and lets a tenant administrator configure a fallback. The portal operator's branding is configured separately in WordPress.

### Attack and defense

**Security and AI → Attack and defense** reads the tenant from both sides. It checks 43 controls across Microsoft Entra ID, Conditional Access, applications, Intune, SharePoint, directory synchronization and Microsoft Defender XDR, and models 8 attack paths: how an intruder would reach the data with what is exposed today. A path exists only while every link is open, so fixing one control closes it.

![Attack and defense in a fictional tenant: the score, the totals and the first three of the five open attack paths, with the controls behind each step.](docs/assets/posture-en.webp)

Open a failed control to see what was found, how an attacker uses it, how to detect it (with a KQL query for Microsoft Sentinel), how to fix it and its MITRE ATT&CK techniques. Below the controls, the screen maps the techniques by tactic and shows sign-in telemetry for the last 7 days: invalid passwords and lockouts by day, the applications targeted most and the addresses that tried many accounts (password spraying).

The analysis runs in your browser, in an engine written in Rust and compiled to WebAssembly. The tenant data is not sent anywhere to be analyzed. The screen only reads configuration: it does not test passwords, send phishing or change anything. [How to read the screen, with every control](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Ataque-e-defesa)

### Incidents, alerts and service health

**Security and AI → Incidents and alerts** shows the Microsoft Defender XDR queue from above: open incidents by severity, owner and age, alerts by day, product and MITRE ATT&CK technique, and attack simulations with the people who fall for them again. [Preview Incidents and alerts](docs/assets/defender-en.webp)

**General → Service health** shows the Microsoft 365 services and open advisories, and the parts of a tenant that fail silently: the Apple push certificate and tokens in Intune by expiry date, Windows LAPS coverage, the protections of directory synchronization and the sharing settings of SharePoint and OneDrive. [Preview Service health](docs/assets/health-en.webp)

### Licenses and cost

**Licenses & usage → Licensing** answers what was bought, what is in use, what can be recovered and what needs attention. Seats of trials and of the Microsoft 365 Developer Program count too, with the paid part beside each total. Microsoft Graph has no price list, so an administrator of the tenant records what the organization pays for each product. The screen then shows the monthly cost, the cost of idle seats and the amount that can be recovered, by product and by account. [How seats and costs are counted (Portuguese)](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Licencas-e-custo)

![Licensing screen of a fictional tenant with four groups of numbers and the monthly, idle and recoverable cost.](docs/assets/licensing-en.webp)

### Report check

**General → Report check** runs every report of your profile again, one at a time, and says what Microsoft delivered: everything, a part or nothing. Each line names what is missing: a permission, a role or a license. Use it after connecting a tenant or when a number looks wrong. [Preview the report check](docs/assets/report-check-en.webp) · [What each state means (Portuguese)](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Verificacao-dos-relatorios)

### Access for additional people

People with an accepted Microsoft Entra role sign in with full access. For anyone else, such as audit, support or a guest, an administrator grants an access profile in **Settings**: the areas the person opens, whether actions and the access log are included, and the last day. The access follows the account in the directory, and the portal refuses and records what is outside the profile. The profile limits the portal only: what each person can read still depends on their Microsoft Entra roles. [Preview the access profiles](docs/assets/access-profiles-en.webp) · [Guide (Portuguese)](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Acesso-adicional)

### New permissions are asked inside the portal

Version 3.0.5 of the WordPress plugin keeps existing permissions by default. Only the optional Entra agent identity module adds `AgentIdentity.Read.All` for administrator review. Version 3.0.0 reads eight more signals than the versions before it, all read-only. The app that already exists in a connected tenant does not change by itself. After sign-in, a dialog lists each new permission and what it unlocks. An administrator selects **Apply now**; anyone else sees who can apply and can copy a link for that person. Until then, everything that worked keeps working, and nobody is stopped at sign-in. [Every permission and its purpose](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Permissoes)

![Example of the permissions requested for the enabled modules, what each one unlocks and the Apply now button.](docs/assets/permissions-en.webp)

### What you can manage

The Users report places account status and directory origin side by side, with an eight-product license ranking below. Select a product to filter the account table and export the matching rows. [Preview the Users report](docs/assets/users-en.webp)

**Device experience.** Open **Devices & apps → Device experience score** for the Intune Endpoint Analytics score (0–100), category scores and comparison baselines. Open the device list to find individual machines with poor scores or insufficient data. [Device experience guide and screenshot](docs/device-experience-score.md)

**Application approval.** Discovered apps show the rule or deployment that supports their approval. Intune catalog matches consider platform, product identity and included required or available assignments. A configurable rule recognizes specific Windows components reported with a Microsoft publisher. On iOS/iPadOS, compare discovered software with catalog entries. Registration type, ownership and collection affect which installations Intune can see. [Approval rules and iOS coverage](docs/discovered-apps.md#english)

| Area | What the portal helps you do |
| --- | --- |
| Identity and security | Review users, guests, inactive accounts, MFA, privileged roles, Conditional Access and Secure Score. Administrators include eligible accounts and members of groups that hold a role. |
| Attack and defense | See the open attack paths and the failed controls, from most to least severe, each with evidence, detection, fix, KQL and MITRE ATT&CK techniques. Follow password spraying in the sign-in telemetry. |
| Incidents and alerts | Follow the Microsoft Defender XDR queue: open, high-severity, unassigned and stale incidents, alerts by product and technique, attack simulations and repeat offenders. |
| Service health | Find degraded Microsoft 365 services, Apple tokens about to expire in Intune, Windows LAPS coverage, synchronization protections and external sharing settings. |
| Applications and credentials | Inspect OAuth consents and plan secret and certificate renewals. See upcoming expirations in three windows and identify objects with no credential of the same type active beyond 90 days. Review the applications that read or change data without a signed-in user. |
| Licenses and cost | See the seats of every product, paid or trial, products over the limit, licenses assigned directly or by a group, assignment errors and end dates. Record your prices to see the monthly, idle and recoverable cost. |
| Microsoft 365 and devices | Review groups, service usage, mailbox quotas, OneDrive, SharePoint and Intune inventory. |
| Groups | Search the inventory immediately after directory enumeration. Open one group for member and owner counts, or request counts for every group to filter and export them together. |
| Microsoft 365 adoption | Compare activity by service within the chosen period and open the underlying users. Each service shows its own licensed population. [Calculation and example](docs/usage-and-adoption.md) |
| My reports | Choose a report, reopen a result in this tab, or resume an interrupted request. An empty queue means there is nothing waiting for your attention. Export a result to keep it after you close or reload the tab. |
| Devices and compliance | Filter by OS release and build. Open a noncompliant device to inspect the policy and settings reported by Intune. |
| Intune app deployments | Inspect required, available and uninstall assignments, included and excluded groups, failure counts and affected devices. Discovered software has its own inventory. |
| Identity Score | Compare the latest measured score of each month over 4, 12 or 24 months. See earned points, available points and the percentage for each observation. |
| Portal audit | Combine date, actor and action filters across the retention period. Load older events to include them in search and exports. |
| Identity Protection | Review risky users and recent detections independently. If Microsoft denies one source, the portal explains its access requirements and shows the other source when available. |
| Report check | Run every report of your profile and see which came complete, which have limitations and what the others need. |
| Additional access | Give people without an administrative role a profile with areas, actions, access log and last day. |
| Delegated operations | Run supported Intune device actions and Exchange mailbox archive operations with the signed-in account's permissions. |
| Telemetry of each report | Open **Telemetry of this query** at the end of a screen to see what the collection cost: calls to Microsoft Graph, pages and data received, response time, pauses asked by Microsoft (429) and failed calls. |
| Excel and CSV | Export a table or build an executive workbook with linked summaries, native Excel charts and filterable data sheets. **Findings and warnings** collects items that need attention, including sections that could not be retrieved. |

**Enabling Identity Score.** Open **Security and AI → Identity Score**, or append `#identityscore` to your portal URL. The menu entry appears even if the module is disabled. To enable it, a WordPress administrator selects **Identity Score (Microsoft Entra)** under **Tenant Jornada365 → Settings → Report modules** and saves. If consent is pending, an authorized tenant administrator can select **Update the app** on a per-tenant installation. On a multi-tenant installation, the operator first updates the app registration in the WordPress setup assistant, then the tenant administrator selects **Approve now**. Readers can copy the appropriate link for their administrator. Once the app has the read-only `DirectoryRecommendations.Read.All` permission, accounts with access can view the score, measurement date and maximum points for that day. [Open Identity Score](https://tenant.jornada365.cloud/?lang=en#identityscore) · [Graph score history](https://learn.microsoft.com/graph/api/recommendation-tenantsecurescores?view=graph-rest-beta)

**Intune permissions.** Enable the Intune compliance details module and approve `DeviceManagementConfiguration.Read.All` to inspect failed policies and settings. App assignments and installation reports use the tenant’s existing Intune permissions. Installation totals come from a Graph beta report. A missing count is displayed as unavailable. [Intune reports and properties](https://learn.microsoft.com/intune/device-management/reports/ref-graph-available-reports)

![English interface showing group origin, membership and group types in a fictional Microsoft 365 tenant.](docs/assets/report-groups-en.webp)

*Groups report in English. The Brazilian Portuguese screenshot below uses the same 28 fictional groups.*

Identity Score starts with the current UTC month and the three before it. **Period** extends it to 12 or 24 months when there are measurements. Each month shows the measured percentage and earned/available points. **Coverage by source** shows the dates returned by Graph. **Local history file** imports a tenant archive, and **Portal history** manages collection. The Excel report uses the period on the screen. [History and collection](docs/identity-score-history.md#english)

![Monthly Identity Score, measurement coverage and exact points in a fictional Microsoft Entra tenant.](docs/assets/identity-score-en.webp)

In **Overview**, select **Build executive Excel** to choose the sections for your workbook. The example covers eight areas of a fictional tenant: a cover with the points that need attention, a summary with native charts, and sheets for users, MFA, devices, attack paths and controls, credentials and consents, the monthly Identity Score and the licenses with their cost. [Download the example workbook in English](docs/examples/tenant-review-en.xlsx?raw=true)

### Diagnostics and MCP server

Two optional pieces for whoever hosts the portal live in [`diagnostics/`](diagnostics/) and are published in the same release, with the same version number.

- **Diagnostics plugin.** Records what happens inside the portal, without names or e-mail addresses: which reports failed and why, Microsoft throttling, PHP and screen errors, and the health of the server. [Guide](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Diagnostico) · [Download](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-diagnostics.zip)
- **MCP server.** Lets Claude or another assistant read that diagnostics and collect evidence. Read-only. [Guide](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Conectar-o-MCP) · [Claude Desktop extension](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-mcp.mcpb)

| Folder | What it holds |
| --- | --- |
| `wordpress/jornada365-tenant-portal/` | The portal: the WordPress plugin people install |
| `frontend/` | TypeScript source for search, bars, gauges and doughnut charts |
| `engine/` | The analysis engine, in Rust, compiled to the `.wasm` file inside the plugin |
| `diagnostics/` | The diagnostics plugin and the MCP server |
| `wiki/` | The pages of the [wiki](https://github.com/sesantanajr/jornada365-tenant-reports/wiki), published from here |
| [`standalone/`](standalone/README.md) | Independent .NET service, Graph collectors, React UI and tests |
| `tests/`, `scripts/`, `docs/` | Tests, build scripts, guides and the assessments behind versions [3.0.4](docs/avaliacao-3.0.4.md), [3.0.3](docs/avaliacao-3.0.3.md), [3.0.2](docs/avaliacao-3.0.2.md), [3.0.1](docs/avaliacao-3.0.1.md) and [3.0.0](docs/avaliacao-3.0.md) |

### Host and customize it for your company

1. Use WordPress 6.4 or newer, PHP 8.1 or newer, HTTPS and outbound connectivity to Microsoft. Download the installable ZIP from Releases. [WordPress installer](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-portal.zip)
2. In **Plugins → Add Plugin → Upload Plugin**, upload the ZIP and activate it. For an upgrade, choose **Replace current with uploaded**. Installation works from the WordPress dashboard on shared hosting.
3. Create a WordPress page for the portal and select it in **Tenant Jornada365 → Configurações → Página do portal**. On any other page, the shortcode `[j365_tenant_portal]` shows a button that opens the portal. In the setup assistant (**Assistente**), verify the HTTPS sign-in callback for your domain.
4. In **Configurações**, set your company name, logo, support contact, policy links and enabled modules. For a single-company login, enter the Microsoft Entra directory ID under **Login corporativo**, customize the button and copy the sign-in link for your intranet.
5. Open your new portal and connect the directory with an authorized administrator. Use the exact SPA redirect URI shown by your installation when configuring the app registration.

**Data handling.** WordPress stores portal settings, tenant bindings and a pseudonymized audit trail. A tenant can also retain its fallback logo and opt in to a 24-month archive of aggregate Identity Score measurements. During generation, it temporarily stores encrypted report state. The job is removed when the browser confirms that the result arrived. Abandoned jobs are cleaned up periodically. The browser builds the final workbook. Credential reports use identifiers and validity dates.

The installer is built from `wordpress/jornada365-tenant-portal/`. To build it locally, run `python scripts/package.py` from the repository root. The ZIP is written to `dist/`. The analysis engine is already compiled in the repository; after changing `engine/`, run `python scripts/engine.py` (Rust with the `wasm32-unknown-unknown` target). Created by Sérgio Sant'Ana Júnior, Jornada 365. [GPL-2.0-or-later](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Releases](https://github.com/sesantanajr/jornada365-tenant-reports/releases)

The bundled Fluent icons have an MIT notice, and the fonts have SIL Open Font License notices. [Icon credits](wordpress/jornada365-tenant-portal/assets/icons/LICENSE-fluentui-system-icons.txt) · [Font notices](wordpress/jornada365-tenant-portal/assets/fonts)

## Português do Brasil

**WordPress 3.0.5** · A atualização preserva o portal atual. O administrador pode associar um endereço HTTPS a uma organização caso já tenha uma instância independente disponível. [Instalação e verificação](docs/wordpress-3.0.5.md)

**Hospedagem opcional** · A [edição independente](docs/independente.md) permite testar a [entrada](docs/assets/standalone-entrada-305.webp), filtrar o [inventário do Intune](docs/assets/standalone-dispositivos-305.webp), consultar a [adoção do Copilot](docs/assets/standalone-copilot-305.webp) e exportar a seleção em CSV. O servidor funciona sem PHP. Para conectar dados reais, configure o domínio HTTPS, o registro Web no Entra e os leitores autorizados. As seções seguintes descrevem a edição WordPress.

**Gráficos do WordPress** · Os gráficos de Dispositivos estão alinhados, as legendas de Grupos abrem filtros e a [visão geral](docs/assets/overview-pt-br.webp) compara as atribuições do produto único com sua capacidade. Os gráficos em TypeScript usam os mesmos dados do Excel. O motor Rust 1.3.0 acelera a combinação de filtros em grandes inventários. [Arquitetura e medições](docs/avaliacao-3.0.4.md)

![Dispositivos por plataforma, suporte e versão do sistema](docs/assets/devices-charts-pt-br.webp)


**O portal está disponível gratuitamente para todos em [tenant.jornada365.cloud](https://tenant.jornada365.cloud/).** Use o serviço para analisar o Microsoft 365, o Microsoft Entra ID, o Intune e o Microsoft Defender XDR da sua organização, e para ver o tenant como um invasor e um defensor veriam. [Guia completo na wiki](https://github.com/sesantanajr/jornada365-tenant-reports/wiki) Se a empresa precisar de domínio, identidade visual ou login próprios, pode modificar este plugin WordPress de código aberto e implantá-lo na hospedagem da empresa, inclusive em hospedagem compartilhada.

### Segurança e IA

| Pergunta | Onde verificar | Como interpretar |
| --- | --- | --- |
| Quais aplicativos têm permissões de IA? | **Segurança de IA** | Revise o alcance de cada permissão e as políticas da organização. O inventário de identidades de agentes do Entra é opcional. |
| Há licenças de Copilot sem atividade? | **Uso do Copilot** | Compare habilitados e ativos em 28 dias. O mesmo usuário pode aparecer em vários aplicativos. |
| Quais operações falharam no diretório? | **Alterações no Entra** | Confira os sete dias em UTC por categoria e resultado. Para identificar um evento, consulte a auditoria do Entra. |

[Guia de leitura e limites das fontes](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Seguranca-e-IA) · [O que mudou na 3.0.4](docs/avaliacao-3.0.4.md) · [Desempenho do motor Rust](docs/desempenho.md)

![Entrada com busca de relatórios e prévia interativa com dados fictícios](docs/assets/public-entry-pt-br.webp)

### Usar o portal gratuito

Abra o portal e selecione **Continuar com a Microsoft**. No primeiro acesso, um administrador autorizado conecta o diretório Microsoft Entra da empresa e revisa as permissões solicitadas. Depois, as pessoas com uma função aceita pelo portal entram com a conta corporativa. O acesso a cada serviço Microsoft depende das licenças e permissões delegadas da organização. [Abrir o portal em português](https://tenant.jornada365.cloud/?lang=pt-BR)

### Visão geral

O alto da tela mostra a parte dos lugares de licença que está atribuída e quando o resumo foi gerado. Abaixo vêm o tamanho do tenant, o que pede atenção primeiro e três gráficos: contas do diretório, estado das políticas de Acesso Condicional e produtos com mais atribuições. Selecione um número ou uma parte de um gráfico para abrir as linhas que ele conta. A visão geral dá acesso aos relatórios de IA liberados no seu perfil, aos incidentes e à saúde dos serviços. Expanda os horários de coleta para conferir cada fonte.

Se você hospeda o portal, pode personalizar a prévia do link definindo uma imagem destacada na página do WordPress. O plugin inclui uma imagem padrão de 1200 × 627 pixels.

![Visão geral com contas do diretório, estados das políticas e cinco produtos com mais atribuições em um tenant fictício.](docs/assets/overview-pt-br.webp)

Para verificar a imagem ao lado do nome da empresa, entre no portal e abra **Configurações → Logotipo da organização**. O painel mostra a origem da marca e permite que um administrador do tenant configure uma imagem alternativa. A marca do operador do portal é configurada no WordPress.

### Ataque e defesa

**Segurança e IA → Ataque e defesa** olha o tenant pelos dois lados. A tela confere 43 controles do Microsoft Entra ID, do Acesso Condicional, dos aplicativos, do Intune, do SharePoint, da sincronização do diretório e do Microsoft Defender XDR, e modela 8 caminhos de ataque: como um invasor chegaria aos dados com o que está exposto hoje. Um caminho só existe enquanto todos os elos estão abertos. Corrigir um controle basta para fechá-lo.

![Ataque e defesa em um tenant fictício: a nota, os totais e os três primeiros dos cinco caminhos de ataque abertos, com os controles de cada passo.](docs/assets/posture-pt-br.webp)

Abra um controle reprovado para ver o que foi encontrado, como um invasor usa, como detectar (com consulta KQL para o Microsoft Sentinel), como corrigir e as técnicas do MITRE ATT&CK. Abaixo dos controles, a tela distribui as técnicas por tática e mostra a telemetria de entradas dos últimos 7 dias: senhas inválidas e bloqueios por dia, os aplicativos mais visados e os endereços que tentaram muitas contas (pulverização de senhas).

A análise roda no seu navegador, em um motor escrito em Rust e compilado para WebAssembly. Os dados do tenant não são enviados a nenhum lugar para serem analisados. A tela só lê configurações: não testa senhas, não envia phishing e não altera nada. [Como ler a tela, com todos os controles](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Ataque-e-defesa)

### Incidentes, alertas e saúde dos serviços

**Segurança e IA → Incidentes e alertas** mostra a fila do Microsoft Defender XDR vista de cima: incidentes abertos por severidade, responsável e idade, alertas por dia, produto e técnica do MITRE ATT&CK, e simulações de ataque com quem reincide. [Ver a tela de Incidentes e alertas](docs/assets/defender-pt-br.webp)

**Geral → Saúde dos serviços** mostra os serviços do Microsoft 365 e os avisos em aberto, além das peças do tenant que falham em silêncio: certificado e tokens da Apple no Intune por vencimento, cobertura do Windows LAPS, proteções da sincronização do diretório e compartilhamento do SharePoint e do OneDrive. [Ver a tela de Saúde dos serviços](docs/assets/health-pt-br.webp)

### Licenças e custo

**Licenças & uso → Licenciamento** responde o que foi comprado, o que está em uso, o que pode ser recuperado e o que pede atenção. Os lugares de avaliações e do Microsoft 365 Developer Program também contam, com a parte paga ao lado de cada total. O Microsoft Graph não tem tabela de preços, então um administrador do tenant registra quanto a empresa paga por produto. A tela passa a mostrar o custo mensal, o custo dos lugares ociosos e o valor que dá para recuperar, por produto e por conta. [Como lugares e custos são contados](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Licencas-e-custo)

![Tela de licenciamento de um tenant fictício, com quatro grupos de números e o custo mensal, ocioso e recuperável.](docs/assets/licensing-pt-br.webp)

### Verificação dos relatórios

**Geral → Verificação dos relatórios** gera de novo cada relatório do seu perfil, um por vez, e diz o que a Microsoft entregou: tudo, uma parte ou nada. Cada linha informa o que falta: uma permissão, uma função ou uma licença. Use depois de conectar um tenant ou quando um número parecer errado. [Ver a tela](docs/assets/report-check-pt-br.webp) · [O que cada estado quer dizer](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Verificacao-dos-relatorios)

### Acesso para outras pessoas

Quem tem uma função aceita no Microsoft Entra entra com acesso completo. Para as outras pessoas, como auditoria, suporte ou um convidado, um administrador libera um perfil de acesso em **Configurações**: as áreas que a pessoa abre, se ela executa ações e vê a auditoria, e o último dia. O acesso acompanha a conta no diretório, e o portal recusa e registra o que está fora do perfil. O perfil limita só o portal: o que cada pessoa consegue ler continua dependendo das funções dela no Microsoft Entra. [Ver os perfis de acesso](docs/assets/access-profiles-pt-br.webp) · [Guia](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Acesso-adicional)

### Novas permissões são pedidas dentro do portal

A versão 3.0.5 do plugin WordPress mantém as permissões padrão. Somente o módulo opcional de identidades de agentes acrescenta `AgentIdentity.Read.All` para análise do administrador. A versão 3.0.0 lê oito sinais a mais que as anteriores, todos somente leitura. O aplicativo que já existe em um tenant conectado não muda sozinho. Depois da entrada, uma janela lista cada permissão nova e o que ela libera. Um administrador seleciona **Aplicar agora**. As outras pessoas veem quem pode aplicar e copiam um link para essa pessoa. Até lá, tudo o que funcionava continua funcionando, e ninguém é barrado na entrada. [Todas as permissões e para que servem](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Permissoes)

![Janela que lista as permissões dos módulos habilitados por módulo, o que cada uma libera e o botão Aplicar agora.](docs/assets/permissions-pt-br.webp)

### O que você pode gerenciar

Em **Usuários**, compare a situação e a origem das contas. No ranking abaixo, selecione uma licença para filtrar a tabela e exportar os usuários correspondentes. [Ver a tela de Usuários](docs/assets/users-pt-br.webp)

**Experiência dos dispositivos.** Abra **Dispositivos & apps → Score dos dispositivos** para consultar a pontuação do Intune Endpoint Analytics (0–100), as categorias e as referências de comparação. Abra a lista de dispositivos para identificar máquinas com pontuação baixa ou dados insuficientes. [Guia e captura em português](docs/device-experience-score.md#português-do-brasil)

**Homologação de aplicativos.** Em **Apps descobertos**, consulte o critério de cada aplicativo. A correspondência com o catálogo considera plataforma, identidade do produto e atribuição de instalação obrigatória ou disponível com um público incluído. Uma regra configurável reconhece componentes específicos do Windows com editor Microsoft. Em iOS/iPadOS, compare o catálogo ao inventário detectado. A modalidade de inscrição, a propriedade e a coleta influenciam quais instalações o Intune consegue identificar. [Critérios de homologação e cobertura do iOS](docs/discovered-apps.md#português)

| Área | O que o portal permite fazer |
| --- | --- |
| Identidade e segurança | Revisar usuários, convidados, contas inativas, MFA, funções privilegiadas, Acesso Condicional e Secure Score. Os administradores incluem contas elegíveis e membros de grupos que têm uma função. |
| Ataque e defesa | Ver os caminhos de ataque abertos e os controles reprovados, do mais grave para o menos grave, cada um com evidência, detecção, correção, KQL e técnicas do MITRE ATT&CK. Acompanhar a pulverização de senhas na telemetria de entradas. |
| Incidentes e alertas | Acompanhar a fila do Microsoft Defender XDR: incidentes abertos, de alta severidade, sem responsável e parados, alertas por produto e técnica, simulações de ataque e reincidentes. |
| Saúde dos serviços | Encontrar serviços do Microsoft 365 degradados, tokens da Apple perto do vencimento no Intune, cobertura do Windows LAPS, proteções da sincronização e compartilhamento externo. |
| Aplicativos e credenciais | Revisar consentimentos OAuth e planejar a renovação de segredos e certificados. Identifique vencimentos em três faixas e objetos sem outra credencial do mesmo tipo ativa além de 90 dias. Confira os aplicativos que leem ou alteram dados sem um usuário conectado. |
| Licenças e custo | Consultar os lugares de cada produto, pago ou de avaliação, produtos acima do limite, licenças atribuídas diretamente ou por grupo, erros de atribuição e datas de fim. Registre os seus preços para ver o custo mensal, o ocioso e o recuperável. |
| Microsoft 365 e dispositivos | Analisar grupos, uso dos serviços, cotas de caixas de correio, OneDrive, SharePoint e inventário do Intune. |
| Meus relatórios | Escolher um relatório, reabrir um resultado nesta aba ou retomar uma consulta interrompida. A fila vazia indica que não há consultas pendentes. Exporte o resultado para mantê-lo depois de recarregar ou fechar a aba. |
| Grupos | Pesquisar o inventário assim que o diretório carregar. Consultar membros e proprietários de um grupo ou solicitar todas as contagens para filtrar e exportar o conjunto. |
| Adoção do Microsoft 365 | Comparar a atividade por serviço no período escolhido e abrir a lista de usuários correspondente. Cada serviço identifica sua população licenciada. [Cálculo e exemplo](docs/usage-and-adoption.md) |
| Dispositivos e conformidade | Filtrar por versão e build do sistema. Abra um dispositivo não conforme para consultar a política e as configurações reportadas pelo Intune. |
| Implantação de aplicativos do Intune | Consultar instalações obrigatórias, opcionais e desinstalações, grupos incluídos e excluídos, totais de falhas e dispositivos afetados. O software descoberto tem um inventário próprio. |
| Identity Score | Comparar a última pontuação medida em cada mês, em 4, 12 ou 24 meses. Consultar os pontos obtidos, o máximo e o percentual de cada medição. |
| Auditoria do portal | Combinar filtros de data, ator e ação durante o período de retenção. Carregue eventos anteriores para incluí-los na pesquisa e na exportação. |
| Identity Protection | Consultar usuários em risco e detecções recentes de forma independente. Se a Microsoft recusar uma das fontes, o portal explica os requisitos e mostra os dados disponíveis da outra. |
| Verificação dos relatórios | Gerar todos os relatórios do seu perfil e ver quais vieram completos, quais têm limitações e o que falta nos outros. |
| Acesso adicional | Dar a quem não tem função administrativa um perfil com áreas, ações, auditoria e último dia. |
| Operações delegadas | Executar ações suportadas em dispositivos do Intune e gerenciar o arquivamento de caixas no Exchange com as permissões da conta conectada. |
| Telemetria de cada relatório | Abrir **Telemetria desta consulta** no fim da tela para ver quanto custou a coleta: chamadas ao Microsoft Graph, páginas e dados recebidos, tempo de resposta, pausas pedidas pela Microsoft (429) e chamadas com falha. |
| Excel e CSV | Exportar uma tabela ou montar uma pasta de trabalho com resumos interligados, gráficos nativos do Excel e abas filtráveis. **Observações e avisos** reúne os itens que merecem atenção, inclusive as seções que falharam na coleta. |

**Como habilitar o Identity Score.** Abra **Segurança e IA → Identity Score** ou acrescente `#identityscore` à URL do seu portal. A opção aparece mesmo quando o módulo está desativado. Para habilitá-lo, um administrador do WordPress marca **Identity Score (Microsoft Entra)** em **Tenant Jornada365 → Configurações → Módulos de relatório** e salva. Se houver consentimento pendente, um administrador autorizado do tenant pode selecionar **Atualizar o aplicativo** em uma instalação por tenant. Em uma instalação multitenant, o operador primeiro atualiza o registro do aplicativo no Assistente do WordPress e depois o administrador do tenant seleciona **Aprovar agora**. Quem tem acesso de leitura pode copiar o link para o administrador responsável. Com a permissão de leitura `DirectoryRecommendations.Read.All` aprovada, contas autorizadas podem consultar a pontuação, a data da medição e os pontos máximos daquele dia. [Abrir Identity Score](https://tenant.jornada365.cloud/?lang=pt-BR#identityscore) · [Histórico de pontuação no Graph](https://learn.microsoft.com/graph/api/recommendation-tenantsecurescores?view=graph-rest-beta)

**Permissões do Intune.** Habilite **Detalhes de conformidade do Intune** e aprove `DeviceManagementConfiguration.Read.All` para consultar as políticas e configurações com falha. As atribuições e os relatórios de instalação usam as permissões de Intune já solicitadas pelo portal. O total de falhas vem de um relatório do Graph beta. Quando o Intune omite uma contagem, o portal a marca como indisponível. [Relatórios e propriedades do Intune](https://learn.microsoft.com/intune/device-management/reports/ref-graph-available-reports)

![Interface em português brasileiro mostrando origem, associação e tipos de grupos em um tenant Microsoft 365 fictício.](docs/assets/report-groups-pt-br.webp)

*Relatório de Grupos em português brasileiro. São os mesmos 28 grupos fictícios da captura em inglês.*

O Identity Score começa com o mês atual em UTC e os três anteriores. **Período** amplia para 12 ou 24 meses quando há medições. Cada mês apresenta o percentual medido e os pontos obtidos e possíveis. **Cobertura por origem** mostra as datas retornadas pelo Graph. **Histórico em arquivo local** importa um arquivo da empresa, e **Histórico do portal** controla a coleta. O Excel traz o período escolhido na tela. [Histórico e coleta](docs/identity-score-history.md#português)

![Evolução mensal do Identity Score, cobertura das medições e pontos exatos em um tenant fictício do Microsoft Entra.](docs/assets/identity-score-pt-br.webp)

Em **Visão geral**, selecione **Gerar Excel executivo** e escolha as seções da planilha. O exemplo cobre oito áreas de um tenant fictício: capa com o que pede atenção, resumo com gráficos nativos e planilhas de usuários, MFA, dispositivos, caminhos de ataque e controles, credenciais e consentimentos, Identity Score mensal e licenças com o custo. [Baixar a planilha de exemplo em português](docs/examples/tenant-review-pt-br.xlsx?raw=true)

### Diagnóstico e servidor MCP

Duas peças opcionais para quem hospeda o portal ficam em [`diagnostics/`](diagnostics/) e saem no mesmo lançamento, com o mesmo número de versão.

- **Plugin de diagnóstico.** Registra o que acontece dentro do portal, sem nomes nem e-mails: quais relatórios falharam e por quê, limitações da Microsoft, erros de PHP e de tela e a saúde do servidor. [Guia](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Diagnostico) · [Baixar](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-diagnostics.zip)
- **Servidor MCP.** Deixa o Claude ou outro assistente ler esse diagnóstico e juntar evidências. Só leitura. [Guia](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Conectar-o-MCP) · [Extensão para o Claude Desktop](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-mcp.mcpb)

| Pasta | O que guarda |
| --- | --- |
| `wordpress/jornada365-tenant-portal/` | O portal: o plugin de WordPress que as pessoas instalam |
| `frontend/` | Componentes de busca, barras, medidores e gráficos de anel em TypeScript |
| `engine/` | O motor de análise, em Rust, compilado para o arquivo `.wasm` que vai dentro do plugin |
| `diagnostics/` | O plugin de diagnóstico e o servidor MCP |
| `wiki/` | As páginas da [wiki](https://github.com/sesantanajr/jornada365-tenant-reports/wiki), publicadas a partir daqui |
| [`standalone/`](standalone/README.md) | Serviço .NET independente, coletores do Graph, interface React e testes |
| `tests/`, `scripts/`, `docs/` | Testes, scripts de compilação, guias e as avaliações que levaram às versões [3.0.4](docs/avaliacao-3.0.4.md), [3.0.3](docs/avaliacao-3.0.3.md), [3.0.2](docs/avaliacao-3.0.2.md), [3.0.1](docs/avaliacao-3.0.1.md) e [3.0.0](docs/avaliacao-3.0.md) |

### Hospedar e personalizar para sua empresa

1. Use WordPress 6.4 ou superior, PHP 8.1 ou superior, HTTPS e acesso de saída aos serviços Microsoft. Baixe o ZIP instalável na página de lançamentos. [Instalador para WordPress](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-portal.zip)
2. No WordPress, abra **Plugins → Adicionar plugin → Enviar plugin**, envie o ZIP e ative. Para atualizar, selecione **Substituir a versão atual pela enviada**. O procedimento funciona pelo painel em hospedagem compartilhada.
3. Crie uma página no WordPress e selecione-a em **Tenant Jornada365 → Configurações → Página do portal**. Em qualquer outra página, o shortcode `[j365_tenant_portal]` mostra um botão que abre o portal. Em **Assistente**, confira o endereço HTTPS de retorno do login no seu domínio.
4. Em **Configurações**, defina nome, logo, contato de suporte, links das políticas e módulos habilitados. Para usar um login exclusivo da empresa, informe o ID do diretório Microsoft Entra em **Login corporativo**, personalize o botão e copie o link para a intranet. [Guia do login corporativo](docs/login-corporativo.md)
5. Abra o portal da empresa e conecte o diretório com um administrador autorizado. Ao configurar o registro de aplicativo, use exatamente o endereço de retorno SPA mostrado na sua instalação.

**Uso dos dados.** O WordPress guarda as configurações do portal, os vínculos dos tenants e a auditoria pseudonimizada. Cada empresa pode guardar uma imagem alternativa e ativar um histórico agregado de até 24 meses do Identity Score. Durante a geração, o progresso do relatório fica temporariamente cifrado. O trabalho é removido quando o navegador confirma que recebeu o resultado. Uma rotina periódica limpa os trabalhos abandonados. O navegador gera a planilha final. Os relatórios de credenciais usam identificadores e datas de validade. [Desempenho e implantação](docs/desempenho.md)

O instalador é gerado a partir de `wordpress/jornada365-tenant-portal/`. Para compilá-lo localmente, execute `python scripts/package.py` na raiz do repositório. O ZIP fica em `dist/`. O motor de análise já está compilado no repositório. Depois de alterar `engine/`, execute `python scripts/engine.py` (Rust com o alvo `wasm32-unknown-unknown`). Projeto criado por Sérgio Sant'Ana Júnior, da Jornada 365. [GPL-2.0-or-later](LICENSE) · [Contribuições](CONTRIBUTING.md) · [Segurança](SECURITY.md) · [Lançamentos](https://github.com/sesantanajr/jornada365-tenant-reports/releases)

Os ícones Fluent incluem o aviso da licença MIT e as fontes incluem os avisos da SIL Open Font License. [Créditos dos ícones](wordpress/jornada365-tenant-portal/assets/icons/LICENSE-fluentui-system-icons.txt) · [Licenças das fontes](wordpress/jornada365-tenant-portal/assets/fonts)
