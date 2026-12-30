# Conectar o tenant

Cada empresa usa um aplicativo registrado **no próprio diretório**, chamado **Tenant Jornada365**. O portal cria e atualiza esse aplicativo. Ele não tem segredo nem certificado e só tem permissões delegadas: cada pessoa lê o que as funções dela no Microsoft Entra permitem.

## Primeira conexão

Quem conecta precisa de uma destas funções: **Global Administrator**, **Cloud Application Administrator** ou **Application Administrator**.

1. Abra o portal e selecione **Entrar com Microsoft 365**.
2. Informe o e-mail corporativo e escolha **Sou administrador: conectar o tenant**.
3. Entre com a conta de administrador e aprove as permissões. A lista completa está em [Permissões](Permissoes).
4. O portal registra o aplicativo no diretório e volta para a tela inicial.

Depois disso, as outras pessoas entram normalmente com a conta corporativa.

## Quem pode usar o portal

Por padrão, entram as pessoas com uma destas funções no Microsoft Entra: Global Administrator, Global Reader, Privileged Role Administrator, Security Administrator, Security Reader, Intune Administrator, Reports Reader, Cloud Device Administrator, Conditional Access Administrator, User Administrator, Application Administrator, Cloud Application Administrator, Exchange Administrator e Exchange Recipient Administrator. Quem hospeda o portal pode mudar essa lista no WordPress, por exemplo para deixar entrar o Organizational Branding Administrator, que só troca o logotipo.

Para dar acesso a uma pessoa que não tem nenhuma dessas funções, use o [acesso adicional](Acesso-adicional). Ele define as áreas que ela abre e até quando.

## Quando uma versão nova pede mais permissões

Uma versão nova do portal pode ler mais coisas. O aplicativo que já existe no tenant **não muda sozinho**: um administrador precisa confirmar.

![Janela que lista as novas permissões, o que cada uma libera e o botão Aplicar agora.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/permissions-pt-br.webp)

- A janela aparece uma vez por sessão, logo depois da entrada. Ela mostra cada permissão e o que ela libera.
- **Aplicar agora** aparece para quem tem uma das três funções de conexão. A pessoa entra de novo como administrador e o portal atualiza o aplicativo. Leva cerca de um minuto.
- Quem não tem essas funções vê quem pode aplicar e o botão **Copiar link para o administrador**.
- **Agora não** fecha a janela. Tudo o que já funcionava continua funcionando. As telas que dependem das permissões novas mostram **Requer novas permissões**, e um aviso fica no topo do portal.

Ninguém é barrado na entrada por causa disso. A partir da 3.0.0, o login não pede as permissões uma a uma à Microsoft: ele usa as que o aplicativo do tenant já tem aprovadas.

## Remover o acesso

No Microsoft Entra, abra **Aplicativos empresariais**, localize **Tenant Jornada365** e exclua. O registro em **Registros de aplicativo** pode ser excluído do mesmo modo. Ninguém mais consegue entrar no portal por esse tenant. Uma sessão já aberta deixa de ler os dados quando o acesso dela expira, em até uma hora.
