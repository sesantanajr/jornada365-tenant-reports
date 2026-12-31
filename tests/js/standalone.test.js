/** Standalone access is an explicit link, never a navigation or token exchange. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, text, account } = require('./portal.js');

const tenantId = account().tenant.id;
const origin = 'https://reports-a.example';
const selector = '.side-foot .side-standalone';
function workspace(lang = 'pt-BR', standalone = null) {
  const requests = [];
  const portal = boot({ lang, config: { standalone }, fetch: async url => { requests.push(String(url)); throw new Error('offline'); } });
  portal.views.overview = () => portal.J.h('div');
  return { portal, requests };
}
for (const [lang, label] of [['pt-BR', 'Edição independente'], ['en', 'Standalone edition'], ['es', 'Edición independiente']]) {
  test('a direct standalone link names the destination in ' + lang, async () => {
    const { portal, requests } = workspace(lang, { tenantId, origin });
    await portal.renderShell(true);
    const link = portal.root.querySelector(selector);
    assert.equal(text(link.querySelector('strong')), label);
    assert.equal(text(link.querySelector('small')), 'reports-a.example');
    assert.ok(link.getAttribute('aria-label').includes('reports-a.example'));
    assert.equal(link.getAttribute('href'), origin);
    assert.equal(link.getAttribute('target'), '_blank');
    assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(link.getAttribute('referrerpolicy'), 'no-referrer');
    assert.ok(!requests.some(url => url.startsWith(origin)));
    portal.App.me.tenant.id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    await portal.renderShell(true);
    assert.equal(portal.root.querySelector(selector), null);
    assert.ok(!text(portal.root).includes('reports-a.example'));
  });
}

test('empty, unauthenticated and non-canonical destinations never create a shortcut', async () => {
  const { portal } = workspace();
  await portal.renderShell(true);
  assert.equal(portal.root.querySelector(selector), null);
  for (const value of ['http://example.com', origin + ':443', origin + ':8443', origin + '/path',
    origin + '?anything', origin + '#fragment', 'https://name@example.com', 'https://localhost', 'https://127.0.0.1']) {
    portal.CFG.standalone = { tenantId, origin: value };
    await portal.renderShell(true);
    assert.equal(portal.root.querySelector(selector), null, value);
  }
  portal.CFG.standalone = { tenantId, origin };
  portal.CFG.authenticated = false;
  await portal.renderShell(true);
  assert.equal(portal.root.querySelector(selector), null);
});
