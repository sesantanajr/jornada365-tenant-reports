/* Tenant Jornada365 — Microsoft 365 usage, mailboxes with their archive actions, and storage.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const {
    actionDialog, Actions, api, App, APP, authorizeThen, badge, barList, bytes, CFG, DataTable, donut, h, haltNote, icon, isoDay, J, kpis, kv, list,
    MBX_MAX, meter, modal, num, pctOf, raw, reason, reportPanel, stamp, t, toast, toneFor, views, vizCard, vizRow, yesNo,
  } = P;

  /* M365 usage */
  views.usage = () => {
    const wrap = h('div');
    const services = { exchange: 'Exchange', teams: 'Teams', sharePoint: 'SharePoint', oneDrive: 'OneDrive' };
    const usagePercent = new Intl.NumberFormat(CFG.intl || 'pt-BR', { style: 'percent', maximumFractionDigits: 2 });
    const statuses = { active: 'Com atividade', inactive: 'Sem atividade no período', unknown: 'Dados insuficientes', unknownAccount: 'Conta sem situação informada', deleted: 'Excluído', unlicensed: 'Sem licença nos quatro serviços' };
    const period = h('select', { class: 'j365-input', 'aria-label': 'Período' }, ...['D7', 'D30', 'D90', 'D180'].map(d => h('option', { value: d, selected: d === (App.params.usagePeriod || 'D30') }, t('{n} dias', { n: d.slice(1) }))));
    // The form moves into the panel just built: whoever was on it with the keyboard stays on it.
    const form = h('form', { class: 'rp-form', onsubmit: e => { e.preventDefault(); const held = form.contains(document.activeElement) ? document.activeElement : null; draw(); held?.focus(); } }, h('label', null, h('span', null, 'Período'), period), h('button', { class: 'btn sm glass', type: 'submit' }, 'Aplicar'));
    const present = value => value === null || value === undefined ? '—' : num(value);
    const status = r => t(statuses[r.usageStatus] || 'Dados insuficientes');
    const serviceStatus = code => code === 'unlicensed' ? t('Sem licença') : code === 'unknownLicense' ? t('Licença não informada') : t(statuses[code] || 'Dados insuficientes');
    function draw() {
      wrap.replaceChildren();
      App.params.usagePeriod = period.value;
      wrap.append(reportPanel('usage', { period: period.value }, 'Uso e adoção', p => {
        const s = p.summary || {}, rows = p.rows || [], hidden = !!p._meta?.concealed;
        const box = h('div', { class: 'usage-review' });
        const current = Array.isArray(s.services);
        App.namesConcealed = hidden;
        if (hidden) box.append(concealedBanner());
        const linked = id => () => table.setFilter(id);
        if (current) {
          box.append(kpis([
            { label: 'Contas com serviço licenciado', value: s.eligible },
            { label: 'Com atividade', value: s.activeUsers, onclick: linked('active') },
            { label: 'Sem atividade no período', value: s.licensedNoActivity, some: 'warn', onclick: linked('inactive') },
            { label: 'Atividade inconclusiva', value: s.insufficient, onclick: linked('incomplete') },
          ]));
          const range = s.startDate && s.refreshDate ? t('De {a} a {b} (UTC)', { a: isoDay(s.startDate), b: isoDay(s.refreshDate) }) : t('Período sem data de referência da Microsoft');
          box.append(h('div', { class: 'usage-caption' }, h('h3', null, 'Adoção por serviço'), h('span', null, raw(range))),
            h('p', { class: 'usage-help' }, 'A adoção divide as contas com atividade pelas contas com licença confirmada no próprio serviço. Cada pessoa pode aparecer em mais de uma linha.'));
          const adoption = DataTable({ rows: s.services, name: 'adocao-por-servico', sheet: 'Adoção por serviço', compact: true, columns: [
            { key: 'name', label: 'Serviço', render: r => h('strong', null, raw(r.name)) },
            { key: 'pct', label: 'Adoção (%)', render: r => r.pct == null ? '—' : h('span', { class: 'usage-rate' }, raw(usagePercent.format(r.pct / 100)), h('span', { class: 'usage-track', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.min(100, Math.max(0, r.pct)) + '%' }))) },
            { key: 'licensed', label: 'Com licença confirmada', render: r => present(r.licensed) }, { key: 'active', label: 'Com atividade', render: r => present(r.active) },
            { key: 'inactive', label: 'Sem atividade no período', render: r => r.inactive ? h('button', { type: 'button', class: 'usage-filter', 'aria-label': t('Ver contas sem atividade em {s}', { s: r.name }), onclick: linked('idle-' + r.key) }, raw(num(r.inactive)), h('span', { 'aria-hidden': 'true' }, '›')) : raw('0') },
            { key: 'unknown', label: 'Atividade inconclusiva', exportOnly: true }, { key: 'unknownLicense', label: 'Licença não informada', exportOnly: true },
            { key: 'startDate', label: 'Início do período', exportOnly: true, export: () => s.startDate }, { key: 'refreshDate', label: 'Fim do período', exportOnly: true, export: () => s.refreshDate },
          ] });
          adoption.classList.add('usage-services');
          box.append(adoption);
          const gaps = s.services.filter(r => r.unknown || r.unknownLicense);
          if (gaps.length || s.unknownAccount) {
            const coverage = gaps.map(r => t('{s} · {a} com atividade inconclusiva, {b} sem licença informada', { s: r.name, a: num(r.unknown), b: num(r.unknownLicense) }));
            if (s.unknownAccount) coverage.push(t('Contas sem situação informada: {n}', { n: num(s.unknownAccount) }));
            box.append(h('details', { class: 'usage-details' }, h('summary', null, 'Cobertura parcial dos dados'), h('ul', null, ...coverage.map(item => h('li', null, raw(item))))));
          }
        } else box.append(h('p', { class: 'note' }, 'Gere o relatório novamente para calcular a adoção por licença de serviço.'));
        box.append(h('div', { class: 'usage-caption' }, h('h3', null, 'Revisão por conta')),
          h('p', { class: 'usage-help' }, 'Revise as contas sem atividade antes de alterar licenças. O relatório cobre Exchange, Teams, SharePoint e OneDrive. As datas mostram a última atividade conhecida, inclusive antes do período.'));
        const table = DataTable({ rows, name: 'uso-m365', sheet: 'Revisão por conta', onRowClick: r => modal(hidden ? t('Usuário (oculto)') : (r.displayName || r.upn), kv([
          ['UPN', raw(r.upn || '—')], ['Situação no período', raw(status(r))], ['Produtos', r.products?.length ? raw(r.products.join(', ')) : '—'],
          ...Object.entries(services).map(([key, name]) => [name, raw(serviceStatus(r.serviceStatus?.[key]) + ' · ' + (isoDay(r[key]) || '—'))]),
          ['Mensagens Teams', present(r.teamsMessages)], ['Reuniões Teams', present(r.teamsMeetings)], ['Chamadas Teams', present(r.teamsCalls)], ['Atualização do Teams', isoDay(r.teamsRefreshDate)],
        ])), columns: [
          hidden ? { key: 'upn', label: 'Usuário (oculto)', render: r => h('span', { class: 'mono muted', title: r.upn }, raw(r.upn ? r.upn.slice(0, 8) + '…' : '—')) } : { key: 'displayName', label: 'Usuário' },
          { key: 'usageStatus', label: 'Situação no período', render: r => badge(status(r), r.usageStatus === 'inactive' ? 'warn' : r.usageStatus === 'active' ? 'ok' : ''), export: status },
          ...(hidden ? [] : [{ key: 'upn', label: 'UPN' }]),
          { key: 'products', label: 'Produtos', render: r => r.products?.length ? h('span', { title: r.products.join('\n') }, raw(r.products[0] + (r.products.length > 1 ? ' (+' + (r.products.length - 1) + ')' : ''))) : '—', export: r => r.products },
          ...Object.entries(services).map(([key, name]) => ({ key, label: name, render: r => isoDay(r[key]), export: r => r[key] })),
          ...Object.entries(services).map(([key, name]) => ({ key: key + 'Status', label: t('Situação · {s}', { s: name }), exportOnly: true, export: r => serviceStatus(r.serviceStatus?.[key]) })),
          { key: 'teamsMessages', label: 'Mensagens Teams', render: r => present(r.teamsMessages) }, { key: 'teamsMeetings', label: 'Reuniões Teams', render: r => present(r.teamsMeetings) }, { key: 'teamsCalls', label: 'Chamadas Teams', render: r => present(r.teamsCalls) },
          { key: 'teamsRefreshDate', label: 'Atualização do Teams', exportOnly: true }, { key: 'deleted', label: 'Excluído', exportOnly: true },
        ], filters: [
          { id: 'inactive', label: 'Sem atividade no período', fn: r => r.usageStatus === 'inactive' },
          { id: 'active', label: 'Com atividade', fn: r => r.usageStatus === 'active' },
          { id: 'incomplete', label: 'Atividade inconclusiva', fn: r => r.usageStatus === 'unknown' && Object.values(r.serviceStatus || {}).some(v => ['active', 'inactive', 'unknown'].includes(v)) },
          ...Object.entries(services).map(([key, name]) => ({ id: 'idle-' + key, label: t('{s} sem atividade', { s: name }), fn: r => r.deleted === false && r.serviceStatus?.[key] === 'inactive' })),
          { id: 'deleted', label: 'Excluídos', fn: r => r.deleted === true },
        ] });
        box.append(table);
        return box;
      }, { subtitle: 'Identifique quais serviços licenciados foram utilizados e quais contas merecem uma revisão de adoção.', graphSource: '/reports/getOffice365ActiveUserDetail /reports/getTeamsUserActivityUserDetail', controls: form }));
    }
    draw();
    return wrap;
  };

  /* ------------------------------------------------- shared: concealed names (usage reports) */
  const REPORT_SETTINGS_URL = 'https://admin.microsoft.com/#/Settings/Services/:/Settings/L1/Reports';
  /**
   * Shows (conceal=false) or conceals again the names in the tenant's Microsoft 365 usage reports, with the
   * admin's delegated token (Graph PATCH /admin/reportSettings), then regenerates the usage reports.
   * Must be called from a click: the Microsoft authorization opens in a popup.
   */
  function setReportNames(conceal, btn) {
    const cap = 'reports';
    const run = async () => {
      if (btn) btn.disabled = true;
      try {
        const r = await api('actions/reports', { method: 'POST', body: { conceal } });
        App.namesConcealed = !!r.concealed;
        for (const k of Object.keys(App.cache)) if (/^(mailboxes|storage|usage)\b/.test(k)) delete App.cache[k];
        toast(t(r.concealed ? 'Nomes ocultados novamente nos relatórios de uso.' : 'Nomes exibidos. Gerando os relatórios novamente — a Microsoft pode levar alguns minutos para aplicar.'), 'ok', 7000);
        App.go(App.view, true);
      } catch (e) {
        if (e.data && e.data.code === 'j365_action_auth') { Actions.until[cap] = 0; toast(t('A autorização expirou. Clique de novo para autorizar.'), 'warn', 6000); }
        else if (e.message !== 'unauthenticated') toast(e.message, 'danger', 9000);
      } finally { if (btn) btn.disabled = false; }
    };
    if (Actions.ready(cap, 60)) run();
    else Actions.authorize(cap).then(run).catch((p) => Actions.explain(cap, p));
  }
  function concealedBanner() {
    const info = Actions.info('reports');
    const can = !!(info.enabled && info.allowed);
    const steps = h('ol', { class: 'steps' },
      h('li', null, 'Um Global Administrator abre o Microsoft 365 admin center → Configurações → Configurações da organização → Serviços → Relatórios.'),
      h('li', null, 'Desmarca "Exibir nomes ocultos de usuários, grupos e sites em todos os relatórios" e salva (confirme antes com a política de privacidade da empresa).'),
      h('li', null, 'Aguarde alguns minutos e clique em "Gerar novamente".'));
    return h('div', { class: 'concealed' },
      h('div', { class: 'conc-ic' }, icon('eyeOff')),
      h('div', { class: 'conc-body' },
        h('strong', null, 'A Microsoft está ocultando os nomes neste tenant'),
        h('p', null, 'Os relatórios de uso (caixas de correio, OneDrive, SharePoint e adoção) chegam com códigos no lugar de nomes e e-mails. É a configuração de privacidade dos relatórios do Microsoft 365 admin center, ligada por padrão desde 2021 — por isso não dá para identificar nem agir sobre as contas.'),
        h('div', { class: 'conc-act' },
          h('button', { class: 'btn primary sm', type: 'button', disabled: !can, title: Actions.reason('reports') || null, onclick: (e) => setReportNames(false, e.currentTarget) }, icon('eye'), 'Mostrar nomes reais'),
          h('a', { class: 'btn sm', href: REPORT_SETTINGS_URL, target: '_blank', rel: 'noopener' }, 'Abrir no Microsoft 365 admin center')),
        h('small', null, can
          ? 'Um clique altera essa configuração do tenant com a sua conta e gera o relatório de novo. Vale para todos os relatórios de uso do Microsoft 365, fica registrado na auditoria e pode ser desfeito em Configurações → Privacidade dos relatórios.'
          : (info.enabled ? 'Somente um Global Administrator (atribuição ativa) pode alterar essa configuração — pelo botão acima ou manualmente:' : 'Para exibir os nomes, um Global Administrator altera a configuração manualmente:')),
        can ? null : steps));
  }
  const shortId = (v) => (v ? String(v).slice(0, 8).toLowerCase() + '…' : '—');
  const pctCls = (p) => (p === null || p === undefined ? '' : p >= 90 ? 'danger' : p >= 80 ? 'warn' : '');
  const usage = (used, cap, pct) => h('div', { class: 'usage-cell' }, pct === null || pct === undefined ? null : meter(pct, pctCls(pct)), h('small', null, raw(bytes(used) + (cap ? ' / ' + bytes(cap) : ''))));
  const download = (text, file, type = 'text/plain') => { const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' })); const a = h('a', { href: url, download: file }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); };
  const archiveNeed = (n, ae, mfa, op = 'enable') => Math.min(3000, 90 + Math.max(1, n) * 3 * (op === 'enable' ? 1 + (ae ? 1 : 0) + (mfa ? 1 : 0) : 1));

  /* ------------------------------------------------------------ Exchange mailboxes */
  const QUOTA = { ok: ['Normal', 'ok'], warning: ['Em aviso', 'warn'], send_blocked: ['Não envia', 'danger'], blocked: ['Não envia nem recebe', 'danger'] };
  const ARCH_RESULT = { ok: ['Ativado', 'ok'], already: ['Já estava ativo', 'info'], error: ['Falha', 'danger'], skipped: ['Ignorado', ''], unlicensed: ['Sem licença elegível', 'warn'], off: ['—', ''] };
  const ARCH_OFF = { ok: ['Arquivo desativado', 'warn'], already: ['Já estava sem arquivo', 'info'], error: ['Falha', 'danger'], skipped: ['Ignorado', ''], off: ['—', ''] };
  // What Microsoft writes as the type of a mailbox; any other text is shown as it came.
  const MBX_TYPE = { user: 'Usuário', shared: 'Compartilhada' };
  const mbxType = (r) => MBX_TYPE[String(r.type).toLowerCase()] || r.type;
  // Mailboxes that already went through each operation on this page. The usage report takes up to 48 h to
  // show a change, so a list longer than one run would otherwise start from the same mailboxes every time.
  const reached = { enable: new Set(), process: new Set(), disable: new Set() };
  const mbxKey = (upn) => String(upn || '').toLowerCase();
  const MBX_OPS = {
    enable: { label: 'Ativar arquivamento', icon: 'archive', verb: 'Executar' },
    process: { label: 'Processar agora', icon: 'play', verb: 'Processar agora' },
    disable: { label: 'Desativar arquivo morto', icon: 'trash', verb: 'Desativar o arquivo morto', tone: 'danger' },
  };
  // PowerShell treats ' and the typographic quotes U+2018–U+201B alike inside single-quoted strings.
  const psQuote = (s) => "'" + String(s).replace(/['‘-‛]/g, (c) => c + c) + "'";
  function archiveScript(list, op, autoExpand, mfa) {
    const head = [
      '# ' + APP + ' — ' + t(MBX_OPS[op].label) + ' (' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC)',
      '# ' + t('Requer o módulo ExchangeOnlineManagement e a função Exchange Administrator (ou Recipient Management).'),
      '#Requires -Modules ExchangeOnlineManagement',
      "$ErrorActionPreference = 'Stop'",
    ];
    const boxes = ['$Mailboxes = @(', ...list.map((m, i) => `  @{ Upn = ${psQuote(m.upn)}; Eligible = $${m.expandOk ? 'true' : 'false'} }${i < list.length - 1 ? ',' : ''}`), ')', 'Connect-ExchangeOnline -ShowBanner:$false'];
    const tail = ['$Log | Format-Table -AutoSize', "$Log | Export-Csv -Path \".\\j365-" + op + "-$(Get-Date -Format yyyyMMdd-HHmm).csv\" -NoTypeInformation -Encoding UTF8", 'Disconnect-ExchangeOnline -Confirm:$false'];
    let body;
    if (op === 'disable') {
      body = [
        '# ' + t('ATENÇÃO: o conteúdo do arquivo não volta para a caixa principal. Ele pode ser reconectado em até 30 dias; depois a Microsoft o exclui permanentemente.'),
        '$Apply = $false   # ' + t('mude para $true para executar de verdade (com $false o script só simula, -WhatIf)'),
        ...boxes,
        '$Log = foreach ($m in $Mailboxes) {',
        '  $r = [ordered]@{ Mailbox = $m.Upn; Archive = ""; Error = "" }',
        '  try {',
        '    $mbx = Get-Mailbox -Identity $m.Upn',
        "    if ($mbx.ArchiveGuid -eq [guid]::Empty) { $r.Archive = 'NoArchive' }",
        "    elseif ($Apply) { Disable-Mailbox -Identity $m.Upn -Archive -Confirm:$false | Out-Null; $r.Archive = 'Disabled' }",
        "    else { Disable-Mailbox -Identity $m.Upn -Archive -WhatIf; $r.Archive = 'WhatIf' }",
        '  } catch { $r.Error = $_.Exception.Message }',
        '  [pscustomobject]$r',
        '}',
      ];
    } else if (op === 'process') {
      body = [...boxes, '$Log = foreach ($m in $Mailboxes) {', '  $r = [ordered]@{ Mailbox = $m.Upn; Processing = ""; Error = "" }', "  try { Start-ManagedFolderAssistant -Identity $m.Upn; $r.Processing = 'Started' } catch { $r.Error = $_.Exception.Message }", '  [pscustomobject]$r', '}'];
    } else {
      body = [
        '$AutoExpand = $' + (autoExpand ? 'true' : 'false') + '   # ' + t('irreversível: não pode ser desativada depois'),
        '$StartProcessing = $' + (mfa ? 'true' : 'false'),
        ...boxes,
        '$Log = foreach ($m in $Mailboxes) {',
        '  $r = [ordered]@{ Mailbox = $m.Upn; Archive = ""; AutoExpand = ""; Processing = ""; Error = "" }',
        '  try {',
        '    $mbx = Get-Mailbox -Identity $m.Upn',
        "    if ($mbx.ArchiveStatus -eq 'Active' -or $mbx.ArchiveGuid -ne [guid]::Empty) { $r.Archive = 'AlreadyEnabled' }",
        '    else {',
        '      try { Enable-Mailbox -Identity $m.Upn -Archive | Out-Null }',
        "      catch { if ($_.Exception.Message -match 'disconnect of shard') { Set-Mailbox -Identity $m.Upn -RemoveDisabledArchive -Confirm:$false; Enable-Mailbox -Identity $m.Upn -Archive | Out-Null } else { throw } }",
        "      $r.Archive = 'Enabled'",
        '    }',
        '    if ($AutoExpand) {',
        "      if (-not $m.Eligible) { $r.AutoExpand = 'SkippedNoLicense' }",
        "      elseif ($mbx.AutoExpandingArchiveEnabled) { $r.AutoExpand = 'AlreadyEnabled' }",
        "      else { Enable-Mailbox -Identity $m.Upn -AutoExpandingArchive | Out-Null; $r.AutoExpand = 'Enabled' }",
        '    }',
        "    if ($StartProcessing) { Start-ManagedFolderAssistant -Identity $m.Upn; $r.Processing = 'Started' }",
        '  } catch { $r.Error = $_.Exception.Message }',
        '  [pscustomobject]$r',
        '}',
      ];
    }
    return [...head, ...body, ...tail].join('\r\n') + '\r\n';
  }
  /* Auto-expanding is irreversible: the script only turns it on when it was chosen in the dialog. */
  function scriptDialog(list, op = 'enable', autoExpand = false, mfa = true) {
    const txt = archiveScript(list, op, autoExpand, mfa);
    modal(t('Script PowerShell (Exchange Online)'), h('div', null,
      h('p', { class: 'muted small' }, op === 'disable' ? 'Alternativa suportada pela Microsoft: execute em um computador com o módulo ExchangeOnlineManagement. Por segurança o script começa em modo simulação ($Apply = $false).' : 'Alternativa suportada pela Microsoft: execute em um computador com o módulo ExchangeOnlineManagement. O script ativa o arquivo morto e inicia o processamento; a expansão automática (irreversível) só é aplicada se $AutoExpand = $true, e apenas nas caixas elegíveis.'),
      h('pre', { class: 'code' }, raw(txt)),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: (e) => J.copyText(txt, e.currentTarget) }, 'Copiar'), h('button', { class: 'btn primary', type: 'button', onclick: () => download(txt, `j365-${op}-${stamp()}.ps1`) }, icon('download'), 'Baixar .ps1'))));
  }
  /** Confirmation + execution of a mailbox operation (enable | process | disable) on a list of mailboxes. */
  function mailboxDialog(list, op, onDone) {
    const O = MBX_OPS[op];
    const ignored = op === 'disable' ? list.filter((r) => !r.hasArchive).length : 0;
    if (op === 'disable') list = list.filter((r) => r.hasArchive); // nothing to disable on the others
    // The server refuses a run of more than MBX_MAX mailboxes, so a longer list goes in parts and the dialog
    // says so before anything is sent: first the mailboxes closest to their quota that this page has not
    // reached yet. Never more mailboxes, nor other ones, than the list that was asked for.
    const asked = list, again = asked.length > MBX_MAX && asked.every((r) => reached[op].has(mbxKey(r.upn)));
    let limit = null;
    if (asked.length > MBX_MAX) {
      const fresh = again ? asked : asked.filter((r) => !reached[op].has(mbxKey(r.upn)));
      list = [...fresh].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)).slice(0, MBX_MAX);
      const before = asked.length - fresh.length, left = fresh.length - list.length;
      limit = h('div', { class: 'alert warn' }, h('strong', null, raw(t('Limite por execução: {n} caixas de correio.', { n: num(MBX_MAX) }) + ' ')),
        raw(t('Esta execução alcança {n} de {m} caixas, começando pelas mais próximas da cota.', { n: num(list.length), m: num(asked.length) })),
        before ? raw(' ' + t('Já passaram por esta ação nesta página e ficam de fora: {n}.', { n: num(before) })) : null,
        again ? raw(' ' + t('Todas já passaram por esta ação nesta página: esta execução recomeça pelas primeiras.')) : null,
        left ? raw(' ' + t('Restam {n}: repita a ação quando esta execução terminar.', { n: num(left) })) : null);
    }
    const withArch = list.filter((r) => r.hasArchive).length, noArch = list.length - withArch, elig = list.filter((r) => r.expandOk).length;
    // Known only when the report read every license; a shared mailbox without a license counts here too.
    const unlicensed = op === 'enable' ? list.filter((r) => !r.hasArchive && r.archiveOk === false).length : 0;
    const cbExpand = h('input', { type: 'checkbox' }), cbAck = h('input', { type: 'checkbox' }), cbMfa = h('input', { type: 'checkbox', checked: true });
    const typed = h('input', { class: 'j365-input', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Digite {s} para confirmar', { s: t('DESATIVAR') }) });
    const ack = h('label', { class: 'opt ack', hidden: true }, cbAck, h('span', null, h('strong', null, 'Entendo que é irreversível. '), 'Depois de ativada, a expansão automática não pode ser desligada e impede recuperar ou restaurar a caixa como inativa no futuro.'));
    const who = h('li', null, t('Executado como {s}. Exige a função Mail Recipients do Exchange (grupos Recipient Management ou Organization Management). Uma caixa sem permissão aparece como falha no resultado, sem afetar as demais.', { s: App.me.user.upn }));
    const first = !Actions.ready('exchange') && CFG.tenancy !== 'per_tenant' ? h('li', null, 'Na primeira vez, uma janela da Microsoft confirma a autorização (normalmente sem senha, pelo SSO).') : null;
    let intro;
    if (op === 'enable') {
      intro = h('div', null,
        h('label', { class: 'opt' }, h('input', { type: 'checkbox', checked: true, disabled: true }), h('span', null, h('strong', null, 'Ativar o arquivo morto'), h('small', null, t('{a} de {b} ainda sem arquivo. Caixas que já têm arquivo são mantidas.', { a: num(noArch), b: num(list.length) })))),
        unlicensed ? h('div', { class: 'alert warn' }, t('{n} caixa(s) ainda sem arquivo não têm, nas licenças lidas pelo relatório, um plano que inclua arquivo morto. Confira o licenciamento antes de executar.', { n: num(unlicensed) })) : null,
        h('label', { class: 'opt' }, cbExpand, h('span', null, h('strong', null, 'Habilitar a expansão automática'), h('small', null, t('Somente nas {a} caixa(s) com licença elegível (Exchange Online Plano 2, Microsoft 365 E3/E5 ou Exchange Online Archiving). As demais são ignoradas.', { a: num(elig) }), ' ', t('Enquanto provisiona (até 30 dias), a Microsoft acrescenta 10 GB à cota do arquivo. Suportada para caixas de usuários e compartilhadas que crescem até 1 GB por dia.')))),
        ack,
        h('label', { class: 'opt' }, cbMfa, h('span', null, h('strong', null, 'Sincronizar agora (Managed Folder Assistant)'), h('small', null, 'Aplica na hora a política de retenção: move os itens antigos para o arquivo (padrão da Microsoft: mais de 2 anos) e, com a caixa acima de 96% da cota, os itens mais antigos (com mais de 60 dias). Sem isso, o processamento acontece em até 7 dias.'))),
        h('ul', { class: 'act-notes' }, who, h('li', null, 'Os relatórios de uso da Microsoft refletem a mudança com até 48 h de atraso.'), first));
    } else if (op === 'process') {
      intro = h('div', null,
        h('p', { class: 'lead-sm' }, 'Inicia agora o Managed Folder Assistant nas caixas selecionadas: aplica a política de retenção e move para o arquivo morto o que já está elegível, sem esperar o ciclo de até 7 dias.'),
        noArch ? h('div', { class: 'alert warn' }, t('{n} caixa(s) sem arquivo morto: o processamento roda, mas nada é movido para o arquivo. Ative o arquivamento primeiro.', { n: num(noArch) })) : null,
        h('ul', { class: 'act-notes' }, who, first));
    } else {
      intro = h('div', null,
        h('div', { class: 'alert danger' }, h('strong', null, 'Ação destrutiva. '), 'O conteúdo do arquivo morto NÃO volta para a caixa principal: ele fica desconectado e pode ser reconectado em até 30 dias (reativando o arquivo). Depois disso, a Microsoft o exclui permanentemente.'),
        h('ul', { class: 'act-notes' },
          ignored ? h('li', null, t('{n} caixa(s) selecionada(s) sem arquivo morto segundo o relatório foram deixadas de fora.', { n: num(ignored) })) : null,
          h('li', null, 'O relatório de uso da Microsoft pode ter até 48 h de atraso: uma caixa que já esteja sem arquivo aparece como "Já estava sem arquivo".'),
          h('li', null, 'Caixas em retenção (Litigation Hold, eDiscovery ou políticas de retenção) ou com expansão automática podem ser recusadas pela Microsoft — o motivo aparece no resultado.'),
          h('li', null, 'Antes de desativar, avalie exportar o conteúdo pelo Microsoft Purview (Pesquisa de conteúdo).'),
          who, first),
        h('label', { class: 'opt ack' }, cbAck, h('span', null, h('strong', null, 'Entendo que o conteúdo do arquivo pode ser perdido após 30 dias.'))),
        h('label', { class: 'typed' }, h('span', null, t('Para confirmar, digite {s}:', { s: t('DESATIVAR') })), typed));
    }
    if (limit) intro.prepend(limit);
    const result = (res) => {
      const s2 = res.summary || {};
      const R = op === 'disable' ? ARCH_OFF : ARCH_RESULT;
      const k = op === 'disable' ? [{ label: 'Arquivos desativados', value: s2.disabled, some: 'warn' }] : op === 'process' ? [{ label: 'Processamento iniciado', value: s2.processed }] : [{ label: 'Com arquivo morto', value: s2.archived }, { label: 'Com expansão automática', value: s2.expanded }, { label: 'Processamento iniciado', value: s2.processed }];
      const out = h('div', { class: 'rp-flow' }, haltNote(s2), kpis([{ label: 'Concluídas', value: s2.ok, some: 'ok' }, { label: 'Com falha', value: s2.failed, cls: s2.failed ? 'danger' : 'ok' }, ...(s2.skipped ? [{ label: 'Não processadas', value: s2.skipped, cls: 'warn' }] : []), ...k]));
      out.append(DataTable({ rows: res.rows || [], name: 'caixas-resultado', compact: true, pageSize: 25, columns: [
        { key: 'upn', label: 'Caixa', render: (r) => raw(r.upn) },
        ...(op === 'process' ? [] : [{ key: 'archive', label: 'Arquivo morto', render: (r) => badge(...(R[r.archive] || [r.archive, ''])), export: (r) => (R[r.archive] || [r.archive])[0] }]),
        ...(op === 'enable' ? [{ key: 'expand', label: 'Expansão automática', render: (r) => badge(...(ARCH_RESULT[r.expand] || [r.expand, ''])), export: (r) => (ARCH_RESULT[r.expand] || [r.expand])[0] }] : []),
        ...(op === 'disable' ? [] : [{ key: 'mfa', label: 'Processamento', render: (r) => badge(...(r.mfa === 'ok' ? ['Iniciado', 'ok'] : (ARCH_RESULT[r.mfa] || [r.mfa, '']))), export: (r) => (r.mfa === 'ok' ? t('Iniciado') : (ARCH_RESULT[r.mfa] || [r.mfa])[0]) }]),
        { key: 'message', label: 'Detalhe', wrap: true, render: (r) => reason(r.message), export: (r) => reason(r.message) },
      ] }));
      out.append(h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => scriptDialog(list, op, op === 'enable' && cbExpand.checked, op !== 'enable' || cbMfa.checked) }, icon('script'), 'Script PowerShell equivalente')));
      return out;
    };
    const dlg = actionDialog(t('{a}: {n} caixa(s)', { a: t(O.label), n: num(list.length) }), intro, t(O.verb), 'exchange', result, (res) => {
      // A run that started the list over opens a new round. A mailbox the run did not get to stays for the next one.
      if (again) asked.forEach((r) => reached[op].delete(mbxKey(r.upn)));
      for (const row of res.rows || []) if (!row.skipped) reached[op].add(mbxKey(row.upn));
      toast(t('{n} caixa(s) processada(s).', { n: num((res.summary || {}).ok || 0) }), 'ok');
      if (onDone) onDone(res);
    });
    if (op === 'disable') dlg.go.classList.add('danger');
    const sync = () => {
      if (dlg.busy) return;
      if (op === 'enable') { ack.hidden = !cbExpand.checked; dlg.go.disabled = cbExpand.checked && !cbAck.checked; }
      if (op === 'disable') dlg.go.disabled = !(cbAck.checked && typed.value.trim().toUpperCase() === t('DESATIVAR').toUpperCase());
    };
    cbExpand.onchange = sync; cbAck.onchange = sync; typed.oninput = sync;
    sync();
    // This confirmation has a name of its own, as the one of a device action: a request that reaches the
    // server twice gets the job it already has, and each mailbox receives the command once.
    const requestId = window.crypto?.randomUUID?.();
    dlg.go.onclick = () => {
      if (dlg.go.disabled) return;
      [cbExpand, cbAck, cbMfa, typed].forEach((c) => { c.disabled = true; }); // the confirmed options are final
      const payload = () => Object.assign({ op, mailboxes: list.map((r) => ({ upn: r.upn, name: r.displayName, eligible: r.expandOk === true })) },
        requestId ? { request_id: requestId } : {},
        op === 'enable' ? { autoExpand: cbExpand.checked, mfa: cbMfa.checked } : {},
        op === 'disable' ? { confirm: 'disable-archive:' + list.length } : (op === 'enable' && cbExpand.checked ? { confirm: 'auto-expand:' + list.length } : {}));
      authorizeThen('exchange', dlg, payload, archiveNeed(list.length, cbExpand.checked, cbMfa.checked, op));
    };
  }

  views.mailboxes = () => reportPanel('mailboxes', {}, 'Caixas de correio', (p) => {
    const s = p.summary || {}, rows = p.rows || [], hidden = !!p._meta.concealed;
    App.namesConcealed = hidden;
    const sel = new Set();
    const box = h('div');
    if (hidden) box.append(concealedBanner());
    const gate = !hidden && rows.length ? Actions.gate('exchange', 'Gerenciar o arquivamento') : null;
    const canAct = Actions.can('exchange') && !hidden;
    const noPlan = rows.filter((r) => !r.hasArchive && r.archiveOk === false).length;
    box.append(kpis([
      { label: 'Caixas de correio', value: s.total },
      { label: 'Armazenamento usado', value: s.used, format: bytes },
      { label: 'Acima de 80% da cota', value: s.near, cls: s.near ? 'warn' : 'ok', onclick: () => table.setFilter('near') },
      { label: 'Em aviso de cota', value: s.warning, cls: s.warning ? 'warn' : 'ok', onclick: () => table.setFilter('warn') },
      { label: 'Não enviam', value: s.sendBlocked, cls: s.sendBlocked ? 'danger' : 'ok', onclick: () => table.setFilter('send_blocked') },
      { label: 'Não enviam nem recebem', value: s.blocked, cls: s.blocked ? 'danger' : 'ok', onclick: () => table.setFilter('blocked') },
      { label: 'Sem arquivo morto', value: s.noArchive, note: noPlan ? t('{n} sem licença que o inclua', { n: num(noPlan) }) : null, onclick: () => table.setFilter('noarch') },
      { label: 'Elegíveis à expansão automática', value: s.expandEligible, onclick: () => table.setFilter('eligible') },
    ]));
    if (s.nearNoArchive && !hidden) {
      const near = rows.filter((r) => !r.hasArchive && r.pct !== null && r.pct >= 80);
      box.append(h('div', { class: 'insight' }, h('div', { class: 'ins-ic' }, icon('archive')), h('div', null,
        h('strong', null, t('{n} caixa(s) acima de 80% ainda sem arquivo morto.', { n: num(s.nearNoArchive) })),
        h('p', null, 'Ativar o arquivo morto (e a expansão automática, quando a licença permite) e sincronizar em seguida libera espaço da caixa principal sem custo adicional nas licenças elegíveis.')),
        h('div', { class: 'ins-act' },
          h('button', { class: 'btn sm', type: 'button', onclick: () => { near.forEach((r) => sel.add(r.upn)); table.setFilter('near'); refresh(); } }, 'Selecionar'),
          h('button', { class: 'btn primary sm', type: 'button', disabled: !canAct, onclick: () => mailboxDialog(near, 'enable', () => { sel.clear(); refresh(); }) }, icon('bolt'), 'Resolver agora'))));
    }
    const fullArch = rows.filter((r) => r.hasArchive && r.pct !== null && r.pct >= 90);
    if (fullArch.length && !hidden) {
      box.append(h('div', { class: 'insight' }, h('div', { class: 'ins-ic' }, icon('play')), h('div', null,
        h('strong', null, t('{n} caixa(s) acima de 90% já com arquivo morto.', { n: num(fullArch.length) })),
        h('p', null, 'Iniciar o processamento agora aplica a retenção e move os itens antigos para o arquivo, sem esperar o ciclo de 7 dias.')),
        h('div', { class: 'ins-act' }, h('button', { class: 'btn primary sm', type: 'button', disabled: !canAct, onclick: () => mailboxDialog(fullArch, 'process') }, icon('play'), 'Processar agora'))));
    }
    const detail = (r) => {
      const acts = canAct && !r.concealed ? h('div', { class: 'detail-actions' }, h('span', { class: 'seg-label' }, 'Ações'),
        h('button', { class: 'btn sm primary', type: 'button', onclick: () => mailboxDialog([r], 'enable') }, icon('archive'), r.hasArchive ? 'Expansão automática e processamento' : 'Ativar arquivamento'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => mailboxDialog([r], 'process') }, icon('play'), 'Processar agora'),
        r.hasArchive ? h('button', { class: 'btn sm danger', type: 'button', onclick: () => mailboxDialog([r], 'disable') }, icon('trash'), 'Desativar arquivo morto') : null) : null;
      modal(hidden ? t('Caixa (oculta)') : (r.displayName || r.upn), h('div', null, acts, kv([
        ['UPN', raw(hidden ? t('Oculto pela Microsoft') + ' · ' + r.upn : r.upn)], ['Tipo', mbxType(r) || '—'], ['Uso', raw(bytes(r.used) + (r.pct !== null ? ` (${num(r.pct)}%)` : ''))],
        ['Aviso em', raw(bytes(r.warnQuota))], ['Não envia em', raw(bytes(r.sendQuota))], ['Não envia nem recebe em', raw(bytes(r.fullQuota))],
        ['Itens', num(r.items)], ['Itens excluídos (tamanho)', raw(bytes(r.deletedSize))], ['Arquivo morto', yesNo(r.hasArchive)], ['Licença inclui arquivo morto', yesNo(r.archiveOk)],
        ['Expansão automática', r.expandOk === null ? '—' : (r.expandOk ? t('Elegível pela licença') : t('Licença não inclui'))], ['Última atividade', isoDay(r.lastActivity)]]),
        hidden ? concealedBanner() : null));
    };
    if (s.refreshDate) box.append(h('p', { class: 'muted small' }, t('Dados da Microsoft atualizados até {s}.', { s: isoDay(s.refreshDate) })));
    const bar = h('div', { class: 'selbar' });
    const drawBar = () => {
      bar.innerHTML = '';
      bar.classList.toggle('show', sel.size > 0);
      if (!sel.size) return;
      const list = rows.filter((r) => sel.has(r.upn));
      const over = list.length > MBX_MAX;
      const why = over ? t('Selecione no máximo {n} caixas de correio por execução.', { n: num(MBX_MAX) }) : (canAct ? null : (hidden ? t('Nomes ocultos: ações indisponíveis') : Actions.reason('exchange')));
      const go = canAct && !over;
      bar.append(h('div', { class: 'sb-txt' }, h('strong', null, t('{n} selecionado(s)', { n: num(sel.size) })), h('span', null, t('{a} sem arquivo · {b} elegíveis à expansão', { a: num(list.filter((r) => !r.hasArchive).length), b: num(list.filter((r) => r.expandOk).length) }))),
        h('div', { class: 'sb-act' },
          h('button', { class: 'btn sm', type: 'button', onclick: () => { sel.clear(); refresh(); } }, 'Limpar seleção'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => scriptDialog(list, 'enable') }, icon('script'), 'Script PowerShell'),
          h('button', { class: 'btn sm danger-ghost', type: 'button', disabled: !go || !list.some((r) => r.hasArchive), title: why, onclick: () => mailboxDialog(list, 'disable', () => { sel.clear(); refresh(); }) }, icon('trash'), 'Desativar arquivo…'),
          h('button', { class: 'btn sm', type: 'button', disabled: !go, title: why, onclick: () => mailboxDialog(list, 'process', () => { sel.clear(); refresh(); }) }, icon('play'), 'Processar agora'),
          h('button', { class: 'btn primary', type: 'button', disabled: !go, title: why, onclick: () => mailboxDialog(list, 'enable', () => { sel.clear(); refresh(); }) }, icon('archive'), 'Ativar arquivamento…')));
      if (over) bar.append(h('small', { class: 'sb-note warn' }, why));
      else if (gate && !canAct) bar.append(h('small', { class: 'sb-note' }, 'Você pode gerar o script PowerShell e entregar a quem tem a permissão.'));
    };
    const refresh = () => { drawBar(); table.redraw(); };
    const table = DataTable({
      rows, name: 'caixas-de-correio', pageSize: 50,
      select: { set: sel, id: (r) => r.upn, can: (r) => !r.concealed, why: () => t('Nomes ocultos pela Microsoft'), onChange: drawBar },
      onRowClick: detail,
      columns: [
        hidden ? { key: 'upn', label: 'Caixa (oculta)', render: (r) => h('span', { class: 'mono muted', title: r.upn }, raw(shortId(r.upn))) } : { key: 'displayName', label: 'Usuário' },
        ...(hidden ? [] : [{ key: 'upn', label: 'UPN' }]),
        { key: 'used', label: 'Uso', render: (r) => usage(r.used, r.fullQuota || r.sendQuota, r.pct), export: (r) => Math.round((r.used / 1073741824) * 100) / 100, sortValue: (r) => r.used, xlLabel: 'Uso (GB)' },
        { key: 'pct', label: '% da cota', exportOnly: true, export: (r) => (r.pct === null ? '' : r.pct) },
        { key: 'quota', label: 'Cota', sortValue: (r) => ({ blocked: 0, send_blocked: 1, warning: 2, ok: 3 }[r.quota] ?? 4), render: (r) => badge(...(QUOTA[r.quota] || [r.quota, ''])), export: (r) => (QUOTA[r.quota] || [r.quota])[0] },
        { key: 'hasArchive', label: 'Arquivo morto', render: (r) => (r.hasArchive ? badge('Ativo', 'ok') : badge('Não', '')), export: (r) => (r.hasArchive ? t('Ativo') : t('Não')) },
        { key: 'expandOk', label: 'Expansão automática', render: (r) => (r.expandOk === null ? '—' : r.expandOk ? badge('Elegível', 'info') : badge('Não elegível', '')), export: (r) => (r.expandOk === null ? '' : t(r.expandOk ? 'Elegível' : 'Não elegível')) },
        { key: 'items', label: 'Itens', exportOnly: true },
        // Microsoft does not promise this column in the file: without it the table would only show dashes.
        rows.some((r) => r.type) ? { key: 'type', label: 'Tipo', value: mbxType } : { key: 'type', label: 'Tipo', exportOnly: true },
        { key: 'sendQuota', label: 'Não envia em (GB)', exportOnly: true, export: (r) => (r.sendQuota ? Math.round((r.sendQuota / 1073741824) * 100) / 100 : '') },
        { key: 'warnQuota', label: 'Aviso em (GB)', exportOnly: true, export: (r) => (r.warnQuota ? Math.round((r.warnQuota / 1073741824) * 100) / 100 : '') },
        { key: 'fullQuota', label: 'Não envia nem recebe em (GB)', exportOnly: true, export: (r) => (r.fullQuota ? Math.round((r.fullQuota / 1073741824) * 100) / 100 : '') },
        { key: 'deletedSize', label: 'Itens excluídos (GB)', exportOnly: true, export: (r) => (r.deletedSize ? Math.round((r.deletedSize / 1073741824) * 100) / 100 : 0) },
        { key: 'archiveOk', label: 'Licença inclui arquivo morto', render: (r) => (r.archiveOk === null || r.archiveOk === undefined ? '—' : r.archiveOk ? badge('Sim', 'ok') : badge('Não', 'warn')), export: (r) => (r.archiveOk === null || r.archiveOk === undefined ? null : !!r.archiveOk) },
        { key: 'lastActivity', label: 'Última atividade', render: (r) => isoDay(r.lastActivity), export: (r) => r.lastActivity },
      ],
      filters: [
        { id: 'near', label: 'Acima de 80%', fn: (r) => r.pct !== null && r.pct >= 80 },
        { id: 'p90', label: 'Acima de 90%', fn: (r) => r.pct !== null && r.pct >= 90 },
        { id: 'band80', label: '80% a 90%', fn: (r) => r.pct >= 80 && r.pct < 90 },
        { id: 'warn', label: 'Em aviso', fn: (r) => r.quota === 'warning' },
        { id: 'send_blocked', label: 'Não enviam', fn: (r) => r.quota === 'send_blocked' },
        { id: 'blocked', label: 'Não enviam nem recebem', fn: (r) => r.quota === 'blocked' },
        { id: 'noarch', label: 'Sem arquivo morto', fn: (r) => !r.hasArchive },
        { id: 'arch', label: 'Com arquivo morto', fn: (r) => r.hasArchive },
        { id: 'eligible', label: 'Elegíveis à expansão', fn: (r) => r.expandOk === true },
        { id: 'nolic', label: 'Licença sem arquivo morto', fn: (r) => r.archiveOk === false },
        { id: 'quotaok', label: 'Cota normal', fn: (r) => r.quota === 'ok' },
      ],
    });
    drawBar();
    if (rows.length) {
      const band = (r) => (r.pct === null || r.pct === undefined ? null : r.pct >= 90 ? 3 : r.pct >= 80 ? 2 : r.pct >= 50 ? 1 : 0);
      const bands = [['Abaixo de 50%', 0, null, 'ok'], ['50% a 80%', 0, null, 'info'], ['80% a 90%', 0, () => table.setFilter('band80'), 'warn'], ['90% ou mais', 0, () => table.setFilter('p90'), 'danger']];
      for (const r of rows) { const b = band(r); if (b !== null) bands[b][1]++; }
      box.append(vizRow(
        vizCard('Uso da cota', donut(bands, { total: rows.length, centerLabel: t('caixas') })),
        vizCard('Arquivo morto', donut([['Com arquivo morto', s.withArchive ?? rows.filter((r) => r.hasArchive).length, () => table.setFilter('arch'), 'ok'], ['Sem arquivo morto', s.noArchive, () => table.setFilter('noarch'), 'muted']], { total: rows.length, centerLabel: t('caixas'), key: 'hasArchive' })),
        vizCard('Situação das cotas', barList(Object.entries(QUOTA).map(([k, [label, tone]]) => [label, rows.filter((r) => r.quota === k).length, () => table.setFilter(k === 'ok' ? 'quotaok' : k === 'warning' ? 'warn' : k), tone || 'muted']), rows.length, { every: true }))));
      box.append(vizRow(vizCard('Maiores caixas', barList([...rows].sort((a, b) => (b.used || 0) - (a.used || 0)).slice(0, 10).map((r) => [raw(hidden ? shortId(r.upn) : (r.displayName || r.upn)), r.used || 0, () => detail(r)]), 0, { fmt: bytes }))));
    }
    box.append(table, bar);
    if (gate) box.append(h('div', { class: 'gate-foot' }, gate));
    return box;
  }, { subtitle: 'Compare o uso das caixas de correio, encontre caixas próximas da cota e confira quais têm arquivo morto.', ring: (p) => {
    const s = p.summary || {}, measured = p.rows.filter((r) => Number.isFinite(r.pct));
    const pc = pctOf(measured.filter((r) => r.pct < 80).length, measured.length);
    return measured.length ? { pct: pc, label: 'das caixas com cota medida abaixo de 80%', caption: t('{n} sem enviar e-mails', { n: num((s.sendBlocked || 0) + (s.blocked || 0)) }), tone: toneFor(pc, 95, 85) } : null;
  } });

  /* ------------------------------------------------------------ OneDrive & SharePoint */
  function siteName(url) {
    if (!url) return '—';
    const match = String(url).match(/\/(?:sites|teams|personal)\/([^/?#]+)/i);
    if (!match) return String(url).replace(/^https?:\/\//, '');
    try { return decodeURIComponent(match[1]); }
    catch { return match[1]; }
  }
  views.storage = () => { const offscreen = Array.isArray(App.harvesting); return reportPanel('storage', {}, 'OneDrive & SharePoint', (p) => {
    const s = p.summary || {}, hidden = !!p._meta.concealed;
    // With the names concealed Microsoft sends no address: the identifier of the site is what tells one from another.
    const siteLabel = (r) => (r.url ? siteName(r.url) : r.siteId ? t('Site') + ' ' + shortId(r.siteId) : hidden ? t('Site (oculto)') : '—');
    App.namesConcealed = hidden;
    const od = p.onedrive || [], sp = p.sharepoint || [];
    const box = h('div');
    if (hidden) box.append(concealedBanner());
    const tabs = h('div', { class: 'segbar', role: 'tablist' });
    const pane = h('div');
    const TOPS = [10, 20, 30, 40, 50];
    const top = () => App.params.storageTop || 10;
    const topPanel = (list, label) => {
      const wrap = h('div', { class: 'panel top-n' });
      const draw = () => {
        // The picker is redrawn with its list: the keyboard focus goes back to the choice just made.
        const held = wrap.contains(document.activeElement);
        wrap.innerHTML = '';
        if (!list.length) { wrap.append(h('h3', null, 'Top por consumo'), h('p', { class: 'muted small' }, 'Nenhum registro.')); return; }
        const n = top(), slice = list.slice(0, n);
        const total = list.reduce((a, r) => a + (r.used || 0), 0), part = slice.reduce((a, r) => a + (r.used || 0), 0);
        wrap.append(h('div', { class: 'panel-head' }, h('h3', null, t('Top {n} por consumo', { n })), h('div', { class: 'topn-picks', role: 'group', 'aria-label': 'Quantidade' }, ...TOPS.map((k) => h('button', { type: 'button', class: 'seg' + (k === n ? ' on' : ''), 'aria-pressed': k === n ? 'true' : 'false', onclick: () => { App.params.storageTop = k; draw(); } }, raw(String(k)))))),
          h('p', { class: 'muted small' }, t('Os {n} maiores somam {a} ({b}% do total).', { n: slice.length, a: bytes(part), b: total ? Math.round((100 * part) / total) : 0 })),
          barList(slice.map((r) => [raw(label(r)), r.used]), 0, { fmt: bytes, limit: n }));
        if (held) wrap.querySelector('.topn-picks .on')?.focus();
      };
      draw();
      return wrap;
    };
    const odPane = () => {
      const out = h('div', { class: 'rp-flow' });
      out.append(kpis([
        { label: 'Contas do OneDrive', value: s.odAccounts },
        { label: 'Armazenamento usado', value: s.odUsed, format: bytes },
        { label: 'Acima de 90% do limite', value: s.odNear, cls: s.odNear ? 'warn' : 'ok', onclick: () => t1.setFilter('near') },
        { label: 'No limite', value: s.odFull, cls: s.odFull ? 'danger' : 'ok', onclick: () => t1.setFilter('full') },
        { label: 'Sem arquivos', value: s.odEmpty, onclick: () => t1.setFilter('empty') },
      ]));
      out.append(topPanel(od, (r) => (hidden ? shortId(r.upn) : (r.displayName || r.upn))));
      const t1 = DataTable({ rows: od, name: 'onedrive', sheet: 'OneDrive', columns: [
        hidden ? { key: 'upn', label: 'Conta (oculta)', render: (r) => h('span', { class: 'mono muted', title: r.upn }, raw(shortId(r.upn))) } : { key: 'displayName', label: 'Usuário' },
        ...(hidden ? [] : [{ key: 'upn', label: 'UPN' }]),
        { key: 'used', label: 'Usado', xlLabel: 'Usado (GB)', render: (r) => usage(r.used, r.allocated, r.pct), export: (r) => Math.round((r.used / 1073741824) * 100) / 100, sortValue: (r) => r.used },
        { key: 'pct', label: '% do limite', exportOnly: true, export: (r) => (r.pct === null ? '' : r.pct) },
        { key: 'allocated', label: 'Limite (GB)', exportOnly: true, export: (r) => Math.round((r.allocated / 1073741824) * 100) / 100 },
        { key: 'files', label: 'Arquivos', render: (r) => num(r.files) }, { key: 'activeFiles', label: 'Ativos (7 dias)', render: (r) => num(r.activeFiles) },
        { key: 'lastActivity', label: 'Última atividade', render: (r) => isoDay(r.lastActivity), export: (r) => r.lastActivity },
      ], filters: [
        { id: 'near', label: 'Acima de 90%', fn: (r) => r.pct !== null && r.pct >= 90 }, { id: 'full', label: 'No limite', fn: (r) => r.pct !== null && r.pct >= 100 },
        { id: 'idle', label: 'Sem atividade', fn: (r) => !r.lastActivity }, { id: 'empty', label: 'Sem arquivos', fn: (r) => r.files === 0 },
      ] });
      out.append(t1);
      return out;
    };
    const spPane = () => {
      const out = h('div', { class: 'rp-flow' });
      out.append(kpis([
        { label: 'Sites do SharePoint', value: s.spSites },
        { label: 'Armazenamento usado', value: s.spUsed, format: bytes },
        // A site left at SharePoint's own maximum has no limit to come near: zero here is not "all is well".
        { label: 'Acima de 90% do limite', value: s.spNear, cls: s.spNear ? 'warn' : s.spMaxed ? '' : 'ok', onclick: () => t2.setFilter('near') },
        { label: 'Sem atividade há 180 dias', value: s.spInactive, cls: s.spInactive ? 'warn' : 'ok', onclick: () => t2.setFilter('idle') },
      ]));
      if (s.spMaxed) out.append(h('div', { class: 'alert info' }, t('{n} site(s) com o limite de 25 TB, o máximo que o SharePoint aceita para um site. Um site assim não tem limite próprio: o que o limita é o armazenamento total da organização, que este relatório não lê. Confira-o em Sites ativos, no centro de administração do SharePoint.', { n: num(s.spMaxed) })));
      out.append(topPanel(sp, siteLabel));
      const t2 = DataTable({ rows: sp, name: 'sharepoint', sheet: 'SharePoint', emptyText: s.spSites === null ? 'Armazenamento do SharePoint' : 'Nenhum registro.', columns: [
        { key: 'url', label: 'Site', render: (r) => (r.url || !r.siteId ? h('span', { title: r.url }, raw(siteName(r.url))) : h('span', { class: 'mono muted', title: r.siteId }, raw(shortId(r.siteId)))), export: (r) => r.url, sortValue: (r) => r.url || r.siteId || '' },
        { key: 'siteId', label: 'ID do site', exportOnly: true },
        { key: 'owner', label: 'Proprietário', render: (r) => (/^[0-9a-f]{32}$/i.test(r.owner || '') ? h('span', { class: 'mono muted', title: r.owner }, raw(shortId(r.owner))) : raw(r.owner || '—')) }, // a hidden name comes as a code
        { key: 'ownerUpn', label: 'UPN do proprietário', exportOnly: true },
        { key: 'allocated', label: 'Limite (GB)', exportOnly: true, export: (r) => (r.allocated ? Math.round((r.allocated / 1073741824) * 100) / 100 : '') },
        { key: 'template', label: 'Modelo do site', render: (r) => raw(r.template || '—') },
        // Without a share there is no limit of the site's own to compare with (class-storage.php).
        { key: 'used', label: 'Usado', xlLabel: 'Usado (GB)', render: (r) => usage(r.used, r.pct === null ? 0 : r.allocated, r.pct), export: (r) => Math.round((r.used / 1073741824) * 100) / 100, sortValue: (r) => r.used },
        { key: 'pct', label: '% do limite', exportOnly: true, export: (r) => (r.pct === null || r.pct === undefined ? '' : r.pct) },
        { key: 'files', label: 'Arquivos', render: (r) => num(r.files) }, { key: 'views', label: 'Visualizações (7 dias)', render: (r) => num(r.views) },
        { key: 'lastActivity', label: 'Última atividade', render: (r) => isoDay(r.lastActivity), export: (r) => r.lastActivity },
      ], filters: [
        { id: 'near', label: 'Acima de 90%', fn: (r) => r.pct !== null && r.pct >= 90 },
        { id: 'idle', label: 'Sem atividade há 180 dias', fn: (r) => !r.lastActivity || Date.now() - Date.parse(r.lastActivity) > 180 * 864e5 },
      ] });
      out.append(t2);
      return out;
    };
    // The two tabs are built once: rebuilding them at each click threw the keyboard focus away.
    const TABS = [['onedrive', 'OneDrive', od.length], ['sharepoint', 'SharePoint', sp.length]];
    const tabButtons = TABS.map(([id, label, n]) => h('button', { type: 'button', role: 'tab', class: 'seg', 'aria-selected': 'false', onclick: () => show(id) }, icon(id === 'onedrive' ? 'cloud' : 'globe'), h('span', null, raw(label)), h('span', { class: 'chip-n' }, raw(num(n)))));
    const show = (k) => {
      App.params.storageTab = k;
      TABS.forEach(([id], i) => { tabButtons[i].classList.toggle('on', id === k); tabButtons[i].setAttribute('aria-selected', id === k ? 'true' : 'false'); });
      pane.innerHTML = '';
      pane.append(k === 'sharepoint' ? spPane() : odPane());
    };
    // The executive workbook gets both tables; the screen shows one tab at a time.
    if (offscreen) pane.append(odPane(), spPane()); else { tabs.append(...tabButtons); show(App.params.storageTab || 'onedrive'); }
    if (s.refreshDate) box.append(h('p', { class: 'muted small' }, t('Dados da Microsoft atualizados até {s}.', { s: isoDay(s.refreshDate) })));
    if (od.length || sp.length) {
      const odBands = [['Abaixo de 80%', od.filter((r) => r.pct !== null && r.pct < 80).length, null, 'ok'], ['80% a 90%', od.filter((r) => r.pct >= 80 && r.pct < 90).length, null, 'warn'], ['90% ou mais', od.filter((r) => r.pct >= 90).length, null, 'danger']];
      const unknownQuota = od.filter((account) => !Number.isFinite(account.pct)).length;
      if (unknownQuota) odBands.push(['Cota desconhecida', unknownQuota, null, 'muted']);
      box.append(vizRow(
        od.length ? vizCard('OneDrive: uso do limite', donut(odBands, { total: od.length, centerLabel: t('contas') })) : null,
        s.spUsed == null ? null : vizCard('Armazenamento usado', donut([['OneDrive', s.odUsed || 0, () => show('onedrive')], ['SharePoint', s.spUsed || 0, () => show('sharepoint')]], { fmt: bytes, centerLabel: t('total') }))));
    }
    box.append(tabs, pane);
    return box;
  }, { subtitle: 'Compare o armazenamento usado por contas do OneDrive e sites do SharePoint. Identifique os maiores consumidores e confira quando houve atividade pela última vez.', graphSource: '/reports/getOneDriveUsageAccountDetail /reports/getSharePointSiteUsageDetail', ring: (p) => {
    const accounts = p.onedrive || [];
    const measured = accounts.filter((account) => Number.isFinite(account.pct));
    if (!measured.length) return null;
    const below = measured.filter((account) => account.pct < 90).length;
    const pc = pctOf(below, measured.length);
    return { pct: pc, label: 'das contas avaliadas abaixo de 90% da cota', caption: t('{a} de {b} contas com cota informada', { a: num(measured.length), b: num(accounts.length) }), tone: toneFor(pc, 97, 90) };
  } }); };

  /* What other packs use from this one. */
  Object.assign(P, { REPORT_SETTINGS_URL, setReportNames });
});
