// Pictures of the portal with the fictional organization of the tests. Starts a local WordPress,
// opens it in a browser, saves the pictures and stops everything it started.
//   node tests/demo/shots.mjs <folder of a local WordPress> <folder for the pictures> [options]
//   --views=overview,identity   screens (default: every screen of the menu)
//   --lang=pt-BR|en|es  --theme=light|dark  --width=1440  --height=900  --scenario=complete|basic|empty
//   --full                      whole page instead of the first screen
//   --upgrade                   a tenant whose app lacks the permissions of this version (permissions.png)
//   --check                     on the screen "selfcheck", runs the check of the reports before the picture and lists what it found
//   --landing                   the public home too, as a visitor sees it (landing.png)
//   --charts                    verify chart geometry and save detail shots (complete scenario)
//   --access                    scroll to access profiles on the settings screen
//   --smoke                     additionally exercise session recovery and catalog controls (use with --landing)
//   --excel[=view,view]         the executive workbook too, built in the browser (tenant-review.xlsx): these screens, or every one
//   --media=print               the page as it goes to paper;  --forced  with the colours of the system (high contrast)
//   --pdf                       each screen on paper too (<screen>.pdf, A4 on its side)
//   --focus=<selector>          the keyboard on that element when the picture is taken
//   --open=<selector>           a second picture of each screen (<screen>-open.png), after a click on that element,
//                               or on the button that says it (--open=text:Editar)
// PHP: environment variable PHP ("php|-c|php.ini"). Browser: PLAYWRIGHT (folder of the module) and CHROME.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIMIT = 240_000;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const [site, out] = process.argv.slice(2, 4).map((p) => path.resolve(p ?? ''));
const opt = Object.fromEntries(process.argv.slice(4).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const [php, ...phpArgs] = (process.env.PHP ?? 'php').split('|');
if (!fs.existsSync(path.join(site, 'wp-load.php')) || !/WP_ENVIRONMENT_TYPE'\s*,\s*'local'/.test(fs.readFileSync(path.join(site, 'wp-config.php'), 'utf8'))) {
  console.error('Usage: node tests/demo/shots.mjs <folder of a WordPress with WP_ENVIRONMENT_TYPE local> <folder for the pictures>');
  process.exit(2);
}
const started = [];
process.on('exit', () => started.forEach((p) => p.kill('SIGKILL')));
setTimeout(() => { console.error(`✗ stopped after ${LIMIT / 1000} s`); process.exit(1); }, LIMIT).unref();

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'j365-shots-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', path.join(tmp, 'k.pem'), '-out', path.join(tmp, 'c.pem')], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });

// The working tree is what gets photographed.
const plugin = path.join(site, 'wp-content', 'plugins', 'jornada365-tenant-portal');
fs.rmSync(plugin, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'wordpress', 'jornada365-tenant-portal'), plugin, { recursive: true });
fs.mkdirSync(path.join(site, 'wp-content', 'mu-plugins'), { recursive: true });
// The demonstration opens the portal without a password: it leaves the site when the pictures are taken.
process.on('exit', () => fs.rmSync(path.join(site, 'wp-content', 'mu-plugins', 'demo.php'), { force: true }));
fs.writeFileSync(path.join(site, 'wp-content', 'mu-plugins', 'demo.php'), `<?php require ${JSON.stringify(path.join(HERE, 'demo.php').replaceAll('\\', '/'))};\n`);
fs.writeFileSync(path.join(tmp, 'prepend.php'), "<?php define( 'WP_HOME', getenv( 'J365_URL' ) ); define( 'WP_SITEURL', WP_HOME ); $_SERVER['HTTPS'] = 'on';\n");

const ports = [];
const proxy = https.createServer({ key: fs.readFileSync(path.join(tmp, 'k.pem')), cert: fs.readFileSync(path.join(tmp, 'c.pem')) }, (req, res) => {
  const to = ports.reduce((a, b) => (b.busy < a.busy ? b : a));
  to.busy++;
  res.on('close', () => { to.busy--; });
  const send = http.request({ host: '127.0.0.1', port: to.port, method: req.method, path: req.url, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  send.on('error', () => { res.writeHead(502).end(); });
  req.pipe(send);
});
await new Promise((done) => proxy.listen(0, '127.0.0.1', done));
const url = `https://localhost:${proxy.address().port}`;
const env = { ...process.env, J365_URL: url };
for (let i = 0; i < 4; i++) {
  const free = http.createServer(); await new Promise((done) => free.listen(0, '127.0.0.1', done));
  const { port } = free.address(); await new Promise((done) => free.close(done));
  started.push(spawn(php, [...phpArgs, '-d', 'display_errors=0', '-d', `auto_prepend_file=${path.join(tmp, 'prepend.php')}`, '-S', `127.0.0.1:${port}`, '-t', site], { env, stdio: 'ignore' }));
  ports.push({ port, busy: 0 });
}
for (const { port } of ports) {
  for (let i = 0; ; i++) {
    if (await new Promise((done) => { http.get({ host: '127.0.0.1', port, path: '/license.txt' }, (r) => { r.resume(); done(true); }).on('error', () => done(false)); })) break;
    if (i > 100) throw new Error('PHP did not start');
    await new Promise((done) => { setTimeout(done, 100); });
  }
}

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true });
const width = +(opt.width ?? 1440), height = +(opt.height ?? 900);
const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, deviceScaleFactor: +(opt.scale ?? 1), locale: opt.lang ?? 'pt-BR', isMobile: width < 600, hasTouch: width < 600 });
await context.addCookies([{ name: 'j365_lang', value: opt.lang ?? 'pt-BR', url }, { name: 'j365_theme', value: opt.theme ?? 'light', url }]);
const page = await context.newPage();
if (opt.media || opt.forced) await page.emulateMedia({ media: opt.media === 'print' ? 'print' : null, forcedColors: opt.forced ? 'active' : null });
const problems = [];
if (opt.charts) await page.addInitScript(() => {
  window.J365Packs = [pack => { window.__demoPlot = pack; }];
});
if (opt.smoke) {
  // Simulate a stale nonce on the first read in the isolated demonstration only.
  let stale = true;
  await page.route('**/j365/v1/me*', route => {
    if (!stale || route.request().method() !== 'GET') return route.continue();
    stale = false;
    return route.fulfill({ status: 403, json: { code: 'j365_csrf', message: 'Demo', data: { status: 403 } } });
  });
}
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text().slice(0, 200)); });
page.on('pageerror', (e) => problems.push(String(e).slice(0, 200)));
const settle = async () => {
  await page.waitForFunction(() => document.querySelector('.app-content') && !document.querySelector('.loading, [aria-busy="true"], .skeleton'), null, { timeout: 60_000 });
  await page.waitForTimeout(700); // entrance animations
};
fs.mkdirSync(out, { recursive: true });
let recovered = false;
if (opt.smoke) page.on('response', async response => {
  if (!response.url().endsWith('/j365/v1/auth/state')) return;
  const req = response.request();
  recovered = response.ok() && (await req.headerValue('origin')) === url && (await req.headerValue('referer')) === url + '/';
});
// The demo first serves a sign-in document, then navigates to the portal.
let signedResponse;
if (opt.smoke) page.on('response', response => {
  if (response.request().resourceType() === 'document' && response.frame() === page.mainFrame()) signedResponse = response;
});
await page.goto(`${url}/?j365demo=signin&scenario=${opt.scenario ?? 'complete'}${opt.upgrade ? '&upgrade=1' : ''}`, { waitUntil: 'load' });
await page.waitForSelector('.app-content', { timeout: 60_000 });
await settle();
if (opt.smoke) {
  if (!recovered) problems.push('the same-origin session was not recovered');
  const policy = (await signedResponse.allHeaders())['content-security-policy'];
  if (!policy?.includes("'wasm-unsafe-eval'")) problems.push('workspace: engine is not allowed');
  const ready = await page.evaluate(async () => {
    try { return (await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))) instanceof WebAssembly.Module; }
    catch { return false; }
  });
  if (!ready) problems.push('workspace: WebAssembly unavailable in this browser');
  // The first 403 is intentional. Do not mask any additional errors.
  const expected = problems.findIndex(s => s.includes('Failed to load resource') && s.includes('403'));
  if (expected !== -1) problems.splice(expected, 1);
  console.log('session recovery:', recovered);
}
if (opt.upgrade) {
  await page.waitForSelector('.perm-dlg', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, 'permissions.png') });
  await page.click('.perm-dlg .perm-ask-act button');
  await page.waitForTimeout(400);
}
const all = await page.evaluate(() => [...document.querySelectorAll('.side-nav [data-v]')].map((b) => b.dataset.v));
const views = opt.views ? String(opt.views).split(',') : [...new Set(all)];
for (const view of views) {
  const t0 = Date.now();
  await page.evaluate((v) => { location.hash = v; }, view);
  await page.waitForTimeout(150);
  await settle().catch(() => problems.push(`${view}: still loading after 60 s`));
  if (view === 'selfcheck' && opt.check) {
    await page.click('.selfcheck .job-controls .btn.primary');
    await page.waitForFunction(() => !document.querySelector('.selfcheck .job-controls .btn.primary').disabled, null, { timeout: 200_000 }).catch(() => problems.push('selfcheck: the check did not end in 200 s'));
    await page.waitForTimeout(700);
    const found = await page.evaluate(() => [...document.querySelectorAll('.selfcheck .dt tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent.trim()).join(' | ')));
    console.log(found.map((line) => '  ' + line).join('\n'));
    // What a line opens: the first screen that did not come whole, or the first one.
    const line = await page.evaluate(() => { const rows = [...document.querySelectorAll('.selfcheck .dt tbody tr')]; return Math.max(0, rows.findIndex((tr) => !tr.querySelector('.badge.ok'))); });
    await page.click(`.selfcheck .dt tbody tr:nth-child(${line + 1})`);
    await page.waitForSelector('.dlg .check-detail', { timeout: 5_000 }).catch(() => problems.push('selfcheck: a line did not open its details'));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, 'selfcheck-detail.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await page.mouse.move(0, 0);
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement?.blur(); });
  if (opt.access && view === 'settings') {
    await page.locator('.settings-nav button').nth(1).click();
    await page.waitForTimeout(650);
    await page.mouse.move(0, 0);
  }
  if (opt.focus) await page.evaluate((selector) => document.querySelector(selector)?.focus({ focusVisible: true }), String(opt.focus));
  await page.screenshot({ path: path.join(out, `${view}.png`), fullPage: !!opt.full });
  if (opt.charts) await (await import('./chart-check.mjs')).checkCharts(page, view, out, problems);
  if (opt.pdf) await page.pdf({ path: path.join(out, `${view}.pdf`), format: 'A4', landscape: true, printBackground: true, margin: { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' } });
  if (opt.open) {
    const there = await page.evaluate((what) => {
      const said = what.startsWith('text:') && what.slice(5);
      const el = said ? [...document.querySelectorAll('button, a, summary')].find((x) => x.textContent.trim() === said) : document.querySelector(what);
      el?.scrollIntoView({ block: 'center' });
      el?.click();
      return !!el;
    }, String(opt.open));
    if (there) {
      await page.waitForSelector('.dlg', { timeout: 5_000 }).catch(() => problems.push(`${view}: the click opened nothing`));
      await settle();
      await page.screenshot({ path: path.join(out, `${view}-open.png`) });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
  }
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  // A screen that failed is a picture of an error notice: say so instead of saving it quietly.
  const failed = await page.evaluate(() => { const a = document.querySelector('.app-content > .panel > .alert.danger, .rp-feedback .alert.danger'); return a ? a.textContent.trim().slice(0, 160) + ' [scripts: ' + [...document.scripts].map((s) => (s.src.match(/([\w-]+)\.js/) || [])[1]).filter(Boolean).join(', ') + ']' : ''; });
  if (failed) problems.push(`${view}: ${failed}`);
  console.log(`${view.padEnd(20)} ${String(Date.now() - t0).padStart(5)} ms${over > 0 ? `  wider than the screen by ${over}px` : ''}`);
}
if (opt.excel) {
  // The way a person does it: the button of the overview, the screens, and the file the browser downloads.
  const t0 = Date.now();
  await page.evaluate(() => { location.hash = 'overview'; });
  await page.waitForTimeout(150);
  await settle();
  await page.evaluate(() => { [...document.querySelectorAll('.app-content button.primary')].find((b) => /Excel/.test(b.textContent))?.click(); });
  await page.waitForSelector('.xs-grid', { timeout: 10_000 });
  await page.evaluate((wanted) => { for (const box of document.querySelectorAll('.xs-grid input')) if (!box.disabled) box.checked = !wanted || wanted.includes(box.value); }, opt.excel === true ? null : String(opt.excel).split(','));
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 150_000 }).catch(() => null), page.click('.xs .act-foot .btn.primary')]);
  if (file) await file.saveAs(path.join(out, 'tenant-review.xlsx'));
  const failed = await page.evaluate(() => [...document.querySelectorAll('.xs-item')].filter((x) => x.querySelector('.xs-st.error')).map((x) => x.querySelector('input').value));
  if (!file) problems.push('excel: no file was downloaded: ' + await page.evaluate(() => document.querySelector('.xs .alert')?.textContent ?? ''));
  if (failed.length) problems.push(`excel: without a report: ${failed.join(', ')}`);
  console.log(`${'excel'.padEnd(20)} ${String(Date.now() - t0).padStart(5)} ms  ${file ? fs.statSync(path.join(out, 'tenant-review.xlsx')).size + ' bytes' : 'no file'}`);
  await page.keyboard.press('Escape');
}
if (opt.landing) {
  // A visitor: no session, and a page that brings the public home alone.
  const visitor = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: opt.lang ?? 'pt-BR' });
  await visitor.addCookies([{ name: 'j365_lang', value: opt.lang ?? 'pt-BR', url }, { name: 'j365_theme', value: opt.theme ?? 'light', url }]);
  const home = await visitor.newPage();
  home.on('console', (m) => { if (m.type() === 'error') problems.push('landing: ' + m.text().slice(0, 200)); });
  home.on('pageerror', (e) => problems.push('landing: ' + String(e).slice(0, 200)));
  const t0 = Date.now();
  const publicResponse = await home.goto(page.url().split(/[?#]/)[0], { waitUntil: 'load' });
  await home.waitForSelector('.lx', { timeout: 30_000 }).catch(() => problems.push('landing: the public home was not drawn'));
  await home.waitForTimeout(700);
  await home.screenshot({ path: path.join(out, 'landing.png'), fullPage: !!opt.full });
  const scripts = await home.evaluate(() => [...document.scripts].map((s) => (s.src.match(/js\/([\w/-]+)\.js/) || [])[1]).filter(Boolean));
  console.log(`${'landing'.padEnd(20)} ${String(Date.now() - t0).padStart(5)} ms  scripts: ${scripts.join(' ')}`);
  if (opt.smoke) {
    const styles = await home.locator('link[rel="stylesheet"]').evaluateAll(nodes => nodes.map(n => n.href));
    if (styles.some(s => /(?:workspace|intelligence|overview)\.css/.test(s))) problems.push('landing: report styles loaded');
    const publicHeaders = await publicResponse.allHeaders();
    const publicPolicy = publicHeaders['content-security-policy'];
    if (!publicPolicy || publicPolicy.includes('wasm-unsafe-eval')) problems.push('landing: expected restrictive CSP');
    if (publicHeaders['referrer-policy'] !== 'no-referrer') problems.push('landing: referrer policy missing');
    if (!scripts.includes('finder')) problems.push('landing: missing search engine');
    if (await home.locator('body').evaluate(body => body.scrollWidth > innerWidth + 1 || /\b(?:null|undefined)\b/.test(body.innerText))) problems.push('landing: bad layout or label');
    const sample = home.locator('.sample-filters button').last();
    await sample.click();
    if ((await sample.getAttribute('aria-pressed')) !== 'true') problems.push('landing: sample');
    await home.locator('.catalog-scopes button').nth(1).click();
    const search = home.locator('.catalog-search input');
    await search.fill('agentes ai');
    if (await home.locator('#report-aigov:visible').count() !== 1) problems.push('landing: aliases');
    await home.locator('.catalog-reset').click();
    if (await search.inputValue()) problems.push('landing: reset');
    console.log('public styles:', styles.map(s => new URL(s).pathname.split('/').pop()).join(', '));
  }
  if (scripts.some((s) => s === 'portal' || s.startsWith('views/'))) problems.push('landing: a visitor received the scripts of the portal');
}
console.log(problems.length ? `problems:\n  ${[...new Set(problems)].join('\n  ')}` : 'no console errors');
await browser.close();
proxy.closeAllConnections(); proxy.close();
process.exit(problems.length ? 1 : 0);
