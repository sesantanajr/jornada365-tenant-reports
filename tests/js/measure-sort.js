/** Optional local measurement: node tests/js/measure-sort.js. No network or tenant data. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { boot, PLUGIN } = require('./portal.js');

const wasm = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
const engine = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
const portal = boot({ config: { engineUrl: '' } });
const median = (samples) => samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];

function measure(length, name, value) {
  const rows = Array.from({ length }, (_, id) => ({ id, value: value(id) }));
  const table = portal.DataTable({ rows, name, columns: [{ key: 'value', label: 'Valor' }] });
  table.querySelector('.dt-sort').click();
  const reference = table.currentRows();
  const timings = [[], []];
  // Alternate which implementation runs first. Skip five warm-up rounds.
  for (let i = 0; i < 26; i++) {
    for (const run of [i % 2, 1 - (i % 2)]) {
      portal.Engine.module = run ? engine : null;
      const start = performance.now();
      const result = table.currentRows();
      const elapsed = performance.now() - start;
      if (i >= 5) timings[run].push(elapsed);
      assert.equal(result.length, reference.length);
      assert.ok(result.every((row, j) => row === reference[j]));
    }
  }
  portal.Engine.module = null;
  const [js, rust] = timings.map(median);
  console.log(`${length} ${name} JS ${js.toFixed(2)} ms, Wasm ${rust.toFixed(2)} ms, ${(js / rust).toFixed(2)}x`);
}

console.log(process.version, process.platform, process.arch);
for (const length of [5000, 60000]) {
  let seed = 365;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  measure(length, 'days', (i) => i % 29 ? Math.floor(random() * 366) : null);
  measure(length, 'scores', () => random() * 100);
  measure(length, 'ordered', (i) => i);
}
