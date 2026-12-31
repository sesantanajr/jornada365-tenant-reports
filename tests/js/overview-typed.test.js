/** The TypeScript overview runs as a classic view pack, on screen and in the Excel collector. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, wait, text } = require('./portal.js');
const { meta } = require('./samples.js');

async function show(portal, extra, harvesting = false) {
  portal.App.cache = { 'overview{}': { counts: {}, org: {}, domains: [], licenses: [], sources: {}, _meta: meta('overview'), ...extra } };
  const waits = [];
  portal.App.harvesting = harvesting ? waits : null;
  const panel = portal.views.overview();
  portal.App.harvesting = null;
  portal.root.replaceChildren(panel);
  if (harvesting) await Promise.all(waits);
  else await wait(5);
  assert.ok(panel.querySelector('.overview-report'), text(panel));
  return panel;
}

const product = (consumed, enabled) => ({ sku: 'Example', part: 'SAMPLE', seat: true, kind: 'paid', consumed, enabled });
const number = (panel, label) => text(panel.querySelectorAll('.kpi').find(k => text(k.querySelector('.l')) === label).querySelector('.v'));
const policies = { caTotal: 2, caEnabled: 0, caReportOnly: 1, caDisabled: 1 };

test('overview: only a consistent policy breakdown can imply no Conditional Access enforcement', async () => {
  const portal = boot();
  for (const [status, counts] of [
    ['partial', policies],
    ['ok', { ...policies, caDisabled: null }],
    ['ok', { ...policies, caReportOnly: 3 }],
  ]) {
    const panel = await show(portal, { counts, securityDefaults: false, sources: { ca: { status } } });
    assert.ok(panel.querySelector('.overview-policy .overview-empty'));
    assert.equal(panel.querySelector('.insights .danger'), null);
    assert.equal(panel.querySelector('.focus-n'), null);
  }
  const future = await show(portal, { counts: { ...policies, caTotal: 3 }, securityDefaults: false });
  assert.match(text(future.querySelector('.overview-policy')), /Outros estados/);
  assert.equal(future.querySelector('.insights .danger'), null);
  const disabled = await show(portal, { counts: policies, securityDefaults: false });
  assert.match(text(disabled.querySelector('.insights .danger')), /Nenhuma política/);
  disabled.querySelector('.overview-jump').click();
  assert.equal(portal.document.activeElement, disabled.querySelector('.insights h3'));
});

test('overview: a missing or failed inventory cannot look empty or supply a capacity indicator', async () => {
  const portal = boot();
  for (const [status, licenses] of [['ok', null], ['unavailable', [product(6, 5)]]]) {
    const panel = await show(portal, { sources: { licenses: { status } }, licenses });
    const exportData = portal.harvestPanel(panel);
    assert.equal(panel.querySelector('.overview-capacity'), null);
    assert.ok(!exportData.ring);
    assert.match(text(panel.querySelector('.overview-sources')), /Indisponível/);
    assert.match(text(panel), /As atribuições de licenças estão indisponíveis/);
    assert.equal(panel.querySelector('.insights .danger'), null);
  }
  const empty = await show(portal, { licenses: [], sources: { licenses: { status: 'ok' } } });
  assert.match(text(empty), /Nenhum produto foi retornado/);
  const partial = await show(portal, { licenses: [product(9, 10)], sources: { licenses: { status: 'partial' } } });
  assert.equal(partial.querySelector('.overview-capacity'), null);
  assert.ok(!portal.harvestPanel(partial).ring);
  const row = partial.querySelectorAll('.bar-row').find(r => text(r.querySelector('.bl')) === 'Example');
  assert.equal(text(row.querySelector('.bv')), '9', 'no share of a partial total');
});

test('overview: unknown numbers stay unlinked, while a measured zero remains available', async () => {
  const portal = boot();
  const counts = Object.freeze({ users: 4, disabled: 0, guests: 6, devices: -1, apps: NaN, intuneDevices: 0 });
  const panel = await show(portal, { counts, sources: { directory: { status: 'partial' } } });
  const chart = Object.fromEntries(panel.querySelectorAll('.bar-row').map(row =>
    [text(row.querySelector('.bl')), [text(row.querySelector('.bv b')), row.tagName]]));
  assert.deepEqual(chart['Membros'], ['—', 'LI']);
  assert.deepEqual(chart['Convidados'], ['—', 'LI']);
  assert.deepEqual(chart['Contas desabilitadas'], ['0', 'BUTTON']);
  assert.equal(number(panel, 'Dispositivos (Entra)'), '—');
  assert.equal(number(panel, 'Dispositivos (Intune)'), '0');
  assert.equal(number(panel, 'App registrations'), '—');
  const unread = await show(portal, { counts, sources: { directory: { status: 'unavailable' } } });
  assert.equal(number(unread, 'Usuários'), '—');
  assert.equal(counts.users, 4);
});

test('overview: occupancy, export and sort use one validation rule and retain exact ratios', async () => {
  const portal = boot();
  const panel = await show(portal, {
    licenses: [product(57, 200), product(3, null), product(0, 0), product(4, 3)],
    sources: { licenses: { status: 'ok' } },
  }, true);
  const table = portal.TABLE_DATA.get(panel.querySelector('.dt'));
  const column = table.columns.find(c => c.key === 'occupancy');
  assert.deepEqual(table.rows.map(column.export), [29, null, null, 133]);
  assert.deepEqual(table.rows.map(column.sortValue), [57 / 200, null, null, 4 / 3]);
  assert.deepEqual(panel.querySelectorAll('.dt .meter b').map(text), ['29%', '133%']);
  assert.equal(panel.querySelector('.overview-shortcuts'), null);
  const exportData = portal.harvestPanel(panel);
  assert.ok(!exportData.ring);
  assert.ok(exportData.tables.some(t => t.name === 'fontes' && t.rows[0].status === 'Consultado'));
});
