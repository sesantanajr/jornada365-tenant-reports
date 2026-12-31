import { areas, type Column, type Info, type Metric, type Report, type Session } from './model';

const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown): x is string => typeof x === 'string';
const texts = (x: unknown): x is string[] => Array.isArray(x) && x.every(text);
const numeric = (x: unknown) => typeof x === 'number' && Number.isFinite(x);

function isInfo(v: unknown): v is Info {
  return record(v) && text(v.id) && /^[\w-]+$/.test(v.id) && text(v.title) && text(v.description)
    && text(v.area) && Object.hasOwn(areas, v.area) && texts(v.scopes);
}

function isMetric(v: unknown): v is Metric {
  return record(v) && text(v.label) && (v.value === null || numeric(v.value))
    && (v.unit == null || text(v.unit)) && (v.tone == null || text(v.tone));
}

function isColumn(v: unknown): v is Column {
  return record(v) && text(v.key) && text(v.label) && text(v.type)
    && ['number', 'date', 'percent', 'boolean', 'text'].includes(v.type);
}

function isReport(v: unknown): v is Report {
  return record(v) && text(v.generatedAt) && Array.isArray(v.columns) && v.columns.every(isColumn)
    && Array.isArray(v.metrics) && v.metrics.every(isMetric) && (v.notes == null || texts(v.notes))
    && Array.isArray(v.rows) && v.rows.every(row => record(row)
      && Object.values(row).every(x => x === null || text(x) || typeof x === 'boolean' || numeric(x)));
}

const messages: Record<number, string> = {
  401: 'Sua sessão terminou. Entre novamente para continuar.',
  403: 'Sua conta não tem permissão para esta consulta. Confira as permissões com a administração da organização.',
  404: 'O relatório solicitado não foi encontrado.',
  429: 'O limite de consultas foi atingido. Aguarde alguns instantes e tente novamente.',
  502: 'A consulta ao Microsoft Graph não pôde ser concluída.',
  503: 'O serviço está temporariamente indisponível.',
  504: 'A consulta excedeu o tempo de espera. Tente novamente em alguns instantes.'
};

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message?: string) {
    super(message || messages[status] || 'Não foi possível concluir a consulta. Tente novamente.');
    this.status = status;
  }
}

export function errorText(err: unknown) {
  return err instanceof ApiError ? err.message : 'Não foi possível acessar o portal. Verifique a conexão e tente novamente.';
}

async function request(url: string, signal?: AbortSignal, method = 'GET'): Promise<unknown> {
  const response = await fetch(url, {
    method, signal, credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: { Accept: 'application/json', 'X-J365-Request': '1' }
  });
  if (response.status === 204) return null;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = record(data) && text(data.message) && data.message.length <= 450 ? data.message : undefined;
    throw new ApiError(response.status, message);
  }
  return data;
}

const invalid = () => new ApiError(0, 'O portal recebeu uma resposta incompleta. Tente carregar os dados novamente.');

export async function readSession(signal: AbortSignal): Promise<Session> {
  const data = await request('/api/session', signal);
  if (!record(data) || typeof data.authenticated !== 'boolean') throw invalid();
  const reports: unknown = data.reports ?? [];
  if (!Array.isArray(reports) || !reports.every(isInfo)) throw invalid();
  return {
    authenticated: data.authenticated, demo: data.demo === true,
    organization: text(data.organization) ? data.organization : '',
    user: text(data.user) ? data.user : '', reports
  };
}

export async function readReport(id: string, signal: AbortSignal): Promise<Report> {
  const data = await request('/api/reports/' + encodeURIComponent(id), signal);
  if (!isReport(data)) throw invalid();
  return data;
}

export async function logout() {
  await request('/auth/logout', undefined, 'POST');
}
