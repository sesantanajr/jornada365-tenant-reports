// Every check, once, each with a time limit. It always ends, and leaves nothing running.
//   npm run check -- <folder of a WordPress made for tests> [ZIP of the portal]
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [site = process.env.WP_PATH, portal = process.env.J365_PORTAL_ZIP] = process.argv.slice(2);
if (!site) { console.error('Usage: npm run check -- <folder of a WordPress made for tests> [ZIP of the portal]'); process.exit(2); }
const [php, ...phpArgs] = (process.env.PHP ?? 'php').split('|');
const node = process.execPath;
const STEPS = [
  ['MCP server', 90, node, ['--test', ...fs.readdirSync(path.join(ROOT, 'mcp', 'test')).filter((f) => f.endsWith('.test.js')).map((f) => `mcp/test/${f}`)]],
  ['WordPress plugin', 300, php, [...phpArgs, 'tests/php/run.php', path.resolve(site)]],
  ['Packages', 90, node, ['scripts/package.mjs']],
  ['Packages in WordPress', 120, node, ['tests/e2e/run.mjs', path.resolve(site), ...(portal ? [path.resolve(portal)] : [])]],
];

/** Stops the program and everything it started. */
function stop(child) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch { /* already gone */ }
}

const results = [];
for (const [name, limit, command, args] of STEPS) {
  console.log(`\n── ${name} (up to ${limit} s)`);
  const begin = Date.now();
  const child = spawn(command, args, { cwd: ROOT, stdio: 'inherit', detached: process.platform !== 'win32' });
  let late = false;
  const timer = setTimeout(() => { late = true; stop(child); }, limit * 1000);
  const code = await new Promise((done) => { child.on('error', (e) => { console.error(e.message); done(1); }); child.on('exit', (c) => done(c ?? 1)); });
  clearTimeout(timer);
  results.push([name, late ? 'too slow, stopped' : code ? 'failed' : 'passed', Math.round((Date.now() - begin) / 1000)]);
}
console.log('');
for (const [name, result, seconds] of results) console.log(`${result === 'passed' ? '✓' : '✗'} ${name}: ${result} (${seconds} s)`);
process.exit(results.every(([, r]) => r === 'passed') ? 0 : 1);
