/** Local tables share the plugin's Wasm module. Network activity is limited to
 * the static binary. Search values and labels never leave this JavaScript realm. */
type Order = (address: number, bytes: number, descending: number) => number;
interface Engine {
  memory: WebAssembly.Memory;
  j365_alloc(bytes: number): number;
  j365_free(address: number, bytes: number): void;
  j365_order: Order;
  j365_order_iso?: Order;
}

let engine: Engine | undefined;
let loading: Promise<boolean> | undefined;

async function load(): Promise<boolean> {
  if (typeof WebAssembly !== 'object') return false;
  const response = await fetch('/assets/j365-engine.wasm', { credentials: 'same-origin', redirect: 'error' });
  if (!response.ok) return false;
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
  const x = instance.exports;
  if (!(x.memory instanceof WebAssembly.Memory) ||
      typeof x.j365_alloc !== 'function' || typeof x.j365_free !== 'function' ||
      typeof x.j365_order !== 'function') return false;
  engine = x as unknown as Engine;
  return true;
}

/** Call once, without blocking render. Queries work during and after a failed load. */
export function prepareEngine(): Promise<boolean> {
  return loading ??= load().catch(() => false);
}

type Key = number | string | null;
type Direction = 1 | -1;
const iso = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const isoWidth = 36; // zero-padded ASCII slots in engine/src/table.rs

function keyOf(raw: unknown): Key {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'boolean') return Number(raw);
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const value = String(raw);
  return /^0001-01-01(?:T|$)/.test(value) ? null : value;
}

// Compare only distinct labels (e.g. departments) with the locale collator.
// Equivalent labels share one rank so the stable sort preserves their ties.
function ranks(keys: Key[], compare: Intl.Collator['compare']): Key[] | null {
  const dictionary = new Map<string, number>();
  for (const key of keys) {
    if (key !== null) dictionary.set(String(key), 0);
    if (dictionary.size > 2048) return null;
  }
  let rank = 0, last: string | undefined;
  for (const value of [...dictionary.keys()].sort(compare)) {
    if (last !== undefined && compare(last, value) !== 0) rank++;
    dictionary.set(value, rank);
    last = value;
  }
  return keys.map(key => key === null ? null : dictionary.get(String(key))!);
}

/** Same binary layout as the WordPress table. The engine overwrites the input
 * with row positions. Always obtain a new view after possible memory growth. */
function orderLocally<T>(x: Engine, rows: readonly T[], keys: Key[], dates: boolean, direction: Direction): T[] | null {
  const order = dates ? x.j365_order_iso : x.j365_order;
  if (!order) return null;
  const bytes = rows.length * (dates ? isoWidth : 8);
  try {
    const at = x.j365_alloc(bytes);
    try {
      if (dates) {
        const input = new Uint8Array(x.memory.buffer, at, bytes);
        for (let i = 0; i < keys.length; i++) {
          const value = keys[i];
          if (typeof value !== 'string') continue;
          for (let j = 0; j < value.length; j++) input[i * isoWidth + j] = value.charCodeAt(j);
        }
      } else {
        const input = new DataView(x.memory.buffer, at, bytes);
        for (let i = 0; i < keys.length; i++) {
          const value = keys[i];
          input.setFloat64(i * 8, typeof value === 'number' ? value : NaN, true);
        }
      }
      if (order(at, bytes, Number(direction < 0)) !== 1) return null;
      const output = new DataView(x.memory.buffer, at, rows.length * 4);
      const seen = new Uint8Array(rows.length);
      const sorted = new Array<T>(rows.length);
      for (let i = 0; i < rows.length; i++) {
        const position = output.getUint32(i * 4, true);
        if (position >= rows.length || seen[position]) return null;
        seen[position] = 1;
        sorted[i] = rows[position]!;
      }
      return sorted;
    } finally { x.j365_free(at, bytes); }
  } catch { return null; }
}

function sorted<T>(rows: readonly T[], get: (row: T) => unknown, direction: Direction, collator: Intl.Collator): T[] {
  const keys = rows.map(row => keyOf(get(row)));
  const numeric = keys.every(k => k === null || typeof k === 'number');
  const dates = !numeric && keys.every(k => k === null || (typeof k === 'string' && k.length < isoWidth && iso.test(k)));
  if (engine && rows.length >= 5000 && rows.length <= 500000) {
    const input = numeric || dates ? keys : ranks(keys, collator.compare);
    const result = input && orderLocally(engine, rows, input, dates, direction);
    if (result) return result;
  }
  // Native stable sort handles every locale, old modules and small reports.
  return keys.map((_, i) => i).sort((i, j) => {
    const a = keys[i] ?? null, b = keys[j] ?? null;
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return direction * (numeric || dates ? (a < b ? -1 : 1) : collator.compare(String(a), String(b)));
  }).map(i => rows[i]!);
}

const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** One immutable report snapshot per instance. Recreate when rows, visible
 * columns or locale change. No index is built before a non-empty search. */
export function createTableEngine<T>(rows: readonly T[], values: (row: T) => readonly unknown[], locale = 'pt-BR') {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const cache: string[] = [];
  let characters = 0;
  let previous = '';
  let matches: number[] = [];
  function includes(i: number, term: string): boolean {
    let text = cache[i];
    if (text === undefined) {
      text = normalize(values(rows[i]!).join('\0'));
      // Cap retained text without truncating a field or skipping any row.
      if (characters + text.length <= 8_000_000 && i < 500000) {
        characters += text.length;
        cache[i] = text;
      }
    }
    return text.includes(term);
  }
  function query(text: string, sortValue?: (row: T) => unknown, direction: Direction = 1): T[] {
    const term = normalize(text.trim());
    if (term !== previous) {
      if (previous && term.startsWith(previous)) {
        matches = matches.filter(i => includes(i, term));
      } else {
        matches = [];
        if (term) for (let i = 0; i < rows.length; i++) if (includes(i, term)) matches.push(i);
      }
      previous = term;
    }
    if (!term) return sortValue ? sorted(rows, sortValue, direction, collator) : rows.slice();
    const pool = matches.map(i => rows[i]!);
    return sortValue ? sorted(pool, sortValue, direction, collator) : pool;
  }
  return { query };
}
