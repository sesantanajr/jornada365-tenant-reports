# Ataque e defesa

A tela olha o tenant pelos dois lados. Pelo lado de quem ataca: por onde um invasor entraria hoje e até onde chegaria. Pelo lado de quem defende: o que fechar, como detectar e o que acompanhar.

Ela fica em **Segurança → Ataque e defesa**. São 43 controles e 8 caminhos de ataque, avaliados com o que o portal lê do Microsoft Entra ID, do Acesso Condicional, dos aplicativos, do Intune, do SharePoint, da sincronização do diretório e do Microsoft Defender XDR.

![Tela Ataque e defesa, com a nota, os totais e os três primeiros dos cinco caminhos de ataque abertos de uma empresa fictícia.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/posture-pt-br.webp)

A tela **só lê**. Ela não testa senhas, não envia phishing e não altera nenhuma configuração. O que ela mostra é o que a configuração atual permite, não a prova de que alguém já explorou.

## A nota

A nota vai de 0 a 100. Cada controle vale o peso da severidade dele: crítico 10, alto 6, médio 3 e baixo 1. Um controle reprovado perde esse peso. Um controle que não pôde ser lido não entra na conta: não é dado como aprovado nem como reprovado.

| Nota | Nível |
| --- | --- |
| 85 ou mais | Postura forte |
| 70 a 84 | Postura boa |
| 50 a 69 | Exposto |
| Menos de 50 | Crítico |

## Caminhos de ataque

Um caminho é uma sequência de passos que leva o invasor até um objetivo. Ele só existe enquanto **todos** os elos estiverem abertos. Por isso, para fechar um caminho, basta corrigir um dos controles dele. Cada cartão mostra os passos, os controles de cada passo, onde o caminho chega e onde cortar.

<!-- caminhos:início -->
| Caminho | Onde chega | Onde cortar |
| --- | --- | --- |
| **Pulverização de senhas até os dados** | Leitura de e-mail e arquivos com uma conta legítima, a partir de qualquer computador. | Exigir MFA de todos e bloquear a autenticação legada fecha a entrada. |
| **Phishing com página intermediária até o administrador** | Controle do tenant com a sessão roubada de um administrador. | Exigir autenticação resistente a phishing dos administradores torna a página falsa inútil. |
| **De um segredo de aplicativo a Global Administrator** | Controle total do diretório sem senha de usuário e sem MFA. | Retirar as permissões e funções de nível 0 dos aplicativos que não precisam delas. |
| **Phishing por código de dispositivo** | Tokens de longa duração de um usuário, obtidos com o MFA da própria vítima. | Bloquear o fluxo de código de dispositivo no Acesso Condicional fecha o caminho. |
| **Aplicativo malicioso aceito pelo usuário** | Leitura contínua de e-mail e arquivos por um aplicativo, que sobrevive à troca de senha. | Limitar o consentimento a editores verificados e permissões de baixo impacto fecha a entrada. |
| **Do Active Directory local para a nuvem** | Um ataque à rede interna vira controle do Microsoft 365. | Manter os administradores somente na nuvem e proteger a sincronização separa os dois ambientes. |
| **De convidado a vazamento de dados** | Reconhecimento do diretório e saída de arquivos por links sem identidade. | Restringir o acesso de convidados ao diretório e desativar links anônimos. |
| **De um computador para os outros** | Um computador comprometido vira vários, até chegar a uma sessão privilegiada. | O Windows LAPS dá a cada computador uma senha local única e rotativa. |
<!-- caminhos:fim -->

## O que corrigir primeiro

Os controles reprovados aparecem do mais grave para o menos grave. Ao abrir um deles, você vê:

- **O que foi encontrado** no seu tenant, com os números.
- **Como é explorado** por um invasor.
- **Como detectar**, com uma consulta KQL pronta para o Microsoft Sentinel ou para a busca avançada.
- **Como corrigir**.
- As técnicas do **MITRE ATT&CK** relacionadas.

![Lista do que corrigir primeiro, pontuação por área e controles por resultado.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/posture-controls-pt-br.webp)

As consultas KQL usam tabelas como `SigninLogs` e `AuditLogs`. Elas só retornam dados se os logs do Microsoft Entra estiverem conectados ao seu workspace. Confira os nomes das tabelas e o período antes de usar a consulta em uma regra.

## Cobertura do MITRE ATT&CK

As técnicas que os controles cobrem aparecem por tática: acesso inicial, persistência, escalação de privilégio, acesso a credenciais, descoberta, movimento lateral, coleta e exfiltração. Cada técnica tem um de três estados. Em vermelho ficam as técnicas com pelo menos um controle reprovado neste tenant. Em cinza ficam as que nenhum controle pôde avaliar: elas não aparecem como seguras. As outras tiveram todos os controles aprovados. Cada técnica abre a página dela no site do MITRE.

![Técnicas do MITRE ATT&CK por tática, com as expostas em vermelho.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/posture-mitre-pt-br.webp)

## Telemetria de entradas

O portal lê os logs de entrada do Microsoft Entra de 7 dias (hoje e os seis dias anteriores, em UTC) e mostra:

- senhas inválidas e contas bloqueadas por tentativas, por dia;
- os aplicativos mais visados;
- de onde vieram as tentativas, com o país e quantas contas diferentes cada endereço tentou.

Um endereço que erra a senha de **10 ou mais contas diferentes** é marcado como pulverização de senhas. Uma pessoa que erra a própria senha várias vezes não é. Dois tipos de endereço ficam de fora, porque são a saída da própria organização:

- os que estão dentro de um **local confiável** do Acesso Condicional;
- aqueles pelos quais 10 ou mais contas também **entraram normalmente** no período, como a saída de um escritório ou de uma VPN. O portal confere as entradas com sucesso dos cinco maiores suspeitos; os outros continuam marcados.

O total de endereços com pulverização considera todos os endereços lidos, não só os que aparecem na tabela. Se os locais confiáveis não puderem ser lidos, a tela avisa que um endereço da organização pode estar entre os marcados.

A procura é **por endereço**. Um ataque repartido por muitos endereços, com menos de 10 contas em cada um, não aparece como pulverização de senhas. O sinal dele é o aumento das senhas inválidas por dia, que está no gráfico da mesma seção.

![Telemetria de entradas: falhas por dia, aplicativos mais visados e endereços com pulverização de senhas.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/posture-telemetry-pt-br.webp)

Essa parte depende dos logs de entrada, que a Microsoft só disponibiliza para tenants com Microsoft Entra ID P1 ou P2. Em tenants grandes, o portal lê uma amostra das falhas mais recentes, e a tela avisa quando a leitura foi parcial. Com a leitura parcial e nenhum endereço encontrado, o controle fica como não avaliado, e não como aprovado.

## Todos os controles

<!-- controles:início -->
### Identidade (25)

| Controle | Severidade | MITRE ATT&CK |
| --- | --- | --- |
| MFA exigida de todos os usuários | Crítico | T1078.004, T1110.003 |
| MFA exigida dos administradores | Crítico | T1078.004 |
| Administradores com método de MFA registrado | Crítico | T1078.004 |
| Autenticação resistente a phishing para administradores | Alto | T1557, T1539 |
| Autenticação legada bloqueada | Alto | T1110.003, T1078.004 |
| Usuários com método de MFA registrado | Alto | T1078.004, T1556.006 |
| Global Administrators somente na nuvem | Alto | T1078.002, T1078.004 |
| Nenhum aplicativo com função administrativa privilegiada | Alto | T1098.003 |
| Nenhum usuário em risco sem tratamento | Alto | T1078.004 |
| Consentimento de usuários a aplicativos limitado | Alto | T1566.002, T1528 |
| Fluxo de código de dispositivo bloqueado | Médio | T1566.002, T1528 |
| Resposta automática a entradas de risco | Médio | T1078.004 |
| Resposta automática a usuários de risco | Médio | T1078.004, T1110 |
| Método resistente a phishing disponível | Médio | T1557 |
| Entre 2 e 5 Global Administrators | Médio | T1078.004, T1098.003 |
| Funções privilegiadas ativadas sob demanda (PIM) | Médio | T1078.004 |
| Convidados com acesso limitado ao diretório | Médio | T1087.004 |
| Nenhum domínio federado | Médio | T1484.002 |
| Sincronização de hash de senha ativa (ambiente híbrido) | Médio | T1110.004 |
| Tomada de contas da nuvem pela sincronização bloqueada | Médio | T1098 |
| Políticas de proteção fora do modo somente relatório | Baixo | – |
| SMS e chamada de voz desativados como MFA | Baixo | T1111 |
| Convites de convidados controlados | Baixo | T1136.003 |
| Fluxo de pedido de consentimento ao administrador ativo | Baixo | – |
| Registro de aplicativos restrito | Baixo | T1098.001 |

### Aplicativos (3)

| Controle | Severidade | MITRE ATT&CK |
| --- | --- | --- |
| Nenhum aplicativo com permissão que leva a Global Administrator | Crítico | T1098.003, T1098.001 |
| Nenhum consentimento amplo de alto impacto a terceiros | Alto | T1528 |
| Nenhum aplicativo de terceiros com leitura de todo o e-mail e arquivos | Médio | T1114.002, T1530 |

### Dispositivos (4)

| Controle | Severidade | MITRE ATT&CK |
| --- | --- | --- |
| Dispositivo em conformidade exigido no acesso | Médio | T1550.001, T1539 |
| Senha do administrador local gerenciada (Windows LAPS) | Médio | T1078.003, T1021 |
| Certificado e tokens da Apple dentro da validade | Médio | – |
| Registro de Windows pessoal bloqueado no Intune | Baixo | T1098.005 |

### Dados (5)

| Controle | Severidade | MITRE ATT&CK |
| --- | --- | --- |
| Links anônimos desativados no SharePoint e no OneDrive | Alto | T1567.002, T1530 |
| Protocolos legados desativados no SharePoint | Médio | T1078.004 |
| Sincronização do OneDrive restrita a computadores da empresa | Baixo | T1530 |
| Saída automática por inatividade no SharePoint | Baixo | T1539 |
| Convidados não podem compartilhar o que não é deles | Baixo | T1567 |

### Detecção e resposta (6)

| Controle | Severidade | MITRE ATT&CK |
| --- | --- | --- |
| Nenhum incidente de severidade alta em aberto | Alto | – |
| Nenhum endereço com pulverização de senhas | Alto | T1110.003 |
| Todo incidente em aberto tem responsável | Médio | – |
| Nenhum incidente em aberto há mais de 7 dias | Médio | – |
| Microsoft Secure Score acima de 70% | Médio | – |
| Simulação de phishing nos últimos 90 dias | Baixo | T1566 |
<!-- controles:fim -->

## Critérios que vale conhecer

- **Funções privilegiadas ativadas sob demanda (PIM).** O controle é reprovado quando há mais de duas atribuições privilegiadas ativas e elas são mais numerosas do que as elegíveis. Duas ficam fora da conta porque as contas de emergência precisam da função ligada o tempo todo. Uma única atribuição elegível não compensa dezenas de permanentes.
- **Respostas automáticas ao risco.** Os dois controles exigem o Microsoft Entra ID P2. Sem essa licença eles contam como reprovados, e não como "não avaliados", porque a exposição existe do mesmo jeito. A correção sugerida diz o que fazer sem a licença.
- **Aplicativos com leitura de todo o e-mail e arquivos.** O portal considera as permissões de aplicativo do Microsoft Graph, do Exchange Online e do SharePoint Online. Um aplicativo que lê as caixas pela API do Exchange conta como um que lê pelo Microsoft Graph.

## Quando um controle aparece como não avaliado

Cada controle depende de uma fonte. Se a permissão não foi aprovada, se o tenant não tem a licença ou se a sua função não lê aquela fonte, o controle fica como **não avaliado**. Ele não conta na nota, o elo do caminho de ataque aparece como "não avaliado" e a técnica do MITRE fica em cinza: o que não foi lido não é mostrado como seguro.

A tela diz o que faltou em dois lugares. No detalhe do controle, em **Por que não foi avaliado**. E no fim da página, em **O que faltou para avaliar tudo**, com cada fonte, quantos controles esperam por ela e o que a libera: a permissão, a função de quem consulta ou a licença. Veja [Permissões](Permissoes).

O **PIM para Grupos** não é lido nesta versão. Se um grupo tem uma função privilegiada, quem pode se tornar membro dele pelo PIM para Grupos não entra nas contagens de administradores, e a tela avisa.

Se o motor de análise não carregar, ou se ele não conseguir avaliar os sinais, a tela diz qual dos dois aconteceu e ainda mostra o que foi coletado: as fontes que não puderam ser lidas e a telemetria de entradas.

## Onde a análise roda

No seu navegador. O servidor coleta os sinais no Microsoft Graph e os envia para a página. O motor de análise, escrito em Rust e compilado para WebAssembly, calcula a nota, os caminhos e as recomendações ali mesmo. Veja [Como funciona](Como-funciona).

## Exportar

O botão **Excel** da tabela de controles leva os indicadores, a pontuação por área, os controles com as consultas KQL, os caminhos de ataque e a cobertura do MITRE. A tabela de endereços da telemetria tem o próprio botão.

O **Excel executivo** da Visão geral leva tudo isso em um arquivo só, com os outros relatórios escolhidos. "Ataque e defesa" já vem marcado na lista.
