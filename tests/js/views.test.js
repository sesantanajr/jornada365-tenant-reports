/** Every screen with what the reports of the plugin really deliver, for the fictional organizations of tests/php/tenant.php. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { boot, wait, text, answer, dom } = require('./portal.js');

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

/** The REST API, with every report ready. */
function server(folder) {
  const ready = new Map();
  return async (url, init = {}) => {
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
    if (route === 'audit') return answer(200, { rows: [] });
    return answer(404, { code: 'rest_no_route', message: 'unexpected: ' + route });
  };
}
const REPORT_VIEWS = ['overview', 'identity', 'inactive', 'mfa', 'guests', 'privileged', 'risk', 'devices', 'devicescore', 'apps', 'managed_apps', 'ca', 'authpolicies', 'appsec', 'securescore', 'licensing', 'usage', 'mailboxes', 'storage', 'sync', 'groups', 'domains'];
async function show(portal, view) {
  const panel = portal.views[view]();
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
  const look = (where) => { const m = text(portal.root).match(new RegExp('.{0,60}(?:' + BROKEN.source + ').{0,40}')); if (m) wrong.push(`${view} ${where}: ${m[0]}`); };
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

for (const scenario of ['complete', 'basic', 'empty']) {
  test(`every screen opens, with details, in an organization that is "${scenario}"`, async () => {
    const portal = boot({ fetch: server(payloads(scenario)) }), wrong = [];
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
