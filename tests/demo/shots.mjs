// Pictures of the portal with the fictional organization of the tests. Starts a local WordPress,
// opens it in a browser, saves the pictures and stops everything it started.
//   node tests/demo/shots.mjs <folder of a local WordPress> <folder for the pictures> [options]
//   --views=overview,identity   screens (default: every screen of the menu)
//   --lang=pt-BR|en|es  --theme=light|dark  --width=1440  --height=900  --scenario=complete|basic|empty
//   --full                      whole page instead of the first screen
//   --upgrade                   a tenant whose app lacks the permissions of this version (permissions.png)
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
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text().slice(0, 200)); });
page.on('pageerror', (e) => problems.push(String(e).slice(0, 200)));
const settle = async () => {
  await page.waitForFunction(() => document.querySelector('.app-content') && !document.querySelector('.loading, [aria-busy="true"], .skeleton'), null, { timeout: 60_000 });
  await page.waitForTimeout(700); // entrance animations
};
fs.mkdirSync(out, { recursive: true });
await page.goto(`${url}/?j365demo=signin&scenario=${opt.scenario ?? 'complete'}${opt.upgrade ? '&upgrade=1' : ''}`, { waitUntil: 'load' });
await page.waitForSelector('.app-content', { timeout: 60_000 });
await settle();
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
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(out, `${view}.png`), fullPage: !!opt.full });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  // A screen that failed is a picture of an error notice: say so instead of saving it quietly.
  const failed = await page.evaluate(() => { const a = document.querySelector('.app-content > .panel > .alert.danger, .rp-feedback .alert.danger'); return a ? a.textContent.trim().slice(0, 160) + ' [scripts: ' + [...document.scripts].map((s) => (s.src.match(/([\w-]+)\.js/) || [])[1]).filter(Boolean).join(', ') + ']' : ''; });
  if (failed) problems.push(`${view}: ${failed}`);
  console.log(`${view.padEnd(20)} ${String(Date.now() - t0).padStart(5)} ms${over > 0 ? `  wider than the screen by ${over}px` : ''}`);
}
console.log(problems.length ? `problems:\n  ${[...new Set(problems)].join('\n  ')}` : 'no console errors');
await browser.close();
proxy.closeAllConnections(); proxy.close();
process.exit(0);
