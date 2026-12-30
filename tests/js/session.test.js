/** Connecting a tenant, leaving the portal, and what happens when one of our scripts fails. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, wait, text, answer } = require('./portal.js');

const TENANT = '11111111-1111-4111-8111-111111111111', CLIENT = '33333333-3333-4333-8333-333333333333';
const PER_TENANT = { tenancy: 'per_tenant', spa: { scopes: ['openid'], connectRoles: [] } };
const button = (root, label) => [...root.querySelectorAll('button')].find((b) => text(b) === label);
const page = (status, body) => ({ ok: status < 400, status, headers: new Headers(), async json() { return JSON.parse(body); } });

test('waiting for the code of Microsoft survives lost connections', async () => {
  const start = { ok: true, userCode: 'ABCD', verificationUri: 'https://microsoft.com/devicelogin', expiresIn: 900, interval: 0.001 };
  const rounds = [() => { throw new TypeError('Failed to fetch'); }, () => page(502, '<html>Bad gateway'), () => { throw new TypeError('Load failed'); }, () => answer(200, { ok: true, status: 'pending', interval: 0.001 }), () => answer(200, { ok: true, status: 'authorized', upn: 'admin@contoso.example', tenant: TENANT, steps: [{ id: 'app', label: 'Aplicativo' }], next: 0 })];
  const asked = [];
  boot({ scripts: ['core', 'auth', 'landing'], config: PER_TENANT, fetch: async (url) => {
    const route = String(url).split('/v1/')[1];
    asked.push(route);
    if (route === 'onboard/start') return answer(200, start);
    if (route === 'onboard/poll') return rounds.shift()();
    return new Promise(() => {}); // the step of the assistant is not part of this test
  } });
  globalThis.J365Landing.openConnect({});
  button(document.body, 'Conectar com o código da Microsoft').click();
  for (let i = 0; i < 100 && !asked.includes('onboard/step'); i++) await wait(2);
  assert.deepEqual(asked, ['onboard/start', ...Array(5).fill('onboard/poll'), 'onboard/step']);
  assert.match(text(document.body), /admin@contoso\.example/);
});

test('an answer of the portal ends the wait for the code', async () => {
  let polls = 0;
  boot({ scripts: ['core', 'auth', 'landing'], config: PER_TENANT, fetch: async (url) => {
    if (String(url).endsWith('onboard/start')) return answer(200, { ok: true, userCode: 'ABCD', verificationUri: 'https://microsoft.com/devicelogin', expiresIn: 900, interval: 0.001 });
    polls++;
    return answer(400, { ok: false, message: 'O código expirou. Gere um novo código.' });
  } });
  globalThis.J365Landing.openConnect({});
  button(document.body, 'Conectar com o código da Microsoft').click();
  await wait(60);
  assert.equal(polls, 1);
  assert.match(text(document.body), /O código expirou/);
});

test('"Sair" leaves neither the e-mail nor the organization in the browser', async () => {
  const portal = boot({ scripts: ['core', 'auth', 'xlsx', 'portal'], config: PER_TENANT });
  globalThis.J365Auth.remember(TENANT, CLIENT, 'admin@contoso.example');
  sessionStorage.setItem('j365.auth.v1', JSON.stringify({ tid: TENANT, rt: 'refresh' }));
  portal.views.overview = () => portal.J.h('div');
  await portal.renderShell(true);
  portal.root.querySelector('[aria-label="Sair"]').click();
  assert.deepEqual([localStorage.getItem('j365.tenants.v1'), sessionStorage.getItem('j365.auth.v1')], [null, null]);
});

test('the foot of the page says when the session ends, and that it ends before without use', async () => {
  const foot = async (session) => { const portal = boot(); Object.assign(portal.App.me.session, session); await portal.renderShell(true); return text(portal.root.querySelector('.app-foot')); };
  assert.match(await foot({ idleMinutes: 60 }), /^Sessão expira em .+ ou após 60 minuto\(s\) sem uso/);
  assert.doesNotMatch(await foot({}), /sem uso|undefined|NaN/, 'a server that does not say it yet');
});

test('an error in our scripts is reported once, with its place and without its message', async () => {
  const sent = [];
  const fetch = async (url, init) => { sent.push([String(url).split('/v1/')[1], JSON.parse(init.body)]); return { ok: true, status: 204, headers: new Headers(), async json() { throw new SyntaxError('empty'); } }; };
  const failure = (message, place) => Object.assign(new TypeError(message), { stack: `TypeError: ${message}\n    at build (https://portal.example/assets/js/${place})` });
  const { J } = boot({ fetch, config: { telemetry: true } });
  globalThis.J365TP.authenticated = true;
  location.hash = '#licensing';
  const maria = failure('Cannot read "Maria Silva"', 'portal.js?ver=3.0.1:4448:12');
  assert.equal(J.scriptError(maria), true);
  assert.equal(J.scriptError(maria), true);
  assert.equal(J.scriptError(failure('Failed to fetch', 'core.js:10:5')), false, 'a lost connection is not a mistake');
  assert.equal(J.scriptError(new Error('Sem acesso')), false, 'neither is a refusal');
  J.scriptError(failure('x', 'other-plugin.js:1:1'));
  await wait(5);
  assert.deepEqual(sent, [['client-error', { name: 'TypeError', where: 'portal.js:4448:12', view: 'licensing' }]]);
  location.hash = '';

  sent.length = 0;
  boot({ fetch }).J.scriptError(maria);
  await wait(5);
  assert.deepEqual(sent, [], 'nobody collects script errors on this site');
});

test('a screen that fails shows a notice instead of an empty page', async () => {
  const portal = boot();
  portal.views.overview = () => portal.J.h('div');
  portal.views.identity = () => { throw new TypeError("Cannot read properties of undefined (reading 'rows')"); };
  await portal.renderShell(true);
  portal.App.go('identity');
  const content = portal.root.querySelector('.app-content');
  assert.match(text(content), /Não foi possível mostrar esta tela/);
  assert.doesNotMatch(text(content), /undefined/);
  assert.ok(button(content, 'Recarregar a página'));
});

test('the overview warns about credentials the portal never creates', async () => {
  const portal = boot();
  const alerts = (portalApp) => {
    portal.App.cache = { 'overview{}': { counts: {}, licenses: [], org: {}, domains: [], sources: {}, portalApp, _meta: {} } };
    const panel = portal.views.overview();
    portal.root.replaceChildren(panel);
    return wait(5).then(() => [...panel.querySelectorAll('.insight-list > li')].filter((li) => li.classList.contains('danger')).map(text));
  };
  assert.deepEqual(await alerts({ secrets: 0, certificates: 0, federated: 0, addresses: [], publicClient: false }), []);
  assert.deepEqual(await alerts(null), []);
  const [warning] = await alerts({ secrets: 1, certificates: 0, federated: null, addresses: ['https://stranger.example/a'], publicClient: true });
  assert.match(warning, /segredos: 1; endereços de retorno: https:\/\/stranger\.example\/a; entrada sem navegador ativada/);
});

test('a label is translated with or without its colon', () => {
  const { J } = boot({ lang: 'en' });
  assert.deepEqual(['Locais nomeados', 'Locais nomeados: HTTP 403', 'Usuários em risco: HTTP 403', 'Grupo Contoso: HTTP 403'].map((x) => J.t(x)), ['Named locations', 'Named locations: HTTP 403', 'Risky users: HTTP 403', 'Grupo Contoso: HTTP 403']);
});
