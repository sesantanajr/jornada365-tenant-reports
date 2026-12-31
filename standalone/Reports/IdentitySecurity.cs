namespace Jornada365;

public static partial class Catalog
{
    private static async Task<ReportData> Mfa(IGraph graph, CancellationToken ct)
    {
        Table t = new(new("name", "Conta"), new("upn", "UPN"), new("admin", "Administrador", "boolean"),
            new("registered", "MFA registrado", "boolean"), new("capable", "MFA utilizável", "boolean"),
            new("passwordless", "Sem senha", "boolean"), new("methods", "Métodos registrados"), new("updated", "Atualização", "date"));
        foreach (var r in await graph.ListAsync("/v1.0/reports/authenticationMethods/userRegistrationDetails", ct))
            t.Add(Text(r, "userDisplayName"), Text(r, "userPrincipalName"), Flag(r, "isAdmin"), Flag(r, "isMfaRegistered"),
                Flag(r, "isMfaCapable"), Flag(r, "isPasswordlessCapable"), Join(Strings(r, "methodsRegistered")), Date(r, "lastUpdatedDateTime"));

        t.Note("O relatório da Microsoft exclui contas desativadas. Um método registrado pode estar bloqueado por política. A capacidade de usar MFA não comprova que ele foi exigido no acesso.");
        double? exposed = t.Rows.Any(r => r["admin"] is null || r["admin"] is true && r["capable"] is null) ? null
            : t.Rows.Count(r => r["admin"] is true && r["capable"] is false);
        if (exposed is null) t.Note("Faltam informações sobre funções ou métodos para avaliar todos os administradores.");
        return t.Finish(new("Contas avaliadas", t.Rows.Count), new("MFA registrado", t.Is("registered", true)),
            new("MFA utilizável", t.Is("capable", true)), Attention("Admins sem MFA utilizável", exposed, "danger"));
    }

    private static async Task<ReportData> Privileged(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/roleManagement/directory/roleAssignments?$expand=principal($select=displayName),roleDefinition($select=displayName)";
        Table t = new(new("role", "Função"), new("name", "Titular"), new("type", "Tipo de titular"), new("scope", "Escopo"),
            new("roleId", "ID da função"), new("principalId", "ID do titular")) { EnumColumns = ["type"] };
        foreach (var r in await graph.ListAsync(path, ct))
        {
            var principal = Field(r, "principal");
            var role = Field(r, "roleDefinition");
            t.Add(Text(role, "displayName"), Text(principal, "displayName"), Text(principal, "@odata.type")?.Replace("#microsoft.graph.", "", StringComparison.Ordinal),
                Text(r, "directoryScopeId") ?? Text(r, "appScopeId"), Text(r, "roleDefinitionId"), Text(r, "principalId"));
        }
        t.Note("Cada linha é uma atribuição ativa, inclusive a grupos e aplicativos. O escopo / representa todo o diretório. Membros de grupos e elegibilidade do PIM não são expandidos.");
        if (t.Rows.Any(r => r["name"] is null)) t.Note("O Graph pode limitar o nome de alguns titulares conforme as permissões da conta.");
        return t.Finish(new("Atribuições", t.Rows.Count), new("Diretório inteiro", t.Is("scope", "/")),
            new("Para grupos", t.Is("type", "group")), new("Para aplicativos", t.Is("type", "servicePrincipal")));
    }

    private static async Task<ReportData> ConditionalAccess(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/identity/conditionalAccess/policies?$select=displayName,state,conditions,grantControls,modifiedDateTime";
        Table t = new(new("name", "Política"), new("state", "Modo"), new("grants", "Controles"), new("operator", "Operador"),
            new("strength", "Força de autenticação"), new("all", "Inclui todos os usuários", "boolean"),
            new("exceptions", "Grupos excluídos", "number"), new("modified", "Última edição", "date"));
        foreach (var r in await graph.ListAsync(path, ct))
        {
            var grants = Field(r, "grantControls");
            var users = Field(Field(r, "conditions"), "users");
            var state = Text(r, "state") switch
            {
                "enabled" => "Ativa", "disabled" => "Desativada", "enabledForReportingButNotEnforced" => "Somente relatório", var other => other
            };
            t.Add(Text(r, "displayName"), state, Join(Strings(grants, "builtInControls")), Text(grants, "operator"),
                Text(Field(grants, "authenticationStrength"), "displayName"), Strings(users, "includeUsers")?.Contains("All"),
                Items(users, "excludeGroups")?.Length, Date(r, "modifiedDateTime"));
        }
        t.Note("A inclusão de todos os usuários ainda pode ter exceções, condições e restrições de aplicativo. O modo somente relatório não impõe controles.");
        return t.Finish(new("Políticas", t.Rows.Count), new("Ativas", t.Is("state", "Ativa")),
            new("Somente relatório", t.Is("state", "Somente relatório")), new("Desativadas", t.Is("state", "Desativada")));
    }

    private static async Task<ReportData> AuthPolicies(IGraph graph, CancellationToken ct)
    {
        var policy = await graph.GetAsync("/v1.0/policies/authenticationMethodsPolicy", ct);
        var methods = Items(policy, "authenticationMethodConfigurations") ??
            throw new InvalidDataException("O Microsoft Graph não informou a configuração dos métodos.");
        Table t = new(new("method", "Método"), new("state", "Estado"), new("include", "Destinos incluídos", "number"),
            new("exclude", "Destinos excluídos", "number"), new("all", "Todos os usuários", "boolean")) { EnumColumns = ["state"] };
        foreach (var method in methods)
        {
            var include = Items(method, "includeTargets");
            bool? allUsers = include is null || include.Any(target => Text(target, "id") is null)
                ? null : include.Any(target => Text(target, "id") == "all_users");
            t.Add(Text(method, "id"), Text(method, "state"), include?.Length, Items(method, "excludeTargets")?.Length,
                allUsers);
        }
        t.Note("Os destinos são entradas da política, não pessoas. Um método habilitado pode ter exclusões ou depender de configurações adicionais.");
        return t.Finish(new("Métodos", t.Rows.Count), new("Habilitados", t.Is("state", "enabled")),
            new("Desabilitados", t.Is("state", "disabled")));
    }

    private static async Task<ReportData> Risk(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/identityProtection/riskyUsers?$filter=riskState%20eq%20%27atRisk%27%20or%20riskState%20eq%20%27confirmedCompromised%27&$select=userDisplayName,userPrincipalName,riskState,riskLevel,riskLastUpdatedDateTime";
        Table t = new(new("name", "Conta"), new("upn", "UPN"), new("state", "Estado do risco"), new("level", "Nível"),
            new("updated", "Atualização", "date")) { EnumColumns = ["state", "level"] };
        foreach (var r in await graph.ListAsync(path, ct))
            t.Add(Text(r, "userDisplayName"), Text(r, "userPrincipalName"), Text(r, "riskState"), Text(r, "riskLevel"), Date(r, "riskLastUpdatedDateTime"));
        t.Note("Somente contas em risco ou com comprometimento confirmado. Níveis ocultos podem refletir limites da licença do Entra ID Protection.");
        var high = t.Rows.Any(r => r["level"] is "hidden" or "unknownFutureValue") ? null : t.Is("level", "high");
        return t.Finish(new("Contas sinalizadas", t.Rows.Count), new("Em risco", t.Is("state", "atRisk")),
            Attention("Comprometimento confirmado", t.Is("state", "confirmedCompromised"), "danger"), Attention("Risco alto", high, "danger"));
    }
}
