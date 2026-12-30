/* Tenant Jornada365 — the check of the reports: every screen of the profile is asked to Microsoft again and says what came back.
   A view pack: portal.js hands over its building blocks and this screen registers itself. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const { App, badge, CFG, DataTable, fmtDate, h, harvestViews, icon, J, kpis, kv, modal, num, raw, reportScreens, t, toast, views, workspace } = P;

  /* What a screen answered, from the best to the worst. "partial": the report came, with parts Microsoft did not deliver. */
  const STATES = {
    idle: ['Não verificado', ''],
    running: ['Verificando…', 'info'],
    ok: ['Completo', 'ok'],
    partial: ['Com limitações', 'warn'],
    waiting: ['Pausado', 'warn'],
    consent: ['Aguarda permissão', 'info'],
    license: ['Requer licença', 'warn'],
    access: ['Sem acesso', 'danger'],
    failed: ['Falhou', 'danger'],
  };
  const ORDER = Object.keys(STATES);
  const REFUSED = ['license', 'access'];
  // "authorization" is a 401 of the service itself: Microsoft refused the read, and no approval is pending.
  const KINDS = { access: 'access', license: 'license', consent: 'consent', authorization: 'access', checkpoint: 'waiting' };
  const PENDING = 'Uma permissão deste relatório aguarda a aprovação de um administrador. O relatório não foi consultado.';
  const size = (rows) => (rows ? (rows.length ?? rows.size ?? 0) : 0);
  const sum = (list, read) => list.reduce((n, x) => n + (+read(x) || 0), 0);
  /** The session a check belongs to: the same person in the same tenant, even after the account is read again. */
  const session = () => (App.me ? (App.me.tenant?.id || '') + '|' + (App.me.user?.upn || '') : '');

  /* One check for the session of this tab. It belongs to the tab, not to the screen: it goes on while other screens are read. */
  let run = null;

  const blank = (screen) => ({ ...screen, state: screen.off ? 'consent' : 'idle', parts: [], indicators: null, rows: null, limits: 0, calls: 0, generatedAt: null });

  /** One report panel of a screen, as the collection left it. */
  function part(section) {
    const state = section.error ? KINDS[section.issue] || 'failed' : (section.limits || []).length || section.coverageNote ? 'partial' : 'ok';
    return {
      title: section.report || '', state, reason: section.error || '', headline: section.issueTitle || '',
      limits: section.error ? [] : section.limits || [],
      indicators: (section.kpis || []).length, rows: sum(section.tables || [], (table) => size(table.rows)),
      calls: +section.cost?.requests || 0, generatedAt: section.generatedAt || null,
    };
  }

  /** A screen is as good as its panels: all delivered, some delivered (limitations), or none (the worst refusal). */
  function settle(row, sections) {
    row.parts = sections.map(part);
    const delivered = row.parts.filter((p) => !p.reason);
    if (!row.parts.length) row.state = 'failed';
    else if (!delivered.length) row.state = row.parts.reduce((worst, p) => (ORDER.indexOf(p.state) > ORDER.indexOf(worst) ? p.state : worst), 'waiting');
    else row.state = delivered.length < row.parts.length || delivered.some((p) => p.state === 'partial') ? 'partial' : 'ok';
    row.indicators = delivered.length ? sum(delivered, (p) => p.indicators) : null;
    row.rows = delivered.length ? sum(delivered, (p) => p.rows) : null;
    row.limits = sum(row.parts, (p) => p.limits.length) + (delivered.length ? row.parts.length - delivered.length : 0);
    row.calls = sum(row.parts, (p) => p.calls);
    row.generatedAt = delivered.map((p) => p.generatedAt).filter(Boolean).sort().pop() || null;
  }

  /** The line of the table: what was not read, or why nothing was. */
  function finding(row) {
    if (row.off) return t(PENDING);
    if (row.state === 'idle' || row.state === 'running' || row.state === 'ok') return '';
    const refused = row.parts.filter((p) => p.reason);
    const named = (p) => (row.parts.length > 1 && p.title ? p.title + ': ' : '') + (p.headline || p.reason);
    if (refused.length === row.parts.length) return [...new Set(refused.map(named))].join(' · ');
    // A part with a name was not read; a remark without one is said as the collection wrote it.
    const limits = row.parts.flatMap((p) => p.limits);
    const unread = [...refused.map(named), ...limits.filter((l) => l.section).map((l) => t(l.section))];
    const remarks = limits.filter((l) => !l.section).map((l) => t(l.text));
    const some = (list) => list.slice(0, 3).join('; ') + (list.length > 3 ? '; ' + t('e mais {n}', { n: num(list.length - 3) }) : '');
    return [unread.length ? t('Não lido: {s}', { s: some(unread) }) : '', some(remarks)].filter(Boolean).join(' · ');
  }
  /** Everything the check knows about a screen, in one text: the column that only the Excel file has. */
  function everything(row) {
    if (row.off) return t(PENDING);
    return row.parts.flatMap((p) => [
      ...(p.reason ? [(row.parts.length > 1 && p.title ? p.title + ': ' : '') + p.reason] : []),
      ...p.limits.map((l) => (l.section ? t(l.section) + ': ' : '') + l.text),
    ]).join(' | ');
  }

  function details(row) {
    const [label, tone] = STATES[row.state];
    const body = h('div', { class: 'check-detail' }, h('p', { class: 'check-verdict' }, badge(label, tone), h('span', { class: 'muted' }, row.group)));
    if (row.off) body.append(h('div', { class: 'alert info' }, PENDING));
    for (const p of row.parts) {
      const box = h('section', { class: 'check-part' });
      if (row.parts.length > 1) box.append(h('h3', null, raw(p.title || t(row.label)), raw(' '), badge(STATES[p.state][0], STATES[p.state][1])));
      if (p.reason) box.append(h('div', { class: 'alert ' + (STATES[p.state][1] === 'danger' ? 'danger' : 'warn') }, raw(p.reason)));
      else box.append(kv([['Indicadores', raw(num(p.indicators))], ['Linhas em tabelas', raw(num(p.rows))], ['Chamadas ao Microsoft Graph', raw(p.calls ? num(p.calls) : '—')], ['Coletado em', raw(fmtDate(p.generatedAt))]]));
      if (p.limits.length) {
        box.append(h('h4', null, 'Limitações desta consulta'),
          h('ul', { class: 'list' }, ...p.limits.map((l) => h('li', null, l.section ? h('strong', null, l.section) : null, l.section ? raw(' — ') : null, raw(l.text)))));
      }
      body.append(box);
    }
    const dialog = modal(t(row.label), body);
    body.append(h('div', { class: 'act-foot' }, h('button', { class: 'btn primary', type: 'button', onclick: () => { dialog.remove(); App.go?.(row.id); } }, icon(row.icon), 'Abrir a tela')));
  }

  /** A new check of this session, with every screen still to be asked. */
  const begin = () => (run = { who: session(), again: !!run, rows: reportScreens().map(blank), busy: true, at: null, stopped: false, stop: new AbortController(), listeners: new Set() });
  /** Asks every screen again, one at a time. A screen that breaks is a line of the check, not the end of it. */
  async function carry(mine) {
    // A listener answers false once its screen has left the page.
    const tell = () => { let seen = false; for (const fn of [...mine.listeners]) { if (fn() === false) mine.listeners.delete(fn); else seen = true; } return seen; };
    for (const row of mine.rows.filter((r) => !r.off)) {
      if (mine.stop.signal.aborted || session() !== mine.who) break; // stopped, or the session ended: nothing else is asked
      try {
        await harvestViews([row.id], (id, step, sections) => {
          if (step === 'run') row.state = 'running'; else settle(row, sections || []);
          tell();
        }, mine.stop.signal, { fresh: true });
      } catch (e) {
        settle(row, [{ issue: 'screen', error: J.scriptError(e) ? t('Não foi possível mostrar esta tela') : e.message }]);
      }
    }
    for (const row of mine.rows) if (row.state === 'running') row.state = 'idle';
    mine.stopped = mine.stop.signal.aborted;
    mine.busy = false;
    mine.at = new Date().toISOString();
    if (!tell() && run === mine && session() === mine.who) toast(t('A verificação dos relatórios terminou.'), 'info');
  }

  views.selfcheck = () => {
    if (run && run.who !== session()) run = null; // the check of another session is not this one's
    let rows = run ? run.rows : reportScreens().map(blank);
    const go = h('button', { class: 'btn primary', type: 'button' }, icon('play'), h('span', null, 'Verificar agora'));
    const halt = h('button', { class: 'btn', type: 'button', hidden: true }, 'Parar');
    const status = h('p', { class: 'muted small', role: 'status' });
    const bar = h('div', { class: 'progress', 'aria-hidden': 'true' }, h('i'));
    const figures = h('div');
    const holder = h('div');
    let table = null;
    const count = (...states) => rows.filter((r) => states.includes(r.state)).length;
    const delegated = ((App.me.permissions || {}).mode || CFG.tenancy) === 'per_tenant';
    const panel = workspace('selfcheck', 'Verificação dos relatórios', {
      subtitle: 'Consulta de novo cada relatório do seu perfil, com a sua conta, e mostra o que a Microsoft entregou: tudo, uma parte ou nada.',
      tools: h('div', { class: 'job-controls' }, halt, go), cls: 'selfcheck' },
      h('div', { class: 'check-run' }, bar, status),
      figures, holder,
      delegated ? h('p', { class: 'muted small check-note' }, 'A verificação usa a sua conta e as suas funções do Microsoft Entra. Um relatório recusado aqui pode ser entregue a quem entra com outra função.') : null);

    function mount() {
      table = rows.length ? DataTable({
        rows, name: 'verificacao-dos-relatorios', emptyText: 'Nenhuma tela para verificar.', onRowClick: details,
        columns: [
          { key: 'label', label: 'Tela', value: (r) => t(r.label), render: (r) => h('span', { class: 'check-name' }, icon(r.icon), h('b', null, r.label)) },
          { key: 'group', label: 'Área', value: (r) => t(r.group) },
          { key: 'state', label: 'Estado', value: (r) => t(STATES[r.state][0]), sortValue: (r) => ORDER.indexOf(r.state),
            render: (r) => (r.state === 'running' ? h('span', { class: 'check-live' }, h('span', { class: 'spinner' }), STATES.running[0]) : badge(STATES[r.state][0], STATES[r.state][1])) },
          { key: 'indicators', label: 'Indicadores', render: (r) => raw(r.indicators === null ? '—' : num(r.indicators)) },
          { key: 'rows', label: 'Linhas', render: (r) => raw(r.rows === null ? '—' : num(r.rows)) },
          { key: 'finding', label: 'O que foi encontrado', value: finding, render: (r) => h('span', { class: 'check-finding' }, raw(finding(r) || '—')) },
          { key: 'generatedAt', label: 'Coletado em', exportOnly: true },
          { key: 'limits', label: 'Partes não lidas', exportOnly: true },
          { key: 'calls', label: 'Chamadas ao Microsoft Graph', exportOnly: true },
          { key: 'everything', label: 'Detalhes', exportOnly: true, export: everything },
        ],
        filters: [
          { id: 'trouble', label: 'Com problema', fn: (r) => ['failed', 'access', 'license', 'consent', 'waiting'].includes(r.state) },
          { id: 'partial', label: 'Com limitações', fn: (r) => r.state === 'partial' },
          { id: 'ok', label: 'Completas', fn: (r) => r.state === 'ok' },
        ],
      }) : h('p', { class: 'muted' }, 'O seu perfil não tem relatórios para verificar.');
      holder.replaceChildren(table);
    }

    function paint() {
      const asked = rows.filter((r) => !r.off);
      const done = asked.filter((r) => !['idle', 'running'].includes(r.state)).length;
      const busy = !!(run && run.busy);
      const open = (id) => () => table.setFilter?.(id);
      const found = (label, of, some, ...states) => ({ label, value: count(...states), of, some, onclick: () => table.setRows?.(label, (r) => states.includes(r.state)) });
      figures.replaceChildren(kpis([
        { label: 'Telas verificadas', value: done, note: t('de {n}', { n: num(asked.length) }) },
        { label: 'Completas', value: count('ok'), of: done, some: 'ok', onclick: open('ok') },
        { label: 'Com limitações', value: count('partial'), of: done, some: 'warn', onclick: open('partial') },
        found('Sem acesso ou licença', done, 'danger', ...REFUSED),
        found('Aguardando permissão', rows.length, 'warn', 'consent'),
        found('Não concluídas', done, 'danger', 'failed', 'waiting'),
      ]));
      table.redraw?.();
      const current = rows.find((r) => r.state === 'running');
      bar.hidden = !busy;
      bar.firstChild.style.width = (asked.length ? Math.round(100 * done / asked.length) : 0) + '%';
      go.disabled = busy || !asked.length;
      go.lastChild.textContent = t(run && (run.at || run.again) ? 'Verificar novamente' : 'Verificar agora');
      halt.hidden = !busy;
      halt.disabled = !!(run && run.stop.signal.aborted);
      status.textContent = busy ? t('Verificando {s} ({n} de {total})…', { s: current ? t(current.label) : '', n: num(Math.min(asked.length, done + 1)), total: num(asked.length) })
        : run && run.at ? t(run.stopped ? 'Verificação interrompida em {s}: {n} de {total} telas verificadas.' : 'Verificação concluída em {s}: {n} de {total} telas verificadas.', { s: fmtDate(run.at), n: num(done), total: num(asked.length) })
        : asked.length ? t('Nenhuma verificação nesta sessão. Em organizações grandes, verificar tudo pode levar alguns minutos.') : '';
    }
    // The check tells the screen that is on the page; one that left stops listening.
    const listen = () => (panel.isConnected ? (paint(), true) : false);

    go.onclick = () => {
      const mine = begin();
      rows = mine.rows;
      mine.listeners.add(listen);
      mount();
      paint();
      return carry(mine);
    };
    halt.onclick = () => { run?.stop.abort(); halt.disabled = true; };
    mount();
    paint();
    if (run && run.busy) run.listeners.add(listen);
    return panel;
  };
});
