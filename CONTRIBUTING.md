# Contributing

To report an issue, include the WordPress, PHP and plugin versions, the report name, expected result and what happened. Use fictional data in examples and screenshots. Report security issues through the private channel described in the [security policy](SECURITY.md).

Work in a branch of your fork. The plugin source is in `wordpress/jornada365-tenant-portal/`. The tests need PHP 8.1 or newer (with the `gd`, `mbstring`, `openssl`, `pdo_sqlite` and `sodium` extensions) and Node.js 22 or newer. They use a fictional tenant and never contact Microsoft. Run `php tests/php/run.php` for the server and `node --test tests/js/*.test.js` for the browser. GitHub Actions runs both before a version is published. To see the portal without Microsoft, follow the first lines of `tests/demo/demo.php`: a WordPress on your own computer opens it with the same fictional tenant. To build an installable archive, run `python scripts/package.py` at the repository root. Install the ZIP from `dist/` on a staging WordPress site. In your pull request, describe the change and how you verified it. Preserve third-party notices when adding assets. [Project license](LICENSE)

For changes to the 2.0 Overview, check the banner and paid-seat indicator on desktop and mobile. Open the report links from the charts and export the executive workbook. If the layout changes, refresh the English and Brazilian Portuguese screenshots in `docs/assets/` with fictional tenant data.

**Other parts of the repository.** The analysis engine is in `engine/` (Rust). After changing a rule, run `cargo test` there and `python scripts/engine.py`, which compiles the `.wasm` file the plugin loads; commit that file with the change. Then run `node scripts/wiki.mjs`, which rewrites the list of controls in the wiki from the engine. The diagnostics plugin and the MCP server are in `diagnostics/`, with their own guide and one command that checks everything: `npm run check`. The wiki is edited in `wiki/` and published from there; the tests fail when a page names a permission, a role or a picture that the code does not have.

To publish a new version, update the plugin version header, the runtime version constant, the WordPress readme's stable tag and its changelog. The diagnostics plugin and the MCP server use the same number (`diagnostics/package.json`, `diagnostics/mcp/src/config.js`, the plugin header and `diagnostics/CHANGELOG.md`); the package script refuses a different one. On the default branch, GitHub Actions checks the archive and publishes the versioned release.

## Search and report charts

Edit `frontend/finder.ts` or `frontend/charts.ts`. From the root run `npm ci --prefix frontend --ignore-scripts` and `npm run build --prefix frontend`. Commit the generated JavaScript in `assets/js/` with the source. CI rebuilds and compares the shipped file. The compiler is only a development dependency.

## Português do Brasil

### Como contribuir

Para comunicar um erro, abra uma issue informando as versões do plugin, do WordPress e do PHP, o que você fez, o resultado esperado e o que apareceu na tela. Em falhas de relatório, inclua o nome do relatório, a etapa em que parou, a duração aproximada e o código HTTP, caso esteja visível. Use exemplos fictícios nas capturas de tela e nos arquivos anexos. Para questões de segurança, siga o [canal de relato privado](SECURITY.md).

## Preparar uma alteração

1. Crie uma branch em seu fork. O plugin fica em `wordpress/jornada365-tenant-portal/`.
2. Use WordPress 6.4 ou superior e PHP 8.1 ou superior no ambiente de desenvolvimento. Execute os testes na raiz do repositório. Eles precisam das extensões `gd`, `mbstring`, `openssl`, `pdo_sqlite` e `sodium` do PHP e do Node.js 22 ou superior. Usam um tenant fictício e nunca acessam a Microsoft. Para ver o portal sem a Microsoft, siga as primeiras linhas de `tests/demo/demo.php`: um WordPress no seu computador o abre com o mesmo tenant fictício.

```bash
php tests/php/run.php
node --test tests/js/*.test.js
```

3. Para empacotar a alteração, execute o comando abaixo com Python 3.

```bash
python3 scripts/package.py
```

4. Instale o ZIP de `dist/` pelo painel do WordPress em um ambiente de homologação. Para mudanças de interface, verifique o relatório em tela pequena e em tela grande. Para mudanças no Microsoft Graph, confira o resultado com dados conhecidos de um tenant de homologação.
5. No pull request, explique o problema observado, a mudança e como você verificou o resultado. Inclua uma captura com dados de exemplo se houver mudança visual.

Ao alterar a Visão geral da 2.0, confira o banner e o indicador de licenças pagas em um computador e em um celular. Abra os relatórios pelos gráficos e exporte o Excel executivo. Se o layout mudar, atualize as capturas em português e inglês de `docs/assets/` usando dados fictícios.

O código do projeto é distribuído sob a GPL-2.0-or-later. Ao incluir recursos de terceiros, preserve os créditos e a licença correspondente. [Licença do projeto](LICENSE)

## Busca e gráficos dos relatórios

Os gráficos ficam em `frontend/charts.ts` e a busca em `frontend/finder.ts`. Execute na raiz do projeto e inclua o JavaScript gerado no mesmo commit. A integração contínua compila novamente e confere o resultado.

```sh
npm ci --prefix frontend --ignore-scripts
npm run build --prefix frontend
git diff -- wordpress/jornada365-tenant-portal/assets/js/finder.js wordpress/jornada365-tenant-portal/assets/js/charts.js
```

## Outras partes do repositório

- **Motor de análise** (`engine/`, em Rust). Depois de alterar uma regra, execute `cargo test` nessa pasta e `python scripts/engine.py`, que compila o arquivo `.wasm` carregado pelo plugin. Envie esse arquivo junto com a alteração. Em seguida, execute `node scripts/wiki.mjs`, que reescreve a lista de controles da wiki a partir do motor.
- **Diagnóstico e servidor MCP** (`diagnostics/`). Têm um guia próprio e um comando que confere tudo: `npm run check`.
- **Wiki** (`wiki/`). As páginas são editadas no repositório e publicadas a partir dele. Os testes falham quando uma página cita uma permissão, uma função ou uma imagem que o código não tem.

## Publicar uma versão

O mantenedor atualiza o cabeçalho `Version`, a constante `J365TP_VERSION`, o campo `Stable tag` e o changelog do `readme.txt`. O plugin de diagnóstico e o servidor MCP usam o mesmo número (`diagnostics/package.json`, `diagnostics/mcp/src/config.js`, o cabeçalho do plugin e `diagnostics/CHANGELOG.md`). O script de empacotamento recusa um número diferente. Quando essa alteração chega à branch padrão, o GitHub Actions executa os testes, confere a versão do plugin, verifica a integridade do ZIP e publica a tag `vX.Y.Z` e o arquivo `jornada365-tenant-portal.zip` em Releases. O texto da versão vem do changelog.

Para retomar uma publicação, use **Actions → CI → Run workflow** na branch padrão. O fluxo preserva as versões já publicadas. Um fork pode usar o mesmo processo habilitando o GitHub Actions e permitindo a criação de releases no próprio repositório.
