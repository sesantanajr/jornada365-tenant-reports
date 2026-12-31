/** Verify table counts and row identities using the actual plugin and shipped module. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { boot, PLUGIN, text } = require('./portal.js');

const binary = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
const wasm = new WebAssembly.Module(binary);
const selectors = ['platform', 'release', 'publisher'].map(key => ({ key, label: key }));
const sample = (n = 6000) => Array.from({ length: n }, (_, id) => ({
  id, platform: id % 2 ? 'Android' : 'Windows',
  release: [null, '', 0, '2', '10', 'v1', 'v01'][id % 7],
  publisher: ['Á', 'a', 'á', 'A', 'a', 'Á', 'A', 'á'][id % 8],
  name: (id % 2 ? 'Sul' : 'Norte') + ' ' + id,
}));

function tableOf(portal, rows, settings = {}) {
  let shown;
  const table = portal.DataTable({
    name: 'devices', rows, columns: [{ key: 'name', label: 'Nome' }], facets: selectors,
    onDraw(data) { shown = data; }, ...settings,
  });
  const inputs = table.querySelectorAll('.facet-bar select');
  const choose = (i, value) => {
    inputs[i].value = value === null ? '' : '=' + value;
    inputs[i].dispatchEvent(new portal.Event('change', { bubbles: true }));
  };
  const options = () => inputs.map(el => [el.value, el.querySelectorAll('option').map(o => [o.value, text(o)])]);
  return { table, choose, options, shown: () => shown };
}
function sameRows(actual, expected) {
  assert.equal(actual.length, expected.length);
  assert.ok(actual.every((row, i) => row === expected[i]));
}
function verify(portal, actual, reference) {
  assert.deepEqual(actual.options(), reference.options());
  sameRows(actual.shown(), reference.shown());
  sameRows(actual.shown(), portal.TABLE_DATA.get(actual.table).current());
}

for (const lang of ['pt-BR', 'es', 'en']) {
  test('facets in ' + lang + ' preserve empty options, translated counts, collation ties and export order', () => {
    const portal = boot({ lang, config: { engineUrl: '' } });
    const x = new WebAssembly.Instance(wasm).exports;
    let calls = 0;
    const engine = { ...x, j365_facets(...args) { calls++; return x.j365_facets(...args); } };
    const rows = sample(), actual = tableOf(portal, rows), reference = tableOf(portal, rows);
    const changes = [[0, 'Android'], [1, ''], [2, 'a'], [0, 'Windows'], [1, '0'], [2, null], [0, null], [1, null]];
    for (const [i, value] of changes) {
      portal.Engine.module = engine;
      actual.choose(i, value);
      portal.Engine.module = null;
      reference.choose(i, value);
      verify(portal, actual, reference);
    }
    assert.equal(calls, changes.length);
    for (const t of [actual, reference]) t.table.querySelector('.dt-sort').click();
    portal.Engine.module = engine;
    actual.choose(1, '2');
    portal.Engine.module = null;
    reference.choose(1, '2');
    verify(portal, actual, reference);
  });
}

test('same-size scopes, edits, a missing selection and new rows invalidate the index', () => {
  const portal = boot({ config: { engineUrl: '' } });
  const x = new WebAssembly.Instance(wasm).exports;
  const rows = sample(12000);
  const actual = tableOf(portal, rows), reference = tableOf(portal, rows);
  const both = fn => {
    portal.Engine.module = x;
    fn(actual);
    portal.Engine.module = null;
    fn(reference);
    verify(portal, actual, reference);
  };
  both(t => t.choose(0, 'Android'));
  for (const row of rows) if (row.platform === 'Android') row.platform = 'Linux';
  both(t => t.table.redraw());
  assert.equal(actual.shown().length, 0);
  assert.ok(actual.options()[0][1].some(([id, label]) => id === '=Android' && label.endsWith('(0)')));
  both(t => t.choose(0, 'Linux'));
  rows.push({ ...rows[1] });
  both(t => t.table.redraw());
  assert.equal(actual.shown().length, 6001);
  rows.pop();
  for (const q of ['Sul', 'Norte']) {
    both(t => t.table.setSearch(q));
    both(t => t.choose(1, 'v1'));
  }
  for (const side of [1, 0]) {
    both(t => t.table.setRows('same title', r => r.id % 2 === side));
    both(t => t.choose(1, '10'));
  }
});

test('an older module, rejected input and a trap fall back to JS, releasing the allocation', () => {
  const portal = boot({ config: { engineUrl: '' } });
  const x = new WebAssembly.Instance(wasm).exports;
  const rows = sample(), actual = tableOf(portal, rows), reference = tableOf(portal, rows);
  let freed = 0;
  for (const [i, j365_facets] of [undefined, () => -1, () => { throw new Error('interrupted'); }].entries()) {
    portal.Engine.module = { ...x, j365_facets, j365_free(at, bytes) { freed++; x.j365_free(at, bytes); } };
    actual.choose(i, ['Windows', '10', 'Á'][i]);
    portal.Engine.module = null;
    reference.choose(i, ['Windows', '10', 'Á'][i]);
    verify(portal, actual, reference);
    assert.equal(freed, i);
  }
});

test('small tables, duplicate selectors and oversized dictionaries stay in JS', () => {
  const portal = boot({ config: { engineUrl: '' } });
  let allocated = 0;
  portal.Engine.module = { j365_facets() {}, j365_alloc() { allocated++; } };
  tableOf(portal, sample(4999)).choose(0, 'Windows');
  tableOf(portal, sample(), { facets: [selectors[0], selectors[0]] }).choose(0, 'Android');
  const facets = ['id', 'name'].map(key => ({ key, label: key, initialValue: 'absent' }));
  const large = tableOf(portal, sample(), { facets });
  assert.equal(large.shown().length, 0);
  assert.equal(allocated, 0);
});

test('focus loads the shared module once and a selection never waits for the download', async () => {
  const requests = [];
  const portal = boot({ fetch: async (url, options) => {
    requests.push([url, options]);
    return { ok: true, arrayBuffer: async () => binary };
  } });
  const rows = sample();
  const actual = tableOf(portal, rows);
  assert.equal(requests.length, 0);
  actual.table.querySelector('.facet-bar').dispatchEvent(new portal.Event('focusin'));
  actual.choose(0, 'Windows');
  assert.equal(portal.Engine.module, null);
  sameRows(actual.shown(), rows.filter(row => row.platform === 'Windows'));
  const x = await portal.Engine.loading;
  let calls = 0;
  portal.Engine.module = { ...x, j365_facets(...args) { calls++; return x.j365_facets(...args); } };
  actual.choose(1, '2');
  sameRows(actual.shown(), rows.filter(row => row.platform === 'Windows' && row.release === '2'));
  assert.equal(calls, 1);
  assert.deepEqual(requests, [[portal.CFG.engineUrl, { credentials: 'same-origin' }]]);
});
