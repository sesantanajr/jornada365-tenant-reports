# Avaliação da versão 3.0.0 e o que mudou na 3.0.1

Este documento registra o que foi avaliado na versão 3.0.0, o que não funcionava, o que podia enganar e o que a 3.0.1 mudou. Foi escrito em dezembro de 2026. A avaliação anterior está em [avaliacao-3.0.md](avaliacao-3.0.md).

## Como foi feita

1. Doze leituras do código da 3.0.0, cada uma em uma área: licenças, dispositivos, identidade, diretório, uso, segurança, núcleo, administração, entrada e sessão, atualização, uso do Microsoft Graph e interface.
2. Um registro único dos achados, sem repetição, com gravidade e tipo.
3. As correções, cada uma com um teste automático quando dava para testar. Os testes novos foram executados também contra o código antigo, para confirmar que falhavam nele.
4. Três revisões independentes do resultado: do núcleo das telas, do acesso e da sessão, e da interface. O que elas encontraram também foi corrigido.

As doze leituras encontraram 191 defeitos distintos:

| Tipo | Achados | Onde mais apareceu |
| --- | --- | --- |
| Dado enganoso | 66 | Segurança, licenças, dispositivos |
| Não funcionava | 42 | Entrada e sessão, administração |
| Interface | 27 | Núcleo das telas, uso |
| Segurança e acesso | 21 | Entrada e sessão |
| Código repetido ou morto | 12 | Várias áreas |
| Acessibilidade | 9 | Núcleo das telas |
| Desempenho | 9 | Consultas e entrada |
| Faltava | 5 | Administração, licenças, diretório |

"Dado enganoso" é um número ou estado que a tela mostrava e que podia levar a uma conclusão errada. "Não funcionava" é um recurso que existia e não fazia o que prometia.

## O que existia e não funcionava

Os casos que mais afetavam quem usa o portal:

| Área | O que acontecia na 3.0.0 | Como ficou |
| --- | --- | --- |
| Licenciamento | Avaliações e o pacote do Microsoft 365 Developer Program ficavam fora dos totais. Uma empresa só com esses produtos via tudo zerado. | Contam como lugares, com a parte paga ao lado. Quem só tem produtos gratuitos lê na tela por que os totais são zero. |
| MFA | O relatório falhava em um tenant sem Microsoft Entra ID P1 e não dizia o motivo certo. | A tela diz qual licença ou qual função falta. |
| Identity Score | O histórico de até 24 meses era guardado, mas a tela só mostrava 4. | Período de 4, 12 ou 24 meses. |
| Secure Score | A evolução parava em 8 dias. | Até 90 dias, o que a Microsoft guarda. |
| Caixas de correio | Com mais de 200 caixas, "Resolver agora" terminava em erro e nada era feito. | A ação é feita em partes de 200. |
| Dispositivos | Android Enterprise não aceitava Sincronizar nem Reiniciar. Homologar um aplicativo às vezes não mudava o estado dele. | As ações seguem o que o Intune aceita em cada plataforma. A regra reconhece os nomes do inventário. |
| Ataque e defesa | Um controle não avaliado não dizia por quê. | O detalhe mostra a fonte e o motivo: licença, função, permissão ou serviço. |
| Saúde dos serviços | Uma falha na lista de avisos escondia também os serviços já lidos. | Cada fonte é independente. |
| Excel | As telas de segurança saíam quase vazias. | O arquivo traz os quadros, os gráficos e os avisos da tela. |
| Entrada | Uma segunda aba derrubava a primeira. | O portal funciona em várias abas. |
| Atalhos | Vários números abriam a tela inteira em vez das linhas que contavam. | Cada número abre exatamente as linhas dele. |

## O que podia enganar

- **Zero no lugar de "não sei".** Quando a Microsoft recusava uma leitura, alguns indicadores mostravam zero, às vezes em verde. Agora mostram um traço e o motivo.
- **Licença culpada por falta de função.** Quase toda recusa era explicada como falta de licença. A tela distingue licença, função, permissão e indisponibilidade.
- **Contagens repetidas.** Uma pessoa com a mesma função por dois caminhos contava duas vezes, e membros e convidados dividiam o mesmo percentual de MFA.
- **Quantidades enormes.** Um produto com dez mil unidades ou mais e quase nenhuma em uso entrava como lugares comprados. Agora ele fica à parte até um administrador dizer o que ele é.
- **Assinatura encerrada.** Aparecia como excesso de licenças atribuídas.
- **Estados novos da Microsoft.** Incidentes que aguardam ação e serviços já recuperados eram lidos do jeito errado.
- **Exclusões das políticas.** Uma política de MFA com muitas pessoas excluídas era aprovada como se valesse para todos.

## O que foi criado

- **Custo das licenças**, a partir dos preços que a empresa registra. O Microsoft Graph não tem tabela de preços.
- **Perfis de acesso** para usuários adicionais: áreas, ações, auditoria e validade.
- **Verificação dos relatórios**, que confere no próprio tenant o que a Microsoft entrega.
- **Ações recomendadas em Dispositivos**: o que o suporte dos sistemas e a conformidade pedem, com o caminho para cada lista.
- **Sobreposição de licenças pelos serviços** que a Microsoft lista para cada produto do tenant, no lugar de uma lista curta de nomes.
- **Telas em arquivos por área**, carregados depois da entrada, com peças comuns para cabeçalho, indicadores, gráficos e tabelas.
- **Um desenho só** para todas as telas, com cores de gráfico conferidas para daltonismo, contraste mínimo de 4,5:1 nos textos, uso por teclado, celular e impressão.

## O que foi decidido, e por quê

| Decisão | Motivo |
| --- | --- |
| Nenhuma permissão nova | O que faltava dava para resolver com as que já existem. Pedir outra permissão exigiria nova aprovação em cada tenant. |
| Avaliações contam como lugares | Elas não geram cobrança, mas acabam e têm data de fim. A parte paga continua visível ao lado. |
| Preço digitado pela empresa | Não existe fonte oficial por tenant. Um preço de tabela estaria errado para quase todos. |
| Um produto fora do catálogo conta, com aviso | Sumir dos totais era pior que aparecer como "A classificar". |
| A verificação usa a conta de quem está no portal | O portal não guarda credencial. O resultado vale para aquela conta, e a tela diz isso. |
| Sem etapa de compilação para as telas | Quem hospeda continua podendo ler e alterar o que o navegador executa. |
| Nenhum serviço fora do WordPress | Exigiria guardar uma credencial permanente de cada empresa. O motivo é o mesmo da [avaliação anterior](avaliacao-3.0.md#outra-solução-além-do-plugin). |

## Segurança e acesso

A entrada, a sessão, as configurações do tenant, as rotas públicas e a atualização do plugin foram revistas e reforçadas. Recomenda-se atualizar todas as instalações. Os detalhes não são publicados aqui. Para relatar um problema de segurança, siga o [SECURITY.md](../SECURITY.md).

## O que ainda não foi verificado

- **Android Enterprise, incidentes que aguardam ação e estados dos serviços** seguem a documentação da Microsoft. Não foram conferidos em um tenant com esses casos.
- **Reiniciar em Android Enterprise** depende do tipo de registro que o Intune informa.
- **O limite de dez mil unidades** para reconhecer uma oferta de autoatendimento vem do que se observa. A Microsoft não publica esse número. Um administrador pode corrigir a classificação.
- **Elegibilidade por grupos (PIM para Grupos)** não é lida, porque exigiria outra permissão. A tela avisa.
- **Uma caixa compartilhada** não pode ser reconhecida pelo Microsoft Graph com as permissões do portal. A tela só aponta a possibilidade.

## Como foi verificado

- Testes automáticos do servidor (PHP 8.1 e 8.5), das telas, do motor de análise, do diagnóstico em um WordPress real e do servidor MCP, executados a cada envio ao repositório.
- Todas as telas foram abertas com três organizações fictícias (completa, básica e vazia), nos três idiomas, nos temas claro e escuro, em computador e em celular, e na impressão.
- O diagnóstico é comparado com o portal do mesmo repositório por um teste próprio.
