# Permissões

Por padrão, cada empresa usa um aplicativo de página única registrado no próprio diretório. A entrada e as consultas usam as permissões delegadas listadas abaixo. Esse aplicativo funciona sem segredo ou certificado no servidor. A Microsoft limita a consulta às concessões do aplicativo e ao acesso da pessoa conectada.

As consultas dos relatórios são de leitura. Quem hospeda o portal escolhe os módulos em **Configurações → Módulos de relatório**. As ações administrativas têm autorizações próprias e continuam delegadas.

## Aplicativo de leitura opcional na versão 3.0.6

A organização pode aprovar uma segunda inscrição, confidencial e dedicada às leituras. O servidor só a usa para os relatórios e leitores selecionados naquele tenant. A pessoa ainda precisa entrar e ter acesso à área do relatório no portal. **A aplicação pode ler dados aos quais a pessoa não teria acesso direto no Microsoft Graph.** Revise cada leitor antes de incluí-lo.

- **Sem exclusividade**, os demais usuários autorizados continuam consultando com as permissões próprias. Se falhar a autenticação do aplicativo para um leitor selecionado, o portal informa a falha.
- **Com exclusividade**, só os leitores selecionados podem executar aqueles relatórios. Na próxima atualização de permissões feita pelo administrador, o portal pode retirar da solicitação delegada os escopos usados apenas por fontes transferidas integralmente ao aplicativo. Escopos compartilhados com outras consultas ou necessários a fontes delegadas permanecem.
- **Nas consultas mistas**, partes do relatório continuam dependendo da conta conectada. É o caso da sincronização local em Saúde dos serviços e do registro agregado de métodos em Ataque e defesa. Os detalhes de conformidade de um dispositivo e os relatórios de falha de instalação do Intune permanecem delegados.

Por exemplo, o uso do Copilot compartilha `Reports.Read.All` com uso do Microsoft 365, caixas de correio e armazenamento. Transferir apenas o Copilot mantém o pedido delegado para os demais. Se todos os relatórios ativos desse conjunto passarem ao modo exclusivo, a próxima atualização poderá retirar essa permissão do pedido.

A [matriz por relatório](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/graph-leituras.md) distingue as fontes, as permissões de aplicação e os recursos em prévia. Siga o [guia de configuração](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/graph-aplicativo.md) para autorizar somente as leituras necessárias.

## Entrada

| Permissão | Para quê |
| --- | --- |
| `openid`, `profile`, `email`, `offline_access` | Identificar quem entrou e manter a sessão |
| `User.Read` | Ler o perfil de quem entrou |

## Relatórios principais

Conjunto básico no modo delegado padrão.

| Permissão | O que o portal lê |
| --- | --- |
| `Directory.Read.All` | Usuários, grupos, dispositivos, licenças, domínios, funções e consentimentos do diretório |
| `AuditLog.Read.All` | Último login, registro de métodos de MFA, entradas e auditoria de alterações do diretório |
| `Policy.Read.All` | Acesso Condicional, Security Defaults e políticas de autenticação |
| `DeviceManagementManagedDevices.Read.All` | Dispositivos do Intune, conformidade, pontuação de experiência e aplicativos instalados |
| `DeviceManagementApps.Read.All` | Catálogo, atribuições e falhas de instalação de aplicativos do Intune |

## Módulos

| Módulo | Permissão | O que o portal lê |
| --- | --- | --- |
| Detalhes de conformidade do Intune | `DeviceManagementConfiguration.Read.All` | Políticas e configurações de conformidade com falha em um dispositivo |
| Identidade privilegiada e risco | `RoleManagement.Read.All` | Atribuições de funções administrativas e PIM |
| | `IdentityRiskyUser.Read.All` | Usuários de risco do Identity Protection |
| | `IdentityRiskEvent.Read.All` | Detecções de risco do Identity Protection |
| Aplicativos, consentimentos e credenciais | `Application.Read.All` | Aplicativos, entidades de serviço e validade de segredos e certificados |
| Secure Score | `SecurityEvents.Read.All` | Microsoft Secure Score e controles de segurança |
| Identity Score | `DirectoryRecommendations.Read.All` | Pontuação e recomendações de identidade do Microsoft Entra |
| Uso, caixas de correio e armazenamento | `Reports.Read.All` | Relatórios de uso, inclusive adoção agregada do Microsoft 365 Copilot, caixas de correio, OneDrive e SharePoint |

## Novas na versão 3.0.2

**Nenhuma permissão adicional é solicitada por padrão.** O módulo **Identidades de agentes do Microsoft Entra** começa desligado. No modo delegado, ativá-lo no WordPress acrescenta `AgentIdentity.Read.All` ao pedido de permissões. A aprovação cabe ao administrador de cada tenant. Para contas sem propriedade sobre o recurso, a Microsoft indica a função Agent ID Administrator para a [listagem de identidades de agentes](https://learn.microsoft.com/graph/api/agentidentity-list?view=graph-rest-1.0).

O módulo inclui nome, estado, data de criação e identificador do modelo de cada identidade disponível em **Segurança e IA → Segurança de IA**. O inventário cobre identidades do Microsoft Entra Agent ID. Agentes de outras plataformas podem ficar de fora.

Sem o módulo, a tela ainda mostra as concessões de permissões relacionadas a IA no Microsoft Graph, a política de consentimento e, com o módulo de saúde dos serviços, o alcance de compartilhamento do SharePoint. O portal lê registros de autorização. Não solicita acesso às conversas nem lê prompts. Uma concessão mostra o acesso autorizado, sem comprovar o uso ou o vazamento de dados.

**Uso do Copilot** usa o [resumo agregado de 28 dias](https://learn.microsoft.com/microsoft-365/copilot/extensibility/api/admin-settings/reports/copilotreportroot-getmicrosoft365copilotusercountsummary?pivots=graph-v1). **Alterações no Entra** conta [eventos de auditoria do diretório](https://learn.microsoft.com/graph/api/directoryaudit-list?view=graph-rest-1.0) em sete datas UTC, incluindo o dia em andamento. O relatório agrupa as operações e descarta os dados de pessoas e alvos.

## Novas na versão 3.0.0

A 3.0.1 não acrescentou nenhuma permissão.

As oito são de leitura. Elas alimentam as telas [Ataque e defesa](Ataque-e-defesa), [Incidentes e alertas](Incidentes-e-alertas) e [Saúde dos serviços](Saude-dos-servicos).

| Módulo | Permissão | O que libera |
| --- | --- | --- |
| Microsoft Defender XDR | `SecurityIncident.Read.All` | Incidentes do Defender XDR: severidade, estado e responsável |
| | `SecurityAlert.Read.All` | Alertas por produto e por técnica do MITRE ATT&CK |
| | `AttackSimulation.Read.All` | Simulações de ataque do Defender para Office 365 e quem reincide |
| Saúde dos serviços | `ServiceHealth.Read.All` | Serviços do Microsoft 365 degradados e avisos em aberto |
| | `SharePointTenantSettings.Read.All` | Links anônimos e compartilhamento externo do SharePoint e do OneDrive |
| | `DeviceManagementServiceConfig.Read.All` | Certificado APNs, tokens da Apple e restrições de registro do Intune |
| | `DeviceLocalCredential.ReadBasic.All` | Quais dispositivos têm a senha local guardada pelo Windows LAPS. **A senha não é lida.** |
| | `OnPremDirectorySynchronization.Read.All` | Proteções da sincronização com o Active Directory local |

Se uma delas faltar, a fonte correspondente aparece como não coletada e o restante da tela continua valendo. Como aprovar: [Conectar o tenant](Conectar-o-tenant#quando-uma-versão-nova-pede-mais-permissões).

## Ações administrativas

Módulo opcional. São as únicas permissões que alteram algo, e só quando a pessoa clica em uma ação. O que ela consegue fazer continua limitado pelo RBAC dela no Intune e no Exchange.

| Permissão | Para quê |
| --- | --- |
| `DeviceManagementManagedDevices.PrivilegedOperations.All` | Ações remotas do Intune: sincronizar, reiniciar, verificação e atualização do Microsoft Defender |
| `ReportSettings.ReadWrite.All` | Exibir ou voltar a ocultar os nomes nos relatórios de uso do Microsoft 365 |
| `Exchange.Manage` (Exchange Online) | Ativar ou desativar o arquivo morto, a expansão automática e o processamento de caixas |

## Conferir no seu tenant

No Microsoft Entra, abra **Aplicativos empresariais → Tenant Jornada365 → Permissões**. Confira as permissões delegadas de acordo com os módulos e o modo de leitura. O portal informa quais ainda faltam.

Se houver um aplicativo de leitura, abra também o aplicativo empresarial correspondente e revise as permissões de aplicação efetivamente concedidas. O fluxo [/.default](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc#client-credentials-grant-flow-and-default) pode incluir todas as permissões do Graph concedidas a essa inscrição, mesmo quando o portal usa apenas um relatório. Reduzir a lista de relatórios ou a próxima solicitação de permissões não revoga consentimentos anteriores no Entra.
