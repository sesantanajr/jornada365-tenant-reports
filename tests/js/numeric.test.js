/** Compare the shipped Rust module with the actual JavaScript table fallback. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { boot, PLUGIN } = require('./portal.js');

const wasm = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
const sample = (length = 6000) => {
  const cases = [null, -0, 4.2, undefined, 0, -0.1, 4.2, Number.MAX_VALUE, -Number.MAX_VALUE, ''];
  return Array.from({ length }, (_, id) => ({ id, amount: cases[id % cases.length], name: 'Item ' + id }));
};
const makeTable = (portal, rows) => portal.DataTable({
  rows, name: 'sample', columns: [{ key: 'amount', label: 'Valor' }, { key: 'name', label: 'Nome' }],
});
const hover = (portal, table) => table.querySelector('thead').dispatchEvent(new portal.Event('pointerenter'));
const click = (table, column = 0) => table.querySelectorAll('.dt-sort')[column].click();

test('large numeric sorts share the posture module, preserve ties and leave missing values last', async () => {
  const requests = [];
  const portal = boot({ fetch: async (url, options) => {
    requests.push([url, options]);
    return { ok: true, arrayBuffer: async () => wasm };
  } });
  const { Engine } = portal;
  const small = makeTable(portal, sample(100));
  hover(portal, small);
  click(small);
  const rows = sample(60000), table = makeTable(portal, rows);
  assert.equal(requests.length, 0, 'neither a small sort nor rendering the large table downloads the module');
  hover(portal, table);
  assert.equal(requests.length, 1);
  const x = await Engine.load();
  let calls = 0;
  Engine.module = { ...x, j365_order(...args) { calls++; return x.j365_order(...args); } };
  for (const direction of [1, -1]) {
    click(table);
    const actual = portal.TABLE_DATA.get(table).current();
    const key = (r) => Number.isFinite(r.amount) ? direction * r.amount : Infinity;
    const expected = rows.slice().sort((a, b) => key(a) - key(b));
    assert.ok(actual.every((row, i) => row === expected[i]), 'the exported rows retain their identity and order');
    assert.equal(actual.length, rows.length);
    assert.equal(actual.at(-1).amount, '');
  }
  assert.equal(calls, 4, 'screen and export in each direction');
  assert.ok(rows.every((row, i) => row.id === i), 'the source array was not sorted in place');
  const result = await Engine.analyze({});
  assert.ok(result.coverage.rules > 0);
  assert.deepEqual(requests, [[portal.CFG.engineUrl, { credentials: 'same-origin' }]]);
});

test('cold, missing, incompatible and failing modules all retain the JS sort', async () => {
  const portal = boot({ fetch: async () => ({ ok: false, status: 404 }) });
  const { Engine } = portal;
  const rows = sample(), table = makeTable(portal, rows);
  hover(portal, table);
  click(table);
  const reference = table.currentRows();
  assert.equal(reference[0].amount, -Number.MAX_VALUE);
  await assert.rejects(Engine.loading, /404/);
  assert.deepEqual(table.currentRows(), reference);
  Engine.module = {};
  assert.deepEqual(table.currentRows(), reference);
  const { instance } = await WebAssembly.instantiate(wasm);
  const x = instance.exports;
  let released = 0;
  Engine.module = { ...x, j365_order() { throw new Error('interrupted'); },
    j365_free(at, size) { released++; x.j365_free(at, size); } };
  assert.deepEqual(table.currentRows(), reference);
  assert.equal(released, 1);
  click(table, 1);
  assert.deepEqual(table.currentRows().slice(0, 11).map((r) => r.id), Array.from({ length: 11 }, (_, i) => i));
  rows.at(-1).amount = 'mixed';
  click(table);
  assert.equal(released, 1, 'text and mixed columns do not enter the numeric sorter');
});
