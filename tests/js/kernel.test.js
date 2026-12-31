/** What every screen shares: the workbook, the table, the wait for a report, the shell and the notices. */
'use strict';
const real = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms = 0, ...args) => real(fn, ms > 50 ? ms / 200 : ms, ...args); // a pause of 2 s takes 10 ms
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, account, text, answer, unzip, dictionary } = require('./portal.js');

const wait = (ms = 0) => new Promise((resolve) => real(resolve, ms));
const until = async (check, what) => { for (let i = 0; i < 900; i++) { if (check()) return; await wait(10); } throw new Error('never happened: ' + what); };
const button = (scope, label) => scope.querySelectorAll('button').find((b) => text(b).startsWith(label));
const names = (table) => table.querySelectorAll('tbody tr').map((tr) => text(tr.children[0]));
const put = (portal, options) => { const table = portal.DataTable({ name: 'sample', ...options }); portal.root.replaceChildren(table); return table; };
const press = (portal, el, key) => { const e = new portal.Event('keydown', { key, bubbles: true }); el.dispatchEvent(e); return e; };

/** The files of the workbook a list of sections becomes. */
async function workbook(portal, sections) {
  globalThis.__blobs.length = 0;
  await portal.buildWorkbook(sections, { title: 'Relatório', file: 'relatorio.xlsx', scope: '' });
  const files = unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()));
  return {
    strings: [...files['xl/sharedStrings.xml'].toString().matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]),
    styles: files['xl/styles.xml'].toString(),
    sheets: Object.keys(files).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).map((name) => files[name].toString()),
  };
}

test('the summary of one report has every indicator of its screen, and the executive one the eight a screen names', async () => {
  const portal = boot();
  const kpis = Array.from({ length: 22 }, (_, i) => ({ label: 'Indicador ' + (i + 1), value: i + 1, brief: i >= 14 }));
  const section = (list) => ({ title: 'Licenciamento', short: 'Licenças', kpis: list, tables: [] });
  const other = { title: 'Domínios', short: 'Domínios', kpis: [{ label: 'Total', value: 3 }], tables: [] };
  const labels = (book) => book.strings.filter((s) => /^Indicador \d+$/.test(s));
  // One report: its own file has room for every card of the screen (a licensing screen with prices has 21).
  assert.equal(labels(await workbook(portal, [section(kpis)])).length, 22);
  // Several reports: eight cards each. The screen says which ones a decision needs…
  assert.deepEqual(labels(await workbook(portal, [section(kpis), other])), ['Indicador 15', 'Indicador 16', 'Indicador 17', 'Indicador 18', 'Indicador 19', 'Indicador 20', 'Indicador 21', 'Indicador 22']);
  // …and where it says nothing they are the first eight, as before.
  const plain = kpis.map(({ label, value }) => ({ label, value }));
  assert.deepEqual(labels(await workbook(portal, [section(plain), other])), plain.slice(0, 8).map((k) => k.label));
});

test('on paper each area of the summary starts on a page that can hold it, and no chart or card is cut in two', async () => {
  const portal = boot();
  const bar = (title) => ({ title, items: [['Ativas', 6], ['Desativadas', 4]], total: 10, opts: { kind: 'donut' } });
  const section = (i, bars) => ({ title: 'Área ' + i, short: 'Área ' + i, subtitle: 'O que esta área mostra.', tables: [], bars: bars.map(bar),
    kpis: Array.from({ length: 8 }, (_, n) => ({ label: 'Indicador ' + n, value: n })), insights: [{ text: 'Uma recomendação.', tone: 'warn' }] });
  globalThis.__blobs.length = 0;
  await portal.buildWorkbook([section(1, ['a', 'b']), section(2, ['a']), section(3, ['a', 'b']), section(4, []), section(5, ['a', 'b'])], { title: 'Relatório', file: 'r.xlsx', scope: '', exec: true });
  const files = unzip(Buffer.from(await globalThis.__blobs[0].arrayBuffer()));
  const summary = files['xl/worksheets/sheet2.xml'].toString(), drawing = files['xl/drawings/drawing1.xml'].toString();
  // The order the format asks for: Excel repairs a file that has it otherwise.
  assert.match(summary, /<pageSetup [^>]*orientation="portrait"[^>]*\/><headerFooter>.*<\/headerFooter><rowBreaks .*<\/rowBreaks><drawing /);
  const breaks = [...summary.matchAll(/<brk id="(\d+)"/g)].map((m) => +m[1]);
  assert.ok(breaks.length >= 2, 'pages: ' + breaks);
  const heights = new Map([...summary.matchAll(/<row r="(\d+)"(?: ht="([\d.]+)")?/g)].map((m) => [+m[1] - 1, +(m[2] || 15)]));
  const last = Math.max(...heights.keys()), tall = (from, to) => { let sum = 0; for (let r = from; r < to; r++) sum += heights.get(r) ?? 15; return sum; };
  [0, ...breaks].forEach((from, i) => assert.ok(tall(from, breaks[i] ?? last) <= 1080, `page ${i + 1} has ${tall(from, breaks[i] ?? last)} points`));
  const charts = [...drawing.matchAll(/<xdr:from>.*?<xdr:row>(\d+)<\/xdr:row>.*?<xdr:to>.*?<xdr:row>(\d+)<\/xdr:row>/g)].map((m) => [+m[1], +m[2]]);
  assert.equal(charts.length, 7);
  for (const [from, to] of charts) assert.ok(!breaks.some((b) => b > from && b < to), `chart ${from}–${to} cut by ${breaks}`);
  const cards = [...summary.matchAll(/<row r="(\d+)" ht="24"[^>]*>/g)].map((m) => +m[1] - 1);
  assert.equal(cards.length, 10, 'two lines of cards in each area');
  for (const row of cards) assert.ok(!breaks.some((b) => b > row && b < row + 4), 'cards of row ' + row);
});

test('the summary keeps an area that scored zero, and a share only where there is a whole', async () => {
  const portal = boot();
  const section = (bars) => ({ title: 'Ataque e defesa', short: 'Ataque e defesa', kpis: [], tables: [], bars });
  const scores = await workbook(portal, [section([{ title: 'Pontuação por área', items: [['Identidade', 31], ['Aplicativos', 0]], total: 0, opts: { kind: 'score' } }])]);
  assert.ok(scores.strings.includes('Aplicativos') && scores.strings.includes('Pontuação (0–100)'));
  assert.ok(!scores.strings.includes('%'), 'points are not a share of anything');
  const sizes = await workbook(portal, [section([{ title: 'Uso', items: [['OneDrive', 1073741824], ['SharePoint', 3221225472]], total: 4294967296, opts: { fmt: portal.bytes } }])]);
  assert.ok(sizes.strings.includes('%') && sizes.sheets.some((xml) => /<v>0\.25<\/v>/.test(xml)), 'sizes with a total have their share');
});

test('a number nobody could read has no colour: neither good news nor bad, on the screen and in the workbook', () => {
  const portal = boot();
  const panel = portal.J.h('section', { class: 'panel', 'data-report': 'health' }, portal.kpis([
    { label: 'Com degradação', value: null, cls: 'ok' }, { label: 'Incidentes em aberto', value: undefined, cls: 'danger' }, { label: 'Tokens', value: NaN, some: 'warn' },
    { label: 'Avisos', value: 0, cls: 'ok' }, { label: 'Serviços', value: 3, some: 'warn' },
  ]));
  assert.deepEqual(panel.querySelectorAll('.kpi').map((k) => k.className.trim()), ['kpi unavailable', 'kpi unavailable', 'kpi unavailable', 'kpi ok', 'kpi warn']);
  assert.deepEqual(portal.harvestPanel(panel).kpis.map((k) => k.cls || ''), ['', '', '', 'ok', 'warn'], 'the workbook painted the dash in green');
});

test('a value the screen writes itself, as money or a size, stays whole and says how long it is', () => {
  const portal = boot();
  const box = portal.kpis([{ label: 'Custo mensal estimado', value: 18100, format: () => 'R$\u00a018.100,00' }, { label: 'Lugares', value: 79 }, { label: 'Custo ocioso', value: null, format: () => 'R$\u00a00,00' }]);
  const [money, seats, missing] = box.querySelectorAll('.kpi').map((k) => k.querySelector('.v'));
  // The sheet fits the text to the card by its length: it never breaks in the middle of the number.
  assert.ok(money.classList.contains('fmt'));
  assert.equal(money.style.getPropertyValue('--len'), '12');
  assert.equal(money.textContent, 'R$\u00a018.100,00', 'with the space that does not break between the currency and the number');
  assert.equal(money.getAttribute('title'), 'R$\u00a018.100,00', 'cut by a very narrow card, the whole value is still one pointer away');
  assert.ok(!seats.classList.contains('fmt') && !seats.getAttribute('title'));
  assert.ok(!missing.classList.contains('fmt'));
  assert.equal(text(missing), '—');
});

test('the workbook writes the main indicator as the screen shows it', async () => {
  const portal = boot();
  const section = (ring) => ({ title: 'Licenciamento', short: 'Licenças', ring, kpis: [], tables: [] });
  // More licences assigned than bought: the screen says 112%, and so does the sheet.
  let book = await workbook(portal, [section({ pct: 112, pctText: '112%', label: 'Licenças atribuídas', caption: '', tone: 'danger' })]);
  assert.ok(book.strings.includes('112%'), book.strings.join(' | '));
  // A score that is not a percentage keeps its own text.
  book = await workbook(portal, [section({ pct: 64, pctText: '64 / 100', label: 'Pontuação', caption: '', tone: 'warn' })]);
  assert.ok(book.strings.includes('64 / 100'));
  book = await workbook(portal, [section({ pct: 85, label: 'Cobertura', caption: '', tone: 'ok' })]);
  assert.ok(book.strings.includes('85%'));
});

test('the workbook keeps whole percentages whole, "never" empty and the note of a number', async () => {
  const portal = boot();
  const table = (rows) => ({ rows, name: 'uso', columns: [{ key: 'displayName', label: 'Nome' }, { key: 'share', label: '% de uso' }, { key: 'last', label: 'Último acesso' }] });
  const whole = await workbook(portal, [{ title: 'Uso', short: 'Uso', kpis: [{ label: 'Custo mensal estimado', value: 1200, note: 'preços informados em 3 produtos' }], tables: [table([
    { displayName: 'Ana', share: 50, last: '0001-01-01T00:00:00Z' }, { displayName: 'Beto', share: 25, last: '2026-12-01T10:00:00Z' },
  ])] }]);
  assert.match(whole.styles, /<xf numFmtId="9" /, 'the percentage format of Excel itself: 50%');
  assert.doesNotMatch(whole.styles, /formatCode="0\.##%"/, 'Excel shows "50,%" with that mask');
  assert.ok(!whole.sheets.some((xml) => /<v>-\d/.test(xml)), 'the year 1 is not a date of the sheet');
  assert.ok(whole.strings.includes('preços informados em 3 produtos'), 'the note under a number goes with it');
  assert.ok(whole.strings.includes('Fuso horário das datas'), 'the sheet says which clock its dates follow');
  const broken = await workbook(portal, [{ title: 'Uso', short: 'Uso', kpis: [], tables: [table([{ displayName: 'Ana', share: 12.5, last: null }])] }]);
  assert.match(broken.styles, /formatCode="0\.0#%"/);
});

test('the workbook keeps the newest days of a score: all that Microsoft holds in its report, a month in the executive file', async () => {
  const portal = boot();
  const days = Array.from({ length: 120 }, (_, i) => ['dia ' + (i + 1), 40 + (i % 50)]);
  const section = (title) => ({ title, short: title, kpis: [], tables: [], bars: [{ title: 'Evolução da pontuação', items: days, total: null, opts: { kind: 'scoreHistory' } }] });
  const own = await workbook(portal, [section('Secure Score')]);
  assert.ok(own.strings.includes('dia 120') && own.strings.includes('dia 31'), 'ninety days, the newest ones');
  assert.ok(!own.strings.includes('dia 30'));
  const executive = await workbook(portal, [section('Secure Score'), section('Identity Score')]);
  assert.ok(executive.strings.includes('dia 120') && executive.strings.includes('dia 90'), 'a month, the newest one');
  assert.ok(!executive.strings.includes('dia 89'));
});

test('a date Microsoft never filled sorts with the empty ones', () => {
  const portal = boot();
  const table = put(portal, {
    rows: [{ displayName: 'Ana', last: '0001-01-01T00:00:00Z' }, { displayName: 'Beto', last: '2026-01-05T10:00:00Z' }, { displayName: 'Caio', last: null }, { displayName: 'Duda', last: '2025-01-05T10:00:00Z' }],
    columns: [{ key: 'displayName', label: 'Nome' }, { key: 'last', label: 'Último acesso' }],
  });
  button(table, 'Último acesso').click();
  assert.deepEqual(names(table).slice(0, 2), ['Duda', 'Beto']);
  assert.deepEqual(names(table).slice(2).sort(), ['Ana', 'Caio']);
  button(table, 'Último acesso').click();
  assert.deepEqual(names(table).slice(0, 2), ['Beto', 'Duda']);
  assert.deepEqual(names(table).slice(2).sort(), ['Ana', 'Caio']);
});

test('a name that begins like the year 1 is a name: it is exported and sorted as text', async () => {
  const portal = boot();
  const rows = [{ displayName: 'Beto', department: '0002-FILIAL' }, { displayName: '0001-NB-FINANCEIRO', department: '0001-MATRIZ' }, { displayName: 'Ana', department: '' }];
  const columns = [{ key: 'displayName', label: 'Nome' }, { key: 'department', label: 'Departamento' }];
  const book = await workbook(portal, [{ title: 'Uso', short: 'Uso', kpis: [], tables: [{ rows, name: 'uso', columns }] }]);
  assert.ok(book.strings.includes('0001-NB-FINANCEIRO'), 'the name of the device reaches the sheet');
  assert.ok(book.strings.includes('0001-MATRIZ'), 'and so does the department');
  // The text file follows the same rule: the name goes, the day Microsoft writes for "never" does not.
  globalThis.__blobs.length = 0;
  await portal.exportCsv([{ displayName: '0001-NB-FINANCEIRO', last: '0001-01-01T00:00:00Z' }, { displayName: 'Ana', last: '2026-12-01T10:00:00Z' }], [{ key: 'displayName', label: 'Nome' }, { key: 'last', label: 'Último acesso' }], 'uso');
  assert.deepEqual((await globalThis.__blobs[0].text()).replace('\ufeff', '').split('\r\n'), ['"Nome";"Último acesso"', '"0001-NB-FINANCEIRO";""', '"Ana";"2026-12-01T10:00:00Z"']);
  const table = put(portal, { rows, columns });
  button(table, 'Departamento').click();
  assert.deepEqual(names(table), ['0001-NB-FINANCEIRO', 'Beto', 'Ana'], 'only the row without a department goes last');
});

test('another page of the table does not filter the rows again', () => {
  const portal = boot();
  let asked = 0;
  const table = put(portal, {
    rows: Array.from({ length: 120 }, (_, i) => ({ displayName: 'Pessoa ' + String(i).padStart(3, '0'), off: i % 2 === 0 })),
    columns: [{ key: 'displayName', label: 'Nome' }], pageSize: 25,
    filters: [{ id: 'off', label: 'Desabilitados', default: true, fn: (r) => { asked++; return r.off; } }],
  });
  assert.equal(names(table)[0], 'Pessoa 000');
  asked = 0;
  button(table, 'Próxima').click();
  assert.equal(asked, 0);
  assert.equal(names(table)[0], 'Pessoa 050');
  button(table, 'Nome').click(); // a new order starts from all the rows again, on the first page
  assert.ok(asked > 0);
  assert.equal(names(table)[0], 'Pessoa 000');
});

test('Enter or Space opens a row, and a key on a control inside it belongs to the control', () => {
  const portal = boot();
  const opened = [];
  const table = put(portal, {
    rows: [{ displayName: 'Ana' }, { displayName: 'Beto' }],
    columns: [{ key: 'displayName', label: 'Nome' }, { key: 'act', label: 'Ação', render: () => portal.J.h('button', { type: 'button' }, 'Copiar') }],
    onRowClick: (row) => opened.push(row.displayName),
  });
  const [first, second] = table.querySelectorAll('tbody tr');
  assert.equal(first.getAttribute('aria-haspopup'), 'dialog');
  press(portal, first, 'Enter');
  assert.equal(press(portal, second, ' ').defaultPrevented, true, 'Space must not scroll the page');
  assert.deepEqual(opened, ['Ana', 'Beto']);
  press(portal, first.querySelector('button'), 'Enter');
  press(portal, first.querySelector('button'), ' ');
  assert.deepEqual(opened, ['Ana', 'Beto']);
});

test('a filter whose value no row has any more is dropped when the language changes', async () => {
  const replies = { '/me': account(), 'en.json?ver=test': dictionary('en'), 'tenant/logo': { source: 'initials' } };
  const portal = boot({ config: { authenticated: true }, fetch: async (url) => answer(200, replies[Object.keys(replies).find((k) => url.endsWith(k))]) });
  // The view writes the kind of each row in the language of the screen, as some reports do.
  portal.views.identity = () => portal.DataTable({
    name: 'kinds', rows: ['Ana', 'Beto', 'Caio'].map((displayName, i) => ({ displayName, kind: portal.J.t(i ? 'Sim' : 'Não'), plan: i ? 'E5' : 'E3' })),
    columns: [{ key: 'displayName', label: 'Nome' }, { key: 'kind', label: 'Tipo' }, { key: 'plan', label: 'Plano' }],
    facets: [{ key: 'kind', label: 'Tipo' }, { key: 'plan', label: 'Plano' }],
  });
  await until(() => portal.root.querySelector('.app-content'), 'the shell');
  portal.App.go('identity');
  const table = () => portal.root.querySelector('.dt');
  const choose = (value) => {
    const select = table().querySelectorAll('select').find((s) => s.querySelectorAll('option').some((o) => o.getAttribute('value') === '=' + value));
    select.value = '=' + value;
    select.dispatchEvent(new portal.Event('change', { bubbles: true }));
  };
  table().setMatch('kind', 'Sim', 'Sim'); // what a number of the screen does when it is clicked
  assert.deepEqual(names(table()), ['Beto', 'Caio']);
  await portal.J.setLang('en');
  await until(() => names(table()).length === 3, 'every row back on the screen after the number');
  choose('No'); // what the reader does in the list of values
  assert.deepEqual(names(table()), ['Ana']);
  await portal.J.setLang('pt-BR');
  await until(() => names(table()).length === 3, 'every row back on the screen after the list');
  // A value that is written the same way in the other language still exists there: it stays chosen.
  const heading = () => text(table().querySelector('thead'));
  assert.match(heading(), /Nome/);
  choose('E5');
  assert.deepEqual(names(table()), ['Beto', 'Caio']);
  await portal.J.setLang('en');
  await until(() => /Name/.test(heading()), 'the table drawn again in English');
  assert.deepEqual(names(table()), ['Beto', 'Caio']);
  // The name of such a filter is a text of the screen when the caller says so: it follows the language.
  const chip = () => text(table().querySelector('.chip.match'));
  table().setMatch('plan', 'E3', () => portal.J.t('Sem licença'));
  assert.deepEqual(names(table()), ['Ana']);
  assert.match(chip(), /^Unlicensed/);
  await portal.J.setLang('pt-BR');
  await until(() => /Nome/.test(heading()), 'the table drawn again in Portuguese');
  assert.deepEqual(names(table()), ['Ana']);
  assert.match(chip(), /^Sem licença/, 'the filter is named in the language of the screen');
  assert.match(table().querySelector('.chip.match').getAttribute('aria-label'), /: Sem licença$/);
});

test('a full queue offers the list of the reports, and a 401 of the service asks for no new sign-in', () => {
  const portal = boot();
  const went = [];
  portal.App.go = (view) => went.push(view);
  const full = portal.reportNotice('domains', { kind: 'explained', status: 429, code: 'job_capacity' }, 'Há várias consultas em andamento. Aguarde a conclusão e tente novamente.').content;
  assert.match(text(full), /Há várias consultas em andamento/);
  button(full, 'Abrir Meus relatórios').click();
  assert.deepEqual(went, ['activity']);
  const other = portal.reportNotice('domains', { kind: 'explained', status: 400 }, 'Outro texto do portal.').content;
  assert.equal(button(other, 'Abrir Meus relatórios'), undefined, 'only the limit of reports leads to the list');
  const refused = portal.reportNotice('domains', { kind: 'authorization', status: 401, code: 'Unauthorized' }, '');
  assert.match(text(refused.content), /Leitura não autorizada pelo serviço da Microsoft/);
  assert.match(text(refused.content), /entrar de novo não muda a resposta/);
  assert.match(text(refused.content), /HTTP 401/);
});

test('a long session forgets its oldest detail reports, never the screens it opened first', () => {
  const portal = boot();
  portal.rememberReport('overview{}', { n: 0 });
  portal.rememberReport('licensing{}', { n: 0 });
  const detail = (i) => 'device_compliance' + JSON.stringify({ id: 'd' + i });
  for (let i = 1; i <= 78; i++) portal.rememberReport(detail(i), { n: i });
  assert.equal(Object.keys(portal.App.cache).length, 80);
  portal.rememberReport(detail(1), { n: 'again' }); // opened again: it is the newest now
  portal.rememberReport(detail(79), { n: 79 });
  portal.rememberReport(detail(80), { n: 80 });
  assert.equal(Object.keys(portal.App.cache).length, 80, 'the session keeps a bounded number of reports');
  assert.ok(portal.App.cache['overview{}'] && portal.App.cache['licensing{}'], 'the screens opened first are still there');
  assert.equal(portal.App.cache[detail(1)]?.n, 'again', 'a report read again is not the oldest');
  assert.ok(!portal.App.cache[detail(2)] && !portal.App.cache[detail(3)], 'the oldest details went');
  assert.ok(portal.App.cache[detail(4)] && portal.App.cache[detail(80)]);
});

test('an answer kept for more than an hour says its age, and a new one does not', async () => {
  const minutes = (n) => new Date(Date.now() - n * 60000).toISOString();
  const status = async (generated) => {
    const portal = boot();
    portal.rememberReport('domains{}', { rows: [], _meta: { generated_at: generated } });
    const panel = portal.reportPanel('domains', {}, 'Domínios', () => portal.J.h('p', null, 'corpo'));
    portal.root.replaceChildren(panel);
    await until(() => !panel.classList.contains('loading') && panel.querySelector('.rp-status'), 'the report is drawn');
    await until(() => /Gerado/.test(text(panel.querySelector('.rp-status'))), 'the date is there');
    return panel.querySelector('.rp-status');
  };
  const recent = await status(minutes(20)), old = await status(minutes(3 * 60 + 10));
  assert.match(text(recent), /^Gerado em [\d/]+,? [\d:]+$/);
  assert.ok(!recent.classList.contains('old'));
  assert.match(text(old), /^Gerado em [\d/]+,? [\d:]+, há mais de 3 h$/);
  assert.ok(old.classList.contains('old'));
  assert.match(text(await status(minutes(75))), /há mais de 1 h$/);
});

test('"resumes at" is only promised when the server is really waiting', async () => {
  const seen = [];
  const steps = [
    { status: 'pending', progress: 0, total: 2, retryAfter: 2 }, // another request is still running this step
    { status: 'pending', progress: 1, total: 2, retryAfter: 2, waitReason: 'throttled' }, // Microsoft asked for a pause
    { status: 'done', progress: 2, total: 2 },
  ];
  let at = 0;
  const portal = boot({
    fetch: async (url) => {
      const route = String(url).split('/j365tp/v1/')[1];
      if (route.endsWith('/run')) return answer(200, { job_id: 'j-1', type: 'domains', message: 'Lendo…', ...steps[++at] });
      if (route.endsWith('/result')) return answer(200, { rows: [], _meta: {} });
      return answer(200, { discarded: true });
    },
  });
  await portal.followJob({ job_id: 'j-1', type: 'domains', message: 'Lendo…', ...steps[0] }, (job) => seen.push([job.progress, job.status, !!job.resumeAt]));
  assert.deepEqual(seen.filter(([, status]) => status === 'pending'), [[0, 'pending', false], [1, 'pending', true]]);
});

test('the executive workbook is not offered for a report that waits for a permission, and closing gives it up', async () => {
  const portal = boot();
  portal.App.me.permissions = { state: 'partial', blocked: ['mfa', 'devices'] };
  let asked = 0, release;
  portal.views.identity = () => { asked++; const panel = portal.J.h('div', { class: 'panel rp', 'data-report': 'identity' }); portal.App.harvesting?.push(new Promise((done) => { release = done; })); return panel; };
  portal.views.licensing = () => { asked++; return portal.J.h('div', { class: 'panel rp', 'data-report': 'licensing' }); };
  portal.views.overview = () => { asked++; return portal.J.h('div', { class: 'panel rp', 'data-report': 'overview' }); };
  await portal.renderShell(true);
  button(portal.root, 'Excel executivo').click();
  const dialog = portal.document.querySelector('.dlg');
  const box = (id) => dialog.querySelectorAll('input[type="checkbox"]').find((cb) => cb.value === id);
  assert.equal(box('mfa').disabled, true);
  assert.equal(box('devices').disabled, true);
  // A screen that needs a report whose permission is pending is as locked here as it is in the menu.
  for (const [id, , requires] of portal.NAV.flatMap((group) => group.items)) {
    if (box(id) && [].concat(requires || []).some((need) => ['mfa', 'devices'].includes(need))) assert.equal(box(id).disabled, true, id);
  }
  for (const cb of dialog.querySelectorAll('input[type="checkbox"]')) cb.checked = ['overview', 'identity', 'licensing'].includes(cb.value) && !cb.disabled;
  globalThis.__blobs.length = 0;
  asked = 0;
  button(dialog, 'Gerar Excel executivo').click();
  await until(() => release, 'the first report being read');
  const before = asked;
  portal.J.closeDialogs();
  release();
  await wait(150);
  assert.equal(asked, before, 'no report is asked for after the dialog was closed');
  assert.equal(globalThis.__blobs.length, 0, 'and no file arrives later');
});

test('an executive workbook whose dialog is closed while the file is put together is not downloaded', async () => {
  let portal = null, closed = false;
  // The logo is the last thing fetched before the sheets are written: the dialog goes away at that moment.
  portal = boot({ config: { iconUrl: 'https://portal.example/icon.png' }, fetch: async (url) => {
    if (String(url).includes('icon.png')) { closed = true; portal.J.closeDialogs(); return { ok: false }; }
    throw new TypeError('Failed to fetch');
  } });
  portal.views.licensing = () => portal.J.h('div', { class: 'panel rp', 'data-report': 'licensing' });
  await portal.renderShell(true);
  button(portal.root, 'Excel executivo').click();
  const dialog = portal.document.querySelector('.dlg');
  for (const cb of dialog.querySelectorAll('input[type="checkbox"]')) cb.checked = cb.value === 'licensing';
  globalThis.__blobs.length = 0;
  button(dialog, 'Gerar Excel executivo').click();
  await until(() => closed, 'the logo being asked for');
  await wait(200);
  assert.equal(globalThis.__blobs.length, 0, 'the person gave the file up: nothing reaches the downloads');
});

test('the shell names the page, lets the keyboard skip the menu and opens the menu where it fits', async () => {
  const portal = boot();
  portal.views.overview = () => portal.J.h('div', { class: 'panel' }, 'Visão');
  portal.views.identity = () => portal.J.h('div', { class: 'panel' }, 'Usuários');
  await portal.renderShell(true);
  const root = portal.root;
  assert.equal(root.classList.contains('nav-collapsed'), false, 'a wide screen starts with its menu');
  assert.equal(root.querySelector('.app-side, nav, aside').hidden, false);
  const skip = root.querySelector('a.skip-link');
  assert.equal(text(skip), 'Ir para o conteúdo');
  assert.equal(skip.getAttribute('href'), '#' + root.querySelector('.app-content').id);
  portal.App.go('identity');
  assert.equal(root.querySelectorAll('h1').length, 1);
  assert.match(text(root.querySelector('h1')), /^Usuários — Contoso$/);
  assert.match(portal.document.title, /^Usuários · Contoso/);
  portal.App.go('overview');
  assert.match(portal.document.title, /^Visão geral · Contoso/);
  // The entry that is left in the history keeps its own title: the new one is written after the address changes.
  const left = [], push = globalThis.history.pushState;
  globalThis.history.pushState = (...args) => { left.push(portal.document.title); return push(...args); };
  try { portal.App.go('identity'); } finally { globalThis.history.pushState = push; }
  assert.match(left[0], /^Visão geral · Contoso/, 'the title of the page being left was not replaced before the address changed');
  assert.equal(portal.document.title, 'Usuários · Contoso · Jornada 365');
  // A tenant that came without a name is not called by the name of the product, which the title of the page already carries.
  Object.assign(portal.App.me.tenant, { name: '', domain: '' });
  portal.App.go('overview');
  assert.equal(portal.document.title, 'Visão geral · Jornada 365');
  // The session ended in place: the tab does not go on naming a screen and an organization.
  portal.renderLanding('Sua sessão expirou. Entre novamente.');
  assert.equal(portal.document.title, 'Jornada 365 · Raio-X do seu tenant Microsoft 365');
});

test('only who can update the application of the tenant is offered to do it', async () => {
  const shell = async (can) => {
    const portal = boot({ config: { tenancy: 'per_tenant' } });
    portal.views.overview = () => portal.J.h('div');
    portal.App.me.user.can = can;
    portal.App.me.permissions = { mode: 'per_tenant', state: 'partial', missing: ['AuditLog.Read.All'], blocked: ['mfa'], approveUrl: 'https://portal.example/?update=1' };
    await portal.renderShell(true);
    return [...portal.root.querySelectorAll('.app-main > .alert button, .app-main > .alert a, .perm-banner button, .perm-banner a')].map(text);
  };
  assert.ok(!(await shell({})).includes('Atualizar o aplicativo'));
  assert.ok((await shell({ updateTenantApp: true })).includes('Atualizar o aplicativo'));
});

test('an action that waits for an approval offers to update the application only to who can', () => {
  const offered = (can) => {
    const portal = boot({ config: { tenancy: 'per_tenant' } });
    portal.App.me.user.can = can;
    portal.Actions.explain('act_sync', { code: 'consent_needed', approve: 'https://portal.example/?connect=1', message: 'Falta uma aprovação.' });
    const dialog = portal.document.querySelector('.dlg');
    // The link to send to an administrator is there for everybody.
    assert.ok(button(dialog, 'Copiar link'));
    return !!button(dialog, 'Atualizar o aplicativo');
  };
  assert.equal(offered({}), false);
  assert.equal(offered({ updateTenantApp: true }), true);
});

test('whoever may not run an action reads the reason that is theirs', () => {
  const said = (action, access = {}, lang = 'pt-BR') => {
    const portal = boot({ lang });
    portal.App.me.actions = { intune: { enabled: true, allowed: false, mode: 'roles', roles: ['Global Administrator', 'Intune Administrator'], rbac: [], byRole: false, authorized: 0, ...action } };
    Object.assign(portal.App.me.user.access, access);
    const box = portal.Actions.gate('intune', 'Executar ações remotas');
    return [box ? text(box) : null, portal.Actions.reason('intune')];
  };
  const [gate, reason] = said({});
  assert.match(gate, /Executar ações remotas requer Global Administrator ou Intune Administrator/);
  assert.equal(reason, 'Requer Global Administrator, Intune Administrator (atribuição ativa).');
  // A profile that leaves the actions out: no role would help, and the way is to ask who manages the list.
  const listed = { via: 'list', full: false, areas: ['devices'], actions: false, audit: false, until: '' };
  const [profile, brief] = said({}, listed);
  assert.equal(profile, 'O seu acesso adicional a este portal não inclui ações. Um Global Administrator ou Privileged Role Administrator pode incluí-las em Configurações → Acesso adicional ao portal.');
  assert.equal(brief, 'O seu acesso adicional não inclui ações.');
  // Turned off for everybody: that comes first, whoever asks.
  assert.match(said({ mode: 'off' }, listed)[0], /Ações desativadas neste tenant/);
  assert.equal(said({ mode: 'off' }, listed)[1], 'Ações desativadas neste tenant.');
  assert.equal(said({ enabled: false }, listed)[1], 'Ações desativadas neste portal.');
  assert.deepEqual(said({ allowed: true, byRole: true }), [null, '']);
  const dict = dictionary('en');
  assert.deepEqual(said({}, listed, 'en'), [dict[profile], dict[brief]]);
});

test('application refusals point to the reader instead of blaming the user or updating the SPA', () => {
  const portal = boot({ config: { tenancy: 'per_tenant' } });
  portal.App.me.permissions = { mode: 'per_tenant', applicationReports: ['mfa'], approveUrl: '/connect' };
  portal.App.me.user.roles = [{ name: 'Helpdesk Administrator' }];
  for (const kind of ['access', 'consent']) {
    const notice = text(portal.reportNotice('mfa', { kind, status: 403 }, '').content);
    assert.match(notice, /consentimento do aplicativo de leitura/);
    assert.doesNotMatch(notice, /é a causa provável|Atualizar o aplicativo|Funções do Microsoft Entra/);
  }
});

test('a refusal names the Entra roles that read the report, and says when the signed-in role is not one of them', () => {
  const portal = boot({ config: { tenancy: 'per_tenant' } });
  const notice = (type, roles, issue = { kind: 'access', status: 403 }) => {
    portal.App.me.user.roles = roles.map((name) => ({ name }));
    return text(portal.reportNotice(type, issue, '').content);
  };
  const helpdesk = notice('mfa', ['Helpdesk Administrator']);
  assert.match(helpdesk, /Funções do Microsoft Entra que leem este relatório: Global Administrator, Reports Reader, Global Reader, Security Reader, Security Administrator, Security Operator, Application Administrator, Cloud Application Administrator\./);
  assert.match(helpdesk, /A sua conta entrou com Helpdesk Administrator, que não está nessa lista/);
  assert.doesNotMatch(notice('mfa', ['Security Reader']), /A sua conta entrou com/);
  assert.doesNotMatch(notice('ca', ['Global Administrator']), /A sua conta entrou com/);
  // The article of the report itself names three more roles that read it: none of them is called the cause.
  for (const name of ['Security Operator', 'Application Administrator', 'Cloud Application Administrator']) assert.doesNotMatch(notice('mfa', [name]), /A sua conta entrou com/, name);
  // A role is known by the template id of Microsoft, whatever name the directory gave it.
  const byId = (type, roles) => { portal.App.me.user.roles = roles; return text(portal.reportNotice(type, { kind: 'access', status: 403 }, '').content); };
  assert.doesNotMatch(byId('mfa', [{ id: '5d6b6bb7-de71-4623-b4af-96380a352509', name: 'Leitor de segurança' }]), /A sua conta entrou com/);
  assert.match(byId('mfa', [{ id: '729827e3-9c14-49f7-bb1b-9608f156bbb8', name: 'Security Reader' }]), /A sua conta entrou com Security Reader/, 'the id says which role it is, not a name that looks like another');
  // The session keeps eight roles of a person: with eight on the list, the one that reads the report may be the ninth.
  const some = (n) => Array.from({ length: n }, (_, i) => 'Role ' + (i + 1));
  assert.match(notice('mfa', some(7)), /A sua conta entrou com Role 1, /);
  assert.doesNotMatch(notice('mfa', some(8)), /A sua conta entrou com/);
  assert.match(notice('ca', ['User Administrator']), /Conditional Access Administrator/);
  // A part of a report can be another read with other roles, and a missing licence is not a matter of role.
  assert.doesNotMatch(notice('mfa', ['Helpdesk Administrator'], { kind: 'access', status: 403, section: 'Métodos por usuário' }), /Funções do Microsoft Entra/);
  assert.doesNotMatch(notice('ca', ['User Administrator'], { kind: 'license', status: 403 }), /Funções do Microsoft Entra/);
  assert.doesNotMatch(notice('domains', ['Helpdesk Administrator']), /Funções do Microsoft Entra/);
  // A refusal that names no license is told by the role first; the plan the feature needs comes after it.
  const refused = notice('ca', ['User Administrator']);
  assert.ok(refused.indexOf('Funções do Microsoft Entra') < refused.indexOf('O Acesso Condicional requer Entra ID P1'), 'the role before the plan');
  assert.ok(refused.indexOf('A sua conta entrou com User Administrator') < refused.indexOf('O Acesso Condicional requer Entra ID P1'), 'the likely cause before the plan');
  const unlicensed = notice('ca', ['User Administrator'], { kind: 'license', status: 403 });
  assert.match(unlicensed, /O Acesso Condicional requer Entra ID P1/);
  // The MFA report exists only with a plan: a tenant without it reads which one, and a refused role reads it last.
  assert.match(notice('mfa', ['Reports Reader'], { kind: 'license', status: 403 }), /O relatório de registro de métodos de autenticação requer Microsoft Entra ID P1 ou P2\./);
  assert.ok(helpdesk.indexOf('Funções do Microsoft Entra') < helpdesk.indexOf('requer Microsoft Entra ID P1 ou P2'), 'the role before the plan, for MFA too');
  // The roles and assignments of the directory are read by any member: one compatible role is named, not a list.
  assert.match(notice('privileged', ['User Administrator']), /No acesso delegado, uma função compatível é Global Reader\./);
});

test('charts carry the reading: a share is a line under its number, a bar its own tone, a donut part answers its legend', async () => {
  const portal = boot();
  const { kpis, barList, donut } = portal;

  // A share of a known total is also drawn; a note, a missing number or no total draw nothing.
  const cards = kpis([
    { label: 'Ativos', value: 30, of: 120 },
    { label: 'Excedidos', value: 150, of: 120 },
    { label: 'Lugares', value: 74, note: '64 pagos', of: 120 },
    { label: 'Total', value: 120 },
    { label: 'Sem leitura', value: null, of: 120 },
    { label: 'Nenhum', value: 0, of: 120 },
  ]);
  const meters = [...cards.querySelectorAll('.kpi')].map((card) => card.querySelector('.kpi-meter i')?.getAttribute('style') || null);
  assert.deepEqual(meters, ['width:25.0%', 'width:100.0%', null, null, null, null], 'a line for each share, and an empty one for none');
  assert.equal(cards.querySelectorAll('.kpi-meter').length, 3);

  // The tone a number has only while there is something to say, and the one it always has.
  const tones = [...kpis([
    { label: 'Sem MFA', value: 3, some: 'danger' }, { label: 'Sem MFA', value: 0, some: 'danger' }, { label: 'Sem MFA', value: null, some: 'danger' },
    { label: 'Protegidas', value: 0, some: 'ok' }, { label: 'Sempre', value: 0, cls: 'ok' },
  ]).querySelectorAll('.kpi')].map((card) => ['ok', 'warn', 'danger', 'unavailable'].filter((tone) => card.classList.contains(tone)).join());
  assert.deepEqual(tones, ['danger', '', 'unavailable', '', 'ok']);
  assert.equal(cards.querySelector('.kpi-meter').getAttribute('aria-hidden'), 'true');

  // A row may bring its tone; the value is told apart from its share.
  const bars = barList([['Conforme', 30, null, 'ok'], ['Fora de conformidade', 10]], 40);
  const fills = [...bars.querySelectorAll('.bt i')].map((bar) => bar.getAttribute('style'));
  assert.equal(fills[0], 'width:75%;background:var(--viz-ok)');
  assert.equal(fills[1], 'width:25%');
  // Only what has a value has a row, unless the chart shows every category; none is an empty bar.
  const none = (options) => [...barList([['Alto', 2], ['Médio', 0], ['Não lido', null]], 2, options).querySelectorAll('.bar-row')].map((row) => [text(row.querySelector('.bl')), text(row.querySelector('.bv b')), !!row.querySelector('.bt i')]);
  assert.deepEqual(none({}), [['Alto', '2', true]]);
  assert.deepEqual(none({ every: true }), [['Alto', '2', true], ['Médio', '0', false], ['Não lido', '—', false]]);

  // A category keeps its colour whichever the others are, and what is over the palette is gray.
  const colours = (counts, options) => [...donut(counts.map((n, i) => ['Tipo ' + i, n]), options).querySelectorAll('.d-seg')].map((part) => part.style.stroke);
  assert.deepEqual(colours([4, 3, 2]), ['var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)']);
  assert.deepEqual(colours([4, 0, 2]), ['var(--viz-1)', 'var(--viz-3)']);
  assert.deepEqual(colours([1, 1, 1, 1, 1, 1, 1]).slice(-2), ['var(--viz-6)', 'var(--viz-muted)']);
  assert.deepEqual([...bars.querySelectorAll('.bv')].map((value) => [text(value.querySelector('b')), text(value.querySelector('small'))]), [['30', '· 75%'], ['10', '· 25%']]);

  // The part named in the legend stands out while the pointer or the keyboard is on its line.
  const chart = donut([['Habilitadas', 73], ['Desabilitadas', 11]], { centerLabel: 'contas' });
  const lines = [...chart.querySelectorAll('.d-row')];
  const parts = () => [...chart.querySelectorAll('.d-seg')].map((part) => part.classList.contains('on'));
  lines[1].dispatchEvent(new portal.Event('mouseenter'));
  assert.ok(chart.querySelector('.d-chart').classList.contains('focus'));
  assert.deepEqual(parts(), [false, true]);
  lines[1].dispatchEvent(new portal.Event('mouseleave'));
  assert.ok(!chart.querySelector('.d-chart').classList.contains('focus'));
  assert.deepEqual(parts(), [false, false]);
  lines[0].dispatchEvent(new portal.Event('focus'));
  assert.deepEqual(parts(), [true, false]);
  // The pointer crossing the line the keyboard is on does not put its part out, nor does it leaving another line.
  lines[0].dispatchEvent(new portal.Event('mouseenter'));
  lines[0].dispatchEvent(new portal.Event('mouseleave'));
  assert.deepEqual(parts(), [true, false], 'the keyboard is still on the first line');
  lines[1].dispatchEvent(new portal.Event('mouseenter'));
  assert.deepEqual(parts(), [true, true]);
  lines[1].dispatchEvent(new portal.Event('mouseleave'));
  assert.deepEqual(parts(), [true, false]);
  assert.ok(chart.querySelector('.d-chart').classList.contains('focus'), 'the other parts stay dimmed while one is lit');
  lines[0].dispatchEvent(new portal.Event('blur'));
  assert.deepEqual(parts(), [false, false]);
  assert.ok(!chart.querySelector('.d-chart').classList.contains('focus'));
  assert.deepEqual(lines.map((line) => text(line.querySelector('.dv b'))), ['73', '11']);
  // A gap separates the parts once the chart is drawn: together they cover less than the whole ring.
  await until(() => [...chart.querySelectorAll('.d-seg')].every((part) => /^\d/.test(part.style.strokeDasharray || '') && !part.style.strokeDasharray.startsWith('0 ')));
  const drawn = [...chart.querySelectorAll('.d-seg')].reduce((sum, part) => sum + parseFloat(part.style.strokeDasharray), 0);
  assert.ok(drawn < 100 && drawn > 97, 'drawn ' + drawn);
});

test('a signed-in page draws nothing, and asks for nothing, before the texts of its language arrive', async () => {
  const FILE = 'https://portal.example/wp-content/plugins/jornada365-tenant-portal/languages/en.json?ver=test';
  const en = dictionary('en');
  const replies = { '/me': account(), 'tenant/logo': { source: 'initials' } };
  const asked = [];
  let arrive = null;
  const portal = boot({ lang: 'en', config: { authenticated: true, i18n: null, dictUrl: FILE }, fetch: (url) => {
    asked.push(String(url));
    if (String(url) === FILE) return new Promise((resolve) => { arrive = () => resolve(answer(200, en)); });
    return Promise.resolve(answer(200, replies[Object.keys(replies).find((k) => String(url).endsWith(k))]));
  } });
  await until(() => arrive, 'the request for the dictionary');
  await wait(30);
  assert.deepEqual(asked, [FILE], 'the account waits for the texts');
  assert.equal(portal.root.childNodes.length, 0, 'what the server drew stays as it is meanwhile');
  arrive();
  await until(() => portal.root.querySelector('.app-content'), 'the shell');
  const menu = text(portal.root.querySelector('.app-side, nav, aside'));
  assert.ok(menu.includes(en['Visão geral']) && !menu.includes('Visão geral'), menu.slice(0, 120));
  assert.equal(asked.filter((url) => url === FILE).length, 1);
});

test('"Sair" leaves by the address of the session there is now', async () => {
  const portal = boot();
  portal.views.overview = () => portal.J.h('div');
  await portal.renderShell(true);
  const out = portal.root.querySelector('[aria-label="Sair"]');
  assert.equal(out.getAttribute('href'), 'https://portal.example/auth/logout');
  // core.js renews the address together with the token of the session (another tab signed in again).
  portal.CFG.logoutUrl = 'https://portal.example/auth/logout?k=new';
  out.click();
  assert.equal(out.getAttribute('href'), 'https://portal.example/auth/logout?k=new');
});

test('a session that is being renewed says so, and only a page that stayed offers to try again', async () => {
  const portal = boot();
  let resumed = 0;
  globalThis.J365Auth = { enabled: () => true, clear() {}, resume() { resumed++; return new Promise(() => {}); },
    headers: async () => { throw Object.assign(new Error('no token'), { reauth: true }); } };
  const timers = [], real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => { timers.push([fn, ms]); return real(() => {}, 0, ...rest); };
  try { await portal.renderShell(); } finally { globalThis.setTimeout = real; }
  assert.equal(resumed, 1, 'the silent renewal left for Microsoft');
  assert.equal(portal.root.querySelector('[role="alert"]'), null, 'nothing says that the session expired while it is renewed');
  assert.equal(text(portal.root), 'Renovando a sessão…');
  assert.equal(portal.root.querySelector('button'), null);
  // The way to Microsoft was stopped and the page is still here: it says so and can be tried again.
  const late = timers.filter(([, ms]) => ms === 15000);
  assert.equal(late.length, 1);
  late[0][0]();
  assert.match(text(portal.root.querySelector('[role="alert"]')), /^Não foi possível abrir o portal\. Sua sessão expirou\. Entre novamente\.$/);
  assert.equal(text(portal.root.querySelector('button')), 'Tentar novamente');
  // A page that went on meanwhile (the portal was drawn, or the sign-in screen) is left alone.
  globalThis.setTimeout = (fn, ms, ...rest) => { timers.push([fn, ms]); return real(() => {}, 0, ...rest); };
  timers.length = 0;
  try { await portal.renderShell(); } finally { globalThis.setTimeout = real; }
  portal.root.replaceChildren(portal.J.h('p', null, 'Outra tela'));
  timers.filter(([, ms]) => ms === 15000)[0][0]();
  assert.equal(text(portal.root), 'Outra tela');
});

test('one bad moment of Microsoft while the portal opens is waited out, and a longer one is told', async () => {
  // The role of who comes back after half an hour is confirmed in Entra ID by the first call of the page.
  const away = { code: 'j365_role_check', message: 'Não foi possível confirmar sua função no Entra ID agora. Tente novamente.', data: { status: 503 } };
  const real = globalThis.setTimeout;
  const open = async (failures) => {
    let asked = 0;
    globalThis.setTimeout = (fn, ms, ...rest) => real(fn, ms >= 1000 && ms < 10000 ? 0 : ms, ...rest); // the wait between two tries
    try {
      const portal = boot({ config: { authenticated: true }, fetch: (url) => {
        if (!String(url).endsWith('/me')) return Promise.resolve(answer(200, { source: 'initials' }));
        return Promise.resolve(asked++ < failures ? answer(503, away) : answer(200, account()));
      } });
      portal.views.overview = () => portal.J.h('div', null, 'Visão geral do tenant');
      await until(() => portal.root.querySelector('.app-content, .boot-error'), 'the portal, or why not');
      return { portal, asked };
    } finally { globalThis.setTimeout = real; }
  };
  const brief = await open(2);
  assert.equal(brief.asked, 3);
  assert.equal(brief.portal.root.querySelector('.boot-error'), null);
  assert.ok(brief.portal.root.querySelector('.app-content'), 'the portal opened');
  const long = await open(9);
  assert.equal(long.asked, 3, 'and nobody waits for more than two further tries');
  assert.equal(text(long.portal.root.querySelector('[role="alert"]')), 'Não foi possível abrir o portal. ' + away.message);
});

test('a dialog that changes something starts on its safe action, and one that only shows starts on itself', async () => {
  const portal = boot();
  const act = portal.actionDialog('Sincronizar 2 dispositivos', portal.J.h('p', null, 'Os dispositivos serão sincronizados.'), 'Sincronizar', 'intune', () => null, () => {});
  const box = portal.document.querySelector('.dlg');
  const marked = box.querySelectorAll('[data-autofocus]');
  assert.deepEqual(marked.map((el) => text(el)), ['Cancelar']);
  await until(() => portal.document.activeElement === marked[0], 'the focus on the safe action');
  portal.J.closeDialogs();
  await until(() => !portal.document.querySelector('.dlg'), 'the dialog to leave');
  portal.modal('Ana', portal.J.h('p', null, 'Detalhes'));
  const detail = portal.document.querySelector('.dlg');
  assert.equal(detail.querySelector('[data-autofocus]'), null);
  await until(() => portal.document.activeElement === detail, 'the focus on the dialog itself');
  portal.J.closeDialogs();
  void act;
});
