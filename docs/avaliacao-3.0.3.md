# Tenant Jornada365 3.0.3

[Entrada](assets/public-entry-pt-br.webp) · [Visão geral](assets/overview-pt-br.webp) · [Segurança de IA](assets/aigov-pt-br.webp) · [Medições](desempenho.md)

O objetivo da revisão foi reduzir o custo de entrar no portal, deixar clara a origem dos indicadores e acelerar a navegação em tabelas grandes. A referência para as comparações é a versão 3.0.2. Os exemplos usam o diretório fictício da demonstração.

## O que foi encontrado e como foi tratado

| Situação observada | Mudança na 3.0.3 | Como verificar |
| --- | --- | --- |
| A página de entrada trazia também estilos do painel | Carregamento separado, ilustração em dois tamanhos, exemplo abaixo do acesso | Na aba de rede, a entrada deve carregar apenas o CSS do portal entre as folhas da aplicação |
| O visitante precisava conhecer o título exato de um relatório | Busca local por nome, acentos, siglas e termos equivalentes em português, inglês e espanhol | Pesquise por PIM, Intune ou IA e remova o filtro de área |
| A visão geral exigia procurar o destino no menu | Atalhos por área e prioridades com acesso ao relatório de origem | Abra um indicador com o perfil que permite consultá-lo |
| Um token de Exchange válido podia acompanhar leituras comuns do Graph | O cabeçalho de Exchange acompanha somente as etapas que precisam dele | A suíte de autenticação confere o destino e o método das requisições |
| Em um navegador compartilhado, o e-mail sugerido podia continuar visível | Opção para esquecer a sugestão local e limpeza do parâmetro de entrada da URL | Retire a sugestão e recarregue. Isso preserva as sessões de outras abas |
| Séries grandes de datas exigiam muitas comparações em JavaScript | Motor Rust 1.2.0 com seleção pelo tamanho e pelo formato dos valores | Confira as medições e os testes de equivalência de ordenação |

## Arquitetura e compatibilidade

**WordPress e PHP.** O ciclo de vida do plugin, a autorização, a configuração da organização e a comunicação com os serviços permanecem no servidor. Manter essa parte em PHP evita exigir um processo persistente, uma extensão binária e uma segunda configuração de credenciais na hospedagem. O WordPress separa a [autorização da rota](https://developer.wordpress.org/rest-api/extending-the-rest-api/adding-custom-endpoints/) das [verificações por nonce](https://developer.wordpress.org/plugins/security/nonces/). A pesquisa do navegador respeita os itens oferecidos ao perfil, mas a autorização continua sob responsabilidade do servidor.

**TypeScript.** O catálogo público e o menu do painel usam o mesmo índice de termos, gerado a partir de [finder.ts](../frontend/finder.ts). A consulta é local e limitada em tamanho. A compilação gera um arquivo JavaScript que já vem no ZIP. A integração contínua refaz a compilação com as dependências fixadas e compara os arquivos. A instalação do cliente dispensa Node.js.

**Rust e WebAssembly.** A [integração de WebAssembly com JavaScript](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts) permite empacotar o motor no próprio plugin. A nova ordenação trabalha com 5 mil a 500 mil linhas e formatos ISO reconhecidos. O caminho alternativo em JavaScript continua disponível para outros tipos de coluna, tamanhos e navegadores sem o motor. O módulo também avalia a postura de segurança.

Em 60 mil linhas fictícias, a mediana da ordenação de último login caiu de **158,15 ms para 40,39 ms** com o motor já carregado. Para datas sem horário, caiu de **110,37 ms para 27,67 ms**. O módulo cresceu 4.835 bytes. Os ganhos são da ordenação local. O tempo de autenticação, a coleta no Graph e a rede não entram nessa conta. A ordem textual ISO foi preservada, inclusive quando fusos diferentes podem produzir uma ordem cronológica distinta. [Método e reexecução](desempenho.md).

**Extensões.** As mudanças usam a sessão e a distribuição existentes. A criação de outro plugin acrescentaria um ciclo de atualização sem oferecer isolamento útil para essas tarefas. O diagnóstico e o servidor MCP existentes continuam opcionais.

## Entrada, marca e privacidade

O símbolo, a capa do projeto e a imagem de compartilhamento usam o mesmo desenho em camadas. O portal preserva um logotipo próprio configurado pelo operador. A entrada reúne e-mail, ação da Microsoft e indicação de onde a senha será solicitada. A navegação mantém idioma, tema e acesso ao código. A prévia abaixo do formulário usa exemplos identificados como fictícios. A revisão considerou o [guia de identidade da Microsoft](https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-branding-in-apps) e a orientação do W3C para [foco visível](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html).

A folha principal entregue ao visitante passou de 182.760 para 77.672 bytes sem compressão, redução de cerca de 57,5%. A arte do topo pesa 92.048 bytes no desktop e 27.582 bytes no celular. A separação das folhas reduz o conteúdo crítico da entrada. Para medir o efeito sobre o tempo visto por visitantes, acompanhe o [LCP](https://web.dev/articles/optimize-lcp) por dispositivo na hospedagem.

A política pública dispensa compilação de WebAssembly. A página autenticada a permite para o motor local. As duas restringem incorporação, objetos externos, frames e mudança da base de URLs. Veja [frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors). A política geral usa [no-referrer](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy). As chamadas autenticadas à API do mesmo site que precisam comprovar a origem enviam somente a raiz como referência e rejeitam redirecionamentos. A limpeza de uma URL no navegador não apaga registros anteriores no servidor ou no proxy.

## Como interpretar Segurança e IA

- [Segurança de IA](assets/aigov-pt-br.webp) prioriza permissões de aplicativo e escrita para revisão. Um consentimento indica capacidade. A atividade efetiva depende de evidências de uso. A leitura de identidades de agentes permanece opcional.
- [Copilot](assets/copilot-pt-br.webp) separa zero informado, valor ausente e contagens inconsistentes. Um usuário pode participar de vários aplicativos. Use o total informado pelo serviço para a organização.
- [Alterações no Entra](assets/changes-pt-br.webp) distingue a operação com mais falhas da que apresenta a maior taxa. Leia o denominador antes de priorizar uma taxa alta. O filtro de falhas leva às ocorrências disponíveis.

A versão mantém os escopos da 3.0.2. O portal oferece análise para revisão humana. Uma leitura parcial, um dado ausente ou a falta de licença devem permanecer visíveis no relatório.

## Validação e limites

No WordPress local com dados fictícios, 26 dos 29 relatórios passaram completos. As três leituras parciais foram o registro de MFA ausente para parte dos administradores, nomes de grupos sem resposta no catálogo e elegibilidade de associação via PIM para Grupos fora das permissões solicitadas. Nas três situações, a interface preservou o resultado disponível e explicou a lacuna.

O teste de navegador simulou um nonce vencido na primeira consulta, conferiu a renovação na mesma origem e validou as políticas da tela pública e do painel. O roteiro de captura e suas precauções estão em [imagens da versão](assets/README.md). Outros testes cobrem autorização, dados ausentes, localização, integridade do pacote e ordenação com e sem o motor. Esses testes usam a demonstração isolada. A validação de consentimento real, limites do Graph, cache do provedor e desempenho de produção depende do ambiente conectado.

## Próximas verificações recomendadas

1. Depois da atualização automática, confirmar a versão no WordPress e a ausência de cache compartilhado na entrada e no painel. Conferir a verificação de relatórios com o perfil habitual.
2. Medir separadamente o tempo de resposta do serviço remoto, a renderização inicial e a ordenação. Comparar os percentis 75 e 95 com volume de linhas semelhante, sem coletar nomes, tokens ou identificadores de usuários.
3. Se a ordenação continuar bloqueando a interação em aparelhos de menor capacidade, medir o custo de transferência para um Web Worker em protótipo isolado antes de ampliar a política de execução do painel.
