/** Compare ISO columns with the portal's own stable JS sort, including the export path. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { boot, PLUGIN } = require('./portal.js');

const binary = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
const wasm = new WebAssembly.Module(binary);
const cases = [
  '2026-12-01T12:00:00.100Z', '', '2026-12-01T12:00:00Z', '2026-12-01', '2025-10-02',
  '0001-01-01T00:00:00Z', '2026-12-01T12:00:00.123456789+02:00', '2026-12-01T12:00:00-03:00',
  '2026-12-01T12:00:00', '2026-12-01T12:00:00Z', '2026-12-01T12:00:00.1Z', '0001-01-01', undefined, null,
];
const sample = (count = 6000) => Array.from({ length: count }, (_, id) => ({ id, lastSignIn: cases[id % cases.length] }));
const tableOf = (portal, rows) => portal.DataTable({
  rows, name: 'sample',
  columns: [{ key: 'lastSignIn', label: 'Último login', render: (r) => portal.J.fmtDate(r.lastSignIn) }],
});
const click = (table) => table.querySelector('.dt-sort').click();
function identical(actual, expected) {
  assert.equal(actual.length, expected.length);
  assert.ok(expected.every((row, i) => actual[i] === row), 'every position, including ties and missing dates');
}

for (const lang of ['pt-BR', 'es', 'en']) {
  test('ISO dates in ' + lang + ' have the same stable order on screen and in the export', () => {
    const portal = boot({ lang, config: { engineUrl: '' } });
    const x = new WebAssembly.Instance(wasm).exports;
    let calls = 0;
    const instrumented = { ...x, j365_order_iso(...args) { calls++; return x.j365_order_iso(...args); } };
    const rows = sample(), table = tableOf(portal, rows);
    for (const direction of ['ascending', 'descending']) {
      portal.Engine.module = instrumented;
      click(table);
      const exported = portal.TABLE_DATA.get(table).current();
      portal.Engine.module = null;
      const fallback = table.currentRows();
      identical(exported, fallback);
      assert.equal(table.querySelector('th').getAttribute('aria-sort'), direction);
      assert.equal(exported.at(-1).lastSignIn, '0001-01-01T00:00:00Z');
    }
    assert.equal(calls, 4);
    assert.ok(rows.every((row, i) => row.id === i));
  });
}

test('a failed date sort releases its buffer and retains the result from JavaScript', () => {
  const portal = boot({ config: { engineUrl: '' } });
  const x = new WebAssembly.Instance(wasm).exports;
  const table = tableOf(portal, sample());
  click(table);
  const reference = table.currentRows();
  let released = 0;
  portal.Engine.module = { ...x, j365_order_iso() { throw new Error('interrupted'); },
    j365_free(at, bytes) { released++; x.j365_free(at, bytes); } };
  identical(table.currentRows(), reference);
  assert.equal(released, 1);
  portal.Engine.module = { ...x, j365_order_iso: undefined }; // cached 1.1.0
  identical(table.currentRows(), reference);
});

test('mixed types, free text, non-ASCII suffixes and oversized keys never enter Wasm', () => {
  const portal = boot({ config: { engineUrl: '' } });
  const x = new WebAssembly.Instance(wasm).exports;
  let allocated = 0;
  const instrumented = { ...x, j365_alloc(size) { allocated++; return x.j365_alloc(size); } };
  for (const value of [0, 'Álvaro', '2026-01-01Tβ', '2026-01-01T12:13:14.' + '1'.repeat(80)]) {
    const rows = sample(5000);
    rows.at(-1).lastSignIn = value;
    const table = tableOf(portal, rows);
    click(table);
    const reference = table.currentRows();
    portal.Engine.module = instrumented;
    identical(table.currentRows(), reference);
    portal.Engine.module = null;
  }
  assert.equal(allocated, 0);
});
