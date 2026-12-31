/** Exercise the exact little-endian ABI of the WebAssembly module shipped with WordPress. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const plugin = process.env.J365TP_TEST_PLUGIN || path.resolve(__dirname, '../../wordpress/jornada365-tenant-portal');
const binary = fs.readFileSync(path.join(plugin, 'assets/wasm/j365-engine.wasm'));
const x = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
const absent = 0xffffffff;

// Exercise an unaligned subrange with guard bytes. Reopen views after a call
// since the Wasm allocator may have enlarged the memory.
function withBuffer(words, run) {
  const bytes = words * 4;
  const at = x.j365_alloc(bytes + 8);
  const ptr = at + 3;
  const view = () => new DataView(x.memory.buffer, ptr, bytes);
  const all = () => new Uint8Array(x.memory.buffer, at, bytes + 8);
  try {
    all().fill(0xa5);
    run({ ptr, bytes, view });
    assert.ok(all().subarray(0, 3).every(b => b === 0xa5));
    assert.ok(all().subarray(3 + bytes).every(b => b === 0xa5));
  } finally { x.j365_free(at, bytes + 8); }
}

test('the same module still handles posture, faceted filtering and numeric and ISO keys', () => {
  for (const name of ['j365_analyze', 'j365_facets', 'j365_order', 'j365_order_iso', 'j365_order_ranks', 'j365_distribution']) {
    assert.equal(typeof x[name], 'function', name);
  }
});

function checkOrder(codes, ranks, descending) {
  const rows = codes.length;
  withBuffer(rows, ({ ptr, bytes, view }) => {
    const input = view();
    codes.forEach((code, i) => input.setUint32(4 * i, code, true));
    assert.equal(x.j365_order_ranks(ptr, bytes, rows, ranks, descending), 1);
    const output = view();
    const seen = new Uint8Array(rows);
    let lastKey = -1, lastPosition = -1;
    for (let i = 0; i < rows; i++) {
      const position = output.getUint32(i * 4, true);
      assert.ok(position < rows && !seen[position], 'permutation of the original positions');
      seen[position] = 1;
      const code = codes[position];
      const key = !code ? ranks + 1 : descending ? ranks - code : code;
      assert.ok(key > lastKey || (key === lastKey && position > lastPosition), 'stable, missing values last');
      lastKey = key;
      lastPosition = position;
    }
  });
}

function checkDistribution(codes, ranks) {
  const rows = codes.length, slots = ranks + 1;
  withBuffer(rows + 2 * slots, ({ ptr, bytes, view }) => {
    const counts = new Uint32Array(slots);
    const first = new Uint32Array(slots).fill(absent);
    const input = view();
    codes.forEach((code, i) => {
      input.setUint32(4 * i, code, true);
      if (counts[code]++ === 0) first[code] = i;
    });
    assert.equal(x.j365_distribution(ptr, bytes, rows, ranks), 1);
    const output = view();
    assert.ok(codes.every((code, i) => output.getUint32(i * 4, true) === code), 'input codes unchanged');
    for (let i = 0; i < slots; i++) {
      assert.equal(output.getUint32((rows + i) * 4, true), counts[i]);
      assert.equal(output.getUint32((rows + slots + i) * 4, true), first[i]);
    }
  });
}

test('stable sort with ties, sparse ranks and an entirely missing column', () => {
  for (const descending of [0, 1]) {
    checkOrder(Uint32Array.from({ length: 5000 }, (_, i) => [0, 3, 1, 0, 1, 8192, 3][i % 7]), 8192, descending);
    checkOrder(new Uint32Array(5000), 1, descending);
  }
});

test('distribution distinguishes position zero from absent categories and counts blanks', () => {
  checkDistribution([0], 1);
  checkDistribution([8192], 8192);
  checkDistribution([3, 1, 3, 0, 0, 6, 1], 7);
});

test('both operations accept 500,000 positions and 8,192 non-empty ranks', () => {
  const codes = Uint32Array.from({ length: 500000 }, (_, i) => (i * 65537) % 8193);
  checkOrder(codes, 8192, 0);
  checkOrder(codes, 8192, 1);
  checkDistribution(codes, 8192);
  checkDistribution(new Uint32Array(500000).fill(1), 1);
});

test('malformed lengths, dimensions and codes return zero without changing the buffer', () => {
  withBuffer(5004, ({ ptr, bytes, view }) => {
    const input = view();
    for (let i = 0; i < 5000; i++) input.setUint32(i * 4, 1, true);
    const before = new Uint8Array(view().buffer, ptr, bytes).slice();
    for (const [len, rows, ranks] of [[19996, 4999, 1], [19999, 5000, 1], [20000, 5000, 0], [20000, 5000, 8193], [0, 500001, 1]]) {
      assert.equal(x.j365_order_ranks(ptr, len, rows, ranks, 0), 0);
    }
    for (const [len, rows, ranks] of [[16, 0, 1], [bytes - 1, 5000, 1], [bytes, 5000, 0], [bytes, 5000, 8193], [0, 500001, 1]]) {
      assert.equal(x.j365_distribution(ptr, len, rows, ranks), 0);
    }
    assert.deepEqual(new Uint8Array(view().buffer, ptr, bytes), before);
    for (const code of [2, 65537, absent]) {
      view().setUint32(4999 * 4, code, true);
      const original = new Uint8Array(view().buffer, ptr, bytes).slice();
      assert.equal(x.j365_order_ranks(ptr, 20000, 5000, 1, 1), 0);
      assert.equal(x.j365_distribution(ptr, bytes, 5000, 1), 0);
      assert.deepEqual(new Uint8Array(view().buffer, ptr, bytes), original);
    }
  });
});
