/* Rendering and export must agree even on incomplete data and skewed distributions. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, text } = require('./portal.js');

test('distribution keeps zero, unknown and missing coverage distinct', () => {
  const { donut, BAR_DATA } = boot();
  const dist = donut([['Known', 6], ['Zero', 0], ['Unknown', null], ['Blank', ' '], ['Invalid', -1]], { total: 8, every: true });
  assert.deepEqual([...dist.querySelectorAll('.dl')].map(text), ['Known', 'Zero', 'Sem classificação']);
  assert.deepEqual(BAR_DATA.get(dist).items.map(entry => entry[1]), [6, 0, 2]);
  assert.equal(dist.querySelectorAll('.d-seg').length, 2);
  const overlap = donut([['A', 7], ['B', 6]], { total: 8 });
  assert.equal(overlap.querySelectorAll('.d-seg').length, 0);
  assert.equal(BAR_DATA.get(overlap).total, 8);
  assert.equal(overlap.querySelectorAll('.bar-row').length, 2);
});

test('a segment and its keyboard-accessible legend trigger the same filter and restore the total', () => {
  const portal = boot();
  let selected = 0;
  const dist = portal.donut([['A', 10, () => { selected++; }], ['B', 15]]);
  const mark = dist.querySelector('.d-seg');
  const line = dist.querySelector('button.d-row');
  const total = () => text(dist.querySelector('.d-center b'));
  assert.equal(total(), '25');
  mark.dispatchEvent(new portal.Event('mouseenter'));
  assert.ok(line.classList.contains('is-pointed'));
  assert.equal(total(), '10');
  mark.dispatchEvent(new portal.Event('click'));
  assert.equal(selected, 1);
  mark.dispatchEvent(new portal.Event('mouseleave'));
  assert.equal(total(), '25');
  line.dispatchEvent(new portal.Event('focus'));
  assert.equal(total(), '10');
  line.click();
  assert.equal(selected, 2);
  line.dispatchEvent(new portal.Event('blur'));
  assert.equal(total(), '25');
});

test('a very small slice remains visible without growing beyond its value, and the export is exact', async () => {
  const { donut, BAR_DATA } = boot();
  const dist = donut([['Large', 99999], ['Small', 1]]);
  const part = dist.querySelectorAll('.d-seg')[1];
  for (let i = 0; i < 80 && !part.style.strokeDasharray; i++) await new Promise(done => setTimeout(done, 5));
  const width = parseFloat(part.style.strokeDasharray || part.getAttribute('stroke-dasharray'));
  assert.ok(width > 0 && width <= .001, String(width));
  assert.equal(BAR_DATA.get(dist).total, 100000);
  assert.equal(BAR_DATA.get(dist).items[1][1], 1);
});

test('unavailable and invalid bars stay out of the Excel series and cannot fire an action', () => {
  const { barList, BAR_DATA } = boot();
  const refuse = () => assert.fail('unavailable value should not be clickable');
  const chart = barList([['A', 8], ['B', ''], ['C', -1, refuse], ['D', NaN, refuse], ['E', 0]], 12, { every: true });
  assert.deepEqual(BAR_DATA.get(chart).items.map(row => row[1]), [8, 0]);
  assert.equal(chart.querySelectorAll('.bt i').length, 1);
  assert.equal(chart.querySelectorAll('button').length, 0);
});
