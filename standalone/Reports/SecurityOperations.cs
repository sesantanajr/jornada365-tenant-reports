namespace Jornada365;

public static partial class Catalog
{
    private sealed class Activity
    {
        public int Success, Failure, Timeout, Other;
        public DateTimeOffset Last;
        public int Issues => Failure + Timeout;
        public int Total => Success + Issues + Other;
    }

    private static async Task<ReportData> Changes(IGraph graph, CancellationToken ct)
    {
        var end = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        var start = end.AddHours(-24);
        var range = Uri.EscapeDataString($"activityDateTime ge {Utc(start)} and activityDateTime le {Utc(end)}");
        var activities = new Dictionary<(string? Category, string? Name), Activity>();
        var skipped = 0;
        foreach (var r in await graph.ListAsync("/v1.0/auditLogs/directoryAudits?$top=250&$filter=" + range, ct))
        {
            if (Instant(r, "activityDateTime") is not { } date || date < start || date > end) { skipped++; continue; }
            var key = (Text(r, "category"), Text(r, "activityDisplayName"));
            if (!activities.TryGetValue(key, out var activity)) activities[key] = activity = new();
            switch (Text(r, "result"))
            {
                case "success": activity.Success++; break;
                case "failure": activity.Failure++; break;
                case "timeout": activity.Timeout++; break;
                default: activity.Other++; break;
            }
            if (date > activity.Last) activity.Last = date;
        }
        Table t = new(new("operation", "Operação"), new("category", "Categoria"), new("total", "Eventos", "number"),
            new("success", "Êxitos", "number"), new("failure", "Falhas", "number"), new("timeout", "Tempo limite", "number"),
            new("other", "Outros resultados", "number"), new("rate", "Taxa de falha ou tempo limite", "percent"),
            new("share", "Parcela das ocorrências", "percent"), new("last", "Último evento", "date"));
        var issues = activities.Values.Sum(a => a.Issues);
        var total = activities.Values.Sum(a => a.Total);
        var others = activities.Values.Sum(a => a.Other);
        foreach (var (key, a) in activities.OrderByDescending(k => k.Value.Issues).ThenByDescending(k => k.Value.Total))
        {
            bool known = a.Total > a.Other;
            t.Add(key.Name, key.Category, a.Total, known ? a.Success : null, known ? a.Failure : null, known ? a.Timeout : null, a.Other,
                known ? Percent(a.Issues, a.Total) : null, known ? Percent(a.Issues, issues) : null, Utc(a.Last));
        }

        t.Note($"Período de {Utc(start)} a {Utc(end)}. A taxa usa os eventos da operação. A parcela usa todas as falhas e tempos limite registrados.");
        if (issues > 0) t.Note("Investigue primeiro a operação com mais ocorrências. Confira horário e motivo na auditoria do Entra antes de repetir a ação.");
        if (skipped > 0) t.Note($"{skipped} evento(s) sem data válida no período foram excluídos. As contagens são parciais.");
        if (others > 0) t.Note($"{others} evento(s) não tinham resultado classificável. Eles permanecem na coluna Outros resultados.");
        bool noDates = total == 0 && skipped > 0;
        bool noResults = noDates || total > 0 && others == total;
        return t.Finish(new("Eventos válidos", noDates ? null : total),
            Attention("Falhas", noResults ? null : activities.Values.Sum(a => a.Failure)),
            Attention("Tempo limite", noResults ? null : activities.Values.Sum(a => a.Timeout)),
            new("Taxa observada", noResults ? null : Percent(issues, total), "%"));
    }

    private static async Task<ReportData> Defender(IGraph graph, CancellationToken ct)
    {
        var since = Utc(DateTimeOffset.UtcNow.AddDays(-7));
        var filter = Uri.EscapeDataString("createdDateTime ge " + since);
        Table t = new(new("id", "Incidente"), new("title", "Título"), new("severity", "Severidade"), new("status", "Estado"),
            new("classification", "Classificação"), new("created", "Criação", "date"), new("updated", "Última edição", "date"))
            { EnumColumns = ["severity", "status", "classification"] };
        foreach (var r in await graph.ListAsync("/v1.0/security/incidents?$top=50&$filter=" + filter, ct))
            t.Add(Text(r, "id"), Text(r, "displayName"), Text(r, "severity"), Text(r, "status"),
                Text(r, "classification"), Date(r, "createdDateTime"), Date(r, "lastUpdateDateTime"));
        t.Note($"Inclui incidentes criados desde {since}. Incidentes abertos antes desse período podem continuar em investigação.");
        return t.Finish(new("Incidentes", t.Rows.Count), new("Ativos", t.Is("status", "active")),
            Attention("Severidade alta", t.Is("severity", "high")), new("Resolvidos", t.Is("status", "resolved")));
    }

    private static async Task<ReportData> SecureScore(IGraph graph, CancellationToken ct)
    {
        // Read one snapshot only. Following the nextLink would load the entire history.
        var response = await graph.GetAsync("/v1.0/security/secureScores?$top=1", ct);
        var values = Items(response, "value") ?? throw new InvalidDataException("Retorno de pontuação inválido.");
        var snapshot = values.FirstOrDefault();
        var controls = Items(snapshot, "controlScores");
        var score = Number(snapshot, "currentScore");
        var maximum = Number(snapshot, "maxScore");
        var percent = Percent(score, maximum);
        Table t = new(new("name", "Controle"), new("category", "Categoria"), new("points", "Pontos", "number"),
            new("date", "Referência", "date")) { EnumColumns = ["category"] };
        foreach (var r in controls ?? [])
            t.Add(Text(r, "controlName"), Text(r, "controlCategory"), Number(r, "score"), Date(snapshot, "createdDateTime"));
        if (percent is null) t.Note("Não há pontuação válida com máximo positivo para calcular a taxa.");
        if (controls is null) t.Note("A Microsoft não informou os controles do período.");
        t.Note("A pontuação é uma medida de adoção de controles da Microsoft. Ela não representa probabilidade de incidente.");
        return t.Finish(new("Pontuação", percent, "%"), new("Pontos obtidos", score),
            new("Pontos possíveis", maximum), new("Controles recebidos", controls?.Length));
    }

    private static async Task<ReportData> Health(IGraph graph, CancellationToken ct)
    {
        Table t = new(new("service", "Serviço"), new("status", "Estado"), new("id", "Identificador")) { EnumColumns = ["status"] };
        foreach (var r in await graph.ListAsync("/v1.0/admin/serviceAnnouncement/healthOverviews", ct))
            t.Add(Text(r, "service"), Text(r, "status"), Text(r, "id"));
        t.Note("A Microsoft pode classificar um serviço como em manutenção ou em recuperação. Esses estados não entram na contagem de interrupções.");
        return t.Finish(new("Serviços", t.Rows.Count), new("Operacionais", t.Is("status", "serviceOperational")),
            Attention("Degradação", t.Is("status", "serviceDegradation")), Attention("Interrupção", t.Is("status", "serviceInterruption"), "danger"));
    }
}
