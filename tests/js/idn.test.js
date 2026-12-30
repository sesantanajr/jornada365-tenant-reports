/** Users, inactive accounts, MFA and the overview: a number on the screen is the number that was read, and it opens its own rows. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, wait, text } = require('./portal.js');
const samples = require('./samples.js');

/** Opens a screen whose reports are already in the session: { name of the report: what the server delivered }. */
async function show(portal, view, reports) {
  portal.App.cache = Object.fromEntries(Object.entries(reports).map(([type, payload]) => [type + '{}', payload]));
  const panel = portal.views[view]();
  portal.root.replaceChildren(panel);
  await wait(5);
  return panel;
}
/** Another screen opens through the menu of the portal; here it takes the place of the first one. */
function navigation(portal) {
  const opened = {};
  portal.App.go = (view) => { opened.panel = portal.views[view](); portal.root.replaceChildren(opened.panel); };
  return opened;
}
const kpi = (panel, label) => panel.querySelectorAll('.kpi').find((el) => text(el.querySelector('.l')) === label);
/** What a number says and whether it can be clicked; null when the screen has no such number. */
const number = (panel, label) => { const el = kpi(panel, label); return el ? [text(el.querySelector('.v')), el.tagName === 'BUTTON'] : null; };
const shown = (table) => Number(text(table.querySelector('.count')).match(/^\d+/)?.[0] ?? NaN);
const label = (el, count) => text(el).slice(0, text(el).length - text(el.querySelector(count)).length).trim();
const chip = (el) => label(el, el.classList.contains('match') ? '.chip-x' : '.chip-n'); // what a number opened has a cross in place of the count
const chips = (table) => table.querySelectorAll('.chip').map(chip);
const active = (table) => table.querySelectorAll('.chip').filter((c) => c.classList.contains('active')).map(chip);
const segment = (table) => table.querySelectorAll('.seg').filter((s) => s.classList.contains('on')).map((s) => label(s, '.chip-n'));
const column = (table, name) => { const at = table.querySelectorAll('thead th').map(text).findIndex((x) => x.startsWith(name)); return table.querySelectorAll('tbody tr').map((tr) => text(tr.children[at])); };
const button = (scope, name) => scope.querySelectorAll('button').find((b) => text(b).startsWith(name));
const alerts = (panel) => panel.querySelectorAll('.alert').map(text).join(' | ');

/** The MFA report as Mfa::finalize() delivers it: the same totals for all the accounts and for each type of account. */
function mfa(rows) {
  const totals = (list) => {
    const n = (fn) => list.filter(fn).length, methods = {}, defaults = {};
    for (const r of list) {
      for (const m of r.methods) methods[m] = (methods[m] || 0) + 1;
      defaults[r.defaultMethod || 'none'] = (defaults[r.defaultMethod || 'none'] || 0) + 1;
    }
    return { total: list.length, mfaRegistered: n((r) => r.mfaRegistered), mfaNotRegistered: n((r) => !r.mfaRegistered), mfaCapable: n((r) => r.mfaCapable), passwordless: n((r) => r.passwordless),
      phishingResistant: n((r) => r.phishingResistant), weakOnly: n((r) => r.weakOnly), adminsNoMfa: n((r) => r.isAdmin && !r.mfaRegistered), admins: n((r) => r.isAdmin), ssprRegistered: n((r) => r.ssprRegistered),
      strength: Object.fromEntries(['none', 'weak', 'standard', 'strong'].map((k) => [k, n((r) => r.strength === k)])), byMethod: methods, byDefault: defaults };
  };
  const type = (r) => ({ Member: 'member', Guest: 'guest' }[r.userType] || 'other');
  return { rows, summary: { ...totals(rows), byType: Object.fromEntries(['member', 'guest', 'other'].map((t) => [t, totals(rows.filter((r) => type(r) === t))])) }, _meta: samples.meta('mfa') };
}
/** A line of that report. Without `methods` the account uses the Authenticator app. */
function person(i, extra = {}) {
  const r = { id: 'p' + i, displayName: 'Person ' + i, upn: `p${i}@contoso.example`, userType: 'Member', isAdmin: false, mfaRegistered: true, mfaCapable: true, passwordless: false, ssprRegistered: true, ssprEnabled: true,
    ssprCapable: true, systemPreferred: false, methods: ['microsoftAuthenticatorPush'], defaultMethod: 'push', preferredSecondary: 'push', systemMethods: [], lastUpdated: samples.day(3), ...extra };
  const strong = r.methods.includes('fido2SecurityKey'), weak = r.mfaRegistered && r.methods.length > 0 && r.methods.every((m) => ['mobilePhone', 'email'].includes(m));
  return { ...r, phishingResistant: strong, weakOnly: weak, strength: !r.mfaRegistered ? 'none' : strong ? 'strong' : weak ? 'weak' : 'standard', risk: !r.mfaRegistered ? (r.isAdmin ? 'Crítico' : 'Alto') : weak ? 'Médio' : 'Baixo' };
}
const guest = (i, extra = {}) => person(i, { userType: 'Guest', mfaRegistered: false, mfaCapable: false, ssprRegistered: false, methods: [], defaultMethod: '', ...extra });
/** Five members, all with MFA (two with a security key, one with SMS only), and four guests, one with MFA. */
const people = () => [
  person(1, { methods: ['fido2SecurityKey'], isAdmin: true }), person(2, { methods: ['fido2SecurityKey', 'mobilePhone'] }), person(3), person(4), person(5, { methods: ['mobilePhone'] }),
  guest(6, { mfaRegistered: true, methods: ['mobilePhone'] }), guest(7), guest(8, { isAdmin: true }), guest(9),
];

/** The overview as Overview::finalize() delivers it. */
const overview = (extra = {}) => ({
  org: { id: '11111111-1111-4111-8111-111111111111', name: 'Contoso', country: 'BR', created: samples.day(2000), tenantType: 'AAD', adSync: false, adLastSync: '' },
  counts: { users: 4, guests: 1, disabled: 2, groups: 3, devices: 5, apps: 2, sps: 9, caTotal: 4, caEnabled: 3, caReportOnly: 1, caDisabled: 0, intuneDevices: 5 },
  domains: [{ name: 'contoso.example', default: true, type: 'Managed' }], licenses: [], renewals: [], securityDefaults: false, portalApp: null,
  sources: Object.fromEntries(['organization', 'directory', 'ca', 'intune', 'licenses'].map((k) => [k, { status: 'ok', checked_at: samples.day(0) }])),
  _meta: samples.meta('overview'), ...extra,
});
/** The users report when the products of the tenant and the roles could not be read. */
function unread(rows) {
  const p = samples.identity(rows.map((r) => ({ ...r, paidLicense: null, seatLicense: null })));
  Object.assign(p.summary, { paidLicensed: null, seatLicensed: null, admins: null });
  return p;
}
/** The users report without sign-in dates; `why` is what the server kept about the refusal. */
function undated(rows, why) {
  const p = samples.identity(rows.map((r) => ({ ...r, lastSignIn: '', lastInteractive: '', daysSinceSignIn: null })), false);
  if (why) p._meta.signIn = why;
  return p;
}

test('mfa: the headline counts the members, and the guests have their own numbers', async () => {
  const portal = boot();
  const panel = await show(portal, 'mfa', { mfa: mfa(people()) }), table = panel.querySelector('.dt');
  // Members and guests together would read as 67%.
  assert.match(text(panel.querySelector('.rp-ring')), /^100\s?%\s?dos membros com MFA registrado\s?40\s?% com método resistente a phishing$/);
  assert.deepEqual(['Membros (ativos)', 'Membros com MFA', 'Membros sem MFA', 'Membros resistentes a phishing', 'Membros só com métodos fracos', 'Membros capazes de MFA', 'Admins membros'].map((l) => number(panel, l)?.[0]), ['5', '5', '0', '2', '1', '5', '1']);
  assert.deepEqual(['Convidados (ativos)', 'Convidados com MFA', 'Convidados sem MFA', 'Admins convidados sem MFA'].map((l) => number(panel, l)?.[0]), ['4', '1', '3', '1']);
  assert.match(text(kpi(panel, 'Convidados sem MFA')), /75\s?% dos convidados/);
  assert.equal(number(panel, 'Outros tipos sem MFA'), null, 'no group for a type that has no account');
  assert.equal(shown(table), 9, 'the table opens with every account');

  kpi(panel, 'Convidados sem MFA').click();
  assert.deepEqual([shown(table), segment(table), active(table)], [3, ['Convidados'], ['Sem MFA']]);
  assert.deepEqual(column(table, 'Nome'), ['Person 7', 'Person 8', 'Person 9']);
  kpi(panel, 'Membros resistentes a phishing').click();
  assert.deepEqual([shown(table), segment(table), column(table, 'Nome')], [2, ['Membros'], ['Person 1', 'Person 2']]);
  kpi(panel, 'Membros (ativos)').click();
  assert.deepEqual([shown(table), active(table)], [5, []]);

  // The chart is the members' too, and a slice has the number of the indicator with the same name.
  const slices = Object.fromEntries(panel.querySelectorAll('.d-row').map((row) => [text(row.querySelector('.dl')), text(row.querySelector('.dv')).split(' ')[0]]));
  assert.deepEqual(slices, { 'Resistente a phishing': '2', 'MFA padrão': '2', 'Somente métodos fracos': '1' });
  panel.querySelectorAll('.d-row').find((row) => text(row).startsWith('Somente métodos fracos')).click();
  assert.deepEqual([shown(table), segment(table), column(table, 'Nome')], [1, ['Membros'], ['Person 5']]);
});

test('mfa: the type of account is written in the language of the screen, and a type nobody knows stays apart', async () => {
  const portal = boot();
  const panel = await show(portal, 'mfa', { mfa: mfa([person(1), guest(2), person(3, { userType: 'Unknownfuturevalue', mfaRegistered: false, methods: [] })]) }), table = panel.querySelector('.dt');
  assert.deepEqual(column(table, 'Tipo'), ['Membro', 'Convidado', 'Outro']);
  const type = portal.TABLE_DATA.get(table).columns.find((c) => c.key === 'userType');
  assert.deepEqual(portal.TABLE_DATA.get(table).rows.map((r) => type.export(r)), ['Membro', 'Convidado', 'Outro'], 'the same words go to Excel');
  assert.deepEqual([number(panel, 'Contas de outros tipos'), number(panel, 'Outros tipos sem MFA')], [['1', true], ['1', true]]);
  kpi(panel, 'Outros tipos sem MFA').click();
  assert.deepEqual([shown(table), segment(table), column(table, 'Nome')], [1, ['Outros tipos'], ['Person 3']]);
});

test('mfa: without members there is no share of the members, and a number without accounts opens nothing', async () => {
  const portal = boot();
  const panel = await show(portal, 'mfa', { mfa: mfa([guest(1), guest(2, { mfaRegistered: true, methods: ['mobilePhone'] })]) });
  assert.equal(panel.querySelector('.rp-ring').hidden, true);
  assert.deepEqual([number(panel, 'Membros (ativos)'), number(panel, 'Membros sem MFA')], [['0', false], ['0', false]]);
  assert.deepEqual(number(panel, 'Convidados sem MFA'), ['1', true]);
});

test('mfa: a report that came without the totals of each type shows no number in their place', async () => {
  const portal = boot(), old = mfa([...people(), guest(10, { methods: ['email'] })]);
  delete old.summary.byType;
  // As 3.0.0 sent it: no class in the rows, and "only weak methods" also for an account that is not registered for MFA.
  for (const r of old.rows) { delete r.strength; if (r.id === 'p10') r.weakOnly = true; }
  const panel = await show(portal, 'mfa', { mfa: old }), table = panel.querySelector('.dt');
  assert.deepEqual([number(panel, 'Membros (ativos)'), number(panel, 'Membros sem MFA')], [['—', false], ['—', false]]);
  assert.equal(panel.querySelector('.rp-ring').hidden, true);
  assert.equal(shown(table), 10, 'the accounts are still listed');
  assert.doesNotMatch(text(panel), /undefined|NaN|\bnull\b/);
  // The rows get their class from the same rule, so no filter counts zero for lack of it.
  const chip = (name) => table.querySelectorAll('.chip').find((c) => label(c, '.chip-n').startsWith(name));
  chip('Resistente a phishing').click();
  assert.deepEqual([shown(table), column(table, 'Nome')], [2, ['Person 1', 'Person 2']]);
  chip('Somente métodos fracos').click();
  assert.deepEqual([shown(table), column(table, 'Nome')], [2, ['Person 5', 'Person 6']], 'an account without MFA is not one with weak MFA');
  const weak = portal.TABLE_DATA.get(table).columns.find((c) => c.key === 'weakOnly');
  assert.deepEqual(portal.TABLE_DATA.get(table).rows.filter((r) => weak.export(r)).map((r) => r.id), ['p5', 'p6'], 'and Excel says the same');
});

test('overview: "Contas desabilitadas" opens the disabled accounts, and any rows of the users can be asked for', async () => {
  const portal = boot(), opened = navigation(portal);
  const rows = [samples.user(1), samples.user(2, { enabled: false }), samples.user(3, { enabled: false }), samples.user(4, { userType: 'Guest' })];
  const reports = { overview: overview(), identity: samples.identity(rows) };
  const panel = await show(portal, 'overview', reports);
  const disabled = panel.querySelectorAll('.bar-row.link').find((row) => text(row.querySelector('.bl')) === 'Contas desabilitadas');
  assert.equal(text(disabled.querySelector('.bv b')), '2');
  disabled.click();
  await wait(5);
  let table = opened.panel.querySelector('.dt');
  assert.deepEqual([shown(table), active(table), column(table, 'Nome')], [2, ['Desabilitados'], ['User 2', 'User 3']]);
  assert.equal(portal.App.params.asked, null, 'the request is for one opening only');

  /** Opens the users as another screen asks for them: a filter, the value of a column, or a list of accounts. */
  const asked = async (filter) => {
    portal.App.open('identity', filter);
    await wait(5);
    table = opened.panel.querySelector('.dt');
    return [shown(table), active(table)];
  };
  assert.deepEqual(await asked('guests'), [1, ['Convidados']]);
  assert.deepEqual(await asked({ key: 'userType', value: 'Guest', label: 'De fora' }), [1, ['De fora']]);
  assert.deepEqual(await asked({ ids: [rows[0].id, rows[2].id, 'gone'], label: 'Duas contas' }), [2, ['Duas contas']]);
  assert.deepEqual(await asked('no such filter'), [4, []], 'what the screen does not have leaves the list whole');
  assert.deepEqual(await asked(), [4, []]);
});

test('inactive accounts: "Ver em Usuários" opens the accounts the note counted', async () => {
  const portal = boot(), opened = navigation(portal);
  const never = { lastSignIn: '', lastInteractive: '', daysSinceSignIn: null };
  const rows = [samples.user(1, { ...never, created: samples.day(5) }), samples.user(2, { ...never, created: samples.day(900) }), samples.user(3), samples.user(4, { ...never, created: samples.day(10), userType: 'Guest' })];
  const panel = await show(portal, 'inactive', { identity: samples.identity(rows) });
  assert.match(text(panel), /2 conta\(s\) criada\(s\) nos últimos 90 dias ainda sem login/);
  button(panel, 'Ver em Usuários').click();
  await wait(5);
  const table = opened.panel.querySelector('.dt');
  // Three accounts never signed in; the note is about the two that are new.
  assert.deepEqual([shown(table), column(table, 'Nome'), active(table)], [2, ['User 1', 'User 4'], ['Criadas nos últimos 90 dias, ainda sem login']]);
  assert.deepEqual(number(opened.panel, 'Nunca logaram'), ['3', true]);
});

test('users and inactive accounts: licenses and roles that were not read are not numbers', async () => {
  const portal = boot();
  const rows = [samples.user(1, { daysSinceSignIn: 200, lastSignIn: samples.day(200) }), samples.user(2, { daysSinceSignIn: 300, lastSignIn: samples.day(300) }), samples.user(3)];
  let panel = await show(portal, 'identity', { identity: unread(rows) }), table = panel.querySelector('.dt');
  assert.deepEqual(['Ocupando licença', 'Com licença paga', 'Administradores'].map((l) => number(panel, l)), [['—', false], ['—', false], ['—', false]]);
  assert.deepEqual(['Ocupando licença', 'Com licença paga', 'Administradores'].filter((l) => chips(table).includes(l)), [], 'no filter for what nobody knows');
  assert.deepEqual([number(panel, 'Licenciados'), number(panel, 'Sem licença'), number(panel, 'Membros')], [['3', true], ['0', true], ['3', true]], 'what was read stays');
  const data = portal.TABLE_DATA.get(table), exported = (key) => data.columns.find((c) => c.key === key).export(data.rows[0]);
  assert.deepEqual(['paidLicense', 'seatLicense', 'adminRoles'].map(exported), [null, null, null], 'an empty cell in Excel, not "Não"');
  assert.deepEqual(column(table, 'Funções admin'), ['Não disponível', 'Não disponível', 'Não disponível'], 'an account whose roles nobody read does not look like one without roles');
  table.querySelector('tbody tr').click();
  assert.match(text(portal.document.querySelector('.dlg')), /Funções administrativasNão disponível/);
  portal.J.closeDialogs();

  panel = await show(portal, 'inactive', { identity: unread(rows) });
  table = panel.querySelector('.dt');
  assert.deepEqual([number(panel, 'Contas inativas'), number(panel, 'Ocupando licença'), number(panel, 'Administradores')], [['2', false], ['—', false], ['—', false]]);
  assert.deepEqual(['Ocupando licença', 'Administradores'].filter((l) => chips(table).includes(l)), []);
  assert.deepEqual([column(table, 'Ocupa licença'), column(table, 'Funções admin')], [['Não disponível', 'Não disponível'], ['Não disponível', 'Não disponível']]);
  assert.doesNotMatch(text(panel), /ocupando licença:|administrador\(es\) inativo/);

  // With the products and the roles read, the same screens count them.
  const read = samples.identity(rows.map((r, i) => ({ ...r, seatLicense: true, paidLicense: i > 0, adminRoles: i ? [] : ['Global Administrator'] })));
  read.summary.seatLicensed = 3;
  panel = await show(portal, 'identity', { identity: read });
  assert.deepEqual(['Ocupando licença', 'Com licença paga', 'Administradores'].map((l) => number(panel, l)), [['3', true], ['2', true], ['1', true]]);
  kpi(panel, 'Com licença paga').click();
  assert.deepEqual([shown(panel.querySelector('.dt')), active(panel.querySelector('.dt'))], [2, ['Com licença paga']]);
  panel = await show(portal, 'inactive', { identity: read });
  assert.deepEqual([number(panel, 'Ocupando licença'), number(panel, 'Administradores')], [['2', true], ['1', true]]);
  assert.deepEqual([column(panel.querySelector('.dt'), 'Ocupa licença'), column(panel.querySelector('.dt'), 'Funções admin')], [['Sim', 'Sim'], ['—', 'Global Administrator']]);
});

test('users and inactive accounts: a missing license and a refused read are told apart', async () => {
  const portal = boot(), rows = [samples.user(1), samples.user(2)];
  const said = async (view, why) => alerts(await show(portal, view, { identity: undated(rows, why) }));
  for (const view of ['identity', 'inactive']) {
    assert.match(await said(view, 'license'), /O último login das contas requer Microsoft Entra ID P1 ou P2\./, view);
    const refused = await said(view, 'access');
    assert.match(refused, /A Microsoft recusou a leitura do último login das contas\./, view);
    assert.doesNotMatch(refused, /P1|P2|licença/i, view + ': a refusal is not a missing license');
    for (const why of ['request', 'unread', undefined]) {
      const unknown = await said(view, why);
      assert.match(unknown, /Esta consulta veio sem o último login das contas\./, view);
      assert.doesNotMatch(unknown, /P1|P2|licença|recusou/i, view + ': no cause is named when none is known');
    }
  }
  const panel = await show(portal, 'identity', { identity: undated(rows, 'access') });
  assert.deepEqual(number(panel, 'Nunca logaram'), ['—', false]);
  const state = portal.TABLE_DATA.get(panel.querySelector('.dt')).columns.find((c) => c.key === 'signInState');
  assert.equal(state.export(portal.TABLE_DATA.get(panel.querySelector('.dt')).rows[0]), 'Sem dados de login nesta consulta');
});

test('inactive accounts: the missing permission is told with the way to grant it', async () => {
  const portal = boot(), rows = [samples.user(1)];
  let panel = await show(portal, 'inactive', { identity: undated(rows, 'access') });
  assert.doesNotMatch(alerts(panel), /Permissão de leitura ausente/);
  portal.App.me.permissions = { state: 'partial', mode: 'per_tenant', blocked: ['inactive', 'mfa'], missing: ['AuditLog.Read.All'], approveUrl: 'https://login.example/adminconsent' };
  panel = await show(portal, 'inactive', { identity: undated(rows, 'access') });
  assert.match(alerts(panel), /Permissão de leitura ausente.*AuditLog\.Read\.All.*nenhuma conta é marcada como inativa/);
  assert.ok(button(panel, 'Copiar link para o administrador'), 'the link that grants the permission');
  assert.ok(button(panel, 'Revisar contas em Usuários'));
});

test('users: the invitation and the type of account are words, on the screen and in Excel', async () => {
  const portal = boot();
  const rows = [samples.user(1), samples.user(2, { userType: 'Guest', guestState: 'PendingAcceptance' }), samples.user(3, { userType: 'Guest', guestState: 'Accepted' })];
  const panel = await show(portal, 'identity', { identity: samples.identity(rows) }), table = panel.querySelector('.dt'), data = portal.TABLE_DATA.get(table);
  assert.deepEqual(column(table, 'Estado convite'), ['—', 'Pendente', 'Aceito']);
  const exported = (key) => data.rows.map((r) => data.columns.find((c) => c.key === key).export(r));
  assert.deepEqual([exported('guestState'), exported('userType')], [[null, 'Pendente', 'Aceito'], ['Membro', 'Convidado', 'Convidado']]);
  table.querySelectorAll('tbody tr')[1].click();
  assert.match(text(portal.document.querySelector('.dlg')), /TipoConvidado.*Estado do convitePendente/);
});

test('overview: AI shortcuts follow the access profile, indicate blocked consent and navigate only on demand', async () => {
  const portal = boot();
  portal.App.me.reports = ['overview', 'aigov', 'changes'];
  portal.App.me.permissions = { blocked: ['changes'] };
  const opened = [];
  portal.App.go = view => opened.push(view);
  const read = async () => (await show(portal, 'overview', { overview: overview() })).querySelector('.overview-intelligence');
  const shortcuts = await read();
  assert.equal(shortcuts.querySelectorAll('button').length, 2);
  assert.doesNotMatch(text(shortcuts), /Copilot/);
  assert.match(text(shortcuts), /Requer novas permissões/);
  assert.deepEqual(opened, []);
  shortcuts.querySelector('button').click();
  assert.deepEqual(opened, ['aigov']);
  portal.App.me.reports = ['overview'];
  assert.equal(await read(), null);
});

test('overview: a card of "Segurança em foco" shows the number the overview already has', async () => {
  const portal = boot();
  const cards = (panel) => Object.fromEntries(panel.querySelectorAll('.focus-card').map((card) => [text(card.querySelector('strong')), card.querySelector('.focus-n') ? [text(card.querySelector('.focus-n')), card.querySelector('.focus-n').className] : null]));
  const synced = (hours) => ({ id: 't', name: 'Contoso', country: 'BR', created: samples.day(2000), tenantType: 'AAD', adSync: true, adLastSync: samples.day(hours / 24) });
  assert.deepEqual(cards(await show(portal, 'overview', { overview: overview({ org: synced(30) }) })), {
    'Ataque e defesa': ['3 política(s) de Acesso Condicional em vigor', 'focus-n'],
    'Incidentes e alertas': null, // nothing about it in the overview: no number, and no other report is read for one
    'Saúde dos serviços': ['30 hora(s) desde a última sincronização do AD', 'focus-n danger'],
  });
  // Policies that nobody read are not "0 policies", and a tenant without synchronization has no hours to show.
  const unknown = overview();
  Object.assign(unknown.counts, { caTotal: null, caEnabled: null, caReportOnly: null, caDisabled: null });
  assert.deepEqual(cards(await show(portal, 'overview', { overview: unknown })), { 'Ataque e defesa': null, 'Incidentes e alertas': null, 'Saúde dos serviços': null });
  // No policy in force and no security defaults: the number is the alarm.
  const open = overview({ org: synced(0.5) });
  Object.assign(open.counts, { caEnabled: 0, caReportOnly: 4 });
  assert.deepEqual(cards(await show(portal, 'overview', { overview: open })), {
    'Ataque e defesa': ['0 política(s) de Acesso Condicional em vigor', 'focus-n danger'], 'Incidentes e alertas': null, 'Saúde dos serviços': ['<1 hora(s) desde a última sincronização do AD', 'focus-n'],
  });
});

test('overview: products outside the share, their state, federated domains and the order by share', async () => {
  const portal = boot();
  const product = (sku, kind, consumed, enabled, status = 'Enabled') => ({ sku, part: sku.toUpperCase(), kind, seat: kind !== 'review', consumed, enabled, status });
  const panel = await show(portal, 'overview', { overview: overview({
    licenses: [product('Alfa', 'paid', 9, 10), product('Beta', 'paid', 1, 10, 'Warning'), product('Gama', 'review', 5, 10000)],
    domains: [{ name: 'contoso.example', default: true, type: 'Managed' }, { name: 'fed.example', default: false, type: 'Federated' }],
  }) });
  assert.match(text(panel.querySelector('.insights')), /1 produto\(s\) "A classificar"\. Veja no relatório de licenças como cada um entra nos totais\./);
  assert.deepEqual(panel.querySelectorAll('ul.list li').map(text).filter((s) => s.includes('.example')), ['contoso.example padrão', 'fed.example Federado']);
  const table = panel.querySelector('.dt');
  assert.deepEqual(column(table, 'Produto'), ['AlfaALFA', 'BetaBETAEm aviso (expirando)', 'GamaGAMAA classificar']);

  // What the licensing report decides is what this page shows: a product the catalog does not know and that
  // counts, a type that was not read, a subscription that ended and a product the administrators ignore.
  const more = await show(boot(), 'overview', { overview: overview({ licenses: [
    product('Alfa', 'paid', 9, 10),
    { ...product('Delta', 'paid', 4, 50), unclassed: true, why: 'unknown' },
    { ...product('Gama', 'review', 5, 10000), unclassed: true, why: 'unknown' },
    { ...product('Eta', 'paid', 0, 10), why: 'unread' },
    { ...product('Epsilon', 'paid', 14, 0), seat: false, state: 'ended' },
    { ...product('Zeta', 'ignored', 2, 30), seat: false },
  ] }) });
  assert.deepEqual(column(more.querySelector('.dt'), 'Produto'), ['AlfaALFA', 'DeltaDELTAA classificar', 'GamaGAMAA classificar', 'EtaETATipo não lido', 'EpsilonEPSILONAssinatura encerrada', 'ZetaZETAIgnorada']);
  assert.deepEqual(column(more.querySelector('.dt'), 'Atribuição (%)'), ['90%', '8%', '—', '0%', '—', '—'], 'only what has seats in force has a share');
  const notes = text(more.querySelector('.insights'));
  assert.match(notes, /2 produto\(s\) "A classificar"\./);
  assert.doesNotMatch(notes, /licença\(s\) paga\(s\) sem nenhum usuário/, 'a product whose type was not read is not called a paid license');
  const data = portal.TABLE_DATA.get(table);
  assert.deepEqual(data.rows.map((r) => data.columns.find((c) => c.key === 'status').export(r)), ['Ativa', 'Em aviso (expirando)', 'Ativa']);
  assert.deepEqual(data.rows.map((r) => data.columns.find((c) => c.key === 'occupancy').export(r)), [90, 10, null], 'a number in the file, that can be sorted and added up');
  button(table, 'Atribuição (%)').click();
  assert.deepEqual(column(table, 'Produto').map((s) => s.slice(0, 4)), ['Beta', 'Alfa', 'Gama'], 'the smallest share first; a product without a share last');
});

/** Every text on the screen, tooltips included. */
function texts(root) {
  const out = new Set(), add = (s) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if (s) out.add(s); };
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) add(child.nodeValue);
      else if (child.nodeType === 1) { for (const name of ['title', 'aria-label', 'placeholder', 'data-tip']) add(child.getAttribute(name)); walk(child); }
    }
  };
  walk(root);
  return [...out];
}
const PORTUGUESE = {
  en: /[ãõçáéíóúâêô]|\b(de|da|dos|das|com|sem|para|uma|pelo|pela|nunca|conta|contas|dias|todos|todas|usuário|falha|nenhum|nenhuma)\b/i,
  es: /[ãõç]|\b(não|sem|com|uma|dos|das|pelo|pela|você|são|conta|contas|falha|nenhum|nenhuma|usuário|usuários|licença|último|também)\b/i,
};
/** What the server writes in "Limitações desta consulta" for these reports (class-identity.php, class-overview.php). */
const NOTICES = [
  'A Microsoft só informa o último login das contas (signInActivity) a tenants com Microsoft Entra ID P1 ou P2, e informou que este tenant não tem essa licença. Esta consulta seguiu sem as datas de login.',
  'A Microsoft recusou a leitura do último login das contas (signInActivity). O portal usa a permissão AuditLog.Read.All; no acesso delegado, a conta conectada precisa de uma função do Microsoft Entra que leia os relatórios de atividade, e a de menor privilégio é Reports Reader. Esta consulta seguiu sem as datas de login.',
  'A Microsoft não aceitou a consulta do último login das contas (signInActivity). Esta consulta seguiu sem as datas de login.',
  'A Microsoft recusou a leitura das funções elegíveis no PIM. O portal usa a permissão RoleManagement.Read.All, pedida pelo módulo "Identidade privilegiada & risco"; no acesso delegado, a conta conectada precisa de uma destas funções do Microsoft Entra: Global Reader, Security Reader, Security Operator, Security Administrator ou Privileged Role Administrator. Quem só tem funções elegíveis não aparece como administrador nesta consulta.',
  'As funções elegíveis no PIM não foram lidas. Quem só tem funções elegíveis não aparece como administrador nesta consulta.',
  'Acesso Condicional: a Microsoft não devolveu os dados esperados.',
];
for (const lang of ['en', 'es']) {
  test(`these screens leave no Portuguese in "${lang}", in the states the sample organizations do not reach`, async () => {
    const left = new Map();
    const look = (where) => (panel) => { for (const s of texts(panel)) if (PORTUGUESE[lang].test(s) && !/^[\w.@-]+$/.test(s) && !left.has(s)) left.set(s, where); return panel; };
    const portal = boot({ lang }), opened = navigation(portal);
    const rows = [samples.user(1, { daysSinceSignIn: 200, lastSignIn: samples.day(200) }), samples.user(2, { userType: 'Guest', guestState: 'PendingAcceptance', lastSignIn: '', daysSinceSignIn: null, created: samples.day(5) })];
    const noticed = (payload) => { payload._meta.warnings = NOTICES; return payload; };
    const mixed = mfa([...people(), person(20, { userType: 'Unknownfuturevalue' })]);
    const mfaPanel = look('mfa')(await show(portal, 'mfa', { mfa: mixed }));
    mfaPanel.querySelectorAll('.kpi.link')[1].click(); // members without MFA: nobody
    look('mfa, a number that opens an empty list')(mfaPanel);
    mfaPanel.querySelectorAll('.kpi.link')[0].click();
    look('mfa, a number opened')(mfaPanel);
    mfaPanel.querySelector('tbody tr').click();
    look('mfa, an account opened')(portal.document.body);
    portal.J.closeDialogs();
    look('users, not read')(await show(portal, 'identity', { identity: noticed(unread(rows)) }));
    look('inactive, not read')(await show(portal, 'inactive', { identity: unread(rows) }));
    for (const why of ['license', 'access', 'request']) {
      look('users, ' + why)(await show(portal, 'identity', { identity: undated(rows, why) }));
      look('inactive, ' + why)(await show(portal, 'inactive', { identity: undated(rows, why) }));
    }
    const inactive = await show(portal, 'inactive', { identity: samples.identity(rows) });
    button(inactive, lang === 'en' ? 'View in Users' : 'Ver en Usuarios').click();
    await wait(5);
    look('users, opened from the inactive accounts')(opened.panel);
    portal.App.me.permissions = { state: 'partial', mode: 'per_tenant', blocked: ['inactive'], missing: ['AuditLog.Read.All'], approveUrl: 'https://login.example/adminconsent' };
    look('inactive, permission missing')(await show(portal, 'inactive', { identity: undated(rows, 'access') }));
    portal.App.me.permissions = {};
    const product = (sku, kind, status) => ({ sku, part: sku.toUpperCase(), kind, seat: kind !== 'review', consumed: 5, enabled: 10, status });
    look('overview')(await show(portal, 'overview', { overview: noticed(overview({
      org: { id: 't', name: 'Contoso', country: 'BR', created: samples.day(2000), tenantType: 'AAD', adSync: true, adLastSync: samples.day(2) },
      licenses: [product('Alfa', 'paid', 'Warning'), product('Beta', 'paid', 'Suspended'), product('Gama', 'review', 'LockedOut'), product('Delta', 'paid', 'Deleted')],
      domains: [{ name: 'fed.example', default: false, type: 'Federated' }],
    })) }));
    assert.deepEqual([...left].map(([s, where]) => `${where}: ${s}`), []);
  });
}
