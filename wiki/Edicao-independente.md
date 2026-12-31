# Edição independente • 3.0.6

O arquivo [jornada365-standalone.zip](https://github.com/sesantanajr/jornada365-tenant-reports/releases/download/v3.0.6/jornada365-standalone.zip) contém o serviço ASP.NET Core 10 e a interface compilada. A edição de leitura atende uma organização por instância. Há 23 relatórios incluindo Intune, Entra, Defender, Copilot e agentes.

![Visão geral da edição independente com dados fictícios](https://raw.githubusercontent.com/sesantanajr/jornada365-tenant-reports/main/docs/assets/standalone-305.webp)

## Experimentar

Extraia o ZIP em diretório privado de uma máquina com ASP.NET Core Runtime 10. Na pasta de Jornada365.dll, execute `dotnet Jornada365.dll --demo` e abra http://127.0.0.1:7355/. A demonstração usa dados fictícios e não se conecta ao Graph.

## Usar o Microsoft 365

O modo real exige uma origem HTTPS própria, um registro Web de diretório único, leitores autorizados por ID de objeto e consentimento delegado. Escolha o catálogo habilitado. A edição WordPress continua disponível para as funcionalidades que permanecem no plugin.

[Guia de configuração, escopos, cobertura e retorno](https://github.com/sesantanajr/jornada365-tenant-reports/blob/main/docs/independente.md) · [Atualizar o plugin](Portal-Instalar-e-atualizar)
