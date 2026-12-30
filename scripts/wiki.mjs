// Writes the controls and the attack paths of wiki/Ataque-e-defesa.md from the analysis engine
// itself, so the wiki and the screen always say the same.
//   node scripts/wiki.mjs           write
//   node scripts/wiki.mjs --check   fail if the page is not what the engine says
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = path.join(ROOT, 'wiki', 'Ataque-e-defesa.md');
const WASM = path.join(ROOT, 'wordpress', 'jornada365-tenant-portal', 'assets', 'wasm', 'j365-engine.wasm');

const { instance } = await WebAssembly.instantiate(fs.readFileSync(WASM), {});
const x = instance.exports;
// A hybrid tenant about which nothing else is known: every control is listed, none is judged.
// (The two controls of directory synchronization do not apply to a tenant that lives only in the cloud.)
const input = new TextEncoder().encode(JSON.stringify({ lang: 'pt-BR', facts: { org: { hybrid: true } } }));
const at = x.j365_alloc(input.length);
new Uint8Array(x.memory.buffer, at, input.length).set(input);
const out = x.j365_analyze(at, input.length);
const size = new DataView(x.memory.buffer).getUint32(out, true);
const analysis = JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer, out + 4, size)));
if (analysis.error) throw new Error(analysis.error);

const cell = (text) => String(text).replaceAll('|', '\\|');
const SEVERITY = { critical: 'Crítico', high: 'Alto', medium: 'Médio', low: 'Baixo' };
const paths = ['| Caminho | Onde chega | Onde cortar |', '| --- | --- | --- |',
  ...analysis.paths.map((p) => `| **${cell(p.title)}** | ${cell(p.outcome)} | ${cell(p.cut)} |`)].join('\n');
const controls = analysis.domains.map((domain) => {
  const list = analysis.findings.filter((f) => f.domain === domain.id);
  return [`### ${domain.name} (${list.length})`, '', '| Controle | Severidade | MITRE ATT&CK |', '| --- | --- | --- |',
    ...list.map((f) => `| ${cell(f.title)} | ${SEVERITY[f.severity]} | ${(f.mitre || []).map((m) => m.id).join(', ') || '–'} |`)].join('\n');
}).join('\n\n');

let page = fs.readFileSync(PAGE, 'utf8');
for (const [name, text] of Object.entries({ caminhos: paths, controles: controls })) {
  const area = new RegExp(`(<!-- ${name}:início -->\\n)[\\s\\S]*?(<!-- ${name}:fim -->)`);
  if (!area.test(page)) throw new Error(`wiki/Ataque-e-defesa.md has no "${name}" markers`);
  page = page.replace(area, (_, begin, end) => `${begin}${text}\n${end}`);
}
const counts = `${analysis.findings.length} controles e ${analysis.paths.length} caminhos de ataque`;
if (!page.includes(counts)) throw new Error(`wiki/Ataque-e-defesa.md must say "${counts}"`);
if (process.argv.includes('--check')) {
  if (page !== fs.readFileSync(PAGE, 'utf8')) { console.error('wiki/Ataque-e-defesa.md is not what the engine says. Run: node scripts/wiki.mjs'); process.exit(1); }
  console.log('The wiki lists the controls of the engine.');
} else {
  fs.writeFileSync(PAGE, page);
  console.log(`wiki/Ataque-e-defesa.md: ${counts}`);
}
