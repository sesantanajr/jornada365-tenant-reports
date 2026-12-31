using System.Text.Json;

namespace Jornada365;

public static partial class Catalog
{
    private static async Task<ReportData> AppSecurity(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/applications?$select=displayName,appId,passwordCredentials,keyCredentials&$top=100";
        Table t = new(new("name", "Aplicativo"), new("appId", "ID do aplicativo"), new("secrets", "Segredos", "number"),
            new("certificates", "Chaves", "number"), new("expired", "Vencidas", "number"), new("soon", "Vencem em 30 dias", "number"),
            new("next", "Próximo vencimento", "date"));
        var now = DateTimeOffset.UtcNow;
        foreach (var app in await graph.ListAsync(path, ct))
        {
            var passwords = Items(app, "passwordCredentials");
            var keys = Items(app, "keyCredentials");
            var dates = (passwords ?? []).Concat(keys ?? []).Select(credential => Instant(credential, "endDateTime")).ToArray();
            bool complete = passwords != null && keys != null && dates.All(d => d != null);
            var next = dates.Where(d => d > now).Min();
            t.Add(Text(app, "displayName"), Text(app, "appId"), passwords?.Length, keys?.Length,
                complete ? dates.Count(d => d <= now) : null, complete ? dates.Count(d => d > now && d <= now.AddDays(30)) : null,
                complete && next.HasValue ? Utc(next.Value) : null);
        }
        t.Note("Revise o próximo vencimento com o proprietário antes de substituir credenciais. A presença de uma credencial vencida não indica, por si só, falha de autenticação.");
        return t.Finish(new("Aplicativos", t.Rows.Count), Attention("Com credencial vencida", t.Count("expired", v => (int)v > 0)),
            Attention("A vencer em 30 dias", t.Count("soon", v => (int)v > 0)));
    }

    private static async Task<ReportData> Agents(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/servicePrincipals/microsoft.graph.agentIdentity?$select=id,displayName,accountEnabled,createdDateTime,agentIdentityBlueprintId&$top=100";
        Table t = new(new("name", "Agente"), new("enabled", "Habilitado", "boolean"), new("created", "Criação", "date"),
            new("blueprint", "ID do modelo"), new("id", "ID do agente"));
        foreach (var r in await graph.ListAsync(path, ct))
            t.Add(Text(r, "displayName"), Flag(r, "accountEnabled"), Date(r, "createdDateTime"), Text(r, "agentIdentityBlueprintId"), Text(r, "id"));
        t.Note("Somente identidades de agentes visíveis ao leitor no Entra. Consulte um administrador de identidades de agente para validar a cobertura. Agentes sem esse tipo de identidade podem não aparecer.");
        return t.Finish(new("Identidades", t.Rows.Count), new("Habilitadas", t.Is("enabled", true)),
            new("Desabilitadas", t.Is("enabled", false)), new("Modelos identificados", t.Rows.Select(r => r["blueprint"]).OfType<string>().Distinct().Count()));
    }

    private static bool IsAiPermission(string permission)
    {
        var dot = permission.IndexOf('.');
        if (dot <= 0 || dot == permission.Length - 1) return false;
        var family = permission[..dot];
        return family.Equals("AiEnterpriseInteraction", StringComparison.OrdinalIgnoreCase)
            || family.Equals("IdentityRiskyAgent", StringComparison.OrdinalIgnoreCase)
            || family.StartsWith("Copilot", StringComparison.OrdinalIgnoreCase)
            || family.StartsWith("Agent", StringComparison.OrdinalIgnoreCase);
    }

    private static async Task<ReportData> AiGovernance(IGraph graph, CancellationToken ct)
    {
        // Fixed Microsoft Graph app ID. No lookup or request is built from a tenant-controlled string.
        const string resource = "/v1.0/servicePrincipals(appId='00000003-0000-0000-c000-000000000000')";
        var sp = await graph.GetAsync(resource + "?$select=id,appRoles", ct);
        var roles = Items(sp, "appRoles");
        if (!Guid.TryParse(Text(sp, "id"), out var resourceId) || roles is not { Length: > 0 })
            throw new InvalidDataException("O catálogo de permissões do Microsoft Graph não está disponível.");

        Dictionary<Guid, string> permissions = [];
        foreach (var role in roles)
            if (Guid.TryParse(Text(role, "id"), out var id) && Text(role, "value") is { } permission)
                permissions[id] = permission;
        if (permissions.Count == 0) throw new InvalidDataException("O catálogo de permissões não contém valores válidos.");

        Table t = new(new("client", "Aplicativo"), new("permission", "Permissão de aplicação"),
            new("write", "Indica escrita", "boolean"), new("all", "Sufixo .All", "boolean"), new("id", "ID do titular"));
        var skipped = 0;
        HashSet<Guid> clients = [];
        var grants = await graph.ListAsync(resource + "/appRoleAssignedTo?$select=principalType,appRoleId,principalId,principalDisplayName,resourceId", ct);
        foreach (var grant in grants)
        {
            if (Text(grant, "principalType") is "User" or "Group") continue;
            if (Text(grant, "principalType") != "ServicePrincipal"
                || !Guid.TryParse(Text(grant, "resourceId"), out var target) || target != resourceId
                || !Guid.TryParse(Text(grant, "principalId"), out var principal)
                || !Guid.TryParse(Text(grant, "appRoleId"), out var roleId) || !permissions.TryGetValue(roleId, out var permission))
            {
                skipped++;
                continue;
            }
            if (!IsAiPermission(permission)) continue;
            var write = permission.Split('.').Skip(1).Any(s => s.Contains("Write", StringComparison.OrdinalIgnoreCase)
                || s.Equals("Manage", StringComparison.OrdinalIgnoreCase) || s.Equals("Delete", StringComparison.OrdinalIgnoreCase));
            clients.Add(principal);
            t.Add(Text(grant, "principalDisplayName"), permission, write, permission.EndsWith(".All", StringComparison.OrdinalIgnoreCase), principal.ToString());
        }
        t.Note("Somente permissões de aplicação do Microsoft Graph ligadas a agentes, Copilot e interações de IA. Não inclui autorizações delegadas, outros recursos ou histórico de uso.");
        t.Note("Valide primeiro as permissões de escrita sem usuário conectado. Os termos Write, Manage e Delete e o sufixo .All orientam a revisão. Confira o alcance efetivo no Entra.");
        if (skipped > 0) t.Note($"{skipped} atribuição(ões) sem identificação suficiente. Os totais ficam indisponíveis para evitar uma conclusão de ausência de acesso.");
        return t.Finish(new("Aplicativos", skipped == 0 ? clients.Count : null), new("Permissões concedidas", skipped == 0 ? t.Rows.Count : null),
            Attention("Com indicação de escrita", skipped == 0 ? t.Is("write", true) : null), Attention("Não classificadas", skipped));
    }
}
