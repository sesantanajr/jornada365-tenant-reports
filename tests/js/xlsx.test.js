/** The Excel file: its contents and the time it takes from the page. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, wait, unzip } = require('./portal.js');
const samples = require('./samples.js');

const bytesOf = async (blob) => Buffer.from(await blob.arrayBuffer());

test('the workbook keeps values, dates and text that looks like a formula', async () => {
  boot();
  const book = new globalThis.J365Xlsx.Workbook({ title: 'T' });
  const sheet = book.sheet('Dados');
  sheet.set(0, 0, 'Título').height(1, 30);
  sheet.table(2, 1, ['Nome', 'Nome', 'Quando'], [['=1+1', 5, new Date('2026-01-02T03:04:05Z')], ['a\u0001<b>\ud800', null, true], ['a\u0001<b>\ud800', -1.5, undefined]], { colStyles: [0, 1, 2] });
  sheet.set(4, 1, 'por cima').set(4, 6, 'fora da tabela');
  const files = unzip(await bytesOf(await book.blob()));
  const xml = files['xl/worksheets/sheet1.xml'].toString();
  const strings = [...files['xl/sharedStrings.xml'].toString().matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]);
  const cell = (at) => { const m = xml.match(new RegExp(`<c r="${at}"([^>]*?)(?:/>|>(?:<f>.*?</f>)?<v>(.*?)</v></c>)`)); return m && (m[2] === undefined ? null : /t="s"/.test(m[1]) ? strings[m[2]] : Number(m[2])); };
  assert.deepEqual(['A1', 'B3', 'C3', 'D3'].map(cell), ['Título', 'Nome', 'Nome (2)', 'Quando']);
  assert.deepEqual(['B4', 'C4'].map(cell), ['=1+1', 5]);
  assert.ok(Math.abs(cell('D4') - 46024) < 1.5, 'a date is a number of days: ' + cell('D4'));
  assert.deepEqual(['B5', 'C5', 'D5', 'G5'].map(cell), ['por cima', null, 1, 'fora da tabela']);
  assert.deepEqual(['B6', 'C6', 'D6'].map(cell), ['a&lt;b&gt;', -1.5, null]);
  assert.deepEqual([...xml.matchAll(/<row r="(\d+)"/g)].map((m) => +m[1]), [1, 2, 3, 4, 5, 6]);
  assert.match(xml, /<dimension ref="A1:G6"\/>/);
  assert.match(files['xl/tables/table1.xml'].toString(), /ref="B3:D6"/);
});

for (const format of ['Excel', 'CSV']) {
  test(`the page keeps answering while ${format} is written`, async () => {
    const portal = boot(), rows = Array.from({ length: 9000 }, (_, i) => samples.user(i, { displayName: 'Pessoa ' + i, lastSignIn: new Date(Date.now() - i * 6e4).toISOString() }));
    portal.App.cache = new Proxy({}, { get: (_, key) => (String(key).startsWith('identity') ? samples.identity(rows) : undefined), set: () => true });
    const panel = portal.views.identity();
    portal.root.replaceChildren(panel);
    await wait(5);
    const button = panel.querySelectorAll('.dt button').find((b) => (b.getAttribute('title') || '').endsWith(format));
    globalThis.__blobs.length = 0;
    let worst = 0, last = performance.now(), watching = true;
    const started = last;
    (function beat() { const now = performance.now(); worst = Math.max(worst, now - last); last = now; if (watching) setImmediate(beat); })();
    button.click();
    assert.equal(button.disabled, true);
    while (!globalThis.__blobs.length) await wait(1);
    watching = false;
    const total = performance.now() - started;
    await wait(5);
    assert.equal(button.disabled, false);
    assert.ok(worst < Math.max(120, total * 0.4), `held the page for ${Math.round(worst)} of ${Math.round(total)} ms`);
    const bytes = await bytesOf(globalThis.__blobs[0]);
    if (format === 'CSV') assert.equal(bytes.toString().split('\r\n').length, 9001);
    else {
      const files = unzip(bytes);
      assert.equal([...files['xl/worksheets/sheet2.xml'].toString().matchAll(/<row r="(\d+)"/g)].at(-1)[1], '9006'); // title, links and table heading: 6 rows
      assert.ok(files['xl/sharedStrings.xml'].includes('>Pessoa 8999<'));
    }
  });
}
