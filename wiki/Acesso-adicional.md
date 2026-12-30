# Acesso adicional

O portal deixa entrar quem tem uma [função aceita no Microsoft Entra](Conectar-o-tenant#quem-pode-usar-o-portal). O acesso adicional é para as outras pessoas: quem só tem a função como elegível no PIM, a auditoria, o suporte ou um parceiro convidado.

Fica em **Administração → Configurações → Acesso adicional ao portal**. Só **Global Administrator** ou **Privileged Role Administrator**, com a função ativa, podem liberar, mudar e remover acessos.

![Configurações de uma empresa fictícia: a lista de acessos adicionais, com áreas, ações, auditoria e validade de cada um, e o formulário para liberar.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/access-profiles-pt-br.webp)

## Liberar um acesso

1. Informe o nome de login (UPN) de cada pessoa, um por linha. São até 20 por vez.
2. Escolha o **Perfil**: um dos prontos ou **Personalizado**, marcando as áreas.
3. Diga se a pessoa **pode executar ações** e se **pode consultar a auditoria do portal**.
4. Se o acesso for temporário, preencha **Válido até**. O acesso vale até o fim desse dia, no horário UTC.
5. Clique em **Liberar acesso**.

O portal procura cada endereço no diretório do seu tenant. Um endereço que não existe nele é recusado e aparece na mensagem. Nesse caso, nenhum acesso é alterado.

| Área | Telas |
| --- | --- |
| Visão geral e saúde dos serviços | Visão geral, Saúde dos serviços |
| Identidade | Usuários, Contas inativas, MFA, Convidados, Acessos privilegiados, Risco |
| Dispositivos & apps | Dispositivos, Score dos dispositivos, Apps descobertos, Apps gerenciados, Atribuições do catálogo |
| Segurança e IA | Segurança de IA, Uso do Copilot, Alterações no Entra, Ataque e defesa, Incidentes e alertas, Acesso Condicional, Políticas de autenticação, Apps & consentimentos, Secure Score, Identity Score |
| Licenças & uso | Licenciamento, Uso do M365 |
| Exchange & arquivos | Caixas de correio, OneDrive & SharePoint |
| Diretório | Grupos, Domínios |

## O que o perfil faz e o que não faz

- **Limita o portal.** A pessoa só vê no menu as telas das áreas dela. O servidor recusa o que estiver fora do perfil e registra a recusa na auditoria.
- **Não dá função no Microsoft 365.** O portal lê com a conta de quem entrou. Se a pessoa não tem uma função que leia aquele relatório, a Microsoft recusa e a tela diz qual função é necessária.
- **Não limita quem já tem uma função aceita.** Essa pessoa entra com acesso completo, mesmo que esteja na lista.
- **As ações continuam dependendo da Microsoft.** Além do perfil, valem as configurações de ações do tenant e o RBAC da pessoa no Intune e no Exchange.

## Como o portal reconhece cada pessoa

O acesso fica ligado à **conta**, e não ao endereço. Se o endereço passar para outra pessoa, o acesso não vai junto.

O portal não guarda o endereço. Ele guarda um pseudônimo do identificador da conta, que não pode ser desfeito, e uma dica com as primeiras letras e o domínio, como `ma•••@contoso.com`, para o administrador reconhecer cada linha.

A lista mostra as áreas, as permissões, a validade, a data e se quem liberou foi você ou outro administrador. Convidados aparecem marcados.

## Acessos liberados antes da 3.0.1

Eles continuam valendo com o alcance que tinham: todas as áreas. Na lista, aparecem com **Pelo nome de login** até a próxima entrada da pessoa, quando passam a seguir a conta dela. Para limitar as áreas, abra **Editar**, escolha o perfil e salve.

## Se as chaves do WordPress mudarem

O pseudônimo é feito com as chaves do WordPress, ou com a constante `J365TP_ENCRYPTION_KEY`, se ela existir. Quando essa chave é trocada, ou quando a constante é criada depois, os acessos liberados antes deixam de abrir o portal e aparecem na lista com **Chaves antigas: não abre nada**. Remova cada um e libere a pessoa de novo. Os que ainda aparecem com **Pelo nome de login** param do mesmo jeito, sem essa marca.

Quem entra por uma função aceita não é afetado: só precisa entrar outra vez.

## Remover

Use **Remover** na linha, **Remover pelo endereço** ou **Remover todos**. Um acesso vencido deixa de valer sozinho e continua na lista, marcado como **Vencido**, até alguém remover.
