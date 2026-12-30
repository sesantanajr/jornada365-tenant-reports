/** Turns the answers of the site into Markdown: tables cost a model far fewer tokens than JSON. */

const KINDS = { job: 'Relatório', graph: 'Microsoft', php: 'PHP', js: 'Tela', request: 'Pedido da tela', cron: 'Tarefa automática' };
const OUTCOMES = { done: 'concluído', error: 'erro', crash: 'interrompido', abandoned: 'abandonado', running: 'em andamento' };
const STATES = { critical: 'CORRIGIR', warning: 'atenção', info: 'informação', good: 'certo' };
const REASONS = { memory: 'faltou memória', time: 'passou do tempo do PHP', killed: 'o servidor encerrou o processo' };

// "revogado" is the word of the portal: a revoked tenant is still there and can be reactivated.
const TENANTS = { active: 'ativos', pending: 'pendentes', blocked: 'bloqueados', revoked: 'revogados' };

export const reason = (code) => REASONS[code] ?? String(code ?? '').replace(/^interrompido (\w+)$/, (all, why) => (REASONS[why] ? `interrompido: ${REASONS[why]}` : all));
const totals = (parts) => parts.map(([name, n]) => `${name} ${n ?? 0}`).join(' · ');
const line = (v) => String(v ?? '').replace(/\s+/g, ' ');
const cell = (v) => line(v).replaceAll('|', '\\|') || '—';
const number = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
export const table = (heads, rows) => [`| ${heads.join(' | ')} |`, `| ${heads.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
export const when = (iso) => { const d = new Date(iso); return iso && !Number.isNaN(+d) ? d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'; };
export const seconds = (s) => (s === null || s === undefined ? '—' : s < 1 ? '< 1 s' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);
export const megabytes = (n) => (n ? `${n} MB` : '—');
const times = (n) => `${n} ${n === 1 ? 'vez' : 'vezes'}`;

/** Checks of the server or from the outside, the ones that need work first. */
export function checksText(checks) {
  const order = ['critical', 'warning', 'info', 'good'];
  const sorted = [...checks].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return table(['Situação', 'Item', 'Encontrado', 'O que fazer'], sorted.map((c) => [STATES[c.status] ?? c.status, c.label, c.value, c.advice]));
}

export function statusText(s) {
  const { portal = {}, site = {}, reports = {}, microsoft = {}, health = {} } = s;
  const n = health.count ?? {};
  const open = reports.runs - reports.done - reports.error - reports.crash - reports.abandoned;
  return [
    `**Portal** ${portal.active ? portal.version : 'inativo'} · WordPress ${site.wordpress} · PHP ${site.php} · memória ${site.memory_limit} · tempo máximo ${site.max_execution_time} s · ${site.server || 'servidor não informado'} · ${site.database}`,
    portal.active && !portal.announces_events ? `O portal ${portal.version} não informa duração, memória e resultado dos relatórios. Isso começa na versão 2.1.0.` : '',
    `**Relatórios em ${s.period_days} dia(s):** ${totals([['gerados', reports.runs], ['concluídos', reports.done], ['com erro', reports.error], ['interrompidos pelo servidor', reports.crash], ['abandonados', reports.abandoned], ['em andamento', open]])}`,
    `**Microsoft:** ${totals([['consultas', microsoft.calls], ['limitadas (429)', microsoft.throttled], ['recusadas ou sem resposta', microsoft.failed]])}`,
    `**Tenants:** ${totals(Object.entries(portal.tenants ?? {}).map(([k, v]) => [TENANTS[k] ?? k, v])) || 'nenhum'}. **Tarefa automática:** ${portal.maintenance?.last_cron ? `última em ${when(portal.maintenance.last_cron)}` : 'nenhuma execução registrada'}.`,
    `**Servidor:** ${totals([['itens certos', n.good], ['para corrigir', n.critical], ['pedem atenção', n.warning]])}`,
    health.attention?.length ? checksText(health.attention) : '',
  ].filter(Boolean).join('\n\n');
}

export function reportsText(reports) {
  if (!reports?.length) return 'Nenhum relatório registrado no período.';
  return table(
    ['Relatório', 'Gerações', 'Concluídas', 'Erros', 'Interrompidas', 'Abandonadas', 'Mediana', '95%', 'Memória máx.', 'Linhas máx.', '429', 'Última falha'],
    reports.map((r) => [r.label, r.runs, r.done, r.error, r.crash, r.abandoned, seconds(r.median_s), seconds(r.p95_s), megabytes(r.max_peak_mb), r.max_rows, r.throttled, r.last_failure ? `${reason(r.last_failure.code)} (${when(r.last_failure.at)})` : '—']),
  );
}

export function runsText(runs) {
  if (!runs?.length) return 'Nenhuma execução com esse filtro.';
  return table(
    ['Início', 'Relatório', 'Resultado', 'Motivo', 'Duração', 'Etapas', 'Páginas', 'Linhas', 'Consultas', '429', 'Tempo na Microsoft', 'Memória', 'Código'],
    runs.map((r) => [when(r.started_at), r.label, OUTCOMES[r.outcome] ?? r.outcome, reason(r.code), seconds(r.seconds), r.steps, r.pages, r.rows, r.calls, r.throttled, `${number(r.calls_ms / 1000)} s de ${number(r.work_ms / 1000)} s`, megabytes(r.peak_mb), r.run]),
  );
}

export function failuresText(failures) {
  if (!failures?.length) return 'Nenhuma falha registrada no período.';
  return failures.map((f, i) => {
    const d = f.detail ?? {};
    const place = [KINDS[f.kind] ?? f.kind, `\`${f.label}\``, reason(f.code), d.source, d.view && `tela ${d.view}`, d.message, d.memory_limit && `memory_limit ${d.memory_limit}`, d.retry_after && `espera pedida: ${d.retry_after} s`, d.request_id && `request-id ${d.request_id}`].filter(Boolean).join(' · ');
    const [first, last] = [when(f.first_at), when(f.last_at)];
    const start = `${i + 1}. `;
    return [
      `${start}**${line(f.meaning || f.code)}** ${times(f.hits)}, ${first === last ? `em ${last}` : `de ${first} a ${last}`}`,
      line(place),
      f.advice && `O que fazer: ${line(f.advice)}`,
    ].filter(Boolean).join(`\n${' '.repeat(start.length)}`);
  }).join('\n');
}

export function logText(entries) {
  return entries?.length ? table(['Erro', 'Onde', 'Mensagem', 'Vezes', 'Última vez'], entries.map((e) => [e.code, e.name, e.message, e.hits, when(e.last_at)])) : 'Nenhum erro do portal no registro do PHP.';
}

export function microsoftText(calls) {
  if (!calls?.length) return 'Nenhuma consulta à Microsoft registrada no período.';
  return table(
    ['Consulta', 'Vezes', 'Média', 'Máxima', '429', 'Recusadas', 'Respostas', 'Origem'],
    calls.map((c) => [c.call, c.calls, `${c.avg_ms} ms`, `${c.max_ms} ms`, c.throttled, c.failed, Object.entries(c.answers ?? {}).map(([k, v]) => `${k} × ${v}`).join(', '), c.source]),
  );
}

export function auditText({ counts = [], recent = [] }) {
  if (!counts.length) return 'Nenhum evento de auditoria no período.';
  const known = new Set(['at', 'action', 'organization', 'unverified']);
  return [
    table(['Evento', 'Vezes', 'Último'], counts.map((c) => [c.action + (c.unverified ? ' (não verificado)' : ''), c.count, when(c.last_at)])),
    recent.length ? table(['Quando', 'Evento', 'Organização', 'Detalhes'], recent.map((e) => [when(e.at), e.action, e.organization, Object.entries(e).filter(([k]) => !known.has(k)).map(([k, v]) => `${k}: ${v}`).join(', ')])) : '',
    '"Não verificado" é um evento que qualquer visitante pode causar antes do login: não prova que alguém do tenant fez algo.',
  ].filter(Boolean).join('\n\n');
}

/** The whole evidence as a document for people. */
export function evidenceText(e) {
  const part = (title, text) => `## ${title}\n\n${text}`;
  return [
    '# Evidências do portal Tenant Jornada365',
    `Coletadas em ${when(e.generated_at)} (fuso ${Intl.DateTimeFormat().resolvedOptions().timeZone}), período de ${e.period_days ?? '—'} dia(s). ${e.privacy ?? ''}`,
    e.note ? part('O que foi relatado', e.note) : '',
    e.problem ? part('Leitura do site', `Não foi possível ler o diagnóstico: ${e.problem}`) : '',
    e.outside?.length ? part('Verificação externa', checksText(e.outside)) : '',
    ...(e.schema ? [
      part('Resumo', statusText(summary(e))),
      part('Falhas', failuresText(e.failures)),
      part('Relatórios', reportsText(e.reports)),
      part('Últimas execuções', runsText(e.runs)),
      part('Consultas à Microsoft', microsoftText(e.microsoft)),
      part('Registro de erros do PHP', logText(e.php_log)),
      part('Auditoria', auditText(e.audit ?? {})),
      part('Servidor', checksText(e.health ?? [])),
      part('Plugins ativos', table(['Plugin', 'Versão', 'Atualização disponível'], (e.site?.plugins ?? []).map((p) => [p.name, p.version, p.update || 'não']))),
    ] : []),
  ].filter(Boolean).join('\n\n') + '\n';
}

/** The evidence in the shape of the status answer. */
export function summary(e) {
  const sum = (rows, key) => (rows ?? []).reduce((total, r) => total + (r[key] ?? 0), 0);
  const count = { critical: 0, warning: 0, good: 0, info: 0 };
  for (const c of e.health ?? []) count[c.status] += 1;
  return {
    ...e,
    reports: Object.fromEntries(['runs', 'done', 'error', 'crash', 'abandoned'].map((k) => [k, sum(e.reports, k)])),
    microsoft: Object.fromEntries(['calls', 'throttled', 'failed'].map((k) => [k, sum(e.microsoft, k)])),
    health: { count, attention: (e.health ?? []).filter((c) => ['critical', 'warning'].includes(c.status)) },
  };
}
