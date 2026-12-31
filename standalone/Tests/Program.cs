using System.Net;
using System.Text;
using System.Text.Json;
using Jornada365;
using Microsoft.AspNetCore.Authentication;
using System.Security.Claims;

static void Check(bool valid, string reason)
{
    if (!valid) throw new InvalidDataException(reason);
}

var fixtures = new Dictionary<string,string>
{
    ["J365_ORIGIN"] = "https://reports.example.com",
    ["J365_ORGANIZATION"] = "Northwind",
    ["J365_TENANT_ID"] = Guid.NewGuid().ToString(),
    ["J365_CLIENT_ID"] = Guid.NewGuid().ToString(),
    ["J365_READERS"] = Guid.NewGuid().ToString(),
    ["J365_CLIENT_SECRET"] = "fixture"
};
var live = Settings.Load(false, fixtures.GetValueOrDefault, Catalog.Reports);
Check(live.Reports is [{ Id: "overview" }], "A fresh deployment must be opt-in per report.");
Check(live.Accepts(live.Tenant, fixtures["J365_READERS"]), "Reader should be in scope.");
Check(!live.Accepts(Guid.NewGuid().ToString(), fixtures["J365_READERS"]) && !live.Accepts(live.Tenant, Guid.NewGuid().ToString()), "Directory and reader restrictions.");
foreach (var (key, value) in new[] { ("J365_ORIGIN", "http://example.com"), ("J365_ORIGIN", "https://tenant.example/path"),
    ("J365_REPORTS", "identity,absent"), ("J365_READERS", ""), ("J365_TENANT_ID", "common"), ("J365_TENANT_ID", "9188040d-6c67-4c5b-b112-36a304b66dad"), ("J365_CLIENT_SECRET", "") })
{
    try { Settings.Load(false, k => k == key ? value : fixtures.GetValueOrDefault(k), Catalog.Reports); throw new InvalidDataException(key); }
    catch (InvalidOperationException) { }
}
using (var tickets = new TicketCache())
{
    var principal = new ClaimsPrincipal(new ClaimsIdentity("demo"));
    var id = await tickets.StoreAsync(new AuthenticationTicket(principal, "demo"));
    Check(await tickets.RetrieveAsync(id) != null, "Server-side ticket");
    await tickets.RemoveAsync(id);
    Check(await tickets.RetrieveAsync(id) == null, "Revocation");
}
var pages = new TestHandler();
using var client = new HttpClient(pages);
var graph = new Graph(client, "fixture");
var all = await graph.ListAsync("/v1.0/users", default);
Check(all.Count == 3 && !graph.Partial && pages.Calls == 2, "Pagination");
var limited = new Graph(client, "fixture", 2);
Check((await limited.ListAsync("/v1.0/users", default)).Count == 2 && limited.Partial, "Limit is visible");
pages.DifferentHost = true;
try { await graph.ListAsync("/v1.0/users", default); throw new InvalidDataException("Unexpected pagination destination"); }
catch (PortalError e) { Check(e.Status == 502 && pages.Calls == 4, "Only Graph may receive a request"); }
foreach (var code in new[] { 401, 403, 429, 503, 302 })
{
    pages.Status = code;
    try { await graph.ListAsync("/v1.0/users", default); throw new InvalidDataException("Expected refusal"); }
    catch (PortalError error) { Check(error.Status == (code == 503 ? 429 : code == 302 ? 502 : code), "Upstream error classification"); }
}
var reports = Catalog.Reports;
Check(reports.Count >= 23 && reports.DistinctBy(x => x.Id).Count() == reports.Count, "Catalog integrity");
foreach (var report in reports)
{
    Check(report.Scopes.Length > 0 && report.Scopes.All(s => s.Contains(".Read", StringComparison.Ordinal) && !s.Contains("Write")), "Read-only scopes");
    var data = await Catalog.RunAsync(report.Id, new DemoGraph(), default);
    Check(data.Rows.Count > 0 && data.Metrics.Length > 0, "Missing demo rows for " + report.Id);
    Check(data.Rows.All(r => data.Columns.All(c => r.ContainsKey(c.Key))), "Columns mismatch");
    Console.WriteLine($"{report.Id}: {data.Rows.Count} rows");
}
await CollectorTests.RunAsync();
Console.WriteLine("Standalone tests passed.");

sealed class TestHandler : HttpMessageHandler
{
    public bool DifferentHost { get; set; }
    public int Calls { get; private set; }
    public int Status { get; set; } = 200;
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (request.RequestUri?.Host != "graph.microsoft.com" || request.Method != HttpMethod.Get || request.Headers.Authorization?.Parameter != "fixture")
            throw new InvalidDataException("Unexpected request.");
        Calls++;
        var uri = DifferentHost ? "https://other.example/v1.0/users" : "https://graph.microsoft.com/v1.0/users?next=1";
        string body = request.RequestUri.Query == "?next=1" ? "{\"value\":[{\"n\":3}]}" :
            "{\"value\":[{\"n\":1},{\"n\":2}],\"@odata.nextLink\":\"" + uri + "\"}";
        var response = new HttpResponseMessage((HttpStatusCode)Status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        response.Headers.RetryAfter = new System.Net.Http.Headers.RetryConditionHeaderValue(TimeSpan.FromSeconds(30));
        return Task.FromResult(response);
    }
}
