using System.Globalization;
using Microsoft.VisualBasic.FileIO;

namespace Jornada365;

public static partial class Catalog
{
    private static async Task<ReportData> Copilot(IGraph graph, CancellationToken ct)
    {
        const string path = "/v1.0/copilot/reports/getMicrosoft365CopilotUserCountSummary(period='D28')";
        var csv = await graph.CsvAsync(path, ct);
        try { return ReadCopilot(csv); }
        catch (MalformedLineException) { throw new InvalidDataException("Formato inválido do relatório do Copilot."); }
    }

    private static ReportData ReadCopilot(string csv)
    {
        // v1.0 emits a CSV stream. TextFieldParser handles quoting and embedded commas.
        using var parser = new TextFieldParser(new StringReader(csv.TrimStart('\uFEFF')));
        parser.SetDelimiters(",");
        parser.HasFieldsEnclosedInQuotes = true;
        parser.TrimWhiteSpace = true;
        static string Key(string label) => string.Concat(label.Where(char.IsAsciiLetterOrDigit)).ToLowerInvariant();
        var headers = parser.ReadFields() ?? [];
        Dictionary<string, int> columns = new(StringComparer.Ordinal);
        for (var i = 0; i < headers.Length; ++i)
        {
            var key = Key(headers[i]);
            if (key.Length > 0 && !columns.TryAdd(key, i))
                throw new InvalidDataException("Colunas repetidas no relatório do Copilot.");
        }
        string? Cell(string[] fields, string key) =>
            columns.TryGetValue(key, out var index) && index < fields.Length ? fields[index].Trim() : null;

        string[]? row = null;
        DateOnly? refresh = null;
        while (parser.ReadFields() is { } cells)
        {
            if (Cell(cells, "reportperiod")?.ToUpperInvariant() is not ("28" or "D28")) continue;
            DateOnly? date = DateOnly.TryParseExact(Cell(cells, "reportrefreshdate"), "yyyy-MM-dd",
                CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed) ? parsed : null;
            if (row is not null && (date is null || refresh >= date)) continue;
            refresh = date;
            row = cells;
        }
        Table t = new(new("app", "Aplicativo"), new("enabled", "Habilitados", "number"), new("active", "Ativos", "number"),
            new("inactive", "Sem atividade", "number"), new("rate", "Adoção", "percent"), new("state", "Leitura"));
        if (row is null)
        {
            t.Note("O Graph não forneceu um período de 28 dias. Consulte a disponibilidade do relatório no centro de administração.");
            return t.Finish(new("Habilitados", null), new("Ativos", null), new("Sem atividade", null), new("Adoção", null, "%"));
        }
        if (refresh.HasValue) t.Note($"Janela de 28 dias. Atualização da Microsoft em {refresh.Value:dd/MM/yyyy}.");
        else t.Note("Janela de 28 dias sem data de atualização válida.");
        t.Note("A mesma conta pode aparecer em vários aplicativos. O total geral usa Any App e não a soma das linhas. Zero habilitados impede calcular uma taxa de adoção.");

        (int? Enabled, int? Active, int? Inactive, double? Rate, string State) Read(string key)
        {
            bool invalid = false;
            int? Count(string suffix)
            {
                var value = Cell(row, key + suffix);
                if (string.IsNullOrEmpty(value)) return null;
                if (int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var number)) return number;
                invalid = true;
                return null;
            }
            var enabled = Count("enabledusers");
            var active = Count("activeusers");
            string state = invalid || active > enabled ? "Contagem inconsistente"
                : enabled is null || active is null ? "Contagem ausente"
                : enabled == 0 ? "Sem habilitados" : "Informado";
            return (enabled, active, active <= enabled ? enabled - active : null, Percent(active, enabled), state);
        }
        var overall = Read("anyapp");
        if (overall.State != "Informado") t.Note($"Total geral · {overall.State}. Confira a janela de uso e as licenças do Copilot.");
        string[] products = ["Microsoft Teams", "Word", "PowerPoint", "Outlook", "Excel", "OneNote", "Loop",
            "Copilot Chat", "Edge", "Microsoft 365 Copilot", "Copilot Chat (work)", "Copilot Chat (web)", "Microsoft 365 Copilot Chat"];
        foreach (var app in products)
        {
            var key = Key(app);
            if (!columns.ContainsKey(key + "enabledusers") && !columns.ContainsKey(key + "activeusers")) continue;
            var item = Read(key);
            t.Add(app, item.Enabled, item.Active, item.Inactive, item.Rate, item.State);
        }
        if (t.Rows.Count == 0) t.Note("Nenhuma coluna de aplicativo reconhecida. A ausência de dados não indica ausência de uso.");
        return t.Finish(new("Habilitados", overall.Enabled), new("Ativos", overall.Active),
            new("Sem atividade", overall.Inactive), new("Adoção", overall.Rate, "%"));
    }
}
