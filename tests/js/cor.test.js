/** Version 3.0.1, the administration screens: settings, my reports and the audit of the tenant. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, account, wait, text, answer, read, dictionary, dom } = require('./portal.js');

const ADMINISTRATOR = { manageBrand: true, manageAccess: true, manageApps: true, updateTenantApp: true };
/** The REST API behind these screens. `own(route, init)` answers first; what it leaves out gets an empty answer. */
function server(own = () => null) {
  const calls = [];
  return Object.assign(async (url, init = {}) => {
    const route = String(url).split('/j365tp/v1/')[1];
    calls.push((init.method || 'GET') + ' ' + route);
    const first = await own(route, init);
    if (first) return first;
    if (/^audit\b/.test(route)) return answer(200, { rows: [], actions: [], nextCursor: null });
    if (/^jobs\b/.test(route)) return answer(200, { jobs: [] });
    if (/^allowlist\b/.test(route)) return answer(200, { rules: [] });
    if (/^tenant\/logo\b/.test(route)) return answer(200, { source: 'initials', reason: 'missing', configured: false });
    if (/^tenant\/identity-score-history\b/.test(route)) return answer(200, { enabled: false });
    if (/^actions\b/.test(route)) return answer(200, { scope: 'roles', caps: {} });
    return answer(404, { code: 'rest_no_route', message: 'unexpected: ' + route });
  }, { calls });
}
/** A screen of an administrator of the tenant, once its first answers arrived. */
async function show(view, { fetch = server(), lang = 'pt-BR', account = {} } = {}) {
  const portal = boot({ lang, fetch });
  Object.assign(portal.App.me, account);
  portal.App.me.user = { ...portal.App.me.user, can: ADMINISTRATOR, ...(account.user || {}) };
  const panel = portal.views[view]();
  portal.root.replaceChildren(panel);
  for (let i = 0; i < 200; i++) {
    await wait(2);
    if (!panel.querySelector('[aria-busy]') && !panel.querySelector('.loading')) break;
  }
  await wait(5);
  return { portal, panel, fetch };
}
/** The panels of a section of the settings, by their titles. */
const panels = (group) => group.children.filter((el) => el.classList.contains('panel')).map((el) => text(el.querySelector('h3')));
const byTitle = (panel, title) => panel.querySelectorAll('.settings-group > .panel').find((el) => text(el.querySelector('h3')) === title);
/** Safari reads a date only in the ISO form: "2026-12-01 10:00:00Z", with a space, is no date there. */
function strictDates(run) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...args) {
      if (args.length === 1 && typeof args[0] === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d/.test(args[0])) super(NaN);
      else super(...args);
    }
  };
  return run().finally(() => { globalThis.Date = Real; });
}

test('the settings are sections with a name, and the buttons at the top lead to them only when pressed', async () => {
  const { portal, panel } = await show('settings');
  const groups = panel.querySelectorAll('section.settings-group');
  assert.deepEqual(groups.map((group) => [text(group.querySelector('h2')), panels(group)]), [
    ['Organização', ['Logotipo da organização', 'Conexão do tenant']],
    ['Acesso e ações', ['Acesso adicional ao portal', 'Ações']],
    ['Aplicativos', ['Homologação de aplicativos', 'Allowlist de aplicativos (homologados)']],
    ['Privacidade', ['Privacidade dos relatórios', 'Privacidade e dados']],
  ]);
  for (const group of groups) assert.equal(group.getAttribute('aria-labelledby'), group.querySelector('h2').id, 'a screen reader says the name of the section');
  assert.equal(new Set(groups.map((group) => group.querySelector('h2').id)).size, 4);
  assert.deepEqual(panel.querySelectorAll('h2').map(text), ['Configurações', 'Organização', 'Acesso e ações', 'Aplicativos', 'Privacidade'], 'one level of titles for the sections, the next for their panels');

  const nav = panel.querySelector('nav.settings-nav');
  assert.equal(nav.getAttribute('aria-label'), 'Seções das configurações');
  assert.deepEqual(nav.querySelectorAll('button').map(text), ['Organização', 'Acesso e ações', 'Aplicativos', 'Privacidade']);
  assert.equal(panel.querySelector('.settings-jump'), null, 'no list that moves the focus when its value changes');
  dom.scrolls.length = 0;
  nav.querySelectorAll('button')[2].click();
  assert.equal(portal.document.activeElement, groups[2].querySelector('h2'));
  assert.deepEqual(dom.scrolls.map(([el]) => el), [groups[2]]);
});

test('a profile without the devices area has no app rules to read', async () => {
  const { panel, fetch } = await show('settings', { account: { user: { access: { via: 'list', full: false, areas: ['identity'], actions: false, audit: false, until: '' } } } });
  assert.deepEqual(panels(panel.querySelectorAll('section.settings-group')[2]), ['Homologação de aplicativos']);
  assert.deepEqual(fetch.calls.filter((call) => call.includes('allowlist')), []);
});

test('the app rules read as the form writes them, in every browser and in every language', () => strictDates(async () => {
  const rules = [
    { id: 1, app_name: '7-Zip', publisher: 'Igor Pavlov', platform: 'any', match_type: 'exact', notes: '', created_by: 'you', created_at: '2026-12-01 10:00:00' },
    { id: 2, app_name: 'Contoso', publisher: '', platform: 'windows', match_type: 'prefix', notes: '', created_by: 'other', created_at: '2026-12-02 11:00:00' },
  ];
  for (const [lang, exact, prefix, any] of [['pt-BR', 'Exata', 'Prefixo', 'Qualquer'], ['en', 'Exact', 'Prefix', 'Any']]) {
    const fetch = server((route) => (/^allowlist\b/.test(route) ? answer(200, { rules }) : null));
    const { panel } = await show('settings', { lang, fetch, account: { tenant: { ...account().tenant, consentedAt: '2026-11-02 09:30:00' } } });
    const table = panel.querySelectorAll('.settings-group')[2].children[2]; // the title of the section, the approval rules, the allowlist
    const cells = table.querySelectorAll('tbody tr').map((row) => row.children.map(text));
    assert.deepEqual(cells.map((row) => [row[0], row[1], row[3]]), [['7-Zip', exact, any], ['Contoso', prefix, 'windows']]);
    for (const row of cells) assert.match(row[6], /^\d{1,2}\/\d{1,2}\/\d{2,4},? \d{1,2}:\d\d/, 'the date of a rule is a date');
    assert.doesNotMatch(text(panel), /2026-11-02 09:30/, 'and so is the date of the consent');
    assert.deepEqual(table.querySelectorAll('tbody button').map((button) => button.getAttribute('aria-label')), [(lang === 'en' ? 'Remove' : 'Remover') + ' — 7-Zip', (lang === 'en' ? 'Remove' : 'Remover') + ' — Contoso'], 'each button says which rule it removes');
  }
}));

test('what a change of the settings answered stays on the screen, where a screen reader says it', async () => {
  const fetch = server((route, init) => {
    if (route === 'allowlist' && init.method === 'POST') return answer(400, { code: 'j365_error', message: 'Expressão regular inválida.' });
    if (route === 'tenant/settings') return answer(200, { settings: account().tenant.settings });
    return null;
  });
  const { portal, panel } = await show('settings', { fetch });
  const rules = byTitle(panel, 'Allowlist de aplicativos (homologados)'), form = rules.querySelector('form');
  const Real = globalThis.FormData;
  globalThis.FormData = class { constructor(el) { this.el = el; } entries() { return this.el.querySelectorAll('input, select').map((field) => [field.name, field.value]); } };
  try {
    form.querySelector('[name="app_name"]').value = '^(';
    form.dispatchEvent(new portal.Event('submit', { bubbles: true }));
    await wait(10);
  } finally { globalThis.FormData = Real; }
  const refused = rules.querySelector('.alert.danger');
  assert.equal(text(refused), 'Expressão regular inválida.');
  assert.equal(refused.getAttribute('role'), 'status');
  assert.equal(portal.document.querySelector('.toast'), null, 'not in a message that leaves after six seconds');

  for (const title of ['Homologação de aplicativos', 'Ações']) {
    const box = byTitle(panel, title);
    box.querySelectorAll('button').find((button) => text(button) === 'Salvar').click();
    await wait(10);
    const saved = box.querySelector('.alert.ok');
    assert.deepEqual([text(saved), saved.getAttribute('role')], ['Salvo.', 'status'], title);
  }
});

test('the image of the tenant can be removed when the portal could not ask whether there is one', async () => {
  const remove = (panel) => panel.querySelectorAll('button').find((button) => text(button) === 'Remover imagem alternativa');
  for (const [logo, hidden] of [[answer(500, { code: 'x', message: 'x' }), false], [answer(200, { source: 'initials', reason: 'missing', configured: false }), true], [answer(200, { source: 'initials', reason: 'denied', configured: true }), false]]) {
    const { panel } = await show('settings', { fetch: server((route) => (/^tenant\/logo\b/.test(route) ? logo : null)) });
    assert.equal(remove(panel).hidden, hidden);
  }
});

test('an access given under other keys of WordPress says that it opens nothing, and what to do', async () => {
  const settings = account().tenant.settings;
  const list = async (stale, lang = 'pt-BR') => {
    const { portal, panel } = await show('settings', { lang, account: { tenant: { ...account().tenant, settings: { ...settings, extra_users: settings.extra_users.map((entry, i) => ({ ...entry, stale: stale.includes(i) })) } } } });
    const access = panel.querySelector('.access-panel');
    return { portal, access, notice: access.querySelector('.access-list > .alert'), rows: access.querySelectorAll('.access-list tbody tr') };
  };
  assert.equal((await list([])).notice, null);
  const { portal, notice, rows, access } = await list([0]);
  assert.match(text(notice), /As chaves do WordPress mudaram .* não abrem mais nada/);
  assert.match(text(rows[0]), /Chaves antigas: não abre nada/);
  assert.doesNotMatch(text(rows[1]), /Chaves antigas/);
  // The file of the list carries the state of each access, and the name the audit gives to it.
  const [table] = portal.harvestPanel(portal.J.h('section', { class: 'panel', 'data-report': 'settings' }, access.querySelector('.dt'))).tables;
  const said = (label) => { const column = table.columns.find((one) => one.label === label); return table.rows.map((row) => (column.export ? column.export(row) : row[column.key])); };
  assert.deepEqual(said('Situação'), ['Chaves antigas: não abre nada', 'Vencido', 'Em vigor']);
  assert.deepEqual(said('Identificador'), settings.extra_users.map((entry) => entry.id));
  const english = await list([0], 'en');
  assert.doesNotMatch(text(english.notice) + text(english.rows[0]), /chaves|abre/i);
});

test('the history of the Identity Score is offered only where it can be turned on', async () => {
  const history = (panel) => byTitle(panel, 'Privacidade e dados').querySelector('details.score-archive');
  const status = (kept) => server((route, init) => (/identity-score-history/.test(route) ? (init.method === 'PATCH' ? answer(200, { enabled: false }) : kept) : null));
  // The module is on (or the server is older and does not say): the control waits, closed, and asks nothing.
  for (const modules of [['identityscore'], undefined]) {
    const { panel, fetch } = await show('settings', { account: { modules } });
    assert.ok(history(panel));
    assert.deepEqual(fetch.calls.filter((call) => call.includes('identity-score-history')), []);
  }
  // The module is off. Only the operator of the portal can turn it on: with nothing kept there is nothing to offer.
  let screen = await show('settings', { account: { modules: ['identity'] }, fetch: status(answer(200, { enabled: false })) });
  assert.equal(history(screen.panel), null);
  assert.doesNotMatch(text(screen.panel), /Ativar histórico/);
  // What the server still keeps can be erased, and nothing offers to start again.
  screen = await show('settings', { account: { modules: ['identity'] }, fetch: status(answer(200, { enabled: true, collectedAt: '2026-12-01T00:00:00Z' })) });
  assert.match(text(history(screen.panel).querySelector('summary')), /ativado/);
  globalThis.confirm = () => true;
  try {
    history(screen.panel).querySelectorAll('button').find((button) => text(button) === 'Desativar e apagar histórico').click();
    await wait(10);
  } finally { delete globalThis.confirm; }
  assert.deepEqual(screen.fetch.calls.filter((call) => call.startsWith('PATCH')), ['PATCH tenant/identity-score-history']);
  assert.equal(history(screen.panel), null);
  assert.match(text(byTitle(screen.panel, 'Privacidade e dados')), /Histórico apagado\. A coleta foi desativada\./);
  assert.doesNotMatch(text(screen.panel), /Ativar histórico/);
  // The answer did not come: the control stays, and says why when it is opened.
  screen = await show('settings', { account: { modules: ['identity'] }, fetch: status(answer(503, { code: 'x', message: 'Indisponível.' })) });
  assert.ok(history(screen.panel));
});

test('my reports: the notice of the limit counts what the server sent, and each button says which report', async () => {
  const job = (n, type, status) => ({ job_id: 'job-' + n, type, status, progress: 0, total: 0, message: '', updatedAt: '2026-12-30T10:00:00Z' });
  // Fifty came, the most the server sends. Two are of a report this person can no longer open and are not listed.
  const jobs = [job(1, 'guests', 'done'), job(2, 'guests', 'paused'), job(3, 'identity', 'pending'), job(4, 'identity', 'pending'), ...Array.from({ length: 46 }, (_, i) => job(10 + i, 'guests', 'pending'))];
  const result = { _meta: { report: 'mfa', generated_at: '2026-12-30T09:00:00Z', params: {} }, rows: [] };
  const fetch = server((route) => (route === 'jobs' ? answer(200, { jobs }) : null));
  const portal = boot({ fetch });
  portal.App.me.reports = ['guests', 'mfa'];
  portal.App.cache = { 'mfa{}': result };
  const panel = portal.views.activity();
  portal.root.replaceChildren(panel);
  await wait(20);
  const [local, remote] = panel.querySelectorAll('ul.report-jobs');
  assert.equal(remote.children.length, 48);
  assert.match(text(panel), /Exibindo as 50 consultas mais recentes/);
  assert.deepEqual(remote.children[0].querySelectorAll('button').map((button) => button.getAttribute('aria-label')), ['Abrir relatório — Convidados', 'Descartar — Convidados']);
  assert.deepEqual(remote.children[1].querySelectorAll('button').map((button) => button.getAttribute('aria-label')), ['Retomar relatório — Convidados', 'Descartar — Convidados']);
  assert.deepEqual(local.querySelectorAll('button').map((button) => [text(button), button.getAttribute('aria-label')]), [['Abrir relatório', 'Abrir relatório — MFA']]);

  jobs.length = 49;
  panel.querySelectorAll('button').find((button) => text(button) === 'Atualizar lista').click();
  await wait(20);
  assert.doesNotMatch(text(panel), /Exibindo as 50/);
});

test('my reports: the line of a query that was resumed follows what happens to it', async () => {
  const job = { job_id: 'job-1', type: 'mfa', progress: 1, total: 4, updatedAt: '2026-12-30T10:00:00Z' };
  let release, runs = 0;
  const held = new Promise((resolve) => { release = resolve; });
  const { panel } = await show('activity', { fetch: server((route) => {
    if (route === 'jobs') return answer(200, { jobs: [{ ...job, status: 'paused', message: 'O Microsoft Graph pediu uma pausa.' }] });
    if (route === 'jobs/job-1/run') return ++runs === 1 ? answer(200, { ...job, status: 'running', advanced: true, message: 'Lendo os métodos de autenticação…' }) : held;
    return null;
  }) });
  const line = panel.querySelectorAll('ul.report-jobs')[1].children[0];
  assert.match(text(line), /Pausado.*pediu uma pausa/);
  line.querySelector('button').click();
  await wait(20);
  assert.equal(text(line.querySelector('.badge')), 'Em processamento');
  assert.match(text(line), /Lendo os métodos de autenticação/);
  assert.doesNotMatch(text(line), /pediu uma pausa/, 'the line does not contradict what is happening');
  panel.querySelectorAll('button').find((button) => text(button) === 'Cancelar espera').click();
  release(answer(200, { ...job, status: 'paused', message: '' }));
  await wait(20);
});

/** Every kind of job the server runs, read from its list. */
const JOB_TYPES = [...read('includes/class-jobs.php').matchAll(/^\t\t\t'([a-z_]+)'\s*=> (?:Reports|Actions)\\/gm)].map((m) => m[1]);
const event = (action, details) => ({ ts: '2026-12-30 10:00:00', action, actor: 'you', details });
/** What the table of the audit shows: [event, details] of each row. */
async function audited(rows, lang = 'pt-BR') {
  const fetch = server((route) => (/^audit\b/.test(route) ? answer(200, { rows, actions: [...new Set(rows.map((row) => row.action))], nextCursor: null }) : null));
  const { panel } = await show('audit', { lang, fetch });
  return panel.querySelectorAll('tbody tr').map((row) => [text(row.children[1]), text(row.children[3])]);
}

test('the audit names every kind of job by what the person asked for', async () => {
  assert.ok(JOB_TYPES.length >= 31 && JOB_TYPES.includes('act_archive') && JOB_TYPES.includes('app_failures'), JOB_TYPES.length + ' kinds of job found in the code');
  const shown = await audited(JOB_TYPES.map((type) => event('report_start', { report: type })));
  assert.equal(shown.length, JOB_TYPES.length);
  const raw = shown.map(([, details], i) => [JOB_TYPES[i], details.replace('Relatório · ', '')]).filter(([type, name]) => name === type || /_/.test(name));
  assert.deepEqual(raw, [], 'no code of the server on the screen');
  const names = Object.fromEntries(shown.map(([, details], i) => [JOB_TYPES[i], details.replace('Relatório · ', '')]));
  assert.deepEqual([names.intune_assignments, names.device_compliance, names.health, names.act_sync, names.act_archive], ['Atribuições do catálogo', 'Motivos de não conformidade', 'Saúde dos serviços', 'Ações em dispositivos', 'Arquivamento de caixas de correio']);
});

test('the audit says what a remote action did and how it ended', async () => {
  const rows = [
    event('action_started', { cap: 'intune', action: 'quickScan', count: 3, autoExpand: false }),
    event('action_done', { cap: 'exchange', action: 'enable', count: 3, ok: 2, failed: 1, skipped: 0 }),
    event('action_done', { cap: 'intune', action: 'restart', count: 2, ok: 0, failed: 0, skipped: 2, halted: 'auth' }),
    event('action_error', { cap: 'intune', kind: 'temporary', status: 503, code: 'ServiceUnavailable' }),
    event('report_discard', { report: 'mailboxes' }),
    event('allowlist_add', { tenant_id: 't', app_name: '7-Zip', publisher: '', platform: 'any', match_type: 'exact', notes: '', created_by: 'x', created_at: 'y' }),
    event('action_done', { cap: 'future', action: 'newOperation', count: 1, ok: 1, failed: 0, skipped: 0, halted: 'later' }),
  ];
  assert.deepEqual(await audited(rows), [
    ['Ação remota iniciada', 'Serviço · Intune / Operação · Verificação rápida / Quantidade · 3 / Expansão automática · Não'],
    ['Ação remota concluída', 'Serviço · Exchange / Operação · Ativar arquivamento / Quantidade · 3 / Concluídos · 2 / Falhas · 1 / Não processados · 0'],
    ['Ação remota concluída', 'Serviço · Intune / Operação · Reiniciar / Quantidade · 2 / Concluídos · 0 / Falhas · 0 / Não processados · 2 / Interrompida · A autorização expirou durante a execução.'],
    ['Falha na ação remota', 'Serviço · Intune / Tipo da falha · temporary / Status HTTP · 503 / Código · ServiceUnavailable'],
    ['Relatório descartado', 'Relatório · Caixas de correio'],
    ['Aplicativo homologado', 'Aplicativo · 7-Zip / Fabricante · — / Plataforma · Qualquer / Correspondência · Exata / Observação · —'],
    ['Ação remota concluída', 'Serviço · future / Operação · newOperation / Quantidade · 1 / Concluídos · 1 / Falhas · 0 / Não processados · 0 / Interrompida · later'],
  ]);
  const english = await audited(rows.slice(1, 3), 'en');
  assert.deepEqual(english, [
    ['Remote action completed', 'Service · Exchange / Operation · Enable archiving / Count · 3 / Completed · 2 / Failures · 1 / Not processed · 0'],
    ['Remote action completed', 'Service · Intune / Operation · Restart / Count · 2 / Completed · 0 / Failures · 0 / Not processed · 2 / Stopped early · The authorization expired during the run.'],
  ]);
});

test('the audit says whose access changed, why a session ended and what a report answered, in the language of the page', async () => {
  const failed = 'O Microsoft Graph não respondeu a tempo. Tente de novo em instantes.';
  const rows = [
    event('tenant_settings', { changed: ['extra_users_update'], areas: ['identity'], actions: false, audit: false, until: '', entries: ['aaaaaaaaaaaaaaa1'], people: 3 }),
    event('tenant_settings', { changed: ['extra_users_remove'], entries: ['aaaaaaaaaaaaaaa3', 'fffffffffffffff9'], people: 2 }),
    event('session_revoked_role', { on: 'change', reason: 'access_expired' }),
    event('report_error', { report: 'mfa', error: failed }),
  ];
  assert.deepEqual((await audited(rows)).map(([, details]) => details), [
    'Alterações · Perfil de acesso alterado / Áreas · Identidade / Executa ações · Não / Vê a auditoria · Não / Válido até · Sem prazo / Acessos alterados · ma•••@contoso.example / Pessoas na lista · 3',
    'Alterações · Acesso adicional removido / Acessos alterados · aaaaaaaaaaaaaaa3, fffffffffffffff9 / Pessoas na lista · 2',
    'Momento · Ao solicitar uma alteração / Motivo · O acesso adicional terminou',
    'Relatório · MFA / Erro · ' + failed,
  ]);
  const english = (await audited(rows, 'en')).map(([, details]) => details);
  assert.match(english[2], /Reason · The additional access ended/);
  assert.ok(english[3].endsWith('Error · ' + dictionary('en')[failed]), english[3]);
});

test('the audit words what the sign-in found, and shows a code it does not know as it came', async () => {
  const rows = [
    event('login_success', { roles: ['Global Administrator'], consent: 'partial', model: 'per_tenant' }),
    event('login_success', { roles: [], consent: 'complete', model: 'per_tenant' }),
    event('login_tenant_not_connected', { state: 'none', granted: 0 }),
    event('session_revoked_role', { on: 'change' }),
    event('login_success', { roles: [], consent: 'later', model: 'shared' }),
  ];
  assert.deepEqual(await audited(rows), [
    ['Login concluído', 'Funções · Global Administrator / Aprovação · Parcial / Modelo · Aplicativo do próprio tenant'],
    ['Login concluído', 'Funções · — / Aprovação · Todas as permissões concedidas / Modelo · Aplicativo do próprio tenant'],
    ['Login recusado: organização não conectada', 'Aprovação · Sem aprovação no tenant / Permissões concedidas · 0'],
    ['Sessão encerrada: conta ou função sem acesso', 'Momento · Ao solicitar uma alteração'],
    ['Login concluído', 'Funções · — / Aprovação · later / Modelo · shared'],
  ]);
  const spanish = (await audited(rows.slice(2, 4), 'es')).map(([, details]) => details);
  assert.match(spanish[0], /Sin consentimiento en el tenant/);
  assert.match(spanish[1], /Al solicitar un cambio/);
});
