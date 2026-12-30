# Histórico de versões

O plugin de diagnóstico e o servidor MCP usam o número de versão do portal: os três são publicados juntos, no mesmo lançamento.

## 3.0.0

Primeira versão publicada, junto com o portal 3.0.0.

**Plugin WordPress**

- Tela **Falhas e evidências**: totais do período, o que fazer agora, resultado por relatório e saúde do servidor.
- Falhas de relatórios, da Microsoft, de PHP, de tela e de tarefas automáticas, agrupadas e com explicação.
- Consultas à Microsoft por endereço, com tempo, limitações (429), recusas e `request-id`.
- Pacote de evidências em JSON, sem dados pessoais.
- Conta somente leitura para o servidor MCP, criada, testada e removida na própria tela.
- Itens em **Ferramentas → Saúde do site**.
- Atualização pelo painel do WordPress, com conferência do SHA-256 do arquivo.

**Servidor MCP**

- Oito ferramentas: verificação externa, estado, falhas, execuções, consultas à Microsoft, auditoria, coleta e comparação de evidências.
- Roteiro `investigar_portal`.
- Extensão para o Claude Desktop e arquivo único para o Claude Code, o VS Code e outros programas.

**Compatibilidade:** WordPress 6.9, PHP 8.1 e Node.js 20 ou superiores. Todos os dados com o portal Tenant Jornada365 2.1.0. Com versões anteriores, sem a duração dos relatórios e os erros de tela.
