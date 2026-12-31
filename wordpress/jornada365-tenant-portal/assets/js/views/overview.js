/* Tenant Jornada365 — the overview of the tenant.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const {
    App, badge, barList, DataTable, donut, executiveDialog, fmtDate, fmtDay, fmtPct, h, icon, insightList, KIND, kpis, kv, list, meter, num, own, pctOf,
    product, raw, reportPanel, seatKind, SEVERITY, t, TABLE_DATA, views, vizCard, vizRow,
  } = P;

  const overviewNumber = value => Number.isFinite(value) && value >= 0;
  /** A product that is not active, in the words of the licenses screen. */
  const LICENSE_STATE = { Warning: ['Em aviso (expirando)', 'warn'], Suspended: ['Suspensa', 'danger'], LockedOut: ['Bloqueada', 'danger'], Deleted: ['Excluída', 'danger'] };
  /** What the type of a product says here, in the words of the licensing report: nothing for a paid product that was read and classed. */
  const licenseType = (l) => ((l.unclassed ?? l.kind === 'review') ? KIND.review : l.why === 'unread' ? ['Tipo não lido', 'warn'] : l.kind && l.kind !== 'paid' ? KIND[l.kind] || null : null);
  /** The state of its subscription: what Microsoft says of the product, or that no seat of it is in force. */
  const licenseState = (l) => LICENSE_STATE[l.status] || (l.state === 'ended' ? ['Assinatura encerrada', 'danger'] : null);

  /** Who is in the directory, how Conditional Access stands and which products are assigned most: every part opens its rows. */
  function overviewCharts(counts, licenses, sources, go, securityDefaults) {
    const empty = (text, view, label) => {
      const open = go(view);
      return h('div', { class: 'overview-empty' }, h('p', null, text),
        open ? h('button', { type: 'button', class: 'btn sm', onclick: open }, label, h('span', { class: 'focus-go', 'aria-hidden': 'true' })) : null);
    };
    const detail = (name, value, tone = '') => h('div', { class: 'overview-detail' },
      h('dt', null, name), h('dd', { class: tone }, value));
    const users = overviewNumber(counts.users) ? counts.users : null;
    const members = users !== null && overviewNumber(counts.guests) && counts.guests <= users ? users - counts.guests : null;
    const enabled = users !== null && overviewNumber(counts.disabled) && counts.disabled <= users ? users - counts.disabled : null;
    const accounts = barList([
      ['Membros', members, go('identity', 'members')], ['Convidados', counts.guests, go('identity', 'guests')],
      ['Contas habilitadas', enabled, go('identity', 'enabled'), 'ok'], ['Contas desabilitadas', counts.disabled, go('identity', 'disabled'), 'muted'],
    ], users || 0, { every: true });

    // A state Microsoft adds later, or one that was not read, is the rest of the total: never a part that is missing.
    const states = [['Ativas', counts.caEnabled, go('ca', 'enabled'), 'ok'], ['Somente relatório', counts.caReportOnly, go('ca', 'report'), 'warn']];
    if (overviewNumber(counts.caDisabled)) states.push(['Desativadas', counts.caDisabled, go('ca', 'disabled'), 'muted']);
    const rest = [counts.caTotal, ...states.map(([, n]) => n)].every(overviewNumber) ? states.reduce((left, [, n]) => left - n, counts.caTotal) : null;
    if (rest > 0) states.push(['Outros estados', rest, null, 'info']);
    const policies = rest === null || rest < 0 ? empty('A distribuição por estado está indisponível nesta consulta.', 'ca', 'Acesso Condicional')
      : !counts.caTotal ? empty('Nenhuma política foi retornada pelo Acesso Condicional.', 'ca', 'Acesso Condicional')
        : donut(states, { centerLabel: t('políticas'), every: true });

    const policyChart = h('div', { class: 'overview-policy' }, policies,
      typeof securityDefaults === 'boolean' ? h('dl', null, detail('Padrões de segurança', securityDefaults ? 'Sim' : 'Não')) : null);

    const seats = licenses.filter(seatKind);
    const ranked = seats.filter((l) => overviewNumber(l.consumed) && l.consumed > 0).sort((a, b) => b.consumed - a.consumed).slice(0, 5);
    const licenseRow = (l, tone) => [raw(l.sku || l.part), l.consumed, go('licensing', { key: 'part', value: l.part, label: l.sku || l.part }), tone];
    const unavailable = sources.licenses?.status === 'unavailable';
    const single = seats.length === 1 && !unavailable && overviewNumber(seats[0].consumed) && overviewNumber(seats[0].enabled) ? seats[0] : null;
    let products, caption = 'Até cinco produtos por número de atribuições.';
    if (single) {
      // Ranking a single product would always draw a full track. Use its own capacity instead.
      caption = 'Atribuições em relação às licenças habilitadas.';
      const spare = single.enabled - single.consumed;
      const type = licenseType(single) || KIND[single.kind];
      const near = single.enabled > 0 && single.consumed >= .95 * single.enabled;
      const usage = barList([licenseRow(single, spare < 0 ? 'danger' : near ? 'warn' : 'ok')], single.enabled, { every: true });
      // A share over 100% cannot fill a longer track. Keep the true ratio next to the count.
      if (spare < 0 && single.enabled > 0) usage.querySelector('.bv').append(h('small', null, raw(' · ' + fmtPct(100 * single.consumed / single.enabled))));
      products = h('div', { class: 'overview-capacity' }, usage, h('dl', null,
        detail('Habilitadas', raw(num(single.enabled))),
        detail(spare < 0 ? 'Excedidas' : 'Disponíveis', raw(num(Math.abs(spare))), spare < 0 ? 'danger' : ''),
        type ? detail('Tipo', type[0]) : null));
    } else if (ranked.length && !unavailable) {
      const complete = (!sources.licenses || sources.licenses.status === 'ok') && seats.every(l => overviewNumber(l.consumed));
      const total = complete ? seats.reduce((sum, l) => sum + l.consumed, 0) : 0;
      products = barList(ranked.map(l => licenseRow(l)), total);
    } else {
      products = empty(unavailable || seats.some((l) => !overviewNumber(l.consumed))
        ? 'As atribuições de licenças estão indisponíveis nesta consulta.' : licenses.some((l) => !seatKind(l) && l.consumed > 0)
          ? 'Só há licenças atribuídas de produtos que não contam como lugares: gratuitos, da organização, a classificar ou ignorados.' : 'Nenhuma atribuição de licença por usuário foi retornada.', 'licensing', 'Licenças');
    }
    return vizRow(
      vizCard('Contas no diretório', accounts, 'Por tipo e situação. Cada conta aparece nos dois recortes.'),
      vizCard('Estado das políticas', policyChart, 'Acesso Condicional por estado de aplicação.'),
      vizCard(single ? 'Licenças atribuídas' : 'Licenças mais atribuídas', products, caption));
  }

  views.overview = () => { const offscreen = Array.isArray(App.harvesting); return reportPanel('overview', {}, 'Visão geral do tenant', (p) => {
    const c = p.counts || {}, o = p.org || {};
    const box = h('div', { class: 'overview-report' });
    const available = App.me?.reports || [];
    const sources = p.sources || {}, licenses = p.licenses || [];
    // A number that counts part of the rows of another screen asks that screen for that part (App.open).
    const go = (view, filter) => (available.includes(view) ? () => App.open(view, filter) : null);
    // Conditional Access that protects nobody: every policy is off or only reports.
    const unprotected = c.caEnabled === 0 && p.securityDefaults !== true;
    // The size of the tenant. What each of these numbers is made of is in the charts below, once.
    const numbers = kpis([
      { label: 'Usuários', value: c.users, onclick: go('identity') }, { label: 'Grupos', value: c.groups, onclick: go('groups') },
      { label: 'Dispositivos (Entra)', value: c.devices, onclick: go('devices') }, { label: 'Dispositivos (Intune)', value: c.intuneDevices, onclick: go('devices', 'intune') },
      { label: 'Políticas CA', value: c.caTotal, onclick: go('ca') },
      { label: 'App registrations', value: c.apps, onclick: go('appsec') }, { label: 'Service principals', value: c.sps, onclick: go('appsec') },
    ]);

    // Highlights computed from the overview itself (no extra Graph calls).
    // Name the destination of each action. A profile without that report still sees the finding.
    const notes = [];
    const note = (tone, text, label, open) => notes.push({ tone, text, act: open ? [label, open] : null });
    const paid = licenses.filter(l => seatKind(l) && overviewNumber(l.consumed) && overviewNumber(l.enabled));
    const syncTime = o.adSync && o.adLastSync ? new Date(o.adLastSync).getTime() : NaN;
    const hrs = Number.isFinite(syncTime) ? Math.max(0, Math.floor((Date.now() - syncTime) / 3600000)) : null;
    if (o.adSync) {
      if (hrs === null) note('warn', t('Sincronização com o AD habilitada, mas sem data da última sincronização.'), 'Saúde dos serviços', go('health'));
      else if (hrs >= 24) note('danger', t('Última sincronização do AD (Entra Connect / Cloud Sync) há {n} horas — verifique o servidor de sincronização.', { n: num(hrs) }), 'Saúde dos serviços', go('health'));
      else if (hrs >= 3) note('warn', t('Última sincronização do AD registrada há {n} horas. Confira o horário esperado no seu ambiente.', { n: num(hrs) }), 'Saúde dos serviços', go('health'));
    }
    const over = paid.filter((l) => l.consumed > l.enabled);
    const full = paid.filter((l) => l.enabled > 0 && l.consumed <= l.enabled && l.consumed / l.enabled >= 0.95);
    // A product whose type was not read may be a trial: it is not called a paid license.
    const idle = paid.filter((l) => (l.kind || 'paid') === 'paid' && l.why !== 'unread' && l.enabled > 0 && l.consumed === 0);
    const strange = p.portalApp ? [
      p.portalApp.secrets ? t('segredos: {n}', { n: num(p.portalApp.secrets) }) : '', p.portalApp.certificates ? t('certificados: {n}', { n: num(p.portalApp.certificates) }) : '',
      p.portalApp.federated ? t('credenciais federadas: {n}', { n: num(p.portalApp.federated) }) : '', p.portalApp.addresses?.length ? t('endereços de retorno: {s}', { s: list(p.portalApp.addresses, 3, String) }) : '',
      p.portalApp.publicClient ? t('entrada sem navegador ativada') : '',
    ].filter(Boolean) : [];
    if (strange.length) {
      const update = window.J365Landing?.openConnect && App.me.user?.can?.updateTenantApp;
      note('danger', t('O aplicativo do portal neste tenant tem itens que o portal não criou ({s}). Com eles, outra pessoa pode pedir acesso em nome do aplicativo. A atualização do aplicativo remove esses itens.', { s: strange.join('; ') }),
        update ? 'Atualizar o aplicativo' : 'Apps e consentimentos', update ? () => window.J365Landing.openConnect({ tenantId: App.me.tenant.id, update: true }) : go('appsec'));
    }
    if (over.length) note('danger', t('Revise os produtos com mais atribuições que licenças habilitadas ({n}).', { n: over.length }), 'Excedidas', go('licensing', 'over'));
    if (full.length) note('warn', t('Revise os produtos com pelo menos 95% das licenças atribuídas ({n}).', { n: full.length }), 'Quase esgotadas (≥ 95%)', go('licensing', 'near'));
    if (idle.length) note('warn', t('{n} licença(s) paga(s) sem nenhum usuário atribuído.', { n: idle.length }), 'Sem atribuição', go('licensing', 'unused'));
    // Some of them count as seats and some do not (Sku_Catalog::describe): the licensing report says which.
    const unclassified = licenses.filter((l) => l.unclassed ?? l.kind === 'review').length;
    if (unclassified) note('info', t('{n} produto(s) "A classificar". Veja no relatório de licenças como cada um entra nos totais.', { n: num(unclassified) }), 'A classificar', go('licensing', 'review'));
    const renewals = p.renewals || [];
    if (renewals.length) note('warn', t('{n} assinatura(s) ou avaliação(ões) chegam ao fim do período nos próximos 30 dias. A primeira é {s}, em {d} dia(s).', { n: num(renewals.length), s: renewals[0].name, d: num(renewals[0].days) }), 'A vencer', go('licensing', 'within30'));
    if (unprotected) {
      const off = p.securityDefaults === false ? ' ' + t('Os padrões de segurança também estão desativados.') : ' ' + t('Confira os padrões de segurança e a estratégia de MFA do tenant.');
      note('danger', (c.caTotal === 0 ? t('O tenant não tem políticas de Acesso Condicional.')
        : t('Nenhuma política de Acesso Condicional está em vigor: {n} só registram o que fariam, sem exigir MFA nem bloquear acessos.', { n: num(c.caReportOnly) })) + off,
        c.caTotal === 0 ? 'Autenticação' : 'Acesso Condicional', go(c.caTotal === 0 ? 'authpolicies' : 'ca'));
    } else if (c.caReportOnly) note('info', t('{n} política(s) em modo somente relatório. Revise os resultados da simulação antes de decidir pela ativação.', { n: c.caReportOnly }), 'Acesso Condicional', go('ca', 'report'));
    if (!notes.length) note('info', t('As contagens disponíveis não acionaram os critérios de atenção desta visão.'));
    notes.sort((a, b) => SEVERITY[a.tone] - SEVERITY[b.tone]);
    const highlights = insightList(notes, 'Pontos de atenção');
    const severity = { danger: 'Crítico', warn: 'Atenção', info: 'Informativo' };
    highlights.querySelectorAll('.dot').forEach((marker, i) => {
      marker.removeAttribute('aria-hidden');
      marker.setAttribute('role', 'img');
      marker.setAttribute('aria-label', t(severity[notes[i].tone]));
    });
    // The way into the screens that read the tenant as an attacker and as a defender would.
    const locked = (App.me?.permissions?.blocked) || [];
    // Each tile shows the number this overview already read about its subject: [value, what it counts, tone].
    // Nothing else is read for it, so a tile without such a number here (incidents and alerts) shows none.
    const focusNumber = {
      posture: overviewNumber(c.caEnabled) ? [num(c.caEnabled), 'política(s) de Acesso Condicional em vigor', unprotected ? 'danger' : ''] : null,
      health: hrs === null ? null : [hrs < 1 ? '<1' : num(hrs), 'hora(s) desde a última sincronização do AD', hrs >= 24 ? 'danger' : hrs >= 3 ? 'warn' : ''],
    };
    const focus = [
      ['posture', 'target', 'Ataque e defesa', 'Caminhos de ataque abertos, controles reprovados e o que corrigir primeiro.'],
      ['defender', 'siren', 'Incidentes e alertas', 'Incidentes do Defender XDR em aberto, alertas por técnica e simulações de phishing.'],
      ['health', 'heart', 'Saúde dos serviços', 'Serviços degradados, certificados que vencem, sincronização e compartilhamento.'],
    ].filter(([view]) => available.includes(view));
    const security = focus.length ? h('section', { class: 'panel focus' }, h('h3', null, 'Segurança em foco'),
      h('div', { class: 'focus-grid' }, ...focus.map(([view, ic, title, text]) => h('button', { class: 'focus-card', type: 'button', onclick: () => App.go(view) },
        h('span', { class: 'focus-ic' }, icon(ic)),
        h('span', { class: 'focus-txt' }, h('strong', null, title), h('span', null, text),
          focusNumber[view] ? h('span', { class: ('focus-n ' + focusNumber[view][2]).trim() }, h('b', null, raw(focusNumber[view][0])), ' ', h('span', null, focusNumber[view][1])) : null,
          locked.includes(view) ? h('small', null, icon('lock2'), h('span', null, 'Requer novas permissões')) : null),
        h('span', { class: 'focus-go', 'aria-hidden': 'true' }))))) : null;
    // Open only the reports of this profile. Do not fetch three extra Graph datasets on sign-in.
    const intelligence = [['aigov', 'shield', 'Segurança de IA'], ['copilot', 'chart', 'Uso do Copilot'], ['changes', 'list', 'Alterações no Entra']]
      .filter(([view]) => available.includes(view));
    box.append(numbers);
    const critical = notes.filter(n => n.tone === 'danger').length;
    if (!offscreen && (critical || intelligence.length)) {
      const shortcuts = h('div', { class: 'overview-shortcuts' });
      if (critical) {
        const heading = highlights.querySelector('h3');
        heading.tabIndex = -1;
        shortcuts.append(h('button', { class: 'overview-jump', type: 'button', onclick: () => {
          heading.focus({ preventScroll: true });
          highlights.scrollIntoView({ block: 'start' });
        } }, h('b', null, raw(num(critical))), critical === 1 ? 'Crítico' : 'Críticos', h('span', null, 'Pontos de atenção')));
      }
      if (intelligence.length) shortcuts.append(h('nav', { class: 'overview-intelligence', 'aria-label': t('Segurança e IA') },
        ...intelligence.map(([view, ic, label]) => h('button', { type: 'button', onclick: () => App.go(view) },
          icon(ic), h('span', null, label), locked.includes(view) ? h('small', null, icon('lock2'), 'Requer novas permissões') : null,
          h('span', { class: 'focus-go', 'aria-hidden': 'true' })))));
      box.append(shortcuts);
    }
    box.append(overviewCharts(c, licenses, sources, go, p.securityDefaults), h('div', { class: 'overview-lead' }, highlights, security));

    const sourceNames = { organization: 'Organização', directory: 'Diretório Microsoft Entra', ca: 'Acesso Condicional', intune: 'Intune', licenses: 'Licenças' };
    const statuses = { ok: 'Consultado', partial: 'Parcial', unavailable: 'Indisponível' };
    const sourceRows = Object.entries(sources).filter(([id]) => sourceNames[id]).map(([id, info]) => {
      const state = info?.status === 'ok' || info?.status === 'partial' ? info.status : 'unavailable';
      return { source: t(sourceNames[id]), state, status: t(statuses[state]), checked: info?.checked_at };
    });
    let consulted = null;
    if (sourceRows.length) {
      consulted = h('section', { class: 'panel overview-sources' }, h('h3', null, 'Fontes e horários de consulta'),
        h('ul', null, ...sourceRows.map((row) => h('li', null, h('strong', null, raw(row.source)), h('span', { class: 'source-' + row.state }, raw(row.status)), h('time', { datetime: row.checked }, raw(fmtDate(row.checked)))))));
      TABLE_DATA.set(consulted, { sheet: t('Fontes da visão geral'), title: t('Fontes e horários de consulta'), name: 'fontes', rows: sourceRows, columns: [
        { key: 'source', label: 'Fonte' }, { key: 'status', label: 'Estado' }, { key: 'checked', label: 'Consultado em' }] });
    }
    box.append(h('div', { class: 'overview-facts' },
      h('section', { class: 'panel' }, h('h3', null, 'Organização'), kv([['Nome', own(o.name)], ['Tenant ID', h('span', { class: 'mono-val' }, own(o.id))], ['País', own(o.country)], ['Criado em', fmtDay(o.created)], ['Tipo', own(o.tenantType)], ['Sincronização AD', o.adSync == null ? '—' : o.adSync ? t('Sim — último sync {s}', { s: fmtDate(o.adLastSync) }) : t('Não (cloud-only)')]])),
      h('section', { class: 'panel' }, h('h3', null, 'Domínios verificados'), p.domains?.length ? h('ul', { class: 'list' }, ...p.domains.map((d) => h('li', null, raw(d.name), d.default ? ' ' : '', d.default ? badge('padrão', 'info') : null, d.type === 'Federated' ? ' ' : '', d.type === 'Federated' ? badge('Federado', 'info') : null))) : h('p', { class: 'muted' }, sources.organization?.status === 'ok' ? 'Nenhum domínio foi retornado.' : 'Indisponível.')),
      consulted),
      h('section', { class: 'panel' }, h('h3', null, 'Licenças'), DataTable({ rows: licenses, name: 'licencas-visao-geral', sheet: 'Produtos do tenant', compact: true,
        emptyText: sources.licenses?.status === 'unavailable' ? 'Indisponível.' : 'Nenhum produto foi retornado.', columns: [
          { key: 'sku', label: 'Produto', wrap: true, render: l => h('div', null, product(l.sku, l.part), licenseType(l) ? badge(...licenseType(l)) : null, licenseState(l) ? badge(...licenseState(l)) : null) },
          { key: 'kind', label: 'Tipo', exportOnly: true, export: l => (licenseType(l) || KIND[l.kind || 'paid'] || [l.kind])[0] },
          { key: 'status', label: 'Status', exportOnly: true, export: l => (licenseState(l) || [l.status === 'Enabled' ? 'Ativa' : null])[0] },
          { key: 'part', label: 'SKU', exportOnly: true }, { key: 'consumed', label: 'Atribuídas', render: l => (overviewNumber(l.consumed) ? num(l.consumed) : '—') }, { key: 'enabled', label: 'Habilitadas', render: l => (overviewNumber(l.enabled) ? num(l.enabled) : '—') },
          { key: 'occupancy', label: 'Atribuição (%)', render: l => seatKind(l) && overviewNumber(l.consumed) && l.enabled > 0
            ? meter(Math.round(100 * l.consumed / l.enabled), l.consumed > l.enabled ? 'danger' : l.consumed / l.enabled >= 0.95 ? 'warn' : 'ok') : '—',
            sortValue: l => (seatKind(l) && overviewNumber(l.consumed) && l.enabled > 0 ? l.consumed / l.enabled : null),
            export: l => seatKind(l) && overviewNumber(l.consumed) && l.enabled > 0 ? Math.round(100 * l.consumed / l.enabled) : null }
        ] })));
    return box;
  }, { subtitle: 'Identidades, licenças e dispositivos da sua organização.', icon: 'home',
    tools: offscreen ? null : h('button', { class: 'btn sm primary', type: 'button', onclick: executiveDialog, title: t('Excel pronto para a diretoria: indicadores, gráficos, destaques e planilhas com filtros de cada área — montado no seu navegador.') }, icon('sheet'), 'Gerar Excel executivo'),
    ring: (p) => {
      if (p.sources?.licenses && p.sources.licenses.status !== 'ok') return null;
      const products = (p.licenses || []).filter(seatKind);
      if (products.some(l => !overviewNumber(l.enabled) || !overviewNumber(l.consumed))) return null;
      const paid = products.filter(l => l.enabled > 0 || l.consumed > 0);
      const used = paid.reduce((a, l) => a + (l.consumed || 0), 0), bought = paid.reduce((a, l) => a + (l.enabled || 0), 0), pc = pctOf(used, bought);
      return bought ? { pct: pc, pctText: fmtPct(pc), label: 'Licenças atribuídas', caption: t('{a} atribuídas de {b} habilitadas', { a: num(used), b: num(bought) }), tone: pc > 100 ? 'danger' : pc >= 95 ? 'warn' : 'info' } : null;
    } }); };
});
