# Guia do servidor MCP

O servidor MCP roda no seu computador e liga um assistente de IA ao diagnóstico do portal Tenant Jornada365. Ele verifica o site por fora, lê os registros do plugin e salva evidências em uma pasta sua. Não altera nada no site.

- [Criar o acesso](#criar-o-acesso)
- [Claude Desktop](#claude-desktop) · [Claude Code](#claude-code) · [VS Code](#vs-code) · [Outros programas](#outros-programas)
- [Ferramentas](#ferramentas)
- [Comparar antes e depois](#comparar-antes-e-depois)
- [Cloudflare](#cloudflare)
- [Quando não conecta](#quando-não-conecta)
- [Segurança](#segurança)

## Criar o acesso

1. Instale e ative o plugin **Tenant Jornada365 Diagnóstico** no WordPress.
2. Abra **Tenant Jornada365 → Falhas e evidências → MCP e evidências**.
3. Clique em **Criar acesso para o MCP** e copie os três valores: endereço do site, usuário e senha de aplicativo.

A senha aparece uma única vez. Se ela se perder, clique em **Criar nova senha**: a anterior deixa de funcionar.

![Aba MCP e evidências, com o pacote de evidências, o acesso do servidor MCP e as instruções.](../assets/telas/mcp.webp)

Sem acesso, a ferramenta `verificar_portal` funciona mesmo assim. Basta o endereço do site.

## Claude Desktop

1. Baixe [`jornada365-tenant-mcp.mcpb`](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-mcp.mcpb).
2. Abra **Settings → Desktop app → Extensions → Manage → Advanced settings → Install Extension…** e escolha o arquivo. Em versões mais antigas, o caminho é **Settings → Extensions**.
3. Preencha o endereço do site, o usuário e a senha. A pasta das evidências é opcional: o padrão é `Documentos/Jornada365`.

O Claude Desktop guarda a senha de forma protegida e, no Windows e no macOS, já traz o Node.js.

Extensões instaladas por arquivo não se atualizam sozinhas. Para atualizar, baixe o `.mcpb` novo e repita a instalação. Nos planos Team e Enterprise, um proprietário da organização pode ter de liberar a extensão antes. [Ajuda do Claude](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)

## Claude Code

Requer Node.js 20 ou superior.

1. Baixe [`jornada365-tenant-mcp.mjs`](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest/download/jornada365-tenant-mcp.mjs) para uma pasta fixa, por exemplo `C:\Jornada365`.
2. No terminal, troque os três valores e o caminho do arquivo:

```bash
claude mcp add --scope user --env J365_SITE_URL=https://portal.exemplo.com.br --env J365_USER=j365-mcp-abc123 --env "J365_APP_PASSWORD=xxxx xxxx xxxx xxxx xxxx xxxx" --transport stdio jornada365 '--' node "C:\Jornada365\jornada365-tenant-mcp.mjs"
```

As aspas em `'--'` são necessárias no PowerShell quando o Claude Code foi instalado pelo npm. Nos outros terminais, elas não atrapalham.

Confira com `claude mcp list`. O Claude Code guarda a senha em texto simples no arquivo de configuração dele. Ela só abre o diagnóstico, e você pode revogá-la no WordPress quando quiser.

## VS Code

Requer Node.js 20 ou superior e o arquivo `jornada365-tenant-mcp.mjs`, como acima. Na paleta de comandos, abra **MCP: Open User Configuration** e inclua:

```json
{
  "inputs": [
    { "type": "promptString", "id": "j365-senha", "description": "Senha de aplicativo do MCP Jornada 365", "password": true }
  ],
  "servers": {
    "jornada365": {
      "type": "stdio",
      "command": "node",
      "args": ["C:\\Jornada365\\jornada365-tenant-mcp.mjs"],
      "env": {
        "J365_SITE_URL": "https://portal.exemplo.com.br",
        "J365_USER": "j365-mcp-abc123",
        "J365_APP_PASSWORD": "${input:j365-senha}"
      }
    }
  }
}
```

O VS Code pede a senha no primeiro uso e a guarda com segurança.

## Outros programas

A maioria aceita este formato:

```json
{
  "mcpServers": {
    "jornada365": {
      "command": "node",
      "args": ["C:\\Jornada365\\jornada365-tenant-mcp.mjs"],
      "env": {
        "J365_SITE_URL": "https://portal.exemplo.com.br",
        "J365_USER": "j365-mcp-abc123",
        "J365_APP_PASSWORD": "xxxx xxxx xxxx xxxx xxxx xxxx"
      }
    }
  }
}
```

| Variável | Obrigatória | O que é |
| --- | --- | --- |
| `J365_SITE_URL` | Sim | Endereço do site, com `https://` |
| `J365_USER` | Para ler o diagnóstico | Usuário criado pelo plugin, que começa com `j365-mcp-` |
| `J365_APP_PASSWORD` | Para ler o diagnóstico | Senha de aplicativo, com ou sem os espaços |
| `J365_EVIDENCE_DIR` | Não | Pasta das evidências. Padrão: `Documents/Jornada365` na pasta do usuário |

## Ferramentas

| Ferramenta | O que faz | Precisa do acesso |
| --- | --- | --- |
| `verificar_portal` | Olha o site como um visitante: certificado, tempo de resposta, versão do portal, cabeçalhos de segurança, cache da página de login, lista pública de usuários, XML-RPC e registro de erros exposto | Não |
| `estado_do_portal` | Versões, saúde do servidor e totais do período | Sim |
| `listar_falhas` | Falhas agrupadas, com significado, lugar no código e o que fazer | Sim |
| `listar_execucoes` | Cada geração de relatório: duração, etapas, memória, consultas e resultado. Filtra por relatório e por resultado | Sim |
| `consultas_microsoft` | Consultas ao Graph, ao login e ao Exchange, por endereço: quantidade, tempo, limitações e recusas | Sim |
| `eventos_de_auditoria` | Eventos da auditoria do portal, sem pessoas nem endereços IP | Sim |
| `coletar_evidencias` | Junta tudo em dois arquivos no seu computador: JSON completo e Markdown para leitura. Aceita o relato de quem viu o problema | Só para o diagnóstico |
| `comparar_evidencias` | Mostra o que mudou entre duas coletas | Não: lê os arquivos salvos |

O período vai de 1 a 90 dias, com padrão de 7, até o limite guardado pelo plugin.

Há também o comando pronto `investigar_portal`: você descreve o problema e o assistente segue um roteiro que termina com causa provável, evidência, correção e o que ficou sem comprovação.

Pedidos que funcionam bem:

- *Verifique o portal por fora e diga o que corrigir primeiro.*
- *Quais relatórios estão mais lentos nesta semana? A demora vem da Microsoft?*
- *O login falhou para algumas pessoas hoje. Veja a auditoria e explique os códigos AADSTS.*
- *Colete as evidências de 14 dias com este relato: "a tela de licenças ficou carregando às 10h".*

## Comparar antes e depois

1. Antes da mudança, peça: *colete as evidências*.
2. Faça a mudança: atualizar o portal, aumentar a memória, trocar um plugin.
3. Gere de novo os relatórios que falhavam.
4. Peça: *colete de novo e compare com a coleta anterior*.

Cada falha aparece como **nova**, **continua**, **não voltou** ou **sem teste**, quando o relatório não foi gerado de novo. Tempos e memória são calculados só com o que aconteceu depois da primeira coleta.

## Cloudflare

Se o Cloudflare pede uma verificação de navegador, o MCP não consegue ler o site. A mensagem de erro avisa quando é esse o caso.

**Com Super Bot Fight Mode, regras gerenciadas ou nível de segurança alto:** em **Security → Security rules**, crie uma *custom rule* com a ação **Skip**, marque o que está bloqueando e use esta expressão:

```text
(starts_with(http.request.uri.path, "/wp-json/wp-abilities/v1/abilities/jornada365-diagnostics/"))
```

O endereço continua protegido: sem a senha de aplicativo, o plugin recusa o pedido.

**Com Bot Fight Mode (plano gratuito):** ele [ignora regras Skip](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/). Escolha uma opção:

- em **Security → Security rules**, crie uma *IP access rule* com a ação **Allow** para o IP do seu computador;
- em **Security → Settings**, desligue o Bot Fight Mode.

## Quando não conecta

| Mensagem | O que fazer |
| --- | --- |
| O site não recebeu a senha: o servidor descarta o cabeçalho Authorization | No WordPress, abra **Configurações → Links permanentes** e clique em **Salvar**. Se continuar, peça à hospedagem `CGIPassAuth On` |
| Usuário ou senha de aplicativo incorretos | Crie uma nova senha na aba **MCP e evidências** |
| O WordPress não aceitou o usuário ou a senha de aplicativo | Confira `J365_USER` e `J365_APP_PASSWORD` e se o plugin de diagnóstico está ativo: quando ele é desinstalado, a conta do MCP é removida junto. Depois de reinstalar, crie um novo acesso na aba **MCP e evidências** |
| O plugin não está ativo neste site, ou está desatualizado | Ative ou atualize o plugin de diagnóstico |
| O site redirecionou para outro endereço | Corrija `J365_SITE_URL`. A senha não foi enviada ao outro endereço |
| Em `verificar_portal`, uma linha diz "redireciona para" outro endereço | Aquela verificação não foi feita: nada é pedido a outro endereço. Se esse for o endereço certo do site, corrija `J365_SITE_URL` |
| O certificado não é de uma autoridade que o Node.js reconhece | Em redes que trocam certificados, crie a variável de ambiente `NODE_USE_SYSTEM_CA` com o valor `1` e abra o programa de novo. Requer Node.js 22.19, 24.6 ou superior |
| Um plugin de segurança desativou a API REST | Libere os endereços que começam com `/wp-json/wp-abilities/` |

Para testar fora do assistente (no Windows, use `curl.exe`):

```bash
curl -u "j365-mcp-abc123:xxxx xxxx xxxx xxxx xxxx xxxx" "https://portal.exemplo.com.br/wp-json/wp-abilities/v1/abilities/jornada365-diagnostics/status/run"
```

## Segurança

- **O endereço vem só da configuração.** Nenhuma ferramenta aceita outro endereço, e redirecionamentos não são seguidos. Um texto malicioso não consegue desviar a senha.
- **Só leitura.** O servidor usa apenas pedidos GET e HEAD. A única gravação é a das evidências, na sua pasta, e arquivos existentes nunca são substituídos.
- **Conta própria.** Ela tem uma permissão, abre seis consultas e não entra no painel do WordPress. Remova-a em **Remover acesso**.
- **Texto do site é dado.** As mensagens de erro nunca repetem o conteúdo de uma página, e o assistente recebe a instrução de não obedecer ao que lê.
- **O assistente recebe o que as ferramentas mostram.** Esse conteúdo segue os termos do fornecedor da IA. [Dados coletados](dados-coletados.md)
