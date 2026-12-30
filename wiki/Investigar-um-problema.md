# Investigar um problema

Anote antes: **qual tela, que horas e o que apareceu**. Com isso, qualquer roteiro abaixo leva poucos minutos.

## Um relatório não termina

1. Abra **Falhas** e procure o relatório em **Últimas gerações sem sucesso**.
2. Veja o resultado:
   - **faltou memória** ou **passou do tempo:** ajuste o PHP, como em [Preparar o WordPress](Preparar-o-WordPress).
   - **encerrado pelo servidor:** leve o horário à hospedagem e pergunte sobre limites de processos e de CPU.
   - **abandonado:** a pessoa fechou a página antes do fim. Não é uma falha.
3. Não está na lista? O pedido não chegou ao portal. Confira o Cloudflare e o console do navegador.

## Um relatório está lento

1. Em **Visão geral → Relatórios**, veja o tempo do relatório.
2. Em **Consultas à Microsoft**, compare o tempo médio e as limitações (429).
3. Muitos 429: alguém gera vários relatórios grandes ao mesmo tempo. O portal espera e continua sozinho.
4. Poucos 429 e consultas rápidas: a demora é do servidor. Confira memória, processos e o plano de hospedagem.

## O login falha

1. Em **Falhas**, procure um código que começa com **AADSTS**.
2. Veja o significado em [O que cada falha significa](O-que-cada-falha-significa#login).
3. Sem código? Peça ao Claude: *"verifique o portal por fora"*. Uma página de login guardada em cache ou uma rota desativada aparece ali.

## Um número parece errado

Comece no portal, em **Geral → Verificação dos relatórios**: ela mostra se a Microsoft deixou de entregar uma parte e por quê. Veja [Verificação dos relatórios](Verificacao-dos-relatorios).

Se o relatório veio completo e o número continua estranho, o diagnóstico não ajuda: ele não guarda o conteúdo dos relatórios. Abra uma [issue no repositório do portal](https://github.com/sesantanajr/jornada365-tenant-reports/issues) com a tela, o número esperado e de onde ele vem. Não envie nomes nem capturas do tenant.

## Depois de corrigir

Colete as evidências **antes** e **depois** da mudança e compare. A falha só está resolvida quando aparece como **não voltou**. Se aparece como **sem teste**, gere o relatório de novo.

## Pedir ajuda

Baixe o pacote em **MCP e evidências → Baixar evidências** e anexe a uma [issue](https://github.com/sesantanajr/jornada365-tenant-reports/issues/new/choose). Ele não traz nomes, e-mails, IDs de tenant nem senhas.
