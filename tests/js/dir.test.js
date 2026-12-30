/** Directory and policies: what was not read is shown as not read, and a notice names the cause it really has. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, wait, text, read, dictionary } = require('./portal.js');
const { day, meta, domains } = require('./samples.js');

/** One screen, with the answer the server gave for it. */
async function screen(portal, name, payload) {
  portal.App.cache = { [name + '{}']: payload };
  const panel = portal.views[name]();
  portal.root.replaceChildren(panel);
  for (let i = 0; i < 100; i++) {
    await wait(2);
    if (!panel.querySelector('[aria-busy]') && !panel.querySelector('.loading') && !panel.classList.contains('loading')) break;
  }
  await wait(5);
  return panel;
}
const kpi = (panel, label) => panel.querySelectorAll('.kpi').find((el) => text(el.querySelector('.l')) === label);
/** A number as the reader gets it: its text, its color and whether it opens a list. */
const shownAs = (el) => [text(el.querySelector('.v')), el.classList.contains('unavailable') ? 'unavailable' : ['ok', 'warn', 'danger'].find((c) => el.classList.contains(c)) || '', el.tagName === 'BUTTON'];
const note = (el) => text(el.querySelector('.kpi-of') || { textContent: '' });
const chips = (scope) => scope.querySelectorAll('.chip').map((c) => text(c).replace(/[\d.]+$/, '').trim());
const rowsShown = (table) => Number(text(table.querySelector('.count')).match(/^\d+/)[0]);
const alerts = (panel, kind) => panel.querySelectorAll('.alert.' + kind).map(text).join(' | ');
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

/* ---------------------------------------------------------------- answers of the server, as finalize() of each report writes them */
const GA = '62e90394-69f5-4237-9190-012177145e10';
const holder = (who, extra = {}) => ({ kind: 'Permanente', source: 'active', roleId: GA, principalId: 'id-' + who, principalType: 'user', name: who, upn: who.toLowerCase() + '@contoso.example', start: day(400), end: '', memberType: 'Direct', scope: '/', via: '', role: 'Global Administrator', privileged: true, mfa: true, ...extra });
const waiting = (who, extra = {}) => holder(who, { kind: 'Elegível (PIM)', source: 'eligible', ...extra });
/** "changed" is what a refusal changes in the summary; "warnings" are the notices Privileged wrote. */
function privileged(rows, changed = {}, warnings = []) {
  const active = rows.filter((r) => r.source === 'active'), ids = (list) => new Set(list.map((r) => r.principalId)), global = (list) => list.filter((r) => r.roleId === GA);
  const summary = {
    active: active.length, eligible: rows.length - active.length, standing: rows.filter((r) => r.kind === 'Permanente').length, activated: 0, standingPrivileged: rows.filter((r) => r.kind === 'Permanente' && r.privileged).length,
    adminsNoMfa: ids(rows.filter((r) => r.mfa === false)).size, mfaTargets: ids(rows).size, mfaChecked: ids(rows.filter((r) => r.mfa != null)).size, uniquePrincipals: ids(rows).size, groupsAssigned: 0, spAssigned: 0,
    globalAdmins: ids(global(active)).size, globalAdminsEligible: [...ids(global(rows.filter((r) => r.source === 'eligible')))].filter((id) => !ids(global(active)).has(id)).length, pim: true, pimIssue: '', eligibleIssue: '', byRole: { 'Global Administrator': rows.length }, ...changed,
  };
  return { rows, summary, _meta: meta('privileged', { rows: rows.length, warnings }) };
}
/** The notices Privileged writes, read from the PHP code: NOTICES.PIM_UNREAD.access … */
const NOTICES = Object.fromEntries([...read('includes/reports/class-privileged.php').matchAll(/private const (\w+_UNREAD) = \[([^\]]+)\];/g)]
  .map(([, name, body]) => [name, Object.fromEntries([...body.matchAll(/'(\w+)'\s+=> '([^']+)'/g)].map(([, cause, words]) => [cause, words]))]));

const policy = (name, extra = {}) => ({
  id: 'p-' + name, name, state: 'enabled', stateLabel: 'Ativada', created: day(30), modified: day(3), includeUsers: ['Todos os usuários'], excludeUsers: [], includeGroups: [], excludeGroups: [], includeRoles: [], excludeRoles: [],
  includeGuests: '', excludeGuests: '', includeWorkloads: [], excludeWorkloads: [], workloadFilter: '', includeApps: ['Todos os aplicativos na nuvem'], excludeApps: [], userActions: [], authContexts: [], clientAppTypes: ['all'], authFlows: [],
  platformsInc: [], platformsExc: [], locationsInc: [], locationsExc: [], signInRisk: [], userRisk: [], servicePrincipalRisk: [], insiderRisk: '', deviceFilter: '', grantOperator: 'OR', grantControls: ['Exigir MFA'], requiresMfa: true, sessionControls: [], ...extra,
});
const conditionalAccess = (rows) => ({ rows, summary: { total: rows.length, enabled: rows.length, reportOnly: 0, disabled: 0, requireMfa: rows.filter((r) => r.requiresMfa).length, authStrength: 1, requireCompliant: 0, noExclusions: rows.length, legacy: 'yes' }, _meta: meta('ca', { rows: rows.length }) });

const guest = (who, extra = {}) => ({ id: 'g-' + who, displayName: who, upn: who.toLowerCase() + '_fabrikam.example#EXT#@contoso.onmicrosoft.com', mail: who.toLowerCase() + '@fabrikam.example', domain: 'fabrikam.example', enabled: true, created: day(500), state: 'Accepted', stateChanged: day(499), company: 'Fabrikam', lastSignIn: '', daysSinceSignIn: null, daysSinceCreated: 500, stale: false, pending: false, ...extra });
/** "issue" is why the last sign-in was left out, as Guests::finalize() says it; none when it was read. */
const guests = (rows, issue = '') => ({
  rows, summary: { total: rows.length, pending: 0, accepted: rows.length, disabled: 0, stale: issue ? null : rows.filter((r) => r.stale).length, neverSignIn: issue ? null : rows.filter((r) => r.daysSinceSignIn === null).length, byDomain: { 'fabrikam.example': rows.length } },
  _meta: meta('guests', { rows: rows.length, premium: !issue, signInIssue: issue, inactive_days: 90 }),
});

const DUO = '5a0a8d2f-4f4c-4c1d-9f43-0d8e8a6f3b11';
const posture = (changed = {}, extra = {}) => ({
  securityDefaults: { enabled: false }, legacyAuth: 'yes', caEnabled: 2, policyVersion: '1.5',
  methods: [{ id: 'Fido2', name: '', external: false, state: 'enabled', targets: ['Todos os usuários'], excluded: ['Grupo: Break glass'] }, { id: DUO, name: 'Duo', external: true, state: 'enabled', targets: ['Grupo: Pilots'], excluded: [] }],
  authorization: { allowedToSignUpEmailBasedSubscriptions: true, allowedToUseSSPR: true, allowEmailVerifiedToJoin: false, allowUserConsentForApps: true, userConsentPolicies: ['ManagePermissionGrantsForSelf.microsoft-user-default-low'], allowedToCreateApps: true, allowedToCreateSecurityGroups: true, allowedToReadOtherUsers: true, guestUserRoleId: '10dae51f-b6af-4016-8d66-8c2a99b929b3', blockMsolPowerShell: false, guestAccessLabel: 'Limitado (padrão)' },
  ...changed, _meta: meta('authpolicies', { rows: 1, ...extra }),
});
/** One source the report could not read, as the page receives it (Report_Base::optional_error). */
const unread = (section, kind, code) => ({ issues: [{ section, kind, status: 403, code }], warnings: [`${section}: Microsoft Graph HTTP 403 (${code})`] });
const NO_PREMIUM = 'Authentication_RequestFromNonPremiumTenantOrB2CTenant', NO_ROLE = 'Authorization_RequestDenied';

const risk = (changed = {}, extra = {}, detections = []) => ({ rows: [], detections, summary: { total: 0, high: 0, medium: 0, low: 0, atRisk: 0, confirmedCompromised: 0, detections: detections.length, byType: {}, detectionsWindowDays: 30, ...changed }, _meta: meta('risk', { rows: 0, ...extra }) });
const NOT_READ = { total: null, high: null, medium: null, low: null, atRisk: null, confirmedCompromised: null };
const detection = (type, i) => ({ upn: `u${i}@contoso.example`, type, level: 'medium', state: 'atRisk', detected: day(i), ip: '203.0.113.' + i, location: 'Lisbon PT', detectionTiming: 'realtime' });

const consent = (client, extra = {}) => ({ client, from: client ? 'external' : '', clientId: 'c-' + (client || 'left'), scopeCount: 2, scopes: ['mail.read', 'user.read'], risky: ['mail.read'], tenantWide: true, userGrants: 0, ...extra });
const appSecurity = (consents) => ({
  rows: [], rotation: [], consents, permissions: [],
  summary: { enterpriseApps: 5, thirdParty: 1, disabledApps: 2, credsTotal: 0, credsUndated: 0, credsExpired: 0, creds30: 0, consents: consents.length, riskyConsents: consents.filter((c) => c.risky.length).length, tenantWideConsents: consents.filter((c) => c.tenantWide).length, appPermissions: 0, riskyAppPermissions: 0 },
  _meta: meta('appsec', { rows: 0 }),
});

const group = (name, extra = {}) => ({ id: 'grp-' + name, name, description: '', mail: '', type: 'Microsoft 365', source: 'Cloud-only', onPremDomain: '', membership: 'Atribuído', rule: '', ruleState: '', members: null, users: null, nestedGroups: null, devices: null, others: null, owners: null, ownersApplicable: true, composition: 'Desconhecido', isNested: null, isEmpty: null, roleAssignable: false, isTeam: false, visibility: 'Private', created: day(20), lastSync: '', expiration: '', ...extra });
const groups = (rows) => ({
  rows, countsRequested: false, coverage: { members: 0, nestedGroups: 0, composition: 0, owners: 0, eligibleOwners: rows.length },
  summary: { total: rows.length, synced: 0, cloudOnly: rows.length, m365: rows.filter((r) => r.type === 'Microsoft 365').length, security: 0, distribution: 0, other: rows.filter((r) => r.type === 'Outro').length, mailSecurity: 0, dynamic: rows.filter((r) => r.membership === 'Dinâmico').length, assigned: rows.filter((r) => r.membership === 'Atribuído').length, nested: null, empty: null, usersOnly: null, devicesOnly: null, mixed: null, noOwner: null, roleAssignable: 0, teams: 0 },
  _meta: meta('groups', { rows: rows.length }),
});

/* ---------------------------------------------------------------- privileged access */
test('privileged: MFA that was not read is not a green zero', async () => {
  const portal = boot();
  let panel = await screen(portal, 'privileged', privileged([holder('Ana', { mfa: null }), holder('Bia', { mfa: null })], { adminsNoMfa: null }, [NOTICES.MFA_UNREAD.license]));
  assert.deepEqual(shownAs(kpi(panel, 'Admins sem MFA')), ['—', 'unavailable', false]);
  assert.match(kpi(panel, 'Admins sem MFA').getAttribute('title'), /não foi lido para todos os administradores/);
  assert.ok(!chips(panel).includes('Admins sem MFA'), 'no list of people "without MFA" when nobody was read');
  assert.ok(chips(panel).includes('MFA não lido'), 'the people left unread have a list');
  assert.match(text(panel.querySelector('.report-partial')), /requer Entra ID P1 ou P2/);

  panel = await screen(portal, 'privileged', privileged([holder('Ana'), holder('Bia')]));
  assert.deepEqual(shownAs(kpi(panel, 'Admins sem MFA')), ['0', 'ok', true], 'zero is said when everybody was read');
  assert.ok(!chips(panel).includes('MFA não lido'));

  // One person known without MFA and one left unread: the case is shown, and so is how far the reading went.
  panel = await screen(portal, 'privileged', privileged([holder('Ana', { mfa: false }), holder('Bia', { mfa: null }), holder('Caio')], {}, [NOTICES.MFA_UNREAD.unavailable]));
  assert.deepEqual(shownAs(kpi(panel, 'Admins sem MFA')), ['1', 'danger', true]);
  assert.equal(note(kpi(panel, 'Admins sem MFA')), 'MFA lido para 2 de 3 pessoas');
  kpi(panel, 'Admins sem MFA').click();
  await wait(5);
  assert.equal(rowsShown(panel.querySelector('.dt')), 1);
});

test('privileged: only a missing license makes every assignment permanent', async () => {
  const portal = boot();
  const open = [holder('Ana', { kind: 'Ativa (duração não lida)' }), holder('Bia', { kind: 'Ativa (duração não lida)' })];
  const refused = { pim: false, pimIssue: 'access', eligibleIssue: 'access', eligible: null, standing: null, activated: null, standingPrivileged: null, globalAdminsEligible: null };
  let panel = await screen(portal, 'privileged', privileged(open, refused, [NOTICES.PIM_UNREAD.access]));
  assert.deepEqual(shownAs(kpi(panel, 'Permanentes')), ['—', 'unavailable', false], 'the duration was not read: no number');
  assert.match(kpi(panel, 'Permanentes').getAttribute('title'), /duração das atribuições não foi lida/);
  assert.deepEqual(shownAs(kpi(panel, 'Elegíveis (PIM)')), ['—', 'unavailable', false], 'eligible assignments were not read: no zero');
  assert.equal(kpi(panel, 'Elegíveis (PIM)').getAttribute('title'), 'As atribuições elegíveis não foram lidas.');
  assert.deepEqual([shownAs(kpi(panel, 'Atribuições'))[0], note(kpi(panel, 'Atribuições'))], ['2', 'sem as elegíveis, que não foram lidas']);
  assert.doesNotMatch(text(panel), /todas as atribuições são permanentes|PIM indisponível neste tenant/, 'a refusal is not told as a tenant without PIM');
  assert.match(text(panel.querySelector('.report-partial')), /Global Reader, Security Reader, Security Operator, Security Administrator ou Privileged Role Administrator/);
  assert.match(text(panel.querySelector('.dt tbody')), /Ativa \(duração não lida\)/);
  assert.doesNotMatch(text(panel.querySelector('.dt tbody')), /Permanente/);
  assert.deepEqual(chips(panel).filter((c) => /Permanentes|Elegíveis|Ativados/.test(c)), [], 'no list of "0 permanent" for what was not read');

  const none = { pim: false, pimIssue: 'license', eligibleIssue: 'license', eligible: null, globalAdminsEligible: null };
  panel = await screen(portal, 'privileged', privileged([holder('Ana'), holder('Bia')], none, [NOTICES.PIM_UNREAD.license]));
  assert.match(alerts(panel, 'warn'), /todas as atribuições são permanentes/);
  assert.deepEqual(shownAs(kpi(panel, 'Permanentes')), ['2', 'warn', true]);
  assert.deepEqual(chips(panel).filter((c) => /Permanentes|Elegíveis|Ativados/.test(c)), ['Permanentes', 'Ativados (PIM)', 'Permanentes privilegiadas']);
  assert.equal(kpi(panel, 'Elegíveis (PIM)').getAttribute('title'), 'O PIM requer Entra ID P2 ou Entra ID Governance.');
  assert.equal(note(kpi(panel, 'Atribuições')), '', 'a tenant without PIM has no eligible assignment to miss');

  // PIM answered and nobody is eligible: the words do not guess a missing license.
  panel = await screen(portal, 'privileged', privileged([holder('Ana'), holder('Bia')]));
  assert.match(alerts(panel, 'warn'), /Nenhuma atribuição elegível \(PIM\) foi encontrada/);
  assert.doesNotMatch(text(panel), /pode não ter Entra ID P2/);
  assert.deepEqual(shownAs(kpi(panel, 'Elegíveis (PIM)')), ['0', '', true], 'none of something good is not painted as good');
});

test('privileged: who can activate Global Administrator is counted apart, and the page says what it does not include', async () => {
  const portal = boot();
  const rows = [holder('Ana'), waiting('Ana'), waiting('Caio'), waiting('Dora'), holder('Team', { principalType: 'group', principalId: 'id-team', upn: '', mfa: null, role: 'Helpdesk Administrator', roleId: 'r-help' })];
  const panel = await screen(portal, 'privileged', privileged(rows, { mfaTargets: 3, mfaChecked: 3, groupsAssigned: 1, byRole: { 'Global Administrator': 4, 'Helpdesk Administrator': 1 } }));
  assert.deepEqual(shownAs(kpi(panel, 'Global Administrators')), ['1', 'ok', true], 'one holds it and two can activate it: three people, inside what Microsoft recommends');
  assert.deepEqual(shownAs(kpi(panel, 'Podem ativar Global Administrator')), ['2', '', true]);
  kpi(panel, 'Podem ativar Global Administrator').click();
  await wait(5);
  assert.equal(rowsShown(panel.querySelector('.dt')), 2, 'Ana already holds the role: she is not listed again');
  assert.match(text(panel.querySelector('.foot-note')), /Quem recebe a função por um grupo aparece com o nome do grupo ao lado\. A elegibilidade de grupos \(PIM para grupos\) não está incluída/);

  const alone = await screen(portal, 'privileged', privileged([holder('Ana')]));
  assert.match(text(alone.querySelector('.foot-note')), /^A elegibilidade de grupos \(PIM para grupos\) não está incluída/, 'said on every tenant, with or without groups');
});

/* ---------------------------------------------------------------- Conditional Access */
const POLICIES = [
  policy('Block device code', { authFlows: ['deviceCodeFlow'], grantControls: ['Bloquear'], requiresMfa: false }),
  policy('Workloads', { includeUsers: ['Nenhum'], includeWorkloads: ['Todas as entidades de serviço do tenant'], excludeWorkloads: ['Robot'], workloadFilter: 'exclude: CustomSecurityAttribute.Engineering.Project -eq "X"', servicePrincipalRisk: ['high'], grantControls: ['Bloquear'], requiresMfa: false }),
  policy('Registration', { includeApps: [], userActions: ['urn:user:registersecurityinfo'] }),
  policy('Risk', { userRisk: ['high'], grantOperator: 'AND', grantControls: ['Exigir remediação de risco', 'Authentication Strength: Phishing-resistant MFA', 'Controle personalizado', 'Controle não reconhecido'], sessionControls: ['Sign-in frequency: everyTime'] }),
];
test('conditional access: a policy says what it is about', async () => {
  const portal = boot();
  let panel = await screen(portal, 'ca', conditionalAccess(POLICIES));
  const cells = (name) => panel.querySelectorAll('.dt tbody tr').find((tr) => text(tr.children[0]) === name).children.map(text);
  assert.match(text(panel.querySelector('.dt thead')), /Fluxos de autenticação.*Risco da entidade de serviço/);
  assert.ok(cells('Block device code').includes('Fluxo de código do dispositivo'), 'without it the policy reads as "everybody, every application, block"');
  assert.deepEqual(cells('Workloads').slice(2, 4), ['Todas as entidades de serviço do tenant', 'Entidade de serviço: Robot'], 'a policy for workload identities names applications, and its "no user" is not a target');
  assert.ok(cells('Risk').some((c) => c.startsWith('Exigir remediação de risco, Authentication Strength: Phishing-resistant MFA, Controle personalizado')));
  assert.ok(cells('Risk').includes('Sign-in frequency: todas as vezes'));
  assert.ok(cells('Registration').includes('Registrar informações de segurança'));
  assert.doesNotMatch(text(panel), /Desconhecido|unknownFutureValue|riskRemediation|everyTime|urn:user/);
  assert.ok(chips(panel).includes('Fluxos de autenticação'));
  assert.deepEqual(chips(panel).filter((c) => c === 'Com exclusões').length, 1);
  assert.match(text(panel.querySelectorAll('.chip').find((c) => text(c).startsWith('Com exclusões'))), /1$/, 'a service principal left out is an exclusion');

  // The columns for what no policy uses stay in the file and out of the screen.
  panel = await screen(portal, 'ca', conditionalAccess([policy('MFA')]));
  assert.doesNotMatch(text(panel.querySelector('.dt thead')), /Fluxos de autenticação|Risco da entidade de serviço/);
  assert.ok(!chips(panel).includes('Fluxos de autenticação'));
});

/* ---------------------------------------------------------------- guests */
test('guests: a last sign-in that was not read says why, and nobody is counted as stale', async () => {
  const portal = boot();
  const people = [guest('Old'), guest('New', { created: day(2), daysSinceCreated: 2 })];
  const said = async (issue) => {
    const panel = await screen(portal, 'guests', guests(people, issue));
    assert.deepEqual([shownAs(kpi(panel, 'Obsoletos')), shownAs(kpi(panel, 'Nunca logaram'))], [['—', 'unavailable', false], ['—', 'unavailable', false]], issue);
    return alerts(panel, 'warn');
  };
  assert.match(await said('license'), /^Sem Entra ID P1\/P2 a Microsoft não informa o último login dos convidados/);
  const access = await said('access');
  assert.match(access, /recusou a leitura do último login dos convidados.*Reports Reader, Security Reader, Security Operator, Security Administrator ou Global Reader/);
  assert.doesNotMatch(access, /Sem Entra ID P1/, 'a role that is missing is not told as a license that is missing');
  assert.match(await said('unavailable'), /^O Microsoft Graph não entregou o último login dos convidados/);

  // Read: the numbers come, the limit of days is said, and a recent invitation is not painted as abandoned.
  const panel = await screen(portal, 'guests', guests([guest('Old', { stale: true }), guest('New', { created: day(2), daysSinceCreated: 2 })]));
  assert.deepEqual([shownAs(kpi(panel, 'Obsoletos')), note(kpi(panel, 'Obsoletos'))], [['1', 'danger', true], 'mais de 90 dias sem login']);
  assert.equal(alerts(panel, 'warn'), '');
  const never = panel.querySelectorAll('.dt tbody .badge').filter((b) => text(b) === 'nunca');
  assert.deepEqual(never.map((b) => b.classList.contains('danger')), [true, false]);
});

/* ---------------------------------------------------------------- authentication policies */
test('authentication policies: security defaults turned off are a problem only when nothing else is in force', async () => {
  const portal = boot();
  const defaults = async (changed, extra) => { const panel = await screen(portal, 'authpolicies', posture(changed, extra)); return [panel, kpi(panel, 'Security Defaults')]; };

  let [panel, card] = await defaults({ caEnabled: 2 });
  assert.deepEqual(shownAs(card), ['Desativado', '', false], 'a tenant that uses Conditional Access is not painted amber');
  assert.match(card.getAttribute('title'), /usa políticas de Acesso Condicional no lugar dos padrões de segurança/);
  assert.equal(alerts(panel, 'danger'), '');

  [panel, card] = await defaults({ caEnabled: 0, legacyAuth: 'no' });
  assert.deepEqual(shownAs(card), ['Desativado', 'danger', false]);
  assert.match(alerts(panel, 'danger'), /nenhuma política de Acesso Condicional está ativada/);

  [panel, card] = await defaults({ caEnabled: null, legacyAuth: null }, unread('Avaliação de autenticação legada', 'access', NO_ROLE));
  assert.deepEqual(shownAs(card), ['Desativado', 'warn', false], 'the doubt stays visible when the policies were not counted');
  assert.match(card.getAttribute('title'), /Não foi possível confirmar/);
  assert.equal(alerts(panel, 'danger'), '');

  [panel, card] = await defaults({ securityDefaults: { enabled: true }, caEnabled: null });
  assert.deepEqual(shownAs(card), ['Ativado', 'ok', false]);
  assert.match(alerts(panel, 'info'), /Security Defaults ON/);
  assert.doesNotMatch(alerts(panel, 'warn'), /Security Defaults ON/, 'security defaults that are on are not a warning');
});

test('authentication policies: an external method has its name, exclusions are listed and a refusal names the roles', async () => {
  const portal = boot();
  let panel = await screen(portal, 'authpolicies', posture());
  const table = panel.querySelector('.dt');
  assert.match(text(table.querySelector('thead')), /Alvos.*Alvos excluídos/);
  assert.match(text(table.querySelector('tbody')), /Duo · Método externo \(EAM\)/);
  assert.doesNotMatch(text(table.querySelector('tbody')), new RegExp(DUO), 'not a GUID');
  assert.match(text(table.querySelector('tbody')), /Grupo: Break glass/);
  assert.match(text(panel), /Políticas de consentimento atribuídas ?ManagePermissionGrantsForSelf\.microsoft-user-default-low/);
  assert.match(text(panel), /Usuários podem assinar serviços por e-mail ?Sim/);
  assert.match(text(panel), /Versão da política de métodos: 1\.5/);

  panel = await screen(portal, 'authpolicies', posture({ methods: [], policyVersion: undefined }, unread('Authentication Methods Policy', 'access', NO_ROLE)));
  assert.match(text(panel), /recusou a leitura da política de métodos de autenticação.*Global Reader ou Authentication Policy Administrator/);
  assert.deepEqual(shownAs(kpi(panel, 'Métodos habilitados')), ['—', 'unavailable', false]);
});

/* ---------------------------------------------------------------- identity risk */
test('risk: the list that was not read says its cause, and detections open by type', async () => {
  const portal = boot();
  const users = async (extra) => { const panel = await screen(portal, 'risk', risk(extra ? NOT_READ : {}, extra)); return [text(panel.querySelector('.dt')), shownAs(kpi(panel, 'Usuários em risco'))]; };
  assert.deepEqual((await users()).map((x, i) => (i ? x : /Nenhum usuário em risco foi retornado\./.test(x))), [true, ['0', 'ok', false]]);

  let [list, total] = await users(unread('Usuários em risco', 'license', NO_PREMIUM));
  assert.match(list, /A lista de usuários em risco requer Entra ID P2\./);
  assert.deepEqual(total, ['—', 'unavailable', false]);

  [list, total] = await users(unread('Usuários em risco', 'access', NO_ROLE));
  assert.match(list, /recusou a leitura dos usuários em risco\. Além da licença \(Entra ID P2\).*Global Reader, Security Operator, Security Reader ou Security Administrator/);
  assert.deepEqual(total, ['—', 'unavailable', false]);

  const found = [detection('unfamiliarFeatures', 1), detection('unfamiliarFeatures', 2), detection('leakedCredentials', 3)];
  const panel = await screen(portal, 'risk', risk({ byType: { unfamiliarFeatures: 2, leakedCredentials: 1 } }, {}, found));
  const chart = panel.querySelectorAll('.viz-card').find((card) => text(card.querySelector('h3')) === 'Detecções por tipo (30 dias)');
  assert.equal(chart.querySelectorAll('.bar-row').length, 2);
  chart.querySelector('.bar-row').click();
  await wait(5);
  assert.equal(rowsShown(panel.querySelectorAll('.dt')[1]), 2, 'the bar opens the detections of its type');
});

/* ---------------------------------------------------------------- applications */
test('applications: consents are drawn without credentials, and a consent without an application says so', async () => {
  const portal = boot();
  const panel = await screen(portal, 'appsec', appSecurity([consent(''), consent('Backup', { risky: [] })]));
  assert.deepEqual(panel.querySelectorAll('.viz-card h3').map(text), ['Consentimentos OAuth'], 'each chart depends on its own data');
  assert.deepEqual(shownAs(kpi(panel, 'Apps desabilitados')), ['2', '', false]);
  const names = panel.querySelectorAll('.dt').find((table) => /Escopos de risco/.test(text(table.querySelector('thead')))).querySelectorAll('tbody tr').map((tr) => text(tr.children[0]));
  assert.deepEqual(names.sort(), ['Backup', 'Não identificado']);
  assert.doesNotMatch(text(panel), /desconhecido/i);
});

/* ---------------------------------------------------------------- domains and groups */
test('domains and groups: codes of Microsoft are said in words', async () => {
  const portal = boot();
  let panel = await screen(portal, 'domains', domains());
  assert.ok(kpi(panel, 'Gerenciados'), 'the number has a label in the language of the page');
  assert.match(text(panel.querySelector('.dt tbody')), /Gerenciado/);
  assert.doesNotMatch(text(panel), /Managed/);

  panel = await screen(portal, 'groups', groups([group('Finance'), group('Guests', { type: 'Outro', visibility: 'HiddenMembership', membership: 'Dinâmico', ruleState: 'Paused', rule: 'user.userType -eq "Guest"' })]));
  assert.match(text(panel.querySelector('.dt tbody')), /Privado/);
  assert.match(text(panel.querySelector('.dt tbody')), /Associação oculta/);
  assert.deepEqual([shownAs(kpi(panel, 'Outros tipos')), shownAs(kpi(panel, 'Atribuídos'))], [['1', '', true], ['1', '', true]], 'the types add up to the total');
  kpi(panel, 'Outros tipos').click();
  await wait(5);
  assert.equal(rowsShown(panel.querySelector('.dt')), 1);
});

/* ---------------------------------------------------------------- the other languages */
const PORTUGUESE = {
  en: /[ãõçáéíóúâêô]|\b(de|da|dos|das|com|sem|para|uma|pelo|pela|nunca|conta|contas|dias|todos|todas|usuário|falha|nenhum|nenhuma)\b/i,
  es: /[ãõç]|\b(não|sem|com|uma|dos|das|pelo|pela|você|são|conta|contas|falha|nenhum|nenhuma|usuário|usuários|licença|último|também)\b/i,
};
/** Every answer above that puts a notice of its own on the screen. */
const ANSWERS = () => [
  ...['license', 'access', 'unavailable'].map((cause) => ['privileged', privileged([holder('Ana', { kind: cause === 'license' ? 'Permanente' : 'Ativa (duração não lida)', mfa: null }), holder('Team', { principalType: 'group', principalId: 'id-team', upn: '', mfa: null, memberType: 'Group' })],
    { pim: false, pimIssue: cause, eligibleIssue: cause, eligible: null, globalAdminsEligible: null, adminsNoMfa: null, mfaTargets: 1, mfaChecked: 0, groupsAssigned: 1, ...(cause === 'license' ? {} : { standing: null, activated: null, standingPrivileged: null }) }, [NOTICES.PIM_UNREAD[cause], NOTICES.MFA_UNREAD[cause]])]),
  ...['license', 'access', 'unavailable'].map((cause) => ['privileged', privileged([holder('Ana', { mfa: false }), holder('Bia', { mfa: null }), holder('Ana', { roleId: 'r-user', role: 'User Administrator', end: day(-5), kind: 'Temporário' })], { eligibleIssue: cause, eligible: null, globalAdminsEligible: null }, [NOTICES.ELIGIBLE_UNREAD[cause]])]),
  ['privileged', privileged([holder('Ana'), waiting('Ana'), waiting('Caio'), holder('Bia', { memberType: 'Inherited', via: 'Admins' })], { groupsAssigned: 1 })],
  ['ca', conditionalAccess(POLICIES)],
  ...['license', 'access', 'unavailable', ''].map((cause) => ['guests', guests([guest('Old', { stale: !cause }), guest('New', { created: day(2), daysSinceCreated: 2 })], cause)]),
  ['authpolicies', posture()], ['authpolicies', posture({ caEnabled: 0, legacyAuth: 'no' })], ['authpolicies', posture({ caEnabled: null, legacyAuth: null })], ['authpolicies', posture({ securityDefaults: { enabled: true }, caEnabled: null })],
  ['authpolicies', posture({ methods: [] }, unread('Authentication Methods Policy', 'access', NO_ROLE))],
  ['risk', risk(NOT_READ, unread('Usuários em risco', 'license', NO_PREMIUM))], ['risk', risk(NOT_READ, unread('Usuários em risco', 'access', NO_ROLE))],
  ['risk', risk({ byType: { unfamiliarFeatures: 1 } }, {}, [detection('unfamiliarFeatures', 1)])],
  ['appsec', appSecurity([consent(''), consent('Backup')])],
  ['domains', domains()],
  ['groups', groups([group('Finance'), group('Guests', { type: 'Outro', visibility: 'HiddenMembership', membership: 'Dinâmico', ruleState: 'Paused' })])],
];
for (const lang of ['en', 'es']) {
  test(`the notices of these screens are in "${lang}", with the names of Microsoft as they are`, async () => {
    const portal = boot({ lang }), left = [];
    for (const [view, payload] of ANSWERS()) {
      const panel = await screen(portal, view, payload);
      for (const row of panel.querySelectorAll('.dt tbody tr').slice(0, 4)) { row.click(); await wait(); }
      for (const s of texts(portal.root)) if (PORTUGUESE[lang].test(s) && !/^[\w.@#-]+$/.test(s)) left.push(view + ': ' + s);
      assert.doesNotMatch(text(portal.root), /undefined|NaN|\[object|\bnull\b/, view);
    }
    assert.deepEqual([...new Set(left)], []);
    // Roles keep the names Microsoft gave them.
    const panel = await screen(portal, 'privileged', privileged([holder('Ana', { kind: 'Ativa (duração não lida)' })], { pim: false, pimIssue: 'access', eligibleIssue: 'access', eligible: null, standing: null, activated: null, standingPrivileged: null, globalAdminsEligible: null }, [NOTICES.PIM_UNREAD.access]));
    assert.match(text(panel.querySelector('.report-partial')), /Global Reader, Security Reader, Security Operator, Security Administrator,? (or|o) Privileged Role Administrator/);
    assert.match(text(panel.querySelector('.dt tbody')), /Global Administrator/);
  });
}

test('every notice the reports write has both translations', () => {
  const written = [
    ...Object.values(NOTICES).flatMap((byCause) => Object.values(byCause)),
    ...[...read('includes/reports/class-conditional-access.php').matchAll(/new Graph_Exception\( '([^']+)'/g)].map((m) => m[1]),
    ...[...read('includes/reports/class-privileged.php').matchAll(/return '([^']+ \([^']+\))';/g)].map((m) => m[1]), // the kinds of assignment
  ];
  assert.equal(Object.keys(NOTICES).length, 3);
  assert.ok(written.length >= 13, written.length + ' texts found in the code');
  for (const lang of ['en', 'es']) assert.deepEqual(written.filter((s) => !Object.prototype.hasOwnProperty.call(dictionary(lang), s)), [], lang);
});
