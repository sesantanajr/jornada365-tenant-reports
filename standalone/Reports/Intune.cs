namespace Jornada365;

public static partial class Catalog
{
    private static async Task<ReportData> Devices(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/deviceManagement/managedDevices?$select=deviceName,operatingSystem,osVersion,complianceState,managedDeviceOwnerType,isEncrypted,lastSyncDateTime,manufacturer,model";
        Table t = new(new("name", "Dispositivo"), new("os", "Sistema"), new("version", "Versão"),
            new("compliance", "Conformidade"), new("ownership", "Propriedade"), new("encrypted", "Criptografado", "boolean"),
            new("sync", "Último contato", "date"), new("make", "Fabricante"), new("model", "Modelo"))
            { EnumColumns = ["compliance", "ownership"] };
        foreach (var r in await graph.ListAsync(path, ct))
            t.Add(Text(r, "deviceName"), Text(r, "operatingSystem"), Text(r, "osVersion"), Text(r, "complianceState"),
                Text(r, "managedDeviceOwnerType"), Flag(r, "isEncrypted"), Date(r, "lastSyncDateTime"), Text(r, "manufacturer"), Text(r, "model"));

        t.Note("A conformidade reflete a última avaliação do Intune. Estados desconhecidos ou em período de carência ficam fora dos dois indicadores de conformidade.");
        return t.Finish(new("Gerenciados", t.Rows.Count), new("Conformes", t.Is("compliance", "compliant")),
            Attention("Não conformes", t.Is("compliance", "noncompliant")), Attention("Criptografia desativada", t.Is("encrypted", false)));
    }

    private static async Task<ReportData> Compliance(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/deviceManagement/deviceCompliancePolicies?$select=displayName,createdDateTime,lastModifiedDateTime,version";
        Table t = new(new("name", "Política"), new("platform", "Tipo da política"), new("version", "Versão", "number"),
            new("created", "Criação", "date"), new("modified", "Última edição", "date"));
        foreach (var r in await graph.ListAsync(path, ct))
            t.Add(Text(r, "displayName"), Text(r, "@odata.type")?.Replace("#microsoft.graph.", "", StringComparison.Ordinal),
                Number(r, "version"), Date(r, "createdDateTime"), Date(r, "lastModifiedDateTime"));

        t.Note("Inventário das políticas clássicas do Intune. A existência de uma política não confirma sua atribuição nem a conformidade dos dispositivos.");
        return t.Finish(new("Políticas", t.Rows.Count),
            new("Tipos identificados", t.Rows.Select(r => r["platform"]).OfType<string>().Distinct().Count()),
            new("Sem tipo informado", t.Rows.Count(r => r["platform"] is null)));
    }

    private static async Task<ReportData> DetectedApps(IGraph graph, CancellationToken ct)
    {
        Table t = new(new("name", "Aplicativo"), new("version", "Versão"), new("devices", "Dispositivos", "number"),
            new("size", "Tamanho em bytes", "number"));
        foreach (var r in await graph.ListAsync("/v1.0/deviceManagement/detectedApps?$select=displayName,version,deviceCount,sizeInByte", ct))
            t.Add(Text(r, "displayName"), Text(r, "version"), Number(r, "deviceCount"), Number(r, "sizeInByte"));

        t.Note("O Intune pode listar várias versões do mesmo produto. Somar os dispositivos das linhas contaria uma mesma máquina várias vezes.");
        return t.Finish(new("Registros", t.Rows.Count), new("Nomes distintos", t.Rows.Select(r => r["name"]).OfType<string>().Distinct(StringComparer.OrdinalIgnoreCase).Count()),
            new("Sem versão informada", t.Rows.Count(r => r["version"] is null)));
    }

    private static async Task<ReportData> ManagedApps(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/deviceAppManagement/mobileApps?$select=displayName,publisher,publishingState,createdDateTime,lastModifiedDateTime";
        Table t = new(new("name", "Aplicativo"), new("publisher", "Fornecedor"), new("state", "Publicação"),
            new("created", "Criação", "date"), new("modified", "Última edição", "date")) { EnumColumns = ["state"] };
        foreach (var r in await graph.ListAsync(path, ct))
            t.Add(Text(r, "displayName"), Text(r, "publisher"), Text(r, "publishingState"), Date(r, "createdDateTime"), Date(r, "lastModifiedDateTime"));
        t.Note("A publicação no catálogo não confirma a instalação em dispositivos.");
        return t.Finish(new("Aplicativos", t.Rows.Count), new("Publicados", t.Is("state", "published")),
            new("Em processamento", t.Is("state", "processing")), new("Não publicados", t.Is("state", "notPublished")));
    }
}
