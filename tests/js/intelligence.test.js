/** Evidence, coverage and denominators of the three Security and AI reports. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, wait, text, answer } = require('./portal.js');

async function open(view, data, lang = 'pt-BR') {
  const portal = boot({ lang, fetch: async (url) => {
    const route = String(url).split('/j365tp/v1/')[1];
    if (route === 'reports/' + view) return answer(200, { job: { status: 'done', type: view, job_id: 'ready' } });
    if (/\/result$/.test(route)) return answer(200, { ...data, _meta: { generated_at: '2026-10-30T15:01:00Z' } });
    return answer(200, { discarded: true });
  } });
  const panel = portal.views[view]();
  portal.root.replaceChildren(panel);
  for (let i = 0; i < 200 && !panel.querySelector('.intel-report'); i++) await wait(3);
  assert.ok(panel.querySelector('.intel-report'), text(panel));
  assert.doesNotMatch(text(panel), /\bundefined\b|\bnull\b|NaN|Infinity|\[object/);
  const meta = portal.harvestPanel(panel);
  const table = panel.querySelector('.dt');
  return { panel, meta, table, first: table && portal.TABLE_DATA.get(table), content: text(panel) };
}
const counts = (app, enabled, active) => ({
  app, enabled, active,
  inactive: enabled == null || active == null || enabled < active ? null : enabled - active,
  rate: enabled && active != null && active <= enabled ? 100 * active / enabled : null,
});
const ok = { kind: 'ok' };

test('Copilot 0/0 is valid, does not yield a zero percent and draws no empty donut', async () => {
  const { content, panel, meta } = await open('copilot', { summary: counts('Any', 0, 0), rows: [counts('Word', 0, 0)] });
  assert.match(content, /zero contas habilitadas e zero ativas/);
  assert.match(content, /48 horas/);
  assert.doesNotMatch(content, /0%|contagens ausentes/i);
  assert.equal(panel.querySelector('.donut'), null);
  assert.equal(meta.limits.length, 0);
});

test('Copilot lists missing and inconsistent apps separately and never charts them as zero', async () => {
  const { content, panel, first, meta } = await open('copilot', {
    summary: counts('Any', 6, 0),
    rows: [counts('Excel', 6, 0), counts('Word', null, null), counts('Loop', 5, 7), { ...counts('Edge', null, 1), invalid: true }],
  });
  assert.match(content, /contagens em Word\./);
  assert.match(content, /inválida em Loop, Edge\./);
  assert.match(text(panel.querySelector('ul.bars')), /Excel/);
  assert.doesNotMatch(text(panel.querySelector('ul.bars')), /Word|Loop|Edge/);
  assert.deepEqual(first.rows.map((r) => r.state), ['measured', 'missing', 'conflict', 'conflict']);
  assert.ok(meta.limits.length && meta.coverageNote);
});

test('Copilot distinguishes a missing or impossible tenant total from a valid 0/0 in all languages', async () => {
  for (const [lang, missing, conflict] of [['pt-BR', 'está incompleto', 'é inconsistente'], ['en', 'is incomplete', 'is inconsistent'], ['es', 'está incompleto', 'es incoherente']]) {
    for (const [summary, message] of [[counts('Any', null, null), missing], [counts('Any', 2, 3), conflict]]) {
      const { content, meta } = await open('copilot', { summary, rows: [] }, lang);
      assert.ok(content.includes(message), content);
      assert.ok(meta.coverageNote);
    }
  }
});

const grants = [
  ['tenant', 'AgentInstance.ReadWrite.All'], ['individual', 'AgentIdentity.ReservedWrite.All'],
  ['application', 'AiEnterpriseInteraction.Read.All'], ['application', 'AgentIdentityBlueprint.AddRemoveCreds.All'],
].map(([mode, permission], index) => ({ mode, permission, name: 'App ' + index, client: String(index), grants: 1 }));
test('AI review ranks unattended writes first, does not infer writes from All and keeps unknown verbs unclassified', async () => {
  const { first, panel, table } = await open('aigov', { sources: { aiRoles: ok, aiGrants: ok }, rows: grants });
  assert.match(text(panel.querySelector('.intel-lead')), /App 3/);
  assert.deepEqual(first.rows.map((r) => r.ability), ['change', 'read', 'change', 'verify']);
  assert.deepEqual(first.rows.map((r) => r.mode), ['application', 'application', 'tenant', 'individual']);
  const button = [...panel.querySelectorAll('.kpi.link')].find((el) => text(el).includes('Linhas com escrita'));
  button.click();
  assert.equal(table.currentRows().length, 2);
  assert.equal(grants[0].ability, undefined, 'the cached rows remain untouched');
});

const audit = {
  sources: { changes: ok }, summary: { total: 106, success: 96, failure: 10, other: 0 },
  rows: [
    { category: 'UserManagement', action: 'Update user', total: 4, success: 0, failure: 4, other: 0 },
    { category: 'ApplicationManagement', action: 'Create app', total: 100, success: 94, failure: 6, other: 0 },
    { category: 'Policy', action: 'Create policy', total: 2, success: 2, failure: 0, other: 0 },
  ],
};
test('Entra separates contribution to failures from failure rate within the operation', async () => {
  const { panel, first, table } = await open('changes', audit);
  const lead = text(panel.querySelector('.intel-lead'));
  assert.match(lead, /Create app/);
  assert.match(lead, /6 de 10.*60%/);
  assert.match(lead, /6 de 100 eventos/);
  assert.equal(first.rows[0].within, .06);
  assert.equal(first.rows[0].share, .6);
  panel.querySelector('.intel-action').click();
  assert.equal(table.currentRows().length, 2);
  assert.match((await open('changes', audit, 'en')).content, /Filter Entra audit logs/);
  assert.match((await open('changes', audit, 'es')).content, /filtre la auditoría/);
});

test('Entra qualifies a sample and omits an ill-defined failure share when no failures occurred', async () => {
  const partial = await open('changes', { ...audit, sources: { changes: { kind: 'partial' } } });
  assert.match(partial.content, /amostra parcial/);
  assert.equal(partial.panel.querySelector('.trendline'), null);
  assert.ok(partial.meta.limits.length);
  const complete = await open('changes', { ...audit, summary: { ...audit.rows[2] }, rows: [audit.rows[2]] });
  assert.equal(complete.first.rows[0].share, null);
  assert.equal(complete.panel.querySelector('.intel-lead'), null);
});
