# Tenant Jornada365 Diagnóstico

[Português](README.md) · English

![Banner in Portuguese: when a report fails, find out why. Records, server health and evidence without personal data.](assets/capa.webp)

A WordPress plugin and an MCP server for the [Tenant Jornada365](https://github.com/sesantanajr/jornada365-tenant-reports) portal.

- The **plugin** records what fails in the portal, checks the server and says what to do.
- The **MCP server** brings that diagnosis to Claude, or another compatible assistant, and saves the evidence on your computer.

Both only read the portal and change nothing in it. Names, e-mail addresses, IP addresses, tenant IDs and report content are left out. The interface and the answers are in Brazilian Portuguese.

[Download the plugin](https://github.com/sesantanajr/jornada365-tenant-diagnostics/releases/latest/download/jornada365-tenant-diagnostics.zip) · [Download the Claude extension](https://github.com/sesantanajr/jornada365-tenant-diagnostics/releases/latest/download/jornada365-tenant-mcp.mcpb)

## What it answers

| Question | Where the answer is |
| --- | --- |
| Why did the report stop? | **Falhas** (failures): code, line of the portal, how many times and what to do |
| Is the server slow, or Microsoft? | **Consultas à Microsoft** (calls to Microsoft): time, throttling (429) and refusals by address |
| Can this server run the portal? | **Visão geral → Servidor** (overview, server): memory, time limit, extensions, cache, scheduled tasks and more |
| Did the fix work? | MCP: `comparar_evidencias` compares two collections |
| What do I send to support? | **Baixar evidências** (download evidence): one JSON file without personal data |

![Overview page with totals of reports and calls, server health and the list of what to do now.](assets/telas/visao-geral.webp)

*Every image uses fictional data.*

## Install the plugin

1. Download [`jornada365-tenant-diagnostics.zip`](https://github.com/sesantanajr/jornada365-tenant-diagnostics/releases/latest/download/jornada365-tenant-diagnostics.zip).
2. In WordPress, open **Plugins → Add Plugin → Upload Plugin**, choose the file and activate it.
3. Open **Tenant Jornada365 → Falhas e evidências**.

Recording starts on activation. New versions appear on the WordPress plugins screen.

**Requirements:** WordPress 6.9 and PHP 8.1. With portal 2.1.0 or newer, the plugin also shows the duration, memory and result of each report. With older versions, it records the calls to Microsoft, PHP errors, the audit trail and the server's health.

## Ask Claude

1. In **Falhas e evidências → MCP e evidências**, select **Criar acesso para o MCP** and copy the three values. The password is shown only once.
2. Download [`jornada365-tenant-mcp.mcpb`](https://github.com/sesantanajr/jornada365-tenant-diagnostics/releases/latest/download/jornada365-tenant-mcp.mcpb). In Claude Desktop, open **Settings → Desktop app → Extensions → Manage → Advanced settings → Install Extension…** and choose the file.
3. Fill in the three values and ask: *"The devices report stopped this afternoon. Find out why and collect the evidence."*

It also works with Claude Code, VS Code and other MCP clients. Setup for each one is in the [MCP guide](docs/mcp.md) (in Portuguese, with commands you can copy).

## Your data

- Records stay in your site's database for 14 days. You can choose from 1 to 90.
- Nothing leaves the site by itself. Data leaves only when you download the file or create the access for the MCP server.
- What the MCP server reads goes to the AI assistant you use, under its provider's terms.
- The account of the MCP server opens six read-only queries. It cannot sign in to the dashboard or see the rest of the site.

## Develop

```bash
npm ci
npm run check -- /path/to/wordpress    # every test and the three packages, in dist/
```

The command uses a WordPress made only for tests, installs the packages in it, starts the MCP server and ends by itself in about a minute.

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[GPL-2.0-or-later](LICENSE). Created by Sérgio Sant'Ana Júnior, [Jornada 365](https://jornada365.cloud). The MCP server includes MIT and Apache-2.0 libraries, with their notices in each package.

An independent project, not affiliated with Microsoft or Anthropic.
