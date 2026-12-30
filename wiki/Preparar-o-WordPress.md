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

## Endereço

Dê ao portal um endereço só dele, como um subdomínio. O navegador separa os dados por endereço: temas, plugins e scripts que rodam no mesmo endereço alcançam a sessão aberta na aba. Pelo mesmo motivo, não instale nesse site chat, estatísticas ou gerenciador de tags de terceiros.

## Cache

O portal mostra dados de quem está conectado e **não pode ser guardado em cache**. Remova plugins de cache de página ou exclua deles a página do portal, `/j365/` e `/wp-json/`. No Cloudflare, não crie regras de cache para o portal.

Depois de atualizar o portal, limpe o cache do site e o do Cloudflare uma vez.

## Cloudflare

Com **Site atrás do Cloudflare** marcado em **Tenant Jornada365 → Configurações**, o portal conhece o endereço de cada visitante e limita as tentativas por pessoa. Ele só aceita essa informação quando a conexão vem de uma rede do Cloudflare. A lista de redes vem com o plugin.

Se o Cloudflare publicar uma rede nova antes da próxima versão do portal, acrescente-a com um arquivo em `wp-content/mu-plugins/`:

```php
<?php
add_filter( 'j365tp_trusted_proxies', function ( array $redes ): array {
	$redes[] = '192.0.2.0/24'; // a rede nova, como o Cloudflare publica
	return $redes;
} );
```

São aceitas redes IPv4 de `/8` a `/32` e IPv6 de `/16` a `/128`. O que estiver fora disso é ignorado, e uma lista que não pode ser lida não libera rede nenhuma.

## Contas

Quem administra o WordPress controla o portal, e o login da Microsoft não protege essa porta. Use segundo fator em todas as contas de administrador.

## Plugins

Quais instalar, manter e evitar: [Plugins recomendados](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/diagnostics/docs/plugins-recomendados.md).
