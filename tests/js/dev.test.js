/** Intune devices and applications on the screen: who is offered a remote action, what is counted and what is shown. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, wait, text, answer, unzip } = require('./portal.js');
const samples = require('./samples.js');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PORTUGUESE = /[ãõçáéíóúâêô]|\b(de|da|dos|das|com|sem|para|uma|pelo|pela|nunca|conta|contas|dias|todos|todas|usuário|falha|nenhum|nenhuma)\b/i;
const button = (scope, label) => scope.querySelectorAll('button').find((b) => text(b) === label);
const dialog = (portal) => portal.document.querySelectorAll('.dlg').at(-1);
async function open(portal, view) { const panel = portal.views[view](); portal.root.replaceChildren(panel); await wait(5); return panel; }
/** The inventory of devices already in the tab, as the server delivers it. */
function inventory(portal, rows, days = 90, summary = {}) {
  portal.App.cache[`devices{"stale_days":${days}}`] = { rows, summary: samples.deviceSummary(rows.length, summary), _meta: samples.meta('devices', { intune: true, stale_days: days }) };
}
const allowActions = (portal) => { portal.App.me.actions = { intune: { enabled: true, allowed: true, roles: [], rbac: [], byRole: true, authorized: 3500 } }; portal.Actions.init(portal.App.me); };
/** The rows on the screen, and one cell of each by the title of its column: { name: cell }. */
const lines = (table) => table.querySelectorAll('tbody tr').filter((tr) => tr.children.length > 1);
function cells(table, label, key = 'Dispositivo') {
  const head = table.querySelectorAll('thead th').map(text);
  const at = head.findIndex((x) => x.startsWith(label)), name = head.findIndex((x) => x.startsWith(key));
  assert.ok(at >= 0 && name >= 0, 'columns ' + key + ' and ' + label + ' in ' + head.join(' | '));
  return Object.fromEntries(lines(table).map((tr) => [text(tr.children[name]), tr.children[at]]));
}
const listed = (table, key = 'Dispositivo') => Object.keys(cells(table, key, key));
const kpi = (scope, label) => scope.querySelectorAll('.kpi').find((k) => text(k.querySelector('.l')).startsWith(label));
const line = (table, name) => lines(table).find((tr) => tr.children.some((td) => text(td) === name));
/** The Excel file a table exports, as a question: is one of its cells exactly this text? */
async function workbook(table) {
  globalThis.__blobs.length = 0;
  button(table, 'Excel').click();
  for (let i = 0; i < 400 && !globalThis.__blobs.length; i++) await wait(5);
  assert.equal(globalThis.__blobs.length, 1, 'the file was made');
  const strings = unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()))['xl/sharedStrings.xml'].toString();
  return (cell) => strings.includes('>' + cell + '</t>');
}
/** One row of the assignments of the catalog, as the server delivers it. */
const assigned = (appId, more = {}) => ({ appId, appName: 'App ' + appId, platform: 'windows', appType: 'win32LobApp', coverage: 'assignment', id: appId + '-1', intent: 'required', target: 'groupAssignmentTarget', groupId: 'g1', groupName: 'Equipe de Vendas', collectionId: '', filterId: '', filterType: 'none', ...more });
/** A server that refuses everything but the routes given: nothing here waits for a retry. */
function server(routes = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const route = String(url).split('/j365tp/v1/')[1] ?? String(url), method = init.method || 'GET';
    calls.push(method + ' ' + route);
    const reply = routes[method + ' ' + route];
    return reply ? reply(init.body ? JSON.parse(init.body) : null) : answer(403, { code: 'j365_forbidden', message: 'Sem acesso.' });
  };
  return Object.assign(fetch, { calls });
}

const android = (i, name, enrollmentType, extra = {}) => samples.device(i, { name, platform: 'android', os: 'Android', osRelease: 'Android 15', managementAgent: 'googleCloudDevicePolicyController', enrollmentType, ...extra });
const fleet = () => [
  samples.device(1, { name: 'WIN-MDM' }),
  samples.device(2, { name: 'WIN-COMANAGED', managementAgent: 'configurationManagerClientMdm', enrollmentType: 'windowsCoManagement' }),
  samples.device(3, { name: 'WIN-CONFIGMGR', managementAgent: 'configurationManagerClient' }),
  samples.device(4, { name: 'WIN-DEFENDER', managementAgent: 'msSense' }),
  samples.device(5, { name: 'WIN-PC-AGENT', managementAgent: 'intuneClient' }),
  samples.device(6, { name: 'WIN-EAS', managementAgent: 'eas' }),
  samples.device(7, { name: 'WIN-BASIC', managementAgent: 'microsoft365ManagedMdm' }),
  samples.device(8, { name: 'WIN-UNNAMED', managementAgent: 'unknown' }),
  samples.device(9, { name: 'WIN-LATER', managementAgent: 'unknownFutureValue' }),
  samples.device(10, { name: 'MAC-MDM', platform: 'macos', os: 'macOS', enrollmentType: 'appleBulkWithUser' }),
  samples.device(11, { name: 'MAC-JAMF', platform: 'macos', os: 'macOS', managementAgent: 'jamf', enrollmentType: 'unknown' }),
  samples.device(12, { name: 'IOS-SUPERVISED', platform: 'ios', os: 'iOS', supervised: true, enrollmentType: 'appleBulkWithUser' }),
  samples.device(13, { name: 'IOS-PERSONAL', platform: 'ios', os: 'iOS', supervised: false, enrollmentType: 'userEnrollment' }),
  android(14, 'AND-FULLY-MANAGED', 'androidEnterpriseFullyManaged'),
  android(15, 'AND-DEDICATED', 'androidEnterpriseDedicatedDevice'),
  android(16, 'AND-WORK-PROFILE', 'userEnrollment'),
  android(17, 'AND-CORP-PROFILE', 'androidEnterpriseCorporateWorkProfile'),
  android(18, 'AND-AOSP', 'androidAOSPUserlessDeviceEnrollment', { managementAgent: 'intuneAosp' }),
  samples.device(19, { name: 'LINUX', platform: 'linux', os: 'Linux', enrollmentType: 'unknown' }),
  samples.device(20, { name: 'CHROMEBOOK', platform: 'chromeos', os: 'ChromeOS', managementAgent: 'google', enrollmentType: 'unknown' }),
];
const WINDOWS = ['WIN-MDM', 'WIN-COMANAGED'];
/** What Microsoft documents for each action, among the devices Intune commands through its own channel. */
const OFFERED = {
  Sincronizar: [...WINDOWS, 'MAC-MDM', 'IOS-SUPERVISED', 'IOS-PERSONAL', 'AND-FULLY-MANAGED', 'AND-DEDICATED', 'AND-WORK-PROFILE', 'AND-CORP-PROFILE'],
  Reiniciar: [...WINDOWS, 'MAC-MDM', 'IOS-SUPERVISED', 'AND-FULLY-MANAGED', 'AND-DEDICATED', 'AND-AOSP'],
  'Verificação rápida': WINDOWS, 'Verificação completa': WINDOWS, 'Atualizar proteção': WINDOWS,
};
/** The name on a button of the action picker, without the number of eligible devices that follows it. */
const named = (b) => text(b).slice(0, text(b).length - text(b.querySelector('.chip-n')).length);
const pick = (panel, label) => panel.querySelectorAll('.act-pick').find((b) => named(b) === label);

test('remote actions are offered to the devices Intune itself commands, Android Enterprise among them', async () => {
  const portal = boot();
  allowActions(portal);
  inventory(portal, fleet());
  const panel = await open(portal, 'sync');
  const table = panel.querySelector('.dt');
  for (const [label, expected] of Object.entries(OFFERED)) {
    pick(panel, label).click();
    await wait(5);
    const chosen = cells(table, 'Ação escolhida');
    assert.deepEqual(Object.keys(chosen).filter((name) => text(chosen[name]) === 'Elegível').sort(), [...expected].sort(), label);
    assert.equal(Object.values(chosen).filter((cell) => !['Elegível', 'Não se aplica'].includes(text(cell))).length, 0);
    assert.equal(text(pick(panel, label).querySelector('.chip-n')), String(expected.length), 'the number on the button of ' + label);
    assert.equal(text(kpi(panel, 'Elegíveis: ' + label).querySelector('.v')), String(expected.length));
    for (const [name, cell] of Object.entries(chosen)) assert.equal(!!cell.querySelector('.badge').title, !expected.includes(name), 'a reason for ' + name + ', and only when it is refused');
  }
  // The details name the agent for what it is and offer the same actions.
  line(table, 'AND-FULLY-MANAGED').click();
  await wait(5);
  assert.match(text(dialog(portal)), /Agente de gerenciamentoAndroid Enterprise \(Android Device Policy\)/);
  assert.deepEqual(dialog(portal).querySelectorAll('.detail-actions button').map(text), ['Sincronizar', 'Reiniciar']);
  line(table, 'WIN-DEFENDER').click();
  await wait(5);
  assert.match(text(dialog(portal)), /WIN-DEFENDER/);
  assert.equal(dialog(portal).querySelectorAll('.detail-actions button').length, 0, 'no action for a device Intune does not command');
});

test('a device that could take the action says why this person cannot send it', async () => {
  const portal = boot();
  portal.App.me.actions = { intune: { enabled: true, allowed: false, mode: 'roles', roles: ['Intune Administrator'], rbac: [], byRole: false, authorized: 0 } };
  portal.App.me.user.access = { via: 'list', full: false, areas: ['devices'], actions: false, audit: false, until: '' };
  inventory(portal, fleet());
  const panel = await open(portal, 'sync');
  const box = line(panel.querySelector('.dt'), 'WIN-MDM').querySelector('input');
  assert.deepEqual([box.disabled, box.title], [true, 'O seu acesso adicional não inclui ações.']);
  assert.match(text(panel), /Global Administrator ou Privileged Role Administrator pode incluí-las/);
});

test('an Android device whose enrolment Intune did not tell is not called personal', async () => {
  const portal = boot();
  allowActions(portal);
  inventory(portal, [android(1, 'AND-SILENT', ''), android(2, 'AND-FUTURE', 'unknownFutureValue'), android(3, 'AND-WORK', 'androidEnterpriseCorporateWorkProfile'), android(4, 'AND-KIOSK', 'androidEnterpriseDedicatedDevice')]);
  const panel = await open(portal, 'sync');
  pick(panel, 'Reiniciar').click();
  await wait(5);
  const table = panel.querySelector('.dt'), why = (name) => cells(table, 'Ação escolhida')[name].querySelector('.badge').title || '';
  for (const name of ['AND-SILENT', 'AND-FUTURE']) assert.match(why(name), /^Android: o Intune não informou o tipo de registro/, name);
  assert.match(why('AND-WORK'), /^Android: o reinício remoto só vale para dispositivos corporativos/);
  assert.equal(why('AND-KIOSK'), '');

  // The column is sorted by what it says.
  const order = () => lines(table).map((tr) => text(tr.children[1]));
  const head = () => table.querySelectorAll('thead .dt-sort').find((b) => text(b).startsWith('Ação escolhida'));
  head().click();
  assert.equal(order()[0], 'AND-KIOSK', order().join(', '));
  head().click();
  assert.equal(order().at(-1), 'AND-KIOSK', order().join(', '));
});

test('why a device gets no action is said in the language of the screen', async () => {
  const portal = boot({ lang: 'en' });
  allowActions(portal);
  inventory(portal, fleet());
  const panel = await open(portal, 'sync');
  const table = panel.querySelector('.dt'), reasons = new Set();
  const actions = panel.querySelectorAll('.act-pick').map(named);
  assert.equal(actions.length, 5);
  for (const action of actions) {
    pick(panel, action).click();
    await wait(5);
    for (const cell of Object.values(cells(table, 'Chosen action', 'Device'))) if (cell.querySelector('.badge').title) reasons.add(cell.querySelector('.badge').title);
  }
  assert.ok(reasons.size >= 8, [...reasons].join(' | '));
  assert.deepEqual([...reasons].filter((reason) => PORTUGUESE.test(reason)), []);
  assert.ok(reasons.has('Managed by another agent (Defender for Endpoint (security management)); Intune remote actions require MDM.'), [...reasons].join(' | '));
});

test('the number of devices without a recent sync opens those same devices', async () => {
  const portal = boot();
  allowActions(portal);
  inventory(portal, [
    samples.device(2, { name: 'RECENT' }), samples.device(30, { name: 'LATE' }),
    samples.device(40, { name: 'LINUX-LATE', platform: 'linux', os: 'Linux' }), samples.device(15, { name: 'JAMF-LATE', platform: 'macos', managementAgent: 'jamf' }),
    samples.device(5, { name: 'NEVER', lastSyncIntune: '', daysSinceSync: null }),
  ]);
  const panel = await open(portal, 'sync');
  const late = kpi(panel, 'Sem sincronizar há 7+ dias');
  late.click();
  await wait(5);
  const shown = listed(panel.querySelector('.dt'));
  assert.deepEqual(shown.sort(), ['JAMF-LATE', 'LATE', 'LINUX-LATE', 'NEVER']);
  assert.equal(text(late.querySelector('.v')), String(shown.length));
});

test('each platform of the chart opens as many devices as it says, iOS apart from iPadOS', async () => {
  const portal = boot();
  const rows = [['ios', 3], ['ipados', 2], ['windows', 4]].flatMap(([platform, many], k) => Array.from({ length: many }, (_, i) => samples.device(10 * k + i, { platform, os: platform })));
  inventory(portal, rows, 90, { byPlatform: { windows: 4, ios: 3, ipados: 2 } });
  const panel = await open(portal, 'devices');
  const chart = panel.querySelectorAll('.viz-card').find((card) => text(card.querySelector('h3')) === 'Por plataforma');
  const parts = chart.querySelectorAll('button').filter((b) => /^(Windows|iOS|iPadOS)/.test(text(b)));
  assert.equal(parts.length, 3, parts.map(text).join(' | '));
  for (const [name, many] of [['Windows', 4], ['iOS', 3], ['iPadOS', 2]]) {
    parts.find((b) => text(b).replace(/[\d.,%·\s]+$/, '') === name).click();
    assert.equal(text(panel.querySelector('.dt .count')), many + ' de 9', name);
  }
});

test('what the support of the systems asks to be done is said with its number and opens its devices, and goes to Excel', async () => {
  const rows = () => [...Array.from({ length: 3 }, (_, i) => samples.device(i, { support: 'unsupported' })), samples.device(3, { support: 'ending' }), samples.device(4, { support: 'entOnly' }), samples.device(5, { support: 'entOnly' }),
    samples.device(6, { support: 'supported', compliance: 'compliant' })];
  const bySupport = { unsupported: 3, ending: 1, entOnly: 2, supported: 1 };
  for (const lang of ['pt-BR', 'en', 'es']) {
    const portal = boot({ lang }), all = rows();
    const failing = all.filter((r) => r.compliance === 'noncompliant').length;
    inventory(portal, all, 90, { bySupport, nonCompliant: failing });
    const panel = await open(portal, 'devices');
    const notes = panel.querySelectorAll('.insight-list > li');
    assert.deepEqual(notes.map((li) => ['danger', 'warn'].find((c) => li.classList.contains(c))), ['danger', 'warn', 'warn', 'danger'], lang);
    const seen = [];
    for (const [i, li] of notes.entries()) {
      const words = text(li.querySelector('.ins-txt')), many = Number(words.match(/\d+/)[0]);
      seen.push(many);
      li.querySelector('button').click();
      assert.equal(Number(text(panel.querySelector('.dt .count')).match(/\d+/)[0]), many, words);
      if (lang === 'en') assert.doesNotMatch(words, PORTUGUESE);
      assert.ok(portal.harvestPanel(panel.querySelector('.panel[data-report]')).insights.some((x) => x.text === words), 'the workbook has the note ' + (i + 1));
    }
    assert.deepEqual(seen, [3, 1, 2, failing]);
  }
  // Nothing to ask where every system is supported and every device complies.
  const calm = boot();
  inventory(calm, [samples.device(1, { support: 'supported', compliance: 'compliant' })], 90, { bySupport: { supported: 1 }, nonCompliant: 0 });
  assert.equal((await open(calm, 'devices')).querySelector('.insight-list'), null);
});

test('the arrows of the keyboard choose the action, and the focus stays on the one chosen', async () => {
  const portal = boot();
  allowActions(portal);
  inventory(portal, fleet());
  const panel = await open(portal, 'sync');
  const picker = panel.querySelector('.act-picker'), chosen = () => picker.querySelector('[aria-checked="true"]');
  const press = (key) => { const event = new portal.Event('keydown', { bubbles: true, key }); chosen().dispatchEvent(event); return event; };
  chosen().focus();
  assert.equal(press('ArrowRight').defaultPrevented, true);
  assert.equal(named(chosen()), 'Reiniciar');
  assert.equal(portal.document.activeElement, chosen(), 'the focus follows the choice');
  assert.deepEqual(picker.querySelectorAll('[role="radio"]').map((b) => b.getAttribute('tabindex')), ['-1', '0', '-1', '-1', '-1'], 'Tab stops on the chosen one');
  press('ArrowLeft'); press('ArrowUp');
  assert.equal(named(chosen()), 'Atualizar proteção', 'before the first comes the last');
  assert.equal(press('Enter').defaultPrevented, false, 'other keys are left alone');
  assert.equal(portal.App.params.devAction, 'defenderUpdate');
});

test('a remote action names its request, and repeats the same name after a new authorization', async () => {
  const sent = [];
  let refuse = true;
  const job = { job_id: 'job-1', type: 'act_sync', status: 'done', progress: 1, total: 1, message: 'Concluído' };
  const fetch = server({
    'POST actions/intune': (body) => { sent.push(body); if (refuse) { refuse = false; return answer(428, { code: 'j365_action_auth', message: 'Autorize a ação com a sua conta Microsoft.' }); } return answer(200, { job }); },
    'POST jobs/job-1/run': () => answer(200, { ...job, advanced: true }),
    'GET jobs/job-1/result': () => answer(200, { rows: [{ id: 'i1', name: 'NB-1', os: 'Windows', status: 'ok', message: '' }], summary: { total: 1, ok: 1, failed: 0, skipped: 0, halted: '', byStatus: { ok: 1 } }, _meta: { ...samples.meta('act_sync'), action: 'sync' } }),
    'POST jobs/job-1/discard': () => answer(200, { discarded: true }),
  });
  const portal = boot({ fetch });
  allowActions(portal);
  portal.Actions.authorize = async () => { portal.Actions.until.intune = Date.now() + 3500e3; }; // the Microsoft window, answered at once
  inventory(portal, [samples.device(1), samples.device(2)]);
  const panel = await open(portal, 'devices');
  const confirm = async () => {
    line(panel.querySelector('.dt'), 'NB-1').click();
    await wait(5);
    button(dialog(portal).querySelector('.detail-actions'), 'Sincronizar').click();
    await wait(5);
    button(dialog(portal), 'Sincronizar').click();
    await wait(20);
  };
  await confirm();
  assert.equal(sent.length, 1);
  button(dialog(portal), 'Autorizar e tentar de novo').click();
  await wait(30);
  assert.equal(sent.length, 2, 'sent again after the authorization');
  assert.match(sent[0].request_id, UUID);
  assert.equal(sent[1].request_id, sent[0].request_id, 'the same request: the server answers with the job it already has');
  assert.deepEqual([sent[1].action, sent[1].confirm, sent[1].devices.map((d) => d.id)], ['sync', 'sync:1', ['i1']], 'the device that was selected, and no other');
  // Confirming once more is another request.
  await confirm();
  assert.equal(sent.length, 3);
  assert.match(sent[2].request_id, UUID);
  assert.notEqual(sent[2].request_id, sent[0].request_id);
});

test('a device in its grace period can show its reasons, like one that does not comply', async () => {
  const portal = boot();
  portal.App.me.reports.push('device_compliance');
  inventory(portal, [samples.device(1, { name: 'GRACE', compliance: 'inGracePeriod' }), samples.device(2, { name: 'FAILING' }), samples.device(3, { name: 'FINE', compliance: 'compliant' })]);
  const panel = await open(portal, 'devices');
  const state = cells(panel.querySelector('.dt'), 'Conformidade', 'Nome');
  assert.deepEqual(Object.keys(state).filter((name) => button(state[name], 'Ver motivos')).sort(), ['FAILING', 'GRACE']);
  assert.match(text(state.GRACE), /^Em período de carência/);
  line(panel.querySelector('.dt'), 'GRACE').click();
  await wait(5);
  assert.ok(button(dialog(portal), 'Consultar políticas e configurações'), 'and in its details');
});

test('a device without any date of activity is counted apart, and nothing calls it obsolete', async () => {
  const portal = boot();
  const rows = (autopilot) => [
    samples.device(1, { name: 'BLANK', lastSignInEntra: '', daysSinceEntra: null, inIntune: false, intuneId: '', lastSyncIntune: '', daysSinceSync: null, stale: null, autopilot: true }),
    samples.device(200, { name: 'OLD', stale: true, autopilot }), samples.device(3, { name: 'FRESH' }),
  ];
  inventory(portal, rows(true), 90, { stale: 1 });
  const panel = await open(portal, 'devices');
  const table = panel.querySelector('.dt');
  assert.equal(text(cells(table, 'Obsoleto', 'Nome').BLANK), '—', 'not known is not "no"');
  for (const [label, expected] of [['Sem data de atividade', ['BLANK']], ['Obsoletos (> 90 dias)', ['OLD']]]) {
    kpi(panel, label).click();
    await wait(5);
    assert.deepEqual(listed(table, 'Nome'), expected, label);
    assert.equal(text(kpi(panel, label).querySelector('.v')), String(expected.length));
  }
  assert.match(text(panel), /Há dispositivos do Windows Autopilot entre os obsoletos/);
  // No device without a date, no obsolete Autopilot device: neither the number nor the note.
  inventory(portal, rows(false).slice(1), 90, { stale: 1 });
  const plain = await open(portal, 'devices');
  assert.equal(kpi(plain, 'Sem data de atividade'), undefined);
  assert.doesNotMatch(text(plain), /Autopilot entre os obsoletos/);
});

test('the days for an obsolete device never go below 21, and both screens read the same report', async () => {
  const fetch = server();
  const portal = boot({ fetch });
  allowActions(portal);
  portal.App.me.defaults.stale_device_days = 7; // an operator chose less than Microsoft says a date can tell
  inventory(portal, [samples.device(1)], 21);
  const panel = await open(portal, 'devices');
  const days = panel.querySelector('form.rp-form input');
  assert.deepEqual([days.getAttribute('min'), days.value], ['21', '21']);
  assert.deepEqual(listed(panel.querySelector('.dt'), 'Nome'), ['NB-1'], 'asked for 21 days');
  days.value = '5';
  panel.querySelector('form.rp-form').dispatchEvent(new portal.Event('submit', { bubbles: true }));
  await wait(5);
  assert.deepEqual([days.value, portal.App.params.devStale], ['21', 21], 'the field shows the number in use');
  assert.deepEqual(listed(portal.root.querySelector('.dt'), 'Nome'), ['NB-1']);
  assert.deepEqual(listed((await open(portal, 'sync')).querySelector('.dt')), ['NB-1'], 'the actions screen reads that report');
  assert.deepEqual(fetch.calls.filter((call) => call.includes('reports/')), [], 'nothing else was asked for');
});

test('the difference between a reference and the tenant is sorted as the number it shows', async () => {
  const portal = boot();
  const reference = (name, score, builtIn = false) => ({ id: 'ref-' + name, name, builtIn, score, created: samples.day(30), metrics: { startup: score } });
  portal.App.cache['devicescore{}'] = { rows: [reference('Fifty', 50), reference('Ninety', 90), reference('Seventy', 70, true)], overview: { score: 80, source: 'v1.0', state: 'meetingGoals', metrics: [] }, _meta: samples.meta('devicescore') };
  const panel = await open(portal, 'devicescore');
  const table = panel.querySelectorAll('.dt').find((dt) => dt.querySelectorAll('thead th').some((th) => text(th).startsWith('Diferença do tenant')));
  assert.ok(table, 'the table of references');
  const order = () => listed(table, 'Nome');
  const sort = () => table.querySelectorAll('thead button').find((b) => text(b).startsWith('Diferença do tenant')).click();
  sort();
  const first = order();
  sort();
  // 80 − 90 = −10, 80 − 70 = 10, 80 − 50 = 30: one direction, then the other.
  assert.deepEqual([first, order()].sort((a, b) => a[0].localeCompare(b[0])), [['Fifty', 'Seventy', 'Ninety'], ['Ninety', 'Seventy', 'Fifty']]);
});

/* ------------------------------------------------------------ applications */
const app = (name, extra = {}) => ({
  name, publisher: 'Contoso', platform: 'windows', family: 'Windows', approved: false, approvedBy: '', approvalKnown: true, component: false, identity: '', catalogApp: '', intents: [], scopeNote: '',
  versionCount: 1, latestVersion: '1.0', versions: [{ version: '1.0', devices: 3, id: 'entry-' + name + '-1' }], deviceCount: 3, ids: ['entry-' + name + '-1'], ...extra,
});
const discovered = (rows) => ({
  rows, settings: {}, _meta: samples.meta('apps'),
  summary: { apps: rows.length, entries: rows.length, approved: 0, notApproved: rows.length, unknown: 0, approvedIntune: 0, approvedAllowlist: 0, approvedPublisher: 0, approvedComponent: 0, multiVersion: 0,
    byPlatform: {}, catalogByPlatform: {}, catalogState: 'complete', intuneCatalog: 0, assignmentUnknown: 0, packageUnavailable: false },
});
const mystery = () => app('Mystery', { publisher: '', platform: 'unknown', family: 'unknown', latestVersion: '2.0', versionCount: 2, deviceCount: null,
  versions: [{ version: '2.0', devices: 4, id: 'entry-m2' }, { version: '', devices: null, id: 'entry-m1' }] });

test('an application of which little is known shows what is missing as missing, never a code word', async () => {
  for (const [lang, undetermined, chip] of [['pt-BR', 'Indeterminado', 'Plataforma indeterminada'], ['en', 'Undetermined', 'Undetermined platform']]) {
    const portal = boot({ lang });
    portal.App.cache['apps{}'] = discovered([mystery(), app('Tool')]);
    const panel = await open(portal, 'apps');
    const table = panel.querySelector('.dt'), first = table.querySelectorAll('thead th').map(text)[0].replace(/\W+$/, '');
    assert.doesNotMatch(text(panel), /unknown|null|undefined/i, lang);
    const row = lines(table).find((tr) => text(tr.children[0]) === 'Mystery').children.map(text);
    assert.equal(row[2], undetermined, 'the platform, in words');
    assert.ok(row.includes('2.0 (4), —'), 'a version without a name or a count: ' + row.join(' | '));
    const filter = table.querySelectorAll('button').find((b) => text(b).startsWith(chip));
    assert.ok(filter, 'a way to find them: ' + chip);
    filter.click();
    await wait(5);
    assert.deepEqual(listed(table, first), ['Mystery']);
    lines(table)[0].click();
    await wait(5);
    assert.doesNotMatch(text(dialog(portal)), /unknown|null|undefined/i, lang + ', in the details');
    assert.match(text(dialog(portal)), new RegExp(undetermined));
    if (lang === 'en') assert.doesNotMatch(text(panel).replace(/Mystery|Tool|Contoso/g, ''), PORTUGUESE);
  }
});

test('the way to the iOS catalog is an action of its notice: a row of its own on a phone, nothing on paper', async () => {
  const portal = boot();
  portal.App.me.reports = [...new Set([...portal.App.me.reports, 'managed_apps'])];
  portal.App.cache['apps{}'] = discovered([app('Tool')]);
  const notice = (await open(portal, 'apps')).querySelector('.insight');
  const way = button(notice, 'Abrir catálogo iOS/iPadOS');
  assert.ok(way.closest('.ins-act'), 'the third column of the card is gone below 760 px: outside this box the button falls under the icon');
});

test('a name that belongs to the tenant is shown as it is, even when it is a word of the portal', async () => {
  const portal = boot({ lang: 'en' });
  // "Suporte", "Dispositivos" and "Usuários" are texts of the screens, with a translation of their own.
  portal.App.cache['apps{}'] = discovered([app('Suporte', { publisher: 'Dispositivos', catalogApp: 'Usuários', approved: true, approvedBy: 'Allowlist: Suporte' })]);
  const panel = await open(portal, 'apps');
  const row = lines(panel.querySelector('.dt'))[0];
  const shown = row.children.map(text);
  assert.deepEqual(['Suporte', 'Dispositivos', 'Usuários', 'Allowlist: Suporte'].filter((name) => !shown.includes(name)), [], shown.join(' | '));
  const inFile = await workbook(panel.querySelector('.dt'));
  assert.deepEqual(['Suporte', 'Dispositivos', 'Usuários', 'Allowlist: Suporte'].filter((name) => !inFile(name)), [], 'the same names in the Excel file');
  assert.deepEqual(['Support', 'Devices', 'Users', 'Allowlist: Support'].filter(inFile), []);
  row.click();
  await wait(5);
  const detail = text(dialog(portal));
  assert.match(detail, /Suporte/);
  assert.match(detail, /PublisherDispositivos/);
  assert.match(detail, /Usuários/);
  assert.match(detail, /Yes — Allowlist: Suporte/);
  assert.doesNotMatch(detail, /Support|PublisherDevices|Users/, 'nothing of the tenant was translated');
});

test('the devices of an application say which version each of them has', async () => {
  const portal = boot();
  const tool = app('Tool', { versionCount: 2, latestVersion: '2024-11-05', versions: [{ version: '2024-11-05', devices: 2, id: 'entry-t2' }, { version: '1.0', devices: 1, id: 'entry-t1' }], ids: ['entry-t2', 'entry-t1'] });
  portal.App.cache['apps{}'] = discovered([tool]);
  const found = (i, detectedAppId) => ({ detectedAppId, intuneId: 'i' + i, name: 'PC-' + i, user: 'u@contoso.example', userName: 'U', os: 'Windows', osVersion: '10.0.26100.1', compliance: 'compliant', lastSync: samples.day(1), model: '', manufacturer: '', serial: '', ownership: 'company', enrollmentType: '' });
  portal.App.cache['app_devices' + JSON.stringify({ ids: ['entry-t2', 'entry-t1'], name: 'Tool', versions: ['2024-11-05', '1.0'] })] = { rows: [found(1, 'entry-t1'), found(1, 'entry-t2'), found(2, 'entry-t2')], app: 'Tool', _meta: samples.meta('app_devices') };
  const panel = await open(portal, 'apps');
  lines(panel.querySelector('.dt'))[0].click();
  await wait(5);
  button(dialog(portal), 'Listar todos os dispositivos com este app').click();
  await wait(5);
  const devices = dialog(portal).querySelectorAll('.dt').at(-1);
  const head = devices.querySelectorAll('thead th').map(text), at = head.findIndex((x) => x.startsWith('Versão do aplicativo'));
  assert.ok(at >= 0, head.join(' | '));
  assert.deepEqual(lines(devices).map((tr) => [text(tr.children[0]), text(tr.children[at])]), [['PC-1', '1.0'], ['PC-1', '2024-11-05'], ['PC-2', '2024-11-05']], 'the same device twice is two versions');
  const inFile = await workbook(devices);
  assert.deepEqual(['1.0', '2024-11-05'].filter((version) => !inFile(version)), [], 'in the Excel file a version is that same text, never a date');

  // Opened again from "Meus relatórios" in a page that never read the applications: the list brings the versions.
  const later = boot();
  const kept = { ids: ['entry-t1', 'entry-t2'], name: 'Tool', versions: ['1.0', '2024-11-05'] };
  later.App.cache['app_devices' + JSON.stringify(kept)] = { rows: [{ ...found(1, 'entry-t1'), appVersion: '1.0' }, { ...found(1, 'entry-t2'), appVersion: '2024-11-05' }], app: 'Tool', _meta: samples.meta('app_devices') };
  const list = later.appDevicesPanel(kept.ids, kept.name, kept.versions);
  later.root.replaceChildren(list);
  await wait(5);
  const again = list.querySelector('.dt'), columns = again.querySelectorAll('thead th').map(text).findIndex((x) => x.startsWith('Versão do aplicativo'));
  assert.deepEqual(lines(again).map((tr) => text(tr.children[columns])), ['1.0', '2024-11-05'], 'and the list is found by the parameters the server keeps');
  // The list of applications too: its newest version is written like a day and is still a version.
  const apps = await workbook(panel.querySelector('.dt'));
  assert.ok(apps('2024-11-05'), 'the newest version of the application is text in the file of the list');
});

test('approving an application changes the report on the screen without reading the inventory again', async () => {
  const fetch = server({ 'POST allowlist': (body) => answer(201, { rule: { id: 7, app_name: body.app_name, publisher: body.publisher, platform: body.platform, match_type: body.match_type } }) });
  const portal = boot({ fetch });
  portal.views.overview = () => portal.J.h('div');
  portal.App.me.user.can = { manageApps: true };
  const rows = [app('Tool', { publisher: '' }), app('Tool', { publisher: 'Contoso Ltd' }), app('Tool', { platform: 'macOS', family: 'macOS' }), app('Other', { approvalKnown: false })];
  portal.App.cache['apps{}'] = discovered(rows);
  Object.assign(portal.App.cache['apps{}'].summary, { notApproved: 3, unknown: 1 });
  await portal.renderShell(true);
  portal.App.go('apps');
  await wait(5);
  const content = portal.root.querySelector('.app-content');
  lines(content.querySelector('.dt'))[0].click();
  await wait(5);
  button(dialog(portal), 'Homologar (adicionar à allowlist)').click();
  await wait(30);
  assert.deepEqual(fetch.calls.filter((call) => /allowlist|reports\//.test(call)), ['POST allowlist'], 'one rule saved, and no report started');
  // A rule without publisher covers that name on that platform, whoever publishes it. Nothing else changes.
  assert.deepEqual(rows.map((r) => [r.approved, r.approvedBy]), [[true, 'Allowlist: Tool'], [true, 'Allowlist: Tool'], [false, ''], [false, '']]);
  const s = portal.App.cache['apps{}'].summary;
  assert.deepEqual([s.approved, s.approvedAllowlist, s.notApproved, s.unknown], [2, 2, 1, 1]);
  assert.equal(portal.document.querySelectorAll('.dlg-bg').filter((bg) => !bg.classList.contains('out')).length, 0, 'the details are closed');
  assert.equal(text(kpi(content, 'Homologados').querySelector('.v')), '2', 'and the screen shows it');
  assert.equal(text(kpi(content, 'Não homologados').querySelector('.v')), '1');
  const criteria = lines(content.querySelector('.dt')).map((tr) => tr.children.map(text)).filter((r) => r[0] === 'Tool').map((r) => r[4]);
  assert.deepEqual(criteria.sort(), ['Allowlist: Tool', 'Allowlist: Tool', '—']);
});

test('the catalog opened for one platform does not keep that choice for a later visit', async () => {
  const fetch = server();
  const portal = boot({ fetch });
  const catalog = () => ({ rows: [
    { id: 'a1', name: 'Mail', publisher: 'Contoso', platform: 'iOS/iPadOS', type: 'iosVppApp', state: 'published', modified: samples.day(3), failedDevices: 0 },
    { id: 'a2', name: 'Editor', publisher: 'Contoso', platform: 'Windows', type: 'win32LobApp', state: 'published', modified: samples.day(3), failedDevices: 2 },
  ], summary: { apps: 2, withFailures: 1, unknown: 0 }, _meta: samples.meta('managed_apps') });
  // The report could not be read this time: the platform asked for ends with this visit.
  portal.App.params.managedPlatform = 'iOS/iPadOS';
  await open(portal, 'managed_apps');
  assert.equal('managedPlatform' in portal.App.params, false);
  portal.App.cache['managed_apps{}'] = catalog();
  assert.deepEqual(listed((await open(portal, 'managed_apps')).querySelector('.dt'), 'Aplicativo').sort(), ['Editor', 'Mail'], 'a later visit shows the whole catalog');
  // And when it arrives, it opens on the platform that was asked for.
  portal.App.params.managedPlatform = 'iOS/iPadOS';
  assert.deepEqual(listed((await open(portal, 'managed_apps')).querySelector('.dt'), 'Aplicativo'), ['Mail']);
});

test('assignments of the catalog: applications are counted once, and each number opens the rows it counts', async () => {
  const portal = boot({ fetch: server() });
  portal.App.cache['intune_assignments{}'] = { _meta: samples.meta('intune_assignments'), rows: [
    assigned('a'), assigned('a', { id: 'a-2', groupId: 'g2', groupName: 'Equipe de TI' }), assigned('a', { id: 'a-3', target: 'allDevicesAssignmentTarget', groupId: '', groupName: '' }),
    assigned('b', { target: 'allLicensedUsersAssignmentTarget', groupId: '', groupName: '' }),
    assigned('c', { coverage: 'none', id: '', intent: '', target: '', groupId: '', groupName: '' }),
    assigned('d', { coverage: 'unavailable', id: '', intent: '', target: '', groupId: '', groupName: '' }),
  ] };
  const panel = await open(portal, 'intune_assignments'), table = panel.querySelector('.dt');
  const value = (label) => text(kpi(panel, label).querySelector('.v'));
  assert.deepEqual(['Aplicativos no catálogo', 'Com atribuições', 'Sem atribuições', 'Atribuições para toda a organização', 'Consultas incompletas'].map(value), ['4', '2', '1', '2', '1']);
  for (const [label, names] of [['Sem atribuições', ['App c']], ['Atribuições para toda a organização', ['App a', 'App b']], ['Consultas incompletas', ['App d']]]) {
    const card = kpi(panel, label);
    (card.querySelector('button') || card).click();
    await wait();
    assert.deepEqual(lines(table).map((tr) => text(tr.children[0])).sort(), names, label);
  }
});
