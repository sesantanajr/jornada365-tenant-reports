using System.Text.Json;

namespace Jornada365;

public static class CollectorTests
{
    private sealed class Fixture : IGraph
    {
        public IReadOnlyList<JsonElement> List { get; init; } = [];
        public JsonElement Document { get; init; }
        public string Csv { get; init; } = "";
        public List<string> Calls { get; } = [];
        public Task<IReadOnlyList<JsonElement>> ListAsync(string path, CancellationToken ct)
        {
            Calls.Add(path);
            return Task.FromResult(List);
        }
        public Task<JsonElement> GetAsync(string path, CancellationToken ct)
        {
            Calls.Add(path);
            return Task.FromResult(Document);
        }
        public Task<string> CsvAsync(string path, CancellationToken ct)
        {
            Calls.Add(path);
            return Task.FromResult(Csv);
        }
    }

    private static JsonElement J(object value) => JsonSerializer.SerializeToElement(value);

    private static void Check(bool value, string message)
    {
        if (!value) throw new InvalidOperationException("Collector test failed: " + message);
    }

    private static Task<ReportData> Read(string id, Fixture fixture) =>
        Catalog.RunAsync(id, fixture, CancellationToken.None);

    private static async Task CheckCatalog()
    {
        Check(Catalog.Reports.Count >= 23, "expected inventory");
        Check(Catalog.Reports.Select(r => r.Id).Distinct().Count() == Catalog.Reports.Count, "unique IDs");
        foreach (var report in Catalog.Reports)
        {
            Check(report.Scopes.Length > 0 && report.Scopes.All(s => s.Contains(".Read.") && !s.Contains("Write")), report.Id + " read scopes");
            Check(report.Area is "overview" or "identity" or "devices" or "security" or "licensing" or "directory" or "services", report.Id + " area");
            var fixture = new Fixture {
                List = report.Id == "overview" ? [J(new { displayName = "Example" })] : [],
                Document = J(new { id = Resource, appRoles = new[] { new { id = Role, value = "AgentIdentity.Read.All" } },
                    value = Array.Empty<object>(), authenticationMethodConfigurations = Array.Empty<object>() })
            };
            var data = await Read(report.Id, fixture);
            Check(fixture.Calls.Count > 0 && fixture.Calls.All(s => s.StartsWith("/v1.0/", StringComparison.Ordinal)
                && !s.Contains("://") && !s.Contains("secretText")), report.Id + " v1.0");
            Check(data.Columns.Length == data.Columns.Select(c => c.Key).Distinct().Count(), report.Id + " unique columns");
            Check(data.Columns.All(c => c.Type is "number" or "date" or "boolean" or "percent" or "text"), report.Id + " column formats");
            Check(data.Metrics.Length > 0 && data.Metrics.All(m => m.Value is null || double.IsFinite(m.Value.Value)), report.Id + " metrics");
            if (report.Id == "overview") Check(data.Metrics.All(m => m.Value is null), "missing organization fields");
            if (report.Id is "copilot" or "securescore") Check(data.Metrics.All(m => m.Value is null), report.Id + " absent report");
        }
        var empty = new Fixture();
        try
        {
            await Read("not-a-report", empty);
            throw new InvalidOperationException("Unknown report accepted");
        }
        catch (ArgumentException) { Check(empty.Calls.Count == 0, "reject unknown ID before Graph"); }
        try
        {
            await Catalog.RunAsync("devices", empty, new CancellationToken(true));
            throw new InvalidOperationException("Cancellation ignored");
        }
        catch (OperationCanceledException) { Check(empty.Calls.Count == 0, "cancel before Graph"); }
    }

    private static async Task CheckDirectory()
    {
        var groups = await Read("groups", new Fixture { List = [
            J(new { groupTypes = new[] { "Unified", "DynamicMembership" }, securityEnabled = true, mailEnabled = true,
                resourceProvisioningOptions = new[] { "Team" }, onPremisesSyncEnabled = (bool?)null, isAssignableToRole = false }),
            J(new { groupTypes = Array.Empty<string>(), securityEnabled = true, mailEnabled = true,
                resourceProvisioningOptions = Array.Empty<string>(), onPremisesSyncEnabled = false, isAssignableToRole = true }),
            J(new { displayName = "Incomplete" })] });
        Check(groups.Rows[0]["type"] is "Microsoft 365" && groups.Rows[0]["teams"] is true, "Teams is not a separate group type");
        Check(groups.Rows[1]["type"] is "Segurança com e-mail", "mail-enabled security");
        Check(groups.Rows[0]["origin"] is "Nuvem" && groups.Rows[1]["origin"] is "Sincronização encerrada"
            && groups.Rows[2]["origin"] is null, "never, formerly, missing");
        Check(groups.Metrics[1].Value is null && groups.Metrics[3].Value is null, "incomplete fields do not imply zero");
        var users = await Read("identity", new Fixture { List = [J(new { accountEnabled = false, assignedLicenses = Array.Empty<object>() }), J(new { accountEnabled = true })] });
        Check(users.Metrics[1].Value == 1 && users.Metrics[3].Value is null, "unread assignments");
        var devices = await Read("devices", new Fixture { List = [J(new { complianceState = "unknown", isEncrypted = false }), J(new { complianceState = "noncompliant" })] });
        Check(devices.Metrics[2].Value == 1 && devices.Metrics[3].Value is null, "unknown devices and encryption");
        Check(devices.Metrics[2].Tone == "warn" && devices.Metrics[3].Tone is null && devices.Rows[1]["compliance"] is "Não conforme", "only observed issues are highlighted");
        var health = await Read("health", new Fixture { List = [J(new { service = "serviceOperational", status = "serviceOperational" })] });
        Check(health.Rows[0]["service"] is "serviceOperational" && health.Rows[0]["status"] is "Operacional" && health.Metrics[3].Tone is null,
            "enum formatting leaves names intact and zero incidents neutral");
        var licenses = await Read("licensing", new Fixture { List = [
            J(new { appliesTo = "User", prepaidUnits = new { enabled = 3 }, consumedUnits = 5 }),
            J(new { appliesTo = "Company", prepaidUnits = new { enabled = 10 }, consumedUnits = 0 }),
            J(new { appliesTo = "User", prepaidUnits = new { enabled = 0 }, consumedUnits = 0 })] });
        Check(licenses.Metrics[1].Value == 3 && licenses.Metrics[3].Value == 2, "company subscriptions excluded");
        Check(licenses.Rows.All(r => r["usage"] is null), "no invented percentage for overage, tenant SKU or zero capacity");
    }

    private const string Resource = "00000000-1111-2222-3333-444444444444";
    private const string Role = "00000000-1111-2222-3333-555555555555";
    private const string Client = "00000000-1111-2222-3333-666666666666";

    private static async Task CheckSecurity()
    {
        var mfa = await Read("mfa", new Fixture { List = [J(new { isMfaRegistered = true, isMfaCapable = false, isAdmin = true })] });
        Check(mfa.Metrics[1].Value == 1 && mfa.Metrics[2].Value == 0 && mfa.Metrics[3].Value == 1, "MFA registered vs usable");
        var date = DateTimeOffset.UtcNow.AddHours(-1);
        JsonElement Event(string operation, string result) => J(new { activityDateTime = date, activityDisplayName = operation, result, initiatedBy = new { name = "private-actor" } });
        var changes = await Read("changes", new Fixture { List = [Event("B", "success"), Event("A", "failure"), Event("A", "timeout"), Event("A", "success"), J(new { activityDateTime = "bad" })] });
        Check(changes.Metrics[0].Value == 4 && changes.Metrics[3].Value == 50 && changes.Rows[0]["operation"] is "A", "Entra priority");
        Check(changes.Rows[0]["rate"] is 66.7 && changes.Rows[0]["share"] is 100.0, "different denominators");
        Check(!JsonSerializer.Serialize(changes).Contains("private-actor") && changes.Notes!.Any(n => n.Contains("parciais")), "redaction and invalid dates");
        var undated = await Read("changes", new Fixture { List = [J(new { activityDateTime = "invalid", result = "success" })] });
        Check(undated.Metrics.All(m => m.Value is null), "no reliable dates is not an empty directory audit");
        var unknown = await Read("changes", new Fixture { List = [Event("A", "unknownFutureValue")] });
        Check(unknown.Metrics[0].Value == 1 && unknown.Metrics.Skip(1).All(m => m.Value is null), "unknown outcomes cannot demonstrate zero faults");
        var app = await Read("appsec", new Fixture { List = [J(new { passwordCredentials = new[] { new { endDateTime = date, hint = "do-not-emit" } },
            keyCredentials = new[] { new { endDateTime = date.AddDays(10) } } }), J(new { passwordCredentials = Array.Empty<object>(), keyCredentials = Array.Empty<object>() })] });
        Check(app.Metrics[1].Value == 1 && app.Metrics[2].Value == 1 && !JsonSerializer.Serialize(app).Contains("do-not-emit"), "credential expiry only");
        var sp = J(new { id = Resource, appRoles = new[] { new { id = Role, value = "AgentInstance.ReadWrite.All" }, new { id = Client, value = "User.Read.All" } } });
        JsonElement Grant(string resourceId, string appRoleId) => J(new { resourceId, appRoleId, principalId = Client, principalType = "ServicePrincipal", principalDisplayName = "Copilot" });
        var ai = await Read("aigov", new Fixture { Document = sp, List = [Grant(Resource, Role), Grant(Resource, Client)] });
        Check(ai.Rows.Count == 1 && ai.Rows[0]["write"] is true && ai.Metrics[0].Value == 1, "AI permission by role, not name");
        var other = await Read("aigov", new Fixture { Document = sp, List = [Grant(Client, Role)] });
        Check(other.Rows.Count == 0 && other.Metrics[0].Value is null && other.Metrics[3].Value == 1, "do not infer access to another resource");
        var score = await Read("securescore", new Fixture { Document = J(new { value = new[] { new { currentScore = 0, maxScore = 0 } } }) });
        Check(score.Metrics[0].Value is null && score.Metrics[1].Value == 0 && score.Metrics[3].Value is null, "zero score vs missing controls");
    }

    private static async Task CheckCopilot()
    {
        const string header = "\uFEFFReport Refresh Date,Report Period,Any App Enabled Users,Any App Active Users,\"EDGE Enabled Users\",Edge Active Users,Copilot Chat (work) Enabled Users,Copilot Chat (work) Active Users,Unused\r\n";
        var fixture = new Fixture { Csv = header + "2026-02-01,7,12,8,9,2,6,2,ignore\r\n2026-01-30,28,5,5,2,1,3,1,ignore\r\n2026-01-31,D28,0010,7,0,0,2,3,\"ignore,me\"\r\n" };
        var data = await Read("copilot", fixture);
        Check(data.Metrics[0].Value == 10 && data.Metrics[2].Value == 3 && data.Metrics[3].Value == 70, "latest D28, no sum over apps");
        Check(data.Rows[0]["state"] is "Sem habilitados" && data.Rows[0]["rate"] is null, "zero is not missing");
        Check(data.Rows[1]["state"] is "Contagem inconsistente" && data.Rows[1]["inactive"] is null, "active exceeds enabled");
        Check(!JsonSerializer.Serialize(data).Contains("ignore"), "unknown CSV fields excluded");
        var blank = await Read("copilot", new Fixture { Csv = header + "2026-01-29,28,0,0,,2,4,-1," });
        Check(blank.Metrics[0].Value == 0 && blank.Metrics[3].Value is null && blank.Rows[0]["state"] is "Contagem ausente", "missing app count and real zero");
        Check(blank.Rows[1]["state"] is "Contagem inconsistente" && blank.Rows[1]["active"] is null, "negative count rejected");
        var wrongPeriod = await Read("copilot", new Fixture { Csv = header + "2026-01-29,90,4,4,0,0,3,1," });
        Check(wrongPeriod.Metrics.All(m => m.Value is null), "never substitute a different period");
    }

    public static async Task RunAsync()
    {
        await CheckCatalog();
        await CheckDirectory();
        await CheckSecurity();
        await CheckCopilot();
        Console.WriteLine($"Collectors OK · {Catalog.Reports.Count} reports, simulated Graph responses.");
    }
}
