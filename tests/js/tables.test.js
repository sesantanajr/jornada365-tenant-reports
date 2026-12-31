/** Signed-in DataTable integration with the shipped TypeScript output and real Wasm. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { boot, PLUGIN, PAGE, text, wait, dictionary, answer, account } = require('./portal.js');

const moduleBytes = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
const wasm = new WebAssembly.Module(moduleBytes);
const columns = [
  { key: 'id', label: 'ID' }, { key: 'department', label: 'Departamento' },
  { key: 'displayName', label: 'Nome' }, { key: 'enabled', label: 'Ativo' },
  { key: 'company', label: 'Empresa', exportOnly: true },
];
const data = labels => Array.from({ length: 6000 }, (_, i) => ({
  id: 'row-' + i, department: labels[i % labels.length], enabled: i % 2 === 0,
  displayName: i >= 5500 ? 'Sul' : i % 3 ? 'Norte Azul' : 'Norte Verde', company: 'Hidden',
}));
const categories = [null, 'Equipe', 0, 'Vendas', '', 0, undefined, 'Suporte', 'Vendas', 'Equipe'];
const names = ['Ação 2', 'Árvore', 'Acao 02', 'Año', null, 'Ação 10', 'AÇÃO 2', 'Ano', '', 'Érica', undefined];

function instrument(mode = 'real') {
  const x = new WebAssembly.Instance(wasm).exports;
  const allocated = [], released = [], statuses = [], calls = { ranks: 0, distribution: 0 };
  const wrap = (name, fn) => mode === 'old' ? undefined : (...args) => {
    calls[name]++;
    if (mode === 'trap') throw new Error('interrupted');
    if (mode === 'invalid') return 1; // no positions or counts written
    const result = fn(...args);
    statuses.push(result);
    return result;
  };
  const engine = {
    ...x,
    j365_order_ranks: wrap('ranks', x.j365_order_ranks),
    j365_distribution: wrap('distribution', x.j365_distribution),
    j365_alloc(bytes) { const at = x.j365_alloc(bytes); allocated.push([at, bytes]); return at; },
    j365_free(at, bytes) { released.push([at, bytes]); x.j365_free(at, bytes); },
  };
  return { engine, calls, check() {
    assert.equal(allocated.length, calls.ranks + calls.distribution);
    if (mode === 'real') assert.deepEqual(statuses, Array(allocated.length).fill(1), 'Wasm accepted each buffer');
    assert.deepEqual(released, allocated, 'each address is freed exactly once with its original size');
  } };
}

function mount(portal, rows) {
  let drawn;
  const table = portal.DataTable({ rows, columns, name: 'people', pageSize: 25, onDraw(items) { drawn = items; } });
  portal.root.replaceChildren(table);
  return { table, check(expected) {
    const screen = table.querySelectorAll('tbody tr').map(tr => text(tr.children[0]));
    assert.deepEqual(screen, expected.slice(0, 25).map(row => row.id));
    for (const actual of [drawn, table.currentRows(), portal.TABLE_DATA.get(table).current()]) {
      assert.equal(actual.length, expected.length);
      assert.ok(actual.every((row, i) => row === expected[i]), 'all row identities and positions, including later pages');
    }
  } };
}
const bars = table => table.querySelectorAll('.da-row');
const choose = (table, name) => bars(table).find(el => text(el.querySelector('.da-name')) === name).click();
const summary = table => bars(table).map(el => ['.da-name', '.da-count', '.da-share'].map(sel => text(el.querySelector(sel))));
const sort = table => table.querySelectorAll('.dt-sort')[1].click();
async function search(portal, table, query) {
  const input = table.querySelector('input[type="search"]');
  input.value = query;
  input.dispatchEvent(new portal.Event('input', { bubbles: true }));
  await wait(130);
}

for (const lang of ['pt-BR', 'en', 'es']) {
  test('rank sorting matches native Intl, including ties and blanks, in ' + lang, () => {
    const portal = boot({ lang, config: { engineUrl: '' } });
    const rows = data(names);
    const collator = new Intl.Collator(portal.CFG.intl, { sensitivity: 'base', numeric: true });
    assert.equal(collator.compare('Ação 2', 'Acao 02'), 0);
    const reference = mount(portal, rows);
    const accelerated = mount(portal, rows);
    const native = instrument();
    for (const direction of [1, -1]) {
      const expected = rows.slice().sort((a, b) => {
        if (!a.department || !b.department) return Number(!a.department) - Number(!b.department);
        return direction * collator.compare(a.department, b.department);
      });
      portal.Engine.module = null;
      sort(reference.table);
      reference.check(expected);
      portal.Engine.module = native.engine;
      sort(accelerated.table);
      accelerated.check(expected);
      assert.equal(accelerated.table.snapshot()[1].state.dir, direction);
    }
    assert.ok(native.calls.ranks >= 2);
    native.check();
    assert.ok(rows.every((row, i) => row.id === 'row-' + i));
  });
}

test('distribution covers all filtered pages, separates zero from missing, and combines with live search', async () => {
  const portal = boot({ config: { engineUrl: '' } });
  const rows = data(categories), native = instrument();
  const north = rows.filter(row => row.displayName.startsWith('Norte'));
  const blue = north.filter(row => row.displayName.endsWith('Azul'));
  const missing = row => row.department == null || row.department === '';
  const zero = row => row.department === 0;
  for (const engine of [null, native.engine]) {
    portal.Engine.module = engine;
    const { table, check } = mount(portal, rows);
    const toggle = table.querySelector('.da-toggle');
    const selector = table.querySelector('.da-field select');
    assert.deepEqual(selector.options.map(o => o.value), ['department', 'enabled'], 'no ID, name or export-only column');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    table.setSearch('Nórte');
    check(north);
    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(summary(table), [
      ['Não informado', '1.650', '30%'], ['Equipe', '1.100', '20%'], ['0', '1.100', '20%'],
      ['Vendas', '1.100', '20%'], ['Suporte', '550', '10%'],
    ]);
    choose(table, '0');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    check(north.filter(zero));
    assert.deepEqual(table.snapshot()[1].state.group, { key: 'department', value: 0 });
    await search(portal, table, 'Norte Azul');
    check(blue.filter(zero));
    const [, snapshot] = table.snapshot();
    assert.equal(snapshot.text, 'Norte Azul');
    assert.equal(snapshot.state.q, 'norte azul');
    assert.equal(snapshot.state.group.value, 0);
    table.querySelector('.da-remove').click();
    check(blue);
    assert.equal(table.snapshot()[1].state.group, null);
    await search(portal, table, '');
    check(rows);
    toggle.click();
    choose(table, 'Não informado');
    check(rows.filter(missing));
    assert.deepEqual(table.snapshot()[1].state.group, { key: 'department', value: null });
    table.setSearch('Sul');
    check(rows.filter(row => row.displayName === 'Sul'));
    assert.equal(table.querySelector('.da-remove'), null);
    table.setSearch('');
    toggle.click();
    selector.value = 'enabled';
    selector.dispatchEvent(new portal.Event('change', { bubbles: true }));
    assert.deepEqual(summary(table), [['Sim', '3.000', '50%'], ['Não', '3.000', '50%']]);
    choose(table, 'Não');
    check(rows.filter(row => !row.enabled));
  }
  assert.ok(native.calls.distribution >= 3);
  native.check();
});

test('the six displayed categories keep the full denominator and a failed download leaves them usable', async () => {
  const portal = boot({ fetch: async () => answer(404, {}) });
  const rows = data(Array.from({ length: 8 }, (_, i) => 'D' + i));
  const { table, check } = mount(portal, rows);
  table.querySelector('.da-toggle').click();
  await assert.rejects(portal.Engine.loading, /404/);
  const expected = Array.from({ length: 6 }, (_, i) => ['D' + i, '750', '12,5%']);
  assert.deepEqual(summary(table), expected);
  choose(table, 'D4');
  check(rows.filter(row => row.department === 'D4'));
  table.querySelector('.da-remove').click();
  const native = instrument();
  portal.Engine.module = native.engine;
  table.querySelector('.da-toggle').click();
  assert.deepEqual(summary(table), expected, 'no extra group for the absent blank category');
  assert.equal(native.calls.distribution, 1);
  native.check();
});

test('a selected missing category survives a real language redraw and disappears when the data changes', async () => {
  const replies = { '/me': account(), 'en.json?ver=test': dictionary('en'), 'tenant/logo': { source: 'initials' } };
  const portal = boot({ config: { engineUrl: '', authenticated: true },
    fetch: async url => answer(200, replies[Object.keys(replies).find(k => url.endsWith(k))]) });
  const rows = data(categories);
  portal.views.overview = () => portal.J.h('div');
  portal.views.identity = () => portal.DataTable({ name: 'people', rows, columns });
  for (let i = 0; i < 100 && !portal.App.go; i++) await wait(5);
  portal.App.go('identity');
  const current = () => portal.root.querySelector('.dt');
  current().querySelector('.da-toggle').click();
  choose(current(), 'Não informado');
  const snapshot = current().snapshot()[1];
  const before = current().currentRows();
  await portal.J.setLang('en');
  await wait(20);
  assert.deepEqual(current().snapshot()[1].state.group, snapshot.state.group);
  assert.ok(text(current().querySelector('.da-remove')).includes(dictionary('en')['Não informado']));
  assert.deepEqual(before.map(row => row.id), current().currentRows().map(row => row.id));
  for (const row of before) row.department = 'Equipe';
  current().redraw();
  assert.equal(current().snapshot()[1].state.group, null);
  assert.equal(current().currentRows().length, rows.length);
});

for (const mode of ['old', 'trap', 'invalid']) {
  test(mode + ' module falls back to native ordering and distributions without retaining memory', () => {
    const portal = boot({ config: { engineUrl: '' } });
    const rows = data(names);
    const reference = mount(portal, rows);
    sort(reference.table);
    reference.table.querySelector('.da-toggle').click();
    const expected = reference.table.currentRows(), counts = summary(reference.table);
    const native = instrument(mode);
    portal.Engine.module = native.engine;
    const actual = mount(portal, rows);
    sort(actual.table);
    actual.table.querySelector('.da-toggle').click();
    actual.check(expected);
    assert.deepEqual(summary(actual.table), counts);
    if (mode === 'old') assert.deepEqual(native.calls, { ranks: 0, distribution: 0 });
    else assert.ok(native.calls.ranks && native.calls.distribution);
    native.check();
  });
}

test('a cached page without the tables helper retains search, native ordering and export', () => {
  const portal = boot({ config: { engineUrl: '' }, scripts: PAGE.filter(name => name !== 'tables') });
  const rows = data(names);
  const { table, check } = mount(portal, rows);
  assert.equal(table.querySelector('.da-toggle'), null);
  table.setSearch('Norte Azul');
  sort(table);
  const compare = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;
  check(rows.filter(row => row.displayName === 'Norte Azul').sort((a, b) =>
    !a.department || !b.department ? Number(!a.department) - Number(!b.department) : compare(a.department, b.department)));
});
