/** Scores and workloads: the period of the Identity Score, the trend of the Secure Score, mailbox runs and what the tables tell apart. */
'use strict';
process.env.TZ = 'America/Sao_Paulo'; // midnight in UTC is the evening before here: a UTC day must not move
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, wait, text, answer } = require('./portal.js');

const GB = 1073741824;
const meta = (report, extra = {}) => ({ report, generated_at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), params: [], warnings: [], issues: [], ...extra });

/** The REST API with these reports ready. A mailbox action runs on every mailbox it receives, as Exchange would. */
function server(reports) {
  const ready = new Map(), calls = [], sent = [];
  const job = (type, payload) => { const id = 'job-' + (ready.size + 1); ready.set(id, payload); return answer(200, { job: { status: 'done', progress: 1, total: 1, message: '', job_id: id, type } }); };
  const fetch = async (url, init = {}) => {
    const route = String(url).split('/j365tp/v1/')[1], method = init.method || 'GET';
    calls.push(method + ' ' + route.replace(/job-\d+/, 'ID'));
    const report = route.match(/^reports\/(\w+)$/);
    if (report) return job(report[1], reports[report[1]]);
    if (route === 'actions/exchange' && method === 'POST') {
      const body = JSON.parse(init.body);
      sent.push(body);
      const rows = body.mailboxes.map((m) => ({ upn: m.upn.toLowerCase(), name: m.name, archive: 'ok', expand: 'off', mfa: 'ok', ok: true, skipped: false, message: '' }));
      return job('act_archive', { rows, summary: { total: rows.length, ok: rows.length, failed: 0, skipped: 0, halted: '', archived: rows.length, expanded: 0, processed: rows.length, disabled: 0, op: body.op }, _meta: meta('act_archive', { action: 'archive', op: body.op }) });
    }
    if (/\/result$/.test(route)) return answer(200, ready.get(route.split('/')[1]));
    if (/\/discard$/.test(route)) return answer(200, { discarded: true });
    return answer(404, { code: 'rest_no_route', message: 'unexpected: ' + route });
  };
  return Object.assign(fetch, { calls, sent });
}
async function show(portal, view) {
  const [name, tab] = view.split(':');
  portal.App.params.storageTab = tab || 'onedrive';
  const panel = portal.views[name]();
  portal.root.replaceChildren(panel);
  for (let i = 0; i < 200; i++) {
    await wait(2);
    if (!panel.querySelector('[aria-busy]') && !panel.querySelector('.loading') && !panel.classList.contains('loading')) break;
  }
  await wait(2);
  return panel;
}
const until = async (check, what) => { for (let i = 0; i < 400; i++) { if (check()) return; await wait(5); } throw new Error('never happened: ' + what); };
const button = (root, label) => root.querySelectorAll('button').filter((b) => text(b) === label).at(-1);
const headings = (table) => table.querySelectorAll('th .dt-sort').map((b) => text(b).replace(/[↕▲▼]$/, '').trim());
const shown = (table) => Number(text(table.querySelector('.count')).replace(/[.,\s]/g, '').match(/^\d+/)?.[0] ?? NaN);
const column = (table, label) => { const at = headings(table).indexOf(label); return table.querySelectorAll('tbody tr').map((tr) => text(tr.querySelectorAll('td').filter((td) => !td.classList.contains('sel'))[at])); };

/* ------------------------------------------------------------ Identity Score */
/** The portal kept the last measurement of 23 of the last 24 months; Microsoft still answers for this month. */
function identityScore() {
  const now = new Date(), months = [];
  const first = (back) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString();
  for (let back = 23; back >= 0; back--) if (back !== 9) months.push({ date: first(back), current: 100 + back, max: 200 });
  return {
    summary: { date: first(0), current: 100, max: 200, percent: 50 }, history: [{ date: first(0), current: 100, max: 200, percent: 50 }], rows: [],
    tracking: { enabled: true, collectedAt: first(0), scheduleAvailable: false, scheduled: false, scheduleState: '', months },
    _meta: meta('identityscore', { recommendationsPartial: false }),
  };
}

test('the Identity Score draws 4, 12 or 24 months of the stored history without asking Microsoft again', async () => {
  const fetch = server({ identityscore: identityScore() });
  const portal = boot({ fetch });
  const panel = await show(portal, 'identityscore');
  const bar = panel.querySelector('[aria-label="Período"]');
  const picks = bar.querySelectorAll('button');
  const state = () => picks.map((b) => [text(b.firstChild), text(b.lastChild), b.getAttribute('aria-pressed')]);
  assert.deepEqual(state(), [['4 meses', '4', 'true'], ['12 meses', '11', 'false'], ['24 meses', '23', 'false']], 'each period says how many of its months were measured');
  assert.equal(panel.querySelectorAll('.score-month').length, 4);
  const monthly = () => panel.querySelectorAll('.dt')[0];
  assert.equal(shown(monthly()), 4);

  const asked = fetch.calls.length;
  picks[2].click();
  assert.deepEqual(state().map((s) => s[2]), ['false', 'false', 'true']);
  assert.equal(panel.querySelectorAll('.score-month').length, 0);
  const bars = panel.querySelectorAll('.score-days .score-day');
  assert.equal(bars.length, 24, 'one bar a month');
  assert.equal(bars.filter((b) => b.querySelector('.score-track i')).length, 23, 'the month without a measurement stays empty');
  assert.equal(shown(monthly()), 24);
  assert.match(text(panel.querySelector('.score-coverage')), /23 de 24 meses com medição válida\./);
  assert.equal(text(panel.querySelectorAll('.kpi').find((k) => text(k.querySelector('.l')) === 'Meses com medição').querySelector('.v')), '23');
  // The oldest stored month is drawn: it is 100 + 23 points of 200.
  assert.match(bars[0].getAttribute('title'), /61,5% · 123 de 200 pontos$/);
  assert.equal(bars.at(-1).querySelector('time').getAttribute('datetime'), new Date().toISOString().slice(0, 7));

  picks[1].click();
  assert.equal(panel.querySelectorAll('.score-days .score-day').length, 12);
  assert.equal(shown(monthly()), 12);
  assert.equal(fetch.calls.length, asked, 'no request for a period: ' + fetch.calls.slice(asked).join(', '));
  assert.ok(bar.querySelectorAll('button').every((b, i) => b === picks[i]), 'the buttons stay where the keyboard left them');
  assert.equal(portal.App.params.identityMonths, 12);

  // The choice is kept for the next time the screen opens.
  const again = await show(portal, 'identityscore');
  assert.equal(again.querySelectorAll('.score-days .score-day').length, 12);
  assert.equal(again.querySelector('[aria-label="Período"]').querySelectorAll('button')[1].getAttribute('aria-pressed'), 'true');
});

test('the two sources of a longer history are in sight, not folded inside another section', async () => {
  const portal = boot({ fetch: server({ identityscore: identityScore() }) });
  const panel = await show(portal, 'identityscore');
  const sections = panel.querySelectorAll('details.score-archive').map((d) => text(d.querySelector('summary')));
  assert.deepEqual(sections, ['Cobertura por origem', 'Histórico em arquivo local', 'Histórico do portal · ativado', 'Histórico da pontuação']);
  assert.equal(panel.querySelectorAll('details.score-archive details.score-archive').length, 0);
});

/* ------------------------------------------------------------ Secure Score */
function secureScore(days) {
  const trend = [];
  for (let back = days - 1; back >= 0; back--) trend.push({ date: new Date(Date.UTC(2026, 11, 30) - back * 864e5).toISOString().replace('.000Z', 'Z'), current: 400 - back, max: 600 });
  const control = (name, extra) => ({ name, category: 'Identity', score: 7.5, max: 10, gap: 2.5, implemented: 75, state: 'Parcial', description: '', remediation: 'Turn it on.', userImpact: 'Moderate', ...extra });
  return {
    summary: { current: 400, max: 600, percent: 66.7, date: '2026-12-30T00:00:00Z', activeUsers: 120, licensedUsers: 130, controls: 3, byCategory: { Identity: 22.5 } }, trend,
    rows: [control('Require MFA for administrators', {}), control('Block legacy authentication', { userImpact: 'Low', gap: 1 }), control('Another control', { userImpact: 'Something new', gap: 0.5 })],
    _meta: meta('securescore'),
  };
}

test('the Secure Score shows every day that was read, and the day of the measurement in UTC', async () => {
  const portal = boot({ fetch: server({ securescore: secureScore(90) }) });
  const panel = await show(portal, 'securescore');
  const chart = panel.querySelector('.trendline .tr-chart');
  assert.equal(chart.innerHTML.split('<circle').length - 1, 90, 'one point a day');
  assert.match(chart.innerHTML, /<title>2 de out\. · Microsoft Secure Score: 52%<\/title>/, 'the oldest day is on the line');
  assert.match(text(panel), /Medido em 30\/12\/2026 \(UTC\)\./);
});

test('a control of the Secure Score reads the same in the table and in its detail', async () => {
  const portal = boot({ fetch: server({ securescore: secureScore(8) }) });
  const panel = await show(portal, 'securescore');
  const table = panel.querySelector('.dt');
  assert.deepEqual(column(table, 'Impacto'), ['Moderado', 'Baixo', 'Something new']);
  assert.deepEqual(column(table, 'Pontos'), ['7,5/10', '7,5/10', '7,5/10']);
  table.querySelector('tbody tr').click();
  const detail = text(portal.document.querySelectorAll('.dlg').at(-1));
  assert.match(detail, /Pontuação ?7,5 \/ 10/);
  assert.match(detail, /Impacto no usuário ?Moderado/);
  assert.match(detail, /Remediação ?Turn it on\./);
});

/* ------------------------------------------------------------ mailboxes */
const mailbox = (i, extra = {}) => ({
  upn: `Caixa${i}@contoso.com.br`, displayName: 'Caixa ' + i, type: i % 9 ? 'User' : 'Shared', lastActivity: '2026-12-20', items: 1000 + i, used: (40 + (i % 7)) * GB,
  warnQuota: 49 * GB, sendQuota: 49.5 * GB, fullQuota: 50 * GB, pct: 10, quota: 'ok', deletedSize: GB, hasArchive: false, expandOk: false, archiveOk: true, concealed: false, ...extra,
});
/** near: above 80% without an archive (the two fullest bands have no license with an archive); full: above 90% with one. */
function mailboxes({ near = 350, full = 250, type = true } = {}) {
  const rows = [];
  for (let i = 0; i < near; i++) { const pct = 80 + (i * 7) % 20; rows.push(mailbox(i, { pct, archiveOk: pct >= 98 ? false : pct === 80 ? null : true, expandOk: pct === 80 ? null : i % 3 === 0 })); }
  for (let i = 0; i < full; i++) rows.push(mailbox(1000 + i, { pct: 90 + (i % 10), hasArchive: true }));
  for (let i = 0; i < 5; i++) rows.push(mailbox(2000 + i));
  if (!type) for (const r of rows) r.type = '';
  const n = (fn) => rows.filter(fn).length;
  return {
    rows, summary: { total: rows.length, used: rows.reduce((a, r) => a + r.used, 0), warning: 0, sendBlocked: 0, blocked: 0, near: n((r) => r.pct >= 80), withArchive: n((r) => r.hasArchive), noArchive: n((r) => !r.hasArchive),
      nearNoArchive: n((r) => r.pct >= 80 && !r.hasArchive), expandEligible: n((r) => r.expandOk === true), refreshDate: '2026-12-28' },
    _meta: meta('mailboxes', { concealed: false }),
  };
}
function operator(fetch) {
  const portal = boot({ fetch });
  portal.App.me.actions = { exchange: { enabled: true, allowed: true, roles: [], rbac: [], byRole: true, authorized: 3500 } };
  portal.Actions.init(portal.App.me);
  return portal;
}
const dialog = (portal) => portal.document.querySelectorAll('.dlg').at(-1);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** Presses the confirmation of the open dialog and waits for the result of that run. */
async function confirm(portal, fetch) {
  const runs = fetch.sent.length;
  dialog(portal).querySelector('.act-foot .btn.primary').click();
  await until(() => fetch.sent.length > runs && /Concluídas/.test(text(dialog(portal))), 'the result of the run');
  return fetch.sent.at(-1);
}

test('"Resolver agora" never sends more mailboxes than the server accepts, and says so before sending', async () => {
  const data = mailboxes(), fetch = server({ mailboxes: data });
  const portal = operator(fetch);
  const panel = await show(portal, 'mailboxes');
  const near = data.rows.filter((r) => !r.hasArchive && r.pct >= 80), pct = new Map(near.map((r) => [r.upn.toLowerCase(), r.pct]));
  assert.equal(near.length, 350);

  button(panel, 'Resolver agora').click();
  await wait(5);
  assert.equal(text(dialog(portal).querySelector('h2')), 'Ativar arquivamento: 200 caixa(s)');
  assert.equal(text(dialog(portal).querySelector('.alert.warn')), 'Limite por execução: 200 caixas de correio. Esta execução alcança 200 de 350 caixas, começando pelas mais próximas da cota. Restam 150: repita a ação quando esta execução terminar.');
  assert.match(text(dialog(portal)), /200 de 200 ainda sem arquivo\./, 'the numbers of the dialog are those of this run');
  assert.equal(fetch.sent.length, 0, 'nothing is sent before the confirmation');
  // The irreversible option carries the confirmation of the mailboxes that are really sent.
  const [, expand, ack] = dialog(portal).querySelectorAll('input');
  for (const box of [expand, ack]) { box.checked = true; box.dispatchEvent(new portal.Event('change', { bubbles: true })); }
  const first = await confirm(portal, fetch);
  assert.equal(first.op, 'enable');
  assert.equal(first.mailboxes.length, 200);
  assert.equal(first.confirm, 'auto-expand:200');
  assert.equal(new Set(first.mailboxes.map((m) => m.upn)).size, 200);
  assert.ok(first.mailboxes.every((m) => pct.has(m.upn.toLowerCase())), 'only mailboxes of the list that was asked for');
  const lowest = Math.min(...first.mailboxes.map((m) => pct.get(m.upn.toLowerCase()))), left = near.filter((r) => !first.mailboxes.some((m) => m.upn === r.upn));
  assert.ok(left.every((r) => r.pct <= lowest), 'the mailboxes closest to the quota go first');

  // The report still lists the 350 (Microsoft takes up to 48 h): the next run takes the ones that were not reached.
  button(panel, 'Resolver agora').click();
  await wait(5);
  assert.equal(text(dialog(portal).querySelector('h2')), 'Ativar arquivamento: 150 caixa(s)');
  assert.equal(text(dialog(portal).querySelector('.alert.warn')), 'Limite por execução: 200 caixas de correio. Esta execução alcança 150 de 350 caixas, começando pelas mais próximas da cota. Já passaram por esta ação nesta página e ficam de fora: 200.');
  const second = await confirm(portal, fetch);
  assert.equal(second.mailboxes.length, 150);
  assert.equal(second.confirm, undefined);
  // Each confirmation names its request: the server gives a request that arrives twice the job it already has.
  assert.match(first.request_id, UUID);
  assert.match(second.request_id, UUID);
  assert.notEqual(second.request_id, first.request_id, 'another confirmation is another request');
  assert.equal(new Set([...first.mailboxes, ...second.mailboxes].map((m) => m.upn)).size, 350, 'the two runs reach every mailbox once');

  // Asked once more, the list starts over, and the dialog says that too.
  button(panel, 'Resolver agora').click();
  await wait(5);
  assert.match(text(dialog(portal).querySelector('.alert.warn')), /alcança 200 de 350 caixas.* Todas já passaram por esta ação nesta página: esta execução recomeça pelas primeiras\. Restam 150:/);
  const third = await confirm(portal, fetch);
  assert.deepEqual(third.mailboxes.map((m) => m.upn), first.mailboxes.map((m) => m.upn));
  button(panel, 'Resolver agora').click();
  await wait(5);
  assert.match(text(dialog(portal).querySelector('.alert.warn')), /alcança 150 de 350 caixas.*ficam de fora: 200\./);
  assert.ok(fetch.sent.every((body) => body.mailboxes.length <= 200));
});

test('"Processar agora" goes in runs of 200 too, and a list that fits in one run is sent whole and unchanged', async () => {
  let data = mailboxes(), fetch = server({ mailboxes: data });
  let portal = operator(fetch);
  let panel = await show(portal, 'mailboxes');
  button(panel, 'Processar agora').click();
  await wait(5);
  assert.equal(text(dialog(portal).querySelector('h2')), 'Processar agora: 200 caixa(s)');
  assert.match(text(dialog(portal).querySelector('.alert.warn')), /^Limite por execução: 200 caixas de correio\. Esta execução alcança 200 de 250 caixas.* Restam 50:/);
  const run = await confirm(portal, fetch);
  assert.deepEqual([run.op, run.mailboxes.length, run.confirm], ['process', 200, undefined]);
  assert.ok(run.mailboxes.every((m) => data.rows.find((r) => r.upn === m.upn).hasArchive));

  data = mailboxes({ near: 150, full: 0 });
  fetch = server({ mailboxes: data });
  portal = operator(fetch);
  panel = await show(portal, 'mailboxes');
  button(panel, 'Resolver agora').click();
  await wait(5);
  assert.equal(text(dialog(portal).querySelector('h2')), 'Ativar arquivamento: 150 caixa(s)');
  assert.doesNotMatch(text(dialog(portal)), /Limite por execução/);
  const whole = await confirm(portal, fetch);
  assert.deepEqual(whole.mailboxes.map((m) => m.upn), data.rows.filter((r) => !r.hasArchive && r.pct >= 80).map((r) => r.upn), 'in the order of the report');
});

test('the mailbox table shows the type and what the license says about the archive', async () => {
  const data = mailboxes({ near: 40, full: 10 }), fetch = server({ mailboxes: data });
  const portal = operator(fetch);
  const panel = await show(portal, 'mailboxes');
  const table = panel.querySelector('.dt');
  assert.ok(headings(table).includes('Tipo') && headings(table).includes('Licença inclui arquivo morto'), headings(table).join(' | '));
  const page = data.rows.slice(0, 50); // the report comes ordered, and the table keeps that order
  assert.deepEqual(column(table, 'Tipo'), page.map((r) => (r.type === 'Shared' ? 'Compartilhada' : 'Usuário')));
  assert.deepEqual(column(table, 'Licença inclui arquivo morto'), page.map((r) => (r.archiveOk === null ? '—' : r.archiveOk ? 'Sim' : 'Não')));
  const unlicensed = data.rows.filter((r) => r.archiveOk === false).length;
  assert.ok(unlicensed > 0);
  table.setFilter('nolic');
  assert.equal(shown(table), unlicensed);
  assert.ok(table.querySelectorAll('.chip').some((chip) => /^Licença sem arquivo morto/.test(text(chip))));

  // The detail of a mailbox says it, and so does the dialog before archiving is turned on.
  table.querySelector('tbody tr').click();
  assert.match(text(dialog(portal)), /Licença inclui arquivo morto ?Não/);
  button(panel, 'Resolver agora').click();
  await wait(5);
  assert.ok(text(dialog(portal)).includes(unlicensed + ' caixa(s) ainda sem arquivo não têm, nas licenças lidas pelo relatório, um plano que inclua arquivo morto. Confira o licenciamento antes de executar.'), text(dialog(portal)).slice(0, 400));
  assert.equal(fetch.sent.length, 0);
});

test('the buttons of a selection say why they are off to whoever has a profile without actions', async () => {
  const portal = boot({ fetch: server({ mailboxes: mailboxes({ near: 5, full: 2 }) }) });
  portal.App.me.actions = { exchange: { enabled: true, allowed: false, mode: 'roles', roles: ['Exchange Administrator'], rbac: [], byRole: false, authorized: 0 } };
  portal.App.me.user.access = { via: 'list', full: false, areas: ['exchange'], actions: false, audit: false, until: '' };
  const panel = await show(portal, 'mailboxes');
  assert.match(text(panel), /O seu acesso adicional a este portal não inclui ações\./);
  const box = panel.querySelector('.dt tbody input');
  box.checked = true;
  box.onchange?.({ target: box });
  box.dispatchEvent(new portal.Event('change', { bubbles: true }));
  const off = panel.querySelectorAll('.selbar button').filter((b) => b.disabled);
  assert.ok(off.length >= 2);
  assert.deepEqual([...new Set(off.map((b) => b.title))], ['O seu acesso adicional não inclui ações.']);
});

test('the number of mailboxes without an archive says how many have no license for one', async () => {
  const card = (panel) => panel.querySelectorAll('.kpi').find((k) => text(k.querySelector('.l')) === 'Sem arquivo morto');
  const data = mailboxes({ near: 40, full: 10 }), without = data.rows.filter((r) => !r.hasArchive && r.archiveOk === false).length;
  assert.ok(without > 0);
  assert.equal(text(card(await show(operator(server({ mailboxes: data })), 'mailboxes')).querySelector('.kpi-of')), without + ' sem licença que o inclua');
  for (const row of data.rows) row.archiveOk = true;
  assert.equal(card(await show(operator(server({ mailboxes: data })), 'mailboxes')).querySelector('.kpi-of'), null, 'nothing to say when every license has it');
});

test('without the type in the file of Microsoft the table has no column of dashes', async () => {
  const portal = operator(server({ mailboxes: mailboxes({ near: 5, full: 2, type: false }) }));
  const table = (await show(portal, 'mailboxes')).querySelector('.dt');
  assert.ok(!headings(table).includes('Tipo'), headings(table).join(' | '));
  assert.ok(headings(table).includes('Licença inclui arquivo morto'));
});

/* ------------------------------------------------------------ storage and usage */
test('a SharePoint site without an address is told apart by its identifier', async () => {
  const site = (n, extra = {}) => ({ siteId: 'a1b2c3d' + n + '-1111-4111-8111-111111111111', url: '', owner: 'A'.repeat(32), ownerUpn: 'B'.repeat(32), template: 'Group', lastActivity: '2026-12-20', files: 10 * n, views: n, used: (50 - n) * GB, allocated: 1024 * GB, pct: 4, ...extra });
  const sharepoint = [site(1), site(2), site(3, { siteId: '' }), site(4, { url: 'https://contoso.sharepoint.com/sites/Financeiro' })];
  const fetch = server({ storage: { onedrive: [], sharepoint, summary: { odAccounts: 0, odUsed: 0, odNear: 0, odFull: 0, odEmpty: 0, spSites: 4, spUsed: sharepoint.reduce((a, r) => a + r.used, 0), spNear: 0, spInactive: 0, refreshDate: '2026-12-28' }, _meta: meta('storage', { concealed: true }) } });
  const portal = boot({ fetch });
  const panel = await show(portal, 'storage:sharepoint');
  const table = panel.querySelector('.dt');
  assert.deepEqual(column(table, 'Site'), ['a1b2c3d1…', 'a1b2c3d2…', '—', 'Financeiro']);
  assert.equal(table.querySelector('tbody td span').getAttribute('title'), sharepoint[0].siteId, 'the whole identifier is one hover away');
  assert.deepEqual(column(table, 'Proprietário'), Array(4).fill('aaaaaaaa…'), 'a hidden name is a code, and is shortened like the one of the site');
  assert.ok(table.querySelectorAll('tbody td span').some((el) => el.getAttribute('title') === 'A'.repeat(32)));
  const top = text(panel.querySelector('.top-n'));
  for (const label of ['Site a1b2c3d1…', 'Site a1b2c3d2…', 'Site (oculto)', 'Financeiro']) assert.ok(top.includes(label), label + ' in: ' + top);
  // The identifier goes to the spreadsheet and can be searched for.
  table.setSearch(sharepoint[1].siteId);
  assert.equal(shown(table), 1);
  assert.deepEqual(column(table, 'Site'), ['a1b2c3d2…']);
});

test('the adoption table writes its counts like every other number of the screen', async () => {
  const services = [{ key: 'exchange', name: 'Exchange', pct: 55, licensed: 12345, active: 6789, inactive: 5556, unknown: 0, unknownLicense: 0 }, { key: 'teams', name: 'Teams', pct: null, licensed: null, active: null, inactive: 0, unknown: 0, unknownLicense: 0 }];
  const fetch = server({ usage: { rows: [], summary: { services, eligible: 12345, activeUsers: 6789, licensedNoActivity: 5556, insufficient: 0, unknownAccount: 0, startDate: '2026-11-29', refreshDate: '2026-12-28' }, _meta: meta('usage', { concealed: false }) } });
  const panel = await show(boot({ fetch }), 'usage');
  const table = panel.querySelector('.usage-services');
  assert.deepEqual(column(table, 'Com licença confirmada'), ['12.345', '—']);
  assert.deepEqual(column(table, 'Com atividade'), ['6.789', '—']);
});

/** A storage report with these SharePoint sites and OneDrive accounts. */
function storage({ onedrive = [], sharepoint = [], spMaxed = 0 } = {}) {
  const used = (rows) => rows.reduce((a, r) => a + r.used, 0);
  return { onedrive, sharepoint, summary: { odAccounts: onedrive.length, odUsed: used(onedrive), odNear: 0, odFull: 0, odEmpty: 0, spSites: sharepoint.length, spUsed: used(sharepoint), spNear: 0, spMaxed, spInactive: 0, refreshDate: '2026-12-28' }, _meta: meta('storage', { concealed: false }) };
}
const spSite = (n, allocated) => ({ siteId: '', url: 'https://contoso.sharepoint.com/sites/s' + n, owner: 'Owner', ownerUpn: 'o@contoso.example', template: 'Group', lastActivity: '2026-12-20', files: 1, views: 1, used: n * GB, allocated, pct: 0 });

test('sites left at the maximum of SharePoint: no site near the limit is not shown as all well', async () => {
  const near = (panel) => panel.querySelectorAll('.kpi').find((k) => text(k.querySelector('.l')) === 'Acima de 90% do limite');
  const note = (panel) => panel.querySelectorAll('.alert').map(text).filter((s) => s.includes('25 TB'));

  const left = await show(boot({ fetch: server({ storage: storage({ sharepoint: [{ ...spSite(2, 25600 * GB), pct: null }, { ...spSite(1, 25600 * GB), pct: null }], spMaxed: 2 }) }) }), 'storage:sharepoint');
  assert.deepEqual(column(left.querySelector('.dt'), 'Usado'), ['2 GB', '1 GB'], 'only what the site holds: there is no share to show');
  assert.equal(text(near(left).querySelector('.v')), '0');
  assert.ok(!near(left).classList.contains('ok'), 'not green: ' + near(left).className);
  assert.deepEqual(note(left), ['2 site(s) com o limite de 25 TB, o máximo que o SharePoint aceita para um site. Um site assim não tem limite próprio: o que o limita é o armazenamento total da organização, que este relatório não lê. Confira-o em Sites ativos, no centro de administração do SharePoint.']);

  const own = await show(boot({ fetch: server({ storage: storage({ sharepoint: [spSite(2, 100 * GB), spSite(1, 50 * GB)] }) }) }), 'storage:sharepoint');
  assert.ok(near(own).classList.contains('ok'), near(own).className);
  assert.match(column(own.querySelector('.dt'), 'Usado')[0], /2 GB \/ 100 GB$/);
  assert.deepEqual(note(own), []);
});

test('changing the storage tab or the size of the Top N leaves the keyboard where it was', async () => {
  const account = (n) => ({ upn: 'u' + n + '@contoso.example', displayName: 'Pessoa ' + n, url: '', lastActivity: '2026-12-20', files: 1, activeFiles: 1, used: n * GB, allocated: 1024 * GB, pct: 1, concealed: false });
  const portal = boot({ fetch: server({ storage: storage({ onedrive: Array.from({ length: 25 }, (_, i) => account(25 - i)), sharepoint: [spSite(1, 100 * GB)] }) }) });
  const panel = await show(portal, 'storage');
  const tabs = panel.querySelectorAll('[role="tab"]');
  const state = () => panel.querySelectorAll('[role="tab"]').map((b) => [b.getAttribute('aria-selected'), b.classList.contains('on')]);
  assert.deepEqual(state(), [['true', true], ['false', false]]);
  tabs[1].focus();
  tabs[1].click();
  assert.deepEqual(state(), [['false', false], ['true', true]]);
  assert.ok(panel.querySelectorAll('[role="tab"]').every((b, i) => b === tabs[i]), 'the two buttons are the ones that were there');
  assert.ok(portal.document.activeElement === tabs[1], 'the focus stays on the tab just chosen');
  assert.ok(headings(panel.querySelector('.dt')).includes('Site'), 'and the SharePoint table is the one shown');

  tabs[0].click();
  const picks = () => panel.querySelectorAll('.topn-picks button');
  assert.deepEqual(picks().map((b) => b.getAttribute('aria-pressed')), ['true', 'false', 'false', 'false', 'false']);
  picks()[1].focus();
  picks()[1].click();
  assert.deepEqual(picks().map((b) => b.getAttribute('aria-pressed')), ['false', 'true', 'false', 'false', 'false']);
  assert.ok(text(panel.querySelector('.top-n h3')).startsWith('Top 20'), text(panel.querySelector('.top-n h3')));
  assert.ok(portal.document.activeElement === picks()[1], 'the focus is on the size just chosen');
});

test('points of a recommendation and the months of the Identity Score are written as the person reads them', async () => {
  const data = identityScore();
  data.rows = [
    { name: 'Exigir MFA', status: 'active', priority: 'high', current: 2.5, max: 10, gap: 7.5, checked: '2026-12-29T03:00:00Z', modified: '2026-12-01T03:00:00Z' },
    { name: 'Sem nota', status: 'active', priority: 'low', current: null, max: null, gap: null, checked: '', modified: '' },
  ];
  const panel = await show(boot({ fetch: server({ identityscore: data }) }), 'identityscore');
  const tables = panel.querySelectorAll('.dt');
  const recommendations = tables.find((table) => headings(table).includes('Recomendação'));
  assert.deepEqual([column(recommendations, 'Pontos'), column(recommendations, 'Pontos máximos'), column(recommendations, 'Ganho possível')], [['2,5', '—'], ['10', '—'], ['7,5', '—']]);

  const now = new Date(), named = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const month = (back) => named.format(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)));
  assert.deepEqual(column(tables[0], 'Mês (UTC)'), [0, 1, 2, 3].map(month));
  assert.ok(text(panel.querySelector('.score-coverage')).startsWith('Janela de ' + month(3) + ' a ' + month(0) + ' (UTC).'), text(panel.querySelector('.score-coverage')));
  assert.equal(tables[0].querySelector('tbody time').getAttribute('datetime'), now.toISOString().slice(0, 7), 'the month itself stays in the page');
});

test('turning the history of the portal off leaves the person where they were', async () => {
  const data = identityScore(), ready = server({ identityscore: data });
  const fetch = async (url, init = {}) => (init.method === 'PATCH' ? answer(200, { ...data.tracking, enabled: false, months: [] }) : ready(url, init));
  const portal = boot({ fetch }), went = [];
  portal.App.me.user = { ...portal.App.me.user, can: { manageAccess: true } };
  const section = (panel) => panel.querySelectorAll('details.score-archive').find((d) => /^Histórico do portal/.test(text(d.querySelector('summary'))));
  const panel = await show(portal, 'identityscore');
  assert.equal(section(panel).open, false);
  section(panel).open = true;
  portal.App.go = (...args) => went.push(args);
  globalThis.window.confirm = () => true;
  button(section(panel), 'Desativar e apagar histórico').click();
  await until(() => went.length, 'the screen drawn again');
  assert.deepEqual(went, [['identityscore', true]], 'the page is drawn again without going to its top');
  assert.equal(section(await show(portal, 'identityscore')).open, true, 'with the section still open');
  assert.equal(section(await show(portal, 'identityscore')).open, false, 'only that once');
});

test('a refusal of the server with two sentences is translated whole', () => {
  const sent = 'Esta ação requer uma destas funções (atribuição ativa): Intune Administrator, Help Desk. Um Global Administrator pode liberar o uso com o RBAC do Intune/Exchange em Configurações → Ações.';
  assert.equal(boot({ lang: 'en' }).reason(sent), 'This action requires one of these roles (active assignment): Intune Administrator, Help Desk. A Global Administrator can allow use with Intune/Exchange RBAC in Settings → Actions.');
  assert.equal(boot({ lang: 'es' }).reason(sent), 'Esta acción requiere uno de estos roles (asignación activa): Intune Administrator, Help Desk. Un Global Administrator puede habilitar el uso con el RBAC de Intune/Exchange en Configuración → Acciones.');
});

test('in English the hint about Exchange RBAC is translated with the answer of Exchange', () => {
  const portal = boot({ lang: 'en' });
  const sent = 'Arquivo: Access denied (verifique o RBAC do Exchange da sua conta: Recipient Management ou Organization Management)';
  assert.equal(portal.reason(sent), "Archive: Access denied (check your account's Exchange RBAC: Recipient Management or Organization Management)");
  assert.equal(portal.reason('Arquivo: Acesso negado pelo Exchange Online (RBAC da sua conta).'), "Archive: Access denied by Exchange Online (your account's RBAC).");
});

test('applying another period on the usage screen leaves the keyboard on the form', async () => {
  const services = [{ key: 'exchange', name: 'Exchange', pct: 55, licensed: 20, active: 11, inactive: 9, unknown: 0, unknownLicense: 0 }];
  const fetch = server({ usage: { rows: [], summary: { services, eligible: 20, activeUsers: 11, licensedNoActivity: 9, insufficient: 0, unknownAccount: 0, startDate: '2026-11-29', refreshDate: '2026-12-28' }, _meta: meta('usage', { concealed: false }) } });
  const portal = boot({ fetch });
  const panel = await show(portal, 'usage');
  const form = panel.querySelector('form.rp-form'), apply = button(form, 'Aplicar');
  const built = panel.firstChild;
  apply.focus();
  const focused = apply._focusCount;
  form.dispatchEvent(new portal.Event('submit'));
  await until(() => !panel.querySelector('[aria-busy]') && panel.querySelector('.usage-services'), 'the report of the new period');
  assert.ok(panel.firstChild !== built && panel.firstChild.contains(form), 'the same form, moved into the panel just built');
  assert.equal(apply._focusCount, focused + 1, 'the focus is given back after the form moved');
  assert.ok(portal.document.activeElement === apply);
});
