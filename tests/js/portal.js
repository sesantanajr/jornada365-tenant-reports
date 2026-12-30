/** Loads the real scripts of the plugin (the ones a browser gets) over dom.js. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dom = require('./dom.js');

const PLUGIN = process.env.J365TP_TEST_PLUGIN || path.join(__dirname, '../../wordpress/jornada365-tenant-portal');
const read = (file) => fs.readFileSync(path.join(PLUGIN, file), 'utf8');
const dictionary = (lang) => (lang === 'pt-BR' ? {} : JSON.parse(read('languages/' + lang + '.json')));
const INTL = { 'pt-BR': 'pt-BR', es: 'es', en: 'en-US' };
const REPORTS = ['overview', 'identity', 'mfa', 'guests', 'privileged', 'risk', 'devices', 'devicescore', 'apps', 'managed_apps', 'intune_assignments', 'ca', 'authpolicies', 'appsec', 'securescore', 'identityscore', 'licensing', 'usage', 'mailboxes', 'storage', 'act_sync', 'groups', 'domains', 'posture', 'defender', 'health'];
/** Internal functions of portal.js that the tests call. */
const INSIDE = ['DataTable', 'views', 'App', 'Actions', 'buildWorkbook', 'followJob', 'followReadJob', 'runReport', 'fetchReport', 'readIssue', 'reportNotice', 'renderShell', 'renderLanding', 'kpis', 'modal', 'kv', 'list', 'NAV', 'AUDIT_EVENTS', 'AUDIT_DETAILS'];

const account = () => ({
  tenant: { id: '11111111-1111-4111-8111-111111111111', name: 'Contoso', domain: 'contoso.example' },
  user: { upn: 'admin@contoso.example', name: 'Admin', can: {}, roles: [] },
  reports: [...REPORTS], defaults: { inactive_days: 90, stale_device_days: 90 }, permissions: {}, actions: {}, privacy: {},
  session: { expiresAt: new Date(Date.now() + 36e5).toISOString() },
});

/** @param {{lang?: string, fetch?: Function, config?: object, scripts?: string[]}} options */
function boot({ lang = 'pt-BR', fetch, config = {}, scripts = ['core', 'xlsx', 'security', 'portal'] } = {}) {
  dom.install(globalThis);
  dom.document.body.replaceChildren();
  const root = dom.document.createElement('div');
  root.id = 'j365tp-app';
  // hasOwnProperty() is how core.js looks a text up in the dictionary.
  let watcher = () => {};
  const i18n = new Proxy(dictionary(lang), { getOwnPropertyDescriptor(target, key) { watcher(String(key)); return Reflect.getOwnPropertyDescriptor(target, key); } });
  dom.document.body.append(root);
  globalThis.fetch = fetch || (async () => { throw new TypeError('Failed to fetch'); });
  globalThis.J365TP = {
    lang, intl: INTL[lang], i18n, restUrl: 'https://portal.example/wp-json/j365tp/v1/', langBase: 'https://portal.example/languages/',
    authenticated: false, version: 'test', assetVersion: 'test', appName: 'Tenant Jornada365', brand: 'Jornada 365', tenancy: 'multi',
    logoutUrl: 'https://portal.example/auth/logout', loginUrl: 'https://portal.example/auth/login', creator: { name: 'X', url: 'https://example.com' },
    privacy: { auditDays: 30, jobTtlMinutes: 15 }, setup: { can: false }, permissions: [], engineUrl: 'https://portal.example/assets/wasm/j365-engine.wasm?ver=test',
    langs: [{ code: 'pt-BR', short: 'PT', label: 'Português' }, { code: 'es', short: 'ES', label: 'Español' }, { code: 'en', short: 'EN', label: 'English' }],
    ...config,
  };
  for (const name of ['J365', 'J365Landing', 'J365Auth', 'J365Xlsx', 'J365Relang', 'J365Packs', '__inside']) delete globalThis[name];
  for (const name of scripts) {
    let code = read('assets/js/' + name + '.js');
    if (name === 'portal') {
      if (!globalThis.J365Landing) globalThis.J365Landing = { render(...args) { globalThis.landing = args; }, openConnect() {}, openSetup() {} };
      const mark = '  /* ------------------------------------------------------------- boot */';
      if (!code.includes(mark)) throw new Error('portal.js has no boot mark');
      code = code.replace(mark, () => '  window.__inside = { ' + INSIDE.join(', ') + ' };\n' + mark);
    }
    vm.runInThisContext(code, { filename: name + '.js' });
  }
  const inside = globalThis.__inside || {};
  if (inside.App && !config.authenticated) inside.App.me = account(); // a signed-in boot reads /me
  globalThis.J365TP.authenticated = true;
  return { ...inside, J: globalThis.J365, root, document: dom.document, Event: dom.Evt, watch(fn) { watcher = fn; } };
}

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
/** What the browser gets from the REST API. */
const answer = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k] ?? null }, json: async () => body });

module.exports = { boot, account, wait, text, answer, read, dictionary, dom, PLUGIN };
