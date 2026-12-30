/* Tenant Jornada365 — users, inactive accounts and MFA registration.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const {
    App, badge, barList, bool, countBy, counting, DataTable, daysWithout, donut, fmtDate, fmtDay, fmtPct, h, holdsSeat, insightList, kpiGroups, kpis, kv, list,
    methodName, modal, num, own, pctOf, raw, reportNotice, reportPanel, t, toneFor, views, vizCard, vizRow, word, wordColumn, yesNo,
  } = P;

  /* Identity */
  /** Active roles, then the ones the account can activate in PIM. */
  const rolesOf = (r) => [...(r.adminRoles || []), ...(r.eligibleRoles || []).map((x) => t('{s} (elegível)', { s: x }))];
  const rolesCell = (r) => (r.rolesUnknown ? badge('Não disponível') : rolesOf(r).length ? badge(raw(list(rolesOf(r), 2, String)), r.adminRoles?.length ? 'danger' : 'warn') : '—');
  /** The roles were not read: each account says so, instead of looking like an account without roles. */
  const flagRoles = (p) => { if (p.summary.admins === null) for (const r of p.rows) r.rolesUnknown = true; };
  const rolesExport = (r) => (r.rolesUnknown ? null : rolesOf(r));
  /** Member or guest. Where the list can bring a type the portal does not know, `unknown` names it; elsewhere it is a member, as before. */
  const accountType = (r, unknown) => (r.userType === 'Guest' ? ['Convidado', 'warn'] : r.userType === 'Member' || !unknown ? ['Membro', 'info'] : [unknown, '']);
  /** The products of the tenant were not read: who holds a paid license or a seat is unknown, which is not "no". */
  const seatUnknown = (r) => r.seatLicense === null && r.paidLicense === null;
  /** What the query did not bring about the sign-ins. Why is in the notices of the report, written by the server. */
  const NO_DATES = { license: 'O último login das contas requer Microsoft Entra ID P1 ou P2.', access: 'A Microsoft recusou a leitura do último login das contas.' };
  const noDates = (p) => (Object.prototype.hasOwnProperty.call(NO_DATES, p._meta.signIn) ? NO_DATES[p._meta.signIn] : 'Esta consulta veio sem o último login das contas.');
  const identityColumns = [
    { key: 'displayName', label: 'Nome' }, { key: 'upn', label: 'UPN' },
    { key: 'userType', label: 'Tipo', render: (r) => badge(...accountType(r)), export: (r) => accountType(r)[0] },
    { key: 'enabled', label: 'Ativo', render: (r) => bool(r.enabled) },
    { key: 'source', label: 'Origem' },
    { key: 'lastSignIn', label: 'Último login', render: (r) => fmtDate(r.lastSignIn), export: (r) => r.lastSignIn },
    { key: 'daysSinceSignIn', label: 'Dias sem login', render: daysWithout },
    { key: 'signInState', label: 'Situação do login', exportOnly: true, export: (r) => signInState(r) },
    { key: 'licensed', label: 'Licenciado', render: (r) => bool(r.licensed) },
    { key: 'licenses', label: 'Licenças', render: (r) => r.licenses?.length ? raw(r.licenses.length > 2 ? r.licenses.slice(0, 2).join(', ') + ` (+${r.licenses.length - 2})` : r.licenses.join(', ')) : '—', wrap: true },
    { key: 'licenseCodes', label: 'Códigos das licenças (skuPartNumber)', exportOnly: true },
    { key: 'adminRoles', label: 'Funções admin', render: rolesCell, export: rolesExport, wrap: true },
    { key: 'department', label: 'Departamento' }, { key: 'jobTitle', label: 'Cargo' },
    { key: 'created', label: 'Criado em', render: (r) => fmtDay(r.created), export: (r) => r.created },
    { key: 'pwdChanged', label: 'Senha alterada', render: (r) => fmtDay(r.pwdChanged), export: (r) => r.pwdChanged },
    wordColumn('guestState', 'Estado convite', 'invitation', null, { export: (r) => (r.guestState ? word('invitation', r.guestState) : null) }), // members have no invitation: an empty cell in Excel
    { key: 'mail', label: 'E-mail', exportOnly: true },
    { key: 'lastInteractive', label: 'Último login interativo', exportOnly: true, export: (r) => r.lastInteractive },
    { key: 'lastNonInteractive', label: 'Último login não interativo', exportOnly: true, export: (r) => r.lastNonInteractive },
    { key: 'seatLicense', label: 'Ocupa licença', exportOnly: true, export: (r) => (seatUnknown(r) ? null : holdsSeat(r)) },
    { key: 'paidLicense', label: 'Licença paga', exportOnly: true, export: (r) => r.paidLicense ?? null },
    { key: 'company', label: 'Empresa', exportOnly: true }, { key: 'usageLocation', label: 'Local de uso', exportOnly: true },
    { key: 'lastSync', label: 'Último sync do AD', exportOnly: true, export: (r) => r.lastSync },
    { key: 'id', label: 'Object ID', exportOnly: true },
  ];
  const userDetail = (r) => modal(r.displayName || r.upn, kv([['UPN', own(r.upn)], ['E-mail', own(r.mail)], ['Object ID', own(r.id)], ['Tipo', accountType(r)[0]], ['Ativo', yesNo(r.enabled)], ['Origem', r.source], ['Criado em', fmtDate(r.created)], ['Último login (qualquer)', fmtDate(r.lastSignIn)], ['Último login interativo', fmtDate(r.lastInteractive)], ['Último login não interativo', fmtDate(r.lastNonInteractive)], ['Dias sem login', daysWithout(r)], ['Licenças', own(r.licenses)], ['Funções administrativas', r.rolesUnknown ? 'Não disponível' : own(rolesOf(r))], ['Departamento', own(r.department)], ['Cargo', own(r.jobTitle)], ['Empresa', own(r.company)], ['Localização de uso', own(r.usageLocation)], ['Senha alterada em', fmtDate(r.pwdChanged)], ['Estado do convite', raw(word('invitation', r.guestState))]]));

  views.identity = () => reportPanel('identity', {}, 'Identidade — usuários', (p) => {
    const s = p.summary, box = h('div'), sia = !!p._meta.premium;
    if (!sia) for (const r of p.rows) r.siaUnknown = true; // no signInActivity: an empty date means "unknown", not "never"
    flagRoles(p);
    // A number the server could not count comes as null: there is no list behind it either.
    const seats = s.seatLicensed !== null, roles = s.admins !== null;
    const filter = (id, label, fn) => ({ id, label, fn });
    const table = DataTable({ rows: p.rows, columns: identityColumns, name: 'identidade', onRowClick: userDetail, filters: [
      filter('enabled', 'Ativos', (r) => r.enabled), filter('disabled', 'Desabilitados', (r) => !r.enabled),
      filter('members', 'Membros', (r) => r.userType !== 'Guest'), filter('guests', 'Convidados', (r) => r.userType === 'Guest'),
      filter('synced', 'AD sincronizados', (r) => r.source !== 'Cloud-only'), filter('cloud', 'Cloud-only', (r) => r.source === 'Cloud-only'),
      filter('licensed', 'Licenciados', (r) => r.licensed), filter('unlicensed', 'Sem licença', (r) => !r.licensed),
      seats ? filter('seat', 'Ocupando licença', holdsSeat) : null, seats ? filter('paid', 'Com licença paga', (r) => r.paidLicense) : null,
      roles ? filter('admins', 'Administradores', (r) => rolesOf(r).length) : null, sia ? filter('never', 'Nunca logaram', (r) => !r.lastSignIn) : null,
      filter('disabledLicensed', 'Desabilitados c/ licença', (r) => !r.enabled && r.licensed),
    ] });
    const part = (label, value, id, more) => ({ label, value, of: s.total, onclick: () => table.setFilter(id), ...more });
    box.append(kpiGroups(
      ['Contas', 'users', [
        { label: 'Total', value: s.total, brief: true }, part('Ativos', s.enabled, 'enabled', { brief: true }), part('Desabilitados', s.disabled, 'disabled', { brief: true }),
        part('Nunca logaram', sia ? s.neverSignIn : null, 'never', { some: 'warn', brief: true }),
      ]],
      ['Tipo e origem', 'globe', [
        part('Membros', s.members, 'members'), part('Convidados', s.guests, 'guests', { brief: true }), part('AD sincronizados', s.synced, 'synced', { brief: true }), part('Cloud-only', s.cloudOnly, 'cloud'),
      ]],
      ['Licenças e privilégio', 'key', [
        part('Licenciados', s.licensed, 'licensed'), part('Sem licença', s.unlicensed, 'unlicensed'),
        part('Ocupando licença', s.seatLicensed, 'seat', { brief: true, title: 'Contas com licença paga, de avaliação ou de desenvolvedor.' }), part('Com licença paga', s.paidLicensed, 'paid'),
        part('Administradores', s.admins, 'admins', { brief: true }),
      ]]));
    if (!sia) box.append(h('div', { class: 'alert warn' }, h('strong', null, noDates(p)), ' ', 'As colunas de último login ficam vazias e "Nunca logaram" não é contado. As demais informações de usuários estão disponíveis.'));
    const accountCharts = vizRow(
      vizCard('Situação das contas', donut([['Habilitadas', s.enabled, () => table.setFilter('enabled'), 'ok'], ['Desabilitadas', s.disabled, () => table.setFilter('disabled'), 'muted']], { centerLabel: t('contas'), key: 'enabled' })),
      vizCard('Origem das contas', donut([['AD sincronizado', s.synced, () => table.setFilter('synced')], ['Cloud-only', s.cloudOnly, () => table.setFilter('cloud')]], { centerLabel: t('contas'), key: 'source' })));
    const products = Object.entries(s.byLicense || {}).sort((a, b) => b[1] - a[1]);
    const ranking = vizCard('Por licença', barList(products.map(([k, v]) => [raw(k), v, () => table.setMatch('licenses', k, k)]), s.total, { limit: 8, relativeToLargest: true }),
      products.length ? 'As barras comparam os produtos mais atribuídos. O percentual indica a parcela de todas as contas.' : null);
    ranking.classList.add('license-ranking');
    box.append(accountCharts, ranking);
    box.append(table);
    return box;
  }, { subtitle: 'Consulte as licenças e as funções administrativas de cada usuário. Os dados de último acesso dependem da licença do Entra ID e das permissões de leitura.', graphSource: '/users /subscribedSkus /roleManagement/directory /directoryRoles', ring: (p) => {
    if (!p._meta.premium) return null;
    const d = App.me.defaults.inactive_days || 90, en = p.rows.filter((r) => r.enabled), act = en.filter((r) => r.daysSinceSignIn !== null && r.daysSinceSignIn <= d).length, pc = pctOf(act, en.length);
    return { pct: pc, label: t('das contas habilitadas usadas nos últimos {n} dias', { n: num(d) }), caption: t('{a} de {b} contas', { a: num(act), b: num(en.length) }), tone: toneFor(pc, 85, 70) };
  } });

  /* Inactive accounts */
  const daysAgo = (iso) => { if (!iso) return null; const x = new Date(iso).getTime(); return isNaN(x) ? null : Math.max(0, Math.floor((Date.now() - x) / 86400000)); };
  /** Plain-language sign-in status for exports (an empty "last sign-in" cell alone is ambiguous). */
  function signInState(r) {
    if (r.siaUnknown) return t('Sem dados de login nesta consulta');
    if (r.daysSinceSignIn === null || r.daysSinceSignIn === undefined) return t('Nunca fez login');
    const n = (App.params.inactive && App.params.inactive.days) || App.me.defaults.inactive_days || 90;
    return r.daysSinceSignIn > n ? t('Sem login há mais de {n} dias', { n: num(n) }) : t('Login nos últimos {n} dias', { n: num(n) });
  }
  const BAND = { b180: ['Até 6 meses', 'warn', 1], b365: ['6 a 12 meses', 'warn', 2], b999: ['Mais de 1 ano', 'danger', 3], never: ['Nunca fez login', 'danger', 4] };
  /** What to do with an inactive account (most specific first; AD-synced accounts are changed on-premises). */
  function inactiveAction(r) {
    const onPrem = r.source !== 'Cloud-only' && r.userType !== 'Guest';
    if (rolesOf(r).length) return onPrem ? 'Remover as funções administrativas e desabilitar no AD local' : 'Remover as funções administrativas e desabilitar';
    if (r.userType === 'Guest') return 'Remover o convidado ou revisar o acesso';
    if (!r.enabled) return r.licensed ? 'Remover as licenças (conta já desabilitada)' : 'Excluir após o período de retenção';
    if (r.daysSinceSignIn === null) return r.licensed ? 'Conta nunca usada: remover as licenças e desabilitar' : 'Conta nunca usada: confirmar a necessidade e desabilitar';
    if (r.licensed) return onPrem ? 'Desabilitar no AD local e remover as licenças' : 'Desabilitar e remover as licenças';
    return onPrem ? 'Desabilitar a conta no AD local' : 'Desabilitar a conta';
  }
  const inactiveColumns = [
    { key: 'displayName', label: 'Nome' }, { key: 'upn', label: 'UPN' }, { key: 'mail', label: 'E-mail', exportOnly: true },
    { key: 'band', label: 'Situação', render: (r) => badge(BAND[r.band][0], BAND[r.band][1]), export: (r) => BAND[r.band][0], sortValue: (r) => BAND[r.band][2] },
    { key: 'daysSinceSignIn', label: 'Dias sem login', render: (r) => (r.daysSinceSignIn === null ? badge('nunca', 'danger') : num(r.daysSinceSignIn)), sortValue: (r) => (r.daysSinceSignIn === null ? 1e9 : r.daysSinceSignIn) },
    { key: 'lastSignIn', label: 'Último login', render: (r) => fmtDate(r.lastSignIn), export: (r) => r.lastSignIn },
    { key: 'lastInteractive', label: 'Último login interativo', exportOnly: true, export: (r) => r.lastInteractive },
    { key: 'lastNonInteractive', label: 'Último login não interativo', exportOnly: true, export: (r) => r.lastNonInteractive },
    { key: 'enabled', label: 'Conta habilitada', render: (r) => bool(r.enabled, false) },
    { key: 'userType', label: 'Tipo', render: (r) => badge(...accountType(r)), export: (r) => accountType(r)[0] },
    { key: 'source', label: 'Origem' },
    { key: 'seatLicense', label: 'Ocupa licença', value: holdsSeat, render: (r) => (seatUnknown(r) ? badge('Não disponível') : holdsSeat(r) ? badge('Sim', 'danger') : '—'), export: (r) => (seatUnknown(r) ? null : holdsSeat(r)) },
    { key: 'paidLicense', label: 'Licença paga', exportOnly: true, export: (r) => r.paidLicense ?? null },
    { key: 'licenses', label: 'Licenças', render: (r) => r.licenses?.length ? raw(r.licenses.length > 2 ? r.licenses.slice(0, 2).join(', ') + ` (+${r.licenses.length - 2})` : r.licenses.join(', ')) : '—', wrap: true },
    { key: 'licenseCodes', label: 'Códigos das licenças (skuPartNumber)', exportOnly: true },
    { key: 'adminRoles', label: 'Funções admin', render: rolesCell, export: rolesExport, wrap: true },
    { key: 'department', label: 'Departamento' }, { key: 'jobTitle', label: 'Cargo' },
    { key: 'company', label: 'Empresa', exportOnly: true }, { key: 'usageLocation', label: 'Local de uso', exportOnly: true },
    { key: 'created', label: 'Criada em', render: (r) => fmtDay(r.created), export: (r) => r.created },
    { key: 'ageDays', label: 'Dias desde a criação', exportOnly: true },
    { key: 'pwdChanged', label: 'Senha alterada', render: (r) => fmtDay(r.pwdChanged), export: (r) => r.pwdChanged },
    { key: 'lastSync', label: 'Último sync do AD', exportOnly: true, export: (r) => r.lastSync },
    { key: 'action', label: 'Ação recomendada', wrap: true, render: (r) => h('span', { class: 'rec' }, t(r.action)), export: (r) => r.action },
    { key: 'id', label: 'Object ID', exportOnly: true },
  ];
  views.inactive = () => reportPanel('identity', {}, 'Contas inativas', (p, ctx) => {
    flagRoles(p);
    const P0 = App.params.inactive || {};
    const days = h('input', { type: 'number', min: 1, max: 730, value: P0.days || App.me.defaults.inactive_days || 90, class: 'j365-input', 'aria-label': 'Dias sem login' });
    const cb = (on) => h('input', { type: 'checkbox', checked: !!on });
    const cDis = cb(P0.disabled), cGuest = cb(P0.guests ?? true), cLic = cb(P0.licensed), cNever = cb(P0.never ?? true);
    const out = h('div', { class: 'rp-flow' });
    const form = h('form', { class: 'criteria', onsubmit: (e) => { e.preventDefault(); draw(); } },
      h('label', { class: 'crit-days' }, h('span', null, 'Sem login há mais de'), days, h('span', null, 'dias')),
      h('label', { class: 'crit-opt' }, cDis, h('span', null, 'Incluir contas desabilitadas')),
      h('label', { class: 'crit-opt' }, cGuest, h('span', null, 'Incluir convidados')),
      h('label', { class: 'crit-opt' }, cLic, h('span', null, 'Somente licenciadas')),
      h('label', { class: 'crit-opt' }, cNever, h('span', null, 'Incluir quem nunca fez login')),
      h('button', { class: 'btn primary sm', type: 'submit' }, 'Aplicar'));
    const box = h('div', null, form, out);
    function draw() {
      const d = Math.max(1, Math.min(730, Math.round(+days.value) || 90));
      days.value = d;
      App.params.inactive = { days: d, disabled: cDis.checked, guests: cGuest.checked, licensed: cLic.checked, never: cNever.checked };
      ctx.setTitle(t('Contas inativas há mais de {n} dias', { n: num(d) }));
      out.innerHTML = '';
      // Without signInActivity nobody can be called inactive: an empty date is "unknown", not "never".
      form.hidden = !p._meta.premium;
      if (!p._meta.premium) {
        ctx.setRing(null);
        // This screen reads the report of the users, so the panel never sees that its own permission is missing.
        const consent = (App.me.permissions?.blocked || []).includes('inactive');
        out.append(h('div', { class: 'alert warn' }, consent ? reportNotice('inactive', { kind: 'consent' }, '').content : h('strong', null, noDates(p)), ' ',
          'Sem esse dado não é possível saber há quanto tempo cada conta está sem login, então nenhuma conta é marcada como inativa.', ' ',
          h('button', { type: 'button', class: 'link-btn', onclick: () => App.go('identity') }, 'Revisar contas em Usuários')));
        out.append(DataTable({ rows: [], columns: inactiveColumns, name: `inativos-${d}d`, emptyText: 'Sem dados de login para avaliar a inatividade.' }));
        return;
      }
      // Accounts in scope, then inactive ones. Never signed in counts only when the account is older than the window
      // (an account created last week is not "inactive for 90 days").
      const scope = p.rows.filter((r) => (cDis.checked || r.enabled) && (cGuest.checked || r.userType !== 'Guest') && (!cLic.checked || r.licensed));
      const rows = [], recentNever = [];
      for (const r of scope) {
        const x = Object.assign({}, r, { ageDays: daysAgo(r.created) });
        x.band = r.daysSinceSignIn === null ? 'never' : r.daysSinceSignIn > 365 ? 'b999' : r.daysSinceSignIn > 180 ? 'b365' : 'b180';
        x.action = inactiveAction(x);
        if (r.daysSinceSignIn !== null) { if (r.daysSinceSignIn > d) rows.push(x); }
        else if (cNever.checked) { if (x.ageDays === null || x.ageDays > d) rows.push(x); else recentNever.push(x); }
      }
      rows.sort((a, b) => (b.daysSinceSignIn ?? 1e9) - (a.daysSinceSignIn ?? 1e9));
      const n = (fn) => rows.filter(fn).length;
      // Licenses and roles the server could not read are unknown here too: no number, no filter, no advice.
      const seats = p.summary.seatLicensed !== null, roles = p.summary.admins !== null;
      const enabled = n((r) => r.enabled), paid = seats ? n(holdsSeat) : null, admins = roles ? n((r) => rolesOf(r).length) : null, guests = n((r) => r.userType === 'Guest');
      const never = n((r) => r.daysSinceSignIn === null), year = n((r) => r.daysSinceSignIn !== null && r.daysSinceSignIn > 365), onPrem = n((r) => r.source !== 'Cloud-only' && r.userType !== 'Guest');
      const share = pctOf(rows.length, scope.length);
      ctx.setRing(p._meta.premium && scope.length ? { pct: share, label: 'das contas no escopo estão inativas', caption: t('{a} de {b} contas', { a: num(rows.length), b: num(scope.length) }), tone: toneFor(share, 5, 15, true) } : null);

      const table = DataTable({ rows, columns: inactiveColumns, name: `inativos-${d}d`, onRowClick: userDetail, emptyText: 'Nenhuma conta inativa com estes critérios.', filters: [
        { id: 'enabled', label: 'Ainda habilitadas', fn: (r) => r.enabled }, seats ? { id: 'paid', label: 'Ocupando licença', fn: holdsSeat } : null, roles ? { id: 'adm', label: 'Administradores', fn: (r) => rolesOf(r).length } : null,
        { id: 'never', label: 'Nunca fizeram login', fn: (r) => r.daysSinceSignIn === null }, { id: 'year', label: 'Mais de 1 ano', fn: (r) => r.daysSinceSignIn !== null && r.daysSinceSignIn > 365 },
        { id: 'guest', label: 'Convidados', fn: (r) => r.userType === 'Guest' }, { id: 'onprem', label: 'Sincronizadas do AD', fn: (r) => r.source !== 'Cloud-only' && r.userType !== 'Guest' },
      ] });
      out.append(kpis([
        { label: 'Contas inativas', value: rows.length, cls: rows.length ? 'warn' : 'ok', of: scope.length, ofText: '{p} das contas no escopo' },
        { label: 'Ainda habilitadas', value: enabled, cls: enabled ? 'danger' : 'ok', of: rows.length, ofText: '{p} das inativas', onclick: () => table.setFilter('enabled') },
        { label: 'Ocupando licença', value: paid, title: 'Contas inativas com licença paga, de avaliação ou de desenvolvedor: alguém ativo poderia estar usando.', cls: paid ? 'danger' : 'ok', of: rows.length, ofText: '{p} das inativas', onclick: () => table.setFilter('paid') },
        { label: 'Administradores', value: admins, cls: admins ? 'danger' : 'ok', onclick: () => table.setFilter('adm') },
        { label: 'Nunca fizeram login', value: never, cls: never ? 'warn' : '', onclick: () => table.setFilter('never') },
        { label: 'Mais de 1 ano sem login', value: year, cls: year ? 'warn' : '', onclick: () => table.setFilter('year') },
        { label: 'Convidados', value: guests, onclick: () => table.setFilter('guest') },
        { label: 'Sincronizadas do AD', value: onPrem, onclick: () => table.setFilter('onprem') },
      ]));
      out.append(insightList([
        enabled ? { tone: 'danger', text: t('{n} conta(s) inativa(s) ainda habilitada(s): desabilite ou bloqueie o login para reduzir a superfície de ataque.', { n: num(enabled) }), act: ['Ver contas', () => table.setFilter('enabled')] } : null,
        admins ? { tone: 'danger', text: t('{n} administrador(es) inativo(s): remova primeiro as funções privilegiadas (ou torne-as elegíveis no PIM).', { n: num(admins) }), act: ['Ver contas', () => table.setFilter('adm')] } : null,
        paid ? { tone: 'warn', text: t('{n} conta(s) inativa(s) ocupando licença: remova as licenças para liberar lugares e custo.', { n: num(paid) }), act: ['Ver contas', () => table.setFilter('paid')] } : null,
        onPrem ? { tone: 'info', text: t('{n} conta(s) sincronizada(s) do AD local: desabilite no AD — alterações feitas na nuvem são sobrescritas pela sincronização.', { n: num(onPrem) }), act: ['Ver contas', () => table.setFilter('onprem')] } : null,
        guests ? { tone: 'warn', text: t('{n} convidado(s) inativo(s): remova ou use revisões de acesso do Entra ID.', { n: num(guests) }), act: ['Ver contas', () => table.setFilter('guest')] } : null,
        recentNever.length ? { tone: 'info', text: t('{n} conta(s) criada(s) nos últimos {d} dias ainda sem login não entram nesta contagem (não estão inativas há mais de {d} dias).', { n: num(recentNever.length), d: num(d) }), act: ['Ver em Usuários', () => App.open('identity', { ids: recentNever.map((r) => r.id), label: () => t('Criadas nos últimos {d} dias, ainda sem login', { d: num(d) }) })] } : null,
        !rows.length && p._meta.premium ? { tone: 'ok', text: t('Nenhuma conta inativa há mais de {d} dias com os critérios atuais.', { d: num(d) }) } : null,
      ], 'Ações recomendadas'));
      if (rows.length) {
        // Three steps of the same time, and apart from them who has no time to count from.
        const shade = { b180: 'caution', b365: 'warn', b999: 'danger', never: 'violet' };
        const bands = Object.entries(BAND).map(([k, [lbl]]) => [lbl, n((r) => r.band === k), () => table.setMatch('band', k, () => t(lbl)), shade[k]]);
        out.append(vizRow(
          vizCard('Tempo sem login', donut(bands, { centerLabel: t('inativas'), key: 'band' })),
          vizCard('Por departamento', barList(countBy(rows, (r) => r.department, { empty: 'Sem departamento' }).map(([l, v, k]) => [k && k !== '\u0000' ? raw(k) : l, v, k === null ? null : () => table.setMatch('department', k === '\u0000' ? '' : k, k === '\u0000' ? () => t('Sem departamento') : k)]), rows.length, { key: 'department' })),
          vizCard('Licenças em contas inativas', paid || rows.some((r) => r.licensed) ? barList(countBy(rows.filter((r) => r.licensed), (r) => r.licenses).map(([l, v, k]) => [l, v, k === null ? null : () => table.setMatch('licenses', k, k)]), rows.length) : h('p', { class: 'muted small' }, 'Nenhuma conta inativa com licença.'))));
      }
      out.append(table);
    }
    draw();
    return box;
  }, { subtitle: 'Considera o login mais recente entre interativo, não interativo e bem-sucedido (signInActivity). Contas que nunca fizeram login entram só quando foram criadas antes do período. Recomendação: desabilitar → remover licenças → excluir após o período de retenção.' });

  /* MFA */
  const STRENGTH = { strong: ['Resistente a phishing', 'ok'], standard: ['MFA padrão', 'info'], weak: ['Somente métodos fracos', 'warn'], none: ['Sem MFA', 'danger'] };
  views.mfa = () => reportPanel('mfa', {}, 'MFA — registro de métodos de autenticação', (p) => {
    const s = p.summary, box = h('div');
    // The server counts each type of account apart, with the rule that classifies the rows: the screen adds nothing up.
    const types = s.byType || {}, m = types.member || {}, g = types.guest || {}, o = types.other || {};
    // A result made before 3.0.1 brings no class in its rows: the same rule gives it here, so no filter counts zero for lack of it.
    for (const r of p.rows) if (!r.strength) r.strength = !r.mfaRegistered ? 'none' : r.phishingResistant ? 'strong' : r.weakOnly ? 'weak' : 'standard';
    const cols = [
      { key: 'displayName', label: 'Nome' }, { key: 'upn', label: 'UPN' }, { key: 'isAdmin', label: 'Admin', render: (r) => r.isAdmin ? badge('Sim', 'danger') : '—' },
      { key: 'mfaRegistered', label: 'MFA registrado', render: (r) => bool(r.mfaRegistered) }, { key: 'mfaCapable', label: 'MFA capaz', render: (r) => bool(r.mfaCapable) },
      { key: 'phishingResistant', label: 'Resistente a phishing', render: (r) => bool(r.phishingResistant) }, { key: 'passwordless', label: 'Passwordless', render: (r) => bool(r.passwordless) },
      { key: 'risk', label: 'Risco', render: (r) => badge(r.risk, { 'Crítico': 'danger', 'Alto': 'danger', 'Médio': 'warn', 'Baixo': 'ok' }[r.risk]) },
      { key: 'defaultMethod', label: 'Método padrão', render: (r) => r.defaultMethod ? t(methodName(r.defaultMethod)) : '—', export: (r) => methodName(r.defaultMethod) },
      { key: 'methods', label: 'Métodos', render: (r) => list((r.methods || []).map(methodName), 3), export: (r) => (r.methods || []).map(methodName), wrap: true },
      { key: 'ssprRegistered', label: 'SSPR registrado', render: (r) => bool(r.ssprRegistered) },
      { key: 'userType', label: 'Tipo', render: (r) => badge(...accountType(r, 'Outro')), export: (r) => accountType(r, 'Outro')[0] },
      { key: 'lastUpdated', label: 'Atualizado', render: (r) => fmtDate(r.lastUpdated), export: (r) => r.lastUpdated },
      { key: 'strength', label: 'Força da autenticação', exportOnly: true, export: (r) => STRENGTH[r.strength]?.[0] ?? null },
      { key: 'weakOnly', label: 'Somente métodos fracos', exportOnly: true, export: (r) => r.strength === 'weak' },
      { key: 'preferredSecondary', label: 'Método secundário preferido', exportOnly: true, export: (r) => (r.preferredSecondary ? methodName(r.preferredSecondary) : '') },
      { key: 'systemPreferred', label: 'System-preferred MFA', exportOnly: true, export: (r) => !!r.systemPreferred },
      { key: 'systemMethods', label: 'Métodos system-preferred', exportOnly: true, export: (r) => (r.systemMethods || []).map(methodName) },
      { key: 'ssprEnabled', label: 'SSPR habilitado', exportOnly: true, export: (r) => !!r.ssprEnabled }, { key: 'ssprCapable', label: 'SSPR capaz', exportOnly: true, export: (r) => !!r.ssprCapable },
    ];
    // The table opens with every account, as before. The numbers above belong to one type each and open that type.
    // "Sem MFA", "Resistente a phishing" and "Somente métodos fracos" are the classes the server gave the rows
    // (r.strength): an indicator, its filter and the slice of the chart with the same name always count the same accounts.
    const table = DataTable({ rows: p.rows, columns: cols, name: 'mfa', onRowClick: (r) => modal(r.displayName || r.upn, kv([['UPN', own(r.upn)], ['Tipo', accountType(r, 'Outro')[0]], ['Admin', yesNo(r.isAdmin)], ['MFA registrado', yesNo(r.mfaRegistered)], ['MFA capaz', yesNo(r.mfaCapable)], ['Passwordless', yesNo(r.passwordless)], ['Resistente a phishing', yesNo(r.phishingResistant)], ['Somente métodos fracos', yesNo(r.strength === 'weak')], ['Métodos registrados', (r.methods || []).map(methodName)], ['Método padrão', methodName(r.defaultMethod)], ['Método secundário preferido', methodName(r.preferredSecondary)], ['System-preferred', yesNo(r.systemPreferred)], ['Métodos system-preferred', (r.systemMethods || []).map(methodName)], ['SSPR registrado / habilitado / capaz', `${yesNo(r.ssprRegistered)} / ${yesNo(r.ssprEnabled)} / ${yesNo(r.ssprCapable)}`], ['Atualizado', fmtDate(r.lastUpdated)]])),
      // No segment is called "all": the table then keeps the type of account while a number sets its filter.
      segments: { label: 'Tipo de conta', value: 'every', items: [
        { id: 'every', label: 'Todas as contas', always: true }, { id: 'member', label: 'Membros', fn: (r) => r.userType === 'Member' },
        { id: 'guest', label: 'Convidados', fn: (r) => r.userType === 'Guest' }, { id: 'other', label: 'Outros tipos', fn: (r) => r.userType !== 'Member' && r.userType !== 'Guest' },
      ] },
      filters: [
        { id: 'nomfa', label: 'Sem MFA', fn: (r) => !r.mfaRegistered }, { id: 'admnomfa', label: 'Admins sem MFA', fn: (r) => r.isAdmin && !r.mfaRegistered }, { id: 'admins', label: 'Admins', fn: (r) => r.isAdmin },
        { id: 'weak', label: 'Somente métodos fracos (SMS/voz/e-mail)', fn: (r) => r.strength === 'weak' }, { id: 'strong', label: 'Resistente a phishing', fn: (r) => r.strength === 'strong' }, { id: 'pwl', label: 'Passwordless', fn: (r) => r.passwordless }, { id: 'nosspr', label: 'Sem SSPR', fn: (r) => !r.ssprRegistered },
      ] });
    // A type without accounts opens nothing: its list would be empty and "Limpar filtros" does not leave a segment.
    const open = (type, filter) => (types[type]?.total ? () => { table.setSegment(type); if (filter) table.setFilter(filter); } : null);
    // What a number counted by a rule without a filter of its own opens, inside its type.
    const rowsOf = (type, label, fn) => (types[type]?.total ? () => { table.setSegment(type); table.setRows(label, fn); } : null);
    const withMfa = (r) => r.mfaRegistered;
    // Every label names its type of account: the Excel workbook lists these numbers without the headings.
    box.append(kpiGroups(
      ['Membros', 'users', [
        { label: 'Membros (ativos)', value: m.total, brief: true, onclick: open('member') }, { label: 'Membros com MFA', value: m.mfaRegistered, some: 'ok', brief: true, of: m.total, ofText: '{p} dos membros', onclick: rowsOf('member', 'Membros com MFA', withMfa) },
        { label: 'Membros sem MFA', value: m.mfaNotRegistered, cls: m.mfaNotRegistered ? 'danger' : 'ok', brief: true, of: m.total, ofText: '{p} dos membros', onclick: open('member', 'nomfa') },
        { label: 'Admins membros sem MFA', value: m.adminsNoMfa, cls: m.adminsNoMfa ? 'danger' : 'ok', brief: true, onclick: open('member', 'admnomfa') },
        { label: 'Membros resistentes a phishing', value: m.strength?.strong, some: 'ok', brief: true, of: m.total, ofText: '{p} dos membros', onclick: open('member', 'strong') },
        { label: 'Membros passwordless', value: m.passwordless, onclick: open('member', 'pwl') },
        { label: 'Membros só com métodos fracos', value: m.weakOnly, cls: m.weakOnly ? 'warn' : 'ok', brief: true, onclick: open('member', 'weak') }, { label: 'Membros com SSPR', value: m.ssprRegistered, onclick: rowsOf('member', 'Membros com SSPR', (r) => r.ssprRegistered) },
        { label: 'Membros capazes de MFA', value: m.mfaCapable, onclick: rowsOf('member', 'Membros capazes de MFA', (r) => r.mfaCapable), title: 'Registraram um método forte que a política de métodos de autenticação do tenant permite usar.' },
        { label: 'Admins membros', value: m.admins, onclick: open('member', 'admins') },
      ]],
      g.total ? ['Convidados', 'guest', [
        { label: 'Convidados (ativos)', value: g.total, onclick: open('guest') }, { label: 'Convidados com MFA', value: g.mfaRegistered, of: g.total, ofText: '{p} dos convidados', onclick: rowsOf('guest', 'Convidados com MFA', withMfa) },
        { label: 'Convidados sem MFA', value: g.mfaNotRegistered, brief: true, of: g.total, ofText: '{p} dos convidados', onclick: open('guest', 'nomfa') },
        { label: 'Admins convidados sem MFA', value: g.adminsNoMfa, cls: g.adminsNoMfa ? 'danger' : 'ok', brief: true, onclick: open('guest', 'admnomfa') },
      ]] : null,
      o.total ? ['Outros tipos de conta', 'users', [
        { label: 'Contas de outros tipos', value: o.total, onclick: open('other') }, { label: 'Outros tipos com MFA', value: o.mfaRegistered, onclick: rowsOf('other', 'Outros tipos com MFA', withMfa) }, { label: 'Outros tipos sem MFA', value: o.mfaNotRegistered, onclick: open('other', 'nomfa') },
      ]] : null));
    if (g.total) box.append(counting('Os números principais contam os membros. Os convidados ficam à parte: o relatório mostra os métodos registrados neste tenant, e um convidado pode cumprir o MFA na organização de origem quando o tenant confia nela.'));
    const strength = Object.entries(STRENGTH).map(([id, [label, tone]]) => [label, m.strength?.[id], () => { table.setSegment('member'); table.setMatch('strength', id, () => t(label)); }, tone]);
    const ranked = (counts, uses) => barList(Object.entries(counts || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [methodName(k), v, rowsOf('member', methodName(k), (r) => uses(r, k))]), m.total, { limit: 8 });
    box.append(vizRow(
      vizCard('Força da autenticação dos membros', donut(strength, { centerLabel: t('membros'), key: 'strength' })),
      vizCard('Métodos registrados pelos membros', ranked(m.byMethod, (r, k) => (r.methods || []).includes(k))),
      vizCard('Método padrão dos membros', ranked(m.byDefault, (r, k) => (r.defaultMethod || 'none') === k))));
    box.append(table);
    return box;
  }, { subtitle: 'Confira quais contas habilitadas registraram MFA e quais têm métodos resistentes a phishing. O relatório também identifica SMS, voz, e-mail e perguntas de segurança. A Microsoft só fornece este relatório a tenants com Microsoft Entra ID P1 ou P2.', graphSource: '/reports/authenticationMethods/userRegistrationDetails', ring: (p) => {
    // The headline is the members': counted with the guests, 500 members at 100% and 400 guests at 10% would read as 60%.
    const m = p.summary.byType?.member;
    if (!m?.total) return null; // no members in the report: there is no share to show
    const pc = pctOf(m.mfaRegistered, m.total);
    return { pct: pc, label: 'dos membros com MFA registrado', caption: t('{p} com método resistente a phishing', { p: fmtPct(pctOf(m.strength?.strong, m.total)) }), tone: toneFor(pc, 95, 85) };
  } });
});
