/** "Licenciamento & custo": what the licenses cost, to the cent, and the screen that shows it. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { boot, account, wait, text, answer, dom, unzip } = require('./portal.js');

const [PHP, ...PHP_OPTIONS] = (process.env.J365TP_PHP || 'php').split(' '); // "php -c other.ini"
let made = null;
/**
 * An organization with every state the screen tells apart, as the plugin really delivers it:
 * { report, settings, ids } (tests/php/lic-payload.php). A new copy for each test.
 */
function organization() {
  if (!made) made = execFileSync(PHP, [...PHP_OPTIONS, path.join(__dirname, '../php/lic-payload.php')], { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 }).toString();
  return JSON.parse(made);
}

const ADMINISTRATOR = { manageBrand: true, manageAccess: true, manageApps: true, updateTenantApp: true };
/** The REST API with the licensing report ready. `routes` answers first: { 'PATCH tenant/settings': (body) => answer(…) }. */
function server(org, routes = {}) {
  const calls = [];
  const api = async (url, init = {}) => {
    const route = String(url).split('/j365tp/v1/')[1], method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, route, body });
    const own = routes[method + ' ' + route.split('?')[0]];
    if (own) return own(body);
    if (route === 'reports/licensing') return answer(200, { job: { status: 'done', progress: 1, total: 1, message: '', job_id: 'job-' + calls.length, type: 'licensing' } });
    if (/\/result$/.test(route)) return answer(200, org.report);
    if (/\/discard$/.test(route)) return answer(200, { discarded: true });
    if (/^jobs\b/.test(route)) return answer(200, { jobs: [] });
    return answer(404, { code: 'rest_no_route', message: 'unexpected: ' + route });
  };
  api.calls = calls;
  api.sent = (method, route) => calls.filter((c) => c.method === method && c.route === route).map((c) => c.body);
  return api;
}
async function show(portal, view = 'licensing') {
  const panel = portal.views[view]();
  portal.root.replaceChildren(panel);
  for (let i = 0; i < 200; i++) {
    await wait(2);
    if (!panel.querySelector('[aria-busy]') && !panel.querySelector('.loading') && !panel.classList.contains('loading')) break;
  }
  await wait(2);
  return panel;
}
/** The screen, for an administrator of the organization unless `can` says otherwise. `settings: null` is an account that received no prices. */
async function screen(org, { lang = 'pt-BR', can = ADMINISTRATOR, routes = {}, settings = org.settings } = {}) {
  const api = server(org, routes), portal = boot({ lang, fetch: api });
  portal.App.me.user = { ...portal.App.me.user, can };
  if (settings) portal.App.me.tenant.settings.licensing = settings;
  return { portal, api, panel: await show(portal) };
}

const label = (kpi) => text(kpi.querySelector('.l')).replace(/\u200b/g, '');
/** The indicators, group by group: { 'O que foi comprado': { Lugares: '119', … }, … } */
const groups = (panel) => Object.fromEntries(panel.querySelectorAll('.kgroup').map((g) => [text(g.querySelector('h3')), Object.fromEntries(g.querySelectorAll('.kpi').map((k) => [label(k), text(k.querySelector('.v'))]))]));
const card = (panel, name) => panel.querySelectorAll('.kpi').find((k) => label(k) === name);
const note = (panel, name) => { const el = card(panel, name).querySelector('.kpi-of'); return el ? text(el) : ''; };
/** The rows a table shows, each one by the headings of the table. A product is its name, without its code. */
function cells(table) {
  const heads = table.querySelectorAll('thead th').map((th) => text(th).replace(/\s*[↕▲▼]$/, ''));
  return table.querySelectorAll('tbody tr').filter((tr) => !tr.classList.contains('detail')).map((tr) => Object.fromEntries(tr.querySelectorAll('td').map((td, i) => [heads[i], text(td.querySelector('.prod-name') || td)])));
}
/** What a dialog of details says: { 'Custo mensal': 'R$ 3.837,50', … } */
const facts = (dialog) => { const values = dialog.querySelectorAll('dd'); return Object.fromEntries(dialog.querySelectorAll('dt').map((dt, i) => [text(dt), text(values[i])])); };
const shown = (table) => Number(text(table.querySelector('.count')).replace(/[.,\s]/g, '').match(/^\d+/)?.[0] ?? NaN);
const button = (root, name) => root.querySelectorAll('button').find((b) => text(b) === name);
const excel = async (table) => {
  globalThis.__blobs.length = 0;
  table.querySelectorAll('button').find((b) => (b.getAttribute('title') || '').endsWith('Excel')).click();
  for (let i = 0; i < 400 && !globalThis.__blobs.length; i++) await wait(5);
  return unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()));
};
const openDialog = (portal) => portal.document.querySelectorAll('.dlg-bg').filter((bg) => !bg.classList.contains('out')).map((bg) => bg.querySelector('.dlg.lic-prices')).find(Boolean) || null;
/** Opens "Preços e classificação" and returns its fields, by the code of each product. */
function pricing(portal, panel) {
  panel.querySelector('.rp-tools').querySelectorAll('button').pop().click(); // the tool of this report comes last
  const box = openDialog(portal), fields = {};
  for (const tr of box.querySelectorAll('tbody tr')) {
    const [name, units, kind, price] = tr.querySelectorAll('td');
    fields[text(name.querySelector('.prod-code'))] = { units: text(units), kind: kind.querySelector('select'), price: price.querySelector('input') };
  }
  return { box, fields, currency: box.querySelector('.lic-currency select'), message: () => text(box.querySelector('[role="status"]')), save: () => box.querySelector('button.primary') };
}
/** Types in a field and leaves it, as a person does. */
function type(portal, field, value) {
  field.value = value;
  field.dispatchEvent(new portal.Event('change', { bubbles: true }));
}
/** Every text on the screen, tooltips and labels for screen readers included. */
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

/* ------------------------------------------------------------ the arithmetic */

test('the cost of the licenses is exact to the cent', () => {
  const { licensingCost } = boot();
  const row = (skuId, enabled, more = {}) => ({ skuId, kind: 'paid', state: 'active', enabled, warning: 0, available: 0, recoverable: 0, ...more });
  const one = (price, units) => licensingCost([row('a', units)], { a: price }).monthly;
  // Each of these is wrong by a cent, or by a fraction, when a price is multiplied as a binary fraction.
  assert.equal(one(0.1, 3), 0.3);
  assert.equal(one(0.07, 100), 7);
  assert.equal(one(1.1, 3), 3.3);
  assert.equal(one(19.99, 1000000), 19990000);
  assert.equal(one(1.005, 1), 1.01, 'half a cent goes up');
  assert.equal(one(0.005, 1), 0.01);
  assert.equal(one(0.0049, 1), 0);
  assert.equal(one(0.0001, 5), 0);
  assert.equal(one(33.3333, 3), 100, '99,9999 is 100,00');
  assert.equal(one(999999.9999, 10000000), 9999999999000, 'the largest price the server accepts, for ten million units');
  assert.equal(one(0, 500), 0);

  // A total is the exact sum, rounded once: three lines of 0,00 make 0,01.
  const small = licensingCost([row('a', 1), row('b', 1), row('c', 1)], { a: 0.004, b: 0.004, c: 0.004 });
  assert.deepEqual([small.products.a.monthly, small.products.b.monthly, small.products.c.monthly, small.monthly], [0, 0, 0, 0.01]);

  const rows = [
    row('paid', 20, { warning: 5, available: 7, recoverable: 3 }), // licenses in the grace period still work: 25 seats
    row('over', 10, { available: -2, recoverable: 1 }),            // more assigned than bought: nothing is idle
    row('ended', 0, { state: 'ended', suspended: 9 }),
    row('trial', 25, { kind: 'trial', available: 20, recoverable: 2 }),
    row('free', 10000, { kind: 'free' }), row('ignored', 50, { kind: 'ignored' }), row('review', 10000, { kind: 'review' }),
    row('capacity', 40, { kind: 'nonseat', available: 40 }),
    row('noprice', 8, { available: 8, recoverable: 2 }),
    row('empty', 0),
  ];
  const prices = { paid: 10, over: 2.5, ended: 99, trial: 99, free: 99, ignored: 99, review: 99, capacity: 1.25 };
  const cost = licensingCost(rows, prices, [['paid', 'over'], ['paid', 'noprice'], ['trial', 'free'], []]);
  assert.deepEqual(cost.products, {
    paid: { price: 10, monthly: 250, idle: 70, recoverable: 30 },
    over: { price: 2.5, monthly: 25, idle: 0, recoverable: 2.5 },
    ended: { price: 99, monthly: 0, idle: 0, recoverable: 0 },         // no seat is in force: it costs nothing
    capacity: { price: 1.25, monthly: 50, idle: null, recoverable: null }, // of the organization: no seat to be idle
  }, 'a trial, a free product, an ignored one and one that nobody classed cost nothing, whatever was typed for them');
  assert.deepEqual([cost.monthly, cost.idle, cost.recoverable, cost.recoverableSeats], [325, 70, 32.5, 4]);
  assert.deepEqual([cost.priced, cost.unpriced], [4, 1], 'a paid product with seats and no price is missing; one with no seat is not');
  assert.deepEqual(cost.bundles, [12.5, null, 0, 0], 'the licenses of an account: not known while one of them has no price');

  // What is not a price is no price: the server refuses it and the screen never multiplies it.
  for (const bad of [NaN, Infinity, -1, '12', null, undefined, true, {}]) assert.equal(licensingCost([row('a', 3)], { a: bad }).unpriced, 1, String(bad));
  assert.equal(licensingCost([row('constructor', 3)], {}).unpriced, 1, 'a product is not priced by what every object has');
  assert.equal(licensingCost([row('a', 3)], null).unpriced, 1);
  assert.equal(licensingCost([row('a', 3)], { a: 0 }).priced, 1, 'zero is a price');
  assert.deepEqual(licensingCost([], {}), { products: {}, monthly: 0, idle: 0, recoverable: 0, recoverableSeats: 0, priced: 0, unpriced: 0, bundles: [] });
});

/* ------------------------------------------------------------ the screen */

test('the page reads in order: what was bought, what is in use, what can be recovered, what needs attention', async () => {
  const org = organization(), { panel } = await screen(org);
  assert.deepEqual(groups(panel), {
    'O que foi comprado': { 'Produtos por usuário': '7', Lugares: '119', 'Custo mensal estimado': 'R$ 12.598,73', 'Gratuitas/da organização': '3' },
    'O que está em uso': { Consumidos: '46', 'Disponíveis': '73', 'Custo ocioso': 'R$ 767,50' },
    'O que pode ser recuperado': {
      'Lugares a revisar': '6', 'Recuperável por mês': 'R$ 570,75', 'Sobreposições (lugares)': '2', 'Desabilitados c/ licença': '3', 'Inativos c/ licença': '3', 'Convidados c/ licença': '1',
      'Possíveis caixas compartilhadas': '1',
    },
    'O que pede atenção': { Excedidos: '1', 'Quase esgotados (≥ 95%)': '1', 'Falhas em grupos': '1', 'Direta e por grupo': '1', 'A classificar': '2', 'Assinaturas a vencer': '3', 'Assinaturas encerradas': '1' },
  });
  assert.deepEqual(['Lugares', 'Consumidos', 'Lugares a revisar', 'Recuperável por mês', 'Custo ocioso', 'Sobreposições (lugares)'].map((name) => note(panel, name)),
    ['Pagos: 94', 'Pagos: 44', 'em 5 conta(s) · Pagos: 5', 'Lugares pagos: 5', '6% do custo mensal', 'em 2 conta(s)']);
  // What the numbers are made of is said on the page.
  const page = text(panel);
  assert.match(page, /Os preços são digitados pela organização em "Preços e classificação": o Microsoft Graph não tem tabela de preços\./);
  assert.match(page, /2 produto\(s\) pago\(s\) ainda sem preço: os custos desta tela não os incluem\./);
  assert.match(page, /1 produto\(s\) com a assinatura encerrada \(suspensa, bloqueada ou excluída\) ainda têm 3 licença\(s\) atribuída\(s\)\./);
  assert.match(page, /3 assinatura\(s\) a vencer: em aviso \(período de carência\) ou com até 30 dias para o fim do período\./);
  assert.match(page, /não estão no catálogo de produtos da Microsoft que o portal usa \(de 19\/08\/2026\)/, 'the day of the catalog');
  assert.match(page, /1 conta\(s\) desabilitada\(s\) só com licenças do Exchange Online aparecem como "Possível caixa compartilhada"/);
  assert.doesNotMatch(page, /desperd/i, 'an account to review is not called waste');
  assert.doesNotMatch(page, /undefined|NaN|\[object|Infinity|\bnull\b/);
});

test('each product, each account to review and each overlap has its cost, and a product without price has a dash', async () => {
  const org = organization(), { portal, panel } = await screen(org);
  const [products, , , review, overlaps] = panel.querySelectorAll('.dt');
  const cost = (r) => [r['Preço unitário (BRL)'], r['Custo mensal (BRL)'], r['Custo ocioso (BRL)']];
  const product = Object.fromEntries(cells(products).map((r) => [r.Produto, r]));
  assert.deepEqual(cost(product['Microsoft 365 E3']), ['R$ 153,50', 'R$ 3.837,50', 'R$ 767,50']);
  assert.deepEqual(cost(product['Enterprise Mobility + Security E3']), ['R$ 55,1234', 'R$ 551,23', 'R$ 0,00'], 'four decimal places in the price, and nothing idle where more is assigned than bought');
  assert.deepEqual(cost(product['Exchange Online (PLAN 2)']), ['R$ 42,00', 'R$ 210,00', 'R$ 0,00']);
  assert.deepEqual(cost(product['Common Data Service Database Capacity']), ['R$ 200,00', 'R$ 8.000,00', '—'], 'a product of the organization has a cost and no seat to be idle');
  assert.deepEqual(cost(product['Exchange Online Archiving for Exchange Online']), ['R$ 10,00', 'R$ 0,00', 'R$ 0,00'], 'a subscription that ended costs nothing');
  for (const name of ['Exchange Online (Plan 1)', 'BRAND NEW PRODUCT', 'Microsoft 365 E5', 'Microsoft Teams Exploratory', 'Microsoft Power Automate Free']) assert.deepEqual(cost(product[name]), ['—', '—', '—'], name);
  assert.deepEqual(['Compradas', 'Consumidas', 'Disponíveis'].map((name) => product['Exchange Online (Plan 1)'][name]), ['4', '3', '1'], 'the seats of the grace period still work: they are bought');
  assert.deepEqual([product['Exchange Online Archiving for Exchange Online']['Disponíveis'], product['Exchange Online Archiving for Exchange Online']['% uso']], ['—', '—'], 'and it has no seat to be available or exceeded');
  assert.deepEqual(['Microsoft 365 E5', 'BRAND NEW PRODUCT', 'BRAND NEW OFFER', 'Microsoft Teams Exploratory', 'Microsoft Power Apps Plan 2 Trial', 'Common Data Service Database Capacity'].map((name) => product[name].Tipo),
    ['Avaliação', 'A classificar', 'A classificar', 'Ignorada', 'Gratuita', 'Não por usuário']);

  const account = Object.fromEntries(cells(review).map((r) => [r.UPN, [r.Motivo, r['Custo mensal (BRL)']]]));
  assert.deepEqual(account, {
    'caio@contoso.example': ['Desabilitado', 'R$ 208,62'],
    'dani@contoso.example': ['Possível caixa compartilhada · Desabilitado · Nunca logou', 'R$ 42,00'],
    'edu@contoso.example': ['Convidado', 'R$ 0,00'], // a trial is not paid for
    'fabi@contoso.example': ['Nunca logou', 'R$ 153,50'],
    'gabi@contoso.example': ['Inativo 200d', 'R$ 153,50'],
    'iris@contoso.example': ['Desabilitado', '—'],   // its product has no price yet
  });
  assert.deepEqual(cells(overlaps).map((r) => [r.UPN, r['Custo mensal (BRL)']]), [['bia@contoso.example', 'R$ 55,12'], ['caio@contoso.example', 'R$ 55,12']]);

  // The same numbers in the details of a product.
  products.querySelectorAll('tbody tr').find((tr) => text(tr).startsWith('Microsoft 365 E3')).click();
  const details = facts(portal.document.querySelectorAll('.dlg').pop());
  assert.deepEqual(['Preço unitário', 'Custo mensal', 'Custo ocioso', 'Recuperável por mês', 'Lugares a revisar', 'Conta nos totais'].map((name) => details[name]), ['R$ 153,50', 'R$ 3.837,50', 'R$ 767,50', 'R$ 460,50', '3', 'Sim']);
  products.querySelectorAll('tbody tr').find((tr) => text(tr).startsWith('Exchange Online Archiving')).click();
  const ended = facts(portal.document.querySelectorAll('.dlg').pop());
  assert.deepEqual(['Assinatura', 'Conta nos totais', 'Disponíveis', 'Suspensas', 'Bloqueadas', 'Custo mensal'].map((name) => ended[name]), ['Encerrada: nenhum lugar em vigor', 'Não', '—', '5', '0', 'R$ 0,00']);
});

test('every number of the screen that can be clicked opens as many rows as it says', async () => {
  const { panel, portal } = await screen(organization()), checked = [], wrong = [];
  for (const kpi of panel.querySelectorAll('.kpi.link')) {
    const value = Number(text(kpi.querySelector('.v')).replace(/[.\s]/g, '').replace(',', '.'));
    dom.scrolls.length = 0;
    kpi.click();
    await wait(5);
    const table = dom.scrolls.map(([el]) => el).reverse().find((el) => el.classList?.contains('dt'));
    const rows = table ? shown(table) : null;
    const accounts = Number(text(kpi.querySelector('.kpi-of') || portal.J.h('i')).match(/^em (\d+)/)?.[1]); // seats are counted, the list has one row for each account
    checked.push(label(kpi));
    if (rows !== value && rows !== accounts) wrong.push(`"${label(kpi)}": says ${value}, opens ${rows}`);
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual(checked, ['Produtos por usuário', 'Gratuitas/da organização', 'Lugares a revisar', 'Sobreposições (lugares)', 'Desabilitados c/ licença', 'Inativos c/ licença', 'Convidados c/ licença',
    'Possíveis caixas compartilhadas', 'Excedidos', 'Quase esgotados (≥ 95%)', 'Falhas em grupos', 'A classificar', 'Assinaturas a vencer', 'Assinaturas encerradas']);
});

test('the details of a product say as many seats bought as its row, those of the grace period included', async () => {
  const org = organization();
  const row = org.report.rows.find((r) => r.state !== 'ended' && r.enabled > 0);
  Object.assign(row, { enabled: 0, warning: 4 }); // the subscription is past its end and still works
  const { portal, panel } = await screen(org);
  const table = panel.querySelectorAll('.dt').find((t) => portal.TABLE_DATA.get(t).name === 'licencas-sku');
  table.setMatch('skuId', row.skuId, row.name);
  assert.equal(cells(table)[0].Compradas, '4');
  table.querySelector('tbody tr').click();
  await wait(5);
  const all = facts(portal.document.querySelectorAll('.dlg').at(-1));
  assert.deepEqual([all.Compradas, all['Em aviso']], ['4', '4']);
});

test('the seats to review say how many accounts hold them, which is what a click lists', async () => {
  const org = organization(), s = org.report.summary;
  assert.ok(s.wasteSeats !== s.wasteAccounts, 'somebody has more than one license to review');
  const { panel } = await screen(org);
  const chart = panel.querySelectorAll('.viz-card').find((c) => text(c.querySelector('h3')) === 'Lugares');
  const part = chart.querySelectorAll('button').find((b) => /A revisar/.test(text(b)));
  assert.match(text(part), new RegExp(`^A revisar em ${s.wasteAccounts} conta\\(s\\)${s.wasteSeats}\\D`), 'seats beside the name, accounts in it');
  part.click();
  const list = panel.querySelectorAll('.dt').find((t) => t.querySelectorAll('.chip').some((c) => c.classList.contains('active')) && shown(t) === s.wasteAccounts);
  assert.ok(list, 'the list has the accounts');
});

test('without prices the screen works as before and invites the administrator to record them', async () => {
  const org = organization(), { panel } = await screen(org, { settings: { ...org.settings, prices: {} } });
  const cards = groups(panel);
  assert.deepEqual([cards['O que foi comprado'], cards['O que está em uso']], [{ 'Produtos por usuário': '7', Lugares: '119', 'Gratuitas/da organização': '3' }, { Consumidos: '46', 'Disponíveis': '73' }]);
  assert.equal(Object.values(cards).flatMap(Object.keys).length, 18, 'every number is there, and no cost');
  assert.ok(panel.querySelectorAll('.alert.info').some((el) => /^Esta tela ainda não mostra custo: o Microsoft Graph não tem tabela de preços\. Registre o preço unitário mensal de cada produto em "Preços e classificação"/.test(text(el))));
  assert.equal(panel.querySelectorAll('button').filter((b) => text(b) === 'Preços e classificação').length, 2, 'in the heading of the report and in the invitation');
  assert.doesNotMatch(text(panel), /Custo|R\$/);
  assert.deepEqual(Object.keys(cells(panel.querySelector('.dt'))[0]), ['Produto', 'Tipo', 'Consumidas', 'Compradas', 'Disponíveis', '% uso', 'Em aviso', 'Status', 'Diretas', 'Por grupo', 'Planos de serviço']);

  // Somebody who received no prices (an older answer of the server) sees the report all the same.
  const bare = await screen(org, { settings: null });
  assert.equal(button(bare.panel, 'Preços e classificação'), undefined);
  assert.equal(groups(bare.panel)['O que foi comprado'].Lugares, '119');
});

test('an organization with free products only is told why its seats are zero, before the zeros', async () => {
  const org = organization(), r = org.report;
  r.rows = r.rows.filter((row) => ['free', 'nonseat'].includes(row.kind));
  for (const row of r.rows) if (row.kind === 'nonseat') row.enabled = 0; // no capacity was bought either
  r.waste = []; r.overlaps = []; r.subscriptions = []; r.failed = [];
  for (const [key, value] of Object.entries(r.summary)) if (typeof value === 'number') r.summary[key] = 0;
  Object.assign(r.summary, { freeSkus: r.rows.length, freeConsumed: 15 });
  Object.assign(org.settings, { prices: {}, classes: {} });
  const { panel, portal } = await screen(org);
  const first = panel.querySelector('.alert');
  assert.match(text(first), new RegExp(`^Nenhum dos ${r.rows.length} produto\\(s\\) deste tenant conta como lugar: .+ Por isso os totais de lugares ficam em zero\\. .+ Se algum deles foi comprado, classifique-o como pago\\.`));
  assert.equal(panel.querySelectorAll('.alert, .kpi')[0], first, 'the reason comes before the numbers');
  assert.equal(note(panel, 'Gratuitas/da organização'), 'Licenças gratuitas em uso: 15');
  assert.doesNotMatch(text(panel), /Registre o preço unitário/, 'there is nothing to price');
  button(first, 'Preços e classificação').click();
  assert.ok(openDialog(portal), 'and the way to say that one of them was bought is there');

  // Who does not receive the prices is not sent to a dialog that does not exist for them.
  const reader = await screen(org, { settings: null });
  assert.match(text(reader.panel.querySelector('.alert')), /o motivo do tipo\.$/);
  // With seats, nothing of this is said.
  assert.doesNotMatch(text((await screen(organization())).panel), /conta como lugar:/);
});

test('more licenses assigned than bought are written as they are: in the ring, and in the file', async () => {
  const org = organization();
  Object.assign(org.report.summary, { totalEnabled: 100, totalConsumed: 112 });
  const { portal, panel } = await screen(org);
  assert.match(text(panel.querySelector('.rp-ring')), /^112%/);
  const { ring } = portal.harvestPanel(panel);
  assert.deepEqual([ring.pct, ring.tone], [112, 'danger']);
});

test('the costs go to Excel: numbers in the products and in the accounts to review, and written as money in the summary', async () => {
  const { panel } = await screen(organization());
  const [productsTable, , , reviewTable] = panel.querySelectorAll('.dt');
  const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const texts = (files) => [...files['xl/sharedStrings.xml'].toString().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => plain([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join('')));
  /** A table of a workbook, found by two of its headings: its rows, each one by the headings, under the value of `key`. */
  const table = (files, heading, key) => {
    const strings = texts(files);
    for (const name of Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      const rows = [...files[name].toString().matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map(([, xml]) => Object.fromEntries(
        [...xml.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>(?:<f>[\s\S]*?<\/f>)?<v>([\s\S]*?)<\/v><\/c>)/g)].filter((m) => m[3] !== undefined).map(([, col, attrs, v]) => [col, /t="s"/.test(attrs) ? strings[+v] : Number(v)])));
      const at = rows.findIndex((r) => Object.values(r).includes(heading) && Object.values(r).includes(key));
      if (at < 0) continue;
      const heads = rows[at];
      return Object.fromEntries(rows.slice(at + 1).map((r) => Object.fromEntries(Object.entries(heads).map(([col, head]) => [head, r[col] ?? null]))).map((r) => [r[key], r]));
    }
    return null;
  };
  let files = await excel(productsTable);
  const strings = texts(files), products = table(files, 'Custo mensal (BRL)', 'Produto');
  const money = (r) => [r['Preço unitário (BRL)'], r['Custo mensal (BRL)'], r['Custo ocioso (BRL)'], r['Lugares a revisar'], r['Recuperável por mês (BRL)']];
  assert.deepEqual(money(products['Microsoft 365 E3']), [153.5, 3837.5, 767.5, 3, 460.5]);
  assert.deepEqual(money(products['Enterprise Mobility + Security E3']), [55.1234, 551.23, 0, 2, 110.25]);
  assert.deepEqual(money(products['Common Data Service Database Capacity']), [200, 8000, null, 0, null]);
  assert.deepEqual(money(products['BRAND NEW PRODUCT']), [null, null, null, 1, null], 'no price is an empty cell, never a zero');
  assert.deepEqual([products['Exchange Online Archiving for Exchange Online'].Bloqueadas, products['Exchange Online Archiving for Exchange Online'].Suspensas], [0, 5]);
  for (const expected of ['Custo mensal estimado', 'R$ 12.598,73', 'Custo ocioso', 'R$ 767,50', 'Recuperável por mês', 'R$ 570,75']) assert.ok(strings.some((s) => s.replace(/\s/g, ' ') === expected), expected + ' in the summary');
  assert.ok(!strings.some((s) => /undefined|NaN|\[object|Infinity|\bnull\b/.test(s)));
  // The screen has more than sixteen cards: the summary of its own file has room for the last ones too.
  for (const expected of ['Direta e por grupo', 'Assinaturas a vencer', 'Assinaturas encerradas']) assert.ok(strings.includes(expected), expected + ' in the summary');
  files = await excel(reviewTable);
  const accounts = table(files, 'Custo mensal (BRL)', 'UPN');
  assert.deepEqual(['caio@contoso.example', 'edu@contoso.example', 'iris@contoso.example'].map((upn) => [accounts[upn]['Custo mensal (BRL)'], accounts[upn].Lugares, accounts[upn]['Lugares pagos']]), [[208.62, 2, 2], [0, 1, 0], [null, 1, 1]]);
});

/* ------------------------------------------------------------ "Preços e classificação" */

test('the dialog has one row for each product, with its units, how it is classed and its price', async () => {
  const org = organization(), { portal, panel } = await screen(org);
  const { box, fields, currency } = pricing(portal, panel);
  assert.equal(text(box.querySelector('h2')), 'Preços e classificação');
  assert.deepEqual(Object.keys(fields), org.report.rows.map((r) => r.part));
  const seen = (code) => [fields[code].units, text(fields[code].kind.querySelector('option')), fields[code].kind.value, fields[code].price.value, fields[code].price.disabled];
  assert.deepEqual(seen('SPE_E3'), ['25', 'Automático (Paga)', '', '153,5', false]);
  assert.deepEqual(seen('EMS'), ['10', 'Automático (Paga)', '', '55,1234', false]);
  assert.deepEqual(seen('EXCHANGESTANDARD'), ['4', 'Automático (Paga)', '', '', false], 'the units of the grace period are the ones in force');
  assert.deepEqual(seen('EXCHANGEARCHIVE_ADDON'), ['0', 'Automático (Paga)', '', '10', false], 'no unit of an ended subscription is in force');
  assert.deepEqual(seen('CDS_DB_CAPACITY'), ['40', 'Automático (Não por usuário)', '', '200', false], 'a product of the organization has a price');
  // A price is for what is paid: a trial, a free product, an ignored one and one nobody classed have none.
  assert.deepEqual(seen('SPE_E5'), ['25', 'Automático (Avaliação)', '', '', true]);
  assert.deepEqual(seen('TEAMS_EXPLORATORY'), ['100', 'Automático (Avaliação)', 'ignore', '', true]);
  assert.deepEqual(seen('POWERAPPS_VIRAL'), ['10.000', 'Automático (Gratuita)', '', '', true]);
  assert.deepEqual(seen('BRAND_NEW_OFFER'), ['10.000', 'Automático (A classificar)', '', '', true]);
  assert.deepEqual(fields.SPE_E3.kind.querySelectorAll('option').map((o) => [o.value, text(o)]), [['', 'Automático (Paga)'], ['paid', 'Paga'], ['trial', 'Avaliação'], ['free', 'Gratuita'], ['ignore', 'Ignorar']]);
  assert.deepEqual([currency.value, currency.querySelectorAll('option').map((o) => o.value)], ['BRL', org.settings.currencies]);
  assert.deepEqual([fields.SPE_E3.kind.getAttribute('aria-label'), fields.SPE_E3.price.getAttribute('aria-label')], ['Classificação: Microsoft 365 E3', 'Preço unitário: Microsoft 365 E3']);
  assert.match(text(box), /O Microsoft Graph não tem tabela de preços: estes valores ficam guardados no portal/);

  // Classing a product as paid opens its price; classing a paid one as a trial closes it.
  type(portal, fields.BRAND_NEW_OFFER.kind, 'paid');
  type(portal, fields.SPE_E3.kind, 'trial');
  assert.deepEqual([fields.BRAND_NEW_OFFER.price.disabled, fields.SPE_E3.price.disabled], [false, true]);
});

test('saving sends only what was changed, and the screen follows without reading the report again', async () => {
  const org = organization(), { e3, ems, exo2 } = org.ids, fresh = org.ids.new;
  const after = { ...org.settings, currency: 'USD', prices: { [e3]: 160.25, [exo2]: 42, [fresh]: 12 } };
  const { portal, panel, api } = await screen(org, { routes: { 'PATCH tenant/settings': () => answer(200, { settings: { ...account().tenant.settings, licensing: after } }) } });
  const { fields, currency, save } = pricing(portal, panel);
  type(portal, fields.SPE_E3.price, '160.25');           // a point or a comma
  assert.equal(fields.SPE_E3.price.value, '160,25', 'the field shows how the number was understood');
  type(portal, fields.BRAND_NEW_PRODUCT.price, ' 12 ');
  type(portal, fields.EMS.price, '');                    // no price any more
  type(portal, fields.EXCHANGEENTERPRISE.price, '42,00'); // typed again as it was: nothing to send
  type(portal, fields.SPE_E5.kind, 'paid');
  type(portal, fields.SPE_E5.kind, '');                  // and back: nothing to send
  type(portal, currency, 'USD');
  save().click();
  await wait(10);
  assert.deepEqual(api.sent('PATCH', 'tenant/settings'), [{ licensing: { currency: 'USD', prices: { [e3]: 160.25, [fresh]: 12, [ems]: null } } }]);
  assert.equal(openDialog(portal), null, 'the dialog closes');
  assert.equal(text(portal.document.querySelector('.toast.ok')), 'Preços e classificação salvos.');
  assert.deepEqual(portal.App.me.tenant.settings.licensing, after);
  const cards = groups(panel);
  assert.deepEqual([cards['O que foi comprado']['Custo mensal estimado'], cards['O que está em uso']['Custo ocioso']], ['US$ 4.816,25', 'US$ 1.353,25'], '160,25 × 25 + 42 × 5 + 12 × 50, and 160,25 × 5 + 12 × 46');
  assert.equal(api.sent('POST', 'reports/licensing').length, 1, 'another price changes no report');
});

test('another classification makes the reports be read again', async () => {
  const org = organization(), { huge } = org.ids, went = [];
  const after = { ...org.settings, classes: { ...org.settings.classes, [huge]: 'paid' }, prices: { ...org.settings.prices, [huge]: 1.5 } };
  const { portal, panel, api } = await screen(org, { routes: { 'PATCH tenant/settings': () => answer(200, { settings: { ...account().tenant.settings, licensing: after } }) } });
  Object.assign(portal.App.cache, { 'identity{}': {}, 'overview{}': {}, 'identityscore{}': {}, 'mfa{}': {} });
  Object.assign(portal.App, { view: 'licensing', go: (...args) => went.push(args) });
  const { fields, save } = pricing(portal, panel);
  type(portal, fields.BRAND_NEW_OFFER.kind, 'paid');
  type(portal, fields.BRAND_NEW_OFFER.price, '1,5');
  save().click();
  await wait(10);
  assert.deepEqual(api.sent('PATCH', 'tenant/settings'), [{ licensing: { prices: { [huge]: 1.5 }, classes: { [huge]: 'paid' } } }]);
  assert.deepEqual(Object.keys(portal.App.cache).sort(), ['identityscore{}', 'mfa{}'], 'licensing, identity and the overview count seats: what they kept is dropped');
  assert.deepEqual(went, [['licensing', true]], 'and this screen asks for its report again');
  portal.App.go = null;
});

test('what is not a price is not sent, and the field says so', async () => {
  const { portal, panel, api } = await screen(organization());
  const { fields, message, save } = pricing(portal, panel);
  for (const wrong of ['abc', '-1', '1e3', '1.234,56', '12,34567', '1000000', '10 000', '0x10']) {
    type(portal, fields.SPE_E3.price, wrong);
    assert.equal(fields.SPE_E3.price.getAttribute('aria-invalid'), 'true', wrong);
    save().click();
    await wait(5);
    assert.equal(message(), 'Preço inválido: informe um número de 0 a 999.999,9999, com até quatro casas decimais.', wrong);
  }
  assert.deepEqual(api.sent('PATCH', 'tenant/settings'), []);
  assert.ok(openDialog(portal), 'the dialog stays open with what was typed');
  for (const [right, as] of [['0', '0'], ['999999,9999', '999999,9999'], ['7.5', '7,5'], ['0,0001', '0,0001']]) {
    type(portal, fields.SPE_E3.price, right);
    assert.deepEqual([fields.SPE_E3.price.getAttribute('aria-invalid'), fields.SPE_E3.price.value], [null, as], right);
  }
  // Nothing was changed: nothing is sent.
  type(portal, fields.SPE_E3.price, '153,5');
  save().click();
  await wait(5);
  assert.deepEqual([api.sent('PATCH', 'tenant/settings'), openDialog(portal)], [[], null]);
});

test('when somebody else changed the settings meanwhile, the dialog shows them and keeps what was typed', async () => {
  const org = organization(), { e3, exo2 } = org.ids, fresh = org.ids.new;
  const theirs = { ...org.settings, prices: { ...org.settings.prices, [e3]: 150, [exo2]: 45 }, classes: { ...org.settings.classes, [fresh]: 'free' } };
  let conflicts = 1;
  const me = account();
  me.tenant.settings.licensing = theirs;
  const { portal, panel, api } = await screen(org, { routes: {
    'PATCH tenant/settings': () => (conflicts-- > 0
      ? answer(409, { code: 'j365_conflict', message: 'As configurações deste tenant mudaram enquanto você editava, ou não puderam ser gravadas. Recarregue a página e tente de novo.' })
      : answer(200, { settings: { ...me.tenant.settings, licensing: { ...theirs, prices: { ...theirs.prices, [e3]: 160 } } } })),
    'GET me': () => answer(200, me),
  } });
  const { fields, message, save } = pricing(portal, panel);
  type(portal, fields.SPE_E3.price, '160');
  save().click();
  await wait(15);
  assert.match(message(), /^As configurações deste tenant mudaram enquanto você editava/);
  assert.ok(openDialog(portal), 'the dialog stays open');
  assert.equal(api.sent('GET', 'me').length, 1);
  assert.deepEqual([fields.SPE_E3.price.value, fields.EXCHANGEENTERPRISE.price.value, fields.BRAND_NEW_PRODUCT.kind.value, fields.BRAND_NEW_PRODUCT.price.disabled], ['160', '45', 'free', true],
    'what this person typed stays, the rest is what is stored now');
  assert.equal(portal.App.me.tenant.settings.licensing.prices[exo2], 45);
  save().click();
  await wait(15);
  assert.deepEqual(api.sent('PATCH', 'tenant/settings'), [{ licensing: { prices: { [e3]: 160 } } }, { licensing: { prices: { [e3]: 160 } } }], 'and saving again sends only that');
  assert.equal(openDialog(portal), null);
});

test('who cannot change the settings of the tenant sees the prices and changes nothing', async () => {
  const { portal, panel, api } = await screen(organization(), { can: {} });
  assert.equal(groups(panel)['O que foi comprado']['Custo mensal estimado'], 'R$ 12.598,73', 'the costs are for everybody who can open the report');
  const { box, fields, currency, save } = pricing(portal, panel);
  assert.ok(Object.values(fields).every((f) => f.kind.disabled && f.price.disabled) && currency.disabled);
  assert.equal(fields.SPE_E3.price.value, '153,5');
  assert.equal(save(), null, 'there is nothing to save');
  assert.match(text(box.querySelector('.alert.info')), /^Somente Global Administrator ou Privileged Role Administrator \(atribuição ativa\) podem registrar preços e classificar as licenças\.$/);
  button(box, 'Fechar').click();
  assert.deepEqual([openDialog(portal), api.sent('PATCH', 'tenant/settings')], [null, []]);
});

/* ------------------------------------------------------------ what could not be read */

test('subscriptions that could not be read are said, and a missing last sign-in names its cause', async () => {
  const org = organization(), r = org.report;
  // What Licensing::finalize() delivers when /directory/subscriptions was refused (tests/php/test-lic.php).
  for (const row of r.rows) if (row.why === 'catalog' || row.why === 'subscription') Object.assign(row, { kind: 'paid', why: 'unread' });
  Object.assign(r.summary, { paidSkus: null, trialSkus: null, paidEnabled: null, paidConsumed: null, paidWasteSeats: null, expiring: null });
  Object.assign(r._meta, { subscriptions: false, premium: false, activity: 'refused' });
  r.subscriptions = [];
  for (const row of r.waste) row.paidSeats = null;
  const { panel } = await screen(org);
  const page = text(panel), expiring = card(panel, 'Assinaturas a vencer'), inactive = card(panel, 'Inativos c/ licença');
  assert.match(page, /O Microsoft Graph recusou a leitura das assinaturas: o tipo dos produtos \(compra ou avaliação\) e as datas de fim não foram lidos\./);
  assert.deepEqual([text(expiring.querySelector('.v')), expiring.classList.contains('link'), expiring.getAttribute('title')], ['—', false, 'O Microsoft Graph recusou a leitura das assinaturas.'], 'not read is not zero');
  assert.equal(cells(panel.querySelector('.dt')).find((row) => row.Produto.startsWith('Microsoft 365 E3')).Tipo, 'Tipo não lido');
  assert.match(page, /1 produto\(s\) em aviso: o período de carência depois do fim da assinatura\./, 'the grace period is still said, from the products');
  assert.deepEqual([text(inactive.querySelector('.v')), inactive.getAttribute('title')], ['—', 'O Microsoft Graph recusou a leitura do último login.']);
  assert.match(page, /O Microsoft Graph recusou a leitura do último login para a conta conectada: o critério de inatividade não foi avaliado/);
  assert.doesNotMatch(page, /Sem Entra ID P1\/P2/, 'a refusal is not blamed on the license');

  // Without Entra ID P1/P2 the cause is the license, and the screen says that one.
  const basic = organization();
  Object.assign(basic.report._meta, { premium: false, activity: 'license' });
  const other = await screen(basic);
  assert.match(text(other.panel), /Sem Entra ID P1\/P2: o critério de inatividade não é avaliado/);
  assert.equal(card(other.panel, 'Inativos c/ licença').getAttribute('title'), 'Requer Microsoft Entra ID P1 ou P2.');
});

test('"Terminam em até 30 dias" does not count a subscription that already ended', async () => {
  const org = organization(), like = org.report.subscriptions[0];
  org.report.subscriptions = [['Enabled', 10], ['Warning', 12], ['Suspended', 14], ['LockedOut', 16], ['Enabled', 200]].map(([status, days], i) => ({ ...like, name: 'Produto ' + i, status, days, trial: false, soon: status !== 'Suspended' && status !== 'LockedOut' && days < 31 }));
  const { panel } = await screen(org);
  const table = panel.querySelectorAll('.dt').find((x) => /Dias restantes/.test(text(x.querySelector('thead'))));
  const chip = table.querySelectorAll('.chip').find((b) => text(b).startsWith('Terminam em até 30 dias'));
  assert.equal(text(chip.querySelector('.chip-n')), '2');
  chip.click();
  assert.deepEqual(cells(table).map((row) => row.Produto.slice(0, 9)), ['Produto 0', 'Produto 1']);
});

/* ------------------------------------------------------------ languages and the audit */

const PORTUGUESE = { // the same words tests/js/views.test.js looks for
  en: /[ãõçáéíóúâêô]|\b(de|da|dos|das|com|sem|para|uma|pelo|pela|nunca|conta|contas|dias|todos|todas|usuário|falha|nenhum|nenhuma)\b/i,
  es: /[ãõç]|\b(não|sem|com|uma|dos|das|pelo|pela|você|são|conta|contas|falha|nenhum|nenhuma|usuário|usuários|licença|último|também)\b/i,
};
for (const lang of ['en', 'es']) {
  test(`the costs and the dialog are written in "${lang}", and money as that language writes it`, async () => {
    const org = organization(), names = new Set([...org.report.rows.map((r) => r.name), ...org.report.waste.map((r) => r.displayName), ...org.report.failed.map((r) => r.group)]), translated = [];
    const intl = { en: 'en-US', es: 'es' }[lang];
    const { portal, panel } = await screen(org, { lang });
    portal.watch((s) => { if (names.has(s)) translated.push(s); });
    assert.equal(text(panel.querySelector('.kgroup').querySelectorAll('.kpi')[2].querySelector('.v')), new Intl.NumberFormat(intl, { style: 'currency', currency: 'BRL' }).format(12598.73).replace(/\s/g, ' '));
    const [products, , , review] = panel.querySelectorAll('.dt');
    for (const row of [...products.querySelectorAll('tbody tr'), ...review.querySelectorAll('tbody tr')]) row.click(); // the details of every product and of every account
    const { box, fields, save } = pricing(portal, panel);
    assert.equal(fields.EMS.price.value, new Intl.NumberFormat(intl, { useGrouping: false, maximumFractionDigits: 4 }).format(55.1234));
    type(portal, fields.SPE_E3.price, 'x');
    save().click();
    await wait(5);
    const left = texts(portal.document.body).filter((s) => PORTUGUESE[lang].test(s) && !/^[\w.@-]+$/.test(s) && !names.has(s));
    assert.deepEqual(left, []);
    assert.deepEqual(translated, [], 'in the details and in the dialog, the names of the products and of the people are not looked up in the dictionary');
    assert.ok(box.querySelectorAll('tbody tr').length === 12);
  });
}

test('the audit names the change of prices and classification, with the number of entries only', async () => {
  const org = organization();
  const row = { ts: '2026-12-30 10:00:00', action: 'tenant_settings', actor: 'you', details: { changed: ['licensing'], count: 3 } };
  const portal = boot({ fetch: server(org, { 'GET audit': () => answer(200, { rows: [row], actions: ['tenant_settings'], nextCursor: null }) }) });
  portal.App.me.user = { ...portal.App.me.user, can: ADMINISTRATOR };
  const page = text(await show(portal, 'audit'));
  assert.match(page, /Preços e classificação das licenças/);
  assert.match(page, /Quantidade · 3/);
});
