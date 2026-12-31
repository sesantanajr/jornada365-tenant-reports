using Microsoft.AspNetCore.DataProtection;
using System.Diagnostics;
using System.Net;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.StaticFiles;
using Jornada365;

if (args is ["--catalog"])
{
    Console.WriteLine(JsonSerializer.Serialize(Catalog.Reports, JsonSerializerOptions.Web));
    return;
}
Settings config;
try
{
    if (args is not ([] or ["--demo"] or ["--check"]))
        throw new InvalidOperationException("Use --demo, --catalog, --check ou execute sem argumentos para o modo Entra.");
    config = Settings.Load(args is ["--demo"], Environment.GetEnvironmentVariable, Catalog.Reports);
}
catch (Exception ex) when (ex is InvalidOperationException or IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
{
    Console.Error.WriteLine(ex is InvalidOperationException ? ex.Message : "Não foi possível ler J365_CLIENT_SECRET_FILE.");
    Environment.ExitCode = 2;
    return;
}
if (args is ["--check"])
{
    Console.WriteLine($"Configuração válida. {config.Reports.Length} relatórios. Retorno esperado em {config.Origin}/signin-oidc");
    return;
}

var root = AppContext.BaseDirectory;
var ui = Path.Combine(root, "wwwroot");
var index = Path.Combine(ui, "index.html");
if (!File.Exists(index))
{
    Console.Error.WriteLine("Publique a interface junto com o servidor. Consulte docs/independente.md.");
    Environment.ExitCode = 2;
    return;
}
var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    ContentRootPath = root, WebRootPath = ui, EnvironmentName = Environments.Production, Args = []
});
// Keep request URLs, authorization codes, tokens and Graph paths out of diagnostic logs.
builder.Logging.ClearProviders();
builder.Logging.AddSimpleConsole(o => o.SingleLine = true);
builder.Logging.AddFilter((category, level) => category == "Jornada365" && level >= LogLevel.Information);
builder.WebHost.ConfigureKestrel(server =>
{
    server.AddServerHeader = false;
    server.Limits.MaxRequestBodySize = 65_536;
    server.Listen(IPAddress.Loopback, config.Port);
});
if (config.Demo)
{
    builder.Services.AddAuthentication(Identity.Cookie).AddCookie(Identity.Cookie, options =>
    {
        options.Cookie.Name = "J365.Demo." + config.Port;
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        options.ExpireTimeSpan = TimeSpan.FromMinutes(30);
        options.SlidingExpiration = false;
    });
    builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
}
else
{
    builder.Services.AddIdentity(config);
    builder.Services.AddHttpClient("graph", client => client.Timeout = TimeSpan.FromSeconds(30))
        .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
        {
            UseCookies = false, AllowAutoRedirect = false, ConnectTimeout = TimeSpan.FromSeconds(8),
            PooledConnectionLifetime = TimeSpan.FromMinutes(5)
        });
}
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.AddConcurrencyLimiter("reports", limit => { limit.PermitLimit = 4; limit.QueueLimit = 4; });
    options.AddFixedWindowLimiter("sign-in", limit => { limit.PermitLimit = 60; limit.Window = TimeSpan.FromMinutes(1); });
    options.OnRejected = (context, ct) => new ValueTask(context.HttpContext.Response.WriteAsJsonAsync(
        new { error = "busy", message = "Há várias consultas em andamento. Tente novamente em instantes." }, ct));
});

var app = builder.Build();
var log = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Jornada365");
var canonical = new Uri(config.Origin);
if (!config.Demo)
{
    // Only the local TLS reverse proxy can reach this listener. Keep the actual Host header.
    app.UseForwardedHeaders(new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedProto, ForwardLimit = 1 });
}
app.Use(async (ctx, next) =>
{
    var req = ctx.Request;
    if (!string.Equals(req.Scheme, canonical.Scheme, StringComparison.OrdinalIgnoreCase) ||
        !string.Equals(req.Host.Value, canonical.Authority, StringComparison.OrdinalIgnoreCase) ||
        (config.Demo && (req.Headers.ContainsKey("Forwarded") || req.Headers.ContainsKey("X-Forwarded-For") || req.Headers.ContainsKey("X-Forwarded-Proto"))))
    {
        ctx.Response.StatusCode = 400;
        return;
    }
    var headers = ctx.Response.Headers;
    headers.CacheControl = "no-store";
    headers.ContentSecurityPolicy = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'";
    headers.XContentTypeOptions = "nosniff";
    headers.XFrameOptions = "DENY";
    headers["Referrer-Policy"] = "no-referrer";
    headers["Cross-Origin-Resource-Policy"] = "same-origin";
    headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    if (!config.Demo) headers.StrictTransportSecurity = "max-age=31536000";
    if ((req.Path.StartsWithSegments("/api") || req.Path == "/auth/logout") &&
        (req.Headers["Sec-Fetch-Site"] == "cross-site" ||
        (req.Headers.Origin.Count > 0 && req.Headers.Origin.ToString() != config.Origin && req.Headers.Origin.ToString() != "null")))
    {
        ctx.Response.StatusCode = 403;
        return;
    }
    try { await next(); }
    catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested) { }
    catch (Exception ex)
    {
        log.LogError("Request failed. Class {Type}", ex.GetType().Name);
        if (ctx.Response.HasStarted) { ctx.Abort(); return; }
        ctx.Response.StatusCode = 500;
        await ctx.Response.WriteAsJsonAsync(new { error = "unavailable", message = "Não foi possível concluir a operação." });
    }
});
var types = new FileExtensionContentTypeProvider();
types.Mappings[".wasm"] = "application/wasm";
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = types });
app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();

app.MapGet("/", () => Results.File(index, "text/html; charset=utf-8"));
app.MapGet("/healthz", () => Results.Json(new { status = "ready", version = "3.0.6" }));
app.MapGet("/api/session", (HttpContext ctx) =>
{
    var authenticated = ctx.User.Identity?.IsAuthenticated == true;
    return Results.Json(new
    {
        authenticated, demo = config.Demo, organization = authenticated || config.Demo ? config.Organization : "",
        user = authenticated ? ctx.User.Identity?.Name ?? "Leitor" : "",
        reports = authenticated ? config.Reports : Array.Empty<ReportInfo>()
    });
});
app.MapGet("/auth/login", async (HttpContext ctx) =>
{
    if (!config.Demo)
    {
        await ctx.ChallengeAsync(Identity.Oidc, new AuthenticationProperties { RedirectUri = "/" });
        return;
    }
    await ctx.SignInAsync(Identity.Cookie, new ClaimsPrincipal(new ClaimsIdentity(
        [new Claim(ClaimTypes.Name, "Alice Abbott")], Identity.Cookie)));
    ctx.Response.Redirect("/");
}).RequireRateLimiting("sign-in");

app.MapPost("/auth/logout", async (HttpContext ctx) =>
{
    if (ctx.Request.Headers["X-J365-Request"] != "1") return Results.StatusCode(403);
    await ctx.SignOutAsync(Identity.Cookie);
    return Results.NoContent();
});

static IResult Error(int status, string code, string message) => Results.Json(new { error = code, message }, statusCode: status);
app.MapGet("/api/reports/{id}", async (string id, HttpContext ctx) =>
{
    if (ctx.User.Identity?.IsAuthenticated != true) return Error(401, "unauthorized", "Entre para consultar o relatório.");
    if (ctx.Request.Headers["X-J365-Request"] != "1") return Error(403, "forbidden", "Solicitação inválida.");
    if (!config.Reports.Any(r => r.Id == id)) return Error(404, "unknown", "Relatório indisponível.");
    var timer = Stopwatch.StartNew();
    using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted);
    deadline.CancelAfter(TimeSpan.FromSeconds(90));
    try
    {
        IGraph graph;
        if (config.Demo) graph = new DemoGraph();
        else
        {
            var token = await ctx.GetTokenAsync(Identity.Cookie, "access_token");
            if (string.IsNullOrEmpty(token)) return Error(401, "expired", "Entre novamente.");
            graph = new Graph(ctx.RequestServices.GetRequiredService<IHttpClientFactory>().CreateClient("graph"), token);
        }
        var report = await Catalog.RunAsync(id, graph, deadline.Token);
        var notes = report.Notes?.ToList() ?? [];
        if (graph is Graph { Partial: true }) notes.Insert(0, "Leitura parcial. O limite de páginas ou registros foi atingido. Os indicadores correspondem apenas aos registros recebidos.");
        log.LogInformation("Report {Id} completed in {Ms}ms, partial={Partial}", id, timer.ElapsedMilliseconds, graph is Graph { Partial: true });
        return Results.Json(new { report.Metrics, report.Columns, report.Rows, notes, generatedAt = DateTimeOffset.UtcNow });
    }
    catch (PortalError error)
    {
        if (error.Status == 401) await ctx.SignOutAsync(Identity.Cookie);
        log.LogWarning("Report {Id} returned {Status}", id, error.Status);
        return Error(error.Status, error.Code, error.Message);
    }
    catch (OperationCanceledException) when (!ctx.RequestAborted.IsCancellationRequested)
    {
        return Error(504, "timeout", "A consulta demorou mais que o previsto. Tente novamente.");
    }
    catch (Exception ex) when (ex is HttpRequestException or JsonException or InvalidDataException or IOException or FormatException)
    {
        return Error(502, "graph_error", "O serviço não retornou o relatório esperado. Confira a disponibilidade e as permissões.");
    }
}).RequireRateLimiting("reports");
log.LogInformation("Jornada365 3.0.6 {Mode} {Origin}", config.Demo ? "DEMO" : "ENTRA", config.Origin);
await app.RunAsync();
