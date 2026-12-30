import fs from 'node:fs/promises';
import path from 'node:path';
import { evidenceText, megabytes, reason, seconds, table, when } from './report.js';

const NAME = /^evidencias-\d{4}-\d{2}-\d{2}-\d{6}\.json$/;

/**
 * Saves the evidence next to a version for people. Existing files are never replaced. Without the
 * diagnosis of the site the name is another one, because there is nothing to compare in it.
 */
export async function save(folder, evidence, now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  const name = (d) => `${evidence.schema ? 'evidencias' : 'verificacao'}-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  const write = (file, text) => fs.writeFile(file, text, { flag: 'wx', mode: 0o600 });
  await fs.mkdir(folder, { recursive: true });
  // The name of this second may be taken by another collection: use the next free one.
  for (let ahead = 0; ; ahead++) {
    const base = path.join(folder, name(new Date(now.getTime() + ahead * 1000)));
    const saved = { json: `${base}.json`, markdown: `${base}.md` };
    let made = false;
    try {
      await write(saved.json, `${JSON.stringify(evidence, null, 2)}\n`);
      made = true;
      await write(saved.markdown, evidenceText(evidence));
      return saved;
    } catch (error) {
      if (made) await fs.rm(saved.json, { force: true });
      if (error.code !== 'EEXIST' || ahead >= 60) throw error;
    }
  }
}

/** Names of the saved files, the newest first. */
export async function saved(folder) {
  const names = await fs.readdir(folder).catch(() => []);
  return names.filter((n) => NAME.test(n)).sort().reverse();
}

/** Opens one file by its name. A path is refused: only the evidence folder is read. */
export async function open(folder, name) {
  if (!NAME.test(name)) throw new Error(`"${name}" não é um arquivo de evidências. Informe só o nome, por exemplo evidencias-2026-12-29-143000.json.`);
  const text = await fs.readFile(path.join(folder, name), 'utf8').catch(() => { throw new Error(`Não encontrei ${name} em ${folder}.`); });
  const data = JSON.parse(text);
  if (data.schema !== 'jornada365/evidence@1') throw new Error(`${name} não tem o diagnóstico do site, só a verificação externa. Colete de novo com o acesso configurado.`);
  return data;
}

/**
 * What changed after the first collection. The periods of two collections overlap, so counting is
 * not enough: a failure is over when it did not happen again, and times come from the new runs only.
 */
export function compare(one, two) {
  const [before, after] = one.generated_at <= two.generated_at ? [one, two] : [two, one];
  const since = before.generated_at;
  const id = (f) => `${f.kind}|${f.name}|${f.code}`;
  const [was, is] = [before, after].map((e) => new Set((e.failures ?? []).map(id)));

  const runs = (after.runs ?? []).filter((r) => r.started_at > since);
  const states = ['NOVA', 'CONTINUA', 'sem teste: relatório não gerado de novo', 'não voltou'];
  const over = (f) => (f.kind === 'job' && !runs.some((r) => r.report === f.name) ? 2 : 3);
  const failures = [
    ...(after.failures ?? []).map((f) => [f.last_at <= since ? over(f) : was.has(id(f)) ? 1 : 0, f]),
    ...(before.failures ?? []).filter((f) => !is.has(id(f))).map((f) => [over(f), f]),
  ].sort((a, b) => a[0] - b[0]).map(([state, f]) => [states[state], f.meaning || f.code, `${f.label ?? f.name} · ${reason(f.code)}`, when(f.last_at)]);

  const old = new Map((before.reports ?? []).map((r) => [r.report, r]));
  const reports = [...new Set(runs.map((r) => r.report))].map((name) => {
    const now = runs.filter((r) => r.report === name);
    const done = now.filter((r) => r.outcome === 'done').map((r) => r.seconds).sort((a, b) => a - b);
    const o = old.get(name);
    return [
      now[0].label ?? name,
      `${seconds(o?.median_s)} → ${seconds(done[Math.floor(done.length / 2)])}`,
      `${megabytes(o?.max_peak_mb)} → ${megabytes(Math.max(...now.map((r) => r.peak_mb ?? 0)))}`,
      `${o ? `${o.error + o.crash} de ${o.runs}` : '—'} → ${now.filter((r) => ['error', 'crash'].includes(r.outcome)).length} de ${now.length}`,
    ];
  });

  const checks = new Map((before.health ?? []).map((c) => [c.id, c]));
  const health = (after.health ?? []).map((c) => [checks.get(c.id), c]).filter(([a, b]) => a && a.status !== b.status).map(([a, b]) => [b.label, a.value, b.value]);
  const versions = [['Portal', before.portal?.version, after.portal?.version], ['WordPress', before.site?.wordpress, after.site?.wordpress], ['PHP', before.site?.php, after.site?.php], ['Memória do PHP', before.site?.memory_limit, after.site?.memory_limit]].filter(([, a, b]) => a !== b);

  const part = (title, heads, rows, none) => `### ${title}\n\n${rows.length ? table(heads, rows) : none}`;
  return [
    `Mudanças depois da primeira coleta, de ${when(since)}, até ${when(after.generated_at)}.`,
    part('Versões', ['Item', 'Antes', 'Depois'], versions, 'Sem mudança.'),
    part('Falhas', ['Situação', 'Falha', 'Onde', 'Última vez'], failures, 'Nenhuma falha nas duas coletas.'),
    part('Relatórios gerados desde então', ['Relatório', 'Tempo típico', 'Memória máxima', 'Falhas'], reports, 'Nenhum. Gere de novo os relatórios que falhavam e colete outra vez.'),
    part('Servidor', ['Item', 'Antes', 'Depois'], health, 'Sem mudança.'),
  ].join('\n\n');
}
