/** What the style sheet must keep true whatever is tidied in it: the checks read the cascade, not one line. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CSS = ['portal', 'workspace'].map(sheet => fs.readFileSync(path.join(__dirname, '../../wordpress/jornada365-tenant-portal/assets/css/', sheet + '.css'), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule of the sheet with the at-rules around it, in the order of the file. */
function rules() {
  const out = [];
  const walk = (text, around) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) return;
      let depth = 1, close = open + 1;
      while (close < text.length && depth) { if (text[close] === '{') depth++; else if (text[close] === '}') depth--; close++; }
      const head = text.slice(i, open).trim(), body = text.slice(open + 1, close - 1);
      if (/^@(media|supports|container|layer)\b/.test(head)) walk(body, [...around, head]);
      else if (!head.startsWith('@')) out.push({ selectors: head.split(',').map((s) => s.trim()), body, around });
      i = close;
    }
  };
  walk(CSS, []);
  return out;
}
const RULES = rules();

/** Whether a rule is in force on a screen of that width, in the light theme, with no special mode of the system. */
function inForce(around, width) {
  return around.every((at) => {
    if (!at.startsWith('@media')) return true;
    if (/\b(print|forced-colors|prefers-reduced-motion|prefers-contrast|hover: none|pointer: coarse)\b/.test(at)) return false;
    const max = at.match(/max-width:\s*(\d+)px/), min = at.match(/min-width:\s*(\d+)px/);
    return (!max || width <= Number(max[1])) && (!min || width >= Number(min[1]));
  });
}
/** The value a one-class selector ends with at that width: the last rule in force wins. */
function value(selector, property, width) {
  let found;
  for (const rule of RULES) {
    if (!rule.selectors.includes(selector) || !inForce(rule.around, width)) continue;
    const m = rule.body.match(new RegExp('(?:^|;)\\s*' + property + '\\s*:\\s*([^;]+)'));
    if (m) found = m[1].trim();
  }
  return found;
}
/** The rules written for one mode of the system (print, forced colours). */
const inside = (mode) => RULES.filter((rule) => rule.around.some((at) => at.includes(mode)));

test('where the card of a highlight narrows to two columns, its buttons take a row of their own', () => {
  for (const width of [1280, 800, 761, 760, 740, 721, 720, 480, 360]) {
    const columns = value('.insight', 'grid-template-columns', width);
    const row = value('.ins-act', 'grid-column', width);
    if (/auto$/.test(columns)) assert.equal(row, undefined, `at ${width}px the buttons stand beside the text`);
    else assert.equal(row, '1 / -1', `at ${width}px the card has two columns (${columns}): the buttons would fall into the one of the icon`);
  }
});

test('on paper the dark theme uses the inks of the light one, also where a rule writes colours of its own', () => {
  const DARK = ':root[data-theme="dark"]';
  const dark = RULES.filter((rule) => !rule.around.length && rule.selectors.every((s) => s.startsWith(DARK)));
  const paper = inside('print').filter((rule) => rule.selectors.every((s) => s.startsWith(DARK)));
  assert.ok(dark.length > 5 && paper.length > 1, 'the theme and its paper rules were found');
  const declarations = (rule) => rule.body.split(';').map((d) => d.trim()).filter(Boolean).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]);
  // Every variable the dark theme changes has a value for paper. The three left out are the strength of
  // backgrounds that are not printed at all.
  const set = (rules) => new Set(rules.flatMap((rule) => declarations(rule).map(([name]) => name).filter((name) => name.startsWith('--'))));
  const onPaper = set(paper);
  assert.deepEqual([...set(dark)].filter((name) => !onPaper.has(name) && !['--blob-o', '--grain-o', '--grid-o'].includes(name)), []);
  // A colour written in the rule itself is not reached by the variables: the rule is repeated for paper, after it.
  const literal = /#[0-9a-f]{3,8}\b|rgba?\(/i;
  const forgotten = dark.filter((rule) => declarations(rule).some(([name, value]) => !name.startsWith('--') && literal.test(value) && !value.includes('var(')))
    .filter((rule) => !paper.some((p) => p.selectors.join() === rule.selectors.join() && RULES.indexOf(p) > RULES.indexOf(rule)))
    .map((rule) => rule.selectors.join(', '));
  assert.deepEqual(forgotten, []);
  // And no rule of the sheet comes after the block of paper, except the one of the colours of the system.
  const last = RULES.map((rule) => rule.around.join(' ')).reduce((at, around, i) => (/print|forced-colors/.test(around) ? at : i), -1);
  const first = RULES.findIndex((rule) => rule.around.some((at) => at.includes('print')) && rule.selectors.some((s) => s.startsWith(DARK)));
  assert.ok(first > last, 'a rule written after the paper rules of the theme could win over them');
});

/** The variables of a theme on one of the pages: the public home, the portal or the pages the server writes. */
function variables(dark, page) {
  const DARK = ':root[data-theme="dark"]';
  const roots = [':root', ...(page === 'portal' ? [':root:has(.app-root)'] : page === 'home' ? ['.lx-root'] : []), ...(dark ? [DARK, ...(page === 'portal' ? [DARK + ':has(.app-root)'] : page === 'home' ? [DARK + ' .lx-root'] : [])] : [])];
  // The more specific selector wins whatever its place in the file, and the page wins over the root.
  const weight = (s) => (s.includes('.lx-root') ? 10 : 0) + (s.match(/[.[:]/g) || []).length;
  const found = {};
  for (const root of [...roots].sort((a, b) => weight(a) - weight(b))) {
    for (const rule of RULES) if (!rule.around.length && rule.selectors.includes(root)) for (const m of rule.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) found[m[1]] = m[2].trim();
  }
  return found;
}
function contrast(ink, paper, vars) {
  const rgba = (value) => {
    const name = value.match(/^var\((--[\w-]+)\)$/);
    if (name) return rgba(vars[name[1]]);
    const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) { const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1); }
    const parts = value.match(/[\d.]+/g).map(Number);
    return [parts[0], parts[1], parts[2], parts[3] ?? 1];
  };
  const back = rgba(paper), front = rgba(ink), over = front.slice(0, 3).map((c, i) => c * front[3] + back[i] * (1 - front[3]));
  const light = (c) => { const [r, g, b] = c.map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [a, b] = [light(over), light(back)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}
test('what is written on a colour can be read, and a field can be told from the page, in both themes', () => {
  const declared = (selector, property) => {
    let found;
    for (const rule of RULES) if (!rule.around.length && rule.selectors.includes(selector)) { const m = rule.body.match(new RegExp('(?:^|;)\\s*' + property + '\\s*:\\s*([^;]+)')); if (m) found = m[1].replace('!important', '').trim(); }
    return found;
  };
  for (const dark of [false, true]) for (const page of ['portal', 'home', 'server']) {
    const vars = variables(dark, page), where = `${dark ? 'dark' : 'light'} theme, ${page}`;
    assert.ok(vars['--surface'] && vars['--field'], where);
    // A button that says "Copiado", and the number of techniques of a tactic.
    const copied = contrast(declared('.btn.copied', 'color'), declared('.btn.copied', 'background'), vars);
    assert.ok(copied >= 4.5, `"Copiado": ${copied.toFixed(2)}:1 (${where})`);
    if (page === 'portal') for (const [chip, ground] of [['.attack-n', '.attack-n'], ['.attack-n', '.attack-n.danger']]) {
      const ratio = contrast(declared(chip, 'color'), declared(ground, 'background'), vars);
      assert.ok(ratio >= 4.5, `${ground}: ${ratio.toFixed(2)}:1 (${where})`);
    }
    // The line around a field is what says there is one: 3:1 against the page it stands on.
    for (const field of ['.j365-input', '.dlg input[type="text"]', '.admin-form input', '.lx-root .entry-card .j365-input']) {
      const line = declared(field, 'border').match(/solid\s+(.+)$/)[1];
      for (const ground of ['var(--surface)', 'var(--surface-2)']) {
        const ratio = contrast(line, ground, vars);
        assert.ok(ratio >= 3, `${field} on ${ground}: ${ratio.toFixed(2)}:1 (${where})`);
      }
    }
  }
  // White on a button that warns or destroys, along the whole of its colour.
  for (const button of ['.btn.primary.warn', '.btn.primary.danger', '.act-pick.on.warn']) {
    for (const stop of declared(button, 'background').match(/#[0-9a-f]{6}/gi)) assert.ok(contrast('#fff', stop, {}) >= 4.5, `${button} at ${stop}: ${contrast('#fff', stop, {}).toFixed(2)}:1`);
  }
});

test('the sections of the public home can be reached on a narrow window too', () => {
  for (const width of [1440, 1100, 900, 640, 360]) assert.notEqual(value('.nav-links', 'display', width), 'none', `at ${width}px`);
});

test('with the colours of the system a chosen filter and the keyboard on it do not look the same, and a chart keeps its legend', () => {
  const forced = inside('forced-colors');
  const chosen = forced.filter((rule) => rule.selectors.some((s) => /\.chip\.active$/.test(s)));
  assert.ok(chosen.length, 'the chosen filter has its mark');
  // The ring of the keyboard is an outline, drawn inside a filter of a table: the mark of the chosen one is another thing.
  for (const rule of chosen) assert.doesNotMatch(rule.body, /outline/, rule.selectors.join(', '));
  const kept = forced.filter((rule) => /forced-color-adjust:\s*none/.test(rule.body)).flatMap((rule) => rule.selectors);
  for (const part of ['.d-seg', '.d-sw', '.ring-val']) assert.ok(kept.includes(part), part + ' keeps the colour that is its reading');
});

test('a value written by the screen is fitted to its card, and the groups of a report share complete rows', () => {
  const fit = RULES.find((rule) => rule.selectors.includes('.kpi .v.fmt > span'));
  assert.match(fit?.body || '', /white-space:\s*nowrap/, 'money does not break in the middle of the number');
  assert.match(fit.body, /font-size:[^;]*cqi[^;]*var\(--len/, 'the longer the value, the smaller it is written');
  assert.match(RULES.find((rule) => rule.selectors.includes('.kpi .v.fmt'))?.body || '', /container-type:\s*inline-size/);
  // The card itself is never the container: it takes its rows from the grid of the cards (subgrid), which a container cannot.
  assert.ok(!RULES.some((rule) => rule.selectors.some((s) => /\.kpi$/.test(s)) && /container(-type)?:/.test(rule.body)));
  // The one column of a card is as wide as the card. Sized by its content, it made the line of a share as long as
  // the longest text of each card, and "86%" and "33%" side by side could not be compared.
  const card = RULES.find((rule) => rule.selectors.includes('.kpi') && /grid-template-rows:\s*subgrid/.test(rule.body));
  assert.match(card?.body || '', /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  // A set of numbers is measured by the room it has, not by the window, and the last one closes its row: no hole in the grid.
  for (let columns = 2; columns <= 8; columns++) {
    assert.ok(RULES.some((rule) => rule.selectors.includes('.kpis') && rule.body.includes(`repeat(var(--cols-${columns}, ${columns}), minmax(0, 1fr))`)), `${columns} columns`);
    assert.ok(RULES.some((rule) => rule.selectors.includes('.kpis > :last-child') && rule.body.includes(`span var(--last-${columns}, 1)`)), `the last of ${columns}`);
  }
  assert.equal(CSS.match(/@container numbers \(min-width/g)?.length, 6);
  assert.match(RULES.find((rule) => rule.selectors.includes('.kstrip'))?.body || '', /container:\s*numbers \/ inline-size/);
});

test('a button with a long name fits a phone in any language, and the settings cross the sheets of paper as text does', () => {
  const button = RULES.find((rule) => rule.selectors.join(', ') === ':is(.actions, .rp-tools) > .btn' && !rule.around.length);
  for (const part of [/white-space:\s*normal/, /height:\s*auto/, /max-width:\s*100%/]) assert.match(button?.body || '', part, 'a long name takes a second line');
  // A grid that does not fit the rest of a sheet starts on the next one, and leaves this one empty.
  const blocks = inside('print').filter((rule) => /display:\s*block/.test(rule.body)).flatMap((rule) => rule.selectors);
  for (const grid of RULES.filter((rule) => !rule.around.length && /display:\s*grid/.test(rule.body)).flatMap((rule) => rule.selectors).filter((s) => /^\.settings-group( > \.panel| \.part)?$/.test(s))) assert.ok(blocks.includes(grid), grid + ' is a block on paper');
  assert.ok(blocks.includes('.settings-group'));
});

test('on paper the longest names break where the column ends in a table wider than two sheets', () => {
  assert.match(RULES.find((rule) => rule.selectors.includes('.to-paper .tablewrap table.tight td'))?.body || '', /overflow-wrap:\s*anywhere/);
});

test('the link that skips the menu shows only when the keyboard reaches it', () => {
  const hidden = RULES.find((rule) => rule.selectors.includes('.j365tp .skip-link:not(:focus)'));
  assert.match(hidden?.body || '', /clip-path:\s*inset\(50%\)/, 'moved above the portal it would show over the header of a theme');
});
