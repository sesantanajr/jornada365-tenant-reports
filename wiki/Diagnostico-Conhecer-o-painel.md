# Conhecer o painel

Fica em **Tenant Jornada365 → Falhas e evidências**. No alto, escolha o período. Só administradores do WordPress abrem estas telas.

## Visão geral

- **O que fazer agora:** as pendências, das mais graves às mais leves. *Corrigir* pede uma ação sua. *Atenção* pode esperar.
- **Relatórios:** quantas vezes cada um foi gerado, quantas falhou, quanto demorou e quanta memória usou.
- **Servidor:** PHP, memória, tempo máximo, tarefas automáticas, cache e banco de dados.

## Falhas

![Falhas agrupadas, com significado, lugar no código e o que fazer.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/diagnostics/assets/telas/falhas.webp)

A mesma falha aparece uma vez, com a quantidade. Cada uma diz o que aconteceu, onde e o que fazer. Abaixo ficam as últimas gerações sem sucesso e o final do registro de erros do PHP.

## Consultas à Microsoft

![Consultas à Microsoft por endereço, com quantidade, tempo e respostas.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/diagnostics/assets/telas/consultas-microsoft.webp)

Os endereços do Graph, do login e do Exchange que o portal consultou, sem IDs. Use para responder: **a demora é da Microsoft ou do servidor?** Se o tempo médio é alto aqui, é da Microsoft. Se é baixo e o relatório demora, olhe o servidor.

## MCP e evidências

Baixa o pacote de evidências e cria, renova ou remove o acesso do servidor MCP.

## Configurações

Ligue ou desligue a coleta e escolha por quantos dias guardar: 14 por padrão, de 1 a 90. A tela também lista o que é registrado. A relação completa está em [Dados coletados](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/diagnostics/docs/dados-coletados.md).
