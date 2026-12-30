/* Tenant Jornada365 — attack and defense, Microsoft Defender XDR and service health.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const { J, CFG, WORDS, views, reportPanel, DataTable, kpis, barList, donut, vizCard, vizRow, modal, badge, own, wordColumn, word, fmtPct, pctOf, toneFor, meter, BAR_DATA } = P;
  const { t, h, raw, num, fmtDate } = J;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  Object.assign(WORDS, {
    severity: { critical: 'Crítico', high: 'Alto', medium: 'Médio', low: 'Baixo', informational: 'Informativo', unknown: 'Desconhecido' },
    finding: { fail: 'Reprovado', pass: 'Aprovado', unknown: 'Não avaliado' },
    incident: { active: 'Ativo', inProgress: 'Em andamento', awaitingAction: 'Aguardando ação', resolved: 'Resolvido', redirected: 'Redirecionado', new: 'Novo', unknown: 'Desconhecido' },
    classification: { truePositive: 'Verdadeiro positivo', falsePositive: 'Falso positivo', informationalExpectedActivity: 'Atividade esperada', unknown: '' },
    product: {
      microsoftDefenderForEndpoint: 'Defender for Endpoint', microsoftDefenderForIdentity: 'Defender for Identity', microsoftDefenderForCloudApps: 'Defender for Cloud Apps', microsoftDefenderForOffice365: 'Defender for Office 365',
      microsoft365Defender: 'Microsoft Defender XDR', azureAdIdentityProtection: 'Microsoft Entra ID Protection', microsoftAppGovernance: 'App Governance', dataLossPrevention: 'Microsoft Purview DLP',
      microsoftDefenderForCloud: 'Defender for Cloud', microsoftSentinel: 'Microsoft Sentinel', microsoftInsiderRiskManagement: 'Insider Risk Management', microsoftThreatIntelligence: 'Microsoft Threat Intelligence',
    },
    simulation: { succeeded: 'Concluída', running: 'Em andamento', draft: 'Rascunho', scheduled: 'Agendada', failed: 'Com falha', cancelled: 'Cancelada', excluded: 'Excluída', unknown: '' },
    lure: { credentialHarvesting: 'Coleta de credenciais', attachmentMalware: 'Anexo com malware', driveByUrl: 'URL com download', linkInAttachment: 'Link dentro de anexo', linkToMalwareFile: 'Link para arquivo com malware', oAuthConsentGrant: 'Consentimento OAuth', unknown: '' },
    health: {
      serviceOperational: 'Operacional', investigating: 'Em investigação', restoringService: 'Restaurando o serviço', verifyingService: 'Verificando o serviço', serviceRestored: 'Serviço restaurado', postIncidentReviewPublished: 'Revisão publicada',
      serviceDegradation: 'Degradado', serviceInterruption: 'Interrompido', extendedRecovery: 'Recuperação prolongada', falsePositive: 'Falso positivo', investigationSuspended: 'Investigação suspensa', resolved: 'Resolvido',
      mitigatedExternal: 'Mitigado por terceiro', mitigated: 'Mitigado', resolvedExternal: 'Resolvido por terceiro', confirmed: 'Confirmado', reported: 'Relatado',
    },
    issue: { incident: 'Incidente', advisory: 'Aviso' },
    token: { apns: 'Certificado APNs (MDM da Apple)', vpp: 'Token de aplicativos (Apps and Books)', dep: 'Token de registro automático (ADE)' },
    sharing: { disabled: 'Somente pessoas da organização', existingExternalUserSharingOnly: 'Somente convidados que já existem', externalUserSharingOnly: 'Convidados novos e existentes', externalUserAndGuestSharing: 'Qualquer pessoa com o link' },
  });
  const SEV_TONE = { critical: 'danger', high: 'danger', medium: 'warn', low: 'info' };
  const SEV_ORDER = ['unknown', 'informational', 'low', 'medium', 'high', 'critical'];
  const sevColumn = (key = 'severity') => wordColumn(key, 'Severidade', 'severity', (r) => SEV_TONE[r[key]] || '', { sortValue: (r) => SEV_ORDER.indexOf(r[key]) });
  const dateColumn = (key, label) => ({ key, label, render: (r) => fmtDate(r[key]), export: (r) => r[key] });
  const section = (title, lead, ...content) => h('section', { class: 'blk' }, h('header', { class: 'blk-head' }, h('h3', null, title), lead ? h('p', null, lead) : null), ...content.filter(Boolean));

  /* ------------------------------------------------------------- the analysis engine
     engine/ in the repository: Rust compiled to WebAssembly. It runs here, in the browser, so the
     facts of the tenant are judged without leaving the page. */
  const Engine = {
    loading: null,
    load() {
      if (!Engine.loading) {
        Engine.loading = (async () => {
          if (typeof WebAssembly !== 'object' || !CFG.engineUrl) throw new Error('WebAssembly');
          const response = await fetch(CFG.engineUrl, { credentials: 'same-origin' });
          if (!response.ok) throw new Error('engine ' + response.status);
          const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
          return instance.exports;
        })();
        Engine.loading.catch(() => { Engine.loading = null; }); // the next screen tries again
      }
      return Engine.loading;
    },
    async analyze(facts) {
      const x = await Engine.load();
      const input = new TextEncoder().encode(JSON.stringify({ lang: CFG.lang || 'pt-BR', facts }));
      const at = x.j365_alloc(input.length);
      new Uint8Array(x.memory.buffer, at, input.length).set(input);
      const out = x.j365_analyze(at, input.length);
      x.j365_free(at, input.length);
      const size = new DataView(x.memory.buffer).getUint32(out, true);
      const answer = JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer, out + 4, size)));
      x.j365_free(out, 4 + size);
      if (answer.error) throw new Error(answer.error);
      return answer;
    },
  };
  P.Engine = Engine;

  /* ------------------------------------------------------------- charts */
  const niceStep = (top) => { const raw10 = Math.pow(10, Math.floor(Math.log10(Math.max(1, top) / 4))); const f = top / 4 / raw10; return Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * raw10); };
  /**
   * Lines over days, with a scale: points [{ date, <key>: n }], series [[key, label, tone]]. Exported to
   * Excel as a table with its chart. opts.zoom: the scale follows the data instead of starting at zero
   * (a score that moves from 56% to 62% is otherwise a flat line); opts.fmt writes a value;
   * opts.legend 'last' shows the latest value where a count shows the total; opts.wide is for a chart
   * alone in its row, drawn wider so that its text keeps the size of the text around it.
   */
  function trend(title, points, series, opts = {}) {
    const W = opts.wide && window.innerWidth >= 1100 ? 1180 : 640, H = 210, L = opts.fmt ? 52 : 40, R = 12, T = 12, B = 28;
    const fmt = opts.fmt || num;
    const values = points.flatMap((p) => series.map(([key]) => +p[key] || 0));
    const top = Math.max(1, ...values), low = opts.zoom && values.length ? Math.min(...values) : 0;
    const step = niceStep(opts.zoom ? Math.max(4, top - low) : top);
    const min = opts.zoom ? Math.max(0, Math.floor(low / step) * step) : 0;
    const max = Math.max(min + step, Math.ceil(top / step) * step);
    const x = (i) => L + (points.length > 1 ? (i * (W - L - R)) / (points.length - 1) : (W - L - R) / 2);
    const y = (v) => T + (H - T - B) * (1 - (v - min) / (max - min));
    const days = new Intl.DateTimeFormat(CFG.intl || 'pt-BR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const short = new Intl.DateTimeFormat(CFG.intl || 'pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
    const day = (p, f) => { const d = new Date(p.date + 'T00:00:00Z'); return Number.isFinite(d.getTime()) ? f.format(d) : String(p.date); };
    const label = (p) => day(p, days);
    const el = h('figure', { class: 'trendline' });
    BAR_DATA.set(el, { title: t(title), items: opts.items || points.map((p) => [label(p), +p[series[0][0]] || 0]), total: null, opts: { kind: opts.kind || 'trend' } });
    if (!points.length) { el.append(h('p', { class: 'muted small' }, 'Nenhum registro.')); return el; }
    let g = '';
    for (let v = min; v <= max + step / 2; v += step) g += `<line class="tr-grid" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="tr-ax" x="${L - 7}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${esc(fmt(v))}</text>`;
    const marks = points.length <= (W > 640 ? 16 : 10) ? points.length : (W > 640 ? 12 : 7);
    for (let k = 0; k < marks; k++) { const i = marks > 1 ? Math.round((k * (points.length - 1)) / (marks - 1)) : 0; g += `<text class="tr-ax" x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="${k === 0 && marks > 1 ? 'start' : k === marks - 1 && marks > 1 ? 'end' : 'middle'}">${esc(day(points[i], short))}</text>`; }
    series.forEach(([key, name, tone], s) => {
      const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(+p[key] || 0).toFixed(1)}`).join(' ');
      if (!s && !opts.zoom) g += `<path class="tr-area ${tone}" d="${line} L${x(points.length - 1).toFixed(1)} ${y(0).toFixed(1)} L${x(0).toFixed(1)} ${y(0).toFixed(1)} Z"/>`;
      g += `<path class="tr-line ${tone}" d="${line}"/>`;
      points.forEach((p, i) => { g += `<circle class="tr-dot ${tone}" cx="${x(i).toFixed(1)}" cy="${y(+p[key] || 0).toFixed(1)}" r="3"><title>${esc(label(p) + ' · ' + t(name) + ': ' + fmt(+p[key] || 0))}</title></circle>`; });
    });
    const total = (key) => (opts.legend === 'last' ? fmt(+points[points.length - 1][key] || 0) : num(points.reduce((a, p) => a + (+p[key] || 0), 0)));
    const chart = h('div', { class: 'tr-chart', role: 'img', 'aria-label': t(title) + ' — ' + series.map(([key, name]) => t(name) + ': ' + total(key)).join(', ') });
    chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${g}</svg>`;
    el.append(chart, h('figcaption', { class: 'tr-legend' }, ...series.map(([key, name, tone]) => h('span', null, h('i', { class: tone }), name, h('b', null, raw(total(key)))))));
    return el;
  }
  P.trend = trend;

  /* ------------------------------------------------------------- what could not be read */
  const SOURCE_NAMES = { defender: 'Incidentes', alerts: 'Alertas', simulations: 'Simulações de ataque', health: 'Saúde dos serviços', intune: 'Conectores do Intune', sharepoint: 'SharePoint e OneDrive', laps: 'Windows LAPS', sync: 'Sincronização do diretório' };
  function whyUnread(source) {
    const needs = [source.permission ? t('a permissão {p} no aplicativo', { p: source.permission }) : '', source.requires && source.kind !== 'license' ? t('{r} para quem consulta', { r: source.requires }) : ''].filter(Boolean).join(t(' e '));
    if (source.kind === 'license') return t('Requer a licença {r} no tenant.', { r: source.requires || 'Microsoft Entra ID P1/P2' });
    if (source.kind === 'access' || source.kind === 'authorization') return t('Acesso recusado pela Microsoft. Requer {x}.', { x: needs });
    if (source.kind === 'unavailable') return t('Este recurso não existe neste tenant.');
    if (source.kind === 'unread') return t('Não foi lido nesta consulta.');
    return t('A Microsoft não respondeu a esta consulta. Tente gerar novamente.');
  }
  /** One notice for the sources of a screen that were not read, each with what would unlock it. */
  function unreadNotice(sources, names = SOURCE_NAMES) {
    const out = Object.entries(sources || {}).filter(([, s]) => s.kind !== 'ok');
    if (!out.length) return null;
    return h('div', { class: 'alert info unread' }, h('strong', null, 'Parte desta tela não pôde ser lida'),
      h('ul', { class: 'list' }, ...out.map(([id, s]) => h('li', null, h('b', null, names[id] ? t(names[id]) : raw(s.name || id)), raw(' — ' + whyUnread(s))))));
  }
  const read = (sources, id) => (sources?.[id]?.kind || 'unread') === 'ok';

  /* ------------------------------------------------------------- attack and defense */
  const LEVELS = { strong: ['Postura forte', 'ok'], good: ['Postura boa', 'ok'], exposed: ['Exposto', 'warn'], critical: ['Crítico', 'danger'], unknown: ['Sem dados suficientes', 'info'] };
  const PATH_STATE = { open: ['Caminho aberto', 'danger'], possible: ['Não foi possível confirmar', 'warn'], blocked: ['Bloqueado', 'ok'] };
  const mitreUrl = (id) => 'https://attack.mitre.org/techniques/' + String(id).replace('.', '/') + '/';
  const mitreChip = (q) => h('a', { class: 'chip-mitre', href: mitreUrl(q.id), target: '_blank', rel: 'noopener noreferrer', title: q.name ? q.id + ' — ' + q.name : q.id }, raw(q.id));

  /** A finding in full: what was found, how it is used, how it is seen and how it is closed. */
  function findingBody(f) {
    const part = (cls, title, text, more) => (text ? h('div', { class: 'fd ' + cls }, h('h5', null, title), h('p', null, raw(text)), more || null) : null);
    const query = f.kql ? h('details', { class: 'kql' }, h('summary', null, 'Consulta KQL para o Microsoft Sentinel'),
      h('pre', { tabindex: '0' }, h('code', null, raw(f.kql))),
      h('button', { class: 'btn sm', type: 'button', onclick: (e) => J.copyText(f.kql, e.currentTarget) }, 'Copiar consulta'),
      h('p', { class: 'muted small' }, 'Ponto de partida: confira as tabelas e as colunas no seu workspace antes de criar uma regra.')) : null;
    return h('div', { class: 'fd-grid' },
      part('found', f.status === 'unknown' ? 'Por que não foi avaliado' : 'O que encontramos', f.evidence),
      part('red', 'Como um atacante usa (red team)', f.attack),
      part('blue', 'Como detectar (blue team)', f.detect, query),
      part('fix', 'Como corrigir', f.fix),
      f.mitre?.length ? h('div', { class: 'fd mitre' }, h('h5', null, 'MITRE ATT&CK'), h('ul', null, ...f.mitre.map((q) => h('li', null, mitreChip(q), raw(' ' + q.name + ' · ' + q.tacticName))))) : null);
  }
  const findingCard = (f) => h('details', { class: 'finding sev-' + f.severity },
    h('summary', null, badge(raw(word('severity', f.severity)), SEV_TONE[f.severity] || ''), h('span', { class: 'f-title' }, raw(f.title)), h('span', { class: 'f-domain' }, raw(f.domainName))),
    findingBody(f));

  function pathCard(path, open) {
    const [label, tone] = PATH_STATE[path.status] || PATH_STATE.possible;
    return h('article', { class: 'path ' + path.status },
      h('header', null, badge(label, tone), h('h4', null, raw(path.title))),
      h('ol', { class: 'path-steps' }, ...path.steps.map((step) => h('li', { class: 'pstep ' + step.status },
        h('span', { class: 'pstep-dot', 'aria-hidden': 'true' }),
        h('div', null, h('p', null, raw(step.text)),
          step.rules.length ? h('ul', { class: 'pstep-rules' }, ...step.rules.map((rule) => h('li', null, h('button', { class: 'rule ' + rule.status, type: 'button', onclick: () => open(rule.id) }, raw(rule.title)), raw(' · ' + word('finding', rule.status))))) : null)))),
      h('p', { class: 'path-end' }, h('strong', null, 'Onde chega:'), raw(' ' + path.outcome)),
      h('p', { class: 'path-cut' }, h('strong', null, 'Onde cortar:'), raw(' ' + path.cut)));
  }

  function matrix(tactics) {
    return h('div', { class: 'attack', role: 'list' }, ...tactics.filter((tc) => tc.techniques?.length).map((tc) => h('div', { class: 'attack-col', role: 'listitem' },
      h('h4', null, raw(tc.name), h('span', { class: 'attack-n ' + (tc.exposed ? 'danger' : 'ok') }, raw(tc.techniques.filter((q) => q.exposed).length + '/' + tc.techniques.length))),
      ...tc.techniques.map((q) => h('a', { class: 'attack-t ' + (q.exposed ? 'exposed' : 'covered'), href: mitreUrl(q.id), target: '_blank', rel: 'noopener noreferrer' },
        h('b', null, raw(q.id)), h('span', null, raw(q.name)), h('em', null, q.exposed ? 'Exposta' : 'Sem exposição encontrada'))))));
  }

  /** Sign-ins that failed with a wrong password: who tried, from where and against how many accounts. */
  function signInTelemetry(s) {
    if (!s) return null;
    const spray = (s.addresses || []).filter((a) => a.users >= s.threshold);
    const table = DataTable({ rows: s.addresses || [], name: 'falhas-de-entrada', sheet: 'Entradas · Endereços', pageSize: 10, compact: true, emptyText: 'Nenhuma falha de senha nos últimos dias.', columns: [
      { key: 'ip', label: 'Endereço', value: (r) => r.address }, { key: 'country', label: 'País', render: (r) => raw(r.country || '—') }, { key: 'attempts', label: 'Tentativas' }, { key: 'users', label: 'Contas diferentes' },
      { key: 'pattern', label: 'Padrão', value: (r) => (r.users >= s.threshold ? t('Pulverização de senhas') : r.attempts >= 10 ? t('Insistência em poucas contas') : t('Erro comum')), render: (r) => (r.users >= s.threshold ? badge('Pulverização de senhas', 'danger') : r.attempts >= 10 ? badge('Insistência em poucas contas', 'warn') : badge('Erro comum')) },
    ], filters: [{ id: 'spray', label: 'Pulverização de senhas', fn: (r) => r.users >= s.threshold }] });
    return section('Telemetria de entradas', t('Falhas de senha dos últimos {n} dias nos logs de entrada do Microsoft Entra. Um endereço que erra a senha de muitas contas diferentes é pulverização de senhas, não distração.', { n: s.days }),
      kpis([
        { label: 'Senhas inválidas', value: s.invalidPassword }, { label: 'Contas bloqueadas por tentativas', value: s.lockouts, cls: s.lockouts ? 'warn' : '' },
        { label: 'Endereços com pulverização', value: spray.length, cls: spray.length ? 'danger' : 'ok', onclick: () => table.setFilter('spray') }, { label: 'Contas visadas pelo maior', value: s.sprayTopUsers, cls: s.sprayTopUsers ? 'danger' : '' },
      ]),
      vizRow(vizCard('Falhas por dia', trend('Falhas por dia', s.byDay || [], [['failures', 'Senhas inválidas', 'accent'], ['lockouts', 'Contas bloqueadas', 'danger']])),
        s.apps?.length ? vizCard('Aplicativos mais visados', barList(s.apps.map((a) => [raw(a.app), a.attempts]), s.invalidPassword)) : null),
      h('h4', null, 'De onde vieram'), table,
      s.capped ? h('p', { class: 'muted small' }, 'O volume passou do limite desta leitura: os números acima são uma amostra dos eventos mais recentes.') : null);
  }

  views.posture = () => {
    Engine.load().catch(() => {}); // while Microsoft Graph is being read
    return reportPanel('posture', {}, 'Ataque e defesa', (p, ctx, analysis) => {
      const box = h('div', { class: 'posture' });
      if (!analysis) {
        box.append(h('div', { class: 'alert warn' }, h('strong', null, 'O motor de análise não pôde ser carregado. '),
          'Os sinais do tenant foram coletados, mas a pontuação, os caminhos de ataque e as recomendações precisam de WebAssembly. Atualize a página; se continuar, confira se o servidor entrega o arquivo j365-engine.wasm e se o navegador é atual.'));
        const telemetry = signInTelemetry(p.signIns);
        if (telemetry) box.append(telemetry);
        return box;
      }
      const c = analysis.counts, cover = analysis.coverage, [levelName, levelTone] = LEVELS[analysis.level] || LEVELS.unknown;
      ctx.setRing(analysis.score === null ? null : { pct: analysis.score, pctText: num(analysis.score), label: levelName, caption: t('{a} de {b} controles avaliados', { a: num(cover.evaluated), b: num(cover.rules) }), tone: levelTone });

      const rows = analysis.findings.map((f) => Object.assign({ techniques: (f.mitre || []).map((q) => q.id) }, f));
      const byId = new Map(rows.map((f) => [f.id, f]));
      const openFinding = (id) => { const f = byId.get(id); if (f) modal(raw(f.title), h('div', null, h('p', { class: 'fd-head' }, badge(raw(word('finding', f.status)), f.status === 'fail' ? 'danger' : f.status === 'pass' ? 'ok' : ''), badge(raw(word('severity', f.severity)), SEV_TONE[f.severity] || ''), raw(' ' + f.domainName)), findingBody(f))); };
      const table = DataTable({ rows, name: 'ataque-e-defesa', sheet: 'Ataque e defesa · Controles', pageSize: 25, onRowClick: (f) => openFinding(f.id), columns: [
        wordColumn('status', 'Resultado', 'finding', (r) => (r.status === 'fail' ? 'danger' : r.status === 'pass' ? 'ok' : '')), sevColumn(),
        { key: 'title', label: 'Controle', wrap: true, render: (r) => raw(r.title), export: (r) => r.title }, { key: 'domainName', label: 'Área', render: (r) => raw(r.domainName), export: (r) => r.domainName },
        { key: 'techniques', label: 'MITRE ATT&CK', render: (r) => raw(r.techniques.join(', ') || '—'), export: (r) => r.techniques.join(', ') },
        { key: 'evidence', label: 'O que encontramos', exportOnly: true, export: (r) => r.evidence }, { key: 'attack', label: 'Como um atacante usa', exportOnly: true, export: (r) => r.attack },
        { key: 'detect', label: 'Como detectar', exportOnly: true, export: (r) => r.detect }, { key: 'fix', label: 'Como corrigir', exportOnly: true, export: (r) => r.fix }, { key: 'kql', label: 'Consulta KQL', exportOnly: true, export: (r) => r.kql },
      ], filters: [
        { id: 'fail', label: 'Reprovados', fn: (r) => r.status === 'fail' }, { id: 'critical', label: 'Críticos', fn: (r) => r.status === 'fail' && r.severity === 'critical' }, { id: 'high', label: 'Altos', fn: (r) => r.status === 'fail' && r.severity === 'high' },
        { id: 'medium', label: 'Médios', fn: (r) => r.status === 'fail' && r.severity === 'medium' }, { id: 'low', label: 'Baixos', fn: (r) => r.status === 'fail' && r.severity === 'low' },
        { id: 'unknown', label: 'Não avaliados', fn: (r) => r.status === 'unknown' }, { id: 'pass', label: 'Aprovados', fn: (r) => r.status === 'pass' },
      ] });

      const open = analysis.paths.filter((x) => x.status === 'open').length;
      box.append(kpis([
        { label: 'Caminhos de ataque abertos', value: open, cls: open ? 'danger' : 'ok', note: t('de {n} modelados', { n: analysis.paths.length }) },
        { label: 'Controles reprovados', value: c.fail, cls: c.fail ? 'danger' : 'ok', of: cover.evaluated, ofText: '{p} dos avaliados', onclick: () => table.setFilter('fail') },
        { label: 'Críticos', value: c.critical, cls: c.critical ? 'danger' : 'ok', onclick: () => table.setFilter('critical') }, { label: 'Altos', value: c.high, cls: c.high ? 'danger' : 'ok', onclick: () => table.setFilter('high') },
        { label: 'Médios', value: c.medium, cls: c.medium ? 'warn' : 'ok', onclick: () => table.setFilter('medium') }, { label: 'Baixos', value: c.low, onclick: () => table.setFilter('low') },
        { label: 'Controles aprovados', value: c.pass, cls: 'ok', of: cover.rules, ofText: '{p} dos controles', onclick: () => table.setFilter('pass') },
        { label: 'Não avaliados', value: c.unknown, cls: c.unknown ? 'warn' : '', onclick: () => table.setFilter('unknown') },
      ]));

      box.append(section('Caminhos de ataque', 'Como um invasor chegaria aos dados com o que está exposto hoje. Cada caminho só existe enquanto todos os elos estiverem abertos: basta fechar um.',
        h('div', { class: 'paths' }, ...analysis.paths.map((path) => pathCard(path, openFinding)))));

      const failed = rows.filter((f) => f.status === 'fail');
      if (failed.length) {
        const first = failed.slice(0, 8), rest = failed.slice(8);
        box.append(section('O que corrigir primeiro', 'Do mais grave para o menos grave. Abra um item para ver o que foi encontrado, como é explorado, como aparece nos logs e como se fecha.',
          h('div', { class: 'findings' }, ...first.map(findingCard)),
          rest.length ? h('details', { class: 'more-findings' }, h('summary', null, t('Mostrar os outros {n}', { n: rest.length })), h('div', { class: 'findings' }, ...rest.map(findingCard))) : null));
      } else if (cover.evaluated) {
        box.append(h('div', { class: 'alert ok' }, h('strong', null, 'Nenhum controle reprovado. '), 'Tudo o que pôde ser avaliado está no lugar.'));
      }

      box.append(vizRow(
        vizCard('Pontuação por área', h('ul', { class: 'domains' }, ...analysis.domains.map((d) => h('li', null, h('span', { class: 'dm-name' }, raw(d.name)),
          d.score === null ? badge('Não avaliado') : meter(d.score, toneFor(d.score, 85, 60) === 'ok' ? '' : toneFor(d.score, 85, 60)),
          h('span', { class: 'dm-n' }, raw(t('{a} de {b}', { a: d.pass, b: d.pass + d.fail }))))))),
        vizCard('Controles por resultado', donut([[t('Reprovados'), c.fail, () => table.setFilter('fail'), 'danger'], [t('Aprovados'), c.pass, () => table.setFilter('pass'), 'ok'], [t('Não avaliados'), c.unknown, () => table.setFilter('unknown'), 'muted']], { centerLabel: t('controles'), key: 'result' }))));

      box.append(section('Cobertura MITRE ATT&CK', 'As técnicas que os controles avaliados cobrem, por tática. Em vermelho, as que têm um controle reprovado neste tenant.', matrix(analysis.tactics)));

      const telemetry = signInTelemetry(p.signIns);
      if (telemetry) box.append(telemetry);

      box.append(section('Todos os controles', t('{a} controles em identidade, aplicativos, dispositivos, dados e detecção. Clique em uma linha para ver o detalhe.', { a: num(cover.rules) }), table));

      if (cover.missing?.length) {
        box.append(section('O que faltou para avaliar tudo', 'Cada fonte que não pôde ser lida deixa controles sem resposta. Eles não contam na pontuação: o que não foi lido não é dado como aprovado nem como reprovado.',
          h('ul', { class: 'missing' }, ...cover.missing.map((m) => h('li', null, h('b', null, raw(m.name)), raw(' · ' + t('{n} controle(s)', { n: m.rules }) + ' — ' + whyUnread(p.sources?.[m.source] || { kind: 'unread' })))))));
      }
      box.append(h('p', { class: 'muted small engine-note' }, raw(t('Análise feita neste navegador pelo motor J365 {v} (Rust, WebAssembly). Os fatos do tenant não saem desta página.', { v: analysis.engine }))));
      return box;
    }, {
      subtitle: 'O tenant visto pelos dois lados: o que um invasor exploraria primeiro e o que a defesa precisa fechar, detectar e acompanhar. Com técnicas do MITRE ATT&CK, consultas KQL e a telemetria de entradas.',
      graphSource: '/identity/conditionalAccess/policies /roleManagement/directory/roleAssignments /auditLogs/signIns /security/incidents',
      icon: 'target',
      prepare: (p) => Engine.analyze(p.facts || {}).catch(() => null),
    });
  };

  /* ------------------------------------------------------------- Microsoft Defender XDR */
  const openLink = (url) => (url ? h('a', { class: 'btn sm', href: url, target: '_blank', rel: 'noopener noreferrer', onclick: (e) => e.stopPropagation() }, 'Abrir no Defender') : raw('—'));
  views.defender = () => reportPanel('defender', {}, 'Incidentes e alertas', (p) => {
    const box = h('div'), i = p.incidentSummary || {}, a = p.alertSummary || {}, sims = p.simulationSummary || {};
    const hasIncidents = read(p.sources, 'defender'), hasAlerts = read(p.sources, 'alerts'), hasSimulations = read(p.sources, 'simulations');
    const notice = unreadNotice(p.sources);
    if (notice) box.append(notice);
    const incidents = DataTable({ rows: p.incidents || [], name: 'incidentes-defender', sheet: 'Defender · Incidentes', pageSize: 25, emptyText: hasIncidents ? 'Nenhum incidente aberto nem criado nos últimos 30 dias.' : 'A lista de incidentes não pôde ser lida.', columns: [
      { key: 'name', label: 'Incidente', wrap: true }, sevColumn(), wordColumn('status', 'Estado', 'incident', (r) => (r.open ? 'warn' : 'ok')),
      { key: 'owner', label: 'Responsável', render: (r) => (r.owner ? own(r.owner) : r.open ? badge('Sem responsável', 'danger') : raw('—')) },
      dateColumn('created', 'Criado em'), { key: 'ageDays', label: 'Dias', render: (r) => (r.open && r.ageDays > 7 ? badge(raw(num(r.ageDays)), 'warn') : raw(num(r.ageDays ?? 0))) },
      wordColumn('classification', 'Classificação', 'classification', null, { exportOnly: true }), dateColumn('updated', 'Atualizado em'),
      { key: 'url', label: 'Portal', render: (r) => openLink(r.url), export: (r) => r.url },
    ], filters: [
      { id: 'open', label: 'Abertos', fn: (r) => r.open }, { id: 'high', label: 'Alta severidade', fn: (r) => r.open && r.severity === 'high' },
      { id: 'unassigned', label: 'Sem responsável', fn: (r) => r.open && !r.owner }, { id: 'stale', label: 'Abertos há mais de 7 dias', fn: (r) => r.open && r.ageDays > 7 }, { id: 'closed', label: 'Encerrados', fn: (r) => !r.open },
    ] });
    box.append(kpis([
      { label: 'Incidentes abertos', value: hasIncidents ? i.open : null, cls: i.open ? 'warn' : 'ok', onclick: () => incidents.setFilter('open') },
      { label: 'Alta severidade', value: hasIncidents ? i.high : null, cls: i.high ? 'danger' : 'ok', onclick: () => incidents.setFilter('high') },
      { label: 'Sem responsável', value: hasIncidents ? i.unassigned : null, cls: i.unassigned ? 'danger' : 'ok', onclick: () => incidents.setFilter('unassigned') },
      { label: 'Abertos há mais de 7 dias', value: hasIncidents ? i.stale : null, cls: i.stale ? 'warn' : 'ok', onclick: () => incidents.setFilter('stale') },
      { label: 'Alertas em 30 dias', value: hasAlerts ? a.total : null }, { label: 'Simulações em 90 dias', value: hasSimulations ? sims.last90 : null, cls: hasSimulations && !sims.last90 ? 'warn' : '' },
    ]));
    if (hasAlerts && a.total) {
      const sev = a.bySeverity || {};
      box.append(vizRow(
        vizCard('Alertas por dia', trend('Alertas por dia', a.byDay || [], [['alerts', 'Alertas', 'accent']])),
        vizCard('Severidade dos alertas', donut([[t('Alto'), sev.high, null, 'danger'], [t('Médio'), sev.medium, null, 'warn'], [t('Baixo'), sev.low, null, 'info'], [t('Informativo'), sev.informational, null, 'muted']], { total: a.total, centerLabel: t('alertas'), key: 'severity' }))));
      box.append(vizRow(
        vizCard('De qual produto vieram', barList((a.bySource || []).map((x) => [raw(word('product', x.source)), x.count]), a.total)),
        a.techniques?.length ? vizCard('Técnicas do MITRE ATT&CK mais vistas', h('ul', { class: 'techniques' }, ...a.techniques.map((x) => h('li', null, mitreChip({ id: x.technique }), h('span', { class: 'bt', 'aria-hidden': 'true' }, h('i', { style: `width:${(100 * x.count) / a.techniques[0].count}%` })), h('b', null, raw(num(x.count)))))),
          'Contagem dos alertas que citam cada técnica. Um alerta pode citar mais de uma.') : null));
    }
    box.append(section('Incidentes', 'Os que estão abertos, de qualquer data, e os que foram criados nos últimos 30 dias. Um incidente de alta severidade sem responsável é o primeiro a tratar.', incidents,
      i.capped ? h('p', { class: 'muted small' }, 'Há mais incidentes do que esta leitura traz: a lista mostra os primeiros de cada consulta.') : null));
    if (hasAlerts) {
      box.append(section('Alertas', t('Os mais severos dos últimos {n} dias. O resumo acima considera todos os {t} alertas do período.', { n: a.days, t: num(a.total) }),
        DataTable({ rows: p.alerts || [], name: 'alertas-defender', sheet: 'Defender · Alertas', pageSize: 25, emptyText: 'Nenhum alerta no período.', columns: [
          { key: 'title', label: 'Alerta', wrap: true, render: (r) => raw(r.title), export: (r) => r.title }, sevColumn(), wordColumn('status', 'Estado', 'incident'), wordColumn('source', 'Produto', 'product'),
          { key: 'category', label: 'Categoria', render: (r) => raw(r.category || '—'), export: (r) => r.category }, { key: 'techniques', label: 'MITRE ATT&CK', render: (r) => raw(r.techniques.join(', ') || '—'), export: (r) => r.techniques.join(', ') },
          dateColumn('created', 'Criado em'), { key: 'incidentId', label: 'Incidente' }, { key: 'url', label: 'Portal', render: (r) => openLink(r.url), export: (r) => r.url },
        ], filters: [{ id: 'high', label: 'Alta severidade', fn: (r) => r.severity === 'high' }, { id: 'new', label: 'Novos', fn: (r) => r.status === 'new' }] }),
        a.capped ? h('p', { class: 'muted small' }, 'O volume de alertas passou do limite desta leitura: o resumo cobre os mais recentes.') : null));
    }
    if (hasSimulations) {
      box.append(section('Simulações de ataque', 'Treinamento de phishing do Microsoft Defender para Office 365. Sem simulação recente, não há como saber quantas pessoas entregariam a senha a uma página falsa.',
        DataTable({ rows: p.simulations || [], name: 'simulacoes-ataque', sheet: 'Defender · Simulações', pageSize: 10, compact: true, emptyText: 'Nenhuma simulação foi criada neste tenant.', columns: [
          { key: 'name', label: 'Simulação', wrap: true }, wordColumn('status', 'Estado', 'simulation'), wordColumn('technique', 'Técnica', 'lure'), dateColumn('launched', 'Lançada em'), dateColumn('completed', 'Concluída em'),
        ] }),
        p.offenders?.length ? h('h4', null, 'Quem caiu mais de uma vez') : null,
        p.offenders?.length ? DataTable({ rows: p.offenders, name: 'reincidentes-simulacao', sheet: 'Defender · Reincidentes', pageSize: 10, compact: true, columns: [{ key: 'name', label: 'Usuário' }, { key: 'mail', label: 'E-mail' }, { key: 'count', label: 'Vezes' }] }) : null));
    }
    return box;
  }, {
    subtitle: 'A fila do Microsoft Defender XDR vista de cima: o que está aberto, quem está cuidando, de qual produto vêm os alertas e quais técnicas de ataque aparecem.',
    graphSource: '/security/incidents /security/alerts_v2 /security/attackSimulation/simulations', icon: 'siren',
    ring: (p) => { const i = p.incidentSummary || {}; return read(p.sources, 'defender') && i.open ? { pct: 100 * (i.open - i.unassigned) / i.open, label: 'Incidentes com responsável', caption: t('{a} de {b} abertos', { a: num(i.open - i.unassigned), b: num(i.open) }), tone: toneFor(100 * (i.open - i.unassigned) / i.open, 100, 70) } : null; },
  });

  /* ------------------------------------------------------------- service health */
  const flag = (value, goodWhen, yes = 'Sim', no = 'Não') => (value === null || value === undefined ? badge('Não informado') : badge(value ? yes : no, value === goodWhen ? 'ok' : 'warn'));
  const facts = (...pairs) => h('dl', { class: 'factlist' }, ...pairs.filter(Boolean).map(([k, v, note]) => h('div', null, h('dt', null, k), h('dd', null, v, note ? h('small', null, note) : null))));
  views.health = () => reportPanel('health', {}, 'Saúde dos serviços', (p) => {
    const box = h('div'), s = p.summary || {}, hasHealth = read(p.sources, 'health');
    const notice = unreadNotice(p.sources);
    if (notice) box.append(notice);
    const tokens = p.intune?.tokens || [];
    const issues = DataTable({ rows: p.issues || [], name: 'avisos-servico', sheet: 'Serviços · Avisos', pageSize: 10, emptyText: hasHealth ? 'Nenhum incidente ou aviso em aberto.' : 'Os avisos não puderam ser lidos.',
      onRowClick: (r) => modal(raw(r.id + ' · ' + r.title), facts(['Serviço', raw(r.service)], ['Recurso', raw(r.feature || '—')], ['Tipo', raw(word('issue', r.classification))], ['Estado', raw(word('health', r.status))], ['Início', raw(fmtDate(r.started))], ['Última atualização', raw(fmtDate(r.updated))], ['Impacto', raw(r.impact || '—')])), columns: [
        { key: 'id', label: 'ID' }, { key: 'title', label: 'Aviso', wrap: true, render: (r) => raw(r.title), export: (r) => r.title }, { key: 'service', label: 'Serviço', render: (r) => raw(r.service), export: (r) => r.service },
        wordColumn('classification', 'Tipo', 'issue', (r) => (r.classification === 'incident' ? 'danger' : 'warn')), wordColumn('status', 'Estado', 'health'), dateColumn('started', 'Início'), dateColumn('updated', 'Última atualização'),
        { key: 'impact', label: 'Impacto', exportOnly: true, export: (r) => r.impact },
      ], filters: [{ id: 'incident', label: 'Incidentes', fn: (r) => r.classification === 'incident' }, { id: 'advisory', label: 'Avisos', fn: (r) => r.classification !== 'incident' }] });
    box.append(kpis([
      { label: 'Serviços acompanhados', value: hasHealth ? s.services : null }, { label: 'Com degradação', value: hasHealth ? s.degraded : null, cls: s.degraded ? 'danger' : 'ok' },
      { label: 'Incidentes em aberto', value: hasHealth ? s.incidents : null, cls: s.incidents ? 'danger' : 'ok', onclick: () => issues.setFilter('incident') },
      { label: 'Avisos em aberto', value: hasHealth ? s.advisories : null, cls: s.advisories ? 'warn' : '', onclick: () => issues.setFilter('advisory') },
      { label: 'Tokens da Apple a vencer', value: p.intune ? s.expiring : null, cls: s.expiring ? 'danger' : 'ok', note: t('em menos de 30 dias') },
    ]));
    if (hasHealth) {
      box.append(section('Serviços do Microsoft 365', 'O estado que a Microsoft publica para o seu tenant. O que está degradado aparece primeiro.',
        h('ul', { class: 'services' }, ...(p.services || []).map((x) => h('li', { class: x.healthy ? 'ok' : 'bad' }, h('i', { 'aria-hidden': 'true' }), h('span', null, raw(x.service)), badge(raw(word('health', x.status)), x.healthy ? 'ok' : 'danger')))),
        h('h4', null, 'Incidentes e avisos em aberto'), issues,
        s.issuesCapped ? h('p', { class: 'muted small' }, 'A lista de avisos passou do limite desta leitura.') : null));
    }
    const cards = [];
    if (p.intune) {
      cards.push(vizCard('Conectores da Apple no Intune', tokens.length ? h('ul', { class: 'tokens' }, ...tokens.map((x) => h('li', null,
        h('div', null, h('b', null, raw(word('token', x.kind))), x.name ? h('span', null, raw(x.name)) : null),
        x.days === null ? badge('Sem data') : badge(raw(x.days < 0 ? t('Vencido há {n} dia(s)', { n: num(-x.days) }) : t('Vence em {n} dia(s)', { n: num(x.days) })), x.days < 7 ? 'danger' : x.days < 30 ? 'warn' : 'ok'),
        h('small', null, raw(fmtDate(x.expires)))))) : h('p', { class: 'muted small' }, 'Nenhum certificado ou token da Apple configurado: este tenant não gerencia dispositivos Apple pelo Intune.'),
      'Quando o certificado APNs vence, todo iPhone, iPad e Mac deixa de receber políticas e precisa ser registrado de novo.'));
    }
    if (p.laps || p.intune) {
      const share = p.laps ? pctOf(p.laps.devices, p.laps.windows) : null;
      cards.push(vizCard('Computadores Windows', facts(
        !p.laps ? null : p.laps.capped || share === null ? ['Computadores com senha no Windows LAPS', raw(num(p.laps.devices) + (p.laps.capped ? '+' : ''))]
          : ['Cobertura do Windows LAPS', meter(Math.round(Math.min(100, share)), share >= 80 ? '' : share >= 50 ? 'warn' : 'danger'), t('{a} de {b} computadores Windows habilitados', { a: num(p.laps.devices), b: num(p.laps.windows) })],
        p.intune ? ['Windows pessoal pode se registrar no Intune', flag(p.intune.personalWindowsBlocked === null ? null : !p.intune.personalWindowsBlocked, false), 'Restrição padrão de plataforma do Intune.'] : null),
      p.laps ? 'Sem o LAPS, a mesma senha de administrador local costuma valer em todos os computadores: um comprometido abre os outros.' : ''));
    }
    if (p.sync) {
      const y = p.sync;
      cards.push(vizCard('Sincronização com o Active Directory', y.hybrid ? facts(
        ['Última sincronização', raw(y.lastSync ? fmtDate(y.lastSync) : '—'), y.lastSyncHours > 3 ? t('Há {n} horas: o normal é a cada 30 minutos.', { n: num(y.lastSyncHours) }) : ''],
        'passwordHashSync' in y ? ['Sincronização de hash de senha', flag(y.passwordHashSync, true), 'Permite detectar credenciais vazadas e entrar se o AD local parar.'] : null,
        'blockHardMatch' in y ? ['Bloqueio de tomada de conta por hard match', flag(y.blockHardMatch, true), 'Impede que uma conta do AD local assuma uma conta da nuvem.'] : null,
        'blockSoftMatch' in y ? ['Bloqueio de soft match', flag(y.blockSoftMatch, true)] : null,
      ) : h('p', { class: 'muted small' }, 'Este tenant não sincroniza com um Active Directory local.')));
    }
    if (p.sharepoint) {
      const sp = p.sharepoint;
      cards.push(vizCard('Compartilhamento no SharePoint e OneDrive', facts(
        ['Quem pode receber um link', badge(raw(word('sharing', sp.sharing)), sp.sharing === 'externalUserAndGuestSharing' ? 'danger' : sp.sharing === 'disabled' || sp.sharing === 'existingExternalUserSharingOnly' ? 'ok' : 'warn')],
        ['Convidados podem recompartilhar', flag(sp.reshare, false)], ['Autenticação legada', flag(sp.legacyAuth, false, 'Permitida', 'Bloqueada')],
        ['Sincronização só em computadores gerenciados', flag(sp.unmanagedSyncRestricted, true)], ['Sessão ociosa encerrada', flag(sp.idleSignOut, true)])));
    }
    if (cards.length) box.append(section('O que para de funcionar sem aviso', 'Conectores, certificados e configurações que ninguém olha até o dia em que falham.', vizRow(...cards)));
    return box;
  }, {
    subtitle: 'O estado dos serviços do Microsoft 365 e das peças do tenant que falham em silêncio: certificados da Apple no Intune, sincronização do diretório, compartilhamento externo e Windows LAPS.',
    graphSource: '/admin/serviceAnnouncement/healthOverviews /admin/serviceAnnouncement/issues /deviceManagement/applePushNotificationCertificate /admin/sharepoint/settings', icon: 'heart',
    ring: (p) => { const s = p.summary || {}; return read(p.sources, 'health') && s.services ? { pct: 100 * (s.services - s.degraded) / s.services, label: 'Serviços operacionais', caption: t('{a} de {b} serviços', { a: num(s.services - s.degraded), b: num(s.services) }), tone: toneFor(100 * (s.services - s.degraded) / s.services, 100, 75) } : null; },
  });

});
