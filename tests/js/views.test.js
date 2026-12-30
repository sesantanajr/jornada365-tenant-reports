/** Every screen with what the reports of the plugin really deliver, for the fictional organizations of tests/php/tenant.php. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { boot, wait, text, answer, dom, PLUGIN, unzip } = require('./portal.js');

const [PHP, ...PHP_OPTIONS] = (process.env.J365TP_PHP || 'php').split(' '); // "php -c other.ini"
const folders = {};
/** Runs the reports once for each organization. */
function payloads(scenario, mark = '') {
  const key = scenario + mark;
  if (!folders[key]) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'j365tp-'));
    execFileSync(PHP, [...PHP_OPTIONS, path.join(__dirname, '../php/payloads.php'), folder, scenario, mark], { stdio: ['ignore', 'pipe', 'inherit'] });
    folders[key] = folder;
  }
  return folders[key];
}
process.on('exit', () => { for (const folder of Object.values(folders)) fs.rmSync(folder, { recursive: true, force: true }); });

/** Every event the plugin writes for a tenant, with the names of its details, read from the PHP code. */
const EVENTS = new Map([['admin_tenant_revoke', []], ['admin_tenant_activate', []], ['admin_tenant_clear_cache', []], ['admin_tenant_delete', []], ['report_discard', ['report']]]);
(function collect(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) { collect(file); continue; }
    if (!file.endsWith('.php')) continue;
    for (const [, first, rest] of fs.readFileSync(file, 'utf8').matchAll(/Audit::log\( (.+?), (.+)\);/g)) {
      if (rest.startsWith("''")) continue; // without a tenant: only the WordPress panel shows it
      for (const [, code] of first.matchAll(/'([a-z_]{5,})'/g)) {
        if (code !== 'admin_tenant_') EVENTS.set(code, [...new Set([...(EVENTS.get(code) || []), ...[...rest.matchAll(/'(\w+)' +=>/g)].map((m) => m[1])])]);
      }
    }
  }
})(path.join(__dirname, '../../wordpress/jornada365-tenant-portal/includes'));
EVENTS.set('report_error', ['report', 'kind', 'status', 'code', 'class', 'where']);
EVENTS.set('allowlist_add', ['tenant_id', 'app_name', 'publisher', 'platform', 'match_type', 'notes', 'created_by', 'created_at', 'id']);
const audit = () => ({
  rows: [...EVENTS].map(([action, details], i) => ({ ts: '2026-12-29 10:00:00', action, actor: ['you', 'other', 'system'][i % 3], details: Object.fromEntries(details.map((key) => [key, key === 'report' ? 'identity' : key === 'cap' ? 'intune' : 'X1'])) })),
  actions: [...EVENTS.keys()], nextCursor: null,
});

/** The analysis engine, as the web server delivers it. */
const ENGINE = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
const engine = () => ({ ok: true, status: 200, arrayBuffer: async () => ENGINE.buffer.slice(ENGINE.byteOffset, ENGINE.byteOffset + ENGINE.byteLength) });

/** The REST API, with every report ready. */
function server(folder) {
  const ready = new Map();
  return async (url, init = {}) => {
    if (/\.wasm(\?|$)/.test(String(url))) return engine();
    const route = String(url).split('/j365tp/v1/')[1];
    const start = route.match(/^reports\/(\w+)$/);
    if (start) {
      const params = JSON.parse(init.body || '{}').params || {};
      const kind = params.section || (params.counts && 'all') || (params.groupId && 'one');
      const payload = JSON.parse(fs.readFileSync(path.join(folder, start[1] + (kind ? '.' + kind : '') + '.json'), 'utf8'));
      const id = 'job-' + (ready.size + 1);
      ready.set(id, payload);
      return answer(200, { job: { ...(payload._error || { status: 'done', progress: 1, total: 1, message: '' }), job_id: id, type: start[1] } });
    }
    if (/\/result$/.test(route)) return answer(200, ready.get(route.split('/')[1]));
    if (/\/discard$/.test(route)) return answer(200, { discarded: true });
    if (/^audit\b/.test(route)) return answer(200, audit());
    if (/^jobs\b/.test(route)) return answer(200, { jobs: [] });
    if (/^allowlist\b/.test(route)) return answer(200, { rules: [{ id: 1, app_name: '7-Zip', publisher: 'Igor Pavlov', platform: 'windows', match_type: 'contains', notes: '', created_by: 'you', created_at: '2026-12-01 10:00:00' }] });
    if (/^tenant\/logo\b/.test(route)) return answer(200, { source: 'none', url: '' });
    if (/^tenant\/identity-score-history\b/.test(route)) return answer(200, { enabled: false, months: 0 });
    if (/^actions\b/.test(route)) return answer(200, { scope: 'roles', caps: {} });
    return answer(404, { code: 'rest_no_route', message: 'unexpected: ' + route });
  };
}
const REPORT_VIEWS = ['overview', 'identity', 'inactive', 'mfa', 'guests', 'privileged', 'risk', 'devices', 'devicescore', 'apps', 'managed_apps', 'ca', 'authpolicies', 'appsec', 'securescore', 'identityscore', 'licensing', 'usage', 'mailboxes', 'storage', 'storage:sharepoint', 'audit', 'sync', 'groups', 'domains', 'intune_assignments', 'activity', 'settings', 'posture', 'defender', 'aigov', 'copilot', 'changes', 'health'];
async function show(portal, view) {
  const [name, tab] = view.split(':');
  portal.App.params.storageTab = tab || 'onedrive';
  const panel = portal.views[name]();
  portal.root.replaceChildren(panel);
  for (let i = 0; i < 200; i++) {
    await wait(2);
    if (!panel.querySelector('[aria-busy]') && !panel.querySelector('.loading') && !panel.classList.contains('loading')) break;
  }
  await wait(2);
  return panel;
}
const BROKEN = /undefined|NaN|\[object|Infinity|\bnull\b/;
const shown = (table) => Number(text(table.querySelector('.count')).replace(/[.,\s]/g, '').match(/^\d+/)?.[0] ?? NaN);
/** Opens the first rows of every table and returns what was wrong on the screen. */
async function inspect(portal, view, panel) {
  const wrong = [];
  const look = (where) => {
    const m = text(portal.root).match(new RegExp('.{0,60}(?:' + BROKEN.source + ').{0,40}'));
    if (m) wrong.push(`${view} ${where}: ${m[0]}`);
    for (const s of texts(portal.root)) if (/^(null|undefined|true|false)$/.test(s)) wrong.push(`${view} ${where}: the text "${s}" alone`);
  };
  look('');
  for (const [n, table] of panel.querySelectorAll('.dt').entries()) {
    for (const row of table.querySelectorAll('tbody tr').filter((r) => !r.classList.contains('detail')).slice(0, 12)) {
      row.click();
      await wait();
    }
    look('table ' + (n + 1));
  }
  return wrong;
}

const ADMINISTRATOR = { manageBrand: true, manageAccess: true, manageApps: true, updateTenantApp: true };
for (const [scenario, can] of [['complete', ADMINISTRATOR], ['basic', {}], ['empty', ADMINISTRATOR]]) {
  test(`every screen opens, with details, in an organization that is "${scenario}"`, async () => {
    const portal = boot({ fetch: server(payloads(scenario)) }), wrong = [];
    portal.App.me.user = { ...portal.App.me.user, can };
    for (const view of REPORT_VIEWS) {
      portal.App.cache = {};
      const panel = await show(portal, view);
      const failed = panel.querySelector('.rp-feedback .alert');
      if (failed && scenario !== 'basic') wrong.push(`${view}: ${text(failed)}`);
      wrong.push(...await inspect(portal, view, panel));
    }
    assert.deepEqual(wrong, []);
  });
}

test('the audit names every event and every detail', async () => {
  const portal = boot({ fetch: server(payloads('complete')) });
  const panel = await show(portal, 'audit');
  assert.ok(EVENTS.size > 40, EVENTS.size + ' events found in the code');
  assert.deepEqual([...EVENTS.keys()].filter((code) => !portal.AUDIT_EVENTS[code]), []);
  assert.deepEqual([...new Set([...EVENTS.values()].flat())].filter((key) => !portal.AUDIT_DETAILS[key] && !['tenant_id', 'created_by', 'created_at'].includes(key)), []);
  assert.equal(shown(panel.querySelector('.dt')), EVENTS.size);
  assert.doesNotMatch(text(panel.querySelector('.dt')), /created_by|tenant_id/);
});

test('a number that could not be read is not a button', () => {
  const portal = boot();
  const box = portal.kpis([{ label: 'A', value: null, onclick() {} }, { label: 'B', value: 0, onclick() {} }]);
  assert.deepEqual([...box.querySelectorAll('.kpi')].map((el) => [el.tagName, el.classList.contains('link')]), [['DIV', false], ['BUTTON', true]]);
});

/** Every text on the screen, tooltips included. */
function texts(root) {
  const out = new Set(), add = (s) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if (s) out.add(s); };
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) add(child.nodeValue);
      else if (child.nodeType === 1) { for (const name of ['title', 'aria-label', 'placeholder', 'data-tip']) add(child.getAttribute(name)); walk(child); }
    }
  };
  walk(root);
  return [...out];
}

test('names that belong to the organization are never translated', async () => {
  const MARK = '¤', translated = new Set(), names = new Set();
  for (const scenario of ['complete', 'basic']) {
    const folder = payloads(scenario, MARK);
    for (const file of fs.readdirSync(folder)) JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'), (_, v) => { if (typeof v === 'string' && v.includes(MARK)) names.add(v); return v; });
    const portal = boot({ lang: 'en', fetch: server(folder) });
    portal.watch((s) => { if (names.has(s)) translated.add(s); });
    for (const view of REPORT_VIEWS) {
      const before = translated.size;
      portal.App.cache = {};
      await inspect(portal, view, await show(portal, view));
      if (translated.size > before) translated.add('… in ' + view);
    }
  }
  assert.deepEqual([...translated], []);
});

const PORTUGUESE = {
  en: /[ãõçáéíóúâêô]|\b(de|da|dos|das|com|sem|para|uma|pelo|pela|nunca|conta|contas|dias|todos|todas|usuário|falha|nenhum|nenhuma)\b/i,
  es: /[ãõç]|\b(não|sem|com|uma|dos|das|pelo|pela|você|são|conta|contas|falha|nenhum|nenhuma|usuário|usuários|licença|último|também)\b/i,
};
for (const lang of ['en', 'es']) {
  test(`no Portuguese is left on the screens in "${lang}"`, async () => {
    const left = new Map();
    for (const scenario of ['complete', 'basic', 'empty']) {
      const portal = boot({ lang, fetch: server(payloads(scenario)) });
      for (const view of REPORT_VIEWS) {
        portal.App.cache = {};
        await inspect(portal, view, await show(portal, view));
        for (const s of texts(portal.root)) if (PORTUGUESE[lang].test(s) && !/^[\w.@-]+$/.test(s) && !left.has(s)) left.set(s, view);
      }
    }
    assert.deepEqual([...left].map(([s, view]) => `${view}: ${s}`), []);
  });
}

test('every number that can be clicked opens as many rows as it says', async () => {
  const portal = boot({ fetch: server(payloads('complete')) }), wrong = [], checked = [];
  for (const view of REPORT_VIEWS.filter((v) => v !== 'overview')) {
    const panel = await show(portal, view);
    for (const kpi of panel.querySelectorAll('.kpi.link')) {
      const label = text(kpi.querySelector('.l')), value = Number(text(kpi.querySelector('.v')).replace(/[.\s]/g, '').replace(',', '.'));
      dom.scrolls.length = 0;
      kpi.click();
      await wait(5);
      const table = dom.scrolls.map(([el]) => el).reverse().find((el) => el.classList?.contains('dt') || el.querySelector?.('.count'));
      const rows = table ? shown(table.classList.contains('dt') ? table : table.querySelector('.dt') || table) : null;
      const note = Number(text(kpi.querySelector('.kpi-of') || portal.J.h('i')).match(/^em (\d+)/)?.[1]); // people are counted once, the table has one row per assignment
      checked.push(view + ' ' + label);
      if (rows !== value && rows !== note) wrong.push(`${view} "${label}": says ${text(kpi.querySelector('.v'))}, opens ${rows}`);
    }
  }
  if (process.env.J365TP_LIST) console.log(checked.join('\n'));
  assert.deepEqual(wrong, []);
  assert.ok(checked.length > 60, checked.length + ' numbers checked');
});

test('of a screen with many numbers the executive file takes the ones a decision needs', async () => {
  const portal = boot({ fetch: server(payloads('complete')) });
  const needed = {
    identity: ['Desabilitados', 'Nunca logaram', 'Convidados', 'Ocupando licença', 'Administradores'],
    mfa: ['Membros sem MFA', 'Admins membros sem MFA', 'Membros só com métodos fracos', 'Convidados sem MFA', 'Admins convidados sem MFA'],
    privileged: ['Permanentes privilegiadas', 'Elegíveis (PIM)', 'Global Administrators', 'Admins sem MFA'],
    devices: ['Dispositivos no inventário', 'Fora de suporte', 'Suporte terminando', 'Só Enterprise/Education', 'Windows 10', 'Não conformes', 'Sem criptografia'],
    apps: ['Aplicativos únicos', 'Homologados', 'Não homologados', 'Indeterminado'],
    appsec: ['Expiradas', 'Consentimentos de risco', 'Tenant-wide', 'Com permissão de alto impacto'],
    groups: ['Grupos', 'Microsoft 365', 'Atribuíveis a função'],
    posture: ['Caminhos de ataque abertos', 'Controles reprovados', 'Críticos', 'Contas bloqueadas por tentativas', 'Endereços com pulverização'],
  };
  const sections = [];
  for (const view of Object.keys(needed)) {
    const panel = await show(portal, view), report = panel.matches('.panel[data-report]') ? panel : panel.querySelector('.panel[data-report]');
    sections.push({ ...portal.harvestPanel(report), title: view, short: view, bars: [], tables: [] });
  }
  globalThis.__blobs.length = 0;
  await portal.buildWorkbook(sections, { title: 'Resumo', file: 'r.xlsx', scope: '', exec: true });
  const files = unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()));
  const strings = [...files['xl/sharedStrings.xml'].toString().matchAll(/<si>(.*?)<\/si>/gs)].map((m) => [...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join(''));
  const summary = [...files['xl/worksheets/sheet2.xml'].toString().matchAll(/ t="s"><v>(\d+)<\/v>/g)].map((m) => strings[+m[1]].replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&'));
  const at = (view) => summary.indexOf(view), missing = [];
  Object.entries(needed).forEach(([view, labels], i, all) => {
    const from = at(view), to = i + 1 < all.length ? at(all[i + 1][0]) : summary.length;
    assert.ok(from >= 0 && to > from, view + ' has its place in the summary');
    const area = summary.slice(from, to);
    for (const label of labels) if (!area.includes(label)) missing.push(view + ': ' + label);
  });
  assert.deepEqual(missing, []);
});

test('attack and defense is judged by the engine, in the language of the screen', async () => {
  const facts = JSON.parse(fs.readFileSync(path.join(payloads('complete'), 'posture.json'), 'utf8'));
  for (const [lang, critical, open] of [['pt-BR', 'Crítico', 'Caminho aberto'], ['en', 'Critical', 'Path open'], ['es', 'Crítico', 'Camino abierto']]) {
    const portal = boot({ lang, fetch: server(payloads('complete')) });
    const panel = await show(portal, 'posture');
    assert.equal(panel.querySelectorAll('.path').length, 8, 'every modeled path is drawn');
    // Five since 3.0.1. In this tenant the policy that asks administrators for a phishing-resistant strength
    // leaves a group of four out, the one that asks for a managed device covers Exchange only, and the risk
    // policy applies only when both risks are present: none of them closes a path any more.
    assert.equal(panel.querySelectorAll('.path.open').length, 5);
    assert.match(text(panel.querySelector('.rp-ring')), new RegExp('^\\d+ ?' + critical));
    assert.match(text(panel.querySelector('.path.open')), new RegExp(open));
    assert.equal(panel.querySelectorAll('.findings .finding').length, shownAfter(panel, 'fail'), 'one card for each failed control');
    // The numbers of the tenant reach the evidence: 38 accounts were tried from one address.
    assert.match(text(panel), new RegExp(String(facts.facts.signIns.sprayTopUsers)));
    assert.equal(panel.querySelector('.kql code').textContent.includes('SigninLogs'), true, 'the query is shown as it is pasted in Sentinel');
    assert.equal(panel.querySelector('.trendline .tr-chart').innerHTML.split('<circle').length - 1, 2 * facts.signIns.byDay.length, 'two series, one point a day');
  }
});
function shownAfter(panel, filter) {
  const table = [...panel.querySelectorAll('.dt')].pop();
  table.setFilter(filter);
  return shown(table);
}

test('without the engine the screen says so and still shows what was collected', async () => {
  const api = server(payloads('complete'));
  const portal = boot({ fetch: async (url, init) => (/\.wasm/.test(String(url)) ? { ok: false, status: 404 } : api(url, init)) });
  const panel = await show(portal, 'posture');
  assert.equal(panel.querySelector('.rp-feedback .alert'), null, 'the report itself did not fail');
  assert.match(text(panel.querySelector('.alert.warn')), /motor de análise não pôde ser carregado/);
  assert.equal(panel.querySelectorAll('.path').length, 0, 'nothing is judged without the engine');
  assert.ok(panel.querySelector('.trendline'), 'the sign-in telemetry needs no engine');
  assert.doesNotMatch(text(panel), BROKEN);
});

test('every collection says what it cost', async () => {
  const portal = boot({ fetch: server(payloads('complete')) });
  for (const view of ['identity', 'health']) {
    const box = (await show(portal, view)).querySelector('.telemetry');
    assert.match(text(box.querySelector('summary')), /^Telemetria desta consulta ?Chamadas ao Microsoft Graph: \d+, em [\d,]+ m?s$/);
    assert.equal(box.querySelectorAll('dl > div').length, 8);
  }
});

test('attack and defense goes to Excel with its numbers, its chart and every control', async () => {
  const portal = boot({ fetch: server(payloads('complete')) });
  const panel = await show(portal, 'posture');
  const table = [...panel.querySelectorAll('.dt')].pop();
  globalThis.__blobs.length = 0;
  [...table.querySelectorAll('button')].find((b) => (b.getAttribute('title') || '').endsWith('Excel')).click();
  for (let i = 0; i < 400 && !globalThis.__blobs.length; i++) await wait(5);
  const files = unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()));
  const strings = files['xl/sharedStrings.xml'].toString();
  for (const expected of ['Caminhos de ataque abertos', 'Controles reprovados', 'MFA exigida de todos os usuários', 'SigninLogs', 'Dia (UTC)', 'T1110.003']) assert.ok(strings.includes(expected), expected);
  assert.ok(Object.keys(files).some((name) => /^xl\/charts\/chart\d+\.xml$/.test(name)), 'the sign-in telemetry keeps its chart');
  assert.doesNotMatch(strings, BROKEN);
});
