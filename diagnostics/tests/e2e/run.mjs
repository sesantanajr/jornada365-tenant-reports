// Installs the packages of dist/ in a WordPress made for tests, starts it, and lets the packed MCP
// server talk to it. Ends by itself: whatever was started here stops when this program stops.
//   node tests/e2e/run.mjs <folder of WordPress> [ZIP of the portal]
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { unzipSync } from 'fflate';

const LIMIT = 90_000;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const site = path.resolve(process.argv[2] ?? process.env.WP_PATH ?? '');
const portal = process.argv[3] ?? process.env.J365_PORTAL_ZIP;
const [php, ...phpArgs] = (process.env.PHP ?? 'php').split('|');
if (!fs.existsSync(path.join(site, 'wp-load.php')) || !/WP_ENVIRONMENT_TYPE'\s*,\s*'local'/.test(fs.readFileSync(path.join(site, 'wp-config.php'), 'utf8'))) {
  console.error('Usage: node tests/e2e/run.mjs <folder of a WordPress with WP_ENVIRONMENT_TYPE local> [ZIP of the portal]');
  process.exit(2);
}

const started = [];
process.on('exit', () => started.forEach((p) => p.kill('SIGKILL')));
setTimeout(() => { console.error(`✗ stopped after ${LIMIT / 1000} s`); process.exit(1); }, LIMIT).unref();

/** Several PHP processes behind one address, because the site calls itself. */
async function serve() {
  const ports = [];
  const proxy = http.createServer((req, res) => {
    const to = ports.reduce((a, b) => (b.busy < a.busy ? b : a));
    to.busy++;
    res.on('close', () => { to.busy--; });
    const out = http.request({ host: '127.0.0.1', port: to.port, method: req.method, path: req.url, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    out.on('error', (e) => {
      // PHP may fail after its answer began (or send more than the answer): then there is no 502 left to give.
      if (!res.headersSent) { res.writeHead(502).end(); return; }
      if (!res.writableEnded) { console.error(`  (PHP ended ${req.method} ${req.url.slice(0, 80)} early: ${e.code ?? e.message})`); res.destroy(); }
    });
    req.pipe(out);
  });
  await new Promise((done) => proxy.listen(0, '127.0.0.1', done));
  const url = `http://localhost:${proxy.address().port}`;
  const env = { ...process.env, J365_E2E_URL: url };
  const args = [...phpArgs, '-d', 'display_errors=0', '-d', `auto_prepend_file=${path.join(HERE, 'prepend.php')}`];
  for (let i = 0; i < 3; i++) {
    const free = http.createServer(); await new Promise((done) => free.listen(0, '127.0.0.1', done));
    const { port } = free.address(); await new Promise((done) => free.close(done));
    started.push(spawn(php, [...args, '-S', `127.0.0.1:${port}`, '-t', site], { env, stdio: 'ignore' }));
    ports.push({ port, busy: 0 });
  }
  const step = async (name) => {
    const { stdout } = await promisify(execFile)(php, [...args, path.join(HERE, 'site.php'), site, name], { env, timeout: 45_000 });
    return JSON.parse(stdout.slice(stdout.indexOf('{')));
  };
  for (const { port } of ports) {
    for (let i = 0; ; i++) {
      const up = await new Promise((done) => { http.get({ host: '127.0.0.1', port, path: '/license.txt' }, (r) => { r.resume(); done(true); }).on('error', () => done(false)); });
      if (up) break;
      assert.ok(i < 100, 'PHP did not start');
      await new Promise((done) => { setTimeout(done, 100); });
    }
  }
  return { url, step, close: () => { proxy.closeAllConnections(); proxy.close(); } };
}

function install(slug, source) {
  const to = path.join(site, 'wp-content', 'plugins', slug);
  fs.rmSync(to, { recursive: true, force: true });
  if (!source.endsWith('.zip')) { fs.cpSync(source, to, { recursive: true }); return; }
  for (const [name, data] of Object.entries(unzipSync(fs.readFileSync(source)))) {
    assert.ok(name.startsWith(`${slug}/`) && !name.includes('..'), `unexpected file: ${name}`);
    if (name.endsWith('/')) continue;
    const file = path.join(site, 'wp-content', 'plugins', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  }
}

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'j365-e2e-'));
let checks = 0;
const check = (name, fn) => { try { fn(); checks++; console.log(`✓ ${name}`); } catch (e) { console.error(`✗ ${name}\n  ${e.message}`); process.exitCode = 1; } };
let web, client;
try {
  install('jornada365-tenant-diagnostics', path.join(ROOT, 'dist', 'jornada365-tenant-diagnostics.zip'));
  install('jornada365-tenant-portal', portal ?? path.join(ROOT, 'tests', 'php', 'portal'));
  web = await serve();
  await web.step('activate');
  const access = await web.step('open');
  check(`plugins active: portal ${access.portal}, diagnostics ${access.collector}`, () => assert.ok(access.portal && access.collector));
  check('the site accepts the new password', () => assert.equal(access.test.ok, true, access.test.detail));

  client = new Client({ name: 'e2e', version: '1.0.0' });
  const env = { ...process.env, J365_SITE_URL: web.url, J365_USER: access.login, J365_APP_PASSWORD: access.password, J365_EVIDENCE_DIR: folder };
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'dist', 'jornada365-tenant-mcp.mjs')], env, stderr: 'ignore' }));
  const secrets = [access.password, access.password.replaceAll(' ', ''), access.login, ...access.secrets].filter((s) => s && s.length > 3);
  const ask = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); return { failed: r.isError === true, text: r.content.map((c) => c.text ?? '').join('\n') }; };
  const answers = async (name, expected, args) => {
    const { failed, text } = await ask(name, args);
    check(name, () => {
      assert.equal(failed, false, text);
      assert.match(text, expected);
      for (const s of secrets) assert.ok(!text.includes(s), 'the answer has something private');
    });
    return text;
  };
  await answers('verificar_portal', /Página de retorno do login/);
  await answers('estado_do_portal', new RegExp(access.portal.replaceAll('.', '\\.')));
  await answers('listar_execucoes', /37\.?150/);
  await answers('listar_falhas', /licen/i);
  await answers('consultas_microsoft', /\S/);
  await answers('eventos_de_auditoria', /\S/);
  await answers('coletar_evidencias', /Evidências salvas/);
  await answers('coletar_evidencias', /Evidências salvas/);
  await answers('comparar_evidencias', /\S/);
  check('the evidence stays on this computer, without private data', () => {
    const files = fs.readdirSync(folder, { recursive: true }).filter((f) => f.endsWith('.json'));
    assert.ok(files.length >= 2, `${files.length} files`);
    for (const f of files) {
      const text = fs.readFileSync(path.join(folder, f), 'utf8');
      assert.equal(JSON.parse(text).schema, 'jornada365/evidence@1');
      for (const s of secrets) assert.ok(!text.includes(s), `${f} has something private`);
    }
  });

  await web.step('close');
  const after = await ask('estado_do_portal');
  check('removing the access closes the door at once', () => assert.ok(after.failed, after.text));
} catch (e) {
  console.error(`✗ ${e.stack ?? e}`);
  process.exitCode = 1;
} finally {
  await client?.close().catch(() => {});
  web?.close();
  started.forEach((p) => p.kill('SIGKILL'));
  fs.rmSync(folder, { recursive: true, force: true });
}
console.log(`\n${checks} checks passed`);
process.exit(process.exitCode ?? 0);
