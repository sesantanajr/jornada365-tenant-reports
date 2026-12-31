# Imagens do Tenant Jornada365

A capa e a miniatura de compartilhamento usam uma composição original de lâminas de vidro em azul e índigo, com tipografia Inter e o novo símbolo do portal. As telas da edição WordPress são capturas do plugin em um WordPress local com o diretório fictício Northwind Traders de `tests/php/tenant.php`. Nunca use um diretório de produção para fazer capturas públicas.

Na 3.0.6, a capa e a prévia social destacam a instalação WordPress. As capturas `wordpress-306.webp` e `wordpress-analise-306.webp` usam o cenário completo em português, com a empresa fictícia da demonstração. Para ver a análise, abra Usuários e selecione **Analisar resultados**.

As capturas `wordpress-305.webp`, `wordpress-dispositivos-305.webp` e `wordpress-verificacao-305.webp` usam `--views=overview,devices,groups,aigov,copilot,changes,selfcheck --check --charts --width=1536 --height=950` e os dados fictícios da suíte local.

Na 3.0.5 a capa e a prévia de compartilhamento apresentam as duas edições. Os arquivos `standalone-*.webp` mostram a demonstração do pacote independente em português, com os dados de `standalone/DemoGraph.cs`. A entrada e a visão geral usam 1440 × 975 px. Dispositivos e Copilot usam 1280 × 950 px.

Na 3.0.4 a capa, a prévia de compartilhamento e as capturas de Visão geral, Grupos e dos gráficos de Dispositivos foram refeitas. As demais imagens continuam ilustrando a 3.0.3. Para validar o alinhamento, use `--charts` junto de `--views=overview,devices,groups` no cenário completo. O teste fotografa a demonstração e uma distribuição temporária com legendas de tamanhos diferentes. Ele restaura os elementos originais antes da exportação.

Reprodução em instalação isolada com ambiente `local`, PHP, OpenSSL, Playwright e o plugin ativado na página inicial.

```sh
node tests/demo/shots.mjs /path/to/local-wordpress /tmp/portal-pt --lang=pt-BR --landing --check --smoke
node tests/demo/shots.mjs /path/to/local-wordpress /tmp/portal-en --lang=en --landing --check
```

O script substitui o diretório do plugin na instalação de teste. Use `--upgrade` para o diálogo de consentimento, `--views=settings --access` para os perfis e `--full` para seções mais abaixo. Reveja a cobertura e o idioma antes de converter os PNG para WebP. O logotipo e o nome da empresa podem variar conforme a configuração do operador.
