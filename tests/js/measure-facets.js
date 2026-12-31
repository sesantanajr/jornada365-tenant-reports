/** Optional benchmark: node tests/js/measure-facets.js. Synthetic data, local DOM shim. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { boot, PLUGIN } = require('./portal.js');
const binary = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
const wasm = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
let calls = 0;
const measured = { ...wasm, j365_facets(...args) { calls++; return wasm.j365_facets(...args); } };
const portal = boot({ config: { engineUrl: '' } });
const median = samples => samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];

function measure(length, cols) {
  let seed = 365;
  const pick = n => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
  const columns = ['platform', 'publisher', 'version', 'intent', 'target', 'coverage'].slice(0, cols)
    .map(key => ({ key, label: key }));
  const rows = Array.from({ length }, (_, id) => ({
    id, platform: 'os' + pick(4), publisher: 'pub' + pick(12), version: 'v' + pick(25),
    intent: 'i' + pick(3), target: 't' + pick(40), coverage: 'c' + pick(2),
  }));
  const timings = [[], []];
  for (let round = 0; round < 16; round++) {
    const results = [];
    for (const run of [round % 2, 1 - round % 2]) {
      portal.Engine.module = run ? measured : null;
      calls = 0;
      let shown;
      const table = portal.DataTable({ rows, columns, facets: columns, name: 'benchmark', onDraw(data) { shown = data; } });
      const inputs = table.querySelectorAll('.facet-bar select');
      const elapsed = [];
      results[run] = [];
      for (const [col, value] of [[0, '=os2'], [1, '=pub3'], [0, '=os1'], [1, ''], [0, '']]) {
        inputs[col].value = value;
        const start = performance.now();
        inputs[col].dispatchEvent(new portal.Event('change', { bubbles: true }));
        elapsed.push(performance.now() - start);
        results[run].push({ shown, counts: inputs.map(input => input.textContent) });
      }
      assert.equal(calls, run ? 5 : 0);
      if (round >= 5) timings[run].push(elapsed);
    }
    for (let i = 0; i < results[0].length; i++) {
      const a = results[0][i], b = results[1][i];
      assert.deepEqual(a.counts, b.counts);
      assert.equal(a.shown.length, b.shown.length);
      assert.ok(a.shown.every((row, j) => row === b.shown[j]));
    }
  }
  for (const [label, choose] of [
    ['first', t => t[0]],
    ['next', t => t.slice(1).reduce((a, b) => a + b) / 4],
    ['all five', t => t.reduce((a, b) => a + b)],
  ]) {
    const [js, rust] = timings.map(runs => median(runs.map(choose)));
    console.log(`${length} × ${cols}, ${label} JS ${js.toFixed(2)} ms, Wasm ${rust.toFixed(2)} ms, ${(js / rust).toFixed(2)}x`);
  }
}
console.log(process.version, process.platform, process.arch);
for (const length of [5000, 60000]) for (const cols of [3, 6]) measure(length, cols);
