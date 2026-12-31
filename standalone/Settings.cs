namespace Jornada365;

public sealed class Settings
{
    public bool Demo { get; init; }
    public int Port { get; init; }
    public string Origin { get; init; } = "";
    public string Organization { get; init; } = "";
    public string Tenant { get; init; } = "";
    public string Client { get; init; } = "";
    public string Secret { get; init; } = "";
    public HashSet<Guid> Readers { get; init; } = [];
    public ReportInfo[] Reports { get; init; } = [];

    public static Settings Load(bool demo, Func<string, string?> read, IReadOnlyList<ReportInfo> catalog)
    {
        string Required(string key) => !string.IsNullOrWhiteSpace(read(key)) ? read(key)!.Trim() : throw new InvalidOperationException($"Defina {key}.");
        string Id(string key) => Guid.TryParseExact(Required(key), "D", out var value) && value != Guid.Empty
            ? value.ToString("D") : throw new InvalidOperationException($"Revise {key}.");
        if (!int.TryParse(read("J365_PORT") ?? "7355", out int port) || port < 1024 || port > 65535)
            throw new InvalidOperationException("Revise J365_PORT.");
        if (demo) return new Settings { Demo = true, Port = port, Origin = $"http://127.0.0.1:{port}",
            Organization = "Northwind Traders", Reports = catalog.ToArray() };

        var tenant = Id("J365_TENANT_ID");
        if (tenant == "9188040d-6c67-4c5b-b112-36a304b66dad")
            throw new InvalidOperationException("Use um diretório organizacional.");
        var origin = Required("J365_ORIGIN");
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || uri.Scheme != "https" || !uri.IsDefaultPort ||
            uri.HostNameType != UriHostNameType.Dns || !uri.Host.Contains('.') || uri.IsLoopback ||
            !origin.Equals("https://" + uri.IdnHost, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("J365_ORIGIN requer https://portal.exemplo.com sem caminho ou barra final.");
        var reports = (read("J365_REPORTS") ?? "overview").Split(',', StringSplitOptions.TrimEntries).ToHashSet(StringComparer.Ordinal);
        var enabled = catalog.Where(r => reports.Contains(r.Id)).ToArray();
        if (enabled.Length == 0 || enabled.Length != reports.Count) throw new InvalidOperationException("Revise J365_REPORTS.");
        var readers = new HashSet<Guid>();
        foreach (var entry in Required("J365_READERS").Split(',', StringSplitOptions.TrimEntries))
        {
            if (!Guid.TryParseExact(entry, "D", out var user) || user == Guid.Empty)
                throw new InvalidOperationException("J365_READERS exige identificadores de objeto do Entra.");
            readers.Add(user);
        }
        var secretPath = read("J365_CLIENT_SECRET_FILE");
        var secret = string.IsNullOrEmpty(secretPath) ? Required("J365_CLIENT_SECRET") : File.ReadAllText(secretPath).Trim();
        if (secret.Length < 1) throw new InvalidOperationException("Credencial ausente.");
        return new Settings { Port = port, Origin = uri.GetLeftPart(UriPartial.Authority), Organization = Required("J365_ORGANIZATION"),
            Tenant = tenant, Client = Id("J365_CLIENT_ID"), Secret = secret, Readers = readers, Reports = enabled };
    }

    public bool Accepts(string? tid, string? oid) => !Demo && Tenant.Equals(tid, StringComparison.OrdinalIgnoreCase)
        && Guid.TryParseExact(oid, "D", out var id) && Readers.Contains(id);
}
