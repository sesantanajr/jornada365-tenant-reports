using System.Text.Json;

namespace Jornada365;

public sealed record ReportInfo(string Id, string Area, string Title, string Description, string[] Scopes);
public sealed record Metric(string Label, double? Value, string? Unit = null, string? Tone = null);
public sealed record Column(string Key, string Label, string Type = "text");
public sealed record ReportData(Metric[] Metrics, Column[] Columns, List<Dictionary<string, object?>> Rows, string[]? Notes = null);

public interface IGraph
{
    Task<IReadOnlyList<JsonElement>> ListAsync(string relativePath, CancellationToken ct);
    Task<JsonElement> GetAsync(string relativePath, CancellationToken ct);
    Task<string> CsvAsync(string relativePath, CancellationToken ct);
}
