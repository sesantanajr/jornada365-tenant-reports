/** The table of the reports and the dialogs: what the reader sees, clicks and searches. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, account, wait, text, dictionary, answer, unzip } = require('./portal.js');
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

test('a number is written as the language of the screen writes numbers, and exported as a number', () => {
  for (const [lang, written] of [['pt-BR', '1.234.567'], ['en', '1,234,567']]) {
    const portal = boot({ lang });
    const table = put(portal, { rows: [{ users: 1234567, score: 2.5, days: 0 }], columns: [{ key: 'users', label: 'A' }, { key: 'score', label: 'B' }, { key: 'days', label: 'C' }] });
    assert.deepEqual([0, 1, 2].map((i) => column(table, i)[0]), [written, lang === 'en' ? '2.5' : '2,5', '0']);
    assert.equal(portal.TABLE_DATA.get(table).rows[0].users, 1234567);
  }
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

test('two numbers with the same name open, and search, each its own rows', async () => {
  const portal = boot();
  const rows = Array.from({ length: 12 }, (_, i) => ({ displayName: 'Conta ' + i, team: i % 2 ? 'A' : 'B' }));
  const table = put(portal, { rows, columns: [{ key: 'displayName', label: 'Nome' }], facets: [{ key: 'team', label: 'Equipe' }] });
  const teams = () => table.querySelector('.facet-bar select').querySelectorAll('option').map(text);
  // "Windows Hello" is a method somebody registered and also the one somebody uses by default: two lists.
  const open = (many) => table.setRows('Windows Hello para Empresas', (r) => rows.indexOf(r) < many);
  open(3);
  for (const many of [8, 5]) {
    open(many);
    assert.equal(total(table), many + ' de 12');
    assert.deepEqual(teams(), ['Todas', `A (${Math.floor(many / 2)})`, `B (${Math.ceil(many / 2)})`], 'and the filters beside the search count the rows of this one');
    await type(portal, table, 'conta');
    assert.equal(total(table), many + ' de 12', 'the search does not bring back the rows of the other number');
  }
});

test('the keyboard stays where it was after a part of the table is chosen and after a filter is removed', () => {
  const portal = boot(), document = portal.document;
  const table = put(portal, {
    rows: Array.from({ length: 6 }, (_, i) => ({ displayName: 'PC ' + i, platform: i < 4 ? 'windows' : 'macos', off: i === 0 })), columns: [{ key: 'displayName', label: 'Nome' }],
    filters: [{ id: 'off', label: 'Desabilitados', fn: (r) => r.off }],
    segments: { label: 'Plataforma', value: 'all', items: [{ id: 'all', label: 'Todas' }, { id: 'macos', label: 'macOS', fn: (r) => r.platform === 'macos' }] },
  });
  const part = button(table, 'macOS');
  part.focus();
  part.click();
  assert.ok(document.activeElement.isConnected, 'the bar is drawn again with every choice');
  assert.deepEqual([text(document.activeElement), document.activeElement.getAttribute('aria-pressed')], ['macOS2', 'true']);

  table.setMatch('platform', 'windows', 'Windows');
  const chosen = table.querySelector('.chip.match');
  chosen.focus();
  chosen.click();
  assert.equal(total(table), '6 de 6');
  assert.equal(text(document.activeElement), 'Desabilitados1', 'the filter next to the one removed');
  // A table without filters of its own: the search is what comes before the filter removed.
  const plain = put(portal, { rows: [{ displayName: 'PC', platform: 'windows' }], columns: [{ key: 'displayName', label: 'Nome' }] });
  plain.setMatch('platform', 'windows', 'Windows');
  plain.querySelector('.chip.match').click();
  assert.equal(document.activeElement, plain.querySelector('input[type="search"]'));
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

test('on paper a list goes whole, what was chosen is said in words, and the screen comes back as it was', () => {
  const portal = boot();
  const lines = (many) => Array.from({ length: many }, (_, i) => ({ displayName: 'Conta ' + i, off: i < 70 }));
  const options = { columns: [{ key: 'displayName', label: 'Nome' }], filters: [{ id: 'off', label: 'Desabilitados', fn: (r) => r.off }] };
  const table = portal.DataTable({ name: 'sample', rows: lines(130), ...options }), long = portal.DataTable({ name: 'long', rows: lines(600), ...options });
  portal.root.replaceChildren(table, long);
  const shown = (of) => of.querySelectorAll('tbody tr').length;
  const paper = (event) => window.dispatchEvent(new portal.Event(event));
  const words = (of) => text(of.querySelector('.on-paper'));
  button(table, 'Próxima').click();
  assert.deepEqual([shown(table), column(table, 0)[0], words(table)], [50, 'Conta 50', 'Todos os registros']);

  paper('beforeprint');
  assert.ok(portal.document.documentElement.classList.contains('to-paper'));
  assert.deepEqual([shown(table), shown(long)], [130, 50], 'a list of a few sheets prints whole; of a longer one, the page that is open');
  assert.match(text(long.querySelector('.pager')), /Página 1 de 12/);
  paper('beforeprint'); // some browsers say it twice
  paper('afterprint');
  assert.ok(!portal.document.documentElement.classList.contains('to-paper'));
  assert.deepEqual([shown(table), column(table, 0)[0]], [50, 'Conta 50'], 'the page that was open');

  table.setFilter('off');
  assert.equal(words(table), 'Filtro: Desabilitados', 'the reader of the paper knows why some rows are not there');
  paper('beforeprint');
  assert.equal(shown(table), 70);
  paper('afterprint');
});

test('after the paper the list is where the reader left it, with the keyboard on the same row', async () => {
  const portal = boot();
  const table = put(portal, { rows: Array.from({ length: 130 }, (_, i) => ({ displayName: 'Conta ' + i })), columns: [{ key: 'displayName', label: 'Nome' }], onRowClick() {} });
  const scroller = table.querySelector('.tablewrap'), paper = (event) => window.dispatchEvent(new portal.Event(event));
  // On paper the box of the table is as tall as its rows and has nothing to scroll: the browser takes the position away.
  const root = portal.document.documentElement, mark = root.classList.add.bind(root.classList);
  root.classList.add = (...names) => { mark(...names); if (names.includes('to-paper')) scroller.scrollTop = 0; };
  scroller.scrollTop = 640;
  table.querySelectorAll('tbody tr')[20].focus();
  paper('beforeprint');
  assert.equal(table.querySelectorAll('tbody tr').length, 130);
  paper('afterprint');
  await wait(5);
  assert.equal(table.querySelectorAll('tbody tr').length, 50);
  assert.equal(scroller.scrollTop, 640);
  assert.equal(portal.document.activeElement, table.querySelectorAll('tbody tr')[20]);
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

test('the title of an alert is what Microsoft wrote, also in the workbook', async () => {
  const portal = boot({ lang: 'en' }); // "Ativo" is a word of the dictionary: Active
  const rows = [{ title: 'Ativo', service: 'Exchange Online' }];
  const columns = [{ key: 'title', label: 'Alerta', render: (r) => portal.J.raw(r.title), export: (r) => r.title }];
  globalThis.__blobs.length = 0;
  await portal.buildWorkbook([{ title: 'Alertas', short: 'Alertas', kpis: [], tables: [{ rows, columns, name: 'alertas' }] }], { title: 'Alertas', file: 'a.xlsx', scope: '' });
  const strings = unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()))['xl/sharedStrings.xml'].toString();
  assert.match(strings, />Ativo</);
  assert.doesNotMatch(strings, />Active</);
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

  // A filter another screen asked for, whose name has a number in it, is said in the language of the screen too.
  portal.App.open('identity', { ids: [rows[3].id, rows[4].id], label: () => portal.J.t('Criadas nos últimos {d} dias, ainda sem login', { d: 90 }) });
  await wait(5);
  const chosen = () => text(table().querySelector('.chip.match')).replace(/✕$/, '');
  assert.equal(chosen(), dictionary('en')['Criadas nos últimos {d} dias, ainda sem login'].replace('{d}', '90'));
  await portal.J.setLang('pt-BR');
  await wait(20);
  assert.equal(chosen(), 'Criadas nos últimos 90 dias, ainda sem login');
  assert.equal(total(table()), '2 de 200');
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
