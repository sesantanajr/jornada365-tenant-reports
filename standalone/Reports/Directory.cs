using System.Text.Json;

namespace Jornada365;

public static partial class Catalog
{
    private static async Task<ReportData> Overview(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/organization?$select=displayName,createdDateTime,countryLetterCode,verifiedDomains,assignedPlans";
        var orgs = await graph.ListAsync(path, ct);
        Table table = new(new("name", "Organização"), new("country", "País"), new("created", "Criação", "date"),
            new("domain", "Domínio verificado"), new("default", "Padrão", "boolean"), new("initial", "Inicial", "boolean"));
        if (orgs.Count != 1) throw new InvalidDataException("O Graph não retornou uma organização única.");
        var org = orgs[0];
        var domains = Items(org, "verifiedDomains");
        var plans = Items(org, "assignedPlans");
        foreach (var domain in domains is { Length: > 0 } ? domains : [default(JsonElement)])
            table.Add(Text(org, "displayName"), Text(org, "countryLetterCode"), Date(org, "createdDateTime"),
                Text(domain, "name"), Flag(domain, "isDefault"), Flag(domain, "isInitial"));

        bool known = plans is not null && plans.All(p => Text(p, "capabilityStatus") != null);
        if (!known || domains is null) table.Note("O Graph não retornou todos os campos de domínios e planos de serviço.");
        table.Note("Um produto pode incluir vários planos de serviço. Consulte Licenciamento para ver os lugares disponíveis.");
        return table.Finish(new("Domínios verificados", domains?.Length), new("Planos de serviço", plans?.Length),
            new("Planos habilitados", known ? plans!.Count(p => Text(p, "capabilityStatus") == "Enabled") : null),
            Attention("Em aviso", known ? plans!.Count(p => Text(p, "capabilityStatus") == "Warning") : null));
    }

    private static async Task<ReportData> Identity(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/users?$select=displayName,userPrincipalName,accountEnabled,userType,department,createdDateTime,assignedLicenses,onPremisesSyncEnabled&$top=999";
        Table t = new(new("name", "Nome"), new("upn", "UPN"), new("enabled", "Ativa", "boolean"), new("type", "Tipo"),
            new("department", "Departamento"), new("licenses", "Licenças", "number"), new("sync", "Sincronização AD", "boolean"), new("created", "Criação", "date"))
            { EnumColumns = ["type"] };
        foreach (var r in await graph.ListAsync(path, ct))
            t.Add(Text(r, "displayName"), Text(r, "userPrincipalName"), Flag(r, "accountEnabled"), Text(r, "userType"),
                Text(r, "department"), Items(r, "assignedLicenses")?.Length, Flag(r, "onPremisesSyncEnabled"), Date(r, "createdDateTime"));

        t.Note("A contagem de licenças por conta inclui atribuições diretas e herdadas de grupos.");
        return t.Finish(new("Contas", t.Rows.Count), new("Ativas", t.Is("enabled", true)), new("Desativadas", t.Is("enabled", false)),
            new("Com licença", t.Count("licenses", n => (int)n > 0)));
    }

    private static async Task<ReportData> Guests(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/users?$filter=userType%20eq%20%27Guest%27&$select=displayName,userPrincipalName,accountEnabled,externalUserState,externalUserStateChangeDateTime,createdDateTime&$top=999";
        Table t = new(new("name", "Convidado"), new("upn", "UPN"), new("state", "Convite"), new("enabled", "Conta ativa", "boolean"),
            new("changed", "Mudança de estado", "date"), new("created", "Criação", "date"));
        foreach (var r in await graph.ListAsync(path, ct))
        {
            var state = Text(r, "externalUserState") switch
            {
                "PendingAcceptance" => "Pendente", "Accepted" => "Aceito", var value => value
            };
            t.Add(Text(r, "displayName"), Text(r, "userPrincipalName"), state, Flag(r, "accountEnabled"),
                Date(r, "externalUserStateChangeDateTime"), Date(r, "createdDateTime"));
        }
        t.Note("O aceite do convite não indica a data do último acesso. Algumas contas externas não usam convites.");
        return t.Finish(new("Convidados", t.Rows.Count), new("Aceitos", t.Is("state", "Aceito")),
            new("Pendentes", t.Is("state", "Pendente")), new("Desativados", t.Is("enabled", false)));
    }

    private static async Task<ReportData> Groups(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/groups?$select=displayName,groupTypes,securityEnabled,mailEnabled,onPremisesSyncEnabled,isAssignableToRole,resourceProvisioningOptions,visibility,createdDateTime&$top=999";
        Table t = new(new("name", "Grupo"), new("type", "Tipo"), new("membership", "Associação"),
            new("origin", "Origem"), new("teams", "Teams", "boolean"), new("role", "Atribuível a função", "boolean"),
            new("visibility", "Visibilidade"), new("created", "Criação", "date")) { EnumColumns = ["visibility"] };
        foreach (var r in await graph.ListAsync(path, ct))
        {
            var types = Strings(r, "groupTypes");
            string? type = types is null ? null : types.Contains("Unified") ? "Microsoft 365"
                : (Flag(r, "securityEnabled"), Flag(r, "mailEnabled")) switch
                {
                    (true, true) => "Segurança com e-mail", (true, false) => "Segurança",
                    (false, true) => "Distribuição", (false, false) => "Outro", _ => null
                };
            // The Graph contract distinguishes null (never synced) from false (formerly synced).
            string? origin = Field(r, "onPremisesSyncEnabled").ValueKind switch
            {
                JsonValueKind.True => "Sincronizado", JsonValueKind.False => "Sincronização encerrada",
                JsonValueKind.Null => "Nuvem", _ => null
            };
            t.Add(Text(r, "displayName"), type, types is null ? null : types.Contains("DynamicMembership") ? "Dinâmica" : "Atribuída",
                origin, Strings(r, "resourceProvisioningOptions")?.Contains("Team"), Flag(r, "isAssignableToRole"),
                Text(r, "visibility"), Date(r, "createdDateTime"));
        }
        t.Note("Um grupo pode ter um Team e continuar classificado como Microsoft 365. A possibilidade de receber uma função não comprova privilégio ativo.");
        return t.Finish(new("Grupos", t.Rows.Count), new("Microsoft 365", t.Is("type", "Microsoft 365")),
            new("Dinâmicos", t.Is("membership", "Dinâmica")), new("Atribuíveis a função", t.Is("role", true)));
    }

    private static async Task<ReportData> Domains(IGraph graph, CancellationToken ct)
    {
        Table t = new(new("domain", "Domínio"), new("verified", "Verificado", "boolean"), new("primary", "Padrão", "boolean"),
            new("auth", "Autenticação"), new("services", "Serviços")) { EnumColumns = ["auth"] };
        foreach (var r in await graph.ListAsync("/v1.0/domains?$select=id,isVerified,isDefault,authenticationType,supportedServices", ct))
            t.Add(Text(r, "id"), Flag(r, "isVerified"), Flag(r, "isDefault"), Text(r, "authenticationType"), Join(Strings(r, "supportedServices")));
        return t.Finish(new("Domínios", t.Rows.Count), new("Verificados", t.Is("verified", true)),
            Attention("Não verificados", t.Is("verified", false)), new("Federados", t.Is("auth", "Federated")));
    }

    private static async Task<ReportData> Licensing(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/subscribedSkus?$select=skuPartNumber,capabilityStatus,consumedUnits,prepaidUnits,appliesTo";
        Table t = new(new("sku", "Produto (SKU)"), new("applies", "Aplicável a"), new("status", "Estado"),
            new("capacity", "Habilitados", "number"), new("used", "Consumidos", "number"), new("available", "Livres", "number"),
            new("excess", "Acima da capacidade", "number"), new("usage", "Uso", "percent"), new("warning", "Em aviso", "number"),
            new("suspended", "Suspensos", "number")) { EnumColumns = ["applies", "status"] };
        foreach (var r in await graph.ListAsync(path, ct))
        {
            var units = Field(r, "prepaidUnits");
            var enabled = Number(units, "enabled");
            var used = Number(r, "consumedUnits");
            var applies = Text(r, "appliesTo");
            double? balance = applies == "User" ? enabled - used : null;
            t.Add(Text(r, "skuPartNumber"), applies, Text(r, "capabilityStatus"), enabled, used,
                balance is { } b ? Math.Max(b, 0) : null, balance is { } a ? Math.Max(-a, 0) : null,
                applies == "User" ? Percent(used, enabled) : null, Number(units, "warning"), Number(units, "suspended"));
        }
        var user = t.Rows.Where(r => r["applies"] is "User").ToList();
        double? Sum(string key) => t.Rows.Any(r => r["applies"] is null) || user.Any(r => r[key] is null)
            ? null : user.Sum(r => (double)r[key]!);
        t.Note("Os totais de lugares consideram produtos por usuário. Uma pessoa pode consumir mais de um produto. Sem capacidade positiva ou com excesso, a taxa fica em branco.");
        return t.Finish(new("Produtos", t.Rows.Count), new("Lugares habilitados", Sum("capacity")),
            new("Consumidos", Sum("used")), Attention("Acima da capacidade", Sum("excess")));
    }
}
