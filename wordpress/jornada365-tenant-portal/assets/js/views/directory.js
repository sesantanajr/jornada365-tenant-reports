/* Tenant Jornada365 — Conditional Access, groups, guests, domains, authentication policies, privileged access, identity risk and app consents.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const {
    App, badge, barList, bool, countBy, DataTable, daysWithout, donut, fmtDate, fmtDay, h, kpiGroups, kpis, kv, labelled, list, methodName, modal, num, own, pctOf,
    raw, reportPanel, t, toneFor, views, vizCard, vizRow, word, wordColumn, yesNo,
  } = P;

  /* How far legacy authentication is blocked (Conditional_Access::legacy_block). */
  const LEGACY = { yes: ['Sim', 'ok'], exceptions: ['Sim, com exceções', 'ok'], partial: ['Parcial', 'warn'], no: ['Não', 'danger'] };
  const legacyKpi = (level) => ({ label: 'Legacy auth bloqueada', value: LEGACY[level]?.[0] ?? null, cls: LEGACY[level]?.[1] || '' });
  // Fixed labels of the server share these lists with names of the tenant.
  const CA_FIXED = new Set(['Todos os usuários', 'Nenhum', 'Convidados ou usuários externos', 'Todos os locais', 'Todos os locais confiáveis', 'Rede compatível (Global Secure Access)', 'Todos os aplicativos na nuvem', 'Todas as entidades de serviço do tenant']);
  const caName = (x) => (CA_FIXED.has(x) ? t(x) : String(x));
  const caNames = (arr) => (arr || []).map(caName);
  /* Codes of the Conditional Access conditions, in words. A code the portal does not know is shown as it comes. */
  const CA_CODES = {
    client: { all: 'Todos', browser: 'Navegador', mobileAppsAndDesktopClients: 'Aplicativos móveis e clientes de desktop', exchangeActiveSync: 'Exchange ActiveSync', easSupported: 'Exchange ActiveSync (clientes compatíveis)', other: 'Outros clientes' },
    platform: { all: 'Todas', android: 'Android', iOS: 'iOS', windows: 'Windows', windowsPhone: 'Windows Phone', macOS: 'macOS', linux: 'Linux' },
    flow: { deviceCodeFlow: 'Fluxo de código do dispositivo', authenticationTransfer: 'Transferência de autenticação' },
    insider: { minor: 'Menor', moderate: 'Moderado', elevated: 'Elevado' },
    guest: { internalGuest: 'Convidados locais', b2bCollaborationGuest: 'Convidados de colaboração B2B', b2bCollaborationMember: 'Membros de colaboração B2B', b2bDirectConnectUser: 'Usuários de conexão direta B2B', otherExternalUser: 'Outros usuários externos', serviceProvider: 'Usuários de provedores de serviços' },
    reach: { all: 'todas as organizações', enumerated: 'organizações selecionadas' },
    session: { everyTime: 'todas as vezes', always: 'sempre', never: 'nunca', hours: 'horas', days: 'dias', monitorOnly: 'somente monitorar', blockDownloads: 'bloquear downloads', mcasConfigured: 'política personalizada' },
    operator: { AND: 'Exigir todos os controles selecionados', OR: 'Exigir um dos controles selecionados' },
    action: { 'urn:user:registersecurityinfo': 'Registrar informações de segurança', 'urn:user:registerdevice': 'Registrar ou ingressar dispositivos' },
  };
  const caCode = (kind, x) => t(Object.prototype.hasOwnProperty.call(CA_CODES[kind], x) ? CA_CODES[kind][x] : String(x));
  const caCodes = (kind, arr) => (Array.isArray(arr) ? arr : String(arr || '').split(',')).map((x) => String(x).trim()).filter(Boolean).map((x) => caCode(kind, x));
  const caLevels = (arr) => (arr || []).map((x) => word('level', x));
  // "b2bCollaborationGuest,b2bCollaborationMember (all)": the kinds of guest, then the organizations they come from.
  const caGuests = (s) => { const m = /^([^()]*?)(?: \((\w+)\))?$/.exec(s || ''); return !m || !m[1] ? '' : caCodes('guest', m[1]).join(', ') + (m[2] ? ' (' + caCode('reach', m[2]) + ')' : ''); };
  // "Sign-in frequency: 8 hours": the name of the control is Microsoft's, its value is said in the reader's language.
  const caSession = (x) => { const at = x.indexOf(': '); return at < 0 ? t(x) : x.slice(0, at + 2) + x.slice(at + 2).split(' ').map((w) => caCode('session', w)).join(' '); };
  // The name of an authentication strength is Microsoft's or the tenant's: only the other controls are translated.
  const caControl = (x) => (x.startsWith('Authentication Strength: ') ? x : t(x));

  /* Conditional Access */
  views.ca = () => reportPanel('ca', {}, 'Políticas de Acesso Condicional', (p) => {
    const s = p.summary, box = h('div');
    // A policy for workload identities names applications where the others name people: its "no user" is not a target.
    const people = (r, side) => {
      const apps = r[side + 'Workloads'] || [];
      return [...caNames(r[side + 'Users'].filter((u) => !(apps.length && u === 'Nenhum'))), ...r[side + 'Groups'].map((g) => t('Grupo:') + ' ' + g), ...r[side + 'Roles'].map((x) => t('Função:') + ' ' + x),
        ...(r[side + 'Guests'] ? [t('Convidados') + ': ' + caGuests(r[side + 'Guests'])] : []), ...apps.map((a) => (CA_FIXED.has(a) ? t(a) : t('Entidade de serviço:') + ' ' + a))];
    };
    const targets = (r) => [...caNames(r.includeApps), ...caCodes('action', r.userActions), ...r.authContexts];
    const some = (key) => p.rows.some((r) => (r[key] || []).length);
    const requiresMfa = (r) => r.requiresMfa ?? r.grantControls.some((c) => /MFA|Strength/.test(c));
    const cols = [
      { key: 'name', label: 'Política', wrap: true }, { key: 'stateLabel', label: 'Estado', render: (r) => badge(r.stateLabel, { enabled: 'ok', disabled: 'muted', enabledForReportingButNotEnforced: 'warn' }[r.state]) },
      { key: 'includeUsers', label: 'Usuários incl.', render: (r) => raw(list(people(r, 'include'), 3, String)), export: (r) => people(r, 'include'), wrap: true },
      { key: 'excludeUsers', label: 'Exclusões', render: (r) => raw(list(people(r, 'exclude'), 3, String)), export: (r) => people(r, 'exclude'), wrap: true },
      { key: 'includeApps', label: 'Aplicativos', render: (r) => raw(list(targets(r), 3, String)), export: targets, wrap: true },
      { key: 'grantControls', label: 'Controles (grant)', render: (r) => raw(list(r.grantControls, 3, caControl) + (r.grantControls.length > 1 ? ` [${r.grantOperator}]` : '')), export: (r) => raw(r.grantControls.map(caControl).join('; ')), xlGroup: false, wrap: true },
      { key: 'sessionControls', label: 'Sessão', render: (r) => raw(list(r.sessionControls, 2, caSession)), export: (r) => r.sessionControls.map(caSession), wrap: true },
      { key: 'clientAppTypes', label: 'Client apps', render: (r) => raw(list(caCodes('client', r.clientAppTypes), 2, String)), export: (r) => caCodes('client', r.clientAppTypes) },
      // Shown when a policy uses it: without this column "block the device code flow" reads as "block everything".
      { key: 'authFlows', label: 'Fluxos de autenticação', exportOnly: !some('authFlows'), render: (r) => raw(list(caCodes('flow', r.authFlows), 2, String)), export: (r) => caCodes('flow', r.authFlows) },
      { key: 'platformsInc', label: 'Plataformas', render: (r) => raw(list(caCodes('platform', r.platformsInc), 3, String)), export: (r) => caCodes('platform', r.platformsInc) }, { key: 'locationsInc', label: 'Locais', render: (r) => raw(list(r.locationsInc, 2, caName) + (r.locationsExc.length ? ` (excl: ${list(r.locationsExc, 2, caName)})` : '')), export: (r) => caNames(r.locationsInc) },
      { key: 'signInRisk', label: 'Risco login', render: (r) => raw(list(caLevels(r.signInRisk), 3, String)), export: (r) => caLevels(r.signInRisk) }, { key: 'userRisk', label: 'Risco usuário', render: (r) => raw(list(caLevels(r.userRisk), 3, String)), export: (r) => caLevels(r.userRisk) },
      { key: 'servicePrincipalRisk', label: 'Risco da entidade de serviço', exportOnly: !some('servicePrincipalRisk'), render: (r) => raw(list(caLevels(r.servicePrincipalRisk), 3, String)), export: (r) => caLevels(r.servicePrincipalRisk) },
      { key: 'modified', label: 'Modificada', render: (r) => fmtDate(r.modified || r.created), export: (r) => r.modified || r.created, sortValue: (r) => r.modified || r.created },
      { key: 'includeGroups', label: 'Grupos incluídos', exportOnly: true }, { key: 'includeRoles', label: 'Funções incluídas', exportOnly: true }, { key: 'includeGuests', label: 'Convidados incluídos', exportOnly: true, export: (r) => caGuests(r.includeGuests) },
      { key: 'excludeGroups', label: 'Grupos excluídos', exportOnly: true }, { key: 'excludeRoles', label: 'Funções excluídas', exportOnly: true }, { key: 'excludeGuests', label: 'Convidados excluídos', exportOnly: true, export: (r) => caGuests(r.excludeGuests) },
      { key: 'excludeApps', label: 'Aplicativos excluídos', exportOnly: true, export: (r) => caNames(r.excludeApps) }, { key: 'userActions', label: 'Ações de usuário', exportOnly: true, export: (r) => caCodes('action', r.userActions) }, { key: 'authContexts', label: 'Authentication context', exportOnly: true },
      { key: 'grantOperator', label: 'Operador (grant)', exportOnly: true }, { key: 'platformsExc', label: 'Plataformas excluídas', exportOnly: true, export: (r) => caCodes('platform', r.platformsExc) }, { key: 'locationsExc', label: 'Locais excluídos', exportOnly: true, export: (r) => caNames(r.locationsExc) },
      { key: 'deviceFilter', label: 'Filtro de dispositivos', exportOnly: true }, { key: 'workloadFilter', label: 'Filtro de entidades de serviço', exportOnly: true, export: (r) => raw(r.workloadFilter) }, { key: 'insiderRisk', label: 'Risco interno', exportOnly: true, export: (r) => caCodes('insider', r.insiderRisk) },
      { key: 'created', label: 'Criada', exportOnly: true, export: (r) => r.created }, { key: 'id', label: 'ID da política', exportOnly: true },
    ];
    const table = DataTable({ rows: p.rows, columns: cols, name: 'acesso-condicional', onRowClick: (r) => modal(r.name, h('div', null, kv([['Estado', r.stateLabel], ['Criada', fmtDate(r.created)], ['Modificada', fmtDate(r.modified)], ['ID', r.id]]), h('div', { class: 'grid2', style: 'margin-top:12px' },
      h('div', null, h('h3', null, 'Atribuições'), kv([['Usuários incluídos', own(caNames(r.includeUsers))], ['Grupos incluídos', own(r.includeGroups)], ['Funções incluídas', own(r.includeRoles)], ['Convidados incluídos', own(caGuests(r.includeGuests))], ['Entidades de serviço incluídas', own(caNames(r.includeWorkloads))], ['Usuários excluídos', own(caNames(r.excludeUsers))], ['Grupos excluídos', own(r.excludeGroups)], ['Funções excluídas', own(r.excludeRoles)], ['Convidados excluídos', own(caGuests(r.excludeGuests))], ['Entidades de serviço excluídas', own(caNames(r.excludeWorkloads))], ['Filtro de entidades de serviço', own(r.workloadFilter)]])),
      h('div', null, h('h3', null, 'Recursos e condições'), kv([['Aplicativos incluídos', own(caNames(r.includeApps))], ['Aplicativos excluídos', own(caNames(r.excludeApps))], ['Ações de usuário', own(caCodes('action', r.userActions))], ['Authentication context', own(r.authContexts)], ['Client app types', own(caCodes('client', r.clientAppTypes))], ['Fluxos de autenticação', own(caCodes('flow', r.authFlows))], ['Plataformas', own(r.platformsInc.length ? caCodes('platform', r.platformsInc).join(', ') + (r.platformsExc.length ? ` (excl: ${caCodes('platform', r.platformsExc).join(', ')})` : '') : '')], ['Locais incluídos', own(caNames(r.locationsInc))], ['Locais excluídos', own(caNames(r.locationsExc))], ['Risco de login', own(caLevels(r.signInRisk))], ['Risco de usuário', own(caLevels(r.userRisk))], ['Risco da entidade de serviço', own(caLevels(r.servicePrincipalRisk))], ['Risco interno', own(caCodes('insider', r.insiderRisk))], ['Filtro de dispositivos', own(r.deviceFilter)]])),
      h('div', null, h('h3', null, 'Controles'), kv([['Operador', r.grantOperator ? raw(caCode('operator', r.grantOperator) + ' (' + r.grantOperator + ')') : ''], ['Grant', own(r.grantControls.map(caControl))], ['Sessão', own(r.sessionControls.map(caSession))]]))
    ))), filters: [
      { id: 'enabled', label: 'Ativadas', fn: (r) => r.state === 'enabled' }, { id: 'report', label: 'Somente relatório', fn: (r) => r.state === 'enabledForReportingButNotEnforced' }, { id: 'disabled', label: 'Desativadas', fn: (r) => r.state === 'disabled' },
      { id: 'mfa', label: 'Exigem MFA', fn: requiresMfa }, { id: 'block', label: 'Bloqueio', fn: (r) => r.grantControls.includes('Bloquear') }, { id: 'excl', label: 'Com exclusões', fn: (r) => people(r, 'exclude').length },
      { id: 'risk', label: 'Baseadas em risco', fn: (r) => r.signInRisk.length || r.userRisk.length || (r.servicePrincipalRisk || []).length }, { id: 'legacy', label: 'Legacy auth', fn: (r) => r.clientAppTypes.some((c) => /exchangeActiveSync|other/.test(c)) },
      some('authFlows') ? { id: 'flows', label: 'Fluxos de autenticação', fn: (r) => (r.authFlows || []).length } : null,
    ] });
    // Counted among the policies in force only (Conditional_Access::finalize): the list a number opens follows the same rule.
    const inForce = (label, value, fn) => ({ label, value, onclick: () => table.setRows(label, (r) => r.state === 'enabled' && fn(r)) });
    box.append(kpiGroups(
      ['Políticas', 'shield', [
        { label: 'Políticas', value: s.total }, { label: 'Ativadas', value: s.enabled, cls: s.enabled ? 'ok' : s.total ? 'danger' : '', onclick: () => table.setFilter('enabled') },
        { label: 'Somente relatório', value: s.reportOnly, some: 'warn', onclick: () => table.setFilter('report') }, { label: 'Desativadas', value: s.disabled, onclick: () => table.setFilter('disabled') },
      ]],
      ['O que as políticas em vigor exigem', 'lock2', [
        inForce('Exigem MFA (ativas)', s.requireMfa, requiresMfa), inForce('Authentication Strength', s.authStrength, (r) => r.grantControls.some((c) => c.startsWith('Authentication Strength: '))),
        inForce('Dispositivo conforme', s.requireCompliant, (r) => r.grantControls.includes('Dispositivo em conformidade')), legacyKpi(s.legacy),
        inForce('Sem exclusões (ativas)', s.noExclusions, (r) => !(r.excludeUsers.length || r.excludeGroups.length || r.excludeRoles.length || r.excludeGuests || (r.excludeWorkloads || []).length)),
      ]]));
    if (s.total && !s.enabled) box.append(h('div', { class: 'alert danger' }, 'Nenhuma política está em vigor. As que estão em modo somente relatório registram o resultado, mas não exigem MFA nem bloqueiam acessos.'));
    if (s.legacy === 'no') box.append(h('div', { class: 'alert warn' }, 'Nenhuma política ativa bloqueando autenticação legada (Exchange ActiveSync / Other clients). Recomendação Zero Trust: criar política de bloqueio.', ' ', 'Os padrões de segurança (Security Defaults), quando ativados, já fazem esse bloqueio.'));
    if (s.legacy === 'partial') box.append(h('div', { class: 'alert warn' }, 'As políticas ativas bloqueiam só parte da autenticação legada. A Microsoft recomenda uma política para todos os usuários e todos os recursos, com os clientes Exchange ActiveSync e Outros clientes.'));
    if (!s.authStrength) box.append(h('div', { class: 'alert warn' }, 'Nenhuma política ativa usa Authentication Strength. Considere exigir MFA resistente a phishing para administradores.'));
    if (p.rows.length) {
      const on = p.rows.filter((r) => r.state === 'enabled');
      box.append(vizRow(
        vizCard('Estado das políticas', donut([['Ativadas', s.enabled, () => table.setFilter('enabled'), 'ok'], ['Somente relatório', s.reportOnly, () => table.setFilter('report'), 'warn'], ['Desativadas', s.disabled, () => table.setFilter('disabled'), 'muted']], { centerLabel: t('políticas'), key: 'stateLabel' })),
        vizCard('Controles exigidos (políticas ativas)', barList(countBy(on, (r) => r.grantControls, { empty: 'Sem controle de concessão', label: (k) => raw(caControl(k)) }).map(([l, v]) => [l, v]), on.length))));
    }
    box.append(table);
    return box;
  }, { subtitle: 'Veja a quem cada política se aplica, quais aplicativos ela protege, quem está excluído e quais condições de acesso ela exige.', graphSource: '/identity/conditionalAccess/policies /identity/conditionalAccess/namedLocations /policies/authenticationStrengthPolicies', ring: (p) => {
    const s = p.summary, pc = pctOf(s.enabled, s.total);
    return s.total ? { pct: pc, label: 'das políticas ativadas', caption: t('Exigem MFA: {n}', { n: num(s.requireMfa) }), tone: !s.enabled ? 'danger' : ['yes', 'exceptions'].includes(s.legacy) && s.requireMfa ? toneFor(pc, 70, 40) : 'warn' } : { pct: 0, label: 'das políticas ativadas', caption: t('Nenhuma política de Acesso Condicional'), tone: 'danger' };
  } });

  /* Groups */
  const groupCountFields = { members: 'Membros', users: 'Usuários', nestedGroups: 'Grupos aninhados', devices: 'Dispositivos', others: 'Outros (SP/contatos)', owners: 'Proprietários', composition: 'Composição' };
  const groupCountFilters = new Set(['nested', 'empty', 'users', 'devices', 'mixed', 'withobj', 'noowner']);
  const groupCountText = (r, key) => {
    if (key === 'owners' && r.ownersApplicable === false) return t('Não se aplica');
    return key === 'composition' ? t(r[key]) : num(r[key]);
  };
  function groupCountPanel(groupId) {
    return reportPanel('groups', { groupId }, 'Membros e proprietários', (p) => DataTable({
      rows: p.rows, name: 'grupo-contagens', sheet: 'Membros e proprietários', compact: true,
      columns: [{ key: 'name', label: 'Grupo' }, ...Object.entries(groupCountFields).map(([key, label]) => ({ key, label, render: r => groupCountText(r, key) })), { key: 'id', label: 'Object ID', exportOnly: true }],
    }));
  }
  /* Codes of the groups, in words. */
  const GROUP_WORDS = { Public: 'Público', Private: 'Privado', HiddenMembership: 'Associação oculta', On: 'Ativa', Paused: 'Pausada' };
  const groupWord = (code) => GROUP_WORDS[code] || code;
  // Only mutually exclusive categories belong in a strip. Its interactive legend doubles as
  // the KPI list, so the workbook keeps both the individual figures and their distribution.
  function groupDistribution(title, key, entries, total) {
    const items = entries.filter(Boolean);
    const strip = h('ul', { class: 'bars group-strip', 'aria-hidden': 'true' });
    const legend = kpis(items.map((item) => ({ ...item, note: P.fmtPct(pctOf(item.value, total)) })));
    const links = legend.querySelectorAll('.kpi');
    const points = [];
    items.forEach(({ label, value, onclick, tone }, index) => {
      const shade = tone || String(index + 1);
      const color = 'var(--viz-' + shade + ')';
      links[index].style.setProperty('--group-color', color);
      if (!(value > 0)) return;
      const segment = h('li');
      segment.style.setProperty('flex-grow', String(value));
      segment.style.setProperty('background-color', color);
      strip.append(segment);
      points.push([label, value, onclick, shade]);
    });
    P.BAR_DATA.set(strip, { items: points, total, opts: { key } });
    return vizCard(title, h('div', { class: 'group-distribution' }, strip, legend));
  }
  function groupDetail(r, countsRequested) {
    const fields = [['Object ID', own(r.id)], ['Descrição', own(r.description)], ['Tipo', r.type], ['Origem', raw(t(r.source) + (r.onPremDomain ? ` (${r.onPremDomain})` : ''))], ['Associação', r.membership], ['Regra', own(r.rule)], ['Estado da regra', groupWord(r.ruleState)],
      ['Atribuível a função', yesNo(r.roleAssignable)], ['Team', yesNo(r.isTeam)], ['Visibilidade', groupWord(r.visibility)], ['E-mail', own(r.mail)], ['Criado', fmtDate(r.created)], ['Último sync AD', fmtDate(r.lastSync)], ['Expiração', fmtDate(r.expiration)]];
    const body = h('div');
    if (countsRequested) fields.push(...Object.entries(groupCountFields).map(([key, label]) => [label, groupCountText(r, key)]));
    body.append(kv(fields));
    if (!countsRequested) {
      const details = h('div');
      const load = h('button', { class: 'btn', type: 'button', onclick: () => details.replaceChildren(groupCountPanel(r.id)) }, 'Consultar contagens deste grupo');
      details.append(load);
      body.append(details);
    }
    return modal(r.name, body);
  }
  views.groups = () => {
    const full = App.params.groupCounts === true;
    const switchMode = h('button', { class: 'btn sm glass', type: 'button', onclick: () => { App.params.groupCounts = !full; App.go('groups'); } }, full ? 'Voltar ao inventário' : 'Contar membros e proprietários de todos os grupos');
    return reportPanel('groups', full ? { counts: 'all' } : {}, 'Grupos', (p) => {
    const s = p.summary, box = h('div', { class: 'group-inventory' });
    const counts = p.countsRequested !== false;
    const cols = [
      { key: 'name', label: 'Grupo', wrap: true }, { key: 'type', label: 'Tipo' }, { key: 'source', label: 'Origem', render: (r) => badge(r.source, r.source === 'Cloud-only' ? '' : 'info') }, { key: 'membership', label: 'Associação' },
      { key: 'members', label: 'Membros', render: (r) => num(r.members) }, { key: 'users', label: 'Usuários', render: (r) => num(r.users) }, { key: 'nestedGroups', label: 'Grupos aninhados', render: (r) => r.nestedGroups ? badge(num(r.nestedGroups), 'warn') : num(r.nestedGroups) }, { key: 'devices', label: 'Dispositivos', render: (r) => num(r.devices) }, { key: 'others', label: 'Outros (SP/contatos)', render: (r) => num(r.others) },
      { key: 'composition', label: 'Composição', render: (r) => badge(r.composition, { 'Vazio': 'danger', 'Misto': 'warn', 'Desconhecido': '' }[r.composition] ?? 'info') }, { key: 'owners', label: 'Proprietários', render: (r) => r.owners === 0 && r.ownersApplicable !== false ? badge('0', 'danger') : groupCountText(r, 'owners') },
      { key: 'mail', label: 'E-mail' }, { key: 'roleAssignable', label: 'Atribuível a função', render: (r) => r.roleAssignable ? badge('Sim', 'info') : yesNo(r.roleAssignable) }, { key: 'isTeam', label: 'Team', render: (r) => r.isTeam ? badge('Sim', 'info') : yesNo(r.isTeam) }, { key: 'visibility', label: 'Visibilidade', value: (r) => groupWord(r.visibility) }, { key: 'created', label: 'Criado', render: (r) => fmtDay(r.created), export: (r) => r.created }, { key: 'rule', label: 'Regra dinâmica', wrap: true },
      { key: 'description', label: 'Descrição', exportOnly: true }, { key: 'ruleState', label: 'Estado da regra', exportOnly: true, export: (r) => groupWord(r.ruleState) },
      { key: 'onPremDomain', label: 'Domínio do AD', exportOnly: true }, { key: 'lastSync', label: 'Último sync do AD', exportOnly: true, export: (r) => r.lastSync },
      { key: 'expiration', label: 'Expiração', exportOnly: true, export: (r) => r.expiration }, { key: 'id', label: 'Object ID', exportOnly: true },
    ];
    const table = DataTable({ rows: p.rows, columns: cols.filter(col => counts || !(col.key in groupCountFields)), name: 'grupos', onRowClick: (r) => groupDetail(r, counts), filters: [
      { id: 'synced', label: 'AD sincronizados', fn: (r) => r.source === 'AD sincronizado' }, { id: 'cloud', label: 'Cloud-only', fn: (r) => r.source === 'Cloud-only' }, { id: 'nested', label: 'Com grupos aninhados', fn: (r) => r.isNested }, { id: 'empty', label: 'Vazios', fn: (r) => r.isEmpty },
      { id: 'users', label: 'Somente usuários', fn: (r) => r.composition === 'Somente usuários' }, { id: 'devices', label: 'Somente dispositivos', fn: (r) => r.composition === 'Somente dispositivos' }, { id: 'mixed', label: 'Mistos', fn: (r) => r.composition === 'Misto' }, { id: 'withobj', label: 'Com objetos', fn: (r) => r.members > 0 },
      { id: 'dynamic', label: 'Dinâmicos', fn: (r) => r.membership === 'Dinâmico' }, { id: 'assigned', label: 'Atribuídos', fn: (r) => r.membership === 'Atribuído' }, { id: 'm365', label: 'Microsoft 365', fn: (r) => r.type === 'Microsoft 365' }, { id: 'sec', label: 'Segurança', fn: (r) => r.type.startsWith('Segurança') }, { id: 'dist', label: 'Distribuição', fn: (r) => r.type === 'Distribuição' }, { id: 'noowner', label: 'Sem proprietário', fn: (r) => r.owners === 0 && r.ownersApplicable !== false }, { id: 'role', label: 'Atribuíveis a função', fn: (r) => r.roleAssignable }, { id: 'teams', label: 'Teams', fn: (r) => r.isTeam },
    ].filter(filter => counts || !groupCountFilters.has(filter.id)) });
    if (counts && p.coverage && (p.coverage.composition < p.rows.length || p.coverage.nestedGroups < p.rows.length || p.coverage.owners < p.coverage.eligibleOwners)) {
      box.append(h('p', { class: 'alert warn' }, t('Composição conhecida em {a} de {b} grupos. Proprietários consultados em {c} de {d} grupos elegíveis. Totais incompletos aparecem como travessão.', {
        a: num(p.coverage.composition), b: num(p.rows.length), c: num(p.coverage.owners), d: num(p.coverage.eligibleOwners),
      })));
    }
    const brief = ['synced', 'm365', 'sec', 'dist', 'teams', 'dynamic', 'role'];
    const count = (label, value, id, some) => ({ label, value, some, brief: brief.includes(id), onclick: () => table.setFilter(id) });
    const total = { label: 'Grupos', value: s.total, brief: true };
    if (!p.rows.length) { box.append(kpis([total]), table); return box; }
    const security = count('Segurança', s.security + s.mailSecurity, 'sec');
    const ownerless = p.coverage?.eligibleOwners === 0
      ? { label: 'Sem proprietário', value: 'Não se aplica' }
      : count('Sem proprietário', s.noOwner, 'noowner', 'warn');
    // Teams and role assignment overlap the group types. Keep the combined security filter
    // when there are two different types and let each type open its own exact selection.
    box.append(kpis([
      total, s.mailSecurity ? security : null, count('Teams', s.teams, 'teams'), count('Atribuíveis a função', s.roleAssignable, 'role'),
      counts && count('Com aninhamento', s.nested, 'nested', 'warn'),
      counts && count('Vazios', s.empty, 'empty', 'danger'),
      counts && ownerless,
    ]));
    const exact = (label, value, key, code) => ({ label, value, onclick: () => table.setMatch(key, code, () => t(label)) });
    const composition = counts && countBy(p.rows, (r) => r.composition, { limit: 6, label: (k) => k }).map(([label, value, code]) => ({
      ...exact(label, value, 'composition', code),
      tone: { Vazio: 'danger', Misto: 'warn', Desconhecido: 'muted' }[code],
    }));
    box.append(vizRow(
      groupDistribution('Por tipo', 'type', [
        count('Microsoft 365', s.m365, 'm365'),
        s.mailSecurity ? exact('Segurança sem e-mail', s.security, 'type', 'Segurança') : security,
        count('Distribuição', s.distribution, 'dist'),
        s.mailSecurity && exact('Segurança habilitado para email', s.mailSecurity, 'type', 'Segurança habilitado para email'),
        s.other && exact('Outros tipos', s.other, 'type', 'Outro'),
      ], s.total),
      groupDistribution('Origem', 'source', [count('AD sincronizados', s.synced, 'synced'), count('Cloud-only', s.cloudOnly, 'cloud')], s.total),
      groupDistribution('Associação', 'membership', [count('Dinâmicos', s.dynamic, 'dynamic'), count('Atribuídos', s.assigned, 'assigned')], s.total),
      counts && groupDistribution('Composição', 'composition', composition, s.total)));
    box.append(table);
    return box;
  }, { controls: switchMode, subtitle: full ? 'Compare o número de membros por grupo e encontre grupos vazios ou sem proprietário.' : 'Consulte tipo, origem e associação. Abra um grupo para contar seus membros e proprietários.', ring: (p) => {
    const app = p.rows.filter((r) => r.ownersApplicable !== false);
    if (p.countsRequested === false || !app.length || app.some(r => r.owners == null)) return null;
    const owned = app.filter((r) => r.owners > 0).length, pc = pctOf(owned, app.length);
    return { pct: pc, label: 'dos grupos elegíveis com proprietário', caption: t('{a} de {b}', { a: num(owned), b: num(app.length) }), tone: toneFor(pc, 90, 75) };
  } });
  };

  /* Guests */
  // Why the last sign-in was left out (Guests::finalize): the license, a role of the account, or neither.
  const GUEST_SIGN_IN_UNREAD = {
    license: 'Sem Entra ID P1/P2 a Microsoft não informa o último login dos convidados: "Obsoletos" e "Nunca logaram" não são avaliados.',
    access: 'A Microsoft recusou a leitura do último login dos convidados: "Obsoletos" e "Nunca logaram" não são avaliados. No acesso delegado, a sua conta precisa de uma função que leia os registros de login, como Reports Reader, Security Reader, Security Operator, Security Administrator ou Global Reader.',
    unavailable: 'O Microsoft Graph não entregou o último login dos convidados: "Obsoletos" e "Nunca logaram" não são avaliados.',
  };
  views.guests = () => reportPanel('guests', {}, 'Colaboração externa (convidados)', (p) => {
    const s = p.summary, box = h('div');
    if (!p._meta.premium) for (const r of p.rows) r.siaUnknown = true;
    const staleAfter = p._meta.premium && p._meta.inactive_days ? t('mais de {n} dias sem login', { n: num(p._meta.inactive_days) }) : null;
    const table = DataTable({ rows: p.rows, name: 'convidados', onRowClick: (r) => modal(r.displayName || r.upn, kv([['UPN', own(r.upn)], ['E-mail', own(r.mail)], ['Domínio', own(r.domain)], ['Convite', raw(word('invitation', r.state))], ['Ativo', yesNo(r.enabled)], ['Criado', fmtDate(r.created)], ['Último login', fmtDate(r.lastSignIn)], ['Dias sem login', daysWithout(r)], ['Empresa', own(r.company)]])), columns: [
      { key: 'displayName', label: 'Nome' }, { key: 'upn', label: 'UPN' }, { key: 'domain', label: 'Domínio' }, wordColumn('state', 'Convite', 'invitation', (r) => (r.state === 'Accepted' ? 'ok' : r.pending ? 'warn' : '')), { key: 'enabled', label: 'Ativo', render: (r) => bool(r.enabled) }, { key: 'lastSignIn', label: 'Último login', render: (r) => fmtDate(r.lastSignIn), export: (r) => r.lastSignIn }, { key: 'daysSinceSignIn', label: 'Dias', render: daysWithout }, { key: 'stale', label: 'Obsoleto', render: (r) => r.stale ? badge('Sim', 'danger') : '—' }, { key: 'created', label: 'Criado', render: (r) => fmtDay(r.created), export: (r) => r.created },
      { key: 'mail', label: 'E-mail', exportOnly: true }, { key: 'company', label: 'Empresa', exportOnly: true },
      { key: 'stateChanged', label: 'Convite atualizado em', exportOnly: true, export: (r) => r.stateChanged }, { key: 'id', label: 'Object ID', exportOnly: true },
    ], filters: [{ id: 'pending', label: 'Pendentes', fn: (r) => r.pending }, { id: 'stale', label: 'Obsoletos', fn: (r) => r.stale }, { id: 'disabled', label: 'Desabilitados', fn: (r) => !r.enabled }, { id: 'never', label: 'Nunca logaram', fn: (r) => !!p._meta.premium && r.daysSinceSignIn === null }] });
    const accepted = () => table.setMatch('state', 'Accepted', () => t('Aceitos'));
    const signIn = (label, value, id, more) => ({ label, value: p._meta.premium ? value : null, onclick: () => table.setFilter(id), title: p._meta.premium ? null : 'O último login dos convidados não foi lido.', ...more });
    box.append(kpis([
      { label: 'Convidados', value: s.total }, { label: 'Aceitos', value: s.accepted, of: s.total, onclick: accepted }, { label: 'Pendentes', value: s.pending, some: 'warn', of: s.total, onclick: () => table.setFilter('pending') },
      signIn('Obsoletos', s.stale, 'stale', { some: 'danger', note: staleAfter }), signIn('Nunca logaram', s.neverSignIn, 'never', { some: 'warn', of: s.total }),
      { label: 'Desabilitados', value: s.disabled, of: s.total, onclick: () => table.setFilter('disabled') },
    ]));
    if (!p._meta.premium) box.append(h('div', { class: 'alert warn' }, GUEST_SIGN_IN_UNREAD[p._meta.signInIssue] || GUEST_SIGN_IN_UNREAD.unavailable));
    if (s.total) {
      box.append(vizRow(
        vizCard('Situação do convite', donut([['Aceitos', s.accepted, accepted, 'ok'], ['Pendentes', s.pending, () => table.setFilter('pending'), 'warn']], { total: s.total, centerLabel: t('convidados'), key: 'state' })),
        vizCard('Por domínio de origem', barList(Object.entries(s.byDomain || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => (k === '(desconhecido)' ? ['Não informado', v, () => table.setMatch('domain', '', () => t('Não informado'))] : [raw(k), v, () => table.setMatch('domain', k, k)])), s.total, { limit: 8, key: 'domain' }))));
    }
    box.append(table);
    return box;
  }, { subtitle: 'Verifique quais convidados aceitaram o convite, quais ainda não responderam e quais estão há mais tempo sem acessar o ambiente.', graphSource: '/users', ring: (p) => {
    const s = p.summary, ok = p.rows.filter((r) => r.state === 'Accepted' && !r.stale && r.enabled).length, pc = pctOf(ok, s.total);
    return s.total ? { pct: pc, label: 'dos convidados ativos e com convite aceito', caption: p._meta.premium ? t('Obsoletos: {n}', { n: num(s.stale) }) : '', tone: toneFor(pc, 80, 60) } : null;
  } });

  /* Domains */
  const DOMAIN_AUTH = { Managed: 'Gerenciado', Federated: 'Federado' }; // authenticationType of Microsoft Graph, in words
  views.domains = () => reportPanel('domains', {}, 'Domínios', (p) => {
    const s = p.summary, box = h('div');
    const auth = (r) => DOMAIN_AUTH[r.authType] || r.authType;
    const count = (label, value, key, is, some) => ({ label, value, some, onclick: () => table.setMatch(key, is, () => t(label)) });
    box.append(kpis([
      { label: 'Domínios', value: s.total }, count('Verificados', s.verified, 'isVerified', true), count('Não verificados', s.unverified, 'isVerified', false, 'warn'),
      count('Gerenciados', s.managed, 'authType', 'Managed'), count('Federados', s.federated, 'authType', 'Federated'),
    ]));
    const table = DataTable({ rows: p.rows, name: 'dominios', columns: [
      { key: 'name', label: 'Domínio' }, { key: 'isDefault', label: 'Padrão', render: (r) => r.isDefault ? badge('padrão', 'info') : '—' }, { key: 'isVerified', label: 'Verificado', render: (r) => bool(r.isVerified) }, { key: 'authType', label: 'Autenticação', value: auth, render: (r) => badge(auth(r), r.authType === 'Federated' ? 'warn' : 'ok') }, { key: 'supportedServices', label: 'Serviços', render: (r) => list(r.supportedServices, 4), wrap: true }, { key: 'isInitial', label: 'Inicial (onmicrosoft)', render: (r) => r.isInitial ? 'Sim' : '—' },
      { key: 'isRoot', label: 'Domínio raiz', exportOnly: true, export: (r) => !!r.isRoot }, { key: 'adminManaged', label: 'Gerenciado pelo administrador', exportOnly: true, export: (r) => !!r.adminManaged },
      // The cell mixes numbers and words: the order comes from the days, with Microsoft's default where none is set.
      { key: 'passwordValidity', label: 'Validade da senha (dias)', value: (r) => (r.passwordValidity == null ? 'Não informada (padrão: 90)' : r.passwordValidity >= 2147483647 ? 'Nunca expira' : r.passwordValidity), sortValue: (r) => r.passwordValidity ?? 90 },
    ] });
    box.append(table);
    return box;
  }, { subtitle: 'Identifique o domínio padrão e confira a verificação, o tipo de autenticação e os serviços associados a cada domínio.', graphSource: '/domains', ring: (p) => {
    const s = p.summary, pc = pctOf(s.verified, s.total);
    return s.total ? { pct: pc, label: 'dos domínios verificados', caption: t('Federados: {n}', { n: num(s.federated) }), tone: toneFor(pc, 100, 80) } : null;
  } });

  /* Auth policies posture */
  views.authpolicies = () => reportPanel('authpolicies', {}, 'Postura de autenticação do tenant', (p) => {
    const box = h('div');
    const sd = p.securityDefaults, a = p.authorization || {};
    // A setting Microsoft did not return is unknown, not "off".
    const flag = (value, off, on) => (value == null ? '—' : badge(value ? on : off, value ? 'danger' : 'ok'));
    // Off is a problem when no Conditional Access policy is in force either, and is how a tenant that uses
    // Conditional Access is meant to be. When the policies were not counted, the doubt stays visible.
    const unprotected = !!sd && !sd.enabled && p.caEnabled === 0;
    const sdTone = !sd ? '' : sd.enabled ? 'ok' : unprotected ? 'danger' : p.caEnabled > 0 ? '' : 'warn';
    const sdTitle = !sd || sd.enabled || unprotected ? null : p.caEnabled > 0 ? 'Este tenant usa políticas de Acesso Condicional no lugar dos padrões de segurança.' : 'Não foi possível confirmar se há políticas de Acesso Condicional ativadas no lugar dos padrões de segurança.';
    const methodsIssue = (p._meta?.issues || []).find((i) => i.section === 'Authentication Methods Policy');
    // An external method (EAM) has no fixed name: the organization chose it.
    const methodLabel = (r) => (r.external ? (r.name || r.id) + ' · ' + t('Método externo (EAM)') : t(methodName(r.id)));
    const targetList = (r, key) => (r.state === 'enabled' ? (r[key] || []).map(labelled) : []);
    box.append(kpis([
      { label: 'Security Defaults', value: sd ? (sd.enabled ? 'Ativado' : 'Desativado') : null, cls: sdTone, title: sdTitle },
      legacyKpi(p.legacyAuth),
      { label: 'SSPR para administradores', value: a.allowedToUseSSPR == null ? null : a.allowedToUseSSPR ? 'Sim' : 'Não', title: 'A Microsoft informa aqui só se os administradores podem redefinir a própria senha. Para os usuários, consulte o relatório de MFA.' },
      { label: 'Métodos habilitados', value: p.methods?.length ? p.methods.filter((m) => m.state === 'enabled').length : null, of: (p.methods || []).length, ofText: '{p} dos métodos' },
    ]));
    if (unprotected) box.append(h('div', { class: 'alert danger' }, 'Os padrões de segurança (Security Defaults) estão desativados e nenhuma política de Acesso Condicional está ativada: nenhuma das duas proteções exige MFA neste tenant.'));
    if (p.legacyAuth === 'partial') box.append(h('div', { class: 'alert warn' }, 'As políticas ativas bloqueiam só parte da autenticação legada. A Microsoft recomenda uma política para todos os usuários e todos os recursos, com os clientes Exchange ActiveSync e Outros clientes.'));
    const settings = kv([
      ['Usuários podem consentir apps', flag(a.allowUserConsentForApps, 'Bloqueado', 'Permitido (risco)')],
      ['Políticas de consentimento atribuídas', a.userConsentPolicies ? own(a.userConsentPolicies) : '—'],
      ['Usuários podem criar apps', flag(a.allowedToCreateApps, 'Não', 'Sim (risco)')],
      ['Usuários podem criar grupos de segurança', yesNo(a.allowedToCreateSecurityGroups)],
      ['Usuários leem outros usuários', yesNo(a.allowedToReadOtherUsers)],
      ['Acesso de convidados', a.guestAccessLabel || '—'],
      ['Email verificado pode ingressar', flag(a.allowEmailVerifiedToJoin, 'Não', 'Sim (risco)')],
      ['Usuários podem assinar serviços por e-mail', yesNo(a.allowedToSignUpEmailBasedSubscriptions)],
      ['MSOL PowerShell bloqueado', yesNo(a.blockMsolPowerShell)],
    ]);
    settings.classList.add('pairs');
    box.append(h('div', { class: 'panel' }, h('h3', null, 'Configurações de diretório (authorizationPolicy)'), settings),
      h('h3', null, 'Métodos de autenticação (policy)'), (p.methods || []).length ? DataTable({ rows: p.methods, name: 'metodos-auth', pageSize: 25, columns: [
        { key: 'method', label: 'Método', value: methodLabel, render: (r) => raw(methodLabel(r)), export: (r) => raw(methodLabel(r)) },
        { key: 'state', label: 'Estado', render: (r) => badge(r.state === 'enabled' ? 'Habilitado' : 'Desabilitado', r.state === 'enabled' ? 'ok' : 'muted'), export: (r) => (r.state === 'enabled' ? 'Habilitado' : 'Desabilitado') },
        // Names of groups and users are the tenant's: they go to the file as they are.
        { key: 'targets', label: 'Alvos', render: (r) => raw(list(targetList(r, 'targets'), 2, String)), export: (r) => raw(targetList(r, 'targets').join('; ')), xlGroup: false, wrap: true },
        { key: 'excluded', label: 'Alvos excluídos', render: (r) => raw(list(targetList(r, 'excluded'), 2, String)), export: (r) => raw(targetList(r, 'excluded').join('; ')), xlGroup: false, wrap: true },
        { key: 'id', label: 'ID do método', exportOnly: true },
      ], compact: true, filters: [{ id: 'on', label: 'Habilitados', fn: (r) => r.state === 'enabled' }, { id: 'off', label: 'Desabilitados', fn: (r) => r.state !== 'enabled' }] })
        : h('p', { class: 'muted' }, methodsIssue?.kind === 'access' ? 'A Microsoft recusou a leitura da política de métodos de autenticação. No acesso delegado, a sua conta precisa de uma função que a leia, como Global Reader ou Authentication Policy Administrator.' : 'Indisponível.'));
    if (p.policyVersion) box.append(h('p', { class: 'muted small' }, raw(t('Versão da política de métodos: {v}', { v: p.policyVersion }))));
    if (sd && sd.enabled) box.append(h('div', { class: 'alert info' }, 'Security Defaults ON: ideal para tenants simples, mas impede políticas de Acesso Condicional granulares. Em ambientes enterprise, desative e use CA com Authentication Strength.'));
    return box;
  }, { subtitle: 'Confira os padrões de segurança do diretório, os métodos de autenticação configurados e se os usuários podem consentir com aplicativos ou redefinir a própria senha.', graphSource: '/policies/identitySecurityDefaultsEnforcementPolicy /policies/authenticationMethodsPolicy /policies/authorizationPolicy' });

  /* Privileged access */
  const GLOBAL_ADMIN = '62e90394-69f5-4237-9190-012177145e10'; // role template, the same in every tenant
  const PRINCIPAL = { user: 'Usuário', group: 'Grupo', servicePrincipal: 'Aplicativo', unknown: 'Desconhecido' };
  const MEMBER = { Direct: 'Direta', Inherited: 'Herdada', Group: 'Por grupo' };
  views.privileged = () => reportPanel('privileged', {}, 'Acessos privilegiados (RBAC/PIM)', (p) => {
    const s = p.summary, box = h('div');
    const eligible = (r) => r.kind.startsWith('Elegível');
    // Who already holds Global Administrator is not listed again among those who can activate it.
    const holdsGa = new Set(p.rows.filter((r) => r.roleId === GLOBAL_ADMIN && !eligible(r)).map((r) => r.principalId));
    // One test for each list: a number and the rows it opens are counted the same way.
    const is = {
      standing: (r) => r.kind.startsWith('Permanente'), eligible, activated: (r) => r.kind.startsWith('Ativado'), priv: (r) => r.privileged, privstanding: (r) => r.privileged && r.kind.startsWith('Permanente'),
      ga: (r) => r.roleId === GLOBAL_ADMIN && !eligible(r), gaEligible: (r) => r.roleId === GLOBAL_ADMIN && eligible(r) && !holdsGa.has(r.principalId),
      nomfa: (r) => r.principalType === 'user' && r.mfa === false, mfaUnread: (r) => r.principalType === 'user' && r.mfa == null,
      group: (r) => r.via || r.principalType === 'group', sp: (r) => r.principalType === 'servicePrincipal',
    };
    // What Microsoft did not answer is "not read": never a zero, never a "no".
    const mfaPartial = s.mfaTargets != null && s.mfaChecked < s.mfaTargets;
    const mfaKnown = s.adminsNoMfa != null;
    const eligibleRead = s.eligible != null;
    const durationRead = s.standing != null;
    const kindTone = (r) => (r.kind.startsWith('Permanente') ? 'warn' : r.kind.startsWith('Ativa ') ? '' : 'ok');
    const mfaWord = (r) => (r.principalType !== 'user' ? 'Não se aplica' : r.mfa == null ? 'Não lido' : r.mfa ? 'Sim' : 'Não');
    // memberType of Microsoft Graph, in words. Somebody listed through a group holds the role by the group.
    const memberWord = (r) => (r.via ? 'Por grupo' : MEMBER[r.memberType] || r.memberType);
    const table = DataTable({ rows: p.rows, name: 'acessos-privilegiados', onRowClick: (r) => modal(r.name || r.upn, kv([['Função', own(r.role)], ['Tipo de atribuição', r.kind], ['Privilegiada', yesNo(r.privileged)], ['Principal', own(r.name)], ['Pelo grupo', own(r.via)], ['UPN', own(r.upn)], ['Tipo de principal', PRINCIPAL[r.principalType] || r.principalType], ['Escopo', r.scope === '/' ? 'Diretório inteiro' : own(r.scope)], ['MFA registrado', mfaWord(r)], ['Início', fmtDate(r.start)], ['Fim', fmtDate(r.end)], ['Tipo de associação', memberWord(r)]])), columns: [
      // The name of a role is Microsoft's, or the tenant's for a custom role: never translated.
      { key: 'role', label: 'Função', render: (r) => r.privileged ? badge(raw(r.role), 'danger') : raw(r.role), export: (r) => raw(r.role), wrap: true }, { key: 'name', label: 'Principal' }, { key: 'via', label: 'Pelo grupo', render: (r) => own(r.via) }, { key: 'principalType', label: 'Tipo', value: (r) => PRINCIPAL[r.principalType] || r.principalType, render: (r) => badge(PRINCIPAL[r.principalType] || r.principalType, r.principalType === 'user' ? 'info' : 'warn') }, { key: 'kind', label: 'Atribuição', render: (r) => badge(r.kind, kindTone(r)) }, { key: 'mfa', label: 'MFA', render: (r) => r.principalType !== 'user' ? '—' : bool(r.mfa) }, { key: 'upn', label: 'UPN' }, { key: 'end', label: 'Expira', render: (r) => r.end ? fmtDate(r.end) : '—', export: (r) => r.end },
      { key: 'privileged', label: 'Função privilegiada', exportOnly: true, export: (r) => !!r.privileged }, { key: 'start', label: 'Início', exportOnly: true, export: (r) => r.start },
      { key: 'scope', label: 'Escopo', exportOnly: true, export: (r) => (r.scope === '/' ? t('Diretório inteiro') : r.scope) }, { key: 'memberType', label: 'Tipo de associação', exportOnly: true, export: memberWord },
      { key: 'roleId', label: 'ID da função', exportOnly: true }, { key: 'principalId', label: 'ID do principal', exportOnly: true },
    ], filters: [
      // A list for what was not read would be an empty list, which reads as "none".
      durationRead ? { id: 'standing', label: 'Permanentes', fn: is.standing } : null, eligibleRead ? { id: 'eligible', label: 'Elegíveis (PIM)', fn: is.eligible } : null, durationRead ? { id: 'activated', label: 'Ativados (PIM)', fn: is.activated } : null,
      { id: 'priv', label: 'Funções privilegiadas', fn: is.priv }, durationRead ? { id: 'privstanding', label: 'Permanentes privilegiadas', fn: is.privstanding } : null, { id: 'ga', label: 'Global Administrators', fn: is.ga },
      s.globalAdminsEligible ? { id: 'gaeligible', label: 'Podem ativar Global Administrator', fn: is.gaEligible } : null,
      // Without an answer for everybody, "without MFA" has no list; the people left unread have one.
      mfaKnown ? { id: 'nomfa', label: 'Admins sem MFA', fn: is.nomfa } : null, mfaPartial ? { id: 'mfaunread', label: 'MFA não lido', fn: is.mfaUnread } : null,
      { id: 'group', label: 'Por grupo', fn: is.group }, { id: 'sp', label: 'Aplicativos', fn: is.sp },
    ] });
    // People are counted once; the table has one row per assignment.
    const spread = (people, fn) => { const n = p.rows.filter(fn).length; return people && n > people ? t('em {n} atribuições', { n: num(n) }) : null; };
    // Whoever can activate the role holds it too: both count for Microsoft's "2 to 4". A tenant without the PIM
    // license has nobody eligible; eligibility that was not read for another reason leaves the count open.
    const noPim = s.eligibleIssue === 'license';
    const holders = eligibleRead ? (s.globalAdmins || 0) + (s.globalAdminsEligible || 0) : noPim ? s.globalAdmins || 0 : null;
    const gaTone = (s.globalAdmins || 0) > 4 || holders > 4 ? 'danger' : holders == null ? '' : holders < 2 ? 'warn' : 'ok';
    const unread = 'A duração das atribuições não foi lida: o PIM não respondeu.';
    box.append(kpiGroups(
      ['Atribuições', 'key', [
        { label: 'Atribuições', value: eligibleRead ? s.active + s.eligible : s.active, brief: true, note: eligibleRead || noPim ? null : t('sem as elegíveis, que não foram lidas') },
        { label: 'Permanentes', value: s.standing, some: 'warn', brief: true, onclick: () => table.setFilter('standing'), title: s.standing == null ? unread : null },
        { label: 'Permanentes privilegiadas', value: s.standingPrivileged, some: 'danger', brief: true, onclick: () => table.setFilter('privstanding'), title: s.standingPrivileged == null ? unread : null },
        { label: 'Elegíveis (PIM)', value: s.eligible, some: 'ok', brief: true, onclick: () => table.setFilter('eligible'), title: eligibleRead ? null : noPim ? 'O PIM requer Entra ID P2 ou Entra ID Governance.' : 'As atribuições elegíveis não foram lidas.' },
        s.activated ? { label: 'Ativados (PIM)', value: s.activated, onclick: () => table.setFilter('activated') } : null,
      ]],
      ['Quem tem acesso', 'users', [
        { label: 'Global Administrators', value: s.globalAdmins, cls: gaTone, brief: true, note: spread(s.globalAdmins, is.ga), onclick: () => table.setFilter('ga'), title: 'A Microsoft recomenda de 2 a 4 Global Administrators.' },
        s.globalAdminsEligible ? { label: 'Podem ativar Global Administrator', value: s.globalAdminsEligible, cls: gaTone === 'danger' ? 'danger' : '', brief: true, note: spread(s.globalAdminsEligible, is.gaEligible), onclick: () => table.setFilter('gaeligible'), title: 'Pessoas elegíveis (PIM) que ainda não têm a função ativa.' } : null,
        { label: 'Admins sem MFA', value: s.adminsNoMfa, cls: !mfaKnown ? '' : s.adminsNoMfa ? 'danger' : 'ok', brief: true, note: spread(s.adminsNoMfa, is.nomfa) || (mfaPartial ? t('MFA lido para {a} de {b} pessoas', { a: num(s.mfaChecked), b: num(s.mfaTargets) }) : null), onclick: () => table.setFilter('nomfa'), title: mfaKnown ? null : 'O registro de MFA não foi lido para todos os administradores: o número não é conhecido.' }, { label: 'Principals únicos', value: s.uniquePrincipals, brief: true },
        { label: 'Grupos atribuídos', value: s.groupsAssigned, note: spread(s.groupsAssigned, is.group), onclick: () => table.setFilter('group') }, { label: 'Atribuições a aplicativos', value: s.spAssigned, onclick: () => table.setFilter('sp') },
      ]]));
    // The cause decides the words: only a missing license makes every assignment permanent.
    if (s.pimIssue === 'license') box.append(h('div', { class: 'alert warn' }, 'PIM indisponível neste tenant (requer Entra ID P2 ou Governance) — todas as atribuições são permanentes. Zero Trust recomenda PIM just-in-time para funções privilegiadas.'));
    else if (s.pim !== false && s.eligible === 0) box.append(h('div', { class: 'alert warn' }, 'Nenhuma atribuição elegível (PIM) foi encontrada: nenhuma função é ativada sob demanda. Zero Trust recomenda PIM just-in-time para funções privilegiadas.'));
    if (p.rows.length) {
      const kinds = countBy(p.rows, (r) => r.kind, { limit: 5, label: (k) => t(k) });
      const open = { ...(durationRead ? { 'Permanente': 'standing', 'Ativado (PIM)': 'activated' } : {}), ...(eligibleRead ? { 'Elegível (PIM)': 'eligible' } : {}) };
      // What lasts asks attention, what is asked for each time does not; a duration that was not read is neither.
      const KIND_TONE = { 'Permanente': 'warn', 'Temporário': 'caution', 'Elegível (PIM)': 'ok', 'Ativado (PIM)': 'info' };
      box.append(vizRow(
        vizCard('Tipo de atribuição', donut(kinds.map(([l, v, k]) => [l, v, open[k] ? () => table.setFilter(open[k]) : k && k !== '\u0000' ? () => table.setMatch('kind', k, () => t(k)) : null, KIND_TONE[k] || 'muted']), { centerLabel: t('atribuições'), key: 'kind' })),
        vizCard('Por função', barList(Object.entries(s.byRole || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [raw(k), v, () => table.setMatch('role', k, k)]), p.rows.length, { limit: 8 }))));
    }
    box.append(table);
    box.append(h('p', { class: 'muted small foot-note' }, s.groupsAssigned ? 'Quem recebe a função por um grupo aparece com o nome do grupo ao lado.' : null, s.groupsAssigned ? ' ' : null,
      'A elegibilidade de grupos (PIM para grupos) não está incluída: o relatório não mostra quem é apenas elegível a entrar em um grupo que tem uma função.'));
    return box;
  }, { subtitle: 'Veja quem tem acesso administrativo ativo ou elegível. A Microsoft classifica as funções privilegiadas. A elegibilidade via PIM depende de uma licença compatível.', graphSource: '/roleManagement/directory/roleAssignmentScheduleInstances /roleManagement/directory/roleEligibilityScheduleInstances /roleManagement/directory/roleDefinitions', ring: (p) => {
    // The share that is just-in-time is only known when both the schedules and the eligible assignments were read.
    if (p.summary.pim === false || p.summary.eligibleIssue) return null;
    const priv = p.rows.filter((r) => r.privileged), jit = priv.filter((r) => !r.kind.startsWith('Permanente')).length, pc = pctOf(jit, priv.length);
    return priv.length ? { pct: pc, label: 'dos acessos privilegiados via PIM (just-in-time)', caption: t('Permanentes: {n}', { n: num(priv.length - jit) }), tone: toneFor(pc, 80, 50) } : null;
  } });

  /* Risk (Identity Protection) */
  views.risk = () => reportPanel('risk', {}, 'Risco de identidade (Identity Protection)', (p) => {
    const s = p.summary, box = h('div');
    // Why the list of risky users is missing, in the words of its cause (Graph_Exception::report_issue).
    const usersIssue = (p._meta?.issues || []).find((i) => i.section === 'Usuários em risco');
    const usersUnread = usersIssue?.kind === 'license' ? 'A lista de usuários em risco requer Entra ID P2.'
      : usersIssue?.kind === 'access' ? 'A Microsoft recusou a leitura dos usuários em risco. Além da licença (Entra ID P2), no acesso delegado a sua conta precisa de uma função que os leia, como Global Reader, Security Operator, Security Reader ou Security Administrator.'
        : 'A lista de usuários em risco está indisponível.';
    const users = DataTable({ rows: p.rows, name: 'usuarios-risco', sheet: 'Risco · Usuários', emptyText: s.total === null ? usersUnread : 'Nenhum usuário em risco foi retornado.', columns: [
      { key: 'displayName', label: 'Usuário' }, { key: 'upn', label: 'UPN' }, wordColumn('level', 'Nível', 'level', (r) => ({ high: 'danger', medium: 'warn', low: 'info' }[r.level] || '')), wordColumn('state', 'Estado', 'risk', (r) => (r.state === 'confirmedCompromised' ? 'danger' : 'warn')), wordColumn('detail', 'Detalhe', 'detail'), { key: 'updated', label: 'Atualizado', render: (r) => fmtDate(r.updated), export: (r) => r.updated },
    ], filters: [{ id: 'high', label: 'Alto', fn: (r) => r.level === 'high' }, { id: 'atrisk', label: 'Em risco', fn: (r) => r.state === 'atRisk' }, { id: 'confirmed', label: 'Comprometidos confirmados', fn: (r) => r.state === 'confirmedCompromised' }] });
    const detections = p.detections && p.detections.length ? DataTable({ rows: p.detections, name: 'deteccoes-risco', sheet: 'Risco · Detecções', pageSize: 25, columns: [
      { key: 'detected', label: 'Quando', render: (r) => fmtDate(r.detected), export: (r) => r.detected }, { key: 'upn', label: 'Usuário' }, wordColumn('type', 'Tipo', 'detection'), wordColumn('level', 'Nível', 'level', (r) => ({ high: 'danger', medium: 'warn' }[r.level] || '')), { key: 'ip', label: 'IP' }, { key: 'location', label: 'Local' }, wordColumn('state', 'Estado', 'risk'),
      wordColumn('detectionTiming', 'Momento da detecção', 'timing', null, { exportOnly: true }),
    ] }) : null;
    const level = (id) => (id === 'high' ? () => users.setFilter('high') : () => users.setMatch('level', id, () => word('level', id)));
    box.append(kpis([
      { label: 'Usuários em risco', value: s.total, cls: s.total == null ? '' : s.total ? 'danger' : 'ok' }, { label: 'Alto', value: s.high, some: 'danger', onclick: level('high') }, { label: 'Médio', value: s.medium, some: 'warn', onclick: level('medium') }, { label: 'Baixo', value: s.low, onclick: level('low') },
      { label: 'Em risco', value: s.atRisk, onclick: () => users.setFilter('atrisk') }, { label: 'Comprometidos confirmados', value: s.confirmedCompromised, some: 'danger', onclick: () => users.setFilter('confirmed') }, { label: 'Detecções (30 dias)', value: s.detections },
    ]));
    const types = detections ? Object.entries(s.byType || {}).sort((a, b) => b[1] - a[1]) : [];
    if (s.total || types.length) {
      box.append(vizRow(
        s.total ? vizCard('Nível de risco', donut([['Alto', s.high, level('high'), 'danger'], ['Médio', s.medium, level('medium'), 'warn'], ['Baixo', s.low, level('low'), 'info']], { total: s.total, centerLabel: t('usuários'), key: 'level' })) : null,
        types.length ? vizCard('Detecções por tipo (30 dias)', barList(types.map(([k, v]) => [raw(word('detection', k)), v, () => detections.setMatch('type', k, () => word('detection', k))]), p.detections.length, { limit: 8 })) : null));
    }
    box.append(h('h3', null, 'Usuários em risco'), users);
    if (detections) box.append(h('h3', null, 'Detecções dos últimos 30 dias'), detections);
    return box;
  }, { subtitle: 'Confira os usuários em risco com Entra ID P2 e as detecções dos últimos 30 dias com Entra ID P1 ou P2. As duas consultas usam permissões distintas.', graphSource: '/identityProtection/riskyUsers /identityProtection/riskDetections' });

  /* App security */
  const APP_SOURCE = { tenant: 'Do tenant', microsoft: 'Microsoft', external: 'De terceiros', managed: 'Identidade gerenciada' };
  views.appsec = () => reportPanel('appsec', {}, 'Aplicativos, consentimentos & credenciais', (p) => {
    const s = p.summary, box = h('div');
    const objectType = (r) => t(({ 'App Registration': 'Registro de aplicativo', 'Service Principal': 'Entidade de serviço' })[r.ownerType] || r.ownerType);
    const credentialType = (r) => t(({ Secret: 'Segredo', Certificado: 'Certificado' })[r.credType] || r.credType);
    const source = (r) => t(APP_SOURCE[r.from] || '—');
    const permissions = DataTable({ rows: p.permissions || [], name: 'permissoes-aplicativo', emptyText: s.appPermissions === null ? 'Indisponível.' : 'Nenhum registro.', sheet: 'Permissões de aplicativo',
      onRowClick: (r) => modal(r.app, kv([['Aplicativo', own(r.app)], ['Origem', source(r)], ['Permissões de alto impacto', own(r.risky)], [t('Todas as permissões ({n})', { n: r.permissions.length }), own(r.permissions)], ['Permissão mais recente', fmtDate(r.since)], ['ID do objeto', own(r.objectId)]])), columns: [
        { key: 'app', label: 'Aplicativo', wrap: true }, { key: 'from', label: 'Origem', value: source },
        { key: 'risky', label: 'Permissões de alto impacto', render: (r) => (r.risky.length ? badge(raw(list(r.risky, 2, String)), 'danger') : '—'), wrap: true },
        { key: 'count', label: 'Permissões', value: (r) => r.permissions.length }, { key: 'permissions', label: 'Todas as permissões', exportOnly: true },
        { key: 'since', label: 'Permissão mais recente', render: (r) => fmtDate(r.since), export: (r) => r.since }, { key: 'objectId', label: 'ID do objeto', exportOnly: true },
      ], filters: [{ id: 'risky', label: 'Alto impacto', fn: (r) => r.risky.length }, { id: 'ext', label: 'De terceiros', fn: (r) => r.from === 'external' }, { id: 'own', label: 'Do tenant', fn: (r) => r.from === 'tenant' }] });
    const expiry = (r) => t(({ 'expirado': 'Expirada', 'expira <30d': 'Expira em até 30 dias', 'expira <90d': 'Expira entre 31 e 90 dias', 'sem validade': 'Validade desconhecida', ok: 'Mais de 90 dias' })[r.status] || r.status);
    box.append(kpiGroups(
      ['Aplicativos', 'layers', [
        { label: 'Enterprise apps', value: s.enterpriseApps, brief: true }, { label: 'De terceiros', value: s.thirdParty, brief: true },
        { label: 'Apps desabilitados', value: s.disabledApps, title: 'Enterprise apps com a entrada de usuários desativada (accountEnabled = false).' },
      ]],
      ['Segredos e certificados', 'key', [
        { label: 'Credenciais', value: s.credsTotal, onclick: () => credentials.setFilter(null) }, { label: 'Expiradas', value: s.credsExpired, some: 'danger', brief: true, onclick: () => credentials.setFilter('exp') },
        { label: 'Expiram em até 30 dias', value: s.creds30, some: 'warn', brief: true, onclick: () => credentials.setFilter('soon') },
      ]],
      ['Consentimentos OAuth (delegados)', 'users', [
        { label: 'Consentimentos', value: s.consents, onclick: () => consents.setFilter(null) }, { label: 'Consentimentos de risco', value: s.riskyConsents, cls: s.riskyConsents ? 'danger' : 'ok', brief: true, onclick: () => consents.setFilter('risky') },
        { label: 'Tenant-wide', value: s.tenantWideConsents, some: 'warn', brief: true, onclick: () => consents.setFilter('tw') },
      ]],
      ['Permissões de aplicativo (sem usuário)', 'shield', [
        { label: 'Apps com acesso sem usuário', value: s.appPermissions, brief: true, onclick: () => permissions.setFilter(null) },
        { label: 'Com permissão de alto impacto', value: s.riskyAppPermissions, cls: s.riskyAppPermissions ? 'danger' : 'ok', brief: true, onclick: () => permissions.setFilter('risky') },
      ]]));
    // Each chart depends on its own data: consents are shown even when no application has a credential.
    if (s.credsTotal || s.consents) {
      const undated = s.credsUndated ?? p.rows.filter((r) => r.daysToExpiry == null).length;
      const ok = Math.max(0, s.credsTotal - s.credsExpired - s.creds30 - undated);
      box.append(vizRow(
        s.credsTotal ? vizCard('Credenciais', donut([['Mais de 30 dias', ok, () => credentials.setFilter('later'), 'ok'], ['Expiram em até 30 dias', s.creds30, () => credentials.setFilter('soon'), 'warn'], ['Expiradas', s.credsExpired, () => credentials.setFilter('exp'), 'danger'], ['Sem validade', undated, () => credentials.setFilter('noexp'), 'muted']], { centerLabel: t('credenciais'), key: 'status' })) : null,
        s.consents ? vizCard('Consentimentos OAuth', donut([['Com escopo de risco', s.riskyConsents, () => consents.setFilter('risky'), 'danger'], ['Demais', Math.max(0, s.consents - s.riskyConsents), null, 'muted']], { centerLabel: t('total') })) : null));
    }
    if (Array.isArray(p.rotation)) {
      box.append(h('h3', null, 'Plano de renovação de credenciais'));
      box.append(h('p', { class: 'muted' }, 'Revise os vencimentos dos próximos 90 dias por objeto e tipo de credencial. A validade no diretório não confirma qual credencial o aplicativo usa.'));
      box.append(DataTable({ rows: p.rotation, name: 'credential-renewals', sheet: 'Renovação de credenciais', columns: [
        { key: 'owner', label: 'Aplicativo', wrap: true }, { key: 'ownerType', label: 'Objeto', value: objectType }, { key: 'credType', label: 'Tipo', value: credentialType },
        { key: 'nextExpiry', label: 'Próximo vencimento', render: (r) => fmtDate(r.nextExpiry), export: (r) => r.nextExpiry },
        { key: 'expired', label: 'Expiradas' }, { key: 'within7', label: 'Em até 7 dias' }, { key: 'within30', label: 'De 8 a 30 dias' },
        { key: 'within90', label: 'De 31 a 90 dias' }, { key: 'longValid', label: 'Ativas além de 90 dias' },
        { key: 'objectId', label: 'ID do objeto', exportOnly: true }, { key: 'appId', label: 'App ID', exportOnly: true },
      ], filters: [
        { id: 'week', label: 'Vencem nesta semana', fn: (r) => r.within7 > 0 },
        { id: 'expired', label: 'Com credencial expirada', fn: (r) => r.expired > 0 },
        { id: 'short', label: 'Sem credencial ativa além de 90 dias', fn: (r) => r.longValid === 0 },
      ] }));
    }
    box.append(h('h3', null, 'Credenciais (segredos/certificados)'));
    const credentials = DataTable({ rows: p.rows, name: 'credenciais-apps', sheet: 'Credenciais de apps', columns: [
      { key: 'owner', label: 'Aplicativo', wrap: true }, { key: 'ownerType', label: 'Objeto', value: objectType }, { key: 'credType', label: 'Tipo', value: credentialType }, { key: 'status', label: 'Status', value: expiry, render: (r) => badge(expiry(r), { 'expirado': 'danger', 'expira <30d': 'warn', 'expira <90d': 'info', 'ok': 'ok', 'sem validade': 'warn' }[r.status]) }, { key: 'daysToExpiry', label: 'Dias p/ expirar', render: (r) => r.daysToExpiry === null ? '—' : r.daysToExpiry }, { key: 'end', label: 'Expira em', render: (r) => fmtDate(r.end), export: (r) => r.end }, { key: 'displayName', label: 'Nome da credencial' },
      { key: 'start', label: 'Criada em', exportOnly: true, export: (r) => r.start }, { key: 'appId', label: 'App ID', exportOnly: true },
      { key: 'objectId', label: 'ID do objeto', exportOnly: true }, { key: 'credentialId', label: 'ID da credencial', exportOnly: true },
    ], filters: [{ id: 'exp', label: 'Expiradas', fn: (r) => r.daysToExpiry !== null && r.daysToExpiry < 0 }, { id: 'soon', label: 'Expiram em até 30 dias', fn: (r) => r.daysToExpiry !== null && r.daysToExpiry >= 0 && r.daysToExpiry <= 30 }, { id: 'later', label: 'Mais de 30 dias', fn: (r) => r.daysToExpiry > 30 }, { id: 'noexp', label: 'Sem validade', fn: (r) => r.daysToExpiry === null }] });
    box.append(credentials);
    box.append(h('h3', null, 'Consentimentos OAuth (delegados)'));
    const consents = DataTable({ rows: p.consents, name: 'consentimentos', emptyText: s.consents === null ? 'Indisponível.' : 'Nenhum registro.', sheet: 'Consentimentos OAuth', onRowClick: (r) => modal(r.client || r.clientId, kv([['Cliente', r.client ? own(r.client) : 'Não identificado'], ['Origem', source(r)], [t('Escopos ({n})', { n: r.scopeCount }), own(r.scopes)], ['Escopos de risco', own(r.risky)], ['Tenant-wide', yesNo(r.tenantWide)], ['Concessões por usuário', r.userGrants]])), columns: [
      // A consent whose application is no longer in the directory has no name; the words for that are the portal's.
      { key: 'client', label: 'Aplicativo', wrap: true, render: (r) => raw(r.client || t('Não identificado')), export: (r) => r.client || t('Não identificado') }, { key: 'from', label: 'Origem', value: source }, { key: 'scopeCount', label: 'Escopos' }, { key: 'risky', label: 'Escopos de risco', render: (r) => r.risky.length ? badge(raw(list(r.risky, 2, String)), 'danger') : '—', wrap: true }, { key: 'tenantWide', label: 'Tenant-wide', render: (r) => r.tenantWide ? badge('Sim', 'warn') : 'Usuário' }, { key: 'userGrants', label: 'Usuários' },
      { key: 'scopes', label: 'Todos os escopos', exportOnly: true }, { key: 'clientId', label: 'ID do cliente', exportOnly: true },
    ], filters: [{ id: 'risky', label: 'Com escopo de risco', fn: (r) => r.risky.length }, { id: 'tw', label: 'Tenant-wide', fn: (r) => r.tenantWide }, { id: 'ext', label: 'De terceiros', fn: (r) => r.from === 'external' }] });
    box.append(consents, h('h3', null, 'Permissões de aplicativo (sem usuário)'),
      h('p', { class: 'muted' }, 'Estes aplicativos acessam o tenant com a própria identidade, sem um usuário conectado e sem passar pelas políticas de MFA dos usuários. Revise primeiro os que leem ou alteram dados de toda a organização.'), permissions);
    return box;
  }, { subtitle: 'Encontre credenciais expiradas ou próximas do vencimento e confira quais aplicativos receberam consentimento para acessar dados sensíveis.', graphSource: '/applications /servicePrincipals /oauth2PermissionGrants /servicePrincipals/{id}/appRoleAssignedTo', ring: (p) => {
    const s = p.summary, undated = s.credsUndated ?? p.rows.filter((r) => r.daysToExpiry == null).length;
    const ok = Math.max(0, s.credsTotal - s.credsExpired - s.creds30 - undated), pc = pctOf(ok, s.credsTotal);
    return s.credsTotal ? { pct: pc, label: 'das credenciais de apps em dia', caption: t('Expiradas: {n}', { n: num(s.credsExpired) }), tone: s.credsExpired ? 'danger' : toneFor(pc, 90, 75) } : null;
  } });

  /* What other packs use from this one. */
  Object.assign(P, { groupCountPanel });
});
