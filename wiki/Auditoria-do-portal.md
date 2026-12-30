# Auditoria do portal no WordPress

Abra **Tenant Jornada365 → Auditoria** com uma conta autorizada a administrar as opções do site. Essa visão reúne os eventos de todas as organizações. Para conferir o acesso de uma única organização, use a auditoria dentro do portal com o perfil adequado.

1. Selecione o período disponível dentro da retenção e o tipo de evento. As datas aparecem em UTC.
2. Os quatro totais resumem o período inteiro. Clique em um deles para filtrar a lista. O filtro altera as linhas visíveis e preserva os totais para comparação.
3. Cada página exibe até 50 eventos. Use **Eventos anteriores** para avançar ou **Voltar aos mais recentes** para recomeçar. Os identificadores ficam recolhidos em **Ver detalhes**.
4. Compare os horários com o fuso da hospedagem. Não envie logs brutos ou URLs com parâmetros de autenticação ao abrir uma issue.

| Evento | Leitura |
| --- | --- |
| `login_success` | Entrada aceita. O consentimento pode estar parcial. |
| `report_start` | Início de um trabalho. Pode terminar fora do intervalo. |
| `report_done` | Resultado entregue pelo processamento. Confira a cobertura em [Verificação dos relatórios](Verificacao-dos-relatorios). |
| `report_error` | Uma geração falhou. Confira o relatório, o código e o horário. |
| `request_error` | A API do portal não conseguiu responder à solicitação. |
| `audit_ceiling` | O teto de eventos anônimos foi atingido. A trilha desse período pode estar incompleta. |

Um dia com dez inícios e nove conclusões não equivale automaticamente a 90% de sucesso. A auditoria conta eventos, sem correlacionar cada execução. Se a consulta ao banco falhar, a tela indica indisponibilidade. A retenção limita inclusive o que aparece antes da limpeza do WP-Cron.
