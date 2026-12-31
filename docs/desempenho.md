# Desempenho e implantação

O Tenant Jornada365 é um portal de código aberto para relatórios de Microsoft 365 no WordPress. O inventário e os relatórios do Intune usam etapas curtas, compatíveis com hospedagem compartilhada. [Portal gratuito](https://tenant.jornada365.cloud/)

## Filtros combinados na versão 3.0.4

No inventário de dispositivos, escolha uma versão do sistema e observe as quantidades em **Release** e **Build do Windows**. Cada lista considera os filtros das outras colunas. Assim, ainda é possível trocar a própria seleção e ver quantos dispositivos cada alternativa inclui. O catálogo e as atribuições de aplicativos do Intune usam o mesmo recurso.

O motor Rust/WebAssembly 1.3.0 conta as opções e identifica as linhas visíveis em uma passagem. A tabela guarda localmente um código de dois bytes por linha e filtro, além do dicionário de rótulos. Em 60 mil linhas e seis filtros, os códigos ocupam 720 mil bytes. O motor recebe apenas códigos e devolve contagens, ordem das opções e posições das linhas. O índice é descartado quando mudam a pesquisa, o segmento, o conjunto de linhas ou os dados da tabela. O arquivo WebAssembly cresceu 1.239 bytes, de 216.333 para 217.572 bytes.

O cálculo aplica-se a conjuntos de 5 mil a 500 mil linhas, com 2 a 8 seletores de colunas distintas e até 8.192 opções somadas. O navegador inicia o carregamento ao apontar para um filtro ou navegar até ele pelo teclado. A seleção funciona em JavaScript enquanto o módulo carrega, se a versão em cache for antiga, em caso de erro ou fora desses limites. Não há consultas adicionais ao Graph.

### Tempo para combinar filtros

| Linhas e filtros | Primeira seleção em JS | Primeira com motor | Cinco seleções em JS | Cinco com motor | Ganho nas cinco |
| --- | ---: | ---: | ---: | ---: | ---: |
| 5.000 × 3 | 2,00 ms | 1,57 ms | 9,14 ms | 4,77 ms | 1,92× |
| 5.000 × 6 | 3,79 ms | 2,13 ms | 15,88 ms | 7,71 ms | 2,06× |
| 60.000 × 3 | 15,59 ms | 10,11 ms | 66,46 ms | 16,11 ms | 4,13× |
| 60.000 × 6 | 31,16 ms | 17,56 ms | 131,19 ms | 28,14 ms | 4,66× |

Para reproduzir, execute `node tests/js/measure-facets.js`. O ensaio usa dados fictícios, a tabela do plugin e o DOM simulado dos testes. A primeira seleção inclui a construção do índice. A mediana de 11 rodadas após cinco de aquecimento inclui o tratamento do evento e a atualização da tabela, com o módulo já carregado. O ensaio alterna a ordem das implementações e confere contagens, identidade e ordem das linhas. Ambiente de referência em Windows x64 com Node.js 26.1.0. Os números variam por equipamento e distribuição dos dados. Não incluem download, renderização gráfica do navegador ou coleta do relatório.

## Ordenação de datas na versão 3.0.3

Ao ordenar uma tabela grande por **Último login**, **Criado em** ou **Última sincronização**, o portal pode usar o motor Rust/WebAssembly 1.2.0. A parte nova ocupa 4.835 bytes no módulo de 216.333 bytes. A página usa o mesmo arquivo para ordenar números e datas e calcular a postura de segurança.

Para uma seleção de 5 mil a 500 mil linhas, o navegador entrega somente as datas ISO ao motor e recebe as posições das linhas. O intervalo aceito e a ordem de desempate são os mesmos na tabela e na exportação. Datas em branco e a data sentinela do Graph (`0001-01-01`) ficam no fim em ambas as direções. Os valores seguem a ordem textual ISO já usada na versão anterior. Se uma coluna misturar fusos, essa ordem pode diferir da ordem cronológica em UTC. A exibição continua no idioma do leitor.

O navegador usa JavaScript enquanto o módulo carrega ou se estiver indisponível, desatualizado ou falhar. Colunas mistas, datas em formatos locais e textos livres também continuam com o comparador JavaScript. A ordenação dispensa novas chamadas ao Microsoft Graph.

| Linhas fictícias | Coluna | JavaScript | Com o motor 1.2.0 pronto |
| ---: | --- | ---: | ---: |
| 5.000 | Último login com hora e milissegundos | 9,94 ms | 2,63 ms |
| 5.000 | Dia sem horário | 8,40 ms | 2,22 ms |
| 60.000 | Último login com hora e milissegundos | 158,15 ms | 40,39 ms |
| 60.000 | Dia sem horário | 110,37 ms | 27,67 ms |

Execute `node tests/js/measure-sort.js --dates` na raiz do repositório para repetir a comparação. A medição em Windows x64 com Node.js 26.1.0 alternou as implementações, descartou cinco rodadas de aquecimento e usou a mediana das 21 seguintes. O teste confere a identidade de cada linha em cada posição. Inclui o preparo das chaves, a cópia para o módulo e a recuperação das linhas ordenadas. O tempo de rede, a inicialização do motor e o desenho da página ficam fora da medição. O ganho observado se aplica apenas a essa etapa local.

## Ordenação local de tabelas na versão 3.0.2

Ao passar o ponteiro ou levar o foco ao cabeçalho de uma tabela de 5 mil a 500 mil linhas, o portal prepara o mesmo motor Rust/WebAssembly 1.1.0 que atende à tela **Ataque e defesa**. O módulo de 211.498 bytes é compartilhado pela página. O primeiro clique funciona durante o carregamento. O servidor continua usando PHP e dispensa a instalação de Rust.

Para ordenar uma coluna numérica, o navegador entrega ao motor apenas os valores da coluna e recebe as posições das linhas. Os empates conservam a sequência original. Valores ausentes ficam no fim nas duas direções e zero continua sendo uma medição válida. A tabela e a exportação usam a mesma ordem. JavaScript cuida dos textos, das datas, das colunas mistas e das listas fora do intervalo. Também assume a ordenação se o módulo estiver indisponível ou for de uma versão antiga.

### Medição com dados fictícios

| Linhas | Coluna | JavaScript | Com o motor pronto |
| ---: | --- | ---: | ---: |
| 5.000 | Dias, com valores ausentes | 1,85 ms | 0,92 ms |
| 5.000 | Pontuações decimais | 2,16 ms | 1,02 ms |
| 60.000 | Dias, com valores ausentes | 26,27 ms | 8,21 ms |
| 60.000 | Pontuações decimais | 36,65 ms | 11,52 ms |

Para reproduzir, execute `node tests/js/measure-sort.js` na raiz do repositório. A tabela mostra a mediana de 21 rodadas após cinco de aquecimento no Node.js 26.1.0 em Windows x64. O teste alterna a ordem das duas implementações e compara a posição de cada linha. A medição inclui a leitura das chaves, a transferência para o módulo e a recuperação das linhas ordenadas em memória. A coleta no Graph, o download do módulo e o desenho da tela ficam fora da medição. O tempo observado varia conforme o computador e o navegador.

## Memória durante a entrega na versão 3.0.2

O PHP lê o resultado comprimido em blocos de 16 KiB e descomprime um por vez. Isso evita manter outra cópia de todo o documento na memória. Na preparação de listas ordenadas, o servidor também reaproveita o JSON de cada linha ao montar os blocos de até 500 itens.

Em PHP 8.5.14, com 60 mil linhas fictícias e 2.894.887 bytes comprimidos, o pico adicional de memória durante o envio caiu de 3.569.144 para 159.936 bytes (95,5%). Na ordenação no servidor, a mediana de três execuções caiu de 477,0 para 372,6 ms. O conteúdo recebido foi idêntico byte a byte nas duas versões.

Use `php tests/php/measure-delivery.php` com PHP 8.2 ou posterior para repetir a medição. O teste usa o PHP em linha de comando e descarta a saída após calcular seu resumo SHA-256. A medição de pico registra apenas a memória extra alocada na etapa indicada. O WordPress, o servidor de hospedagem e outros plugins podem manter seus próprios buffers.

## Consultas ao Intune na versão 1.4

- **Apps descobertos** agrupa o inventário a cada página. A consulta adicional ao catálogo de aplicativos publicados ocorre quando a homologação automática pelo Intune está ativa.
- **Grupos** abre o inventário com até 999 grupos por página do Graph. Para consultar os membros diretos e os proprietários de um grupo, selecione sua linha e escolha **Consultar contagens deste grupo**. Para filtrar ou exportar as contagens de todos os grupos, escolha **Contar membros e proprietários de todos os grupos**. Essa consulta pode levar mais tempo em diretórios grandes. Um travessão indica contagem indisponível. Os grupos sincronizados e os gerenciados pelo Exchange têm restrições de leitura de proprietários no Graph. O serviço também documenta limitações para listar entidades de serviço em membros e proprietários na v1.0. [Inventário de grupos](https://learn.microsoft.com/graph/api/group-list?view=graph-rest-1.0) · [Membros diretos](https://learn.microsoft.com/graph/api/group-list-members?view=graph-rest-1.0) · [Proprietários](https://learn.microsoft.com/graph/api/group-list-owners?view=graph-rest-1.0)
- **Usuários** salva o cursor e as linhas já lidas a cada duas páginas ou antes, se o tempo da etapa terminar. Se a conexão continuar falhando após as tentativas automáticas, uma consulta com progresso pode aparecer como **Pausado** em **Meus relatórios**. Escolha **Retomar relatório** na mesma sessão enquanto ele estiver disponível. A retomada respeita o intervalo que o Graph indicou.
- **Apps gerenciados** combina o catálogo e o relatório agregado de falhas. Abra um aplicativo para consultar os dispositivos afetados e o código informado pelo Intune. Uma contagem ausente aparece como indisponível.
- **Atribuições do catálogo** combina plataforma, aplicativo, intenção, tipo de destino, destino e cobertura. Por exemplo, escolha *iOS/iPadOS*, *Obrigatória* e *Grupo incluído* para exportar somente as atribuições correspondentes. O tipo de destino diferencia os grupos excluídos e os destinos de todo o tenant. Se o diretório não permite ler o nome do grupo, o relatório conserva o ID. A cobertura distingue aplicativos sem atribuições de consultas incompletas.
- **Plataforma do catálogo** vem do tipo de aplicativo informado pelo Intune. Aplicativos web genéricos aparecem como *Web*. Um tipo sem plataforma identificável aparece como *Indeterminado*. O relatório busca atribuições em lotes de até 20 aplicativos, acompanha as páginas adicionais e retoma as leituras temporariamente limitadas. [Tipo mobileApp no Graph](https://learn.microsoft.com/graph/api/resources/intune-apps-mobileapp?view=graph-rest-1.0) · [Lotes JSON](https://learn.microsoft.com/graph/json-batching)
- **Dispositivos** carrega os detalhes de política quando você seleciona um dispositivo com problema de conformidade. Assim, abrir o inventário dispensa uma consulta de políticas para cada dispositivo.

Na validação local com 2.400 versões distribuídas por 100 aplicativos fictícios, as linhas brutas da coleta anterior ocupavam 443.001 bytes em JSON. O estado completo da coleta agrupada ocupou 198.627 bytes, uma redução de 55,2%. Com a homologação automática pelo Intune desabilitada, a consulta ao catálogo foi dispensada. O tempo em um tenant real depende do volume de dados, do tempo de resposta do Graph e dos intervalos de espera indicados pela Microsoft. [Relatórios do Intune](https://learn.microsoft.com/intune/device-management/reports/ref-graph-available-reports) · [Limites do Microsoft Graph](https://learn.microsoft.com/graph/throttling)

## O que o navegador baixa na versão 3.0.1

Na 3.0.0, a página pública já carregava todos os scripts do portal. Na 3.0.1, as telas ficam em arquivos por área e só chegam depois da entrada.

| Momento | 3.0.0 | 3.0.1 |
| --- | --- | --- |
| Página pública, antes de entrar | 602 KB (174 KB comprimidos) | 117 KB (37 KB comprimidos) |
| Depois de entrar, na primeira visita | os mesmos 602 KB | 771 KB no total (240 KB comprimidos) |

O total depois da entrada cresceu com as telas e os recursos novos. O navegador guarda os arquivos entre as visitas e baixa outros quando o plugin é atualizado. Os valores somam os arquivos JavaScript do plugin; a compressão depende do servidor.

## Memória do servidor na versão 2.1

As listas longas ficam comprimidas no banco em partes de 500 linhas, e o resultado é enviado ao navegador enquanto é descomprimido. A tabela mostra o maior uso de memória de uma etapa em uma simulação do Microsoft Graph, com limite de 256 MB e 40 MB reservados para o WordPress.

| Relatório | Volume | Pico |
| --- | --- | --- |
| Usuários | 60 mil contas | 86 MB |
| MFA | 60 mil contas | 74 MB |
| Uso e adoção | 60 mil contas | 82 MB |
| Caixas de correio | 60 mil caixas | 96 MB |
| Armazenamento | 60 mil itens | 104 MB |
| Dispositivos | 40 mil dispositivos | 140 MB |

Um limite de 256 MB no PHP atende a esses volumes. Outros plugins e o tema também usam essa memória, então confira o valor em **Ferramentas → Saúde do Site → Informações → Servidor**. Se a hospedagem interromper uma etapa duas vezes, o portal encerra o relatório e informa se a causa foi memória ou tempo.

O navegador pede o resultado novamente se a conexão cair durante a entrega. O servidor só apaga a cópia depois da confirmação de recebimento.

## O que causava a espera

- O tempo anunciado para uma etapa do relatório podia ser menor que o tempo de uma chamada ou de uma espera por limite do Microsoft Graph.
- Algumas consultas complementares percorriam muitas páginas antes de devolver progresso, mesmo quando a parte principal do relatório já tinha avançado.
- O navegador podia consultar indefinidamente um trabalho em execução. Uma falha no carregamento inicial também podia deixar apenas o indicador de carregamento visível.

## Melhorias da versão 1.2.2

- Cada etapa de leitura tem um orçamento de 20 segundos no servidor. O estado acompanha a leitura em etapas e a próxima consulta respeita o tempo informado pelo Microsoft Graph quando há limite.
- A busca de registro MFA para o relatório de privilégios parte das contas encontradas no relatório. Isso evita percorrer todo o diretório para esse complemento.
- O navegador limita o tempo de cada chamada de relatório e a duração da espera. O painel informa falhas e permite cancelar a espera ou tentar novamente.
- A ordenação calcula uma chave por linha, e a tabela mantém sua rolagem ao ordenar. Em telas estreitas, pesquisa, exportação e paginação podem se reorganizar sem cortar a tabela.

## Acompanhamento em homologação

Em tabelas com pelo menos 2.000 linhas, a busca prepara um índice em memória quando o leitor entra no campo. O navegador trabalha em pequenos intervalos e reaproveita os resultados quando a palavra é refinada. O índice pertence à tabela da aba e é descartado ao atualizar seus dados. Isso acelera a busca local depois que o relatório chega do Graph.

Quando o Graph informa uma espera, o portal exibe quantas páginas já recebeu e o horário previsto para retomar. O próximo pedido respeita o intervalo indicado pelo serviço. Uma etapa que avançou a paginação pode continuar imediatamente, mesmo quando o contador de linhas exibido ainda é o mesmo.

Abra um relatório com volume representativo de dados, por exemplo o de privilégios e MFA. Registre o tempo total, as solicitações que retornam HTTP 429 e se o progresso volta a avançar depois da espera indicada. Repita com a mesma seleção e o mesmo usuário para comparar alterações. Em uma tela estreita, valide a rolagem da tabela até a última coluna e os controles de pesquisa, filtro e exportação.

Se os relatórios demoram porque a Microsoft limita a taxa, registre o relatório afetado, a hora do teste, a quantidade aproximada de objetos e o código HTTP. Isso permite diferenciar limite remoto de interrupção na hospedagem. Remova tokens, nomes, identificadores de tenant e dados de relatórios ao compartilhar os registros. [Orientações de throttling do Microsoft Graph](https://learn.microsoft.com/en-us/graph/throttling)

A duração em uso real depende da hospedagem e do tenant Microsoft Entra. Para comparar duas versões, registre o tempo de geração com o mesmo relatório, a mesma conta e volumes de dados semelhantes.

## Ordenação de categorias na versão 3.0.6

Em colunas com muitos valores repetidos, o navegador ordena os rótulos distintos com a comparação local do idioma. O motor em Rust/WebAssembly posiciona os índices das linhas por categoria e mantém empates na ordem original. Na ausência da função ou do módulo, o código usa JavaScript. A distribuição inclui os valores ausentes e todas as páginas do recorte.

| Linhas | Rótulos | Comparação por linha em JavaScript | Categorias e WebAssembly |
| ---: | ---: | ---: | ---: |
| 5.000 | 64 | 13,70 ms | 1,08 ms |
| 5.000 | 512 | 19,54 ms | 2,32 ms |
| 60.000 | 64 | 186,34 ms | 12,58 ms |
| 60.000 | 512 | 264,43 ms | 13,82 ms |

Medições em Windows x64, Node.js 26.1.0 e pt-BR. Execute `node tests/js/measure-ranks.js` na raiz do repositório. A comparação usa medianas locais de 21 pares depois de cinco aquecimentos e verifica a ordem das linhas. A melhoria combina a mudança de algoritmo e o uso de WebAssembly. Estes tempos não incluem rede, renderização, autenticação ou consulta ao Graph.
