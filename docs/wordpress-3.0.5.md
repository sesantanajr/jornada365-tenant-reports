# Implantação no WordPress · Tenant Jornada365 3.0.5

**Use o [ZIP do plugin WordPress](https://github.com/sesantanajr/jornada365-tenant-reports/releases/download/v3.0.5/jornada365-tenant-portal.zip).** O portal requer WordPress 6.4 ou posterior, PHP 8.1 ou posterior, HTTPS e saída para os serviços Microsoft. Mantenha a opção **Edição independente (.NET)** vazia para continuar no mesmo domínio, com o mesmo fluxo de autenticação.

[![Visão geral do WordPress com dados fictícios](assets/wordpress-305.webp)](assets/wordpress-305.webp)

## O que é executado em cada lugar

| Camada | Local | Responsabilidades |
| --- | --- | --- |
| [Plugin PHP](../wordpress/jornada365-tenant-portal/includes) | Hospedagem WordPress | Instalação, configurações, autenticação, autorização por organização, consultas ao Graph e auditoria |
| [TypeScript](../frontend) | Navegador, como JavaScript compilado | Busca e gráficos. A interface também inclui módulos JavaScript de relatório e exportação |
| [Rust](../engine) | Navegador, como WebAssembly | Avaliação de postura, classificação de colunas compatíveis e contagem de filtros em grandes inventários |
| [ASP.NET Core e React](independente.md) | Instalação opcional em um servidor próprio | 23 relatórios de leitura, com acesso e autenticação separados. O plugin não inicializa esse servidor |

Um [plugin WordPress](https://developer.wordpress.org/plugins/intro/what-is-a-plugin/) é carregado pelo PHP. O pacote já leva o JavaScript e o WebAssembly prontos. Na hospedagem, não se instala compilador Rust, Node.js ou SDK .NET. As permissões e o isolamento entre organizações continuam sob responsabilidade do servidor.

A [edição ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/linux-nginx?view=aspnetcore-10.0) usa um processo permanente e um proxy HTTPS. O [Application Manager do cPanel](https://docs.cpanel.net/cpanel/software/application-manager/) não confirma por si só que o provedor permite esse processo. Use a edição independente apenas quando houver infraestrutura própria e motivo para manter um serviço adicional. A opção integrada ao WordPress é um link por organização. Ela não compartilha sessões nem instala a interface React dentro do plugin.

## Atualizar e conferir

1. Para novas instalações, siga a [instalação pelo painel](https://github.com/sesantanajr/jornada365-tenant-reports/wiki/Portal-Instalar-e-atualizar). Para uma instalação existente, confira a linha **Tenant Jornada365** em **Plugins instalados**. Se a ação oferecida é **Desativar atualizações automáticas**, a atualização automática já está ativa.
2. O [atualizador do plugin](../wordpress/jornada365-tenant-portal/includes/class-updater.php) procura o ZIP específico do portal no lançamento estável. Confere endereço, tamanho quando informado, SHA-256, diretório do pacote e versão do cabeçalho. O cache da consulta pode durar seis horas. O [WordPress verifica atualizações automáticas](https://wordpress.org/documentation/article/plugins-themes-auto-updates/) duas vezes ao dia por padrão. A execução depende do agendamento local.
3. Confirme a versão 3.0.5 em **Plugins instalados** e no rodapé da barra lateral do portal. Verifique a entrada e a saída com uma conta autorizada. Confirme se o leitor mantém o acesso à organização e aos relatórios esperados.
4. Abra **Verificação dos relatórios** e revise os motivos de eventuais limitações. Uma permissão ausente, uma licença indisponível ou uma coleta incompleta não equivalem a zero ocorrências. Compare os cartões, as linhas filtradas e o Excel executivo com a mesma data de coleta.
5. Se o painel não abrir ou a atualização não aparecer, confira a saúde do site, o WP-Cron, as conexões de saída com o GitHub e o registro de erros da hospedagem. Para erros HTTP, correlacione hora, rota e status entre o proxy e o servidor de origem. O status isolado não identifica a causa. Evite registrar cookies, tokens e parâmetros de retorno da Microsoft.

## Conferência técnica do pacote

Em uma cópia do código correspondente à versão do instalador, execute com Python 3.10 ou superior. A segunda linha é opcional e compara também os arquivos de uma cópia local da pasta instalada.

```sh
python -B scripts/verify-wordpress.py jornada365-tenant-portal.zip
python -B scripts/verify-wordpress.py jornada365-tenant-portal.zip --installed /copia/wp-content/plugins/jornada365-tenant-portal
```

A ferramenta lê os arquivos sem extraí-los, não faz requisições e não modifica o WordPress. Ela recusa o pacote independente, detecta arquivos ausentes, duplicados ou adicionais e compara o conteúdo de cada arquivo com o código local. O ZIP oficial da 3.0.5 tem 161 arquivos. Confira o SHA-256 do download com o valor publicado no [lançamento](https://github.com/sesantanajr/jornada365-tenant-reports/releases/tag/v3.0.5). Um ZIP recompilado pode ter outra taxa de compressão.

## Resultados em ambiente de demonstração

A [verificação local](assets/wordpress-verificacao-305.webp) percorreu 29 relatórios com respostas fictícias. Dos 29, 26 ficaram completos e três mostraram os limites esperados do cenário. O teste de acessos privilegiados inclui registros de MFA indisponíveis. O de atribuições conserva os IDs quando faltam nomes de grupos. A avaliação de postura informa o limite da leitura de elegibilidade no PIM para Grupos. Os resultados não descrevem uma organização real.

No ensaio a 1.536 px de largura, os centros dos gráficos de dispositivos ficaram na mesma altura com legendas desiguais. O Excel executivo gerado no navegador reuniu 63 abas e 42 gráficos. O volume e a disponibilidade dos dados mudam conforme o perfil do leitor. [Medições do motor Rust](desempenho.md)

[![Gráficos alinhados em Dispositivos no WordPress](assets/wordpress-dispositivos-305.webp)](assets/wordpress-dispositivos-305.webp)
