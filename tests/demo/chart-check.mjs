// Run only inside the WordPress demo. Compare the actual plots, not the cards around them.
import path from 'node:path';

export async function checkCharts(page, view, out, problems) {
  if (!['overview', 'devices', 'groups'].includes(view)) return;
  await page.evaluate(() => document.fonts.ready);
  const screen = page.locator('.app-content');
  const row = screen.locator('.viz-row').filter({ has: page.locator('.donut') }).first();
  const shot = async (selector, name) => {
    if (await selector.count()) await selector.screenshot({ path: path.join(out, name + '.png'), animations: 'disabled', style: '.app-header { visibility: hidden !important; }' });
  };
  if (view !== 'devices') {
    const plots = screen.locator('.viz-row').first();
    await shot(plots, view + '-charts');
    if (await plots.count()) {
      const result = await plots.evaluate(el => {
        const rect = x => x.getBoundingClientRect();
        const cards = [...el.querySelectorAll(':scope > .viz-card')];
        const firstLine = cards.filter(c => Math.abs(rect(c).top - rect(cards[0]).top) < 1);
        const delta = (items, prop) => items.length < 2 ? 0 : Math.max(...items.map(x => rect(x)[prop])) - Math.min(...items.map(x => rect(x)[prop]));
        const nodes = selector => firstLine.map(c => c.querySelector(selector)).filter(Boolean);
        return {
          headers: delta(nodes('h3'), 'top'),
          plots: delta(nodes('.viz-body'), 'top'),
          tracks: delta(nodes('.bt, .group-strip'), 'top'),
          thickness: delta(nodes('.bt, .group-strip'), 'height'),
          overflow: [el, ...cards].some(c => c.scrollWidth > c.clientWidth + 1)
        };
      });
      console.log(view + ' geometry:', JSON.stringify(result));
      if (result.overflow || Object.values(result).some(delta => delta > 1)) problems.push(view + ': chart alignment');
    }
    return;
  }
  await shot(row, 'devices-charts');
  if (!(await row.count())) return problems.push('devices: expected a row of charts');
  const check = async (fixture) => {
    const geometry = await row.evaluate(r => {
      const bounds = e => e.getBoundingClientRect();
      const rings = Array.from(r.querySelectorAll('.d-chart'), el => {
        const card = el.closest('.viz-card');
        const { top, height } = bounds(el);
        return { y: top + height / 2, height, row: bounds(card).top };
      });
      return { rings, overflow: [r, ...r.querySelectorAll('.viz-card,.d-row,.bar-row')].some(c => c.scrollWidth > c.clientWidth + 1) };
    });
    if (geometry.overflow) problems.push('devices: horizontal chart overflow');
    const [left, right] = geometry.rings;
    if (fixture && (!left || !right)) problems.push('devices: missing comparison rings');
    if (left && right && Math.abs(left.row - right.row) <= 1) {
      const delta = Math.abs(left.y - right.y);
      console.log('chart centers (' + (fixture ? 'uneven legends' : 'demo') + '):', delta.toFixed(2), 'px apart vertically');
      if (delta > 1 || Math.abs(left.height - right.height) > 1) problems.push('devices: unequal size or offset rings');
    }
  };
  await check(false);
  // Exercise a sparse platform next to several support statuses and a long ranking.
  // Restore the same DOM nodes and filters before any workbook or other view is opened.
  const sample = await row.evaluateHandle(original => {
    const { donut, barList, vizCard, vizRow, t } = window.__demoPlot;
    const label = t('dispositivos');
    const versions = [12, 9, 7, 5, 4, 3, 2, 2, 1].map((n, i) => ['Windows · ' + (i + 1), n, () => {}]);
    const example = vizRow(
      vizCard('Por plataforma', donut([['Windows', 45]], { total: 45, centerLabel: label, key: 'platform' })),
      vizCard('Suporte do sistema', donut([['Suportado', 32, null, 'ok'], ['Termina em breve', 5, null, 'warn'], ['Fora de suporte', 8, null, 'danger']], { total: 45, centerLabel: label, key: 'support' })),
      vizCard('Por versão do sistema', barList(versions, 45, { key: 'osRelease' })));
    original.replaceWith(example);
    return original;
  });
  try {
    await check(true);
    const arc = row.locator('.d-seg').last();
    await arc.dispatchEvent('mouseenter');
    if (await row.locator('.d-row.is-pointed').count() !== 1) problems.push('segment does not identify its legend');
    await arc.dispatchEvent('mouseleave');
    await shot(row, 'devices-alignment');
  } finally {
    await row.evaluate((example, original) => example.replaceWith(original), sample);
    await sample.dispose();
  }
}
