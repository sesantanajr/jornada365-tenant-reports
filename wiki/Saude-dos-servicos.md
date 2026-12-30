# Saúde dos serviços

O estado dos serviços do Microsoft 365 e das peças do tenant que falham em silêncio: certificados da Apple no Intune, sincronização do diretório, compartilhamento externo e Windows LAPS. Fica em **Geral → Saúde dos serviços**.

![Tela Saúde dos serviços, com os serviços do Microsoft 365, os incidentes e avisos em aberto e os tokens da Apple a vencer de uma empresa fictícia.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/health-pt-br.webp)

## O que a tela mostra

| Parte | Por que importa |
| --- | --- |
| Serviços do Microsoft 365 | O estado que a Microsoft publica para o seu tenant, em três níveis: operacional, em análise pela Microsoft e degradado ou interrompido. O que está degradado aparece primeiro. Um serviço que a Microsoft já restaurou conta como operacional. |
| Incidentes e avisos em aberto | O texto de cada aviso, o serviço, o início e a última atualização. |
| Certificado e tokens da Apple | O certificado APNs e os tokens de registro automático e de compra por volume vencem todo ano. Quando vencem, iPhones, iPads e Macs deixam de receber políticas. Um token de aplicativos que a Apple já não aceita (vencido, inválido ou atribuído a outro MDM) aparece como recusado, qualquer que seja a data. |
| Computadores Windows | Quantos têm a senha do administrador local guardada pelo Windows LAPS, entre os computadores habilitados e ingressados no Microsoft Entra ou no domínio (os pessoais, apenas registrados, não entram na conta), e se um Windows pessoal consegue se registrar no Intune. |
| Sincronização do diretório | Se a sincronização está ativa, quando rodou pela última vez e se as proteções contra tomada de contas da nuvem estão ligadas. |
| SharePoint e OneDrive | Links anônimos, compartilhamento externo, sincronização em computadores que não são da empresa e saída por inatividade. |

A tela **só lê**. Do Windows LAPS, o portal lê quais dispositivos têm senha guardada. A senha não é lida.

## O que é preciso

- O módulo **Saúde dos serviços** ligado e as cinco permissões dele aprovadas. Veja [Permissões](Permissoes).
- Uma função que leia cada fonte. A saúde dos serviços, por exemplo, exige uma função com acesso à central de mensagens.

Cada parte é independente. Sem uma permissão ou sem a função certa, aquela parte aparece como não coletada, as outras continuam e um aviso no topo diz o que faltou e o que a libera. O estado dos serviços e a lista de incidentes e avisos são duas leituras: se a segunda falhar, os serviços continuam na tela e os totais de incidentes e avisos aparecem como "—".

## Como isso entra em Ataque e defesa

Os links anônimos, a sincronização em computadores não gerenciados, a cobertura do Windows LAPS, a validade dos tokens da Apple e as proteções da sincronização são controles das áreas **Dados**, **Dispositivos** e **Identidade** em [Ataque e defesa](Ataque-e-defesa).
