# Instalar e atualizar

**Requisitos:** WordPress 6.9 e PHP 8.1, ou superiores. O portal 2.1.0 é recomendado: versões anteriores não informam a duração dos relatórios nem os erros de tela.

## Instalar

1. Baixe [`jornada365-tenant-diagnostics.zip`](https://github.com/sesantanajr/jornada365-tenant-diagnostics/releases/latest/download/jornada365-tenant-diagnostics.zip).
2. No WordPress, abra **Plugins → Adicionar plugin → Enviar plugin**, escolha o arquivo e ative.
3. Abra **Tenant Jornada365 → Falhas e evidências**.

O registro começa agora. Gere um relatório no portal e ele aparece na lista em seguida.

## Atualizar

A versão nova aparece na tela **Plugins**, como qualquer outra. Antes de instalar, o plugin confere se o arquivo é o mesmo que foi publicado no GitHub.

Não apareceu? O WordPress procura atualizações duas vezes por dia. Em **Painel → Atualizações**, clique em **Verificar novamente**. Ele só consulta o GitHub depois que wordpress.org responde: se a hospedagem bloqueia wordpress.org, atualize enviando o ZIP.

O servidor MCP não se atualiza sozinho. Baixe o arquivo novo e repita a instalação.

## Remover

Desative e exclua o plugin na tela **Plugins**. A exclusão apaga os registros, as configurações, a conta do MCP e a tarefa automática. O portal e a auditoria dele não mudam.

Para apagar só os registros, use **Configurações → Apagar registros**.
