using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.AspNetCore.DataProtection;
using System.Globalization;
using System.Security.Claims;

namespace Jornada365;

// Tokens stay in a bounded, expiring server cache. No session survives process termination.
public sealed class TicketCache : ITicketStore, IDisposable
{
    private readonly MemoryCache tickets = new(new MemoryCacheOptions { SizeLimit = 1024 });
    public async Task<string> StoreAsync(AuthenticationTicket ticket)
    {
        var key = Guid.NewGuid().ToString("N");
        await RenewAsync(key, ticket);
        return key;
    }
    public Task RenewAsync(string key, AuthenticationTicket ticket)
    {
        var until = ticket.Properties.ExpiresUtc ?? DateTimeOffset.UtcNow.AddMinutes(30);
        tickets.Set(key, ticket, new MemoryCacheEntryOptions().SetSize(1).SetAbsoluteExpiration(until));
        return Task.CompletedTask;
    }
    public Task<AuthenticationTicket?> RetrieveAsync(string key) => Task.FromResult(tickets.Get<AuthenticationTicket>(key));
    public Task RemoveAsync(string key) { tickets.Remove(key); return Task.CompletedTask; }
    public void Dispose() => tickets.Dispose();
}

public static class Identity
{
    public const string Cookie = CookieAuthenticationDefaults.AuthenticationScheme;
    public const string Oidc = OpenIdConnectDefaults.AuthenticationScheme;
    public static void AddIdentity(this IServiceCollection services, Settings config)
    {
        services.AddDataProtection().UseEphemeralDataProtectionProvider();
        services.AddSingleton<TicketCache>();
        services.AddOptions<CookieAuthenticationOptions>(Cookie).Configure<TicketCache>((options, store) => options.SessionStore = store);
        services.AddAuthentication(Cookie).AddCookie(Cookie, options =>
        {
            options.Cookie.Name = "__Host-Jornada365";
            options.Cookie.HttpOnly = true;
            options.Cookie.Path = "/";
            options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
            options.Cookie.SameSite = SameSiteMode.Lax;
            options.ExpireTimeSpan = TimeSpan.FromMinutes(30);
            options.SlidingExpiration = false;
        }).AddOpenIdConnect(Oidc, options =>
        {
            options.Authority = "https://login.microsoftonline.com/" + config.Tenant + "/v2.0";
            options.ClientId = config.Client;
            options.ClientSecret = config.Secret;
            options.SignInScheme = Cookie;
            options.MapInboundClaims = false;
            options.ResponseType = "code";
            options.UsePkce = true;
            options.RequireHttpsMetadata = true;
            options.CallbackPath = "/signin-oidc";
            options.SaveTokens = true;
            options.TokenValidationParameters.ValidateIssuer = true;
            options.TokenValidationParameters.ValidIssuer = options.Authority;
            options.TokenValidationParameters.ValidateAudience = true;
            options.TokenValidationParameters.NameClaimType = "name";
            options.Scope.Clear();
            options.Scope.Add("openid");
            options.Scope.Add("profile");
            foreach (var scope in config.Reports.SelectMany(r => r.Scopes).Distinct())
                options.Scope.Add("https://graph.microsoft.com/" + scope);
            options.Events.OnTokenValidated = ctx =>
            {
                if (!config.Accepts(ctx.Principal?.FindFirstValue("tid"), ctx.Principal?.FindFirstValue("oid")))
                    ctx.Fail("Leitor sem acesso.");
                return Task.CompletedTask;
            };
            options.Events.OnTicketReceived = ctx =>
            {
                var props = ctx.Properties;
                var token = props?.GetTokenValue("access_token");
                if (props == null || string.IsNullOrEmpty(token) ||
                    !DateTimeOffset.TryParse(props.GetTokenValue("expires_at"), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var expiry) ||
                    expiry <= DateTimeOffset.UtcNow.AddMinutes(1))
                {
                    ctx.Fail("Sessão não disponível.");
                    return Task.CompletedTask;
                }
                props.StoreTokens([new AuthenticationToken { Name = "access_token", Value = token }]);
                props.ExpiresUtc = new[] { DateTimeOffset.UtcNow.AddMinutes(30), expiry.AddSeconds(-30) }.Min();
                props.IsPersistent = false;
                return Task.CompletedTask;
            };
            options.Events.OnRemoteFailure = ctx =>
            {
                ctx.HandleResponse();
                ctx.Response.Redirect("/?login=failed");
                return Task.CompletedTask;
            };
        });
    }
}
