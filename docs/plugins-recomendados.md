# Plugins recomendados para o portal

O portal Tenant Jornada365 mostra dados da pessoa conectada. Por isso, ele pede cuidados diferentes dos de um site comum: nada de cache de página, contas de administrador bem protegidas e poucos plugins.

Conferido em 29/12/2026, com WordPress 7.1.

## Instalar

| Plugin | Para quê | Observação |
| --- | --- | --- |
| [Two Factor](https://wordpress.org/plugins/two-factor/) | Segundo fator para as contas do WordPress | Quem administra o WordPress controla o portal. O login da Microsoft não protege esta porta |
| [Stop User Enumeration](https://wordpress.org/plugins/stop-user-enumeration/) | Esconde os nomes de login das contas | `verificar_portal` mostra se eles estão expostos |

## Instalar se precisar

| Plugin | Quando |
| --- | --- |
| [UpdraftPlus](https://wordpress.org/plugins/updraftplus/) | A hospedagem não faz backup diário, ou você não consegue restaurar sozinho |
| [Query Monitor](https://wordpress.org/plugins/query-monitor/) | Durante uma investigação de lentidão. Desative ao terminar |
| [WP Crontrol](https://wordpress.org/plugins/wp-crontrol/) | As tarefas automáticas não rodam e você precisa ver a fila. Desative ao terminar |

## Pode manter

| Plugin | Cuidado |
| --- | --- |
| [WPS Hide Login](https://wordpress.org/plugins/wps-hide-login/) | Convive bem com o portal. Ele esconde o endereço de login, mas não substitui o segundo fator |
| [LiteSpeed Cache](https://wordpress.org/plugins/litespeed-cache/) | Útil para as páginas institucionais. Exclua do cache a página do portal, `/j365/` e `/wp-json/` |

## Evitar neste site

| Plugin | Motivo |
| --- | --- |
| WP Super Cache e outros plugins de cache de página | O portal não pode ser guardado em cache, então eles não o aceleram. Uma cópia guardada por engano mostraria dados da pessoa errada |
| WP Content Copy Protection e similares | Bloqueiam seleção, cópia e atalhos. Quem usa o portal precisa copiar IDs, nomes e comandos |
| Dois plugins de cache ao mesmo tempo | Cada um guarda cópias que o outro não limpa |
| Plugins que juntam ou adiam JavaScript | Podem mudar a ordem em que o portal carrega. Se usar um, exclua `jornada365-tenant-portal` |

## Além dos plugins

- **PHP:** 8.3 ou superior, `memory_limit` de 512M e `max_execution_time` de 60 segundos ou mais.
- **Tarefas automáticas:** se o site recebe poucas visitas, crie no painel da hospedagem uma tarefa a cada 15 minutos que abra `/wp-cron.php?doing_wp_cron`.
- **Cloudflare:** ative **Always Use HTTPS** e não crie regras de cache para o endereço do portal. Para o servidor MCP, veja [Cloudflare no guia do MCP](mcp.md#cloudflare).

O plugin de diagnóstico confere boa parte disso em **Falhas e evidências → Visão geral → Servidor** e em **Ferramentas → Saúde do site**.
