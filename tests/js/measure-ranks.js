/** Optional local benchmark: node tests/js/measure-ranks.js. No network or tenant data. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { boot, PLUGIN } = require('./portal.js');

const binary = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
const wasm = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
const portal = boot({ lang: 'pt-BR', config: { engineUrl: '' } });
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
let calls = 0;
const measured = { ...wasm, j365_order_ranks(...args) {
  const result = wasm.j365_order_ranks(...args);
  if (result === 1) calls++;
  return result;
} };

function data(length, cardinality) {
  const labels = Array.from({ length: cardinality }, (_, i) => 'Ação ' + (i + 1));
  // Include two collator ties with "Ação 2", not just exact duplicates.
  labels[0] = 'Acao 02';
  labels[2] = 'AÇÃO 2';
  let seed = 365;
  const pick = n => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
  const values = Array.from({ length }, (_, i) => i < cardinality ? labels[i]
    : i % 29 ? labels[pick(cardinality)] : i % 2 ? null : '');
  for (let i = values.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values.map((department, id) => ({ id, department }));
}

function measure(length, cardinality) {
  const rows = data(length, cardinality);
  const table = portal.DataTable({ rows, name: 'departments', columns: [{ key: 'department', label: 'Departamento' }] });
  table.querySelector('.dt-sort').click();
  const reference = table.currentRows();
  const timings = [[], []];
  calls = 0;
  // Both paths include table key extraction and result reconstruction.
  // Alternate order within each pair. Discard five warm-ups, then take 21 samples.
  for (let i = 0; i < 26; i++) {
    for (const run of [i % 2, 1 - (i % 2)]) {
      portal.Engine.module = run ? measured : null;
      const before = calls;
      const start = performance.now();
      const result = table.currentRows();
      const elapsed = performance.now() - start;
      assert.equal(calls - before, run, 'each accelerated query must complete j365_order_ranks exactly once');
      assert.equal(result.length, reference.length);
      assert.ok(result.every((row, j) => row === reference[j]), 'identical positions, including ties and blanks');
      if (i >= 5) timings[run].push(elapsed);
    }
  }
  portal.Engine.module = null;
  assert.ok(rows.every((row, i) => row.id === i), 'original rows remain in input order');
  const [js, rust] = timings.map(median);
  console.log(`${length} rows, ${cardinality} labels: JS ${js.toFixed(2)} ms, Wasm ${rust.toFixed(2)} ms, ${(js / rust).toFixed(2)}x, ${calls} rank calls`);
}

console.log(process.version, process.platform, process.arch, 'pt-BR');
for (const length of [5000, 60000]) for (const cardinality of [64, 512]) measure(length, cardinality);
