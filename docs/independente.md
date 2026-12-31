# Jornada365 3.0.5 · Edição independente

A edição independente é uma aplicação de leitura para um diretório Microsoft Entra por instância. A interface React e TypeScript, os coletores ASP.NET Core 10 e o módulo Rust/WebAssembly são distribuídos juntos. O servidor funciona sem WordPress, PHP, banco de dados e Node.js. A publicação é portátil e requer **ASP.NET Core Runtime 10** no computador que executa o serviço.

## Escolha do pacote

| Arquivo do [lançamento](https://github.com/sesantanajr/jornada365-tenant-reports/releases/tag/v3.0.5) | Uso |
| --- | --- |
| `jornada365-tenant-portal.zip` | Plugin WordPress. Continua recebendo atualizações pelo WordPress e funcionando de maneira independente do novo serviço. |
| `jornada365-standalone.zip` | Aplicação .NET completa, com a interface compilada, o catálogo, as dependências e as instruções de implantação. Extraia em diretório privado, fora da pasta pública do site. |

O diagnóstico e o servidor MCP existentes continuam ligados ao WordPress. A aplicação .NET é uma implantação separada. O instalador do WordPress não executa programas externos na hospedagem.

## Experimentar no próprio computador

1. Confira em `dotnet --list-runtimes` se existe `Microsoft.AspNetCore.App 10.0.x`. Se necessário, instale o [ASP.NET Core Runtime 10](https://dotnet.microsoft.com/download/dotnet/10.0).
2. Extraia o ZIP do servidor e abra um terminal na pasta que contém `Jornada365.dll`.
3. Execute o comando abaixo e abra [a demonstração local](http://127.0.0.1:7355/). Encerre o servidor com Ctrl+C.

```sh
dotnet Jornada365.dll --demo
```

A demonstração usa somente respostas sintéticas. A aplicação não inicia em modo de demonstração por falha na autenticação real. O endereço local aceita apenas o host de loopback e o modo de demonstração recusa cabeçalhos de proxy. Nunca exponha a demonstração à rede. A variável `J365_PORT` permite escolher outra porta entre 1024 e 65535.

## Conectar uma organização ao Microsoft Graph

Prepare uma instância para cada organização. O portal aceita somente o ambiente global da Microsoft. A organização deve controlar o domínio e o registro de aplicativo.

1. Em um servidor com ASP.NET Core 10, reserve uma origem HTTPS exclusiva, por exemplo `https://relatorios.exemplo.com`. Configure o DNS, o certificado e um proxy TLS no mesmo servidor. Confirme que o provedor permite um processo .NET persistente. Acesso ao painel de um WordPress compartilhado por si só não confirma essa capacidade.
2. Crie no Entra um aplicativo **Web** de diretório único. Cadastre exatamente `https://relatorios.exemplo.com/signin-oidc` como URI Web de retorno, adaptada ao domínio da instância. Não reutilize o registro SPA do WordPress. O fluxo de código de autorização usa OpenID Connect com PKCE. [Registro de aplicativo Web](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-web-app-call-api-app-registration) e [configuração OIDC](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/configure-oidc-web-authentication?view=aspnetcore-10.0).
3. Selecione os relatórios necessários. Consulte `catalog.json` no ZIP ou execute `dotnet Jornada365.dll --catalog` para obter os IDs e as permissões exatas de cada coletor. Configure somente as permissões **delegadas** de leitura correspondentes no Microsoft Graph. O administrador avalia o consentimento exigido. O aplicativo usa também `openid` e `profile`. As licenças e as funções do leitor continuam determinando quais consultas o Graph aceita.
4. Use uma credencial Web dedicada, com validade e rotação controladas. Entregue-a ao processo por arquivo de segredo ou serviço de gestão de credenciais. Mantenha o arquivo fora de `wwwroot`, do repositório, do ZIP e do WordPress, com leitura limitada à conta do serviço. Evite credenciais na linha de comando.
5. Configure as variáveis da instância. Cada leitor autorizado verá o mesmo catálogo habilitado. Para perfis de acesso diferentes, separe instâncias e registros ou mantenha os perfis existentes do WordPress.

| Variável | Configuração |
| --- | --- |
| `J365_ORIGIN` | Origem HTTPS na porta padrão, sem caminho, parâmetros ou barra final |
| `J365_TENANT_ID` | ID de diretório organizacional, em formato GUID |
| `J365_CLIENT_ID` | ID do aplicativo Web, em formato GUID |
| `J365_ORGANIZATION` | Nome que a instância exibe após o login |
| `J365_READERS` | IDs de objeto dos usuários do diretório, separados por vírgula. A lista é obrigatória |
| `J365_CLIENT_SECRET_FILE` | Caminho do arquivo protegido que contém o valor da credencial. Tem prioridade sobre `J365_CLIENT_SECRET`, alternativa injetada pelo ambiente |
| `J365_REPORTS` | IDs separados por vírgula. O padrão é apenas `overview`. Um piloto pode usar `overview,identity,groups,devices,licensing` |
| `J365_PORT` | Porta local do Kestrel. O padrão é 7355 |

6. Execute `dotnet Jornada365.dll --check` no ambiente da conta do serviço. O comando valida a configuração local. O consentimento, as credenciais e as permissões reais são verificados na primeira sessão e consulta.
7. Execute `dotnet Jornada365.dll` sem argumentos como serviço supervisionado, com usuário dedicado sem privilégios administrativos. O Kestrel escuta apenas em `127.0.0.1`. A origem e o protocolo devem corresponder à configuração. Mantenha uma única instância para este domínio.

## Proxy HTTPS

Exemplo de trecho Nginx dentro do servidor HTTPS dedicado. Substitua o domínio e mantenha o cabeçalho de protocolo sob controle do proxy. Não registre o corpo de requisições, a URL completa do retorno OIDC ou cabeçalhos de autenticação. Permita o POST de retorno para `/signin-oidc`. A política do aplicativo bloqueia o uso em iframe.

```nginx
location / {
    proxy_pass http://127.0.0.1:7355;
    proxy_set_header Host relatorios.exemplo.com;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For "";
    proxy_set_header X-Forwarded-Host "";
    proxy_cache off;
    proxy_read_timeout 105s;
}
```

O caminho `/healthz` pela origem HTTPS responde com o estado do processo e a versão. Uma chamada direta por HTTP ao serviço configurado para produção recebe 400. A verificação de saúde não consulta o Graph. [Orientação da Microsoft para proxies reversos](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer?view=aspnetcore-10.0).

## Cobertura funcional

| Área | Relatórios |
| --- | --- |
| Organização | Visão geral de domínios e planos de serviço |
| Identidade | Usuários, convidados, MFA e funções do Entra |
| Diretório | Grupos e domínios |
| Licenças | Capacidade e consumo das assinaturas |
| Dispositivos | Inventário Intune, conformidade, aplicativos detectados e gerenciados |
| Segurança e IA | Permissões de aplicação ligadas à IA, identidades de agentes, Copilot em 28 dias, auditoria do Entra, Acesso Condicional, métodos de autenticação, identidades em risco, registros de aplicativos, incidentes do Defender e Secure Score |
| Serviços | Integridade dos serviços |

A edição independente é de leitura. Inclui pesquisa local, filtros, ordenação, páginas, gráficos e CSV. Seu inventário de dispositivos corresponde ao Intune. Um aplicativo com uma permissão de IA concedida pode nunca tê-la usado. O relatório de Copilot mostra adoção agregada. A auditoria de alterações usa uma janela de 24 horas. Cada relatório identifica os dados disponíveis e limitações.

**O que continua no WordPress.** O fluxo multiempresa com conexão por organização, a definição de perfis granulares, os relatórios de Exchange e armazenamento, as ações administrativas, a avaliação completa de postura e o Excel executivo mantêm seu caminho anterior. O código Rust compartilhado já é usado para ordenar tabelas compatíveis. A edição independente tem interface em português. O portal WordPress continua em português, inglês e espanhol.

## Privacidade e operação

- A aplicação exige diretório e ID de objeto autorizados. A lista de relatórios controla os escopos solicitados durante a entrada. O cliente recebe um cookie de sessão e os resultados de leitura. O token do Graph fica na memória do servidor. A expiração ocorre em até 30 minutos ou antes do vencimento do token. A saída encerra a sessão da aplicação. A sessão da Microsoft no navegador é independente.
- O servidor mantém até 1.024 tíquetes de sessão em memória. Reiniciar exige novo login. Sem banco de dados ou cache compartilhado, não há histórico persistente de relatórios. Os arquivos CSV baixados continuam sob responsabilidade dos leitores.
- Cada consulta possui orçamento de 90 segundos. As coleções limitam a leitura a 50 mil linhas e 150 páginas. Ao atingir um limite de paginação, os indicadores descrevem apenas a parte recebida. Há limites adicionais de tamanho para respostas e de quatro consultas simultâneas com até quatro em espera. Um erro 403 pode decorrer de permissões, função ou licença. Erros de limitação de requisições têm uma nova tentativa curta quando a Microsoft a permite. [Paginação](https://learn.microsoft.com/en-us/graph/paging) e [controle de volume do Graph](https://learn.microsoft.com/en-us/graph/throttling).
- Em produção, valide o retorno do Entra, a expiração, a saída e pelo menos uma consulta com um leitor de teste autorizado. Compare o mesmo período, fonte e cobertura nos dois portais. Uma aplicação demonstrativa isolada não valida a disponibilidade do serviço de uma organização.

## Migração e retorno ao WordPress

Após validar o novo domínio, abra **Configurações → Edição independente (.NET)** no plugin. Insira uma linha por diretório, substituindo os valores abaixo.

```text
11111111-1111-4111-8111-111111111111=https://relatorios.exemplo.com
```

O link surge somente no menu da organização associada. A nova aba usa autenticação própria. A ponte não copia tokens, cookies, configurações de acesso ou dados do tenant. Evite desativar o portal original enquanto houver relatórios ou rotinas dependentes dele. Para retirar o acesso pelo menu, apague a linha e salve. Para revogar acesso ao serviço independente, atualize a lista de leitores e reinicie a instância, ou desative o aplicativo no Entra conforme a política da organização.

[Repositório, testes e código da edição independente](https://github.com/sesantanajr/jornada365-tenant-reports/tree/main/standalone)
