# Política de segurança

## Relatar uma vulnerabilidade

Use **Security → Report a vulnerability** neste repositório. Se a opção não aparecer, abra uma issue pedindo um contato privado, sem detalhes técnicos.

Informe a versão do plugin, do servidor MCP, do WordPress e do PHP, o efeito observado e um exemplo com dados fictícios. Retire senhas, tokens, cookies e nomes.

## Versões com suporte

A versão mais recente recebe correções. O WordPress avisa quando há uma nova na tela de plugins.

## O que conta como vulnerabilidade

- Um dado pessoal, um ID de tenant, uma senha ou um token chega aos registros, ao arquivo de evidências ou às respostas do MCP.
- A conta do MCP lê ou altera algo além das seis consultas do plugin.
- Alguém sem acesso lê o diagnóstico.
- Um texto vindo do site faz o servidor MCP enviar a senha a outro endereço ou gravar fora da pasta de evidências.
- O pacote publicado difere do código deste repositório.

## Se a senha do MCP vazar

1. No WordPress, abra **Tenant Jornada365 → Falhas e evidências → MCP e evidências**.
2. Clique em **Remover acesso**. A conta e a senha deixam de existir na hora.
3. Crie um novo acesso, se precisar.

Quem teve a senha conseguiu ler só o que está em [Dados coletados](docs/dados-coletados.md).

## English

Report vulnerabilities through **Security → Report a vulnerability**. If it is not available, open an issue asking for a private contact and leave the technical details out. Use fictional data in examples.
