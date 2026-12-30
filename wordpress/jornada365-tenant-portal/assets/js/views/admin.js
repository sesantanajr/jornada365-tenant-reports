/* Tenant Jornada365 — settings of the tenant, the activity of the session and the access log.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const {
    Actions, api, App, APP, badge, bytes, CFG, DataTable, explain, fmtDate, fmtDay, followReadJob, h, icon, initials, J, kv, modal, NAV, num, raw, readIssue, readJobs,
    received, rememberReport, REPORT_REQUEST_MS, REPORT_WAIT_MS, reportNotice, root, showTenantLogo, skeleton, t, tenantLogoInfo, tenantLogos, toast, views,
    withDeadline, workspace, yesNo,
  } = P;
  /* Shared by a pack installed before this one. */
  const { APP_REPORT_TITLES, appDevicesPanel, compliancePanel, deviceScoreInventory, groupCountPanel, managedAppPanel, openScoreBaseline, REPORT_SETTINGS_URL, scoreTrackingControls, setReportNames } = P;

  /** The server writes its dates as "2026-12-30 10:00:00" (UTC). Only the ISO form is read by every browser. */
  const utc = (stamp) => (stamp ? String(stamp).replace(' ', 'T') + 'Z' : '');
  /** A button that is repeated in every row says which row it acts on. The name of the row is the tenant's: it is not translated. */
  const named = (button, item) => { if (item) button.setAttribute('aria-label', button.textContent + ' — ' + item); return button; };

  function tenantBrandSettings(account, editable) {
    const sourceLabels = { entra: 'Logotipo do Microsoft Entra', tenant: 'Imagem alternativa deste tenant', initials: 'Iniciais da organização' };
    const reasons = {
      ok: 'A imagem da identidade visual foi carregada do Microsoft Entra.',
      authorization: 'A autorização da Microsoft precisa ser renovada. Entre novamente para verificar a imagem.',
      denied: 'O Microsoft Graph recusou a leitura da marca. Um administrador pode configurar uma imagem alternativa neste portal.',
      missing: 'O diretório não devolveu um logotipo. Confira a identidade visual padrão ou localizada no Microsoft Entra.',
      invalid: 'O arquivo recebido não é uma imagem PNG ou JPEG compatível. Confira o formato e as dimensões.',
      throttled: 'A Microsoft limitou as consultas à marca. Aguarde um pouco e verifique novamente.',
      unavailable: 'Não foi possível consultar a marca agora. Verifique novamente em alguns instantes.'
    };
    const shown = h('div', { class: 'tenant-avatar', 'aria-hidden': 'true' }, raw(initials(account.tenant.name || account.tenant.domain)));
    const source = h('strong'), detail = h('p', { class: 'muted small' });
    const status = h('div', { role: 'status', 'aria-live': 'polite' }, source, detail);
    const retry = h('button', { class: 'btn', type: 'button', onclick: () => check(true) }, icon('refresh'), 'Verificar logotipo');
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg', class: 'j365-input', 'aria-describedby': 'tenant-brand-use', onchange: () => { save.disabled = !file.files?.length; } });
    const msg = h('p', { class: 'small', role: 'status' });
    const save = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => change(false) }, 'Salvar imagem alternativa');
    const remove = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => change(true) }, 'Remover imagem alternativa');
    // What people see today, beside what this portal can do about it.
    const panel = h('div', { class: 'panel tenant-brand' }, h('h3', null, 'Logotipo da organização'), h('div', { class: 'grid2' },
      h('div', { class: 'part' }, h('div', { class: 'brand-now' }, shown, status),
        h('p', { class: 'muted small' }, 'A origem no Microsoft Entra é o logotipo da página de entrada. O tema da barra do Microsoft 365 é configurado separadamente.'),
        h('div', { class: 'actions' }, retry,
          h('a', { class: 'btn', href: 'https://learn.microsoft.com/entra/fundamentals/how-to-customize-branding', target: '_blank', rel: 'noopener noreferrer' }, 'Configurar a marca no Microsoft Entra'))),
      editable ? h('div', { class: 'part' },
        h('label', { class: 'field' }, h('span', null, 'Imagem alternativa (PNG ou JPEG, até 64 KiB e 512 × 512 pixels)'), file),
        h('p', { class: 'muted small', id: 'tenant-brand-use' }, 'Esta imagem aparece quando o Microsoft Entra não fornece o logotipo. Apenas os usuários deste tenant podem vê-la.'),
        h('div', { class: 'actions' }, save, remove), msg) : null));
    async function check(refresh) {
      retry.disabled = true;
      source.textContent = t('Verificando o logotipo…');
      const pending = tenantLogoInfo(account, refresh);
      if (refresh) void showTenantLogo(account, root.querySelector('.tenant-avatar'), pending);
      requestAnimationFrame(() => void showTenantLogo(account, shown, pending)); // by then the panel is on the page
      const info = await pending;
      if (App.me !== account || pending !== tenantLogos.get(account)?.result) return;
      source.textContent = t(sourceLabels[info.source] || sourceLabels.initials);
      const detailLabel = info.source === 'tenant' && info.reason === 'denied'
        ? 'O Microsoft Graph recusou a leitura da marca nesta sessão. O portal está usando a imagem configurada para este tenant.'
        : reasons[info.reason] || reasons.unavailable;
      detail.textContent = t(detailLabel);
      // When the answer did not come, nobody knows whether there is an image: the button stays.
      remove.hidden = info.configured === false;
      retry.disabled = false;
    }
    async function change(removing) {
      const chosen = file.files?.[0];
      if (!removing && (!chosen || chosen.size > 65536 || !chosen.size)) { msg.textContent = t('Selecione um PNG ou JPEG de até 64 KiB.'); return; }
      save.disabled = remove.disabled = file.disabled = retry.disabled = true;
      try {
        const opts = { method: removing ? 'DELETE' : 'POST', timeout: REPORT_REQUEST_MS };
        if (!removing) {
          const bytes = new Uint8Array(await chosen.arrayBuffer());
          opts.body = { data: btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')) };
        }
        await api('tenant/logo', opts);
        if (App.me !== account) return;
        file.value = '';
        msg.textContent = t(removing ? 'Imagem alternativa removida.' : 'Imagem alternativa salva.');
        await check(true);
      } catch (e) { msg.textContent = t(e.message); }
      finally { file.disabled = remove.disabled = retry.disabled = false; save.disabled = !file.files?.length; }
    }
    void check(false);
    return panel;
  }

  /* Settings (tenant-level). Changes re-verify the directory role live on the server. */
  /* ------------------------------------------------- additional access
     People outside the directory roles the portal accepts, each with the profile an administrator
     gave them. The server keeps a keyed pseudonym and a masked hint of each address, never the address. */
  const ACCESS_AREAS = [['overview', 'Visão geral e saúde dos serviços'], ['identity', 'Identidade'], ['devices', 'Dispositivos & apps'], ['security', 'Segurança e IA'], ['licensing', 'Licenças & uso'], ['exchange', 'Exchange & arquivos'], ['directory', 'Diretório']];
  const ACCESS_PRESETS = [
    ['all', 'Leitura completa', ['*']],
    ['identity', 'Identidade e diretório', ['overview', 'identity', 'directory']],
    ['endpoint', 'Dispositivos e aplicativos', ['overview', 'devices']],
    ['security', 'Segurança e identidade', ['overview', 'identity', 'security']],
    ['licensing', 'Licenças e uso', ['overview', 'licensing']],
    ['exchange', 'Exchange e arquivos', ['overview', 'exchange']],
  ];
  /* Who let each one in: the server tells "you" from "another administrator", and nothing else about them. */
  const ACCESS_BY = { you: 'Você', other: 'Outro administrador' };
  const accessAreaNames = (areas) => ((areas || []).includes('*') ? [t('Todas as áreas')] : ACCESS_AREAS.filter(([id]) => (areas || []).includes(id)).map(([, label]) => t(label)));

  /** The fields of a profile: areas (with ready-made sets), actions, access log and last day. */
  function accessProfileFields(initial, disabled) {
    const all = ACCESS_AREAS.map(([id]) => id);
    const boxes = new Map(all.map((id) => [id, h('input', { type: 'checkbox', disabled })]));
    const preset = h('select', { class: 'j365-input', disabled }, ...ACCESS_PRESETS.map(([id, label]) => h('option', { value: id }, label)), h('option', { value: 'custom' }, 'Personalizado'));
    const actions = h('input', { type: 'checkbox', disabled }), audit = h('input', { type: 'checkbox', disabled });
    const until = h('input', { type: 'date', class: 'j365-input', min: new Date().toISOString().slice(0, 10), disabled });
    const chosen = () => all.filter((id) => boxes.get(id).checked);
    const expand = (areas) => (areas.includes('*') ? all : areas);
    const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    const showPreset = () => { const now = chosen(); preset.value = (ACCESS_PRESETS.find(([, , areas]) => sameSet(expand(areas), now)) || ['custom'])[0]; };
    const check = (areas) => { for (const [id, box] of boxes) box.checked = expand(areas).includes(id); };
    const set = (p) => { check(p.areas || []); actions.checked = !!p.actions; audit.checked = !!p.audit; until.value = p.until || ''; showPreset(); };
    preset.addEventListener('change', () => { const hit = ACCESS_PRESETS.find(([id]) => id === preset.value); if (hit) check(hit[2]); });
    for (const box of boxes.values()) box.addEventListener('change', showPreset);
    set(initial || { areas: ['*'] });
    const el = h('div', { class: 'access-fields' },
      h('label', { class: 'access-field' }, h('span', null, 'Perfil'), preset),
      h('label', { class: 'access-field' }, h('span', null, 'Válido até (opcional)'), until, h('small', { class: 'muted' }, 'O acesso vale até o fim desse dia (UTC). Em branco, não expira.')),
      h('fieldset', { class: 'access-areas' }, h('legend', null, 'Áreas que a pessoa pode abrir'), ...ACCESS_AREAS.map(([id, label]) => h('label', { class: 'check-row' }, boxes.get(id), h('span', null, label)))),
      h('label', { class: 'check-row' }, actions, h('span', null, 'Pode executar ações em dispositivos e caixas de correio, quando o tenant libera as ações pelo RBAC da Microsoft (Configurações → Ações)')),
      h('label', { class: 'check-row' }, audit, h('span', null, 'Pode consultar a auditoria do portal')));
    return { el, set, value: () => { const now = chosen(); return { areas: now.length === all.length ? ['*'] : now, actions: actions.checked, audit: audit.checked, until: until.value || '' }; } };
  }

  function accessSettings(canManage) {
    const msg = h('div', { role: 'status', 'aria-live': 'polite' });
    const say = (el, ok, txt) => { el.className = 'alert ' + (ok ? 'ok' : 'danger'); el.textContent = t(txt); };
    const count = h('b');
    const listBox = h('div', { class: 'access-list' });
    const upns = h('textarea', { class: 'j365-input', rows: 3, placeholder: 'usuario@contoso.com', disabled: !canManage, spellcheck: 'false', autocomplete: 'off' });
    const fields = accessProfileFields(null, !canManage);
    /* What was typed, apart: what looks like an address and what does not. Nothing is dropped in silence. */
    const typed = () => {
      const all = [...new Set(upns.value.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
      const bad = all.filter((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
      if (!all.length) { say(msg, false, 'Informe ao menos um UPN válido.'); return null; }
      if (bad.length) { refuse(msg, 'Há endereços inválidos na lista. Confira e tente de novo: nenhum acesso foi alterado.', bad); return null; }
      return all;
    };
    /* A refusal that names addresses (mistyped, or of no account in the directory) lists them. */
    const refuse = (el, txt, addresses) => {
      say(el, false, txt);
      if (addresses && addresses.length) el.append(h('ul', { class: 'access-refused' }, ...addresses.slice(0, 20).map((a) => h('li', null, raw(a)))));
    };
    const send = async (body, done, where = msg) => {
      try { const r = await api('tenant/settings', { method: 'PATCH', body }); App.me.tenant.settings = r.settings; draw(); say(msg, true, done); return true; }
      catch (e) {
        const data = (e.data && e.data.data) || {};
        refuse(where, e.message, Array.isArray(data.addresses) ? data.addresses : []);
        if (e.status === 409) {
          // Somebody else changed the settings meanwhile: show them as they are now, before trying again.
          try { const now = await api('me', { timeout: REPORT_REQUEST_MS }); if (now && now.tenant) { App.me.tenant.settings = now.tenant.settings; draw(); } } catch (ignored) { /* the message already says what to do */ }
        }
        return false;
      }
    };
    const profile = (where) => { const p = fields.value(); if (!p.areas.length) { say(where, false, 'Escolha ao menos uma área para este acesso.'); return null; } return p; };
    function edit(entry) {
      const f = accessProfileFields(entry, false), note = h('div', { role: 'status' });
      const d = J.dialog({ title: raw(t('Acesso de {s}', { s: entry.hint || t('entrada sem identificação') })), wide: true, body: h('div', { class: 'dlg-body' },
        entry.legacy ? h('div', { class: 'alert info small' }, 'Este acesso foi liberado antes de existirem perfis e hoje alcança tudo. Ao salvar, ele passa a seguir o perfil abaixo.') : null,
        entry.bound === false ? h('div', { class: 'alert info small' }, 'Este acesso ainda está ligado ao nome de login. No próximo login dessa pessoa, ele passa a seguir a conta dela.') : null,
        f.el, note,
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', type: 'button', onclick: async () => { const p = f.value(); if (!p.areas.length) return say(note, false, 'Escolha ao menos uma área para este acesso.'); if (await send({ extra_users_update: [entry.id], extra_access: p }, 'Perfil de acesso atualizado.', note)) d.close(); } }, 'Salvar'),
          h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Cancelar'))) });
    }
    function draw() {
      const s = App.me.tenant.settings || {}, rows = s.extra_users || [];
      count.textContent = num(s.extra_users_count || 0);
      listBox.innerHTML = '';
      if (!canManage || !rows.length) return;
      const unnamed = 'Sem identificação (anterior aos perfis)', oldKeys = 'Chaves antigas: não abre nada', noProfile = 'Sem perfil: não abre nada';
      const state = (r) => (r.stale ? oldKeys : !r.areas.length ? noProfile : r.expired ? 'Vencido' : 'Em vigor');
      if (rows.some((r) => r.stale)) {
        listBox.append(h('div', { class: 'alert warn small' }, 'As chaves do WordPress mudaram depois que os acessos marcados abaixo foram liberados, e eles não abrem mais nada. Remova cada um e libere a pessoa de novo.'));
      }
      listBox.append(DataTable({ rows, name: 'acessos-adicionais', sheet: 'Acessos adicionais', compact: true, pageSize: 25, columns: [
        { key: 'hint', label: 'Acesso', wrap: true, render: (r) => h('span', { class: 'access-tags' },
          r.hint ? raw(r.hint) : h('span', { class: 'muted' }, unnamed),
          r.guest ? badge('Convidado', 'info') : null,
          r.bound === false ? h('span', { title: t('Liberado antes da versão 3.0.1: o portal reconhece esta pessoa pelo nome de login e passa a seguir a conta dela no próximo login.') }, badge('Pelo nome de login', 'warn')) : null,
          r.stale ? badge(oldKeys, 'danger') : null),
          export: (r) => r.hint || t(unnamed) },
        { key: 'state', label: 'Situação', exportOnly: true, export: (r) => t(state(r)) },
        { key: 'guest', label: 'Convidado', exportOnly: true, export: (r) => yesNo(!!r.guest) },
        { key: 'bound', label: 'Ligado à conta', exportOnly: true, export: (r) => yesNo(r.bound !== false) },
        { key: 'areas', label: 'Áreas', wrap: true, render: (r) => (r.areas.length ? h('span', { class: 'access-tags' }, ...accessAreaNames(r.areas).map((n) => badge(raw(n), r.areas.includes('*') ? 'info' : ''))) : badge(noProfile, 'danger')), export: (r) => accessAreaNames(r.areas).join(', ') || t(noProfile) },
        { key: 'actions', label: 'Executa ações', render: (r) => yesNo(r.actions), export: (r) => yesNo(r.actions) },
        { key: 'audit', label: 'Vê a auditoria', render: (r) => yesNo(r.audit), export: (r) => yesNo(r.audit) },
        { key: 'until', label: 'Válido até', render: (r) => (r.until ? h('span', null, raw(fmtDay(r.until)), r.expired ? raw(' ') : null, r.expired ? badge('Vencido', 'danger') : null) : h('span', { class: 'muted' }, 'Sem prazo')), export: (r) => r.until || t('Sem prazo') },
        { key: 'added', label: 'Liberado em', render: (r) => (r.added ? raw(fmtDay(r.added)) : raw('—')), export: (r) => r.added || '' },
        { key: 'entry', label: 'Identificador', exportOnly: true, export: (r) => r.id }, // the name the audit gives to this access
        { key: 'by', label: 'Liberado por', render: (r) => (ACCESS_BY[r.by] ? h('span', null, ACCESS_BY[r.by]) : raw('—')), export: (r) => (ACCESS_BY[r.by] ? t(ACCESS_BY[r.by]) : '') },
        { key: 'id', label: '', render: (r) => h('span', { class: 'row-tools' },
          named(h('button', { class: 'btn sm', type: 'button', onclick: (e) => { e.stopPropagation(); edit(r); } }, 'Editar'), r.hint),
          named(h('button', { class: 'btn sm danger', type: 'button', onclick: async (e) => { e.stopPropagation(); if (window.confirm(t('Remover este acesso?'))) await send({ extra_users_remove_ids: [r.id] }, 'Acesso removido.'); } }, 'Remover'), r.hint)) },
      ] }));
    }
    draw();
    return h('div', { class: 'panel access-panel' }, h('h3', null, 'Acesso adicional ao portal'),
      h('p', { class: 'muted small' }, 'Para quem precisa consultar o portal sem uma função de diretório aceita: funções elegíveis no PIM, auditoria ou suporte, por exemplo. O login Microsoft no seu tenant continua obrigatório, e a conta precisa existir nele (um convidado é encontrado pelo e-mail da organização de origem). Quem tem uma função aceita pelo portal entra com acesso completo; os perfis abaixo valem para quem entra só por esta lista.'),
      canManage ? null : h('div', { class: 'alert warn small' }, 'Somente Global Administrator ou Privileged Role Administrator (atribuição ativa) podem liberar acesso a outros usuários.'),
      h('p', { class: 'small' }, 'Acessos adicionais cadastrados: ', count),
      listBox,
      h('div', { class: 'part access-new' }, h('h4', null, 'Liberar ou ajustar um acesso'),
      h('label', { class: 'field' }, h('span', null, 'Nome de login (UPN), um por linha'), upns), fields.el,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', type: 'button', disabled: !canManage, onclick: async () => { const l = typed(); if (!l) return; if (l.length > 20) return say(msg, false, 'Libere no máximo 20 endereços por vez.'); const p = profile(msg); if (p && await send({ extra_users_add: l, extra_access: p }, 'Acesso liberado.')) upns.value = ''; } }, 'Liberar acesso'),
        h('button', { class: 'btn', type: 'button', disabled: !canManage, onclick: async () => { const l = typed(); if (l && await send({ extra_users_remove: l }, 'Acesso removido.')) upns.value = ''; } }, 'Remover pelo endereço'),
        h('button', { class: 'btn danger', type: 'button', disabled: !canManage, onclick: () => { if (window.confirm(t('Remover o acesso de todos os usuários adicionais?'))) send({ extra_users_clear: true }, 'Todos os acessos adicionais foram removidos.'); } }, 'Remover todos')),
      msg),
      explain('Como o portal reconhece cada pessoa', 'O acesso fica ligado à conta, e não ao endereço: ao liberar, o portal pergunta ao diretório do seu tenant de quem é o endereço e guarda um pseudônimo irreversível (HMAC) do identificador dessa conta. Se o endereço passar para outra pessoa, o acesso não vai junto. O endereço não é guardado: fica uma dica mascarada (as primeiras letras e o domínio, como ma•••@…), para você reconhecer cada acesso nesta lista. Informar de novo um endereço já liberado troca o perfil dele.'));
  }

  /* How a rule of the allowlist compares, and where it applies: the words of the form, also in the table and in the audit. */
  const RULE_MATCH = { exact: 'Exata', contains: 'Contém', prefix: 'Prefixo', regex: 'Regex' };
  const ruleMatch = (code) => (RULE_MATCH[code] ? t(RULE_MATCH[code]) : String(code ?? ''));
  const rulePlatform = (code) => (!code || code === 'any' ? t('Qualquer') : String(code));

  views.settings = () => {
    const box = h('div', { class: 'settings-sections' });
    const ten = App.me.tenant, st = ten.settings || {}, can = (App.me.user && App.me.user.can) || {};
    const P = App.me.privacy || CFG.privacy || {};
    const note = (txt) => h('div', { class: 'alert warn small' }, txt);
    const result = (el, ok, txt) => { el.className = 'alert ' + (ok ? 'ok' : 'danger'); el.textContent = t(txt); };
    /* Where the outcome of a change is written: a screen reader says it when it changes. */
    const outcome = () => h('div', { role: 'status', 'aria-live': 'polite' });
    const brand = tenantBrandSettings(App.me, can.manageBrand);

    /* App homologation */
    const auto = h('input', { type: 'checkbox', checked: !!st.auto_approve_intune_apps, disabled: !can.manageApps });
    const ms = h('input', { type: 'checkbox', checked: !!st.trust_microsoft_publisher, disabled: !can.manageApps });
    const components = h('input', { type: 'checkbox', checked: st.recognize_windows_components !== false, disabled: !can.manageApps });
    const msg = outcome();
    const save = h('button', { class: 'btn primary', disabled: !can.manageApps, onclick: async () => {
      try { const r = await api('tenant/settings', { method: 'PATCH', body: { auto_approve_intune_apps: auto.checked, trust_microsoft_publisher: ms.checked, recognize_windows_components: components.checked } }); App.me.tenant.settings = r.settings; delete App.cache['apps{}']; result(msg, true, 'Salvo.'); } catch (e) { result(msg, false, e.message); }
    } }, 'Salvar');
    const homologation = h('div', { class: 'panel' }, h('h3', null, 'Homologação de aplicativos'),
      can.manageApps ? null : note('Somente Global Administrator, Intune Administrator ou Security Administrator (atribuição ativa) podem alterar as regras de homologação.'),
      h('label', { class: 'check-row' }, auto, h('span', null, 'Homologar produtos identificados com uma atribuição de inclusão obrigatória ou disponível no Intune')),
      h('label', { class: 'check-row' }, components, h('span', null, 'Homologar componentes Windows reconhecidos pelo produto e pelo editor Microsoft informado')),
      h('label', { class: 'check-row' }, ms, h('span', null, 'Homologar os demais aplicativos com editor Microsoft reconhecido')),
      h('div', { class: 'actions' }, save), msg);

    /* Additional people: a masked hint of who each one is, what they may open and until when. */
    const access = accessSettings(!!can.manageAccess);

    /* Actions: who may run them in this tenant (Global Administrator / Privileged Role Administrator decide) */
    const SCOPES = [
      ['roles', 'Somente funções administrativas do Entra (recomendado)', 'Global Administrator, Intune Administrator, Exchange Administrator e Exchange Recipient Administrator, com atribuição ativa (a privacidade dos relatórios exige Global Administrator). Menor privilégio por padrão.'],
      ['rbac', 'Qualquer usuário autorizado no portal, com o RBAC da Microsoft', 'Para equipes de suporte com funções do Intune (ex.: Help Desk Operator com scope tags) ou grupos de funções do Exchange. A Microsoft valida a permissão de cada pessoa em cada item.'],
      ['off', 'Desativadas neste tenant', 'O portal fica somente leitura para todos.'],
    ];
    const curScope = st.actions_scope || 'roles';
    const radios = SCOPES.map(([v, label, help]) => {
      const input = h('input', { type: 'radio', name: 'actions_scope', value: v, checked: v === curScope, disabled: !can.manageAccess, onchange: () => radios.forEach((l) => l.classList.toggle('on', l.firstChild.checked)) });
      return h('label', { class: 'opt' + (v === curScope ? ' on' : '') }, input, h('span', null, h('strong', null, label), h('small', null, help)));
    });
    const smsg = outcome();
    const anyAction = Object.values(App.me.actions || {}).some((a) => a.enabled);
    const actions = h('div', { class: 'panel' }, h('h3', null, 'Ações'),
      h('p', { class: 'muted small' }, CFG.tenancy === 'per_tenant'
        ? 'Ações em dispositivos (sincronizar, reiniciar, Microsoft Defender), arquivamento de caixas e a privacidade dos relatórios executam com a conta de quem clica (permissão delegada do aplicativo do seu tenant): o Intune, o Exchange e o Microsoft 365 aplicam o RBAC dessa pessoa e registram a ação em nome dela. Os relatórios só leem.'
        : 'Ações em dispositivos (sincronizar, reiniciar, Microsoft Defender), arquivamento de caixas e a privacidade dos relatórios executam com a conta de quem clica (permissão delegada, autorizada em uma janela da Microsoft): o Intune, o Exchange e o Microsoft 365 aplicam o RBAC dessa pessoa e registram a ação em nome dela. As permissões do aplicativo continuam somente leitura.'),
      anyAction ? null : note('As ações estão desativadas pelo operador deste portal.'),
      can.manageAccess ? null : note('Somente Global Administrator ou Privileged Role Administrator (atribuição ativa) podem mudar quem executa ações.'),
      h('div', { class: 'opts', role: 'radiogroup', 'aria-label': 'Quem pode executar ações' }, ...radios),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', disabled: !can.manageAccess, onclick: async () => {
        const v = (radios.map((l) => l.firstChild).find((i) => i.checked) || {}).value || 'roles';
        try { const r = await api('tenant/settings', { method: 'PATCH', body: { actions_scope: v } }); App.me.tenant.settings = r.settings; await Actions.reload(); result(smsg, true, 'Salvo.'); } catch (e) { result(smsg, false, e.message); }
      } }, 'Salvar')), smsg);

    /* Report names (Microsoft 365 usage reports privacy setting) */
    const rinfo = Actions.info('reports');
    const rcan = !!(rinfo.enabled && rinfo.allowed);
    const seen = Object.entries(App.cache).filter(([k, v]) => /^(mailboxes|storage|usage)\b/.test(k) && v && v._meta && typeof v._meta.concealed === 'boolean').map(([, v]) => v._meta.concealed);
    const stateNames = App.namesConcealed ?? (seen.length ? seen.some(Boolean) : null);
    const names = h('div', { class: 'panel' }, h('h3', null, 'Privacidade dos relatórios'),
      h('p', { class: 'muted small' }, 'Configuração do Microsoft 365 admin center que oculta nomes de usuários, grupos e sites nos relatórios de uso (caixas de correio, OneDrive, SharePoint, adoção). Com os nomes ocultos, o portal não consegue identificar as contas nem executar ações nelas.'),
      h('div', { class: 'kv-inline' }, h('span', null, 'Situação atual: '), stateNames === null ? badge('Ainda não verificada — abra Caixas de correio', '') : stateNames ? badge('Nomes ocultos', 'warn') : badge('Nomes visíveis', 'ok')),
      rcan ? null : note(rinfo.enabled ? 'Somente Global Administrator (atribuição ativa) pode alterar esta configuração.' : 'As ações estão desativadas pelo operador deste portal.'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', type: 'button', disabled: !rcan, onclick: (e) => setReportNames(false, e.currentTarget) }, icon('eye'), 'Mostrar nomes reais'),
        h('button', { class: 'btn', type: 'button', disabled: !rcan, onclick: (e) => setReportNames(true, e.currentTarget) }, icon('eyeOff'), 'Ocultar nomes novamente'),
        h('a', { class: 'btn', href: REPORT_SETTINGS_URL, target: '_blank', rel: 'noopener' }, 'Abrir no Microsoft 365 admin center')));

    /* Allowlist */
    const rulesPanel = h('div', { class: 'panel' }, h('h3', null, 'Allowlist de aplicativos (homologados)'));
    const rulesMsg = outcome();
    const quiet = () => { rulesMsg.className = ''; rulesMsg.textContent = ''; };
    const form = h('form', { class: 'inline rule-form', onsubmit: async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(form).entries()); try { await api('allowlist', { method: 'POST', body: fd }); form.reset(); delete App.cache['apps{}']; result(rulesMsg, true, 'Salvo.'); loadRules(); } catch (err) { result(rulesMsg, false, err.message); } } },
      h('label', null, 'Nome / padrão', h('input', { name: 'app_name', class: 'j365-input', required: true, maxlength: 200 })),
      h('label', null, 'Publisher (opcional, contém)', h('input', { name: 'publisher', class: 'j365-input', maxlength: 200 })),
      h('label', null, 'Plataforma', h('select', { name: 'platform', class: 'j365-input' }, ...['any', 'windows', 'windowsMobile', 'windowsHolographic', 'macOS', 'iOS', 'iPadOS', 'androidOSP', 'androidDeviceAdministrator', 'androidWorkProfile', 'androidDedicatedAndFullyManaged', 'chromeOS', 'linux', 'other', 'unknown', 'unknownFutureValue'].map((p) => h('option', { value: p }, raw(rulePlatform(p)))))),
      h('label', null, 'Correspondência', h('select', { name: 'match_type', class: 'j365-input' }, ...Object.keys(RULE_MATCH).map((code) => h('option', { value: code }, raw(ruleMatch(code)))))),
      h('label', null, 'Observações', h('input', { name: 'notes', class: 'j365-input', maxlength: 300 })),
      h('button', { class: 'btn primary', type: 'submit', disabled: !can.manageApps }, 'Adicionar'));
    if (!can.manageApps) form.querySelectorAll('input,select').forEach((el) => { el.disabled = true; });
    const rulesOut = h('div');
    if (!can.manageApps) rulesPanel.append(note('Somente Global Administrator, Intune Administrator ou Security Administrator (atribuição ativa) podem homologar aplicativos.'));
    rulesPanel.append(form, rulesMsg, rulesOut);
    async function loadRules() {
      rulesOut.innerHTML = ''; rulesOut.append(skeleton(3));
      try {
        const r = await api('allowlist');
        rulesOut.innerHTML = '';
        rulesOut.append(DataTable({ rows: r.rules, name: 'allowlist', sheet: 'Allowlist de aplicativos', pageSize: 25, columns: [
          { key: 'app_name', label: 'Nome / padrão' }, { key: 'match_type', label: 'Correspondência', render: (x) => raw(ruleMatch(x.match_type)), export: (x) => ruleMatch(x.match_type) },
          { key: 'publisher', label: 'Publisher' }, { key: 'platform', label: 'Plataforma', render: (x) => raw(rulePlatform(x.platform)), export: (x) => rulePlatform(x.platform) }, { key: 'notes', label: 'Observações', wrap: true },
          { key: 'created_by', label: 'Criado por', render: (x) => x.created_by === 'you' ? badge('Você', 'info') : badge('Outro administrador') }, { key: 'created_at', label: 'Em', render: (x) => fmtDate(utc(x.created_at)) },
          { key: 'id', label: '', render: (x) => can.manageApps ? named(h('button', { class: 'btn sm danger', type: 'button', onclick: async (e) => { e.stopPropagation(); if (!window.confirm(t('Remover regra?'))) return; try { await api(`allowlist/${x.id}`, { method: 'DELETE' }); delete App.cache['apps{}']; quiet(); loadRules(); } catch (err) { result(rulesMsg, false, err.message); } } }, 'Remover'), x.app_name) : '' },
        ] }));
      } catch (e) { rulesOut.innerHTML = ''; rulesOut.append(h('div', { class: 'alert danger' }, e.message)); }
    }
    // The app rules belong to the devices area: a profile without it has nothing to read here.
    const areas = ((App.me.user && App.me.user.access) || { areas: ['*'] }).areas || [];
    const rules = areas.includes('*') || areas.includes('devices');
    if (rules) loadRules();

    /* Privacy & data */
    const facts = [
      ['Sessão', t('Cookie cifrado (HttpOnly, Secure, SameSite) — sem sessão gravada no servidor. Sua função é revalidada no Entra ID a cada {n} min.', { n: P.roleCheckMinutes || 15 })],
      ['Credenciais', t(CFG.tenancy === 'per_tenant' ? 'O login ocorre na Microsoft. Os tokens delegados ficam nesta aba e acompanham as chamadas autorizadas ao portal.' : 'O login ocorre na Microsoft. O aplicativo do operador usa a credencial configurada no WordPress.')],
      ['Registro de segurança', t('Pseudonimizado (sem nomes, e-mails ou IP completo) e apagado após {n} dias.', { n: P.auditDays || 30 })],
      ['O que fica no servidor', t('O WordPress mantém os identificadores e as configurações do tenant, as regras de acesso (pseudônimos, dicas mascaradas e perfis) e o registro de segurança pseudonimizado.') + ' ' + t('O histórico opcional do Identity Score mantém até 24 fechamentos mensais por tenant.')],
    ];
    if (CFG.telemetry) facts.push(['Diagnóstico do portal', t('O operador registra a duração e as falhas técnicas dos relatórios: códigos de erro, arquivo e linha do portal. O registro não inclui nomes, contas nem o conteúdo dos relatórios.')]);
    /* The history of the Identity Score. With the module off nobody here can turn it on, and the button would only
       answer with a refusal; what the server already keeps can still be erased. */
    const history = h('div');
    if (!Array.isArray(App.me.modules) || App.me.modules.includes('identityscore')) history.append(scoreTrackingControls(null));
    else {
      api('tenant/identity-score-history').then((kept) => {
        if (!kept || !kept.enabled) return;
        history.append(scoreTrackingControls(kept, (now) => { if (!now.enabled) history.replaceChildren(h('p', { class: 'muted small', role: 'status' }, 'Histórico apagado. A coleta foi desativada.')); }));
      }).catch(() => { history.append(scoreTrackingControls(null)); }); // not read: the control says why when it is opened
    }
    const privacy = h('div', { class: 'panel' }, h('h3', null, 'Privacidade e dados'),
      h('dl', { class: 'kv' }, ...facts.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, raw(v))])),
      history,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { App.cache = {}; toast(t('Relatórios removidos desta aba.'), 'ok'); } }, icon('refresh'), 'Limpar relatórios desta aba')));

    const connection = h('div', { class: 'panel' }, h('h3', null, 'Conexão do tenant'), kv([['Tenant', raw(ten.name || '—')], ['Tenant ID', raw(ten.id)], ['Consentido em', fmtDate(utc(ten.consentedAt))], ['Consentido por', ten.consentedByYou ? t('Você') : t('Outro administrador (pseudonimizado)')], ['Revogar', t('Exclua o aplicativo empresarial {s} no Entra ID (Aplicativos empresariais).', { s: APP })]]));

    /* The panels by subject. Each section has a name; the buttons at the top lead to it only when pressed. */
    const sections = [
      ['Organização', [brand, connection]],
      ['Acesso e ações', [access, actions]],
      ['Aplicativos', [homologation, rules ? rulesPanel : null]],
      ['Privacidade', [names, privacy]],
    ].map(([title, panels], index) => {
      const id = 'settings-section-' + (index + 1);
      return h('section', { class: 'panel settings-group', 'aria-labelledby': id }, h('h2', { id, tabindex: '-1' }, title), ...panels);
    });
    const go = (section) => { section.querySelector('h2').focus({ preventScroll: true }); section.scrollIntoView({ block: 'start' }); };
    const jump = h('nav', { class: 'settings-nav', 'aria-label': 'Seções das configurações' },
      ...sections.map((section) => h('button', { class: 'btn sm', type: 'button', onclick: () => go(section) }, raw(section.querySelector('h2').textContent))));
    box.append(workspace('settings', 'Configurações', { subtitle: 'Quem entra no portal, o que cada pessoa pode fazer e como os dados deste tenant são tratados.', tools: jump }), ...sections);
    return box;
  };

  /* The name of what a job reads or does: the names of the menu, of the reports opened from a row, and of the actions. */
  const ACTION_JOBS = { act_sync: 'Ações em dispositivos', act_archive: 'Arquivamento de caixas de correio' };
  function reportLabel(type) {
    if (APP_REPORT_TITLES[type]) return t(APP_REPORT_TITLES[type]);
    if (ACTION_JOBS[type]) return t(ACTION_JOBS[type]);
    if (type === 'app_devices') return t('Dispositivos com o app');
    if (type === 'device_compliance') return t('Motivos de não conformidade');
    for (const group of NAV) {
      const item = group.items.find(([id]) => id === type);
      if (item) return t(item[1]);
    }
    return type;
  }

  function openSessionReport(payload) {
    const type = payload._meta.report;
    const params = payload._meta.params || {};
    if (type === 'groups' && params.groupId) {
      modal(payload.rows?.[0]?.name || t('Grupo'), groupCountPanel(params.groupId));
    } else if (type === 'app_devices') {
      // The server sorts and bounds these IDs; an older tab entry may use the original order.
      rememberReport(type + JSON.stringify(params), payload);
      modal(t('Dispositivos com o app'), appDevicesPanel(params.ids, params.name, params.versions));
    } else if (type === 'devicescore' && params.section === 'devices') {
      rememberReport(type + JSON.stringify(params), payload);
      modal(t('Pontuações por dispositivo'), deviceScoreInventory());
    } else if (type === 'devicescore' && params.section === 'baseline') {
      rememberReport(type + JSON.stringify(params), payload);
      openScoreBaseline(params.id, payload.rows?.[0]?.name);
    } else if (type === 'device_compliance') {
      rememberReport(type + JSON.stringify(params), payload);
      modal(params.name || params.id, compliancePanel(params));
    } else if (APP_REPORT_TITLES[type]) {
      rememberReport(type + JSON.stringify(params), payload);
      modal(params.name || params.id, managedAppPanel(type, params));
    } else {
      if (type === 'usage') App.params.usagePeriod = params.period;
      if (type === 'groups') App.params.groupCounts = params.counts === 'all';
      if (type === 'devices') App.params.devStale = params.stale_days;
      App.go(type);
    }
  }

  views.activity = () => {
    const local = h('ul', { class: 'report-jobs' });
    const remote = h('ul', { class: 'report-jobs' });
    const localCount = h('span', { class: 'activity-count' });
    const remoteCount = h('span', { class: 'activity-count' }, raw('—'));
    const emptyLocal = h('p', { class: 'activity-empty', hidden: true }, 'Escolha um relatório acima. Quando a consulta terminar, você poderá reabri-lo aqui.');
    const emptyRemote = h('p', { class: 'activity-empty', hidden: true }, 'Tudo em dia. Suas consultas já entregues aparecem em Resultados nesta aba.');
    const notice = h('p', { class: 'muted small', role: 'status' });
    const actionNotice = h('p', { class: 'muted small', role: 'status' });
    const refresh = h('button', { class: 'btn sm', type: 'button', onclick: () => { actionNotice.textContent = ''; return load(); } }, icon('refresh'), 'Atualizar lista');
    let waitController = null;
    const stop = h('button', { class: 'btn sm', type: 'button', hidden: true, onclick: () => waitController?.abort() }, 'Cancelar espera');
    const enabled = App.me.reports || [];
    const blocked = new Set(App.me.permissions?.blocked || []);
    const choices = NAV.flatMap((group) => {
      const available = group.items.filter(([, , required]) => typeof required === 'string' && enabled.includes(required) && !blocked.has(required));
      return available.length ? [h('optgroup', { label: t(group.label) }, ...available.map(([id, label]) => h('option', { value: id }, label)))] : [];
    });
    const picker = h('select', { class: 'j365-input', required: true }, h('option', { value: '' }, 'Escolher relatório'), ...choices);
    const launch = h('form', { class: 'activity-launch', onsubmit: (event) => {
      event.preventDefault();
      if (picker.value) App.go(picker.value);
    } }, h('label', null, 'Consultar um relatório', picker), h('button', { class: 'btn primary', type: 'submit' }, icon('chart'), 'Consultar'));
    const view = workspace('activity', 'Meus relatórios', { subtitle: 'Consulte um relatório, reabra um resultado ou retome uma consulta interrompida.', tools: h('div', { class: 'job-controls' }, stop, refresh), cls: 'report-activity' },
      choices.length ? launch : null,
      h('section', { class: 'activity-section' }, h('h3', null, 'Resultados nesta aba', localCount),
        h('p', { class: 'muted small' }, 'Você pode reabrir esses resultados sem consultar a Microsoft novamente. Para guardar uma cópia antes de recarregar ou fechar a aba, exporte o relatório.'),
        emptyLocal, local),
      h('section', { class: 'activity-section' }, h('h3', null, 'Consultas para acompanhar', remoteCount),
        h('p', { class: 'muted small' }, t('Consultas em andamento, interrompidas ou à espera de retirada ficam disponíveis por até {n} minutos após a última atualização.', { n: App.me.privacy?.jobTtlMinutes || 15 })),
        actionNotice, notice, emptyRemote, remote));
    const status = { pending: 'Aguardando', running: 'Em processamento', paused: 'Pausado', done: 'Pronto para abrir', error: 'Falhou' };
    let busy = false, needsRefresh = false, refreshTimer;
    const button = (label, click, item) => named(h('button', { class: 'btn sm', type: 'button', onclick: click }, label), item);
    /* What each line of the queue says about its query: followed while the person waits for it here. */
    const lines = new Map();
    const said = (j) => {
      const state = h('small', null, badge(status[j.status], j.status === 'error' ? 'warn' : j.status === 'done' ? 'ok' : 'info'), ' · ', raw(fmtDate(j.updatedAt)));
      if (j.status === 'error') return [state, reportNotice(j.type, readIssue(j), j.message).content];
      return j.message ? [state, h('span', { class: 'job-message' }, j.message)] : [state];
    };
    const row = (title, detail, ...controls) => h('li', null,
      h('div', { class: 'job-info' }, h('strong', null, raw(title)), detail),
      h('div', { class: 'job-controls' }, ...controls));
    const supported = (type) => enabled.includes(type) && !type.startsWith('act_') && (type === 'app_devices' || type === 'device_compliance' || APP_REPORT_TITLES[type] || typeof views[type] === 'function');
    function drawLocal() {
      const results = [...new Set(Object.values(App.cache))].filter((p) => supported(p?._meta?.report));
      results.sort((a, b) => String(b._meta.generated_at).localeCompare(String(a._meta.generated_at)));
      local.replaceChildren(...results.map((p) => {
        const m = p._meta, params = m.params || {};
        const suffix = m.report === 'usage' ? params.period : m.report === 'app_devices' || m.report === 'device_compliance' || APP_REPORT_TITLES[m.report] ? params.name : '';
        const scoreDetail = m.report === 'devicescore' && { devices: 'Pontuações por dispositivo', baseline: 'Detalhes da referência' }[params.section];
        const title = scoreDetail ? t(scoreDetail) : reportLabel(m.report) + (suffix ? ' · ' + suffix : '');
        return row(title, h('small', null, raw(fmtDate(m.generated_at))), button('Abrir relatório', () => openSessionReport(p), title));
      }));
      localCount.textContent = num(results.length);
      emptyLocal.hidden = results.length > 0;
    }
    async function load() {
      if (busy) return;
      clearTimeout(refreshTimer);
      needsRefresh = false;
      busy = true;
      refresh.disabled = true;
      notice.textContent = t('Carregando…');
      try {
        const { jobs } = await api('jobs', { timeout: REPORT_REQUEST_MS });
        if (!Array.isArray(jobs)) throw new Error(t('O servidor devolveu uma resposta inválida.'));
        const rows = jobs.filter((j) => supported(j.type) && Object.hasOwn(status, j.status) && !received.has(j.job_id));
        lines.clear();
        remote.replaceChildren(...rows.map((j) => {
          const detail = h('div', { class: 'job-meta' }, ...said(j));
          lines.set(j.job_id, detail);
          return row(reportLabel(j.type), detail,
            j.status !== 'error' ? button(j.status === 'done' ? 'Abrir relatório' : 'Retomar relatório', () => manage(j, false), reportLabel(j.type)) : null,
            button('Descartar', () => manage(j, true), reportLabel(j.type)));
        }));
        remoteCount.textContent = num(rows.length);
        emptyRemote.hidden = rows.length > 0;
        // The server sends 50 at most. Some of them may not be listed here, and the limit was still reached.
        notice.textContent = jobs.length >= 50 ? t('Exibindo as 50 consultas mais recentes, com as que estão em andamento primeiro.') : '';
      } catch (error) {
        emptyRemote.hidden = true;
        notice.textContent = t('Não foi possível atualizar a fila. Use Atualizar lista para tentar novamente.');
      } finally {
        busy = false;
        refresh.disabled = false;
        if (needsRefresh && view.isConnected) scheduleRefresh();
      }
    }
    function scheduleRefresh() {
      needsRefresh = busy;
      if (busy) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { if (view.isConnected) load(); }, 150);
    }
    App.onReportSettled = () => {
      if (view.isConnected) { drawLocal(); scheduleRefresh(); }
    };
    async function manage(job, discard) {
      if (busy || (discard && !window.confirm(t('Descartar esta consulta e seus dados temporários?')))) return;
      const sessionCache = App.cache;
      busy = true;
      actionNotice.textContent = '';
      refresh.disabled = true;
      for (const b of remote.querySelectorAll('button')) b.disabled = true;
      try {
        if (discard) {
          await api('jobs/' + job.job_id + '/discard', { method: 'POST', timeout: REPORT_REQUEST_MS });
          readJobs.get(job.job_id)?.controller.abort(new Error(t('Relatório descartado.')));
        } else {
          waitController = new AbortController();
          stop.hidden = false;
          const payload = await withDeadline(REPORT_WAIT_MS, waitController.signal, async (signal, restart) => {
            const opts = { signal, timeout: REPORT_REQUEST_MS };
            const current = job.status === 'paused' ? await api('jobs/' + job.job_id + '/run', { ...opts, method: 'POST', reportOnly: true, body: { resume: true } }) : job;
            return followReadJob(current, (j) => {
              if (j.moved) restart();
              notice.textContent = t(j.message || status[j.status]);
              if (j.status !== 'error') lines.get(job.job_id)?.replaceChildren(...said({ updatedAt: job.updatedAt, ...j }));
            }, opts);
          },
            new Error(t('O relatório excedeu o tempo de espera. Gere novamente para tentar.')));
          if (payload?._meta?.report !== job.type) throw new Error(t('O servidor devolveu um resultado inválido para o relatório.'));
          const params = payload._meta.params;
          if (App.cache !== sessionCache) return;
          rememberReport(job.type + JSON.stringify(Array.isArray(params) ? {} : (params || {})), payload);
          drawLocal();
          if (view.isConnected) openSessionReport(payload);
        }
      } catch (error) {
        if (view.isConnected) {
          if (waitController?.signal.aborted) actionNotice.textContent = t('Espera interrompida. Você pode retomar o relatório enquanto ele estiver disponível.');
          else actionNotice.textContent = error.status === 404 ? t('O relatório foi retirado por outra aba, descartado ou expirou.') : t(error.message);
        }
        drawLocal();
      } finally {
        waitController = null;
        stop.hidden = true;
        busy = false;
        refresh.disabled = false;
        for (const b of remote.querySelectorAll('button')) b.disabled = false;
      }
      if (view.isConnected) await load();
    }
    drawLocal();
    load();
    return view;
  };

  /** Events of the audit by code. A code without a name (older versions) is shown as it is. */
  const AUDIT_EVENTS = {
    report_start: 'Relatório iniciado', report_done: 'Relatório concluído', report_error: 'Falha no relatório', report_discard: 'Relatório descartado',
    report_denied: 'Relatório recusado: fora do perfil de acesso',
    report_names_shown: 'Nomes exibidos nos relatórios de uso', report_names_concealed: 'Nomes ocultados nos relatórios de uso', report_names_failed: 'Falha ao mudar a exibição de nomes',
    login_success: 'Login concluído', login_error: 'Falha no login', logout: 'Saída',
    login_denied_role: 'Login recusado: sem função autorizada', login_denied_tenant: 'Login recusado: organização não permitida',
    login_tenant_not_connected: 'Login recusado: organização não conectada', login_tenant_revoked: 'Login recusado: acesso suspenso pelo operador',
    login_tenant_disconnected: 'Aprovação do aplicativo removida no Entra ID',
    login_app_unknown: 'Login recusado: aplicativo não reconhecido', login_app_check_failed: 'Falha ao conferir o aplicativo do tenant',
    session_recheck_failed: 'Sessão encerrada: função não confirmada', session_revoked_entra: 'Sessão encerrada: revogada no Entra ID', session_revoked_role: 'Sessão encerrada: conta ou função sem acesso',
    access_problem: 'Problema de acesso',
    consent_auto_start: 'Aprovação do aplicativo iniciada', consent_granted: 'Aprovação do aplicativo concedida', consent_error: 'Falha no consentimento',
    consent_denied_tenant: 'Aprovação recusada: organização não permitida', consent_tenant_revoked: 'Aprovação recusada: acesso suspenso pelo operador',
    bootstrap_signed_in: 'Configuração do portal: conta confirmada', bootstrap_done: 'Configuração do portal concluída', bootstrap_error: 'Falha na configuração do portal',
    onboard_signed_in: 'Conexão do tenant: conta confirmada', onboard_done: 'Conexão do tenant concluída', onboard_error: 'Falha na conexão do tenant',
    onboard_other_app: 'Conexão do tenant: outro aplicativo do portal encontrado', tenant_app_registered: 'Aplicativo do tenant registrado',
    tenant_settings: 'Configurações do tenant', allowlist_add: 'Aplicativo homologado', allowlist_remove: 'Homologação removida',
    action_started: 'Ação remota iniciada', action_done: 'Ação remota concluída', action_error: 'Falha na ação remota',
    action_authorized: 'Ação remota autorizada', action_auth_error: 'Falha na autorização da ação remota',
    action_auth_mismatch: 'Autorização recusada: outra conta', action_auth_rejected: 'Autorização recusada: origem não reconhecida', action_auth_scope_missing: 'Autorização sem a permissão necessária',
    admin_tenant_activate: 'Acesso reativado pelo operador', admin_tenant_revoke: 'Acesso suspenso pelo operador',
    admin_tenant_clear_cache: 'Dados temporários apagados pelo operador', admin_tenant_delete: 'Tenant removido pelo operador',
    diagnostics: 'Diagnóstico dos relatórios', request_error: 'Erro do portal ao atender um pedido',
  };
  const AUDIT_DETAILS = {
    report: 'Relatório', rows: 'Linhas', error: 'Erro', status: 'Status HTTP', reason: 'Motivo', roles: 'Funções', cap: 'Serviço', action: 'Operação', count: 'Quantidade',
    kind: 'Tipo da falha', code: 'Código', class: 'Classe do erro', where: 'Local no código', ms: 'Código da Microsoft', trace: 'Rastreamento da Microsoft', incident: 'Incidente',
    stage: 'Etapa', step: 'Etapa', problem: 'Problema', description: 'Descrição', changed: 'Alterações', on: 'Momento', state: 'Aprovação', consent: 'Aprovação', granted: 'Permissões concedidas',
    via: 'Origem', site: 'Origem', flow: 'Fluxo', method: 'Método', model: 'Modelo', client_id: 'ID do aplicativo', registered: 'Já registrado', replaced: 'Substituiu o anterior',
    update: 'Atualização', verified: 'Verificado', conceal: 'Ocultar nomes', autoExpand: 'Expansão automática', reports: 'Relatórios', failed: 'Falhas',
    ok: 'Concluídos', skipped: 'Não processados', halted: 'Interrompida',
    id: 'Regra', app_name: 'Aplicativo', publisher: 'Fabricante', platform: 'Plataforma', match_type: 'Correspondência', notes: 'Observação',
    areas: 'Áreas', actions: 'Executa ações', audit: 'Vê a auditoria', until: 'Válido até', people: 'Pessoas na lista', entries: 'Acessos alterados', self: 'Incluiu a própria conta',
  };
  /* Why a session ended at the check of the account in Entra ID. */
  const AUDIT_REASONS = { forbidden: 'O Microsoft Graph recusou a leitura da conta', access_expired: 'O acesso adicional terminou' };
  /* What "Alterações" lists in a change of the tenant's settings. */
  const AUDIT_CHANGES = {
    auto_approve_intune_apps: 'Homologação por atribuição no Intune', trust_microsoft_publisher: 'Homologação por editor Microsoft', recognize_windows_components: 'Homologação de componentes Windows',
    extra_users_add: 'Acesso adicional liberado', extra_users_remove: 'Acesso adicional removido', extra_users_update: 'Perfil de acesso alterado', extra_users_clear: 'Todos os acessos adicionais removidos',
    brand_saved: 'Imagem do tenant salva', brand_removed: 'Imagem do tenant removida',
    licensing: 'Preços e classificação das licenças',
    'actions_scope:roles': 'Ações: somente funções do Entra', 'actions_scope:rbac': 'Ações: RBAC da Microsoft', 'actions_scope:off': 'Ações desativadas no tenant',
  };
  /* The codes of a remote action: the service it ran in, the operation (the names of the buttons) and why it stopped early. */
  const AUDIT_SERVICES = { intune: 'Intune', exchange: 'Exchange', reports: 'Privacidade dos relatórios' };
  const AUDIT_OPERATIONS = {
    sync: 'Sincronizar', restart: 'Reiniciar', quickScan: 'Verificação rápida', fullScan: 'Verificação completa', defenderUpdate: 'Atualizar proteção',
    enable: 'Ativar arquivamento', process: 'Processar agora', disable: 'Desativar arquivo morto',
  };
  const AUDIT_HALTED = { auth: 'A autorização expirou durante a execução.', off: 'Ações desativadas no tenant' };
  /* How far the approval of the application had gone when the person signed in. */
  const AUDIT_CONSENT = {
    complete: 'Todas as permissões concedidas', partial: 'Parcial', blocked: 'Sem as permissões de login', pending: 'Pendente',
    none: 'Sem aprovação no tenant', disabled: 'Aplicativo desabilitado no tenant', error: 'Não foi possível verificar',
  };
  const AUDIT_CODES = {
    cap: AUDIT_SERVICES, action: AUDIT_OPERATIONS, halted: AUDIT_HALTED, match_type: RULE_MATCH, state: AUDIT_CONSENT, consent: AUDIT_CONSENT,
    model: { per_tenant: 'Aplicativo do próprio tenant' }, on: { change: 'Ao solicitar uma alteração' },
  };
  const AUDIT_HIDDEN = ['tenant_id', 'created_by', 'created_at'];
  /** Whose access changed: the masked hint while it is on the list; an access that was removed keeps only its identifier. */
  function accessEntries(ids) {
    const hints = new Map((App.me?.tenant?.settings?.extra_users || []).map((entry) => [entry.id, entry.hint]));
    const names = ids.slice(0, 20).map((id) => hints.get(id) || String(id));
    if (ids.length > names.length) names.push(t('e mais {n}', { n: num(ids.length - names.length) }));
    return names.join(', ') || '—';
  }
  function auditDetails(details) {
    const value = (k, v) => {
      if (k === 'report' && typeof v === 'string') return reportLabel(v);
      // A code this list does not know is shown as it came.
      if (AUDIT_CODES[k] && typeof v === 'string' && Object.hasOwn(AUDIT_CODES[k], v)) return t(AUDIT_CODES[k][v]);
      if (k === 'platform' && typeof v === 'string') return rulePlatform(v);
      if (k === 'changed' && Array.isArray(v)) return v.map((x) => (AUDIT_CHANGES[x] ? t(AUDIT_CHANGES[x]) : x)).join(', ') || '—';
      if (k === 'areas' && Array.isArray(v)) return accessAreaNames(v).join(', ') || '—';
      if (k === 'until') return v ? fmtDay(v) : t('Sem prazo');
      if (k === 'reason' && AUDIT_REASONS[v]) return t(AUDIT_REASONS[v]);
      if (k === 'entries' && Array.isArray(v)) return accessEntries(v);
      if (k === 'error' && typeof v === 'string') return t(v);
      if (typeof v === 'boolean') return yesNo(v);
      if (typeof v === 'number' && !['status', 'id'].includes(k)) return num(v);
      if (Array.isArray(v)) return v.join(', ') || '—';
      return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '') || '—';
    };
    return Object.entries(details || {}).filter(([k]) => !AUDIT_HIDDEN.includes(k)).map(([k, v]) => (AUDIT_DETAILS[k] ? t(AUDIT_DETAILS[k]) : k) + ' · ' + value(k, v)).join('  /  ');
  }
  views.audit = () => {
    const P = App.me.privacy || CFG.privacy || {};
    const ACTOR = { you: ['Você', 'info'], other: ['Outro usuário (pseudônimo)', ''], system: ['Sistema', 'ok'] };
    const name = (code) => (AUDIT_EVENTS[code] ? t(AUDIT_EVENTS[code]) : code);
    const actor = h('select', { class: 'j365-input' }, h('option', { value: '' }, 'Todos'), ...Object.entries(ACTOR).map(([value, [label]]) => h('option', { value }, label)));
    const action = h('select', { class: 'j365-input' }, h('option', { value: '' }, 'Todas'));
    const from = h('input', { class: 'j365-input', type: 'date' }), to = h('input', { class: 'j365-input', type: 'date' });
    const field = (label, control) => h('label', null, h('span', null, label), control);
    const feedback = h('div', { role: 'status', 'aria-live': 'polite', class: 'muted small' });
    const apply = h('button', { type: 'submit', class: 'btn sm primary' }, 'Aplicar');
    const form = h('form', { class: 'audit-filters', onsubmit: (e) => { e.preventDefault(); load(false); } },
      field('A partir de', from), field('Até', to), field('Ação', action), field('Ator', actor), apply);
    const out = h('div'), rows = [];
    const more = h('button', { type: 'button', class: 'btn sm', hidden: true, onclick: () => load(true) }, 'Carregar eventos anteriores');
    let table, cursor, query = {};
    const midnight = (day, next) => {
      if (!day) return '';
      const date = new Date(day + 'T00:00:00');
      if (next) date.setDate(date.getDate() + 1);
      return Math.floor(date.getTime() / 1000);
    };
    async function load(append) {
      if (apply.disabled) return;
      if (!append && from.value && to.value && from.value > to.value) {
        feedback.textContent = t('A data final deve ser igual ou posterior à inicial.');
        return;
      }
      const filters = append ? { ...query, cursor } : { action: action.value, actor: actor.value, after: midnight(from.value, false), until: midnight(to.value, true) };
      apply.disabled = more.disabled = true;
      feedback.textContent = t('Carregando eventos…');
      try {
        const page = await api('audit', { query: filters, timeout: REPORT_REQUEST_MS });
        if (!append) {
          query = filters;
          rows.length = 0;
          action.replaceChildren(h('option', { value: '' }, 'Todas'), ...(page.actions || []).map((id) => [id, name(id)]).sort((a, b) => a[1].localeCompare(b[1], CFG.intl)).map(([id, label]) => h('option', { value: id }, raw(label))));
          action.value = query.action;
        }
        rows.push(...page.rows.map((r) => ({ ...r, event: name(r.action), description: auditDetails(r.details), actorLabel: t(ACTOR[r.actor]?.[0] || r.actor) })));
        if (append && table) table.redraw();
        else {
          table = DataTable({ rows, name: 'auditoria', sheet: 'Auditoria do tenant', columns: [
            { key: 'ts', label: 'Quando', render: (r) => fmtDate(r.ts.replace(' ', 'T') + 'Z'), export: (r) => r.ts.replace(' ', 'T') + 'Z' },
            { key: 'event', label: 'Ação', render: (r) => raw(r.event) }, { key: 'action', label: 'Código do evento', exportOnly: true },
            { key: 'actorLabel', label: 'Ator', render: (r) => badge(r.actorLabel, ACTOR[r.actor]?.[1]) },
            { key: 'description', label: 'Detalhes', wrap: true },
          ] });
          out.replaceChildren(table);
        }
        cursor = page.nextCursor;
        more.hidden = !cursor;
        feedback.textContent = rows.length === 1 ? t('1 evento carregado.') : t('Eventos carregados: {n}.', { n: num(rows.length) });
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        apply.disabled = more.disabled = false;
      }
    }
    load(false);
    return workspace('audit', 'Auditoria do tenant', { subtitle: t('Eventos deste portal, guardados por {n} dias. Filtre todo o período e carregue eventos anteriores para ampliar a pesquisa ou exportação.', { n: P.auditDays || 30 }) },
      form, feedback, out, more);
  };

  /* What other packs use from this one. */
  Object.assign(P, { AUDIT_DETAILS, AUDIT_EVENTS });
});
