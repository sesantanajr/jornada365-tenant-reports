# Arquitetura

O projeto tem duas peças: um plugin WordPress, que observa e responde, e um servidor MCP, que pergunta e guarda evidências.

```mermaid
flowchart LR
  subgraph site["Site WordPress"]
    portal["Portal<br>Tenant Jornada365"]
    coleta["Coleta"]
    banco[("j365td_events<br>j365td_runs")]
    saude["Saúde do servidor"]
    api["Abilities API<br>6 consultas de leitura"]
    tela["Falhas e evidências"]
    portal -- "j365tp_event" --> coleta
    portal -- "http_api_debug" --> coleta
    portal -- "erros de PHP" --> coleta
    coleta --> banco
    banco --> tela
    banco --> api
    saude --> tela
    saude --> api
  end
  ms["Microsoft Graph,<br>login e Exchange"]
  mcp["Servidor MCP<br>no seu computador"]
  ia["Claude ou outro<br>assistente"]
  arq["Evidências<br>JSON e Markdown"]
  portal --> ms
  mcp -- "HTTPS, só GET" --> api
  ia -- "stdio" --> mcp
  mcp --> arq
```

## O plugin

| Classe | Papel |
| --- | --- |
| `Collector` | Escuta o portal, as consultas à Microsoft e os erros de PHP. Não muda pedidos nem respostas |
| `Scrubber` | Decide o que pode ser guardado. Endereços e códigos passam por listas de termos conhecidos |
| `Store` | Junta tudo e grava uma vez, no fim do pedido |
| `Health` | Confere o servidor: 16 itens na tela e mais 2 quando o site precisa chamar a si mesmo |
| `Hints` | Traduz códigos em significado e ação |
| `Portal_Data` | Lê as tabelas do portal, só as colunas permitidas |
| `Log_Reader` | Lê o fim do registro de erros do PHP |
| `Evidence` | Monta o pacote `jornada365/evidence@1` |
| `Abilities` | Publica as consultas na [Abilities API](https://developer.wordpress.org/apis/abilities-api/) do WordPress |
| `Access` | Cria, testa e remove a conta do MCP |
| `Admin_Page`, `Site_Health` | Telas no painel |
| `Installer`, `Updater` | Tabelas, permissões, limpeza diária e atualização pelo GitHub |

O plugin carrega antes do portal, em ordem alfabética, e por isso enxerga também os erros da inicialização dele. Uma reserva de 512 KB é devolvida quando a memória acaba, para que o motivo ainda possa ser gravado.

### Eventos do portal

A partir da versão 2.1.0, o portal anuncia o que acontece com `do_action( 'j365tp_event', $evento, $dados )`. Sem ninguém escutando, o anúncio não tem efeito.

| Evento | Dados |
| --- | --- |
| `job_start` | `run`, `report` |
| `job_step` | `run`, `report`, `status`, `ms`, `peak_mb`, `pages` |
| `job_done` | `run`, `report`, `rows`, `seconds` |
| `job_error` | `run`, `report`, `kind`, `status`, `code`, `class`, `where` |
| `job_crash` | `run`, `report`, `reason` (`memory`, `time` ou `killed`), `limit` |
| `maintenance_error` | `step`, `class`, `where` |
| `client_error` | `view`, `class`, `where` |
| `request_error` (portal 3.0.1) | `class`, `where` |

Todos levam também `version`. Uma geração sem novidade por 15 minutos é contada como abandonada: a pessoa fechou a página antes do fim.

Nem todo relatório informa `rows`: o portal 3.0.1 conta as linhas de todo relatório que tem uma lista, e os que só trazem um resumo continuam sem o número. Sem ele, a quantidade de linhas fica vazia (`null` nas consultas e `—` nas telas), e não zero.

### Consultas

Endereço: `/wp-json/wp-abilities/v1/abilities/jornada365-diagnostics/{nome}/run`, com o método GET e os parâmetros em `input[…]`.

| Nome | Parâmetros além de `days` (1 a 90, padrão 7) |
| --- | --- |
| `status` | — |
| `runs` | `report`, `outcome` (`done`, `error`, `crash`, `abandoned`, `running`), `limit` (até 500) |
| `failures` | `limit` (até 200) |
| `microsoft` | `limit` (até 300) |
| `audit` | `action`, `limit` (até 300) |
| `evidence` | — |

```bash
curl -u "USUARIO:SENHA" -g "https://portal.exemplo.com.br/wp-json/wp-abilities/v1/abilities/jornada365-diagnostics/runs/run?input[days]=3&input[report]=devices&input[outcome]=error"
```

Sem credencial, a resposta é 401 com o código `j365td_no_credentials`. Com usuário ou senha errados, `j365td_wrong_credentials`. A diferença mostra se a hospedagem descarta o cabeçalho `Authorization`.

### Banco de dados

| Tabela | Uma linha por | Chave |
| --- | --- | --- |
| `{prefixo}j365td_events` | ocorrência e dia | `day` + `fingerprint` |
| `{prefixo}j365td_runs` | geração de relatório | `run` |

## O servidor MCP

| Arquivo | Papel |
| --- | --- |
| `mcp/src/index.js` | Entrada: lê a configuração e atende por stdio |
| `mcp/src/server.js` | Ferramentas e roteiro de investigação |
| `mcp/src/portal.js` | Consultas ao plugin e tradução das recusas |
| `mcp/src/outside.js` | Verificação externa, sem credencial |
| `mcp/src/evidence.js` | Grava, abre e compara coletas |
| `mcp/src/report.js` | Texto das respostas |
| `mcp/src/http.js` | Um pedido por vez, sem seguir redirecionamentos, até 8 MB |
| `mcp/src/config.js` | Variáveis de ambiente |

`npm run package` gera três arquivos em `dist/` e confere cada um depois de pronto: o ZIP do plugin, a extensão `.mcpb` e o servidor em um único arquivo `.mjs`. Os mesmos fontes geram sempre os mesmos arquivos.

## Decisões

| Decisão | Motivo |
| --- | --- |
| Plugin separado do portal | O portal continua pequeno, e quem não quer coleta não a instala |
| Limpeza no servidor, antes de gravar | O que não foi guardado não vaza, nem para o administrador nem para a IA |
| Listas do que pode entrar, e não do que deve sair | Um campo novo da Microsoft fica de fora até alguém permitir |
| Abilities API, e não rotas próprias | É o padrão do WordPress desde a 6.9, com validação e permissão embutidas |
| Conta própria, sem a permissão `read` | A conta não abre o painel. Por isso, o [mcp-adapter](https://github.com/WordPress/mcp-adapter) oficial não funciona com ela: ele exige `read` por padrão |
| MCP no computador, e não no site | O site não ganha mais uma porta aberta, e as evidências ficam com quem investiga |
| Nenhuma ferramenta que altere o site | Um texto malicioso lido pela IA não consegue causar dano ao portal |

## Testes

`npm run check -- <pasta do WordPress>` roda tudo, com limite de tempo em cada etapa. No fim, nenhum processo continua aberto.

| Onde | O que confere |
| --- | --- |
| `mcp/test/` | O servidor MCP contra um site de mentira: configuração, recusas, redirecionamentos, respostas e comparação de coletas |
| `tests/php/` | O plugin dentro de um WordPress de verdade, com um portal substituto: coleta, erros fatais, limpeza, consultas, telas, atualização e remoção |
| `tests/php/contract.php` | O que o plugin lê do portal, comparado com o portal deste repositório: relatórios, eventos, códigos de falha, endereços consultados, tabelas e opções. Faz parte dos testes acima e também roda sozinho, sem WordPress: `php tests/php/contract.php` |
| `scripts/package.mjs` | Os três pacotes, abertos e executados depois de prontos |
| `tests/e2e/` | Os pacotes prontos, instalados em um WordPress ligado: o MCP usa todas as ferramentas, as evidências não trazem dados privados e a porta fecha quando o acesso é removido |

No GitHub, o mesmo comando roda com WordPress 6.9 e MySQL e com a versão mais recente do WordPress e MariaDB. A tabela de falhas da wiki sai do código do plugin, com `php scripts/wiki.php`, e o CI recusa uma tabela desatualizada.
