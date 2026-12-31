/** Public workbook API and the actual ZIP entries written by the lazy-loaded bundle. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, unzip } = require('./portal.js');

function workbook(options) {
  boot({ scripts: ['xlsx'] });
  return new globalThis.J365Xlsx.Workbook(options);
}

async function contents(book) {
  const files = unzip(Buffer.from(await (await book.blob()).arrayBuffer()));
  return (name) => files['xl/' + name].toString();
}

test('side-by-side tables, independent row spans, explicit overrides and native cell types', async () => {
  const book = workbook();
  const sheet = book.sheet('Dados');
  sheet.table(1, 3, ['D', 'E'], [[10, true], [20, false], [30, null]]);
  sheet.table(0, 0, ['A', 'B'], [[1, 2], [3, 4], [5, 6]]);
  sheet.set(2, 0, -7).set(2, 5, new Date(2026, 0, 2));
  const file = await contents(book);
  const xml = file('worksheets/sheet1.xml');
  assert.deepEqual([...xml.matchAll(/<c r="([A-Z]+[345])"/g)].map((m) => m[1]),
    ['A3', 'B3', 'D3', 'E3', 'F3', 'A4', 'B4', 'D4', 'E4', 'D5', 'E5']);
  assert.match(xml, /<c r="A3"><v>-7<\/v>/);
  assert.match(xml, /<c r="E4" t="b"><v>0<\/v>/);
  assert.match(xml, /<c r="F3"><v>46024<\/v>/);
  assert.match(xml, /<c r="E5"\/>/);
  assert.match(file('tables/table1.xml'), /ref="D2:E5"/);
  assert.match(file('tables/table2.xml'), /ref="A1:B4"/);
});

test('formula-like strings stay quoted, explicit formulas keep their cached result', async () => {
  const book = workbook();
  const style = book.xf({ font: { b: true } });
  const sheet = book.sheet('Valores');
  const labels = ['=1+1', '  +1', '\t-2', '\u200B@exemplo', '\u0001＝2', '\uFEFF=3'];
  labels.forEach((text, i) => sheet.set(i, 0, text, style));
  sheet.set(0, 1, { f: 'SUM(1,2)', v: 3 }).set(1, 1, -2, style);
  const file = await contents(book);
  const xml = file('worksheets/sheet1.xml');
  const styles = file('styles.xml').split(/<cellXfs[^>]*>/)[1].split('</cellXfs>')[0].match(/<xf [^>]*>/g);
  const refs = [...xml.matchAll(/<c r="A\d+" s="(\d+)" t="s">/g)];
  assert.equal(refs.length, labels.length);
  for (const [, id] of refs) assert.match(styles[id], /quotePrefix="1"/);
  assert.doesNotMatch(styles[style], /quotePrefix/);
  assert.equal(xml.match(/<f>/g).length, 1);
  assert.match(xml, /<f>SUM\(1,2\)<\/f><v>3<\/v>/);
  assert.match(xml, /<v>-2<\/v>/);
});

test('Unicode stays intact at Excel limits and truncated names remain unique', async () => {
  const book = workbook();
  const title = 'A'.repeat(30) + '🟢';
  const sheet = book.sheet(title);
  const second = book.sheet(title.toLowerCase());
  assert.equal(sheet.name, 'A'.repeat(30));
  assert.equal(second.name, 'a'.repeat(27) + ' (2)');
  const long = 'B'.repeat(254) + '🟢';
  sheet.table(0, 0, [long, long.toLowerCase()], [['X'.repeat(32765) + '🟢Y', '🟢\uDC00\uDC00Z']]);
  const file = await contents(book);
  const table = file('tables/table1.xml');
  assert.match(table, /name="B{254}"/);
  assert.match(table, /name="b{251} \(2\)"/);
  const text = file('sharedStrings.xml');
  assert.ok(text.includes('X'.repeat(32765) + '…'));
  assert.ok(text.includes('🟢Z'));
  assert.doesNotMatch(text, /\uFFFD/);
});

test('native chart series preserve sheet references, missing points and escaped XML', async () => {
  const book = workbook();
  const sheet = book.sheet("D'Água & Cia");
  sheet.table(0, 0, ['Origem', 'A', 'B'], [['X', 1, 2], ['Y', null, 3]]);
  sheet.chart({
    type: 'col', title: 'Menor < maior', cats: [1, 0, 2, 0], labels: ['X', 'Y'],
    name: 'A', vals: [1, 1, 2, 1], values: [1, null], from: [4, 1], to: [9, 10],
    more: [{ name: 'B', vals: [1, 2, 2, 2], values: [2, 3] }],
  });
  const file = await contents(book);
  const xml = file('charts/chart1.xml');
  assert.match(xml, /Menor &lt; maior/);
  assert.ok(xml.includes("'D''Água &amp; Cia'!$C$2:$C$3"));
  const series = [...xml.matchAll(/<c:numCache>(.*?)<\/c:numCache>/g)];
  assert.equal(series.length, 2);
  assert.doesNotMatch(series[0][1], /<c:pt idx="1">/);
  assert.match(series[1][1], /<c:pt idx="1"><c:v>3<\/c:v>/);
  assert.match(file('drawings/drawing1.xml'), /<xdr:col>4<\/xdr:col>/);
});
