/* Tenant Jornada365 — devices, device score, discovered and managed apps, and remote actions on devices.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const {
    actionDialog, Actions, alert, api, App, authorizeThen, badge, BAR_DATA, barList, bool, CFG, countBy, counting, DataTable, DEV_MAX, DEVICE_SCORE_METRICS, donut,
    fmtDate, fmtDay, h, haltNote, icon, insightList, isoDay, kpiGroups, kpis, kv, labelled, list, modal, num, own, pctOf, put, raw, reason, reportPanel, root, t, toast, toneFor, views,
    vizCard, vizRow, yesNo,
  } = P;

  /* Devices */
  const PLATFORM = { windows: 'Windows', windowsServer: 'Windows Server', macos: 'macOS', ios: 'iOS', ipados: 'iPadOS', android: 'Android', linux: 'Linux', chromeos: 'ChromeOS', other: 'Outros' };
  const SUPPORT = { supported: ['Suportado', 'ok'], ending: ['Termina em breve', 'warn'], entOnly: ['Só Enterprise/Education', 'warn'], unsupported: ['Fora de suporte', 'danger'], unknown: ['Não avaliado', ''] };
  const COMPLIANCE = { compliant: ['Conforme', 'ok'], noncompliant: ['Não conforme', 'danger'], ingraceperiod: ['Em período de carência', 'warn'], unknown: ['Desconhecido', ''], configmanager: ['Configuration Manager', 'info'], conflict: ['Conflito', 'warn'], error: ['Erro', 'danger'], remediated: ['Corrigido', 'ok'], notapplicable: ['Não aplicável', ''], notassigned: ['Não atribuído', ''] };
  const OWNERSHIP = { company: 'Corporativo', personal: 'Pessoal', unknown: 'Desconhecido' };
  const ENROLL = {
    userEnrollment: 'Registro pelo usuário', deviceEnrollmentManager: 'Gerenciador de registro (DEM)', appleBulkWithUser: 'Apple ADE (com usuário)', appleBulkWithoutUser: 'Apple ADE (sem usuário)',
    windowsAzureADJoin: 'Windows — ingresso no Entra', windowsBulkUserless: 'Windows — provisionamento em massa', windowsAutoEnrollment: 'Windows — registro automático', windowsBulkAzureDomainJoin: 'Windows — ingresso em massa',
    windowsCoManagement: 'Windows — cogerenciamento (ConfigMgr)', windowsAzureADJoinUsingDeviceAuth: 'Windows — ingresso no Entra (autenticação do dispositivo)', appleUserEnrollment: 'Apple User Enrollment',
    appleUserEnrollmentWithServiceAccount: 'Apple User Enrollment (conta de serviço)', appleAccountDrivenUserEnrollment: 'Apple — registro orientado por conta', azureAdJoinUsingAzureVmExtension: 'VM do Azure (extensão Entra)',
    androidEnterpriseDedicatedDevice: 'Android Enterprise — dedicado', androidEnterpriseFullyManaged: 'Android Enterprise — totalmente gerenciado', androidEnterpriseCorporateWorkProfile: 'Android Enterprise — perfil de trabalho corporativo',
    androidAOSPUserOwnedDeviceEnrollment: 'Android AOSP — com usuário', androidAOSPUserlessDeviceEnrollment: 'Android AOSP — sem usuário', unknown: 'Desconhecido',
  };
  // googleCloudDevicePolicyController is Google's CloudDPC, the Android Device Policy app: Android Enterprise, not ChromeOS.
  const AGENT = { mdm: 'MDM', eas: 'Exchange ActiveSync', easMdm: 'EAS + MDM', intuneClient: 'Agente do Intune (PC)', easIntuneClient: 'EAS + agente do Intune (PC)', configurationManagerClient: 'Configuration Manager', configurationManagerClientMdm: 'Configuration Manager + MDM (cogerenciado)', configurationManagerClientMdmEas: 'Configuration Manager + MDM + EAS', jamf: 'Jamf', googleCloudDevicePolicyController: 'Android Enterprise (Android Device Policy)', microsoft365ManagedMdm: 'Microsoft 365 (MDM básico)', msSense: 'Defender for Endpoint (gerenciamento de segurança)', intuneAosp: 'Intune (AOSP)', google: 'Google', unknown: 'Desconhecido', unknownFutureValue: 'Desconhecido' };
  const agentName = (r) => (AGENT[r.managementAgent] ? t(AGENT[r.managementAgent]) : r.managementAgent || '');
  const supportNote = (n) => (n && n.tpl ? t(n.tpl, { a: n.a ? isoDay(n.a) : '', b: n.b ? isoDay(n.b) : '', c: n.c ? isoDay(n.c) : '', os: n.os || '', min: n.min ?? '' }) : '');
  /* Entra ID writes a device's activity date again only when it is more than 14 days old, give or take 5:
     below 21 days the report would call devices in daily use obsolete. The server has the same floor. */
  const MIN_STALE_DAYS = 21, MAX_STALE_DAYS = 730;
  /** The number of days the server will use for the one it is given (nothing or zero: the portal's default). */
  const staleDaysOf = (n) => {
    const days = Math.trunc(+n);
    return Math.min(MAX_STALE_DAYS, Math.max(MIN_STALE_DAYS, days > 0 ? days : Math.trunc(+App.me.defaults.stale_device_days) || 90));
  };
  /** The same number for the inventory and for the actions screen, so both read one report. */
  const staleDays = () => staleDaysOf(App.params.devStale);
  /** No date from Entra ID and none from Intune: nobody knows when the device was last used. */
  const noActivity = (r) => r.daysSinceEntra == null && r.daysSinceSync == null;
  const compliance = (c) => COMPLIANCE[String(c || '').toLowerCase()] || (c ? [c, ''] : null);
  // In its grace period a device already fails a policy: the reasons are the same ones, with a deadline.
  const hasComplianceIssue = (r) => !!r.intuneId && ['noncompliant', 'ingraceperiod', 'error', 'conflict'].includes(String(r.compliance || '').toLowerCase());
  function compliancePanel(params) {
    const stateLabel = (state) => (compliance(state) || ['—'])[0];
    return reportPanel('device_compliance', params, 'Motivos de não conformidade', (p) => DataTable({
      name: 'device-compliance', sheet: 'Conformidade por política', rows: p.rows, emptyText: 'O Intune não retornou uma política ou configuração com falha para este dispositivo.',
      columns: [
        { key: 'policy', label: 'Política', wrap: true, render: (row) => raw(row.policy || '—') },
        { key: 'policyState', label: 'Estado da política', render: (row) => stateLabel(row.policyState), export: (row) => stateLabel(row.policyState) },
        { key: 'setting', label: 'Configuração', wrap: true, render: (row) => row.setting ? raw(row.setting) : t('Não detalhada pelo Intune') },
        { key: 'state', label: 'Estado informado', render: (row) => badge(...(compliance(row.state) || ['—', ''])), export: (row) => stateLabel(row.state) },
        { key: 'instance', label: 'Instância', wrap: true, render: (row) => raw(row.instance || '—') }, { key: 'description', label: 'Descrição do erro', wrap: true, render: (row) => raw(row.description || '—') }, { key: 'code', label: 'Código do erro' },
      ],
    }), { icon: 'shield', subtitle: 'Estados publicados pelo Intune para o dispositivo selecionado. Algumas políticas informam apenas o estado geral.' });
  }
  function complianceControl(r) {
    if (!hasComplianceIssue(r)) return null;
    if (!App.me.reports.includes('device_compliance')) return h('p', { class: 'muted small' }, 'Para consultar os motivos, o operador pode ativar Detalhes de conformidade do Intune nas configurações do WordPress.');
    const host = h('div');
    const button = h('button', { class: 'btn sm', type: 'button', onclick: () => host.replaceChildren(compliancePanel({ id: r.intuneId, name: r.name || '' })) }, 'Consultar políticas e configurações');
    host.append(button);
    return host;
  }
  function deviceDetail(r) {
    const sup = SUPPORT[r.support] || SUPPORT.unknown;
    // Remote actions for this device (only those Microsoft documents for its platform).
    const acts = r.intuneId && Actions.info('intune').enabled ? Object.entries(DEV_ACTIONS).filter(([k]) => !devWhy(k, r)) : [];
    const can = Actions.can('intune');
    const bar = acts.length ? h('div', { class: 'detail-actions' }, h('span', { class: 'seg-label' }, 'Ações remotas'),
      ...acts.map(([k, A]) => h('button', { type: 'button', class: 'btn sm' + (A.tone === 'warn' ? ' warn' : ''), disabled: !can, title: can ? t(A.desc) : t('Requer {s} (atribuição ativa).', { s: (Actions.info('intune').roles || []).join(', ') }), onclick: () => deviceActionDialog([r], k) }, icon(A.icon), A.label))) : null;
    modal(r.name || r.serial || r.id, h('div', null, complianceControl(r), bar, h('div', { class: 'grid2' },
      h('div', null, h('h3', null, 'Sistema'), kv([['Plataforma', PLATFORM[r.platform] || r.platform], ['Sistema operacional', raw(r.os || '—')], ['Versão', raw(r.osVersion || '—')], ['Release', raw(r.osRelease || '—')], ['Suporte', badge(sup[0], sup[1])], ['Fim do suporte', isoDay(r.supportEnd)], ['Observação', supportNote(r.supportNote) || '—']])),
      h('div', null, h('h3', null, 'Identidade (Entra ID)'), kv([['Classificação', r.classification], ['Ativo', yesNo(r.enabled)], ['Sincronizado do AD', yesNo(r.syncedFromAd)], ['Propriedade', OWNERSHIP[String(r.ownership || '').toLowerCase()] || r.ownership], ['Registrado em', fmtDate(r.registered)], ['Último login (Entra)', fmtDate(r.lastSignInEntra)], ['Dias sem login', r.daysSinceEntra ?? '—'], ['Device ID', raw(r.deviceId || '—')]])),
      h('div', null, h('h3', null, 'Gerenciamento (Intune)'), kv([['No Intune', yesNo(r.inIntune)], ['Conformidade', r.compliance ? badge(...compliance(r.compliance)) : '—'], ['Último sync', fmtDate(r.lastSyncIntune)], ['Dias sem sync', r.daysSinceSync ?? '—'], ['Usuário primário', raw(r.primaryUser || '—')], ['Agente de gerenciamento', AGENT[r.managementAgent] || r.managementAgent], ['Tipo de registro', ENROLL[r.enrollmentType] || r.enrollmentType], ['Registrado no Intune', fmtDate(r.enrolled)], ['Categoria', own(r.category)]])),
      h('div', null, h('h3', null, 'Hardware e segurança'), kv([['Fabricante', raw(r.manufacturer || '—')], ['Modelo', raw(r.model || '—')], ['Serial', raw(r.serial || '—')], ['Criptografado', r.encrypted === null ? '—' : yesNo(r.encrypted)], ['Supervisionado', r.supervised === null || r.supervised === undefined ? '—' : yesNo(r.supervised)], ['Autopilot', yesNo(r.autopilot)], ['Perfil de registro', own(r.enrollmentProfile)]])))));
  }
  const deviceScoreState = state => ({
    meetingGoals: ['Dentro da meta', 'ok'], needsAttention: ['Requer atenção', 'warn'],
    insufficientData: ['Dados insuficientes', ''], unknown: ['Estado desconhecido', ''], unknownFutureValue: ['Estado desconhecido', ''],
  })[state] || [state || 'Estado não informado', ''];
  const hasDeviceScore = score => Number.isFinite(score) && score >= 0 && score <= 100;
  const scoreColumn = (key, label) => ({ key, label, render: row => hasDeviceScore(row[key]) ? raw(num(row[key])) : '—', export: row => hasDeviceScore(row[key]) ? row[key] : null });
  const scoreStateColumn = { key: 'state', label: 'Estado informado', render: r => badge(...deviceScoreState(r.state)), export: r => t(deviceScoreState(r.state)[0]) };

  function deviceScoreInventory() {
    return reportPanel('devicescore', { section: 'devices' }, 'Pontuações por dispositivo', p => {
      const rows = p.rows || [], box = h('div');
      const states = [['attention', 'Requer atenção', 'needsAttention'], ['goals', 'Dentro da meta', 'meetingGoals'], ['insufficient', 'Dados insuficientes', 'insufficientData']];
      const table = DataTable({ rows, name: 'score-dispositivos', sheet: 'Experiência por dispositivo', columns: [
        { key: 'name', label: 'Dispositivo' }, { key: 'manufacturer', label: 'Fabricante' }, { key: 'model', label: 'Modelo' },
        scoreColumn('score', 'Score de experiência'), scoreStateColumn,
        ...['boot','apps','work','battery'].map(key => scoreColumn(key, DEVICE_SCORE_METRICS[key])),
        { key: 'id', label: 'ID do registro de análise', exportOnly: true },
      ], filters: states.map(([id,label,state]) => ({ id, label, fn: row => row.state === state })), emptyText: 'O Endpoint Analytics não retornou registros de dispositivos nesta consulta.' });
      box.append(kpis([{ label: 'Registros retornados', value: rows.length }, { label: 'Com pontuação de experiência', value: rows.filter(row => hasDeviceScore(row.score)).length },
        ...states.map(([id,label,state]) => ({ label, value: rows.filter(row => row.state === state).length, onclick: () => table.setFilter(id) }))]), table);
      return box;
    }, { subtitle: 'Equipamentos avaliados pelo Endpoint Analytics. Os indicadores contam as linhas retornadas; cada pontuação varia de 0 a 100 pontos.', icon: 'device', graphSource: '/deviceManagement/userExperienceAnalyticsDeviceScores' });
  }

  function deviceScoreComparison(base, org) {
    const currentMetrics = new Map(org?.source === 'history' ? [] : (org?.metrics || []).map(row => [row.metric, row.score]));
    const rows = base.flatMap(baseline => Object.entries(baseline.metrics || {}).filter(([, value]) => hasDeviceScore(value)).map(([key, reference]) => {
      const current = currentMetrics.get(key);
      return { name: baseline.name || baseline.id, category: t(DEVICE_SCORE_METRICS[key] || key), reference,
        current, difference: hasDeviceScore(current) ? Number((current - reference).toFixed(2)) : null };
    }));
    if (!rows.length) return null;
    return DataTable({ rows, name: 'comparacao-categorias', sheet: 'Comparação por categoria', compact: true,
      facets: [{ key: 'name', label: 'Referência de comparação' }], columns: [
        { key: 'name', label: 'Referência de comparação' }, { key: 'category', label: 'Categoria' },
        scoreColumn('reference', 'Referência (pontos)'), scoreColumn('current', 'Tenant atual (pontos)'),
        { key: 'difference', label: 'Diferença do tenant (pontos)', render: row => Number.isFinite(row.difference) ? raw(num(row.difference)) : '—', export: row => row.difference },
      ] });
  }

  function openScoreBaseline(id, name) {
    const title = t('Detalhes da referência');
    modal(name || title, reportPanel('devicescore', { section: 'baseline', id }, title, p => {
      const rows = p.rows || [], box = h('div'), baseline = rows[0];
      if (hasDeviceScore(baseline?.score)) box.append(kpis([{ label: 'Referência (pontos)', value: baseline.score }]));
      box.append(deviceScoreComparison(rows, App.cache['devicescore{}']?.overview) || h('p', { class: 'muted' }, 'O Intune não retornou pontuações por categoria para esta referência.'));
      return box;
    }, { graphSource: '/v1.0/deviceManagement/userExperienceAnalyticsBaselines/{id}' }));
  }

  views.devicescore = () => {
    const root = h('div'), exported = Array.isArray(App.harvesting);
    const detail = h('div', { class: 'device-score-detail' });
    function openDevices() {
      if (!detail.firstElementChild) detail.append(deviceScoreInventory());
      const heading = detail.querySelector('h2');
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
      detail.scrollIntoView({ block: 'start' });
    }
    const links = exported ? null : h('div', { class: 'actions' },
      h('button', { class: 'btn sm primary', type: 'button', onclick: openDevices }, icon('device'), 'Consultar pontuações por dispositivo'),
      App.me?.reports?.includes('devices') ? h('a', { class: 'btn sm', href: '#devices' }, 'Inventário de dispositivos') : null);
    const summary = reportPanel('devicescore', {}, 'Score dos dispositivos', p => {
      const base = p.rows || [], org = p.overview, metrics = org?.metrics || [], box = h('div');
      const median = base.find(row => row.builtIn === true);
      const historical = org?.source === 'history';
      if (org?.source === 'beta') box.append(h('p', { class: 'muted small' }, 'Resumo atual obtido pelo Microsoft Graph beta. A leitura v1.0 não retornou o resumo.'));
      if (org?.source === 'appCategory') box.append(h('p', { class: 'muted small' }, 'O Intune retornou a confiabilidade de aplicativos. A pontuação geral da organização continua indisponível.'));
      const delta = value => !historical && hasDeviceScore(org?.score) && hasDeviceScore(value) ? Number((org.score - value).toFixed(2)) : null;
      const cards = [
        hasDeviceScore(org?.score) && { label: historical ? 'Pontuação histórica (0–100)' : 'Experiência do tenant (0–100)', value: org.score },
        historical && { label: 'Data da medição', value: fmtDate(org.measuredAt) },
        hasDeviceScore(median?.score) && { label: 'Mediana das organizações', value: median.score },
        delta(median?.score) !== null && { label: 'Diferença para a mediana (pontos)', value: delta(median.score) },
        org?.state && { label: 'Estado informado', value: t(deviceScoreState(org.state)[0]) },
      ].filter(Boolean);
      if (!org) box.append(h('p', { class: 'muted' }, base.length ? 'O Intune retornou apenas referências de comparação para este resumo.' : 'Ainda não há uma pontuação da organização para exibir. Você pode consultar os dispositivos separadamente.'));
      if (cards.length) box.append(kpis(cards));
      if (org?.state === 'insufficientData') box.append(h('p', { class: 'alert info' }, 'O Intune indicou dados insuficientes. Para um score significativo, a Microsoft exige pelo menos cinco dispositivos com dados reportados.'));
      const valid = metrics.filter(row => hasDeviceScore(row.score));
      if (valid.length) {
        const plot = h('div', { class: 'device-score-plot' });
        const entries = valid.map(row => [t(DEVICE_SCORE_METRICS[row.metric] || row.metric), row.score]);
        BAR_DATA.set(plot, { title: t('Experiência por categoria'), items: entries, total: 0, opts: { kind: 'score' } });
        for (const [label,score] of entries) plot.append(h('div', null, h('span', null, raw(label)),
          h('i', { 'aria-hidden': 'true' }, h('b', { style: 'width:' + score + '%' })), h('strong', null, raw(num(score)))));
        box.append(vizRow(vizCard('Experiência por categoria', plot)));
      }
      if (metrics.length) box.append(DataTable({ rows: metrics, name: 'metricas-experiencia', sheet: 'Métricas de experiência', compact: true, columns: [
        { key: 'metric', label: 'Categoria', render: row => t(DEVICE_SCORE_METRICS[row.metric] || row.metric), export: row => t(DEVICE_SCORE_METRICS[row.metric] || row.metric) },
        scoreColumn('score', 'Pontuação (0–100)'), ...(historical ? [{ key: 'measuredAt', label: 'Data da medição', render: () => fmtDate(org.measuredAt), export: () => org.measuredAt }] : [scoreStateColumn]),
      ], emptyText: org ? 'O Intune não publicou métricas por categoria nesta consulta.' : 'As métricas do tenant estão indisponíveis.' }));
      if (base.length) box.append(h('h3', null, 'Referências de comparação'), DataTable({ rows: base, name: 'referencias-experiencia', sheet: 'Referências do Intune', compact: true,
        emptyText: p.partial ? 'As referências do Intune estão indisponíveis nesta consulta.' : 'O Intune não retornou referências de comparação.', columns: [
          { key: 'name', label: 'Nome' }, { key: 'builtIn', label: 'Tipo', render: row => row.builtIn === true ? t('Mediana das organizações') : row.builtIn === false ? t('Referência personalizada') : '—',
            export: row => row.builtIn === true ? t('Mediana das organizações') : row.builtIn === false ? t('Referência personalizada') : null },
          scoreColumn('score', 'Referência (pontos)'), ...(!historical && hasDeviceScore(org?.score) ? [{ key: 'delta', label: 'Diferença do tenant (pontos)', render: row => raw(num(delta(row.score))), export: row => delta(row.score), sortValue: row => delta(row.score) }] : []),
          { key: 'created', label: 'Criado em', render: row => row.builtIn ? '—' : fmtDate(row.created), export: row => row.builtIn ? null : row.created },
          ...(!exported && base.some(row => row.id && !Object.keys(row.metrics || {}).length) ? [{ key: 'details', label: '',
            render: row => row.id && !Object.keys(row.metrics || {}).length ? h('button', { type: 'button', class: 'btn sm', onclick: () => openScoreBaseline(row.id, row.name) }, 'Consultar categorias') : '—' }] : []),
        ] }));
      else if (org && !p.partial) box.append(h('p', { class: 'muted small' }, 'O Intune não retornou referências de comparação.'));
      const comparison = deviceScoreComparison(base, org);
      if (comparison) box.append(h('h3', null, 'Comparação por categoria'), comparison);
      return box;
    }, { subtitle: 'Experiência dos dispositivos Windows segundo o Intune Endpoint Analytics, de 0 a 100 pontos. Valores maiores indicam melhor experiência.', icon: 'gauge',
      graphSource: '/deviceManagement/userExperienceAnalyticsOverview /deviceManagement/userExperienceAnalyticsBaselines',
      tools: links });
    root.append(summary);
    if (exported || App.cache['devicescore' + JSON.stringify({ section: 'devices' })]) detail.append(deviceScoreInventory());
    root.append(detail);
    return root;
  };

  views.devices = () => {
    const wrap = h('div');
    const days = h('input', { type: 'number', min: MIN_STALE_DAYS, max: MAX_STALE_DAYS, value: staleDays(), class: 'j365-input', 'aria-label': 'Obsoleto após (dias sem login no Entra e sem sync no Intune)' });
    const form = h('form', { class: 'rp-form', title: t('Obsoleto após (dias sem login no Entra e sem sync no Intune)'), onsubmit: (e) => { e.preventDefault(); draw(); } }, h('label', null, h('span', null, 'Obsoleto após'), days, h('span', null, 'dias')), h('button', { class: 'btn sm glass', type: 'submit' }, 'Aplicar'));
    const out = wrap;
    function draw() {
      out.innerHTML = '';
      // The field shows the number in use, also when what was typed is out of range.
      const limit = staleDaysOf(days.value);
      days.value = limit;
      App.params.devStale = limit;
      out.append(reportPanel('devices', { stale_days: limit }, 'Inventário de dispositivos (Entra ID + Intune)', (p) => {
        const s = p.summary, box = h('div');
        const by = s.bySupport || {};
        const intune = !!p._meta.intune;
        const syncStale = (r) => r.inIntune === true && (r.daysSinceSync == null || r.daysSinceSync > p._meta.stale_days);
        const undated = p.rows.filter(noActivity).length;
        // Results from a job started before 1.4 can still be opened in this tab.
        for (const row of p.rows) {
          if (row.osBuild === undefined) {
            const version = String(row.osVersion || '');
            row.osBuild = ['windows', 'windowsServer'].includes(row.platform) ? (version.match(/^\s*\d+\.\d+\.(\d+)(?:\.|$)/)?.[1] || version.match(/\((\d+)\)/)?.[1] || '') : '';
          }
        }
        const isWin10 = (r) => /^Windows 10 /.test(r.osRelease || '') && !/LTS[BC]/.test(r.osRelease || '');
        const cols = [
          { key: 'name', label: 'Nome' },
          { key: 'compliance', label: 'Conformidade', render: (r) => {
            const value = r.compliance ? badge(...compliance(r.compliance)) : '—';
            if (!hasComplianceIssue(r) || !App.me.reports.includes('device_compliance')) return value;
            return h('span', null, value, ' ', h('button', { class: 'btn sm', type: 'button', onkeydown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); modal(r.name || r.intuneId, compliancePanel({ id: r.intuneId, name: r.name || '' })); } }, 'Ver motivos'));
          }, export: (r) => r.compliance ? compliance(r.compliance)[0] : '' },
          { key: 'platform', label: 'Plataforma', render: (r) => PLATFORM[r.platform] || r.platform, export: (r) => PLATFORM[r.platform] || r.platform },
          { key: 'osRelease', label: 'Release', render: (r) => raw(r.osRelease || '—') },
          { key: 'osVersion', label: 'Versão do SO' }, { key: 'osBuild', label: 'Build do Windows', sortValue: (r) => r.osBuild ? Number(r.osBuild) : null },
          { key: 'support', label: 'Suporte', render: (r) => { const x = SUPPORT[r.support] || SUPPORT.unknown; const b = badge(x[0], x[1]); const n = supportNote(r.supportNote); if (n) b.title = n; return b; }, export: (r) => (SUPPORT[r.support] || SUPPORT.unknown)[0], sortValue: (r) => ({ unsupported: 0, ending: 1, entOnly: 2, supported: 3, unknown: 4 }[r.support] ?? 5) },
          { key: 'supportEnd', label: 'Fim do suporte', render: (r) => isoDay(r.supportEnd), export: (r) => r.supportEnd },
          { key: 'supportNote', label: 'Observação de suporte', exportOnly: true, export: (r) => supportNote(r.supportNote) },
          { key: 'classification', label: 'Classificação', render: (r) => badge(r.classification.split(' (')[0], { 'Híbrido': 'info', 'Cloud-only': 'ok', 'Registrado': 'warn' }[r.classification.split(' (')[0]] || '') },
          { key: 'stale', label: 'Obsoleto', render: (r) => bool(r.stale, false) },
          { key: 'lastSignInEntra', label: 'Último login (Entra)', render: (r) => fmtDate(r.lastSignInEntra), export: (r) => r.lastSignInEntra }, { key: 'daysSinceEntra', label: 'Dias (Entra)' },
          { key: 'inIntune', label: 'Intune', render: (r) => bool(r.inIntune) },
          { key: 'lastSyncIntune', label: 'Último sync (Intune)', render: (r) => fmtDate(r.lastSyncIntune), export: (r) => r.lastSyncIntune }, { key: 'primaryUser', label: 'Usuário primário' },
          { key: 'encrypted', label: 'Criptografado', render: (r) => r.encrypted === null ? '—' : bool(r.encrypted) },
          { key: 'ownership', label: 'Propriedade', render: (r) => OWNERSHIP[String(r.ownership || '').toLowerCase()] || r.ownership || '—', export: (r) => OWNERSHIP[String(r.ownership || '').toLowerCase()] || r.ownership },
          { key: 'enabled', label: 'Ativo', render: (r) => bool(r.enabled) }, { key: 'autopilot', label: 'Autopilot', render: (r) => r.autopilot === null ? '—' : bool(r.autopilot) },
          { key: 'manufacturer', label: 'Fabricante' }, { key: 'model', label: 'Modelo' }, { key: 'serial', label: 'Serial' },
          { key: 'registered', label: 'Registrado em', render: (r) => fmtDay(r.registered), export: (r) => r.registered },
          { key: 'os', label: 'SO (informado)', exportOnly: true }, { key: 'deviceId', label: 'Device ID', exportOnly: true },
          { key: 'trustType', label: 'Tipo de ingresso (trustType)', exportOnly: true }, { key: 'joinType', label: 'Tipo de ingresso (Intune)', exportOnly: true },
          { key: 'syncedFromAd', label: 'Sincronizado do AD', exportOnly: true, export: (r) => (r.syncedFromAd === null || r.syncedFromAd === undefined ? null : !!r.syncedFromAd) },
          { key: 'compliantEntra', label: 'Conforme (Entra)', exportOnly: true, export: (r) => (r.compliantEntra === null || r.compliantEntra === undefined ? null : !!r.compliantEntra) },
          { key: 'managedEntra', label: 'Gerenciado (Entra)', exportOnly: true, export: (r) => (r.managedEntra === null || r.managedEntra === undefined ? null : !!r.managedEntra) },
          { key: 'managementAgent', label: 'Agente de gerenciamento', exportOnly: true, export: (r) => (r.managementAgent ? AGENT[r.managementAgent] || r.managementAgent : '') },
          { key: 'managementType', label: 'Tipo de gerenciamento', exportOnly: true },
          { key: 'enrollmentType', label: 'Tipo de registro', exportOnly: true, export: (r) => (r.enrollmentType ? ENROLL[r.enrollmentType] || r.enrollmentType : '') },
          { key: 'enrolled', label: 'Registrado no Intune em', exportOnly: true, export: (r) => r.enrolled },
          { key: 'daysSinceSync', label: 'Dias sem sync (Intune)', exportOnly: true },
          { key: 'supervised', label: 'Supervisionado', exportOnly: true, export: (r) => (r.supervised === null || r.supervised === undefined ? null : !!r.supervised) },
          { key: 'enrollmentProfile', label: 'Perfil de registro', exportOnly: true }, { key: 'profileType', label: 'Tipo de perfil', exportOnly: true },
          { key: 'category', label: 'Categoria', exportOnly: true }, { key: 'intuneId', label: 'ID no Intune', exportOnly: true },
        ];
        const table = DataTable({ rows: p.rows, columns: cols, name: 'dispositivos', onRowClick: deviceDetail,
          facets: [{ key: 'osRelease', label: 'Release' }, { key: 'osVersion', label: 'Versão do SO' }, { key: 'osBuild', label: 'Build do Windows' }],
          segments: platformSegments(App.params.devPlatform || 'all', (id) => { App.params.devPlatform = id; }),
          filters: [
            { id: 'unsup', label: 'Fora de suporte', fn: (r) => r.support === 'unsupported' }, { id: 'ending', label: 'Suporte terminando (≤ 90 dias)', fn: (r) => r.support === 'ending' }, { id: 'entonly', label: 'Só Enterprise/Education', fn: (r) => r.support === 'entOnly' }, { id: 'win10', label: 'Windows 10', fn: isWin10 },
            { id: 'stale', label: 'Obsoletos', fn: (r) => r.stale }, { id: 'nodate', label: 'Sem data de atividade', fn: noActivity }, { id: 'hybrid', label: 'Híbridos', fn: (r) => r.trustType === 'ServerAd' }, { id: 'cloud', label: 'Cloud-only (Entra joined)', fn: (r) => r.trustType === 'AzureAd' }, { id: 'reg', label: 'Registrados (BYOD)', fn: (r) => r.trustType === 'Workplace' },
            intune && { id: 'intune', label: 'No Intune', fn: (r) => r.inIntune === true }, intune && { id: 'nointune', label: 'Fora do Intune', fn: (r) => r.inIntune === false }, intune && { id: 'noncomp', label: 'Não conformes', fn: (r) => String(r.compliance).toLowerCase() === 'noncompliant' }, intune && { id: 'unenc', label: 'Sem criptografia', fn: (r) => r.encrypted === false }, intune && { id: 'nosync', label: 'Sem sync Intune', fn: syncStale },
            { id: 'personal', label: 'Pessoais', fn: (r) => String(r.ownership).toLowerCase() === 'personal' }, { id: 'disabled', label: 'Desabilitados', fn: (r) => r.enabled === false }, intune && { id: 'orphan', label: 'Somente Intune (órfãos)', fn: (r) => String(r.id).startsWith('intune:') },
          ] });
        const count = (label, value, id, more) => ({ label, value, onclick: () => table.setFilter(id), ...more });
        // A number of the Intune exists only when the Intune was read.
        const managed = (label, value, id, some, brief) => count(label, intune ? value : null, id, { some, brief });
        box.append(kpiGroups(
          ['Inventário', 'device', [
            { label: 'Dispositivos no inventário', value: p.rows.length, brief: true },
            { label: 'Total (Entra)', value: s.total, onclick: () => table.setRows('Total (Entra)', (r) => !String(r.id).startsWith('intune:')) },
            managed('No Intune', s.intuneManaged, 'intune'), managed('Fora do Intune', s.notInIntune, 'nointune', 'warn'), managed('Órfãos Intune', s.intuneOrphans, 'orphan'),
          ]],
          ['Ingresso no Entra ID', 'key', [
            count('Híbridos', s.hybrid, 'hybrid'), count('Cloud-only', s.entraJoined, 'cloud'), count('Registrados', s.registered, 'reg'),
          ]],
          ['Suporte do sistema', 'clock', [
            count('Fora de suporte', by.unsupported || 0, 'unsup', { cls: by.unsupported ? 'danger' : 'ok', brief: true }),
            count('Suporte terminando', by.ending || 0, 'ending', { some: 'warn', brief: true, title: 'Fim do suporte em até 90 dias.' }),
            count('Só Enterprise/Education', by.entOnly || 0, 'entonly', { some: 'warn', brief: true, title: 'Versões do Windows 11 que só seguem com suporte nas edições Enterprise/Education.' }),
            count('Windows 10', p.rows.filter(isWin10).length, 'win10', { cls: p.rows.some(isWin10) ? 'danger' : 'ok', brief: true }),
          ]],
          ['Conformidade e uso', 'shield', [
            managed('Não conformes', s.nonCompliant, 'noncomp', 'danger', true), managed('Sem criptografia', s.unencrypted, 'unenc', 'warn', true), managed('Sem sync Intune', s.intuneStale, 'nosync', 'warn'),
            count(t('Obsoletos (> {n} dias)', { n: p._meta.stale_days }), s.stale, 'stale', { some: 'danger', brief: true }),
            // Counted apart: a device nobody has a date for is not known to be obsolete, nor to be in use.
            undated ? count('Sem data de atividade', undated, 'nodate', { some: 'warn', title: 'O Entra ID e o Intune não informaram quando estes dispositivos foram usados pela última vez. Não é possível dizer se estão obsoletos.' }) : null,
          ]]));
        // What the numbers ask to be done, each with the way to its devices. The workbook takes these notes along.
        const ask = (n, tone, text, id) => (n ? { tone, text: t(text, { n: num(n) }), act: ['Ver lista', () => table.setFilter(id)] } : null);
        box.append(insightList([
          ask(by.unsupported, 'danger', '{n} dispositivo(s) com sistema fora de suporte: planeje a atualização ou a substituição. A data e o motivo estão nos detalhes de cada um.', 'unsup'),
          ask(by.ending, 'warn', '{n} dispositivo(s) com o suporte do sistema terminando em até 90 dias: confira a edição e a data antes de planejar as atualizações.', 'ending'),
          ask(by.entOnly, 'warn', '{n} dispositivo(s) com uma versão do Windows 11 que só continua com suporte nas edições Enterprise e Education: confira a edição de cada um.', 'entonly'),
          ask(intune ? s.nonCompliant : 0, 'danger', '{n} dispositivo(s) não conforme(s) no Intune: abra um deles para ver as políticas que reprovam e o motivo.', 'noncomp'),
        ], 'Ações recomendadas'));
        // One segment holds iOS and iPadOS, the chart counts them apart: each part opens its own.
        const plat = Object.entries(s.byPlatform || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [PLATFORM[k] || k, v, () => (k === 'ios' || k === 'ipados' ? table.setMatch('platform', k, PLATFORM[k]) : table.setSegment(k))]);
        const rel = Object.entries(s.byRelease || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [raw(k), v, () => table.setMatch('osRelease', k, k)]);
        const supp = [['Suportado', by.supported || 0, null, 'ok'], ['Termina em breve', by.ending || 0, () => table.setFilter('ending'), 'warn'], ['Só Enterprise/Education', by.entOnly || 0, () => table.setFilter('entonly'), 'caution'], ['Fora de suporte', by.unsupported || 0, () => table.setFilter('unsup'), 'danger'], ['Não avaliado', by.unknown || 0, null, 'muted']];
        box.append(vizRow(
          vizCard('Por plataforma', donut(plat, { total: p.rows.length, centerLabel: t('dispositivos'), key: 'platform' })),
          vizCard('Suporte do sistema', donut(supp, { total: p.rows.length, centerLabel: t('dispositivos'), key: 'support' })),
          vizCard('Por versão do sistema', barList(rel, p.rows.length, { limit: 10, key: 'osRelease' }))));
        // Microsoft: a deleted Autopilot object cannot be provisioned again ("Manage stale devices in Microsoft Entra ID").
        if (p.rows.some((r) => r.stale && r.autopilot)) box.append(h('div', { class: 'alert info' }, 'Há dispositivos do Windows Autopilot entre os obsoletos. A Microsoft orienta a não excluir do Entra ID os objetos gerenciados pelo sistema, como os do Autopilot: depois de excluídos, eles não podem ser provisionados novamente.'));
        if (p._meta.previousEnrollments) box.append(h('p', { class: 'muted small' }, t('Registros de inscrição anteriores agrupados pelo ID do dispositivo no Entra: {n}. O inventário usa a inscrição com sincronização mais recente.', { n: num(p._meta.previousEnrollments) })));
        box.append(table);
        box.append(h('p', { class: 'muted small foot-note' }, t('Ciclo de vida conforme Microsoft (Windows release health, Lifecycle) e sistemas suportados pelo Intune, verificado em {s}. Edição do Windows nem sempre é informada: quando ausente, vale a data Enterprise/Education.', { s: isoDay(p._meta.lifecycleAsOf || '2026-11-01') })));
        return box;
      }, { subtitle: 'Consulte os dispositivos do Entra ID e do Intune. Filtre por versão ou build e abra um dispositivo para ver suas políticas de conformidade.', controls: form, tools: App.me.reports.includes('devicescore') ? h('a', { class: 'btn sm', href: '#devicescore' }, icon('gauge'), 'Score dos dispositivos') : null, ring: (p) => {
        const mdm = p.rows.filter((r) => r.inIntune);
        if (mdm.length) { const ok = mdm.filter((r) => String(r.compliance).toLowerCase() === 'compliant').length, pc = pctOf(ok, mdm.length); return { pct: pc, label: 'dos dispositivos do Intune em conformidade', caption: t('{a} de {b} dispositivos', { a: num(ok), b: num(mdm.length) }), tone: toneFor(pc, 90, 75) }; }
        const assessed = p.rows.filter((r) => ['supported', 'ending', 'unsupported'].includes(r.support));
        const bad = assessed.filter((r) => r.support === 'unsupported').length, pc = pctOf(assessed.length - bad, assessed.length);
        return assessed.length ? { pct: pc, label: 'com suporte entre os dispositivos avaliados', caption: t('{a} de {b} dispositivos', { a: num(assessed.length - bad), b: num(assessed.length) }), tone: toneFor(pc, 95, 85) } : null;
      } }));
    }
    draw();
    return wrap;
  };

  /* Apps */
  const NO_FAMILY = 'Indeterminado';
  /** The platform family of an inventory row. The report's "unknown" is a code, not a word to show. */
  function discoveredFamily(r) {
    if (r.family && r.family !== 'unknown') return r.family;
    const rawPlatform = String(r.platform || '').toLowerCase();
    return ({ ios: 'iOS/iPadOS', ipados: 'iOS/iPadOS', macos: 'macOS', linux: 'Linux', chromeos: 'Chrome OS' })[rawPlatform]
      || (rawPlatform.startsWith('windows') ? 'Windows' : rawPlatform.startsWith('android') ? 'Android' : NO_FAMILY);
  }
  /** The platform as Microsoft Graph names it. Its "unknown" and "unknownFutureValue" say that it named none. */
  const graphPlatform = (r) => (/^unknown/i.test(r.platform || '') ? '' : r.platform || '');

  function appIntents(r) {
    return (r.intents || []).map(v => t(INTUNE_INTENTS[v] || v)).join(', ');
  }
  /** Why the application is approved, or what is known about its assignment. In "Allowlist: name" the name is the tenant's. */
  const appCriterion = (r) => (r.approvedBy ? labelled(r.approvedBy) : t(r.scopeNote || ''));
  /** "1.2 (3)": the version and how many devices have it. Without a count there is no parenthesis, and no "null". */
  const versionText = (v) => (v.version || '—') + (v.devices == null ? '' : ` (${v.devices})`);
  /**
   * The report on screen, as the server describes it now that the rule exists: a rule comes before every
   * other criterion, so what it covers is approved by it. Reading the whole inventory again takes minutes
   * on a large tenant and would bring these same rows.
   */
  function approveInReport(r, rule) {
    const publisher = String(rule.publisher ?? r.publisher ?? '').trim();
    const by = 'Allowlist: ' + (rule.app_name || r.name) + (publisher ? ` (${publisher})` : '');
    const report = App.cache['apps{}'];
    const listed = !!report && Array.isArray(report.rows) && report.rows.includes(r);
    // A rule without publisher also covers the same name on the same platform under another publisher.
    const covered = (x) => x === r || (!publisher && !x.approved && x.name === r.name && String(x.platform).toLowerCase() === String(r.platform).toLowerCase());
    for (const x of listed ? report.rows.filter(covered) : [r]) {
      const s = listed ? report.summary : null;
      if (s && !x.approved) {
        const was = x.approvalKnown === false ? 'unknown' : 'notApproved';
        if (s[was] > 0) s[was]--;
        s.approved = (s.approved || 0) + 1;
        s.approvedAllowlist = (s.approvedAllowlist || 0) + 1;
      }
      Object.assign(x, { approved: true, approvalKnown: true, approvedBy: by });
    }
  }

  views.apps = () => reportPanel('apps', {}, 'Aplicativos descobertos e homologação', (p) => {
    const s = p.summary, box = h('div');
    const cols = [
      { key: 'name', label: 'Aplicativo' }, { key: 'publisher', label: 'Publisher' }, { key: 'family', label: 'Plataforma', value: discoveredFamily },
      { key: 'approved', label: 'Homologado', render: (r) => r.approvalKnown === false ? badge('Indeterminado', 'warn') : r.approved ? badge('Sim', 'ok') : badge('Não', 'danger'), export: (r) => r.approvalKnown === false ? t('Indeterminado') : r.approved },
      // Text nodes: the name of a rule or of a catalog application is the tenant's and is shown as it is.
      { key: 'approvedBy', label: 'Critério', render: (r) => raw(appCriterion(r) || '—'), export: (r) => raw(appCriterion(r)), sortValue: appCriterion, wrap: true },
      { key: 'intents', label: 'Intenções incluídas', value: appIntents }, { key: 'catalogApp', label: 'Aplicativo no catálogo', render: (r) => own(r.catalogApp), export: (r) => raw(r.catalogApp || '') }, { key: 'identity', label: 'Evidência de identidade', value: r => t(r.identity || '') },
      { key: 'scopeNote', label: 'Cobertura da atribuição', value: r => t(r.scopeNote || ''), wrap: true }, { key: 'platform', label: 'Plataforma informada pelo Graph', value: graphPlatform },
      { key: 'deviceCount', label: 'Instalações informadas', render: (r) => r.deviceCount == null ? '—' : num(r.deviceCount) }, { key: 'versionCount', label: 'Versões' }, { key: 'latestVersion', label: 'Versão mais recente' },
      { key: 'versions', label: 'Versões (dispositivos)', render: (r) => list(r.versions.map(versionText), 3, String), export: (r) => r.versions.map(versionText), wrap: true },
    ];
    const noFamily = (r) => discoveredFamily(r) === NO_FAMILY;
    const table = DataTable({ rows: p.rows, columns: cols, name: 'aplicativos', onRowClick: (r) => appDetail(r), filters: [
      { id: 'notapproved', label: 'Não homologados', fn: (r) => !r.approved && r.approvalKnown !== false }, { id: 'approved', label: 'Homologados', fn: (r) => r.approved }, { id: 'multi', label: 'Múltiplas versões', fn: (r) => r.versionCount > 1 },
      s.unknown ? { id: 'unknown', label: 'Indeterminado', fn: (r) => r.approvalKnown === false } : null,
      { id: 'win', label: 'Windows', fn: (r) => discoveredFamily(r) === 'Windows' }, { id: 'mac', label: 'macOS', fn: (r) => discoveredFamily(r) === 'macOS' }, { id: 'ios', label: 'iOS/iPadOS', fn: (r) => discoveredFamily(r) === 'iOS/iPadOS' }, { id: 'android', label: 'Android', fn: (r) => discoveredFamily(r) === 'Android' },
      // Its own words: "Indeterminado" alone is already the chip of the approval that could not be decided.
      p.rows.some(noFamily) ? { id: 'nofamily', label: 'Plataforma indeterminada', fn: noFamily } : null,
    ] });
    // By which rule an application is approved (Apps::finalize): a rule of the tenant names itself, the others have a fixed text.
    const APPROVAL = { 'Atribuição incluída no Intune': 'intune', 'Componente Windows e editor Microsoft': 'component', 'Publisher confiável (Microsoft)': 'publisher' };
    const by = (label, value, rule) => ({ label, value, onclick: () => table.setRows(label, (r) => !!r.approvedBy && (APPROVAL[r.approvedBy] || 'allowlist') === rule) });
    box.append(kpiGroups(
      ['Inventário', 'box', [{ label: 'Aplicativos únicos', value: s.apps, brief: true }, { label: 'Entradas (app+versão)', value: s.entries, brief: true }, { label: 'Catálogo Intune', value: s.intuneCatalog, brief: true }]],
      ['Homologação', 'shield', [
        { label: 'Homologados', value: s.approved, some: 'ok', brief: true, of: s.apps, onclick: () => table.setFilter('approved') }, { label: 'Não homologados', value: s.notApproved, some: 'danger', brief: true, of: s.apps, onclick: () => table.setFilter('notapproved') },
        { label: 'Indeterminado', value: s.unknown, some: 'warn', brief: true, of: s.apps, onclick: s.unknown ? () => table.setFilter('unknown') : null },
      ]],
      ['Critério de homologação', 'check', [
        by('Via Intune', s.approvedIntune, 'intune'), by('Via allowlist', s.approvedAllowlist, 'allowlist'), by('Componentes Windows', s.approvedComponent, 'component'), by('Via publisher', s.approvedPublisher, 'publisher'),
      ]]));
    box.append(counting('A homologação considera as regras do tenant, componentes Windows reconhecidos e inclusões obrigatórias ou disponíveis. Uma inclusão descreve o público configurado. A instalação em cada dispositivo depende do grupo, dos filtros e das exclusões.'));
    if (s.catalogState === 'partial' || s.assignmentUnknown || s.packageUnavailable) box.append(h('div', { class: 'alert warn' }, 'A consulta ao catálogo, aos identificadores de pacote ou às atribuições retornou dados parciais. Consulte o critério e a cobertura de cada aplicativo.'));
    if (!p.rows.length) box.append(h('div', { class: 'alert' }, 'O Intune não retornou aplicativos descobertos para esta consulta. O catálogo gerenciado pode conter produtos ainda sem inventário.'));
    const iosDetected = p.rows.filter(r => discoveredFamily(r) === 'iOS/iPadOS').length;
    const iosCatalog = s.catalogState === 'complete' ? num(s.catalogByPlatform?.['iOS/iPadOS'] || 0) : t(s.catalogState === 'disabled' ? 'Não consultado' : 'Indeterminado');
    box.append(h('div', { class: 'insight info' }, h('div', { class: 'ins-ic' }, icon('phone')), h('div', null, h('strong', null, 'Inventário iOS/iPadOS'), ' ',
      h('p', null, raw(t('Descobertos no inventário: {detected}. No catálogo: {catalog}.', { detected: num(iosDetected), catalog: iosCatalog }) + ' '), h('span', null, 'Em dispositivos pessoais, o Intune informa somente apps gerenciados. O inventário iOS/iPadOS é atualizado normalmente a cada sete dias.'))),
      App.me.reports.includes('managed_apps') ? h('div', { class: 'ins-act' }, h('button', { type: 'button', class: 'btn sm', onclick: () => { App.params.managedPlatform = 'iOS/iPadOS'; App.go('managed_apps'); } }, 'Abrir catálogo iOS/iPadOS')) : null));
    if (p.rows.length) {
      box.append(vizRow(
        vizCard('Homologação', donut([['Homologados', s.approved, () => table.setFilter('approved'), 'ok'], ['Não homologados', s.notApproved, () => table.setFilter('notapproved'), 'danger'], ['Indeterminado', s.unknown || 0, () => table.setFilter('unknown'), 'warn']], { centerLabel: t('aplicativos'), key: 'approved' })),
        // The families are the portal's own words (a string is translated, a text node is not).
        vizCard('Por plataforma', donut(countBy(p.rows, discoveredFamily, { limit: 6, label: (k) => k }).map(([l, v]) => [l, v]), { centerLabel: t('aplicativos'), key: 'platform' })),
        vizCard('Mais instalados', barList(p.rows.slice(0, 8).map((r) => [raw(r.name), r.deviceCount, () => appDetail(r)]), 0))));
    }
    box.append(table);
    return box;
  }, { subtitle: 'Software detectado nos dispositivos. Selecione um aplicativo para consultar suas versões e instalações.', ring: (p) => {
    const s = p.summary, pc = pctOf(s.approved, s.apps);
    return s.apps && !s.unknown ? { pct: pc, label: 'dos aplicativos homologados', caption: t('{n} sem homologação', { n: num(s.notApproved) }), tone: toneFor(pc, 90, 70) } : null;
  } });

  function appDetail(r) {
    const body = h('div');
    // The publisher, the rule and the catalog application are names of the tenant: text nodes, shown as they are.
    body.append(kv([['Publisher', own(r.publisher)], ['Plataforma', discoveredFamily(r)], ['Plataforma informada pelo Graph', graphPlatform(r)], ['Homologado', r.approvalKnown === false ? t('Indeterminado') : r.approved ? raw(t('Sim') + ' — ' + labelled(r.approvedBy || '')) : t('Não')], ['Aplicativo no catálogo', own(r.catalogApp)], ['Evidência de identidade', t(r.identity || '')], ['Intenções incluídas', appIntents(r)], ['Cobertura da atribuição', t(r.scopeNote || '')], ['Dispositivos (soma das versões)', r.deviceCount == null ? '—' : num(r.deviceCount)]]));
    body.append(h('h3', null, 'Versões'));
    // Each row of the device list carries the id of the version it was found with.
    const versionOf = new Map(r.versions.map((v) => [v.id, v.version]));
    body.append(DataTable({ rows: r.versions, name: 'app-versoes', sheet: 'Versões', pageSize: 10, compact: true, columns: [
      { key: 'version', label: 'Versão' }, { key: 'devices', label: 'Dispositivos' },
      { key: 'id', label: 'ID', exportOnly: true },
      { key: 'detail', render: (v) => h('button', { type: 'button', class: 'btn sm', onclick: () => loadDevices([v.id], (r.name + ' ' + v.version).trim()) }, 'Dispositivos') },
    ] }));
    const batches = [], versionIds = r.versions.map((v) => v.id);
    for (let i = 0; i < versionIds.length; i += 50) {
      const ids = versionIds.slice(i, i + 50);
      const label = versionIds.length <= 50 ? t('Listar todos os dispositivos com este app') : t('Dispositivos das versões {a}–{b}', { a: i + 1, b: i + ids.length });
      batches.push(h('button', { class: 'btn primary', type: 'button', onclick: () => loadDevices(ids, versionIds.length <= 50 ? r.name : r.name + ' · ' + label) }, raw(label)));
    }
    const actions = h('div', { class: 'actions' },
      ...batches,
      !r.approved && App.me.user?.can?.manageApps ? h('button', { class: 'btn', type: 'button', onclick: async (e) => {
        const button = e.currentTarget;
        button.disabled = true; // one request per click
        try {
          const saved = await api('allowlist', { method: 'POST', body: { app_name: r.name, publisher: r.publisher || '', platform: r.platform, match_type: 'exact', notes: 'Adicionado pelo relatório' } });
          approveInReport(r, (saved && saved.rule) || {});
          m.remove();
          App.go('apps');
        } catch (err) { button.disabled = false; alert(err.message); }
      } }, 'Homologar (adicionar à allowlist)') : null
    );
    body.append(actions);
    const devOut = h('div');
    body.append(devOut);
    const m = modal(r.name, body);
    function loadDevices(ids, label) {
      devOut.replaceChildren(appDevicesPanel(ids, label, ids.map((id) => versionOf.get(id))));
    }
  }

  /**
   * The devices that have the given entries of the inventory. A device with two versions of the application
   * is listed once for each: `versions`, in the order of `ids`, says which one a row is about. They go to the
   * server and come back with the list, which is so the same when it is opened again later.
   */
  function appDevicesPanel(ids, label, versions = []) {
      const own = (x) => OWNERSHIP[String(x.ownership || '').toLowerCase()] || x.ownership || '';
      const cmp = (x) => String(x.compliance || '').toLowerCase();
      const known = versions.map((v) => String(v || ''));
      const version = (x) => x.appVersion || known[ids.indexOf(x.detectedAppId)] || '';
      return reportPanel('app_devices', { ids, name: label, ...(known.some(Boolean) ? { versions: known } : {}) }, t('Dispositivos com {s}', { s: label }), (p) => DataTable({ rows: p.rows, columns: [
        { key: 'name', label: 'Dispositivo' }, { key: 'user', label: 'Usuário' },
        // A text node also in the file: a version such as "2024-11-05" is not a date, nor a word to translate.
        ...(p.rows.some(version) ? [{ key: 'appVersion', label: 'Versão do aplicativo', value: version, render: (x) => raw(version(x) || '—'), export: (x) => raw(version(x)) }] : []),
        { key: 'os', label: 'SO' }, { key: 'osVersion', label: 'Versão SO' },
        { key: 'compliance', label: 'Conformidade', render: (x) => { const c = compliance(x.compliance); return c ? badge(c[0], c[1]) : '—'; }, export: (x) => (compliance(x.compliance) || [''])[0] },
        { key: 'lastSync', label: 'Último sync', render: (x) => fmtDate(x.lastSync), export: (x) => x.lastSync },
        { key: 'ownership', label: 'Propriedade', render: (x) => own(x) || '—', export: own },
        { key: 'model', label: 'Modelo', exportOnly: true }, { key: 'serial', label: 'Serial', exportOnly: true },
        { key: 'enrollmentType', label: 'Tipo de registro', exportOnly: true, export: (x) => (x.enrollmentType ? ENROLL[x.enrollmentType] || x.enrollmentType : '') },
      ], filters: [
        { id: 'noncompliant', label: 'Não conformes', fn: (x) => cmp(x) === 'noncompliant' }, { id: 'compliant', label: 'Conformes', fn: (x) => cmp(x) === 'compliant' }, { id: 'personal', label: 'Pessoais', fn: (x) => String(x.ownership || '').toLowerCase() === 'personal' },
      ], name: `app-${label.replace(/[^a-z0-9]+/gi, '_')}`, sheet: 'Dispositivos com o app', pageSize: 25 }), { icon: 'device' });
  }

  const APP_REPORT_TITLES = { app_assignments: 'Atribuições do aplicativo', app_failures: 'Dispositivos com falhas' };
  const INTUNE_INTENTS = { required: 'Obrigatória', available: 'Disponível', availableWithoutEnrollment: 'Disponível sem registro', uninstall: 'Desinstalação' };
  const INTUNE_TARGETS = {
    groupAssignmentTarget: 'Grupo incluído', exclusionGroupAssignmentTarget: 'Grupo excluído', allLicensedUsersAssignmentTarget: 'Todos os usuários licenciados',
    allDevicesAssignmentTarget: 'Todos os dispositivos', configurationManagerCollectionAssignmentTarget: 'Coleção do Configuration Manager',
  };
  const INTUNE_PUBLISHING = { published: 'Publicado', processing: 'Em processamento', notPublished: 'Não publicado' };
  function catalogPlatform(row) {
    if (row.platform && row.platform !== 'unknown') return row.platform;
    // Reports already delivered to this tab before the upgrade only contain the Graph subtype.
    const type = String(row.type || row.appType || '').replace(/^#?microsoft\.graph\./i, '').toLowerCase();
    const family = type.match(/^(?:managed)?(windows|win32|winget|ios|macos|android|linux|chromeos)/)?.[1] || type;
    return ({ windows: 'Windows', win32: 'Windows', winget: 'Windows', officesuiteapp: 'Windows', microsoftstoreforbusinessapp: 'Windows',
      ios: 'iOS/iPadOS', macos: 'macOS', android: 'Android', linux: 'Linux', chromeos: 'Chrome OS', webapp: 'Web' })[family] || t('Indeterminado');
  }

  function managedAppPanel(type, params, app) {
    const global = type === 'intune_assignments';
    const assignments = global || type === 'app_assignments';
    const title = global ? 'Atribuições do catálogo' : APP_REPORT_TITLES[type];
    const coverage = { assignment: 'Atribuição confirmada', none: 'Sem atribuições', unavailable: 'Consulta incompleta' };
    const label = (values, key) => t(values[key] || key || 'Indeterminado');
    return reportPanel(type, params, title, (p) => {
      const rows = assignments ? p.rows.map(r => {
        const applies = !r.coverage || r.coverage === 'assignment';
        const group = r.target === 'groupAssignmentTarget' || r.target === 'exclusionGroupAssignmentTarget';
        const targetKind = applies ? label(INTUNE_TARGETS, r.target) : '';
        return { ...r, platformLabel: catalogPlatform(app || r),
          intentLabel: applies ? label(INTUNE_INTENTS, r.intent) : '', targetKind,
          targetName: group ? (r.groupName || [t('Grupo sem nome visível'), r.groupId].filter(Boolean).join(' · ')) :
            r.collectionId ? r.collectionId : targetKind,
          coverageLabel: label(coverage, r.coverage || 'assignment') };
      }) : p.rows;
      const columns = assignments ? [
        ...(global ? [{ key: 'appName', label: 'Aplicativo' }] : []),
        ...(global || app ? [{ key: 'platformLabel', label: 'Plataforma' }] : []),
        { key: 'intentLabel', label: 'Intenção' }, { key: 'targetKind', label: 'Tipo de destino' },
        { key: 'targetName', label: 'Destino', wrap: true },
        ...(global ? [{ key: 'coverageLabel', label: 'Cobertura' }, { key: 'appId', label: 'ID do aplicativo', exportOnly: true }, { key: 'appType', label: 'Tipo do catálogo (Graph)', exportOnly: true }] : []),
        { key: 'groupName', label: 'Nome do grupo', exportOnly: true },
        { key: 'groupId', label: 'ID do grupo' }, { key: 'collectionId', label: 'ID da coleção', exportOnly: true },
        { key: 'filterType', label: 'Modo do filtro', value: (r) => ({ include: t('Inclusão'), exclude: t('Exclusão'), none: '—' })[r.filterType] || r.filterType },
        { key: 'filterId', label: 'ID do filtro' }, { key: 'id', label: 'ID da atribuição', exportOnly: true },
      ] : [
        { key: 'name', label: 'Dispositivo' }, { key: 'deviceId', label: 'ID do dispositivo' }, { key: 'user', label: 'Usuário' },
        { key: 'status', label: 'Estado', value: (r) => t(r.status === 'failed' ? 'Falha na instalação' : 'Falha na desinstalação') },
        { key: 'code', label: 'Código de erro' }, { key: 'detail', label: 'Detalhes' }, { key: 'version', label: 'Versão' },
        { key: 'modified', label: 'Última atualização', render: (r) => fmtDate(r.modified) },
      ];
      const none = (r) => r.coverage === 'none', unread = (r) => r.coverage === 'unavailable';
      const broad = (r) => r.coverage === 'assignment' && ['allLicensedUsersAssignmentTarget', 'allDevicesAssignmentTarget'].includes(r.target);
      const table = DataTable({ rows, columns, name: global ? type : type + '-' + params.id, sheet: title, pageSize: 25,
        emptyText: global ? 'Nenhum registro.' : assignments ? 'O Intune não retornou atribuições para este aplicativo.' : 'Nenhuma falha identificada nos registros retornados pelo Intune.',
        facets: assignments ? [
          ...(global ? [{ key: 'platformLabel', label: 'Plataforma' }, { key: 'appName', label: 'Aplicativo' }] : []),
          { key: 'intentLabel', label: 'Intenção' }, { key: 'targetKind', label: 'Tipo de destino' },
          { key: 'targetName', label: 'Destino' }, ...(global ? [{ key: 'coverageLabel', label: 'Cobertura' }] : []),
        ] : [],
        filters: global ? [{ id: 'none', label: 'Sem atribuições', fn: none }, { id: 'broad', label: 'Para toda a organização', fn: broad }, { id: 'unread', label: 'Consulta incompleta', fn: unread }] : [],
      });
      if (!global) return table;
      // Applications, not rows: one that goes to three groups is one application with assignments.
      const apps = (fn) => new Set(rows.filter(fn).map((r) => r.appId)).size, total = apps(() => true);
      const counted = (label, fn, id, more) => ({ label, value: rows.filter(fn).length, onclick: () => table.setFilter(id), ...more });
      return h('div', null, kpis([
        { label: 'Aplicativos no catálogo', value: total },
        { label: 'Com atribuições', value: apps((r) => r.coverage === 'assignment'), of: total },
        counted('Sem atribuições', none, 'none', { of: total, some: 'warn' }),
        counted('Atribuições para toda a organização', broad, 'broad'),
        counted('Consultas incompletas', unread, 'unread', { some: 'warn' }),
      ]), table);
    }, { icon: assignments ? 'users' : 'device', subtitle: global ? 'Consulte os aplicativos e seus destinos por intenção de implantação. Os grupos excluídos aparecem como alvos separados.' : params.name || params.id });
  }

  views.intune_assignments = () => managedAppPanel('intune_assignments', {});

  views.managed_apps = () => {
    // Taken when the screen opens. Left for the moment the report arrives, a run that failed kept the
    // platform asked for, and it was applied on some later visit.
    const platform = App.params.managedPlatform;
    delete App.params.managedPlatform;
    return managedApps(platform);
  };
  const managedApps = (platform) => reportPanel('managed_apps', {}, 'Apps gerenciados', (p) => {
    const open = (type, r) => modal(r.name || r.id, managedAppPanel(type, { id: r.id, name: (r.name || '').slice(0, 200) }, r));
    const appLink = (type, r, text, action) => {
      const title = t(action, { s: r.name || r.id });
      const count = type === 'app_failures';
      const label = count ? text + ' · ' + title : title;
      return h('button', { type: 'button', class: 'dt-drill' + (count && r.failedDevices > 0 ? ' has-failures' : ''), 'aria-label': label, title: label, onclick: () => open(type, r) }, raw(text));
    };
    const rows = p.rows.map(r => ({ ...r, platformLabel: catalogPlatform(r),
      stateLabel: t(INTUNE_PUBLISHING[r.state] || r.state || 'Indeterminado') }));
    const table = DataTable({ rows, name: 'intune-apps', sheet: 'Apps gerenciados', columns: [
      { key: 'name', label: 'Aplicativo', render: (r) => appLink('app_assignments', r, r.name || r.id, 'Ver atribuições de {s}') },
      { key: 'failedDevices', label: 'Falhas', xlLabel: 'Dispositivos com falhas', sortValue: (r) => r.failedDevices,
        render: (r) => appLink('app_failures', r, r.failedDevices == null ? t('Sem contagem') : num(r.failedDevices), 'Ver falhas de {s}'),
        export: (r) => r.failedDevices ?? t('Sem contagem') },
      { key: 'platformLabel', label: 'Plataforma' },
      { key: 'publisher', label: 'Publisher' },
      { key: 'type', label: 'Tipo do catálogo (Graph)' }, { key: 'stateLabel', label: 'Publicação' },
      { key: 'modified', label: 'Última atualização', render: (r) => fmtDate(r.modified) },
      { key: 'id', label: 'ID do aplicativo', exportOnly: true },
    ], facets: [{ key: 'platformLabel', label: 'Plataforma', initialValue: platform === 'unknown' ? t('Indeterminado') : platform },
      { key: 'stateLabel', label: 'Publicação' }, { key: 'publisher', label: 'Publisher' }], filters: [
      { id: 'failed', label: 'Com falhas', fn: (r) => r.failedDevices > 0 },
      { id: 'zero', label: 'Zero falhas', fn: (r) => r.failedDevices === 0 },
      { id: 'unknown', label: 'Sem contagem', fn: (r) => r.failedDevices == null },
    ] });
    return h('div', null, kpis([
      { label: 'Apps gerenciados', value: p.summary.apps }, { label: 'Apps com falhas confirmadas', value: p.summary.withFailures, some: 'danger', onclick: () => table.setFilter('failed') },
      { label: 'Apps sem contagem', value: p.summary.unknown, onclick: () => table.setFilter('unknown') },
    ]), table);
  }, { subtitle: 'Selecione o aplicativo para ver as atribuições ou a contagem de falhas para consultar os dispositivos. As contagens vêm do Microsoft Graph beta.' });

  /* ------------------------------------------------------------ actions: Intune remote actions */
  const DEV_ACTIONS = {
    sync: { label: 'Sincronizar', icon: 'sync', verb: 'Sincronizar', title: 'Check-in imediato no Intune', desc: 'O dispositivo recebe na hora as políticas, os aplicativos e as ações pendentes, sem esperar o ciclo automático (até 8 horas).', platforms: 'Windows, macOS, iOS/iPadOS e Android', rbac: 'Remote tasks → Sync devices' },
    restart: { label: 'Reiniciar', icon: 'restart', verb: 'Reiniciar', title: 'Reinício remoto', desc: 'Reinicia o dispositivo em até 5 minutos. No Windows o usuário vê um aviso; no macOS, iOS/iPadOS e Android pode não haver aviso — trabalho não salvo pode ser perdido.', platforms: 'Windows, macOS, iOS/iPadOS supervisionado e Android corporativo (dedicado, totalmente gerenciado ou AOSP)', rbac: 'Remote tasks → Reboot now', tone: 'warn', ack: true },
    quickScan: { label: 'Verificação rápida', icon: 'scan', verb: 'Executar verificação rápida', title: 'Verificação rápida do Microsoft Defender', desc: 'Verifica os locais onde malware costuma se instalar. Termina em minutos, sem impacto perceptível para o usuário.', platforms: 'Windows', rbac: 'Remote tasks → Windows defender' },
    fullScan: { label: 'Verificação completa', icon: 'scan', verb: 'Executar verificação completa', title: 'Verificação completa do Microsoft Defender', desc: 'Verifica todos os arquivos e processos em execução. Pode levar horas e consumir CPU e disco — prefira fora do horário de trabalho.', platforms: 'Windows', rbac: 'Remote tasks → Windows defender', tone: 'warn' },
    defenderUpdate: { label: 'Atualizar proteção', icon: 'shieldUp', verb: 'Atualizar a proteção', title: 'Atualizar a inteligência de segurança', desc: 'Baixa agora as definições mais recentes do Microsoft Defender Antivirus, sem esperar a atualização automática.', platforms: 'Windows', rbac: 'Remote tasks → Windows defender' },
  };
  const SYNC_RESULT = { ok: ['Comando enviado', 'ok'], not_found: ['Não encontrado', 'warn'], forbidden: ['Sem permissão (RBAC)', 'danger'], unsupported: ['Não suportado', 'warn'], error: ['Falha', 'danger'], skipped: ['Não processado', 'warn'] };
  /* Same estimates as the server (it refuses to start when the authorization would expire mid-way). */
  const syncNeed = (n) => Math.min(3000, 90 + Math.ceil(Math.max(1, n) / 160) * 30);
  /* The agents through which Intune itself commands a device: its MDM channel, alone or in co-management
     with Configuration Manager, Android Enterprise (Google's Android Device Policy) and Android (AOSP).
     Microsoft documents these actions for no other: Exchange ActiveSync, Configuration Manager alone
     (tenant attach has actions of its own), Jamf, Defender for Endpoint security management, Basic
     Mobility and Security, the Intune PC agent. A name that is not here is refused, never guessed. */
  const INTUNE_MDM = new Set(['mdm', 'easmdm', 'configurationmanagerclientmdm', 'configurationmanagerclientmdmeas', 'googleclouddevicepolicycontroller', 'intuneaosp']);
  const ANDROID_CORP = /^(androidEnterpriseDedicatedDevice|androidEnterpriseFullyManaged|androidAOSPUserOwnedDeviceEnrollment|androidAOSPUserlessDeviceEnrollment)$/;
  const isAosp = (r) => String(r.managementAgent || '').toLowerCase() === 'intuneaosp' || /^androidAOSP/.test(r.enrollmentType || '');
  /** '' when the Intune action applies to the device (the agents and platforms Microsoft documents), otherwise why not, in the reader's language. */
  const devWhy = (action, r) => {
    if (!r.intuneId) return t('Não gerenciado pelo Intune');
    const p = r.platform;
    // ChromeOS arrives through the Chrome Enterprise connector, whatever its agent is called.
    if (p === 'chromeos') return t(action === 'restart' ? 'ChromeOS: o Intune só reinicia dispositivos em modo quiosque ou em sessão de convidado gerenciada, que o inventário não distingue.' : 'ChromeOS é gerenciado pelo Google Admin; a ação não se aplica.');
    const a = String(r.managementAgent || '').toLowerCase();
    if (a && !INTUNE_MDM.has(a)) return t('Gerenciado por outro agente ({s}); as ações remotas do Intune exigem MDM.', { s: agentName(r) });
    if (action === 'sync') {
      if (p === 'linux') return t('O Intune não oferece a ação Sincronizar para Linux (o agente faz check-in sozinho).');
      // Microsoft's pages for both AOSP enrolments list their remote actions, and Sync is in neither list.
      if (isAosp(r)) return t('Android (AOSP): a Microsoft não lista Sincronizar entre as ações remotas destes dispositivos.');
      return '';
    }
    if (action === 'restart') {
      if (p === 'windows' || p === 'macos') return '';
      if (p === 'ios' || p === 'ipados') return r.supervised ? '' : t('iOS/iPadOS: o reinício remoto exige dispositivo supervisionado (Apple Business Manager/ADE).');
      // Work profiles, personal or corporate, are not in Microsoft's list for Restart.
      if (p === 'android') {
        const type = r.enrollmentType || '';
        if (ANDROID_CORP.test(type) || isAosp(r)) return '';
        // Without the type the device may be one of those: what is missing is the answer of Intune.
        return t(/^(unknown(FutureValue)?)?$/i.test(type) ? 'Android: o Intune não informou o tipo de registro deste dispositivo, e o reinício remoto só vale para os corporativos (dedicado, totalmente gerenciado ou AOSP). Confira no centro de administração do Intune.' : 'Android: o reinício remoto só vale para dispositivos corporativos (dedicado, totalmente gerenciado ou AOSP).');
      }
      return t('Plataforma sem reinício remoto no Intune.');
    }
    return p === 'windows' ? '' : t('Somente Windows (Microsoft Defender Antivirus).');
  };
  const MAIN_PLATFORMS = ['windows', 'macos', 'ios', 'android', 'linux'];
  /** Platform segments: the five main platforms are always shown (with 0 when absent), others only when present. */
  const platformSegments = (value, onChange) => {
    const P = (id) => (r) => (id === 'ios' ? r.platform === 'ios' || r.platform === 'ipados' : r.platform === id);
    const ic = { windows: 'device', macos: 'laptop', ios: 'phone', android: 'phone', linux: 'laptop', windowsServer: 'server', chromeos: 'laptop', other: 'box' };
    return { label: 'Plataforma', value, onChange, items: [
      { id: 'all', label: 'Todas', icon: icon('layers') },
      ...[['windows', 'Windows'], ['macos', 'macOS'], ['ios', 'iOS/iPadOS'], ['android', 'Android'], ['linux', 'Linux'], ['windowsServer', 'Windows Server'], ['chromeos', 'ChromeOS'], ['other', 'Outros']]
        .map(([id, label]) => ({ id, label, fn: P(id), icon: icon(ic[id]), always: MAIN_PLATFORMS.includes(id) })),
    ] };
  };
  /** Why the device list is empty: Intune unavailable (licence, permission) or devices not enrolled. */
  function intuneEmpty(p) {
    const m = p._meta || {}, entra = (p.rows || []).length;
    const perm = (App.me && App.me.permissions) || {};
    let title, body, steps = [], tone = 'info', act = null;
    if (m.intuneError === 'license') {
      title = 'Este tenant não tem o Microsoft Intune licenciado'; tone = 'warn';
      body = 'O Microsoft Graph respondeu que o serviço de gerenciamento de dispositivos não se aplica a este tenant.';
      steps = ['Atribua uma licença que inclua o Intune (Microsoft 365 E3/E5, Business Premium, EMS E3/E5 ou Intune Plano 1).', 'No Intune, confirme a autoridade de MDM e o registro automático de dispositivos.', 'Depois de registrar os dispositivos, clique em "Gerar novamente".'];
    } else if (m.intuneError === 'unavailable') {
      title = 'O serviço do Intune não respondeu para este tenant'; tone = 'warn';
      body = 'O Microsoft Graph não encontrou o serviço de gerenciamento de dispositivos (404). Costuma acontecer em tenants sem o Intune provisionado ou logo após a ativação da licença.';
      steps = ['Confirme no Intune admin center que o tenant tem a autoridade de MDM definida.', 'Aguarde alguns minutos e clique em "Gerar novamente".'];
    } else if (m.intuneError === 'forbidden' || m.intune === false) {
      title = 'O portal não conseguiu ler o Intune neste tenant'; tone = 'warn';
      if (CFG.tenancy === 'per_tenant') {
        body = 'O Microsoft Graph negou a leitura do Intune com a sua conta. Com permissões delegadas, a conta precisa de uma função com leitura do Intune e o aplicativo do seu tenant precisa da permissão DeviceManagementManagedDevices.Read.All.';
        steps = ['Confirme que a sua conta tem uma função com leitura do Intune (Intune Administrator, Global Reader ou uma função do RBAC do Intune).', 'Se o portal mostrar o aviso "Atualizar o aplicativo", um administrador atualiza o aplicativo do tenant.', 'Volte aqui e clique em "Gerar novamente".'];
      } else {
        body = 'A permissão de aplicativo DeviceManagementManagedDevices.Read.All não está aprovada neste tenant (ou foi revogada). Sem ela, os dispositivos do Intune não aparecem.';
        steps = ['Um Global Administrator ou Privileged Role Administrator aprova as permissões do aplicativo.', 'Volte aqui e clique em "Gerar novamente".'];
        if (perm.approveUrl) act = h('a', { class: 'btn primary sm', href: perm.approveUrl }, 'Aprovar permissões');
      }
    } else if (entra > 0) {
      title = t('{n} dispositivo(s) no Entra ID, nenhum registrado no Intune', { n: num(entra) });
      body = 'Os dispositivos existem no diretório, mas não estão inscritos no Intune — por isso não podem receber ações remotas.';
      steps = ['Entra ID → Mobilidade (MDM e WIP) → Microsoft Intune: defina o escopo de usuário do MDM (Alguns/Todos).', 'Windows: registro automático (Autopilot ou ingresso no Entra); macOS/iOS: Apple Business Manager (ADE) ou Portal da Empresa; Android: Android Enterprise.', 'Verifique as restrições de registro do Intune (plataforma, propriedade pessoal, limite por usuário).'];
    } else {
      title = 'Nenhum dispositivo neste tenant';
      body = 'O Microsoft Entra ID e o Intune não retornaram dispositivos.';
    }
    return h('div', { class: 'empty-state ' + tone },
      h('div', { class: 'es-ic' }, icon('device')),
      h('div', { class: 'es-body' }, h('strong', null, title), h('p', null, body), steps.length ? h('ol', { class: 'steps' }, ...steps.map((x) => h('li', null, x))) : null,
        h('div', { class: 'es-act' }, act, h('a', { class: 'btn sm', href: 'https://intune.microsoft.com/#view/Microsoft_Intune_DeviceSettings/DevicesMenu/~/allDevices', target: '_blank', rel: 'noopener' }, 'Abrir o Intune admin center'))));
  }
  /** Confirmation + execution of an Intune remote action on a list of devices (also used from the device details). */
  function deviceActionDialog(list, action, onDone) {
    const A = DEV_ACTIONS[action];
    const byP = {};
    list.forEach((r) => { const k = PLATFORM[r.platform] || r.platform; byP[k] = (byP[k] || 0) + 1; });
    const ack = A.ack ? h('input', { type: 'checkbox' }) : null;
    const intro = h('div', null,
      h('div', { class: 'act-sum' }, ...Object.entries(byP).map(([k, v]) => h('span', { class: 'role-chip' }, raw(t(k) + ' · ' + num(v))))),
      h('p', { class: 'lead-sm' }, A.desc),
      A.tone === 'warn' && !A.ack ? h('div', { class: 'alert warn' }, h('strong', null, 'Atenção: '), A.desc) : null,
      ack ? h('label', { class: 'opt ack' }, ack, h('span', null, h('strong', null, 'Entendo que os dispositivos serão reiniciados. '), 'Avise os usuários antes quando possível.')) : null,
      h('ul', { class: 'act-notes' },
        h('li', null, 'O comando sai agora; cada dispositivo executa quando estiver ligado e conectado (Windows via WNS, Apple e Android via push).'),
        h('li', null, t('Executado como {s}. O Intune registra a ação no log de auditoria em seu nome.', { s: App.me.user.upn })),
        h('li', null, t('Permissão do Intune necessária: {s} (ou função Intune Administrator).', { s: A.rbac })),
        !Actions.ready('intune') && CFG.tenancy !== 'per_tenant' ? h('li', null, 'Na primeira vez, uma janela da Microsoft confirma a autorização (normalmente sem senha, pelo SSO).') : null));
    const dlg = actionDialog(t('{a}: {n} dispositivo(s)', { a: t(A.label), n: num(list.length) }), intro, t(A.verb), 'intune', (res) => {
      const s = res.summary || {};
      const out = h('div', { class: 'rp-flow' }, haltNote(s), kpis([{ label: 'Comandos enviados', value: s.ok, some: 'ok' }, { label: 'Falhas', value: s.failed, cls: s.failed ? 'danger' : 'ok' }, ...(s.skipped ? [{ label: 'Não processados', value: s.skipped, cls: 'warn' }] : [])]));
      out.append(DataTable({ rows: res.rows || [], name: 'acao-dispositivos-resultado', compact: true, pageSize: 25, columns: [
        { key: 'name', label: 'Dispositivo', render: (r) => raw(r.name || r.id) }, { key: 'os', label: 'Plataforma', render: (r) => t(r.os || '—') },
        { key: 'status', label: 'Resultado', render: (r) => badge(...(SYNC_RESULT[r.status] || [r.status, ''])), export: (r) => (SYNC_RESULT[r.status] || [r.status])[0] },
        { key: 'message', label: 'Detalhe', wrap: true, render: (r) => reason(r.message), export: (r) => reason(r.message) },
      ] }));
      return out;
    }, (res) => { toast(t('{n} dispositivo(s) receberam o comando.', { n: num((res.summary || {}).ok || 0) }), 'ok'); if (onDone) onDone(res); });
    if (A.tone === 'warn') dlg.go.classList.add('warn');
    if (ack) { dlg.go.disabled = true; ack.onchange = () => { if (!dlg.busy) dlg.go.disabled = !ack.checked; }; }
    // This confirmation has a name of its own: if the request reaches the server twice (a retry after the
    // authorization, a repeated POST), the server answers with the job it already has and the devices get one command.
    const requestId = window.crypto?.randomUUID?.();
    dlg.go.onclick = () => { if (ack && !ack.checked) return; if (ack) ack.disabled = true; authorizeThen('intune', dlg, () => ({ action, confirm: action + ':' + list.length, ...(requestId ? { request_id: requestId } : {}), devices: list.map((r) => ({ id: r.intuneId, name: r.name, os: PLATFORM[r.platform] || r.platform })) }), syncNeed(list.length)); };
  }

  views.sync = () => reportPanel('devices', { stale_days: staleDays() }, 'Ações em dispositivos', (p) => {
    const run = Actions.can('intune');
    const rows = (p.rows || []).filter((r) => r.intuneId);
    // One rule for the indicator and for the list it opens: every Intune device without a check-in for a week.
    const lateSync = (r) => r.daysSinceSync == null || r.daysSinceSync > 7;
    const box = h('div');
    if (!rows.length) { box.append(intuneEmpty(p)); return box; }
    let action = DEV_ACTIONS[App.params.devAction] ? App.params.devAction : 'sync';
    const sel = new Set();
    const why = (r) => devWhy(action, r);
    const hero = h('div', { class: 'action-hero' });
    // A group of radio buttons for the keyboard too: the arrows move the choice and Tab stops once, on the chosen one.
    const picker = h('div', { class: 'act-picker', role: 'radiogroup', 'aria-label': t('Ação'), onkeydown: (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const keys = Object.keys(DEV_ACTIONS);
      setAction(keys[(keys.indexOf(action) + step + keys.length) % keys.length]);
    } });
    const kpiSlot = h('div');
    const gate = Actions.gate('intune', 'Executar ações remotas');
    const drawHero = () => {
      const A = DEV_ACTIONS[action];
      hero.className = 'action-hero' + (A.tone ? ' ' + A.tone : '');
      hero.innerHTML = '';
      hero.append(h('div', { class: 'ah-ic' }, icon(A.icon)), h('div', null, h('strong', null, A.title), h('p', null, A.desc),
        h('div', { class: 'ah-meta' }, h('span', null, icon('device'), t('Plataformas: {s}', { s: t(A.platforms) })), h('span', null, icon('key'), t('RBAC: {s}', { s: A.rbac })))));
      // The buttons are made again at each choice: the keyboard stays on the chosen one, not back at the top of the page.
      const held = picker.contains(document.activeElement);
      picker.innerHTML = '';
      for (const [k, X] of Object.entries(DEV_ACTIONS)) {
        const n = rows.filter((r) => !devWhy(k, r)).length;
        picker.append(h('button', { type: 'button', role: 'radio', 'aria-checked': k === action ? 'true' : 'false', tabindex: k === action ? '0' : '-1', class: 'act-pick' + (k === action ? ' on' : '') + (X.tone ? ' ' + X.tone : ''), onclick: () => setAction(k) },
          icon(X.icon), h('span', null, X.label), h('span', { class: 'chip-n', title: t('{n} elegível(is)', { n: num(n) }) }, raw(num(n)))));
      }
      if (held) picker.querySelector('[aria-checked="true"]')?.focus();
      const can = rows.filter((r) => !why(r));
      const stale = rows.filter(lateSync);
      kpiSlot.innerHTML = '';
      kpiSlot.append(kpis([
        { label: 'Gerenciados pelo Intune', value: rows.length, onclick: () => table.setSegment('all') },
        { label: t('Elegíveis: {s}', { s: t(A.label) }), value: can.length, onclick: () => table.setFilter('eligible') },
        { label: 'Sem sincronizar há 7+ dias', value: stale.length, cls: stale.length ? 'warn' : 'ok', onclick: () => table.setFilter('stale') },
        { label: 'Não conformes', value: rows.filter((r) => String(r.compliance).toLowerCase() === 'noncompliant').length, some: 'danger', onclick: () => table.setFilter('noncompliant') },
      ]));
    };
    const setAction = (k) => {
      action = k; App.params.devAction = k;
      let dropped = 0;
      for (const r of rows) if (sel.has(r.intuneId) && why(r)) { sel.delete(r.intuneId); dropped++; }
      if (dropped) toast(t('{n} dispositivo(s) removido(s) da seleção: a ação escolhida não se aplica a eles.', { n: num(dropped) }), 'warn');
      drawHero(); drawBar(); table.redraw();
    };
    const bar = h('div', { class: 'selbar' });
    const quick = h('div', { class: 'quick-sel' });
    const drawQuick = () => {
      if (!table) return;
      quick.innerHTML = '';
      const visible = table.currentRows().filter((r) => !why(r) && run);
      const notSel = visible.filter((r) => !sel.has(r.intuneId));
      put(quick, h('span', { class: 'muted small' }, t('{a} elegível(is) nesta lista para "{b}"', { a: num(visible.length), b: t(DEV_ACTIONS[action].label) })),
        visible.length ? h('button', { type: 'button', class: 'btn sm', disabled: !notSel.length, onclick: () => { notSel.forEach((r) => sel.add(r.intuneId)); refresh(); } }, icon('check'), notSel.length ? t('Selecionar os {n} exibidos', { n: num(notSel.length) }) : t('Todos os exibidos estão selecionados')) : null);
    };
    function drawBar() {
      bar.innerHTML = '';
      bar.classList.toggle('show', sel.size > 0);
      drawQuick();
      if (!sel.size) return;
      const A = DEV_ACTIONS[action];
      const over = sel.size > DEV_MAX;
      const byP = {};
      for (const r of rows) if (sel.has(r.intuneId)) { const k = PLATFORM[r.platform] || r.platform; byP[k] = (byP[k] || 0) + 1; }
      bar.append(h('div', { class: 'sb-txt' }, h('strong', null, t('{n} selecionado(s)', { n: num(sel.size) })), h('span', null, raw(Object.entries(byP).map(([k, v]) => t(k) + ' ' + num(v)).join(' · ')))),
        h('div', { class: 'sb-act' },
          h('button', { class: 'btn sm', type: 'button', onclick: () => { sel.clear(); refresh(); } }, 'Limpar seleção'),
          h('button', { class: 'btn primary' + (A.tone === 'warn' ? ' warn' : ''), type: 'button', disabled: !run || over, onclick: () => deviceActionDialog(rows.filter((r) => sel.has(r.intuneId)), action, () => { sel.clear(); refresh(); }) }, icon(A.icon), t('{a} ({n})', { a: t(A.label), n: num(sel.size) }))));
      if (over) bar.append(h('small', { class: 'sb-note warn' }, t('Selecione no máximo {n} dispositivos por execução.', { n: num(DEV_MAX) })));
    }
    const refresh = () => { drawBar(); table.redraw(); };
    let table = null;
    table = DataTable({
      rows, name: 'acoes-dispositivos', pageSize: 50,
      segments: platformSegments(App.params.syncPlatform || 'all', (id) => { App.params.syncPlatform = id; }),
      onDraw: () => drawQuick(),
      select: { set: sel, id: (r) => r.intuneId, can: (r) => !why(r) && run, why: (r) => why(r) || Actions.reason('intune'), onChange: () => drawBar() },
      searchKeys: ['name', 'primaryUser', 'serial', 'model', 'osRelease', 'osVersion', 'category'],
      onRowClick: deviceDetail,
      columns: [
        { key: 'name', label: 'Dispositivo' },
        { key: 'platform', label: 'Plataforma', render: (r) => PLATFORM[r.platform] || r.platform, export: (r) => PLATFORM[r.platform] || r.platform },
        { key: 'osRelease', label: 'Versão', render: (r) => raw(r.osRelease || r.osVersion || '—'), export: (r) => r.osRelease || r.osVersion },
        { key: 'primaryUser', label: 'Usuário principal', render: (r) => raw(r.primaryUser || '—') },
        { key: 'lastSyncIntune', label: 'Última sincronização', render: (r) => fmtDate(r.lastSyncIntune), export: (r) => r.lastSyncIntune, sortValue: (r) => r.lastSyncIntune || '' },
        { key: 'compliance', label: 'Conformidade', render: (r) => { const c = COMPLIANCE[String(r.compliance || '').toLowerCase()] || [r.compliance || '—', '']; return badge(c[0], c[1]); }, export: (r) => (COMPLIANCE[String(r.compliance || '').toLowerCase()] || [r.compliance])[0] },
        { key: 'eligible', label: 'Ação escolhida', sortValue: (r) => (why(r) ? 1 : 0), render: (r) => { const w = why(r); const b = w ? badge('Não se aplica', '') : badge('Elegível', 'ok'); if (w) b.title = w; return b; }, export: (r) => why(r) || t('Elegível') },
        { key: 'serial', label: 'Serial', exportOnly: true }, { key: 'model', label: 'Modelo', exportOnly: true }, { key: 'enrollmentType', label: 'Tipo de registro', exportOnly: true, export: (r) => ENROLL[r.enrollmentType] || r.enrollmentType },
      ],
      filters: [
        { id: 'eligible', label: 'Elegíveis para a ação', fn: (r) => !why(r) },
        { id: 'stale', label: 'Sem sincronizar há 7+ dias', fn: lateSync },
        { id: 'noncompliant', label: 'Não conformes', fn: (r) => String(r.compliance).toLowerCase() === 'noncompliant' },
        { id: 'selected', label: 'Selecionados', fn: (r) => sel.has(r.intuneId) },
        { id: 'unsupported', label: 'Não se aplica', fn: (r) => !!why(r) },
      ],
    });
    drawHero();
    drawBar();
    box.append(picker, hero);
    if (gate) box.append(gate);
    box.append(kpiSlot, quick, table, bar);
    return box;
  }, { subtitle: 'Selecione dispositivos do Intune para sincronizar ou reiniciar, iniciar uma verificação do Defender ou atualizar suas assinaturas. As ações usam as permissões da sua conta.', graphSource: '/deviceManagement/managedDevices/{id}/syncDevice /deviceManagement/managedDevices/{id}/rebootNow /deviceManagement/managedDevices/{id}/windowsDefenderScan /deviceManagement/managedDevices/{id}/windowsDefenderUpdateSignatures' });

  /* What other packs use from this one. */
  Object.assign(P, { APP_REPORT_TITLES, appDevicesPanel, compliancePanel, deviceScoreInventory, managedAppPanel, openScoreBaseline });
});
