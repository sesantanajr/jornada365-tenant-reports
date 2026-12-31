/** Signing in, the session across the tabs of a browser, the public home and the dialogs (core.js, auth.js, landing.js). */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const files = require('node:path');
const { boot, text, answer, wait, read, dictionary, dom, VIEWS } = require('./portal.js');

const [PHP, ...PHP_OPTIONS] = (process.env.J365TP_PHP || 'php').split(' '); // "php -c other.ini"
/** What a piece of the PHP code writes, in a process of its own with the stand-ins of tests/php. */
function php(code) {
  const folder = fs.mkdtempSync(files.join(os.tmpdir(), 'j365tp-'));
  const file = files.join(folder, 'page.php');
  const library = files.join(__dirname, '../php/lib.php').replace(/\\/g, '/').replace(/'/g, "\\'");
  fs.writeFileSync(file, `<?php require '${library}'; $GLOBALS['results'] = null; ${code}`);
  try {
    return execFileSync(PHP, [...PHP_OPTIONS, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

const TENANT = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', CLIENT = '33333333-3333-4333-8333-333333333333';
const GRAPH = 'https://graph.microsoft.com/';
const SPA = {
  authority: 'https://login.microsoftonline.com', redirectUri: 'https://portal.example/j365/auth/spa/', connectRoles: ['Global Administrator', 'Application Administrator'],
  loginScopes: ['openid', 'profile', 'offline_access', GRAPH + '.default'],
  scopes: ['openid', 'profile', 'offline_access', GRAPH + 'Directory.Read.All'],
  exoScopes: ['https://outlook.office365.com/.default'],
};
const PER_TENANT = { tenancy: 'per_tenant', spa: SPA };
const ACCOUNT = { tenantId: TENANT, clientId: CLIENT, upn: 'ana@contoso.example' };
const KEY = 'j365.auth.v1', PEND = 'j365.auth.pending', MEM = 'j365.tenants.v1', BYE = 'j365.signout';
const LOGIN = 'https://portal.example/auth/login'; // CFG.loginUrl of the test page
const Evt = dom.Evt;

/** The address of the REST API that was asked, without its beginning. */
const path = (url) => String(url).split('/v1/')[1] || String(url);
const jwt = (claims) => 'h.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.s';
const ACCESS = jwt({ scp: 'User.Read Directory.Read.All' });
const IDENTITY = jwt({ tid: TENANT, oid: 'o-1', preferred_username: 'ana@contoso.example', name: 'Ana' });
/** What a tab keeps after a sign-in. */
const tokens = (over = {}) => ({ tid: TENANT, clientId: CLIENT, rt: 'refresh', rtExp: Date.now() + 36e5, account: { upn: 'ana@contoso.example', name: 'Ana', oid: 'o-1' }, tokens: { graph: { at: ACCESS, exp: Date.now() + 36e5, scp: ['User.Read'] } }, ...over });

/** Waits for something the page does in its own time (a redirect, a step of an assistant): never a fixed pause. */
async function until(check, what) {
  for (let i = 0; i < 600; i++) {
    const found = check();
    if (found) return found;
    await wait(5);
  }
  return assert.fail('waited 3 s for ' + what);
}
/** What the page was told when its session ended: the portal draws the sign-in screen with it. */
function endings() {
  const said = [];
  const hear = (e) => said.push(e.detail.message);
  document.addEventListener('j365:unauth', hear);
  return { said, stop: () => document.removeEventListener('j365:unauth', hear) };
}
/**
 * Runs `load` and, when the test ends, takes away what it made the document listen to. Every test of
 * this file shares the document: a script that stayed listening would answer in the tests that follow.
 */
function listeningUntilTheEnd(t, load) {
  const listening = [];
  const add = document.addEventListener;
  document.addEventListener = function (type, listener, ...rest) { listening.push([type, listener]); return add.call(this, type, listener, ...rest); };
  t.after(() => { for (const [type, listener] of listening) document.removeEventListener(type, listener); });
  try { load(); } finally { delete document.addEventListener; }
  return listening.map(([type]) => type);
}
/** A key pressed where the keyboard is. */
function key(target, name, more = {}) {
  const e = new Evt('keydown', { key: name, bubbles: true, target, ...more });
  target.dispatchEvent(e);
  return e;
}
const tab = (el, shiftKey = false) => { el.focus(); return key(el, 'Tab', { shiftKey }); };
/** Clicks, as a person does, the button or link that says `label`: the click leaves the focus on it. */
function press(scope, label) {
  const el = [...scope.querySelectorAll('button, a')].find((b) => text(b) === label);
  assert.ok(el, 'no "' + label + '" on the screen');
  el.focus();
  el.click();
  return el;
}

/* ------------------------------------------------------------ one session, several tabs */

test('a page whose token another tab replaced takes the new one and repeats the call, once', async () => {
  const asked = [];
  let accepted = 'new';
  const { J } = boot({ scripts: ['core'], config: { nonce: 'old', person: 'p-1' }, fetch: async (url, init) => {
    asked.push(path(url));
    if (path(url) === 'auth/state') {
      assert.equal(init.mode, 'same-origin');
      assert.equal(init.redirect, 'error');
      assert.equal(init.referrerPolicy, 'same-origin');
      assert.equal(init.referrer, location.origin + '/');
      await wait(5);
      return answer(200, { ok: true, nonce: 'new', person: 'p-1', logoutUrl: 'https://portal.example/j365/auth/logout/?k=new' });
    }
    const sent = init.headers['X-J365-Nonce'];
    return sent === accepted ? answer(200, { ok: true, sent }) : answer(403, { code: 'j365_csrf', message: 'Token CSRF inválido. Recarregue a página.', data: { status: 403 } });
  } });
  assert.deepEqual(await J.api('me'), { ok: true, sent: 'new' });
  assert.deepEqual(asked, ['me', 'auth/state', 'me']);
  assert.equal(J.CFG.nonce, 'new');
  assert.equal(J.CFG.logoutUrl, 'https://portal.example/j365/auth/logout/?k=new', '"Sair" carries the key of the session there is now');

  // Calls refused together ask once.
  J.CFG.nonce = 'old';
  asked.length = 0;
  await Promise.all([J.api('a'), J.api('b'), J.api('c')]);
  assert.equal(asked.filter((p) => p === 'auth/state').length, 1);
  assert.equal(asked.length, 7);

  // A token refused again is a refusal: the page does not ask for ever.
  J.CFG.nonce = 'old';
  asked.length = 0;
  accepted = 'none';
  await assert.rejects(J.api('me'), (e) => e.status === 403 && /CSRF/.test(e.message));
  assert.deepEqual(asked, ['me', 'auth/state', 'me']);
});

test('when the session now belongs to somebody else, or to nobody, the page ends and says so in its own words', async () => {
  let state;
  const { J } = boot({ scripts: ['core'], config: { nonce: 'old', person: 'p-1' }, fetch: async (url) => (path(url) === 'auth/state' ? state() : answer(403, { code: 'j365_csrf', message: 'Token CSRF inválido. Recarregue a página.' })) });
  const heard = endings();
  state = () => answer(200, { ok: true, nonce: 'theirs', person: 'p-2' });
  await assert.rejects(J.api('me'), /unauthenticated/);
  assert.equal(J.CFG.nonce, 'old', 'the token of another person is never taken');
  state = () => answer(200, { ok: false, code: 'signed_out' });
  await assert.rejects(J.api('me'), /unauthenticated/);
  assert.deepEqual(heard.said, ['Outra conta entrou no portal neste navegador. Entre novamente para continuar.', 'Sua sessão expirou. Entre novamente.']);

  // A check in the background ends quietly.
  await assert.rejects(J.api('me', { passive: true }), (e) => e.status === 401);
  assert.equal(heard.said.length, 2);

  // No answer about the session: the refusal is shown as it came and nobody is sent away.
  const unknown = [
    () => answer(429, { ok: false, code: 'rate' }),
    () => { throw new TypeError('Failed to fetch'); },
    () => answer(200, { ok: true, nonce: '', person: 'p-1' }),
    () => answer(200, { ok: true, nonce: 'n', person: '' }),
    () => answer(200, 'not an object'),
  ];
  for (const reply of unknown) {
    state = reply;
    await assert.rejects(J.api('me'), (e) => e.status === 403);
  }
  assert.equal(heard.said.length, 2);
  assert.equal(J.CFG.nonce, 'old');
  heard.stop();
});

test('the wait that a refusal asks for is read from the header or from the answer itself', async () => {
  let reply;
  const { J } = boot({ scripts: ['core'], fetch: async () => reply });
  const asked = () => J.api('reports/identity').then(() => 'answered', (e) => e.retryAfter);
  reply = answer(503, { code: 'j365_busy', message: 'O Microsoft Graph não respondeu a tempo. Tente de novo em instantes.', data: { status: 503, retry_after: 7 } });
  assert.equal(await asked(), 7);
  reply = answer(429, { code: 'j365_rate', message: 'Muitas requisições.' }, { 'Retry-After': '3' });
  assert.equal(await asked(), 3);
  reply = answer(429, { code: 'j365_rate', message: 'Muitas requisições.' });
  assert.equal(await asked(), undefined);
});

test('a request that did not reach the portal is told in words of the page', async () => {
  const pt = boot({ scripts: ['core'] }); // the fetch of a test page fails as a browser without network does
  await assert.rejects(pt.J.wpApi('bootstrap/start', {}), { message: 'Não foi possível falar com o portal. Tente novamente.' });
  const en = boot({ lang: 'en', scripts: ['core'] });
  await assert.rejects(en.J.wpApi('bootstrap/start', {}), { message: dictionary('en')['Não foi possível falar com o portal. Tente novamente.'] });
  // Any other error goes on as it is.
  const other = new Error('outro');
  assert.equal(en.J.unreachable(other), other);

  // The calls of the signed-in portal say the same, and whoever tries them again still knows what happened.
  const lost = await en.J.api('me').then(() => null, (e) => e);
  assert.equal(lost.message, dictionary('en')['Não foi possível falar com o portal. Tente novamente.']);
  assert.ok(en.J.connectionLost(lost));
  assert.equal(en.J.scriptError(lost), false, 'nobody is told of a mistake in our scripts');
  assert.equal(en.J.connectionLost(other), false);
  // A call that was given up is not a lost connection.
  const gone = new AbortController();
  gone.abort(new Error('chega'));
  await assert.rejects(en.J.api('me', { signal: gone.signal }), { message: 'chega' });
});

/* ------------------------------------------------------------ the tokens of a tab */

test('tokens that are not of the account of the session are deleted, never sent', async () => {
  boot({ scripts: ['core', 'auth'], config: { ...PER_TENANT, account: ACCOUNT } });
  const A = globalThis.J365Auth;
  sessionStorage.setItem(KEY, JSON.stringify(tokens()));
  assert.equal(A.active(), true);
  assert.deepEqual(await A.headers(), { 'X-J365-Graph': ACCESS });
  const cached = tokens();
  cached.tokens.exo = { at: 'test-exo', exp: Date.now() + 36e5 };
  sessionStorage.setItem(KEY, JSON.stringify(cached));
  assert.deepEqual(await A.headers(false), { 'X-J365-Graph': ACCESS }, 'a report never receives the Exchange token');
  assert.deepEqual(await A.headers(true), { 'X-J365-Graph': ACCESS, 'X-J365-Exo': 'test-exo' });
  sessionStorage.setItem(KEY, JSON.stringify(tokens({ account: { upn: 'ANA@Contoso.example', oid: 'o-1' } })));
  assert.equal(A.active(), true, 'the same person, written another way');
  for (const other of [{ tid: OTHER }, { account: { upn: 'bia@contoso.example', oid: 'o-2' } }]) {
    sessionStorage.setItem(KEY, JSON.stringify(tokens(other)));
    await assert.rejects(A.headers(), (e) => e.reauth === true);
    assert.equal(sessionStorage.getItem(KEY), null);
    assert.equal(A.active(), false);
  }
});

test('calls that find no token share one silent renewal; when it cannot start, the sign-in screen says why', async () => {
  let begun = 0, reachable = true;
  const page = () => boot({ scripts: ['core', 'auth'], config: { ...PER_TENANT, account: ACCOUNT }, fetch: async () => {
    begun++;
    if (!reachable) throw new TypeError('Failed to fetch');
    return answer(200, { ok: true, nonce: 'n-1' });
  } });
  page();
  globalThis.__assigned = '';
  const heard = endings();
  const first = globalThis.J365Auth.resume();
  assert.equal(globalThis.J365Auth.resume(), first);
  assert.equal(globalThis.J365Auth.resume('https://portal.test/raio-x/#devices'), first);
  const to = new URL(await until(() => globalThis.__assigned, 'the way to Microsoft'));
  assert.equal(begun, 1, 'one attempt, however many calls found no token');
  assert.equal(to.pathname, `/${TENANT}/oauth2/v2.0/authorize`);
  assert.deepEqual([to.searchParams.get('prompt'), to.searchParams.get('login_hint'), to.searchParams.get('client_id')], ['none', 'ana@contoso.example', CLIENT]);
  assert.deepEqual(heard.said, []);

  // The portal cannot be reached: nothing is thrown at whoever called, and the page says what happened.
  page();
  begun = 0;
  reachable = false;
  assert.equal(await globalThis.J365Auth.resume(), undefined);
  assert.equal(begun, 1);
  assert.deepEqual(heard.said, ['Sua autorização da Microsoft expirou. Entre novamente.']);
  await globalThis.J365Auth.resume();
  assert.equal(begun, 2, 'after a failure the next call tries again');
  heard.stop();
});

test('"Sair" in one tab ends the others', () => {
  boot({ scripts: ['core', 'auth'], config: { ...PER_TENANT, account: ACCOUNT } });
  const heard = endings();
  const fill = () => {
    sessionStorage.setItem(KEY, JSON.stringify(tokens()));
    sessionStorage.setItem(PEND, '{"st":"x"}');
    localStorage.setItem(MEM, JSON.stringify({ tenants: {}, email: 'ana@contoso.example' }));
  };
  // The tab where the person clicked.
  fill();
  const told = [];
  const set = localStorage.setItem;
  localStorage.setItem = (k, v) => { told.push(k); set(k, v); };
  globalThis.J365Auth.signOut();
  assert.deepEqual([sessionStorage.getItem(KEY), sessionStorage.getItem(PEND), localStorage.getItem(MEM), localStorage.getItem(BYE)], [null, null, null, null]);
  assert.deepEqual(told, [BYE], 'the other tabs are told, and nothing stays written');
  assert.deepEqual(heard.said, [], 'the tab that leaves goes to the address that signs out');

  // Another tab of the same browser.
  fill();
  globalThis.dispatchEvent(new Evt('storage', { key: MEM, newValue: '{"tenants":{},"email":"bia@contoso.example"}' }));
  globalThis.dispatchEvent(new Evt('storage', { key: BYE, newValue: null }));
  assert.ok(sessionStorage.getItem(KEY), 'only the notice of a sign-out counts');
  // A page with no session has none to end: a sign-in on its way goes on.
  globalThis.J365TP.authenticated = false;
  globalThis.dispatchEvent(new Evt('storage', { key: BYE, newValue: '1798675200000' }));
  assert.ok(sessionStorage.getItem(PEND));
  assert.deepEqual(heard.said, []);
  globalThis.J365TP.authenticated = true;
  globalThis.dispatchEvent(new Evt('storage', { key: BYE, newValue: '1798675200000' }));
  assert.deepEqual([sessionStorage.getItem(KEY), sessionStorage.getItem(PEND)], [null, null]);
  assert.deepEqual(heard.said, ['Você saiu do portal em outra aba deste navegador.']);
  heard.stop();
});

/* ------------------------------------------------------------ the page Microsoft returns to */

/** The page of the sign-in, with an attempt of this browser on its way and the answers it will get. */
function returning({ hash, pending = {}, replies }) {
  globalThis.__assigned = '';
  const sent = [];
  const page = boot({ scripts: ['core', 'auth'], config: PER_TENANT, fetch: async (url, init = {}) => {
    const name = String(url).includes('/oauth2/v2.0/token') ? 'token' : path(url);
    sent.push({ name, body: name === 'token' ? Object.fromEntries(init.body) : JSON.parse(init.body || '{}'), headers: init.headers || {} });
    if (!replies[name]) throw new TypeError('Failed to fetch');
    return replies[name];
  } });
  const says = page.J.h('span', { id: 'j365-spa-msg' });
  document.body.append(says);
  if (pending) {
    sessionStorage.setItem(PEND, JSON.stringify({ st: 'state-1', verifier: 'v'.repeat(64), tid: TENANT, clientId: CLIENT, nonce: 'n-9', purpose: 'login', returnTo: 'https://portal.test/raio-x/#devices', loginHint: '', prompt: '', named: false, at: Date.now(), ...pending }));
  }
  location.hash = hash;
  return { sent, says, names: () => sent.map((s) => s.name), finish: () => globalThis.J365Auth.completeRedirect() };
}
const granted = () => answer(200, { access_token: ACCESS, id_token: IDENTITY, refresh_token: 'rt-1', expires_in: 3600 });
const PROBLEM = 'https://portal.example/j365/auth/problem/?p=1';

test('a sign-in is finished with the name of its own attempt, and the tab keeps its tokens only once the portal accepted', async () => {
  const done = returning({ hash: '#code=abc&state=state-1', replies: { token: granted(), 'auth/session': answer(200, { ok: true, redirect: 'https://portal.example/portal/' }) } });
  await done.finish();
  assert.deepEqual(done.names(), ['token', 'auth/session']);
  assert.deepEqual(done.sent[1].body, { id_token: IDENTITY, client_id: CLIENT, nonce: 'n-9' });
  assert.equal(done.sent[1].headers['X-J365-Graph'], ACCESS);
  assert.equal(globalThis.__assigned, 'https://portal.example/portal/');
  assert.equal(JSON.parse(sessionStorage.getItem(KEY)).rt, 'rt-1');
  assert.equal(JSON.parse(localStorage.getItem(MEM)).email, 'ana@contoso.example');
  assert.equal(sessionStorage.getItem(PEND), null, 'an attempt is used once');
  assert.equal(text(done.says), 'Abrindo o portal…');

  // A renewal goes back to the screen the person was on.
  const renewed = returning({ hash: '#code=abc&state=state-1', pending: { purpose: 'resume' }, replies: { token: granted(), 'auth/session': answer(200, { ok: true, redirect: 'https://portal.example/portal/' }) } });
  await renewed.finish();
  assert.equal(globalThis.__assigned, 'https://portal.test/raio-x/#devices');

  // The portal refused this person: no token stays in the tab, of this attempt or of an earlier one.
  const refused = returning({ hash: '#code=abc&state=state-1', replies: { token: granted(), 'auth/session': answer(403, { ok: false, problem: 'role_required', url: PROBLEM }) } });
  sessionStorage.setItem(KEY, JSON.stringify(tokens()));
  await refused.finish();
  assert.equal(globalThis.__assigned, PROBLEM);
  assert.deepEqual([sessionStorage.getItem(KEY), localStorage.getItem(MEM)], [null, null]);
});

test('the page that finishes a sign-in always leaves for somewhere', async () => {
  // Too many requests: the portal answers without a page to explain it.
  const busy = returning({ hash: '#code=abc&state=state-1', replies: { token: granted(), 'auth/session': answer(429, { ok: false, code: 'rate', message: 'Muitas tentativas. Aguarde um instante.' }), 'auth/fail': answer(200, { ok: false, url: PROBLEM }) } });
  await busy.finish();
  assert.deepEqual(busy.names(), ['token', 'auth/session', 'auth/fail']);
  assert.deepEqual(busy.sent[2].body, { error: 'temporarily_unavailable', error_description: '', tenant: TENANT });
  assert.equal(globalThis.__assigned, PROBLEM);
  assert.equal(sessionStorage.getItem(KEY), null);

  // The portal does not answer at all, not even to explain.
  const silent = returning({ hash: '#code=abc&state=state-1', replies: { token: granted() } });
  await silent.finish();
  assert.deepEqual(silent.names(), ['token', 'auth/session', 'auth/fail']);
  assert.equal(globalThis.__assigned, LOGIN);
  assert.equal(sessionStorage.getItem(KEY), null);

  // A silent renewal that needs the person asks again, and the new attempt cannot start.
  const stuck = returning({ hash: '#error=login_required&state=state-1', pending: { purpose: 'resume', prompt: 'none' }, replies: { 'auth/fail': answer(200, { ok: false, url: PROBLEM }) } });
  await stuck.finish();
  assert.deepEqual(stuck.names(), ['auth/begin', 'auth/fail']);
  assert.equal(stuck.sent[1].body.error, 'temporarily_unavailable');
  assert.equal(globalThis.__assigned, PROBLEM);

  // A code that no attempt of this browser asked for.
  const foreign = returning({ hash: '#code=abc&state=state-1', pending: null, replies: { 'auth/fail': answer(200, { ok: false, url: PROBLEM }) } });
  await foreign.finish();
  assert.deepEqual(foreign.names(), ['auth/fail']);
  assert.equal(foreign.sent[0].body.error, 'state_expired');

  // Nothing to finish (Microsoft returns here after "Sair"): the home, and no request.
  const bare = returning({ hash: '', pending: null, replies: {} });
  await bare.finish();
  assert.deepEqual(bare.names(), []);
  assert.equal(globalThis.__assigned, LOGIN);
});

/* ------------------------------------------------------------ the public home */

/** A visitor's page as the server sends it: the public home draws itself. */
function visitor({ lang = 'pt-BR', config = {}, fetch, before = () => {} } = {}) {
  dom.document.title = 'Portal';
  const page = boot({ lang, scripts: ['core', 'auth'], config: { ...PER_TENANT, ...config }, fetch });
  globalThis.J365TP.authenticated = false;
  page.root.setAttribute('data-authenticated', '0');
  before(page);
  vm.runInThisContext(read('assets/js/landing.js'), { filename: 'landing.js' });
  return page;
}

test('a visitor\'s page forgets the tokens an ended session left, and keeps a sign-in on its way', () => {
  const { root } = visitor({ before: () => {
    sessionStorage.setItem(KEY, JSON.stringify(tokens()));
    sessionStorage.setItem(PEND, '{"st":"x"}');
  } });
  assert.equal(sessionStorage.getItem(KEY), null);
  assert.equal(sessionStorage.getItem(PEND), '{"st":"x"}');
  assert.ok(root.querySelector('h1'), 'the texts are in the page: the home is drawn at once');
  assert.equal(document.title, 'Jornada 365 · Raio-X do seu tenant Microsoft 365');
});

test('the texts of the page come once from their file, and the first screen waits for them', async () => {
  const FILE = 'https://portal.example/wp-content/plugins/jornada365-tenant-portal/languages/en.json?ver=test';
  const en = dictionary('en');
  // In memory (Portuguese, or a page that brings its dictionary): at once, and nothing is asked.
  let asked = [];
  const none = async (url) => { asked.push(String(url)); return answer(200, en); };
  for (const page of [boot({ scripts: ['core'], config: { dictUrl: FILE }, fetch: none }), boot({ lang: 'en', scripts: ['core'], config: { dictUrl: FILE }, fetch: none })]) {
    let ran = 0;
    page.J.whenReady(() => ran++);
    assert.equal(ran, 1);
  }
  await wait(5);
  assert.deepEqual(asked, []);

  // From its file: nothing is drawn in Portuguese meanwhile.
  let arrive = null;
  const page = visitor({ lang: 'en', config: { i18n: null, dictUrl: FILE }, fetch: (url, init) => {
    asked.push([String(url), init.credentials]);
    return new Promise((resolve) => { arrive = () => resolve(answer(200, en)); });
  } });
  await until(() => arrive, 'the request for the dictionary');
  assert.deepEqual(asked, [[FILE, 'same-origin']]);
  assert.equal(page.root.querySelector('h1'), null);
  assert.equal(page.J.t('Fechar'), 'Fechar');
  arrive();
  await until(() => page.root.querySelector('h1'), 'the home');
  assert.equal(page.J.t('Fechar'), en.Fechar);
  assert.ok(text(page.root).includes(en['Acessar o portal']));
  assert.ok(!text(page.root).includes('Acessar o portal'));
  assert.equal(document.title, 'Jornada 365 · ' + en['Raio-X do seu tenant Microsoft 365']);
  assert.equal(asked.length, 1);

  // Without its dictionary the page is in Portuguese, and says so.
  const broken = [() => { throw new TypeError('Failed to fetch'); }, async () => answer(404, { code: 'rest_no_route' }), async () => answer(200, ['not', 'a', 'dictionary'])];
  for (const fetch of broken) {
    const lost = visitor({ lang: 'en', config: { i18n: null, dictUrl: FILE }, fetch });
    await until(() => lost.root.querySelector('h1'), 'the home in Portuguese');
    assert.equal(lost.J.CFG.lang, 'pt-BR');
    assert.equal(document.documentElement.lang, 'pt-BR');
    assert.ok(text(lost.root).includes('Acessar o portal'));
    assert.equal(lost.root.querySelector('.lang-switch button.on').getAttribute('lang'), 'pt-BR');
  }
});

test('no script translates a text while it loads: the texts may arrive later, and the language can change in place', (t) => {
  const asked = [];
  const i18n = new Proxy(dictionary('en'), { getOwnPropertyDescriptor(target, key) { asked.push(String(key)); return Reflect.getOwnPropertyDescriptor(target, key); } });
  boot({ lang: 'en', scripts: ['core'], config: { i18n } });
  asked.length = 0; // core.js went through the dictionary once
  globalThis.J365TP.authenticated = false; // as it is while the scripts of a page load
  listeningUntilTheEnd(t, () => {
    for (const name of ['auth', 'finder', 'landing', 'xlsx', 'charts', 'tables', ...VIEWS, 'portal']) {
      vm.runInThisContext(read('assets/js/' + name + '.js'), { filename: name + '.js' });
      assert.deepEqual(asked, [], name + '.js');
    }
  });
  // The check is alive: a text that is translated for the first time is looked up here.
  assert.equal(globalThis.J365.t('Fechar'), dictionary('en').Fechar);
  assert.ok(asked.includes('Fechar'));
});

test('the sign-in screen says why a session ended only in words the portal knows', () => {
  const pt = boot({ scripts: ['core', 'auth', 'landing'], config: PER_TENANT });
  const said = (page, message) => {
    globalThis.J365Landing.render(page.root, message);
    const box = page.root.querySelector('.entry-message');
    return box ? [box.getAttribute('role'), text(box)] : null;
  };
  assert.equal(said(pt, ''), null);
  assert.deepEqual(said(pt, 'left'), ['alert', 'Você saiu do portal em outra aba deste navegador.']);
  assert.deepEqual(said(pt, 'Suas sessões foram revogadas no Entra ID. Entre novamente.'), ['alert', 'Suas sessões foram revogadas no Entra ID. Entre novamente.']);
  const ended = 'O acesso adicional da sua conta a este portal terminou. Peça a um Global Administrator ou Privileged Role Administrator para renová-lo.';
  assert.deepEqual(said(pt, ended), ['alert', ended]);
  assert.deepEqual(said(pt, 'Sua conta foi bloqueada. Ligue para 0800 000 000 ou abra https://outro.example'), ['alert', 'Sua sessão terminou. Entre novamente.']);
  assert.equal(pt.J.notice('   '), '');

  // One title, a way over the menu and the place it leads to.
  assert.equal(pt.root.querySelectorAll('h1').length, 1);
  assert.equal(pt.root.querySelector('a.entry-skip').getAttribute('href'), '#main-public');
  assert.deepEqual([pt.root.querySelector('main').id, pt.root.querySelector('main').getAttribute('tabindex')], ['main-public', '-1']);

  // In another language: what the portal answered in Portuguese, or already translated, is said in that language.
  const en = boot({ lang: 'en', scripts: ['core', 'auth', 'landing'], config: PER_TENANT });
  const dict = dictionary('en');
  const revoked = 'Suas sessões foram revogadas no Entra ID. Entre novamente.';
  assert.deepEqual(said(en, revoked), ['alert', dict[revoked]]);
  assert.deepEqual(said(en, dict[revoked]), ['alert', dict[revoked]]);
  assert.deepEqual(said(en, 'other'), ['alert', dict['Outra conta entrou no portal neste navegador. Entre novamente para continuar.']]);
  assert.deepEqual(said(en, 'Anything else'), ['alert', dict['Sua sessão terminou. Entre novamente.']]);
  for (const text of [dict['Sua sessão terminou. Entre novamente.'], dict['Você saiu do portal em outra aba deste navegador.']]) assert.ok(text && !/sessão|portal em outra/.test(text));
});

test('the title of the tab names the screen, in the language of the page', async () => {
  dom.document.title = 'Portal';
  const { J } = boot({ scripts: ['core'] });
  J.pageTitle('Dispositivos');
  assert.equal(document.title, 'Dispositivos · Jornada 365');
  J.pageTitle('');
  assert.equal(document.title, 'Jornada 365 · Raio-X do seu tenant Microsoft 365');
  // The signed-in portal names the organization too: two tenants open side by side are told apart.
  J.pageTitle('Dispositivos', 'Contoso');
  assert.equal(document.title, 'Dispositivos · Contoso · Jornada 365');
  J.pageTitle('Usuários');
  assert.equal(document.title, 'Usuários · Jornada 365', 'the organization is said again by whoever names the screen');
  J.pageTitle('Dispositivos', 'Contoso');
  J.pageTitle('');
  J.pageTitle();
  assert.equal(document.title, 'Jornada 365 · Raio-X do seu tenant Microsoft 365', 'the home names no organization');

  // The language changes in place (signed-in portal): the title follows.
  const en = dictionary('en');
  J.pageTitle('Dispositivos', 'Contoso');
  globalThis.J365Relang = () => {};
  globalThis.fetch = async () => answer(200, en);
  await J.setLang('en');
  assert.equal(document.title, en.Dispositivos + ' · Contoso · Jornada 365');
  dom.document.title = 'Portal';
});

test('a visitor can clear local account hints, including saved tenant mappings, without contacting the server', () => {
  const { root } = boot({ scripts: ['core', 'auth', 'landing'], config: PER_TENANT });
  localStorage.setItem(MEM, JSON.stringify({ email: 'previous@contoso.example', tenants: { [TENANT]: { clientId: CLIENT } } }));
  globalThis.J365Landing.render(root, '');
  assert.equal(root.querySelector('.si-form input').value, 'previous@contoso.example');
  root.querySelector('.forget-hint').click();
  assert.equal(root.querySelector('.si-form input').value, '');
  assert.equal(root.querySelector('.forget-hint'), null);
  assert.equal(localStorage.getItem(MEM), null);
  localStorage.setItem(MEM, JSON.stringify('malformed'));
  assert.deepEqual(globalThis.J365Auth.memory(), { tenants: {} });
  localStorage.removeItem(MEM);
});

test('typed search respects the configured catalogue and intersects area and phrase filters', () => {
  const { root, Event } = boot({ scripts: ['core', 'auth', 'finder', 'landing'], config: { ...PER_TENANT, modules: [] } });
  globalThis.J365Landing.render(root, '');
  const input = root.querySelector('.catalog-search input');
  const find = q => { input.value = q; input.dispatchEvent(new Event('input')); };
  const visible = () => root.querySelectorAll('.bento .tile').filter(item => !item.hidden).map(item => item.id);
  const buttons = root.querySelectorAll('.catalog-scopes button');
  buttons[1].click();
  find('Agentes AI');
  assert.deepEqual(visible(), ['report-aigov']);
  find('XDR');
  assert.deepEqual(visible(), [], 'the disabled Defender module is never added to the catalog');
  find('intune');
  assert.deepEqual(visible(), []);
  root.querySelector('.catalog-reset').click();
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
  find('intune');
  assert.ok(visible().includes('report-phone_laptop'));
  find('IA');
  assert.deepEqual(visible(), ['report-aigov']);
  buttons[2].click();
  root.querySelector('.entry-topics a').click();
  assert.equal(input.value, '');
  assert.ok(visible().includes('report-aigov'));
  delete globalThis.J365Finder;
});

test('the public home shows the reports this portal has, and its links lead to them', () => {
  const MODULES = ['device_compliance', 'privileged', 'appsec', 'securescore', 'identityscore', 'usage', 'defender', 'services', 'actions'];
  const shown = (modules, lang = 'pt-BR') => {
    const { root } = boot({ lang, scripts: ['core', 'auth', 'landing'], config: { ...PER_TENANT, modules } });
    globalThis.J365Landing.render(root, '');
    const tiles = root.querySelectorAll('.bento .tile');
    const ids = tiles.map((tile) => tile.id);
    const links = root.querySelectorAll('.entry-topics a').map((a) => a.getAttribute('href').slice(1));
    assert.equal(new Set(ids).size, ids.length, 'each report has an address of its own');
    assert.deepEqual(links.filter((id) => !ids.includes(id)), [], 'no link leads nowhere');
    return { titles: tiles.map((tile) => text(tile.querySelector('h3'))), links: links.length };
  };
  const everything = shown(MODULES), base = shown([]);
  assert.deepEqual(everything.titles.filter((title) => !base.titles.includes(title)), [
    'Uso do Copilot', 'Incidentes e alertas', 'Acessos privilegiados', 'Risco', 'Apps & consentimentos', 'Secure Score', 'Identity Score', 'Uso do Microsoft 365', 'Caixas de correio', 'OneDrive & SharePoint',
    'Saúde dos serviços', 'Ações em dispositivos', 'Arquivamento em um clique',
  ]);
  // What the portal always has is on the home, the view of attack and defence among it.
  for (const title of ['Usuários & identidade', 'MFA', 'Segurança de IA', 'Alterações no Entra', 'Ataque e defesa', 'Score dos dispositivos', 'Licenças & custo', 'Excel executivo']) assert.ok(base.titles.includes(title), title);
  assert.deepEqual([everything.links, base.links], [4, 3]);
  assert.ok(shown(['usage']).titles.includes('Caixas de correio') && !shown(['usage']).titles.includes('Risco'));
  // An older server does not say which modules are on.
  assert.deepEqual(shown(undefined).titles, everything.titles);
  const dict = dictionary('en');
  assert.deepEqual(shown(MODULES, 'en').titles, everything.titles.map((title) => dict[title] ?? title));
});

test('the public preview uses only fictional counts, respects enabled modules and never asks for tenant data', () => {
  const calls = [];
  for (const lang of ['pt-BR', 'es', 'en']) for (const usage of [false, true]) {
    const { J, root } = boot({ lang, scripts: ['core', 'auth', 'landing'], config: { ...PER_TENANT, modules: usage ? ['usage'] : [] }, fetch: async url => calls.push(url) });
    globalThis.J365Landing.render(root, '');
    assert.equal(text(root.querySelector('#sample-title')), J.t('Dados fictícios'));
    const buttons = root.querySelectorAll('.sample-filters button');
    assert.deepEqual(buttons.map(text), usage ? ['MFA', 'Copilot', 'Intune'] : ['MFA', 'Intune']);
    for (const button of buttons) {
      button.click();
      assert.deepEqual(buttons.filter(b => b.getAttribute('aria-pressed') === 'true').map(text), [text(button)]);
      const cells = root.querySelectorAll('.sample-breakdown dd').map(cell => +text(cell));
      const expected = { MFA: [456, 500], Copilot: [162, 240], Intune: [416, 500] }[text(button)];
      assert.equal(cells.reduce((a, b) => a + b), expected[1]);
      const pct = new Intl.NumberFormat(J.CFG.intl, { style: 'percent', maximumFractionDigits: 1 });
      assert.equal(root.querySelector('.sample-reading strong').textContent, pct.format(expected[0] / expected[1]));
    }
  }
  assert.deepEqual(calls, []);
});

test('a public report shortcut still works after a search that hid the report', () => {
  const { root, Event } = boot({ scripts: ['core', 'auth', 'landing'], config: PER_TENANT });
  globalThis.J365Landing.render(root, '');
  const filter = root.querySelector('.catalog-search input');
  const search = query => { filter.value = query; filter.dispatchEvent(new Event('input')); };
  const visible = () => root.querySelectorAll('.bento .tile').filter(tile => !tile.hidden);
  const total = visible().length;
  search('IA');
  assert.deepEqual(visible().map(tile => tile.id), ['report-aigov']);
  search('entra alteracoes');
  assert.deepEqual(visible().map(tile => tile.id), ['report-changes']);
  search('nothing-here');
  assert.equal(visible().length, 0);
  assert.match(text(root.querySelector('.catalog-count')), /Nenhum resultado/);
  root.querySelector('.entry-topics a').click();
  assert.equal(filter.value, '');
  assert.equal(visible().length, total);
});

test('a page that sends the person to the sign-in form says for which organization', async () => {
  const opened = async (query) => {
    const { root } = boot({ scripts: ['core', 'auth', 'landing'], config: PER_TENANT });
    location.search = query;
    globalThis.J365Landing.render(root, '');
    await wait(450);
    return root.querySelector('.si-form input').value;
  };
  assert.equal(await opened('?signin=1&t=' + TENANT), TENANT);
  assert.equal(await opened('?signin=1&login_hint=ana%40contoso.example&t=' + TENANT), 'ana@contoso.example');
  assert.equal(await opened('?signin=1&t=not-an-id'), '');
  location.search = '';
});

test('the sign-in form takes what the portal finds an organization by, and remembers nothing before the sign-in succeeds', async () => {
  globalThis.__assigned = '';
  const asked = [];
  const { root } = boot({ scripts: ['core', 'auth', 'landing'], config: PER_TENANT, fetch: async (url, init) => {
    assert.equal(init.mode, 'same-origin');
    assert.equal(init.redirect, 'error');
    assert.equal(init.referrerPolicy, 'same-origin');
    assert.equal(init.referrer, location.origin + '/');
    asked.push([path(url), JSON.parse(init.body)]);
    return path(url) === 'auth/resolve' ? answer(200, { ok: true, connected: true, tenantId: TENANT, clientId: CLIENT, loginHint: '' }) : answer(200, { ok: true, nonce: 'n-1' });
  } });
  globalThis.J365Landing.render(root, '');
  const form = root.querySelector('form'), email = form.querySelector('input'), note = root.querySelector('#entry-feedback');
  email.validity = { valid: false }; // what a browser says of a text that is not an e-mail address
  const submit = (typed) => { email.value = typed; form.dispatchEvent(new Evt('submit', { bubbles: true })); };
  submit('não é um endereço');
  assert.equal(text(note), 'Informe um e-mail corporativo válido.');
  assert.equal(email.getAttribute('aria-invalid'), 'true');
  assert.deepEqual(asked, []);
  submit('contoso.example');
  await until(() => globalThis.__assigned, 'the way to Microsoft');
  assert.deepEqual(asked[0], ['auth/resolve', { q: 'contoso.example' }]);
  assert.equal(localStorage.getItem(MEM), null);
});

/* ------------------------------------------------------------ dialogs and the keyboard */

test('a dialog takes the keyboard, keeps it while it is open and gives it back', async (t) => {
  const { J, root } = boot({ scripts: ['core'] });
  t.after(() => J.closeDialogs());
  const { h } = J;
  const opener = h('button', { type: 'button' }, 'Abrir');
  const aside = h('aside', { inert: true }, 'já estava fora de alcance');
  root.append(opener);
  document.body.append(aside);
  const notices = document.querySelector('.toasts');
  assert.deepEqual([notices.getAttribute('role'), notices.getAttribute('aria-live'), notices.childNodes.length], ['status', 'polite', 0], 'the place of the notices is on the page before the first of them');

  opener.focus();
  const field = h('input', { type: 'text' });
  const go = h('button', { type: 'button', 'data-autofocus': true }, 'Confirmar');
  const first = J.dialog({ title: 'Confirmar a ação', body: h('div', null, h('details', null, h('summary', null, 'Detalhes')), field, go) });
  await wait(5);
  assert.equal(document.activeElement, go, 'the element its author marked');
  assert.deepEqual([first.el.getAttribute('role'), first.el.getAttribute('aria-modal')], ['dialog', 'true']);
  assert.equal(text(document.getElementById(first.el.getAttribute('aria-labelledby'))), 'Confirmar a ação');
  // Nothing else on the page can be reached; the notices are still heard.
  assert.deepEqual([root.inert, notices.inert, first.el.parentNode.inert], [true, false, false]);

  // Tab turns around at both ends, and comes back when the focus was left on the page.
  const stops = [...first.el.querySelectorAll('button, input, summary')];
  assert.deepEqual(stops.map((el) => el.localName), ['button', 'summary', 'input', 'button']);
  assert.equal(tab(go).defaultPrevented, true);
  assert.equal(document.activeElement, stops[0], 'after the last one comes the first');
  tab(stops[0], true);
  assert.equal(document.activeElement, go, 'and before the first one, the last');
  assert.equal(tab(field).defaultPrevented, false, 'in the middle the browser moves the focus');
  first.el.focus();
  tab(first.el, true);
  assert.equal(document.activeElement, go, 'from the dialog itself, backwards');
  go.remove(); // a step of an assistant took away the button that had the focus
  assert.equal(document.activeElement, document.body);
  assert.equal(key(document.body, 'Tab').defaultPrevented, true);
  assert.equal(document.activeElement, stops[0]);

  // A dialog over another: only the one on top answers, and the keyboard goes back down with it.
  field.focus();
  const second = J.dialog({ title: 'Outra', body: h('p', null, 'Texto') });
  await wait(5);
  assert.equal(document.activeElement, second.el, 'nothing marked: the dialog itself, which is read by its title');
  assert.equal(second.el.getAttribute('tabindex'), '-1');
  assert.equal(first.el.parentNode.inert, true);
  key(second.el, 'Escape');
  assert.ok(second.el.parentNode.classList.contains('out') && second.el.parentNode.inert, 'the one on top is leaving');
  assert.ok(!first.el.parentNode.classList.contains('out') && !first.el.parentNode.inert, 'the one under it is back');
  assert.equal(document.activeElement, field);
  assert.equal(root.inert, true);

  // What opened a dialog may be gone when it closes: the keyboard goes to the dialog under it.
  const inside = h('button', { type: 'button' }, 'Mais');
  first.el.append(inside);
  inside.focus();
  const more = h('summary', null, 'Mais detalhes');
  const third = J.dialog({ title: 'Terceira', body: h('details', null, more) });
  await wait(5);
  assert.equal(tab(more).defaultPrevented, true, 'what opens a detail is a stop like the others');
  assert.equal(document.activeElement, third.el.querySelector('button'));
  inside.remove();
  third.close();
  assert.equal(document.activeElement, first.el);

  first.close();
  assert.deepEqual([root.inert, aside.inert], [false, true], 'the page is given back as it was');
  assert.equal(document.activeElement, opener);
  J.closeDialogs();
});

test('options drawn with buttons answer the arrow keys as radios do', () => {
  const { J, root } = boot({ scripts: ['core'] });
  const { h } = J;
  let chosen = 'a';
  const group = h('div', { role: 'radiogroup', 'aria-label': 'Ação' });
  // The group draws itself again at each choice, as the one of the device actions does.
  const draw = () => group.replaceChildren(...['a', 'b', 'c', 'd'].map((id) => h('button', {
    type: 'button', role: 'radio', 'data-id': id, 'aria-checked': String(id === chosen), disabled: id === 'c', onclick: () => { chosen = id; draw(); },
  }, id.toUpperCase())));
  draw();
  root.append(group);
  const arrow = (name, more) => {
    const from = group.querySelector('[aria-checked="true"]');
    from.focus();
    return key(from, name, more);
  };
  const focused = () => document.activeElement.getAttribute('data-id');
  assert.equal(arrow('ArrowRight').defaultPrevented, true);
  assert.deepEqual([chosen, focused()], ['b', 'b']);
  arrow('ArrowDown');
  assert.deepEqual([chosen, focused()], ['d', 'd'], 'an option that cannot be chosen is passed over');
  arrow('ArrowRight');
  assert.deepEqual([chosen, focused()], ['a', 'a'], 'after the last one comes the first');
  arrow('ArrowUp');
  assert.deepEqual([chosen, focused()], ['d', 'd']);
  arrow('ArrowLeft');
  assert.deepEqual([chosen, focused()], ['b', 'b']);

  // Shortcuts of the browser, other keys and a group that answers the keys itself are left alone.
  assert.equal(arrow('ArrowRight', { ctrlKey: true }).defaultPrevented, false);
  assert.equal(arrow('Home').defaultPrevented, false);
  const own = (e) => e.preventDefault();
  group.addEventListener('keydown', own);
  arrow('ArrowRight');
  group.removeEventListener('keydown', own);
  assert.equal(chosen, 'b');
  // Radios of the browser already answer the arrows.
  const native = h('div', { role: 'radiogroup' }, h('input', { type: 'radio', name: 'x' }), h('input', { type: 'radio', name: 'x' }));
  root.append(native);
  native.firstChild.focus();
  assert.equal(key(native.firstChild, 'ArrowRight').defaultPrevented, false);
});

test('the copy button says whether the browser copied, and gets its icon and label back', async (t) => {
  const { J } = boot({ scripts: ['core'] });
  const { h } = J;
  const icon = h('span', { class: 'svgw' });
  const button = h('button', { type: 'button' }, icon, 'Copiar link');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(await J.copyText('https://portal.example/?connect=1', button), true);
  assert.equal(globalThis.__clip, 'https://portal.example/?connect=1');
  assert.equal(text(button), 'Copiado ✓');
  assert.ok(button.classList.contains('copied'));
  await J.copyText('once more', button); // a second click while the button still says it
  t.mock.timers.tick(1800);
  assert.equal(text(button), 'Copiar link');
  assert.equal(button.firstChild, icon);
  assert.ok(!button.classList.contains('copied'));

  // The browser refused: the button does not say that it copied.
  navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  document.execCommand = () => false;
  try {
    assert.equal(await J.copyText('x', button), false);
    assert.equal(text(button), 'Não foi possível copiar');
    assert.ok(!button.classList.contains('copied'));
    t.mock.timers.tick(3200);
    assert.equal(text(button), 'Copiar link');
    assert.equal(button.firstChild, icon);
  } finally {
    delete document.execCommand;
  }
});

/* ------------------------------------------------------------ the assistant that connects a tenant */

/**
 * The public home with the answers the assistant will get; a list of answers is given one at a time.
 * An open assistant goes on asking the portal: it is closed when the test ends, also when the test stops halfway.
 */
function connecting(t, replies) {
  globalThis.__assigned = '';
  const asked = [];
  const page = boot({ scripts: ['core', 'auth', 'landing'], config: PER_TENANT, fetch: async (url) => {
    const name = path(url);
    asked.push(name);
    const reply = Array.isArray(replies[name]) ? (replies[name].length > 1 ? replies[name].shift() : replies[name][0]) : replies[name];
    if (!reply) throw new TypeError('Failed to fetch');
    return reply;
  } });
  t.after(() => page.J.closeDialogs());
  const opener = page.J.h('button', { type: 'button' }, 'Conectar como administrador');
  page.root.append(opener);
  opener.focus();
  globalThis.J365Landing.openConnect({});
  return { asked, opener, ...page };
}

test('the assistant that connects a tenant moves the keyboard with each step and says what happens', async (t) => {
  const replies = {
    'onboard/start': answer(200, { ok: true, userCode: 'ABCD1234', verificationUri: 'https://microsoft.com/devicelogin', expiresIn: 900, interval: 0.01 }),
    'onboard/poll': answer(200, { ok: true, status: 'authorized', upn: 'admin@contoso.example', tenant: 'contoso.example', next: 0, steps: [{ label: 'Criar o aplicativo' }, { label: 'Conceder as permissões' }] }),
    'onboard/step': [
      answer(200, { ok: true, step: 'app', index: 0, total: 2, advanced: true, retryAfter: 0, detail: 'Aplicativo criado.', warning: '', done: false }),
      answer(502, { ok: false, message: 'Não foi possível concluir este passo. Tente novamente.', step: 'consent', index: 1, retryable: true }),
      answer(200, { ok: true, step: 'consent', index: 1, total: 2, advanced: true, retryAfter: 0, detail: '', warning: '', done: true, tenantId: TENANT, clientId: CLIENT, loginHint: 'admin@contoso.example' }),
    ],
  };
  const { asked, opener, J } = connecting(t, replies);
  await wait(5);
  const box = document.querySelector('.dlg');
  const step = box.querySelector('.setup');
  const status = box.querySelector('[role="status"]');
  assert.equal(document.activeElement, box, 'a first step with much to read starts at the dialog, read by its title');
  assert.ok(status.classList.contains('sr'));

  press(box, 'Conectar com o código da Microsoft');
  assert.equal(text(status), 'Gerando o código de entrada…');
  assert.equal(document.activeElement, step, 'the button that was pressed is gone: the keyboard is on the new step');
  await until(() => text(status) === 'Aguardando você entrar na Microsoft…', 'the code');
  assert.equal(text(document.activeElement), 'Abrir a página da Microsoft', 'what the person does next');

  // Each step is drawn and also said in words; the bar tells how far the connection went.
  await until(() => box.querySelector('.prov li.err'), 'the step that fails');
  const [created, consent] = box.querySelectorAll('.prov li');
  assert.deepEqual([created.className, text(created.querySelector('.sr')), text(created.querySelector('small'))], ['done', 'Concluído', 'Aplicativo criado.']);
  assert.deepEqual([consent.className, text(consent.querySelector('.sr'))], ['err', 'Falhou']);
  const bar = box.querySelector('.prov-bar');
  assert.deepEqual(['role', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-labelledby'].map((a) => bar.getAttribute(a)), ['progressbar', '0', '2', '1', box.getAttribute('aria-labelledby')]);
  assert.equal(text(status), 'Conceder as permissões: Falhou. Não foi possível concluir este passo. Tente novamente.');
  assert.equal(document.activeElement, step);

  press(box, 'Tentar este passo novamente');
  assert.equal(document.activeElement, step);
  await until(() => text(status) === 'Tenant conectado!', 'the end of the connection');
  assert.equal(text(document.activeElement), 'Entrar agora');
  assert.equal(bar.getAttribute('aria-valuenow'), '2');

  // The way to Microsoft fails: the button says it, and tries again.
  const enter = press(box, 'Entrar agora');
  const problem = box.querySelector('.setup-done [role="alert"]');
  await until(() => text(problem), 'the failure');
  assert.equal(text(problem), 'Não foi possível falar com o portal. Tente novamente.');
  replies['auth/begin'] = answer(200, { ok: true, nonce: 'n-2' });
  enter.click();
  const to = new URL(await until(() => globalThis.__assigned, 'the way to Microsoft'));
  assert.deepEqual([to.searchParams.get('client_id'), to.searchParams.get('login_hint')], [CLIENT, 'admin@contoso.example']);
  assert.equal(text(problem), '');
  assert.deepEqual(asked, ['onboard/start', 'onboard/poll', 'onboard/step', 'onboard/step', 'onboard/step', 'auth/begin', 'auth/begin']);

  J.closeDialogs();
  assert.equal(document.activeElement, opener);
  assert.ok(!asked.includes('onboard/cancel'), 'a connection that finished has nothing to cancel');
});

test('the assistant that registers the application of the portal follows the same rules', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] }); // the countdowns, a second at a time
  const asked = [];
  const replies = {
    'bootstrap/start': answer(200, { ok: true, method: 'device', userCode: 'WXYZ9876', verificationUri: 'https://microsoft.com/devicelogin', expiresIn: 900, interval: 0.01 }),
    'bootstrap/poll': answer(200, { ok: true, status: 'authorized', upn: 'admin@jornada.example', tenant: 'jornada.example', next: 0, steps: [{ id: 'app', label: 'Criar o aplicativo' }, { id: 'verify', label: 'Validar a conexão' }] }),
    'bootstrap/step': [
      answer(502, { ok: false, message: 'Falha ao criar o aplicativo', step: 'app', index: 0, retryable: true }),
      answer(200, { ok: true, step: 'app', index: 0, total: 2, advanced: true, retryAfter: 0, detail: 'Aplicativo criado', warning: 'O logo não pôde ser enviado.', done: false, loginUrl: '' }),
      answer(200, { ok: true, step: 'verify', index: 1, total: 2, advanced: true, retryAfter: 0, detail: 'Conexão validada', warning: '', done: true, loginUrl: 'https://portal.example/j365/auth/login/' }),
    ],
  };
  const { J, root } = boot({ scripts: ['core', 'auth', 'landing'], config: { setup: { can: true, nonce: 'wp-1' } }, fetch: async (url, init) => {
    const name = path(url);
    asked.push([name, init.headers['X-WP-Nonce']]);
    if (name === 'bootstrap/start') await wait(15); // as on a network: the dialog is on the screen before the answer
    return replies[name].length > 1 ? replies[name].shift() : (replies[name][0] || replies[name]);
  } });
  t.after(() => J.closeDialogs());
  const opener = J.h('button', { type: 'button' }, 'Registrar');
  root.append(opener);
  opener.focus();
  globalThis.J365Landing.openSetup();
  const box = document.querySelector('.dlg');
  const step = box.querySelector('.setup');
  const status = box.querySelector('[role="status"]');
  assert.equal(text(status), 'Gerando o código de entrada…');
  await wait(5);
  assert.equal(document.activeElement, box, 'nothing to do yet: the dialog, read by its title');
  await until(() => text(status) === 'Aguardando você entrar na Microsoft…', 'the code');
  assert.equal(text(document.activeElement), 'Abrir a página da Microsoft', 'the code arrived: what the person does next');
  assert.deepEqual(asked[0], ['bootstrap/start', 'wp-1']);

  await until(() => box.querySelector('.prov li.err'), 'the step that fails');
  assert.equal(document.activeElement, step);
  assert.equal(text(status), 'Criar o aplicativo: Falhou. Falha ao criar o aplicativo');
  press(box, 'Tentar este passo novamente');
  assert.equal(document.activeElement, step);
  // A step that ended with a warning says so in words, not only by its colour.
  const created = await until(() => box.querySelector('.prov li.warn'), 'the step that ends with a warning');
  assert.deepEqual([text(created.querySelector('.sr')), text(created.querySelector('small'))], ['Concluído com aviso', 'O logo não pôde ser enviado.']);
  assert.equal(text(status), 'Criar o aplicativo: Concluído com aviso. O logo não pôde ser enviado.');
  assert.equal(box.querySelector('.prov-bar').getAttribute('aria-valuenow'), '1');
  await until(() => text(status) === 'Tudo pronto!', 'the end of the registration');
  const enter = document.activeElement;
  assert.deepEqual([text(enter), enter.getAttribute('href')], ['Entrar agora', 'https://portal.example/j365/auth/login/']);

  // The countdown takes the person to the sign-in, unless the dialog was closed meanwhile.
  const seconds = box.querySelector('.setup-done .muted b');
  t.mock.timers.tick(2000);
  assert.equal(text(seconds), '3');
  J.closeDialogs();
  assert.equal(document.activeElement, opener);
  t.mock.timers.tick(10000);
  assert.deepEqual([text(seconds), location.href], ['3', 'https://portal.test/raio-x/']);
});

test('what was wrong with an address or with an ID is said beside its field', async (t) => {
  const { asked, J } = connecting(t, {
    'onboard/start': answer(200, { ok: true, authorizeUrl: 'https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?client_id=x' }),
    'onboard/code': [
      answer(400, { ok: false, message: 'O endereço colado não veio da Microsoft.' }),
      answer(409, { ok: false, code: 'none', message: 'Muitas tentativas sem sucesso. Comece a conexão novamente.' }),
    ],
    'onboard/cancel': answer(200, { ok: true }),
  });
  await wait(5);
  const box = document.querySelector('.dlg');
  press(box, 'Entrar pelo navegador');
  const field = await until(() => box.querySelector('input[type="url"]'), 'the field for the address');
  assert.equal(text(document.activeElement), 'Abrir a Microsoft em uma nova aba');
  const problem = box.querySelector('#j365-paste-problem');
  assert.deepEqual([problem.getAttribute('role'), field.getAttribute('aria-describedby')], ['alert', 'j365-paste-problem']);
  field.value = 'http://localhost/?code=outro';
  const go = press(box, 'Continuar');
  await until(() => text(problem), 'the problem');
  assert.equal(text(problem), 'O endereço colado não veio da Microsoft.');
  assert.equal(field.getAttribute('aria-invalid'), 'true');
  assert.equal(document.activeElement, field);
  assert.equal(go.disabled, false);
  assert.equal(document.querySelector('.toasts').childNodes.length, 0, 'not in a notice that goes away');

  // The portal gave up on this attempt: the assistant offers to start it again.
  press(box, 'Continuar');
  await until(() => box.querySelector('.note.danger'), 'the end of the attempt');
  assert.equal(text(box.querySelector('.note.danger')), 'Muitas tentativas sem sucesso. Comece a conexão novamente.');
  assert.equal(text(document.activeElement), 'Tentar novamente');

  // By hand: the ID of the application.
  press(box, 'Outras formas de conectar');
  press(box, 'Prefiro criar o aplicativo manualmente no Entra ID');
  const [tenant, client] = box.querySelectorAll('.paste-row input');
  assert.equal(document.activeElement, tenant, 'the first thing to fill in');
  const wrong = box.querySelector('#j365-manual-problem');
  press(box, 'Entrar e aprovar');
  assert.match(text(wrong), /^Cole o ID do aplicativo \(cliente\)/);
  assert.deepEqual([wrong.getAttribute('role'), client.getAttribute('aria-invalid'), client.getAttribute('aria-describedby')], ['alert', 'true', 'j365-manual-problem']);
  assert.equal(document.activeElement, client);
  tenant.value = 'contoso.example';
  client.value = CLIENT;
  press(box, 'Entrar e aprovar');
  await until(() => /falar com o portal/.test(text(wrong)), 'the failure');
  assert.equal(client.getAttribute('aria-invalid'), null);
  assert.equal(text(document.activeElement), 'Entrar e aprovar');
  assert.equal(localStorage.getItem(MEM), null);

  J.closeDialogs();
  assert.equal(asked[asked.length - 1], 'onboard/cancel', 'closing an unfinished connection cancels it at the portal');
});

/* ------------------------------------------------------------ the pages the server writes */

test('a page written by the server says whether its copy button copied', async (t) => {
  const [pt, en] = php('echo J365TP\\Router::message_html( "Aviso", "Texto" ), "\\n<!-- next -->\\n"; J365TP\\I18n::set( "en" ); echo J365TP\\Router::message_html( "Aviso", "Texto" );').split('<!-- next -->');
  const script = (page) => /<script nonce="[^"]*">([\s\S]*?)<\/script>/.exec(page)[1];
  const failure = (page) => JSON.parse(/var F=("(?:[^"\\]|\\.)*");/.exec(script(page))[1]);
  const refused = dictionary('en')['Não foi possível copiar'];
  assert.deepEqual([failure(pt), failure(en)], ['Não foi possível copiar', refused]);

  const { J } = boot({ lang: 'en', scripts: ['core'] });
  const icon = J.h('span', { class: 'svgw' });
  const field = J.h('input', { id: 'j365-share', type: 'text', readonly: true });
  field.value = 'https://portal.example/?connect=1';
  const button = J.h('button', { type: 'button', 'data-copy': 'j365-share', 'data-done': 'Copied ✓' }, icon, J.raw('Copy link'));
  document.body.append(field, button);
  assert.deepEqual(listeningUntilTheEnd(t, () => vm.runInThisContext(script(en), { filename: 'server-page.js' })), ['click']);

  const settled = () => new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  button.click();
  await settled();
  assert.equal(globalThis.__clip, 'https://portal.example/?connect=1');
  assert.equal(text(button), 'Copied ✓');
  button.click(); // a second click while the button still says it
  await settled();
  t.mock.timers.tick(1800);
  assert.equal(text(button), 'Copy link');
  assert.equal(button.firstChild, icon);

  // The browser refused: the button does not say that it copied.
  navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  document.execCommand = () => false;
  try {
    button.click();
    await settled();
    assert.equal(text(button), refused);
    t.mock.timers.tick(1800);
    assert.equal(text(button), refused, 'long enough to be read');
    t.mock.timers.tick(1400);
    assert.equal(text(button), 'Copy link');
    assert.equal(button.firstChild, icon);
  } finally {
    delete document.execCommand;
  }
});
