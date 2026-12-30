# Perguntas frequentes

**O plugin deixa o portal mais lento?**
Pouco. Ele guarda na memória o que aconteceu em cada pedido e grava uma única vez, no fim.

**Ele vê os dados dos meus clientes?**
Não. O plugin registra nomes de relatórios, códigos, tempos e quantidades. Nomes, e-mails, IDs de tenant, endereços IP, senhas e o conteúdo dos relatórios não são registrados. [Lista completa](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/diagnostics/docs/dados-coletados.md)

**Alguma coisa é enviada para fora?**
Não automaticamente. O site consulta o GitHub para saber se há versão nova. O pacote de evidências só sai quando você o baixa ou quando o seu assistente o coleta.

**Funciona com o portal 2.0.0?**
Sim, com menos detalhes: consultas à Microsoft, erros de PHP, auditoria e saúde do servidor. Duração dos relatórios e erros de tela dependem da 2.1.0.

**Preciso do Claude?**
Não. O painel e o pacote de evidências funcionam sozinhos. O MCP também funciona com outros programas compatíveis.

**Posso ligar vários sites ao mesmo tempo?**
Sim. No Claude Code e no VS Code, repita a configuração com outro nome e os valores do outro site.

**Perdi a senha do MCP.**
Em **MCP e evidências**, clique em **Criar nova senha**. A anterior deixa de funcionar na hora.

**O relatório falhou e nada apareceu.**
Confira se a coleta está ligada em **Configurações** e se o período escolhido cobre o horário. Se o pedido parou no Cloudflare ou no navegador, ele não chegou ao WordPress: peça ao Claude *"verifique o portal por fora"*.
