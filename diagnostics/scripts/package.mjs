// Builds what people install, in dist/: the WordPress plugin, the Claude Desktop extension and the
// single file for other MCP hosts. Everything is tested after it is packed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { build } from 'esbuild';
import { unzipSync, zipSync } from 'fflate';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SLUG = 'jornada365-tenant-diagnostics';
const MCP = 'jornada365-tenant-mcp';
const REPO = 'https://github.com/sesantanajr/jornada365-tenant-reports';
const at = (...parts) => path.join(ROOT, ...parts);
const read = (...parts) => fs.readFileSync(at(...parts));

/** One version for the whole repository. */
function version() {
  const text = (...parts) => read(...parts).toString('utf8');
  const entry = text('wordpress', SLUG, `${SLUG}.php`);
  const found = {
    'Version in the plugin header': entry.match(/^ \* Version:\s+(\S+)\s*$/m)?.[1],
    J365TD_VERSION: entry.match(/define\( 'J365TD_VERSION', '([^']+)' \)/)?.[1],
    'Stable tag in readme.txt': text('wordpress', SLUG, 'readme.txt').match(/^Stable tag:\s*(\S+)\s*$/m)?.[1],
    'package.json': JSON.parse(text('package.json')).version,
    'mcp/src/config.js': text('mcp', 'src', 'config.js').match(/VERSION = '([^']+)'/)?.[1],
  };
  const values = [...new Set(Object.values(found))];
  if (values.length !== 1 || !/^\d+\.\d+\.\d+$/.test(values[0])) throw new Error(`These versions must be the same: ${JSON.stringify(found, null, 2)}`);
  if (!text('CHANGELOG.md').split(/^## /m).some((part) => part.startsWith(`${values[0]}\n`) && part.trim() !== values[0])) throw new Error(`CHANGELOG.md has no notes for ${values[0]}`);
  return values[0];
}

/** Fixed dates and permissions: the same files always give the same archive. */
function zip(files) {
  const entries = Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1));
  return zipSync(Object.fromEntries(entries.map(([name, data]) => [name, [new Uint8Array(data), { mtime: new Date(1980, 0, 1), os: 3, attrs: 0o100644 << 16, level: 9 }]])));
}

function plugin() {
  const folder = at('wordpress', SLUG);
  const files = { [`${SLUG}/LICENSE`]: read('LICENSE') };
  for (const item of fs.readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (item.isDirectory()) continue;
    const file = path.join(item.parentPath, item.name);
    const name = path.relative(folder, file).replaceAll('\\', '/');
    if (!item.isFile() || !['.php', '.js', '.css', '.txt'].includes(path.extname(name))) throw new Error(`Unexpected file in the plugin: ${name}`);
    files[`${SLUG}/${name}`] = fs.readFileSync(file);
  }
  return zip(files);
}

/** The server and its libraries in one file, with their licenses at the end. */
async function bundle() {
  const result = await build({
    entryPoints: [at('mcp', 'src', 'index.js')], bundle: true, write: false, metafile: true, absWorkingDir: ROOT,
    platform: 'node', format: 'esm', target: 'node20', charset: 'utf8', legalComments: 'none',
  });
  const libraries = [...new Set(Object.keys(result.metafile.inputs).map((f) => f.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean))].sort();
  const notices = libraries.map((name) => {
    const license = fs.readdirSync(at('node_modules', name)).find((f) => /^licen[cs]e/i.test(f));
    if (!license) throw new Error(`${name} has no license file`);
    const info = JSON.parse(read('node_modules', name, 'package.json'));
    return `${name} ${info.version} (${info.license})\n\n${read('node_modules', name, license).toString('utf8').trim()}`;
  });
  return { code: result.outputFiles[0].text, notices: `Libraries included in ${MCP}:\n\n${notices.join(`\n\n${'-'.repeat(80)}\n\n`)}\n` };
}

function manifest(release, tools, prompts) {
  return {
    manifest_version: '0.3',
    name: MCP,
    display_name: 'Portal Tenant Jornada365',
    version: release,
    description: 'Verifica o portal Tenant Jornada365 e coleta evidências do WordPress. Somente leitura.',
    long_description: `Pergunte ao Claude o que aconteceu no portal Tenant Jornada365. A extensão lê falhas de relatórios, limitações da Microsoft, erros de PHP, saúde do servidor e auditoria, e salva as evidências neste computador. Ela não altera nada no site e não recebe nomes, e-mails, endereços IP nem conteúdo de relatórios.\n\nPrecisa do plugin [Tenant Jornada365 Diagnóstico](${REPO}) no WordPress. Os três valores pedidos na instalação aparecem em Tenant Jornada365 → Falhas e evidências → MCP e evidências.`,
    author: { name: "Sérgio Sant'Ana Júnior – Jornada 365", url: 'https://jornada365.cloud' },
    repository: { type: 'git', url: `${REPO}.git` },
    homepage: REPO,
    documentation: `${REPO}/blob/main/diagnostics/docs/mcp.md`,
    support: `${REPO}/issues`,
    icon: 'icon.png',
    server: {
      type: 'node',
      entry_point: 'server/index.mjs',
      mcp_config: {
        command: 'node',
        args: ['${__dirname}/server/index.mjs'],
        env: { J365_SITE_URL: '${user_config.site}', J365_USER: '${user_config.user}', J365_APP_PASSWORD: '${user_config.password}', J365_EVIDENCE_DIR: '${user_config.folder}' },
      },
    },
    user_config: {
      site: { type: 'string', title: 'Endereço do site', description: 'Endereço do portal, com https://.', required: true },
      user: { type: 'string', title: 'Usuário', description: 'Usuário criado pelo plugin, que começa com j365-mcp-. Sem ele, só a verificação externa funciona.', required: false },
      password: { type: 'string', title: 'Senha de aplicativo', description: 'Aparece uma única vez, ao criar o acesso no WordPress.', sensitive: true, required: false },
      folder: { type: 'directory', title: 'Pasta das evidências', description: 'Onde salvar os arquivos coletados.', required: false, default: '${DOCUMENTS}/Jornada365' },
    },
    tools, prompts,
    keywords: ['wordpress', 'microsoft 365', 'jornada 365', 'diagnóstico', 'logs', 'evidências'],
    license: 'GPL-2.0-or-later',
    privacy_policies: [`${REPO}/blob/main/diagnostics/docs/dados-coletados.md`],
    compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: '>=20' } },
  };
}

/** Starts the packed file the way a host does and asks for what it offers. */
async function offers(file) {
  const env = { ...process.env, J365_SITE_URL: 'https://portal.example', J365_USER: '', J365_APP_PASSWORD: '' };
  const client = new Client({ name: 'package-check', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [file], env, stderr: 'ignore' }));
  const [{ tools }, { prompts }] = [await client.listTools(), await client.listPrompts()];
  await client.close();
  return {
    tools: tools.map(({ name, description }) => ({ name, description })),
    prompts: prompts.map((p) => ({ name: p.name, description: p.description, arguments: (p.arguments ?? []).map((a) => a.name) })),
  };
}

const release = version();
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

const { code, notices } = await bundle();
const single = path.join(DIST, `${MCP}.mjs`);
fs.writeFileSync(single, `${code}\n/*\n${notices.replaceAll('*/', '* /')}*/\n`);
const offered = await offers(single);
assert.ok(offered.tools.length >= 8 && offered.prompts.length === 1, 'the single file must offer every tool');

// Claude Desktop shows the text of a prompt before it asks the server for it.
const prompts = offered.prompts.map((p) => ({ ...p, text: `Investigue este problema do portal Tenant Jornada365: \${arguments.${p.arguments[0]}}` }));
const files = {
  'manifest.json': Buffer.from(`${JSON.stringify(manifest(release, offered.tools, prompts), null, 2)}\n`),
  'server/index.mjs': Buffer.from(code), 'icon.png': read('assets', 'icone.png'), LICENSE: read('LICENSE'), 'THIRD-PARTY.txt': Buffer.from(notices),
};
fs.writeFileSync(path.join(DIST, `${MCP}.mcpb`), zip(files));
const unpacked = fs.mkdtempSync(path.join(os.tmpdir(), 'j365-mcpb-'));
for (const [name, data] of Object.entries(unzipSync(fs.readFileSync(path.join(DIST, `${MCP}.mcpb`))))) {
  fs.mkdirSync(path.dirname(path.join(unpacked, name)), { recursive: true });
  fs.writeFileSync(path.join(unpacked, name), data);
}
assert.deepEqual(await offers(path.join(unpacked, 'server', 'index.mjs')), offered, 'the extension must offer the same');
fs.rmSync(unpacked, { recursive: true, force: true });

fs.writeFileSync(path.join(DIST, `${SLUG}.zip`), plugin());
const packed = Object.keys(unzipSync(fs.readFileSync(path.join(DIST, `${SLUG}.zip`))));
assert.ok(packed.includes(`${SLUG}/${SLUG}.php`) && packed.every((name) => name.startsWith(`${SLUG}/`)), 'the plugin must be in its own folder');

for (const name of fs.readdirSync(DIST)) console.log(`dist/${name}  ${Math.ceil(fs.statSync(path.join(DIST, name)).size / 1024)} KB  (${release})`);
