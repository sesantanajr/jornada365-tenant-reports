/** Attack and defense, Microsoft Defender XDR and service health: what was not read looks not read, and says why. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { boot, wait, text, answer, PLUGIN, unzip } = require('./portal.js');

const [PHP, ...PHP_OPTIONS] = (process.env.J365TP_PHP || 'php').split(' '); // "php -c other.ini"
let folder = '';
/** What a report of the plugin delivers for the fictional organization of tests/php/tenant.php: a fresh copy each time. */
function sample(report) {
  if (!folder) {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'j365tp-sec-'));
    execFileSync(PHP, [...PHP_OPTIONS, path.join(__dirname, '../php/payloads.php'), folder, 'complete'], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, J365TP_ONLY: 'posture,defender,health,aigov,copilot,changes' } });
  }
  return JSON.parse(fs.readFileSync(path.join(folder, report + '.json'), 'utf8'));
}
process.on('exit', () => { if (folder) fs.rmSync(folder, { recursive: true, force: true }); });

const ENGINE = fs.readFileSync(path.join(PLUGIN, 'assets/wasm/j365-engine.wasm'));
/** The REST API with the reports ready, each one as the test changed it. */
function server(change = {}) {
  const ready = new Map();
  return async (url) => {
    if (/\.wasm(\?|$)/.test(String(url))) return { ok: true, status: 200, arrayBuffer: async () => ENGINE.buffer.slice(ENGINE.byteOffset, ENGINE.byteOffset + ENGINE.byteLength) };
    const route = String(url).split('/j365tp/v1/')[1];
    const start = route.match(/^reports\/(\w+)$/);
    if (start) {
      const payload = sample(start[1]);
      if (change[start[1]]) change[start[1]](payload);
      const id = 'job-' + (ready.size + 1);
      ready.set(id, payload);
      return answer(200, { job: { status: 'done', progress: 1, total: 1, message: '', job_id: id, type: start[1] } });
    }
    if (/\/result$/.test(route)) return answer(200, ready.get(route.split('/')[1]));
    if (/\/discard$/.test(route)) return answer(200, { discarded: true });
    if (/^jobs\b/.test(route)) return answer(200, { jobs: [] });
    if (/^tenant\/logo\b/.test(route)) return answer(200, { source: 'none', url: '' });
    return answer(404, { code: 'rest_no_route', message: 'unexpected: ' + route });
  };
}
async function show(portal, view) {
  const panel = portal.views[view]();
  portal.root.replaceChildren(panel);
  for (let i = 0; i < 200; i++) {
    await wait(2);
    if (!panel.querySelector('[aria-busy]') && !panel.querySelector('.loading') && !panel.classList.contains('loading')) break;
  }
  await wait(2);
  return panel;
}
/** The screen of a report, with the report changed first. */
const open = (view, change, lang = 'pt-BR') => { const portal = boot({ lang, fetch: server(change ? { [view]: change } : {}) }); return show(portal, view).then((panel) => ({ portal, panel })); };

const BROKEN = /undefined|NaN|\[object|Infinity|\bnull\b/;
const kpi = (panel, label) => [...panel.querySelectorAll('.kpi')].find((k) => text(k.querySelector('.l')) === label);
const figure = (panel, label) => text(kpi(panel, label).querySelector('.v'));
const tone = (el) => ['ok', 'warn', 'danger', 'unavailable'].find((c) => el.classList.contains(c)) || '';
const table = (portal, panel, name) => [...panel.querySelectorAll('.dt')].find((el) => portal.TABLE_DATA.get(el).name === name);
/** A cell as a workbook reads it from the registry of the tables. */
const cell = (entry, row, key) => { const c = entry.columns.find((x) => x.key === key); return c.export ? c.export(row) : c.value ? c.value(row) : row[c.key]; };
const refused = (source, more = {}) => Object.assign(source, { kind: 'access', status: 403, code: 'Forbidden' }, more);
/** The analysis of the engine, changed before the screen draws it. */
function rejudge(portal, change) {
  const real = portal.Engine.analyze;
  portal.Engine.analyze = async (facts) => { const analysis = await real(facts); change(analysis); return analysis; };
}
/** The texts of the workbook the first table of a screen exports. */
async function workbook(panel) {
  globalThis.__blobs.length = 0;
  [...panel.querySelector('.dt').querySelectorAll('button')].find((b) => (b.getAttribute('title') || '').endsWith('Excel')).click();
  for (let i = 0; i < 400 && !globalThis.__blobs.length; i++) await wait(5);
  return unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()))['xl/sharedStrings.xml'].toString();
}

test('AI partial sources keep evidence but withhold totals and warn report check', async () => {
  const { portal, panel } = await open('aigov', (p) => { refused(p.sources.aiGrants); p.sources.agents.kind = 'partial'; });
  assert.equal(figure(panel, 'Apps com permissões de IA'), '—');
  assert.equal(figure(panel, 'Delegadas para todos'), '—');
  assert.equal(figure(panel, 'Agentes habilitados'), '—');
  assert.match(text(panel), /Travel Portal/);
  assert.ok(portal.harvestPanel(panel).limits.length > 0);
});

test('Copilot totals use the unique count and a missing period reaches report check', async () => {
  const { panel } = await open('copilot');
  assert.equal(figure(panel, 'Contas ativas'), '28');
  assert.equal(figure(panel, 'Taxa de adoção'), '77,8%');
  const empty = await open('copilot', (p) => { p.summary = null; });
  assert.match(empty.portal.harvestPanel(empty.panel).limits[0].text, /28 dias/);
  assert.equal(empty.panel.querySelector('.kpi'), null);
});

test('Entra audit separates UTC dates and a page-limited sample never renders a daily chart', async () => {
  const { panel } = await open('changes');
  assert.equal(figure(panel, 'Eventos de auditoria'), '155');
  assert.ok(panel.querySelector('.trendline'));
  const capped = await open('changes', (p) => { p.sources.changes.kind = 'partial'; });
  assert.equal(capped.panel.querySelector('.trendline'), null);
  assert.ok(capped.portal.harvestPanel(capped.panel).limits.length);
});

/* ------------------------------------------------------------- attack and defense */

test('a control that was not evaluated looks not evaluated and says why', async () => {
  const { portal, panel } = await open('posture', (p) => { delete p.facts.ca; delete p.facts.legacyBlock; refused(p.sources.ca); });
  const controls = table(portal, panel, 'ataque-e-defesa'), sheet = portal.TABLE_DATA.get(controls);
  const waiting = sheet.rows.filter((r) => r.status === 'unknown');
  assert.ok(waiting.length >= 8, waiting.length + ' controls wait for Conditional Access');
  // The reason names the three things that can be missing, each as what it is: a permission, a role, a license.
  const reason = 'Políticas de Acesso Condicional — Acesso recusado pela Microsoft. Requer a permissão Policy.Read.All no aplicativo e Security Reader para quem consulta. O recurso também depende da licença Microsoft Entra ID P1.';
  for (const r of waiting) {
    assert.equal(r.why, reason, r.id);
    assert.equal(cell(sheet, r, 'why'), reason, 'the workbook carries the reason');
    assert.equal(r.evidence, '', 'nothing was found, because nothing was read');
  }
  assert.ok(sheet.rows.filter((r) => r.status !== 'unknown').every((r) => r.why === ''));

  assert.equal(figure(panel, 'Não avaliados'), String(waiting.length));
  assert.equal(tone(kpi(panel, 'Não avaliados')), 'warn');

  controls.setFilter('unknown');
  controls.querySelector('tbody tr').click();
  await wait();
  const detail = text(portal.document.querySelector('.dlg-body'));
  assert.match(detail, /Por que não foi avaliado ?Políticas de Acesso Condicional — Acesso recusado pela Microsoft\./);
  assert.doesNotMatch(detail, /O que encontramos/);

  // In the matrix a technique that only those controls cite is neither exposed nor safe.
  const all = panel.querySelectorAll('.attack-t'), blind = panel.querySelectorAll('.attack-t.unknown');
  assert.ok(blind.length > 0, 'some technique could not be evaluated');
  for (const el of blind) {
    assert.match(text(el), /Não avaliada$/);
    assert.equal(el.classList.contains('covered') || el.classList.contains('exposed'), false);
  }
  assert.equal(all.length, panel.querySelectorAll('.attack-t.exposed').length + panel.querySelectorAll('.attack-t.covered').length + blind.length, 'each technique has one of the three states');
  assert.ok(panel.querySelectorAll('.attack-n.unknown').length + panel.querySelectorAll('.attack-n.danger').length > 0);

  // A path with a link nobody could evaluate is not called blocked, and the link says so in words.
  assert.ok(panel.querySelectorAll('.path.possible').length > 0);
  assert.ok(panel.querySelectorAll('.pstep.unknown .pstep-state').map(text).every((s) => s === 'Elo não avaliado'));
  assert.ok(panel.querySelectorAll('.pstep.open .pstep-state').map(text).every((s) => s === 'Elo aberto'));
  // The first link is what the attacker brings: no control closes it, and the screen says what it is.
  const premises = panel.querySelectorAll('.pstep.premise');
  assert.equal(premises.length, 8);
  assert.ok(premises.every((step) => text(step.querySelector('.pstep-state')) === 'Ponto de partida' && !step.querySelector('.rule')));
  assert.match(text(kpi(panel, 'Caminhos de ataque abertos')), /\d+ sem confirmação, de 8 modelados/);

  // The list of what was missing: the source, how many controls wait for it, and what unlocks it.
  const gaps = panel.querySelectorAll('.alert.warn.unread li').map(text);
  const fromPolicies = sheet.rows.filter((r) => r.status === 'unknown' && r.source === 'ca').length;
  assert.ok(gaps.includes(`Políticas de Acesso Condicional · ${fromPolicies} controle(s) — Acesso recusado pela Microsoft. Requer a permissão Policy.Read.All no aplicativo e Security Reader para quem consulta. O recurso também depende da licença Microsoft Entra ID P1.`), gaps.join(' | '));
  // What this release does not read is said, not left out in silence.
  assert.ok(gaps.some((g) => /^PIM para Grupos — 2 grupo\(s\) têm uma função privilegiada\..+PrivilegedEligibilitySchedule\.Read\.AzureADGroup/.test(g)), gaps.join(' | '));
  assert.doesNotMatch(text(panel), BROKEN);
});

test('a missing license is not told as a missing role, and a source that answered is not blamed', async () => {
  const { portal, panel } = await open('posture', (p) => {
    delete p.facts.riskyUsers;
    Object.assign(p.sources.riskyUsers, { kind: 'license', status: 403, code: 'Forbidden_LicensingError' });
    delete p.facts.laps; // the source answered, and the fact did not come
    Object.assign(p.sources.pim, { kind: 'partial' });
  });
  const rows = portal.TABLE_DATA.get(table(portal, panel, 'ataque-e-defesa')).rows;
  assert.equal(rows.find((r) => r.source === 'riskyUsers' && r.status === 'unknown').why, 'Usuários em risco (Identity Protection) — Requer a licença Microsoft Entra ID P2 no tenant.');
  assert.equal(rows.find((r) => r.source === 'laps' && r.status === 'unknown').why, 'Windows LAPS — A fonte foi lida, mas o dado deste controle não veio na resposta.');
  const gaps = panel.querySelectorAll('.alert.warn.unread li').map(text);
  // A source that was read in part is listed even when no control waits for it.
  assert.ok(gaps.includes('Atribuições elegíveis (PIM) — Só uma parte pôde ser lida: há mais itens do que o portal lê em uma consulta.'), gaps.join(' | '));
});

test('with nothing evaluated no number is painted as good news', async () => {
  const { panel } = await open('posture', (p) => {
    p.facts = {};
    delete p.signIns;
    for (const source of Object.values(p.sources)) Object.assign(source, { kind: 'temporary', status: 503 });
  });
  // Two warnings and no colour of good or bad news: no path is confirmed open, and none is confirmed closed.
  assert.deepEqual(panel.querySelectorAll('.kpi').map((k) => [text(k.querySelector('.l')), tone(k)]).filter(([, cls]) => cls), [['Caminhos de ataque abertos', 'warn'], ['Não avaliados', 'warn']]);
  assert.match(text(kpi(panel, 'Caminhos de ataque abertos')), /0 ?8 sem confirmação, de 8 modelados/);
  assert.equal(figure(panel, 'Não avaliados'), '43');
  assert.equal(panel.querySelectorAll('.attack-t.covered').length + panel.querySelectorAll('.attack-t.exposed').length, 0);
  assert.equal(panel.querySelectorAll('.path.blocked').length + panel.querySelectorAll('.path.open').length, 0);
  assert.equal(panel.querySelector('.alert.ok'), null, 'nothing is declared in place');
  for (const area of panel.querySelectorAll('ul.domains li')) {
    assert.equal(area.querySelector('.meter'), null);
    assert.match(text(area), /Não avaliado/);
  }
  assert.doesNotMatch(text(panel), BROKEN);
});

test('without a state from the engine no technique is called covered', async () => {
  const portal = boot({ fetch: server() });
  rejudge(portal, (analysis) => { for (const tactic of analysis.tactics) for (const technique of tactic.techniques) delete technique.status; });
  const panel = await show(portal, 'posture');
  assert.ok(panel.querySelectorAll('.attack-t.exposed').length > 0);
  assert.equal(panel.querySelectorAll('.attack-t.covered').length, 0);
  assert.equal(panel.querySelectorAll('.attack-t').length, panel.querySelectorAll('.attack-t.exposed').length + panel.querySelectorAll('.attack-t.unknown').length);
});

test('the bar of an area has the colour of the level the engine gave it', async () => {
  const portal = boot({ fetch: server() });
  // Contradictory on purpose: the colour follows the level, not a threshold applied to the score here.
  rejudge(portal, (analysis) => {
    Object.assign(analysis.domains[0], { score: 95, level: 'critical', unknown: 2 });
    Object.assign(analysis.domains[1], { score: 10, level: 'strong', unknown: 0 });
    Object.assign(analysis.domains[2], { score: 60, level: 'exposed' });
  });
  const panel = await show(portal, 'posture');
  const bars = panel.querySelectorAll('ul.domains li');
  const colour = (li) => ['danger', 'warn'].find((c) => li.querySelector('.meter').classList.contains(c)) || '';
  assert.deepEqual([colour(bars[0]), colour(bars[1]), colour(bars[2])], ['danger', '', 'warn']);
  assert.match(text(bars[0].querySelector('.dm-n')), / · 2 sem avaliar$/);
  assert.doesNotMatch(text(bars[1].querySelector('.dm-n')), /sem avaliar/);
});

test('an engine that ran and failed is told apart from an engine that never arrived', async () => {
  const instantiate = WebAssembly.instantiate, logged = [], error = console.error;
  // The engine answers an error, as it does for input it cannot read.
  const reply = new TextEncoder().encode(JSON.stringify({ error: 'facts: expected an object' }));
  WebAssembly.instantiate = async () => {
    const memory = new WebAssembly.Memory({ initial: 1 });
    return { instance: { exports: { memory, j365_alloc: () => 1024, j365_free() {}, j365_analyze() { new DataView(memory.buffer).setUint32(8192, reply.length, true); new Uint8Array(memory.buffer, 8196, reply.length).set(reply); return 8192; } } } };
  };
  console.error = (...args) => logged.push(args);
  try {
    const { panel } = await open('posture', (p) => refused(p.sources.laps));
    const notice = text(panel.querySelector('.alert.warn'));
    assert.match(notice, /^O motor de análise não conseguiu avaliar os sinais deste tenant\./);
    assert.match(notice, /facts: expected an object$/);
    assert.doesNotMatch(text(panel), /não pôde ser carregado/);
    assert.equal(panel.querySelectorAll('.path').length, 0, 'nothing is judged');
    assert.equal(panel.querySelector('.rp-feedback .alert'), null, 'the report itself did not fail');
    // What was collected is still shown: what could not be read, and the sign-ins.
    assert.match(text(panel.querySelector('.alert.warn.unread')), /Windows LAPS — Acesso recusado pela Microsoft\./);
    assert.ok(panel.querySelector('.trendline'));
    assert.equal(logged.length, 1, 'the console keeps the error whole');
    assert.equal(logged[0][1].stage, 'analysis');
  } finally {
    WebAssembly.instantiate = instantiate;
    console.error = error;
  }
});

test('an address is accused of password spray only when the report accuses it', async () => {
  const { portal, panel } = await open('posture', (p) => {
    const [office, vpn, attacker] = p.signIns.addresses;
    Object.assign(office, { users: 38, trusted: true, signedIn: null, spray: false });
    Object.assign(vpn, { users: 13, signedIn: 14, spray: false });
    Object.assign(attacker, { users: 11, attempts: 11, signedIn: 3, spray: true });
    Object.assign(p.signIns, { sprayIps: 1, sprayTopUsers: 11 });
  });
  const addresses = table(portal, panel, 'falhas-de-entrada'), rows = addresses.querySelectorAll('tbody tr');
  assert.match(text(rows[0]), /Local confiável$/);
  assert.match(text(rows[1]), /14 ?Saída compartilhada$/);
  assert.match(text(rows[2]), /Pulverização de senhas$/);
  assert.equal(text(rows[2].querySelector('.badge.danger')), '3', 'accounts that signed in from an accused address stand out');
  assert.equal(rows[0].querySelector('.badge.danger'), null);
  assert.match(text(rows[0]), /—/, 'a column that was not checked is empty, not zero');
  assert.equal(figure(panel, 'Endereços com pulverização'), '1');
  kpi(panel, 'Endereços com pulverização').click();
  assert.equal(addresses.querySelectorAll('tbody tr').length, 1, 'the number opens the address it counts');
  assert.match(text(panel), /Não contam como pulverização os endereços dentro de um local confiável .+ 10 ou mais contas .+ nos 5 maiores suspeitos/);
});

test('the number of addresses comes from the whole reading, not from the rows of the table', async () => {
  // Three accused in the reading and two in the list: the number says three and does not pretend to open them.
  let { panel } = await open('posture', (p) => Object.assign(p.signIns, { sprayIps: 3 }));
  assert.equal(figure(panel, 'Endereços com pulverização'), '3');
  assert.equal(kpi(panel, 'Endereços com pulverização').classList.contains('link'), false);
  // A sample that was cut and found nothing is not good news.
  ({ panel } = await open('posture', (p) => { for (const a of p.signIns.addresses) a.spray = false; Object.assign(p.signIns, { sprayIps: 0, sprayTopUsers: 0, capped: true }); }));
  assert.equal(tone(kpi(panel, 'Endereços com pulverização')), 'warn');
  ({ panel } = await open('posture', (p) => { for (const a of p.signIns.addresses) a.spray = false; Object.assign(p.signIns, { sprayIps: 0, sprayTopUsers: 0 }); }));
  assert.equal(tone(kpi(panel, 'Endereços com pulverização')), 'ok');
  // The trusted places could not be read: the screen says an office may be among the accused.
  assert.equal(panel.querySelectorAll('.alert.warn').filter((el) => /locais confiáveis/.test(text(el))).length, 0);
  ({ panel } = await open('posture', (p) => { p.signIns.placesUnread = true; }));
  assert.equal(panel.querySelectorAll('.alert.warn').filter((el) => /locais confiáveis do Acesso Condicional não puderam ser lidos/.test(text(el))).length, 1);
});

test('the days are days in UTC, and what this reading cannot see is said', async () => {
  const { panel } = await open('posture');
  assert.ok(panel.querySelectorAll('.viz-card h3').map(text).includes('Falhas por dia (UTC)'));
  // An attack from many addresses, each one trying a few accounts, accuses no address: a zero here is not "no attack".
  const notes = panel.querySelectorAll('p.muted.small').map(text);
  assert.ok(notes.some((s) => /repartido por muitos endereços, com menos de 10 contas em cada um, não aparece/.test(s)), notes.join(' | '));
});

test('attack and defense registers for a workbook what is neither a table nor a chart', async () => {
  const { portal, panel } = await open('posture');
  const paths = portal.TABLE_DATA.get(panel.querySelector('.paths'));
  assert.equal(paths.rows.length, 8);
  assert.deepEqual(paths.columns.map((c) => c.label), ['Caminho de ataque', 'Situação', 'Elos', 'Onde chega', 'Onde cortar']);
  const first = paths.rows.find((r) => r.status === 'open');
  assert.equal(cell(paths, first, 'status'), 'Caminho aberto');
  assert.match(cell(paths, first, 'steps'), /\nElo aberto: /);
  assert.ok(paths.rows.every((r) => /^Ponto de partida: /.test(cell(paths, r, 'steps'))), 'the first link has a state like the others');
  assert.ok(cell(paths, first, 'outcome').length > 20 && cell(paths, first, 'cut').length > 20);

  const matrix = portal.TABLE_DATA.get(panel.querySelector('.attack'));
  assert.equal(matrix.rows.length, panel.querySelectorAll('.attack-t').length);
  assert.ok(matrix.rows.every((r) => /^T\d{4}(\.\d{3})?$/.test(r.id) && r.tactic && r.name));
  assert.deepEqual([...new Set(matrix.rows.map((r) => cell(matrix, r, 'state')))].sort(), ['Exposta', 'Sem exposição encontrada']);

  const areas = portal.BAR_DATA.get(panel.querySelector('ul.domains'));
  assert.equal(areas.title, 'Pontuação por área');
  assert.equal(areas.items.length, panel.querySelectorAll('ul.domains .meter').length);
  assert.ok(areas.items.every(([name, score]) => typeof name === 'string' && score >= 0 && score <= 100));

  // The chart of the sign-ins has two lines, and the registry holds both.
  const chart = portal.BAR_DATA.get(panel.querySelector('.trendline'));
  const days = sample('posture').signIns.byDay;
  assert.deepEqual(chart.series.map((s) => s.name), ['Senhas inválidas', 'Contas bloqueadas']);
  assert.deepEqual(chart.series[1].values, days.map((d) => d.lockouts));
  assert.deepEqual(chart.items.map(([, n]) => n), days.map((d) => d.failures));
});

/* ------------------------------------------------------------- Microsoft Defender XDR */

test('a state or a product newer than the portal has a name', async () => {
  const { panel } = await open('defender', (p) => {
    Object.assign(p.incidents[0], { status: 'awaitingAction', open: true });
    Object.assign(p.incidents[1], { status: 'unknownFutureValue', open: true });
    p.alertSummary.bySource.push({ source: 'microsoftSecurityForAI', count: 2 }, { source: 'unknownFutureValue', count: 1 });
  });
  const rows = panel.querySelector('.dt').querySelectorAll('tbody tr');
  assert.equal(text(rows[0].querySelector('.badge.warn')), 'Aguardando ação');
  assert.equal(text(rows[1].querySelector('.badge.warn')), 'Outro estado');
  assert.match(text(panel), /Microsoft Security for AI/);
  assert.match(text(panel), /Outro produto/);
  assert.doesNotMatch(text(panel), /unknownFutureValue|awaitingAction|microsoftSecurityForAI/);
});

test('a list of simulations that was cut does not claim there was none', async () => {
  // Cut, and not in order: a recent simulation may be missing, so the count is not shown as zero.
  let { panel } = await open('defender', (p) => Object.assign(p.simulationSummary, { capped: true, unordered: true, last90: 0 }));
  assert.equal(figure(panel, 'Simulações em 90 dias'), '—');
  assert.equal(panel.querySelectorAll('.alert.warn').filter((el) => /não as devolveu da mais recente para a mais antiga/.test(text(el))).length, 1);
  // Cut, but latest first: the recent ones are all there.
  ({ panel } = await open('defender', (p) => Object.assign(p.simulationSummary, { capped: true, unordered: false })));
  assert.equal(figure(panel, 'Simulações em 90 dias'), '1');
  assert.match(text(panel), /Há mais simulações do que esta leitura traz: a lista mostra as mais recentes\./);
  assert.equal(panel.querySelectorAll('.alert.warn').length, 0);
});

test('incidents awaiting action that could not be asked for by themselves are said to be of the period only', async () => {
  // The fictional tenant was answered: nothing to say.
  let { panel } = await open('defender');
  assert.doesNotMatch(text(panel), /incidentes que aguardam ação/);
  ({ panel } = await open('defender', (p) => { p.incidentSummary.awaitingUnread = true; }));
  assert.match(text(panel), /A Microsoft não respondeu à consulta dos incidentes que aguardam ação: desses, a lista e os números trazem os criados nos últimos 30 dias\./);
  assert.equal(figure(panel, 'Incidentes abertos'), '6', 'the numbers that were read stand');
  ({ panel } = await open('defender', (p) => { p.incidentSummary.awaitingUnread = true; }, 'en'));
  assert.match(text(panel), /Microsoft did not answer the query for incidents awaiting action/);
});

test('what Defender could not read is a warning with what unlocks it, and goes to Excel', async () => {
  const { panel } = await open('defender', (p) => {
    refused(p.sources.alerts);
    Object.assign(p.sources.simulations, { kind: 'license', status: 403, code: 'Forbidden' });
    delete p.sources.offenders;
    p.alerts = []; p.simulations = []; p.offenders = [];
  });
  const lines = panel.querySelectorAll('.alert.warn.unread li').map(text);
  assert.deepEqual(lines, [
    'Alertas — Acesso recusado pela Microsoft. Requer a permissão SecurityAlert.Read.All no aplicativo e Security Reader para quem consulta.',
    'Simulações de ataque — Requer a licença Microsoft Defender for Office 365 Plan 2 no tenant.',
  ]);
  assert.equal(figure(panel, 'Alertas em 30 dias'), '—');
  assert.equal(figure(panel, 'Simulações em 90 dias'), '—');
  assert.equal(figure(panel, 'Incidentes abertos'), '6', 'what was read is still shown');
  const strings = await workbook(panel);
  // One line of the workbook for each source that was not read.
  for (const line of lines) assert.ok(strings.includes(line), line);
});

test('the techniques seen in the alerts are registered as bars', async () => {
  const { portal, panel } = await open('defender');
  const seen = portal.BAR_DATA.get(panel.querySelector('ul.techniques'));
  assert.equal(seen.title, 'Técnicas do MITRE ATT&CK mais vistas');
  assert.deepEqual(seen.items, sample('defender').alertSummary.techniques.map((x) => [x.technique, x.count]));
});

/* ------------------------------------------------------------- service health */

test('a service has three states, and one being looked at is not drawn as down', async () => {
  const { portal, panel } = await open('health');
  const services = sample('health').services;
  const drawn = panel.querySelectorAll('ul.services li');
  assert.equal(drawn.length, services.length);
  const look = (li) => [['bad', 'warn', 'ok'].find((c) => li.classList.contains(c)), tone(li.querySelector('.badge'))];
  assert.deepEqual(look(drawn[0]), ['bad', 'danger'], 'degraded');
  assert.deepEqual(look(drawn[1]), ['warn', 'warn'], 'in extended recovery');
  assert.deepEqual(look(drawn[2]), ['ok', 'ok'], 'operational');
  assert.equal(text(drawn[1].querySelector('.badge')), 'Recuperação prolongada');
  assert.equal(tone(kpi(panel, 'Com degradação')), 'danger');
  const sheet = portal.TABLE_DATA.get(panel.querySelector('ul.services'));
  assert.deepEqual(sheet.rows.map((r) => [cell(sheet, r, 'service'), cell(sheet, r, 'status')]).slice(0, 2), [['Exchange Online', 'Degradado'], ['Microsoft Intune', 'Recuperação prolongada']]);

  // Nothing down, something being looked at: a warning, not an alarm.
  const calm = await open('health', (p) => { p.services[0].state = 'warn'; p.services[0].status = 'investigating'; Object.assign(p.summary, { down: 0 }); });
  assert.equal(tone(kpi(calm.panel, 'Com degradação')), 'warn');
  assert.equal(calm.panel.querySelectorAll('ul.services li.bad').length, 0);
  // A payload from before the three states still shows what is not healthy.
  const old = await open('health', (p) => { for (const x of p.services) delete x.state; delete p.summary.down; });
  assert.equal(old.panel.querySelectorAll('ul.services li.bad').length, 2);
  assert.equal(tone(kpi(old.panel, 'Com degradação')), 'danger');
});

test('when the open issues cannot be read the services are still shown, with a notice', async () => {
  const { panel } = await open('health', (p) => {
    Object.assign(p.sources.issues, { kind: 'temporary', status: 503, code: 'ServiceUnavailable' });
    p.issues = [];
    Object.assign(p.summary, { incidents: 0, advisories: 0 });
  });
  assert.equal(panel.querySelectorAll('ul.services li').length, 11);
  assert.equal(figure(panel, 'Serviços acompanhados'), '11');
  assert.deepEqual(panel.querySelectorAll('.alert.warn.unread li').map(text), ['Incidentes e avisos dos serviços — A Microsoft não respondeu a esta consulta. Tente gerar novamente.']);
  // Not zero: not read.
  assert.equal(figure(panel, 'Incidentes em aberto'), '—');
  assert.equal(figure(panel, 'Avisos em aberto'), '—');
  assert.match(text(panel.querySelector('.dt')), /Os avisos não puderam ser lidos\./);
  assert.doesNotMatch(text(panel), /Nenhum incidente ou aviso em aberto/);
});

test('a token Apple refuses says so, whatever its date', async () => {
  const { portal, panel } = await open('health', (p) => {
    Object.assign(p.intune.tokens[1], { state: 'expired', refused: true, days: 200 });
    Object.assign(p.intune.tokens[2], { state: 'assignedToExternalMDM', refused: true, days: 140 });
  });
  const tokens = panel.querySelectorAll('ul.tokens li');
  assert.equal(text(tokens[1].querySelector('.badge.danger')), 'Vencido');
  assert.equal(text(tokens[2].querySelector('.badge.danger')), 'Atribuído a outro MDM');
  assert.doesNotMatch(text(tokens[1]), /Vence em 200/);
  assert.match(text(tokens[0]), /Vence em 12 dia\(s\)/);
  assert.match(text(kpi(panel, 'Tokens da Apple a vencer')), /em menos de 30 dias, ou já recusados pela Apple/);
  const sheet = portal.TABLE_DATA.get(panel.querySelector('ul.tokens'));
  assert.deepEqual(sheet.rows.map((r) => cell(sheet, r, 'state')), ['', 'Vencido', 'Atribuído a outro MDM']);
  assert.equal(cell(sheet, sheet.rows[0], 'kind'), 'Certificado APNs (MDM da Apple)');
});

test('a list of tokens that could not be read is not "no token"', async () => {
  const { panel } = await open('health', (p) => { p.intune.tokens = []; p.intune.tokensUnread = true; p.summary.expiring = 0; });
  assert.match(text(panel), /Uma das listas de tokens da Apple não pôde ser lida/);
  assert.doesNotMatch(text(panel), /Nenhum certificado ou token da Apple configurado/);
  assert.equal(tone(kpi(panel, 'Tokens da Apple a vencer')), 'warn');
  const none = await open('health', (p) => { p.intune.tokens = []; p.summary.expiring = 0; });
  assert.match(text(none.panel), /Nenhum certificado ou token da Apple configurado/);
  assert.equal(tone(kpi(none.panel, 'Tokens da Apple a vencer')), 'ok');
});

test('not knowing whether the directory synchronizes is not "it does not"', async () => {
  const unknown = await open('health', (p) => { p.sync = { hybrid: null }; });
  assert.match(text(unknown.panel), /Não foi possível saber se este tenant sincroniza com um Active Directory local\./);
  assert.doesNotMatch(text(unknown.panel), /Este tenant não sincroniza/);
  const cloud = await open('health', (p) => { p.sync = { hybrid: false }; });
  assert.match(text(cloud.panel), /Este tenant não sincroniza com um Active Directory local\./);
});

test('the settings of the service health screen are registered as rows for a workbook', async () => {
  const { portal, panel } = await open('health');
  const lists = panel.querySelectorAll('dl.factlist').map((el) => portal.TABLE_DATA.get(el));
  assert.deepEqual(lists.map((l) => l.name), ['computadores-windows', 'sincronizacao-do-diretorio', 'compartilhamento-externo']);
  assert.deepEqual(lists.map((l) => l.sheet), ['Serviços · Windows', 'Serviços · Sincronização', 'Serviços · SharePoint']);
  assert.deepEqual(lists[0].columns.map((c) => c.label), ['Item', 'Valor', 'Observação']);
  // The denominator is said as what it is: computers that can have a LAPS password.
  assert.deepEqual(lists[0].rows[0], { item: 'Cobertura do Windows LAPS', value: '72%', note: '23 de 32 computadores Windows habilitados, ingressados no Microsoft Entra ou no domínio' });
  assert.deepEqual(lists[2].rows[0], { item: 'Quem pode receber um link', value: 'Qualquer pessoa com o link', note: '' });
  assert.ok(lists.flatMap((l) => l.rows).every((r) => r.item && r.value && !BROKEN.test(r.item + r.value + r.note)));
});

test('the three screens say the same in English and in Spanish', async () => {
  for (const [lang, state, why] of [['en', 'Link not evaluated', /Conditional Access policies · 9 control\(s\) — Access refused by Microsoft\. Requires the Policy\.Read\.All permission on the app and Security Reader for whoever runs the report\. The feature also depends on the Microsoft Entra ID P1 license\./], ['es', 'Eslabón no evaluado', /Directivas de Acceso condicional · 9 control\(es\) — Acceso rechazado por Microsoft\. Requiere el permiso Policy\.Read\.All en la aplicación y Security Reader para quien consulta\. El recurso también depende de la licencia Microsoft Entra ID P1\./]]) {
    const { panel } = await open('posture', (p) => { delete p.facts.ca; delete p.facts.legacyBlock; refused(p.sources.ca); }, lang);
    assert.ok(panel.querySelectorAll('.pstep.unknown .pstep-state').map(text).includes(state), lang);
    assert.match(text(panel.querySelector('.alert.warn.unread')), why);
  }
});

/* ------------------------------------------------------------- what a workbook takes from these screens */

/** Every file of the workbook the first table of a screen exports. */
async function files(panel) {
  globalThis.__blobs.length = 0;
  [...panel.querySelector('.dt').querySelectorAll('button')].find((b) => (b.getAttribute('title') || '').endsWith('Excel')).click();
  for (let i = 0; i < 400 && !globalThis.__blobs.length; i++) await wait(5);
  return unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()));
}
const sheets = (book) => [...book['xl/workbook.xml'].toString().matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
/** The workbook of several reports, as "Excel executivo" builds it from what each screen shows. */
async function executive(portal, panels) {
  globalThis.__blobs.length = 0;
  const other = { type: 'domains', title: 'Domínios', short: 'Domínios', kpis: [{ label: 'Total', value: 3 }], tables: [] };
  await portal.buildWorkbook([...panels.map(([type, panel]) => Object.assign(portal.harvestPanel(panel), { type, short: portal.t(portal.SHEET_NAMES[type]) })), other], { title: 'Relatório executivo', file: 'executivo.xlsx', exec: true });
  for (let i = 0; i < 400 && !globalThis.__blobs.length; i++) await wait(5);
  return unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()));
}
const charts = (book) => Object.keys(book).filter((name) => /^xl\/charts\/chart\d+\.xml$/.test(name)).map((name) => book[name].toString());

test('the workbook of attack and defense has every line of a chart, the paths, the areas and the coverage', async () => {
  const { portal, panel } = await open('posture');
  const book = await files(panel), strings = book['xl/sharedStrings.xml'].toString();
  // "Falhas por dia" draws two lines; the second one had no column and no series.
  assert.match(strings, />Senhas inválidas</);
  assert.match(strings, />Contas bloqueadas</, 'the second line of the chart has its own column');
  const byDay = charts(book).find((xml) => xml.includes('Falhas por dia (UTC)'));
  assert.equal((byDay.match(/<c:ser>/g) || []).length, 2, 'and its own series in the chart');
  assert.match(byDay, /<c:legend>/, 'two series need a legend to tell them apart');
  assert.ok(charts(book).filter((xml) => !xml.includes('Falhas por dia')).every((xml) => (xml.match(/<c:ser>/g) || []).length === 1));
  // What is neither a table nor a chart on the screen: the areas in the summary of its own file…
  assert.match(strings, />Pontuação por área</);
  assert.doesNotMatch(strings, BROKEN);
  // …with the paths and the coverage, which have no button of their own. The sign-ins have one, and a file of theirs.
  const own = sheets(book);
  for (const sheet of ['Dados', 'Ataque e defesa · Caminhos', 'Ataque e defesa · MITRE']) assert.ok(own.includes(sheet), sheet + ' in ' + own.join(', '));
  assert.ok(!own.includes('Entradas · Endereços'));
  // …and, in the file of several reports, a sheet for the paths and one for the coverage beside the controls.
  const whole = await executive(portal, [['posture', panel]]);
  assert.match(whole['xl/sharedStrings.xml'].toString(), /Consulte as limitações desta coleta/, 'an unread source must be signalled in the executive summary');
  for (const sheet of ['Ataque e defesa · Controles', 'Ataque e defesa · Caminhos', 'Ataque e defesa · MITRE', 'Entradas · Endereços']) assert.ok(sheets(whole).includes(sheet), sheet + ' in ' + sheets(whole).join(', '));
  assert.doesNotMatch(whole['xl/sharedStrings.xml'].toString(), BROKEN);
});

test('the workbooks of the incidents and of the service health have what their screens list', async () => {
  let { panel } = await open('defender');
  let book = await files(panel), strings = book['xl/sharedStrings.xml'].toString();
  assert.match(strings, />Técnicas do MITRE ATT&amp;CK mais vistas</);
  assert.ok(charts(book).every((xml) => (xml.match(/<c:ser>/g) || []).length === 1 && !/<c:legend>/.test(xml) || xml.includes('doughnutChart')), 'one line, no legend');
  let portal;
  ({ portal, panel } = await open('health'));
  // The one button of the screen is the one of the notices: its file has the services and the settings too.
  const own = sheets(await files(panel));
  for (const sheet of ['Dados', 'Serviços · Estado', 'Serviços · Windows', 'Serviços · SharePoint']) assert.ok(own.includes(sheet), sheet + ' in ' + own.join(', '));
  book = await executive(portal, [['health', panel]]);
  const names = sheets(book);
  for (const sheet of ['Serviços · Avisos', 'Serviços · Estado', 'Serviços · Windows', 'Serviços · SharePoint']) assert.ok(names.includes(sheet), sheet + ' in ' + names.join(', '));
  assert.doesNotMatch(book['xl/sharedStrings.xml'].toString(), BROKEN);
});

test('the executive workbook names the sheets of these three reports', () => {
  const portal = boot();
  assert.deepEqual(['posture', 'defender', 'health'].map((id) => portal.SHEET_NAMES[id]), ['Ataque e defesa', 'Incidentes e alertas', 'Saúde dos serviços']);
});
