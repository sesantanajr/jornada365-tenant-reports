import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { compare, save } from '../src/evidence.js';
import { summary } from '../src/report.js';
import { createServer } from '../src/server.js';
import { ability, evidence, PASSWORD, site } from './site.js';

async function connect(t, routes, changes = {}) {
  const web = await site(routes);
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'j365-mcp-'));
  const server = createServer({ site: web.url, user: 'j365-mcp-abc123', password: PASSWORD, folder, problem: '', ...changes });
  const client = new Client({ name: 'teste', version: '1.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  t.after(async () => { await client.close(); await web.close(); await fs.rm(folder, { recursive: true, force: true }); });
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content.map((c) => c.text).join('\n');
    assert.doesNotMatch(text, /abcd EFGH|j365-mcp-abc123/, 'credentials never appear');
    return { text, failed: result.isError === true };
  };
  return { client, call, folder, web };
}

const e = evidence();
const routes = {
  [ability('status')]: [200, summary(e)],
  [ability('failures')]: [200, { period_days: 7, failures: e.failures, php_log: [] }],
  [ability('runs')]: [200, { period_days: 7, reports: e.reports, runs: e.runs }],
  [ability('microsoft')]: [200, { period_days: 7, calls: e.microsoft }],
  [ability('audit')]: [200, { period_days: 7, ...e.audit }],
  [ability('evidence')]: [200, e],
};

test('only the collection writes, and only on this computer', async (t) => {
  const { client } = await connect(t, routes);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.filter((x) => !x.annotations.readOnlyHint).map((x) => x.name), ['coletar_evidencias']);
  assert.ok(tools.every((x) => x.annotations.destructiveHint === false && x.title && x.description));
  assert.ok(tools.every((x) => !/url|endere[cç]o|site/i.test(Object.keys(x.inputSchema.properties ?? {}).join())), 'no tool accepts an address');
  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map((p) => p.name), ['investigar_portal']);
});

test('two collections in the same second are both kept', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'j365-mcp-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const now = new Date(2026, 11, 20, 23, 59, 59);
  await fs.writeFile(path.join(folder, 'evidencias-2026-12-21-000000.md'), 'nota de alguém');
  const saved = [await save(folder, evidence(), now), await save(folder, evidence({ period_days: 3 }), now)];
  assert.deepEqual(saved.map((s) => path.basename(s.json)), ['evidencias-2026-12-20-235959.json', 'evidencias-2026-12-21-000001.json']);
  assert.deepEqual(await Promise.all(saved.map(async (s) => JSON.parse(await fs.readFile(s.json, 'utf8')).period_days)), [7, 3]);
  assert.equal(await fs.readFile(path.join(folder, 'evidencias-2026-12-21-000000.md'), 'utf8'), 'nota de alguém', 'never replaced');
  assert.equal((await fs.readdir(folder)).length, 5, 'and nothing left halfway');
});

test('each reading answers in words', async (t) => {
  const { call } = await connect(t, routes);
  for (const [name, expected] of [
    ['estado_do_portal', /gerados 1 · concluídos 0 · com erro 0 · interrompidos pelo servidor 1/],
    ['listar_falhas', /O PHP ficou sem memória.*1 vez[\s\S]*interrompido: faltou memória[\s\S]*O que fazer: Aumente/],
    ['listar_execucoes', /Usuários \| interrompido \| faltou memória \| 41 s[\s\S]*30 s de 41 s/],
    ['consultas_microsoft', /GET graph \/v1\.0\/users \| 38 \| 790 ms/],
    ['eventos_de_auditoria', /login_error \(não verificado\) \| 3[\s\S]*org-1a2b3c4d \| code: AADSTS50105/],
  ]) {
    const { text, failed } = await call(name);
    assert.equal(failed, false, `${name}: ${text}`);
    assert.match(text, expected);
  }
});

test('rows the portal did not say are a dash, and a report without rows has zero', async (t) => {
  const run = (changes) => ({ ...e.runs[0], outcome: 'done', code: '', ...changes });
  const report = (changes) => ({ ...e.reports[0], done: 1, crash: 0, last_failure: null, ...changes });
  const { call } = await connect(t, { [ability('runs')]: [200, {
    period_days: 7,
    reports: [report({ report: 'managed_apps', label: 'Apps gerenciados', max_rows: null }), report({ report: 'groups', label: 'Grupos', max_rows: 0 })],
    runs: [run({ report: 'managed_apps', label: 'Apps gerenciados', rows: null }), run({ run: 'bbbbbbbbbbbb', report: 'groups', label: 'Grupos', rows: 0 })],
  }] });
  const { text } = await call('listar_execucoes');
  assert.match(text, /\| Apps gerenciados \| 1 \| 1 \| 0 \| 0 \| 0 \| — \| — \| 126 MB \| — \| 0 \| — \|/, 'the largest result of a type nobody counted');
  assert.match(text, /\| Grupos \| 1 \| 1 \| 0 \| 0 \| 0 \| — \| — \| 126 MB \| 0 \| 0 \| — \|/);
  assert.match(text, /\| Apps gerenciados \| concluído \| — \| 41 s \| 3 \| 38 \| — \| 38 \|/, 'the rows of one report');
  assert.match(text, /\| Grupos \| concluído \| — \| 41 s \| 3 \| 38 \| 0 \| 38 \|/);
});

test('a revoked tenant is called revoked, the word of the portal', async (t) => {
  const { call } = await connect(t, { [ability('status')]: [200, summary(evidence({ portal: { ...e.portal, tenants: { active: 2, revoked: 1 } } }))] });
  assert.match((await call('estado_do_portal')).text, /\*\*Tenants:\*\* ativos 2 · revogados 1\./);
});

test('the evidence is saved for people and for programs, without the password', async (t) => {
  const { call, folder } = await connect(t, routes);
  const { text } = await call('coletar_evidencias', { relato: 'A tela Usuários parou às 9h.' });
  const files = (await fs.readdir(folder)).sort();
  assert.equal(files.length, 2);
  const [json, markdown] = await Promise.all(files.map((f) => fs.readFile(path.join(folder, f), 'utf8')));
  assert.ok(files.every((f) => text.includes(f)));
  assert.equal(JSON.parse(json).schema, 'jornada365/evidence@1');
  assert.equal(JSON.parse(json).note, 'A tela Usuários parou às 9h.');
  for (const part of ['O que foi relatado', 'Verificação externa', 'Falhas', 'Últimas execuções', 'Consultas à Microsoft', 'Plugins ativos']) assert.match(markdown, new RegExp(`## ${part}`));
  assert.doesNotMatch(json + markdown, /abcd EFGH|j365-mcp-abc123/);
});

test('without access the outside view is still collected', async (t) => {
  const { call, folder } = await connect(t, { '/': [200, 'site'] }, { user: '', password: '' });
  assert.equal((await call('verificar_portal')).failed, false);
  assert.match((await call('estado_do_portal')).text, /Criar acesso para o MCP/);
  assert.match((await call('coletar_evidencias')).text, /Só a verificação externa foi salva/);
  assert.deepEqual((await fs.readdir(folder)).map((f) => f.split('-')[0]), ['verificacao', 'verificacao']);
});

test('a missing address is explained by every tool', async (t) => {
  const { call } = await connect(t, {}, { site: '', problem: 'Falta o endereço do site.' });
  for (const name of ['verificar_portal', 'estado_do_portal', 'coletar_evidencias']) assert.deepEqual(await call(name), { text: 'Falta o endereço do site.', failed: true });
});

test('a comparison says what came back, what is new and what was not tested', () => {
  const failure = (name, last, kind = 'job') => ({ kind, name, label: name, code: '500', hits: 1, first_at: last, last_at: last, meaning: `falha em ${name}` });
  const run = (report, outcome, seconds) => ({ ...e.runs[0], report, label: report, outcome, seconds, peak_mb: 40, started_at: '2026-12-21T09:00:00Z' });
  const old = '2026-12-20T12:00:00Z'; const recent = '2026-12-21T09:00:00Z';
  const before = evidence({ failures: ['users', 'groups', 'usage'].map((n) => failure(n, old)) });
  const after = evidence({
    generated_at: '2026-12-21T10:00:00Z', site: { ...e.site, memory_limit: '512M' }, health: [{ ...e.health[0], status: 'good', value: '512M' }],
    failures: [failure('users', old), failure('groups', recent), failure('usage', old), failure('devices', recent)], runs: [run('users', 'done', 12), run('groups', 'error', 3), e.runs[0]],
  });
  for (const text of [compare(before, after), compare(after, before)]) {
    assert.match(text, /\| NOVA \| falha em devices/);
    assert.match(text, /\| CONTINUA \| falha em groups/);
    assert.match(text, /\| sem teste: [^|]+ \| falha em usage/);
    assert.match(text, /\| não voltou \| falha em users/);
    assert.match(text, /\| users \| — → 12 s \| 126 MB → 40 MB \| 1 de 1 → 0 de 1 \|/);
    assert.match(text, /\| Memória do PHP \| 128M \| 512M \|/);
  }
});

test('a comparison opens only evidence files of the folder', async (t) => {
  const { call, folder } = await connect(t, routes);
  assert.match((await call('comparar_evidencias')).text, /São necessárias duas coletas/);
  await fs.writeFile(path.join(folder, 'evidencias-2026-12-20-100000.json'), JSON.stringify(e));
  await fs.writeFile(path.join(folder, 'evidencias-2026-12-21-100000.json'), JSON.stringify(evidence({ generated_at: '2026-12-21T13:00:00Z' })));
  await fs.writeFile(path.join(folder, 'verificacao-2026-12-22-100000.json'), JSON.stringify({ outside: [] }));
  const expected = /De evidencias-2026-12-20-100000\.json para evidencias-2026-12-21-100000\.json/;
  for (const names of [{}, { antes: 'evidencias-2026-12-20-100000.json' }, { depois: 'evidencias-2026-12-21-100000.json' }]) assert.match((await call('comparar_evidencias', names)).text, expected);
  await fs.writeFile(path.join(folder, 'evidencias-2026-12-23-100000.json'), JSON.stringify({ outside: [] }));
  assert.match((await call('comparar_evidencias')).text, /só a verificação externa/);
  for (const antes of ['../segredo.json', 'C:\\Windows\\win.ini', 'evidencias-2026-12-20-100000.json/../x']) assert.equal((await call('comparar_evidencias', { antes })).failed, true, antes);
});
