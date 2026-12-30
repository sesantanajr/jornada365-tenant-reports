/* Tenant Jornada365 — public landing + in-portal app registration (operator). */
(function () {
  'use strict';
  const J = window.J365;
  if (!J) return;
  const { CFG, t, h, raw, svg, num, logo, cloudSvg, MS_LOGO, wpApi, copyText, dialog, focusInto, whenReady, pageTitle, notice, themeToggle, langSwitch } = J;
  const APP = CFG.appName || 'Tenant Jornada365';
  const ASSETS = CFG.assetsUrl || '';
  const CREATOR = CFG.creator || { name: "Sérgio Sant'Ana Júnior", url: 'https://www.linkedin.com/in/sergiosantanacloud/', photo: '' };
  /** Per-tenant model: every customer tenant gets its own app, created when an admin connects it. */
  const PER = CFG.tenancy === 'per_tenant' && !!window.J365Auth;
  const AUTH = window.J365Auth;
  const COMPANY = PER && CFG.spa ? CFG.spa.companyLogin : null;
  const loginLabel = () => (COMPANY && COMPANY.label) || t('Entrar com Microsoft 365');

  /* UI line icons (controls only) */
  const I = {
    github: '<path fill="currentColor" stroke="none" d="M12 .7a11.6 11.6 0 0 0-3.66 22.61c.58.11.8-.25.8-.56v-2.19c-3.25.7-3.94-1.38-3.94-1.38-.53-1.36-1.3-1.72-1.3-1.72-1.07-.74.08-.72.08-.72 1.18.08 1.8 1.2 1.8 1.2 1.05 1.8 2.75 1.28 3.42.98.1-.77.41-1.28.74-1.57-2.6-.29-5.34-1.3-5.34-5.78 0-1.28.46-2.32 1.21-3.14-.12-.29-.52-1.49.12-3.1 0 0 .99-.32 3.2 1.2a11.12 11.12 0 0 1 5.85 0c2.22-1.52 3.2-1.2 3.2-1.2.64 1.61.24 2.81.12 3.1.76.82 1.21 1.86 1.21 3.14 0 4.49-2.74 5.48-5.35 5.77.42.36.8 1.08.8 2.17v3.24c0 .32.21.68.81.56A11.6 11.6 0 0 0 12 .7Z"/>',
    sample: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5.2 3.5-5.2 3.5Z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    chart: '<path d="M3 20V4M3 20h18M8 15v-5m5 5V5m5 10v-3"/>',
    mail: '<rect x="2.5" y="4.5" width="19" height="15" rx="3"/><path d="m3 6 9 7 9-7"/>',
    shield: '<path d="M12 3 4.5 6v6c0 4.4 3.2 8.2 7.5 9 4.3-.8 7.5-4.6 7.5-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    cloudoff: '<path d="M7 18h10a4 4 0 0 0 .7-7.9A6 6 0 0 0 6.2 9.2 4.5 4.5 0 0 0 7 18z"/><path d="m10 11 4 4M14 11l-4 4"/>',
  };
  const ic = (name, cls = 'ico') => svg(`<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[name] || ''}</svg>`);
  /** Official Microsoft Fluent UI System Icons (color), served from the plugin (MIT). */
  const fi = (name, cls = 'fi') => h('img', { class: cls, src: `${ASSETS}icons/${name}.svg`, alt: '', width: 48, height: 48, decoding: 'async', loading: 'lazy', draggable: 'false' });

  /* ------------------------------------------------------------ content */
  /** The catalogue. `module`: shown while the operator keeps that module of the portal on. `id`: where two reports share an icon. */
  const REPORTS = [
    { icon: 'people_team', title: 'Usuários & identidade', text: 'Membros, convidados, desabilitados, origem AD ou cloud-only, licenças e admins.', tag: 'Entra ID' },
    { icon: 'person_key', title: 'MFA', text: 'Sem MFA, admins desprotegidos, métodos fracos e resistentes a phishing.', tag: 'Autenticação' },
    { icon: 'clock', title: 'Contas inativas', text: 'Contas sem acesso recente, sem registro de entrada ou com licenças ociosas.', tag: 'Higiene' },
    { icon: 'phone_laptop', title: 'Dispositivos', text: 'Híbridos, cloud-only, obsoletos, órfãos do Intune e conformidade.', tag: 'Intune' },
    { icon: 'globe_shield', id: 'aigov', title: 'Segurança de IA', text: 'Permissões de IA, compartilhamento e, se habilitado, inventário de agentes no Microsoft Entra.', tag: 'Entra ID' },
    { icon: 'data_trending', id: 'copilot', module: 'usage', title: 'Uso do Copilot', text: 'Contas habilitadas e ativas por aplicativo nos últimos 28 dias.', tag: 'Microsoft 365 Copilot' },
    { icon: 'clock', id: 'changes', title: 'Alterações no Entra', text: 'Operações dos últimos sete dias por categoria e resultado.', tag: 'Entra ID' },
    { icon: 'apps', title: 'Aplicativos & versões', text: 'Inventário por versão, apps não homologados e onde estão.', tag: 'Intune' },
    { icon: 'document_lock', title: 'Ataque e defesa', text: 'O que um invasor exploraria primeiro e o que a defesa precisa fechar, com técnicas do MITRE ATT&CK e consultas KQL.', tag: 'Blue e red team' },
    { icon: 'dismiss_circle', module: 'defender', title: 'Incidentes e alertas', text: 'A fila do Microsoft Defender XDR: o que está aberto, a gravidade, o produto de origem e as técnicas de ataque.', tag: 'Defender XDR' },
    { icon: 'shield_checkmark', title: 'Acesso Condicional', text: 'Políticas com nomes resolvidos, exclusões e lacunas Zero Trust.', tag: 'Zero Trust' },
    { icon: 'people_list', title: 'Grupos', text: 'Sincronizados do AD, cloud-only, aninhados, vazios e sem dono.', tag: 'Diretório' },
    { icon: 'lock_shield', module: 'privileged', title: 'Acessos privilegiados', text: 'Atribuições permanentes vs. elegíveis (PIM) e admins sem MFA.', tag: 'PIM' },
    { icon: 'warning', module: 'privileged', title: 'Risco', text: 'Usuários e detecções de risco do Identity Protection.', tag: 'P1 / P2' },
    { icon: 'certificate', module: 'appsec', title: 'Apps & consentimentos', text: 'Segredos e certificados expirando e consentimentos arriscados.', tag: 'Apps' },
    { icon: 'gauge', module: 'securescore', title: 'Secure Score', text: 'Pontuação, tendência e recomendações com maior ganho.', tag: 'Defender' },
    { icon: 'contact_card', module: 'identityscore', title: 'Identity Score', text: 'A medição de cada mês, em 4, 12 ou 24 meses, e as recomendações do Microsoft Entra.', tag: 'Entra ID' },
    { icon: 'gauge', id: 'devicescore', title: 'Score dos dispositivos', text: 'A experiência dos dispositivos Windows segundo o Endpoint Analytics, comparada com as referências.', tag: 'Intune' },
    { icon: 'coin_multiple', title: 'Licenças & custo', text: 'Licenças ociosas em contas desabilitadas, inativas e convidados.', tag: 'Custo' },
    { icon: 'data_trending', module: 'usage', title: 'Uso do Microsoft 365', text: 'Adoção de Teams, Exchange, SharePoint e OneDrive.', tag: 'Adoção' },
    { icon: 'mail', module: 'usage', title: 'Caixas de correio', text: 'Caixas lotadas ou perto do limite, cotas, arquivo morto e elegibilidade à expansão automática.', tag: 'Exchange Online' },
    { icon: 'cloud', module: 'usage', title: 'OneDrive & SharePoint', text: 'Contas e sites no limite, Top 10 a 50 por consumo e sites sem atividade.', tag: 'Armazenamento' },
    { icon: 'cloud_dismiss', module: 'services', title: 'Saúde dos serviços', text: 'O estado dos serviços da Microsoft e das peças do tenant que falham em silêncio, como certificados e sincronização.', tag: 'Operação' },
    { icon: 'arrow_sync', module: 'actions', title: 'Ações em dispositivos', text: 'Sincronizar, reiniciar e acionar o Microsoft Defender (verificação e atualização) por plataforma, em 1 ou em vários dispositivos.', tag: 'Solução' },
    { icon: 'mail_clock', module: 'actions', title: 'Arquivamento em um clique', text: 'Ativar ou desativar o arquivo morto, expansão automática e sincronização imediata da caixa — ou o script PowerShell equivalente.', tag: 'Solução' },
    { icon: 'data_pie', title: 'Excel executivo', text: 'Pasta de trabalho com resumo para a diretoria, gráficos nativos e planilhas com filtros de cada área.', tag: 'Relatório' },
    { icon: 'guest', title: 'Convidados', text: 'Colaboração externa por domínio, convites pendentes e obsoletos.', tag: 'B2B' },
    { icon: 'lock_closed', title: 'Políticas de autenticação', text: 'Security Defaults, legacy auth, SSPR e métodos habilitados.', tag: 'Tenant' },
    { icon: 'globe_shield', title: 'Domínios', text: 'Domínios verificados, federados e padrão.', tag: 'Tenant' },
  ].filter((r) => !r.module || !Array.isArray(CFG.modules) || CFG.modules.includes(r.module));
  const reportId = (r) => 'report-' + (r.id || r.icon);
  const SOURCE = 'https://github.com/sesantanajr/jornada365-tenant-reports';
  const BRAND = CFG.brand || APP;
  let entryFocus;
  let headerObserver;

  /* ------------------------------------------------------------ pieces */
  function signInButton(size = '') {
    const navigates = !PER && CFG.configured && !CFG.setup?.forced;
    const props = navigates ? { href: CFG.loginUrl } : { type: 'button', onclick: () => {
      if (PER) openSignIn();
      else if (CFG.setup?.can) openSetup();
      else notConfigured();
    } };
    return h(navigates ? 'a' : 'button', { ...props, class: 'ms-btn ' + size, 'aria-label': loginLabel() },
      h('span', { class: 'ms-mark', html: MS_LOGO }), h('span', { class: 'ms-label' }, raw(loginLabel())), ic('arrow', 'ico arrow'));
  }

  function avatar(cls = 'av') {
    return CREATOR.photo ? h('img', { class: cls, src: CREATOR.photo, alt: CREATOR.name, width: 96, height: 96, decoding: 'async' }) : h('span', { class: cls + ' av-fallback', 'aria-hidden': 'true' }, raw('SJ'));
  }

  /** "Criado por …" chip linking to the creator's LinkedIn. */
  function creatorChip(cls = '') {
    return h('a', { class: 'creator-chip ' + cls, href: CREATOR.url, target: '_blank', rel: 'noopener', title: 'LinkedIn' },
      avatar('av'), h('span', null, h('small', null, 'Criado por'), h('b', null, raw(CREATOR.name))), ic('ext', 'ico ext'));
  }

  function nav() {
    const links = h('nav', { class: 'nav-links', 'aria-label': 'Seções' },
      h('a', { href: '#como-funciona' }, 'Como funciona'), h('a', { href: '#relatorios' }, 'Relatórios'), h('a', { href: '#seguranca' }, 'Segurança'), h('a', { href: '#faq' }, 'Perguntas'));
    const mark = brandMark('nav-logo');
    return h('header', { class: 'lx-nav' },
      h('a', { class: 'brand', href: '#top', 'aria-label': BRAND }, mark),
      links, h('div', { class: 'nav-tools' }, h('a', { class: 'project-source', href: SOURCE, 'aria-label': 'Código aberto no GitHub', title: 'Código aberto no GitHub', target: '_blank', rel: 'noopener noreferrer' }, ic('github')), langSwitch(), themeToggle(), h('div', { class: 'nav-cta' }, signInButton('sm'))));
  }

  function brandMark(cls) {
    const mark = logo(cls);
    return CFG.brand && CFG.brand !== CFG.appName ? mark : h('span', { class: 'portal-signature' }, mark, h('span', { class: 'product-name' }, raw('Tenant')));

  }

  // A local illustration with fictional, mutually exclusive counts. The labels carry
  // the whole reading for assistive technology and printing, independently of the SVG.
  function sampleReport() {
    const reports = [
      { label: 'MFA', metric: 'MFA registrado', unit: '{a} de {b} contas',
        rows: [['Resistente a phishing', 318], ['Outros métodos de MFA', 138], ['Sem MFA', 44]], included: 2 },
      { label: 'Copilot', metric: 'Uso em 28 dias', unit: '{a} de {b} contas',
        rows: [['Com atividade', 162], ['Sem atividade', 78]], included: 1, id: 'copilot' },
      { label: 'Intune', metric: 'Conformidade', unit: '{a} de {b} dispositivos',
        rows: [['Conformes', 416], ['Não conformes', 58], ['Outros estados', 26]], included: 1 },
    ].filter(r => !r.id || REPORTS.some(x => x.id === r.id));
    const data = h('div', { class: 'sample-data', id: 'sample-data', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const buttons = reports.map((r, i) => h('button', { type: 'button', 'aria-controls': data.id, onclick: () => show(i) }, r.label));
    function show(index) {
      const { metric, unit, rows, included } = reports[index];
      const sum = a => a.reduce((v, row) => v + row[1], 0);
      const total = sum(rows), count = sum(rows.slice(0, included));
      const percent = new Intl.NumberFormat(CFG.intl, { style: 'percent', maximumFractionDigits: 1 }).format(count / total);
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)));
      // Arc lengths use a shared 100-unit path. Only numbers from the sample appear in SVG markup.
      let start = 0;
      const arcs = rows.map(([, value], i) => {
        const span = 100 * value / total;
        const segment = `<circle class="sector-${i}" r="119" pathLength="100" stroke-dasharray="${span - .55} 100" stroke-dashoffset="-${start + .275}"/>`;
        start += span;
        return segment;
      }).join('');
      const chart = svg(`<svg viewBox="-160 -160 320 320" aria-hidden="true" fill="none">
        <g stroke="currentColor" opacity=".56">
          <circle r="143" pathLength="100" stroke-dasharray=".1 .9" stroke-width="5"/>
          <circle r="146" pathLength="10" stroke-dasharray=".015 .985" stroke-width="11"/>
          <circle r="97" opacity=".5"/>
        </g>
        <g stroke-width="26" transform="rotate(-90)">${arcs}</g>
      </svg>`, 'sample-chart');
      data.replaceChildren(
        h('div', { class: 'sample-dial' }, chart, h('div', { class: 'sample-reading' },
          h('h2', null, metric), h('strong', null, raw(percent)), h('span', null, raw(t(unit, { a: num(count), b: num(total) }))))),
        h('dl', { class: 'sample-breakdown' }, ...rows.map(([label, n], i) => h('div', { class: 'sector-' + i },
          h('dt', null, label), h('dd', null, raw(num(n)))))));
    }
    show(0);
    return h('section', { class: 'entry-sample', id: 'demonstracao', 'aria-labelledby': 'sample-title' },
      h('div', { class: 'sample-top' }, h('p', { id: 'sample-title' }, ic('chart'), 'Dados fictícios'),
        h('div', { class: 'sample-filters', role: 'group', 'aria-label': 'Prévia dos relatórios' }, ...buttons)), data);
  }

  function hero(message) {
    const entry = h('section', { class: 'entry-card hero-cta', id: 'entrada', 'aria-labelledby': 'entry-title' },
      h('h2', { id: 'entry-title' }, 'Acessar o portal'),
      message ? h('div', { class: 'entry-message note warn', role: 'alert' }, raw(message)) : null);
    if (PER) {
      const body = h('div', { class: 'si' });
      entry.append(body);
      entryFocus = signInForm(body);
    } else {
      entry.append(h('p', { class: 'lead-sm' }, CFG.configured ? 'Continue com a conta corporativa da sua organização.' :
        CFG.setup?.can ? 'Configure o aplicativo desta instalação para liberar o acesso ao portal.' : 'Portal em configuração. O login estará disponível em breve.'),
        signInButton('lg'));
    }
    return h('section', { class: 'lx-hero', id: 'top', 'aria-labelledby': 'public-title' },
      h('div', { class: 'entry-scene' },
        h('div', { class: 'hero-copy' },
          h('p', { class: 'entry-brand' }, ic('chart'), 'Relatórios e segurança'),
          h('h1', { id: 'public-title' }, 'Seu Microsoft 365', raw(' '), h('strong', null, 'em detalhes.')),
          h('p', { class: 'lead' }, 'Confira quem tem acesso, quais licenças estão em uso e o que os aplicativos de IA podem fazer na sua organização.'),
          h('div', { class: 'entry-links' },
            h('a', { href: '#relatorios' }, 'Explorar relatórios', ic('arrow')),
            h('a', { href: '#demonstracao' }, ic('sample'), 'Ver exemplo'))),
        entry),
      h('nav', { class: 'entry-topics', 'aria-label': 'Destaques do catálogo' },
        ...['people_team', 'aigov', 'copilot', 'phone_laptop'].map(id => REPORTS.find(r => (r.id || r.icon) === id)).filter(Boolean).map(r =>
          h('a', { href: '#' + reportId(r) }, fi(r.icon), h('span', null, r.icon === 'people_team' ? 'Identidades' : r.title), ic('arrow')))));
  }

  function steps() {
    const step = (title, text) => h('li', { class: 'step' }, h('h3', null, title), h('p', null, text));
    return h('section', { class: 'lx-section', id: 'como-funciona' },
      h('div', { class: 'step-intro' },
      h('div', { class: 'sec-head left' }, h('h2', null, 'Do login ao relatório em três passos')),
      h('ol', { class: 'steps-track' },
        COMPANY ? step('Entre com sua conta corporativa', 'Sua senha é solicitada apenas na página da Microsoft.')
          : PER ? step('Informe o e-mail corporativo', 'O portal encontra o seu tenant e abre o login da Microsoft com o aplicativo do próprio tenant.')
          : step('Entre com sua conta corporativa', 'Use o botão Entrar com Microsoft 365. O login pede apenas openid, profile e email.'),
        PER ? step('Conecte o seu tenant (uma vez)', 'Um administrador registra o aplicativo no diretório da empresa e aprova as permissões dos módulos habilitados.')
          : step('Aprove o Tenant Jornada365', 'Na primeira vez, o Global Administrator vê a tela de permissões da Microsoft e clica em Aceitar. O aplicativo empresarial é criado no seu tenant.'),
        step('Relatórios prontos', PER ? 'Os relatórios são consultados com a sua própria conta e entregues direto ao seu navegador, prontos para filtrar e exportar.'
          : 'Os relatórios são gerados pelo aplicativo aprovado e entregues direto ao seu navegador, prontos para filtrar e exportar.'))), sampleReport());
  }

  function bento() {
    const tiles = REPORTS.map((r, i) => h('article', { class: 'tile', id: reportId(r), tabindex: '-1', style: `--d:${(i % 8) + 1}`, title: t(r.tag) },
      h('span', { class: 'tile-ic' }, fi(r.icon)),
      h('div', { class: 'tile-txt' }, h('h3', null, r.title), h('p', null, r.text))));
    const filter = h('input', { type: 'search', class: 'j365-input', 'aria-label': 'Pesquisar relatórios', placeholder: 'Pesquisar relatórios', autocomplete: 'off' });
    const count = h('span', { class: 'catalog-count', role: 'status' });
    const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const tokens = s => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
    const finder = window.J365Finder;
    const index = REPORTS.map(r => {
      const source = [r.title, r.text, r.tag].map(s => t(s)).join(' ');
      return finder ? finder.index(source, r.id || r.icon) : tokens(source);
    });
    const scopes = [
      ['Todos', []],
      ['Segurança e IA', ['aigov','changes','document_lock','dismiss_circle','shield_checkmark','lock_shield','warning','contact_card','gauge','certificate','lock_closed']],
      ['Identidade', ['people_team','person_key','clock','people_list','guest','globe_shield']],
      ['Dispositivos', ['phone_laptop','apps','devicescore','arrow_sync']],
      ['Licenças e uso', ['coin_multiple','copilot','data_trending','mail','cloud','mail_clock']],
      ['Operação', ['cloud_dismiss','data_pie']],
    ].filter(([, ids]) => !ids.length || REPORTS.some(r => ids.includes(r.id || r.icon)));
    let selected = 0;
    const chips = scopes.map(([label], i) => h('button', {
      type: 'button', 'aria-controls': 'report-list', onclick: () => { selected = i; refresh(); },
    }, label));
    const clear = h('button', { type: 'button', class: 'catalog-reset', onclick: () => {
      filter.value = ''; selected = 0; refresh(); filter.focus();
    } }, 'Limpar filtros');
    function refresh() {
      const words = finder ? finder.query(filter.value) : tokens(filter.value);
      const group = scopes[selected][1];
      chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(i === selected)));
      clear.hidden = !selected && !filter.value;
      let found = 0;
      tiles.forEach((tile, i) => {
        // A short term such as "IA" must not match the end of "auditoria".
        const inGroup = !group.length || group.includes(REPORTS[i].id || REPORTS[i].icon);
        tile.hidden = !inGroup || !(finder ? index[i](words) :
          words.every(word => index[i].some(token => word.length < 3 ? token === word : token.includes(word))));
        if (!tile.hidden) found++;
      });
      count.textContent = found ? t('{a} de {b} itens', { a: found, b: tiles.length }) : t('Nenhum resultado. Tente outro termo.');
    }
    filter.addEventListener('input', refresh);
    filter.addEventListener('reset-catalog', () => { filter.value = ''; selected = 0; refresh(); });
    refresh();
    return h('section', { class: 'lx-section', id: 'relatorios' },
      h('div', { class: 'catalog-head' }, h('h2', null, 'Catálogo de relatórios'),
        h('div', { class: 'catalog-search' }, ic('search'), filter), count),
      h('div', { class: 'catalog-scopes', role: 'group', 'aria-label': 'Filtrar por área' }, ...chips, clear),
      h('div', { id: 'report-list', class: 'bento' }, ...tiles));
  }

  function permissionsPanel() {
    const groups = CFG.permissionGroups || [];
    return h('div', { class: 'perm' },
      ...groups.map((g) => h('div', { class: 'perm-group' }, h('div', { class: 'perm-title' }, g.label),
        h('ul', null, ...g.permissions.map((p) => h('li', null, h('code', null, raw(p.name)), h('span', null, p.why)))))));
  }

  function trust() {
    const facts = [
      ['document_lock', 'Relatórios e ações', 'Os relatórios consultam dados. Quando habilitadas, as ações exigem permissões adicionais e uma conta autorizada para executar a operação.'],
      PER ? ['certificate', 'Login pela Microsoft', 'A Microsoft aplica as políticas de acesso da empresa. O navegador envia os tokens ao portal nas chamadas autenticadas.']
        : ['certificate', 'Login pela Microsoft', 'O portal usa a credencial de aplicativo configurada pelo operador para consultar relatórios. Você entra pela Microsoft.'],
      ['building', 'Isolado por tenant', 'O portal verifica a cada solicitação se a sessão pertence à sua organização.'],
      ['shield_checkmark', 'Zero Trust contínuo', 'O portal revalida periodicamente sua função e verifica a autorização antes das ações administrativas.'],
      PER ? ['dismiss_circle', 'Seu tenant, seu aplicativo', 'O administrador gerencia o aplicativo no Microsoft Entra ID. Para bloquear o vínculo no portal, solicite a revogação ao operador.']
        : ['dismiss_circle', 'Revogue quando quiser', 'O administrador gerencia o aplicativo no Microsoft Entra ID. Para bloquear o vínculo no portal, solicite a revogação ao operador.'],
    ];
    return h('section', { class: 'lx-trust', id: 'seguranca' },
      h('div', { class: 'trust-in' },
        h('div', { class: 'sec-head left' }, h('h2', null, 'Segurança por padrão'), h('p', null, 'Confira os dados que o portal processa e as permissões dos módulos habilitados.')),
        h('div', { class: 'facts' }, ...facts.map(([i, title, text], n) => h('div', { class: 'fact', style: `--d:${n + 1}` }, h('span', { class: 'fact-ic' }, fi(i)), h('div', null, h('h3', null, title), h('p', null, text))))),
        h('details', { class: 'perm-box' }, h('summary', null, ic('lock'), h('span', null, 'Ver permissões dos módulos e fluxo de dados')), h('div', { class: 'perm-body' }, permissionsPanel(),
          h('ol', { class: 'flow' },
            PER ? h('li', null, 'Você informa o e-mail e entra na Microsoft com o aplicativo do seu próprio tenant.') : h('li', null, 'Você entra com a conta corporativa (openid, profile, email).'),
            h('li', null, 'O portal verifica sua função no Microsoft Entra ou o perfil de acesso concedido à sua conta.'),
            PER ? h('li', null, 'Os relatórios são consultados no Microsoft Graph com a sua conta (permissões delegadas).') : h('li', null, 'Os relatórios são consultados no Microsoft Graph com o aplicativo aprovado pelo seu administrador.'),
            h('li', null, 'Depois de receber o resultado, você pode consultá-lo na aba ou exportá-lo para um arquivo.'))))));
  }

  function consentLinkFor(domain) {
    const d = String(domain || '').trim().toLowerCase();
    if (PER) return connectLink('', d);
    if (!d) return CFG.consentUrl;
    return CFG.consentUrl + (CFG.consentUrl.includes('?') ? '&' : '?') + 't=' + encodeURIComponent(d);
  }

  function adminCard() {
    const input = h('input', { type: 'text', placeholder: 'contoso.com (opcional)', 'aria-label': 'Domínio do tenant', autocomplete: 'off', spellcheck: 'false' });
    const out = h('code', { class: 'link-out' }, raw(consentLinkFor('')));
    input.addEventListener('input', () => { out.textContent = consentLinkFor(input.value); });
    const btn = h('button', { class: 'btn-solid', type: 'button', onclick: () => copyText(consentLinkFor(input.value), btn) }, ic('copy'), 'Copiar link');
    return h('div', { class: 'admin-card' },
      PER ? h('div', { class: 'admin-copy' }, h('span', { class: 'kicker' }, 'Não é administrador?'), h('h2', null, 'Envie o link de conexão para o seu admin'),
        h('p', null, 'Um administrador registra o aplicativo no diretório da empresa e aprova as permissões dos módulos habilitados.'))
        : h('div', { class: 'admin-copy' }, h('span', { class: 'kicker' }, 'Não é administrador?'), h('h2', null, 'Envie o link de aprovação para o seu admin'),
        h('p', null, 'Um Global Administrator ou Privileged Role Administrator abre o link, revisa as permissões na tela da Microsoft e aprova. Depois disso, você entra normalmente.')),
      h('div', { class: 'admin-form' }, h('label', null, h('span', null, 'Domínio do tenant'), input), out, btn));
  }

  function faq() {
    const storageAnswer = t('O WordPress guarda o vínculo do tenant e as configurações. A auditoria pseudonimizada segue a retenção definida pelo operador. Durante a geração, o portal guarda o progresso e o resultado cifrados. Ele remove o resultado quando o navegador confirma o recebimento e limpa trabalhos inativos periodicamente.') + ' ' + t('O histórico opcional do Identity Score mantém até 24 fechamentos mensais por tenant.');
    const qa = PER ? [
      ['Preciso instalar alguma coisa?', 'Não. Um administrador conecta o tenant pelo portal e o aplicativo Tenant Jornada365 é criado dentro do próprio tenant, sem script.'],
      ['Quem pode conectar?', 'Global Administrator, Cloud Application Administrator ou Application Administrator do seu tenant, uma única vez.'],
      ['Depende do tenant de outra empresa?', 'O aplicativo usado para entrar pertence ao diretório da sua empresa. O WordPress mantém o vínculo entre o tenant e esse aplicativo.'],
      ['Quais licenças são necessárias?', 'Atividade de login e Acesso Condicional exigem Entra ID P1; risco exige P2; dispositivos e aplicativos exigem Intune. O portal avisa quando algo não estiver disponível.'],
      ['O que fica salvo no servidor?', storageAnswer],
      ['Como removo o acesso?', 'O administrador gerencia o aplicativo no Microsoft Entra ID. Para bloquear o vínculo no portal, solicite a revogação ao operador.'],
    ] : [
      ['Preciso instalar alguma coisa?', 'Não. O administrador aprova o Tenant Jornada365 na tela da Microsoft e o aplicativo empresarial é criado automaticamente no tenant.'],
      ['Quem pode aprovar?', 'Um Global Administrator ou Privileged Role Administrator do seu tenant, uma única vez.'],
      ['Quais licenças são necessárias?', 'Atividade de login e Acesso Condicional exigem Entra ID P1; risco exige P2; dispositivos e aplicativos exigem Intune. O portal avisa quando algo não estiver disponível.'],
      ['O que fica salvo no servidor?', storageAnswer],
      ['Como removo o acesso?', 'O administrador gerencia o aplicativo no Microsoft Entra ID. Para bloquear o vínculo no portal, solicite a revogação ao operador.'],
    ];
    return h('div', { class: 'faq-wrap' },
      h('div', { class: 'sec-head' }, h('h2', null, 'Perguntas frequentes')),
      h('div', { class: 'faq' }, ...qa.map(([q, a], i) => h('details', { style: `--d:${i + 1}` }, h('summary', null, q), h('p', null, a)))));
  }

  function creatorCard() {
    return h('aside', { class: 'creator-card' },
      h('div', { class: 'creator-photo' }, avatar('av-lg')),
      h('div', { class: 'creator-copy' },
        h('span', { class: 'kicker' }, 'Sobre o projeto'),
        h('h3', null, raw(CREATOR.name)),
        h('p', null, 'Projeto de código aberto criado por Sérgio Sant\'Ana Júnior, da Jornada 365, para administrar e analisar o próprio tenant do Microsoft 365.'),
        h('a', { class: 'btn-solid', href: CREATOR.url, target: '_blank', rel: 'noopener' }, 'Conectar no LinkedIn', ic('ext'))));
  }

  function footer() {
    return h('footer', { class: 'lx-foot' },
      h('div', { class: 'foot-cta' }, h('h2', null, 'Pronto para ver o seu tenant?'), signInButton('lg'), h('span', { class: 'foot-note' }, ic('cloudoff'), 'Relatórios na sua aba.')),
      h('div', { class: 'foot-row' },
        h('div', { class: 'foot-brand' }, brandMark('foot-logo')),
        h('div', { class: 'foot-links' },
          h('a', { href: CREATOR.url, target: '_blank', rel: 'noopener' }, 'Criado por', ' ', raw(CREATOR.name)),
          h('a', { href: SOURCE, target: '_blank', rel: 'noopener' }, 'Código-fonte (GPL)'),
          CFG.privacyUrl ? h('a', { href: CFG.privacyUrl, target: '_blank', rel: 'noopener' }, 'Privacidade') : null,
          CFG.termsUrl ? h('a', { href: CFG.termsUrl, target: '_blank', rel: 'noopener' }, 'Termos') : null,
          CFG.support ? h('a', { href: 'mailto:' + CFG.support }, 'Suporte') : null,
          h('a', { href: 'https://jornada365.cloud', target: '_blank', rel: 'noopener' }, raw('jornada365.cloud')),
          h('span', { class: 'ver' }, raw('v' + (CFG.version || '')))),
        langSwitch()));
  }

  /** Visitors never see the (possibly hidden) WordPress login URL. */
  function notConfigured() {
    const d = dialog({
      title: 'Portal em configuração',
      body: h('div', { class: 'dlg-body' },
        h('p', null, 'O aplicativo ainda está sendo registrado pelo administrador do portal. Tente novamente em alguns minutos.'),
        h('div', { class: 'dlg-actions' }, h('button', { class: 'btn-ghost', type: 'button', 'data-autofocus': true, onclick: () => d.close() }, 'Fechar'))),
    });
  }

  /**
   * Asks, every few seconds, whether the person already entered the code at Microsoft. A lost connection does
   * not end the wait: the code is still valid, so the next round asks again. Answers of the portal do end it.
   */
  function waitForCode(ask, seconds, until, wanted) {
    return new Promise((resolve, reject) => {
      const round = (pause) => setTimeout(async () => {
        if (!wanted()) return;
        let next = seconds;
        try {
          const answer = await ask();
          if (answer.status === 'authorized') { resolve(answer); return; }
          next = answer.interval || seconds;
        } catch (e) {
          if (e.data || Date.now() > until) { reject(e); return; }
        }
        round(next * 1000);
      }, pause);
      round(seconds * 1000);
    });
  }

  /* ------------------------------------------------------------ assistants (register, connect) */
  /**
   * The body of an assistant, one step at a time. A step takes the place of the one before and the
   * keyboard goes with it: to what the person does next (data-autofocus) or to the step itself, unless
   * the focus is on something of the dialog that stayed, such as the button that closes it. What
   * `saying` holds is read aloud.
   */
  function assistant(d, body) {
    const status = h('p', { class: 'sr', role: 'status' });
    d.el.append(status);
    body.setAttribute('tabindex', '-1');
    const say = (text) => { if (status.textContent !== text) status.textContent = text; };
    const show = (saying, ...nodes) => {
      const had = document.activeElement;
      body.replaceChildren(...nodes.flat().filter(Boolean));
      say(saying ? t(saying) : '');
      if (body.isConnected && (!had || had === document.body || had === d.el || had === body || !had.isConnected)) focusInto(body);
    };
    return { say, show };
  }

  /** The steps of a connection: each state is drawn and also said in words, and the bar tells how far it went. */
  const STATE = { wait: 'Aguardando', run: 'Em andamento', done: 'Concluído', warn: 'Concluído com aviso', err: 'Falhou' };
  function stepList(steps, flow, titleId) {
    const list = h('ol', { class: 'prov' });
    const rows = (steps || []).map((s) => {
      const li = h('li', { class: 'wait' }, h('span', { class: 'st' }), h('div', null, h('b', null, s.label), h('span', { class: 'sr' }, STATE.wait), h('small', null)));
      list.append(li);
      return li;
    });
    const bar = h('div', { class: 'prov-bar', role: 'progressbar', 'aria-labelledby': titleId, 'aria-valuemin': '0', 'aria-valuemax': String(rows.length), 'aria-valuenow': '0' }, h('i'));
    const mark = (i, state, detail) => {
      const li = rows[i];
      if (!li) return;
      li.className = state;
      li.querySelector('.sr').textContent = t(STATE[state]);
      if (detail !== undefined) li.querySelector('small').textContent = t(detail);
      flow.say(`${li.querySelector('b').textContent}: ${t(STATE[state])}${detail ? '. ' + t(detail) : ''}`);
    };
    const advance = (done, total) => {
      bar.firstChild.style.width = Math.round((100 * done) / total) + '%';
      bar.setAttribute('aria-valuemax', String(total));
      bar.setAttribute('aria-valuenow', String(done));
    };
    return { list, bar, mark, advance };
  }

  /** The field where an address is pasted, and the place that says what was wrong with it. */
  function pasteRow(send, classes = '') {
    const problem = h('p', { class: 'si-note danger', role: 'alert', id: 'j365-paste-problem' });
    const field = h('input', { type: 'url', class: classes, placeholder: 'http://localhost/?code=…', 'aria-label': 'Endereço de retorno', 'aria-describedby': problem.id, spellcheck: 'false' });
    const go = h('button', { class: 'btn-solid', type: 'button' }, 'Continuar');
    go.addEventListener('click', async () => {
      go.disabled = true;
      problem.textContent = '';
      field.removeAttribute('aria-invalid');
      try { await send(field.value); } catch (e) {
        if (!go.isConnected) return; // the assistant went on to another step
        problem.textContent = e.message;
        field.setAttribute('aria-invalid', 'true');
        go.disabled = false;
        field.focus();
      }
    });
    return [h('div', { class: 'paste-row' }, field, go), problem];
  }

  /* ------------------------------------------------------------ in-portal registration */
  function openSetup() {
    const body = h('div', { class: 'setup' });
    const d = dialog({ title: CFG.configured ? 'Atualizar o aplicativo' : 'Registrar o Tenant Jornada365', body, wide: true, cls: 'setup-dlg', onClose: () => { stopped = true; } });
    const flow = assistant(d, body);
    let stopped = false;
    let gen = 0; // each sign-in attempt invalidates the previous polling loop

    const intro = () => h('div', { class: 'setup-intro' },
      h('div', { class: 'setup-app' }, CFG.iconUrl ? h('img', { src: CFG.iconUrl, alt: '' }) : svg(cloudSvg('jsetup')), h('div', null, h('b', null, raw(APP)), h('small', null, 'Aplicativo multi-tenant com certificado'))),
      h('p', null, 'Entre com um ', h('strong', null, 'Global Administrator do tenant da Jornada 365'), '. O portal cria o aplicativo, envia o logo e o certificado, concede as permissões e já entra — sem script e sem client secret.'));

    function startDevice() {
      const my = ++gen;
      flow.show('Gerando o código de entrada…', intro(), h('div', { class: 'setup-wait' }, h('span', { class: 'spinner' }), 'Gerando o código de entrada…'));
      wpApi('bootstrap/start', { method: 'device' }).then((r) => {
        if (stopped || my !== gen) return;
        const code = h('div', { class: 'devcode', 'aria-label': r.userCode }, ...[...r.userCode].map((c) => h('span', null, raw(c))));
        const copyBtn = h('button', { class: 'btn-ghost', type: 'button', onclick: () => copyText(r.userCode, copyBtn) }, ic('copy'), 'Copiar código');
        const open = h('a', { class: 'btn-solid', 'data-autofocus': true, href: r.verificationUri, target: '_blank', rel: 'noopener', onclick: (e) => { e.preventDefault(); copyText(r.userCode); window.open(r.verificationUri, 'j365ms', 'noopener,width=520,height=760'); } }, h('span', { class: 'ms-mark', html: MS_LOGO }), 'Abrir a página da Microsoft', ic('ext'));
        const left = h('span', { class: 'muted small' });
        const until = Date.now() + r.expiresIn * 1000;
        const tick = setInterval(() => { const s = Math.max(0, Math.round((until - Date.now()) / 1000)); left.textContent = t('O código expira em {s}', { s: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }); if (!s || stopped || my !== gen) clearInterval(tick); }, 1000);
        flow.show('Aguardando você entrar na Microsoft…', intro(),
          h('ol', { class: 'setup-steps' },
            h('li', null, 'Clique em ', h('strong', null, 'Abrir a página da Microsoft'), ' (o código já vai copiado).'),
            h('li', null, 'Cole o código, entre com a conta de Global Administrator e aceite as permissões do ', h('em', null, raw('Microsoft Graph Command Line Tools')), '.'),
            h('li', null, 'Volte para esta janela — o resto é automático.')),
          code,
          h('div', { class: 'setup-actions' }, open, copyBtn),
          h('div', { class: 'setup-wait' }, h('span', { class: 'radar' }), h('span', null, 'Aguardando você entrar na Microsoft…'), left),
          h('p', { class: 'fine' }, raw('Microsoft Graph Command Line Tools'), ' ', 'é o cliente oficial usado pelo Connect-MgGraph. A autorização vale só para esta configuração e é descartada no final.'),
          h('button', { class: 'linkish', type: 'button', onclick: () => { clearInterval(tick); startBrowser(); } }, 'A entrada por código está bloqueada no seu tenant? Entrar pelo navegador'));
        const ask = () => J.withDeadline(45000, null, () => wpApi('bootstrap/poll'), new Error(t('O servidor demorou para responder. Tente novamente.')));
        waitForCode(ask, r.interval, until, () => !stopped && my === gen)
          .then((auth) => { if (!stopped && my === gen) provision(auth); }, (e) => { if (!stopped && my === gen) failBox(e.message, startDevice); }).finally(() => clearInterval(tick));
      }).catch((e) => { if (!stopped && my === gen) failBox(e.message, startDevice); });
    }

    function startBrowser() {
      const my = ++gen;
      flow.show('Preparando…', intro(), h('div', { class: 'setup-wait' }, h('span', { class: 'spinner' }), 'Preparando…'));
      wpApi('bootstrap/start', { method: 'browser' }).then((r) => {
        if (stopped || my !== gen) return;
        flow.show('', intro(),
          h('ol', { class: 'setup-steps' },
            h('li', null, h('a', { href: r.authorizeUrl, 'data-autofocus': true, target: '_blank', rel: 'noopener' }, 'Abrir a Microsoft em uma nova aba'), ' e entre com a conta de Global Administrator.'),
            h('li', null, 'No final, a aba mostrará uma página que não abre (http://localhost…). Isso é esperado.'),
            h('li', null, 'Copie o endereço completo da barra do navegador e cole abaixo.')),
          ...pasteRow(async (url) => provision(await wpApi('bootstrap/code', { url }))),
          h('button', { class: 'linkish', type: 'button', onclick: startDevice }, 'Voltar para a entrada por código'));
      }).catch((e) => { if (!stopped && my === gen) failBox(e.message, startBrowser); });
    }

    function failBox(message, retry) {
      flow.show('', intro(), h('div', { class: 'note danger', role: 'alert' }, message), h('div', { class: 'setup-actions' }, h('button', { class: 'btn-solid', type: 'button', 'data-autofocus': true, onclick: retry }, 'Tentar novamente'), h('button', { class: 'btn-ghost', type: 'button', onclick: startBrowser }, 'Entrar pelo navegador')));
    }

    function provision(auth) {
      ++gen;
      const steps = stepList(auth.steps, flow, d.el.getAttribute('aria-labelledby'));
      const who = h('div', { class: 'who' }, ic('check'), h('span', null, 'Conectado como ', h('strong', null, raw(auth.upn || '')), ' · ', h('code', null, raw(auth.tenant || ''))));
      flow.show('', who, steps.bar, steps.list);
      let index = auth.next || 0;
      const run = async () => {
        if (stopped) return;
        steps.mark(index, 'run');
        try {
          const r = await wpApi('bootstrap/step');
          if (r.done && r.step === undefined) { finish(r); return; }
          if (!r.advanced) { steps.mark(r.index, 'run', r.detail); setTimeout(run, r.retryAfter || 3000); return; }
          steps.mark(r.index, r.warning ? 'warn' : 'done', r.warning || r.detail);
          index = r.index + 1;
          steps.advance(index, r.total);
          if (r.done) finish(r); else setTimeout(run, 250);
        } catch (e) {
          steps.mark(index, 'err', e.message);
          const again = h('div', { class: 'setup-actions' },
            h('button', { class: 'btn-solid', type: 'button', onclick: () => { again.remove(); focusInto(body); run(); } }, 'Tentar este passo novamente'),
            h('button', { class: 'btn-ghost', type: 'button', onclick: async () => { await wpApi('bootstrap/cancel').catch(() => {}); d.close(); } }, 'Cancelar'));
          body.append(again);
        }
      };
      run();
    }

    function finish(r) {
      const login = r.loginUrl || CFG.loginUrl;
      const secs = h('b', null, raw('5'));
      flow.show('Tudo pronto!', h('div', { class: 'setup-done' },
        h('div', { class: 'burst' }, ic('check', 'ico big'), ...Array.from({ length: 10 }, (_, i) => h('i', { style: `--i:${i}` }))),
        h('h3', null, 'Tudo pronto!'),
        h('p', null, h('strong', null, raw(APP)), ' ', 'foi registrado e aprovado no seu tenant. Agora qualquer empresa pode entrar e aprovar o aplicativo no próprio tenant.'),
        h('div', { class: 'setup-actions' }, h('a', { class: 'btn-solid', 'data-autofocus': true, href: login }, 'Entrar agora'), h('span', { class: 'muted small' }, 'Entrando automaticamente em', ' ', secs, raw(' s')))));
      let s = 5;
      const timer = setInterval(() => {
        if (stopped) { clearInterval(timer); return; } // the dialog was closed: nobody is taken anywhere
        s--; secs.textContent = String(s);
        if (s <= 0) { clearInterval(timer); location.href = login; }
      }, 1000);
    }

    startDevice();
  }

  /* ------------------------------------------------------------ per-tenant sign-in */
  const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
  /** Link an administrator opens to connect (or update) the tenant's app. */
  function connectLink(tenantId, domain) {
    const link = new URL(CFG.loginUrl || location.href, location.href);
    link.hash = '';
    for (const name of ['signin', 'login_hint', 't', 'd']) link.searchParams.delete(name);
    link.searchParams.set('connect', '1');
    if (tenantId) link.searchParams.set('t', tenantId); else if (domain) link.searchParams.set('d', domain);
    return link.href;
  }
  /** Public auth endpoints answer { ok:false, message } instead of throwing: make failures errors. */
  async function call(path, body) {
    const r = await AUTH.post(path, body);
    if (!r.ok) { const e = new Error(t(r.message || 'Não foi possível concluir. Tente novamente.')); e.data = r; throw e; }
    return r;
  }

  function openSignIn(opts = {}) { entryFocus?.(opts); }

  function signInForm(body) {
    let mem = AUTH.memory();
    const email = h('input', { type: 'email', class: 'j365-input', name: 'email', autocomplete: 'username', inputmode: 'email', autocapitalize: 'none', spellcheck: 'false', required: true, placeholder: 'nome@empresa.com', 'aria-describedby': 'entry-hint entry-feedback' });
    email.value = mem.email || '';
    const go = h('button', { class: 'btn-solid si-go', type: 'submit' },
      h('span', { class: 'ms-mark', html: MS_LOGO }), h('span', null, raw(COMPANY?.label || t('Continuar com a Microsoft'))));
    const note = h('p', { class: 'si-note', id: 'entry-feedback', role: 'status', 'aria-live': 'polite' });
    const form = h('form', { class: 'si-form', novalidate: true }, COMPANY ? null : h('label', { class: 'si-label' }, 'E-mail corporativo', h('span', { class: 'si-field' }, ic('mail'), email)), go);
    const focusEntry = (opts = {}) => {
      if (!form.isConnected) { body.querySelector('button')?.focus(); return; }
      if (!COMPANY && opts.email) email.value = opts.email;
      (COMPANY ? go : email).focus();
    };
    const show = () => {
      go.disabled = false; email.readOnly = false;
      email.removeAttribute('aria-invalid');
      note.className = 'si-note'; note.textContent = '';
      const forget = !COMPANY && mem.email && AUTH.forgetHint ? h('button', {
        type: 'button', class: 'forget-hint', onclick: () => {
          AUTH.forgetHint();
          mem = { tenants: {} };
          email.value = '';
          show();
          email.focus();
        },
      }, 'Esquecer os dados de entrada neste navegador') : null;
      body.replaceChildren(h('p', { id: 'entry-hint', class: 'lead-sm' }, COMPANY ? 'Continue com a conta corporativa da sua organização.' : 'Informe seu e-mail de trabalho para localizar a sua organização.'),
        form, note, ...(forget ? [forget] : []), h('p', { class: 'fine si-fine' }, ic('shield'), 'Sua senha é solicitada apenas na página da Microsoft.'));
    };
    function showUnconnected(r) {
      const roles = CFG.spa?.connectRoles || [];
      const copy = h('button', { class: 'btn-ghost', type: 'button', onclick: () => copyText(connectLink(r.tenantId), copy) }, ic('copy'), 'Copiar link para o administrador');
      const heading = h('strong', { tabindex: '-1' }, t('O tenant {s} ainda não está conectado ao portal.', { s: r.domain || r.tenantId }));
      const previous = mem.tenants?.[r.tenantId]?.clientId;
      body.replaceChildren(h('div', { class: 'nc' },
        h('div', { class: 'nc-head' }, h('span', { class: 'nc-ic' }, ic('shield')), h('div', null, heading,
          h('p', null, 'Um administrador precisa conectar esta organização ao portal. Você pode enviar o link abaixo.'))),
        h('div', { class: 'nc-actions' }, copy, h('button', { class: 'btn-ghost', type: 'button', onclick: () => openConnect({ tenantId: r.tenantId, domain: r.domain, loginHint: r.loginHint }) }, 'Conectar como administrador')),
        previous ? h('button', { class: 'linkish', type: 'button', onclick: () => { show(); void submit({ ...r, ok: true, connected: true, clientId: previous }); } }, 'Entrar com o aplicativo já usado neste navegador') : null,
        roles.length ? h('div', { class: 'role-chips' }, h('span', { class: 'muted small' }, 'Quem pode conectar:'), ...roles.map(x => h('span', { class: 'role-chip' }, raw(x)))) : null,
        h('button', { class: 'linkish', type: 'button', onclick: () => { show(); focusEntry(); } }, COMPANY ? 'Voltar' : 'Usar outro e-mail')));
      heading.focus();
    }
    async function submit(known) {
      if (go.disabled) return;
      go.disabled = true; email.readOnly = true;
      note.className = 'si-note'; note.textContent = t(COMPANY ? 'Preparando…' : 'Procurando o seu tenant…');
      try {
        const r = known || await AUTH.post('auth/resolve', { q: COMPANY ? COMPANY.tenantId : email.value.trim() });
        if (!body.isConnected) return;
        if (!r.ok) throw new Error(t(r.message || 'Não foi possível consultar a Microsoft agora. Tente novamente.'));
        if (!r.connected) { showUnconnected(r); return; }
        note.textContent = t('Abrindo a Microsoft…');
        // The browser remembers the e-mail and the organization only after the sign-in succeeded (auth.js).
        await AUTH.signIn({ tenantId: r.tenantId, clientId: r.clientId, loginHint: r.loginHint });
      } catch (e) {
        if (!body.isConnected) return;
        email.readOnly = false; go.disabled = false;
        note.className = 'si-note danger';
        note.textContent = e instanceof TypeError ? t('Não foi possível falar com o portal. Tente novamente.') : e.message;
      }
    }
    form.addEventListener('submit', e => {
      e.preventDefault();
      // The portal finds the organization by the e-mail, and also by its domain or by the ID of the tenant.
      const typed = email.value.trim();
      if (!COMPANY && !(typed && (email.validity?.valid !== false || DOMAIN_RE.test(typed) || GUID_RE.test(typed)))) {
        email.setAttribute('aria-invalid', 'true');
        note.className = 'si-note danger'; note.textContent = t('Informe um e-mail corporativo válido.');
        email.focus(); return;
      }
      email.removeAttribute('aria-invalid');
      void submit();
    });
    email.addEventListener('input', () => {
      email.removeAttribute('aria-invalid');
      if (note.classList.contains('danger')) { note.textContent = ''; note.className = 'si-note'; }
    });
    show();
    return focusEntry;
  }

  /* ------------------------------------------------------------ connect a tenant (the app is created IN it) */
  function openConnect(opts = {}) {
    const body = h('div', { class: 'setup' });
    let stopped = false;
    let gen = 0;
    let finished = false;
    const d = dialog({
      title: opts.update ? 'Atualizar o aplicativo do seu tenant' : 'Conectar o seu tenant',
      body, wide: true, cls: 'setup-dlg',
      onClose: () => { stopped = true; if (!finished) AUTH.post('onboard/cancel').catch(() => {}); },
    });
    const flow = assistant(d, body);
    const roles = (CFG.spa && CFG.spa.connectRoles) || [];

    const intro = () => h('div', { class: 'setup-intro' },
      h('div', { class: 'setup-app' }, CFG.iconUrl ? h('img', { src: CFG.iconUrl, alt: '' }) : svg(cloudSvg('jsetup')),
        h('div', null, h('b', null, raw(APP)), h('small', null, 'Criado no seu tenant · permissões delegadas · sem segredo e sem certificado'))),
      h('p', null, opts.update
        ? 'Entre com um administrador do seu tenant. O portal atualiza as permissões do aplicativo Tenant Jornada365 que já está no tenant.'
        : 'Entre com um administrador do tenant para criar o aplicativo Tenant Jornada365 e revisar as permissões dos módulos habilitados.'));

    function choose() {
      ++gen;
      flow.show('', intro(),
        h('ul', { class: 'cx-list' },
          h('li', null, ic('check'), h('span', null, 'Aplicativo de página única com o endereço de retorno deste portal — sem client secret e sem certificado.')),
          h('li', null, ic('check'), h('span', null, 'O acesso depende dos escopos aprovados, da função da conta e das políticas do tenant.')),
          h('li', null, ic('check'), h('span', null, 'Para desconectar: exclua o aplicativo Tenant Jornada365 no Entra ID.'))),
        h('div', { class: 'role-chips' }, h('span', { class: 'muted small' }, 'Quem pode conectar:'), ...roles.map((x) => h('span', { class: 'role-chip' }, raw(x)))),
        h('details', { class: 'perm-box mini' }, h('summary', null, ic('lock'), h('span', null, 'Ver as permissões que serão aprovadas')), h('div', { class: 'perm-body' }, permissionsPanel())),
        h('div', { class: 'setup-actions' },
          h('button', { class: 'btn-solid', type: 'button', onclick: startDevice }, 'Conectar com o código da Microsoft'),
          h('button', { class: 'btn-ghost', type: 'button', onclick: startBrowser }, 'Entrar pelo navegador')),
        h('button', { class: 'linkish', type: 'button', onclick: manual }, 'Prefiro criar o aplicativo manualmente no Entra ID'));
    }

    function startDevice() {
      const my = ++gen;
      flow.show('Gerando o código de entrada…', intro(), h('div', { class: 'setup-wait' }, h('span', { class: 'spinner' }), 'Gerando o código de entrada…'));
      call('onboard/start', { method: 'device' }).then((r) => {
        if (stopped || my !== gen) return;
        const code = h('div', { class: 'devcode', 'aria-label': r.userCode }, ...[...r.userCode].map((c) => h('span', null, raw(c))));
        const copyBtn = h('button', { class: 'btn-ghost', type: 'button', onclick: () => copyText(r.userCode, copyBtn) }, ic('copy'), 'Copiar código');
        const open = h('a', { class: 'btn-solid', 'data-autofocus': true, href: r.verificationUri, target: '_blank', rel: 'noopener', onclick: (e) => { e.preventDefault(); copyText(r.userCode); window.open(r.verificationUri, 'j365ms', 'noopener,width=520,height=760'); } }, h('span', { class: 'ms-mark', html: MS_LOGO }), h('span', null, 'Abrir a página da Microsoft'));
        const left = h('span', { class: 'muted small' });
        const until = Date.now() + r.expiresIn * 1000;
        const tick = setInterval(() => { const sec = Math.max(0, Math.round((until - Date.now()) / 1000)); left.textContent = t('O código expira em {s}', { s: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` }); if (!sec || stopped || my !== gen) clearInterval(tick); }, 1000);
        flow.show('Aguardando você entrar na Microsoft…', intro(),
          h('ol', { class: 'setup-steps' },
            h('li', null, 'Clique em ', h('strong', null, 'Abrir a página da Microsoft'), ' (o código já vai copiado).'),
            h('li', null, 'Cole o código, entre com a sua conta de administrador e aceite as permissões do ', h('em', null, raw('Microsoft Graph Command Line Tools')), '.'),
            h('li', null, 'Volte para esta janela — o resto é automático.')),
          code,
          h('div', { class: 'setup-actions' }, open, copyBtn),
          h('div', { class: 'setup-wait' }, h('span', { class: 'radar' }), h('span', null, 'Aguardando você entrar na Microsoft…'), left),
          h('p', { class: 'fine' }, raw('Microsoft Graph Command Line Tools'), ' ', 'é o aplicativo oficial da Microsoft usado pelo Connect-MgGraph. A autorização serve só para criar o aplicativo no seu tenant e é descartada no final.'),
          h('button', { class: 'linkish', type: 'button', onclick: () => { clearInterval(tick); startBrowser(); } }, 'A entrada por código está bloqueada no seu tenant? Entrar pelo navegador'));
        waitForCode(() => call('onboard/poll'), r.interval, until, () => !stopped && my === gen)
          .then((auth) => { if (!stopped && my === gen) provision(auth); }, (e) => { if (!stopped && my === gen) failBox(e.message, startDevice); }).finally(() => clearInterval(tick));
      }).catch((e) => { if (!stopped && my === gen) failBox(e.message, startDevice); });
    }

    function startBrowser() {
      const my = ++gen;
      flow.show('Preparando…', intro(), h('div', { class: 'setup-wait' }, h('span', { class: 'spinner' }), 'Preparando…'));
      call('onboard/start', { method: 'browser' }).then((r) => {
        if (stopped || my !== gen) return;
        // After too many addresses that Microsoft refused the portal forgets the attempt: it starts again.
        const send = async (url) => {
          try { provision(await call('onboard/code', { url })); }
          catch (e) { if (!e.data || e.data.code !== 'none') throw e; failBox(e.message, startBrowser); }
        };
        flow.show('', intro(),
          h('ol', { class: 'setup-steps' },
            h('li', null, h('a', { href: r.authorizeUrl, 'data-autofocus': true, target: '_blank', rel: 'noopener' }, 'Abrir a Microsoft em uma nova aba'), ' e entre com a sua conta de administrador.'),
            h('li', null, 'No final, a aba mostrará uma página que não abre (http://localhost…). Isso é esperado.'),
            h('li', null, 'Copie o endereço completo da barra do navegador e cole abaixo.')),
          ...pasteRow(send, 'j365-input'),
          h('button', { class: 'linkish', type: 'button', onclick: startDevice }, 'Voltar para a entrada por código'));
      }).catch((e) => { if (!stopped && my === gen) failBox(e.message, startBrowser); });
    }

    function manual() {
      ++gen;
      const uri = (CFG.spa && CFG.spa.redirectUri) || '';
      const problem = h('p', { class: 'si-note danger', role: 'alert', id: 'j365-manual-problem' });
      const ten = h('input', { type: 'text', class: 'j365-input', placeholder: 'empresa.com ou ID do tenant', 'aria-label': 'Domínio ou ID do tenant', spellcheck: 'false' });
      ten.value = COMPANY ? COMPANY.tenantId : opts.domain || opts.tenantId || '';
      ten.readOnly = !!COMPANY;
      const cid = h('input', { type: 'text', class: 'j365-input mono', placeholder: '00000000-0000-0000-0000-000000000000', 'aria-label': 'ID do aplicativo (cliente)', 'aria-describedby': problem.id, spellcheck: 'false' });
      (ten.value ? cid : ten).setAttribute('data-autofocus', '');
      const go = h('button', { class: 'btn-solid', type: 'button' }, 'Entrar e aprovar');
      const copyUri = h('button', { class: 'btn-ghost sm', type: 'button', onclick: () => copyText(uri, copyUri) }, ic('copy'), 'Copiar');
      go.addEventListener('click', async () => {
        const c = cid.value.trim().toLowerCase();
        problem.textContent = '';
        cid.removeAttribute('aria-invalid');
        if (!GUID_RE.test(c)) {
          problem.textContent = t('Cole o ID do aplicativo (cliente) — formato 00000000-0000-0000-0000-000000000000.');
          cid.setAttribute('aria-invalid', 'true');
          cid.focus();
          return;
        }
        go.disabled = true;
        try {
          const r = await call('auth/resolve', { q: ten.value || opts.loginHint || '' });
          await AUTH.signIn({ tenantId: r.tenantId, clientId: c, loginHint: r.loginHint || opts.loginHint || '', prompt: 'consent' });
        } catch (e) {
          if (!go.isConnected) return;
          problem.textContent = e.message;
          go.disabled = false;
          go.focus();
        }
      });
      flow.show('', intro(),
        h('ol', { class: 'setup-steps' },
          h('li', null, 'Entra admin center → Registros de aplicativo → Novo registro. Nome: ', h('strong', null, raw(APP)), '. Tipo de conta: somente este diretório organizacional.'),
          h('li', null, 'URI de redirecionamento: plataforma ', h('strong', null, 'Aplicativo de página única (SPA)'), ': ', h('code', { class: 'uri' }, raw(uri)), ' ', copyUri),
          h('li', null, 'Clique em Registrar e copie o ID do aplicativo (cliente). Não crie segredo nem certificado.'),
          h('li', null, 'Cole abaixo e clique em Entrar e aprovar. Na tela da Microsoft, marque "Consentir em nome da sua organização" e aceite.')),
        h('div', { class: 'paste-row two' }, ten, cid, go),
        problem,
        h('p', { class: 'fine' }, 'As permissões do Microsoft Graph são pedidas no próprio login (consentimento dinâmico) — não é preciso adicioná-las no registro. Quem aprova precisa de uma destas funções: ', raw(roles.join(', ')), '.'),
        CFG.spa?.exoScopes?.length ? h('p', { class: 'fine' }, 'O arquivamento de caixas de correio usa uma permissão do Exchange Online, que esta tela não pede. Para usá-lo, entre no portal depois e escolha Atualizar o aplicativo.') : null,
        h('button', { class: 'linkish', type: 'button', onclick: choose }, 'Voltar'));
    }

    function failBox(message, retry) {
      flow.show('', intro(), h('div', { class: 'note danger', role: 'alert' }, message),
        h('div', { class: 'setup-actions' }, h('button', { class: 'btn-solid', type: 'button', 'data-autofocus': true, onclick: retry }, 'Tentar novamente'), h('button', { class: 'btn-ghost', type: 'button', onclick: choose }, 'Outras formas de conectar')));
    }

    function provision(auth) {
      ++gen;
      const steps = stepList(auth.steps, flow, d.el.getAttribute('aria-labelledby'));
      const who = h('div', { class: 'who' }, ic('check'), h('span', null, 'Conectado como ', h('strong', null, raw(auth.upn || '')), ' · ', h('code', null, raw(auth.tenant || ''))));
      flow.show('', who, steps.bar, steps.list);
      const my = gen;
      let index = auth.next || 0;
      const run = async () => {
        if (stopped || my !== gen) return;
        steps.mark(index, 'run');
        try {
          const r = await call('onboard/step');
          if (stopped || my !== gen) return;
          if (r.done && r.step === undefined) { finish(r); return; }
          if (!r.advanced) { steps.mark(r.index, 'run', r.detail); setTimeout(run, r.retryAfter || 3000); return; }
          steps.mark(r.index, r.warning ? 'warn' : 'done', r.warning || r.detail);
          index = r.index + 1;
          steps.advance(index, r.total);
          if (r.done) finish(r); else setTimeout(run, 250);
        } catch (e) {
          if (stopped || my !== gen) return;
          steps.mark(index, 'err', e.message);
          const again = h('div', { class: 'setup-actions' },
            h('button', { class: 'btn-solid', type: 'button', onclick: () => { again.remove(); focusInto(body); run(); } }, 'Tentar este passo novamente'),
            h('button', { class: 'btn-ghost', type: 'button', onclick: choose }, 'Recomeçar'));
          body.append(again);
        }
      };
      run();
    }

    function finish(r) {
      finished = true;
      const secs = h('b', null, raw('4'));
      const countdown = h('span', { class: 'muted small' }, 'Entrando automaticamente em', ' ', secs, raw(' s'));
      const problem = h('p', { class: 'si-note danger', role: 'alert' });
      let leaving = false;
      // The connection is done. What can still fail is the way to Microsoft: the button tries it again.
      const enter = () => {
        if (leaving) return;
        leaving = true;
        clearInterval(timer);
        countdown.hidden = true;
        problem.textContent = '';
        AUTH.signIn({ tenantId: r.tenantId, clientId: r.clientId, loginHint: r.loginHint }).catch((e) => { leaving = false; problem.textContent = e.message; });
      };
      flow.show(opts.update ? 'Aplicativo atualizado!' : 'Tenant conectado!', h('div', { class: 'setup-done' },
        h('div', { class: 'burst' }, ic('check', 'ico big'), ...Array.from({ length: 10 }, (_, i) => h('i', { style: `--i:${i}` }))),
        h('h3', null, opts.update ? 'Aplicativo atualizado!' : 'Tenant conectado!'),
        h('p', null, h('strong', null, raw(APP)), ' ', opts.update ? 'foi atualizado no seu tenant. Entre de novo para usar as novas permissões.' : 'foi criado no seu tenant, com as permissões aprovadas. Agora é só entrar.'),
        h('div', { class: 'setup-actions' }, h('button', { class: 'btn-solid', type: 'button', 'data-autofocus': true, onclick: enter }, 'Entrar agora'), countdown),
        problem));
      let n = 4;
      const timer = setInterval(() => {
        if (stopped) { clearInterval(timer); return; } // the dialog was closed: nobody is taken anywhere
        n--; secs.textContent = String(n);
        if (n <= 0) enter();
      }, 1000);
    }

    choose();
  }

  /* ------------------------------------------------------------ render */
  /**
   * Draws the public home. `message` says why a session ended: only a reason the portal knows is
   * shown (J.notice), in its own fixed words; a text that came from anywhere else never is.
   */
  function render(root, message) {
    const reason = notice(message);
    root.innerHTML = '';
    root.className = 'j365tp lx-root';
    headerObserver?.disconnect();
    entryFocus = null;
    const navBar = nav();
    const page = h('div', { class: 'lx' }, h('a', { class: 'entry-skip', href: '#main-public' }, 'Pular para o conteúdo'), navBar,
      h('main', { id: 'main-public', tabindex: '-1' }, hero(reason), steps(), bento(), trust(),
        h('section', { class: 'lx-section narrow', id: 'faq' }, h('div', { class: 'faq-grid' }, h('div', { class: 'faq-side' }, adminCard(), creatorCard()), faq()))), footer());
    root.append(page);
    // A shortcut to a specific report may have been hidden by a previous search.
    const search = page.querySelector('.catalog-search input');
    for (const link of page.querySelectorAll('.entry-topics a')) link.addEventListener('click', () => {
      search.dispatchEvent(new Event('reset-catalog'));
    });
    pageTitle('');
    if (reason) window.scrollTo(0, 0); // the reason is at the top of the page
    if ('IntersectionObserver' in window) {
      const ctas = [...page.querySelectorAll('.hero-cta, .foot-cta')];
      const seen = new Set(ctas);
      headerObserver = new IntersectionObserver(entries => {
        for (const e of entries) { if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); }
        navBar.classList.toggle('show-cta', !seen.size);
      }, { rootMargin: '-64px 0px 0px 0px' });
      ctas.forEach(el => headerObserver.observe(el));
    } else navBar.classList.add('show-cta');
    const target = document.getElementById(location.hash.slice(1));
    if (target && page.contains(target)) requestAnimationFrame(() => target.scrollIntoView());
    if (CFG.setup && CFG.setup.can && (CFG.setup.autoOpen || location.hash === '#setup')) setTimeout(openSetup, 400);
    if (PER) {
      const q = new URLSearchParams(location.search);
      // Keep a hint long enough to prefill the form, but not in the history
      // entry that people copy and share. Other parameters and fragments survive.
      if (q.has('login_hint')) {
        try {
          const clean = new URL(location.href);
          clean.searchParams.delete('login_hint');
          history.replaceState(history.state, '', clean.href);
        } catch (e) { /* A restricted browser may deny the history API. */ }
      }
      const tid = GUID_RE.test(q.get('t') || '') ? q.get('t') : '';
      const dom = /^[a-z0-9.-]{3,253}$/i.test(q.get('d') || '') ? q.get('d') : '';
      if (q.get('connect') === '1') setTimeout(() => openConnect({ tenantId: tid, domain: dom }), 400);
      else if (q.get('signin') === '1') setTimeout(() => openSignIn({ email: q.get('login_hint') || tid }), 400);
    }
  }

  window.J365Landing = { render, openSetup, creatorChip, openSignIn: PER ? openSignIn : null, openConnect: PER ? openConnect : null };

  /* A visitor's page brings no portal.js: the public home draws itself. A signed-in page is drawn by the portal. */
  const home = document.getElementById('j365tp-app');
  if (home && !CFG.authenticated && home.getAttribute('data-authenticated') === '0') {
    // Nobody is signed in at this page: tokens that an ended session left in the tab go now. A sign-in
    // on its way to Microsoft is kept.
    AUTH?.clear?.(true);
    whenReady(() => render(home, ''));
  }
})();
