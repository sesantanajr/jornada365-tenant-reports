/** The check of the reports: every screen of the profile is asked again and says what Microsoft delivered. */
'use strict';
const real = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms = 0, ...args) => real(fn, ms > 50 ? ms / 200 : ms, ...args); // a pause of 2 s takes 10 ms
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, text, answer } = require('./portal.js');

const wait = (ms = 0) => new Promise((resolve) => real(resolve, ms));
const until = async (check, what) => { for (let i = 0; i < 900; i++) { if (check()) return; await wait(10); } throw new Error('never happened: ' + what); };
const button = (scope, label) => scope.querySelectorAll('button').find((b) => text(b).startsWith(label));

/** What Microsoft answers for each report of this organization. */
const ANSWERS = {
  identity: { rows: [{ name: 'Ana' }, { name: 'Bia' }], _meta: { generated_at: '2026-12-30T12:00:00Z', telemetry: { requests: 4, ms: 900 } } },
  mfa: { rows: [{ name: 'Ana' }], _meta: { generated_at: '2026-12-30T12:01:00Z', issues: [{ section: 'Licenças', kind: 'license', status: 403 }], warnings: ['Licenças: Microsoft Graph HTTP 403'] } },
  devices: { failure: { kind: 'access', status: 403 } },
  // A remark of the collection that names no part (the reports write these in Portuguese: only the pt-BR test has it).
  ca: (lang) => ({ rows: [{ name: 'Exigir MFA' }], _meta: { generated_at: '2026-12-30T12:02:00Z', warnings: lang ? [] : ['Alguns grupos não retornaram um nome.'] } }),
  authpolicies: { failure: { kind: 'license', status: 403 } },
};

/** A signed-in portal whose profile has six report screens: one for each thing a check can find. */
function organization(lang, replies = ANSWERS) {
  const asked = [], jobs = new Map();
  const portal = boot({
    lang,
    fetch: async (url) => {
      const route = String(url).split('/j365tp/v1/')[1];
      const start = route.match(/^reports\/(\w+)$/);
      if (start) {
        asked.push(start[1]);
        const id = 'job-' + asked.length, reply = typeof replies[start[1]] === 'function' ? replies[start[1]](lang) : replies[start[1]];
        if (reply.failure) return answer(200, { job: { job_id: id, type: start[1], status: 'error', progress: 0, total: 1, message: 'Falha ao gerar relatório.', failure: reply.failure } });
        jobs.set(id, reply);
        return answer(200, { job: { job_id: id, type: start[1], status: 'done', progress: 1, total: 1, message: '' } });
      }
      if (/\/result$/.test(route)) return answer(200, jobs.get(route.split('/')[1]));
      return answer(200, { discarded: true });
    },
  });
  const { J, App, views, reportPanel, kpis, DataTable } = portal;
  App.me.reports = ['identity', 'mfa', 'devices', 'ca', 'risk'];
  App.me.permissions = { state: 'partial', blocked: ['risk'] };
  const list = (type, title) => reportPanel(type, {}, title, (p) => {
    const box = J.h('div');
    box.append(kpis([{ label: 'Total', value: p.rows.length }]), DataTable({ rows: p.rows, name: type, columns: [{ key: 'name', label: 'Nome' }] }));
    return box;
  });
  views.identity = () => list('identity', 'Usuários');
  views.inactive = () => { throw new Error('A tela quebrou'); };
  views.mfa = () => list('mfa', 'MFA');
  views.devices = () => list('devices', 'Dispositivos');
  // A screen with two reports: one arrives, the other is refused.
  views.ca = () => J.h('div', null, list('ca', 'Acesso Condicional'), list('authpolicies', 'Postura de autenticação do tenant'));
  views.risk = () => { throw new Error('a screen that waits for a permission is not asked'); };
  return { portal, asked };
}
const lines = (panel) => Object.fromEntries(panel.querySelectorAll('.dt tbody tr').map((tr) => [text(tr.children[0]), tr.children.map((td) => text(td))]));
const figures = (panel) => Object.fromEntries(panel.querySelectorAll('.kpi').map((k) => [text(k.querySelector('.l')), text(k.querySelector('.v'))]));
async function open(portal) {
  portal.App.view = 'selfcheck'; // the screen the shell opens
  await portal.renderShell(true);
  return portal.root.querySelector('.selfcheck');
}
const checked = (panel) => until(() => /concluída|finished|concluida/.test(text(panel.querySelector('[role="status"]'))), 'the end of the check');

test('the check asks every screen of the profile again and says what Microsoft delivered', async () => {
  const { portal, asked } = organization();
  const panel = await open(portal);
  assert.ok(portal.root.querySelectorAll('.side-link').some((link) => link.dataset.v === 'selfcheck'), 'the menu has the check');
  assert.deepEqual(Object.keys(lines(panel)), ['Usuários', 'Contas inativas', 'MFA', 'Risco', 'Dispositivos', 'Acesso Condicional'], 'the report screens of the profile, in the order of the menu');
  assert.equal(lines(panel)['Usuários'][2], 'Não verificado');
  assert.equal(lines(panel)['Risco'][2], 'Aguarda permissão', 'known before anything is asked');
  assert.equal(asked.length, 0, 'opening the screen asks nothing');

  button(panel, 'Verificar agora').click();
  await checked(panel);
  const found = lines(panel);
  assert.deepEqual(Object.fromEntries(Object.entries(found).map(([screen, cells]) => [screen, cells[2]])), {
    'Usuários': 'Completo', 'Contas inativas': 'Falhou', MFA: 'Com limitações', Risco: 'Aguarda permissão', Dispositivos: 'Sem acesso', 'Acesso Condicional': 'Com limitações',
  });
  assert.deepEqual(asked, ['identity', 'mfa', 'devices', 'ca', 'authpolicies'], 'a screen that waits for a permission is not asked, and a screen that breaks asks nothing');
  // What was read: one indicator and two rows of the users; nothing of a refused screen.
  assert.deepEqual(found['Usuários'].slice(3, 5), ['1', '2']);
  assert.deepEqual(found.Dispositivos.slice(3, 5), ['—', '—']);
  assert.equal(found.MFA[5], 'Não lido: Licenças');
  assert.equal(found.Dispositivos[5], 'Acesso recusado pelo Microsoft Graph');
  assert.equal(found['Acesso Condicional'][5], 'Não lido: Postura de autenticação do tenant: Recurso indisponível para este tenant · Alguns grupos não retornaram um nome.');
  assert.equal(found['Contas inativas'][5], 'A tela quebrou');
  assert.deepEqual(figures(panel), { 'Telas verificadas': '5', Completas: '1', 'Com limitações': '2', 'Sem acesso ou licença': '1', 'Aguardando permissão': '1', 'Não concluídas': '1' });
  assert.match(text(panel.querySelector('[role="status"]')), /Verificação concluída em .+: 5 de 5 telas verificadas\./);

  // A number opens its lines, and a line opens what the collection said.
  const opens = (label) => { panel.querySelectorAll('.kpi').find((k) => text(k.querySelector('.l')) === label).click(); return Object.keys(lines(panel)); };
  assert.deepEqual(['Sem acesso ou licença', 'Aguardando permissão', 'Não concluídas', 'Completas'].map(opens), [['Dispositivos'], ['Risco'], ['Contas inativas'], ['Usuários']]);
  panel.querySelectorAll('.kpi').find((k) => text(k.querySelector('.l')) === 'Com limitações').click();
  assert.deepEqual(Object.keys(lines(panel)), ['MFA', 'Acesso Condicional']);
  panel.querySelectorAll('.dt tbody tr')[0].click();
  const dialog = portal.document.querySelector('.dlg');
  assert.match(text(dialog), /Limitações desta consulta/);
  assert.match(text(dialog), /Licenças — Recurso indisponível para este tenant/);
  button(dialog, 'Abrir a tela').click();
  assert.equal(portal.App.view, 'mfa');
  await until(() => !portal.document.querySelector('.dlg'), 'the dialog closing');

  // Back on the screen, the result of this session is still there; a new check asks Microsoft again.
  portal.App.go('selfcheck');
  const again = portal.root.querySelector('.selfcheck');
  assert.equal(lines(again).Dispositivos[2], 'Sem acesso');
  asked.length = 0;
  button(again, 'Verificar novamente').click();
  assert.equal(button(again, 'Verificar novamente').disabled, true, 'one check at a time');
  await until(() => asked.length === 5 && !button(again, 'Verificar novamente').disabled, 'the second check');
  assert.deepEqual(asked, ['identity', 'mfa', 'devices', 'ca', 'authpolicies'], 'what this tab already had is not taken as an answer');
});

test('a service that answers 401 with a good sign-in refused the read: no permission is awaited', async () => {
  const { portal } = organization(undefined, { ...ANSWERS, devices: { failure: { kind: 'authorization', status: 401, code: 'Unauthorized' } } });
  const panel = await open(portal);
  button(panel, 'Verificar agora').click();
  await checked(panel);
  const found = lines(panel).Dispositivos;
  assert.deepEqual([found[2], found[5]], ['Sem acesso', 'Leitura não autorizada pelo serviço da Microsoft']);
  const numbers = figures(panel);
  assert.deepEqual([numbers['Sem acesso ou licença'], numbers['Aguardando permissão']], ['1', '1'], 'only the screen whose permission waits for an administrator is awaited');
  // The screen itself says that another sign-in would not help.
  portal.App.go('devices');
  await until(() => portal.root.querySelector('.report-notice'), 'the notice of the report');
  assert.match(text(portal.root.querySelector('.report-notice')), /entrar de novo não muda a resposta/);
});

test('a check can be stopped, goes on while another screen is read, and ends with the session', async () => {
  const { portal, asked } = organization();
  let release = null;
  portal.views.identity = () => { const waiting = portal.J.h('div', { class: 'panel rp', 'data-report': 'identity' }); portal.App.harvesting?.push(new Promise((done) => { release = done; })); return waiting; };
  let panel = await open(portal);
  button(panel, 'Verificar agora').click();
  await until(() => release, 'the first screen being read');
  assert.equal(lines(panel)['Usuários'][2], 'Verificando…');
  assert.match(text(panel.querySelector('[role="status"]')), /Verificando Usuários \(1 de 5\)…/);
  assert.equal(button(panel, 'Verificar agora').disabled, true);

  // Another screen is opened: the check is of the tab, and is found again as it stands.
  portal.App.go('activity');
  portal.App.go('selfcheck');
  panel = portal.root.querySelector('.selfcheck');
  assert.equal(lines(panel)['Usuários'][2], 'Verificando…');
  button(panel, 'Parar').click();
  await until(() => /interrompida/.test(text(panel.querySelector('[role="status"]'))), 'the check stopping');
  assert.equal(lines(panel)['Usuários'][2], 'Não verificado');
  assert.equal(lines(panel).MFA[2], 'Não verificado');
  assert.deepEqual(asked, [], 'no other screen is asked after the stop');
  assert.match(text(panel.querySelector('[role="status"]')), /0 de 5 telas verificadas/);

  // Another person in the same tab does not see the check of the one before.
  portal.App.me = { ...portal.App.me, user: { ...portal.App.me.user, upn: 'outra@contoso.example' } };
  portal.App.go('activity');
  portal.App.go('selfcheck');
  assert.match(text(portal.root.querySelector('.selfcheck [role="status"]')), /Nenhuma verificação nesta sessão/);
});

const PORTUGUESE = {
  en: /[ãõçáéíóúâêô]|\b(de|da|dos|das|com|sem|para|uma|pelo|pela|nunca|conta|contas|dias|todos|todas|usuário|falha|nenhum|nenhuma)\b/i,
  es: /[ãõç]|\b(não|sem|com|uma|dos|das|pelo|pela|você|são|conta|contas|falha|nenhum|nenhuma|usuário|usuários|licença|último|também)\b/i,
};
for (const lang of ['en', 'es']) {
  test(`the check speaks "${lang}"`, async () => {
    const { portal } = organization(lang);
    portal.views.inactive = () => portal.reportPanel('identity', {}, 'Contas inativas', () => portal.J.h('div')); // a failure text of the test is not a text of the portal
    const panel = await open(portal);
    const before = text(panel);
    button(panel, lang === 'en' ? 'Check now' : 'Verificar ahora').click();
    await checked(panel);
    const seen = [before, text(panel)];
    for (const row of panel.querySelectorAll('.dt tbody tr')) {
      row.click();
      seen.push(text(portal.document.querySelector('.dlg')));
      portal.J.closeDialogs();
    }
    const left = seen.flatMap((s) => s.split(/(?<=[.:;|])\s+|\s+[·—]\s+/)).filter((s) => PORTUGUESE[lang].test(s));
    assert.deepEqual([...new Set(left)], []);
  });
}
