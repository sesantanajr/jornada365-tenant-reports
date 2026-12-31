/** node --test standalone/Tests/engine.test.mjs (Node 24+). No network or tenant data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const binary = readFileSync(new URL('../../wordpress/jornada365-tenant-portal/assets/wasm/j365-engine.wasm', import.meta.url));
const fresh = name => import(`../UI/src/engine.ts?test=${name}`);
const rows = Array.from({ length: 6000 }, (_, id) => ({
  id,
  score: [0, -0, null, 42.5, -3, 17, 1e4, NaN, Infinity][id % 9],
  day: ['2026-11-12', '2026-11-12T14:05:23.123Z', '', '2026-01-01T00:00:00-03:00', '0001-01-01T00:00:00Z', null, '2025-11-12'][id % 7],
  label: ['Área 2', 'aRea 2', 'Área 10', 'Área 02', 'ÁREA 2', 'Año', null, '', 'Ano'][id % 9],
  enabled: [true, null, false][id % 3],
}));
const sameOrder = (actual, expected) => {
  assert.equal(actual.length, expected.length);
  assert.ok(actual.every((row, i) => row === expected[i]), 'same objects, same positions, including ties');
};

test('the actual module loads once, without blocking the first query', async t => {
  const { createTableEngine, prepareEngine } = await fresh('cold');
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(binary));
  const table = createTableEngine(rows, r => [r.label]);
  assert.equal(fetch.mock.callCount(), 0);
  const pending = prepareEngine();
  const first = table.query('', r => r.score);
  assert.equal(prepareEngine(), pending);
  assert.equal(await pending, true);
  sameOrder(table.query('', r => r.score), first);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(fetch.mock.calls[0].arguments, ['/assets/j365-engine.wasm', { credentials: 'same-origin', redirect: 'error' }]);
  assert.ok(rows.every((r, i) => r.id === i));
});

function instrument(t, modify) {
  const x = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
  t.mock.method(globalThis, 'fetch', async () => new Response(binary));
  t.mock.method(WebAssembly, 'instantiate', async () => ({ instance: { exports: { ...x, ...modify(x) } } }));
}

for (const locale of ['pt-BR', 'en', 'es']) {
  test(`native and Wasm sorts preserve ties, collation and missing values in ${locale}`, async t => {
    const { createTableEngine, prepareEngine } = await fresh(locale);
    const table = createTableEngine(rows, r => [r.id, r.label], locale);
    const fields = ['score', 'day', 'label', 'enabled'];
    const actions = fields.flatMap(key => [1, -1].map(dir => () => table.query('', r => r[key], dir)));
    const expected = actions.map(run => run());
    assert.equal(expected[0][0].score, -3);
    assert.equal(expected[1][0].score, 1e4);
    assert.equal(expected[2][0].day, '2025-11-12');
    assert.equal(expected[3][0].day, '2026-11-12T14:05:23.123Z');
    assert.equal(expected[6][0].enabled, false);
    assert.equal(expected[7][0].enabled, true);
    let numbers = 0, dates = 0, freed = 0;
    instrument(t, x => ({
      j365_order(...args) { numbers++; return x.j365_order(...args); },
      j365_order_iso(...args) { dates++; return x.j365_order_iso(...args); },
      j365_free(...args) { freed++; x.j365_free(...args); },
    }));
    assert.equal(await prepareEngine(), true);
    actions.forEach((run, i) => sameOrder(run(), expected[i]));
    assert.deepEqual({ numbers, dates, freed }, { numbers: 6, dates: 2, freed: 8 });
    // Small selections and arbitrary high-cardinality text stay in JavaScript.
    table.query('área 10', r => r.score);
    table.query('', r => 'name ' + r.id);
    assert.equal(freed, 8);
  });
}

test('search is lazy, insensitive to accents and case, and cannot span two cells', async () => {
  const { createTableEngine } = await fresh('search');
  let reads = 0;
  const source = [['SÃO', 'Paulo'], ['José', 'Norte'], ['Josefina', 'Sul'], ['Árbol', 'Bogotá']];
  const table = createTableEngine(source, row => { reads++; return row; });
  const empty = table.query('');
  empty.pop();
  assert.equal(reads, 0);
  sameOrder(table.query('  JóSÉ '), source.slice(1, 3));
  sameOrder(table.query('joseF'), [source[2]]);
  sameOrder(table.query('J'), source.slice(1, 3));
  sameOrder(table.query('sao paulo'), []);
  sameOrder(table.query('arbol'), [source[3]]);
  sameOrder(table.query(''), source);
  assert.equal(reads, source.length);
});

test('data beyond the retained character budget is still searched', async () => {
  const { createTableEngine } = await fresh('budget');
  const source = Array.from({ length: 9 }, (_, i) => ['a'.repeat(1_000_000) + i]);
  const table = createTableEngine(source, row => row);
  sameOrder(table.query('a8'), [source[8]]);
  sameOrder(table.query('a7'), [source[7]]);
});

test('a previous module without date sorting and a numeric trap preserve fallback order and free buffers', async t => {
  const { createTableEngine, prepareEngine } = await fresh('old');
  let freed = 0;
  instrument(t, x => ({
    j365_order_iso: undefined,
    j365_order() { throw new Error('trap'); },
    j365_free(...args) { freed++; x.j365_free(...args); },
  }));
  const table = createTableEngine(rows, r => [r.id]);
  const days = table.query('', r => r.day);
  const scores = table.query('', r => r.score);
  assert.equal(await prepareEngine(), true);
  sameOrder(table.query('', r => r.day), days);
  sameOrder(table.query('', r => r.score), scores);
  assert.equal(freed, 1);
});

test('failed load and an invalid module do not interrupt search or ordering', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  for (const mode of ['missing', 'invalid']) {
    if (mode === 'invalid') fetch.mock.mockImplementation(async () => new Response('not wasm'));
    const { createTableEngine, prepareEngine } = await fresh(mode);
    assert.equal(await prepareEngine(), false);
    const table = createTableEngine(rows, r => [r.label]);
    assert.equal(table.query('', r => r.score)[0].score, -3);
    assert.equal(table.query('area 10')[0].label, 'Área 10');
  }
});
