/** The table of the reports and the dialogs: what the reader sees, clicks and searches. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, account, wait, text, dictionary, answer } = require('./portal.js');
const samples = require('./samples.js');

const column = (table, i) => table.querySelectorAll('tbody tr').map((tr) => text(tr.children[i]));
const total = (table) => text(table.querySelector('.count'));
const button = (scope, label) => scope.querySelectorAll('button').find((b) => text(b).startsWith(label));
async function type(portal, table, value) {
  const input = table.querySelector('input[type="search"]');
  input.value = value;
  input.dispatchEvent(new portal.Event('input', { bubbles: true }));
  await wait(130);
}
const put = (portal, options) => { const table = portal.DataTable({ name: 'sample', ...options }); portal.root.replaceChildren(table); return table; };

test('names are sorted as people read them, and versions and numbers by value', () => {
  const portal = boot();
  const sorted = (values, key = 'displayName') => {
    const table = put(portal, { rows: values.map((v) => ({ [key]: v })), columns: [{ key, label: 'Coluna' }] });
    button(table, 'Coluna').click();
    return column(table, 0);
  };
  assert.deepEqual(sorted(['Zilda', 'Álvaro', 'ana', 'Bruno', 'Érica', 'Carlos', 'éder']), ['Álvaro', 'ana', 'Bruno', 'Carlos', 'éder', 'Érica', 'Zilda']);
  assert.deepEqual(sorted(['10.0.26100.4652', '10.0.9200.1', '9.0', '10.0.22631.5624'], 'osVersion'), ['9.0', '10.0.9200.1', '10.0.22631.5624', '10.0.26100.4652']);
  assert.deepEqual(sorted([120, null, 5, 30], 'days'), ['5', '30', '120', '—']);
});

test('the search finds the text on the screen: labels and dates, not only the raw value', async () => {
  const portal = boot();
  const rows = [samples.device(1), samples.device(2, { compliance: 'compliant' }), samples.device(3)];
  portal.App.cache['devices{"stale_days":90}'] = { rows, summary: samples.deviceSummary(3), _meta: samples.meta('devices', { intune: true, stale_days: 90 }) };
  const panel = portal.views.devices();
  portal.root.replaceChildren(panel);
  await wait(5);
  const table = panel.querySelector('.dt');
  await type(portal, table, 'Não conforme');
  assert.equal(total(table), '2 de 3');
  await type(portal, table, new Date(Date.now() - 2 * 864e5).toLocaleDateString('pt-BR'));
  assert.equal(total(table), '1 de 3');
  await type(portal, table, 'sim'); // "Simone" must not match every row that has a "Sim"
  assert.equal(total(table), '0 de 3');
});

test('a number opens exactly the rows it counts, whatever was filtered before', async () => {
  const portal = boot();
  const rows = Array.from({ length: 40 }, (_, i) => ({ displayName: (i < 10 ? 'Ana ' : 'Beto ') + i, off: i % 2 === 0, platform: i < 20 ? 'windows' : 'macos', team: i % 4 ? 'A' : '' }));
  const table = put(portal, {
    rows, columns: [{ key: 'displayName', label: 'Nome' }], facets: [{ key: 'team', label: 'Equipe' }], filters: [{ id: 'off', label: 'Desabilitados', fn: (r) => r.off }],
    segments: { label: 'Plataforma', value: 'macos', items: [{ id: 'all', label: 'Todas' }, { id: 'macos', label: 'macOS', fn: (r) => r.platform === 'macos' }] },
  });
  await type(portal, table, 'beto 3');
  assert.equal(total(table), '10 de 40');
  table.setFilter('off');
  assert.equal(total(table), '20 de 40');
  await type(portal, table, 'ana');
  table.setMatch('team', '', 'Sem equipe');
  assert.equal(total(table), '10 de 40');
  await type(portal, table, 'ana');
  table.setSegment('macos');
  assert.equal(total(table), '20 de 40');
});

test('the focus stays on the pager, and a tick does not move the table', () => {
  const portal = boot(), picked = new Set();
  const table = put(portal, {
    rows: Array.from({ length: 120 }, (_, i) => ({ id: 'r' + i })), columns: [{ key: 'id', label: 'Linha' }], filters: [{ id: 'picked', label: 'Selecionados', fn: (r) => picked.has(r.id) }],
    select: { set: picked, id: (r) => r.id, can: () => true },
  });
  button(table, 'Próxima').click();
  assert.equal(text(portal.document.activeElement), 'Próxima ›');
  button(table, 'Próxima').click();
  assert.equal(text(portal.document.activeElement), '‹ Anterior'); // the last page has no next one
  const scroller = table.querySelector('.tablewrap'), box = table.querySelectorAll('tbody input')[3];
  scroller.scrollTop = 300;
  box.checked = true;
  box.dispatchEvent(new portal.Event('change', { bubbles: true }));
  assert.equal(scroller.scrollTop, 300);
  assert.ok(box.isConnected);
  assert.equal(table.querySelector('thead input').indeterminate, true);
  assert.equal(text(button(table, 'Selecionados')), 'Selecionados1');
});

test('data of the tenant is never translated', async () => {
  const portal = boot({ lang: 'en' });
  const rows = [samples.user(1, { department: 'Suporte', displayName: 'Dispositivos' })];
  portal.App.cache['identity{}'] = samples.identity(rows);
  portal.App.cache['identity{"inactive_days":90}'] = samples.identity(rows);
  const panel = portal.views.identity();
  portal.root.replaceChildren(panel);
  await wait(5);
  const head = panel.querySelectorAll('thead th').map(text), cells = panel.querySelectorAll('tbody tr')[0].children.map(text);
  assert.ok(dictionary('en').Suporte, 'the word needs a translation for this test to mean something');
  assert.equal(cells[head.findIndex((x) => x.startsWith('Department'))], 'Suporte');
  assert.equal(cells[0], 'Dispositivos');
  panel.querySelector('tbody tr').click();
  assert.match(text(portal.document.querySelector('.dlg')), /DepartmentSuporte/);
});

test('changing the language keeps search, order and page of the table', async () => {
  const replies = { '/me': account(), 'en.json?ver=test': dictionary('en'), 'tenant/logo': { source: 'initials' } };
  const portal = boot({ config: { authenticated: true }, fetch: async (url) => answer(200, replies[Object.keys(replies).find((k) => url.endsWith(k))]) });
  const rows = Array.from({ length: 200 }, (_, i) => samples.user(i, { displayName: 'Person ' + String(i).padStart(3, '0') }));
  portal.App.cache = new Proxy({}, { get: (_, key) => (String(key).startsWith('identity') ? samples.identity(rows) : undefined), set: () => true });
  await wait(20);
  portal.App.go('identity');
  await wait(5);
  const table = () => portal.root.querySelector('.dt');
  button(table(), 'Nome').click();
  button(table(), 'Nome').click();
  await type(portal, table(), 'person');
  button(table(), 'Próxima').click();
  const before = column(table(), 0);
  await portal.J.setLang('en');
  await wait(20);
  assert.equal(text(table().querySelector('.pager span')), 'Page 2 of 4');
  assert.equal(table().querySelector('input[type="search"]').value, 'person');
  assert.deepEqual(column(table(), 0), before);
});

test('Escape closes only the dialog on top, and no dialog survives the session', async () => {
  const portal = boot(), open = () => portal.document.querySelectorAll('.dlg h2').map(text);
  portal.J.dialog({ title: 'Detalhe', body: 'A' });
  portal.J.dialog({ title: 'Ação', body: 'B' });
  const names = portal.document.querySelectorAll('.dlg').map((d) => text(portal.document.getElementById(d.getAttribute('aria-labelledby'))));
  assert.deepEqual(names, ['Detalhe', 'Ação']);
  portal.document.dispatchEvent(new portal.Event('keydown', { bubbles: true, key: 'Escape' }));
  await wait(260);
  assert.deepEqual(open(), ['Detalhe']);
  portal.renderLanding('Sua sessão expirou.');
  await wait(260);
  assert.deepEqual(open(), []);
});
