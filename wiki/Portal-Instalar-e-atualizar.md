# Instalar e atualizar o portal

Esta página é para quem vai hospedar o portal no próprio WordPress. Para usar o portal gratuito, não é preciso instalar nada: abra [tenant.jornada365.cloud](https://tenant.jornada365.cloud/).

## O que é preciso

| Item | Mínimo |
| --- | --- |
| WordPress | 6.4. Testado até o 7.2. |
| PHP | 8.1 |
| Endereço | HTTPS |
| Rede | Saída para `login.microsoftonline.com` e `graph.microsoft.com` |

Hospedagem compartilhada serve. O portal não precisa de linha de comando nem de serviço à parte.

## Instalar

1. Baixe `jornada365-tenant-portal.zip` no [lançamento mais recente](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest).
2. No WordPress, abra **Plugins → Adicionar plugin → Enviar plugin**, envie o arquivo e ative.
3. Crie uma página para o portal e selecione-a em **Tenant Jornada365 → Configurações → Página do portal**. Em qualquer outra página, o shortcode `[j365_tenant_portal]` mostra um botão que abre o portal.
4. Em **Tenant Jornada365 → Assistente**, confira o endereço de retorno do login e clique em **Testar conexão com a Microsoft**.
5. Em **Configurações**, defina nome, logotipo, contato de suporte e os módulos de relatório.

Depois disso, cada empresa conecta o próprio tenant pelo portal. Veja [Conectar o tenant](Conectar-o-tenant).

## Atualizar

**Da 2.1.0 em diante:** a atualização aparece em **Plugins**, como a de qualquer plugin. O WordPress baixa o arquivo do lançamento oficial e o portal confere o SHA-256 antes de instalar.

**Da 2.0.0 ou anterior:** essas versões não têm atualização pelo painel. Envie o ZIP novo em **Plugins → Adicionar plugin → Enviar plugin** e escolha **Substituir a versão atual pela enviada**.

Nos dois casos, configurações, tenants conectados e auditoria são mantidos.

### Atualização automática

Em **Plugins instalados**, o texto **Desativar atualizações automáticas** na linha de Tenant Jornada365 significa que o recurso já está ligado. A descoberta de uma nova versão depende do agendamento do WordPress e do cache do plugin. Confirme a troca pelo número da versão instalada, depois abra **Verificação dos relatórios** em uma sessão autorizada.

### Depois de atualizar para a 3.0.5

O arquivo do WordPress continua sendo `jornada365-tenant-portal.zip`. O pacote `jornada365-standalone.zip` contém um servidor ASP.NET Core e deve ficar fora do diretório público do WordPress.

Se o portal continuar no WordPress, mantenha a opção de integração vazia. O campo **Edição independente (.NET)** aceita uma associação por linha entre o ID do diretório e a origem HTTPS. A configuração inicia vazia. O usuário do tenant cadastrado encontra o link no menu lateral após entrar. A outra aplicação faz sua própria autenticação e validação de acesso.

[Instalação e migração em etapas](Edicao-independente)

### Depois de atualizar para a 3.0.4

1. Confira a versão em **Plugins**. O ZIP já contém o JavaScript gerado a partir de TypeScript e o motor WebAssembly. As dependências de compilação ficam fora da hospedagem.
2. Confira **Dispositivos** com pelo menos duas versões do sistema. Use uma legenda clicável e confira as linhas da tabela. A plataforma e o suporte devem ter os anéis alinhados quando aparecem lado a lado.
3. Em **Grupos**, selecione uma categoria e confira a quantidade na tabela. Valide a visão geral e a exportação para Excel. Ao manter cache externo de arquivos estáticos, inclua o novo arquivo de gráficos na política de atualização de recursos do painel.

### Depois de atualizar para a 3.0.3

1. Confirme a versão em **Plugins**. Se a atualização automática estiver ativa, aguarde o ciclo do WordPress. O ZIP já inclui a busca e o motor de análise. Não instale Node.js, Rust ou um segundo plugin para usar esses recursos.
2. Abra o portal em uma janela privada. Confira a identidade da empresa, o campo de e-mail e a busca por “Intune”. Em caso de estilos antigos, reveja o cache da página e dos arquivos estáticos do domínio.
3. Após entrar, abra a visão geral e use a verificação dos relatórios. A 3.0.3 mantém as permissões da versão anterior. Se a organização não habilitou a leitura de identidades de agentes, essa parte permanece limitada.
4. Para validar uma política adicional de segurança do servidor, confira se o navegador pode carregar o módulo local do painel. A ordenação de tabelas continua em JavaScript se o módulo não estiver disponível. Mantenha as restrições da página pública.

### Depois de atualizar para a 3.0.2

1. Antes da troca, guarde o instalador anterior e uma cópia restaurável do banco e dos arquivos do site. O ZIP contém o motor compilado. O servidor precisa de PHP, sem novos serviços.
2. Confira a versão na lista de plugins e em uma nova aba do portal. A migração agenda a limpeza do cache de página. Confira **Diagnóstico** e teste o retorno do login via HTTPS.
3. Em **Verificação dos relatórios**, confira a cobertura de [Segurança e IA](Seguranca-e-IA). O uso do Copilot depende do módulo de uso. A leitura das identidades de agentes vem desligada.
4. Revise quem já possui a área **Segurança e IA** nos perfis adicionais. Os novos relatórios pertencem a essa área e continuam sujeitos às permissões Microsoft da pessoa.
5. Compare as falhas no mesmo período em [Auditoria](Auditoria-do-portal). Se precisar voltar, restaure o ZIP da versão anterior e confira o cache e o login. Trocar o plugin não revoga permissões concedidas na Microsoft.

### Depois de atualizar para a 3.0.1

- Nenhuma permissão nova é pedida. Quem já usa a 3.0.0 entra e continua.
- Os números de licenças mudam: avaliações e o pacote do Microsoft 365 Developer Program passam a contar como lugares. Veja [Licenças e custo](Licencas-e-custo).
- Os acessos adicionais já liberados continuam valendo, com todas as áreas. Para limitar, edite cada um em **Configurações**. Veja [Acesso adicional](Acesso-adicional).
- Se a lista de funções aceitas ainda for a padrão, ela passa a incluir Privileged Role Administrator e Cloud Application Administrator. Uma lista que você alterou não muda.
- Se você usava o shortcode dentro de uma página do tema, ela passa a mostrar o botão **Abrir o portal**. Para o portal abrir nessa página, escolha-a em **Configurações → Página do portal**.
- O portal ajusta as próprias tabelas no primeiro acesso.
- Limpe o cache da página do portal, se o site usa um.
- Atualize também o [plugin de diagnóstico](Diagnostico-Instalar-e-atualizar), se ele estiver instalado: os dois saem com o mesmo número.

Depois, abra **Verificação dos relatórios** no portal para conferir o seu tenant.

### Depois de atualizar para a 3.0.0, vindo de uma versão anterior

- Os módulos **Microsoft Defender XDR** e **Saúde dos serviços** vêm ligados. Para desligar, abra **Configurações → Módulos de relatório**.
- Os tenants já conectados continuam funcionando. Na próxima entrada, o portal mostra uma janela pedindo as oito permissões novas. Veja [Conectar o tenant](Conectar-o-tenant#quando-uma-versão-nova-pede-mais-permissões).
- Se o site usa cache de página, limpe o cache da página do portal. O plugin pede essa limpeza aos plugins de cache que conhece.
- O servidor precisa entregar o arquivo `assets/wasm/j365-engine.wasm`. Se a tela **Ataque e defesa** avisar que o motor de análise não pôde ser carregado, confira se a hospedagem ou o firewall não bloqueiam arquivos `.wasm`.

## Voltar à versão anterior

Envie o ZIP da versão anterior do mesmo modo e escolha substituir. Os dados permanecem. As telas novas somem, e as permissões já aprovadas no tenant ficam sem uso até a próxima atualização.

**Da 3.0.1 para a 3.0.0:** a 3.0.1 guarda cada acesso adicional pela conta, e a 3.0.0 só conhece o nome de entrada. Quem usou o portal na 3.0.1 por essa lista precisa ser liberado de novo depois da volta. O mesmo vale quando você atualizar outra vez: libere na 3.0.1 quem foi adicionado nesse intervalo. Quem entra por uma função do Entra ID não é afetado.

## Conferir se está tudo certo

Abra **Tenant Jornada365 → Diagnóstico**. A tela confere as tarefas agendadas e as tabelas do portal. A conexão com a Microsoft é testada em **Assistente**. Para acompanhar falhas de relatórios ao longo do tempo, instale o [plugin de diagnóstico](Diagnostico).
