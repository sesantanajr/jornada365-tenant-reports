/** Loads the real scripts of the plugin (the ones a browser gets) over dom.js. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const dom = require('./dom.js');

const PLUGIN = process.env.J365TP_TEST_PLUGIN || path.join(__dirname, '../../wordpress/jornada365-tenant-portal');
const read = (file) => fs.readFileSync(path.join(PLUGIN, file), 'utf8');
const dictionary = (lang) => (lang === 'pt-BR' ? {} : JSON.parse(read('languages/' + lang + '.json')));
const INTL = { 'pt-BR': 'pt-BR', es: 'es', en: 'en-US' };
const REPORTS = ['overview', 'identity', 'mfa', 'guests', 'privileged', 'risk', 'devices', 'devicescore', 'apps', 'managed_apps', 'intune_assignments', 'ca', 'authpolicies', 'appsec', 'securescore', 'identityscore', 'licensing', 'usage', 'mailboxes', 'storage', 'act_sync', 'groups', 'domains', 'posture', 'defender', 'aigov', 'copilot', 'changes', 'health'];
/** Internal functions of portal.js that the tests call. What the screens hand to each other (PACK) comes along. */
const INSIDE = ['DataTable', 'views', 'App', 'Actions', 'buildWorkbook', 'followJob', 'followReadJob', 'runReport', 'fetchReport', 'readIssue', 'reportNotice', 'renderShell', 'renderLanding', 'kpis', 'modal', 'kv', 'list', 'NAV', 'exportCsv'];
/** The screens, in the order the page runs them (Shortcode::VIEWS). */
const VIEWS = read('includes/class-shortcode.php').match(/const VIEWS = \[([^\]]+)\]/)[1].split(',').map((s) => 'views/' + s.trim().replace(/'/g, ''));
/** A signed-in page: the Excel engine comes on demand, the tests bring it at once. */
const PAGE = ['core', 'xlsx', 'charts', 'tables', ...VIEWS, 'portal'];

const account = () => ({
  tenant: { id: '11111111-1111-4111-8111-111111111111', name: 'Contoso', domain: 'contoso.example', settings: { extra_users_count: 3, actions_scope: 'roles', extra_users: [
    { id: 'aaaaaaaaaaaaaaa1', hint: 'ma•••@contoso.example', legacy: false, bound: true, guest: false, areas: ['identity', 'devices'], actions: true, audit: false, until: '2027-06-30', expired: false, added: '2026-12-30', by: 'you' },
    { id: 'aaaaaaaaaaaaaaa2', hint: 'au•••@fabrikam.example', legacy: false, bound: true, guest: true, areas: ['security'], actions: false, audit: true, until: '2026-11-30', expired: true, added: '2026-10-01', by: 'other' },
    { id: 'aaaaaaaaaaaaaaa3', hint: '', legacy: true, bound: false, guest: false, areas: ['*'], actions: true, audit: true, until: '', expired: false, added: '', by: '' },
  ] } },
  user: { upn: 'admin@contoso.example', name: 'Admin', can: {}, roles: [], access: { via: 'role', full: true, areas: ['*'], actions: true, audit: true, until: '' } },
  reports: [...REPORTS], defaults: { inactive_days: 90, stale_device_days: 90 }, permissions: {}, actions: {}, privacy: {},
  session: { expiresAt: new Date(Date.now() + 36e5).toISOString() },
});

/** @param {{lang?: string, fetch?: Function, config?: object, scripts?: string[], title?: string}} options */
function boot({ lang = 'pt-BR', fetch, config = {}, scripts = PAGE, title = 'Portal' } = {}) {
  dom.install(globalThis);
  dom.document.body.replaceChildren();
  dom.document.title = title; // a page that is loaded again starts with its own title, not the one a screen left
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
  for (const name of ['J365', 'J365Landing', 'J365Auth', 'J365Xlsx', 'J365Charts', 'J365Tables', 'J365Relang', 'J365Packs', '__inside']) delete globalThis[name];
  // Tests of boot sequences with an explicit subset still need the chart dependency of portal.js.
  for (const name of scripts.includes('portal') && !scripts.includes('charts') ? ['charts', ...scripts] : scripts) {
    let code = read('assets/js/' + name + '.js');
    if (name === 'portal') {
      if (!globalThis.J365Landing) globalThis.J365Landing = { render(...args) { globalThis.landing = args; }, openConnect() {}, openSetup() {} };
      const mark = '  /* ------------------------------------------------------------- boot\n';
      if (!code.includes(mark)) throw new Error('portal.js has no boot mark');
      code = code.replace(mark, () => '  window.__inside = { ...PACK, ' + INSIDE.join(', ') + ' };\n' + mark);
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

/** Files of a ZIP, read by its central directory. A wrong size or CRC throws. */
function unzip(bytes) {
  const files = {};
  let at = bytes.readUInt32LE(bytes.length - 6);
  for (let n = bytes.readUInt16LE(bytes.length - 12); n > 0; n--) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('not a ZIP directory');
    const [method, crc, packed, size, name, extra, comment, local] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 20), bytes.readUInt32LE(at + 24), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + packed), raw = method === 8 ? zlib.inflateRawSync(data) : data;
    if (raw.length !== size) throw new Error('wrong size in the ZIP');
    if (zlib.crc32(raw) !== crc) throw new Error('wrong CRC in the ZIP');
    files[bytes.toString('utf8', at + 46, at + 46 + name)] = raw;
    at += 46 + name + extra + comment;
  }
  return files;
}

module.exports = { boot, account, wait, text, answer, unzip, read, dictionary, dom, PLUGIN, VIEWS, PAGE };
