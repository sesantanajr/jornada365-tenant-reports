=== Tenant Jornada365 Diagnóstico ===
Contributors: sesantanajr
Tags: microsoft 365, diagnostics, logs, site health, mcp
Requires at least: 6.9
Tested up to: 7.2
Requires PHP: 8.1
Stable tag: 3.0.6
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

Registra falhas do portal Tenant Jornada365, confere o servidor e gera evidências sem dados pessoais.

== Description ==

O Diagnóstico acompanha o plugin Tenant Jornada365 e responde a três perguntas: o que falhou, por quê e o que fazer.

* **Relatórios:** duração, etapas, memória e resultado de cada geração, inclusive das que o servidor interrompeu.
* **Microsoft:** consultas por endereço, tempo de resposta, limitações (429) e recusas, com o request-id para abrir chamado.
* **PHP, telas e tarefas automáticas:** erros do portal, agrupados.
* **Servidor:** versões, memória, tempo máximo, extensões, cache, cron e certificado, também em Ferramentas → Saúde do site.
* **Evidências:** um arquivo JSON com tudo isso, para anexar a um chamado ou entregar a um assistente de IA.
* **MCP:** uma conta somente leitura para o servidor MCP da Jornada 365, que lê o diagnóstico a partir do Claude.

= Dados =

Os registros ficam no banco do próprio site por 14 dias (de 1 a 90, à sua escolha) e nunca são enviados sozinhos a outro lugar. O plugin não guarda nomes, e-mails, endereços IP, IDs de tenant, conteúdo de relatórios, senhas ou tokens. Os endereços consultados na Microsoft são guardados sem os IDs.

O único acesso externo é a busca por atualizações no GitHub, feita pelo WordPress.

= Requisitos =

WordPress 6.9 e PHP 8.1. A partir do Tenant Jornada365 2.1.0, o portal informa duração, memória e resultado dos relatórios. Com versões anteriores, o plugin registra só as consultas à Microsoft, os erros de PHP, a auditoria e a saúde do servidor.

== Installation ==

1. Em Plugins → Adicionar plugin → Enviar plugin, escolha `jornada365-tenant-diagnostics.zip` e ative.
2. Abra Tenant Jornada365 → Falhas e evidências.
3. Para usar o MCP, abra a aba MCP e evidências e clique em Criar acesso para o MCP.

== Frequently Asked Questions ==

= O portal fica mais lento? =

Não de forma perceptível. Os registros são gravados de uma vez, no fim de cada pedido.

= O que a conta do MCP pode fazer? =

Ler este diagnóstico, por seis endereços da API, com uma senha de aplicativo. Ela não entra no painel, não lê outros dados do site e não altera nada. Remova o acesso quando quiser, na mesma tela.

= O que acontece ao excluir o plugin? =

Os registros, a conta do MCP e as configurações são apagados.

== Changelog ==

= 3.0.6 =
* Versão sincronizada com o portal WordPress. A identidade de leitura do portal não é necessária para o diagnóstico.

= 3.0.5 =
* Edição conjunta com o portal WordPress 3.0.5. O diagnóstico continua opcional.

= 3.0.4 =
* Compatibilidade com o portal 3.0.4. A instalação do diagnóstico continua opcional.

= 3.0.3 =
* Versão conjunta com o portal 3.0.3, sem mudanças nas permissões nem na instalação opcional.

= 3.0.2 =
* Compatibilidade com o portal 3.0.2. O diagnóstico e o servidor MCP continuam opcionais e somente leitura.

= 3.0.1 =

* As falhas de relatórios que o próprio portal encerra (tempo da hospedagem, tentativas esgotadas, resposta inesperada da Microsoft, falha de rede, ação não confirmada) têm explicação e orientação próprias.
* Um relatório encerrado não é mais descrito como algo que o portal vai tentar de novo sozinho.
* As telas "Ataque e defesa", "Incidentes e alertas" e "Saúde dos serviços" e os recursos da Microsoft que elas consultam aparecem com o nome.
* Quando o portal não informa a quantidade de linhas, o valor é "—", e não 0. As tabelas do plugin são atualizadas sozinhas no primeiro acesso.
* O botão de copiar só diz "Copiado" quando copiou.

= 3.0.0 =

* Primeira versão.
