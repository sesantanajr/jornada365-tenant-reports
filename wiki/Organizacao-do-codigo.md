# Organização do código

Para quem vai alterar o portal. A visão de fora (o que roda onde, e onde ficam os dados) está em [Como funciona](Como-funciona).

O plugin fica em `wordpress/jornada365-tenant-portal/` e não tem etapa de compilação: o que está no repositório é o que o navegador e o WordPress executam.

## As peças

| Onde | O que é |
| --- | --- |
| `includes/` | Classes PHP, uma por responsabilidade: sessão, acesso ao Microsoft Graph, permissões, configurações, auditoria |
| `includes/class-jobs.php` | O executor: cada relatório roda em passos curtos, que podem ser retomados |
| `includes/reports/` | Um arquivo por relatório. Todos partem de `class-report-base.php` |
| `assets/js/core.js`, `auth.js`, `landing.js` | A página pública: idioma, entrada com a conta Microsoft e a página inicial |
| `assets/js/portal.js` | O núcleo do portal: sessão, menu, acompanhamento dos relatórios, tabela, gráficos, Excel e CSV |
| `assets/js/views/` | As telas, um arquivo por área |
| `assets/js/xlsx.js` | O gerador de planilhas |
| `assets/wasm/j365-engine.wasm` | O motor de análise, compilado de `engine/` |
| `languages/en.json`, `languages/es.json` | As traduções. O texto em português é a chave |

## Telas: um arquivo por área

Cada arquivo de `assets/js/views/` é um pacote de telas. Ele recebe do núcleo as peças prontas (painel de relatório, indicadores, tabela, gráficos) e registra as telas da sua área:

| Arquivo | Telas |
| --- | --- |
| `overview.js` | Visão geral |
| `identity.js` | Usuários, contas inativas e MFA |
| `devices.js` | Dispositivos, score, aplicativos, atribuições e ações |
| `directory.js` | Acesso Condicional, grupos, convidados, domínios, políticas de autenticação, acessos privilegiados, risco e consentimentos |
| `licensing.js` | Licenciamento e custo |
| `scores.js` | Secure Score e Identity Score |
| `workloads.js` | Uso do Microsoft 365, caixas de correio e armazenamento |
| `security.js` | Ataque e defesa, incidentes e alertas, saúde dos serviços |
| `admin.js` | Configurações, meus relatórios e auditoria |
| `selfcheck.js` | Verificação dos relatórios |

Um pacote tem sempre esta forma:

```js
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const { views, reportPanel, kpis, DataTable, h } = P;

  views.exemplo = () => reportPanel('exemplo', {}, 'Exemplo', (dados) => {
    const tela = h('div');
    tela.append(kpis([{ label: 'Total', value: dados.summary.total }]));
    tela.append(DataTable({ rows: dados.rows, name: 'exemplo', columns: [{ key: 'name', label: 'Nome' }] }));
    return tela;
  }, { subtitle: 'O que esta tela responde.' });
});
```

As peças que mantêm o mesmo desenho em todas as telas:

| Peça | Para quê |
| --- | --- |
| `reportPanel` | Uma tela que mostra um relatório: cabeçalho, progresso, avisos, dados e custo da coleta |
| `workspace` | Uma tela sem relatório próprio, com o mesmo cabeçalho |
| `kpiGroups`, `kpis` | Indicadores em grupos com título. Um indicador com `onclick` abre as linhas que ele conta |
| `vizRow`, `vizCard`, `donut`, `barList` | Gráficos, com as cores conferidas para daltonismo |
| `insightList` | O que pede atenção, com o caminho para resolver |
| `explain`, `counting` | Um texto recolhido que diz como um número é calculado |
| `DataTable` | Tabela com busca, filtros, ordenação, páginas, Excel e CSV |

Na impressão, a tabela mostra todas as colunas e a lista inteira, até 500 linhas. Os filtros em uso aparecem escritos no lugar dos botões.

O núcleo instala os pacotes no fim de `portal.js`. A lista dos arquivos é uma só, `Shortcode::VIEWS` em `includes/class-shortcode.php`. Quem ainda não entrou recebe apenas a página pública: as telas e o núcleo só são enviados a quem tem sessão.

O catálogo da página pública é a lista `REPORTS`, em `landing.js`. Um relatório com `module` só aparece quando esse módulo está ligado em **Configurações**.

O menu fica em `NAV`, no núcleo. Cada item diz a tela, o nome, o relatório de que ela precisa e o ícone. É por esse relatório que o portal sabe quando avisar que falta uma permissão.

## Relatórios: um arquivo por leitura

Um relatório é uma classe em `includes/reports/` com dois métodos:

- `step()` lê uma parte dos dados e devolve o estado, o progresso e se terminou. O executor chama de novo até terminar. É o que permite ler tenants grandes sem estourar o tempo do servidor.
- `finalize()` monta o que a tela recebe: as linhas e o resumo.

A classe entra em `Jobs::registry()` com o nome que a tela usa.

Uma fonte que não é essencial é lida com as funções de leitura opcional da classe base. Se a Microsoft recusar, o relatório continua e a tela mostra qual parte ficou sem dados e por quê. Uma parte que não foi lida nunca aparece como zero.

## Quando a Microsoft recusa

O servidor classifica cada recusa em um tipo, entre eles: falta de licença, falta de consentimento, função insuficiente, sessão expirada e indisponibilidade temporária. A tela recebe o tipo, e não a mensagem bruta, e mostra o aviso correspondente com o caminho para resolver. As respostas mais comuns da Microsoft e o que fazer em cada uma estão em [O que cada falha significa](O-que-cada-falha-significa#respostas-da-microsoft).

## Traduções

O texto escrito no código é o português. `en.json` e `es.json` têm uma entrada para cada texto. Um teste abre todas as telas em inglês e em espanhol e falha se sobrar texto em português.

Nomes de produtos, de funções do Microsoft Entra e valores que vêm do tenant não são traduzidos.

## Testes

```
php tests/php/run.php                    # servidor: relatórios, sessão, permissões, configurações
node --test tests/js/*.test.js           # telas: abre cada uma com uma organização fictícia
php diagnostics/tests/php/contract.php   # o que o diagnóstico lê é o que o portal escreve
cd engine && cargo test                  # regras do motor
```

Os testes usam dados fictícios e não acessam a Microsoft. Para ver o portal no navegador sem um tenant, siga as primeiras linhas de `tests/demo/demo.php`.

## Acrescentar uma tela

1. Crie a classe do relatório em `includes/reports/` e registre em `Jobs::registry()`.
2. Escreva a tela no pacote da área, em `assets/js/views/`. Para uma área nova, crie o arquivo e acrescente o nome em `Shortcode::VIEWS`.
3. Acrescente o item em `NAV` e o relatório em `REPORTS`, para ele aparecer na página pública.
4. Inclua as traduções nos dois arquivos de `languages/`.
5. Escreva os testes do relatório e da tela, e rode as duas suítes.
