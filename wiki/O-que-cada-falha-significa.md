# O que cada falha significa

São as mesmas explicações que aparecem na tela **Falhas**.

- [Relatórios](#relatórios)
- [Respostas da Microsoft](#respostas-da-microsoft)
- [Login](#login)
- [Rede](#rede)
- [Outras](#outras)

## Relatórios

<!-- relatorios -->
| Resultado | O que aconteceu | O que fazer |
| --- | --- | --- |
| `faltou memória` | O PHP ficou sem memória durante o relatório. | Aumente o memory_limit do PHP para 512M no painel da hospedagem. |
| `passou do tempo` | O PHP passou do tempo máximo durante o relatório. | Aumente o max_execution_time do PHP para 60 segundos ou mais no painel da hospedagem. |
| `encerrado pelo servidor` | O servidor encerrou o PHP no meio do relatório. | Confira com a hospedagem os limites de processos e de CPU do plano e o registro de erros do servidor no horário indicado. |
| `erro interno` | O portal encontrou um erro interno. | Envie o pacote de evidências ao desenvolvedor do portal: ele traz o arquivo e a linha. |
<!-- fim -->

### Aplicativo de leitura do Microsoft Graph

Estes códigos identificam verificações do portal. Consulte também o [guia de configuração por organização](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/graph-aplicativo.md).

<!-- leitura -->
| Código | O que aconteceu | O que fazer |
| --- | --- | --- |
| `report_identity` | O portal não conseguiu autorizar o aplicativo de leitura da organização. | Confira a identidade cadastrada, a validade da credencial no servidor e as permissões de aplicação aprovadas no Microsoft Entra. Não envie chaves, tokens ou segredos ao suporte. |
| `report_reader` | A identidade de leitura mudou ou a conta perdeu a autorização para continuar a consulta. | Confira o perfil e a lista de leitores deste relatório. Se o acesso estiver correto, gere um novo relatório. |
| `report_read_only` | O portal recusou uma operação incompatível com o aplicativo de leitura. | Para ações administrativas, use o fluxo da conta conectada. Se ocorreu durante uma consulta, informe o relatório e o horário ao suporte. Mantenha a aplicação somente para leitura. |
<!-- fim -->

## Respostas da Microsoft

<!-- microsoft -->
| Resposta | O que aconteceu | O que fazer |
| --- | --- | --- |
| `401` | A autorização venceu ou foi revogada durante a consulta. | Normal quando pontual: a página renova e repete a etapa. Se todas as consultas falharem, a pessoa entra novamente. |
| `403` | A Microsoft recusou o acesso ao dado. | Falta uma permissão no aplicativo do tenant ou uma função na conta de quem consultou. Um administrador usa "Atualizar o aplicativo" no portal. |
| `403 …NonPremiumTenant…` | O dado exige Microsoft Entra ID P1 ou P2, e o tenant não tem essa licença. | Sem ação: o portal mostra o restante do relatório. |
| `404` | O item consultado não existe mais ou o serviço não está ativo no tenant. | Normal para serviços sem licença, como o Intune. |
| `429` | A Microsoft limitou a quantidade de consultas. | O portal espera e continua sozinho. Evite gerar vários relatórios grandes do mesmo tenant ao mesmo tempo. |
| `500, 502, 503, 504` | A Microsoft teve uma falha temporária. | O portal tenta de novo sozinho. Se durar horas, veja a Integridade do serviço no Centro de administração do Microsoft 365. |
| `outras, de 400 em diante` | A Microsoft recusou a consulta. | Pode ser uma mudança na API. Envie o pacote de evidências ao desenvolvedor do portal. |
<!-- fim -->

## Login

Todo código AADSTS também pode ser consultado em <https://login.microsoftonline.com/error>.

<!-- login -->
| Código | O que aconteceu | O que fazer |
| --- | --- | --- |
| `AADSTS50011` | O endereço de retorno do login não está no aplicativo do tenant. | No portal, um administrador do tenant usa "Atualizar o aplicativo". Se o domínio do site mudou, conecte o tenant novamente. |
| `AADSTS50020` | A conta não pertence ao tenant em que tentou entrar. | Peça à pessoa que entre com a conta corporativa do tenant conectado. |
| `AADSTS50057` | A conta usada está desabilitada no Microsoft Entra ID. | Confira a conta no Microsoft Entra ID. |
| `AADSTS50076` | A Microsoft exigiu MFA nesta etapa. | Comportamento normal: a pessoa conclui o MFA e tenta de novo. |
| `AADSTS50079` | A conta precisa registrar um método de MFA. | A pessoa registra o método em https://aka.ms/mysecurityinfo. |
| `AADSTS50105` | O aplicativo exige atribuição e a pessoa não foi atribuída. | No Microsoft Entra ID, em Aplicativos empresariais, atribua a pessoa ou o grupo ao aplicativo Tenant Jornada365. |
| `AADSTS50173` | A autorização foi revogada (troca de senha ou saída de todas as sessões). | A pessoa entra novamente no portal. |
| `AADSTS53003` | Uma política de Acesso Condicional bloqueou o login. | Veja o registro de entrada no Microsoft Entra ID para descobrir qual política bloqueou. |
| `AADSTS65001` | Falta o consentimento do administrador para as permissões do aplicativo. | Um administrador do tenant abre o portal e usa "Atualizar o aplicativo". |
| `AADSTS65004` | A pessoa recusou o consentimento. | Repita a conexão e aceite as permissões na página da Microsoft. |
| `AADSTS700016` | O aplicativo não existe mais no tenant. | O aplicativo pode ter sido excluído no Microsoft Entra ID. Conecte o tenant novamente. |
| `AADSTS700082` | A autorização expirou por falta de uso. | A pessoa entra novamente no portal. |
| `AADSTS700084` | A autorização do navegador passou das 24 horas permitidas para aplicativos de página única. | Comportamento normal: a pessoa entra novamente. |
| `AADSTS90094` | O tenant exige aprovação de um administrador. | Um administrador do tenant conclui a conexão. |
| `AADSTS7000218` | A Microsoft tratou o aplicativo como confidencial, e não como página única. | Confira no Microsoft Entra ID se o endereço de retorno está na plataforma "Aplicativo de página única". |
<!-- fim -->

## Rede

Aparecem quando o servidor do site não consegue falar com a Microsoft.

<!-- rede -->
| Código | O que aconteceu | O que fazer |
| --- | --- | --- |
| `cURL 6` | O servidor do site não resolveu o endereço da Microsoft (DNS). | Peça à hospedagem que confira o DNS do servidor. |
| `cURL 7` | O servidor do site não conseguiu se conectar à Microsoft. | Peça à hospedagem que libere saída HTTPS (porta 443) para graph.microsoft.com e login.microsoftonline.com. |
| `cURL 28` | A Microsoft não respondeu no tempo esperado. | Se for pontual, o portal tenta de novo sozinho. Se for frequente, peça à hospedagem que confira a rede de saída. |
| `cURL 35` | A conexão segura (TLS) falhou. | Peça à hospedagem que atualize o OpenSSL e o cURL do servidor. |
| `cURL 56` | A conexão caiu durante a resposta. | Se for pontual, o portal tenta de novo sozinho. |
| `cURL 60` | O servidor não reconheceu o certificado da Microsoft. | Peça à hospedagem que atualize a lista de autoridades certificadoras (CA) do servidor. |
<!-- fim -->

## Outras

<!-- outras -->
| Tipo | O que aconteceu | O que fazer |
| --- | --- | --- |
| `Tela` | Um script do portal falhou no navegador de alguém. | Abra a tela indicada e repita a ação com o console do navegador aberto. Se o arquivo for antigo, limpe o cache do site e do Cloudflare. |
| `Pedido da tela` | O portal falhou ao atender um pedido de uma tela. | A pessoa viu um aviso para tentar de novo. Se a falha se repetir, envie o pacote de evidências ao desenvolvedor do portal: ele traz o arquivo e a linha. |
| `Tarefa automática` | Uma etapa da manutenção automática do portal falhou. | As outras etapas continuam. Se a falha se repetir por mais de um dia, envie o pacote de evidências ao desenvolvedor. |
| `PHP, erro fatal` | Um erro de PHP no código do portal interrompeu uma página. | Envie o pacote de evidências ao desenvolvedor: ele traz o arquivo e a linha. |
| `PHP, aviso` | O PHP avisou sobre um ponto do código do portal. | Não interrompe a página. Vale corrigir na próxima versão. |
<!-- fim -->
