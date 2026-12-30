# Segurança e IA

A área reúne governança de IA, eventos do diretório, Defender, acesso condicional, políticas de autenticação, permissões de aplicativos e pontuações. Os relatórios são consultados sob demanda. A triagem de incidentes e a resposta em tempo real continuam nas ferramentas de segurança da organização.

## Segurança de IA

![Exemplo com duas aplicações e resultados das políticas da organização](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/aigov-pt-br.webp)

1. Comece pelas permissões de **aplicativo**. Confira o responsável, a necessidade e a extensão do acesso sem usuário conectado.
2. Revise as permissões delegadas a toda a organização e depois as individuais. Cada linha combina cliente, permissão e modalidade. Múltiplas concessões individuais podem compartilhar uma linha.
3. Confira a política de consentimento e o limite de compartilhamento de SharePoint e OneDrive. Permitir links anônimos não comprova que um documento tenha sido exposto.
4. Quando habilitado, o inventário lista identidades de agentes do Entra, com estado e modelo quando disponíveis. Verifique com os responsáveis as identidades habilitadas sem finalidade conhecida.

O portal identifica o Microsoft Graph pelo recurso e procura permissões das famílias AiEnterpriseInteraction, Copilot, Agent e IdentityRiskyAgent. Outros recursos, modelos externos, aplicativos de IA sem esses escopos e agentes sem identidade no Entra podem ficar fora da lista. Uma concessão indica capacidade autorizada. Para confirmar uso ou investigar interação com conteúdo, consulte fontes próprias da organização.

O inventário usa a [lista de identidades de agentes do Microsoft Graph](https://learn.microsoft.com/en-us/graph/api/agentidentity-list?view=graph-rest-1.0). Está desligado por padrão. O operador precisa habilitar **Identidades de agentes do Microsoft Entra** em Módulos no WordPress. Um administrador de cada tenant avalia a permissão delegada `AgentIdentity.Read.All`. A conta também precisa de uma função compatível. Este inventário não representa a totalidade de agentes do Copilot Studio ou de agentes de terceiros.

## Uso do Copilot

![Contas habilitadas e ativas por aplicativo em uma empresa fictícia](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/copilot-pt-br.webp)

O módulo de uso consulta o [resumo do Microsoft 365 Copilot](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/admin-settings/reports/copilotreportroot-getmicrosoft365copilotusercountsummary) com `Reports.Read.All` e período D28. A data de atualização do relatório pode ser anterior à data em que você o gerou.

Na imagem, 28 das 36 contas habilitadas usaram o Copilot em pelo menos um aplicativo. A adoção é 77,8%. Somar as barras contaria a mesma pessoa mais de uma vez. As oito contas restantes são um ponto de partida para entender adoção, treinamento e atribuição de licença. A ausência de atividade por si só não justifica remover uma licença.

Não há leitura de prompts, respostas ou arquivos. A cobertura do resumo depende do produto e da licença. Um travessão representa ausência de medição válida. Com zero contas habilitadas, a taxa não é calculada.

## Alterações no Entra

![Eventos de auditoria em sete datas UTC agrupados por resultado e categoria](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/changes-pt-br.webp)

Com `AuditLog.Read.All`, o portal consulta [eventos de diretório](https://learn.microsoft.com/en-us/graph/api/directoryaudit-list?view=graph-rest-1.0) desde a meia-noite UTC de seis dias atrás até o instante da coleta. Hoje é um dia parcial. Uma operação pode gerar vários eventos. Falhas e tempos esgotados ficam juntos e resultados desconhecidos ficam à parte.

Abra a auditoria do Entra no intervalo indicado para investigar uma mudança de função ou falha. O relatório mantém totais, operação, categoria e data, sem nomes dos responsáveis e dos alvos. Uma falha isolada não caracteriza um incidente.

## Cobertura e exportação

Confira o estado das fontes antes de comparar períodos. Nas coleções limitadas a 40 páginas, a existência de uma próxima página marca a coleta como parcial. O portal pode mostrar o que pôde ler enquanto outras fontes estão indisponíveis. O perfil do portal determina quais telas abrem e a Microsoft determina quais dados a conta pode ler.

[Permissões](Permissoes) · [Verificação dos relatórios](Verificacao-dos-relatorios) · [Acesso adicional](Acesso-adicional) · [Auditoria do portal](Auditoria-do-portal)
