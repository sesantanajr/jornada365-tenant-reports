# Tenant Jornada365

Um portal de relatórios do Microsoft 365, do Microsoft Entra ID, do Intune e do Microsoft Defender XDR. Cada empresa conecta o próprio tenant e vê os próprios dados. É gratuito em [tenant.jornada365.cloud](https://tenant.jornada365.cloud/) e o código é aberto: quem preferir hospeda o portal no próprio WordPress.

![Visão geral do portal, com os pontos de atenção e a entrada para as telas de segurança.](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/wordpress-305.webp)

*Todas as imagens desta wiki usam uma empresa fictícia.*

[Ver a página de entrada](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/public-entry-pt-br.webp) · [Guia de Segurança e IA](Seguranca-e-IA) · [Auditoria do WordPress](Auditoria-do-portal)

## O que há no projeto

| Peça | O que faz | Onde fica no repositório |
| --- | --- | --- |
| **Portal** | Plugin de WordPress com os relatórios. É o que as pessoas usam. | `wordpress/jornada365-tenant-portal/` |
| **Motor de análise** | Avalia a segurança do tenant dentro do navegador. Escrito em Rust e compilado para WebAssembly. Já vem dentro do portal. | `engine/` |
| **Diagnóstico** | Plugin de WordPress para quem hospeda o portal: mostra quais relatórios falharam e por quê. Opcional. | `diagnostics/wordpress/` |
| **Servidor MCP** | Deixa o Claude ou outro assistente ler o diagnóstico e juntar evidências. Só leitura. Opcional. | `diagnostics/mcp/` |

O portal, o diagnóstico e o MCP usam a versão do lançamento. O motor Rust tem versão própria e acompanha o instalador no mesmo [lançamento](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest).

## Por onde começar

| Você quer | Abra |
| --- | --- |
| Usar o portal gratuito | [tenant.jornada365.cloud](https://tenant.jornada365.cloud/) e depois [Conectar o tenant](Conectar-o-tenant) |
| Hospedar o portal na sua empresa | [Instalar e atualizar o portal](Portal-Instalar-e-atualizar) |
| Saber o que o portal lê no seu tenant | [Permissões](Permissoes) |
| Dar acesso a quem não tem função de administrador | [Acesso adicional](Acesso-adicional) |
| Saber quanto as licenças custam e o que dá para recuperar | [Licenças e custo](Licencas-e-custo) |
| Conferir se todos os relatórios funcionam no seu tenant | [Verificação dos relatórios](Verificacao-dos-relatorios) |
| Ver por onde um invasor entraria | [Ataque e defesa](Ataque-e-defesa) |
| Acompanhar a fila do Defender XDR | [Incidentes e alertas](Incidentes-e-alertas) |
| Achar o que vence ou falha em silêncio | [Saúde dos serviços](Saude-dos-servicos) |
| Entender onde ficam os dados | [Como funciona](Como-funciona) |
| Descobrir por que um relatório falhou | [Diagnóstico](Diagnostico) |

## Novidades da versão 3.0.6

O [ZIP do WordPress](https://github.com/sesantanajr/jornada365-tenant-reports/releases/download/v3.0.6/jornada365-tenant-portal.zip) traz a visão geral, as tabelas e a exportação para Excel compiladas a partir de TypeScript. Quem já usa o portal pode [atualizar pelo painel](Portal-Instalar-e-atualizar) e manter a entrada com a conta Microsoft.

Agora cada organização pode escolher quem consulta determinados relatórios com uma identidade de leitura separada. Essa opção vem desligada. A conta da pessoa continua necessária para entrar e executar ações administrativas. A [matriz de leituras](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/graph-leituras.md) explica as permissões de cada relatório e quais consultas precisam da conta conectada.

Para quem hospeda o portal, o [guia do aplicativo de leitura](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/graph-aplicativo.md) mostra como configurar um tenant por vez. Revise os leitores com o administrador da organização antes de ativar a opção.

## Novidades da versão 3.0.5

Para hospedagem WordPress, use somente o [ZIP do plugin](https://github.com/sesantanajr/jornada365-tenant-reports/releases/download/v3.0.5/jornada365-tenant-portal.zip). A busca, os gráficos e o motor Rust/WebAssembly estão incluídos. Não é necessário adicionar um servidor .NET. [Ver como conferir o pacote, a atualização e os relatórios](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/wordpress-3.0.5.md)

A [edição independente](Edicao-independente) executa 23 relatórios de leitura com um servidor .NET 10, uma interface em React e TypeScript e o motor Rust no navegador. Acesse os dados de uma organização configurada ou experimente o modo local com dados fictícios.

O plugin WordPress recebe a atualização normalmente e continua funcionando com os fluxos existentes. O administrador pode ativar um link por organização somente depois de testar a outra instalação.

## Novidades da versão 3.0.4

[Dispositivos](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/devices-charts-pt-br.webp) agora alinha os anéis de plataforma e suporte. Uma legenda com mais linhas preserva o centro do gráfico. Quando a categoria permite filtrar os registros, use a legenda com o teclado ou selecione a faixa com o ponteiro.

Em [Grupos](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/report-groups-pt-br.webp), compare tipo, origem e associação. Cada coluna descreve o mesmo conjunto por um critério diferente. Na visão geral, a barra de um produto único com capacidade conhecida mostra a relação entre atribuições e licenças habilitadas.

A edição inclui componentes de gráficos em TypeScript e filtros combinados no motor Rust 1.3.0. [Arquitetura e medições](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/avaliacao-3.0.4.md)

## Novidades da versão 3.0.3

- [A página de entrada](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/public-entry-pt-br.webp) ganhou nova identidade, busca por siglas e uma opção para esquecer o e-mail salvo neste navegador.
- A visão geral organiza as prioridades e leva diretamente ao relatório correspondente. [Segurança e IA](Seguranca-e-IA) separa permissões para aplicativos, uso do Copilot e falhas no Entra.
- A ordenação de datas em tabelas grandes pode usar Rust no navegador. A busca foi escrita em TypeScript. Os dois recursos já vêm no ZIP do WordPress.

[Decisões técnicas e testes da 3.0.3](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/avaliacao-3.0.3.md) · [Como atualizar](Portal-Instalar-e-atualizar)

## Novidades da versão 3.0.2

- [Segurança e IA](Seguranca-e-IA) reúne a revisão dos acessos de IA, uso do Copilot e alterações no Microsoft Entra. O inventário de identidades dos agentes é opcional.
- Antes de entrar, pesquise relatórios e explore a prévia com dados de exemplo. Depois de entrar, o portal respeita as áreas do seu perfil.
- A ordenação numérica de listas grandes usa o motor Rust no navegador quando disponível.
- Veja [como atualizar e validar](Portal-Instalar-e-atualizar).

## Novidades da versão 3.0.1

Todos os relatórios da 3.0.0 foram revistos. Esta versão corrige o que não funcionava ou podia enganar e não pede permissão nova.

- **Licenciamento** conta todos os lugares, inclusive os de avaliação e do Microsoft 365 Developer Program, e mostra o custo a partir dos preços que a empresa registra. Veja [Licenças e custo](Licencas-e-custo).
- **Acesso adicional** com perfil: áreas, ações, auditoria e validade para cada pessoa. Veja [Acesso adicional](Acesso-adicional).
- **Verificação dos relatórios**: uma tela que confere, um a um, o que a Microsoft entrega. Veja [Verificação dos relatórios](Verificacao-dos-relatorios).
- O que não foi lido aparece como um traço, com o motivo, e nunca como zero ou como seguro.
- Todas as telas seguem um só desenho, com gráficos conferidos para daltonismo, mais contraste, e impressão com todas as colunas.
- As telas viraram arquivos por área, carregados só depois da entrada. Veja [Organização do código](Organizacao-do-codigo).

A [avaliação da versão 3.0.1](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/avaliacao-3.0.1.md) conta o que foi encontrado, o que mudou e o que ainda não foi verificado. A lista completa de mudanças está no [lançamento](https://github.com/sesantanajr/jornada365-tenant-reports/releases/latest).

## Versão 3.0.0

- Tela **Ataque e defesa**: 43 controles, 8 caminhos de ataque, cobertura do MITRE ATT&CK e telemetria de entradas.
- Tela **Incidentes e alertas**, com os dados do Microsoft Defender XDR.
- Tela **Saúde dos serviços**, com serviços degradados, certificados da Apple, Windows LAPS, sincronização e compartilhamento.
- Oito permissões novas, todas de leitura, pedidas em uma janela dentro do portal. Veja [Conectar o tenant](Conectar-o-tenant#quando-uma-versão-nova-pede-mais-permissões).
- Diagnóstico e servidor MCP no mesmo repositório e no mesmo lançamento.
