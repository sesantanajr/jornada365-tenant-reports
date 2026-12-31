/* Tenant Jornada365 — core: i18n, DOM helpers, theme/language, API, motion effects. No build step. */
(function () {
  'use strict';
  const CFG = window.J365TP || {};
  // The active language can change without a reload (signed-in portal), so these are mutable.
  let DICT = CFG.i18n || {};
  let INTL = CFG.intl || 'pt-BR';
  const RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;

  /* ------------------------------------------------------------ i18n (keys are the Portuguese text) */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let PATTERNS = [];
  let MEMO = new Map(); // translations are looked up for every cell and search keystroke
  function compile() {
    PATTERNS = [];
    MEMO = new Map();
    for (const [k, v] of Object.entries(DICT)) {
      if (!k.includes('{')) continue;
      if ((k.replace(/\{[ns]\}/g, '').match(/\p{L}/gu) || []).length < 3) continue; // too generic
      const parts = k.split(/(\{[ns]\})/);
      const src = '^' + parts.map((p) => (p === '{n}' ? '([\\d.,\\s%+\\-−—]+|—)' : p === '{s}' ? '(.+?)' : reEsc(p))).join('') + '$';
      // Cheap pre-filter: the longest literal chunk must appear in the text before the regex runs.
      const need = parts.filter((p) => !/^\{[ns]\}$/.test(p)).sort((a, b) => b.length - a.length)[0] || '';
      try { PATTERNS.push([new RegExp(src, 's'), v, src.length, need]); } catch (e) { /* ignore */ }
    }
    PATTERNS.sort((a, b) => b[2] - a[2]);
  }
  compile();

  /** The dictionary in an answer: an object of texts, or an error. */
  async function dictionaryOf(res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const dict = await res.json();
    if (!dict || typeof dict !== 'object' || Array.isArray(dict)) throw new Error('invalid dictionary');
    return dict;
  }
  /* The texts of the page's language. Portuguese needs none (the keys are the texts) and a page may
     bring its dictionary inside (CFG.i18n). A page sent without it reads the versioned file of its
     language once, and the browser keeps it. Whoever draws a first screen waits with whenReady(): a
     text drawn before the dictionary arrived would stay in Portuguese. */
  let ready = true; // or the promise of the dictionary on its way
  if (!CFG.i18n && CFG.dictUrl && (CFG.lang || 'pt-BR') !== 'pt-BR') {
    ready = withDeadline(15000, null, (signal) => fetch(CFG.dictUrl, { credentials: 'same-origin', signal }).then(dictionaryOf), new Error('timeout'))
      .then((dict) => { DICT = dict; compile(); }, () => {
        // Without its dictionary the page is in Portuguese and says so; the next visit asks for the file again.
        CFG.lang = 'pt-BR'; CFG.intl = 'pt-BR'; INTL = 'pt-BR';
        document.documentElement.lang = 'pt-BR';
      })
      .then(() => { ready = true; });
  }
  /** Calls fn when the texts of the page's language are in memory: at once when they already are. */
  function whenReady(fn) {
    if (ready === true) fn();
    else ready.then(fn);
  }

  const has = (key) => Object.prototype.hasOwnProperty.call(DICT, key);
  /** A label is the same text with or without its colon. */
  const label = (s) => (s.endsWith(':')
    ? (has(s) ? DICT[s] : (has(s.slice(0, -1)) ? DICT[s.slice(0, -1)] + ':' : s))
    : (has(s + ':') ? DICT[s + ':'].replace(/\s*:$/, '') : s));

  function lookup(s) {
    if (!s || typeof s !== 'string' || !DICT) return s;
    if (has(s)) return DICT[s];
    const tr = s.trim();
    if (tr !== s && has(tr)) return s.replace(tr, DICT[tr]);
    for (const [re, tpl, , need] of PATTERNS) {
      if (need && !s.includes(need)) continue;
      const m = s.match(re);
      if (m) { let i = 0; return tpl.replace(/\{[ns]\}/g, () => lookup(m[++i] ?? '')); }
    }
    // "Label: detail" (warnings, errors): label and detail are translated independently.
    const pos = s.indexOf(': ');
    if (pos > 0 && pos < 160) {
      const pre = s.slice(0, pos + 1), rest = s.slice(pos + 2);
      const p2 = label(pre);
      const r2 = rest ? lookup(rest) : rest;
      if (p2 !== pre || r2 !== rest) return p2 + ' ' + r2;
    }
    return label(s);
  }
  /** t('Contas inativas há mais de {n} dias', { n: 90 }) */
  function t(s, vars) {
    let out;
    if (typeof s === 'string' && s.length < 400) {
      out = MEMO.get(s);
      if (out === undefined) { out = lookup(s); if (MEMO.size > 40000) MEMO.clear(); MEMO.set(s, out); }
    } else out = lookup(s);
    if (vars && typeof out === 'string') for (const [k, v] of Object.entries(vars)) out = out.split('{' + k + '}').join(String(v));
    return out;
  }

  /* ------------------------------------------------------------ DOM */
  const TR_ATTRS = new Set(['placeholder', 'title', 'aria-label', 'alt', 'data-tip']);
  /** Element builder. Text children and a few attributes are translated automatically. */
  const h = (tag, attrs, ...children) => {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : (TR_ATTRS.has(k) ? t(String(v)) : v));
    }
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(typeof c === 'string' ? document.createTextNode(t(c)) : (typeof c === 'number' ? document.createTextNode(String(c)) : c));
    }
    return el;
  };
  /** Text that must not be translated (names, codes). */
  const raw = (s) => document.createTextNode(String(s ?? ''));
  const svg = (markup, cls = '') => { const s = document.createElement('span'); s.className = 'svgw ' + cls; s.innerHTML = markup; return s; };

  /* ------------------------------------------------------------ formatting (active locale) */
  const calendarDate = /^\d{4}-\d{2}-\d{2}$/;
  const dateFormats = new Map();
  function datesForLocale() {
    if (!dateFormats.has(INTL)) {
      dateFormats.set(INTL, {
        calendar: new Intl.DateTimeFormat(INTL, { timeZone: 'UTC' }),
        localDay: new Intl.DateTimeFormat(INTL),
        localTime: new Intl.DateTimeFormat(INTL, { dateStyle: 'short', timeStyle: 'short' }),
      });
    }
    return dateFormats.get(INTL);
  }
  // Microsoft fills some dates it does not have with the year 1.
  const noDate = (iso) => !iso || String(iso).startsWith('0001-');
  function fmtDay(iso) {
    if (noDate(iso)) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    // Graph date-only fields represent a calendar day regardless of the viewer's time zone.
    return (calendarDate.test(iso) ? datesForLocale().calendar : datesForLocale().localDay).format(date);
  }
  function fmtDate(iso) {
    if (noDate(iso)) return '—';
    if (calendarDate.test(iso)) return fmtDay(iso);
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : datesForLocale().localTime.format(date);
  }
  const numberFormats = new Map(); // toLocaleString() builds a formatter on every call
  function num(n) {
    if (n === null || n === undefined || n === '') return '—';
    if (!numberFormats.has(INTL)) numberFormats.set(INTL, new Intl.NumberFormat(INTL));
    return numberFormats.get(INTL).format(Number(n));
  }
  function sleep(ms, signal) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const cancel = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, ms);
      signal?.addEventListener('abort', cancel, { once: true });
    });
  }

  /* ------------------------------------------------------------ cookies, theme, language */
  const cookie = {
    get: (k) => { const m = document.cookie.match(new RegExp('(?:^|; )' + reEsc(k) + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; },
    set: (k, v, days = 365) => { document.cookie = `${k}=${encodeURIComponent(v)}; Max-Age=${days * 86400}; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`; },
  };
  // Light is the default; dark only when the visitor chose it (cookie j365_theme=dark).
  let memTheme = '';
  const theme = {
    pref: () => { const v = cookie.get('j365_theme') || memTheme; return v === 'dark' ? 'dark' : 'light'; },
    resolved() { return this.pref(); },
    apply() { document.documentElement.dataset.theme = this.resolved(); document.documentElement.dataset.themePref = this.pref(); const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', this.pref() === 'dark' ? '#030d1b' : '#f4f8fc'); },
    set(v) { memTheme = v; cookie.set('j365_theme', v); this.apply(); document.dispatchEvent(new CustomEvent('j365:theme')); },
    cycle() { this.set(this.pref() === 'dark' ? 'light' : 'dark'); },
  };
  theme.apply();

  /* Language switch. The signed-in portal swaps the dictionary in place (reports already generated stay
     in this tab); elsewhere — or if the dictionary can't be fetched — the page reloads. A plain
     location.replace() to the same URL with a #view would only scroll, never reload. */
  const LANG_META = { 'pt-BR': ['pt-BR', 'pt-BR'], es: ['es', 'es'], en: ['en-US', 'en'] };
  async function setLang(code) {
    if (!LANG_META[code] || code === CFG.lang) return;
    cookie.set('j365_lang', code);
    // A "?lang=" left in the address would win over the cookie on the next reload.
    const u = new URL(location.href);
    if (u.searchParams.has('lang')) { u.searchParams.delete('lang'); try { history.replaceState(null, '', u.toString()); } catch (e) { /* ignore */ } }
    if (typeof window.J365Relang === 'function') {
      try {
        let dict = {};
        if (code !== 'pt-BR') {
          dict = await dictionaryOf(await fetch((CFG.langBase || '') + code + '.json?ver=' + encodeURIComponent(CFG.assetVersion || CFG.version || ''), { credentials: 'same-origin', cache: 'force-cache' }));
        }
        DICT = dict; compile();
        CFG.lang = code; CFG.intl = LANG_META[code][0]; INTL = CFG.intl;
        // A later sign-in (expired session) must keep the language chosen here.
        if (CFG.loginUrl) { try { const lu = new URL(CFG.loginUrl, location.href); if (lu.searchParams.has('lang')) { lu.searchParams.set('lang', code); CFG.loginUrl = lu.toString(); } } catch (e) { /* ignore */ } }
        document.documentElement.lang = LANG_META[code][1];
        pageTitle();
        window.J365Relang(code);
        return;
      } catch (e) { /* fall through to a full reload */ }
    }
    location.reload();
  }

  /* The title of the tab follows the screen, in the language of the page. */
  const TAGLINE = 'Raio-X do seu tenant Microsoft 365';
  let screenShown = '', orgShown = '';
  /**
   * pageTitle('Dispositivos') names a screen, and pageTitle('Dispositivos', 'Contoso') the organization
   * it is of: two tenants open side by side are told apart. pageTitle('') is the home, and pageTitle()
   * repeats the last one. The name of the organization is said as it came, never translated.
   */
  function pageTitle(screen, org = '') {
    if (screen !== undefined) {
      screenShown = String(screen ?? '');
      orgShown = screenShown ? String(org ?? '') : '';
    }
    const base = CFG.brand || CFG.appName || 'Tenant Jornada365';
    const title = screenShown ? [t(screenShown), orgShown, base].filter(Boolean).join(' · ') : `${base} · ${t(TAGLINE)}`;
    if (document.title !== title) document.title = title;
  }

  const ICON_THEME = {
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  };
  /** Two-state toggle: the icon shows the theme you switch to (moon → dark, sun → light). */
  function themeToggle() {
    const label = { light: 'Mudar para o tema escuro', dark: 'Mudar para o tema claro' };
    const b = h('button', { class: 'icon-btn theme-btn', type: 'button' });
    const paint = () => { const p = theme.pref(); b.innerHTML = ICON_THEME[p]; b.setAttribute('aria-label', t(label[p])); b.title = t(label[p]); b.setAttribute('aria-pressed', p === 'dark' ? 'true' : 'false'); };
    paint();
    b.addEventListener('click', () => { theme.cycle(); paint(); });
    const onTheme = () => { if (!b.isConnected) { document.removeEventListener('j365:theme', onTheme); return; } paint(); };
    document.addEventListener('j365:theme', onTheme);
    return b;
  }
  function langSwitch() {
    const langs = CFG.langs || [{ code: 'pt-BR', short: 'PT', label: 'Português' }, { code: 'es', short: 'ES', label: 'Español' }, { code: 'en', short: 'EN', label: 'English' }];
    const wrap = h('div', { class: 'lang-switch', role: 'group', 'aria-label': 'Idioma' });
    const pill = h('i', { class: 'lang-pill', 'aria-hidden': 'true' });
    wrap.append(pill);
    langs.forEach((l, i) => {
      const active = l.code === (CFG.lang || 'pt-BR');
      const b = h('button', { type: 'button', class: active ? 'on' : '', lang: l.code, title: l.label, 'aria-pressed': active ? 'true' : 'false', onclick: () => { if (!active) setLang(l.code); } }, raw(l.short));
      if (active) wrap.style.setProperty('--li', i);
      wrap.append(b);
    });
    return wrap;
  }

  /* ------------------------------------------------------------ brand */
  const MS_LOGO = '<svg viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>';
  const CLOUD_PATH = 'M31 76h63c13.3 0 24-10.4 24-23.4 0-12.2-9.6-22.2-21.8-23.3C93.4 15.8 81.1 6 66.5 6 51.6 6 39.1 16.4 36 30.3c-.8-.1-1.6-.1-2.4-.1C19.5 30.2 8 41 8 53.6 8 66.3 18.5 76 31 76z';
  const cloudSvg = (id = 'jc' + Math.random().toString(36).slice(2, 7)) => `<svg viewBox="0 0 126 84" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#50d8f8"/><stop offset=".55" stop-color="#00b0ff"/><stop offset="1" stop-color="#0068b8"/></linearGradient></defs><path d="${CLOUD_PATH}" fill="none" stroke="url(#${id})" stroke-width="6" stroke-linejoin="round"/></svg>`;
  /** The logo the operator configured, with light/dark variants. Without one, the name given to the portal or the mark of Jornada 365. */
  function logo(cls = '') {
    const L = CFG.logo || {};
    if (!L.light && CFG.brand && CFG.brand !== CFG.appName) return h('b', { class: 'brand-name ' + cls }, raw(CFG.brand));
    if (!L.light) return h('span', { class: 'logo logo-fallback ' + cls },
      svg('<svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true"><path fill="#3157e6" d="M4 19 18 5q2-2 4 0l9 9q2 2 0 4L17 32q-2 2-4 0l-9-9q-2-2 0-4Z"/><path fill="#598dff" d="M4 12 15 1q2-2 4 0l9 9q2 2 0 4L17 25q-2 2-4 0l-9-9q-2-2 0-4Z"/><path fill="#82edec" d="m7 9 8-8q2-2 4 0l6 6-8 8q-2 2-4 0Z"/></svg>'),
      h('b', null, raw('Jornada'), h('em', null, raw('365'))));
    return h('span', { class: 'logo ' + cls },
      h('img', { class: 'logo-light', src: L.light, alt: CFG.brand || 'Jornada 365', decoding: 'async' }),
      h('img', { class: 'logo-dark', src: L.dark || L.light, alt: '', 'aria-hidden': 'true', decoding: 'async' }));
  }

  /* ------------------------------------------------------------ API */
  /** Observe a shared promise without discarding other callers when one stops waiting. */
  function waitFor(promise, signal) {
    if (!signal) return promise;
    return new Promise((resolve, reject) => {
      const cancel = () => reject(signal.reason);
      if (signal.aborted) cancel();
      else signal.addEventListener('abort', cancel, { once: true });
      promise.then(
        (value) => { signal.removeEventListener('abort', cancel); resolve(value); },
        (error) => { signal.removeEventListener('abort', cancel); reject(error); }
      );
    });
  }

  /** `work` receives the signal and a function that restarts the clock when there was progress. */
  function withDeadline(ms, signal, work, error) {
    if (!ms) return work(signal, () => {});
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
    let timer, ended = false;
    const restart = () => {
      clearTimeout(timer);
      if (!ended) timer = setTimeout(() => controller.abort(error), ms);
    };
    restart();
    const promise = Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return work(controller.signal, restart);
    });
    return waitFor(promise, controller.signal).finally(() => {
      ended = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    });
  }

  function api(path, opts = {}) {
    if (!opts.timeout) return requestApi(path, opts, opts.signal);
    const error = Object.assign(new Error(t('O servidor demorou para responder. Tente novamente.')), { status: 408 });
    return withDeadline(opts.timeout, opts.signal, (signal) => requestApi(path, opts, signal), error);
  }

  /**
   * Which session this browser has now, when the portal refused the token this page holds. Another tab
   * may have signed in again: the page takes the token of that session only when it belongs to the
   * person the page was drawn for. The calls refused together share one question.
   *   'same' (token taken) | 'other' (somebody else's session) | 'none' (nobody is signed in) | 'unknown'
   */
  let asking = null;
  function sessionNow() {
    if (!asking) {
      const late = new Error('timeout');
      // Keep the Origin required by auth/state even with no-referrer on the page.
      // The only referrer for local API calls is the origin, never a callback URL.
      asking = withDeadline(20000, null, (signal) => fetch(CFG.restUrl + 'auth/state', {
        method: 'POST', mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
        referrer: location.origin + '/', referrerPolicy: 'same-origin', signal,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: '{}',
      }).then((res) => res.json()), late).then((now) => {
        if (!now || typeof now !== 'object') return 'unknown';
        if (now.ok === true) {
          if (!now.nonce || !now.person) return 'unknown';
          if (!CFG.person || now.person !== CFG.person) return 'other';
          CFG.nonce = String(now.nonce);
          if (now.logoutUrl) CFG.logoutUrl = String(now.logoutUrl);
          return 'same';
        }
        return now.code === 'signed_out' ? 'none' : 'unknown';
      }).catch(() => 'unknown').finally(() => { asking = null; });
    }
    return asking;
  }

  /** The wait a failed answer asks for, in seconds: the Retry-After header, or the number the portal puts in the answer. */
  function waitAsked(res, data) {
    const asked = String(res.headers.get('Retry-After') || data?.data?.retry_after || '');
    if (!asked) return 0;
    const seconds = /^\d+$/.test(asked) ? Number(asked) : Math.ceil((Date.parse(asked) - Date.now()) / 1000);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  }

  async function requestApi(path, opts, signal, renewed = false, asked = false) {
    signal?.throwIfAborted();
    const headers = { 'Content-Type': 'application/json', 'X-J365-Nonce': CFG.nonce || '', 'X-Requested-With': 'XMLHttpRequest', 'X-J365-Lang': CFG.lang || 'pt-BR' };
    if (opts.reportOnly) headers['X-J365-Report-Only'] = '1';
    // Per-tenant model: the admin's delegated tokens (this tab only) go with every call; never stored by the server.
    const A = window.J365Auth;
    const tokens = !opts.anon && A && A.enabled() && CFG.authenticated;
    if (tokens) {
      try { Object.assign(headers, await A.headers(!!opts.exo)); }
      catch (e) {
        signal?.throwIfAborted();
        if (e.reauth && !opts.passive) { A.resume(); throw new Error('reauth'); }
        throw e;
      }
    }
    signal?.throwIfAborted();
    let url = CFG.restUrl + path;
    if (opts.query) {
      const target = new URL(url, location.href);
      for (const [key, value] of Object.entries(opts.query)) {
        if (value != null && value !== '') target.searchParams.set(key, String(value));
      }
      url = target.href;
    }
    const res = await fetch(url, {
      method: opts.method || 'GET',
      mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
      referrer: location.origin + '/', referrerPolicy: 'same-origin',
      headers,
      signal,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }).catch((e) => { throw unreachable(e); });
    let data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON */ }
    signal?.throwIfAborted();
    // Expired or revoked delegated token: renew it once and repeat the call; otherwise renew the sign-in.
    if (res.status === 401 && opts.passive) throw Object.assign(new Error('unauthenticated'), { status: 401 });
    if (res.status === 401 && data && data.code === 'j365_token' && tokens) {
      if (!renewed) {
        try { await A.token('graph', true); return requestApi(path, opts, signal, true, asked); }
        catch (e) { if (!e.reauth) throw e; }
      }
      signal?.throwIfAborted();
      A.resume();
      throw new Error('reauth');
    }
    if (res.status === 401 && !opts.wp) { document.dispatchEvent(new CustomEvent('j365:unauth', { detail: { message: (data && data.message) || '' } })); throw new Error('unauthenticated'); }
    // The token of this page belongs to a session the browser no longer has. With the token of the
    // session it has now, the call is repeated once; a session of somebody else, or none, ends the page.
    if (res.status === 403 && data && data.code === 'j365_csrf' && !asked && !opts.anon && CFG.authenticated) {
      const now = await sessionNow();
      signal?.throwIfAborted();
      if (now === 'same') return requestApi(path, opts, signal, renewed, true);
      if (now === 'none' || now === 'other') {
        if (opts.passive) throw Object.assign(new Error('unauthenticated'), { status: 401 });
        document.dispatchEvent(new CustomEvent('j365:unauth', { detail: { message: now === 'other' ? ENDED.other : ENDED.expired } }));
        throw new Error('unauthenticated');
      }
    }
    if (res.ok && (!data || typeof data !== 'object')) {
      throw Object.assign(new Error(t('O servidor devolveu uma resposta inválida.')), { status: 502 });
    }
    if (!res.ok || (data && data.ok === false)) {
      const err = new Error(t((data && data.message) || `Erro HTTP ${res.status}`));
      err.data = data; err.status = res.status;
      const wait = waitAsked(res, data);
      if (wait) err.retryAfter = wait;
      throw err;
    }
    return data;
  }

  /**
   * Why a session ended, as the sign-in screen may say it. The texts are these and no other: what the
   * portal answers is matched against them (notice()), and anything else becomes the last one.
   */
  const ENDED = {
    expired: 'Sua sessão expirou. Entre novamente.',
    session: 'Sessão expirada. Entre novamente.',
    revoked: 'Suas sessões foram revogadas no Entra ID. Entre novamente.',
    role: 'Sua conta ou função de diretório não permite mais o acesso. Entre novamente.',
    access: 'O acesso adicional da sua conta a este portal terminou. Peça a um Global Administrator ou Privileged Role Administrator para renová-lo.',
    refused: 'O Microsoft Graph recusou a leitura da sua conta e das suas funções. Entre novamente.',
    renewal: 'Sua autorização da Microsoft expirou. Entre novamente.',
    left: 'Você saiu do portal em outra aba deste navegador.',
    other: 'Outra conta entrou no portal neste navegador. Entre novamente para continuar.',
    over: 'Sua sessão terminou. Entre novamente.',
  };
  /** The fixed text for a code of ENDED, or for one of its texts in Portuguese or in the language of the page. */
  function notice(given) {
    const text = String(given ?? '').trim();
    if (!text) return '';
    if (Object.prototype.hasOwnProperty.call(ENDED, text)) return t(ENDED[text]);
    for (const known of Object.values(ENDED)) if (text === known || text === t(known)) return t(known);
    return t(ENDED.over);
  }

  /* ------------------------------------------------------------ script errors */
  /** A request that did not leave the browser or lost its connection (each browser has its own text). */
  const connectionLost = (e) => !!e?.lost || (e instanceof TypeError && /fetch|network|load failed/i.test(e.message));
  const reportedErrors = new Set();
  /**
   * Is this a mistake in our scripts? When the site collects script errors, the portal is told the type of
   * the error, our file and line, and the screen. The message stays here because it may carry data.
   */
  function scriptError(error) {
    if (!/^(Type|Reference|Range|Syntax)Error$/.test(error?.name || '') || connectionLost(error)) return false;
    const [, file, line, column] = String(error.stack || '').match(/\b(core|auth|finder|charts|tables|landing|portal|xlsx|overview|identity|devices|directory|licensing|scores|workloads|security|admin|selfcheck)\.js[^\s:)]*:(\d+):(\d+)/) || [];
    const where = file ? `${file}.js:${line}:${column}` : '';
    if (where && CFG.telemetry && CFG.authenticated && reportedErrors.size < 10 && !reportedErrors.has(where)) {
      reportedErrors.add(where);
      api('client-error', { method: 'POST', passive: true, timeout: 15000, body: { name: error.name, where, view: location.hash.replace(/^#/, '') } }).catch(() => {});
    }
    return true;
  }
  window.addEventListener('error', (e) => scriptError(e.error));
  window.addEventListener('unhandledrejection', (e) => scriptError(e.reason));

  /** A request that did not reach the portal, in words of the page instead of the browser's. */
  const unreachable = (e) => (connectionLost(e) ? Object.assign(new Error(t('Não foi possível falar com o portal. Tente novamente.')), { lost: true }) : e);

  /** WordPress-authenticated calls (portal operator only). */
  const wpApi = (path, body) => fetch(CFG.restUrl + path, {
    method: 'POST', mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
    referrer: location.origin + '/', referrerPolicy: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': (CFG.setup && CFG.setup.nonce) || '' },
    body: JSON.stringify(body || {}),
  }).catch((e) => { throw unreachable(e); }).then(async (res) => {
    let data = null; try { data = await res.json(); } catch (e) { /* */ }
    if (!res.ok || !data || data.ok === false) { const err = new Error(t((data && data.message) || `Erro HTTP ${res.status}`)); err.data = data; err.status = res.status; throw err; }
    return data;
  });

  /** Copies, and says on the button whether the browser did it. Resolves to true when it did. */
  async function copyText(text, btn) {
    let copied = true;
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.append(ta); ta.select();
      try { copied = document.execCommand('copy') !== false; } catch (refused) { copied = false; }
      ta.remove();
    }
    if (!btn || btn.hasAttribute('data-said')) return copied;
    const face = [...btn.childNodes]; // icon and label come back after the notice
    btn.setAttribute('data-said', '');
    btn.replaceChildren(t(copied ? 'Copiado ✓' : 'Não foi possível copiar'));
    if (copied) btn.classList.add('copied');
    setTimeout(() => { btn.replaceChildren(...face); btn.classList.remove('copied'); btn.removeAttribute('data-said'); }, copied ? 1800 : 3200);
    return copied;
  }

  /** Where the notices appear. It is on the page before the first of them, so that a screen reader says that one too. */
  function toastHost() {
    let host = document.querySelector('.toasts');
    if (!host && document.body) { host = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(host); }
    return host;
  }
  toastHost();
  function toast(message, type = 'info', ms = 4200) {
    const host = toastHost();
    if (!host) return;
    const el = h('div', { class: 'toast ' + type }, message);
    host.append(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
  }

  /* A group of options drawn with buttons (role="radio") answers the arrow keys as radios do: the next
     option takes the focus and is chosen. Radios of the browser already do, and so does a group that
     handles the key itself. */
  document.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const option = e.target?.closest?.('[role="radio"]');
    const group = option?.closest('[role="radiogroup"]');
    if (!group) return;
    const options = [...group.querySelectorAll('[role="radio"]')].filter((o) => !o.disabled && o.getAttribute('aria-disabled') !== 'true');
    const next = options[(options.indexOf(option) + step + options.length) % options.length];
    if (!next || next === option) return;
    e.preventDefault();
    next.click();
    // A group may draw itself again when the choice changes: the focus goes to the option now chosen.
    (group.querySelector('[role="radio"][aria-checked="true"]') || next).focus();
  });

  /* ------------------------------------------------------------ dialogs */
  /** What the keyboard reaches inside an element, in the order of the page. */
  const reachable = (scope) => [...scope.querySelectorAll('button,a[href],input,select,textarea,summary,[tabindex]')]
    .filter((el) => !el.disabled && el.type !== 'hidden' && el.getAttribute('tabindex') !== '-1' && el.offsetParent !== null);
  /**
   * Puts the keyboard where a dialog, or a step of an assistant, starts: the element its author marked
   * (data-autofocus), else `fallback` — the container, which a screen reader announces by its name.
   * Nothing is chosen by guessing: Enter on a button could confirm something, and a field far down
   * would scroll the content away from its beginning.
   */
  function focusInto(scope, fallback = scope) {
    const marked = [...scope.querySelectorAll('[data-autofocus]')].find((el) => !el.disabled && el.offsetParent !== null);
    if (marked) marked.focus();
    else fallback?.focus({ preventScroll: true });
  }

  /* While a dialog is open nothing else on the page can be reached, by keyboard, pointer or screen
     reader; with one dialog over another, only the one on top. What the dialogs made inert is kept,
     so that only that is given back. The notices (.toasts) stay audible. */
  const openDialogs = [];
  const hushed = new Set();
  function hush() {
    const top = openDialogs.length ? openDialogs[openDialogs.length - 1].bg : null;
    for (const el of [...hushed]) if (!top || el === top || !el.isConnected) { el.inert = false; hushed.delete(el); }
    if (!top) return;
    for (const el of [...document.body.children]) {
      if (el === top || el.inert || el.classList.contains('toasts')) continue;
      el.inert = true;
      hushed.add(el);
    }
  }
  let dialogCount = 0;
  const closeDialogs = () => { for (const close of [...openDialogs].reverse()) close(); };
  /**
   * Dialog over the page: the keyboard starts inside it (focusInto), stays inside while it is open and
   * goes back to what opened it. Esc closes the one on top. A dialog can open another one over it.
   */
  function dialog({ title, body, wide = false, onClose = null, dismissable = true, cls = '' }) {
    const opener = document.activeElement;
    const titleId = 'dlg-t' + (++dialogCount);
    const bg = h('div', { class: 'dlg-bg', role: 'presentation' });
    const close = () => {
      const place = openDialogs.indexOf(close);
      if (place < 0) return;
      openDialogs.splice(place, 1);
      bg.classList.add('out');
      setTimeout(() => bg.remove(), 220);
      document.removeEventListener('keydown', onKey);
      hush();
      bg.inert = true; // nothing is clicked in a dialog that is leaving
      // Back to what opened it; when that is gone, to the dialog that is now on top.
      const under = openDialogs.length ? openDialogs[openDialogs.length - 1].box : null;
      if (opener && opener !== document.body && opener.isConnected && opener.focus) opener.focus();
      else under?.focus({ preventScroll: true });
      if (onClose) onClose();
    };
    const head = h('div', { class: 'dlg-head' }, h('h2', { id: titleId }, title), dismissable ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Fechar', onclick: close, html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' }) : null);
    const content = body && body.classList && body.classList.contains('dlg-body') ? body : h('div', { class: 'dlg-body' }, body);
    const box = h('div', { class: 'dlg ' + (wide ? 'wide ' : '') + cls, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' }, head, content);
    bg.append(box);
    close.bg = bg;
    close.box = box;
    openDialogs.push(close);
    if (dismissable) bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    const onKey = (e) => {
      if (openDialogs[openDialogs.length - 1] !== close) return; // only the dialog on top answers
      if (e.key === 'Escape' && dismissable) { e.stopImmediatePropagation?.(); close(); return; }
      if (e.key !== 'Tab') return;
      // Tab turns around at both ends, and comes back when the focus was left on the page: a step of an
      // assistant may remove the very button that had it. (Where the browser knows `inert`, it also holds.)
      const stops = reachable(box);
      const active = document.activeElement;
      const at = stops.indexOf(active);
      if (!stops.length) { e.preventDefault(); box.focus({ preventScroll: true }); return; }
      if (!box.contains(active) || (e.shiftKey ? at === 0 || active === box : at === stops.length - 1)) {
        e.preventDefault();
        stops[e.shiftKey ? stops.length - 1 : 0].focus();
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.append(bg);
    hush();
    requestAnimationFrame(() => {
      bg.classList.add('in');
      // Whoever opened the dialog may already have put the focus where it wants it.
      if (openDialogs[openDialogs.length - 1] === close && !box.contains(document.activeElement)) focusInto(content, box);
    });
    return { el: box, close, body };
  }

  /** Quote a semicolon-delimited CSV field and protect formula-like text on import. */
  function quoteCsvField(value) {
    const isFormulaLike = typeof value === 'string' && /^(?:[\t\r\n]|[\s\u200b]*[=+\-@＝＋－＠])/.test(value);
    const text = (isFormulaLike ? "'" : '') + String(value);
    return '"' + text.replace(/"/g, '""') + '"';
  }

  const SLICE_MS = 24;
  let sliceEnd = 0;
  /**
   * For loops over tens of thousands of rows: null while the current slice of time lasts, then a
   * promise that lets the browser draw and answer the user.
   *   const pause = breathe(); if (pause) await pause;
   * It waits for a message because a timer can take a whole second in a tab in the background.
   */
  const breathe = () => (performance.now() < sliceEnd ? null : new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); sliceEnd = performance.now() + SLICE_MS; resolve(); };
    port2.postMessage(0);
  }));

  window.J365 = { quoteCsvField, breathe, scriptError, connectionLost, CFG, RM, t, h, raw, svg, esc, fmtDate, fmtDay, num, sleep, cookie, theme, setLang, themeToggle, langSwitch, logo, cloudSvg, MS_LOGO, api, withDeadline, waitFor, wpApi, copyText, toast, dialog, closeDialogs, focusInto, whenReady, pageTitle, notice, unreachable };
})();
