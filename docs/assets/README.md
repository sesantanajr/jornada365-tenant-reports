# Imagens da versão 3.0.2

A capa e a miniatura de compartilhamento usam uma composição original de mostradores circulares gerada para o projeto. As telas são capturas do plugin em um WordPress local com o diretório fictício Northwind Traders de `tests/php/tenant.php`. Nunca use um diretório de produção para fazer capturas públicas.

Reprodução em instalação isolada com ambiente `local`, PHP, OpenSSL, Playwright e o plugin ativado na página inicial.

```sh
node tests/demo/shots.mjs /path/to/local-wordpress /tmp/portal-pt --lang=pt-BR --landing --check
node tests/demo/shots.mjs /path/to/local-wordpress /tmp/portal-en --lang=en --landing --check
```

O script substitui o diretório do plugin na instalação de teste. Use `--upgrade` para o diálogo de consentimento e `--full` para seções mais abaixo. Reveja a cobertura e o idioma antes de converter os PNG para WebP. O logotipo e o nome da empresa podem variar conforme a configuração do operador.
