# Licenças e custo

**Licenças & uso → Licenciamento** responde a quatro perguntas, uma em cada grupo de números: o que foi comprado, o que está em uso, o que pode ser recuperado e o que pede atenção. Clique em um número para ver as linhas que ele conta.

![Tela de licenciamento de uma empresa fictícia, com os números em quatro grupos e o custo mensal, ocioso e recuperável.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/licensing-pt-br.webp)

## O que conta como lugar

Um **lugar** é uma licença com quantidade limitada, que se atribui a uma pessoa. Os totais da tela contam lugares.

| Tipo na tela | O que é | Entra nos totais |
| --- | --- | --- |
| **Paga** | Produto comprado, como o Microsoft 365 E3 | Sim |
| **Avaliação** | Período de teste de um produto pago, com quantidade limitada | Sim. A parte paga aparece ao lado do total |
| **Desenvolvedor** | O pacote do Microsoft 365 Developer Program | Sim, do mesmo modo |
| **Gratuita** | Produto gratuito ou oferta de autoatendimento com dez mil unidades ou mais, como o Microsoft Power Automate Free | Não |
| **Não por usuário** | Produto da organização, como capacidade e armazenamento | Não |
| **A classificar** | Produto que ainda não está no catálogo da Microsoft usado pelo portal, ou com dez mil unidades ou mais quase sem uso | Sim, se for por usuário e tiver menos de dez mil unidades |
| **Ignorada** | Produto que um administrador tirou das contas | Não |

Abra a linha de um produto para ver o **motivo do tipo**. Se a classificação estiver errada para a sua empresa, corrija em **Preços e classificação**.

Uma avaliação não gera cobrança, mas acaba e tem data de fim, como um produto pago. Por isso ela conta.

### Por que os totais podem ser zero

Se nenhum produto do tenant é feito de lugares, os totais ficam em zero e a tela explica isso no alto. A tabela continua mostrando quantas licenças de cada produto gratuito estão atribuídas.

### Assinatura encerrada

Depois do fim, uma assinatura passa por um período de carência (**Em aviso**), em que tudo continua funcionando. Os lugares desse período contam. Em seguida ela é suspensa, bloqueada e excluída. A partir daí o produto aparece como **Assinatura encerrada** e sai dos totais, mesmo que ainda existam licenças atribuídas.

## Quanto custa

O Microsoft Graph não tem tabela de preços. O custo aparece depois que a empresa registra quanto paga:

1. Abra **Preços e classificação**, no alto da tela.
2. Escolha a moeda e informe o preço de uma unidade por mês, com até quatro casas decimais.
3. Salve. Os valores aparecem na hora, sem gerar o relatório de novo.

Só **Global Administrator** ou **Privileged Role Administrator** registram preços e mudam a classificação. Os preços ficam nas configurações do tenant no portal, e só quem pode abrir esta tela os recebe. A auditoria registra que houve mudança e em quantos produtos, sem os valores.

| Número | Como é calculado |
| --- | --- |
| **Custo mensal estimado** | Preço × lugares comprados, inclusive os que estão em carência |
| **Custo ocioso** | Preço × lugares disponíveis |
| **Recuperável por mês** | Preço × lugares a revisar e sobrepostos, cada licença contada uma vez |

Um produto da organização também pode ter preço: nele, o custo é o preço × as unidades. Produtos gratuitos e avaliações não têm custo. Enquanto um produto pago estiver sem preço, a tela diz quantos faltam.

## O que pode ser recuperado

- **Licenças a revisar.** Contas desabilitadas, convidadas ou sem login há mais tempo que o limite do portal (90 dias por padrão) e que ainda ocupam licença.
- **Licenças sobrepostas.** Pessoas com um produto que já está incluído em outro produto delas. O portal compara os serviços que a Microsoft lista para cada produto do tenant e, além disso, conhece as equivalências mais comuns. Assim ele acompanha as mudanças de composição: a tabela atual da Microsoft, por exemplo, já traz o Defender para Office 365 Plano 1 dentro do Office 365 E3 e do Microsoft 365 E3. Licenças de sala do Teams, de dispositivo e do Windows 365 ficam fora da comparação, porque têm uso próprio.

Confira cada conta antes de remover uma licença. Uma conta desabilitada que só tem licença do Exchange Online pode ser uma caixa compartilhada, que mantém a licença de propósito. Ela aparece como **Possível caixa compartilhada**, na lista para conferência e fora do valor recuperável.

## Quando a Microsoft não informa

| O que aparece | Motivo |
| --- | --- |
| Produtos com **Tipo não lido** | O Microsoft Graph recusou a leitura das assinaturas. Sem ela não dá para saber o que foi comprado e o que é avaliação. |
| Traço em **Inativos c/ licença** | O tenant não tem Microsoft Entra ID P1 ou P2, ou a Microsoft recusou a leitura do último login. A tela diz qual dos dois. |

Um traço quer dizer que o dado não foi lido. Zero quer dizer que foi lido e não há nenhum.
