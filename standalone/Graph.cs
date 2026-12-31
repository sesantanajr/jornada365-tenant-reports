using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace Jornada365;

public sealed class PortalError(int status, string code, string message) : Exception(message)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}

public sealed class Graph(HttpClient client, string accessToken, int rowLimit = 50_000) : IGraph
{
    private static readonly Uri Root = new("https://graph.microsoft.com/");
    private const int MaxPages = 150;
    private int remainingBytes = 48 * 1024 * 1024;
    public bool Partial { get; private set; }

    private static PortalError BadData() => new(502, "graph_response", "A Microsoft não retornou dados utilizáveis para este relatório.");

    // The only paths are catalog constants and nextLink values from Graph itself.
    private static Uri Resolve(string path)
    {
        if (!Uri.TryCreate(Root, path, out var uri) || uri.Scheme != "https" || uri.Host != Root.Host ||
            !uri.IsDefaultPort || uri.UserInfo.Length != 0 || uri.Fragment.Length != 0 ||
            !uri.AbsolutePath.StartsWith("/v1.0/", StringComparison.Ordinal))
            throw BadData();
        return uri;
    }

    private async Task<byte[]> ReadAsync(string path, bool csv, CancellationToken ct)
    {
        var uri = Resolve(path);
        for (var attempt = 0; ; ++attempt)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, uri);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
            if (!csv) request.Headers.Accept.Add(new("application/json"));
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            if (response.StatusCode is HttpStatusCode.TooManyRequests or HttpStatusCode.ServiceUnavailable)
            {
                var retry = response.Headers.RetryAfter;
                var delay = retry?.Delta ?? (retry?.Date - DateTimeOffset.UtcNow) ?? TimeSpan.FromSeconds(2);
                if (attempt > 0 || delay.TotalSeconds > 8)
                    throw new PortalError(429, "graph_busy", "A Microsoft limitou as consultas. Tente novamente em alguns instantes.");
                await Task.Delay(delay > TimeSpan.Zero ? delay : TimeSpan.Zero, ct);
                continue;
            }
            if (response.StatusCode == HttpStatusCode.Unauthorized)
                throw new PortalError(401, "expired", "A sessão da Microsoft expirou. Entre novamente.");
            if (response.StatusCode == HttpStatusCode.Forbidden)
                throw new PortalError(403, "forbidden", "Confira a função do leitor, as permissões delegadas e a licença deste serviço.");
            if (!response.IsSuccessStatusCode) throw BadData();
            var limit = Math.Min(remainingBytes, csv ? 262144 : 12 * 1024 * 1024);
            if (response.Content.Headers.ContentLength > limit) throw BadData();
            await using var source = await response.Content.ReadAsStreamAsync(ct);
            using var result = new MemoryStream();
            var buffer = new byte[32768];
            int read;
            while ((read = await source.ReadAsync(buffer, ct)) > 0)
            {
                if (read + result.Length > limit) throw BadData();
                result.Write(buffer, 0, read);
            }
            remainingBytes -= checked((int)result.Length);
            return result.ToArray();
        }
    }

    public async Task<JsonElement> GetAsync(string relativePath, CancellationToken ct)
    {
        using var doc = JsonDocument.Parse(await ReadAsync(relativePath, false, ct));
        if (doc.RootElement.ValueKind != JsonValueKind.Object) throw BadData();
        return doc.RootElement.Clone();
    }

    public async Task<string> CsvAsync(string relativePath, CancellationToken ct) =>
        System.Text.Encoding.UTF8.GetString(await ReadAsync(relativePath, true, ct)).TrimStart('\uFEFF');

    public async Task<IReadOnlyList<JsonElement>> ListAsync(string relativePath, CancellationToken ct)
    {
        var output = new List<JsonElement>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var path = relativePath;
        var collection = Resolve(path).AbsolutePath;
        while (true)
        {
            if (!seen.Add(path) || Resolve(path).AbsolutePath != collection) throw BadData();
            var page = await GetAsync(path, ct);
            if (!page.TryGetProperty("value", out var rows) || rows.ValueKind != JsonValueKind.Array) throw BadData();
            foreach (var row in rows.EnumerateArray())
            {
                if (row.ValueKind != JsonValueKind.Object) throw BadData();
                if (output.Count >= rowLimit) { Partial = true; return output; }
                output.Add(row);
            }
            if (!page.TryGetProperty("@odata.nextLink", out var next) || next.ValueKind == JsonValueKind.Null) break;
            if (next.ValueKind != JsonValueKind.String || string.IsNullOrEmpty(next.GetString())) throw BadData();
            if (output.Count >= rowLimit || seen.Count >= MaxPages) { Partial = true; break; }
            path = next.GetString()!;
        }
        return output;
    }
}
