/* Tenant Jornada365 — the signed-in portal (vanilla JS, no build step): session, navigation, reports, tables and the workbook.
   Requires core.js and landing.js. The screens come from views/*.js, which run before this file and are installed at its end. */
(function () {
  'use strict';
  const J = window.J365;
  const root = document.getElementById('j365tp-app');
  if (!J || !root) return;
  const { CFG, t, h, raw, svg, fmtDate, fmtDay, num, sleep, api, logo, themeToggle, langSwitch, toast, quoteCsvField, breathe, withDeadline, waitFor } = J;
  const APP = CFG.appName || 'Tenant Jornada365';

  const yesNo = (v) => (v === null || v === undefined ? '—' : v ? t('Sim') : t('Não'));
  /* Products with a limited number of licenses assigned to people: the totals count them (Sku_Catalog::SEAT_KINDS). */
  const seatKind = (l) => l.seat ?? ['paid', 'trial', 'dev'].includes(l.kind || 'paid');
  const holdsSeat = (r) => !!(r.seatLicense ?? r.paidLicense);
  const badge = (text, cls) => h('span', { class: 'badge ' + (cls || '') }, text);
  /** append() that leaves out what does not exist: the browser would write the word "null". */
  const put = (box, ...nodes) => box.append(...nodes.filter((n) => n !== null && n !== undefined && n !== false));
  const meter = (pct, cls = '') => h('span', { class: 'meter ' + cls, title: pct + '%' }, h('i', { style: `width:${Math.max(0, Math.min(100, +pct || 0))}%` }), h('b', null, raw(num(pct) + '%')));
  /* "Inativo 120d · Convidado" → translated parts. */
  const reason = (txt) => String(txt || '').split(' · ').map((x) => { const m = x.match(/^Inativo (\d+)d$/); return m ? t('Inativo {n}d', { n: m[1] }) : t(x); }).join(' · ');
  const bool = (v, okTrue = true) => v === null || v === undefined ? badge('—') : v ? badge('Sim', okTrue ? 'ok' : 'danger') : badge('Não', okTrue ? 'danger' : 'ok');
  const list = (arr, max = 3, show = (x) => t(String(x))) => { arr = arr || []; if (!arr.length) return '—'; const s = arr.slice(0, max).map(show).join(', '); return arr.length > max ? s + ` (+${arr.length - max})` : s; };
  /** Data that belongs to the tenant is shown as it is, even when it matches a UI translation. */
  const own = (v) => raw((Array.isArray(v) ? v.join(', ') : String(v ?? '')) || '—');
  /** "Grupo: Finance": the label belongs to the portal and the name to the organization. */
  const labelled = (s) => { const at = s.indexOf(': '); return at < 0 ? t(s) : t(s.slice(0, at + 1)) + ' ' + s.slice(at + 2); };
  const alert = (msg) => toast(t(String(msg)), 'danger', 6000);
  /** 1536 → "1,5 KB" (binary units, like the Microsoft admin centers). */
  const byteFormats = new Map();
  const bytes = (n) => {
    n = +n || 0;
    if (n <= 0) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    const digits = i >= 3 ? 1 : 0;
    const locale = CFG.intl || 'pt-BR', key = locale + digits;
    if (!byteFormats.has(key)) byteFormats.set(key, new Intl.NumberFormat(locale, { maximumFractionDigits: digits }));
    return byteFormats.get(key).format(n / 1024 ** i) + ' ' + u[i];
  };

  /* Friendly names for authentication methods: registration report (userRegistrationDetails) and
     Authentication Methods Policy ids. Unknown ids are shown as they come. */
  const METHOD = {
    email: 'E-mail (código)', mobilePhone: 'Celular (SMS/voz)', officePhone: 'Telefone comercial', alternateMobilePhone: 'Celular alternativo', securityQuestion: 'Perguntas de segurança',
    appNotification: 'Notificação do Authenticator', appCode: 'Código do Authenticator', appPassword: 'Senha de aplicativo',
    microsoftAuthenticatorPush: 'Microsoft Authenticator (notificação)', microsoftAuthenticatorPasswordless: 'Microsoft Authenticator (sem senha)',
    softwareOneTimePasscode: 'Código OATH de software', softwareOneTimePassCode: 'Código OATH de software', hardwareOneTimePasscode: 'Token OATH de hardware',
    fido2: 'Chave de segurança FIDO2', fido2SecurityKey: 'Chave de segurança FIDO2', passKeyDeviceBound: 'Chave de acesso (passkey)', passKeyDeviceBoundAuthenticator: 'Passkey no Microsoft Authenticator', passKeyDeviceBoundWindowsHello: 'Passkey no Windows Hello', passKeySynced: 'Passkey sincronizada',
    windowsHelloForBusiness: 'Windows Hello para Empresas', macOsSecureEnclaveKey: 'Platform SSO (macOS)', temporaryAccessPass: 'Temporary Access Pass',
    sms: 'SMS', voiceMobile: 'Chamada para o celular', voiceAlternateMobile: 'Chamada para celular alternativo', voiceOffice: 'Chamada para telefone comercial',
    push: 'Notificação do Authenticator', oath: 'Código OATH', none: 'Nenhum', externalAuthenticationMethod: 'Método externo (EAM)',
    x509Certificate: 'Certificado (CBA)', x509CertificateSingleFactor: 'Certificado (CBA, fator único)', x509CertificateMultiFactor: 'Certificado (CBA, multifator)',
    Fido2: 'Chaves de acesso (FIDO2)', MicrosoftAuthenticator: 'Microsoft Authenticator', Sms: 'SMS', TemporaryAccessPass: 'Temporary Access Pass', SoftwareOath: 'Tokens OATH de software de terceiros',
    HardwareOath: 'Tokens OATH de hardware', Voice: 'Chamada de voz', Email: 'Código por e-mail (OTP)', X509Certificate: 'Autenticação baseada em certificado', QRCodePin: 'Código QR + PIN',
  };
  const methodName = (id) => (id && Object.prototype.hasOwnProperty.call(METHOD, id) ? METHOD[id] : id);

  /* Codes of the invitations and of Identity Protection, in words. An unknown code is shown as it comes. */
  const WORDS = {
    invitation: { Accepted: 'Aceito', PendingAcceptance: 'Pendente' },
    level: { high: 'Alto', medium: 'Médio', low: 'Baixo', hidden: 'Oculto (requer Entra ID P2)', none: 'Nenhum' },
    risk: { atRisk: 'Em risco', confirmedCompromised: 'Comprometimento confirmado', confirmedSafe: 'Confirmado como seguro', remediated: 'Corrigido', dismissed: 'Descartado', none: 'Nenhum' },
    detail: {
      none: 'Sem ação registrada', hidden: 'Oculto (requer Entra ID P2)', adminGeneratedTemporaryPassword: 'Senha temporária gerada pelo administrador', userPerformedSecuredPasswordChange: 'Senha alterada com segurança pelo usuário',
      userPerformedSecuredPasswordReset: 'Senha redefinida com segurança pelo usuário', userChangedPasswordOnPremises: 'Senha alterada no Active Directory', adminConfirmedSigninSafe: 'Login confirmado como seguro pelo administrador',
      aiConfirmedSigninSafe: 'Login considerado seguro pela Microsoft', userPassedMFADrivenByRiskBasedPolicy: 'MFA concluído por exigência da política de risco', adminDismissedAllRiskForUser: 'Risco descartado pelo administrador',
      adminDismissedRiskForSignIn: 'Risco do login descartado pelo administrador', adminConfirmedSigninCompromised: 'Login confirmado como comprometido pelo administrador', adminConfirmedUserCompromised: 'Conta confirmada como comprometida pelo administrador',
      adminConfirmedAccountSafe: 'Conta confirmada como segura pelo administrador', m365DAdminDismissedDetection: 'Detecção descartada no Microsoft Defender XDR',
    },
    detection: {
      adminConfirmedUserCompromised: 'Conta confirmada como comprometida pelo administrador', anomalousToken: 'Token anômalo', anomalousUserActivity: 'Atividade anômala do usuário', anonymizedIPAddress: 'Endereço IP anônimo',
      generic: 'Risco adicional (detalhes com Entra ID P2)', impossibleTravel: 'Viagem impossível', investigationsThreatIntelligence: 'Inteligência contra ameaças do Microsoft Entra', suspiciousSendingPatterns: 'Padrões de envio suspeitos',
      leakedCredentials: 'Credenciais vazadas', maliciousIPAddress: 'Endereço IP mal-intencionado', malwareInfectedIPAddress: 'Endereço IP vinculado a malware', mcasSuspiciousInboxManipulationRules: 'Regras suspeitas na caixa de entrada',
      newCountry: 'Novo país', passwordSpray: 'Pulverização de senhas', riskyIPAddress: 'Endereço IP arriscado', suspiciousAPITraffic: 'Tráfego de API suspeito', suspiciousBrowser: 'Navegador suspeito',
      suspiciousInboxForwarding: 'Encaminhamento suspeito de e-mails', suspiciousIPAddress: 'Endereço IP suspeito', tokenIssuerAnomaly: 'Anomalia do emissor do token', unfamiliarFeatures: 'Propriedades de login desconhecidas', unlikelyTravel: 'Viagem atípica',
    },
    timing: { realtime: 'Em tempo real', nearRealtime: 'Quase em tempo real', offline: 'Offline', notDefined: '' },
  };
  const word = (kind, code) => t((Object.prototype.hasOwnProperty.call(WORDS[kind], code || '') ? WORDS[kind][code] : code) || '—');
  const LEVELS = ['none', 'hidden', 'low', 'medium', 'high'];
  /** A column that shows, searches and exports the word of a code. */
  const wordColumn = (key, label, kind, tone, more) => Object.assign({ key, label, render: (r) => (tone ? badge(raw(word(kind, r[key])), tone(r)) : raw(word(kind, r[key]))), export: (r) => word(kind, r[key]), sortValue: kind === 'level' ? (r) => LEVELS.indexOf(r[key]) : (r) => word(kind, r[key]) }, more);

  /* Job runner: renew the same job after network interruptions. The result stays on the server until
     this tab confirms that it arrived. */
  const REPORT_WAIT_MS = 15 * 60 * 1000; // without progress: a large tenant can need more in total
  const REPORT_REQUEST_MS = 45 * 1000;
  const RENEW_WAIT_MS = 15 * 1000; // a silent renewal that left for Microsoft is gone well before this
  const REPORT_RESULT_MS = 5 * 60 * 1000;
  const received = new Set(); // jobs already in this tab, while the server deletes its copy
  const transient = (e) => e && !['unauthenticated', 'reauth'].includes(e.message) && (!e.status || [408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524].includes(e.status));

  async function retryJobRequest(send, onRetry, signal, retries) {
    for (let attempt = 0; ; attempt++) {
      try { return await send(); } catch (e) {
        if (signal?.aborted || !transient(e) || attempt >= retries) throw e;
        const delay = Math.max(Math.min(15000, 1500 * 2 ** attempt), (e.retryAfter || 0) * 1000);
        if (delay > REPORT_WAIT_MS) throw e;
        onRetry(Math.ceil(delay / 1000));
        await sleep(delay, signal);
      }
    }
  }

  function runReport(type, params, onProgress, signal) {
    return withDeadline(REPORT_WAIT_MS, signal, async (deadline, restart) => {
      const opts = { signal: deadline, timeout: REPORT_REQUEST_MS };
      const requestId = window.crypto?.randomUUID?.();
      const body = requestId ? { params, request_id: requestId } : { params };
      const start = await retryJobRequest(
        () => api('reports/' + type, { ...opts, method: 'POST', body }),
        (seconds) => onProgress({ message: t('Nova tentativa em {n} s…', { n: seconds }) }),
        deadline, requestId ? 3 : 0
      );
      return followReadJob(start?.job, (j) => { if (j.moved) restart(); onProgress(j); }, opts);
    }, new Error(t('O relatório excedeu o tempo de espera. Gere novamente para tentar.')));
  }

  async function followJob(job, onProgress = () => {}, opts = {}) {
    let idle = 0, seen = null;
    const id = job?.job_id;
    for (;;) {
      if (!id || job?.job_id !== id || !['pending', 'running', 'paused', 'done', 'error'].includes(job.status)) {
        throw new Error(t('O servidor devolveu um estado inválido para o relatório.'));
      }
      // Progress, or a pause that Microsoft Graph asked for: whoever waits can keep waiting.
      const moved = !seen || !!job.advanced || job.progress !== seen.progress || job.status === 'done' || (job.status === 'pending' && job.retryAfter > 0);
      seen = job;
      // A step still running in another request also answers "ask again in 2 s": that is not a pause.
      onProgress({ ...job, moved, ...(job.retryAfter > 0 && job.waitReason ? { resumeAt: Date.now() + job.retryAfter * 1000 } : {}) });
      if (job.status === 'paused') throw Object.assign(new Error(t(job.message)), { checkpoint: true });
      if (job.status === 'error') throw Object.assign(new Error(t(job.message || 'Falha ao gerar relatório.')), { failure: job.failure, ended: true });
      if (job.status === 'done') break;
      if (job.retryAfter > 0) {
        idle = 0;
        await sleep(Math.min(REPORT_WAIT_MS, job.retryAfter * 1000), opts.signal);
      } else if (idle) {
        await sleep(Math.min(5000, 1000 * idle), opts.signal);
      }
      const next = await retryJobRequest(
        () => api('jobs/' + id + '/run', { ...opts, method: 'POST' }),
        (seconds) => onProgress({ ...job, message: t('Nova tentativa em {n} s…', { n: seconds }) }),
        opts.signal, 6
      );
      idle = !next?.advanced && next?.status === job.status && next.progress === job.progress ? idle + 1 : 0;
      job = next;
    }
    onProgress({ ...job, message: t('Recebendo o relatório…') });
    const result = await retryJobRequest(
      // The completed result is already on this server. Exchange is only needed while running the action.
      () => api('jobs/' + id + '/result', { ...opts, exo: false, timeout: REPORT_RESULT_MS }),
      (seconds) => onProgress({ ...job, message: t('A conexão falhou durante a entrega. Nova tentativa em {n} s…', { n: seconds }) }),
      opts.signal, 5
    );
    if (!result || typeof result !== 'object') throw new Error(t('O servidor devolveu um resultado inválido para o relatório.'));
    // It arrived: the server can delete its copy now. If this message is lost, the copy expires on its own.
    received.add(id);
    api('jobs/' + id + '/discard', { method: 'POST', passive: true, timeout: REPORT_REQUEST_MS }).catch(() => {});
    return result;
  }

  // A report view and the activity page can wait for the same result in this tab.
  // Actions use followJob directly and never enter this registry.
  const readJobs = new Map();
  function followReadJob(job, onProgress, opts) {
    const id = job?.job_id;
    if (!id || job.type?.startsWith('act_')) throw new Error(t('Relatório indisponível nesta sessão.'));
    let task = readJobs.get(id);
    if (!task) {
      task = { controller: new AbortController(), listeners: new Set(), last: job };
      readJobs.set(id, task);
      task.promise = followJob(job, (update) => {
        task.last = update;
        for (const listener of task.listeners) listener(update);
      }, { ...opts, reportOnly: true, signal: task.controller.signal }).finally(() => {
        if (readJobs.get(id) === task) readJobs.delete(id);
      });
    }
    task.listeners.add(onProgress);
    onProgress(task.last);
    return waitFor(task.promise, opts.signal).finally(() => {
      task.listeners.delete(onProgress);
      if (!task.listeners.size && opts.signal.aborted && readJobs.get(id) === task) {
        readJobs.delete(id);
        task.controller.abort(opts.signal.reason);
      }
    });
  }

  /* ----------------------------------------------------------- icons */
  const ICONS = {
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.4M12 7.6v.01"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3"/>',
    siren: '<path d="M7 17v-4a5 5 0 0 1 10 0v4"/><path d="M5 17h14v4H5z"/><path d="M12 3v2M4.6 6.6 6 8M19.4 6.6 18 8"/>',
    heart: '<path d="M12 20.5s-8-4.9-8-10.6A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 8 2.6c0 5.7-8 10.6-8 10.6z"/><path d="M7.5 12.5h2.3l1.4-2.6 2 4.6 1.3-2h2"/>',
    home: '<path d="M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.6-3.8 4.6-5.8 8-5.8s6.4 2 8 5.8"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M16.5 6.5l2.5 2.5M14 9l2 2"/>',
    guest: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1.3-3.3 3.8-5 6.5-5s5.2 1.7 6.5 5"/><path d="M17 8h5M19.5 5.5v5"/>',
    crown: '<path d="M4 18h16l1-10-5 4-4-7-4 7-5-4z"/>',
    pulse: '<path d="M3 12h4l2.5-6 4.5 12 2.5-6H21"/>',
    device: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    shield: '<path d="M12 3 4.5 6v6c0 4.4 3.2 8.2 7.5 9 4.3-.8 7.5-4.6 7.5-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    plug: '<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0z"/><path d="M12 16v5"/>',
    gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="m12 18 4-6"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    chart: '<path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1.3-3.3 3.8-5 6.5-5s5.2 1.7 6.5 5"/><circle cx="17" cy="9" r="2.8"/><path d="M16 14.6c2.5.2 4.4 1.9 5.5 4.9"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7 7.5 6 7.5-6"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .7-7.9A6 6 0 0 0 6.2 9.2 4.5 4.5 0 0 0 7 18z"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/>',
    bolt: '<path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12z"/>',
    lock2: '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8.5a3 3 0 0 1 6 0V11"/>',
    archive: '<rect x="3.5" y="4.5" width="17" height="4" rx="1.2"/><path d="M5 8.5V18a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V8.5"/><path d="M10 12.5h4"/>',
    script: '<path d="M8 4.5h10.5V17a2.5 2.5 0 0 1-2.5 2.5H6.5"/><path d="M8 4.5A2.5 2.5 0 0 0 5.5 7v10.5a2 2 0 0 0 4 0V16h9"/><path d="M11 9h5M11 12h4"/>',
    out: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16 6 12l4-4M6 12h11"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    cross: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    laptop: '<rect x="4.5" y="5" width="15" height="10.5" rx="1.5"/><path d="M2.5 19h19"/>',
    server: '<rect x="4" y="3.5" width="16" height="7" rx="1.5"/><rect x="4" y="13.5" width="16" height="7" rx="1.5"/><path d="M8 7h.01M8 17h.01"/>',
    sheet: '<rect x="4" y="3.5" width="16" height="17" rx="2.2"/><path d="M4 9h16M4 14.5h16M10 9v11.5"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.2 3.9M6.4 7.1A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5a9.4 9.4 0 0 0 4.2-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    restart: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/><path d="M12 8v4l2.5 1.5"/>',
    scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M12 7.5l3.5 1.4v2.6c0 2.3-1.5 3.9-3.5 4.6-2-.7-3.5-2.3-3.5-4.6V8.9z"/>',
    shieldUp: '<path d="M12 3 5 6v5.5c0 4.3 3 7.9 7 9.5 4-1.6 7-5.2 7-9.5V6z"/><path d="M12 15.5v-7M9.2 11.2 12 8.5l2.8 2.7"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2a1.5 1.5 0 0 0 1.5 1.3h6.4a1.5 1.5 0 0 0 1.5-1.3L17.5 7"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    layers: '<path d="m12 3.5 9 4.8-9 4.8-9-4.8z"/><path d="m3 12.4 9 4.8 9-4.8"/><path d="m3 16.5 9 4.8 9-4.8"/>',
    checklist: '<rect x="5" y="4" width="14" height="17" rx="2.2"/><path d="M9.5 4V2.8h5V4"/><path d="m8.6 10.2 1.5 1.5 2.6-2.9M15 10.5h1.2M8.6 15.4l1.5 1.5 2.6-2.9M15 15.7h1.2"/>',
  };
  const icon = (name, cls = 'ico') => svg(`<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`);

  /* ----------------------------------------------------------- export */
  // Registries filled while views render: the Excel export reads what the screen shows (KPIs, distributions,
  // highlights, tables) instead of re-implementing each report. WeakMaps: nothing outlives the DOM.
  const KPI_DATA = new WeakMap(), BAR_DATA = new WeakMap(), TABLE_DATA = new WeakMap(), PANEL_META = new WeakMap();
  let xlsxEngine = null;
  function loadXlsx() {
    if (window.J365Xlsx) return Promise.resolve(window.J365Xlsx);
    if (!xlsxEngine) {
      xlsxEngine = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = (CFG.assetsUrl || '') + 'js/xlsx.js?ver=' + encodeURIComponent(CFG.assetVersion || CFG.version || '');
        s.onload = () => (window.J365Xlsx ? resolve(window.J365Xlsx) : reject(new Error(t('Não foi possível carregar o gerador de Excel.'))));
        s.onerror = () => reject(new Error(t('Não foi possível carregar o gerador de Excel.')));
        document.head.appendChild(s);
      }).catch((error) => { xlsxEngine = null; throw error; });
    }
    return xlsxEngine;
  }
  const textOf = (v) => (v instanceof Node ? v.textContent.trim() : t(String(v ?? '')));
  // Directory names and identifiers belong to the tenant, even when they match a UI translation.
  const verbatimColumn = (key) => /^(?:id|upn|mail|name|displayName|title|company|department|jobTitle|domain|owner|ownerUpn|user|primaryUser|publisher|manufacturer|model|serial|url|ip|notes|policy|setting|instance|description|app_name|appName|groupName|targetName|category|enrollmentProfile|via|client|app|from|rule|deviceFilter|catalogApp|targets|version|latestVersion|appVersion|osVersion|(?:include|exclude)(?:Users|Groups|Apps)|locations(?:Inc|Exc)|.*Id)$/.test(key || '');
  const cellText = (key, v) => (verbatimColumn(key) ? String(v) : typeof v === 'number' ? num(v) : t(String(v)));
  /** Microsoft Graph writes "never" as the first day of the year 1: on the screen it is a dash, so it is an empty
      cell too. Only that day: a device or a department of the tenant can be named "0001-…" and is text. */
  const noMoment = (v) => typeof v === 'string' && /^0001-01-01(?:T|$)/.test(v);
  /** Value as it goes to a cell: numbers stay numbers, ISO dates become Excel dates, the rest translated text. */
  function cellOf(v, key) {
    if (v === null || v === undefined || v === '' || v === '—' || noMoment(v)) return { v: null, k: '' };
    if (typeof v === 'number') return Number.isFinite(v) ? { v, k: 'n' } : { v: null, k: '' };
    if (typeof v === 'boolean') return { v: t(v ? 'Sim' : 'Não'), k: 's' };
    if (Array.isArray(v)) return { v: v.map((x) => verbatimColumn(key) ? String(x) : t(String(x))).join('; '), k: 's' };
    if (v instanceof Node) return { v: v.textContent.trim() || null, k: 's' };
    const str = String(v);
    if (verbatimColumn(key)) return { v: str, k: 's' };
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) { const d = new Date(str); if (!isNaN(d)) return { v: d, k: 'dt' }; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) { const d = new Date(str + 'T00:00:00'); if (!isNaN(d)) return { v: d, k: 'd' }; }
    return { v: t(str), k: 's' };
  }
  const XL = {
    deep: '06213F', navy: '0A3A6B', blue: '0068B8', accent: '0072C6', sky: '00B0FF', cyan: '50D8F8', ink: '0B2440', text2: '3B5573', muted: '6A7F97', line: 'DDE7F1', soft: 'F2F7FC', soft2: 'F8FBFE',
    tone: { ok: ['0E8A52', 'E3F5EC'], warn: ['A86A00', 'FDF1DC'], danger: ['C93434', 'FBE4E4'], info: ['0068B8', 'E2F0FB'], muted: ['6A7F97', 'EEF3F8'] },
    // The colours of the charts, the same steps the light theme has in portal.css (--viz-*).
    palette: ['2F6FD0', 'E07A2F', '0F9D94', 'DFA016', 'D4619C', '4C9A3F'],
    status: { ok: '0F9A78', caution: 'F3CF6B', warn: 'DD8A10', danger: 'BD2F38', violet: '6B46B8', info: '2F6FD0', muted: 'A9B8C9' },
  };
  const toneOf = (cls) => (/\bdanger\b/.test(cls || '') ? 'danger' : /\bwarn\b/.test(cls || '') ? 'warn' : /\bok\b/.test(cls || '') ? 'ok' : /\binfo\b/.test(cls || '') ? 'info' : '');
  /** Brand logo (the operator's Jornada 365 wordmark) as bytes for the workbook; null when unavailable. */
  let logoBytes = null;
  /** Excel only embeds PNG/JPEG: other raster formats (WebP/GIF kept as-is on hosts without GD) are redrawn as PNG. */
  async function asPng(bytes) {
    try {
      if (typeof createImageBitmap !== 'function') return null;
      const bmp = await createImageBitmap(new Blob([bytes]));
      const scale = Math.min(1, 1200 / Math.max(1, bmp.width));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    } catch (e) { return null; }
  }
  async function brandLogo() {
    if (logoBytes) return logoBytes;
    for (const u of [CFG.logo && CFG.logo.light, CFG.iconUrl].filter((x) => typeof x === 'string' && x)) {
      try {
        let b = await withDeadline(4000, null, async (signal) => {
          const r = await fetch(u, { credentials: 'same-origin', cache: 'force-cache', signal });
          return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
        }, new Error('Logo timeout'));
        if (!b) continue;
        if (b.length <= 24 || b.length >= 3e6) continue;
        if (window.J365Xlsx && !window.J365Xlsx.imageInfo(b)) b = await asPng(b);
        if (b) { logoBytes = b; return b; }
      } catch (e) { /* next candidate */ }
    }
    return null;
  }
  /** Sheet names of each area in the executive workbook (≤ 31 characters). */
  const SHEET_NAMES = { overview: 'Visão geral', identity: 'Usuários', inactive: 'Contas inativas', mfa: 'MFA', guests: 'Convidados', privileged: 'Acessos privilegiados', risk: 'Risco', devices: 'Dispositivos', devicescore: 'Score dos dispositivos', apps: 'Aplicativos', ca: 'Acesso Condicional', authpolicies: 'Autenticação', appsec: 'Apps e consentimentos', securescore: 'Secure Score', identityscore: 'Identity Score', licensing: 'Licenças', usage: 'Uso do M365', mailboxes: 'Caixas de correio', storage: 'OneDrive e SharePoint', groups: 'Grupos', domains: 'Domínios',
    posture: 'Ataque e defesa', defender: 'Incidentes e alertas', aigov: 'Segurança de IA', copilot: 'Uso do Copilot', changes: 'Alterações no Entra', health: 'Saúde dos serviços' };
  const SEVERITY = { danger: 0, warn: 1, info: 2, ok: 3 };
  const TONE_LABEL = { danger: 'Crítico', warn: 'Atenção', info: 'Informativo', ok: 'OK' };
  /**
   * Distributions the screen does not draw, read from the table itself: status/boolean/categorical columns
   * (2–30 values; arrays only when the column opts in with xlGroup) → top 8 + "Outros".
   */
  async function autoDistributions(rows, columns, skip, max) {
    const out = [];
    if (!rows.length || max <= 0) return out;
    const ID_KEYS = /^(id|upn|mail|displayName|name|url|serial|deviceId|intuneId|skuId|appId|clientId|principalId|roleId|owner|ownerUpn|primaryUser|rule|description|remediation|message)$/;
    const cand = [];
    for (const c of columns) {
      if (!c.label || c.exportOnly || c.xlGroup === false || (c.key && ID_KEYS.test(c.key) && c.xlGroup !== true)) continue;
      const title = t(c.xlLabel || c.label);
      if (skip.has(title.toLowerCase()) || (c.key && skip.has('key:' + c.key))) continue;
      const counts = new Map();
      let arrays = false, bad = false, seen = 0;
      for (const r of rows) {
        const pause = breathe();
        if (pause) await pause;
        let v0;
        try { v0 = c.export ? c.export(r) : (c.value ? c.value(r) : r[c.key]); } catch (e) { bad = true; break; }
        if (Array.isArray(v0)) { arrays = true; if (c.xlGroup !== true) { bad = true; break; } }
        if (typeof v0 === 'number' || (typeof v0 === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v0))) { bad = true; break; }
        const vals = Array.isArray(v0) ? v0 : [v0];
        for (const x of vals) {
          if (x === null || x === undefined || x === '' || x === '—') continue;
          const k = typeof x === 'boolean' ? t(x ? 'Sim' : 'Não') : (x instanceof Node ? x.textContent.trim() : cellText(c.key, x));
          if (!k) continue;
          counts.set(k, (counts.get(k) || 0) + 1);
          seen++;
        }
        if (counts.size > 30) { bad = true; break; }
      }
      if (bad || counts.size < 2 || !seen) continue;
      if (c.xlGroup !== true && !arrays && counts.size > Math.max(8, rows.length * 0.5)) continue;
      const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
      const items = sorted.slice(0, 8).map(([k, n]) => [k, n]);
      const rest = sorted.slice(8).reduce((a, [, n]) => a + n, 0);
      if (rest) items.push([t('Outros'), rest]);
      const statusLike = c.render && !arrays ? 0 : 1;
      cand.push({ title, items, total: rows.length, multi: arrays, score: statusLike * 100 + counts.size, auto: true });
    }
    cand.sort((a, b) => a.score - b.score);
    return cand.slice(0, max);
  }
  const dateFmt = (withTime) => ((CFG.lang || 'pt') === 'en' ? 'yyyy-mm-dd' : 'dd/mm/yyyy') + (withTime ? ' hh:mm' : '');

  /** Columns → typed matrix, formats, widths and the badge colours the screen uses for each value. */
  async function tableModel(rows, columns) {
    const cols = columns.filter((c) => c.label);
    const heads = cols.map((c) => t(c.xlLabel || c.label));
    const kinds = cols.map(() => ({ n: 0, dt: 0, d: 0, s: 0, int: true, len: [] }));
    const data = [];
    for (const r of rows) {
      data.push(cols.map((c, i) => {
        const raw0 = c.export ? c.export(r) : (c.value ? c.value(r) : r[c.key]);
        const cv = cellOf(raw0, c.key);
        const k = kinds[i];
        if (cv.k) k[cv.k]++;
        if (cv.k === 'n' && !Number.isInteger(cv.v)) k.int = false;
        if (k.len.length < 400 && cv.v !== null) k.len.push(cv.k === 's' ? String(cv.v).length : 12);
        // Report payloads express percentages on a 0–100 scale. Excel percentages use 0–1.
        return cv.k === 'n' && heads[i].includes('%') ? cv.v / 100 : cv.v;
      }));
      const pause = breathe();
      if (pause) await pause;
    }
    // Badge colour per exported value, read from the same render function the table uses on screen.
    const tones = cols.map((c, i) => {
      if (!c.render || c.exportOnly) return null;
      const map = new Map();
      for (const r of rows.slice(0, 400)) {
        let el = null;
        try { el = c.render(r); } catch (e) { el = null; }
        const b = el instanceof Element ? (el.classList.contains('badge') ? el : el.querySelector('.badge')) : null;
        if (!b) continue;
        const tone = toneOf(b.className);
        const val = cellOf(c.export ? c.export(r) : (c.value ? c.value(r) : r[c.key]), c.key).v;
        if (tone && typeof val === 'string' && val.length <= 255 && !map.has(val)) map.set(val, tone);
        if (map.size > 12) break;
      }
      return map.size ? map : null;
    });
    const fmts = cols.map((c, i) => {
      const k = kinds[i], label = heads[i];
      if (k.dt && !k.s && !k.n) return { fmt: dateFmt(true), w: 16 };
      if (k.d && !k.s && !k.n) return { fmt: dateFmt(false), w: 12 };
      if (k.n && !k.s) return /%/.test(label) ? { fmt: k.int ? '0%' : '0.0#%', w: 10, pct: true } : { fmt: k.int ? '#,##0' : '#,##0.00', w: 12 };
      return { fmt: '', w: 0 };
    });
    const widths = cols.map((c, i) => {
      if (fmts[i].w) return Math.max(fmts[i].w, Math.min(40, heads[i].length + 3));
      const l = kinds[i].len.slice().sort((a, b) => a - b);
      const p90 = l.length ? l[Math.floor(l.length * 0.9)] : 8;
      return Math.max(10, Math.min(c.wrap ? 60 : 48, Math.max(heads[i].length + 3, p90 + 2)));
    });
    return { heads, data, fmts, widths, tones, wraps: cols.map((c) => !!c.wrap) };
  }

  /**
   * Builds the workbook. sections: [{ title, short, subtitle, ring, kpis, bars, insights, alerts, tables: [{ rows, columns, name, note, sheet }] }]
   * One report → "Resumo" (logo, main indicator, KPI cards, highlights, distributions with native charts) + "Dados" + "Sobre".
   * Executive (several areas) → "Capa" (indicator per area, attention points, contents) + "Resumo executivo" + one sheet per table + "Sobre".
   */
  async function buildWorkbook(sections, { title, file, scope, exec = false, signal = null }) {
    const X = await loadXlsx();
    const me = App.me || {}, ten = me.tenant || {}, user = me.user || {};
    const wb = new X.Workbook({ title, subject: APP, creator: APP, company: ten.name || '', lang: CFG.intl || 'pt-BR' });
    const logo = wb.image(await brandLogo());
    const amp = (x) => String(x).replace(/&/g, '&&');
    // Excel rejects a header/footer longer than 255 characters (codes included): long tenant/report names are shortened.
    const footer = (txt) => {
      const right = '&R' + amp(t('Página')) + ' &P / &N';
      const cps = Array.from(String(txt || '')); // code points: never split a surrogate pair
      let cut = false;
      const build = () => '&L' + amp(cps.join('')) + (cut ? '…' : '') + right;
      while (cps.length && build().length > 255) { cps.pop(); cut = true; }
      return build();
    };
    const st = {
      brand: wb.xf({ font: { b: true, sz: 16, color: XL.blue }, v: 'center' }),
      app: wb.xf({ font: { sz: 9, color: XL.muted }, h: 'right', v: 'center' }),
      title: wb.xf({ font: { b: true, sz: 20, color: XL.deep }, v: 'center' }),
      titleD: wb.xf({ font: { b: true, sz: 15, color: XL.deep }, v: 'center' }),
      sub: wb.xf({ font: { sz: 10, color: XL.text2 }, v: 'center' }),
      accent: wb.xf({ fill: { grad: [XL.deep, XL.blue, XL.cyan], deg: 0 } }),
      h2: wb.xf({ font: { b: true, sz: 13, color: XL.deep }, border: { bottom: { style: 'medium', color: XL.cyan } }, v: 'bottom' }),
      h2r: wb.xf({ font: { sz: 9, color: XL.accent, u: true }, border: { bottom: { style: 'medium', color: XL.cyan } }, h: 'right', v: 'bottom' }),
      h3: wb.xf({ font: { b: true, sz: 11, color: XL.ink }, v: 'bottom' }),
      th: wb.xf({ font: { b: true, sz: 10, color: 'FFFFFF' }, fill: XL.navy, v: 'center', indent: 1 }),
      thR: wb.xf({ font: { b: true, sz: 10, color: 'FFFFFF' }, fill: XL.navy, h: 'right', v: 'center' }),
      thRW: wb.xf({ font: { b: true, sz: 10, color: 'FFFFFF' }, fill: XL.navy, h: 'right', v: 'center', wrap: true }),
      td: wb.xf({ font: { sz: 10 }, border: { bottom: { color: XL.line } }, v: 'center', indent: 1 }),
      tdB: wb.xf({ font: { b: true, sz: 10, color: XL.ink }, border: { bottom: { color: XL.line } }, v: 'center', indent: 1, wrap: true }),
      tdC: wb.xf({ font: { sz: 10 }, border: { bottom: { color: XL.line } }, v: 'center', indent: 1, wrap: true }),
      tdW: wb.xf({ font: { sz: 10, color: XL.ink }, border: { bottom: { color: XL.line } }, v: 'center', wrap: true }),
      tdN: wb.xf({ font: { sz: 10 }, border: { bottom: { color: XL.line } }, fmt: '#,##0', v: 'center' }),
      tdScore: wb.xf({ font: { sz: 10 }, border: { bottom: { color: XL.line } }, fmt: '0.00', v: 'center' }),
      tdGB: wb.xf({ font: { sz: 10 }, border: { bottom: { color: XL.line } }, fmt: '#,##0.00 "GB"', v: 'center' }),
      tdP: wb.xf({ font: { sz: 10, color: XL.muted }, border: { bottom: { color: XL.line } }, fmt: '0.0%', v: 'center' }),
      li: wb.xf({ font: { sz: 10.5, color: XL.ink }, border: { bottom: { color: XL.line } }, wrap: true, v: 'center', indent: 1 }),
      note: wb.xf({ font: { i: true, sz: 9, color: XL.muted }, wrap: true, v: 'top' }),
      key: wb.xf({ font: { b: true, sz: 10, color: XL.text2 }, border: { bottom: { color: XL.line } }, v: 'top', indent: 1 }),
      val: wb.xf({ font: { sz: 10 }, border: { bottom: { color: XL.line } }, wrap: true, v: 'top' }),
      link: wb.xf({ font: { sz: 10, color: XL.accent, u: true }, border: { bottom: { color: XL.line } }, v: 'center', indent: 1 }),
    };
    const tag = {}, card = {}, band = {}, tile = {};
    for (const tone of ['', 'ok', 'warn', 'danger', 'info', 'muted']) {
      const [fg, bg] = XL.tone[tone] || [XL.ink, XL.soft];
      const ink = tone ? fg : XL.ink;
      tag[tone] = wb.xf({ font: { b: true, sz: 9, color: fg }, fill: bg, h: 'center', v: 'center', border: { bottom: { color: 'FFFFFF', style: 'medium' } } });
      const sep = { right: { style: 'thick', color: 'FFFFFF' } };
      card[tone] = {
        label: wb.xf({ font: { b: true, sz: 9, color: XL.text2 }, fill: XL.soft, v: 'bottom', indent: 1, wrap: true, border: sep }),
        value: wb.xf({ font: { b: true, sz: 22, color: ink }, fill: XL.soft, h: 'left', v: 'center', indent: 1, border: sep }),
        valueN: wb.xf({ font: { b: true, sz: 22, color: ink }, fill: XL.soft, h: 'left', v: 'center', indent: 1, fmt: '#,##0', border: sep }),
        valueT: wb.xf({ font: { b: true, sz: 14, color: ink }, fill: XL.soft, h: 'left', v: 'center', indent: 1, border: sep }),
        share: wb.xf({ font: { sz: 9, color: XL.muted }, fill: XL.soft, v: 'top', indent: 1, wrap: true, border: sep }),
        line: wb.xf({ fill: XL.soft, border: { bottom: { style: 'thick', color: tone ? fg : XL.sky }, right: { style: 'thick', color: 'FFFFFF' } } }),
      };
      band[tone] = {
        big: wb.xf({ font: { b: true, sz: 26, color: ink }, fill: bg, h: 'center', v: 'center' }),
        lbl: wb.xf({ font: { b: true, sz: 12, color: XL.ink }, fill: bg, v: 'bottom', indent: 1, wrap: true }),
        cap: wb.xf({ font: { sz: 10, color: XL.text2 }, fill: bg, v: 'top', indent: 1 }),
        pad: wb.xf({ fill: bg }),
      };
      tile[tone] = {
        area: wb.xf({ font: { b: true, sz: 10.5, color: XL.ink }, fill: XL.soft, v: 'bottom', indent: 1, border: { right: { style: 'thick', color: 'FFFFFF' } } }),
        pct: wb.xf({ font: { b: true, sz: 24, color: ink }, fill: XL.soft, h: 'left', v: 'center', indent: 1, border: { right: { style: 'thick', color: 'FFFFFF' } } }),
        num: wb.xf({ font: { b: true, sz: 24, color: ink }, fill: XL.soft, h: 'left', v: 'center', indent: 1, fmt: '#,##0', border: { right: { style: 'thick', color: 'FFFFFF' } } }),
        txt: wb.xf({ font: { b: true, sz: 14, color: ink }, fill: XL.soft, v: 'center', indent: 1, border: { right: { style: 'thick', color: 'FFFFFF' } } }),
        lbl: wb.xf({ font: { sz: 9, color: XL.text2 }, fill: XL.soft, v: 'top', indent: 1, wrap: true, border: { right: { style: 'thick', color: 'FFFFFF' } } }),
        line: wb.xf({ fill: XL.soft, border: { bottom: { style: 'thick', color: tone ? fg : XL.sky }, right: { style: 'thick', color: 'FFFFFF' } } }),
      };
    }
    const dxf = { ok: wb.dxf({ color: XL.tone.ok[0], fill: XL.tone.ok[1] }), warn: wb.dxf({ color: XL.tone.warn[0], fill: XL.tone.warn[1] }), danger: wb.dxf({ color: XL.tone.danger[0], fill: XL.tone.danger[1], b: true }), info: wb.dxf({ color: XL.tone.info[0], fill: XL.tone.info[1] }) };
    const when = new Date();
    const org = [ten.name, ten.domain].filter(Boolean).join(' · ');
    const subtitle = org + ' · ' + t('Gerado em {s}', { s: fmtDate(when.toISOString()) }) + ' · ' + t('por {s}', { s: user.upn || '' });
    const multi = exec || sections.length > 1;
    const COLS = 12; // grid B..M

    /** Brand band: logo, title, subtitle and the gradient rule (rows 0–4). */
    function header(ws, c0, c1, ttl, sub, big = true) {
      ws.height(0, big ? 52 : 44).height(1, big ? 32 : 26).height(2, 18).height(3, 4).height(4, 10);
      if (logo) ws.picture(logo, { col: c0, row: 0, dx: 4, dy: big ? 7 : 6, height: big ? 38 : 32, name: 'Jornada 365', descr: APP });
      else ws.set(0, c0, CFG.brand || APP, st.brand);
      const a0 = c1 - c0 >= 6 ? c1 - 3 : c1;
      ws.set(0, a0, APP + ' · ' + fmtDay(when.toISOString()), st.app).merge(0, a0, 0, c1);
      ws.set(1, c0, ttl, big ? st.title : st.titleD).merge(1, c0, 1, c1);
      ws.set(2, c0, sub, st.sub).merge(2, c0, 2, c1);
      for (let c = c0; c <= c1; c++) ws.set(3, c, null, st.accent);
      return 5;
    }
    function gridSheet(name, opts) {
      const ws = wb.sheet(name, Object.assign({ grid: false, zoom: 90 }, opts));
      ws.width(0, 2);
      for (let c = 1; c <= COLS; c++) ws.width(c, 11.5);
      ws.width(COLS + 1, 2);
      return ws;
    }
    const kpiValue = (k) => {
      const x = k.value;
      if (x === null || x === undefined || x === '' || (typeof x === 'number' && !isFinite(x))) return { numeric: false, v: '—' };
      if (k.format) return { numeric: false, v: k.format(x) };
      const numeric = typeof x === 'number' || (typeof x !== 'string' && !isNaN(Number(x)));
      return { numeric, v: numeric ? Number(x) : textOf(x) };
    };
    /** KPI cards, 4 per row (3 columns each): label, value, share of the total, accent line. */
    function cards(ws, r, list) {
      for (let i = 0; i < list.length; i += 4) {
        ws.height(r, 24).height(r + 1, 34).height(r + 2, 16).height(r + 3, 5).height(r + 4, 8);
        list.slice(i, i + 4).forEach((k, j) => {
          const c1 = 1 + j * 3, c2 = c1 + 2, S = card[toneOf(k.cls)] || card[''];
          const { numeric, v } = kpiValue(k);
          const share = k.note && v !== null && v !== '—' ? String(k.note) : numeric && +k.of > 0 ? t(k.ofText || '{p} do total', { p: fmtPct(pctOf(v, +k.of)) }) : null;
          if (share && share.length > 40) ws.height(r + 2, 27); // two lines
          ws.set(r, c1, textOf(k.label), S.label).merge(r, c1, r, c2);
          ws.set(r + 1, c1, v, numeric ? S.valueN : (String(v).length > 12 ? S.valueT : S.value)).merge(r + 1, c1, r + 1, c2);
          ws.set(r + 2, c1, share, S.share).merge(r + 2, c1, r + 2, c2);
          ws.set(r + 3, c1, null, S.line).merge(r + 3, c1, r + 3, c2);
          for (let c = c1 + 1; c <= c2; c++) { ws.set(r, c, null, S.label); ws.set(r + 1, c, null, S.value); ws.set(r + 2, c, null, S.share); ws.set(r + 3, c, null, S.line); }
        });
        r += 5;
      }
      return r;
    }
    /** Main indicator of the area (the hero ring on screen). */
    function ringBand(ws, r, ring) {
      const S = band[ring.tone] || band.info;
      ws.height(r, 26).height(r + 1, 22).height(r + 2, 10);
      ws.set(r, 1, ring.pctText || fmtPct(ring.pct), S.big).merge(r, 1, r + 1, 3);
      ws.set(r, 4, ring.label, S.lbl).merge(r, 4, r, COLS);
      ws.set(r + 1, 4, ring.caption || null, S.cap).merge(r + 1, 4, r + 1, COLS);
      for (let c = 1; c <= COLS; c++) { if (c > 3) continue; ws.set(r + 1, c, null, S.big); if (c > 1) ws.set(r, c, null, S.big); }
      for (let c = 5; c <= COLS; c++) { ws.set(r, c, null, S.lbl); ws.set(r + 1, c, null, S.cap); }
      return r + 3;
    }
    const noteObj = (n) => (typeof n === 'string' ? { text: n, tone: 'info' } : n);
    /** Highlights and recommendations, most severe first, with a severity tag. */
    function notesBlock(ws, r, notes, max, heading = 'Destaques e recomendações') {
      const list = notes.map(noteObj).filter((n) => n && n.text).sort((a, b) => (SEVERITY[a.tone] ?? 2) - (SEVERITY[b.tone] ?? 2)).slice(0, max);
      if (!list.length) return r;
      ws.height(r, 22).set(r, 1, t(heading), st.h3).merge(r, 1, r, COLS);
      r++;
      for (const n of list) {
        ws.height(r, Math.max(22, 15 * Math.min(6, Math.ceil(n.text.length / 125)) + 7));
        ws.set(r, 1, t(TONE_LABEL[n.tone] || 'Informativo'), tag[n.tone] || tag.info);
        ws.set(r, 2, n.text, st.li).merge(r, 2, r, COLS);
        for (let c = 3; c <= COLS; c++) ws.set(r, c, null, st.li);
        r++;
      }
      return r + 1;
    }
    /** Distribution: small table (category, quantity, share) + native chart. */
    function distBlock(ws, r, b) {
      const isBytes = b.opts && b.opts.fmt === bytes;
      const monthly = b.opts?.kind === 'monthlyScore';
      const timeSeries = monthly || b.opts?.kind === 'scoreHistory';
      const trend = b.opts?.kind === 'trend'; // counts by day: every day is kept, zero included
      // A series in time keeps its newest points: the days Microsoft holds in the report itself, a month of them in the executive file.
      const days = monthly ? 24 : timeSeries ? (multi ? 31 : 90) : trend ? 31 : 0;
      const items = days ? b.items.slice(-days) : (b.opts?.kind === 'score' ? b.items : b.items.filter(([, v]) => +v > 0)).slice(0, 12);
      if (!items.length) return r;
      // A chart by day may draw several lines ("Senhas inválidas", "Contas bloqueadas"): each has its column and its series.
      const lines = trend && Array.isArray(b.series) && b.series.length > 1 && b.series.every((s) => Array.isArray(s.values) && s.values.length === b.items.length)
        ? b.series.slice(0, 3).map((s) => ({ name: String(s.name), values: s.values.slice(-days).map((v) => +v || 0) })) : null;
      const total = Number.isFinite(+b.total) && +b.total > 0 && items.every(([, value]) => +value <= +b.total) ? +b.total : 0;
      const val = (v) => timeSeries ? v : (isBytes ? Math.round(((+v || 0) / 1073741824) * 100) / 100 : +v || 0);
      ws.height(r, 22).set(r, 1, b.title || t('Detalhamento'), st.h3).merge(r, 1, r, 6);
      r++;
      const top = r;
      ws.set(r, 1, t(monthly ? 'Mês (UTC)' : timeSeries ? 'Data da medição' : trend ? 'Dia (UTC)' : 'Categoria'), st.th).merge(r, 1, r, 3); ws.set(r, 2, null, st.th); ws.set(r, 3, null, st.th);
      if (lines) { ws.height(r, 30); lines.forEach((line, k) => ws.set(r, 4 + k, line.name, st.thRW)); }
      else {
        const head = t(timeSeries ? 'Pontuação (%)' : b.opts?.kind === 'score' ? 'Pontuação (0–100)' : (isBytes ? 'Tamanho' : 'Quantidade'));
        if (head.length > 11) ws.height(r, 30);
        ws.set(r, 4, head, head.length > 11 ? st.thRW : st.thR);
        if (total) ws.set(r, 5, '%', st.thR);
      }
      r++;
      const first = r;
      for (const [label, v] of items) {
        const txt = textOf(label);
        if (txt.length > 34) ws.height(r, 15 * Math.min(3, Math.ceil(txt.length / 34)) + 3);
        ws.set(r, 1, txt, txt.length > 34 ? st.tdC : st.td).merge(r, 1, r, 3); ws.set(r, 2, null, st.td); ws.set(r, 3, null, st.td);
        ws.set(r, 4, val(v), monthly ? st.tdScore : isBytes ? st.tdGB : st.tdN);
        if (lines) lines.slice(1).forEach((line, k) => ws.set(r, 5 + k, line.values[r - first], st.tdN));
        else if (total) ws.set(r, 5, (+v || 0) / total, st.tdP);
        r++;
      }
      const last = r - 1;
      ws.dataBar(first, 4, last, 4, '5AB8F5');
      const complete = total > 0 && items.reduce((sum, [, value]) => sum + Number(value), 0) === total;
      const dough = complete && ((b.opts && b.opts.kind === 'donut') || (b.auto && !b.multi && items.length <= 6 && !isBytes));
      // The parts of a ring wear the colours of the screen; bars share one, except those that say a state.
      const colors = dough ? tints(items).map((name) => XL.status[name] || XL.palette[name - 1]) : items.some(([, , , tone]) => tone) ? items.map(([, , , tone]) => XL.status[tone] || XL.blue) : [XL.blue];
      // Bars need a line each; columns say the same in the height of a screen, however many they are.
      const height = days ? Math.min(Math.max(last - top + 1, 12), 20) : Math.max(last - top + 1, 12);
      ws.chart({ type: timeSeries || trend ? 'col' : (dough ? 'doughnut' : 'bar'), percentScale: timeSeries, title: b.title || '', cats: [first, 1, last, 1], vals: [first, 4, last, 4], labels: items.map(([l]) => textOf(l)), values: items.map(([, v]) => val(v)), colors, from: [7, top - 1], to: [COLS + 1, top - 1 + height],
        // The other lines of the same chart, each with the name the legend shows.
        name: lines ? lines[0].name : '', more: lines ? lines.slice(1).map((line, k) => ({ name: line.name, vals: [first, 5 + k, last, 5 + k], values: line.values, color: [XL.status.danger, XL.status.warn][k] || XL.palette[(k + 1) % XL.palette.length] })) : [] });
      return Math.max(r, top - 1 + height) + 2;
    }

    /**
     * The printed pages of a sheet of cards and charts: what is in `keep` ({ at, to }, rows) stays on one page while
     * it fits in one. The breaks are all written here, so that no chart or card is cut in two by Excel's own.
     */
    function paginate(ws, end, keep) {
      const PAGE = 1080; // points of sheet on an A4 page, once the twelve columns fit its width
      const y = [0], until = new Map();
      for (let i = 0; i < end; i++) y.push(y[i] + (ws.heights[i] ?? 15));
      for (const { at, to } of keep) if (y[to] - y[at] <= PAGE) until.set(at, Math.max(to, until.get(at) || 0));
      let top = 0;
      for (let i = 1; i < end; i++) if (y[until.get(i) || i + 1] - y[top] > PAGE) { ws.breakBefore(i); top = i; }
    }
    // Two reports of the same screen are told apart by their own titles.
    sections.forEach((sec, i) => {
      const area = sec.short || sec.title;
      sec.area = sec.report && sections.slice(0, i).some((x) => (x.short || x.title) === area) ? sec.report : area;
    });

    /* ---- sheets: cover (executive), summary, data, about */
    const cover = exec ? gridSheet(t('Capa'), { selected: true, tab: XL.deep, portrait: true, footer: footer(APP) }) : null;
    const sum = gridSheet(t(multi ? 'Resumo executivo' : 'Resumo'), { selected: !exec, tab: XL.navy, portrait: true, footer: footer(APP + ' — ' + title) });
    const keep = [];
    /** Draws a part of the summary and keeps it on one printed page. */
    const part = (draw) => { const at = r; r = draw(at); if (r > at) keep.push({ at, to: r }); };
    let r = header(sum, 1, COLS, multi ? t('Resumo executivo') : title, multi ? org : subtitle);
    sections.forEach((sec) => { (sec.tables || []).forEach((tb, i) => { tb.sheetName = multi ? (tb.sheet || sec.short || sec.title) : (i ? (tb.sheet || tb.title || t('Dados') + ' ' + (i + 1)) : t('Dados')); }); });

    for (const sec of sections) {
      sec.anchor = 'B' + (r + 1);
      const from = sec === sections[0] ? 0 : r; // the first area goes with the heading of the file
      if (multi || sec.error) {
        sum.height(r, 28);
        sum.set(r, 1, sec.title, st.h2).merge(r, 1, r, COLS - 2);
        for (let c = 2; c <= COLS - 2; c++) sum.set(r, c, null, st.h2);
        const tb0 = (sec.tables || [])[0];
        if (tb0 && !sec.error) { sum.set(r, COLS - 1, t('Ver dados'), st.h2r).merge(r, COLS - 1, r, COLS); sum.set(r, COLS, null, st.h2r); sec.linkCell = [r, COLS - 1, tb0]; }
        else { sum.set(r, COLS - 1, null, st.h2); sum.set(r, COLS, null, st.h2); }
        r += 2;
      }
      if (sec.error) { sum.set(r, 1, t('Não foi possível gerar esta seção: {s}', { s: sec.error }), st.note).merge(r, 1, r, COLS); r += 2; keep.push({ at: from, to: r }); continue; }
      if (sec.subtitle) { sum.height(r, 15 * Math.min(3, Math.ceil(sec.subtitle.length / 150)) + 4); sum.set(r, 1, sec.subtitle, st.note).merge(r, 1, r, COLS); r++; }
      if (sec.coverageNote) { sum.set(r, 1, sec.coverageNote, st.note).merge(r, 1, r, COLS); r++; }
      if (sec.subtitle || sec.coverageNote) sum.height(r++, 8);
      if (sec.ring) r = ringBand(sum, r, sec.ring);
      // The file of one report has every card of its screen. With several reports each one has eight: the ones
      // its screen names as what a decision needs ("brief"), or the first ones where it names none.
      const shownCards = (sec.kpis || []).filter((k) => k && k.label), chosen = shownCards.filter((k) => k.brief);
      r = cards(sum, r, multi ? (chosen.length ? chosen : shownCards).slice(0, 8) : shownCards.slice(0, 24));
      keep.push({ at: from, to: r });
      part((at) => notesBlock(sum, at, [...(sec.insights || []), ...(sec.alerts || [])], multi ? 4 : 12));
      // Distributions: what the screen draws, then (single report) what the table reveals.
      const bars = (sec.bars || []).filter((b) => b.items && b.items.length);
      const tb = (sec.tables || [])[0];
      const skip = new Set([...bars.map((b) => String(b.title || '').toLowerCase()), ...bars.filter((b) => b.opts && b.opts.key).map((b) => 'key:' + b.opts.key)]);
      const dists = multi ? bars.slice(0, sec.type === 'overview' ? 3 : 2) : [...bars.slice(0, 6), ...(tb ? await autoDistributions(tb.rows, tb.columns, skip, Math.max(0, 6 - bars.length)) : [])];
      for (const b of dists) part((at) => distBlock(sum, at, b));
      keep.push({ at: from, to: r }); // the whole area, where a page can hold it
      if (multi) r++;
    }
    sum.height(r, 28).set(r, 1, t('Arquivo gerado por {s} nesta aba. Os dados de uso da Microsoft podem refletir dias anteriores.', { s: APP }), st.note).merge(r, 1, r, COLS);
    paginate(sum, r + 1, keep);

    // Keep the full set of observations even when the executive cover only shows a short list.
    const findings = [];
    if (exec) {
      for (const section of sections) {
        const seen = new Set();
        function record(kind, value) {
          const note = noteObj(value);
          if (!note?.text || seen.has(kind + '\n' + note.text)) return;
          seen.add(kind + '\n' + note.text);
          findings.push({ section, kind: t(kind), tone: note.tone || 'info', text: note.text });
        }
        for (const note of section.insights || []) record('Observação', note);
        for (const note of section.alerts || []) record('Aviso da consulta', note);
        const indicator = section.ring;
        if (indicator && ['danger', 'warn'].includes(indicator.tone) && Number.isFinite(indicator.pct)) {
          const caption = indicator.caption ? ' · ' + indicator.caption : '';
          record('Indicador da área', { tone: indicator.tone, text: (indicator.pctText || fmtPct(indicator.pct)) + ' ' + indicator.label + caption });
        }
        if (section.error) record('Falha na consulta', { tone: 'danger', text: section.error });
      }
      findings.sort((a, b) => (SEVERITY[a.tone] ?? 2) - (SEVERITY[b.tone] ?? 2));
    }
    let register = null;
    if (findings.length) {
      register = wb.sheet(t('Observações e avisos'), { tab: XL.status.warn, footer: footer(title) });
      header(register, 0, 4, t('Observações e avisos'), org, false);
      const heads = ['Área', 'Prioridade', 'Origem', 'Descrição', 'Dados consultados em'].map((s) => t(s));
      const records = findings.map((f) => [f.section.area, t(TONE_LABEL[f.tone] || 'Informativo'), f.kind, f.text, cellOf(f.section.generatedAt).v]);
      register.table(5, 0, heads, records, { name: 'ReportFindings', colStyles: [st.link, st.tdB, st.td, st.tdW, wb.xf({ fmt: dateFmt(true) })] });
      [26, 16, 24, 85, 23].forEach((w, i) => register.width(i, w));
      findings.forEach((f, i) => {
        const row = 6 + i;
        register.height(row, Math.max(27, Math.min(409, 16 * Math.ceil(f.text.length / 75) + 6)));
        register.link(row, 0, sum.name, records[i][0], f.section.anchor);
        register.set(row, 1, records[i][1], tag[f.tone] || tag.info);
      });
      register.height(4, 22).set(4, 0, cover.name, st.link).link(4, 0, cover.name, cover.name);
      register.freeze(6, 1).printTitles(5);
      sum.height(4, 22).set(4, 1, register.name, st.link).merge(4, 1, 4, 5).link(4, 1, register.name, register.name);
    }

    /* ---- data sheets (one per table) */
    for (const sec of sections) {
      if (sec.error) continue;
      for (const tb of sec.tables || []) {
        const m = await tableModel(tb.rows, tb.columns);
        const ws = wb.sheet(tb.sheetName, { tab: XL.sky, zoom: 90, footer: footer(APP + ' — ' + sec.title) });
        tb.sheetName = ws.name;
        const lastC = Math.max(5, m.heads.length - 1);
        const info = [org, sec.generatedAt && t('Dados consultados em {s}', { s: fmtDate(sec.generatedAt) }), t('{n} linha(s)', { n: num(tb.rows.length) }), tb.note].filter(Boolean).join(' · ');
        header(ws, 0, lastC, sec.title + (tb.title && (sec.tables || []).length > 1 ? ' — ' + tb.title : ''), info, false);
        ws.height(4, 22).set(4, 0, sum.name, st.link).merge(4, 0, 4, 2).link(4, 0, sum.name, sum.name, sec.anchor);
        if (cover) ws.set(4, 3, cover.name, st.link).merge(4, 3, 4, 5).link(4, 3, cover.name, cover.name);
        const colStyles = m.fmts.map((f, i) => wb.xf({ fmt: f.fmt || undefined, wrap: m.wraps[i] || undefined, v: 'top', font: { sz: 10 } }));
        const box = ws.table(5, 0, m.heads, m.data, { name: tb.name || sec.title, colStyles });
        m.widths.forEach((w, i) => ws.width(i, w));
        ws.freeze(6, m.heads.length > 3 ? 1 : 0).printTitles(5);
        m.fmts.forEach((f, i) => { if (f.pct && tb.rows.length) ws.dataBar(box.r1 + 1, i, box.r2, i, 'F08A8A', 0, 1); });
        m.tones.forEach((map, i) => { if (!map || !tb.rows.length) return; for (const [val, tone] of map) ws.whenEquals(box.r1 + 1, i, box.r2, i, val, dxf[tone]); });
      }
    }
    for (const sec of sections) if (sec.linkCell) sum.link(sec.linkCell[0], sec.linkCell[1], sec.linkCell[2].sheetName, t('Ver dados'));

    /* ---- cover: indicator per area, attention points, contents */
    if (cover) {
      let c = header(cover, 1, COLS, title, subtitle);
      const ok = sections.filter((x) => !x.error);
      cover.height(4, 22).set(4, 1, t('{a} de {b} seções disponíveis', { a: num(ok.length), b: num(sections.length) }), st.key).merge(4, 1, 4, 6);
      if (register) cover.set(4, 7, register.name, st.link).merge(4, 7, 4, COLS).link(4, 7, register.name, register.name);
      cover.height(c, 24).set(c, 1, t('Indicadores por área'), st.h2).merge(c, 1, c, COLS);
      for (let k = 2; k <= COLS; k++) cover.set(c, k, null, st.h2);
      c += 2;
      const together = [];
      for (let i = 0; i < ok.length; i += 3) {
        together.push({ at: c, to: c + 5 });
        cover.height(c, 22).height(c + 1, 34).height(c + 2, 30).height(c + 3, 5).height(c + 4, 8);
        ok.slice(i, i + 3).forEach((sec, j) => {
          const c1 = 1 + j * 4, c2 = c1 + 3;
          const k0 = (sec.kpis || []).find((k) => k && k.label);
          const ring = sec.ring;
          // No indicator (e.g. inactivity without signInActivity): "—" plus the first sentence of the area's warning.
          const al = !ring && !k0 ? (sec.alerts || [])[0] : null;
          const tone = ring ? ring.tone : k0 ? toneOf(k0.cls) : al ? al.tone : '';
          const S = tile[tone] || tile[''];
          let v = null, sv = S.txt, lbl = '';
          if (ring) { v = ring.pctText || fmtPct(ring.pct); sv = S.pct; lbl = ring.label + (ring.caption ? ' · ' + ring.caption : ''); }
          else if (k0) { const kv0 = kpiValue(k0); v = kv0.v; sv = kv0.numeric ? S.num : S.txt; lbl = textOf(k0.label); }
          else { v = '—'; lbl = al ? String(al.text).split(/[.:]\s/)[0].replace(/[.:]$/, '').slice(0, 120) : ''; }
          cover.set(c, c1, sec.area, S.area).merge(c, c1, c, c2);
          cover.set(c + 1, c1, v, sv).merge(c + 1, c1, c + 1, c2);
          cover.set(c + 2, c1, lbl, S.lbl).merge(c + 2, c1, c + 2, c2);
          cover.set(c + 3, c1, null, S.line).merge(c + 3, c1, c + 3, c2);
          for (let k = c1 + 1; k <= c2; k++) { cover.set(c, k, null, S.area); cover.set(c + 1, k, null, sv); cover.set(c + 2, k, null, S.lbl); cover.set(c + 3, k, null, S.line); }
          cover.link(c, c1, sum.name, sec.area, sec.anchor);
        });
        c += 5;
      }
      // Attention points from every area, most severe first.
      const pts = findings.filter((item) => item.tone === 'danger' || item.tone === 'warn');
      c++;
      together.push({ at: c, to: c + 4 }); // a heading goes with the first lines under it
      cover.height(c, 24).set(c, 1, t('Pontos de atenção'), st.h2).merge(c, 1, c, COLS);
      for (let k = 2; k <= COLS; k++) cover.set(c, k, null, st.h2);
      c += 2;
      if (!pts.length) { cover.set(c, 1, t('Nenhum ponto crítico ou de atenção nas seções disponíveis.'), st.li).merge(c, 1, c, COLS); c += 2; }
      for (const n of pts.slice(0, 16)) {
        const sec = n.section;
        cover.height(c, Math.max(24, 15 * Math.min(5, Math.ceil(n.text.length / 95)) + 8));
        cover.set(c, 1, t(TONE_LABEL[n.tone]), tag[n.tone]);
        cover.set(c, 2, sec.area, st.tdB).merge(c, 2, c, 3); cover.set(c, 3, null, st.tdB);
        cover.set(c, 4, n.text, st.tdW).merge(c, 4, c, COLS);
        for (let k = 5; k <= COLS; k++) cover.set(c, k, null, st.tdW);
        cover.link(c, 2, sum.name, sec.area, sec.anchor);
        c++;
      }
      if (pts.length > 16 && register) { cover.set(c, 1, register.name, st.link).merge(c, 1, c, COLS).link(c, 1, register.name, register.name); c++; }
      // Contents.
      c += 2;
      together.push({ at: c, to: c + 6 });
      cover.height(c, 24).set(c, 1, t('Conteúdo'), st.h2).merge(c, 1, c, COLS);
      for (let k = 2; k <= COLS; k++) cover.set(c, k, null, st.h2);
      c += 2;
      cover.set(c, 1, t('Área'), st.th).merge(c, 1, c, 4); for (let k = 2; k <= 4; k++) cover.set(c, k, null, st.th);
      cover.set(c, 5, t('Planilhas'), st.th).merge(c, 5, c, 10); for (let k = 6; k <= 10; k++) cover.set(c, k, null, st.th);
      cover.set(c, 11, t('Linhas'), st.thR).merge(c, 11, c, COLS); cover.set(c, COLS, null, st.thR);
      c++;
      for (const sec of sections) {
        const tbs = sec.error ? [] : (sec.tables || []);
        cover.set(c, 1, sec.title, st.tdB).merge(c, 1, c, 4); for (let k = 2; k <= 4; k++) cover.set(c, k, null, st.tdB);
        if (sec.error) { cover.set(c, 5, t('Não foi possível gerar esta seção: {s}', { s: sec.error }), st.tdW).merge(c, 5, c, COLS); for (let k = 6; k <= COLS; k++) cover.set(c, k, null, st.tdW); c++; continue; }
        if (!tbs.length) { cover.set(c, 5, t('Resumo executivo'), st.link).merge(c, 5, c, 10); cover.link(c, 5, sum.name, t('Resumo executivo'), sec.anchor); for (let k = 6; k <= 10; k++) cover.set(c, k, null, st.td); cover.set(c, 11, null, st.td).merge(c, 11, c, COLS); cover.set(c, COLS, null, st.td); c++; continue; }
        tbs.forEach((tb, i) => {
          if (i) { cover.set(c, 1, null, st.td).merge(c, 1, c, 4); for (let k = 2; k <= 4; k++) cover.set(c, k, null, st.td); }
          cover.set(c, 5, tb.sheetName, st.link).merge(c, 5, c, 10); for (let k = 6; k <= 10; k++) cover.set(c, k, null, st.td);
          cover.link(c, 5, tb.sheetName, tb.sheetName);
          cover.set(c, 11, tb.rows.length, st.tdN).merge(c, 11, c, COLS); cover.set(c, COLS, null, st.tdN);
          c++;
        });
      }
      c += 1;
      cover.height(c, 30).set(c, 1, t('Planilha montada nesta aba com os dados consultados pelo portal.'), st.note).merge(c, 1, c, COLS);
      paginate(cover, c + 1, together);
    }

    /* ---- about sheet */
    const ab = wb.sheet(t('Sobre'), { grid: false, tab: XL.muted, portrait: true, footer: footer(APP) });
    ab.width(0, 2).width(1, 26).width(2, 90);
    let ar = header(ab, 1, 2, t('Sobre este arquivo'), org, false);
    const facts = [
      ['Relatório', title], ['Organização', ten.name || '—'], ['Domínio', ten.domain || '—'], ['ID do tenant', ten.id || '—'],
      ['Gerado em', fmtDate(when.toISOString())], ['Fuso horário das datas', Intl.DateTimeFormat().resolvedOptions().timeZone || '—'], ['Gerado por', user.upn || '—'], ['Escopo', scope || '—'],
      ['Planilhas', wb.sheets.map((s) => s.name).join(' · ')],
      ['Origem dos dados', t('Microsoft Graph, com as permissões de leitura disponíveis ao gerar cada relatório.')],
      ['Filtros', t('Cada planilha de dados é uma tabela do Excel: use os botões de filtro e ordenação no cabeçalho.')],
      ['Versão', APP + ' v' + (CFG.version || '')],
    ];
    facts.forEach(([k, v], i) => { ab.set(ar + i, 1, t(k), st.key).set(ar + i, 2, v, st.val); });
    // Who closed the dialog while the file was put together gave it up: nothing reaches the downloads later.
    if (signal?.aborted) return null;
    const blob = await wb.download(file);
    return blob;
  }

  /** What a report panel shows, from the registries (KPIs, distributions, highlights, tables). */
  function harvestPanel(panel) {
    const meta = PANEL_META.get(panel) || { title: (panel.querySelector('h2') || {}).textContent || '' };
    const mine = (el) => el.closest('.panel[data-report]') === panel && el.closest('.dlg') === panel.closest('.dlg');
    const kp = [...panel.querySelectorAll('.kpis')].filter(mine).flatMap((el) => KPI_DATA.get(el) || []);
    // Title of a distribution: the nearest heading before it (its card, or a sibling heading).
    const heading = (el) => {
      for (let n = el; n && n !== panel; n = n.parentElement) {
        for (let sib = n.previousElementSibling; sib; sib = sib.previousElementSibling) {
          const hh = sib.matches('h3, h4') ? sib : sib.querySelector && sib.querySelector(':scope > h3, :scope > .panel-head h3');
          if (hh && hh.textContent.trim()) return hh.textContent.trim();
        }
      }
      return '';
    };
    // Whatever a screen draws by its own hand registers itself in BAR_DATA or TABLE_DATA: the areas of the posture,
    // the techniques seen, the attack paths, the MITRE coverage, the services, the tokens and the lists of facts.
    const bars = [...panel.querySelectorAll('ul.bars, .donut, .score-days, .device-score-plot, .trendline, ul.domains, ul.techniques')].filter(mine).map((el) => {
      const d = BAR_DATA.get(el);
      return d ? Object.assign({ title: heading(el) }, d) : null;
    }).filter(Boolean);
    /** A title in bold over a paragraph, which on one line needs a colon ("Inventário iOS/iPadOS: …"). */
    const titled = (el) => el.tagName === 'STRONG' && /^(P|DIV|UL|OL)$/.test(el.nextElementSibling?.tagName || '') && !/[.:!?—]\s*$/.test(el.textContent);
    // Readable text of a block: its parts separated by spaces, without buttons and links.
    const clean = (el) => {
      const c = el.cloneNode(true);
      c.querySelectorAll('button, a.btn, .ins-act, .ins-ic, details, .svgw').forEach((x) => x.remove());
      const parts = [];
      const walk = (n) => { for (const ch of n.childNodes) { if (ch.nodeType === 3) parts.push(ch.nodeValue); else if (ch.nodeType === 1) { if (/^(P|DIV|LI|STRONG|SMALL|BR|UL|OL)$/.test(ch.tagName)) parts.push(' '); walk(ch); if (titled(ch)) parts.push(':'); } } };
      walk(c);
      return parts.join('').replace(/\s+/g, ' ').replace(/\s+([.,;:])/g, '$1').trim();
    };
    const toneIn = (el) => (['danger', 'warn', 'ok', 'info'].find((x) => el.classList.contains(x)) || 'info');
    const insights = [...panel.querySelectorAll('.insight, .insight-list > li')].filter(mine).map((el) => ({ text: clean(el.querySelector('div:not(.ins-ic):not(.ins-act)') || el), tone: toneIn(el) })).filter((x) => x.text);
    const alerts = [...panel.querySelectorAll('.alert.warn, .alert.danger')].filter((el) => mine(el) && !el.closest('.gate-foot')).flatMap((el) => {
      const items = [...el.querySelectorAll(':scope > ul.list > li')];
      return (items.length ? items : [el]).map((item) => ({ text: clean(item), tone: toneIn(el) }));
    }).filter((x) => x.text);
    const tables = [...panel.querySelectorAll('.dt, .overview-sources, .paths, .attack, ul.services, ul.tokens, dl.factlist')].filter(mine).map((el) => { const d = TABLE_DATA.get(el); return d ? Object.assign({ title: heading(el), block: !el.matches('.dt') }, d) : null; }).filter(Boolean);
    return Object.assign({}, meta, { kpis: kp, bars, insights, alerts, tables });
  }

  async function exportExcel(wrap, rows, columns, name, note) {
    const panel = wrap.closest('.panel[data-report]');
    const around = panel ? null : wrap.closest('.panel, .dlg')?.querySelector('h2, h3');
    const own = TABLE_DATA.get(wrap) || {};
    // Outside a report the file is named after the title around the table, then after the table itself.
    const sec = panel ? harvestPanel(panel) : { title: around?.textContent.trim() || own.sheet || t(name) };
    // The other tables have their own button. What a screen draws by its own hand has none, and goes along.
    const blocks = (sec.tables || []).filter((tb) => tb.block).map((tb) => ({ ...tb, note: t('Todos os registros') }));
    sec.tables = [{ rows: [...rows], columns, name, note, sheet: own.sheet || '', title: own.title || '' }, ...blocks];
    const title = sec.title || t(name);
    try {
      toast(t('Gerando o Excel…'), 'info', 2000);
      await buildWorkbook([sec], { title, file: `${name}-${stamp()}.xlsx`, scope: note || t('Visão atual da tabela') });
    } catch (e) {
      toast((J.scriptError(e) ? t('Não foi possível gerar o Excel.') : e.message) + ' ' + t('Exportando em CSV.'), 'warn');
      await exportCsv(rows, columns, name);
    }
  }

  /** Views worth a section in the executive workbook (actions and administration are not reports). */
  const EXEC_VIEWS = ['overview', 'identity', 'inactive', 'mfa', 'guests', 'privileged', 'risk', 'devices', 'devicescore', 'apps', 'managed_apps', 'intune_assignments', 'ca', 'authpolicies', 'appsec', 'securescore', 'identityscore', 'posture', 'defender', 'aigov', 'copilot', 'changes', 'health', 'licensing', 'usage', 'mailboxes', 'storage', 'groups', 'domains'];
  const EXEC_DEFAULT = ['overview', 'identity', 'inactive', 'mfa', 'privileged', 'risk', 'devices', 'posture', 'ca', 'securescore', 'licensing', 'mailboxes', 'storage'];
  /** The screens that are reports, as this profile has them and in the order of the menu. "off": a permission that
      still waits for an administrator locks the screen, as it does in the menu. */
  function reportScreens() {
    const reports = App.me.reports || [];
    const blocked = new Set((App.me.permissions || {}).blocked || []);
    return NAV.flatMap((g) => g.items.filter(([id, , req]) => EXEC_VIEWS.includes(id) && (!req || [].concat(req).every((x) => reports.includes(x))))
      .map(([id, label, req, ic]) => ({ id, label, group: g.label, icon: ic, off: blocked.has(id) || [].concat(req || []).some((x) => blocked.has(x)) })));
  }
  /** Renders views off-screen (the same code that draws the screen), waits for their reports and collects what they show.
      onStep also receives what a view delivered. "fresh" asks Microsoft again instead of taking what this tab holds. */
  async function harvestViews(ids, onStep, signal, { fresh = false } = {}) {
    const holder = h('div', { class: 'harvest', 'aria-hidden': 'true' });
    document.body.append(holder);
    const out = [];
    const givenUp = new Promise((done) => signal?.addEventListener('abort', done, { once: true }));
    try {
      for (const id of ids) {
        if (signal?.aborted) break;
        const label = (NAV.flatMap((g) => g.items).find(([k]) => k === id) || [id, id])[1];
        onStep(id, 'run');
        App.harvesting = [];
        App.harvestFresh = fresh;
        let el = null, waits = [];
        try { el = views[id](); holder.append(el); waits = App.harvesting || []; } catch (e) {
          const broken = { view: id, title: t(label), issue: 'screen', error: J.scriptError(e) ? t('Não foi possível mostrar esta tela') : e.message };
          out.push(broken);
          onStep(id, 'error', [broken]);
          continue;
        } finally { App.harvesting = null; App.harvestFresh = false; }
        await Promise.race([Promise.allSettled(waits), givenUp]);
        if (signal?.aborted) { el.remove(); break; } // the reports already asked for stay in this tab's memory
        await sleep(60);
        const panels = el.matches('.panel[data-report]') ? [el] : [...el.querySelectorAll('.panel[data-report]')];
        const mine = [];
        if (!panels.length) mine.push({ view: id, title: t(label), issue: 'none', error: t('A seção não retornou um relatório.') });
        let ok = false;
        for (const panel of panels) {
          const sec = harvestPanel(panel);
          sec.view = id;
          sec.report = sec.title;
          sec.title = t(label) + (panels.length > 1 && sec.title && sec.title !== t(label) ? ' — ' + sec.title : '');
          sec.short = t(SHEET_NAMES[id] || label);
          sec.tables = sec.tables.map((tb, i) => ({ rows: tb.rows, columns: tb.columns, name: tb.name, note: t('Todos os registros'), sheet: tb.sheet || (i ? sec.short + ' · ' + (tb.title || num(i + 1)) : sec.short) }));
          if (!sec.error) ok = true;
          mine.push(sec);
        }
        out.push(...mine);
        onStep(id, ok ? 'done' : 'error', mine);
        el.remove();
      }
    } finally { holder.remove(); }
    return out;
  }
  function executiveDialog() {
    const boxes = reportScreens().map(({ id, label, icon: ic, off }) => {
      const cb = h('input', { type: 'checkbox', value: id, checked: !off && EXEC_DEFAULT.includes(id), disabled: off });
      const st = h('span', { class: 'xs-st' });
      return { id, cb, st, el: h('label', { class: 'xs-item' + (off ? ' off' : '') }, cb, icon(ic), h('span', null, label), st) };
    });
    const go = h('button', { class: 'btn primary', type: 'button' }, icon('sheet'), 'Gerar Excel executivo');
    const all = h('button', { class: 'btn sm', type: 'button', onclick: () => boxes.forEach((b) => { if (!b.cb.disabled) b.cb.checked = true; }) }, 'Selecionar todos');
    const none = h('button', { class: 'btn sm', type: 'button', onclick: () => boxes.forEach((b) => { b.cb.checked = false; }) }, 'Limpar');
    const msg = h('div');
    const body = h('div', { class: 'xs' },
      h('p', { class: 'lead-sm' }, 'Uma pasta de trabalho do Excel com o resumo executivo (indicadores, gráficos e destaques de cada área) e uma planilha filtrável por relatório.'),
      h('div', { class: 'xs-tools' }, all, none),
      h('div', { class: 'xs-grid' }, ...boxes.map((b) => b.el)),
      h('p', { class: 'muted small' }, 'Relatórios ainda não gerados nesta sessão são consultados agora no Microsoft Graph — em tenants grandes pode levar alguns minutos. Tudo é montado no seu navegador.'),
      msg, h('div', { class: 'act-foot' }, go));
    // Closing the dialog gives the workbook up: no report is asked for after that and nothing is downloaded later.
    const stop = new AbortController();
    const d = J.dialog({ title: t('Relatório executivo (Excel)'), body: h('div', { class: 'dlg-body' }, body), wide: true, onClose: () => stop.abort() });
    go.onclick = async () => {
      const ids = boxes.filter((b) => b.cb.checked).map((b) => b.id);
      if (!ids.length) { msg.className = 'alert warn'; msg.textContent = t('Selecione pelo menos um relatório.'); return; }
      go.disabled = all.disabled = none.disabled = true;
      boxes.forEach((b) => { b.cb.disabled = true; b.st.textContent = ids.includes(b.id) ? t('Na fila') : ''; b.st.className = 'xs-st'; });
      msg.className = ''; msg.textContent = '';
      try {
        const secs = await harvestViews(ids, (id, state) => {
          const b = boxes.find((x) => x.id === id);
          if (!b) return;
          b.st.className = 'xs-st ' + state;
          b.st.textContent = t({ run: 'Gerando…', done: 'Pronto', error: 'Falhou' }[state] || '');
        }, stop.signal);
        if (stop.signal.aborted) return;
        if (!secs.length || secs.every((x) => x.error)) throw new Error(t('Nenhuma seção pôde ser gerada: {s}', { s: (secs.find((x) => x.error) || {}).error || t('sem dados') }));
        const ten = App.me.tenant || {};
        await buildWorkbook(secs, { title: t('Relatório executivo — {s}', { s: ten.name || ten.domain || '' }), file: `relatorio-executivo-${stamp()}.xlsx`, scope: t('{n} seção(ões)', { n: num(secs.length) }), exec: true, signal: stop.signal });
        if (stop.signal.aborted) return;
        msg.className = 'alert ok'; msg.textContent = t('Excel gerado. Verifique os downloads do navegador.');
      } catch (e) {
        msg.className = 'alert danger'; msg.textContent = J.scriptError(e) ? t('Não foi possível gerar o Excel.') : e.message;
      } finally { go.disabled = all.disabled = none.disabled = false; boxes.forEach((b) => { if (!b.el.classList.contains('off')) b.cb.disabled = false; }); }
    };
    return d;
  }

  async function exportCsv(rows, columns, name) {
    const cols = columns.filter((c) => c.label);
    const headers = cols.map((c) => t(c.xlLabel || c.label));
    const decimalComma = !String(CFG.intl || 'pt-BR').toLowerCase().startsWith('en');
    const separator = decimalComma ? ';' : ',';
    const parts = ['\ufeff', headers.map(quoteCsvField).join(separator)];
    let block = [];
    for (const row of [...rows]) {
      const pause = breathe();
      if (pause) await pause;
      const cells = cols.map((c) => {
        const value = c.export ? c.export(row) : (c.value ? c.value(row) : row[c.key]);
        if (noMoment(value)) return quoteCsvField('');
        if (typeof value === 'number' && Number.isFinite(value)) {
          const digits = String(value);
          return '"' + (decimalComma ? digits.replace('.', ',') : digits) + '"';
        }
        const label = (v) => verbatimColumn(c.key) ? String(v ?? '') : t(String(v ?? ''));
        const text = Array.isArray(value) ? value.map(label).join('; ') : typeof value === 'boolean' ? yesNo(value) : (value instanceof Node ? value.textContent : label(value));
        return quoteCsvField(text);
      });
      block.push('\r\n' + cells.join(separator));
      if (block.length === 1000) { parts.push(block.join('')); block = []; }
    }
    if (block.length) parts.push(block.join(''));
    const blob = new Blob(parts, { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `${name}-${stamp()}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  /** Clock of the user, for file names: in the evening in Brazil, UTC is already the next day. */
  const stamp = (now = new Date()) => new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 16).replace(/[:T]/g, '-');

  /* ------------------------------------------------------------- local report engine
     One WebAssembly instance for tables and the posture screen. A table never
     waits for it and still works with an older module or with Wasm disabled. */
  const canOrder = (length) => length >= 5000 && length <= 500000;
  // Only these bounded, ASCII-only timestamps can use the ISO path. Other
  // strings stay with the locale-aware comparator. See engine/src/table.rs.
  const ISO_WIDTH = 36;
  const isoKey = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?)?$/;
  const Engine = {
    loading: null,
    module: null,
    load() {
      if (!Engine.loading) {
        Engine.loading = (async () => {
          if (typeof WebAssembly !== 'object' || !CFG.engineUrl) throw new Error('WebAssembly');
          const response = await fetch(CFG.engineUrl, { credentials: 'same-origin' });
          if (!response.ok) throw new Error('engine ' + response.status);
          const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
          Engine.module = instance.exports;
          return Engine.module;
        })();
        Engine.loading.catch(() => { Engine.loading = null; }); // the next screen tries again
      }
      return Engine.loading;
    },
    orderedRows(entries, direction) {
      const x = Engine.module;
      if (!x?.j365_order || !canOrder(entries.length)) return null;
      let dates, previous, ordered = true, missing = false;
      for (const { value } of entries) {
        if (value == null || value === '' || noMoment(value)) { missing = true; continue; }
        const date = typeof value === 'string';
        if (dates === undefined) dates = date;
        if (date !== dates) return null;
        if (date ? !x.j365_order_iso || value.length >= ISO_WIDTH || !isoKey.test(value) : !Number.isFinite(value)) return null;
        if (missing || (previous !== undefined && (direction < 0 ? value > previous : value < previous))) ordered = false;
        previous = value;
      }
      if (ordered) return entries.map(({ row }) => row);
      const bytes = (dates ? ISO_WIDTH : 8) * entries.length;
      try {
        const at = x.j365_alloc(bytes);
        try {
          if (dates) {
            // j365_alloc zeroes every slot. Keep unknown dates empty, and
            // preserve the literal suffix and precision without Date.parse.
            const keys = new Uint8Array(x.memory.buffer, at, bytes);
            for (let i = 0; i < entries.length; i++) {
              const value = entries[i].value;
              if (!value || noMoment(value)) continue;
              for (let j = 0; j < value.length; j++) keys[i * ISO_WIDTH + j] = value.charCodeAt(j);
            }
            if (!x.j365_order_iso(at, bytes, direction < 0)) return null;
          } else {
            const keys = new DataView(x.memory.buffer, at, bytes);
            for (let i = 0; i < entries.length; i++) {
              const value = entries[i].value;
              keys.setFloat64(i * 8, typeof value === 'number' ? value : NaN, true);
            }
            if (!x.j365_order(at, bytes, direction < 0)) return null;
          }
          // Only row positions come back. The engine may have grown its memory.
          const indices = new DataView(x.memory.buffer, at, entries.length * 4);
          return entries.map((_, i) => entries[indices.getUint32(i * 4, true)].row);
        } finally { x.j365_free(at, bytes); }
      } catch { return null; }
    },
  };

  /* ------------------------------------------------------------- table */
  /* select: { set: Set, id: (r) => key, can: (r) => bool, why: (r) => tooltip, onChange: () => void } */
  const searchText = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const isoMoment = /^\d{4}-\d{2}-\d{2}(?:T|$)/;
  /* A language switch draws the screen again. Its tables reopen as the reader left them. */
  let reopening = null;
  const keepTables = () => { reopening = new Map([...root.querySelectorAll('.dt')].flatMap((el) => (el.snapshot ? [el.snapshot()] : []))); };

  const PAPER_ROWS = 500; // the longest list that prints whole
  function DataTable({ rows, columns, filters = [], facets = [], segments = null, searchKeys, name, pageSize = 50, onRowClick, emptyText = 'Nenhum registro.', compact = false, select = null, onDraw = null, sheet = '' }) {
    filters = (filters || []).filter(Boolean); // views may pass conditional filters as null
    const state = { q: '', filter: filters.find((f) => f.default)?.id || null, seg: (segments && segments.value) || 'all', sort: null, dir: 1, page: 0, pageSize };
    const pageSizes = [...new Set([pageSize, 25, 50, 100, 250, 500])].sort((a, b) => a - b);
    const shown = columns.filter((c) => !c.exportOnly);
    const width = Math.min(860, shown.length * 145 + (select ? 46 : 0));
    const wrap = h('div', { class: 'dt' + (compact ? ' compact' : ''), style: '--table-min: ' + width + 'px' });
    const segBar = segments ? h('div', { class: 'segbar', role: 'group', 'aria-label': segments.label || 'Segmentos' }) : null;
    const toolbar = h('div', { class: 'toolbar' });
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtros' });
    let qTimer = null; // large tenants: don't filter on every keystroke
    const search = h('input', { type: 'search', placeholder: 'Pesquisar…', 'aria-label': 'Pesquisar…', oninput: (e) => {
      state.q = searchText(e.target.value);
      state.page = 0;
      clearTimeout(qTimer);
      qTimer = setTimeout(() => draw(false), rows.length > 2000 ? 100 : 40);
    } });
    const count = h('span', { class: 'muted small count', role: 'status', 'aria-atomic': 'true' });
    const btnCsv = h('button', { class: 'btn sm', type: 'button', title: 'Exportar os resultados em CSV', onclick: (e) => { const b = e.currentTarget; b.disabled = true; exportCsv(current(), columns, name).finally(() => { b.disabled = false; }); } }, raw('CSV'));
    const btnXlsx = h('button', { class: 'btn sm xl', type: 'button', title: 'Exportar os resultados em Excel', onclick: (e) => { const b = e.currentTarget; b.disabled = true; exportExcel(wrap, current(), columns, name, describe()).finally(() => { b.disabled = false; }); } }, raw('Excel'));
    const downloads = h('div', { class: 'tb-actions', role: 'group', 'aria-label': 'Exportar' }, icon('download'), btnCsv, btnXlsx);
    const onPaper = h('p', { class: 'on-paper' }); // what the search and the filters chose, in words: they do not print
    toolbar.append(h('label', { class: 'search' }, icon('search'), search), onPaper, count);
    const tablewrap = h('div', { class: 'tablewrap', tabindex: '0', role: 'region', 'aria-label': 'Tabela de resultados' });
    // The first column stays while the others scroll, and a shade on an edge says that there is more on that side.
    const frame = h('div', { class: 'table-frame' }, tablewrap);
    const edges = () => {
      frame.classList.toggle('from', tablewrap.scrollLeft > 1);
      frame.classList.toggle('more', tablewrap.scrollWidth - tablewrap.clientWidth - tablewrap.scrollLeft > 1);
      frame.style.setProperty('--bar', Math.max(0, tablewrap.offsetWidth - tablewrap.clientWidth - 2 || 0) + 'px'); // the vertical scroll bar
    };
    tablewrap.addEventListener('scroll', edges, { passive: true });
    const columnOptions = shown.flatMap((col, i) => col.label ? [h('option', { value: String(i + (select ? 1 : 0)) }, col.label)] : []);
    let columnObserver = null;
    if (columnOptions.length > 1) {
      const jump = h('select', { class: 'j365-input column-jump', 'aria-label': 'Ir para coluna', onchange: (event) => {
        const input = event.currentTarget;
        if (input.value === '') return;
        const cell = tablewrap.querySelector('thead tr')?.children[Number(input.value)];
        if (cell) {
          tablewrap.scrollLeft += cell.getBoundingClientRect().left - tablewrap.getBoundingClientRect().left - tablewrap.clientLeft;
          const target = cell.querySelector('button') || cell;
          if (target === cell) cell.tabIndex = -1;
          target.focus({ preventScroll: true });
        }
        input.value = '';
      } }, h('option', { value: '' }, 'Ir para coluna'), ...columnOptions);
      toolbar.append(jump);
      if (typeof ResizeObserver === 'function') {
        jump.hidden = true;
        columnObserver = new ResizeObserver(() => {
          const width = tablewrap.clientWidth;
          if (!width) return;
          if (name === 'intune-apps') tablewrap.style.setProperty('--app-table-viewport', width + 'px');
          jump.hidden = tablewrap.scrollWidth <= width + 1;
          edges();
        });
        columnObserver.observe(tablewrap);
      }
    }
    toolbar.append(downloads);
    const selectedFacets = new Map(facets.filter(f => f.initialValue).map(f => [f.key, String(f.initialValue)]));
    const facetBar = facets.length ? h('div', { class: 'facet-bar', role: 'group', 'aria-label': 'Filtros' }) : null;
    const facetInputs = facets.map(({ key, label }) => {
      const input = h('select', { class: 'j365-input', 'aria-label': label, onchange: () => {
        if (input.value === '') selectedFacets.delete(key);
        else selectedFacets.set(key, input.value.slice(1));
        state.page = 0;
        draw(false);
      } });
      facetBar.append(h('label', null, h('span', null, label), input));
      return { key, label, input };
    });
    const emptyState = h('div', { class: 'dt-empty', hidden: true });
    const pager = h('div', { class: 'pager' });
    wrap.append(...(segBar ? [segBar] : []), toolbar, ...(facetBar ? [facetBar] : []), chips, frame, emptyState, pager);

    const keys = searchKeys || columns.map((c) => c.key).filter(Boolean);
    const searchable = keys.map((key) => columns.find((col) => col.key === key) || { key });
    const segItem = () => (segments ? segments.items.find((x) => x.id === state.seg) : null);
    function base() { const sg = segItem(); return sg && sg.fn ? rows.filter(sg.fn) : rows; }
    // Search matches what the reader sees (label, translation, localized date) and the raw value behind it.
    // Build localized search terms only when needed. Reuse common labels across large inventories.
    const terms = new Map();
    function hay(value) {
      if (Array.isArray(value)) return value.map(hay).join(' ');
      if (value == null || typeof value === 'object' || value === '') return '';
      const key = String(value);
      if (typeof value === 'number') return Math.abs(value) < 1000 && Number.isInteger(value) ? key : key + ' ' + num(value);
      if (terms.has(key)) return terms.get(key);
      if (isoMoment.test(key)) return key.toLowerCase();
      const translated = t(key);
      const term = searchText(translated === key ? key : key + ' ' + translated);
      if (terms.size < 2048 && key.length < 96) terms.set(key, term);
      return term;
    }
    /** Visits the texts of a cell (raw, shown, exported) until one of them satisfies the test. */
    function cellSome(col, row, test) {
      const own = row[col.key];
      if (own !== null && own !== undefined && typeof own !== 'boolean' && test(hay(own))) return true;
      const value = col.value ? col.value(row) : own;
      if (value !== own && typeof value !== 'boolean' && test(hay(value))) return true;
      const out = col.export ? col.export(row) : own;
      return out !== own && out !== value && typeof out !== 'boolean' && test(hay(out));
    }
    let indexed = new WeakMap(), indexChars = 0, nextRow = 0, indexPending = false, lastSearch = null;
    // Index only after the reader enters search. Small idle slices keep typing and scrolling responsive.
    function warmIndex() {
      if (indexPending || rows.length < 2000 || nextRow >= rows.length || indexChars >= 8000000 || !wrap.isConnected) return;
      indexPending = true;
      const fill = () => {
        indexPending = false;
        if (!wrap.isConnected) return;
        const until = performance.now() + 5;
        while (nextRow < rows.length && indexChars < 8000000 && performance.now() < until) {
          const row = rows[nextRow++];
          let text = '';
          for (const col of searchable) cellSome(col, row, (term) => { text += term + '\u0000'; return false; });
          indexed.set(row, text);
          indexChars += text.length;
        }
        warmIndex();
      };
      if (window.requestIdleCallback) window.requestIdleCallback(fill, { timeout: 180 });
      else setTimeout(fill, 16);
    }
    search.addEventListener('focus', warmIndex);
    search.addEventListener('input', warmIndex);
    // Formatting a date for every row is slow, so it waits for something like "28/12".
    const dateQuery = () => /^\d{1,2}\/[\d/]*$/.test(state.q);
    const showsDate = (row) => shown.some((col) => isoMoment.test(row[col.key] || '') && fmtDay(row[col.key]).includes(state.q));
    function matchesText(row) {
      const known = indexed.get(row);
      if (dateQuery() && showsDate(row)) return true;
      if (known !== undefined) return known.includes(state.q);
      const found = (term) => term.includes(state.q);
      return searchable.some((col) => cellSome(col, row, found));
    }
    function baseMatches() {
      // A longer query can only narrow the previous result within the same segment and chip.
      const scope = JSON.stringify([state.seg, state.filter, state.match?.key, state.match?.value, rows.length, dateQuery()]);
      if (state.q && lastSearch?.scope === scope && state.q.startsWith(lastSearch.q)) {
        if (state.q !== lastSearch.q) lastSearch = { scope, q: state.q, rows: lastSearch.rows.filter(matchesText) };
        return lastSearch.rows;
      }
      let out = base();
      const f = filters.find((x) => x.id === state.filter);
      if (f && f.fn) out = out.filter(f.fn);
      if (state.match) out = out.filter((r) => holds(r, state.match));
      if (state.q) {
        out = out.filter(matchesText);
        lastSearch = { scope, q: state.q, rows: out };
      }
      return out;
    }
    const collator = new Intl.Collator(CFG.intl || 'pt-BR', { numeric: true, sensitivity: 'base' });
    function compare(x, y) {
      if (typeof x !== 'string' || typeof y !== 'string') return x < y ? -1 : x > y ? 1 : 0;
      if (isoMoment.test(x) && isoMoment.test(y)) return x < y ? -1 : x > y ? 1 : 0;
      return collator.compare(x, y);
    }
    const facetValue = (row, key) => String(row[key] ?? '');
    /** Whether the row is one of those a number of the screen counted ("Sem MFA: 12" opens these twelve). */
    const holds = (row, { key, value, fn }) => (fn ? fn(row) : Array.isArray(row[key]) ? row[key].includes(value) : row[key] === value);
    /** How the filter by a value is named now: in the language of the screen when the caller gave a function. */
    const matchLabel = () => { const label = state.match.label; return String(typeof label === 'function' ? label() : label); };
    function matchesFacets(row, except) {
      for (const [key, value] of selectedFacets) if (key !== except && facetValue(row, key) !== value) return false;
      return true;
    }
    function current(pool = baseMatches()) {
      let out = selectedFacets.size ? pool.filter((row) => matchesFacets(row)) : pool;
      if (state.sort) {
        const col = columns.find((c) => c.key === state.sort);
        const val = (r) => {
          const v = col.sortValue ? col.sortValue(r) : (col.value ? col.value(r) : r[col.key]);
          if (Array.isArray(v)) return v.map((x) => cellText(col.key, x)).join(', ');
          return typeof v === 'string' && v && !isoMoment.test(v) ? cellText(col.key, v) : v;
        };
        const empty = (value) => value === null || value === undefined || value === '' || noMoment(value);
        const entries = out.map((row) => ({ row, value: val(row) }));
        const ordered = Engine.orderedRows(entries, state.dir);
        if (ordered) return ordered;
        out = entries.sort(({ value: x }, { value: y }) => {
          if (x === y || (empty(x) && empty(y))) return 0;
          if (empty(x)) return 1;
          if (empty(y)) return -1;
          return compare(x, y) * state.dir;
        }).map(({ row }) => row);
      }
      return out;
    }
    let lastFacetState = '';
    function drawFacets(pool) {
      if (!facetInputs.length) return;
      const signature = JSON.stringify([state.q, state.seg, state.filter, state.match?.key, state.match?.value, [...selectedFacets]]);
      if (signature === lastFacetState) return;
      lastFacetState = signature;
      for (const { key, input } of facetInputs) {
        const counts = new Map();
        for (const row of pool) {
          if (!matchesFacets(row, key)) continue;
          const value = facetValue(row, key);
          counts.set(value, (counts.get(value) || 0) + 1);
        }
        const active = selectedFacets.get(key);
        if (active !== undefined && !counts.has(active)) counts.set(active, 0);
        const values = [...counts.keys()].sort(collator.compare);
        input.replaceChildren(h('option', { value: '' }, 'Todas'), ...values.map((v) =>
          h('option', { value: '=' + v }, raw((v || t('Não informado')) + ' (' + num(counts.get(v)) + ')'))));
        input.value = active === undefined ? '' : '=' + active;
      }
    }
    function drawSegs() {
      if (!segBar) return;
      segBar.innerHTML = '';
      if (segments.label) segBar.append(h('span', { class: 'seg-label' }, segments.label));
      for (const sg of segments.items) {
        const n = sg.fn ? rows.filter(sg.fn).length : rows.length;
        if (!n && !sg.always && sg.id !== 'all' && sg.id !== state.seg) continue;
        const on = state.seg === sg.id;
        segBar.append(h('button', { type: 'button', class: 'seg' + (on ? ' on' : '') + (n ? '' : ' zero'), 'aria-pressed': on ? 'true' : 'false', title: n ? null : t('Nenhum registro neste segmento da consulta.'), onclick: () => { state.seg = sg.id; state.page = 0; if (segments.onChange) segments.onChange(sg.id); draw(); segBar.querySelector('.seg.on')?.focus({ preventScroll: true }); } }, sg.icon ? sg.icon.cloneNode(true) : null, h('span', null, sg.label), h('span', { class: 'chip-n' }, raw(num(n)))));
      }
    }
    function drawChips() {
      chips.innerHTML = '';
      chips.hidden = !filters.length && !state.match;
      // Drill-down from a distribution bar: exact value, removable.
      if (state.match) chips.append(h('button', { type: 'button', class: 'chip active match', title: t('Remover filtro'), 'aria-label': t('Remover filtro') + ': ' + matchLabel(), onclick: () => { state.match = null; state.page = 0; draw(); (chips.querySelector('.chip') || search).focus({ preventScroll: true }); } }, raw(matchLabel()), h('span', { class: 'chip-x', 'aria-hidden': 'true' }, raw('✕'))));
      const pool = base();
      for (const [i, f] of filters.entries()) {
        const n = f.fn ? pool.filter(f.fn).length : pool.length;
        chips.append(h('button', { class: 'chip' + (state.filter === f.id ? ' active' : ''), type: 'button', 'data-filter-index': i, 'aria-pressed': state.filter === f.id ? 'true' : 'false', onclick: () => {
          state.filter = state.filter === f.id ? null : f.id;
          state.page = 0;
          draw();
          chips.querySelector('[data-filter-index="' + i + '"]')?.focus({ preventScroll: true });
        } }, t(f.label), h('span', { class: 'chip-n' }, raw(num(n)))));
      }
    }
    /** The numbers outside the table count every row: opening one of them starts from a clean table. */
    function clearCriteria() {
      clearTimeout(qTimer);
      lastSearch = null; // two numbers may have the same name and other rows ("Windows Hello", registered and by default)
      lastFacetState = '';
      state.q = ''; search.value = ''; state.match = null; state.filter = null; state.page = 0;
      selectedFacets.clear();
      if (segments && state.seg !== 'all' && segments.items.some((s) => s.id === 'all')) {
        state.seg = 'all';
        segments.onChange?.('all');
      }
    }
    const open = () => { draw(); wrap.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    const drawn = (data) => { if (onDraw) { try { onDraw(data); } catch (e) { /* the caller's widget is gone */ } } };
    let paintSelection = () => {};
    /** A tick changes only the counters around the rows: the table stays where the reader left it. */
    function ticked(row, data) {
      const f = filters.find((x) => x.id === state.filter);
      if (f?.fn && !f.fn(row)) draw();
      else { drawChips(); paintSelection(); drawn(data); }
      select.onChange?.();
    }
    let lastData = null, prepared = false;
    // Load only on interest in sorting a large table. The first click may
    // precede the download, in which case the JS comparison above still runs.
    function prepareOrder() {
      if (prepared) return;
      prepared = true;
      Engine.load().catch(() => {});
    }
    /** samePage: another page of the rows already filtered and sorted (a page turn does not search again). */
    function draw(updateOptions = true, samePage = false) {
      if (updateOptions) {
        drawSegs();
        drawChips();
      }
      const pool = samePage && lastData ? null : baseMatches();
      if (pool) drawFacets(pool);
      const data = pool ? current(pool) : lastData;
      lastData = data;
      count.textContent = t('{a} de {b}', { a: num(data.length), b: num(rows.length) });
      onPaper.textContent = describe();
      const pages = Math.max(1, Math.ceil(data.length / state.pageSize));
      state.page = Math.min(state.page, pages - 1);
      const slice = data.slice(state.page * state.pageSize, (state.page + 1) * state.pageSize);
      let selTh = null;
      if (select) {
        const pool = data.filter((r) => select.can(r));
        const all = h('input', { type: 'checkbox', 'aria-label': 'Selecionar todos os resultados', title: t('Selecionar todos os resultados ({n})', { n: num(pool.length) }), disabled: !pool.length, onclick: (e) => {
          e.stopPropagation();
          const add = pool.some((r) => !select.set.has(select.id(r)));
          for (const r of pool) { if (add) select.set.add(select.id(r)); else select.set.delete(select.id(r)); }
          const top = tablewrap.scrollTop;
          draw();
          tablewrap.scrollTop = top;
          tablewrap.querySelector('thead input')?.focus({ preventScroll: true });
          select.onChange?.();
        } });
        paintSelection = () => {
          const on = pool.filter((r) => select.set.has(select.id(r))).length;
          all.checked = pool.length > 0 && on === pool.length;
          all.indeterminate = on > 0 && on < pool.length;
        };
        paintSelection();
        selTh = h('th', { class: 'sel' }, all);
      }
      const headings = shown.map((c, index) => {
        if (!c.key || !c.label) return h('th', { scope: 'col' }, c.label);
        const sorted = state.sort === c.key;
        const sort = () => {
          state.dir = sorted ? -state.dir : 1;
          state.sort = c.key;
          state.page = 0;
          draw(false);
          tablewrap.querySelector('[data-sort-column="' + index + '"]')?.focus({ preventScroll: true });
        };
        return h('th', { scope: 'col', class: sorted ? 'sorted' : '', 'aria-sort': sorted ? (state.dir > 0 ? 'ascending' : 'descending') : null },
          h('button', { class: 'dt-sort', type: 'button', 'data-sort-column': index, onclick: sort }, c.label, h('span', { class: 'arrow', 'aria-hidden': 'true' }, raw(sorted ? (state.dir > 0 ? '▲' : '▼') : '↕'))));
      });
      const thead = h('thead', null, h('tr', null, selTh, ...headings));
      if (!prepared && canOrder(rows.length)) {
        thead.addEventListener('pointerenter', prepareOrder, { once: true });
        thead.addEventListener('focusin', prepareOrder, { once: true });
        thead.addEventListener('click', prepareOrder, { capture: true, once: true });
      }
      const tbody = h('tbody');
      emptyState.replaceChildren();
      emptyState.hidden = slice.length > 0;
      if (!slice.length) {
        const filtered = rows.length > 0 && (state.q || state.filter || state.match || state.seg !== 'all' || selectedFacets.size);
        const reset = () => { clearCriteria(); draw(); search.focus(); };
        emptyState.append(h('p', null, filtered ? 'Nenhum resultado para os filtros atuais.' : emptyText));
        if (filtered) emptyState.append(h('button', { class: 'btn sm', type: 'button', onclick: reset }, 'Limpar filtros'));
      }
      for (const r of slice) {
        // Enter or Space on the row opens it; the same keys on a control inside the row belong to the control.
        const tr = h('tr', onRowClick ? { class: 'clickable', tabindex: '0', 'aria-haspopup': 'dialog', 'aria-keyshortcuts': 'Enter', onclick: () => onRowClick(r), onkeydown: (e) => { if (e.target === tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRowClick(r); } } } : null);
        if (select) {
          const ok = select.can(r), key = select.id(r);
          if (ok && select.set.has(key)) tr.classList.add('selected');
          tr.append(h('td', { class: 'sel', onclick: (e) => e.stopPropagation() }, h('input', { type: 'checkbox', 'aria-label': 'Selecionar', disabled: !ok, title: ok ? null : (select.why ? select.why(r) : null), checked: ok && select.set.has(key), onchange: (e) => { if (e.target.checked) select.set.add(key); else select.set.delete(key); tr.classList.toggle('selected', e.target.checked); ticked(r, data); } })));
        }
        for (const c of shown) {
          const td = h('td', { class: c.wrap ? 'wrap' : '' });
          const v = c.render ? c.render(r) : (c.value ? c.value(r) : r[c.key]);
          if (v instanceof Node) td.append(v); else { td.textContent = v === null || v === undefined || v === '' ? '—' : (Array.isArray(v) ? v.map((x) => cellText(c.key, x)).join(', ') : cellText(c.key, v)); td.title = td.textContent; }
          tr.append(td);
        }
        tbody.append(tr);
      }
      const horizontalOffset = tablewrap.scrollLeft;
      if (columnObserver && tablewrap.firstChild) columnObserver.unobserve(tablewrap.firstChild);
      const table = h('table', null, thead, tbody);
      tablewrap.replaceChildren(table);
      columnObserver?.observe(table);
      tablewrap.scrollLeft = horizontalOffset;
      tablewrap.scrollTop = 0;
      pager.innerHTML = '';
      const turn = (step) => {
        state.page += step;
        draw(false, true);
        const [back, next] = pager.querySelectorAll('button');
        const target = step > 0 ? (next.disabled ? back : next) : (back.disabled ? next : back);
        target.focus({ preventScroll: true });
      };
      pager.append(
        h('span', null, t('Página {a} de {b}', { a: state.page + 1, b: pages })),
        h('div', { class: 'pager-actions' },
          h('select', { class: 'j365-input', 'aria-label': 'Linhas por página', onchange: (e) => { state.pageSize = +e.target.value; state.page = 0; draw(); pager.querySelector('select')?.focus({ preventScroll: true }); } }, ...pageSizes.map((n) => h('option', { value: n, selected: n === state.pageSize }, t('{n}/página', { n })))),
          h('button', { class: 'btn sm', type: 'button', disabled: state.page === 0, onclick: () => turn(-1) }, '‹ Anterior'),
          h('button', { class: 'btn sm', type: 'button', disabled: state.page >= pages - 1, onclick: () => turn(1) }, 'Próxima ›')
        )
      );
      drawn(data);
    }
    /** Human description of what the table shows right now (goes into the Excel file). */
    function describe() {
      const parts = [];
      const sg = segItem();
      if (sg && sg.id !== 'all') parts.push(t(segments.label || 'Segmento') + ': ' + t(sg.label));
      const f = filters.find((x) => x.id === state.filter);
      if (f) parts.push(t('Filtro') + ': ' + t(f.label));
      if (state.match) parts.push(matchLabel());
      for (const { key, label } of facetInputs) {
        if (selectedFacets.has(key)) parts.push(t(label) + ': ' + (selectedFacets.get(key) || t('Não informado')));
      }
      if (state.q) parts.push(t('Pesquisa') + ': "' + state.q + '"');
      return parts.length ? parts.join(' · ') : t('Todos os registros');
    }
    const left = reopening?.get(name);
    if (left) {
      reopening.delete(name);
      Object.assign(state, left.state);
      search.value = left.text;
      selectedFacets.clear();
      // A value written in the language of the screen (a state, a kind) does not exist after the switch: it is
      // dropped, instead of leaving an empty table behind a filter nobody can see.
      for (const [key, value] of left.facets) if (rows.some((row) => facetValue(row, key) === value)) selectedFacets.set(key, value);
      if (state.match && !rows.some((row) => holds(row, state.match))) { state.match = null; state.page = 0; }
    }
    draw();
    TABLE_DATA.set(wrap, { rows, columns, name, sheet: sheet ? t(sheet) : '', current: () => current() });
    wrap.snapshot = () => [name, { state: { ...state }, text: search.value, facets: [...selectedFacets] }];
    wrap.setFilter = (id) => { clearCriteria(); state.filter = id; open(); };
    wrap.hasFilter = (id) => filters.some((f) => f.id === id);
    wrap.holds = (key, value) => rows.some((row) => holds(row, { key, value }));
    wrap.currentRows = () => current();
    wrap.redraw = () => {
      indexed = new WeakMap();
      indexChars = 0;
      nextRow = 0;
      lastSearch = null;
      lastFacetState = '';
      lastData = null;
      draw();
      if (state.q) warmIndex();
    };
    /* On paper there is no next page to turn to: a list of a few sheets goes whole, and of a longer one goes the page
       that is open, whose number is printed under it. */
    let onScreen = null;
    const stops = () => [...tablewrap.querySelectorAll('button, input, a[href], tr[tabindex]')];
    wrap.toPaper = (printing) => {
      if (printing && !onScreen) {
        const all = current().length, whole = all > state.pageSize && all <= PAPER_ROWS;
        onScreen = { whole, page: state.page, pageSize: state.pageSize, top: tablewrap.scrollTop, focus: stops().indexOf(document.activeElement) };
        if (whole) {
          Object.assign(state, { page: 0, pageSize: all });
          draw(false, true);
        }
      } else if (!printing && onScreen) {
        const { whole, page, pageSize, top, focus } = onScreen;
        onScreen = null;
        if (whole) {
          Object.assign(state, { page, pageSize });
          draw(false, true);
          stops()[focus]?.focus({ preventScroll: true });
        }
        requestAnimationFrame(() => { tablewrap.scrollTop = top; });
      }
    };
    wrap.setSegment = (id) => { clearCriteria(); state.seg = id; segments?.onChange?.(id); open(); };
    // label: the name of the value as the tenant wrote it, or a function when it is a text of the screen (it follows the language).
    wrap.setMatch = (key, value, label) => { clearCriteria(); state.match = { key, value, label: label ?? value }; open(); };
    // The rows a number counted by a rule that has no filter of its own; the label is the one of the number, or a function.
    wrap.setRows = (label, fn) => { clearCriteria(); state.match = { key: '', value: label, fn, label: typeof label === 'function' ? label : () => t(label) }; open(); };
    wrap.setSearch = (q) => { clearCriteria(); state.q = searchText(q); search.value = q || ''; open(); };
    return wrap;
  }

  /* A set of numbers: { label, value, of, ofText, note, format, title, brief, onclick, cls, some }. `cls` is the tone of the
     number whatever it is; `some` is its tone while there is any: none of something bad is not painted as bad news, nor
     none of something good as good. */
  function kpis(items) {
    // NaN/Infinity (e.g. a sum over fields a partial payload does not carry) count as missing, never as "NaN".
    const missed = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && !isFinite(v));
    // A number nobody could read has no tone, here nor in the workbook: a dash in green would be good news.
    const list = items.filter(Boolean).map((k) => (missed(k.value) ? { ...k, cls: '' } : k.some ? { ...k, cls: +k.value > 0 ? k.some : '' } : k));
    const box = h('div', { class: 'kpis' });
    // The columns for each width, so that the rows come out as even as they can ("nine in eight" is five and four).
    // A value the screen writes itself (money) needs a wider cell: the same width takes fewer of them.
    const wide = list.some((k) => k.format);
    for (const capacity of [2, 3, 4, 5, 6, 7, 8]) {
      const rows = Math.max(1, Math.ceil(list.length / (wide ? Math.max(1, Math.floor(capacity * .75)) : capacity)));
      const columns = Math.max(1, Math.ceil(list.length / rows)), alone = list.length % columns;
      box.style.setProperty('--cols-' + capacity, columns);
      box.style.setProperty('--last-' + capacity, alone ? columns - alone + 1 : 1); // the last one closes its row
    }
    KPI_DATA.set(box, list);
    for (const k of list) {
      const v = h('span', { class: 'v' }, raw('—'));
      const missing = missed(k.value);
      const numeric = !missing && !isNaN(Number(k.value));
      // Share of a total ("12% do total") when the view says what the total is, or a note about the number.
      const part = !k.note && numeric && +k.of > 0 ? pctOf(Number(k.value), +k.of) : null;
      const share = k.note && !missing ? h('span', { class: 'kpi-of' }, raw(k.note)) : part !== null ? h('span', { class: 'kpi-of' }, raw(t(k.ofText || '{p} do total', { p: fmtPct(part) }))) : null;
      // The same share as a line: how much of the total the number is, before any reading.
      const meter = part !== null ? h('span', { class: 'kpi-meter', 'aria-hidden': 'true' }, part > 0 ? h('i', { style: `width:${Math.min(100, part).toFixed(1)}%` }) : null) : null;
      // Labels may break after "/" ("Enterprise/Education") instead of in the middle of a word, and never between "≥" and its number.
      const open = missing ? null : k.onclick; // a number that could not be read has no list behind it
      const el = h(open ? 'button' : 'div', { class: 'kpi ' + (missing ? 'unavailable' : k.cls || '') + (open ? ' link' : ''), type: open ? 'button' : null, onclick: open || null, title: k.title || (missing ? 'Não disponível' : null) },
        h('span', { class: 'l' }, raw(t(k.label).replace(/\//g, '/\u200b').replace(/([≥≤<>]) (?=\d)/g, '$1\u00a0'))), v, share, meter);
      if (missing) v.textContent = '—';
      else if (k.format) {
        // Money, a size in bytes: one line, fitted to the card by its length (the sheet does the arithmetic), and
        // whole in a tooltip for the card so narrow that even the smallest size does not fit.
        const written = String(k.format(k.value));
        v.classList.add('fmt');
        v.style.setProperty('--len', String(Math.max(4, [...written].length)));
        v.setAttribute('title', written);
        v.replaceChildren(h('span', null, raw(written)));
      }
      else if (numeric) v.textContent = num(Number(k.value));
      else {
        v.textContent = t(String(k.value));
        if (v.textContent !== '—') v.classList.add('txt');
      }
      box.append(el);
    }
    return h('div', { class: 'kstrip' }, box); // the frame is what the columns are measured by
  }
  /** Sets of numbers with a title: [title, icon, cards], …. Side by side while they fit, each as wide as its cards ask. */
  function kpiGroups(...groups) {
    return h('div', { class: 'kgroups' }, ...groups.filter(Boolean).map(([title, glyph, items]) => {
      const group = h('section', { class: 'kgroup' }, h('h3', null, icon(glyph), h('span', null, title)), kpis(items));
      group.style.setProperty('--n', items.filter(Boolean).length);
      return group;
    }));
  }
  /** A longer explanation: at hand for who asks, out of the way of who came for something else. */
  const explain = (title, ...paragraphs) => h('details', { class: 'counting' }, h('summary', null, icon('info'), h('span', null, title)), ...paragraphs.filter(Boolean).map((text) => (text instanceof Node ? text : h('p', null, text))));
  const counting = (...paragraphs) => explain('Como estes números são contados', ...paragraphs);

  /* Compact horizontal bars for distributions: [[label, count, onclick?, tone?], …]. Labels are translated.
     A row that counted none is left out; `every` keeps it (a short list whose zeros say something), and the one
     nobody could read as well, as a dash. */
  function barList(entries, total, opts = {}) {
    const read = ([, v]) => v !== null && v !== undefined && Number.isFinite(+v);
    const rows = entries.filter((row) => (read(row) && +row[1] > 0) || opts.every).slice(0, opts.limit || 40);
    if (!rows.length) return h('p', { class: 'muted small' }, 'Nenhum registro.');
    const max = Math.max(0, ...rows.filter(read).map(([, v]) => +v));
    const denominator = Number.isFinite(+total) && +total >= max ? +total : 0;
    const ul = h('ul', { class: 'bars' });
    BAR_DATA.set(ul, { items: rows.filter(read), total: denominator, opts });
    for (const row of rows) {
      const [label, value, , tone] = row, v = read(row) ? +value : null, onclick = v === null ? null : row[2];
      const width = v ? (100 * v) / (opts.relativeToLargest ? max : denominator || max) : 0;
      const li = h(onclick ? 'button' : 'li', { class: 'bar-row' + (onclick ? ' link' : ''), type: onclick ? 'button' : null, onclick: onclick || null },
        h('span', { class: 'bl' }, label), h('span', { class: 'bt', 'aria-hidden': 'true' }, width ? h('i', { style: `width:${width}%` + (tone ? `;background:${tint(tone)}` : '') }) : null),
        h('span', { class: 'bv' }, h('b', null, raw(opts.fmt && v !== null ? opts.fmt(v) : num(v))), denominator && v !== null ? h('small', null, raw(' · ' + fmtPct(100 * v / denominator))) : null));
      ul.append(onclick ? h('li', null, li) : li);
    }
    return ul;
  }

  /**
   * A new version of the portal reads more than the app of the tenant was granted. On arrival, once
   * for each set of missing permissions, the portal says what is new and why, and asks before
   * anything changes. The notice at the top of the page stays for whoever answers "not now".
   */
  function askForPermissions(perm, ten, u) {
    const missing = perm.missing || [];
    if (!missing.length || !['partial', 'blocked'].includes(perm.state)) return null;
    const mark = ten.id + '|' + [...missing].sort().join(' ');
    try {
      if (sessionStorage.getItem('j365.perm.asked') === mark) return null;
      sessionStorage.setItem('j365.perm.asked', mark);
    } catch (_) { /* without storage the question comes back with the next page */ }
    const perTenant = perm.mode === 'per_tenant';
    const can = !!(u.can && (perTenant ? u.can.updateTenantApp : u.can.manageAccess));
    const connect = perTenant && window.J365Landing && window.J365Landing.openConnect;
    const details = perm.details && perm.details.length ? perm.details : missing.map((name) => ({ name }));
    const readOnly = missing.every((name) => /\.Read(Basic)?\./.test(name));
    const roles = perTenant ? ((CFG.spa && CFG.spa.connectRoles) || []) : ['Global Administrator', 'Privileged Role Administrator'];
    let d = null;
    const apply = !can ? null : perTenant
      ? (connect ? h('button', { class: 'btn primary', type: 'button', onclick: () => { d.close(); connect({ tenantId: ten.id, update: true }); } }, 'Aplicar agora') : null)
      : h('a', { class: 'btn primary', href: perm.approveUrl }, 'Aprovar agora');
    const fact = (text) => h('li', null, icon('check'), h('span', null, text));
    const groups = new Map();
    for (const p of details) groups.set(p.module || '', [...(groups.get(p.module || '') || []), p]);
    const body = h('div', { class: 'dlg-body perm-ask' },
      h('p', null, raw(t('Esta versão do portal lê mais sinais do Microsoft 365. O aplicativo {s}, que já existe no seu tenant, precisa de {n} permissão(ões) a mais para liberar os relatórios abaixo.', { s: APP, n: missing.length }))),
      ...[...groups].map(([module, list]) => h('section', { class: 'perm-ask-group' },
        module ? h('h3', null, module) : null,
        h('ul', { class: 'perm-ask-list' }, ...list.map((p) => h('li', { title: p.why || null },
          h('code', null, raw(p.name)), h('span', null, p.unlocks || p.why || '')))))),
      h('ul', { class: 'cx-list' },
        readOnly ? fact('Somente leitura: nenhuma delas altera algo no tenant.') : null,
        fact('Delegadas: cada pessoa continua vendo só o que as funções dela no Microsoft Entra permitem.'),
        fact('Sem segredo e sem certificado, como hoje. O que já funciona continua funcionando.')),
      h('p', { class: 'perm-ask-how' }, raw(apply
        ? t(perTenant ? 'Ao aplicar, você entra de novo como administrador e o portal atualiza o aplicativo. Leva cerca de um minuto.' : 'Ao aprovar, a Microsoft mostra as permissões e pede a sua confirmação.')
        : t('Quem pode aplicar: {s}. Envie o link para uma dessas pessoas.', { s: roles.join(', ') }))),
      h('div', { class: 'perm-ask-act' },
        h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Agora não'),
        perm.approveUrl ? h('button', { class: 'btn', type: 'button', onclick: (e) => { J.copyText(perm.approveUrl, e.currentTarget); } }, 'Copiar link para o administrador') : null,
        apply));
    d = J.dialog({ title: raw(t('Novas permissões para o aplicativo do seu tenant')), body, wide: true, cls: 'perm-dlg' });
    return d;
  }

  function modal(title, body) {
    // The blocks of a dialog keep the same distance as the blocks of a report.
    if (body?.nodeName === 'DIV' && !body.className) body.className = 'rp-flow';
    const d = J.dialog({ title: typeof title === 'string' ? raw(title) : title, body: h('div', { class: 'dlg-body' }, body), wide: true });
    return { remove: d.close };
  }

  function kv(pairs) {
    const dl = h('dl', { class: 'kv' });
    for (const [k, v] of pairs) dl.append(h('dt', null, k), h('dd', null, v instanceof Node ? v : (Array.isArray(v) ? (v.length ? v.map((x) => t(String(x))).join(', ') : '—') : (v === null || v === undefined || v === '' ? '—' : t(String(v))))));
    return dl;
  }

  /* ------------------------------------------------------- executive visuals */
  /* The colour of each part of a chart, by name (--viz-<name> in portal.css, one set of steps for each theme). A tone
     says a state. Parts without one take the series in order, and past the last of them the grey of "Outros": the same
     colour never means two things. The steps were measured, not guessed: neighbours stay apart in both themes, also for
     who does not tell red from green. */
  const tints = (items) => { let k = 0; return items.map(([, , , tone]) => tone || (++k <= XL.palette.length ? String(k) : 'muted')); };
  const tint = (name) => `var(--viz-${name})`;
  const pctOf = (a, b) => (a !== null && a !== undefined && a !== '' && Number.isFinite(+a) && Number.isFinite(+b) && +b > 0 ? 100 * a / b : null);
  const fmtPct = (p) => {
    if (p === null || p === undefined || !Number.isFinite(+p)) return '—';
    if (p > 0 && p < 1) return '<1%';
    if (p > 99 && p < 100) return '>99%';
    return num(Math.round(p)) + '%';
  };
  /** Tone of a share: higher is better (≥ ok → ok, ≥ warn → warn, else danger), or lower is better with invert. */
  const toneFor = (p, ok = 90, warn = 75, invert = false) => (p === null || p === undefined || !isFinite(p) ? 'info' : invert ? (p <= ok ? 'ok' : p <= warn ? 'warn' : 'danger') : (p >= ok ? 'ok' : p >= warn ? 'warn' : 'danger'));
  /** A drawing is built node by node: no number or colour of a chart goes through markup. */
  const svgNode = (tag, attrs, ...children) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v);
    el.append(...children.flat().filter(Boolean));
    return el;
  };
  /** Keep the exact localized value and scale its type within the gauge. */
  function ring(spec) {
    const pct = Number(spec.pct);
    const C = 2 * Math.PI * 52, target = (C * (1 - Math.min(100, Math.max(0, pct)) / 100)).toFixed(2);
    const pctText = spec.pctText || fmtPct(pct);
    const el = h('div', { class: 'ring ' + (spec.tone || 'info'), role: 'img', 'aria-label': pctText + ' — ' + t(spec.label || '') });
    el.style.setProperty('--label-length', Math.max(1, Array.from(pctText).length));
    // Drawn in from empty, and already whole for who asked for less motion.
    const value = svgNode('circle', { class: 'ring-val', cx: 60, cy: 60, r: 52, 'stroke-dasharray': C.toFixed(2), 'stroke-dashoffset': J.RM ? target : C.toFixed(2), transform: 'rotate(-90 60 60)' });
    el.append(svgNode('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }, svgNode('circle', { class: 'ring-track', cx: 60, cy: 60, r: 52 }), value),
      h('div', { class: 'ring-txt' }, h('b', null, raw(pctText))));
    if (pct === 0) el.classList.add('ring-empty');
    if (!J.RM) requestAnimationFrame(() => requestAnimationFrame(() => { value.style.strokeDashoffset = target; }));
    return el;
  }
  /** Donut + legend for a distribution [[label, value, onclick?, tone?]] — read by the Excel export like bar lists. */
  function donut(entries, { total = null, center = null, centerLabel = '', fmt = null, key = '', every = false } = {}) {
    // The colours are named before the empty parts leave: a part keeps its own whichever the others are.
    const names = tints(entries);
    const items = entries.map(([label, v, onclick], i) => [label, v, onclick, names[i]]).filter(([, v]) => v !== null && Number.isFinite(+v) && (+v > 0 || every));
    const sum = items.reduce((a, [, v]) => a + (+v || 0), 0);
    const knownTotal = total !== null && Number.isFinite(+total) && +total >= 0;
    // Overlapping counts cannot partition a circle. A partial partition includes its unclassified remainder.
    if (knownTotal && sum > +total) return barList(entries, total, { fmt, key });
    const base = knownTotal ? +total : sum;
    if (base > sum) items.push([t('Sem classificação'), base - sum, null, 'muted']);
    const wrap = h('div', { class: 'donut' });
    BAR_DATA.set(wrap, { items, total: base, opts: { kind: 'donut', fmt, key } });
    if (!base) { wrap.append(h('p', { class: 'muted small' }, 'Nenhum registro.')); return wrap; }
    let off = 0;
    const segs = items.map(([, value, , name]) => {
      const len = 100 * value / base;
      const segment = { off, len, color: tint(name) };
      off += len;
      return segment;
    });
    const centerText = center == null ? (fmt ? fmt(base) : num(base)) : String(center);
    const chart = h('div', { class: 'd-chart' });
    chart.style.setProperty('--label-length', Math.max(1, Array.from(centerText).length));
    // A thin gap separates the parts; a part smaller than the gap is still drawn.
    const gap = segs.filter((sg) => sg.len).length > 1 ? 0.7 : 0;
    const dash = (sg) => { const drawn = Math.max(0.35, sg.len - gap); return `${drawn.toFixed(2)} ${(100 - drawn).toFixed(2)}`; };
    const parts = segs.map((sg, i) => {
      if (!sg.len) return null; // a line of the legend, with nothing of it in the ring
      const part = svgNode('circle', { class: 'd-seg', cx: 21, cy: 21, r: 15.915, pathLength: 100, 'stroke-dasharray': J.RM ? dash(sg) : '0 100', 'stroke-dashoffset': (25 - sg.off).toFixed(2) });
      part.style.setProperty('--i', i);
      part.style.setProperty('stroke', sg.color);
      return part;
    });
    // Pointer and keyboard are told apart: a part stays lit while either of them is on its line.
    const lit = segs.map(() => ({ hover: false, focus: false }));
    const light = (i, how, on) => {
      if (!parts[i]) return;
      lit[i][how] = on;
      parts[i].classList.toggle('on', lit[i].hover || lit[i].focus);
      chart.classList.toggle('focus', lit.some((line) => line.hover || line.focus));
    };
    chart.append(svgNode('svg', { viewBox: '0 0 42 42', 'aria-hidden': 'true' }, svgNode('circle', { class: 'd-track', cx: 21, cy: 21, r: 15.915 }), parts.filter(Boolean)),
      h('div', { class: 'd-center' }, h('b', null, raw(centerText)), centerLabel ? h('span', null, centerLabel) : null));
    const legend = h('ul', { class: 'd-legend' });
    const share = new Intl.NumberFormat(CFG.intl || 'pt-BR', { style: 'percent', maximumFractionDigits: 1 });
    items.forEach(([label, v, onclick], i) => {
      const fraction = v / base;
      const pct = fraction > 0 && fraction < .001 ? '<' + share.format(.001) : (fraction > .999 && fraction < 1 ? '>' + share.format(.999) : share.format(fraction));
      legend.append(h('li', null, h(onclick ? 'button' : 'div', { class: 'd-row' + (onclick ? ' link' : ''), type: onclick ? 'button' : null, onclick: onclick || null,
        onmouseenter: () => light(i, 'hover', true), onmouseleave: () => light(i, 'hover', false), onfocus: () => light(i, 'focus', true), onblur: () => light(i, 'focus', false) },
        h('i', { class: 'd-sw', style: `background:${segs[i].color}` }), h('span', { class: 'dl' }, label), h('span', { class: 'dv' }, h('b', null, raw(fmt ? fmt(v) : num(v))), raw(' · ' + pct)))));
    });
    wrap.append(chart, legend);
    if (!J.RM) {
      requestAnimationFrame(() => requestAnimationFrame(() => parts.forEach((part, i) => { if (part) part.style.strokeDasharray = dash(segs[i]); })));
    }
    return wrap;
  }
  /** Highlights / recommended actions [{ tone, text, act: [label, fn] }] — exported to Excel with their tone. */
  function insightList(items, title = 'Destaques') {
    const list = items.filter(Boolean);
    if (!list.length) return document.createDocumentFragment(); // nothing to show (append(null) would print "null")
    return h('div', { class: 'panel insights' }, h('h3', null, title), h('ul', { class: 'insight-list' }, ...list.map((x) => h('li', { class: 'ins ' + (x.tone || 'info') },
      h('span', { class: 'dot', 'aria-hidden': 'true' }), h('div', { class: 'ins-txt' }, typeof x.text === 'string' ? raw(x.text) : x.text),
      x.act ? h('button', { class: 'btn sm link-btn', type: 'button', onclick: x.act[1] }, x.act[0]) : null))));
  }
  /** The card of a chart: its title, the rule that reads it (`note`), and the chart. */
  const vizCard = (title, content, note) => h('div', { class: 'viz-card' }, h('div', { class: 'viz-head' }, h('h3', null, title), note ? h('p', null, note) : null), h('div', { class: 'viz-body' }, content));
  /** Charts side by side. Next to a long list a donut takes the height it is given ("tall"), instead of leaving it blank. */
  const vizRow = (...cards) => {
    const row = h('div', { class: 'viz-row' }, ...cards.filter(Boolean));
    row.classList.toggle('tall', [...row.querySelectorAll('ul.bars')].some((list) => list.children.length > 5));
    return row;
  };
  /** Counts of a field (arrays count each element) → [[label, n, value, tone]] sorted: the first `limit`, then "Outros" (no value, in grey). */
  function countBy(rows, fn, { limit = 8, empty = 'Não informado', label = null } = {}) {
    const m = new Map();
    for (const r of rows) { const v = fn(r); for (const x of (Array.isArray(v) ? (v.length ? v : ['']) : [v])) { const k = x === null || x === undefined || x === '' ? '\u0000' : String(x); m.set(k, (m.get(k) || 0) + 1); } }
    const all = [...m.entries()].sort((a, b) => b[1] - a[1]);
    const top = all.slice(0, limit), rest = all.slice(limit).reduce((a, [, n]) => a + n, 0);
    const out = top.map(([k, n]) => [k === '\u0000' ? t(empty) : (label ? label(k) : raw(k)), n, k]);
    if (rest) out.push([t('Outros'), rest, null, 'muted']);
    return out;
  }

  /* ------------------------------------------------------------- shell */
  const App = { me: null, view: 'overview', cache: {}, params: {}, inflight: {} };
  function resetReportSession() {
    App.onReportSettled = null;
    for (const job of Object.values(App.inflight)) job.controller.abort();
    for (const task of readJobs.values()) task.controller.abort();
    readJobs.clear();
    App.inflight = {};
    App.cache = {};
    App.params = {};
    App.namesConcealed = null;
  }
  /** Keeps a report of the session under its key (type + parameters). Detail reports (one per device, per
      application, per group) add up in a long session: past the limit the oldest of them goes. A report without
      parameters is a screen of the menu, and there are far fewer of those than the limit: it stays. */
  const CACHE_MAX = 80;
  function rememberReport(key, payload) {
    delete App.cache[key]; // read again, it is the newest
    App.cache[key] = payload;
    const kept = Object.keys(App.cache);
    if (kept.length > CACHE_MAX) delete App.cache[kept.find((k) => k !== key && !k.endsWith('{}')) || kept[0]];
  }
  /* One job per report+params: a re-render (language switch, coming back to a view) while a report is
     still running joins the job in progress instead of starting a second one. */
  function fetchReport(type, params, force, onProgress, signal) {
    signal.throwIfAborted();
    const key = type + JSON.stringify(params);
    let f = App.inflight[key];
    // A reading in progress beside a kept answer is a new one that was asked for ("Gerar novamente"): who comes
    // back to the screen meanwhile waits for it, and is not shown the answer it is replacing.
    if (!force && !f && App.cache[key]) return Promise.resolve(App.cache[key]);
    if (!f) {
      f = App.inflight[key] = { listeners: new Set(), last: null, promise: null, controller: new AbortController() };
      const job = f;
      job.promise = runReport(type, params, (j) => { job.last = j; for (const fn of job.listeners) { try { fn(j); } catch (e) { /* panel gone */ } } }, job.controller.signal)
        .then((payload) => {
          if (App.inflight[key] === job) rememberReport(key, payload);
          return payload;
        })
        .finally(() => {
          if (App.inflight[key] === job) {
            delete App.inflight[key];
            App.onReportSettled?.();
          }
        });
    }
    f.listeners.add(onProgress);
    if (f.last) onProgress(f.last);
    return waitFor(f.promise, signal).finally(() => {
      f.listeners.delete(onProgress);
      if (signal.aborted && !f.listeners.size && App.inflight[key] === f) {
        delete App.inflight[key];
        f.controller.abort(signal.reason);
      }
    });
  }
  const NAV = [
    { label: 'Geral', items: [['overview', 'Visão geral', 'overview', 'home'], ['health', 'Saúde dos serviços', 'health', 'heart'], ['activity', 'Meus relatórios', null, 'clock'], ['selfcheck', 'Verificação dos relatórios', null, 'checklist']] },
    { label: 'Identidade', items: [['identity', 'Usuários', 'identity', 'users'], ['inactive', 'Contas inativas', 'identity', 'clock'], ['mfa', 'MFA', 'mfa', 'key'], ['guests', 'Convidados', 'guests', 'guest'], ['privileged', 'Acessos privilegiados', 'privileged', 'crown'], ['risk', 'Risco', 'risk', 'pulse']] },
    { label: 'Dispositivos & apps', items: [['devices', 'Dispositivos', 'devices', 'device'], ['devicescore', 'Score dos dispositivos', 'devicescore', 'gauge'], ['apps', 'Apps descobertos', 'apps', 'box'], ['managed_apps', 'Apps gerenciados', 'managed_apps', 'box'], ['intune_assignments', 'Atribuições do catálogo', 'intune_assignments', 'users']] },
    { label: 'Segurança e IA', items: [['posture', 'Ataque e defesa', 'posture', 'target'], ['defender', 'Incidentes e alertas', 'defender', 'siren'], ['aigov', 'Segurança de IA', 'aigov', 'shield'], ['copilot', 'Uso do Copilot', 'copilot', 'chart'], ['changes', 'Alterações no Entra', 'changes', 'list'], ['ca', 'Acesso Condicional', 'ca', 'shield'], ['authpolicies', 'Políticas de autenticação', 'authpolicies', 'lock'], ['appsec', 'Apps & consentimentos', 'appsec', 'plug'], ['securescore', 'Secure Score', 'securescore', 'gauge'], ['identityscore', 'Identity Score', 'identityscore', 'gauge']] },
    { label: 'Licenças & uso', items: [['licensing', 'Licenciamento', 'licensing', 'card'], ['usage', 'Uso do M365', 'usage', 'chart']] },
    { label: 'Exchange & arquivos', items: [['mailboxes', 'Caixas de correio', 'mailboxes', 'mail'], ['storage', 'OneDrive & SharePoint', 'storage', 'cloud']] },
    { label: 'Ações', items: [['sync', 'Ações em dispositivos', ['act_sync', 'devices'], 'bolt']] },
    { label: 'Diretório', items: [['groups', 'Grupos', 'groups', 'users'], ['domains', 'Domínios', 'domains', 'globe']] },
    { label: 'Administração', items: [['settings', 'Configurações', null, 'sliders'], ['audit', 'Auditoria', null, 'list']] },
  ];
  const initials = (s) => String(s || '?').split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';

  /* ---------------------------------------------------------- actions
     Actions run with a delegated token of the admin who clicks (Microsoft enforces their Intune /
     Exchange RBAC and audits under their name). The token is obtained in a popup — opened in the
     click itself so browsers don't block it — and stays on the server, sealed with the session key. */
  const Actions = {
    until: {},
    // Per-tenant model: a token carrying the capability's scope is renewed by this tab for up to 24 h.
    init(me) { const a = (me && me.actions) || {}; const per = CFG.tenancy === 'per_tenant'; for (const [cap, v] of Object.entries(a)) Actions.until[cap] = Date.now() + 1000 * (per && +v.authorized > 0 ? 23 * 3600 : (+v.authorized || 0)); },
    info(cap) { return ((App.me && App.me.actions) || {})[cap] || { enabled: false, allowed: false, roles: [] }; },
    /** True when the server-side authorization still covers `need` seconds (the whole job). */
    ready(cap, need = 120) { return (Actions.until[cap] || 0) - Date.now() > Math.max(120, need) * 1000; },
    pending: {},
    can(cap) { const i = Actions.info(cap); return !!(i.enabled && i.allowed); },
    /** The profile of an additional access leaves the actions out: no directory role is what is missing. */
    outside() { return App.me?.user?.access?.actions === false; },
    /** Why the buttons of an action are off, in one line for their tooltip ('' while they are on). */
    reason(cap) {
      const i = Actions.info(cap);
      if (Actions.can(cap)) return '';
      if (!i.enabled) return t('Ações desativadas neste portal.');
      if (i.mode === 'off') return t('Ações desativadas neste tenant.');
      return Actions.outside() ? t('O seu acesso adicional não inclui ações.') : t('Requer {s} (atribuição ativa).', { s: (i.roles || []).join(', ') });
    },
    async reload() { try { const r = await api('actions'); App.me.actions = r.actions; Actions.init(App.me); } catch (e) { /* keep the current state */ } },
    /** Why the signed-in admin can or cannot run an action here (null when nothing needs saying). */
    gate(cap, verb) {
      const i = Actions.info(cap);
      const rbac = h('ul', { class: 'rbac-list' }, ...(i.rbac || []).map((x) => h('li', null, String(x))));
      if (!i.enabled) return h('div', { class: 'alert warn' }, h('strong', null, 'Ações desativadas neste portal. '), 'O operador do portal pode ativá-las em wp-admin → Tenant Jornada365 → Configurações → Módulos.');
      if (i.mode === 'off') return h('div', { class: 'alert warn' }, h('strong', null, 'Ações desativadas neste tenant. '), 'Um Global Administrator ou Privileged Role Administrator desativou as ações em Configurações → Ações.');
      if (Actions.outside()) return h('div', { class: 'alert warn' }, 'O seu acesso adicional a este portal não inclui ações. Um Global Administrator ou Privileged Role Administrator pode incluí-las em Configurações → Acesso adicional ao portal.');
      if (!i.allowed) {
        return h('div', { class: 'alert warn' }, h('strong', null, 'Somente consulta para a sua conta. '), t('{a} requer {b} (atribuição ativa).', { a: t(verb), b: (i.roles || []).join(t(' ou ')) }), ' ',
          'Se a sua permissão vem do RBAC do Intune ou do Exchange (por exemplo, Help Desk Operator), um Global Administrator pode liberar o uso em Configurações → Ações → "Qualquer usuário autorizado".',
          h('details', { class: 'rbac' }, h('summary', null, 'Quem pode executar, segundo a Microsoft'), rbac));
      }
      if (!i.byRole) return h('div', { class: 'alert info' }, h('strong', null, 'Executa com o seu RBAC. '), 'A Microsoft valida a sua permissão em cada item (e os escopos, como scope tags do Intune). Itens fora do seu escopo aparecem como "Sem permissão" no resultado.', h('details', { class: 'rbac' }, h('summary', null, 'Quem pode executar, segundo a Microsoft'), rbac));
      return null;
    },
    /** Must be called synchronously from a click handler. */
    authorize(cap) {
      if (Actions.pending[cap]) return Actions.pending[cap]; // one Microsoft window per capability
      if (CFG.tenancy === 'per_tenant' && window.J365Auth) {
        // No popup: the tenant's own app already carries the scope; Exchange gets its token silently.
        const pr = window.J365Auth.ensureCap(cap).then((r) => { Actions.until[cap] = Date.now() + 23 * 3600 * 1000; return r; });
        Actions.pending[cap] = pr;
        const done = () => { if (Actions.pending[cap] === pr) delete Actions.pending[cap]; };
        pr.then(done, done);
        return pr;
      }
      const url = (CFG.actionUrl || '') + (String(CFG.actionUrl || '').includes('?') ? '&' : '?') + 'cap=' + encodeURIComponent(cap) + '&k=' + encodeURIComponent(CFG.actionKey || '');
      const w = 520, hh = 700;
      const left = Math.max(0, (window.screenX || 0) + ((window.outerWidth || 1200) - w) / 2), top = Math.max(0, (window.screenY || 0) + ((window.outerHeight || 900) - hh) / 2);
      const pop = window.open(url, 'j365-action-' + cap, `popup=yes,width=${w},height=${hh},left=${Math.round(left)},top=${Math.round(top)}`);
      const pr = new Promise((resolve, reject) => {
        if (!pop) { reject({ code: 'popup_blocked', message: t('O navegador bloqueou a janela de autorização. Permita pop-ups para este site e tente de novo.') }); return; }
        let done = false, bc = null, timer = null;
        const finish = (p) => {
          if (done) return; done = true;
          clearInterval(timer); window.removeEventListener('message', onMsg); try { if (bc) bc.close(); } catch (e) { /* */ }
          if (p.ok) { Actions.until[cap] = Date.now() + 55 * 60000; resolve(p); } else reject(p);
        };
        const onMsg = (e) => { const p = e.data; if (!p || p.j365 !== 'action-auth' || p.cap !== cap || (e.origin && e.origin !== location.origin)) return; finish(p); };
        window.addEventListener('message', onMsg);
        try { bc = new BroadcastChannel('j365tp-action'); bc.onmessage = (e) => onMsg({ data: e.data, origin: location.origin }); } catch (e) { /* older browsers */ }
        timer = setInterval(async () => {
          if (!pop.closed || done) return;
          clearInterval(timer);
          await sleep(400); // a message may still be on its way
          if (done) return;
          // No message (e.g. the opener link was cut): accept only a token minted by this window,
          // never an older one — closing the window must cancel.
          try { const st = await api('actions'); const a = (st.actions || {})[cap]; if (a && a.authorized > 3300) finish({ ok: true, cap }); else finish({ ok: false, cap, code: 'cancelled', message: t('Autorização cancelada. Nada foi executado.') }); }
          catch (e) { finish({ ok: false, cap, code: 'generic', message: e.message }); }
        }, 600);
      });
      Actions.pending[cap] = pr;
      const clear = () => { if (Actions.pending[cap] === pr) delete Actions.pending[cap]; };
      pr.then(clear, clear);
      return pr;
    },
    async start(cap, body) {
      try { return (await api('actions/' + cap, { method: 'POST', body, exo: cap === 'exchange' })).job; }
      catch (e) { if (e.data && e.data.code === 'j365_action_auth') { Actions.until[cap] = 0; const err = new Error(t('Autorize de novo: a autorização atual não cobre a duração desta execução.')); err.needAuth = true; throw err; } throw e; }
    },
    /** Explains a failed authorization (admin approval needed, popup blocked…) in a dialog. */
    explain(cap, p) {
      const roles = (p.roles && p.roles.length ? p.roles : Actions.info(cap).roles) || [];
      const body = h('div', null, h('p', { class: 'lead-sm' }, p.message || t('Não foi possível autorizar a ação.')));
      if (p.code === 'consent_needed') {
        const per = CFG.tenancy === 'per_tenant';
        put(body, h('div', { class: 'alert info' }, h('strong', null, 'Aprovação única necessária. '),
          per ? 'Um Global Administrator, Cloud Application Administrator ou Application Administrator atualiza o aplicativo do seu tenant (Conectar o tenant). As ações usam permissões delegadas: só funcionam com a conta e o RBAC de quem executa.'
            : 'Um Global Administrator ou Privileged Role Administrator precisa aprovar as permissões de ações do aplicativo (delegadas: elas só funcionam com a conta e o RBAC de quem executa).'),
          p.approve ? h('div', { class: 'copy-row', style: 'margin-top:10px' }, h('input', { class: 'j365-input', type: 'text', readonly: true, value: p.approve, 'aria-label': 'Link de aprovação para o administrador' }), h('button', { class: 'btn', type: 'button', onclick: (e) => { J.copyText(p.approve, e.currentTarget); } }, 'Copiar link')) : null,
          per && App.me.user?.can?.updateTenantApp && window.J365Landing?.openConnect ? h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => window.J365Landing.openConnect({ tenantId: (CFG.account && CFG.account.tenantId) || '', update: true }) }, 'Atualizar o aplicativo')) : null);
      } else if (p.code === 'forbidden') {
        body.append(h('p', { class: 'muted small' }, t('Funções que podem executar: {s}.', { s: roles.join(', ') })));
      } else if (p.code === 'popup_blocked') {
        body.append(h('p', { class: 'muted small' }, 'Na barra de endereço, clique no ícone de pop-up bloqueado e permita este site.'));
      }
      if (p.ms) body.append(h('p', { class: 'muted small mono' }, raw(p.ms)));
      modal(t('Autorização não concluída'), body);
    },
  };

  // A new /me response starts a separate account cache. Branding is independent of report loading.
  const tenantLogos = new WeakMap();
  function tenantLogoInfo(account, refresh = false) {
    let entry = tenantLogos.get(account);
    if (refresh || !entry || entry.language !== CFG.lang || entry.expires <= Date.now()) {
      entry = { expires: Date.now() + 60000, language: CFG.lang };
      entry.result = api('tenant/logo', { passive: true, timeout: 16000 }).then((info) => {
        const logo = info.logo;
        if (logo && (!['image/png', 'image/jpeg'].includes(logo.mime) || typeof logo.data !== 'string'
          || logo.data.length > 87384 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(logo.data))) {
          return { source: 'initials', reason: 'invalid', configured: info.configured };
        }
        if (logo && info.source === 'entra') entry.expires = Date.now() + 15 * 60000;
        return info;
      }).catch((e) => ({ source: 'initials', reason: e.status === 401 ? 'authorization' : e.status === 429 ? 'throttled' : 'unavailable' }));
      tenantLogos.set(account, entry);
    }
    return entry.result;
  }
  async function showTenantLogo(account, avatar, pending = tenantLogoInfo(account)) {
    const {logo} = await pending;
    const current = () => avatar?.isConnected && App.me === account && pending === tenantLogos.get(account)?.result;
    if (!current()) return;
    const initialsOnly = () => {
      if (!current()) return;
      avatar.textContent = initials(account.tenant.name || account.tenant.domain);
      avatar.classList.remove('has-logo', 'wide-logo', 'dark-logo');
    };
    if (!logo) { initialsOnly(); return; }
    const img = new Image();
    img.alt = '';
    img.onerror = initialsOnly;
    img.onload = () => {
      if (!current()) return;
      avatar.replaceChildren(img);
      avatar.classList.add('has-logo');
      avatar.classList.toggle('wide-logo', logo.wide === true);
      avatar.classList.toggle('dark-logo', logo.dark === true);
    };
    img.src = 'data:' + logo.mime + ';base64,' + logo.data;
  }

  async function renderShell(reuse = false) {
    App.onReportSettled = null;
    App.detachMenu?.();
    const frame = 'j365tp app-root';
    if (!(reuse && App.me)) {
      root.innerHTML = '';
      root.className = frame;
      root.append(h('div', { class: 'j365tp-boot' }, h('span', { class: 'spinner' }), 'Carregando o seu tenant…'));
      try {
        // The first call of the page confirms the role in Entra ID: a passing failure there is waited out.
        const account = await retryJobRequest(() => api('me', { timeout: REPORT_REQUEST_MS }), () => {}, undefined, 2);
        if (!account?.tenant || !account?.user) throw new Error(t('O servidor devolveu uma resposta inválida.'));
        const previous = App.me;
        if (previous && (previous.tenant.id !== account.tenant.id ||
          (previous.user.oid || previous.user.upn) !== (account.user.oid || account.user.upn))) resetReportSession();
        App.me = account;
        Actions.init(account); // only with a fresh answer: a language switch must not forget an authorization given since
      } catch (e) {
        const failed = (message) => root.replaceChildren(h('div', { class: 'j365tp-boot boot-error' },
          h('div', { class: 'alert danger', role: 'alert' }, h('strong', null, 'Não foi possível abrir o portal. '), raw(message)),
          h('button', { class: 'btn primary', type: 'button', onclick: () => renderShell() }, 'Tentar novamente')));
        if (e.message === 'reauth') {
          // The silent renewal is leaving for Microsoft: nothing expired for the person, who would read an
          // alert for an instant. Only a page that is still here a while later (the way was stopped) says so.
          const renewing = h('div', { class: 'j365tp-boot' }, h('span', { class: 'spinner' }), 'Renovando a sessão…');
          root.replaceChildren(renewing);
          setTimeout(() => { if (renewing.isConnected) failed(t('Sua sessão expirou. Entre novamente.')); }, RENEW_WAIT_MS);
        } else if (e.message !== 'unauthenticated') failed(e.message);
        return;
      }
    }
    root.innerHTML = '';
    root.className = frame;
    const ten = App.me.tenant, u = App.me.user;
    const reports = App.me.reports || [];
    const perm = App.me.permissions || {};
    const blocked = new Set(perm.blocked || []);
    const access = u.access || { full: true, audit: true, areas: ['*'] };
    const inProfile = (id) => (id !== 'audit' || access.audit !== false) && (id !== 'identityscore' || access.full !== false || (access.areas || []).includes('*') || (access.areas || []).includes('security'));
    const groups = NAV.map((g) => ({ label: g.label, items: g.items.filter(([id, , req]) => inProfile(id) && (id === 'identityscore' || !req || [].concat(req).every((x) => reports.includes(x)))) })).filter((g) => g.items.length);
    const avail = groups.flatMap((g) => g.items.map(([id]) => id));

    const closeMenu = h('button', { class: 'icon-btn drawer-close', type: 'button', 'aria-label': 'Fechar menu', title: 'Fechar menu', onclick: () => setMenu(false, true) }, raw('×'));
    const side = h('aside', { class: 'sidebar', id: 'j365-report-sidebar', 'aria-label': 'Relatórios' }, h('div', { class: 'side-brand' }, logo('side-logo'), h('span', { class: 'brand-chip' }, raw('Tenant')), closeMenu));
    const navEl = h('nav', { class: 'side-nav', id: 'j365-report-nav', 'aria-label': 'Menu' });
    const navSearch = h('input', { type: 'search', placeholder: 'Localizar no menu', 'aria-label': 'Localizar no menu', 'aria-controls': navEl.id, autocomplete: 'off' });
    const noMatch = h('p', { class: 'nav-empty', role: 'status', hidden: true }, 'Nenhum item encontrado.');
    // Index only the actual profile-filtered menu. The plain comparison still works
    // if a cache or a content filter omitted the optional typed search helper.
    const finder = window.J365Finder;
    const menuIndex = new WeakMap();
    function filterMenu() {
      const query = finder ? finder.query(navSearch.value) : searchText(navSearch.value);
      for (const section of navEl.querySelectorAll('.nav-family')) {
        const groupMatch = searchText(section.firstElementChild.textContent).includes(query);
        const buttons = section.querySelectorAll('.side-link');
        for (const button of buttons) {
          if (finder && !menuIndex.has(button)) {
            menuIndex.set(button, finder.index(section.firstElementChild.textContent + ' ' + button.textContent, button.getAttribute('data-v')));
          }
          button.hidden = finder ? !menuIndex.get(button)(query) : !groupMatch && !searchText(button.textContent).includes(query);
        }
        section.hidden = !section.querySelector('.side-link:not([hidden])');
      }
      noMatch.hidden = !!navEl.querySelector('.side-link:not([hidden])');
      navEl.scrollTop = 0;
      menuEdge();
    }
    /** The menu fades at the bottom while there are more items below. */
    const menuEdge = () => navEl.classList.toggle('more', navEl.scrollHeight - navEl.clientHeight - navEl.scrollTop > 8);
    navEl.addEventListener('scroll', menuEdge, { passive: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(menuEdge).observe(navEl);
    navSearch.addEventListener('input', filterMenu);
    navSearch.addEventListener('keydown', event => {
      if (event.key === 'Escape' && navSearch.value) {
        event.preventDefault();
        event.stopPropagation();
        navSearch.value = '';
        filterMenu();
      } else if (event.key === 'Enter') {
        const matches = navEl.querySelectorAll('.side-link:not([hidden])');
        if (matches.length === 1) matches[0].click();
      }
    });
    for (const g of groups) {
      const section = h('div', { class: 'nav-family' }, h('div', { class: 'side-group' }, g.label));
      navEl.append(section);
      for (const [id, label, req, ic] of g.items) {
        const moduleOff = id === 'identityscore' && !reports.includes(id);
        const locked = moduleOff || blocked.has(id) || [].concat(req || []).some((x) => blocked.has(x));
        const lockTitle = moduleOff ? 'Módulo desativado no WordPress' : 'Permissão pendente de aprovação neste tenant';
        section.append(h('button', { class: 'side-link' + (locked ? ' locked' : ''), 'data-v': id, type: 'button', title: locked ? t(lockTitle) : null, onclick: () => { go(id); if (narrow.matches) setMenu(false, true); } }, icon(ic), h('span', null, label), locked ? icon('lock2', 'ico lockmark') : null));
      }
    }
    const creator = window.J365Landing && window.J365Landing.creatorChip ? window.J365Landing.creatorChip('side-creator') : null;
    navEl.append(noMatch);
    side.append(h('label', { class: 'nav-search' }, icon('search'), navSearch), navEl, h('div', { class: 'side-foot' },
      (() => { const ls = langSwitch(); ls.classList.add('side-lang'); return ls; })(),
      creator,
      h('span', { class: 'side-ver' }, raw('v' + CFG.version))));

    const roleNames = (u.roles || []).map((r) => r.name).filter(Boolean);
    const menuButton = h('button', { class: 'icon-btn menu-toggle', type: 'button', 'aria-controls': side.id, onclick: () => setMenu(side.hidden, true) }, icon('menu'), h('span', null, 'Menu'));
    const tenantAvatar = h('div', { class: 'tenant-avatar', 'aria-hidden': 'true' }, raw(initials(ten.name || ten.domain)));
    const header = h('header', { class: 'app-header' },
      h('div', { class: 'tenant-block' },
        menuButton,
        h('div', { class: 'tenant-identity', title: ten.id }, tenantAvatar,
          h('div', { class: 'tenant-txt' }, h('div', { class: 'tenant-name' }, raw(ten.name || ten.domain || ten.id)),
            ten.name && ten.domain && ten.name.toLowerCase() !== ten.domain.toLowerCase() ? h('div', { class: 'tenant-meta' }, raw(ten.domain)) : null))),
      h('div', { class: 'head-tools' },
        h('button', { class: 'btn sm hdr-xl', type: 'button', onclick: executiveDialog, title: t('Excel pronto para a diretoria: indicadores, gráficos, destaques e planilhas com filtros de cada área — montado no seu navegador.') }, icon('sheet'), h('span', null, 'Excel executivo')),
        langSwitch(), themeToggle(),
        h('div', { class: 'user-chip' },
          h('div', { class: 'user-meta' }, h('strong', null, raw(u.name || u.upn)), h('span', { title: access.via === 'list' && access.until ? t('Acesso válido até {d}', { d: fmtDay(access.until) }) : null }, access.via === 'list' ? 'Acesso adicional' : roleNames.length ? raw(list(roleNames, 1)) : raw(u.upn))),
          h('div', { class: 'avatar', title: u.upn }, raw(initials(u.name || u.upn)))),
        // The address carries the key of the session: it is read at the click, since another tab may have renewed it.
        h('a', { class: 'icon-btn', href: CFG.logoutUrl, title: 'Sair', 'aria-label': 'Sair', onclick: (e) => { e.currentTarget.setAttribute('href', CFG.logoutUrl); if (window.J365Auth) window.J365Auth.signOut(); } }, icon('out'))));
    const content = h('div', { class: 'app-content' });
    let banner = null;
    // Approval incomplete (e.g. a module enabled after the tenant consented): say what is missing.
    let permBanner = null;
    if ((perm.missing || []).length && ['partial', 'blocked'].includes(perm.state) && perm.mode === 'per_tenant') {
      // Per-tenant model: the tenant's own app lacks scopes of this version → "Atualizar o aplicativo".
      permBanner = h('div', { class: 'perm-banner', role: 'status' },
        h('div', { class: 'pb-ic' }, icon('lock2')),
        h('div', { class: 'pb-txt' },
          h('strong', null, t('O aplicativo do seu tenant está sem {n} permissão(ões) desta versão do portal.', { n: perm.missing.length })),
          h('span', null, raw(perm.missing.join(' · '))),
          h('small', null, 'Os relatórios marcados com cadeado no menu dependem delas. Um Global Administrator, Cloud Application Administrator ou Application Administrator atualiza o aplicativo em 1 minuto.')),
        h('div', { class: 'pb-act' },
          u.can?.updateTenantApp && window.J365Landing && window.J365Landing.openConnect ? h('button', { class: 'btn primary sm', type: 'button', onclick: () => window.J365Landing.openConnect({ tenantId: ten.id, update: true }) }, 'Atualizar o aplicativo') : null,
          h('button', { class: 'btn sm', type: 'button', onclick: (e) => { J.copyText(perm.approveUrl, e.currentTarget); } }, 'Copiar link para o administrador')));
    } else if ((perm.missing || []).length && ['partial', 'blocked'].includes(perm.state)) {
      const canApprove = u.can && u.can.manageAccess;
      permBanner = h('div', { class: 'perm-banner', role: 'status' },
        h('div', { class: 'pb-ic' }, icon('lock2')),
        h('div', { class: 'pb-txt' },
          h('strong', null, t('Aprovação incompleta: {n} permissão(ões) ainda não aprovada(s) neste tenant.', { n: perm.missing.length })),
          h('span', null, raw(perm.missing.join(' · '))),
          h('small', null, 'Os relatórios marcados com cadeado no menu dependem delas. Um Global Administrator ou Privileged Role Administrator aprova em um clique.')),
        h('div', { class: 'pb-act' },
          canApprove ? h('a', { class: 'btn primary sm', href: perm.approveUrl }, 'Aprovar agora') : null,
          h('button', { class: 'btn sm', type: 'button', onclick: (e) => { J.copyText(perm.approveUrl, e.currentTarget); } }, 'Copiar link de aprovação')));
    }
    if (CFG.welcome && !App.welcomed) {
      App.welcomed = true;
      banner = h('div', { class: 'welcome', role: 'status' },
        h('div', { class: 'w-ic' }, icon('shield')),
        h('div', null, h('strong', null, t('{s} instalado no seu tenant.', { s: APP })),
          h('p', null, 'Recomendado: em Entra ID → Aplicativos empresariais → ', h('strong', null, raw(APP)), ' ative Atribuição obrigatória, atribua só o grupo de administradores e crie uma política de Acesso Condicional exigindo MFA resistente a phishing para o app.')),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Fechar', onclick: () => banner.remove(), html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>' }));
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* ignore */ }
    }
    const C = CFG.creator || {};
    const foot = h('footer', { class: 'app-foot' },
      h('span', null, t(App.me.session.idleMinutes ? 'Sessão expira em {s} ou após {n} minuto(s) sem uso' : 'Sessão expira em {s}', { s: fmtDate(App.me.session.expiresAt), n: num(App.me.session.idleMinutes) })),
      h('span', null, h('a', { href: C.url || '#', target: '_blank', rel: 'noopener' }, 'Projeto criado por', ' ', raw(C.name || '')), raw(` · ${APP} v${CFG.version}`)));
    // One heading names the page for who does not see it; the visible title of each screen stays where it is.
    const pageTitle = h('h1', { class: 'sr-only' });
    content.id = 'j365-content';
    content.tabIndex = -1;
    const skip = h('a', { class: 'skip-link', href: '#j365-content', onclick: (e) => { e.preventDefault(); content.focus(); } }, 'Ir para o conteúdo');
    const main = h('main', { class: 'app-main' }, pageTitle, header, banner, permBanner, content, foot);
    root.append(h('div', { class: 'app-shell' }, skip, side, main, h('div', { class: 'scrim', 'aria-hidden': 'true', onclick: () => setMenu(false, true) })));
    const narrow = window.matchMedia('(max-width: 900px)');
    const menuKey = () => 'j365.menu.' + (narrow.matches ? 'mobile' : 'desktop');
    function setMenu(open, userAction = false) {
      const drawer = narrow.matches && open;
      side.hidden = !open;
      main.inert = drawer;
      root.classList.toggle('nav-open', drawer);
      root.classList.toggle('nav-collapsed', !open && !narrow.matches);
      if (drawer) {
        side.setAttribute('role', 'dialog');
        side.setAttribute('aria-modal', 'true');
      } else {
        side.removeAttribute('role');
        side.removeAttribute('aria-modal');
      }
      const label = t(open ? 'Fechar menu' : 'Abrir menu');
      menuButton.setAttribute('aria-label', label);
      menuButton.setAttribute('aria-expanded', String(open));
      menuButton.title = label;
      if (userAction) {
        try { localStorage.setItem(menuKey(), open ? 'open' : 'closed'); } catch (_) { /* storage disabled */ }
      }
      if (drawer) closeMenu.focus({ preventScroll: true });
      else if (userAction || (!open && side.contains(document.activeElement))) menuButton.focus({ preventScroll: true });
    }
    const restoreMenu = () => {
      let saved;
      try { saved = localStorage.getItem(menuKey()); } catch (_) { /* use the viewport default */ }
      // Nothing chosen yet: the menu is open where there is room for it and closed on a phone.
      setMenu(saved ? saved === 'open' : !narrow.matches);
    };
    const menuKeys = (event) => {
      if (!narrow.matches || side.hidden || document.querySelector('.dlg-bg')) return;
      if (event.key === 'Escape') { event.preventDefault(); setMenu(false, true); }
      if (event.key !== 'Tab') return;
      const visible = [...side.querySelectorAll('button:not(:disabled), input:not(:disabled), a[href]')].filter((el) => el.getClientRects().length);
      const last = visible[visible.length - 1];
      if (event.shiftKey && document.activeElement === closeMenu) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); closeMenu.focus(); }
    };
    App.detachMenu?.(); // a second render that started while this one waited for the server
    narrow.addEventListener('change', restoreMenu);
    document.addEventListener('keydown', menuKeys);
    App.detachMenu = () => {
      narrow.removeEventListener('change', restoreMenu);
      document.removeEventListener('keydown', menuKeys);
      App.detachMenu = null;
    };
    restoreMenu();
    askForPermissions(perm, ten, u);

    const go = (v, keepScroll = false, replace = false) => {
      App.onReportSettled = null;
      if (!avail.includes(v)) v = avail.includes('overview') ? 'overview' : (avail.find((id) => !['activity', 'selfcheck', 'settings', 'audit'].includes(id)) || 'activity');
      if (v !== App.view) { reopening = null; J.closeDialogs(); } // a dialog belongs to the screen that opened it
      if (App.params.asked?.view !== v) App.params.asked = null;
      App.view = v;
      for (const b of side.querySelectorAll('.side-link')) {
        const on = b.dataset.v === v;
        b.classList.toggle('active', on);
        if (on) { b.setAttribute('aria-current', 'page'); b.scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-current');
      }
      content.innerHTML = '';
      let view;
      try { view = views[v](); } catch (e) {
        J.scriptError(e);
        view = h('div', { class: 'panel' }, h('div', { class: 'alert danger', role: 'alert' }, reportNotice(v, { kind: 'screen' }, '').content));
      }
      if (!keepScroll) view.classList.add('view-in');
      content.append(view);
      const label = (NAV.flatMap((g) => g.items).find(([id]) => id === v) || [v, v])[1];
      const name = t(label);
      const org = ten.name || ten.domain || '';
      pageTitle.textContent = name + ' — ' + (org || APP);
      if (!keepScroll) window.scrollTo(0, 0);
      if (location.hash !== '#' + v) {
        try {
          if (replace) history.replaceState(null, '', '#' + v);
          else history.pushState(null, '', '#' + v);
        } catch (e) { /* The selected view remains available when History is restricted. */ }
      }
      // After the address: a title written before it would rename, in the history of the browser, the page being
      // left. The one place that writes the title (core.js) says the screen, the organization and the portal.
      J.pageTitle(label, org);
    };
    App.go = go;
    if (!App.hashBound) {
      App.hashBound = true;
      window.addEventListener('hashchange', () => { const v = location.hash.slice(1) || 'overview'; if (v !== App.view && v !== 'setup' && App.go) App.go(v, false, true); });
    }
    if (reuse) {
      // Language switch: same view, same reports (from this tab's memory), same scroll position.
      const y = window.scrollY;
      go(App.view, true, true);
      requestAnimationFrame(() => window.scrollTo(0, y));
    } else {
      let destination = location.hash.slice(1);
      try {
        if (!destination && Date.now() < Number(sessionStorage.getItem('j365.identityScoreReturn'))) destination = 'identityscore';
        sessionStorage.removeItem('j365.identityScoreReturn');
      } catch (_) { /* Direct navigation still works when tab storage is disabled. */ }
      go((destination !== 'setup' && destination) || App.view, false, true);
    }
    void showTenantLogo(App.me, tenantAvatar);
    if (!reuse && CFG.setup && CFG.setup.can && CFG.setup.autoOpen && window.J365Landing) setTimeout(window.J365Landing.openSetup, 500);
    // "Atualizar o aplicativo" link sent to an administrator who is already signed in.
    if (!reuse && new URLSearchParams(location.search).get('connect') === '1' && window.J365Landing && window.J365Landing.openConnect) {
      setTimeout(() => window.J365Landing.openConnect({ tenantId: ten.id, update: true }), 500);
    }
  }

  function renderLanding(message) {
    if (location.hash === '#identityscore') rememberIdentityScore();
    App.detachMenu?.();
    App.go = null;
    // The tab stops naming a screen and an organization of the session that ended.
    J.pageTitle('');
    J.closeDialogs(); // they show data of the session that ended
    resetReportSession();
    App.me = null;
    // The session ended on the server: the tokens of this tab end with it.
    window.J365Auth?.clear?.();
    if (window.J365Landing) window.J365Landing.render(root, message);
  }
  // The portal says why the session ended (role removed, access expired, sessions revoked) when it knows.
  document.addEventListener('j365:unauth', (e) => renderLanding(t(String(e?.detail?.message || 'Sua sessão expirou. Entre novamente.'))));


  function skeleton(rows = 6) {
    return h('div', { class: 'skel', 'aria-hidden': 'true' }, h('div', { class: 'skel-kpis' }, ...Array.from({ length: 4 }, () => h('i'))), ...Array.from({ length: rows }, (_, i) => h('i', { class: 'skel-row', style: `--w:${70 + ((i * 17) % 30)}%` })));
  }

  /* Report panel: executive hero (title, source, health ring, tools) + progress + body. */
  const navIcon = (type) => { for (const g of NAV) for (const [id, , req, ic] of g.items) if (id === type || [].concat(req || []).includes(type)) return ic; return 'chart'; };
  // Scopes used by the portal's read implementations. Optional sources are described separately.
  const DIRECTORY_READ = ['Directory.Read.All'];
  const DEVICE_READ = ['DeviceManagementManagedDevices.Read.All'];
  const APPS_READ = ['DeviceManagementApps.Read.All'];
  const USAGE_READ = ['Reports.Read.All'];
  const REPORT_SCOPES = {
    overview: DIRECTORY_READ, identity: DIRECTORY_READ, inactive: ['Directory.Read.All', 'AuditLog.Read.All'],
    groups: DIRECTORY_READ, guests: DIRECTORY_READ, domains: DIRECTORY_READ, licensing: DIRECTORY_READ,
    devices: ['Directory.Read.All', ...DEVICE_READ], apps: DEVICE_READ, app_devices: DEVICE_READ,
    managed_apps: APPS_READ, intune_assignments: APPS_READ, app_assignments: APPS_READ, app_failures: APPS_READ,
    devicescore: DEVICE_READ,
    device_compliance: ['DeviceManagementConfiguration.Read.All'], ca: ['Policy.Read.All'], authpolicies: ['Policy.Read.All'],
    mfa: ['AuditLog.Read.All'], privileged: ['RoleManagement.Read.All'], risk: ['IdentityRiskyUser.Read.All'],
    securescore: ['SecurityEvents.Read.All'], identityscore: ['DirectoryRecommendations.Read.All'],
    appsec: ['Application.Read.All', 'Directory.Read.All'], usage: USAGE_READ, copilot: USAGE_READ, changes: ['AuditLog.Read.All'], storage: USAGE_READ, mailboxes: USAGE_READ,
  };
  /* Delegated access reads what the Entra role of the signed-in person reads, and no more. These are the
     built-in roles Microsoft Learn lists for the read each of these reports starts with (userRegistrationDetails,
     conditionalAccess/policies, riskyUsers, security/incidents); Global Administrator reads all of them.
     For the registration of methods the list is the one of the article of the report itself ("Authentication
     methods activity"), which names three roles more than the reference of the API: who holds one of them is
     not told that the role is the cause of a refusal.
     A report whose first read any member can make is not here: there a refusal has another cause. */
  const SECURITY_READERS = ['Global Reader', 'Security Reader', 'Security Administrator'];
  /* The template id of each role is the same in every tenant, whatever name the directory shows for it. */
  const ENTRA_ROLES = {
    'Global Administrator': '62e90394-69f5-4237-9190-012177145e10', 'Global Reader': 'f2ef992c-3afb-46b9-b7cf-a126ee74c451',
    'Security Reader': '5d6b6bb7-de71-4623-b4af-96380a352509', 'Security Administrator': '194ae4cb-b126-40b2-bd5b-6091b380977d',
    'Security Operator': '5f2222b1-57c3-48ba-8ad5-d4759f1fde6f', 'Reports Reader': '4a5d8f65-41da-4de4-8968-e035b65339cf',
    'Conditional Access Administrator': 'b1be1c3e-b65d-4f19-8427-f6fa0d97feb9', 'Global Secure Access Administrator': 'ac434307-12b9-4fa1-a708-88bf58caabc1',
    'Application Administrator': '9b895d92-2cd3-44c7-9d02-a6ac2d5ea5c3', 'Cloud Application Administrator': '158c047a-c907-4556-b7ef-446551a6b5f7',
  };
  /* The session keeps at most this many roles of a person (Session::compact_roles): with that many, one may be missing. */
  const SESSION_ROLES = 8;
  const REPORT_ROLES = {
    mfa: ['Reports Reader', ...SECURITY_READERS, 'Security Operator', 'Application Administrator', 'Cloud Application Administrator'],
    ca: [...SECURITY_READERS, 'Conditional Access Administrator', 'Global Secure Access Administrator'],
    risk: [...SECURITY_READERS, 'Security Operator'],
    defender: [...SECURITY_READERS, 'Security Operator'],
  };
  const LEARN = 'https://learn.microsoft.com/';
  const REPORT_GUIDES = {
    changes: ['graph/api/directoryaudit-list?view=graph-rest-1.0', '', 'Reports Reader'],
    copilot: ['microsoft-365/copilot/extensibility/api/admin-settings/reports/copilotreportroot-getmicrosoft365copilotusercountsummary?pivots=graph-v1', '', 'Reports Reader'],
    risk: ['graph/api/riskyuser-list?view=graph-rest-1.0', 'A lista de usuários em risco requer Entra ID P2.', 'Security Reader'],
    riskEvents: ['graph/api/riskdetection-list?view=graph-rest-1.0', 'A API de detecções de risco requer Entra ID P1 ou P2.', 'Security Reader'],
    mfa: ['graph/api/authenticationmethodsroot-list-userregistrationdetails?view=graph-rest-1.0', 'O relatório de registro de métodos de autenticação requer Microsoft Entra ID P1 ou P2.', 'Reports Reader'],
    ca: ['entra/identity/conditional-access/overview', 'O Acesso Condicional requer Entra ID P1 ou uma licença que o inclua.'],
    privileged: ['entra/id-governance/licensing-fundamentals', 'A elegibilidade no PIM depende de uma licença compatível com o recurso.', 'Global Reader'],
    securescore: ['graph/security-authorization', '', 'Security Reader'],
    devicescore: ['intune/endpoint-analytics/index', 'A leitura exige Intune ativo, dispositivos Windows elegíveis e coleta de dados do Endpoint Analytics configurada.', 'Reports Reader'],
    identityscore: ['graph/api/recommendation-tenantsecurescores?view=graph-rest-beta', '', 'Reports Reader'],
  };
  function reportGuide(type, section) {
    if (type === 'overview' && section === 'Intune') return [DEVICE_READ, 'intune/developer/configure-graph-api-access', 'As consultas do Intune requerem uma licença ativa do Intune no tenant.'];
    if (type === 'overview' && section === 'Acesso Condicional') return [REPORT_SCOPES.ca, ...REPORT_GUIDES.ca];
    if (type === 'risk' && section?.includes('IdentityRiskEvent.Read.All')) return [ ['IdentityRiskEvent.Read.All'], ...REPORT_GUIDES.riskEvents ];
    const scopes = REPORT_SCOPES[type] || [];
    let guide = REPORT_GUIDES[type];
    if (scopes === USAGE_READ && !guide) guide = ['graph/reportroot-authorization', '', 'Reports Reader'];
    if (['apps', 'app_devices', 'managed_apps', 'intune_assignments', 'app_assignments', 'app_failures', 'device_compliance'].includes(type)) {
      guide = ['intune/developer/configure-graph-api-access', 'As consultas do Intune requerem uma licença ativa do Intune no tenant.'];
    }
    return [scopes, ...(guide || ['graph/permissions-reference'])];
  }

  function readIssue(e) {
    if (e?.failure?.kind) return e.failure;
    if (e?.data?.data?.failure?.kind) return e.data.data.failure;
    const classify = kind => ({ kind, status: e?.status, code: e?.data?.code });
    if (e?.message === 'unauthenticated' || e?.message === 'reauth' || e?.status === 401) return classify('session');
    if (J.scriptError(e)) return classify('screen');
    if (e?.data?.code === 'j365_csrf') return classify('page');
    if (e?.status === 403) return classify('portal');
    if (e?.status === 408 || e?.status === 429 || e?.status >= 500 || J.connectionLost(e)) return classify('temporary');
    return classify('request');
  }

  function reportNotice(type, issue, detail, graphSource = '') {
    const boxes = {
      explained: ['Não foi possível concluir a consulta', detail], // text written by the portal itself
      access: ['Acesso recusado pelo Microsoft Graph', 'O serviço recusou esta leitura. Confira os requisitos deste relatório com o administrador do tenant.'],
      license: ['Recurso indisponível para este tenant', 'A Microsoft indicou uma restrição de licença ou de tipo de tenant. Peça ao administrador que verifique a cobertura do recurso.'],
      consent: ['Permissão de leitura ausente', 'O token atual não contém a permissão indicada. Peça ao administrador para verificar o consentimento do aplicativo.'],
      // HTTP 401 of the service itself, with a token Microsoft accepts everywhere else: signing in again repeats it.
      authorization: ['Leitura não autorizada pelo serviço da Microsoft', 'O serviço respondeu HTTP 401 a esta leitura, embora a sua entrada no portal continue válida: entrar de novo não muda a resposta. Peça ao administrador do tenant para verificar se o serviço está ativo e licenciado e se a sua conta tem acesso a ele.'],
      session: ['Entre novamente no portal', 'Sua sessão ou autorização de entrada expirou. Entre com a conta corporativa para continuar.'],
      portal: ['Acesso recusado pelo portal', 'Verifique as permissões da sua conta no portal com o administrador.'],
      page: ['Atualize a página do portal', 'A validação de segurança da página expirou. Recarregue a página antes de continuar.'],
      temporary: ['Consulta temporariamente indisponível', 'A consulta não foi concluída. Tente novamente mais tarde.'],
      screen: ['Não foi possível mostrar esta tela', 'O portal encontrou um erro ao montar as informações. Recarregue a página. Se repetir, informe ao operador do portal qual tela estava aberta e o horário.'],
      host_limit: ['Limite de processamento da hospedagem', 'Peça ao operador do portal que verifique os limites de processamento da hospedagem.'],
      unavailable: ['Recurso indisponível', 'A Microsoft não localizou o recurso solicitado. Confira se ele existe e está disponível neste tenant.'],
      cancelled: ['Espera cancelada', 'Consulte Meus relatórios para retomar a leitura da sua sessão.'],
      request: ['Não foi possível concluir a consulta', 'Informe ao operador do portal qual relatório estava aberto e quando a falha ocorreu.'],
    };
    const [title, description] = boxes[issue.kind] || boxes.request;
    const content = h('div', { class: 'report-notice' }, h('strong', null, title), h('p', null, description));
    const summary = [t(title), t(description)];
    if (['access', 'license', 'consent'].includes(issue.kind)) {
      const [scopes, doc, license, role] = reportGuide(type, issue.section);
      const permissions = App.me?.permissions || {};
      const consentScopes = type === 'risk' ? ['IdentityRiskyUser.Read.All', 'IdentityRiskEvent.Read.All'] : scopes;
      const relevant = issue.kind === 'consent' ? consentScopes.filter(s => (permissions.missing || []).includes(s)) : scopes;
      const list = h('ul');
      function item(text) { summary.push(text); list.append(h('li', null, raw(text))); }
      if (relevant.length) item(t('Permissões de leitura usadas pelo portal: {s}.', { s: relevant.join(', ') }));
      // The plan a feature needs. A refusal that names no license is told by its likely cause first, the role of
      // the account, and the plan comes after it as one more requirement: it is not the reason Microsoft gave.
      const plan = () => {
        if (license) item(t(license));
        if (type === 'risk' && !issue.section) item(t('As detecções usam IdentityRiskEvent.Read.All e requerem Entra ID P1 ou P2.'));
      };
      if (issue.kind !== 'access') plan();
      const delegated = (permissions.mode || CFG.tenancy) === 'per_tenant';
      // A part of a report (issue.section) can be another read, with other roles: only the report as a whole is named.
      const readers = issue.section ? [] : REPORT_ROLES[type] || [];
      if (delegated && issue.kind === 'access' && readers.length) {
        // Name the likely cause when it can be seen from here: no role the person signed in with is one of them.
        const able = ['Global Administrator', ...readers];
        const ids = new Set(able.map((name) => ENTRA_ROLES[name]));
        const held = App.me?.user?.roles || [];
        const mine = held.map((r) => r.name).filter(Boolean);
        item(t('Funções do Microsoft Entra que leem este relatório: {s}.', { s: able.join(', ') }));
        // By the id of the role; by its name only when the session carries no id for it.
        const reads = held.some((r) => (r.id ? ids.has(String(r.id).toLowerCase()) : able.includes(r.name)));
        // With as many roles as the session keeps, the one that reads the report may be among those left out.
        if (mine.length && held.length < SESSION_ROLES && !reads) {
          item(t('A sua conta entrou com {s}, que não está nessa lista: é a causa provável da recusa. No acesso delegado o portal lê somente o que a sua função lê.', { s: mine.join(', ') }));
        }
      } else if (role && delegated) item(t('No acesso delegado, uma função compatível é {s}.', { s: role }));
      if (issue.kind === 'access') plan();
      content.append(list, h('a', { href: LEARN + doc, target: '_blank', rel: 'noopener noreferrer' }, 'Requisitos na Microsoft Learn'));
      if (issue.kind === 'consent' && permissions.approveUrl) {
        const perTenant = (permissions.mode || CFG.tenancy) === 'per_tenant';
        const can = App.me?.user?.can || {};
        const actions = h('div', { class: 'actions' });
        if (perTenant ? can.updateTenantApp : can.manageAccess) actions.append(h('a', { class: 'btn sm', href: permissions.approveUrl }, perTenant ? 'Atualizar o aplicativo' : 'Aprovar agora'));
        actions.append(h('button', { class: 'btn sm', type: 'button', onclick: e => J.copyText(permissions.approveUrl, e.currentTarget) }, 'Copiar link para o administrador'));
        content.append(actions);
      }
    } else if (issue.kind === 'page' || issue.kind === 'screen') {
      content.append(h('button', { class: 'btn sm', type: 'button', onclick: () => location.reload() }, 'Recarregar a página'));
    } else if (issue.code === 'job_capacity') {
      // Every place of this person is taken: the list of their reports is where one is followed or discarded.
      content.append(h('button', { class: 'btn sm', type: 'button', onclick: () => App.go('activity') }, 'Abrir Meus relatórios'));
    }
    if (type === 'devicescore') {
      for (const advice of deviceScoreAdvice([issue.kind], [issue.section])) {
        content.append(h('p', null, advice));
        summary.push(t(advice));
      }
    }
    // Sources are static report paths. Service messages can contain a UPN, device name or URL.
    const diagnosis = [];
    if (Number.isInteger(issue.status) && issue.status >= 100 && issue.status <= 599) diagnosis.push('HTTP ' + issue.status);
    if (typeof issue.code === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,99}$/.test(issue.code)) diagnosis.push(issue.code);
    if (!diagnosis.length && typeof detail === 'string') {
      const status = /\b(?:HTTP|Graph)\s+(\d{3})\b/i.exec(detail);
      if (status) diagnosis.push('HTTP ' + status[1]);
    }
    if (type === 'risk') {
      graphSource = issue.section?.includes('IdentityRiskEvent.Read.All') ? '/identityProtection/riskDetections' : '/identityProtection/riskyUsers';
    }
    if (type === 'devicescore' && issue.section) {
      const endpoint = { 'Pontuação do tenant': 'Overview', 'Resumo alternativo do Intune': 'Overview', 'Referências de comparação': 'Baselines', 'Categorias das referências': 'Baselines', 'Lista de dispositivos incompleta': 'DeviceScores', 'Histórico de experiência': 'ScoreHistory', 'Categoria de confiabilidade': 'AppHealthOverview' }[issue.section];
      const version = issue.section === 'Resumo alternativo do Intune' ? '/beta' : '/v1.0';
      if (endpoint) graphSource = version + '/deviceManagement/userExperienceAnalytics' + endpoint;
      if (issue.section === 'Detalhes da referência') graphSource = '/v1.0/deviceManagement/userExperienceAnalyticsBaselines/{id}';
    }
    if (graphSource && ['access', 'license', 'request', 'unavailable', 'authorization'].includes(issue.kind)) diagnosis.push(graphSource);
    if (diagnosis.length) {
      content.append(h('details', null, h('summary', null, 'Detalhes técnicos'), ...diagnosis.map(text => h('p', null, raw(text)))));
    }
    return { content, summary: summary.join(' '), title: t(title) };
  }

  /** What this collection cost: calls to Microsoft Graph, pauses, volume and time. Measured on the server, per report. */
  function collectionTelemetry(m) {
    if (!m || !(+m.requests > 0)) return null;
    const secs = (ms) => (+ms > 0 && +ms < 1000 ? num(Math.round(+ms)) + ' ms' : num(Math.round((+ms || 0) / 100) / 10) + ' s');
    const item = (label, value, cls) => h('div', { class: cls || null }, h('dt', null, label), h('dd', null, raw(value)));
    return h('details', { class: 'telemetry' }, h('summary', null, icon('pulse'), h('span', null, 'Telemetria desta consulta'),
      h('em', null, raw(t('Chamadas ao Microsoft Graph: {n}, em {s}', { n: num(m.requests), s: secs((+m.seconds || 0) * 1000 || m.ms) })))),
      h('dl', null,
        item('Chamadas ao Microsoft Graph', num(m.requests)), item('Páginas recebidas', num(m.pages || 0)), item('Dados recebidos', bytes(+m.bytes || 0)),
        item('Tempo de resposta da Microsoft', secs(m.graphMs)), item('Tempo de processamento no portal', secs(Math.max(0, (+m.ms || 0) - (+m.graphMs || 0)))),
        item('Etapas da coleta', num(m.steps || 1)), item('Pausas pedidas pela Microsoft (429)', num(m.throttled || 0), +m.throttled ? 'warn' : ''), item('Chamadas com falha', num(m.failed || 0), +m.failed ? 'warn' : '')),
      h('p', { class: 'muted small' }, 'Medido no servidor do portal durante esta coleta. Chamadas com falha incluem fontes que o tenant não tem ou que a sua função não lê.'));
  }

  /**
   * A number of one screen opens its rows in another: App.open('identity', 'disabled') asks for one of the filters
   * of that screen, { key, value, label } for the rows with that value in a column, and { ids, label } for the very
   * rows that were counted. Asked for once: whoever goes to another screen meanwhile leaves the request behind.
   */
  App.open = (view, filter = null) => { App.params.asked = filter ? { view, filter } : null; App.go(view); };
  function openAsked(view, body) {
    const asked = App.params.asked;
    if (asked?.view !== view) return;
    App.params.asked = null;
    const tables = [...body.querySelectorAll('.dt')], { ids, key, value, label } = asked.filter;
    if (Array.isArray(ids)) {
      const wanted = new Set(ids);
      tables[0]?.setRows(label, (row) => wanted.has(row.id));
    } else if (key) tables.find((table) => table.holds(key, value))?.setMatch(key, value, label);
    else tables.find((table) => table.hasFilter(asked.filter))?.setFilter(asked.filter);
  }

  /** The top of a screen: its picture, its area of the menu, its name and what can be done there. */
  function screenHero(id, { heading, subtitle, status = null, ring = null, tools = null, glyph = null }) {
    const area = NAV.find((group) => group.items.some(([item]) => item === id));
    return h('header', { class: 'rp-hero' },
      h('div', { class: 'rp-main' },
        h('div', { class: 'rp-ic', 'aria-hidden': 'true' }, icon(glyph || navIcon(id))),
        h('div', { class: 'rp-txt' }, area ? h('p', { class: 'rp-category' }, area.label) : null, heading, subtitle ? h('p', { class: 'rp-sub' }, subtitle) : null, status)),
      ring, tools);
  }
  /** A screen that is not a report (history, check, settings, audit): the same top, the same distances. */
  const workspace = (id, title, { subtitle, tools, cls = '' } = {}, ...content) => h('section', { class: 'panel rp ' + cls },
    screenHero(id, { heading: h('h2', null, title), subtitle, tools: tools ? h('div', { class: 'rp-tools' }, tools) : null }),
    h('div', { class: 'rp-body rp-flow' }, ...content));

  function reportPanel(type, params, title, build, opts = {}) {
    const panel = h('div', { class: 'panel rp', 'data-report': type, 'data-graph-source': opts.graphSource });
    PANEL_META.set(panel, { type, title: t(title), subtitle: opts.subtitle ? t(opts.subtitle) : '' });
    const overview = type === 'overview';
    const h2 = h('h2', null, title);
    const status = h('div', { class: 'rp-status', role: 'status' });
    const refreshLabel = h('span', null, 'Gerar novamente');
    const refresh = h('button', { class: 'btn sm glass', type: 'button', onclick: () => load(true), title: 'Consultar o Microsoft Graph novamente' }, icon('refresh'), refreshLabel);
    let request = null;
    const cancel = h('button', { class: 'btn sm glass rp-cancel', type: 'button', hidden: true, onclick: () => request?.abort() }, 'Cancelar espera');
    const ringBox = h('div', { class: 'rp-ring', hidden: true });
    const tools = h('div', { class: 'rp-tools' }, opts.controls || null, refresh, cancel, opts.tools || null);
    const hero = overview ? h('header', { class: 'rp-hero overview-hero' },
      h('div', { class: 'overview-mast' }, h('div', { class: 'rp-txt' },
        h('p', { class: 'rp-category' }, 'Microsoft 365'), h2, opts.subtitle ? h('p', { class: 'rp-sub' }, opts.subtitle) : null)),
      h('div', { class: 'overview-toolbar' }, ringBox, h('div', { class: 'overview-actions' }, status, tools))
    ) : screenHero(type, { heading: h2, subtitle: opts.subtitle, status, ring: ringBox, tools, glyph: opts.icon });
    const body = h('div', { class: 'rp-body' });
    const feedback = h('div', { class: 'rp-feedback', hidden: true });
    const bar = h('div', { class: 'progress indeterminate', 'aria-hidden': 'true' }, h('i'));
    let lastGenerated = '';
    panel.append(hero, bar, feedback, body);
    const ctx = {
      panel,
      /** Title shown in the hero and used by the Excel export. */
      setTitle(txt) { h2.textContent = txt; PANEL_META.set(panel, Object.assign({}, PANEL_META.get(panel), { title: txt })); },
      /** Health ring { pct, label, caption, tone } (null hides it). `cellText`: the value as a cell says it, without the drawing. */
      setRing(spec) {
        ringBox.innerHTML = '';
        const ok = spec && spec.pct !== null && spec.pct !== undefined && isFinite(spec.pct);
        ringBox.hidden = !ok;
        PANEL_META.set(panel, Object.assign({}, PANEL_META.get(panel), { ring: ok ? { pct: +spec.pct, pctText: spec.cellText || spec.pctText, label: t(spec.label || ''), caption: spec.caption ? t(spec.caption) : '', tone: spec.tone || 'info' } : null }));
        if (!ok) return;
        ringBox.append(ring(spec), h('div', { class: 'rp-ring-txt' }, h('strong', null, spec.label || ''), spec.caption ? h('span', null, spec.caption) : null));
      },
    };

    // Whether the panel was on the page when it started to load: one that is put there later (a tab, a
    // dialog built step by step) must still be drawn when its answer arrives.
    let shown = false;
    async function load(force) {
      request = new AbortController();
      const { signal } = request;
      Promise.resolve().then(() => { shown = panel.isConnected; });
      const meta = Object.assign({}, PANEL_META.get(panel));
      delete meta.error;
      delete meta.issue;
      delete meta.issueTitle;
      PANEL_META.set(panel, meta);
      feedback.hidden = true;
      feedback.replaceChildren();
      bar.style.display = '';
      bar.classList.add('indeterminate');
      bar.firstChild.style.width = '';
      refresh.disabled = true;
      cancel.hidden = false;
      body.setAttribute('aria-busy', 'true');
      panel.classList.add('loading');
      status.textContent = t('Consultando Microsoft Graph…');
      status.classList.remove('old');
      if (!lastGenerated) body.replaceChildren(skeleton());
      try {
        const permissions = App.me?.permissions || {};
        if (!force && ['partial', 'blocked'].includes(permissions.state) && (permissions.blocked || []).includes(type) && !App.cache[type + JSON.stringify(params)]) {
          throw Object.assign(new Error(''), { failure: { kind: 'consent' } });
        }
        const payload = await fetchReport(type, params, force, (job) => {
          if (job.total > 0) { bar.classList.remove('indeterminate'); bar.firstChild.style.width = Math.min(100, Math.round(100 * job.progress / job.total)) + '%'; }
          const message = job.message ? t(job.message) : t('{n} processados…', { n: num(job.progress) });
          const resume = job.resumeAt && job.waitReason !== 'budget' ? t('Retomada automática às {hora}.', { hora: new Date(job.resumeAt).toLocaleTimeString(CFG.intl || 'pt-BR') }) : '';
          const pages = job.pagesRead > 0 ? t('Páginas recebidas: {n}.', { n: num(job.pagesRead) }) : '';
          status.textContent = [message, pages, resume].filter(Boolean).join(' ');
        }, signal);
        // The reader left this screen while waiting: the answer stays in memory and nothing is drawn.
        if (shown && !panel.isConnected) return;
        bar.style.display = 'none';
        // An analysis that runs after the collection (the WebAssembly engine) is awaited here, so the
        // screen, the Excel workbook and the tests only see the report when it is whole.
        const prepared = opts.prepare ? await opts.prepare(payload) : undefined;
        const content = build(payload, ctx, prepared);
        // Its blocks are spaced by the sheet. A report that is one table alone has no blocks to space.
        if (!content.classList?.contains('dt')) content.classList?.add('rp-flow');
        const cost = collectionTelemetry(payload._meta?.telemetry);
        const warnings = payload._meta?.warnings || [];
        const issues = payload._meta?.issues || [];
        const explained = issues.map((i) => ({ issue: i, notice: reportNotice(type, i, '', opts.graphSource) }));
        const notices = explained.map(({ issue, notice }) => h('li', null, h('strong', null, issue.section), notice.content));
        const other = warnings.filter(w => !issues.some(i => w.startsWith(i.section + ':')));
        // What the collection could not read, part by part: the check of the reports lists it.
        const limits = [...explained.map(({ issue, notice }) => ({ section: issue.section || '', kind: issue.kind || '', text: notice.summary })), ...other.map((w) => ({ section: '', kind: '', text: String(w) }))];
        // A source can fail after a successful job. The report check must not call that complete.
        for (const item of content?.querySelectorAll?.('.report-limit, .unread .list li') || []) {
          limits.push({ section: '', kind: 'partial', text: item.textContent.trim() });
        }
        const notice = type === 'devicescore' && issues.length ? deviceScoreCoverage(payload, issues, notices, other)
          : warnings.length || issues.length ? h('div', { class: 'alert warn report-partial' }, h('strong', null, 'Limitações desta consulta'), h('ul', { class: 'list' }, ...notices, ...other.map((w) => h('li', null, w)))) : null;
        body.replaceChildren(...[notice, content, cost].filter(Boolean));
        openAsked(type, body);
        refreshLabel.textContent = t('Gerar novamente');
        refresh.title = t('Consultar o Microsoft Graph novamente');
        PANEL_META.set(panel, { ...PANEL_META.get(panel), generatedAt: payload._meta?.generated_at || null, coverageNote: notice || limits.length ? t('Consulte as limitações desta coleta ao interpretar os indicadores.') : '', limits, cost: payload._meta?.telemetry || null });
        lastGenerated = fmtDate(payload._meta?.generated_at);
        // An answer this tab has kept for more than an hour says its age: whoever reads decides whether to ask again.
        const hours = Math.floor((Date.now() - Date.parse(payload._meta?.generated_at)) / 36e5) || 0;
        status.textContent = hours > 0 ? t('Gerado em {s}, há mais de {n} h', { s: lastGenerated, n: num(hours) }) : t('Gerado em {s}', { s: lastGenerated });
        status.classList.toggle('old', hours > 0);
        if (opts.ring) { let spec = null; try { spec = opts.ring(payload); } catch (e) { spec = null; } ctx.setRing(spec); }
      } catch (e) {
        bar.style.display = 'none';
        status.textContent = lastGenerated ? t('Exibindo a última consulta concluída em {s}.', { s: lastGenerated }) : '';
        if (!lastGenerated) body.replaceChildren();
        if (e.checkpoint) {
          feedback.hidden = false;
          feedback.append(h('div', { class: 'alert warn', role: 'status' }, h('p', null, e.message),
            h('button', { type: 'button', class: 'btn sm', onclick: () => App.go('activity') }, 'Abrir Meus relatórios')));
          PANEL_META.set(panel, { ...PANEL_META.get(panel), ...(lastGenerated ? { coverageNote: e.message } : { error: e.message, issue: 'checkpoint' }) });
          return;
        }
        const issue = signal.aborted ? { kind: 'cancelled' } : readIssue(e);
        const notice = reportNotice(type, issue, e.message, opts.graphSource);
        if (['access', 'license', 'consent', 'authorization'].includes(issue.kind)) {
          refreshLabel.textContent = t('Verificar acesso');
          refresh.title = t('Verificar novamente após ajustar o acesso no tenant');
        }
        feedback.hidden = false;
        feedback.append(h('div', { class: 'alert ' + (signal.aborted || lastGenerated ? 'warn' : 'danger'), role: 'alert' }, notice.content));
        PANEL_META.set(panel, { ...PANEL_META.get(panel), ...(lastGenerated ? { coverageNote: t('A atualização falhou. Os dados exibidos pertencem à última consulta concluída.') } : { error: notice.summary, issue: issue.kind || 'request', issueTitle: notice.title }) });
      } finally {
        request = null;
        refresh.disabled = false;
        cancel.hidden = true;
        body.removeAttribute('aria-busy');
        panel.classList.remove('loading');
      }
    }
    const loading = load(!!App.harvestFresh);
    if (Array.isArray(App.harvesting)) App.harvesting.push(loading);
    return panel;
  }

  /* ------------------------------------------------------------- views
     The screens register themselves here (views/*.js). What follows is shared by more than one pack. */
  const views = {};
  /** "Never" is a finding only when Microsoft reports sign-ins for the tenant and the account is not new. */
  const daysWithout = (r) => (r.siaUnknown ? '—' : r.daysSinceSignIn ?? badge('nunca', r.daysSinceCreated != null && r.daysSinceCreated < 30 ? '' : 'danger'));
  const isoDay = fmtDay;
  const DEVICE_SCORE_METRICS = {
    boot: 'Desempenho de inicialização', apps: 'Confiabilidade de aplicativos', work: 'Trabalho de qualquer lugar',
    resources: 'Desempenho de recursos', battery: 'Integridade da bateria', practices: 'Práticas recomendadas',
  };
  function deviceScoreAdvice(kinds, sections) {
    const steps = [];
    if (kinds.includes('unavailable')) steps.push(sections.every(section => ['Referências de comparação', 'Categorias das referências', 'Detalhes da referência'].includes(section))
      ? 'No Intune, abra Endpoint Analytics → Configurações → Referências e confira quais comparações estão disponíveis para a empresa.'
      : 'No Intune, compare a Visão geral com o escopo Todos os dispositivos na mesma organização. Se o Intune já mostra pontuações, consulte o diagnóstico da fonte do Graph. O Configuration Manager é opcional para equipamentos gerenciados pelo Intune.');
    if (kinds.includes('consent') || kinds.includes('access')) {
      steps.push('Confira o consentimento para DeviceManagementManagedDevices.Read.All no aplicativo da empresa conectada.');
      if ((App.me?.permissions?.mode || CFG.tenancy) === 'per_tenant') steps.push('Para uma função personalizada no Intune, confira Endpoint Analytics/Read, Organization/Read e Managed Devices/Read, além do escopo de dispositivos da conta.');
    }
    if (kinds.includes('license')) steps.push('Confirme a licença ativa de Intune. As categorias de bateria e desempenho de recursos dependem do Intune Advanced Analytics.');
    return steps;
  }
  function deviceScoreCoverage(payload, issues, notices, other) {
    const fromHistory = payload.overview?.source === 'history';
    const kinds = issues.map(issue => issue.kind);
    const title = fromHistory ? 'O resumo atual está indisponível. Há uma medição histórica.' : 'Cobertura parcial do Endpoint Analytics';
    const guidance = deviceScoreAdvice(kinds, issues.map(issue => issue.section));
    if (payload.historyStatus === 'empty') guidance.unshift('O histórico não retornou uma medição com data e pontuação válidas.');
    if (payload.historyStatus === 'partial') guidance.unshift('A leitura do histórico terminou antes da última página. A data exibida corresponde à medição mais recente entre os registros recebidos.');
    const detail = h('details', null, h('summary', null, 'Ver diagnóstico por fonte'), h('ul', { class: 'list' }, ...notices, ...other.map(w => h('li', null, w))));
    return h('div', { class: 'alert warn report-partial' }, h('strong', null, title),
      h('ul', { class: 'list' }, ...guidance.map(msg => h('li', null, msg))),
      h('a', { href: LEARN + 'intune/endpoint-analytics/configure', target: '_blank', rel: 'noopener noreferrer' }, 'Configurar a coleta no Intune'), detail);
  }

  /* Licensing */
  /* "ignored" exists only where an administrator of the tenant chose it ("Preços e classificação" of the licensing screen). */
  const KIND = { paid: ['Paga', 'info'], dev: ['Desenvolvedor', 'warn'], free: ['Gratuita', 'ok'], trial: ['Avaliação', 'warn'], nonseat: ['Não por usuário', ''], review: ['A classificar', 'warn'], ignored: ['Ignorada', ''] };
  const product = (name, code) => h('div', { class: 'prod' }, h('span', { class: 'prod-name' }, raw(name)), code && code !== name ? h('span', { class: 'prod-code' }, raw(code)) : null);

  function rememberIdentityScore() {
    // OAuth callbacks return to the portal without its original fragment. Retain only this known view.
    try { sessionStorage.setItem('j365.identityScoreReturn', String(Date.now() + 30 * 60 * 1000)); } catch (_) { /* optional */ }
  }

  /** Progress + results dialog shared by actions. run(dlg) returns the job result. */
  function actionDialog(title, intro, confirmLabel, cap, buildBody, onDone) {
    const body = h('div', { class: 'act-dlg', tabindex: '-1' }, intro);
    const foot = h('div', { class: 'act-foot' });
    const go = h('button', { class: 'btn primary', type: 'button' }, icon('bolt'), confirmLabel);
    // The keyboard starts on what changes nothing: Enter confirms no command by accident.
    const cancel = h('button', { class: 'btn', type: 'button', 'data-autofocus': true }, 'Cancelar');
    foot.append(cancel, go);
    body.append(foot);
    let closed = false;
    const d = J.dialog({ title: raw(title), body: h('div', { class: 'dlg-body' }, body), wide: true, onClose: () => { closed = true; } });
    cancel.onclick = () => d.close();
    // Each stage replaces the one before it. The keyboard focus was on what left: it goes to the button
    // of the new stage, or to the stage itself, never back to the page behind the dialog.
    const stage = (nodes, focus) => {
      const held = body.contains(document.activeElement);
      body.replaceChildren(...nodes.filter(Boolean));
      if (held) (focus || body).focus();
    };
    // One region for the whole run, updated in place: a screen reader says each new message once.
    let run = null;
    const progress = (job) => {
      const pct = job.total > 0 ? Math.round((100 * job.progress) / job.total) : null;
      const message = job.message ? t(job.message) : t('Executando…');
      if (!run || !body.contains(run.box)) {
        run = { text: h('strong', { role: 'status' }), bar: h('div', { class: 'progress' }, h('i')) };
        run.box = h('div', { class: 'act-run' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('div', null, run.text, run.bar));
        stage([run.box]);
      }
      if (run.text.textContent !== message) run.text.textContent = message;
      run.bar.classList.toggle('indeterminate', pct === null);
      run.bar.firstChild.style.width = pct === null ? '' : pct + '%';
    };
    const fail = (msg, retry) => {
      const again = retry ? h('button', { class: 'btn primary', type: 'button', onclick: retry }, icon('bolt'), 'Autorizar e tentar de novo') : null;
      stage([h('div', { class: 'alert danger', role: 'alert' }, h('strong', null, 'Falha: '), msg), again ? h('div', { class: 'act-foot' }, again) : null], again);
    };
    const setTitle = (txt) => { const el = d.el && d.el.querySelector('.dlg-head h2'); if (el) el.textContent = txt; };
    // From here on the commands may have been applied. A retry follows the same job, which sends each one once.
    const follow = async (job) => {
      progress(job);
      try {
        const res = await followJob(job, progress, { exo: cap === 'exchange' });
        setTitle(t('Resultado'));
        stage([buildBody(res)]);
        if (onDone) onDone(res);
      } catch (e) {
        if (e.message === 'unauthenticated') return;
        const where = cap === 'exchange' ? 'O Exchange pode já ter recebido parte dos comandos. Confira as caixas de correio antes de repetir a ação.' : 'O Intune pode já ter recebido parte dos comandos. Confira os dispositivos antes de repetir a ação.';
        const again = !e.ended && ![400, 404].includes(e.status) ? h('button', { class: 'btn primary', type: 'button', onclick: () => follow(job) }, icon('refresh'), 'Buscar o resultado') : null;
        stage([h('div', { class: 'alert danger', role: 'alert' }, h('strong', null, e.ended ? 'Falha: ' : 'O resultado não chegou: '), e.message),
          h('div', { class: 'alert warn' }, where), again ? h('div', { class: 'act-foot' }, again) : null], again);
      }
    };
    let running = false;
    const execute = async (payloadFn) => {
      if (running) return; // one job per confirmation
      running = true;
      progress({ message: 'Iniciando…', progress: 0, total: 0 });
      let job;
      try { job = await Actions.start(cap, payloadFn()); } catch (e) {
        running = false;
        if (e.needAuth) fail(e.message, (ev) => { if (ev && ev.currentTarget) ev.currentTarget.disabled = true; Actions.authorize(cap).then(() => { if (!closed) execute(payloadFn); }).catch((p) => { d.close(); Actions.explain(cap, p); }); });
        else if (e.message !== 'unauthenticated') fail(e.message);
        return;
      }
      await follow(job);
    };
    return { d, body, go, execute, fail, isClosed: () => closed, busy: false };
  }
  /** Banner on top of a result when the job stopped early (authorization expired / actions turned off). */
  const haltNote = (s) => (s && s.halted ? h('div', { class: 'alert warn' }, h('strong', null, s.halted === 'auth' ? 'A autorização expirou durante a execução. ' : 'As ações foram desativadas neste tenant durante a execução. '), t('{n} item(ns) não foram processados — estão marcados no resultado. Os demais foram concluídos.', { n: num(s.skipped || 0) })) : null);
  /** Click handler body: authorize in the same click (popup) when needed, then execute. */
  function authorizeThen(cap, dlg, payloadFn, need = 120) {
    if (dlg.busy || dlg.go.disabled) return;
    dlg.busy = true; // one job per confirmation, even with a double click or options toggled meanwhile
    dlg.go.disabled = true;
    if (Actions.ready(cap, need)) { dlg.execute(payloadFn); return; }
    // Closing the dialog while the Microsoft window is open cancels: nothing is started afterwards.
    Actions.authorize(cap).then(() => { if (!dlg.isClosed()) dlg.execute(payloadFn); }).catch((p) => { if (!dlg.isClosed()) dlg.d.close(); Actions.explain(cap, p); });
  }
  const DEV_MAX = 1000, MBX_MAX = 200; // same limits as the server (Device_Sync::MAX, Mailbox_Archive::MAX)

  /* ------------------------------------------------------------- view packs
     The screens live in views/*.js. Each file registers a function that receives these building blocks;
     what one pack makes for another (a panel "Meus relatórios" reopens) is added to the same object. */
  const PACK = {
    actionDialog, Actions, alert, api, App, APP, authorizeThen, badge, BAR_DATA, barList, bool, bytes, CFG, countBy, counting, DataTable, daysWithout, DEV_MAX,
    DEVICE_SCORE_METRICS, donut, Engine, executiveDialog, explain, fmtDate, fmtDay, fmtPct, followReadJob, h, haltNote, harvestPanel, harvestViews, holdsSeat, icon, initials, insightList, isoDay, J,
    KIND, kpiGroups, kpis, kv, labelled, list, MBX_MAX, meter, methodName, modal, NAV, navIcon, num, own, pctOf, product, put, raw, readIssue, readJobs, reason,
    received, rememberIdentityScore, rememberReport, renderShell, REPORT_REQUEST_MS, REPORT_WAIT_MS, reportNotice, reportPanel, reportScreens, ring, root, seatKind,
    SEVERITY, SHEET_NAMES, showTenantLogo, skeleton, stamp, t, TABLE_DATA, tenantLogoInfo, tenantLogos, toast, toneFor, views, vizCard, vizRow,
    withDeadline, word, wordColumn, WORDS, workspace, yesNo,
  };
  for (const install of window.J365Packs || []) install(PACK);

  /* ------------------------------------------------------------- paper
     A table goes to paper with all its columns: the class gives it the letters of a printed table, and what is
     still wider than the sheet is written smaller. The sheet lies on its side (@page report, in portal.css). */
  const SHEET_WIDTH = 940; // CSS pixels between the margins of a Letter page on its side, inside a panel
  window.addEventListener('beforeprint', () => {
    root.querySelectorAll('.dt').forEach((table) => table.toPaper?.(true)); // before the class, which leaves the tables without a scroll to remember
    document.documentElement.classList.add('to-paper');
    for (const table of root.querySelectorAll('.tablewrap table')) {
      table.classList.remove('tight');
      table.style.width = 'min-content';
      const asked = table.offsetWidth || SHEET_WIDTH;
      table.style.width = '';
      table.style.setProperty('--fit', Math.max(0.5, Math.min(1, SHEET_WIDTH / asked)).toFixed(3));
      table.classList.toggle('tight', asked > SHEET_WIDTH * 2); // half the size is the smallest that can be read: the rest comes from breaking long words
    }
  });
  window.addEventListener('afterprint', () => {
    document.documentElement.classList.remove('to-paper');
    root.querySelectorAll('.dt').forEach((table) => table.toPaper?.(false));
  });

  /* ------------------------------------------------------------- boot
     A visitor's page brings neither this file nor the screens: landing.js draws the public home by itself. */
  if (CFG.authenticated) {
    // core.js calls this after swapping the dictionary: re-render in the new language, keeping data.
    // Once the session has ended there is nothing to keep: the page reloads in the language chosen.
    window.J365Relang = () => { if (App.me) { keepTables(); renderShell(true); } else location.reload(); };
    // The texts of the page's language may still be on their way (a file the browser keeps): what the
    // server drew stays on the screen meanwhile, and nothing is drawn in Portuguese to be drawn again.
    J.whenReady(() => renderShell());
  }
})();
