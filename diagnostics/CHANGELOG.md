# Histórico de versões

O plugin de diagnóstico e o servidor MCP usam o número de versão do portal: os três são publicados juntos, no mesmo lançamento.

## 3.0.6

- Compatibilidade com o portal WordPress 3.0.6. O diagnóstico continua opcional e não recebe credenciais de leitura do Graph.

## 3.0.5

- O diagnóstico e o servidor MCP continuam acompanhando o plugin WordPress. A edição independente tem sua própria API de relatórios.

## 3.0.4

- Diagnóstico e servidor MCP publicados com o portal 3.0.4. As permissões existentes foram mantidas.

## 3.0.3

- Publicação compatível com o portal 3.0.3. O diagnóstico e o servidor MCP continuam opcionais e somente leitura.

## 3.0.2

- O diagnóstico reconhece Segurança de IA, Uso do Copilot e Alterações no Entra. Os endereços de diagnóstico mantêm os nomes dos recursos e descartam parâmetros e identificadores.
- Publicação conjunta com o portal 3.0.2. Mesma interface de diagnóstico e de consulta pelo MCP. Nenhum acesso adicional ao WordPress.

## 3.0.1

**Plugin WordPress**

- Falhas de relatórios que o próprio portal encerra (tempo de processamento da hospedagem, tentativas esgotadas, resposta inesperada da Microsoft, falha de rede, ação não confirmada) têm explicação e orientação próprias. Um relatório encerrado não é mais descrito como algo que o portal vai tentar de novo sozinho.
- "Ataque e defesa", "Incidentes e alertas" e "Saúde dos serviços" aparecem com o nome nas telas e nas evidências.
- Quando o portal não informa a quantidade de linhas de um relatório, as telas, o MCP e as evidências mostram "—" em vez de 0. As tabelas do plugin são atualizadas sozinhas no primeiro acesso.
- Em **Consultas à Microsoft**, cada recurso que o portal 3 consulta tem o próprio endereço: incidentes, alertas, simulações de ataque, saúde dos serviços, credenciais locais, registro de dispositivos Apple e pontuação de dispositivos.
- Os eventos de auditoria que qualquer visitante pode provocar são marcados como "não verificado".
- Um erro em um pedido da tela tem nome próprio, "Pedido da tela", com o tipo do erro e o lugar no código.
- O botão de copiar só diz "Copiado" quando copiou.

**Servidor MCP**

- `verificar_portal`: quando o endereço configurado leva a outro site, cada verificação informa o redirecionamento e que não foi conferida. Nada é pedido ao outro endereço.
- `verificar_portal`: a resposta 404 do próprio portal na página de retorno do login é informada como normal no modelo de aplicativo único.
- Quando o WordPress não aceita o usuário ou a senha de aplicativo, a mensagem diz o que conferir e onde criar um novo acesso.
- Site lento e resposta acima de 8 MB são explicados em palavras, com o que fazer.

**Projeto**

- Um teste compara o que o diagnóstico lê com o que o portal do mesmo repositório escreve: `php tests/php/contract.php`.

**Compatibilidade:** WordPress 6.9, PHP 8.1 e Node.js 20 ou superiores. Testado até o WordPress 7.2.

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
