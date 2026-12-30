# Verificação dos relatórios

**Geral → Verificação dos relatórios** gera de novo cada relatório do seu perfil, um por vez, e mostra o que a Microsoft entregou: tudo, uma parte ou nada. Use depois de conectar o tenant, depois de aprovar permissões ou quando algum número parecer errado.

![Verificação dos relatórios em uma empresa fictícia: quantas telas vieram completas, quantas têm limitações e o que foi encontrado em cada uma.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/report-check-pt-br.webp)

## Fazer a verificação

1. Clique em **Verificar agora**. Em empresas grandes, a verificação completa pode levar alguns minutos.
2. Continue usando o portal, se quiser: a verificação segue enquanto a aba estiver aberta. **Parar** interrompe e mantém o que já foi conferido.
3. Clique em uma linha para ver os detalhes e em **Abrir a tela** para ir ao relatório.

A tabela pode ser exportada para Excel ou CSV, com tudo o que foi encontrado em cada tela.

## O que cada estado quer dizer

| Estado | O que aconteceu | O que fazer |
| --- | --- | --- |
| **Completo** | O relatório veio inteiro. | Nada. |
| **Com limitações** | O relatório veio, mas a Microsoft não entregou uma parte. | Abra a linha: ela diz o que faltou e por quê. |
| **Pausado** | A Microsoft pediu para esperar ou o tempo acabou antes do fim. | Verifique de novo mais tarde. |
| **Aguarda permissão** | O aplicativo do tenant ainda não tem uma permissão aprovada. | Peça a um administrador que aprove. Veja [Conectar o tenant](Conectar-o-tenant#quando-uma-versão-nova-pede-mais-permissões). |
| **Requer licença** | O tenant não tem a licença que o recurso exige. | Confira a licença indicada na linha. |
| **Sem acesso** | A sua função no Microsoft Entra não lê esse relatório. | Entre com uma das funções indicadas ou peça a alguém que as tenha. |
| **Falhou** | Houve um erro na coleta. | Tente de novo. Se continuar, veja [Investigar um problema](Investigar-um-problema). |

## Segurança e IA

Confira [as diferenças entre consentimento, adoção e auditoria](Seguranca-e-IA). Uma permissão delegada pode existir sem atividade do usuário. Em uma leitura parcial, investigue a fonte indicada e registre a data antes de comparar os totais. Uma contagem de trabalhos concluídos no WordPress não comprova a integridade de todas as fontes.

## O que ela prova

A verificação usa a sua conta e as suas funções. Um relatório recusado para você pode ser entregue a quem entra com outra função.

Ela confere se cada dado chegou, e não se a empresa está bem configurada. Um relatório completo pode trazer muitos pontos a corrigir.
