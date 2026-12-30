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

test('an unreachable site gives one answer, not nine', async () => {
  const checks = await lookFromOutside('http://127.0.0.1:9');
  assert.deepEqual(checks.map((c) => [c.id, c.status]), [['page', 'critical']]);
});

test('versions are compared as numbers', () => {
  assert.deepEqual([older('2.0.9', '2.1.0'), older('2.10.0', '2.9.0'), older('2.1.0', '2.1.0')], [true, false, false]);
});
