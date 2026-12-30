# Incidentes e alertas

A fila do Microsoft Defender XDR vista de cima: o que está aberto, quem está cuidando, de qual produto vêm os alertas e quais técnicas de ataque aparecem. Fica em **Segurança → Incidentes e alertas**.

![Tela Incidentes e alertas, com incidentes abertos, alertas por dia, severidade, produto e técnicas do MITRE ATT&CK de uma empresa fictícia.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/defender-pt-br.webp)

## O que a tela mostra

| Parte | O que responde |
| --- | --- |
| Incidentes com responsável | Quantos incidentes abertos têm alguém cuidando |
| Incidentes abertos, alta severidade, sem responsável, abertos há mais de 7 dias | O tamanho e a idade da fila |
| Alertas por dia | Se o volume dos últimos 30 dias subiu ou caiu |
| Severidade dos alertas | Quanto do volume é alto, médio ou baixo |
| De qual produto vieram | Entra ID Protection, Defender para Endpoint, para Office 365, para Cloud Apps e outros |
| Técnicas do MITRE ATT&CK mais vistas | O que os alertas dizem sobre o comportamento do atacante |
| Simulações de ataque | As campanhas dos últimos 90 dias e quem caiu mais de uma vez |
| Tabela de incidentes | Cada incidente, com severidade, estado, responsável e idade |

Um incidente conta como aberto enquanto estiver ativo, em andamento ou aguardando ação. Os que aguardam ação são pedidos à Microsoft em uma consulta própria; se ela não for respondida, a tela avisa que, desses, traz apenas os criados nos últimos 30 dias. As simulações são lidas da mais recente para a mais antiga; se houver mais do que o portal lê, a tela avisa.

A tela **só lê**. Para classificar, atribuir ou resolver um incidente, use o portal do Microsoft Defender.

## O que é preciso

- O módulo **Microsoft Defender XDR** ligado e as permissões `SecurityIncident.Read.All`, `SecurityAlert.Read.All` e `AttackSimulation.Read.All` aprovadas. Veja [Permissões](Permissoes).
- Uma função que leia incidentes, como Security Reader ou Global Reader.
- As simulações de ataque só existem em tenants com o Defender para Office 365 Plano 2.

Se uma das fontes não puder ser lida, a tela mostra as outras e diz, em um aviso no topo, qual faltou e o que a libera: a permissão, a função de quem consulta ou a licença. Um número que não foi lido aparece como "—", nunca como zero.

## Como isso entra em Ataque e defesa

Os incidentes de alta severidade em aberto, os incidentes sem responsável, os parados há mais de 7 dias e a existência de simulação de phishing nos últimos 90 dias são controles da área **Detecção e resposta** em [Ataque e defesa](Ataque-e-defesa).
