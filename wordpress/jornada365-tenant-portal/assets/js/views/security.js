/* Tenant Jornada365 — attack and defense, Microsoft Defender XDR and service health.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const { badge, BAR_DATA, barList, CFG, DataTable, donut, Engine, icon, J, kpis, meter, modal, own, pctOf, reportPanel, TABLE_DATA, toneFor, views, vizCard, vizRow, word, wordColumn, WORDS } = P;
  const { t, h, raw, num, fmtDate } = J;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  Object.assign(WORDS, {
    severity: { critical: 'Crítico', high: 'Alto', medium: 'Médio', low: 'Baixo', informational: 'Informativo', unknown: 'Desconhecido' },
    finding: { fail: 'Reprovado', pass: 'Aprovado', unknown: 'Não avaliado' },
    // A link of an attack path, and a technique of the matrix: what was not evaluated has a name of its own.
    link: { premise: 'Ponto de partida', open: 'Elo aberto', closed: 'Elo fechado', unknown: 'Elo não avaliado' },
    technique: { exposed: 'Exposta', covered: 'Sem exposição encontrada', unknown: 'Não avaliada' },
    // "unknownFutureValue" is how Microsoft Graph names a state newer than the ones a caller asked for.
    incident: { active: 'Ativo', inProgress: 'Em andamento', awaitingAction: 'Aguardando ação', resolved: 'Resolvido', redirected: 'Redirecionado', new: 'Novo', unknown: 'Desconhecido', unknownFutureValue: 'Outro estado' },
    classification: { truePositive: 'Verdadeiro positivo', falsePositive: 'Falso positivo', informationalExpectedActivity: 'Atividade esperada', unknown: '' },
    product: {
      microsoftDefenderForEndpoint: 'Defender for Endpoint', microsoftDefenderForIdentity: 'Defender for Identity', microsoftDefenderForCloudApps: 'Defender for Cloud Apps', microsoftDefenderForOffice365: 'Defender for Office 365',
      microsoft365Defender: 'Microsoft Defender XDR', azureAdIdentityProtection: 'Microsoft Entra ID Protection', microsoftAppGovernance: 'App Governance', dataLossPrevention: 'Microsoft Purview DLP',
      microsoftDefenderForCloud: 'Defender for Cloud', microsoftSentinel: 'Microsoft Sentinel', microsoftInsiderRiskManagement: 'Insider Risk Management', microsoftThreatIntelligence: 'Microsoft Threat Intelligence',
      microsoftSecurityForAI: 'Microsoft Security for AI', unknown: 'Desconhecido', unknownFutureValue: 'Outro produto',
    },
    simulation: { succeeded: 'Concluída', running: 'Em andamento', draft: 'Rascunho', scheduled: 'Agendada', failed: 'Com falha', cancelled: 'Cancelada', excluded: 'Excluída', unknown: '' },
    lure: { credentialHarvesting: 'Coleta de credenciais', attachmentMalware: 'Anexo com malware', driveByUrl: 'URL com download', linkInAttachment: 'Link dentro de anexo', linkToMalwareFile: 'Link para arquivo com malware', oAuthConsentGrant: 'Consentimento OAuth', unknown: '' },
    health: {
      serviceOperational: 'Operacional', investigating: 'Em investigação', restoringService: 'Restaurando o serviço', verifyingService: 'Verificando o serviço', serviceRestored: 'Serviço restaurado', postIncidentReviewPublished: 'Revisão publicada',
      serviceDegradation: 'Degradado', serviceInterruption: 'Interrompido', extendedRecovery: 'Recuperação prolongada', falsePositive: 'Falso positivo', investigationSuspended: 'Investigação suspensa', resolved: 'Resolvido',
      mitigatedExternal: 'Mitigado por terceiro', mitigated: 'Mitigado', resolvedExternal: 'Resolvido por terceiro', confirmed: 'Confirmado', reported: 'Relatado', unknownFutureValue: 'Outro estado',
    },
    issue: { incident: 'Incidente', advisory: 'Aviso' },
    token: { apns: 'Certificado APNs (MDM da Apple)', vpp: 'Token de aplicativos (Apps and Books)', dep: 'Token de registro automático (ADE)' },
    // The state Apple gives an app token: the last three no longer install or update anything.
    vpp: { valid: 'Válido', expired: 'Vencido', invalid: 'Inválido', assignedToExternalMDM: 'Atribuído a outro MDM', unknown: 'Desconhecido' },
    sharing: { disabled: 'Somente pessoas da organização', existingExternalUserSharingOnly: 'Somente convidados que já existem', externalUserSharingOnly: 'Convidados novos e existentes', externalUserAndGuestSharing: 'Qualquer pessoa com o link' },
  });
  const SEV_TONE = { critical: 'danger', high: 'danger', medium: 'warn', low: 'info' };
  const SEV_ORDER = ['unknown', 'informational', 'low', 'medium', 'high', 'critical'];
  const sevColumn = (key = 'severity') => wordColumn(key, 'Severidade', 'severity', (r) => SEV_TONE[r[key]] || '', { sortValue: (r) => SEV_ORDER.indexOf(r[key]) });
  const dateColumn = (key, label) => ({ key, label, render: (r) => fmtDate(r[key]), export: (r) => r[key] });
  const section = (title, lead, ...content) => h('section', { class: 'blk' }, h('header', { class: 'blk-head' }, h('h3', null, title), lead ? h('p', null, lead) : null), ...content.filter(Boolean));
  /**
   * A block that is neither a table nor a chart on the screen, as the rows a workbook can carry:
   * the same registry the tables use, so that whoever collects a screen finds it there.
   */
  const asSheet = (el, name, sheet, rows, columns) => { TABLE_DATA.set(el, { rows, columns, name, sheet: sheet ? t(sheet) : '' }); return el; };

  /* ------------------------------------------------------------- the analysis engine
     engine/ in the repository: Rust compiled to WebAssembly. It runs here, in the browser, so the
     facts of the tenant are judged without leaving the page. */
  /** Distinguish a module that never loaded from an analysis that failed. */
  Engine.analyze = async function (facts) {
    let x;
    try { x = await Engine.load(); } catch (e) { throw Object.assign(e instanceof Error ? e : new Error(String(e)), { stage: 'load' }); }
    try {
      const input = new TextEncoder().encode(JSON.stringify({ lang: CFG.lang || 'pt-BR', facts }));
      const at = x.j365_alloc(input.length);
      let out;
      try {
        new Uint8Array(x.memory.buffer, at, input.length).set(input);
        out = x.j365_analyze(at, input.length);
      } finally { x.j365_free(at, input.length); }
      const size = new DataView(x.memory.buffer).getUint32(out, true);
      try {
        const answer = JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer, out + 4, size)));
        if (answer.error) throw new Error(answer.error);
        return answer;
      } finally { x.j365_free(out, 4 + size); }
    } catch (e) { throw Object.assign(e instanceof Error ? e : new Error(String(e)), { stage: 'analysis' }); }
  };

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
    // "items" is the first line, which is what a workbook draws today; "series" holds every line of the chart.
    BAR_DATA.set(el, { title: t(title), items: opts.items || points.map((p) => [label(p), +p[series[0][0]] || 0]), total: null, opts: { kind: opts.kind || 'trend' },
      series: series.map(([key, name]) => ({ name: t(name), values: points.map((p) => +p[key] || 0) })) });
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
  const SOURCE_NAMES = {
    graphResource: 'Microsoft Graph', aiRoles: 'Permissões de aplicativo', aiGrants: 'Consentimentos delegados',
    aiNames: 'Nomes de aplicativos', agents: 'Identidades de agentes do Microsoft Entra', changes: 'Alterações no Entra',
    defender: 'Incidentes', alerts: 'Alertas', simulations: 'Simulações de ataque', offenders: 'Quem caiu mais de uma vez nas simulações', health: 'Saúde dos serviços', issues: 'Incidentes e avisos dos serviços',
    intune: 'Conectores do Intune', sharepoint: 'SharePoint e OneDrive', laps: 'Windows LAPS', sync: 'Sincronização do diretório',
    ca: 'Políticas de Acesso Condicional', mfa: 'Registro de métodos de autenticação', authMethods: 'Política de métodos de autenticação', roles: 'Funções administrativas', pim: 'Atribuições elegíveis (PIM)',
    directory: 'Contas por trás dos grupos e das funções', riskyUsers: 'Usuários em risco (Identity Protection)', authorization: 'Política de autorização do diretório', domains: 'Domínios', apps: 'Aplicativos e permissões',
    secureScore: 'Microsoft Secure Score', signIns: 'Logs de entrada',
  };
  const sourceName = (id, fallback) => (SOURCE_NAMES[id] ? t(SOURCE_NAMES[id]) : fallback || id);
  /** Why a source has no answer, with what would unlock it: a permission, a role of who reads, a license. */
  function whyUnread(source) {
    const needs = [source.permission ? t('a permissão {p} no aplicativo', { p: source.permission }) : '', source.requires ? t('{r} para quem consulta', { r: source.requires }) : ''].filter(Boolean).join(t(' e '));
    switch (source.kind) {
      case 'license': return t('Requer a licença {r} no tenant.', { r: source.license || 'Microsoft Entra ID P1/P2' });
      // A refusal does not say which requirement is missing: the permission, the role and the license are all named.
      case 'access': case 'authorization': return (needs ? t('Acesso recusado pela Microsoft. Requer {x}.', { x: needs }) : t('Acesso recusado pela Microsoft.')) + (source.license ? ' ' + t('O recurso também depende da licença {l}.', { l: source.license }) : '');
      case 'unavailable': return t('Este recurso não existe neste tenant.');
      case 'unread': return t('Não foi lido nesta consulta.');
      // The source answered, and what this control needs was not in the answer.
      case 'ok': return t('A fonte foi lida, mas o dado deste controle não veio na resposta.');
      case 'partial': return source.cause ? whyUnread({ ...source, kind: source.cause, cause: '' }) : t('Só uma parte pôde ser lida: há mais itens do que o portal lê em uma consulta.');
      case 'invalidRows': return t('Registros sem data válida ou fora do período foram descartados.');
      case 'host_limit': return t('A leitura passou do tempo que a hospedagem do portal permite. Tente gerar novamente.');
      case 'explained': return t('O portal interrompeu esta leitura depois de várias tentativas. Tente gerar novamente.');
      case 'request': return t('A Microsoft recusou esta consulta.') + (source.code ? ' ' + t('Código: {c}.', { c: source.code }) : '');
      default: return t('A Microsoft não respondeu a esta consulta. Tente gerar novamente.');
    }
  }
  /**
   * One notice for what a screen could not read, each source with what would unlock it. It is a
   * warning like any other, so the Excel workbook carries it with the rest of the screen.
   */
  function unreadNotice(sources, title = 'Parte desta tela não pôde ser lida', more = []) {
    const items = [...Object.entries(sources || {}).filter(([, s]) => s.kind !== 'ok').map(([id, s]) => h('li', null, h('b', null, raw(sourceName(id, s.name))), raw(' — ' + whyUnread(s)))), ...more];
    if (!items.length) return null;
    return h('div', { class: 'alert warn unread' }, title ? h('strong', null, title) : null, h('ul', { class: 'list' }, ...items));
  }
  const read = (sources, id) => (sources?.[id]?.kind || 'unread') === 'ok';

  /* ------------------------------------------------------------- AI governance and usage */
  Object.assign(WORDS, {
    aiMode: { application: 'Sem usuário conectado', tenant: 'Delegado para todos', individual: 'Delegado individual' },
    aiAbility: { change: 'Permite alterar', read: 'Leitura', verify: 'Conferir permissão' },
    adoptionState: { measured: 'Com medição', empty: 'Sem habilitados', missing: 'Dados ausentes', conflict: 'Dados inconsistentes' },
    aiState: { enabled: 'Habilitada', disabled: 'Desabilitada', unknown: 'Não informado' },
    aiConsent: { all: 'Política ampla', scoped: 'Conforme política', none: 'Sem política de autoconsentimento' },
    auditCategory: {
      ApplicationManagement: 'Aplicativos', GroupManagement: 'Grupos', UserManagement: 'Usuários',
      RoleManagement: 'Funções administrativas', Device: 'Dispositivos', Policy: 'Políticas',
      DirectoryManagement: 'Diretório',
    },
  });
  const intelLead = (label, title, note, detail, tone = '') => h('section', { class: 'intel-lead ' + tone },
    h('div', { class: 'intel-story' }, h('span', { class: 'intel-label' }, label), h('h3', null, title), h('p', null, note)), detail);
  const intelDetail = (label, ...children) => h('div', { class: 'intel-detail' },
    h('span', { class: 'intel-label' }, label), ...children);
  const percentage = (a, b) => {
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return '—';
    const n = 100 * a / b;
    if (n > 0 && n < .1) return '<' + num(.1) + '%';
    if (n < 100 && n > 99.9) return '>' + num(99.9) + '%';
    return num(Math.round(n * 10) / 10) + '%';
  };
  // Use action tokens from the Graph permission reference. Neither a product name nor ".All"
  // establishes write access. Unknown verbs stay unclassified, even when they contain "Write".
  const aiAbility = (permission) => {
    const verb = String(permission || '').split('.')[1] || '';
    if (/^(ReadWrite|Create|CreateAsManager|DeleteRestore|EnableDisable|AddRemoveCreds|UpdateAuthProperties|UpdateBranding)$/i.test(verb)) return 'change';
    return /^Read$/i.test(verb) ? 'read' : 'verify';
  };
  const aiPriority = (row) => ({ application: 0, tenant: 3, individual: 6 }[row.mode] ?? 9)
    + ({ change: 0, verify: 1, read: 2 }[row.ability] ?? 1);
  const evidence = (p) => {
    const box = h('div', { class: 'intel-report' });
    const notice = unreadNotice(p.sources);
    if (notice) box.append(notice);
    if (p.skipped) box.append(h('div', { class: 'alert warn report-limit' }, t('{n} registro(s) sem dados válidos ficaram fora dos totais.', { n: num(p.skipped) })));
    return box;
  };
  const plainColumn = (key, label, extra) => ({ key, label, wrap: true, render: (r) => own(r[key]), export: (r) => r[key] ?? '', ...extra });

  views.aigov = () => reportPanel('aigov', {}, 'Segurança de IA', (p) => {
    const box = evidence(p), agents = p.agents || [];
    const rows = (p.rows || []).map((r) => ({ ...r, ability: aiAbility(r.permission) }))
      .sort((a, b) => aiPriority(a) - aiPriority(b));
    box.classList.add('ai-governance');
    const ready = (key) => read(p.sources, key);
    const count = (mode, source) => {
      const n = rows.filter((r) => r.mode === mode).length;
      return ready(source) && !p.skipped ? n : null;
    };
    const apps = count('application', 'aiRoles'), broad = count('tenant', 'aiGrants');
    const covered = ready('aiRoles') && ready('aiGrants') && !p.skipped;
    const clients = new Set(rows.map((r) => r.client)).size;
    const writes = rows.filter((r) => r.ability === 'change').length;
    const enabled = agents.filter((r) => r.state === 'enabled').length;
    const knownAgents = ready('agents') && !p.skipped && agents.every((r) => r.state !== 'unknown');
    if ((rows.length && !covered) || (agents.length && !knownAgents)) {
      box.append(h('p', { class: 'alert warn report-limit' }, 'As tabelas mostram apenas os registros recebidos. Totais sem cobertura completa aparecem com um traço.'));
    }
    const table = DataTable({ rows, name: 'permissoes-ia', sheet: 'IA · Permissões', pageSize: 15,
      emptyText: covered ? 'Nenhuma concessão dos tipos monitorados.' : 'Cobertura insuficiente para confirmar a ausência de concessões.',
      columns: [plainColumn('name', 'Aplicativo'), plainColumn('permission', 'Permissão'),
        wordColumn('mode', 'Alcance', 'aiMode', (r) => r.mode === 'individual' ? 'info' : 'warn'),
        wordColumn('ability', 'Capacidade', 'aiAbility', (r) => r.ability === 'change' ? 'warn' : ''),
        { key: 'grants', label: 'Concessões' }, plainColumn('client', 'ID do objeto')],
      filters: [
        ...['application', 'tenant', 'individual'].map((id) => ({ id, label: WORDS.aiMode[id], fn: (r) => r.mode === id })),
        { id: 'writes', label: 'Permite alterar', fn: (r) => r.ability === 'change' },
        { id: 'verify', label: 'Conferir permissão', fn: (r) => r.ability === 'verify' },
      ],
    });
    const agentTable = p.sources?.agents ? DataTable({ rows: agents, name: 'agentes-entra', sheet: 'IA · Agentes', pageSize: 15,
      emptyText: ready('agents') && !p.skipped ? 'Nenhuma identidade de agente encontrada.' : 'Não foi possível confirmar o inventário.',
      columns: [plainColumn('name', 'Agente'), wordColumn('state', 'Estado', 'aiState', (r) => r.state === 'enabled' ? 'info' : ''),
        dateColumn('created', 'Criado em'), plainColumn('blueprint', 'ID do modelo'), plainColumn('id', 'ID do objeto')],
      filters: ['enabled', 'disabled', 'unknown'].map((id) => ({ id, label: WORDS.aiState[id], fn: (r) => r.state === id })),
    }) : null;
    box.append(kpis([
      { label: 'Apps com permissões de IA', value: covered ? clients : null },
      { label: 'Permissões sem usuário', value: apps, some: 'warn', onclick: () => table.setFilter('application') },
      { label: 'Delegadas para todos', value: broad, some: 'warn', onclick: () => table.setFilter('tenant') },
      { label: 'Linhas com escrita', value: covered ? writes : null, some: 'warn', onclick: () => table.setFilter('writes') },
      agentTable ? { label: 'Agentes habilitados', value: knownAgents ? enabled : null, onclick: () => agentTable.setFilter('enabled') } : null,
    ]));
    const first = rows[0];
    if (first) {
      const reason = first.mode === 'application' ? 'O aplicativo pode agir sem uma pessoa conectada. Valide o responsável e se a tarefa realmente exige acesso autônomo.'
        : first.mode === 'tenant' ? 'O consentimento delegado abrange a organização. O acesso efetivo depende do usuário conectado. Confira se o alcance é necessário.'
          : 'Confira a finalidade da concessão individual e quem ainda precisa do acesso.';
      const follow = first.ability === 'change' ? 'Compare as alterações permitidas com a tarefa aprovada.'
        : first.ability === 'verify' ? 'Confira a descrição da permissão no Microsoft Graph.' : 'Confira os dados que o aplicativo pode consultar.';
      box.append(intelLead(covered ? 'Primeiro acesso a revisar' : 'Revisão da amostra', own(first.name || first.client), reason,
        intelDetail(own(word('aiMode', first.mode)), h('code', null, own(first.permission)), h('p', null, follow)),
        first.ability === 'change' ? 'caution' : ''));
    }
    const anonymous = p.sharing === 'externalUserAndGuestSharing';
    const controls = facts({ name: 'governanca-ia', sheet: 'IA · Políticas' },
      ['Consentimento do usuário', p.consent ? badge(raw(word('aiConsent', p.consent)), p.consent === 'all' ? 'warn' : '') : badge('Não informado')],
      ['Links no SharePoint e OneDrive', p.sharing ? badge(raw(word('sharing', p.sharing)), anonymous ? 'warn' : '') : badge('Não informado')]);
    box.append(vizRow(vizCard('Políticas da organização', controls, anonymous
      ? 'Links anônimos são permitidos. Revise o compartilhamento nos sites com dados sensíveis.'
      : 'O limite de compartilhamento não comprova que um arquivo foi exposto ou usado por IA.')));
    box.append(section('Permissões de IA no Microsoft Graph',
      'Cada linha reúne um aplicativo, uma permissão e um alcance. A revisão começa pelo acesso sem usuário, depois pelo delegado para todos e pelo individual. Em cada grupo, a escrita identificada vem primeiro.',
      h('details', { class: 'intel-method' }, h('summary', null, 'Como interpretar a capacidade'),
        h('p', null, 'Cada linha reúne um aplicativo, uma permissão e um alcance. O relatório verifica as famílias AiEnterpriseInteraction, Copilot, Agent e IdentityRiskyAgent. Não lê conversas.'),
        h('p', null, 'A classificação usa ações explícitas da permissão, como Read e ReadWrite. O sufixo All sozinho não indica escrita. As linhas com escrita podem aparecer também nos indicadores de alcance.')), table));
    box.append(section('Identidades de agentes do Microsoft Entra',
      'A lista cobre apenas o Entra Agent ID. Agentes de outras plataformas podem ficar de fora.',
      agentTable || h('p', { class: 'intel-opt' }, 'Módulo opcional desligado. Para incluir o inventário, o operador do portal precisa ativá-lo e o administrador do tenant deve aprovar AgentIdentity.Read.All.')));
    return box;
  }, {
    subtitle: 'Veja quais aplicativos receberam permissões relacionadas a IA. A concessão mostra o acesso autorizado, sem indicar se houve uso.',
    graphSource: '/oauth2PermissionGrants /servicePrincipals /policies/authorizationPolicy /admin/sharepoint/settings', icon: 'shield',
  });

  function adoptionState(record) {
    if (record.invalid || [record.enabled, record.active].some((v) => v != null && (!Number.isInteger(v) || v < 0))) return 'conflict';
    if (record.enabled == null || record.active == null) return 'missing';
    if (record.active > record.enabled) return 'conflict';
    return record.enabled === 0 ? 'empty' : 'measured';
  }
  views.copilot = () => reportPanel('copilot', {}, 'Uso do Copilot', (p) => {
    const box = h('div', { class: 'intel-report copilot-report' }), s = p.summary;
    if (!s) {
      box.append(h('div', { class: 'alert warn report-limit' }, 'A Microsoft não devolveu o resumo de 28 dias. Verifique a disponibilidade do relatório no centro de administração.'));
      return box;
    }
    const state = adoptionState(s);
    const rows = (p.rows || []).map((r) => ({ ...r, state: adoptionState(r) }));
    const measured = rows.filter((r) => r.state === 'measured');
    const refreshed = p.refreshed ? t('Dados da Microsoft até {d}', { d: new Intl.DateTimeFormat(CFG.intl || 'pt-BR', { timeZone: 'UTC' }).format(new Date(p.refreshed + 'T00:00:00Z')) }) : t('Data de atualização indisponível');
    box.append(kpis([
      { label: 'Contas habilitadas', value: s.enabled }, { label: 'Contas ativas', value: s.active },
      { label: 'Sem atividade registrada', value: s.inactive }, { label: 'Taxa de adoção', value: s.rate, format: () => percentage(s.active, s.enabled) },
    ]));
    if (state !== 'measured') {
      const empty = state === 'empty';
      const title = empty ? 'Nenhuma conta habilitada no resumo' : state === 'missing' ? 'O total geral está incompleto' : 'O total geral é inconsistente';
      const message = empty ? 'A Microsoft informou zero contas habilitadas e zero ativas. Sem uma base de contas habilitadas, a taxa de adoção não se aplica.'
        : state === 'missing' ? 'A Microsoft não informou uma ou ambas as contagens gerais. Não somamos os aplicativos porque uma pessoa pode usar vários.'
          : 'Uma contagem é inválida ou o total de contas ativas supera o de habilitadas. A taxa foi omitida.';
      const summary = intelLead(refreshed, title, message, intelDetail('O que conferir',
        h('p', null, 'Confira as licenças e o relatório de uso no centro de administração do Microsoft 365. Os dados costumam levar até 48 horas para aparecer.')), empty ? 'quiet' : 'caution');
      if (!empty) summary.classList.add('alert', 'warn', 'report-limit');
      box.append(summary);
    } else {
      box.append(h('p', { class: 'intel-date' }, raw(refreshed), raw(' · '), '28 dias'));
    }
    const issues = [];
    if (!rows.length) issues.push('A Microsoft não devolveu o detalhamento por aplicativo.');
    for (const [id, message] of [
      ['missing', 'Sem uma ou ambas as contagens em {names}.'],
      ['conflict', 'Ativos acima dos habilitados ou contagem inválida em {names}.'],
    ]) {
      const list = rows.filter((r) => r.state === id).map((r) => r.app);
      if (list.length) issues.push(raw(t(message, { names: list.join(', ') })));
    }
    if (state === 'empty' && measured.length) issues.push('Há aplicativos com contas habilitadas apesar do total geral zerado. Confira as duas medições antes de comparar.');
    if (issues.length) {
      box.append(h('div', { class: 'alert warn report-limit intel-note' },
        h('strong', null, 'Limites do detalhamento'), h('ul', { class: 'list' }, ...issues.map((issue) => h('li', null, issue))),
        h('p', null, 'O traço indica uma medida indisponível. Zero é uma contagem informada pela Microsoft.')));
    }
    const cards = [];
    if (state === 'measured') cards.push(vizCard('Uso em qualquer aplicativo',
      donut([[t('Ativas'), s.active, null, '1'], [t('Sem atividade registrada'), s.inactive, null, 'muted']], { total: s.enabled, centerLabel: t('habilitadas'), key: 'copilot' }),
      'O total de pessoas vem da Microsoft. A mesma pessoa pode usar vários aplicativos.'));
    if (measured.length) cards.push(vizCard('Pessoas ativas por aplicativo', barList(measured.map((r) => [own(r.app), r.active]), null, { every: true }),
      'Apenas aplicativos com contas habilitadas e contagens válidas.'));
    if (cards.length) box.append(vizRow(...cards));
    if (rows.length) box.append(section('Adoção por aplicativo', 'A taxa divide contas ativas pelas habilitadas em cada aplicativo. Sem contas habilitadas não há taxa.',
      DataTable({ rows, name: 'adocao-copilot', sheet: 'Copilot · Adoção', columns: [
        plainColumn('app', 'Aplicativo'), { key: 'enabled', label: 'Habilitadas' }, { key: 'active', label: 'Ativas' },
        { key: 'inactive', label: 'Sem atividade registrada' },
        { key: 'rate', label: 'Taxa de adoção', render: (r) => r.state === 'measured' ? meter(r.rate) : own(''), export: (r) => r.state === 'measured' ? percentage(r.active, r.enabled) : '' },
        wordColumn('state', 'Medição', 'adoptionState', (r) => r.state === 'conflict' ? 'warn' : r.state === 'measured' ? 'ok' : ''),
      ] })));
    return box;
  }, {
    subtitle: 'Microsoft 365 Copilot em 28 dias. O resumo da Microsoft usa contagens agregadas e exclui o Copilot Chat sem licença.',
    graphSource: '/copilot/reports/getMicrosoft365CopilotUserCountSummary', icon: 'chart',
  });

  views.changes = () => reportPanel('changes', {}, 'Alterações no Entra', (p) => {
    const box = evidence(p), s = p.summary;
    if (!s) return box;
    const complete = read(p.sources, 'changes') && !p.skipped;
    const rows = (p.rows || []).map((r) => ({ ...r,
      within: r.total > 0 ? r.failure / r.total : null,
      share: s.failure > 0 ? r.failure / s.failure : null,
    })).sort((a, b) => b.failure - a.failure || b.total - a.total);
    const concentration = (key, label, denominator) => ({ key, label,
      render: (r) => own(percentage(r.failure, denominator(r))),
      export: (r) => r[key] == null ? '' : percentage(r.failure, denominator(r)),
    });
    const auditTable = DataTable({ rows, name: 'auditoria-entra', sheet: 'Entra · Alterações', pageSize: 20, columns: [
      plainColumn('action', 'Operação'), wordColumn('category', 'Categoria', 'auditCategory'), { key: 'total', label: 'Eventos' },
      { key: 'success', label: 'Com sucesso' }, { key: 'failure', label: 'Falhas ou tempo esgotado' },
      concentration('within', 'Taxa na operação', (r) => r.total), concentration('share', 'Parcela das falhas', () => s.failure),
      { key: 'other', label: 'Outros resultados' }, dateColumn('last', 'Evento mais recente'),
    ], filters: [{ id: 'failure', label: 'Com falhas', fn: (r) => r.failure > 0 },
      { id: 'roles', label: 'Funções administrativas', fn: (r) => r.category === 'RoleManagement' },
      { id: 'apps', label: 'Aplicativos', fn: (r) => r.category === 'ApplicationManagement' }] });
    box.append(kpis([
      { label: 'Eventos de auditoria', value: s.total }, { label: 'Com sucesso', value: s.success },
      { label: 'Falhas ou tempo esgotado', value: s.failure, some: 'warn' }, { label: 'Outros resultados', value: s.other },
    ]));
    if (s.failure && rows.length) {
      const first = rows[0];
      const scope = complete ? 'Maior concentração de falhas' : 'Falhas na amostra parcial';
      const distribution = t('{n} de {total} falhas ou tempos esgotados ({pct}) ocorreram nesta operação.', {
        n: num(first.failure), total: num(s.failure), pct: percentage(first.failure, s.failure),
      });
      const impact = t('{n} de {total} eventos da operação falharam ou esgotaram o tempo.', { n: num(first.failure), total: num(first.total) });
      const note = complete ? 'No Entra, filtre a auditoria pela operação e confira o motivo e o horário das falhas com a equipe responsável.'
        : 'A leitura está incompleta. Confirme os volumes na auditoria do Entra antes de comparar operações.';
      box.append(intelLead(scope, own(first.action || first.category),
        h('span', null, raw(distribution), raw(' '), note),
        intelDetail(own(word('auditCategory', first.category)),
          h('strong', { class: 'intel-ratio' }, raw(percentage(first.failure, first.total))),
          h('p', null, raw(impact)),
          h('button', { type: 'button', class: 'intel-action', onclick: () => auditTable.setFilter('failure') }, 'Ver operações com falhas', icon('list'))),
        complete ? '' : 'caution'));
    } else {
      const message = !s.total ? 'A consulta não devolveu eventos no intervalo.'
        : complete ? 'Nenhum evento com falha ou tempo esgotado entre os registros recebidos.' : 'Nenhuma falha nos eventos recebidos. A amostra é parcial.';
      box.append(h('p', { class: 'intel-opt' }, message));
    }
    if (s.total) {
      const categories = new Map();
      for (const r of rows) categories.set(r.category, (categories.get(r.category) || 0) + r.total);
      const counts = [...categories].sort((a, b) => b[1] - a[1]).map(([key, n]) => [own(word('auditCategory', key)), n]);
      // Missing days in a page-limited sample must never appear as dates without activity.
      box.append(vizRow(
        complete ? vizCard('Resultados por dia em UTC', trend('Resultados por dia em UTC', p.days || [],
          [['success', 'Com sucesso', 'accent'], ['failure', 'Falhas ou tempo esgotado', 'danger'], ['other', 'Outros resultados', 'warn']])) : null,
        vizCard('Eventos por categoria', barList(counts, s.total))));
    }
    box.append(section('Operações do diretório',
      'A taxa usa o total de eventos da própria operação. A parcela usa todas as falhas da consulta. Ambas incluem tempos esgotados. Uma ação pode gerar vários eventos.', auditTable));
    return box;
  }, {
    subtitle: 'Auditoria do Microsoft Entra nos sete dias de calendário em UTC, incluindo hoje. Os totais agrupam eventos por categoria, operação e resultado.',
    graphSource: '/auditLogs/directoryAudits', icon: 'list',
  });

  /* ------------------------------------------------------------- attack and defense */
  const LEVELS = { strong: ['Postura forte', 'ok'], good: ['Postura boa', 'ok'], exposed: ['Exposto', 'warn'], critical: ['Crítico', 'danger'], unknown: ['Sem dados suficientes', 'info'] };
  const PATH_STATE = { open: ['Caminho aberto', 'danger'], possible: ['Não foi possível confirmar', 'warn'], blocked: ['Bloqueado', 'ok'] };
  const mitreUrl = (id) => 'https://attack.mitre.org/techniques/' + String(id).replace('.', '/') + '/';
  const mitreChip = (q) => h('a', { class: 'chip-mitre', href: mitreUrl(q.id), target: '_blank', rel: 'noopener noreferrer', title: q.name ? q.id + ' — ' + q.name : q.id }, raw(q.id));

  /** A finding in full: what was found (or why nothing could be), how it is used, how it is seen and how it is closed. */
  function findingBody(f) {
    const part = (cls, title, text, more) => (text ? h('div', { class: 'fd ' + cls }, h('h5', null, title), h('p', null, raw(text)), more || null) : null);
    const query = f.kql ? h('details', { class: 'kql' }, h('summary', null, 'Consulta KQL para o Microsoft Sentinel'),
      h('pre', { tabindex: '0' }, h('code', null, raw(f.kql))),
      h('button', { class: 'btn sm', type: 'button', onclick: (e) => J.copyText(f.kql, e.currentTarget) }, 'Copiar consulta'),
      h('p', { class: 'muted small' }, 'Ponto de partida: confira as tabelas e as colunas no seu workspace antes de criar uma regra.')) : null;
    return h('div', { class: 'fd-grid' },
      f.status === 'unknown' ? part('found', 'Por que não foi avaliado', f.why) : part('found', 'O que encontramos', f.evidence),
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
        // The state in words: the colour of the dot alone says nothing to who cannot tell the colours apart.
        h('div', null, h('p', null, raw(step.text)), WORDS.link[step.status] ? h('span', { class: 'pstep-state' }, WORDS.link[step.status]) : null,
          step.rules.length ? h('ul', { class: 'pstep-rules' }, ...step.rules.map((rule) => h('li', { class: rule.status }, icon({ fail: 'cross', pass: 'check' }[rule.status] || 'info'),
            h('span', null, h('button', { class: 'rule ' + rule.status, type: 'button', onclick: () => open(rule.id) }, raw(rule.title)), h('span', { class: 'sr-only' }, raw(' · ' + word('finding', rule.status))))))) : null)))),
      h('p', { class: 'path-end' }, h('strong', null, 'Onde chega:'), raw(' ' + path.outcome)),
      h('p', { class: 'path-cut' }, h('strong', null, 'Onde cortar:'), raw(' ' + path.cut)));
  }

  /**
   * The techniques by tactic, in three states. One that no control could evaluate is drawn as that:
   * neither exposed nor safe. Without a state from the engine, what is not exposed is not called covered.
   */
  function matrix(tactics) {
    const state = (q) => q.status || (q.exposed ? 'exposed' : 'unknown');
    const shown = tactics.filter((tc) => tc.techniques?.length);
    const el = h('div', { class: 'attack', role: 'list' }, ...shown.map((tc) => {
      const open = tc.techniques.filter((q) => state(q) === 'exposed').length, blind = tc.techniques.filter((q) => state(q) === 'unknown').length;
      return h('div', { class: 'attack-col', role: 'listitem' },
        h('h4', null, raw(tc.name), h('span', { class: 'attack-n ' + (open ? 'danger' : blind ? 'unknown' : 'ok'), title: t('{a} exposta(s) e {b} não avaliada(s), de {c} técnica(s)', { a: open, b: blind, c: tc.techniques.length }) }, raw(open + '/' + tc.techniques.length))),
        ...tc.techniques.map((q) => h('a', { class: 'attack-t ' + state(q), href: mitreUrl(q.id), target: '_blank', rel: 'noopener noreferrer' },
          h('b', null, raw(q.id)), h('span', null, raw(q.name)), h('em', null, raw(word('technique', state(q)))))));
    }));
    return asSheet(el, 'cobertura-mitre', 'Ataque e defesa · MITRE', shown.flatMap((tc) => tc.techniques.map((q) => ({ tactic: tc.name, id: q.id, name: q.name, state: state(q) }))), [
      { key: 'tactic', label: 'Tática' }, { key: 'id', label: 'Técnica' }, { key: 'name', label: 'Nome' }, { key: 'state', label: 'Situação', export: (r) => word('technique', r.state) },
    ]);
  }

  /** Sign-ins that failed with a wrong password: who tried, from where and against how many accounts. */
  function signInTelemetry(s) {
    if (!s) return null;
    const many = (r) => r.users >= s.threshold;
    // The report itself says which addresses it accuses: it knows the trusted places and where people sign in normally.
    const accused = (r) => ('spray' in r ? r.spray === true : many(r));
    const pattern = (r) => (accused(r) ? ['Pulverização de senhas', 'danger'] : r.trusted ? ['Local confiável', 'ok'] : many(r) ? ['Saída compartilhada', ''] : r.attempts >= 10 ? ['Insistência em poucas contas', 'warn'] : ['Erro comum', '']);
    const rows = s.addresses || [], listed = rows.filter(accused).length;
    // The number comes from every address read, not from the ones that fit in the table.
    const total = Number.isFinite(+s.sprayIps) ? +s.sprayIps : listed;
    const table = DataTable({ rows, name: 'falhas-de-entrada', sheet: 'Entradas · Endereços', pageSize: 10, compact: true, emptyText: 'Nenhuma falha de senha nos últimos dias.', columns: [
      { key: 'ip', label: 'Endereço', value: (r) => r.address }, { key: 'country', label: 'País', render: (r) => raw(r.country || '—') }, { key: 'attempts', label: 'Tentativas' }, { key: 'users', label: 'Contas diferentes' },
      { key: 'signedIn', label: 'Contas que entraram', render: (r) => (r.signedIn === null || r.signedIn === undefined ? raw('—') : accused(r) && r.signedIn > 0 ? badge(raw(num(r.signedIn)), 'danger') : raw(num(r.signedIn))), export: (r) => r.signedIn ?? '' },
      { key: 'pattern', label: 'Padrão', value: (r) => t(pattern(r)[0]), render: (r) => badge(...pattern(r)) },
    ], filters: [{ id: 'spray', label: 'Pulverização de senhas', fn: accused }] });
    return section('Telemetria de entradas', t('Falhas de senha dos últimos {n} dias nos logs de entrada do Microsoft Entra. Um endereço que erra a senha de muitas contas diferentes é pulverização de senhas, não distração.', { n: s.days }),
      kpis([
        { label: 'Senhas inválidas', value: s.invalidPassword }, { label: 'Contas bloqueadas por tentativas', value: s.lockouts, cls: s.lockouts ? 'warn' : '', brief: true },
        // Clickable only while the table holds every one of them.
        { label: 'Endereços com pulverização', value: total, cls: total ? 'danger' : s.capped ? 'warn' : 'ok', brief: true, onclick: listed === total ? () => table.setFilter('spray') : null }, { label: 'Contas visadas pelo maior', value: s.sprayTopUsers, cls: s.sprayTopUsers ? 'danger' : '' },
      ]),
      s.placesUnread ? h('div', { class: 'alert warn' }, 'Os locais confiáveis do Acesso Condicional não puderam ser lidos: um endereço da própria organização pode aparecer abaixo como pulverização de senhas.') : null,
      vizRow(vizCard('Falhas por dia (UTC)', trend('Falhas por dia (UTC)', s.byDay || [], [['failures', 'Senhas inválidas', 'accent'], ['lockouts', 'Contas bloqueadas', 'danger']])),
        s.apps?.length ? vizCard('Aplicativos mais visados', barList(s.apps.map((a) => [raw(a.app), a.attempts]), s.invalidPassword)) : null),
      h('h4', null, 'De onde vieram'), table,
      'checked' in s ? h('p', { class: 'muted small' }, raw(t('Não contam como pulverização os endereços dentro de um local confiável do Acesso Condicional nem aqueles pelos quais {n} ou mais contas entraram normalmente no período, como a saída de um escritório ou de uma VPN. As entradas com sucesso são conferidas nos {k} maiores suspeitos; nos outros, a coluna fica vazia.', { n: num(s.threshold), k: num(s.checked) }))) : null,
      h('p', { class: 'muted small' }, t('Um ataque repartido por muitos endereços, com menos de {n} contas em cada um, não aparece como pulverização: acompanhe também as senhas inválidas por dia.', { n: num(s.threshold) })),
      s.capped ? h('p', { class: 'muted small' }, 'O volume passou do limite desta leitura: os números acima são uma amostra dos eventos mais recentes.') : null);
  }

  views.posture = () => {
    Engine.load().catch(() => {}); // while Microsoft Graph is being read
    return reportPanel('posture', {}, 'Ataque e defesa', (p, ctx, judged) => {
      const box = h('div', { class: 'posture' }), analysis = judged?.analysis;
      if (!analysis) {
        // Two different failures: the engine never arrived, or it ran and could not judge these facts.
        const failure = judged?.error;
        box.append(failure && failure.stage === 'analysis'
          ? h('div', { class: 'alert warn' }, h('strong', null, 'O motor de análise não conseguiu avaliar os sinais deste tenant. '),
            'Os sinais foram coletados, mas a pontuação, os caminhos de ataque e as recomendações não puderam ser calculados. Gere o relatório novamente; se continuar, informe ao operador do portal o horário e a mensagem a seguir.',
            h('p', null, h('code', null, raw(String(failure.message || failure).slice(0, 300)))))
          : h('div', { class: 'alert warn' }, h('strong', null, 'O motor de análise não pôde ser carregado. '),
            'Os sinais do tenant foram coletados, mas a pontuação, os caminhos de ataque e as recomendações precisam de WebAssembly. Atualize a página; se continuar, confira se o servidor entrega o arquivo j365-engine.wasm e se o navegador é atual.'));
        // What was collected stands without the engine: what could not be read, and the sign-ins.
        const unread = unreadNotice(p.sources);
        if (unread) box.append(unread);
        const telemetry = signInTelemetry(p.signIns);
        if (telemetry) box.append(telemetry);
        return box;
      }
      const c = analysis.counts, cover = analysis.coverage, [levelName, levelTone] = LEVELS[analysis.level] || LEVELS.unknown;
      ctx.setRing(analysis.score === null ? null : { pct: analysis.score, pctText: num(analysis.score), cellText: num(analysis.score) + '/100', label: levelName, caption: t('{a} de {b} controles avaliados', { a: num(cover.evaluated), b: num(cover.rules) }), tone: levelTone });

      // A control that was not evaluated says which source it waits for, and why that source has no answer.
      const why = (f) => sourceName(f.source, f.sourceName) + ' — ' + whyUnread(p.sources?.[f.source] || { kind: 'unread' });
      const rows = analysis.findings.map((f) => Object.assign({ techniques: (f.mitre || []).map((q) => q.id), why: f.status === 'unknown' ? why(f) : '' }, f));
      const byId = new Map(rows.map((f) => [f.id, f]));
      const openFinding = (id) => { const f = byId.get(id); if (f) modal(raw(f.title), h('div', null, h('p', { class: 'fd-head' }, badge(raw(word('finding', f.status)), f.status === 'fail' ? 'danger' : f.status === 'pass' ? 'ok' : ''), badge(raw(word('severity', f.severity)), SEV_TONE[f.severity] || ''), raw(' ' + f.domainName)), findingBody(f))); };
      const table = DataTable({ rows, name: 'ataque-e-defesa', sheet: 'Ataque e defesa · Controles', pageSize: 25, onRowClick: (f) => openFinding(f.id), columns: [
        wordColumn('status', 'Resultado', 'finding', (r) => (r.status === 'fail' ? 'danger' : r.status === 'pass' ? 'ok' : '')), sevColumn(),
        { key: 'title', label: 'Controle', wrap: true, render: (r) => raw(r.title), export: (r) => r.title }, { key: 'domainName', label: 'Área', render: (r) => raw(r.domainName), export: (r) => r.domainName },
        { key: 'techniques', label: 'MITRE ATT&CK', render: (r) => raw(r.techniques.join(', ') || '—'), export: (r) => r.techniques.join(', ') },
        { key: 'evidence', label: 'O que encontramos', exportOnly: true, export: (r) => r.evidence }, { key: 'why', label: 'Por que não foi avaliado', exportOnly: true, export: (r) => r.why },
        { key: 'attack', label: 'Como um atacante usa', exportOnly: true, export: (r) => r.attack },
        { key: 'detect', label: 'Como detectar', exportOnly: true, export: (r) => r.detect }, { key: 'fix', label: 'Como corrigir', exportOnly: true, export: (r) => r.fix }, { key: 'kql', label: 'Consulta KQL', exportOnly: true, export: (r) => r.kql },
      ], filters: [
        { id: 'fail', label: 'Reprovados', fn: (r) => r.status === 'fail' }, { id: 'critical', label: 'Críticos', fn: (r) => r.status === 'fail' && r.severity === 'critical' }, { id: 'high', label: 'Altos', fn: (r) => r.status === 'fail' && r.severity === 'high' },
        { id: 'medium', label: 'Médios', fn: (r) => r.status === 'fail' && r.severity === 'medium' }, { id: 'low', label: 'Baixos', fn: (r) => r.status === 'fail' && r.severity === 'low' },
        { id: 'unknown', label: 'Não avaliados', fn: (r) => r.status === 'unknown' }, { id: 'pass', label: 'Aprovados', fn: (r) => r.status === 'pass' },
      ] });

      const open = analysis.paths.filter((x) => x.status === 'open').length, unsure = analysis.paths.filter((x) => x.status === 'possible').length;
      // With nothing evaluated, a zero is not good news: it is drawn without a colour.
      const clean = cover.evaluated ? 'ok' : '';
      box.append(kpis([
        { label: 'Caminhos de ataque abertos', value: open, cls: open ? 'danger' : unsure ? 'warn' : clean, brief: true, note: unsure ? t('{u} sem confirmação, de {n} modelados', { u: unsure, n: analysis.paths.length }) : t('de {n} modelados', { n: analysis.paths.length }) },
        { label: 'Controles reprovados', value: c.fail, cls: c.fail ? 'danger' : clean, brief: true, of: cover.evaluated, ofText: '{p} dos avaliados', onclick: () => table.setFilter('fail') },
        { label: 'Críticos', value: c.critical, cls: c.critical ? 'danger' : clean, brief: true, onclick: () => table.setFilter('critical') }, { label: 'Altos', value: c.high, cls: c.high ? 'danger' : clean, brief: true, onclick: () => table.setFilter('high') },
        { label: 'Médios', value: c.medium, cls: c.medium ? 'warn' : clean, onclick: () => table.setFilter('medium') }, { label: 'Baixos', value: c.low, onclick: () => table.setFilter('low') },
        { label: 'Controles aprovados', value: c.pass, cls: c.pass ? 'ok' : '', brief: true, of: cover.rules, ofText: '{p} dos controles', onclick: () => table.setFilter('pass') },
        { label: 'Não avaliados', value: c.unknown, cls: c.unknown ? 'warn' : '', brief: true, onclick: () => table.setFilter('unknown') },
      ]));

      box.append(section('Caminhos de ataque', 'Como um invasor chegaria aos dados com o que está exposto hoje. Cada caminho só existe enquanto todos os elos estiverem abertos: basta fechar um.',
        asSheet(h('div', { class: 'paths' }, ...analysis.paths.map((path) => pathCard(path, openFinding))), 'caminhos-de-ataque', 'Ataque e defesa · Caminhos', analysis.paths, [
          { key: 'title', label: 'Caminho de ataque' }, { key: 'status', label: 'Situação', export: (r) => t((PATH_STATE[r.status] || PATH_STATE.possible)[0]) },
          { key: 'steps', label: 'Elos', export: (r) => r.steps.map((step) => (WORDS.link[step.status] ? word('link', step.status) + ': ' : '') + step.text).join('\n') },
          { key: 'outcome', label: 'Onde chega' }, { key: 'cut', label: 'Onde cortar' },
        ])));

      const failed = rows.filter((f) => f.status === 'fail');
      if (failed.length) {
        const first = failed.slice(0, 8), rest = failed.slice(8);
        box.append(section('O que corrigir primeiro', 'Do mais grave para o menos grave. Abra um item para ver o que foi encontrado, como é explorado, como aparece nos logs e como se fecha.',
          h('div', { class: 'findings' }, ...first.map(findingCard)),
          rest.length ? h('details', { class: 'more-findings' }, h('summary', null, t('Mostrar os outros {n}', { n: rest.length })), h('div', { class: 'findings' }, ...rest.map(findingCard))) : null));
      } else if (cover.evaluated) {
        box.append(h('div', { class: 'alert ok' }, h('strong', null, 'Nenhum controle reprovado. '), 'Tudo o que pôde ser avaliado está no lugar.'));
      }

      // The colour of an area is the level the engine gave it, the same scale as the posture of the tenant.
      const areas = h('ul', { class: 'domains' }, ...analysis.domains.map((d) => { const tone = (LEVELS[d.level] || LEVELS.unknown)[1]; return h('li', null, h('span', { class: 'dm-name' }, raw(d.name)),
        d.score === null ? badge('Não avaliado') : meter(d.score, tone === 'ok' ? '' : tone),
        h('span', { class: 'dm-n' }, raw(t('{a} de {b}', { a: d.pass, b: d.pass + d.fail }) + (d.unknown ? ' · ' + t('{n} sem avaliar', { n: d.unknown }) : '')))); }));
      BAR_DATA.set(areas, { title: t('Pontuação por área'), items: analysis.domains.filter((d) => d.score !== null).map((d) => [d.name, d.score]), total: 0, opts: { kind: 'score' } });
      box.append(vizRow(
        vizCard('Pontuação por área', areas),
        vizCard('Controles por resultado', donut([[t('Reprovados'), c.fail, () => table.setFilter('fail'), 'danger'], [t('Aprovados'), c.pass, () => table.setFilter('pass'), 'ok'], [t('Não avaliados'), c.unknown, () => table.setFilter('unknown'), 'muted']], { centerLabel: t('controles'), key: 'result' }))));

      box.append(section('Cobertura MITRE ATT&CK', 'As técnicas que os controles citam, por tática. Em vermelho, as que têm um controle reprovado neste tenant; em cinza, as que nenhum controle pôde avaliar.', matrix(analysis.tactics)));

      const telemetry = signInTelemetry(p.signIns);
      if (telemetry) box.append(telemetry);

      box.append(section('Todos os controles', t('{a} controles em identidade, aplicativos, dispositivos, dados e detecção. Clique em uma linha para ver o detalhe.', { a: num(cover.rules) }), table));

      // Every source without an answer: the ones that left a control waiting, with how many, and the
      // ones that failed in part. And what this release does not read at all.
      const waiting = new Map((cover.missing || []).map((m) => [m.source, m]));
      const gaps = [...new Set([...waiting.keys(), ...Object.keys(p.sources || {}).filter((id) => p.sources[id].kind !== 'ok')])].map((id) => {
        const m = waiting.get(id);
        return h('li', null, h('b', null, raw(sourceName(id, m?.name))), raw((m ? ' · ' + t('{n} controle(s)', { n: m.rules }) : '') + ' — ' + whyUnread(p.sources?.[id] || { kind: 'unread' })));
      });
      const groups = +p.facts?.roles?.privilegedGroups || 0;
      if (groups) {
        gaps.push(h('li', null, h('b', null, 'PIM para Grupos'), raw(' — ' + t('{n} grupo(s) têm uma função privilegiada. Quem pode se tornar membro deles pelo PIM para Grupos não entra nas contagens: essa leitura exige a permissão PrivilegedEligibilitySchedule.Read.AzureADGroup, que o portal não solicita.', { n: num(groups) }))));
      }
      if (gaps.length) {
        box.append(section('O que faltou para avaliar tudo', 'Cada fonte que não pôde ser lida deixa controles sem resposta. Eles não contam na pontuação: o que não foi lido não é dado como aprovado nem como reprovado.',
          h('div', { class: 'alert warn unread' }, h('ul', { class: 'list' }, ...gaps))));
      }
      box.append(h('p', { class: 'muted small engine-note' }, raw(t('Análise feita neste navegador pelo motor J365 {v} (Rust, WebAssembly). Os fatos do tenant não saem desta página.', { v: analysis.engine }))));
      return box;
    }, {
      subtitle: 'O tenant visto pelos dois lados: o que um invasor exploraria primeiro e o que a defesa precisa fechar, detectar e acompanhar. Com técnicas do MITRE ATT&CK, consultas KQL e a telemetria de entradas.',
      graphSource: '/identity/conditionalAccess/policies /roleManagement/directory/roleAssignments /auditLogs/signIns /security/incidents',
      icon: 'target',
      // An error of the engine is kept, not swallowed: the screen says which one it was, and the console holds it whole.
      prepare: (p) => Engine.analyze(p.facts || {}).then((analysis) => ({ analysis }), (error) => { console.error('J365 engine:', error); return { error }; }),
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
    // A list cut short in the order Microsoft chose may have left the recent simulations out: no zero is claimed from it.
    const blind = sims.capped && sims.unordered && !sims.last90;
    box.append(kpis([
      { label: 'Incidentes abertos', value: hasIncidents ? i.open : null, cls: i.open ? 'warn' : 'ok', onclick: () => incidents.setFilter('open') },
      { label: 'Alta severidade', value: hasIncidents ? i.high : null, cls: i.high ? 'danger' : 'ok', onclick: () => incidents.setFilter('high') },
      { label: 'Sem responsável', value: hasIncidents ? i.unassigned : null, cls: i.unassigned ? 'danger' : 'ok', onclick: () => incidents.setFilter('unassigned') },
      { label: 'Abertos há mais de 7 dias', value: hasIncidents ? i.stale : null, cls: i.stale ? 'warn' : 'ok', onclick: () => incidents.setFilter('stale') },
      { label: 'Alertas em 30 dias', value: hasAlerts ? a.total : null }, { label: 'Simulações em 90 dias', value: hasSimulations && !blind ? sims.last90 : null, cls: hasSimulations && !sims.last90 ? 'warn' : '' },
    ]));
    if (hasAlerts && a.total) {
      const sev = a.bySeverity || {};
      box.append(vizRow(
        vizCard('Alertas por dia', trend('Alertas por dia', a.byDay || [], [['alerts', 'Alertas', 'accent']])),
        vizCard('Severidade dos alertas', donut([[t('Alto'), sev.high, null, 'danger'], [t('Médio'), sev.medium, null, 'warn'], [t('Baixo'), sev.low, null, 'info'], [t('Informativo'), sev.informational, null, 'muted']], { total: a.total, centerLabel: t('alertas'), key: 'severity' }))));
      const seen = a.techniques?.length ? h('ul', { class: 'techniques' }, ...a.techniques.map((x) => h('li', null, mitreChip({ id: x.technique }), h('span', { class: 'bt', 'aria-hidden': 'true' }, h('i', { style: `width:${(100 * x.count) / a.techniques[0].count}%` })), h('b', null, raw(num(x.count)))))) : null;
      if (seen) BAR_DATA.set(seen, { title: t('Técnicas do MITRE ATT&CK mais vistas'), items: a.techniques.map((x) => [x.technique, x.count]), total: 0, opts: {} });
      box.append(vizRow(
        vizCard('De qual produto vieram', barList((a.bySource || []).map((x) => [raw(word('product', x.source)), x.count]), a.total)),
        seen ? vizCard('Técnicas do MITRE ATT&CK mais vistas', seen, 'Contagem dos alertas que citam cada técnica. Um alerta pode citar mais de uma.') : null));
    }
    box.append(section('Incidentes', 'Os que estão abertos, de qualquer data, e os que foram criados nos últimos 30 dias. Um incidente de alta severidade sem responsável é o primeiro a tratar.', incidents,
      i.capped ? h('p', { class: 'muted small' }, 'Há mais incidentes do que esta leitura traz: a lista mostra os primeiros de cada consulta.') : null,
      // Without that list, an incident that has waited for more than the period is not on this page.
      i.awaitingUnread ? h('p', { class: 'muted small' }, 'A Microsoft não respondeu à consulta dos incidentes que aguardam ação: desses, a lista e os números trazem os criados nos últimos 30 dias.') : null));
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
        !sims.capped ? null : sims.unordered ? h('div', { class: 'alert warn' }, 'Há mais simulações do que esta leitura traz, e a Microsoft não as devolveu da mais recente para a mais antiga: uma simulação recente pode ter ficado de fora desta lista e da contagem dos 90 dias.')
          : h('p', { class: 'muted small' }, 'Há mais simulações do que esta leitura traz: a lista mostra as mais recentes.'),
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
  /**
   * A list of settings: [name, value, note]. A first argument { name, sheet } names it for a
   * workbook, which carries it as rows of item, value and note.
   */
  function facts(...pairs) {
    const as = pairs[0] && !Array.isArray(pairs[0]) ? pairs.shift() : {};
    const shown = pairs.filter(Boolean);
    // What a cell holds: the percentage of a bar, or the text of a badge.
    const plain = (v) => (v && typeof v === 'object' ? (v.classList?.contains('meter') ? v.getAttribute('title') : v.textContent) : String(v ?? ''));
    const el = h('dl', { class: 'factlist' }, ...shown.map(([k, v, note]) => h('div', null, h('dt', null, k), h('dd', null, v, note ? h('small', null, note) : null))));
    return asSheet(el, as.name || 'configuracoes', as.sheet || '', shown.map(([k, v, note]) => ({ item: t(k), value: plain(v), note: note ? t(note) : '' })), [
      { key: 'item', label: 'Item' }, { key: 'value', label: 'Valor' }, { key: 'note', label: 'Observação' },
    ]);
  }
  views.health = () => reportPanel('health', {}, 'Saúde dos serviços', (p) => {
    // The state of the services and the open issues are two reads: one that fails does not hide the other.
    const box = h('div'), s = p.summary || {}, hasHealth = read(p.sources, 'health'), hasIssues = hasHealth && read(p.sources, 'issues');
    const notice = unreadNotice(p.sources);
    if (notice) box.append(notice);
    const tokens = p.intune?.tokens || [];
    const issues = DataTable({ rows: p.issues || [], name: 'avisos-servico', sheet: 'Serviços · Avisos', pageSize: 10, emptyText: hasIssues ? 'Nenhum incidente ou aviso em aberto.' : 'Os avisos não puderam ser lidos.',
      onRowClick: (r) => modal(raw(r.id + ' · ' + r.title), facts(['Serviço', raw(r.service)], ['Recurso', raw(r.feature || '—')], ['Tipo', raw(word('issue', r.classification))], ['Estado', raw(word('health', r.status))], ['Início', raw(fmtDate(r.started))], ['Última atualização', raw(fmtDate(r.updated))], ['Impacto', raw(r.impact || '—')])), columns: [
        { key: 'id', label: 'ID' }, { key: 'title', label: 'Aviso', wrap: true, render: (r) => raw(r.title), export: (r) => r.title }, { key: 'service', label: 'Serviço', render: (r) => raw(r.service), export: (r) => r.service },
        wordColumn('classification', 'Tipo', 'issue', (r) => (r.classification === 'incident' ? 'danger' : 'warn')), wordColumn('status', 'Estado', 'health'), dateColumn('started', 'Início'), dateColumn('updated', 'Última atualização'),
        { key: 'impact', label: 'Impacto', exportOnly: true, export: (r) => r.impact },
      ], filters: [{ id: 'incident', label: 'Incidentes', fn: (r) => r.classification === 'incident' }, { id: 'advisory', label: 'Avisos', fn: (r) => r.classification !== 'incident' }] });
    // Three states: operational again, being looked at, degraded or interrupted.
    const stateOf = (x) => x.state || (x.healthy ? 'ok' : 'danger');
    const down = s.down ?? s.degraded;
    box.append(kpis([
      { label: 'Serviços acompanhados', value: hasHealth ? s.services : null }, { label: 'Com degradação', value: hasHealth ? s.degraded : null, cls: down ? 'danger' : s.degraded ? 'warn' : 'ok' },
      { label: 'Incidentes em aberto', value: hasIssues ? s.incidents : null, cls: s.incidents ? 'danger' : 'ok', onclick: () => issues.setFilter('incident') },
      { label: 'Avisos em aberto', value: hasIssues ? s.advisories : null, cls: s.advisories ? 'warn' : '', onclick: () => issues.setFilter('advisory') },
      { label: 'Tokens da Apple a vencer', value: p.intune ? s.expiring : null, cls: s.expiring ? 'danger' : p.intune?.tokensUnread ? 'warn' : 'ok', note: t('em menos de 30 dias, ou já recusados pela Apple') },
    ]));
    if (hasHealth) {
      const services = p.services || [];
      box.append(section('Serviços do Microsoft 365', 'O estado que a Microsoft publica para o seu tenant. O que está degradado aparece primeiro.',
        asSheet(h('ul', { class: 'services' }, ...services.map((x) => { const state = stateOf(x); return h('li', { class: state === 'danger' ? 'bad' : state }, h('i', { 'aria-hidden': 'true' }), h('span', null, raw(x.service)), badge(raw(word('health', x.status)), state)); })),
          'servicos-microsoft-365', 'Serviços · Estado', services, [{ key: 'service', label: 'Serviço' }, { key: 'status', label: 'Estado', export: (r) => word('health', r.status) }]),
        h('h4', null, 'Incidentes e avisos em aberto'), issues,
        s.issuesCapped ? h('p', { class: 'muted small' }, 'A lista de avisos passou do limite desta leitura.') : null));
    }
    const cards = [];
    if (p.intune) {
      // A token Apple refuses says so, whatever is left on its date.
      const term = (x) => (x.days === null ? badge('Sem data') : badge(raw(x.days < 0 ? t('Vencido há {n} dia(s)', { n: num(-x.days) }) : t('Vence em {n} dia(s)', { n: num(x.days) })), x.days < 7 ? 'danger' : x.days < 30 ? 'warn' : 'ok'));
      const list = tokens.length ? asSheet(h('ul', { class: 'tokens' }, ...tokens.map((x) => h('li', null,
        h('div', null, h('b', null, raw(word('token', x.kind))), x.name ? h('span', null, raw(x.name)) : null),
        x.refused ? badge(raw(word('vpp', x.state)), 'danger') : term(x),
        h('small', null, raw(fmtDate(x.expires)))))), 'conectores-apple', 'Serviços · Apple', tokens, [
        { key: 'kind', label: 'Conector', export: (r) => word('token', r.kind) }, { key: 'name', label: 'Nome' }, { key: 'expires', label: 'Vence em' }, { key: 'days', label: 'Dias' }, { key: 'state', label: 'Estado', export: (r) => (r.state ? word('vpp', r.state) : '') },
      ]) : null;
      cards.push(vizCard('Conectores da Apple no Intune', h('div', null, list,
        p.intune.tokensUnread ? h('p', { class: 'muted small' }, 'Uma das listas de tokens da Apple não pôde ser lida: pode haver tokens que não aparecem aqui.')
          : list ? null : h('p', { class: 'muted small' }, 'Nenhum certificado ou token da Apple configurado: este tenant não gerencia dispositivos Apple pelo Intune.')),
      'Quando o certificado APNs vence, todo iPhone, iPad e Mac deixa de receber políticas e precisa ser registrado de novo.'));
    }
    if (p.laps || p.intune) {
      const share = p.laps ? pctOf(p.laps.devices, p.laps.windows) : null;
      cards.push(vizCard('Computadores Windows', facts({ name: 'computadores-windows', sheet: 'Serviços · Windows' },
        !p.laps ? null : p.laps.capped || share === null ? ['Computadores com senha no Windows LAPS', raw(num(p.laps.devices) + (p.laps.capped ? '+' : ''))]
          : ['Cobertura do Windows LAPS', meter(Math.round(Math.min(100, share)), share >= 80 ? '' : share >= 50 ? 'warn' : 'danger'), t('{a} de {b} computadores Windows habilitados, ingressados no Microsoft Entra ou no domínio', { a: num(p.laps.devices), b: num(p.laps.windows) })],
        p.intune ? ['Windows pessoal pode se registrar no Intune', flag(p.intune.personalWindowsBlocked === null ? null : !p.intune.personalWindowsBlocked, false), 'Restrição padrão de plataforma do Intune.'] : null),
      p.laps ? 'Sem o LAPS, a mesma senha de administrador local costuma valer em todos os computadores: um comprometido abre os outros.' : ''));
    }
    if (p.sync) {
      const y = p.sync;
      // Not read is not "does not synchronize".
      cards.push(vizCard('Sincronização com o Active Directory', y.hybrid ? facts({ name: 'sincronizacao-do-diretorio', sheet: 'Serviços · Sincronização' },
        ['Última sincronização', raw(y.lastSync ? fmtDate(y.lastSync) : '—'), y.lastSyncHours > 3 ? t('Há {n} horas: o normal é a cada 30 minutos.', { n: num(y.lastSyncHours) }) : ''],
        'passwordHashSync' in y ? ['Sincronização de hash de senha', flag(y.passwordHashSync, true), 'Permite detectar credenciais vazadas e entrar se o AD local parar.'] : null,
        'blockHardMatch' in y ? ['Bloqueio de tomada de conta por hard match', flag(y.blockHardMatch, true), 'Impede que uma conta do AD local assuma uma conta da nuvem.'] : null,
        'blockSoftMatch' in y ? ['Bloqueio de soft match', flag(y.blockSoftMatch, true)] : null,
      ) : h('p', { class: 'muted small' }, y.hybrid === false ? 'Este tenant não sincroniza com um Active Directory local.' : 'Não foi possível saber se este tenant sincroniza com um Active Directory local.'),
      y.hybrid ? 'Quando a sincronização para, quem é desativado no AD local continua com acesso na nuvem.' : ''));
    }
    if (p.sharepoint) {
      const sp = p.sharepoint;
      cards.push(vizCard('Compartilhamento no SharePoint e OneDrive', facts({ name: 'compartilhamento-externo', sheet: 'Serviços · SharePoint' },
        ['Quem pode receber um link', badge(raw(word('sharing', sp.sharing)), sp.sharing === 'externalUserAndGuestSharing' ? 'danger' : sp.sharing === 'disabled' || sp.sharing === 'existingExternalUserSharingOnly' ? 'ok' : 'warn')],
        ['Convidados podem recompartilhar', flag(sp.reshare, false)], ['Autenticação legada', flag(sp.legacyAuth, false, 'Permitida', 'Bloqueada')],
        ['Sincronização só em computadores gerenciados', flag(sp.unmanagedSyncRestricted, true)], ['Sessão ociosa encerrada', flag(sp.idleSignOut, true)]),
      'O limite da organização inteira: um site pode ser mais restrito do que ele, nunca mais aberto.'));
    }
    if (cards.length) box.append(section('O que para de funcionar sem aviso', 'Conectores, certificados e configurações que ninguém olha até o dia em que falham.', vizRow(...cards)));
    return box;
  }, {
    subtitle: 'O estado dos serviços do Microsoft 365 e das peças do tenant que falham em silêncio: certificados da Apple no Intune, sincronização do diretório, compartilhamento externo e Windows LAPS.',
    graphSource: '/admin/serviceAnnouncement/healthOverviews /admin/serviceAnnouncement/issues /deviceManagement/applePushNotificationCertificate /admin/sharepoint/settings', icon: 'heart',
    ring: (p) => { const s = p.summary || {}; return read(p.sources, 'health') && s.services ? { pct: 100 * (s.services - s.degraded) / s.services, label: 'Serviços operacionais', caption: t('{a} de {b} serviços', { a: num(s.services - s.degraded), b: num(s.services) }), tone: toneFor(100 * (s.services - s.degraded) / s.services, 100, 75) } : null; },
  });

});
