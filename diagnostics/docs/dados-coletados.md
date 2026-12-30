# Dados coletados

Esta página descreve o que o plugin **Tenant Jornada365 Diagnóstico** e o **servidor MCP** registram, onde guardam e quem pode ver. Ela vale como política de privacidade dos dois.

**Em resumo:** eles registram o funcionamento do portal, não as pessoas. Os registros ficam no banco do próprio site e só saem quando um administrador baixa o arquivo ou cria o acesso para o MCP.

## O que é registrado

| Origem | Campos |
| --- | --- |
| Cada relatório gerado | Código aleatório da geração, nome do relatório, início e fim, etapas, páginas lidas, quantidade de linhas (quando o portal informa), quantidade e tempo das consultas, memória máxima, resultado, código do erro e versão do portal |
| Cada consulta do portal à Microsoft | Método, endereço sem IDs nem parâmetros, código de resposta, tempo, linha do código que consultou e, nas falhas, o `request-id` e a espera pedida pela Microsoft |
| Erros de PHP nos arquivos do portal e deste plugin | Arquivo, linha, tipo e a mensagem do PHP sem textos entre aspas, e-mails, caminhos e sequências longas |
| Erros de tela | Arquivo, linha, tipo do erro e nome da tela |
| Manutenção automática do portal | Etapa que falhou, tipo do erro, arquivo e linha |

Uma falha repetida ocupa uma linha por dia, com a quantidade.

Um endereço como `https://graph.microsoft.com/v1.0/users/3f2a…/memberOf?$select=displayName` é guardado como `GET graph /v1.0/users/{…}/memberOf`. A troca usa uma lista de palavras conhecidas: tudo o que não está na lista vira `{…}`.

## O que é lido na hora, sem ser guardado

- **Do WordPress:** versões, limites do PHP, banco de dados, servidor, idioma, fuso, tema e plugins ativos com a versão.
- **Do registro de erros do PHP:** o último megabyte. Entram só os erros do portal, os erros fatais e os erros de banco causados pelo portal, com a mesma limpeza.
- **Do portal:** configurações que mudam o comportamento (como duração da sessão e relatórios ativos), quantidade de tenants por estado, relatórios em andamento e eventos de auditoria.

Dos eventos de auditoria saem a data, o nome do evento, códigos técnicos e um código da organização, como `org-4f1c09ab`. Esse código é calculado com uma chave que fica no site: permite ver que dois eventos são da mesma organização, sem dizer qual.

## O que nunca é registrado nem lido

- nomes, e-mails e nomes de usuário das pessoas do tenant
- endereços IP
- IDs de tenant, de usuário, de dispositivo ou de grupo
- conteúdo de relatórios
- senhas, segredos, tokens, cookies e cabeçalhos de autorização
- texto livre da auditoria

**Um limite a conhecer:** os horários das gerações ficam registrados. Quem também tem acesso à auditoria do portal pode cruzar um horário com uma pessoa. Este plugin, sozinho, não permite isso.

## Onde fica e por quanto tempo

Os registros ficam em duas tabelas do banco do site, `j365td_events` e `j365td_runs`, com o prefixo do WordPress. Eles são apagados após 14 dias. O prazo vai de 1 a 90 dias, em **Falhas e evidências → Configurações**.

Na mesma tela, você desliga a coleta ou apaga tudo. Excluir o plugin remove as tabelas, as configurações e a conta do MCP.

## Quem pode ver

- **Administradores do WordPress**, na tela **Falhas e evidências**.
- **A conta do MCP**, se você criar uma. Ela lê seis consultas deste plugin e nada mais.

## O que sai do site

- **O arquivo de evidências**, quando um administrador clica em **Baixar evidências**.
- **As respostas ao servidor MCP**, quando ele pergunta. O servidor roda no seu computador, e o assistente de IA conectado a ele recebe essas respostas. A partir daí, valem os termos do fornecedor do assistente.
- **A busca por atualizações**, feita pelo WordPress no GitHub. Ela não leva dados do diagnóstico.

O servidor MCP não envia dados a mais ninguém e não tem telemetria. A verificação externa faz pedidos comuns ao endereço que você configurou.

## No seu computador

`coletar_evidencias` grava dois arquivos na pasta escolhida, com permissão de leitura só para o seu usuário onde o sistema permite. O campo **relato** guarda o texto como você escreveu: evite nomes nele se for compartilhar o arquivo. Os arquivos ficam lá até você apagá-los.

## Dúvidas

Abra uma [issue](https://github.com/sesantanajr/jornada365-tenant-reports/issues) sem dados reais. Para um assunto sensível, siga a [política de segurança](../SECURITY.md).
