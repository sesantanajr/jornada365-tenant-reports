# Como funciona

Três partes, cada uma no lugar em que funciona melhor: o **PHP coleta**, o **Rust analisa** e o **JavaScript mostra**.

| Parte | Onde roda | O que faz |
| --- | --- | --- |
| Coleta | Servidor WordPress (PHP 8.1 ou superior) | Consulta o Microsoft Graph em passos curtos, com o acesso de quem entrou |
| Análise | Navegador (Rust compilado para WebAssembly) | Calcula a nota, os caminhos de ataque e as recomendações de [Ataque e defesa](Ataque-e-defesa) |
| Interface | Navegador (JavaScript, sem etapa de compilação) | Telas, gráficos, busca, Excel e CSV, em português, inglês e espanhol |

## Onde ficam os dados do tenant

- **O acesso fica no navegador.** Quem entra recebe o acesso da Microsoft no próprio navegador. A página envia esse acesso ao servidor em cada pedido. O servidor não guarda credencial do tenant.
- **O resultado fica no navegador.** Enquanto um relatório é gerado, o servidor guarda o progresso cifrado. Quando o navegador confirma que recebeu, o servidor apaga. Fechar ou recarregar a aba descarta o resultado. Para guardar, exporte.
- **A análise não sai da página.** O motor roda no navegador. Os sinais do tenant não são enviados a nenhum serviço para serem avaliados.
- **O WordPress guarda pouco.** As configurações do portal, o vínculo de cada tenant e uma auditoria pseudonimizada. Cada empresa pode ligar um histórico agregado do Identity Score.

## O motor de análise

O código fica em `engine/`, em Rust, sem nenhuma biblioteca de terceiros. Ele recebe os sinais coletados e devolve os achados, a nota por área, os caminhos de ataque e a cobertura do MITRE ATT&CK, já no idioma da tela. O arquivo `j365-engine.wasm` tem cerca de 200 KB e vai dentro do plugin.

Por que Rust só nessa parte: o WordPress executa PHP, e um plugin não pode ser escrito em outra linguagem. O motor é a parte em que regras testáveis e execução no navegador fazem diferença. As regras são testadas com `cargo test`, sem navegador e sem WordPress, e o mesmo arquivo roda no Node para testar as telas.

Se o navegador não carregar o motor, a tela avisa e mostra os sinais coletados sem a nota.

## Telemetria de cada relatório

No fim de cada tela há um bloco **Telemetria desta consulta**. Ele mostra quanto custou aquela coleta: chamadas ao Microsoft Graph, páginas e volume recebidos, tempo de resposta da Microsoft, tempo de processamento no portal, pausas pedidas pela Microsoft (429) e chamadas com falha. Serve para entender por que um relatório demorou e se o tenant está sendo limitado.

Para acompanhar isso ao longo do tempo, em todos os relatórios, use o [plugin de diagnóstico](Diagnostico).

## Para quem desenvolve

A estrutura do plugin e o caminho para acrescentar uma tela estão em [Organização do código](Organizacao-do-codigo).

```
php tests/php/run.php            # servidor
node --test tests/js/*.test.js   # telas
cd engine && cargo test          # regras do motor
python scripts/engine.py         # compila o motor e copia o .wasm para o plugin
node scripts/wiki.mjs            # atualiza as tabelas da wiki a partir do motor
python scripts/package.py        # gera o ZIP em dist/
```

O plugin de diagnóstico e o servidor MCP ficam em `diagnostics/` e têm a própria verificação: `npm run check`.
