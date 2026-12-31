export const areas = {
  overview: 'Visão geral',
  identity: 'Identidades',
  devices: 'Dispositivos',
  security: 'Segurança e IA',
  licensing: 'Licenças e uso',
  directory: 'Diretório',
  services: 'Serviços'
} as const;

export type Area = keyof typeof areas;
export type Info = { id: string; area: Area; title: string; description: string; scopes: string[] };
export type Session = { authenticated: boolean; demo: boolean; organization: string; user: string; reports: Info[] };
export type Value = number | boolean | string | null;
export type Row = Record<string, Value>;
export type Column = { key: string; label: string; type: 'text' | 'number' | 'date' | 'percent' | 'boolean' };
export type Metric = { label: string; value: number | null; unit?: string | null; tone?: 'ok' | 'warn' | 'danger' | 'info' | null };
export type Report = { metrics: Metric[]; columns: Column[]; rows: Row[]; notes: string[] | null; generatedAt: string };

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' });
const instant = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export const formatNumber = (n: number) => number.format(n);
export const missing = (v: Value | undefined) => v == null || v === '';
export const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();

export function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return (/^\d{4}-\d\d-\d\d$/.test(value) ? day : instant).format(date);
}

export function formatValue(v: Value | undefined, column: Column) {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (typeof v === 'number') return formatNumber(v) + (column.type === 'percent' ? '%' : '');
  return column.type === 'date' ? formatDate(v) : v;
}

export function sortable(v: Value | undefined, column: Column) {
  if (v == null || v === '') return null;
  if (typeof v === 'boolean') return Number(v);
  if (column.type === 'date' && typeof v === 'string' && Number.isFinite(Date.parse(v))) return Date.parse(v);
  return v;
}

/** Quote every cell, including headers. Never let text become a formula when opened in a spreadsheet. */
function csvCell(value: Value | undefined): string {
  if (value == null) return '""';
  if (typeof value === 'number') return '"' + String(value).replace('.', ',') + '"';
  if (typeof value === 'boolean') return value ? '"Sim"' : '"Não"';
  const clean = value.replaceAll('\0', '');
  const dangerous = /^(?:[\s\p{Cf}\p{Cc}]*[=+\-@＝＋－＠]|[\t\n\r])/u.test(clean);
  return '"' + (dangerous ? "'" : '') + clean.replaceAll('"', '""') + '"';
}

export function csvParts(columns: Column[], rows: Row[]): string[] {
  const parts = ['\uFEFF', columns.map(c => csvCell(c.label)).join(';') + '\r\n'];
  // Bound the number of Blob parts, even if the user exports a large directory.
  let chunk = '';
  for (const row of rows) {
    chunk += columns.map(c => csvCell(row[c.key])).join(';') + '\r\n';
    if (chunk.length >= 65536) { parts.push(chunk); chunk = ''; }
  }
  if (chunk) parts.push(chunk);
  return parts;
}

export function downloadCsv(id: string, columns: Column[], rows: Row[]) {
  const blob = new Blob(csvParts(columns, rows), { type: 'text/csv;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = 'jornada365-' + id.replace(/[^a-z0-9_-]/gi, '_') + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}

export type Bucket = { key: string; label: string; count: number; color: string };
export type Chart = { column: Column; buckets: Bucket[]; bucketOf: (row: Row) => string; total: number };
export type Filter = { chart: Chart; bucket: Bucket };
const colors = ['indigo', 'teal', 'amber', 'violet', 'cyan', 'slate'];
const unknown = 'missing';

function percentGroup(n: number) {
  if (n < 0) return 'Abaixo de 0%';
  if (n === 0) return '0%';
  if (n < 50) return 'Acima de 0% e abaixo de 50%';
  if (n < 100) return 'De 50% a menos de 100%';
  return n === 100 ? '100%' : 'Acima de 100%';
}

function category(column: Column, row: Row) {
  const v = row[column.key];
  if (v == null || v === '' || (typeof v === 'string' && !v.trim())) return unknown;
  if (column.type === 'percent' && typeof v === 'number') return 'v:' + percentGroup(v);
  if (typeof v === 'string') return 'v:' + v.trim();
  return 'v:' + formatValue(v, column);
}

/** Avoid drawing a chart of names or identifiers, even for a very small tenant. */
function priority(c: Column) {
  const name = normalize(c.key + ' ' + c.label);
  if (c.type === 'boolean') return 2;
  if (c.type === 'percent') return 1;
  if (c.type !== 'text' || /email|e-mail|endereco|principal|displayname|nome|usuario|serial|identificador|(^| )(id|upn|url|name|ip)( |$)/.test(name)) return 0;
  return /estado|status|situacao|risco|risk|tipo|type|origem|source|plataforma|platform|sistema|categoria|severidade|severity|classificacao|licenca|pais|dominio|departamento|department|propriedade|fabricante|modelo|metodo|operacao|resultado|servico|produto|perfil|modalidade|aplicativo|recurso/.test(name) ? 3 : 0;
}

/** A distribution always covers the entire result set. Unread values are their own category. */
export function distributions(columns: Column[], rows: Row[]): Chart[] {
  if (!rows.length) return [];
  const candidates = columns.filter(c => priority(c) > 0).sort((a, b) => priority(b) - priority(a));
  const charts: Chart[] = [];
  const singles: Chart[] = [];
  for (const column of candidates) {
    const bucketOf = (row: Row) => category(column, row);
    const counts = new Map<string, number>();
    let valid = true;
    for (const row of rows) {
      const key = bucketOf(row);
      if (key.length > 64 || key.includes('@') || /^v:https?:/i.test(key)) { valid = false; break; }
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (counts.size > 6) { valid = false; break; }
    }
    if (!valid || (counts.size === 1 && counts.has(unknown))) continue;
    if (column.type === 'text' && counts.size === rows.length) continue;
    const buckets = [...counts].sort(([a, x], [b, y]) => a === unknown ? 1 : b === unknown ? -1 : y - x)
      .map(([key, count], i) => ({
        key, count, label: key === unknown ? 'Não informado' : key.slice(2),
        color: key === unknown ? 'slate' : colors[i]
      }));
    const chart = { column, buckets, bucketOf, total: rows.length };
    (counts.size === 1 ? singles : charts).push(chart);
    if (charts.length === 2) break;
  }
  return charts.concat(singles).slice(0, 2).sort((a, b) => b.buckets.length - a.buckets.length);
}

/** Only compute the remainder for known, disjoint plan states from the organization report. */
export function servicePlans(metrics: Metric[]) {
  const read = (label: string) => metrics.find(m => m.label === label)?.value;
  const total = read('Planos de serviço');
  const enabled = read('Planos habilitados');
  const warning = read('Em aviso');
  if (total == null || enabled == null || warning == null || total <= 0 ||
      enabled < 0 || warning < 0 || enabled + warning > total) return null;
  return { total, buckets: [
    { key: 'enabled', label: 'Habilitados', count: enabled, color: 'teal' },
    { key: 'warning', label: 'Em aviso', count: warning, color: 'amber' },
    { key: 'other', label: 'Outros estados', count: total - enabled - warning, color: 'slate' }
  ] };
}

export function percentage(count: number, total: number) {
  const portion = count * 100 / total;
  if (portion > 0 && portion < 0.1) return '<0,1%';
  if (portion < 100 && portion > 99.9) return '>99,9%';
  return formatNumber(Math.round(portion * 10) / 10) + '%';
}
