/* Shared chart renderer. The UI and Excel use the same measurements, labels, and palette.
 * Built with npm run build --prefix frontend. The public sign-in page never loads this file. */
namespace TenantCharts {
  type Label = string | Node;
  type Value = number | string | null | undefined;
  type Select = (() => void) | null;
  type Entry = readonly [label: Label, value: Value, select?: Select, tone?: string];
  type Point = [label: Label, value: number, select: Select, tone: string];
  type Format = (value: number) => string;
  interface Options {
    key?: string;
    fmt?: Format | null;
    every?: boolean;
    limit?: number;
    relativeToLargest?: boolean;
    kind?: 'donut';
  }
  interface Distribution extends Options {
    total?: number | null;
    center?: string | number | null;
    centerLabel?: string;
  }
  interface Gauge { pct: number; pctText?: string; label?: string; tone?: string }
  interface Series { items: readonly Entry[]; total: number; opts: Options }
  interface Context {
    h: (tag: string, attrs: Record<string, unknown> | null, ...children: (Node | string | null)[]) => HTMLElement;
    raw: (value: string) => Text;
    t: (text: string) => string;
    num: (value: number | null) => string;
    fmtPct: Format;
    locale: () => string;
    paletteSize: number;
    registry: WeakMap<HTMLElement, Series>;
    reducedMotion: () => boolean;
  }
  interface Arc { start: number; size: number }
  interface Accent { segment: boolean; hover: boolean; focus: boolean }

  // A zero can be reported. An unreadable or missing count must never become a measured zero.
  function count(value: Value): number | null {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  // A gap must not consume a tiny slice or give it more area than its actual share.
  function dash(size: number): string {
    const visible = size === 100 ? 100 : size - Math.min(.65, size * .15);
    return String(visible) + ' ' + String(100 - visible);
  }

  function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>,
    ...children: SVGElement[]): SVGElementTagNameMap[K] {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    node.append(...children);
    return node;
  }

  function scale(node: HTMLElement, text: string): void {
    node.style.setProperty('--label-length', String(Math.max(1, Array.from(text).length)));
  }
  const tint = (name: string) => 'var(--viz-' + (/^[a-z0-9-]+$/.test(name) ? name : 'muted') + ')';
  const animate = (draw: () => void) => requestAnimationFrame(() => requestAnimationFrame(draw));

  export function create(context: Context) {
    const { h, raw, t, num, fmtPct, registry, reducedMotion } = context;
    const tints = (items: readonly Entry[]) => {
      let index = 0;
      return items.map(([, , , tone]) => tone || (++index <= context.paletteSize ? String(index) : 'muted'));
    };
    function ring(spec: Gauge): HTMLElement {
      const pct = count(spec.pct);
      const length = 2 * Math.PI * 52;
      const target = (length * (1 - Math.min(100, pct ?? 0) / 100)).toFixed(2);
      const text = spec.pctText || (pct === null ? '—' : fmtPct(pct));
      const el = h('div', { class: 'ring ' + (spec.tone || 'info'), role: 'img',
        'aria-label': text + ' — ' + t(spec.label || '') });
      scale(el, text);
      const still = reducedMotion();
      const point = { cx: 60, cy: 60, r: 52 };
      const fill = svg('circle', { ...point, class: 'ring-val', 'stroke-dasharray': length.toFixed(2),
        'stroke-dashoffset': still ? target : length.toFixed(2), transform: 'rotate(-90 60 60)' });
      el.append(svg('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }, svg('circle', { ...point, class: 'ring-track' }), fill),
        h('div', { class: 'ring-txt' }, h('b', null, raw(text))));
      if (!pct) el.classList.add('ring-empty');
      if (!still) animate(() => { fill.style.strokeDashoffset = target; });
      return el;
    }

    function barList(entries: readonly Entry[], total?: number | null, opts: Options = {}): HTMLElement {
      const rows = entries.filter(row => (count(row[1]) ?? 0) > 0 || opts.every).slice(0, opts.limit || 40);
      if (!rows.length) return h('p', { class: 'muted small' }, 'Nenhum registro.');
      const max = rows.reduce((largest, item) => Math.max(largest, count(item[1]) ?? 0), 0);
      const base = count(total) ?? 0;
      const denominator = base >= max ? base : 0;
      const reference = opts.relativeToLargest ? max : denominator || max;
      const list = h('ul', { class: 'bars' });
      registry.set(list, { items: rows.filter(row => count(row[1]) !== null), total: denominator, opts });
      for (const [label, value, click, tone] of rows) {
        const v = count(value);
        const select = v === null ? null : click;
        const width = v && reference ? (v / reference) * 100 : 0;
        const style = 'width:' + width + '%' + (tone ? ';background:' + tint(tone) : '');
        const line = h(select ? 'button' : 'li', { class: 'bar-row' + (select ? ' link' : ''),
          type: select ? 'button' : null, onclick: select || null },
          h('span', { class: 'bl' }, label),
          h('span', { class: 'bt', 'aria-hidden': 'true' }, width ? h('i', { style }) : null),
          h('span', { class: 'bv' }, h('b', null, raw(opts.fmt && v !== null ? opts.fmt(v) : num(v))),
            denominator && v !== null ? h('small', null, raw(' · ' + fmtPct(100 * v / denominator))) : null));
        list.append(select ? h('li', null, line) : line);
      }
      return list;
    }

    function donut(entries: readonly Entry[], options: Distribution = {}): HTMLElement {
      const { total = null, center = null, centerLabel = '', fmt = null, key = '', every = false } = options;
      // Allocate colours before filtering to keep the same category stable when others disappear.
      const names = tints(entries);
      const items: Point[] = [];
      entries.forEach(([label, value, select], i) => {
        const n = count(value);
        if (n !== null && (n > 0 || every)) items.push([label, n, select || null, names[i] ?? 'muted']);
      });
      const sum = items.reduce((a, [, v]) => a + v, 0);
      const base = count(total) ?? sum;
      // Overlaps do not partition a whole. Keep an explicit remainder for partial coverage.
      if (sum > base || !Number.isFinite(sum)) return barList(entries, total, { fmt, key, every });
      if (base > sum) items.push([t('Sem classificação'), base - sum, null, 'muted']);
      const wrap = h('div', { class: 'donut' });
      registry.set(wrap, { items, total: base, opts: { kind: 'donut', fmt, key } });
      if (!base) {
        wrap.append(h('p', { class: 'muted small' }, 'Nenhum registro.'));
        return wrap;
      }
      const display = fmt || num;
      const text = center == null ? display(base) : String(center);
      const chart = h('div', { class: 'd-chart' });
      const main = h('b', null, raw(text));
      const unit = centerLabel ? h('span', null, centerLabel) : null;
      const label = h('div', { class: 'd-center' }, main, unit);
      scale(chart, text);
      const point = { cx: 21, cy: 21, r: 15.915 };
      const drawing = svg('svg', { viewBox: '0 0 42 42', 'aria-hidden': 'true' }, svg('circle', { class: 'd-track', ...point }));
      chart.append(drawing, label);
      const legend = h('ul', { class: 'd-legend' });
      const share = new Intl.NumberFormat(context.locale() || 'pt-BR', { style: 'percent', maximumFractionDigits: 1 });
      const still = reducedMotion();
      const segments: { part: SVGCircleElement; arc: Arc }[] = [];
      let start = 0;
      const lit: Accent[] = items.map(() => ({ segment: false, hover: false, focus: false }));
      const active = (a: Accent) => a.segment || a.hover || a.focus;
      const highlight = (i: number, source: keyof Accent, on: boolean, part: SVGCircleElement, row: HTMLElement) => {
        const state = lit[i];
        if (!state) return;
        state[source] = on;
        part.classList.toggle('on', active(state));
        row.classList.toggle('is-pointed', state.segment);
        const current = items[on ? i : lit.findIndex(active)];
        chart.classList.toggle('focus', !!current);
        const value = current ? display(current[1]) : text;
        main.textContent = value;
        scale(chart, value);
      };
      items.forEach(([name, value, select, tone], i) => {
        const fraction = value / base;
        const pct = fraction > 0 && fraction < .001 ? '<' + share.format(.001) :
          fraction > .999 && fraction < 1 ? '>' + share.format(.999) : share.format(fraction);
        const row = h(select ? 'button' : 'div', { class: 'd-row' + (select ? ' link' : ''),
          type: select ? 'button' : null, onclick: select || null },
          h('i', { class: 'd-sw', style: 'background:' + tint(tone), 'aria-hidden': 'true' }),
          h('span', { class: 'dl' }, name),
          h('span', { class: 'dv' }, h('b', null, raw(display(value))), raw(' · ' + pct)));
        legend.append(h('li', null, row));
        if (!value) return;
        const arc = { start, size: fraction * 100 };
        start += arc.size;
        const part = svg('circle', { ...point, class: select ? 'd-seg selectable' : 'd-seg', pathLength: 100,
          'stroke-dasharray': still ? dash(arc.size) : '0 100', 'stroke-dashoffset': 25 - arc.start });
        part.style.setProperty('--i', String(i));
        part.style.setProperty('stroke', tint(tone));
        segments.push({ part, arc });
        drawing.append(part);
        // The legend is the accessible action. The arc is a second mouse/touch target for the same button.
        const light = (source: keyof Accent, on: boolean) => highlight(i, source, on, part, row);
        row.addEventListener('mouseenter', () => light('hover', true));
        row.addEventListener('mouseleave', () => light('hover', false));
        row.addEventListener('focus', () => light('focus', true));
        row.addEventListener('blur', () => light('focus', false));
        part.addEventListener('mouseenter', () => light('segment', true));
        part.addEventListener('mouseleave', () => light('segment', false));
        if (select) part.addEventListener('click', () => row.click());
      });
      wrap.append(chart, legend);
      if (!still) animate(() => {
        for (const { part, arc } of segments) part.style.strokeDasharray = dash(arc.size);
      });
      return wrap;
    }

    return { ring, barList, donut, tints };
  }
}
interface Window { J365Charts: typeof TenantCharts }
window.J365Charts = TenantCharts;
