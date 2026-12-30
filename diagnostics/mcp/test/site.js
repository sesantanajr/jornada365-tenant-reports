import { createServer } from 'node:http';

/**
 * A small site on this machine. Each route answers [status, body, headers]; every request is kept.
 * A route that returns nothing leaves the visitor waiting until close().
 */
export async function site(routes) {
  const requests = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
    const path = req.url.split('?')[0];
    const route = routes[req.url] ?? routes[path] ?? [404, '<h1>Não encontrado</h1>', { 'content-type': 'text/html' }];
    const answer = typeof route === 'function' ? route(req) : route;
    if (!answer) return;
    const [status, body, headers] = answer;
    res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/html' : 'application/json', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}

export const ability = (name) => `/wp-json/wp-abilities/v1/abilities/jornada365-diagnostics/${name}/run`;
export const PASSWORD = 'abcd EFGH ijkl MNOP qrst UVWX';

/** Evidence with invented data, in the shape the WordPress plugin gives. */
export function evidence(changes = {}) {
  const run = { run: 'aaaaaaaaaaaa', report: 'users', label: 'Usuários', outcome: 'crash', code: 'memory', seconds: 41, steps: 3, pages: 38, rows: null, calls: 38, throttled: 0, failed_calls: 0, work_ms: 41000, calls_ms: 30000, peak_mb: 126, version: '2.1.0', started_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:00:41Z' };
  return {
    schema: 'jornada365/evidence@1', generated_at: '2026-12-20T13:00:00Z', period_days: 7, collector: { version: '1.0.0', days_kept: 14 },
    site: { wordpress: '7.1.4', php: '8.3.10', memory_limit: '128M', max_execution_time: 30, database: '8.0.40', server: 'LiteSpeed', plugins: [{ name: 'Tenant Jornada365', version: '2.1.0', update: '' }] },
    portal: { version: '2.1.0', active: true, announces_events: true, tenants: { active: 2 }, maintenance: { last_cron: '2026-12-20T03:00:00Z' } },
    health: [{ id: 'memory', label: 'Memória do PHP', status: 'warning', value: '128M', advice: 'Aumente para 512M.' }, { id: 'php', label: 'Versão do PHP', status: 'good', value: '8.3.10', advice: '' }],
    reports: [{ report: 'users', label: 'Usuários', runs: 1, done: 0, error: 0, crash: 1, abandoned: 0, running: 0, median_s: null, p95_s: null, max_rows: null, max_peak_mb: 126, throttled: 0, last_failure: { outcome: 'crash', code: 'memory', at: '2026-12-20T12:00:41Z' } }],
    runs: [run],
    failures: [{ kind: 'job', name: 'users', label: 'Usuários', code: 'interrompido memory', hits: 1, first_at: '2026-12-20T12:00:41Z', last_at: '2026-12-20T12:00:41Z', meaning: 'O PHP ficou sem memória durante o relatório.', advice: 'Aumente o memory_limit.', detail: { memory_limit: '128M' } }],
    microsoft: [{ call: 'GET graph /v1.0/users', calls: 38, avg_ms: 790, max_ms: 1900, throttled: 0, failed: 0, answers: { 200: 38 }, source: 'includes/reports/class-identity.php:40' }],
    php_log: [], audit: { counts: [{ action: 'login_error', count: 3, last_at: '2026-12-20T11:00:00Z', unverified: true }], recent: [{ at: '2026-12-20T11:00:00Z', action: 'login_error', organization: 'org-1a2b3c4d', code: 'AADSTS50105' }] },
    privacy: 'Sem nomes, e-mails ou senhas.',
    ...changes,
  };
}
