# Avaliação da solução e plano da versão 3.0.0

Este documento registra o que foi avaliado antes da 3.0.0, o que foi decidido e por quê. Foi escrito em dezembro de 2026, sobre a versão 2.1.0.

## Como a solução funciona hoje

- Plugin de WordPress (PHP 8.1 ou superior) com interface em JavaScript puro, sem etapa de compilação.
- Cada empresa conecta o próprio tenant: o aplicativo "Tenant Jornada365" é criado no diretório dela, só com permissões delegadas, sem segredo e sem certificado. Os tokens ficam no navegador de quem entrou.
- O servidor consulta o Microsoft Graph em passos curtos, com o token recebido em cada chamada, e não guarda credencial.
- 27 telas, em português, inglês e espanhol, com exportação para Excel e CSV.

## O que a avaliação encontrou

| Área | Achado | Decisão |
| --- | --- | --- |
| Entrada no portal | O login pedia todas as permissões pelo nome. Ao acrescentar uma permissão, quem não é administrador ficaria barrado pela Microsoft em todo tenant já conectado, até alguém atualizar o aplicativo. | O login passa a pedir o que o tenant já aprovou (`.default`). O que falta é pedido dentro do portal, em uma janela de confirmação. Se a Microsoft recusar esse formato, o portal volta sozinho ao pedido antigo. |
| Segurança | Não havia uma leitura do tenant pelo ponto de vista de quem ataca e de quem defende. Cada relatório mostrava um assunto isolado. | Novo relatório "Ataque e defesa". |
| Detecção | Incidentes e alertas do Microsoft Defender XDR não apareciam. | Novo relatório "Incidentes e alertas". |
| Operação | Saúde dos serviços, certificados e tokens da Apple no Intune e compartilhamento externo do SharePoint não apareciam. | Novo relatório "Saúde dos serviços". |
| Gráficos | A evolução do Secure Score usava barras finas em uma linha larga, sem escala. Os medidores usavam um tom marrom para valores intermediários. | Gráfico de linha com escala, medidor novo e paleta revista. |
| Indicadores | Grades com um espaço vazio quando a última linha não fechava (9 indicadores em linhas de 5). | A última linha ocupa a largura toda. |
| Telemetria | Os relatórios informavam a hora da consulta, mas não quanto custaram: chamadas, páginas, pausas e fontes recusadas. | Cada relatório mostra a telemetria da própria coleta. |
| WordPress | Testado até o 7.1. O atual é o 7.2. | Repetir os testes no 7.2. **Pendente:** a 3.0.0 foi testada no WordPress 7.1.4, e o plugin continua declarando "Tested up to: 7.1". |
| Repositório | Diagnóstico e servidor MCP estavam fora do repositório. A wiki não existia. | Tudo no mesmo repositório. |

## Rust: onde entra e onde não entra

O WordPress executa PHP. Um plugin não pode ser escrito em Rust: a hospedagem não o executaria. A parte que conversa com o WordPress e com o Microsoft Graph continua em PHP 8.1, que já usa tipos, `match`, `readonly` e funções de seta.

O Rust entra onde traz ganho real: no **motor de análise**. Ele recebe os sinais coletados do tenant e devolve os achados, a nota por domínio, os caminhos de ataque e a cobertura por tática do MITRE ATT&CK. É compilado para WebAssembly e roda no navegador de quem está no portal.

- Os dados do tenant não saem do navegador para serem analisados.
- As regras são testadas com `cargo test`, sem navegador e sem WordPress.
- O motor não tem dependência externa: nenhuma biblioteca de terceiros entra no pacote.
- O mesmo arquivo `.wasm` roda no Node, o que permite testar a tela com o motor de verdade.

Reescrever a interface inteira em Rust foi descartado: jogaria fora 5 mil linhas testadas sem nada novo para quem usa.

## Outra solução além do plugin?

Foi avaliado um serviço à parte, com acesso próprio ao tenant, para coletar de forma contínua e guardar histórico. **Não foi adotado nesta versão.** Esse serviço precisaria guardar uma credencial permanente de cada cliente e os dados coletados, o contrário do que o portal promete hoje. O que completa o plugin, nesta versão, é o que já existe e passa a viver no mesmo repositório:

- **Diagnóstico** (plugin de WordPress): registra o que acontece no portal, sem dados do tenant.
- **Servidor MCP**: dá a um assistente acesso de leitura a esse diagnóstico.

Se o histórico contínuo se tornar necessário, o caminho recomendado é exportar para o Microsoft Sentinel do próprio cliente, que já é o lugar dessa telemetria.

## Permissões novas

Todas delegadas e de leitura. O acesso real continua limitado pela função de quem entra.

| Permissão | Para quê | Quem consegue ler |
| --- | --- | --- |
| `SecurityIncident.Read.All` | Incidentes do Defender XDR | Security Reader, Global Reader, Security Operator, Security Administrator |
| `SecurityAlert.Read.All` | Alertas do Defender XDR e técnicas do MITRE | As mesmas |
| `AttackSimulation.Read.All` | Simulações de phishing e reincidentes | Funções de segurança do Defender para Office 365 |
| `ServiceHealth.Read.All` | Saúde dos serviços do Microsoft 365 | Funções administrativas com acesso à central de mensagens |
| `SharePointTenantSettings.Read.All` | Compartilhamento externo do SharePoint e do OneDrive | Global Reader ou SharePoint Administrator |
| `DeviceManagementServiceConfig.Read.All` | Certificado APNs, tokens da Apple e restrições de registro | Funções do Intune |
| `DeviceLocalCredential.ReadBasic.All` | Cobertura do Windows LAPS (sem ler senhas) | Security Reader, Global Reader e funções de dispositivo |
| `OnPremDirectorySynchronization.Read.All` | Proteções da sincronização com o AD local | Somente Global Administrator |

Quando a conta não tem a função exigida, o sinal aparece como "não coletado" e o restante do relatório continua.

O que ficou de fora, e por quê:

- **Chaves do BitLocker**: a lista não aceita limite de página. Em tenants grandes seriam milhares de páginas para um número que o Intune já fornece.
- **Regras de transporte e encaminhamento do Exchange**: a API administrativa documentada do Exchange Online cobre seis pontos de acesso, e nenhum deles lista regras de transporte.
- **Protocolo de autenticação nos logs de entrada**: só existe na versão beta do Graph e não aceita filtro.

## Ataque e defesa: o que o relatório entrega

1. **Nota de exposição**, geral e por domínio: identidade, aplicativos, dispositivos, dados e detecção.
2. **Achados**, cada um com a evidência lida do tenant, como um atacante usaria aquilo, como a defesa detecta (com consulta KQL quando há uma consulta confiável), como corrigir e a técnica do MITRE ATT&CK.
3. **Caminhos de ataque**: achados que, juntos, formam uma rota completa, com o ponto mais barato para cortá-la.
4. **Cobertura por tática** do MITRE ATT&CK.
5. **Telemetria**: senhas inválidas e bloqueios nos últimos 7 dias, com indício de pulverização de senhas, alertas por produto e técnica, incidentes abertos.
6. **Cobertura da coleta**: quantos sinais foram lidos e o que liberaria os demais.

As consultas KQL são pontos de partida para o Microsoft Sentinel (`SigninLogs`, `AuditLogs`, `OfficeActivity`). Devem ser revisadas no ambiente de cada cliente antes de virar regra.

## Ordem de implantação

1. Produção recebe o pacote 3.0.0 pela tela de plugins do WordPress.
2. Em cada tenant, o primeiro administrador que entrar vê a janela das novas permissões e confirma.
3. Quem não é administrador entra normalmente e vê os relatórios novos assim que a atualização for feita.
