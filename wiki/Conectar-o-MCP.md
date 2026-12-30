# Conectar o MCP

Com o servidor MCP, você pergunta ao Claude o que aconteceu no portal e ele consulta os registros.

## No Claude Desktop

1. No WordPress, abra **Falhas e evidências → MCP e evidências** e clique em **Criar acesso para o MCP**. Copie os três valores: a senha aparece uma única vez.
2. Baixe [`jornada365-tenant-mcp.mcpb`](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-mcp.mcpb).
3. No Claude Desktop, abra **Settings → Desktop app → Extensions → Manage → Advanced settings → Install Extension…** e escolha o arquivo.
4. Preencha os três valores.
5. Pergunte: *"Verifique o portal e diga o que corrigir primeiro."*

Para o Claude Code, o VS Code e outros programas, veja o [guia do servidor MCP](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/diagnostics/docs/mcp.md). Ele também explica o que fazer quando não conecta e como liberar o Cloudflare.

## O que o assistente consegue fazer

Ler falhas, tempos, consultas à Microsoft, auditoria e saúde do servidor. Verificar o site por fora. Salvar evidências no seu computador e comparar duas coletas.

Ele **não** consegue alterar o site, abrir relatórios, ver nomes de pessoas nem entrar no painel do WordPress.

## Perguntas que funcionam bem

- *O relatório de dispositivos parou hoje à tarde. Descubra por quê e colete as evidências.*
- *Quais relatórios estão mais lentos nesta semana? A demora vem da Microsoft?*
- *O login falhou para algumas pessoas hoje. Explique os códigos AADSTS.*
- *Colete de novo e compare com a coleta de ontem.*
