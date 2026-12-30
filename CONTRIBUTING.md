# Como contribuir

## Relatar um problema

Abra uma [issue](https://github.com/sesantanajr/jornada365-tenant-diagnostics/issues/new/choose) e anexe o arquivo de **Falhas e evidências → MCP e evidências → Baixar evidências**. Ele já vem sem dados pessoais. Confira capturas de tela e textos antes de enviar: use dados fictícios.

Falhas de segurança seguem outro caminho: [SECURITY.md](SECURITY.md).

Problemas do próprio portal, como um relatório com número errado, vão para o [repositório do portal](https://github.com/sesantanajr/jornada365-tenant-reports/issues).

## Preparar o ambiente

- Node.js 20 ou superior
- PHP 8.1 ou superior, com `mysqli`, `mbstring` e `sodium`
- Um WordPress 6.9 ou superior **só para testes**, com esta linha no `wp-config.php`:

```php
define( 'WP_ENVIRONMENT_TYPE', 'local' );
```

Os testes gravam no banco, trocam o portal por um substituto e removem o plugin. Sem essa linha, eles não começam.

Um comando faz tudo, com limite de tempo em cada etapa, e não deixa nada rodando:

```bash
npm ci
npm run check -- /caminho/do/wordpress
```

Ele testa o servidor MCP e o plugin, gera os pacotes, instala-os no WordPress de teste e faz o MCP empacotado conversar com o site. Para incluir o portal de verdade, acrescente o caminho do ZIP dele no fim.

Durante o trabalho, rode só uma parte:

```bash
npm test
php tests/php/run.php /caminho/do/wordpress scrubber
```

Se o PHP não está no PATH, informe o caminho na variável `PHP`. Separe os argumentos com `|`: `C:/php/php.exe|-c|C:/php/php.ini`.

## Regras do projeto

1. **Nenhum dado pessoal.** Um campo novo só entra pela lista do que é permitido, em `class-scrubber.php` ou `class-portal-data.php`, com teste que tenta passar um nome, um e-mail e um ID.
2. **Só leitura.** Nenhuma ferramenta do MCP altera o site, e o plugin não muda pedidos, respostas nem dados do portal.
3. **O diagnóstico nunca derruba o site.** Uma falha ao registrar é ignorada em silêncio.
4. **Textos para pessoas.** Cada falha diz o que aconteceu e o que fazer, em português simples.
5. **Uma dependência a menos é melhor.** O plugin não tem nenhuma. O servidor MCP tem duas.

Se você mudar o que é registrado, atualize [docs/dados-coletados.md](docs/dados-coletados.md) no mesmo pull request.

## Pull request

Trabalhe em uma branch do seu fork. Descreva o problema, a mudança e como você conferiu o resultado. Para mudanças de tela, inclua capturas com dados fictícios, em computador e celular.

## Publicar uma versão

1. Escreva a seção `## x.y.z` no [CHANGELOG.md](CHANGELOG.md) e resuma em `== Changelog ==`, no `readme.txt` do plugin.
2. Atualize o número em cinco lugares: `Version` e `J365TD_VERSION` no arquivo principal do plugin, `Stable tag` no `readme.txt`, `version` no `package.json` (e no `package-lock.json`, com `npm install --package-lock-only`) e `VERSION` em `mcp/src/config.js`.
3. Rode `npm run check`: ele recusa números diferentes.
4. Leve a mudança para a branch padrão. O GitHub Actions testa, empacota e publica a versão com os três arquivos.
