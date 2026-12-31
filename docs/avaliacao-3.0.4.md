# Gráficos e arquitetura do Tenant Jornada365 3.0.4

[Dispositivos](assets/devices-charts-pt-br.webp) · [Grupos](assets/report-groups-pt-br.webp) · [Visão geral](assets/overview-pt-br.webp) · [Desempenho](desempenho.md)

## Decisão de arquitetura

Para o portal instalado em WordPress, a recomendação é **TypeScript para o desenvolvimento da interface**, **Rust para processamento local com ganho medido** e **PHP para a integração com o WordPress e o servidor atual**. A hospedagem recebe um ZIP. A compilação é feita antes da distribuição.

O GitHub calculou, na consulta feita sobre a versão 3.0.3, 1.862.930 bytes de PHP (52,0%), 1.322.986 de JavaScript (36,9%) e 198.413 de Rust (5,5%). O restante correspondia a CSS e Python. Esses números são um registro do [endpoint de linguagens](https://docs.github.com/en/rest/repos/repos#list-repository-languages) e podem mudar após a publicação. O [Linguist](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-repository-languages) classifica os arquivos do repositório. Essa métrica inclui fontes e testes reconhecidos. Ela não mede quanto tempo a aplicação passa em cada linguagem, a latência do Graph, o número de operações executadas ou o volume de dados entregue ao navegador.

| Opção | Responsabilidade recomendada | Hospedagem e operação | Principal custo ou limite |
| --- | --- | --- | --- |
| PHP com WordPress | Sessões, autorização, configurações, relatórios do servidor e atualizações | Mantém o ambiente atual | Coletas longas precisam respeitar limites do provedor e do Graph |
| TypeScript compilado em JavaScript | Componentes, modelos de dados, filtros, estados de carregamento e interações | O navegador executa o JavaScript distribuído. O compilador fica no desenvolvimento | Os tipos precisam ser acompanhados de validação dos dados recebidos |
| Rust em WebAssembly | Operações repetidas em memória, regras de postura, ordenação e contagem de filtros | Módulo local sob a política de execução do painel | A cópia e a indexação de dados têm custo. Há uma alternativa em JavaScript para os filtros |
| C# com ASP.NET Core em .NET 10 LTS | Serviço independente para filas de coleta, tarefas de longa duração e integração com o Microsoft Graph | Exige ambiente de execução, implantação, monitoramento e identidade próprios | Acrescenta uma fronteira de autorização entre o plugin e o novo serviço |

O [modelo de plugins do WordPress](https://developer.wordpress.org/plugins/plugin-basics/) utiliza um ponto de entrada PHP. A [migração incremental para TypeScript](https://www.typescriptlang.org/docs/handbook/migrating-from-javascript.html) preserva as telas existentes. A [interface entre JavaScript e WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts) permite transferir a parte numérica para o motor local.

**Quando separar o servidor.** Se medições mostrarem filas de leitura competindo com usuários interativos, ou se surgirem coletas agendadas que precisem sobreviver ao ciclo de uma requisição, vale testar C# e ASP.NET Core em um serviço independente. O [.NET 10 tem suporte LTS](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core) e a Microsoft mantém [clientes do Graph para .NET e outras linguagens](https://learn.microsoft.com/en-us/graph/sdks/create-client). Uma prova de conceito deve usar um relatório somente leitura, preservar o isolamento por organização e comparar tempos p50/p95, memória, falhas e custos. O suporte a um processo persistente no plano de hospedagem atual não foi confirmado. Esta versão não cria esse serviço, não transfere credenciais para outra infraestrutura e não solicita permissões novas.

## O que causava o desalinhamento

O corpo da visualização centralizava verticalmente o conjunto de gráfico e legenda. Ao juntar uma legenda com uma linha e outra com três, a segunda ocupava mais altura e deslocava o centro do anel para cima. No cenário fictício, a diferença vertical foi de **32,55 pixels CSS** em uma janela de 1.536 pixels de largura. Uma captura com outro zoom pode apresentar outra distância.

![Anéis alinhados e versões do sistema em ordem de frequência](assets/devices-charts-pt-br.webp)

Na 3.0.4 o cartão ancora a área de desenho no início da linha. A legenda cresce independentemente do gráfico. As colunas adjacentes compartilham as linhas de título e corpo quando o navegador oferece [subgrid](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Grid_layout/Subgrid). A lista de versões usa uma linha por versão quando houver espaço. O teste com a mesma distribuição mediu **0 px** de diferença. Em telas estreitas, os gráficos podem ser empilhados para preservar a leitura.

- **Dispositivos.** Aponte para uma fatia ou use a legenda para ver a quantidade correspondente. As ações de filtro podem ser ativadas pelo teclado. A tabela aberta a partir do gráfico leva em conta a altura do cabeçalho fixo.
- **Grupos.** As três barras representam tipo, origem e associação. Os números de uma coluna não devem ser somados aos da coluna vizinha. Equipes, grupos de segurança e atribuição de funções podem se sobrepor. A composição é exibida quando as contagens foram solicitadas.
- **Visão geral.** As barras de contas e de licenças começam na mesma altura. O tipo da conta e o estado de habilitação são dimensões diferentes. Quando existe um único produto com capacidade conhecida, a ocupação é comparada com a capacidade. No exemplo de 14 atribuições para 20 licenças aparecem 70% e seis disponíveis. Se houver excesso, o texto preserva o percentual acima de 100%.

O [componente TypeScript](../frontend/charts.ts) concentra anéis, barras e medidores. Os dados e as cores também alimentam a exportação. Quando categorias somadas excedem o total, barras independentes substituem o anel. Quando faltam categorias para completar a distribuição, o restante é identificado. Contagens não lidas não viram zero e uma fatia muito pequena não recebe área maior que sua participação.

## O que o novo motor Rust acelera

Em uma tabela de dispositivos, escolher um filtro deve atualizar a contagem de opções nos demais filtros. O motor 1.3.0 calcula as combinações usando códigos inteiros gerados no navegador. Um índice é reutilizado enquanto a origem dos dados permanece a mesma. O caminho otimizado cobre 5 mil a 500 mil linhas, dois a oito filtros e até 8.192 opções somadas. O caminho JavaScript cobre as outras situações e módulos indisponíveis ou incompatíveis.

| Cenário fictício | JavaScript, cinco seleções | Com o motor, cinco seleções |
| --- | ---: | ---: |
| 60 mil linhas, três filtros | 66,46 ms | 16,11 ms |
| 60 mil linhas, seis filtros | 131,19 ms | 28,14 ms |

O ensaio inclui a construção do índice e as ações da tabela com o DOM simulado e o módulo já carregado. Não abrange o tempo do Microsoft Graph, o download ou a pintura da tela. [Método, limites e comandos para reprodução](desempenho.md).

## Como conferir

Execute a suíte PHP e JavaScript, compile o TypeScript e confira o binário Rust conforme o [guia de contribuição](../CONTRIBUTING.md). Em uma cópia local descartável do WordPress configurada para a demonstração, execute o [roteiro de capturas](assets/README.md) com a opção `--charts`. O teste compara centros e diâmetros de anéis lado a lado, topos dos cartões, posição e espessura das barras e transbordamento horizontal. A tolerância é de um pixel CSS. Os exemplos usam dados fictícios e não representam o estado de um ambiente de produção.
