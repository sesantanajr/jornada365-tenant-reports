# Tenant Jornada365 Diagnóstico

Português · [English](README.en.md)

![Quando um relatório falha, saiba por quê. Registros, saúde do servidor e evidências sem dados pessoais.](assets/capa.webp)

Plugin WordPress e servidor MCP para o portal [Tenant Jornada365](https://github.com/sesantanajr/jornada365-tenant-reports). Fazem parte do mesmo repositório e saem no mesmo lançamento do portal, com o mesmo número de versão.

- O **plugin** registra o que falha no portal, confere o servidor e diz o que fazer.
- O **servidor MCP** leva esse diagnóstico ao Claude, ou a outro assistente compatível, e salva as evidências no seu computador.

Os dois só leem o portal, sem alterar nada nele. Nomes, e-mails, endereços IP, IDs de tenant e conteúdo de relatórios ficam de fora.

[Baixar o plugin](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-diagnostics.zip) · [Baixar a extensão do Claude](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-mcp.mcpb) · [Wiki](https://github.com/sesantanajr/jornada365-tenant-reports/wiki)

## O que ele responde

| Pergunta | Onde está a resposta |
| --- | --- |
| Por que o relatório parou? | **Falhas**: código, linha do portal, quantas vezes aconteceu e o que fazer |
| A demora é do servidor ou da Microsoft? | **Consultas à Microsoft**: tempo, limitações (429) e recusas por endereço |
| O servidor aguenta o portal? | **Visão geral → Servidor**: memória, tempo máximo, extensões, cache, tarefas automáticas e mais |
| A correção resolveu? | MCP: `comparar_evidencias` compara duas coletas |
| O que envio ao suporte? | **Baixar evidências**: um arquivo JSON sem dados pessoais |

![Tela Falhas e evidências: totais de relatórios e consultas, saúde do servidor e a lista do que fazer agora.](assets/telas/visao-geral.webp)

*Dados fictícios, em todas as imagens.*

## Instalar o plugin

1. Baixe o arquivo [`jornada365-tenant-diagnostics.zip`](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-diagnostics.zip).
2. No WordPress, abra **Plugins → Adicionar plugin → Enviar plugin**, escolha o arquivo e ative.
3. Abra **Tenant Jornada365 → Falhas e evidências**.

O registro começa na ativação. As próximas versões aparecem na tela de plugins do WordPress.

**Requisitos:** WordPress 6.9 e PHP 8.1. Com o portal 2.1.0 ou superior, o plugin também mostra duração, memória e resultado de cada relatório. Com versões anteriores, registra as consultas à Microsoft, os erros de PHP, a auditoria e a saúde do servidor.

## Perguntar ao Claude

1. Em **Falhas e evidências → MCP e evidências**, clique em **Criar acesso para o MCP** e copie os três valores. A senha aparece uma única vez.
2. Baixe [`jornada365-tenant-mcp.mcpb`](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-mcp.mcpb). No Claude Desktop, abra **Settings → Desktop app → Extensions → Manage → Advanced settings → Install Extension…** e escolha o arquivo.
3. Preencha os três valores e pergunte: *"O relatório de dispositivos parou hoje à tarde. Descubra por quê e colete as evidências."*

O Claude consulta o site e recebe respostas como esta, de `listar_falhas`:

> **A Microsoft teve uma falha temporária.** 4 vezes, de 29/12/2026, 14:33 a 29/12/2026, 16:03
> Microsoft · `GET graph /v1.0/deviceManagement/managedDevices` · 504 GatewayTimeout · includes/reports/class-devices.php:70 · request-id 92eb5ffe-e6ae-4fec-8ad7-1c777531578f
> O que fazer: O portal tenta de novo sozinho. Se durar horas, veja a Integridade do serviço no Centro de administração do Microsoft 365.

Funciona também com o Claude Code, o VS Code e outros programas compatíveis com MCP. [Guia do servidor MCP](docs/mcp.md)

## Seus dados

- Os registros ficam no banco do seu site por 14 dias. Você escolhe de 1 a 90.
- Nada sai do site sozinho. Os dados só saem quando você baixa o arquivo ou cria o acesso para o MCP.
- O que o MCP lê segue para o assistente de IA que você usa, sob os termos do fornecedor dele.
- A conta do MCP abre seis consultas de leitura. Ela não entra no painel e não vê o restante do site.

A lista completa, campo por campo: [Dados coletados](docs/dados-coletados.md)

## Documentação

| Para | Leia |
| --- | --- |
| Instalar, entender cada falha e investigar um problema | [Wiki](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Diagnostico) |
| Conectar o MCP a cada programa | [docs/mcp.md](docs/mcp.md) |
| Saber o que é registrado | [docs/dados-coletados.md](docs/dados-coletados.md) |
| Preparar o WordPress para o portal | [docs/plugins-recomendados.md](docs/plugins-recomendados.md) |
| Entender ou ampliar o código | [docs/arquitetura.md](docs/arquitetura.md) |
| Contribuir ou relatar uma vulnerabilidade | [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) |

## Desenvolver

```bash
npm ci
npm run check -- /caminho/do/wordpress    # todos os testes e os três pacotes, em dist/
```

O comando usa um WordPress feito só para testes, instala os pacotes nele, liga o servidor MCP e termina sozinho em cerca de um minuto. [Como preparar o ambiente](CONTRIBUTING.md#preparar-o-ambiente)

O plugin está em [`wordpress/jornada365-tenant-diagnostics/`](wordpress/jornada365-tenant-diagnostics) e o servidor MCP em [`mcp/`](mcp). Os testes não acessam a Microsoft.

## Licença

[GPL-2.0-or-later](LICENSE). Criado por Sérgio Sant'Ana Júnior, da [Jornada 365](https://jornada365.cloud). O servidor MCP inclui bibliotecas com licença MIT e Apache-2.0, e os avisos acompanham cada pacote.

Projeto independente, sem vínculo com a Microsoft ou a Anthropic.
