'use strict';
/** A small DOM, enough to run the real scripts of the portal in Node without dependencies. */
void globalThis.MessageEvent; // loaded with the Event of Node, before the one below takes its name
const sinks = []; // every write to innerHTML or insertAdjacentHTML
const attrsLog = []; // href, src, style and on* that were set
const scrolls = [];
let seq = 0;

class Evt {
  constructor(type, init = {}) { this.type = type; Object.assign(this, init); this.defaultPrevented = false; this._stop = false; }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this._stop = true; }
}
class Target {
  addEventListener(type, fn, opts) { (this._l ||= new Map()); if (!this._l.has(type)) this._l.set(type, []); this._l.get(type).push({ fn, once: !!(opts && opts.once) }); }
  removeEventListener(type, fn) { const a = this._l && this._l.get(type); if (a) { const i = a.findIndex((x) => x.fn === fn); if (i >= 0) a.splice(i, 1); } }
  _fire(e) {
    if (typeof this['on' + e.type] === 'function') { e.currentTarget = this; this['on' + e.type](e); } // el.onclick = …
    const a = this._l && this._l.get(e.type);
    if (!a) return;
    for (const x of [...a]) { if (x.once) this.removeEventListener(e.type, x.fn); e.currentTarget = this; x.fn.call(this, e); }
  }
  dispatchEvent(e) {
    if (!e.target) { try { e.target = this; } catch (_) { /* */ } }
    let n = this;
    while (n && !e._stop) { n._fire(e); if (e.bubbles === false) break; n = n.parentNode || (n === document ? null : (n === document.documentElement ? document : null)); }
    return !e.defaultPrevented;
  }
}
class Node_ extends Target {
  constructor(type) { super(); this.nodeType = type; this.parentNode = null; this.childNodes = []; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get isConnected() { let n = this; while (n) { if (n === document) return true; n = n.parentNode; } return false; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.childNodes.find((n) => n.nodeType === 1) || null; }
  get lastElementChild() { return [...this.childNodes].reverse().find((n) => n.nodeType === 1) || null; }
  _sib(d) { const p = this.parentNode; if (!p) return null; let i = p.childNodes.indexOf(this) + d; while (p.childNodes[i] && p.childNodes[i].nodeType !== 1) i += d; return p.childNodes[i] || null; }
  get previousElementSibling() { return this._sib(-1); }
  get nextElementSibling() { return this._sib(1); }
  get nextSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) + 1] || null : null; }
  _adopt(n) {
    if (n === undefined || n === null || typeof n !== 'object') return [new Text_(String(n))];
    if (n.nodeType === 11) { const k = n.childNodes; n.childNodes = []; k.forEach((c) => { c.parentNode = null; }); return k; }
    if (n.parentNode) n.parentNode._drop(n);
    return [n];
  }
  _drop(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; }
  _ins(nodes, at) { const list = nodes.flatMap((n) => this._adopt(n)); for (const n of list) n.parentNode = this; if (at === undefined) for (const n of list) this.childNodes.push(n); else this.childNodes.splice(at, 0, ...list); }
  append(...n) { this._ins(n); }
  prepend(...n) { this._ins(n, 0); }
  appendChild(n) { if (n === null || typeof n !== 'object' || !('nodeType' in n)) throw new TypeError("Failed to execute 'appendChild' on 'Node': parameter 1 is not of type 'Node'."); this._ins([n]); return n; }
  insertBefore(n, ref) { this._ins([n], ref ? this.childNodes.indexOf(ref) : undefined); return n; }
  replaceChildren(...n) { this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; this._html = ''; this._ins(n); }
  removeChild(n) { this._drop(n); return n; }
  remove() { if (this.parentNode) this.parentNode._drop(this); }
  after(...n) { const p = this.parentNode; if (p) p._ins(n, p.childNodes.indexOf(this) + 1); }
  before(...n) { const p = this.parentNode; if (p) p._ins(n, p.childNodes.indexOf(this)); }
  replaceWith(...n) { const p = this.parentNode; if (!p) return; const i = p.childNodes.indexOf(this); p._drop(this); p._ins(n, i); }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
  get textContent() { if (this.nodeType === 3) return this.nodeValue; let s = ''; for (const c of this.childNodes) s += c.textContent; return s; }
  set textContent(v) { if (this.nodeType === 3) { this.nodeValue = String(v); return; } this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; this._html = ''; if (v !== '' && v !== null && v !== undefined) this._ins([new Text_(String(v))]); }
  querySelectorAll(sel) { const g = compile(sel), out = []; const walk = (n) => { for (const c of n.childNodes) if (c.nodeType === 1) { if (matchAny(c, g, this)) out.push(c); walk(c); } }; walk(this); return out; }
  querySelector(sel) { const g = compile(sel); const walk = (n) => { for (const c of n.childNodes) if (c.nodeType === 1) { if (matchAny(c, g, this)) return c; const r = walk(c); if (r) return r; } return null; }; return walk(this); }
}
class Text_ extends Node_ { constructor(v) { super(3); this.nodeValue = v; } cloneNode() { return new Text_(this.nodeValue); } }
class Fragment_ extends Node_ { constructor() { super(11); } }
class ClassList {
  constructor(el) { this.el = el; }
  get _a() { return (this.el._cls || '').split(/\s+/).filter(Boolean); }
  contains(c) { return this._a.includes(c); }
  add(...c) { const a = this._a; for (const x of c) if (!a.includes(x)) a.push(x); this.el._cls = a.join(' '); }
  remove(...c) { this.el._cls = this._a.filter((x) => !c.includes(x)).join(' '); }
  toggle(c, f) { const has = this.contains(c); const on = f === undefined ? !has : !!f; if (on) this.add(c); else this.remove(c); return on; }
}
class Style { setProperty(k, v) { this[k] = String(v); } getPropertyValue(k) { return this[k] || ''; } removeProperty(k) { delete this[k]; } }
const BOOL = ['disabled', 'hidden', 'checked', 'selected', 'open', 'inert', 'readonly', 'multiple', 'required'];
const STR = ['id', 'type', 'title', 'href', 'src', 'download', 'name', 'alt', 'lang', 'placeholder', 'target', 'rel', 'role', 'autocomplete'];
class Element_ extends Node_ {
  constructor(tag) { super(1); this.tagName = String(tag).toUpperCase(); this.localName = String(tag).toLowerCase(); this._at = new Map(); this._cls = ''; this._style = null; this._html = ''; this.scrollLeft = 0; this.scrollTop = 0; this.uid = ++seq; }
  get nodeName() { return this.tagName; }
  get style() { return this._style ||= new Style(); }
  get className() { return this._cls; } set className(v) { this._cls = String(v); }
  get classList() { return this._cl ||= new ClassList(this); }
  get dataset() { const el = this; return this._ds ||= new Proxy({}, { get: (_, k) => { const v = el._at.get('data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())); return v === undefined ? undefined : v; }, set: (_, k, v) => { el._at.set('data-' + String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), String(v)); return true; } }); }
  setAttribute(k, v) {
    k = k.toLowerCase(); v = String(v);
    if (k === 'class') { this._cls = v; return; }
    if (['href', 'src', 'style', 'action', 'formaction', 'srcdoc'].includes(k) || k.startsWith('on')) attrsLog.push([this.localName, k, v]);
    if (k === 'style') { for (const d of v.split(';')) { const i = d.indexOf(':'); if (i > 0) this.style[d.slice(0, i).trim()] = d.slice(i + 1).trim(); } }
    this._at.set(k, v);
  }
  getAttribute(k) { k = k.toLowerCase(); if (k === 'class') return this._cls || null; return this._at.has(k) ? this._at.get(k) : null; }
  hasAttribute(k) { k = k.toLowerCase(); return k === 'class' ? !!this._cls : this._at.has(k); }
  removeAttribute(k) { this._at.delete(k.toLowerCase()); }
  get attributes() { return [...this._at].map(([name, value]) => ({ name, value })); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { v = String(v); this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; this._html = v; if (v !== '') sinks.push(v); }
  get outerHTML() { return ser(this); }
  insertAdjacentHTML(_, v) { sinks.push('IAH:' + v); }
  focus() { if (this.disabled || this.hidden) return; document._active = this; this._focusCount = (this._focusCount || 0) + 1; this._fire(new Evt('focus')); }
  blur() { if (document._active === this) document._active = null; }
  click() { if (this.disabled) return; const e = new Evt('click', { bubbles: true, target: this }); this.dispatchEvent(e); }
  select() {}
  scrollIntoView(o) { scrolls.push([this, o]); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 20, right: 100, bottom: 20 }; }
  getClientRects() { return [{}]; }
  get offsetParent() { return this.parentNode; }
  get clientWidth() { return 1000; } get scrollWidth() { return 1000; } get clientLeft() { return 0; }
  matches(sel) { return matchAny(this, compile(sel), null); }
  closest(sel) { const g = compile(sel); let n = this; while (n && n.nodeType === 1) { if (matchAny(n, g, null)) return n; n = n.parentNode; } return null; }
  cloneNode(deep) { const c = new Element_(this.localName); c._at = new Map(this._at); c._cls = this._cls; c._html = this._html; if (deep) for (const k of this.childNodes) c.appendChild(k.cloneNode(true)); return c; }
  get tabIndex() { const v = this._at.get('tabindex'); return v === undefined ? (/^(a|button|input|select|textarea)$/.test(this.localName) ? 0 : -1) : +v; } set tabIndex(v) { this._at.set('tabindex', String(v)); }
  get options() { return this.querySelectorAll('option'); }
  get value() {
    if (this.localName === 'select') { const o = this.options; if (this._val !== undefined && o.some((x) => x.value === this._val)) return this._val; const s = o.find((x) => x.selected) || o[0]; return s ? s.value : ''; }
    if (this.localName === 'option') return this._at.has('value') ? this._at.get('value') : this.textContent;
    return this._val !== undefined ? this._val : (this._at.get('value') || '');
  }
  set value(v) { this._val = String(v); }
  get indeterminate() { return !!this._ind; } set indeterminate(v) { this._ind = !!v; }
  toString() { return ser(this); }
}
for (const p of BOOL) Object.defineProperty(Element_.prototype, p, { get() { return this['_b_' + p] !== undefined ? this['_b_' + p] : this._at.has(p); }, set(v) { this['_b_' + p] = !!v; if (v) this._at.set(p, ''); else this._at.delete(p); } });
for (const p of STR) if (!(p in Element_.prototype)) Object.defineProperty(Element_.prototype, p, { get() { return this._at.get(p) || ''; }, set(v) { this.setAttribute(p, v); } });


const cache = new Map();
function splitTop(s, ch) { const out = []; let d = 0, cur = '', q = ''; for (const c of s) { if (q) { cur += c; if (c === q) q = ''; continue; } if (c === '"' || c === "'") { q = c; cur += c; continue; } if (c === '(' || c === '[') d++; if (c === ')' || c === ']') d--; if (c === ch && !d) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
function compile(sel) { let g = cache.get(sel); if (!g) { g = splitTop(sel, ',').map((x) => parseChain(x.trim())); cache.set(sel, g); } return g; }
function parseChain(s) {
  const parts = []; let i = 0, comb = ' ';
  while (i < s.length) {
    while (s[i] === ' ' || s[i] === '>') { if (s[i] === '>') comb = '>'; i++; }
    let j = i, d = 0, q = '';
    while (j < s.length) { const c = s[j]; if (q) { if (c === q) q = ''; } else if (c === '"') q = c; else if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; else if (!d && (c === ' ' || c === '>')) break; j++; }
    parts.push([comb, parseCompound(s.slice(i, j))]); comb = ' '; i = j;
  }
  return parts;
}
function parseCompound(s) {
  const t = []; let m;
  while (s) {
    if ((m = s.match(/^\*/))) { /* any */ }
    else if ((m = s.match(/^[a-zA-Z][\w-]*/))) t.push(['tag', m[0].toLowerCase()]);
    else if ((m = s.match(/^\.([\w-]+)/))) t.push(['cls', m[1]]);
    else if ((m = s.match(/^#([\w-]+)/))) t.push(['id', m[1]]);
    else if ((m = s.match(/^\[([\w-]+)(?:([~^$*|]?=)"?([^"\]]*)"?)?\]/))) t.push(['attr', m[1].toLowerCase(), m[2], m[3]]);
    else if ((m = s.match(/^:not\(((?:[^()]|\([^()]*\))*)\)/))) t.push(['not', compile(m[1])]);
    else if ((m = s.match(/^:scope/))) t.push(['scope']);
    else if ((m = s.match(/^:disabled/))) t.push(['dis']);
    else throw new Error('unsupported selector: ' + s);
    s = s.slice(m[0].length);
  }
  return t;
}
function one(el, t, scope) {
  for (const x of t) {
    if (x[0] === 'tag' && el.localName !== x[1]) return false;
    if (x[0] === 'cls' && !el.classList.contains(x[1])) return false;
    if (x[0] === 'id' && el.id !== x[1]) return false;
    if (x[0] === 'attr') { if (!el.hasAttribute(x[1])) return false; if (x[2] === '=' && el.getAttribute(x[1]) !== x[3]) return false; }
    if (x[0] === 'not' && matchAny(el, x[1], scope)) return false;
    if (x[0] === 'scope' && el !== scope) return false;
    if (x[0] === 'dis' && !el.disabled) return false;
  }
  return true;
}
function matchChain(el, chain, i, scope) {
  if (!one(el, chain[i][1], scope)) return false;
  if (i === 0) return true;
  const comb = chain[i][0]; let p = el.parentNode;
  if (comb === '>') return !!p && p.nodeType === 1 && matchChain(p, chain, i - 1, scope);
  while (p && p.nodeType === 1) { if (matchChain(p, chain, i - 1, scope)) return true; p = p.parentNode; }
  return false;
}
function matchAny(el, group, scope) { return group.some((c) => matchChain(el, c, c.length - 1, scope)); }

const escT = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function ser(n) { if (n.nodeType === 3) return escT(n.nodeValue); if (n.nodeType === 11) return n.childNodes.map(ser).join(''); const a = (n._cls ? ` class="${n._cls}"` : '') + [...n._at].map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`).join(''); return `<${n.localName}${a}>${n._html || ''}${n.childNodes.map(ser).join('')}</${n.localName}>`; }

class Document_ extends Node_ {
  constructor() { super(9); this._active = null; this.cookie = ''; this.title = 'Portal'; this.visibilityState = 'visible'; }
  createElement(t) { return new Element_(t); }
  createElementNS(_, t) { return new Element_(t); }
  createTextNode(v) { return new Text_(String(v)); }
  createDocumentFragment() { return new Fragment_(); }
  getElementById(id) { if (!id) return null; return this.querySelector('#' + id); }
  get activeElement() { return this._active && this._active.isConnected ? this._active : this.body; }
  execCommand() { return true; }
}
const document = new Document_();
document.documentElement = new Element_('html'); document.documentElement.parentNode = document; document.childNodes.push(document.documentElement);
document.head = new Element_('head'); document.body = new Element_('body'); document.documentElement.append(document.head, document.body);

function store() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), _m: m }; }
function install(g = globalThis, { reducedMotion = false, url = 'https://portal.test/raio-x/' } = {}) {
  const win = new Target();
  const def = (k, v) => Object.defineProperty(g, k, { value: v, writable: true, configurable: true });
  def('window', g); def('document', document);
  def('Node', Node_); def('Element', Element_); def('Text', Text_); def('DocumentFragment', Fragment_); def('HTMLElement', Element_);
  def('CustomEvent', Evt); def('Event', Evt);
  g.addEventListener = win.addEventListener.bind(win); g.removeEventListener = win.removeEventListener.bind(win); g.dispatchEvent = win.dispatchEvent.bind(win);
  def('location', Object.assign(new URL(url), { reload() { g.__reloads = (g.__reloads || 0) + 1; }, assign(u) { g.__assigned = u; }, replace(u) { g.__assigned = u; } }));
  def('history', { replaceState: (a, b, u) => { g.__history = u; if (u && u[0] === '#') g.location.hash = u; }, pushState: (a, b, u) => { g.__history = u; if (u && u[0] === '#') g.location.hash = u; } });
  def('navigator', { clipboard: { writeText: async (x) => { g.__clip = x; } }, userAgent: 'mini' });
  def('sessionStorage', store()); def('localStorage', store());
  g.matchMedia = (q) => ({ matches: /reduced-motion/.test(q) ? reducedMotion : false, addEventListener() {}, removeEventListener() {} });
  g.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 0);
  g.cancelAnimationFrame = clearTimeout;
  g.scrollTo = () => {}; g.scrollY = 0;
  def('Image', function () { return new Element_('img'); });
  g.__blobs = [];
  URL.createObjectURL = (b) => { g.__blobs.push(b); return 'blob:x/' + g.__blobs.length; };
  URL.revokeObjectURL = () => {};
  return { document, sinks, attrsLog, scrolls };
}
module.exports = { install, document, sinks, attrsLog, scrolls, ser, Evt, Element_, Text_, Node_ };
