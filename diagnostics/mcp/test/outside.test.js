import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookFromOutside, older } from '../src/outside.js';
import { ability, site } from './site.js';

const asset = (version) => `<link href="/wp-content/plugins/jornada365-tenant-portal/assets/portal.css?ver=${version}">`;
const headers = { 'strict-transport-security': 'max-age=1', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" };
const look = async (t, routes) => {
  const web = await site(routes);
  t.after(web.close);
  const checks = await lookFromOutside(web.url);
  assert.ok(web.requests.every((r) => ['GET', 'HEAD'].includes(r.method) && !r.authorization), 'only reads, without credentials');
  return Object.fromEntries(checks.map((c) => [c.id, c]));
};

test('a site in order has nothing to fix', async (t) => {
  const found = await look(t, {
    '/': [200, asset('2.1.0'), headers], '/j365/auth/spa/': [200, '<p>Entrando</p>'], '/xmlrpc.php': [403, ''],
    [ability('status')]: [401, { code: 'j365td_no_credentials' }], '/wp-json/wp/v2/users': [401, { code: 'rest_user_cannot_view' }],
    '/?author=1': [404, ''],
  });
  assert.deepEqual(Object.values(found).filter((c) => c.status !== 'good'), []);
  assert.equal(found.collector.value, 'instalado e protegido');
});

test('open doors, an old portal and a cached sign-in page are found', async (t) => {
  const found = await look(t, {
    '/': [200, asset('2.0.0')], '/j365/auth/spa/': [200, '<p>Entrando</p>', { 'x-litespeed-cache': 'hit' }], '/xmlrpc.php': [405, ''],
    '/wp-json/wp/v2/users': [200, [{ id: 1 }]], '/?author=1': [301, '', { location: '/author/ana/' }], '/wp-content/debug.log': [200, '', { 'content-type': 'text/plain' }],
  });
  assert.deepEqual(Object.fromEntries(Object.entries(found).map(([id, c]) => [id, c.status])), {
    page: 'good', portal_version: 'critical', security_headers: 'warning', return_page: 'critical', collector: 'info', users: 'warning', author: 'warning', xmlrpc: 'warning', debug_log: 'critical',
  });
  assert.match(found.return_page.value, /x-litespeed-cache: hit/);
  assert.ok(Object.values(found).filter((c) => c.status !== 'good').every((c) => c.advice), 'each problem says what to do');
  assert.doesNotMatch(JSON.stringify(found), /ana/, 'the login found is not repeated');
});

test('a Cloudflare challenge is not taken for a broken site', async (t) => {
  const challenge = () => [403, 'Just a moment...', { 'cf-mitigated': 'challenge' }];
  const found = await look(t, Object.fromEntries(['/', '/j365/auth/spa/', '/xmlrpc.php', '/wp-json/wp/v2/users', ability('status'), '/?author=1', '/wp-content/debug.log'].map((p) => [p, challenge])));
  assert.deepEqual([found.page.status, found.xmlrpc.status, found.collector.status], ['info', 'info', 'warning']);
});

test('a 404 answered by the portal itself is the single-app model, and one of WordPress is missing routes', async (t) => {
  // The page the portal writes for an address it does not serve: its own shell, with its own style sheet.
  const ours = `<!doctype html><html><head>${asset('3.0.0')}</head><body class="j365-body"><h1>Rota inexistente</h1></body></html>`;
  const single = await look(t, { '/': [200, asset('3.0.0'), headers], '/j365/auth/spa/': [404, ours] });
  assert.deepEqual([single.return_page.status, single.return_page.value], ['info', 'HTTP 404, respondido pelo portal']);
  assert.match(single.return_page.advice, /aplicativo único/);
  const missing = await look(t, { '/': [200, asset('3.0.0'), headers] });
  assert.equal(missing.return_page.status, 'critical');
  assert.match(missing.return_page.advice, /Links permanentes/);
});

test('an address that only redirects to another site has no door called closed', async (t) => {
  const other = await site({});
  const away = (req) => [301, '', { location: `${other.url}${req.url}` }];
  const web = await site(Object.fromEntries(['/', '/j365/auth/spa/', '/xmlrpc.php', '/wp-json/wp/v2/users', ability('status'), '/?author=1', '/wp-content/debug.log'].map((p) => [p, away])));
  t.after(() => Promise.all([web.close(), other.close()]));
  const checks = await lookFromOutside(web.url);
  const to = new URL(other.url).origin;
  assert.deepEqual(checks.map((c) => [c.id, c.status, c.value]), [
    ['page', 'critical', `HTTP 301 para ${to}`],
    ...['return_page', 'collector', 'users', 'author', 'xmlrpc', 'debug_log'].map((id) => [id, 'info', `redireciona para ${to}`]),
  ]);
  assert.ok(checks.every((c) => /J365_SITE_URL/.test(c.advice)), 'each line says what to correct');
  assert.equal(other.requests.length, 0, 'nothing is asked of the other address');
});

test('a redirect inside the site is still read as an answer of the site', async (t) => {
  const found = await look(t, { '/': [200, asset('3.0.0'), headers], '/j365/auth/spa/': [200, '<p>Entrando</p>'], '/xmlrpc.php': [403, ''], '/?author=1': (req) => [301, '', { location: `http://${req.headers.host}/author/ana/` }] });
  assert.deepEqual([found.author.status, found.xmlrpc.status, found.users.status], ['warning', 'good', 'good']);
});

test('an unreachable site gives one answer, not nine', async () => {
  const checks = await lookFromOutside('http://127.0.0.1:9');
  assert.deepEqual(checks.map((c) => [c.id, c.status]), [['page', 'critical']]);
});

test('versions are compared as numbers', () => {
  assert.deepEqual([older('2.0.9', '2.1.0'), older('2.10.0', '2.9.0'), older('2.1.0', '2.1.0')], [true, false, false]);
});
