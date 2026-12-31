# Jornada365 3.0.6 · Código da edição independente

Para usar a aplicação compilada, siga o [guia de implantação e migração](../docs/independente.md). Para contribuir, use o SDK .NET 10, Node.js 24 com npm e Python 3.11 ou superior. Execute os comandos na raiz do repositório.

```sh
dotnet restore standalone/Tests/Tests.csproj --locked-mode
dotnet run --project standalone/Tests/Tests.csproj -c Release --no-restore
npm ci --prefix standalone/UI --ignore-scripts --no-fund
npm run build --prefix standalone/UI
npm test --prefix standalone/UI
node --experimental-strip-types --test standalone/Tests/engine.test.mjs
python scripts/standalone.py
python standalone/Tests/verify.py dist/jornada365-standalone-3.0.6.zip
```

O último teste verifica todos os arquivos no manifesto, inicia o serviço extraído em uma porta local temporária, percorre os 23 relatórios de demonstração e verifica o bloqueio de acesso anônimo em modo Entra. A autenticação real e a paridade com os dados da organização exigem validação na implantação.

## Onde fazer alterações

- [Program.cs](Program.cs), [Settings.cs](Settings.cs) e [Identity.cs](Identity.cs) definem o servidor local, os modos de inicialização, as restrições de acesso e as sessões.
- [Graph.cs](Graph.cs) trata as consultas. [Reports](Reports) contém o catálogo e os coletores. Ao criar um relatório, defina a fonte e o escopo mínimo, informe os limites de cobertura e crie exemplos sintéticos em [DemoGraph.cs](DemoGraph.cs). Teste também respostas vazias e parciais.
- [UI/src](UI/src) contém a interface React, as visualizações e o adaptador TypeScript para o [motor Rust](../engine). A lógica de busca e ordenação suporta navegadores onde o módulo Wasm fica indisponível.
- [scripts/standalone.py](../scripts/standalone.py) reúne a aplicação, a interface, as licenças, a fonte, o símbolo e o módulo Wasm no ZIP. Os recursos compartilhados são copiados na compilação. Nenhum processo WordPress precisa estar ativo para servir o pacote.

Evite usar o servidor de desenvolvimento do Vite para testar a autenticação. Use o ZIP extraído para exercitar a política de conteúdo, os cookies, as rotas e os arquivos publicados pela mesma origem.
