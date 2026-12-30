# Preparar o WordPress

A maior parte das falhas de relatório vem de poucos ajustes no servidor. **Visão geral → Servidor** mostra a situação de cada um.

## PHP

No painel da hospedagem, em geral na área *PHP* ou *Selecionar versão do PHP*:

| Ajuste | Valor | Por quê |
| --- | --- | --- |
| Versão | 8.3 ou superior | A 8.2 deixa de receber correções de segurança em 31/12/2026 |
| `memory_limit` | 512M | Relatórios de organizações com dezenas de milhares de contas |
| `max_execution_time` | 60 ou mais | Uma etapa pode esperar a Microsoft responder |

## Tarefas automáticas

O WordPress só roda tarefas quando alguém visita o site. Se há poucas visitas, crie no painel da hospedagem uma tarefa a cada 15 minutos que abra `https://seu-site/wp-cron.php?doing_wp_cron`.

## Cache

O portal mostra dados de quem está conectado e **não pode ser guardado em cache**. Remova plugins de cache de página ou exclua deles a página do portal, `/j365/` e `/wp-json/`. No Cloudflare, não crie regras de cache para o portal.

Depois de atualizar o portal, limpe o cache do site e o do Cloudflare uma vez.

## Contas

Quem administra o WordPress controla o portal, e o login da Microsoft não protege essa porta. Use segundo fator em todas as contas de administrador.

## Plugins

Quais instalar, manter e evitar: [Plugins recomendados](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/diagnostics/docs/plugins-recomendados.md).
