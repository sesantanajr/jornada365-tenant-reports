/* Tenant Jornada365 — Microsoft Secure Score and the Identity Score with its history.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const {
    api, App, badge, BAR_DATA, CFG, DataTable, fmtDay, fmtPct, h, J, kpis, kv, modal, num, pctOf, raw, rememberIdentityScore, renderShell,
    reportPanel, t, toast, toneFor, views, vizCard,
  } = P;

  /* Secure Score */
  // What Microsoft writes in userImpact of a control; any other text is shown as it came.
  const USER_IMPACT = { low: 'Baixo', moderate: 'Moderado', high: 'Alto' };
  const userImpact = (r) => USER_IMPACT[String(r.userImpact).toLowerCase()] || r.userImpact;
  function scoreHistory(days) {
    const chart = h('div', { class: 'score-days' });
    const items = [];
    const line = days.map((day) => ({ date: String(day.date).slice(0, 10), score: pctOf(day.current, day.max) })).filter((point) => point.score != null)
      .map((point) => ({ date: point.date, score: Math.round(point.score * 10) / 10 }));
    const dates = new Intl.DateTimeFormat(CFG.intl || 'pt-BR', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const dayLabel = (day) => { const date = new Date(day.date); return Number.isFinite(date.getTime()) ? dates.format(date) : '—'; };
    // The Excel file gets every day that the line draws; the bars below are the last eight.
    for (const day of days.slice(-90)) {
      const value = pctOf(day.current, day.max);
      items.push([dayLabel(day), value == null ? null : Math.round(value * 10) / 10]);
    }
    for (const day of days.slice(-8)) {
      const value = pctOf(day.current, day.max);
      const label = dayLabel(day);
      const points = t('{a} de {b} pontos', { a: num(day.current), b: num(day.max) });
      chart.append(h('div', { class: 'score-day', title: label + ' · ' + points },
        h('strong', null, raw(fmtPct(value))),
        h('span', { class: 'score-track', 'aria-hidden': 'true' }, value == null ? null : h('i', { style: 'height:' + Math.max(0, Math.min(value, 100)) + '%' })),
        h('span', null, raw(label))));
    }
    // The line shows every measurement and a scale; the bars stay for a page without the pack of screens.
    if (P.trend && line.length > 1) {
      return vizCard('Evolução da pontuação', P.trend('Evolução da pontuação', line.slice(-90), [['score', 'Microsoft Secure Score', '']],
        { zoom: true, wide: true, fmt: (value) => fmtPct(value), legend: 'last', kind: 'scoreHistory', items }));
    }
    BAR_DATA.set(chart, { items, total: null, opts: { kind: 'scoreHistory' } });
    return vizCard('Evolução da pontuação', chart);
  }

  views.securescore = () => reportPanel('securescore', {}, 'Microsoft Secure Score', (p) => {
    const s = p.summary, box = h('div');
    box.append(kpis([
      { label: 'Pontos', value: s.current === null || s.current === undefined ? null : Math.round(s.current) }, { label: 'Pontuação máxima', value: s.max === null || s.max === undefined ? null : Math.round(s.max) },
      { label: 'Usuários ativos', value: s.activeUsers }, { label: 'Controles avaliados', value: s.controls },
      { label: 'Ganho possível', value: (p.rows || []).reduce((a, r) => a + (r.gap > 0 ? r.gap : 0), 0), some: 'warn' },
    ]));
    // Microsoft closes one measurement a day, in UTC: the day shown here is the last day of the chart below.
    box.append(h('p', { class: 'muted small' }, t('Medido em {s} (UTC).', { s: fmtDay(scoreUtcDay(s.date)) })));
    if (p.trend?.length > 1) box.append(scoreHistory(p.trend));
    box.append(h('h3', null, 'Controles (maior ganho primeiro)'));
    box.append(DataTable({ rows: p.rows, name: 'secure-score', onRowClick: (r) => modal(r.name, kv([['Categoria', r.category], ['Pontuação', raw(num(r.score) + ' / ' + num(r.max))], ['% implementado', r.implemented === null ? '—' : r.implemented + '%'], ['Estado', r.state], ['Impacto no usuário', userImpact(r)], ['Remediação', raw(r.remediation || '—')]])), columns: [
      { key: 'name', label: 'Controle', wrap: true }, { key: 'category', label: 'Categoria' }, { key: 'score', label: 'Pontos', render: (r) => `${num(r.score)}/${num(r.max)}`, export: (r) => r.score }, { key: 'max', label: 'Pontos máximos', exportOnly: true }, { key: 'implemented', label: '% impl.', render: (r) => r.implemented === null ? '—' : badge(r.implemented + '%', r.implemented >= 100 ? 'ok' : (r.implemented > 0 ? 'warn' : 'danger')) }, { key: 'gap', label: 'Ganho possível', render: (r) => r.gap > 0 ? badge('+' + num(r.gap), 'warn') : '—' }, { key: 'userImpact', label: 'Impacto', value: userImpact },
      { key: 'state', label: 'Estado', exportOnly: true }, { key: 'description', label: 'Descrição', exportOnly: true }, { key: 'remediation', label: 'Remediação', exportOnly: true },
    ], filters: [{ id: 'gap', label: 'Com ganho', fn: (r) => r.gap > 0 }, { id: 'identity', label: 'Identidade', fn: (r) => /identity/i.test(r.category) }] }));
    return box;
  }, { subtitle: 'Compare a pontuação de segurança com o máximo disponível e identifique os controles que oferecem o maior ganho potencial.', graphSource: '/security/secureScores /security/secureScoreControlProfiles', ring: (p) => {
    const s = p.summary;
    return s.percent === null || s.percent === undefined ? null : { pct: s.percent, label: 'Microsoft Secure Score', caption: t('{a} de {b} pontos', { a: num(Math.round(s.current)), b: num(Math.round(s.max)) }), tone: toneFor(s.percent, 70, 50) };
  } });
  const entraScoreLink = (style) => h('a', { class: style, href: 'https://entra.microsoft.com/#view/Microsoft_AAD_IAM/SecurityMenuBlade/~/IdentitySecureScore', target: '_blank', rel: 'noopener noreferrer' }, 'Abrir pontuação no Microsoft Entra');

  function identityScoreAccess(moduleOff, permissions) {
    const actions = h('div', { class: 'actions' });
    const box = h('section', { class: 'panel' }, h('h2', null, 'Microsoft Entra Identity Score'));
    const copyLink = (url, label) => h('button', { class: 'btn sm', type: 'button', onclick: (e) => J.copyText(url, e.currentTarget) }, label);
    if (moduleOff) {
      box.append(h('h3', null, 'Módulo desativado no WordPress'), h('p', null, 'O administrador do WordPress pode marcar Identity Score (Microsoft Entra) em Configurações → Módulos de relatório e salvar. Depois, um administrador do tenant aprova a leitura das recomendações.'));
      if (CFG.modulesUrl) actions.append(CFG.canManageModules ? h('a', { class: 'btn primary sm', href: CFG.modulesUrl, target: '_blank', rel: 'noopener' }, 'Abrir módulos no WordPress') : copyLink(CFG.modulesUrl, 'Copiar link para o administrador do WordPress'));
    } else {
      const perTenant = (permissions.mode || CFG.tenancy) === 'per_tenant';
      const can = App.me.user?.can || {};
      box.append(h('h3', null, 'Aprovação pendente no tenant'), h('p', null, 'A leitura das pontuações e recomendações de identidade requer a permissão DirectoryRecommendations.Read.All.'));
      box.append(h('p', null, perTenant ? 'Um administrador autorizado do tenant pode atualizar o aplicativo e aprovar a permissão na Microsoft.' : 'O operador do portal atualiza o registro do aplicativo no Assistente do WordPress. Depois, um Global Administrator ou Privileged Role Administrator aprova a permissão para este tenant.'));
      if (!perTenant && CFG.setup?.can && window.J365Landing?.openSetup) actions.append(h('button', { class: 'btn sm', type: 'button', onclick: () => window.J365Landing.openSetup() }, 'Abrir assistente do aplicativo'));
      if (permissions.approveUrl) {
        if (perTenant ? can.updateTenantApp : can.manageAccess) actions.append(h('a', { class: 'btn primary sm', href: permissions.approveUrl, onclick: rememberIdentityScore }, perTenant ? 'Atualizar o aplicativo' : 'Aprovar agora'));
        actions.append(copyLink(permissions.approveUrl, 'Copiar link para o administrador'));
      }
    }
    actions.append(entraScoreLink('btn sm'), h('button', { class: 'btn sm', type: 'button', onclick: () => renderShell() }, 'Verificar acesso novamente'));
    box.append(actions);
    return box;
  }
  views.identityscore = () => {
    const moduleOff = !(App.me.reports || []).includes('identityscore'), permissions = App.me.permissions || {};
    if (moduleOff || (permissions.blocked || []).includes('identityscore')) return identityScoreAccess(moduleOff, permissions);
    return identityScoreReport();
  };
  const scoreStamp = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/.test(value)) return '';
    const calendar = new Date(value.slice(0, 10) + 'T00:00:00Z'), actual = new Date(value);
    return Number.isFinite(+actual) && Number.isFinite(+calendar) && calendar.toISOString().slice(0, 10) === value.slice(0, 10) ? actual.toISOString() : '';
  };
  const scorePercent = (d) => d && Number.isSafeInteger(d.current) && Number.isSafeInteger(d.max) && d.current >= 0 && d.max > 0 && d.current <= d.max ? 100 * d.current / d.max : null;
  const scorePercentText = (n) => n == null ? '—' : Number(n.toFixed(2)).toLocaleString(CFG.intl || 'pt-BR') + '%';
  const scoreUtcDay = (value) => scoreStamp(value).slice(0, 10);

  function scoreCalendar(graph, archive, end, months, stored = []) {
    const bins = new Map(), start = new Date(end.slice(0, 7) + '-01T00:00:00Z'), now = new Date().toISOString();
    start.setUTCMonth(start.getUTCMonth() - months + 1);
    for (let i = 0; i < months; ++i) {
      const month = start.toISOString().slice(0, 7);
      bins.set(month, { month, date: '', current: null, max: null, percent: null, source: '', samples: 0 });
      start.setUTCMonth(start.getUTCMonth() + 1);
    }
    // Each archived monthly closing is just one observed day. Never interpolate a missing day.
    const byDay = new Map();
    const sources = [];
    for (const [source, rows] of [['Arquivo local', archive], ['Histórico do portal', stored], ['Microsoft Graph', graph]]) {
      const dates = new Set();
      for (const item of rows) {
        const date = scoreStamp(item.date), day = date.slice(0, 10);
        if (!bins.has(day.slice(0, 7)) || day > end || date > now) continue;
        const percent = scorePercent(item), prior = byDay.get(day);
        if (percent != null) dates.add(day);
        if (prior?.source === 'Histórico do portal' && source === 'Microsoft Graph' && prior.percent != null && prior.date > date) continue;
        if (prior && (prior.percent != null && percent == null || (prior.percent == null) === (percent == null) && prior.source === source && prior.date >= date)) continue;
        byDay.set(day, { date, current: item.current, max: item.max, percent, source });
      }
      const ordered = [...dates].sort();
      sources.push({ source, days: dates.size, observed: new Set(ordered.map(d => d.slice(0, 7))).size,
        first: ordered[0] || '', last: ordered.at(-1) || '' });
    }
    const daily = [...byDay.values()].sort((a, b) => b.date.localeCompare(a.date));
    for (const day of daily) {
      if (day.percent == null) continue;
      const month = bins.get(day.date.slice(0, 7));
      if (!month.samples) Object.assign(month, day);
      month.samples++;
    }
    const calendar = [...bins.values()];
    for (const source of sources) source.closings = calendar.filter(row => row.source === source.source).length;
    return { daily, months: calendar, sources: sources.reverse() };
  }

  // A month is kept and exported as "2026-09"; the screen names it in the language of the person.
  const monthFormat = () => new Intl.DateTimeFormat(CFG.intl || 'pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const monthName = (month, format) => format.format(new Date(month + '-01T00:00:00Z'));

  function monthlyScoreChart(months) {
    // Four months fit as cards. A year or two would be a wall of them: one bar a month, like the days of the Secure Score.
    const bars = months.length > 4;
    const chart = h('div', { class: bars ? 'score-days' : 'score-days score-months' });
    const intl = monthFormat();
    const short = new Intl.DateTimeFormat(CFG.intl || 'pt-BR', { month: '2-digit', year: '2-digit', timeZone: 'UTC' });
    for (const row of months) {
      const first = new Date(row.month + '-01T00:00:00Z'), month = intl.format(first);
      const measured = row.percent != null;
      const points = measured ? t('{a} de {b} pontos', { a: num(row.current), b: num(row.max) }) : t('Mês sem medição');
      if (bars) {
        chart.append(h('div', { class: 'score-day', title: month + ' · ' + (measured ? scorePercentText(row.percent) + ' · ' : '') + points },
          h('strong', null, raw(fmtPct(row.percent))),
          h('span', { class: 'score-track', 'aria-hidden': 'true' }, measured ? h('i', { style: 'height:' + row.percent + '%' }) : null),
          h('time', { datetime: row.month }, raw(short.format(first)))));
        continue;
      }
      chart.append(h('div', { class: 'score-month' },
        h('time', { datetime: row.month }, raw(month)), h('strong', null, raw(scorePercentText(row.percent))),
        h('span', { class: 'score-month-track', 'aria-hidden': 'true' }, measured ? h('i', { style: 'width:' + row.percent + '%' }) : null),
        h('span', { class: 'score-month-points' }, raw(points))));
    }
    BAR_DATA.set(chart, { items: months.map((row) => [row.month, row.percent == null ? null : Number(row.percent.toFixed(2))]), total: null, opts: { kind: 'monthlyScore' } });
    const card = vizCard('Evolução mensal do Identity Score', chart);
    card.classList.add('score-history-card');
    return card;
  }

  function scoreArchiveControls(tenantId, graph, end, refresh, stored) {
    const format = 'j365.identity-score.v1', notice = h('p', { class: 'muted small', role: 'status' });
    const picker = h('input', { type: 'file', multiple: true, accept: '.json,.csv,application/json,text/csv', 'aria-label': 'Importar arquivo de histórico' });
    function checkTenant(id) {
      if (typeof id !== 'string' || id.toLowerCase() !== tenantId) throw new Error('Este arquivo pertence a outro tenant.');
    }
    function csvDays(source) {
      const lines = source.trim().split(/\r?\n/);
      if (lines.length < 2 || lines.length > 1001) throw new Error('Arquivo de histórico inválido.');
      const separator = lines[0].includes(';') ? ';' : ',';
      // These four identity, date and integer fields never contain a delimiter or a newline.
      const fields = line => line.split(separator).map(s => s.trim().replace(/^"([^"]*)"$/, '$1'));
      const header = fields(lines.shift());
      const expected = ['tenantId', 'createDateTime', 'tenantScore', 'tenantMaxScore'];
      if (header.length !== 4 || !expected.every(key => header.includes(key))) throw new Error('Cabeçalho CSV de pontuação inválido.');
      return lines.map(line => {
        const values = fields(line);
        if (values.length !== 4) throw new Error('Arquivo de histórico inválido.');
        const [id, date, current, max] = expected.map(key => values[header.indexOf(key)]);
        checkTenant(id);
        if (!/^\d+$/.test(current) || !/^\d+$/.test(max)) throw new Error('Arquivo de histórico inválido.');
        return { date, current: Number(current), max: Number(max) };
      });
    }
    async function read(file) {
      if (file.size > 1024 * 1024) throw new Error('Arquivo de histórico inválido.');
      const source = (await file.text()).replace(/^\uFEFF/, '');
      let observations;
      if (/\.csv$/i.test(file.name)) observations = csvDays(source);
      else {
        const data = JSON.parse(source);
        if (data?.format !== format || !Array.isArray(data.observations) || data.observations.length > 1000) throw new Error('Arquivo de histórico inválido.');
        checkTenant(data.tenantId);
        observations = data.observations;
      }
      return observations.map((d) => {
        const date = scoreStamp(d?.date);
        if (!date || date > new Date().toISOString() || date.slice(0, 10) > end || scorePercent(d) == null) throw new Error('Arquivo de histórico inválido.');
        return { date, current: d.current, max: d.max };
      });
    }
    picker.onchange = async () => {
      const files = Array.from(picker.files || []);
      if (!files.length) return;
      try {
        if (files.length > 24 || files.reduce((total, f) => total + f.size, 0) > 4 * 1024 * 1024) throw new Error('Selecione até 24 arquivos por vez, somando até 4 MB.');
        const imported = [];
        for (const file of files) imported.push(...await read(file));
        const previous = App.params.identityArchive?.tenantId === tenantId ? App.params.identityArchive.days : [];
        const days = scoreCalendar([], [...previous, ...imported], end, 24).daily;
        App.params.identityArchive = { tenantId, days };
        refresh();
        notice.textContent = t('{n} dia(s) no arquivo local desta aba.', { n: num(days.length) });
      } catch (err) { notice.textContent = t(err instanceof SyntaxError ? 'Arquivo de histórico inválido.' : err.message); }
      picker.value = '';
    };
    const save = () => {
      const archive = App.params.identityArchive?.tenantId === tenantId ? App.params.identityArchive.days : [];
      const observations = scoreCalendar(graph, archive, end, 24, stored).daily.filter((row) => row.percent != null).map(({ date, current, max }) => ({ date, current, max }));
      if (!observations.length) { notice.textContent = t('Nenhuma medição válida para salvar.'); return; }
      const url = URL.createObjectURL(new Blob([JSON.stringify({ format, tenantId, observations }, null, 2)], { type: 'application/json' }));
      const a = h('a', { href: url, download: 'identity-score-' + end + '.json' });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    return h('details', { class: 'score-archive' }, h('summary', null, 'Histórico em arquivo local'), h('p', null, 'Importe arquivos JSON do portal ou medições anteriores em CSV. Cada linha do CSV deve conter o ID deste tenant, a data e os pontos medidos.'),
      h('code', null, raw('tenantId,createDateTime,tenantScore,tenantMaxScore')),
      h('div', { class: 'actions' }, h('button', { class: 'btn sm', type: 'button', onclick: save }, 'Salvar histórico em JSON'), h('label', null, h('span', null, 'Importar arquivo de histórico'), picker)), notice);
  }

  function scoreTrackingControls(initial, changed) {
    const summary = h('summary'), content = h('div'), notice = h('p', { class: 'muted small', role: 'status' });
    const details = h('details', { class: 'score-archive' }, summary, content, notice);
    const path = 'tenant/identity-score-history';
    let status = initial;
    function paint() {
      summary.textContent = t(status ? (status.enabled ? 'Histórico do portal · ativado' : 'Histórico do portal · desativado') : 'Histórico do portal');
      content.replaceChildren(h('p', null, 'Com autorização do tenant, o WordPress guarda a última medição válida de cada mês UTC por até 24 meses. A coleta ocorre ao gerar este relatório. Meses sem observação ficam em branco.'));
      if (!status) return;
      if (status.enabled) {
        content.append(h('p', { class: 'muted small' }, status.collectedAt ? raw(t('Última consulta ao Graph: {date} UTC.', { date: status.collectedAt.slice(0, 19).replace('T', ' ') })) : 'Aguardando a primeira consulta ao Graph.'));
      }
      if (status.scheduled) {
        const scheduleText = { waiting: 'Coleta diária aguardando o WP-Cron.', complete: 'Última coleta diária concluída.',
          empty: 'A última coleta diária não encontrou medições válidas.',
          paging: 'O WP-Cron está lendo as próximas páginas do Graph.', retry: 'O portal tentará a coleta diária novamente.',
          access: 'O Graph recusou a coleta diária. Verifique a permissão de aplicativo no tenant.' };
        content.append(h('p', { class: 'small' }, scheduleText[status.scheduleState] || 'Coleta diária aguardando o WP-Cron.'));
      }
      if (!App.me.user?.can?.manageAccess) {
        content.append(h('p', { class: 'muted small' }, 'O administrador global ou de funções privilegiadas do tenant pode alterar o histórico.'));
        return;
      }
      const button = h('button', { class: 'btn sm', type: 'button' }, status.enabled ? 'Desativar e apagar histórico' : 'Ativar histórico neste tenant');
      button.onclick = async () => {
        const enabled = !status.enabled;
        if (!enabled && !window.confirm(t('Apagar todos os fechamentos mensais deste tenant e interromper a coleta no portal?'))) return;
        button.disabled = true;
        try {
          status = await api(path, { method: 'PATCH', body: { enabled } });
          delete App.cache['identityscore{}'];
          paint();
          notice.textContent = t(enabled ? 'Histórico ativado. A próxima consulta ao Graph salvará os fechamentos disponíveis.' : 'Histórico apagado. A coleta foi desativada.');
          // The report draws itself again and this notice goes with the old screen: say it where it stays.
          if (changed) { toast(notice.textContent, 'ok', 7000); changed(status); }
        } catch (err) { notice.textContent = t(err.message); }
        finally { button.disabled = false; }
      };
      content.append(button);
      if (status.enabled && (status.scheduleAvailable || status.scheduled)) {
        const scheduler = h('button', { type: 'button', class: 'btn sm' }, status.scheduled ? 'Pausar coleta diária' : 'Autorizar coleta diária');
        scheduler.onclick = async () => {
          scheduler.disabled = true;
          try {
            const updated = await api(path, { method: 'PATCH', body: { scheduled: !status.scheduled } });
            status = { ...status, ...updated };
            const existing = App.cache['identityscore{}']?.tracking;
            if (existing) Object.assign(existing, updated);
            notice.textContent = '';
            paint();
          } catch (err) { notice.textContent = t(err.message); }
          finally { scheduler.disabled = false; }
        };
        content.append(h('p', { class: 'muted small' }, 'A coleta diária usa o aplicativo já autorizado neste tenant. O WordPress consulta o Graph pelo WP-Cron mesmo sem usuários conectados.'), scheduler);
      }
    }
    if (!initial) details.ontoggle = async () => {
      if (!details.open || status) return;
      try { status = await api(path); paint(); notice.textContent = ''; }
      catch (err) { notice.textContent = t(err.message); }
    };
    paint();
    return details;
  }

  const identityScoreReport = () => reportPanel('identityscore', {}, 'Microsoft Entra Identity Score', (p, ctx) => {
    const box = h('div'), body = h('div', { class: 'rp-flow' }), dailyTable = h('div'), tenantId = String(App.me.tenant.id || '').toLowerCase();
    const end = scoreUtcDay(p._meta?.generated_at) || new Date().toISOString().slice(0, 10);
    const monthTitle = 'Fechamento mensal', title = 'Mês (UTC)', scoreTitle = 'Identity Score (%)';
    const columns = [
      { key: 'date', label: 'Data da medição (UTC)', render: (r) => fmtDay(r.date.slice(0, 10)), export: (r) => r.date.slice(0, 10) },
      { key: 'current', label: 'Pontos' }, { key: 'max', label: 'Pontuação máxima' },
      { key: 'percent', label: scoreTitle, render: (r) => scorePercentText(r.percent) },
      { key: 'source', label: 'Origem da medição', value: (r) => r.source ? t(r.source) : '' },
    ];
    const archivePanel = tenantId ? scoreArchiveControls(tenantId, p.history || [], end, draw, p.tracking?.months || []) : null;
    const sourceTable = h('div');
    // The portal keeps up to 24 monthly closings and a file can bring as many: the period chooses how far
    // back the screen goes, over what this report already holds. No new call to Microsoft.
    const PERIODS = [4, 12, 24];
    const period = () => (PERIODS.includes(App.params.identityMonths) ? App.params.identityMonths : PERIODS[0]);
    const picks = PERIODS.map((n) => h('button', { type: 'button', class: 'seg', 'aria-pressed': 'false', onclick: () => { App.params.identityMonths = n; draw(); } }, h('span', null, t('{n} meses', { n })), h('span', { class: 'chip-n' })));
    const periods = h('div', { class: 'segbar', role: 'group', 'aria-label': 'Período' }, h('span', { class: 'seg-label' }, 'Período'), ...picks);
    function draw() {
      const archive = App.params.identityArchive?.tenantId === tenantId ? App.params.identityArchive.days : [];
      const calendar = (months) => scoreCalendar(p.history || [], archive, end, months, p.tracking?.months || []);
      const info = calendar(period());
      // Each choice says how many of its months have a measurement, before it is chosen.
      PERIODS.forEach((n, i) => {
        const on = n === period(), measured = (on ? info : calendar(n)).months.filter((m) => m.samples > 0).length;
        picks[i].classList.toggle('on', on);
        picks[i].setAttribute('aria-pressed', on ? 'true' : 'false');
        picks[i].setAttribute('title', t('{n} de {m} meses com medição válida.', { n: measured, m: n }));
        picks[i].lastChild.textContent = num(measured);
      });
      const count = info.months.length;
      const covered = info.months.filter((m) => m.samples > 0), latest = covered.at(-1);
      const coverage = t('{n} de {m} meses com medição válida.', { n: covered.length, m: count });
      body.replaceChildren(kpis([
        { label: 'Pontos', value: latest?.current }, { label: 'Pontuação máxima', value: latest?.max },
        { label: 'Recomendações', value: p._meta?.recommendationsPartial ? null : p.rows.length }, { label: 'Meses com medição', value: covered.length, of: count, ofText: '{p} do período' },
      ]));
      const origin = latest && latest.source !== 'Microsoft Graph' ? ' · ' + t(latest.source) : '';
      ctx.setRing(latest ? { pct: latest.percent, pctText: scorePercentText(latest.percent), label: 'Identity Score', caption: t('{a} de {b} pontos', { a: num(latest.current), b: num(latest.max) }) + ' · ' + fmtDay(latest.date.slice(0, 10)) + ' UTC' + origin, tone: toneFor(latest.percent, 70, 50) } : null);
      const named = monthFormat();
      const scope = t('Janela de {start} a {end} (UTC).', { start: monthName(info.months[0].month, named), end: monthName(info.months.at(-1).month, named) });
      const direct = info.sources[0];
      const observed = direct.days ? t('Medições do Graph de {start} a {end} (UTC).', { start: fmtDay(direct.first), end: fmtDay(direct.last) }) : t('A consulta ao Graph não retornou uma medição válida nesse período.');
      body.append(monthlyScoreChart(info.months), h('p', { class: 'score-coverage muted small' }, raw(scope + ' ' + coverage)));
      body.append(h('h3', null, monthTitle), DataTable({ rows: [...info.months].reverse(), name: 'identity-score-monthly', sheet: monthTitle, columns: [{ key: 'month', label: title, render: (r) => h('time', { datetime: r.month }, raw(monthName(r.month, named))) }, ...columns, { key: 'samples', label: 'Dias com medição' }] }));
      const coverageColumns = [{ key: 'source', label: 'Origem da medição', value: r => t(r.source) },
        { key: 'first', label: 'Primeira medição (UTC)', render: r => fmtDay(r.first) }, { key: 'last', label: 'Última medição (UTC)', render: r => fmtDay(r.last) },
        { key: 'days', label: 'Dias com medição' }, { key: 'observed', label: 'Meses observados' }, { key: 'closings', label: 'Fechamentos usados' }];
      sourceTable.replaceChildren(h('p', { class: 'muted small' }, raw(observed)), DataTable({ rows: info.sources, sheet: 'Cobertura por origem', name: 'identity-score-sources', columns: coverageColumns }));
      dailyTable.replaceChildren(DataTable({ rows: info.daily, name: 'identity-score-history', sheet: 'Histórico da pontuação', columns }));
    }
    // The two places a longer history comes from stay in sight, next to the period that needs them.
    box.append(periods, body, h('details', { class: 'score-archive' }, h('summary', null, 'Cobertura por origem'), sourceTable));
    if (tenantId) {
      const history = scoreTrackingControls(p.tracking, () => { App.params.identityHistory = true; App.go('identityscore', true); });
      // The report draws itself again when the history is turned on or off, and shows the section it was done in.
      if (App.params.identityHistory) {
        App.params.identityHistory = false;
        history.open = true;
        setTimeout(() => { if (history.isConnected) { history.scrollIntoView({ block: 'center' }); history.firstChild.focus({ preventScroll: true }); } });
      }
      box.append(archivePanel, history);
    }
    draw();
    const status = { active: 'Ativa', completedBySystem: 'Concluído pelo sistema', completedByUser: 'Concluído pelo usuário', dismissed: 'Descartada', postponed: 'Adiada', riskAccepted: 'Risco aceito', planned: 'Planejada', thirdParty: 'Resolvido por terceiro', alternateMitigation: 'Mitigação alternativa' };
    const priority = { high: 'Alta', medium: 'Média', low: 'Baixa' };
    box.append(h('h3', null, 'Recomendações de identidade'), DataTable({
      rows: p.rows, name: 'identity-recommendations', sheet: 'Recomendações de identidade',
      columns: [
        { key: 'name', label: 'Recomendação', wrap: true }, { key: 'status', label: 'Estado', value: (r) => t(status[r.status] || r.status) },
        { key: 'priority', label: 'Prioridade', value: (r) => t(priority[r.priority] || r.priority) }, { key: 'current', label: 'Pontos', render: (r) => num(r.current) }, { key: 'max', label: 'Pontos máximos', render: (r) => num(r.max) },
        { key: 'gap', label: 'Ganho possível', render: (r) => num(r.gap) }, { key: 'checked', label: 'Última avaliação (UTC)', render: (r) => fmtDay(scoreUtcDay(r.checked)), export: (r) => scoreUtcDay(r.checked) },
        { key: 'modified', label: 'Estado atualizado (UTC)', render: (r) => fmtDay(scoreUtcDay(r.modified)), export: (r) => scoreUtcDay(r.modified) },
      ], filters: [{ id: 'active', label: 'Ativas', fn: (r) => r.status === 'active' }, { id: 'gap', label: 'Com ganho', fn: (r) => r.gap > 0 }],
    }));
    box.append(h('details', { class: 'score-archive' }, h('summary', null, 'Histórico da pontuação'), dailyTable));
    return box;
  }, { subtitle: 'Consulte a última medição de cada mês, em 4, 12 ou 24 meses, e as recomendações do Microsoft Entra.', tools: entraScoreLink('btn sm glass') });

  /* What other packs use from this one. */
  Object.assign(P, { scoreTrackingControls });
});
