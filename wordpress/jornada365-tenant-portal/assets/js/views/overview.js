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
  function overviewCharts(counts, licenses, sources, go) {
    const empty = (text) => h('p', { class: 'overview-empty' }, text);
    const users = overviewNumber(counts.users) ? counts.users : null;
    const members = users !== null && overviewNumber(counts.guests) && counts.guests <= users ? users - counts.guests : null;
    const accounts = barList([
      ['Membros', members, go('identity', 'members')], ['Convidados', counts.guests, go('identity', 'guests')], ['Contas desabilitadas', counts.disabled, go('identity', 'disabled'), 'muted'],
    ], users || 0, { every: true });

    // A state Microsoft adds later, or one that was not read, is the rest of the total: never a part that is missing.
    const states = [['Ativas', counts.caEnabled, go('ca', 'enabled'), 'ok'], ['Somente relatório', counts.caReportOnly, go('ca', 'report'), 'warn']];
    if (overviewNumber(counts.caDisabled)) states.push(['Desativadas', counts.caDisabled, go('ca', 'disabled'), 'muted']);
    const rest = [counts.caTotal, ...states.map(([, n]) => n)].every(overviewNumber) ? states.reduce((left, [, n]) => left - n, counts.caTotal) : null;
    if (rest > 0) states.push(['Outros estados', rest, null, 'info']);
    const policies = rest === null || rest < 0 ? empty('A distribuição por estado está indisponível nesta consulta.')
      : !counts.caTotal ? empty('Nenhuma política foi retornada pelo Acesso Condicional.')
        : donut(states, { centerLabel: t('políticas'), every: true });

    const seats = licenses.filter(seatKind);
    const ranked = seats.filter((l) => overviewNumber(l.consumed) && l.consumed > 0).sort((a, b) => b.consumed - a.consumed).slice(0, 5);
    const products = ranked.length ? barList(ranked.map((l) => [raw(l.sku || l.part), l.consumed, go('licensing', { key: 'part', value: l.part, label: l.sku || l.part })]), 0)
      : empty(sources.licenses?.status === 'unavailable' || seats.some((l) => !overviewNumber(l.consumed))
        ? 'As atribuições de licenças estão indisponíveis nesta consulta.' : licenses.some((l) => !seatKind(l) && l.consumed > 0)
          ? 'Só há licenças atribuídas de produtos que não contam como lugares: gratuitos, da organização, a classificar ou ignorados.' : 'Nenhuma atribuição de licença por usuário foi retornada.');
    return vizRow(
      vizCard('Contas no diretório', accounts, 'Parcela do total de contas. Uma conta desabilitada também é membro ou convidado.'),
      vizCard('Estado das políticas', policies, 'Políticas de Acesso Condicional.'),
      vizCard('Licenças mais atribuídas', products, 'Até cinco produtos. Os gratuitos com unidades ilimitadas ficam de fora.'));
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
    const notes = [];
    const paid = licenses.filter(l => seatKind(l) && overviewNumber(l.consumed) && overviewNumber(l.enabled));
    const syncTime = o.adSync && o.adLastSync ? new Date(o.adLastSync).getTime() : NaN;
    const hrs = Number.isFinite(syncTime) ? Math.max(0, Math.floor((Date.now() - syncTime) / 3600000)) : null;
    if (o.adSync) {
      if (hrs === null) notes.push(['warn', t('Sincronização com o AD habilitada, mas sem data da última sincronização.')]);
      else if (hrs >= 24) notes.push(['danger', t('Última sincronização do AD (Entra Connect / Cloud Sync) há {n} horas — verifique o servidor de sincronização.', { n: num(hrs) })]);
      else if (hrs >= 3) notes.push(['warn', t('Última sincronização do AD registrada há {n} horas. Confira o horário esperado no seu ambiente.', { n: num(hrs) })]);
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
      notes.push(['danger', t('O aplicativo do portal neste tenant tem itens que o portal não criou ({s}). Com eles, outra pessoa pode pedir acesso em nome do aplicativo. A atualização do aplicativo remove esses itens.', { s: strange.join('; ') }),
        update ? () => window.J365Landing.openConnect({ tenantId: App.me.tenant.id, update: true }) : go('appsec'), update ? 'Atualizar o aplicativo' : null]);
    }
    if (over.length) notes.push(['danger', t('Revise os produtos com mais atribuições que licenças habilitadas ({n}).', { n: over.length }), go('licensing')]);
    if (full.length) notes.push(['warn', t('Revise os produtos com pelo menos 95% das licenças atribuídas ({n}).', { n: full.length }), go('licensing')]);
    if (idle.length) notes.push(['warn', t('{n} licença(s) paga(s) sem nenhum usuário atribuído.', { n: idle.length }), go('licensing')]);
    // Some of them count as seats and some do not (Sku_Catalog::describe): the licensing report says which.
    const unclassified = licenses.filter((l) => l.unclassed ?? l.kind === 'review').length;
    if (unclassified) notes.push(['info', t('{n} produto(s) "A classificar". Veja no relatório de licenças como cada um entra nos totais.', { n: num(unclassified) }), go('licensing')]);
    const renewals = p.renewals || [];
    if (renewals.length) notes.push(['warn', t('{n} assinatura(s) ou avaliação(ões) chegam ao fim do período nos próximos 30 dias. A primeira é {s}, em {d} dia(s).', { n: num(renewals.length), s: renewals[0].name, d: num(renewals[0].days) }), go('licensing')]);
    if (unprotected) {
      const off = p.securityDefaults === false ? ' ' + t('Os padrões de segurança também estão desativados.') : ' ' + t('Confira os padrões de segurança e a estratégia de MFA do tenant.');
      notes.push(['danger', (c.caTotal === 0 ? t('O tenant não tem políticas de Acesso Condicional.')
        : t('Nenhuma política de Acesso Condicional está em vigor: {n} só registram o que fariam, sem exigir MFA nem bloquear acessos.', { n: num(c.caReportOnly) })) + off, go(c.caTotal === 0 ? 'authpolicies' : 'ca')]);
    } else if (c.caReportOnly) notes.push(['info', t('{n} política(s) em modo somente relatório. Revise os resultados da simulação antes de decidir pela ativação.', { n: c.caReportOnly }), go('ca')]);
    if (!notes.length) notes.push(['info', t('As contagens disponíveis não acionaram os critérios de atenção desta visão.')]);
    notes.sort((a, b) => SEVERITY[a[0]] - SEVERITY[b[0]]);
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
    if (intelligence.length && !offscreen) {
      box.append(h('nav', { class: 'overview-intelligence', 'aria-label': t('Segurança e IA') },
        ...intelligence.map(([view, ic, label]) => h('button', { type: 'button', onclick: () => App.go(view) },
          icon(ic), h('span', null, label), locked.includes(view) ? h('small', null, icon('lock2'), 'Requer novas permissões') : null,
          h('span', { class: 'focus-go', 'aria-hidden': 'true' })))));
    }
    box.append(numbers,
      h('div', { class: 'overview-lead' }, insightList(notes.map(([tone, text, go, label]) => ({ tone, text, act: go ? [label || 'Ver relatório', go] : null })), 'Pontos de atenção'), security),
      overviewCharts(c, licenses, sources, go));

    const sourceNames = { organization: 'Organização', directory: 'Diretório Microsoft Entra', ca: 'Acesso Condicional', intune: 'Intune', licenses: 'Licenças' };
    const statuses = { ok: 'Consultado', partial: 'Parcial', unavailable: 'Indisponível' };
    const sourceRows = Object.entries(sources).filter(([id]) => sourceNames[id]).map(([id, info]) => ({ source: t(sourceNames[id]), status: t(statuses[info.status] || 'Indisponível'), checked: info.checked_at }));
    let consulted = null;
    if (sourceRows.length) {
      consulted = h('section', { class: 'panel overview-sources' }, h('h3', null, 'Fontes e horários de consulta'),
        h('ul', null, ...sourceRows.map((row) => h('li', null, h('strong', null, raw(row.source)), h('span', null, raw(row.status)), h('time', { datetime: row.checked }, raw(fmtDate(row.checked)))))));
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
