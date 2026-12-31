# Leituras do Microsoft Graph por aplicativo no WordPress

A partir da versão 3.0.6, cada organização pode separar a identidade de leitura da conta que entra no portal. A configuração é opcional e começa desligada. O ZIP não registra aplicativos, não muda o consentimento existente e não inclui uma credencial. O recurso se aplica ao modelo por tenant do plugin WordPress.

**Uma permissão de aplicação pode alcançar dados que a pessoa conectada não consegue consultar diretamente.** Confira com o responsável pelo diretório quem pode ler cada conjunto. O portal exige uma sessão aceita, acesso ao relatório pelo perfil, uma organização ativa e o identificador de objeto do leitor na lista do servidor. O conjunto de relatórios vale para todos os leitores da entrada e é limitado pelo perfil de cada um. A identidade de leitura não concede um perfil nem substitui o login.

## Decidir o que migrar

Consulte a [matriz de leituras por operação](graph-leituras.md) antes de conceder acesso. Há 27 coletores com caminho de aplicação, três com fontes mistas e dois detalhes do Intune mantidos na conta conectada. Esses números descrevem o código e a documentação consultada. A licença, a política local e o consentimento ainda precisam ser validados no tenant.

- Para começar com uso agregado do Copilot, selecione apenas `copilot` e avalie a permissão de aplicação `Reports.Read.All`. Ela permite ler outros relatórios de uso no Graph. Limitar a tela no WordPress não reduz o que a credencial pode acessar na Microsoft.
- Em `health` e `posture` a consulta à [sincronização local](https://learn.microsoft.com/en-us/graph/api/onpremisesdirectorysynchronization-get?view=graph-rest-1.0) usa a pessoa conectada. O mesmo vale para o [resumo por recurso de autenticação](https://learn.microsoft.com/en-us/graph/api/authenticationmethodsroot-usersregisteredbyfeature?view=graph-rest-1.0) de `posture`. O catálogo de `managed_apps` aceita o aplicativo e o resumo de instalação usa a conta conectada.
- Deixe `device_compliance` e `app_failures` fora de `reports`. Incluir esses detalhes, uma ação ou um nome desconhecido invalida a entrada. Login, autorização do usuário, alterações no Intune, arquivamento no Exchange e alterações na configuração dos relatórios continuam delegados.

## Preparar um piloto

1. Em um diretório de homologação, crie um registro **de locatário único** e exclusivo para as leituras. Mantenha o registro SPA de entrada separado. O cliente confidencial não precisa de redirecionamento de login. Em APIs, selecione Microsoft Graph e **Permissões de aplicativo**. Solicite somente as leituras justificadas e obtenha o consentimento do administrador desse diretório. Confira também as concessões já existentes na aplicação empresarial. O fluxo [client credentials](https://learn.microsoft.com/en-us/graph/auth-v2-service) usa `https://graph.microsoft.com/.default` e inclui as funções aprovadas para o recurso.
2. Prefira um [certificado de cliente no Microsoft Entra](https://learn.microsoft.com/en-us/entra/identity-platform/certificate-credentials). Envie apenas o certificado público ao registro. No ambiente local do PHP, forneça o conteúdo PEM do certificado e da chave privada RSA correspondente, com pelo menos 2048 bits, sem senha e com quebras de linha preservadas. O servidor usa uma declaração de cliente assinada com PS256. Defina uma rotina de rotação antes do vencimento e mantenha o relógio sincronizado. Se a hospedagem exigir segredo de cliente, use a alternativa abaixo e limite a validade. Desative a exibição do ambiente e a captura de corpos e cabeçalhos em depuradores. Outros plugins com acesso ao mesmo processo podem ler o ambiente. Em hospedagem compartilhada sem isolamento suficiente, mantenha o acesso delegado.
3. Confirme que o processo recebe os valores via `getenv($nome, true)`. Os nomes precisam começar por `J365TP_`. Em `wp-config.php`, antes de carregar o WordPress, inclua apenas os **nomes** das variáveis e os identificadores. Mantenha chaves e segredos fora do repositório, do navegador, do painel do WordPress e da raiz pública. Os GUIDs abaixo são ilustrativos. Use o ID do diretório na chave, o ID de aplicativo do cliente confidencial em `client_id` e IDs de objeto dos leitores **nesse diretório** em `readers`.

```php
define( 'J365TP_REPORT_APPS', [
    '11111111-1111-4111-8111-111111111111' => [
        'client_id'  => '22222222-2222-4222-8222-222222222222',
        'cert_env'   => 'J365TP_CONTOSO_CERT',
        'key_env'    => 'J365TP_CONTOSO_KEY',
        'readers'    => [ '33333333-3333-4333-8333-333333333333' ],
        'reports'    => [ 'copilot' ],
        'exclusive'  => false,
    ],
] );
```

Se usar um segredo de cliente, substitua as duas linhas `cert_env` e `key_env` por `'secret_env' => 'J365TP_CONTOSO_READER',` e configure essa variável no serviço PHP. Escolha um único método. Valores de credenciais, caminhos de arquivos e URLs não são aceitos como nomes de variáveis.

4. Em **Tenant Jornada365 → Configurações**, confira a contagem local. Ela não testa o Graph. Entre com o leitor autorizado e gere o relatório de novo. O cabeçalho indica a aplicação ou o uso misto. Compare a cobertura e os totais com uma referência do mesmo período. Teste uma conta fora da lista, um relatório fora da lista e uma organização diferente. Verifique os logs de entradas da entidade de serviço no Entra sem copiar tokens.
5. Teste a recusa de consentimento em homologação. Falhas de autenticação do aplicativo encerram a tentativa. Uma fonte opcional recusada pode aparecer como limitação da coleta. Uma recusa não provoca nova tentativa com o token da pessoa. A identidade de cada trabalho é fixada na criação. Uma alteração do leitor ou do aplicativo exige gerar o relatório novamente. O token do aplicativo só é reutilizado na mesma requisição PHP.

## Reduzir o acesso delegado

Com `exclusive` em `false`, leitores fora da lista continuam no fluxo delegado existente. Depois de testar todos os leitores, mude para `true` para retirar os relatórios selecionados das demais contas. Faça essa mudança de forma coordenada. Uma entrada inválida é ignorada e o portal volta à configuração delegada normal. Uma entrada válida sem a variável de ambiente impede a leitura pelo aplicativo. Mantenha o controle de acesso pelo perfil do portal em ambos os casos.

O assistente por organização só dispensa um escopo delegado quando todos os consumidores ativos mapeados foram migrados em modo exclusivo. Por exemplo, `Reports.Read.All` é compartilhado por `usage`, `mailboxes`, `storage` e `copilot`. Para migrar os quatro, revise antes as leituras adicionais de caixas de correio na matriz. A autenticação e as fontes mistas conservam os escopos de que precisam. A lista de referência para várias organizações pode continuar mostrando o conjunto completo.

Alterar a constante não revoga concessões existentes. Um administrador deve revisar a alteração e executar **Atualizar o aplicativo** para sincronizar a SPA criada pelo assistente, ou revisar manualmente os escopos e as concessões de uma conexão manual no Entra. Entre novamente e valide cada relatório e ação necessária. Consulte os [modelos de permissão do Graph](https://learn.microsoft.com/en-us/graph/permissions-overview).

## Reverter

Restaure primeiro as permissões delegadas necessárias à SPA e valide o acesso do usuário. Retire a entrada da constante e reinicie os processos PHP conforme a hospedagem. Encerre as sessões do piloto, valide o relatório delegado e revogue a credencial e as concessões do registro de leitura se ele deixar de ser usado. A desativação no WordPress, sozinha, não remove permissões no Entra.
