/** A new version needs more permissions: who signs in is never stopped, and the portal asks. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, text, answer, wait } = require('./portal.js');

const TENANT = '11111111-1111-4111-8111-111111111111', CLIENT = '33333333-3333-4333-8333-333333333333';
const GRAPH = 'https://graph.microsoft.com/';
const SPA = {
  authority: 'https://login.microsoftonline.com', redirectUri: 'https://portal.example/auth/spa', connectRoles: ['Global Administrator', 'Application Administrator'],
  loginScopes: ['openid', 'profile', 'offline_access', GRAPH + '.default'],
  scopes: ['openid', 'profile', 'offline_access', GRAPH + 'Directory.Read.All', GRAPH + 'SecurityIncident.Read.All'],
  exoScopes: ['https://outlook.office365.com/.default'],
};
const PER_TENANT = { tenancy: 'per_tenant', spa: SPA };
const button = (root, label) => [...root.querySelectorAll('button, a')].find((b) => text(b) === label);
const asked = () => new URL(globalThis.__assigned).searchParams;
const begin = async () => answer(200, { ok: true, nonce: 'n-1' });
/** Signing in hashes its code verifier before it leaves the page: wait for the address it asked for, however busy the machine is. */
const leaving = async (ready = () => globalThis.__assigned) => { for (let i = 0; i < 300 && !ready(); i++) await wait(10); };
const signIn = (options) => { globalThis.__assigned = ''; globalThis.J365Auth.signIn(options); return leaving(); };

test('signing in asks for what the tenant granted, never for a list of names', async () => {
  boot({ scripts: ['core', 'auth'], config: PER_TENANT, fetch: begin });
  await signIn({ tenantId: TENANT, clientId: CLIENT });
  assert.equal(asked().get('scope'), 'openid profile offline_access https://graph.microsoft.com/.default');
  assert.equal(asked().get('prompt'), null, 'no consent is asked of who signs in');
  assert.equal(JSON.parse(sessionStorage.getItem('j365.auth.pending')).named, false);
});

test('the consent of a manual connection names every permission', async () => {
  boot({ scripts: ['core', 'auth'], config: PER_TENANT, fetch: begin });
  await signIn({ tenantId: TENANT, clientId: CLIENT, prompt: 'consent' });
  assert.equal(asked().get('scope'), SPA.scopes.join(' '));
  assert.equal(asked().get('prompt'), 'consent');
});

test('an app that refuses ".default" is asked once more, by name', async () => {
  boot({ scripts: ['core', 'auth'], config: PER_TENANT, fetch: begin });
  await signIn({ tenantId: TENANT, clientId: CLIENT, loginHint: 'ana@contoso.example' });
  const state = asked().get('state');
  location.hash = '#error=invalid_scope&error_description=AADSTS70011&state=' + state;
  globalThis.__assigned = '';
  globalThis.J365Auth.completeRedirect(); // the page leaves: nothing to wait for
  await leaving();
  assert.equal(asked().get('scope'), SPA.scopes.join(' '));
  // The second refusal is a refusal: the portal explains it instead of asking for ever.
  const sent = [];
  globalThis.fetch = async (url) => { sent.push(String(url).split('/v1/')[1]); return answer(200, { ok: false, url: 'https://portal.example/?problem=1' }); };
  location.hash = '#error=invalid_scope&error_description=AADSTS70011&state=' + asked().get('state');
  globalThis.J365Auth.completeRedirect(); // the page leaves: nothing to wait for
  await leaving(() => sent.length);
  assert.deepEqual(sent, ['auth/fail']);
  location.hash = '';
});

const partial = (can) => (portal) => {
  portal.App.me.user.can = can;
  portal.App.me.permissions = {
    state: 'partial', mode: 'per_tenant', approveUrl: 'https://portal.example/?connect=1&tenant=' + TENANT, blocked: ['defender'],
    missing: ['SecurityIncident.Read.All', 'ServiceHealth.Read.All'],
    details: [
      { name: 'SecurityIncident.Read.All', why: 'Incidentes do Microsoft Defender XDR: severidade, estado e responsável', unlocks: 'Incidentes em aberto do Microsoft Defender XDR', module: 'Microsoft Defender XDR: incidentes, alertas e simulações' },
      { name: 'ServiceHealth.Read.All', why: 'Saúde dos serviços do Microsoft 365 e avisos em aberto', unlocks: 'Serviços do Microsoft 365 degradados e avisos em aberto', module: 'Saúde dos serviços, Intune, SharePoint e sincronização' },
    ],
  };
  portal.views.overview = () => portal.J.h('div');
  return portal;
};

test('an administrator is asked, once, before the app of the tenant changes', async () => {
  sessionStorage.clear();
  const portal = partial({ updateTenantApp: true })(boot({ config: PER_TENANT }));
  const opened = [];
  globalThis.J365Landing.openConnect = (options) => opened.push(options);
  await portal.renderShell(true);
  const box = document.querySelector('.perm-dlg');
  assert.match(text(box.querySelector('h2')), /^Novas permissões para o aplicativo do seu tenant$/);
  assert.deepEqual([...box.querySelectorAll('.perm-ask-list code')].map(text), ['SecurityIncident.Read.All', 'ServiceHealth.Read.All']);
  assert.match(text(box), /precisa de 2 permissão\(ões\) a mais/);
  assert.match(text(box.querySelector('.perm-ask-list li')), /^SecurityIncident\.Read\.All ?Incidentes em aberto do Microsoft Defender XDR$/);
  assert.deepEqual([...box.querySelectorAll('.perm-ask-group h3')].map(text), ['Microsoft Defender XDR: incidentes, alertas e simulações', 'Saúde dos serviços, Intune, SharePoint e sincronização']);
  assert.match(text(box), /Somente leitura/);
  assert.deepEqual(opened, [], 'nothing changes before the answer');
  button(box, 'Aplicar agora').click();
  assert.deepEqual(opened, [{ tenantId: TENANT, update: true }]);
  // The same request is not repeated on the next screen; the notice at the top stays.
  await wait(260);
  await portal.renderShell(true);
  assert.equal(document.querySelector('.perm-dlg'), null);
  assert.ok(portal.root.querySelector('.perm-banner'));
  // Another permission is another question.
  portal.App.me.permissions.missing.push('AttackSimulation.Read.All');
  await portal.renderShell(true);
  assert.ok(document.querySelector('.perm-dlg'));
});

test('who cannot change the app is told who can, and gets the link to send', async () => {
  sessionStorage.clear();
  const portal = partial({})(boot({ config: PER_TENANT }));
  await portal.renderShell(true);
  const box = document.querySelector('.perm-dlg');
  assert.equal(button(box, 'Aplicar agora'), undefined);
  assert.match(text(box), /Quem pode aplicar: Global Administrator, Application Administrator\./);
  assert.ok(button(box, 'Copiar link para o administrador'));
  button(box, 'Agora não').click();
  await wait(260);
  assert.equal(document.querySelector('.perm-dlg'), null);
});

test('with every permission granted nobody is asked anything', async () => {
  sessionStorage.clear();
  const portal = boot({ config: PER_TENANT });
  portal.App.me.permissions = { state: 'complete', mode: 'per_tenant', missing: [], details: [] };
  portal.views.overview = () => portal.J.h('div');
  await portal.renderShell(true);
  assert.equal(document.querySelector('.perm-dlg'), null);
});

test('the request is written in the language of the screen', async () => {
  for (const [lang, title, forbidden] of [['en', /^New permissions for the app in your tenant$/, /permiss[ãõ]|Sa[úu]de|Agora/], ['es', /^Nuevos permisos para la aplicación de su tenant$/, /permiss[ãõ]|Sa[úu]de|Agora/]]) {
    sessionStorage.clear();
    const portal = partial({ updateTenantApp: true })(boot({ lang, config: PER_TENANT }));
    await portal.renderShell(true);
    const box = document.querySelector('.perm-dlg');
    assert.match(text(box.querySelector('h2')), title);
    assert.doesNotMatch(text(box), forbidden);
  }
});
