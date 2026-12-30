# Segurança e IA

A área reúne governança de IA, eventos do diretório, Defender, acesso condicional, políticas de autenticação, permissões de aplicativos e pontuações. Os relatórios são consultados sob demanda. A triagem de incidentes e a resposta em tempo real continuam nas ferramentas de segurança da organização.

## Segurança de IA

![Exemplo com duas aplicações e resultados das políticas da organização](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/aigov-pt-br.webp)

1. Comece pelas permissões de **aplicativo**. Confira o responsável, a necessidade e a extensão do acesso sem usuário conectado. Identifique a rotina que depende dele antes de reduzir uma autorização.
2. Revise as permissões delegadas a toda a organização e depois as individuais. O consentimento delegado para todos ainda depende dos direitos de quem entrou. Cada linha combina cliente, permissão e modalidade. Múltiplas concessões individuais podem compartilhar uma linha.
3. Confira a política de consentimento e o limite de compartilhamento de SharePoint e OneDrive. Permitir links anônimos não comprova que um documento tenha sido exposto.
4. Quando habilitado, o inventário lista identidades de agentes do Entra, com estado e modelo quando disponíveis. Verifique com os responsáveis as identidades habilitadas sem finalidade conhecida.

Na versão 3.0.3, a primeira recomendação acompanha essa ordem. Dentro de cada grupo, aparecem primeiro as linhas que indicam escrita, depois as que precisam de conferência e por último as que indicam leitura. A coluna **Capacidade** usa a ação explícita da permissão no [catálogo do Microsoft Graph](https://learn.microsoft.com/graph/permissions-reference). Por exemplo, o nome AgentInstance.ReadWrite.All indica escrita e AiEnterpriseInteraction.Read.All indica leitura. O sufixo All por si só não indica escrita. Ações desconhecidas ficam em **Conferir permissão**.

**Linhas com escrita** conta combinações de aplicativo, permissão e alcance. Uma dessas linhas pode também contar em **Permissões sem usuário** ou **Delegadas para todos**. Não some os indicadores. Use os filtros da tabela para verificar cada conjunto. Com uma fonte parcial, o destaque indica a primeira linha disponível na amostra e os totais afetados ficam sem valor.

O portal identifica o Microsoft Graph pelo recurso e procura permissões das famílias AiEnterpriseInteraction, Copilot, Agent e IdentityRiskyAgent. Outros recursos, modelos externos, aplicativos de IA sem esses escopos e agentes sem identidade no Entra podem ficar fora da lista. Uma concessão indica capacidade autorizada. Para confirmar uso ou investigar interação com conteúdo, consulte fontes próprias da organização.

O inventário usa a [lista de identidades de agentes do Microsoft Graph](https://learn.microsoft.com/en-us/graph/api/agentidentity-list?view=graph-rest-1.0). Está desligado por padrão. O operador precisa habilitar **Identidades de agentes do Microsoft Entra** em Módulos no WordPress. Um administrador de cada tenant avalia a permissão delegada `AgentIdentity.Read.All`. A conta também precisa de uma função compatível. Este inventário não representa a totalidade de agentes do Copilot Studio ou de agentes de terceiros.

## Uso do Copilot

![Contas habilitadas e ativas por aplicativo em uma empresa fictícia](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/copilot-pt-br.webp)

O módulo de uso consulta o [resumo do Microsoft 365 Copilot](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/admin-settings/reports/copilotreportroot-getmicrosoft365copilotusercountsummary) com `Reports.Read.All` e período D28. A data de atualização do relatório pode ser anterior à data em que você o gerou.

Na imagem, 28 das 36 contas habilitadas usaram o Copilot em pelo menos um aplicativo. A adoção é 77,8%. Somar as barras contaria a mesma pessoa mais de uma vez. As oito contas restantes são um ponto de partida para entender adoção, treinamento e atribuição de licença. A ausência de atividade por si só não justifica remover uma licença.

### Como interpretar zero e campos em branco

| Contas habilitadas | Contas ativas | Leitura |
| --- | --- | --- |
| 0 | 0 | A Microsoft informou zero nos dois campos. A taxa não se aplica porque o denominador é zero. |
| 10 | 0 | A taxa é 0%. As dez contas habilitadas ficaram sem atividade registrada na janela. |
| 10 | — | O total de ativas está ausente. Não é possível calcular a taxa nem o saldo sem atividade. |
| 10 | 12 | A contagem é inconsistente. O portal mantém os valores informados e omite a taxa. |

O painel nomeia os aplicativos com dados ausentes ou inconsistentes. O gráfico de atividade usa apenas aplicativos com pelo menos uma conta habilitada e contagens válidas. A tabela também mostra os demais aplicativos identificados pela fonte. Se faltarem todas as linhas de aplicativos, o painel avisa que o detalhamento não chegou. Um produto ausente no arquivo não comprova ausência de uso.

Confira a data de atualização, a atribuição das licenças e o [relatório de uso do centro de administração](https://learn.microsoft.com/microsoft-365/admin/activity-reports/microsoft-365-copilot-usage). Em geral, os dados aparecem até 48 horas após o fim do dia em UTC. O resumo cobre o uso licenciado. A atividade do Copilot Chat sem licença fica fora da consulta. Não há leitura de prompts, respostas ou arquivos.

## Alterações no Entra

![Eventos de auditoria em sete datas UTC agrupados por resultado e categoria](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/changes-pt-br.webp)

Com `AuditLog.Read.All`, o portal consulta [eventos de diretório](https://learn.microsoft.com/en-us/graph/api/directoryaudit-list?view=graph-rest-1.0) desde a meia-noite UTC de seis dias atrás até o instante da coleta. Hoje é um dia parcial. Uma operação pode gerar vários eventos. Falhas e tempos esgotados ficam juntos e resultados desconhecidos ficam à parte.

A primeira operação é a que concentra o maior número absoluto de falhas ou tempos esgotados. Em caso de empate aparece primeiro a operação com maior volume de eventos. O botão **Ver operações com falhas** filtra a tabela sem excluir as demais operações da consulta.

| Indicador | Cálculo no exemplo |
| --- | --- |
| **Parcela das falhas** | Se a operação concentrou 6 das 10 falhas observadas, ela representa 60% das falhas. |
| **Taxa na operação** | Se a operação registrou 100 eventos e 6 falharam, a taxa nessa operação é 6%. |

Os dois cálculos incluem tempos esgotados. Sem falhas na consulta, a parcela fica sem valor. Com coleta parcial, ambos os números descrevem apenas os eventos recebidos e o gráfico diário fica oculto. A comparação entre períodos exige janelas e coberturas equivalentes.

Abra a auditoria do Entra no intervalo indicado, filtre pelo nome da operação e compare os horários e motivos com as mudanças aprovadas pela equipe responsável. O relatório mantém totais, operação, categoria e data, sem nomes dos responsáveis e dos alvos. Uma falha isolada não caracteriza um incidente.

## Cobertura e exportação

Confira o estado das fontes antes de comparar períodos. Nas coleções limitadas a 40 páginas, a existência de uma próxima página marca a coleta como parcial. O portal pode mostrar o que pôde ler enquanto outras fontes estão indisponíveis. O perfil do portal determina quais telas abrem e a Microsoft determina quais dados a conta pode ler.

[Permissões](Permissoes) · [Verificação dos relatórios](Verificacao-dos-relatorios) · [Acesso adicional](Acesso-adicional) · [Auditoria do portal](Auditoria-do-portal)
