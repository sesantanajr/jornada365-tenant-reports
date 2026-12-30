# Permissões

O portal usa um aplicativo registrado no diretório de cada empresa. As regras são as mesmas para todas as permissões:

- **São delegadas.** O portal lê em nome de quem entrou. Cada pessoa vê somente o que as funções dela no Microsoft Entra permitem, mesmo com a permissão aprovada.
- **As dos relatórios são de leitura.** Nenhuma delas altera o tenant.
- **Não há segredo nem certificado.** O aplicativo é de página única. Os acessos ficam no navegador de quem entrou e o servidor não guarda credencial do tenant.
- **Só é pedido o que está ligado.** Quem hospeda o portal escolhe os módulos em **Configurações → Módulos de relatório**. Um módulo desligado não pede permissão.

## Entrada

| Permissão | Para quê |
| --- | --- |
| `openid`, `profile`, `email`, `offline_access` | Identificar quem entrou e manter a sessão |
| `User.Read` | Ler o perfil de quem entrou |

## Relatórios principais

Sempre pedidas.

| Permissão | O que o portal lê |
| --- | --- |
| `Directory.Read.All` | Usuários, grupos, dispositivos, licenças, domínios, funções e consentimentos do diretório |
| `AuditLog.Read.All` | Último login das contas, registro de métodos de MFA e logs de entrada |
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
| Uso, caixas de correio e armazenamento | `Reports.Read.All` | Relatórios de uso, caixas de correio, OneDrive e SharePoint |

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

No Microsoft Entra, abra **Aplicativos empresariais → Tenant Jornada365 → Permissões**. A lista deve ser a desta página, de acordo com os módulos ligados. Dentro do portal, um aviso no topo lista as permissões que ainda faltam.
