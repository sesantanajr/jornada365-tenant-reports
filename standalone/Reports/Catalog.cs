using System.Globalization;
using System.Text.Json;

namespace Jornada365;

/// <summary>Each entry owns its Graph request and its least-privilege delegated read scope.</summary>
public static partial class Catalog
{
    private sealed record Entry(ReportInfo Info, Func<IGraph, CancellationToken, Task<ReportData>> Read);

    private static Entry Register(string id, string area, string title, string description, string scope,
        Func<IGraph, CancellationToken, Task<ReportData>> read) =>
        new(new(id, area, title, description, [scope]), read);

    private static readonly Entry[] Entries =
    [
        Register("overview", "overview", "Visão geral", "Domínios verificados e planos de serviço da organização.", "Organization.Read.All", Overview),
        Register("identity", "identity", "Usuários", "Contas, departamentos, origem e licenças atribuídas.", "User.Read.All", Identity),
        Register("guests", "identity", "Convidados", "Convites pendentes, aceitos e contas externas desativadas.", "User.Read.All", Guests),
        Register("mfa", "identity", "Autenticação multifator", "Registro, capacidade de uso e métodos de autenticação sem senha.", "AuditLog.Read.All", Mfa),
        Register("privileged", "identity", "Funções do Entra", "Atribuições ativas por titular e escopo do diretório.", "RoleManagement.Read.Directory", Privileged),
        Register("groups", "directory", "Grupos", "Tipo, associação, sincronização e vínculos com o Teams.", "GroupMember.Read.All", Groups),
        Register("domains", "directory", "Domínios", "Verificação de propriedade e tipo de autenticação dos domínios.", "Domain.Read.All", Domains),
        Register("licensing", "licensing", "Licenciamento", "Capacidade habilitada e consumo das assinaturas por produto.", "LicenseAssignment.Read.All", Licensing),
        Register("devices", "devices", "Dispositivos", "Inventário do Intune, conformidade, criptografia e última sincronização.", "DeviceManagementManagedDevices.Read.All", Devices),
        Register("device_compliance", "devices", "Políticas de conformidade", "Versão, plataforma e última alteração das políticas do Intune.", "DeviceManagementConfiguration.Read.All", Compliance),
        Register("apps", "devices", "Aplicativos detectados", "Versões e presença de software no inventário do Intune.", "DeviceManagementManagedDevices.Read.All", DetectedApps),
        Register("managed_apps", "devices", "Aplicativos gerenciados", "Publicação e manutenção do catálogo de aplicativos do Intune.", "DeviceManagementApps.Read.All", ManagedApps),
        Register("aigov", "security", "Segurança de IA", "Permissões de aplicação para IA e agentes no Microsoft Graph, sem usuário conectado.", "Application.Read.All", AiGovernance),
        Register("agents", "security", "Identidades de agentes", "Situação das identidades de agentes registradas no Microsoft Entra.", "AgentIdentity.Read.All", Agents),
        Register("copilot", "security", "Uso do Copilot", "Adoção agregada por aplicativo nos últimos 28 dias disponíveis.", "Reports.Read.All", Copilot),
        Register("changes", "security", "Alterações no Entra", "Operações, falhas e tempos limite nas últimas 24 horas.", "AuditLog.Read.All", Changes),
        Register("ca", "security", "Acesso Condicional", "Modo das políticas e requisitos de concessão de acesso.", "Policy.Read.All", ConditionalAccess),
        Register("authpolicies", "security", "Métodos de autenticação", "Métodos configurados e grupos incluídos ou excluídos pela política.", "Policy.Read.AuthenticationMethod", AuthPolicies),
        Register("risk", "security", "Identidades em risco", "Contas sinalizadas pelo Microsoft Entra ID Protection.", "IdentityRiskyUser.Read.All", Risk),
        Register("appsec", "security", "Registros de aplicativos", "Vencimento de segredos e certificados de aplicativos registrados.", "Application.Read.All", AppSecurity),
        Register("defender", "security", "Incidentes do Defender", "Incidentes criados nos últimos sete dias, por severidade e estado.", "SecurityIncident.Read.All", Defender),
        Register("securescore", "security", "Microsoft Secure Score", "Pontuação mais recente e pontos registrados por controle.", "SecurityEvents.Read.All", SecureScore),
        Register("health", "services", "Integridade dos serviços", "Estado atual dos serviços publicados no centro de administração.", "ServiceHealth.Read.All", Health)
    ];

    public static IReadOnlyList<ReportInfo> Reports { get; } = Array.AsReadOnly(Entries.Select(e => e.Info).ToArray());

    public static Task<ReportData> RunAsync(string id, IGraph graph, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var entry = Array.Find(Entries, e => e.Info.Id == id) ?? throw new ArgumentException("Relatório desconhecido.", nameof(id));
        return entry.Read(graph, ct);
    }

    private static JsonElement Field(JsonElement item, string key) =>
        item.ValueKind == JsonValueKind.Object && item.TryGetProperty(key, out var result) ? result : default;

    private static string? Text(JsonElement item, string key)
    {
        var value = Field(item, key);
        return value.ValueKind == JsonValueKind.String && value.GetString()?.Trim() is { Length: > 0 } s ? s : null;
    }

    private static bool? Flag(JsonElement item, string key) => Field(item, key).ValueKind switch
    {
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        _ => null
    };

    private static double? Number(JsonElement item, string key)
    {
        var value = Field(item, key);
        return value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var n) && double.IsFinite(n) && n >= 0 ? n : null;
    }

    private static DateTimeOffset? Instant(JsonElement item, string key)
    {
        var v = Field(item, key);
        return v.ValueKind == JsonValueKind.String && v.TryGetDateTimeOffset(out var dt) ? dt.ToUniversalTime() : null;
    }

    private static string Utc(DateTimeOffset dt) => dt.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
    private static string? Date(JsonElement item, string key) => Instant(item, key) is { } dt ? Utc(dt) : null;
    private static JsonElement[]? Items(JsonElement item, string key)
    {
        var v = Field(item, key);
        return v.ValueKind == JsonValueKind.Array ? v.EnumerateArray().ToArray() : null;
    }

    private static string[]? Strings(JsonElement item, string key)
    {
        var list = Items(item, key);
        return list is null || list.Any(x => x.ValueKind != JsonValueKind.String)
            ? null : list.Select(x => x.GetString()!).ToArray();
    }

    private static string? Join(string[]? values) => values is null ? null : values.Length == 0 ? "Nenhum" : string.Join(", ", values);
    private static double? Percent(double? part, double? total) =>
        part >= 0 && total > 0 && part <= total ? Math.Round(part.Value / total.Value * 100, 1) : null;
    private static Metric Attention(string label, double? value, string tone = "warn") =>
        new(label, value, Tone: value > 0 ? tone : null);

    // Translate only explicitly selected enum columns, after counting raw Graph values. Never change
    // display names, directory IDs, SKU codes, permissions or future values we cannot identify.
    private static string Describe(string value) => value switch
    {
        "Member" => "Membro", "Guest" => "Convidado", "Public" => "Público", "Private" => "Privado",
        "HiddenMembership" => "Associação oculta", "Managed" => "Gerenciado", "Federated" => "Federado",
        "Enabled" or "enabled" => "Habilitado", "disabled" => "Desabilitado", "Warning" => "Em aviso",
        "Suspended" => "Suspenso", "Deleted" => "Excluído", "LockedOut" => "Bloqueado",
        "Company" => "Organização", "User" or "user" => "Usuário", "company" => "Corporativo",
        "personal" => "Pessoal", "group" => "Grupo", "servicePrincipal" => "Aplicativo",
        "compliant" => "Conforme", "noncompliant" => "Não conforme", "inGracePeriod" => "Em carência",
        "error" => "Erro", "conflict" => "Conflito", "configManager" => "Configuration Manager",
        "published" => "Publicado", "notPublished" => "Não publicado", "processing" => "Em processamento",
        "atRisk" => "Em risco", "confirmedCompromised" => "Comprometimento confirmado", "hidden" => "Oculto",
        "low" => "Baixo", "medium" => "Médio", "high" => "Alto", "informational" => "Informativo",
        "active" => "Ativo", "resolved" => "Resolvido", "inProgress" => "Em andamento",
        "redirected" => "Redirecionado", "awaitingAction" => "Aguardando ação",
        "truePositive" => "Verdadeiro positivo", "falsePositive" => "Falso positivo",
        "serviceOperational" => "Operacional", "serviceDegradation" => "Degradação",
        "serviceInterruption" => "Interrupção", "investigating" => "Em investigação",
        "restoringService" => "Em recuperação", "verifyingService" => "Em verificação",
        "serviceRestored" => "Restaurado", "mitigated" => "Mitigado", "extendedRecovery" => "Recuperação prolongada",
        "Identity" => "Identidade", "Data" => "Dados", "Device" => "Dispositivo", "Apps" => "Aplicativos",
        "Infrastructure" => "Infraestrutura", "unknown" or "unknownFutureValue" => "Desconhecido", "none" => "Nenhum",
        _ => value
    };

    // Never convert an omitted boolean or an unread collection into a negative answer.
    // A count over incomplete rows is unavailable. The actual readings stay in the detail table.
    private sealed class Table(params Column[] columns)
    {
        public List<Dictionary<string, object?>> Rows { get; } = [];
        private readonly List<string> notes = [];
        private bool incomplete;
        public string[] EnumColumns { private get; init; } = [];

        public void Add(params object?[] values)
        {
            if (columns.Length != values.Length) throw new InvalidOperationException("Colunas incompatíveis.");
            Dictionary<string, object?> row = new(columns.Length, StringComparer.Ordinal);
            for (int i = 0; i < columns.Length; i++) row.Add(columns[i].Key, values[i]);
            Rows.Add(row);
        }

        public void Note(string message) => notes.Add(message);

        public double? Count(string key, Func<object, bool> match)
        {
            var count = 0;
            foreach (var row in Rows)
            {
                if (row[key] is not { } value) { incomplete = true; return null; }
                if (match(value)) count++;
            }
            return count;
        }

        public double? Is(string key, object value) => Count(key, v => Equals(v, value));

        public ReportData Finish(params Metric[] metrics)
        {
            if (incomplete) Note("Alguns campos não foram informados. Os totais que dependem deles ficam indisponíveis.");
            foreach (var key in EnumColumns)
                foreach (var row in Rows)
                    if (row[key] is string code) row[key] = Describe(code);
            return new(metrics, columns, Rows, notes.ToArray());
        }
    }
}
