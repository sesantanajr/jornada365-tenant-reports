/* Tenant Jornada365 — licensing: products, seats, cost, licenses to review and subscriptions.
   A view pack: portal.js hands over its building blocks and these screens register themselves. */
(window.J365Packs = window.J365Packs || []).push(function (P) {
  'use strict';
  const {
    api, App, badge, barList, bool, CFG, counting, DataTable, donut, fmtDate, fmtDay, h, icon, insightList, isoDay, J, KIND, kpiGroups, kv, list, meter, modal, num, own, pctOf, product,
    raw, reason, REPORT_REQUEST_MS, reportPanel, seatKind, t, toast, views, vizCard, vizRow, yesNo,
  } = P;

  /* What an administrator may decide for a product (License_Pricing::CLASSES), and the kind it becomes. */
  const CLASSES = [['paid', 'Paga'], ['trial', 'Avaliação'], ['free', 'Gratuita'], ['ignore', 'Ignorar']];
  const CLASS_KIND = { paid: 'paid', trial: 'trial', free: 'free', ignore: 'ignored' };
  /* Kinds that have a price: seats that were bought, and products of the organization (capacity, storage). */
  const COSTS = ['paid', 'nonseat'];
  /* Why a product has its kind (Sku_Catalog::describe). */
  const KIND_WHY = {
    catalog: 'Produto do catálogo da Microsoft, atribuído por usuário.', subscription: 'Todas as assinaturas deste produto no tenant são de avaliação.',
    name: 'Definido pelo nome ou pelo código do produto.', company: 'Produto da organização: não é atribuído a pessoas.',
    volume: 'Dez mil unidades ou mais, com quase nenhuma em uso.',
    selfservice: 'Avaliação com dez mil unidades ou mais, típica de oferta de autoatendimento: não é um conjunto de lugares comprados.',
    unread: 'O Microsoft Graph recusou a leitura das assinaturas: não se sabe se este produto foi comprado ou é uma avaliação.',
    admin: 'Definido por um administrador desta organização em "Preços e classificação".',
  };
  const whyOf = (r) => (r.why !== 'unknown' ? KIND_WHY[r.why]
    : r.kind === 'review' ? 'Não está no catálogo de produtos da Microsoft e tem dez mil unidades ou mais: fica fora dos totais até ser classificado.'
      : 'Não está no catálogo de produtos da Microsoft. Conta como lugar por ser atribuído por usuário e ter menos de dez mil unidades.');
  /* What "Tipo" says. A product nobody classed and a type that could not be read say so, whatever they count as. */
  const typeOf = (r) => (r.unclassed ? KIND.review : r.why === 'unread' ? ['Tipo não lido', 'warn'] : KIND[r.kind] || [r.kind, '']);
  /* Group-based licensing: what stopped the assignment (licenseAssignmentState.error). */
  const LICENSE_ERROR = {
    CountViolation: 'Sem licenças disponíveis', MutuallyExclusiveViolation: 'Conflito com um plano que o usuário já tem', DependencyViolation: 'Outro produto do usuário depende deste plano',
    ProhibitedInUsageLocationViolation: 'Plano não permitido no local de uso', UniquenessViolation: 'Endereço de proxy duplicado', Other: 'Outro motivo',
  };
  const SKU_STATUS_CLS = { Enabled: 'ok', Warning: 'warn', Suspended: 'danger', Deleted: 'danger', LockedOut: 'danger' };

  /*
   * What the licenses cost, from the unit prices the organization recorded (Microsoft Graph has no price list).
   *   rows     the products of the report (Licensing::finalize)
   *   prices   { SKU ID: price of one unit for a month }
   *   bundles  lists of SKU IDs (the licenses of an account), each list priced as a whole
   * An amount is counted in ten-thousandths of the currency, as a whole number: a price has at most four
   * decimal places, so price × units is exact. Each amount is rounded once, half up, to cents, and a total
   * is the exact sum rounded once: with prices of more than two decimal places it can differ by a cent
   * from the sum of the rounded lines.
   */
  function licensingCost(rows, prices, bundles = []) {
    const unit = (id) => {
      const price = prices && Object.prototype.hasOwnProperty.call(prices, id) ? prices[id] : null;
      return typeof price === 'number' && Number.isFinite(price) && price >= 0 ? BigInt(Math.round(price * 10000)) : null;
    };
    const whole = (n) => BigInt(Math.max(0, Math.trunc(Number(n) || 0)));
    const cents = (amount) => Number((amount + 50n) / 100n) / 100;
    const out = { products: {}, monthly: 0, idle: 0, recoverable: 0, recoverableSeats: 0, priced: 0, unpriced: 0, bundles: [] };
    const sum = { monthly: 0n, idle: 0n, recoverable: 0n };
    const paid = new Map(); // each paid product with seats in force => its price, or null
    for (const r of rows || []) {
      if (!COSTS.includes(r.kind)) continue; // a trial, a free product and an ignored one cost nothing
      const seats = r.kind === 'paid', live = r.state !== 'ended';
      const price = unit(r.skuId), units = live ? whole((r.enabled || 0) + (r.warning || 0)) : 0n;
      if (seats && live) paid.set(r.skuId, price);
      if (price === null) {
        if (seats && units > 0n) out.unpriced++;
        continue;
      }
      // Idle and recoverable seats exist only where licenses are assigned to people.
      const monthly = price * units, idle = seats ? price * whole(live ? r.available : 0) : null, recoverable = seats ? price * whole(r.recoverable) : null;
      sum.monthly += monthly;
      sum.idle += idle === null ? 0n : idle;
      sum.recoverable += recoverable === null ? 0n : recoverable;
      out.recoverableSeats += seats ? Number(whole(r.recoverable)) : 0;
      out.priced++;
      out.products[r.skuId] = { price: Number(price) / 10000, monthly: cents(monthly), idle: idle === null ? null : cents(idle), recoverable: recoverable === null ? null : cents(recoverable) };
    }
    out.monthly = cents(sum.monthly);
    out.idle = cents(sum.idle);
    out.recoverable = cents(sum.recoverable);
    // An account: what its paid licenses cost. Not known while one of them has no price.
    out.bundles = (bundles || []).map((ids) => {
      let total = 0n;
      for (const id of ids || []) {
        if (!paid.has(id)) continue;
        if (paid.get(id) === null) return null;
        total += paid.get(id);
      }
      return cents(total);
    });
    return out;
  }
  Object.assign(P, { licensingCost });

  /* An amount in the currency of the organization, written as the language of the screen writes it. */
  const moneyFormats = new Map();
  function money(amount, currency, digits = 2) {
    if (amount === null || amount === undefined) return '—';
    const key = (CFG.intl || 'pt-BR') + ' ' + currency + ' ' + digits;
    if (!moneyFormats.has(key)) moneyFormats.set(key, new Intl.NumberFormat(CFG.intl || 'pt-BR', { style: 'currency', currency, maximumFractionDigits: digits }));
    return moneyFormats.get(key).format(amount);
  }

  /*
   * "Preços e classificação": the price of one unit of each product for a month, the currency of those
   * prices and, where the automatic classification is wrong for this organization, how a product counts.
   * Only what was touched is sent, so two administrators recording different products do not undo each other.
   */
  function pricingDialog(p, done) {
    const canEdit = !!App.me?.user?.can?.manageAccess;
    let stored = App.me.tenant.settings.licensing;
    const touched = { currency: false, prices: new Set(), classes: new Set() };
    const msg = h('div', { role: 'status', 'aria-live': 'polite' });
    const say = (ok, text) => { msg.className = 'alert ' + (ok ? 'ok' : 'danger'); msg.textContent = t(text); };
    const typed = new Intl.NumberFormat(CFG.intl || 'pt-BR', { useGrouping: false, maximumFractionDigits: 4 });
    const shownPrice = (price) => (typeof price === 'number' ? typed.format(price) : '');
    /* What was typed: null (no price), a number, or NaN (not a price). A comma or a point separates the decimals. */
    const parse = (text) => { const s = String(text).trim(); return s === '' ? null : /^\d{1,6}(?:[.,]\d{1,4})?$/.test(s) ? Number(s.replace(',', '.')) : NaN; };
    const currency = h('select', { class: 'j365-input', disabled: !canEdit, onchange: () => { touched.currency = true; } }, ...(stored.currencies || [stored.currency]).map((code) => h('option', { value: code }, raw(code))));
    currency.value = stored.currency;
    const fields = (p.rows || []).map((r) => {
      const id = r.skuId;
      const kind = h('select', { class: 'j365-input', disabled: !canEdit, onchange: () => { touched.classes.add(id); paint(); } },
        h('option', { value: '' }, raw(t('Automático ({s})', { s: t((r.unclassed ? KIND.review : KIND[r.auto] || [r.auto])[0]) }))), ...CLASSES.map(([value, label]) => h('option', { value }, label)));
      const price = h('input', { type: 'text', class: 'j365-input', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', disabled: !canEdit, onchange: () => {
        touched.prices.add(id);
        const value = parse(price.value);
        if (value !== null && !Number.isNaN(value)) price.value = shownPrice(value); // shows how the number was understood
        paint();
      } });
      // The name of a product is never looked up in the dictionary.
      kind.setAttribute('aria-label', t('Classificação') + ': ' + r.name);
      price.setAttribute('aria-label', t('Preço unitário') + ': ' + r.name);
      // A price counts for seats that were bought and for products of the organization: nothing else has a cost.
      function paint() {
        price.disabled = !canEdit || !COSTS.includes(kind.value ? CLASS_KIND[kind.value] : r.auto);
        if (!price.disabled && Number.isNaN(parse(price.value))) price.setAttribute('aria-invalid', 'true'); else price.removeAttribute('aria-invalid');
      }
      // What is stored, except where this person already typed something else.
      const fill = () => {
        if (!touched.classes.has(id)) kind.value = stored.classes[id] || '';
        if (!touched.prices.has(id)) price.value = shownPrice(stored.prices[id]);
        paint();
      };
      fill();
      return { id, kind, price, fill, row: h('tr', null, h('td', { class: 'wrap' }, product(r.name, r.part)), h('td', null, raw(num(r.state === 'ended' ? 0 : r.enabled + r.warning))), h('td', null, kind), h('td', null, price)) };
    });
    const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const body = {}, prices = {}, classes = {};
      if (touched.currency && currency.value !== stored.currency) body.currency = currency.value;
      for (const f of fields) {
        if (touched.prices.has(f.id) && !f.price.disabled) {
          const value = parse(f.price.value);
          if (Number.isNaN(value)) { say(false, 'Preço inválido: informe um número de 0 a 999.999,9999, com até quatro casas decimais.'); f.price.focus(); return; }
          if (value !== (stored.prices[f.id] ?? null)) prices[f.id] = value;
        }
        if (touched.classes.has(f.id) && f.kind.value !== (stored.classes[f.id] || '')) classes[f.id] = f.kind.value;
      }
      if (Object.keys(prices).length) body.prices = prices;
      if (Object.keys(classes).length) body.classes = classes;
      if (!Object.keys(body).length) { dialog.close(); return; }
      save.disabled = true;
      try {
        const r = await api('tenant/settings', { method: 'PATCH', body: { licensing: body } });
        App.me.tenant.settings = r.settings;
        dialog.close();
        toast(t('Preços e classificação salvos.'), 'ok');
        done(!!body.classes); // another classification changes what the report counts: it is read again
      } catch (e) {
        say(false, e.message);
        if (e.status === 409) {
          // Somebody else changed the settings meanwhile: show them as they are now. What was typed here stays.
          try {
            const now = await api('me', { timeout: REPORT_REQUEST_MS });
            if (now?.tenant?.settings?.licensing) {
              App.me.tenant.settings = now.tenant.settings;
              stored = now.tenant.settings.licensing;
              if (!touched.currency) currency.value = stored.currency;
              for (const f of fields) f.fill();
            }
          } catch (ignored) { /* the message already says what to do */ }
        }
      } finally { save.disabled = false; }
    } }, 'Salvar');
    const dialog = J.dialog({ title: 'Preços e classificação', wide: true, cls: 'lic-prices', body: h('div', { class: 'dlg-body' },
      h('p', { class: 'lead-sm' }, 'Informe o preço mensal de uma unidade de cada produto, como a organização paga. O Microsoft Graph não tem tabela de preços: estes valores ficam guardados no portal e só entram nas contas desta tela.'),
      canEdit ? null : h('div', { class: 'alert info small' }, 'Somente Global Administrator ou Privileged Role Administrator (atribuição ativa) podem registrar preços e classificar as licenças.'),
      h('label', { class: 'lic-currency' }, h('span', null, 'Moeda dos preços'), (canEdit && currency.setAttribute('data-autofocus', ''), currency)),
      h('p', { class: 'muted small' }, 'A classificação automática vem do catálogo da Microsoft e das assinaturas do tenant: mude-a só quando estiver errada para a organização. "Ignorar" tira o produto de todos os números. O preço vale para produtos pagos e para produtos da organização: avaliações, gratuitos e ignorados não têm custo.'),
      h('div', { class: 'tablewrap', style: '--table-min: 620px' }, h('table', null,
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Produto'), h('th', { scope: 'col' }, 'Unidades'), h('th', { scope: 'col' }, 'Classificação'), h('th', { scope: 'col' }, 'Preço unitário (por mês)'))),
        h('tbody', null, ...fields.map((f) => f.row)))),
      msg,
      h('div', { class: 'actions' }, canEdit ? save : null, h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, canEdit ? 'Cancelar' : 'Fechar'))) });
    return dialog;
  }

  /* Everything under the title of the report. Drawn again when the prices change: the report itself is the same. */
  function licensingBody(p, pricing, openPricing) {
    const s = p.summary, meta = p._meta || {}, out = [];
    const add = (...nodes) => { for (const n of nodes) if (n) out.push(n); };
    const unread = meta.subscriptions === false; // the type of the products and the dates were not read
    const waste = p.waste || [], overlaps = p.overlaps || [];
    const currency = pricing?.currency || 'BRL';
    const cost = licensingCost(p.rows, pricing?.prices || {}, [...waste.map((r) => r.skuIds), ...overlaps.map((r) => r.redundantIds)]);
    const priced = !!pricing && cost.priced > 0;
    const accountCost = new Map([...waste, ...overlaps].map((r, i) => [r, cost.bundles[i]]));
    const cash = (amount) => money(amount, currency);
    const costOf = (r, part) => cost.products[r.skuId]?.[part] ?? null;
    const costColumn = (key, label, value) => ({ key, label: t(label, { s: currency }), value, render: (r) => raw(cash(value(r))) });
    const pricingButton = () => h('button', { class: 'btn sm', type: 'button', onclick: openPricing }, 'Preços e classificação');
    const live = (r) => r.state !== 'ended';
    const units = (r) => (live(r) ? r.enabled + r.warning : 0);

    const skuTable = DataTable({ rows: p.rows, name: 'licencas-sku', sheet: 'Licenças', pageSize: 25, onRowClick: (r) => modal(r.name, h('div', null,
      kv([['Produto', raw(r.name)], ['Código (skuPartNumber)', raw(r.part)], ['SKU ID', raw(r.skuId)], ['Tipo', typeOf(r)[0]], ...(whyOf(r) ? [['Motivo do tipo', whyOf(r)]] : []), ['Conta nos totais', yesNo(seatKind(r) && live(r))],
        ['Status', r.statusLabel], ...(live(r) ? [] : [['Assinatura', 'Encerrada: nenhum lugar em vigor']]), ['Compradas', num(units(r))], ['Consumidas', num(r.consumed)], ['Disponíveis', live(r) ? num(r.available) : '—'],
        ['Em aviso', num(r.warning)], ['Suspensas', num(r.suspended)], ['Bloqueadas', num(r.lockedOut || 0)], ['Atribuídas diretamente', num(r.direct)], ['Atribuídas por grupo', num(r.group)],
        ...(seatKind(r) && live(r) ? [['Lugares a revisar', num(r.recoverable || 0)]] : []),
        ...(priced ? [['Preço unitário', raw(money(costOf(r, 'price'), currency, 4))], ['Custo mensal', raw(cash(costOf(r, 'monthly')))], ['Custo ocioso', raw(cash(costOf(r, 'idle')))], ['Recuperável por mês', raw(cash(costOf(r, 'recoverable')))]] : []),
        ['Aplica-se a', r.appliesTo === 'Company' ? 'Organização' : 'Usuário']]),
      h('h3', null, t('Planos de serviço ({n})', { n: num(r.plans) })),
      h('ul', { class: 'list cols' }, ...(r.planNames || []).map((n) => h('li', null, raw(n)))))), columns: [
      { key: 'name', label: 'Produto', render: (r) => product(r.name, r.part), export: (r) => r.name, wrap: true },
      { key: 'part', label: 'Código (skuPartNumber)', exportOnly: true },
      { key: 'kind', label: 'Tipo', render: (r) => badge(...typeOf(r)), export: (r) => typeOf(r)[0] },
      { key: 'consumed', label: 'Consumidas', render: (r) => num(r.consumed) },
      // The seats in the grace period still work: they are in the share and in the seats left, so they are here too.
      { key: 'units', label: 'Compradas', value: units, render: (r) => num(units(r)) },
      { key: 'available', label: 'Disponíveis', render: (r) => (!live(r) ? '—' : r.available < 0 ? badge(num(r.available), 'danger') : num(r.available)), export: (r) => (live(r) ? r.available : null) },
      { key: 'pctUsed', label: '% uso', render: (r) => (r.pctUsed === null || r.pctUsed === undefined ? '—' : meter(r.pctUsed, r.pctUsed > 100 ? 'danger' : (r.pctUsed >= 95 ? 'warn' : 'ok'))), export: (r) => r.pctUsed },
      ...(priced ? [
        { key: 'unitPrice', label: t('Preço unitário ({s})', { s: currency }), value: (r) => costOf(r, 'price'), render: (r) => raw(money(costOf(r, 'price'), currency, 4)) },
        costColumn('monthlyCost', 'Custo mensal ({s})', (r) => costOf(r, 'monthly')), costColumn('idleCost', 'Custo ocioso ({s})', (r) => costOf(r, 'idle')),
        { key: 'recoverable', label: 'Lugares a revisar', exportOnly: true }, Object.assign(costColumn('recoverableCost', 'Recuperável por mês ({s})', (r) => costOf(r, 'recoverable')), { exportOnly: true }),
      ] : []),
      { key: 'warning', label: 'Em aviso', render: (r) => r.warning ? badge(num(r.warning), 'warn') : '—' },
      { key: 'statusLabel', label: 'Status', render: (r) => badge(r.statusLabel || '—', SKU_STATUS_CLS[r.status] || '') },
      { key: 'direct', label: 'Diretas', render: (r) => num(r.direct) }, { key: 'group', label: 'Por grupo', render: (r) => num(r.group) },
      { key: 'plans', label: 'Planos de serviço', render: (r) => num(r.plans) },
      { key: 'planNames', label: 'Planos de serviço (códigos)', exportOnly: true },
      { key: 'suspended', label: 'Suspensas', exportOnly: true }, { key: 'lockedOut', label: 'Bloqueadas', exportOnly: true },
      { key: 'appliesTo', label: 'Aplica-se a', exportOnly: true, export: (r) => (r.appliesTo === 'Company' ? 'Organização' : 'Usuário') },
      { key: 'skuId', label: 'SKU ID', exportOnly: true },
    ], filters: [
      { id: 'seat', label: 'Por usuário', fn: seatKind }, { id: 'paid', label: 'Pagas', fn: (r) => r.kind === 'paid' && r.why !== 'unread' },
      unread ? { id: 'unread', label: 'Tipo não lido', fn: (r) => r.why === 'unread' } : null,
      { id: 'trial', label: 'Avaliação/desenvolvedor', fn: (r) => ['trial', 'dev'].includes(r.kind) }, { id: 'free', label: 'Gratuitas/da organização', fn: (r) => ['free', 'nonseat'].includes(r.kind) },
      s.reviewSkus ? { id: 'review', label: 'A classificar', fn: (r) => r.unclassed } : null, s.ignoredSkus ? { id: 'ignored', label: 'Ignoradas', fn: (r) => r.kind === 'ignored' } : null,
      { id: 'direct', label: 'Com atribuição direta', fn: (r) => r.direct > 0 },
      // Which products are near the end, exceeded or unused is decided once, by the report.
      { id: 'near', label: 'Quase esgotadas (≥ 95%)', fn: (r) => r.near }, { id: 'over', label: 'Excedidas', fn: (r) => r.over }, { id: 'unused', label: 'Sem atribuição', fn: (r) => r.unused },
      s.endedSkus ? { id: 'ended', label: 'Assinatura encerrada', fn: (r) => !live(r) && r.kind !== 'ignored' } : null,
      { id: 'status', label: 'Em aviso/suspensas', fn: (r) => ['Warning', 'Suspended', 'LockedOut'].includes(r.status) },
      priced && cost.unpriced ? { id: 'unpriced', label: 'Sem preço', fn: (r) => r.kind === 'paid' && units(r) > 0 && !cost.products[r.skuId] } : null,
    ] });
    const tables = {}; // built below the numbers that open them
    const show = (name, filter = null) => () => tables[name].setFilter(filter);
    const accounts = (n) => (n ? t('em {n} conta(s)', { n: num(n) }) : null);
    // The paid part of a total, said only when the total has something else in it.
    const paidPart = (paid, total) => (paid != null && total && paid !== total ? t('Pagos: {n}', { n: num(paid) }) : null);
    const mix = s.paidSkus != null && s.trialSkus ? [s.paidSkus ? t('Pagos: {n}', { n: num(s.paidSkus) }) : null, t('Avaliação ou desenvolvedor: {n}', { n: num(s.trialSkus) })].filter(Boolean).join(' · ') : null;
    // A cost exists once the organization recorded a price. In the executive workbook, where a report has eight
    // cards, the costs take the place of the three counts marked "brief: !priced".
    const coin = (label, value, more) => (priced ? { label, value, format: cash, brief: true, ...more } : null);
    const recover = s.sharedAccounts ? 'recover' : null;

    if (unread) add(h('div', { class: 'alert warn' }, 'O Microsoft Graph recusou a leitura das assinaturas: o tipo dos produtos (compra ou avaliação) e as datas de fim não foram lidos. Os produtos marcados com "Tipo não lido" contam como lugares, mas este relatório não sabe se foram comprados.'));
    // Zeros with a reason: none of the products is made of seats. The screen says so before the numbers do.
    if (p.rows.length && !s.skus) add(h('div', { class: 'alert info' }, h('span', null, t('Nenhum dos {n} produto(s) deste tenant conta como lugar: são gratuitos com unidades ilimitadas, da organização, a classificar ou ignorados. Por isso os totais de lugares ficam em zero.', { n: num(p.rows.length) })
      + ' ' + t('A tabela de produtos mostra as licenças atribuídas de cada um e, ao abrir a linha, o motivo do tipo.') + (pricing ? ' ' + t('Se algum deles foi comprado, classifique-o como pago.') : '')), ' ', pricing ? pricingButton() : null));
    if (s.skus && s.paidSkus === 0) add(h('div', { class: 'alert info' }, 'Este tenant não tem produto pago: os lugares abaixo são de avaliação ou do Microsoft 365 Developer Program. Eles não geram cobrança, mas acabam e têm data de fim, como os pagos.'));
    add(kpiGroups(
      ['O que foi comprado', 'card', [
        { label: 'Produtos por usuário', value: s.skus, note: mix, onclick: () => skuTable.setFilter('seat') }, { label: 'Lugares', value: s.totalEnabled, note: paidPart(s.paidEnabled, s.totalEnabled), brief: true },
        coin('Custo mensal estimado', cost.monthly, { title: 'Preço unitário × lugares de cada produto com preço registrado.' }),
        { label: 'Gratuitas/da organização', value: s.freeSkus ?? 0, note: s.freeConsumed ? t('Licenças gratuitas em uso: {n}', { n: num(s.freeConsumed) }) : null, onclick: () => skuTable.setFilter('free') },
      ]],
      ['O que está em uso', 'users', [
        { label: 'Consumidos', value: s.totalConsumed, note: paidPart(s.paidConsumed, s.totalConsumed), brief: true }, { label: 'Disponíveis', value: s.totalAvailable, cls: s.totalAvailable < 0 ? 'danger' : '', brief: true },
        coin('Custo ocioso', cost.idle, { cls: cost.idle ? 'warn' : 'ok', of: cost.monthly, ofText: '{p} do custo mensal', title: 'Preço unitário × lugares disponíveis de cada produto pago.' }),
      ]],
      ['O que pode ser recuperado', 'refresh', [
        { label: 'Lugares a revisar', value: s.wasteSeats, cls: s.wasteSeats ? 'warn' : 'ok', note: [accounts(s.wasteAccounts), paidPart(s.paidWasteSeats, s.wasteSeats)].filter(Boolean).join(' · ') || null, onclick: show('waste', recover), brief: true },
        coin('Recuperável por mês', cost.recoverable, { cls: cost.recoverable ? 'warn' : 'ok', note: cost.recoverableSeats ? t('Lugares pagos: {n}', { n: num(cost.recoverableSeats) }) : null, title: 'Preço unitário × lugares a revisar e sobrepostos de cada produto pago, cada licença contada uma vez.' }),
        { label: 'Sobreposições (lugares)', value: s.overlapSeats ?? 0, cls: s.overlapSeats ? 'danger' : 'ok', note: accounts(overlaps.length), onclick: show('overlaps'), brief: !priced },
        { label: 'Desabilitados c/ licença', value: s.disabledLicensed, cls: s.disabledLicensed ? 'warn' : 'ok', onclick: show('waste', 'disabled') },
        { label: 'Inativos c/ licença', value: meta.premium ? s.inactiveLicensed : null, cls: s.inactiveLicensed ? 'warn' : 'ok', onclick: meta.premium ? show('waste', 'inactive') : null,
          title: meta.premium ? null : (meta.activity === 'refused' ? 'O Microsoft Graph recusou a leitura do último login.' : 'Requer Microsoft Entra ID P1 ou P2.') },
        { label: 'Convidados c/ licença', value: s.guestsLicensed, onclick: show('waste', 'guest') },
        s.sharedAccounts ? { label: 'Possíveis caixas compartilhadas', value: s.sharedAccounts, onclick: show('waste', 'shared') } : null,
      ]],
      ['O que pede atenção', 'siren', [
        { label: 'Excedidos', value: s.overAssigned, cls: s.overAssigned ? 'danger' : '', onclick: () => skuTable.setFilter('over'), brief: true }, { label: 'Quase esgotados (≥ 95%)', value: s.nearCapacity, cls: s.nearCapacity ? 'warn' : '', onclick: () => skuTable.setFilter('near'), brief: !priced },
        { label: 'Falhas em grupos', value: s.failed, cls: s.failed ? 'danger' : 'ok', onclick: s.failed ? show('failed') : null },
        { label: 'Direta e por grupo', value: s.bothOrigins, cls: s.bothOrigins ? 'warn' : '', title: 'Usuários com o mesmo produto atribuído diretamente e por um grupo.' },
        s.reviewSkus ? { label: 'A classificar', value: s.reviewSkus, some: 'warn', onclick: () => skuTable.setFilter('review') } : null,
        { label: 'Assinaturas a vencer', value: unread ? null : s.expiring, cls: s.expiring ? 'warn' : 'ok', onclick: s.expiring ? show('subscriptions', 'soon') : null, title: unread ? 'O Microsoft Graph recusou a leitura das assinaturas.' : null, brief: !priced },
        // People still holding a license of a product that ended lost the service: that is what makes it urgent.
        s.endedSkus ? { label: 'Assinaturas encerradas', value: s.endedSkus, cls: s.endedAssigned ? 'danger' : 'warn', onclick: () => skuTable.setFilter('ended') } : null,
      ]]));

    // What the numbers above ask to be done, each with the way to the rows it is about.
    const listed = (fn) => ['Ver lista', fn];
    add(insightList([
      s.overAssigned ? { tone: 'danger', text: t('{n} produto(s) com mais licenças atribuídas do que compradas. Regularize a compra ou remova atribuições.', { n: num(s.overAssigned) }), act: listed(() => skuTable.setFilter('over')) } : null,
      s.endedSkus ? { tone: s.endedAssigned ? 'danger' : 'warn', act: listed(() => skuTable.setFilter('ended')), text: t(s.endedAssigned
        ? '{n} produto(s) com a assinatura encerrada (suspensa, bloqueada ou excluída) ainda têm {m} licença(s) atribuída(s). Elas ficam fora dos totais: renove a assinatura ou remova as atribuições.'
        : '{n} produto(s) com a assinatura encerrada (suspensa, bloqueada ou excluída) ficam fora dos totais.', { n: num(s.endedSkus), m: num(s.endedAssigned) }) } : null,
      s.expiring ? { tone: 'warn', act: listed(show('subscriptions', 'soon')), text: t('{n} assinatura(s) a vencer: em aviso (período de carência) ou com até {d} dias para o fim do período. Confira a renovação no Centro de administração do Microsoft 365.', { n: num(s.expiring), d: num(meta.soon_days ?? 30) }) }
        : unread && s.warningSkus ? { tone: 'warn', text: t('{n} produto(s) em aviso: o período de carência depois do fim da assinatura. Confira a renovação no Centro de administração do Microsoft 365.', { n: num(s.warningSkus) }) } : null,
      pricing && priced && cost.unpriced ? { tone: 'warn', act: ['Preços e classificação', openPricing], text: t('{n} produto(s) pago(s) ainda sem preço: os custos desta tela não os incluem.', { n: num(cost.unpriced) }) } : null,
    ], 'Pontos de atenção'));
    // Nothing to price where no product was bought.
    if (pricing && !priced && p.rows.some((r) => COSTS.includes(r.kind) && units(r) > 0)) add(h('div', { class: 'alert info' }, h('span', null, 'Esta tela ainda não mostra custo: o Microsoft Graph não tem tabela de preços. Registre o preço unitário mensal de cada produto em "Preços e classificação" para ver o custo mensal estimado, o custo ocioso e o valor recuperável.'), ' ', pricingButton()));
    const catalogDay = meta.catalog ? (/^\d{4}-\d{2}-\d{2}$/.test(meta.catalog) ? isoDay(meta.catalog) : meta.catalog) : '';
    const rules = [
      s.freeSkus ? 'Os totais contam os produtos atribuídos por usuário e com quantidade limitada: pagos, de avaliação e de desenvolvedor. Produtos gratuitos com unidades ilimitadas (ex.: Microsoft Power Automate Free) e os da organização (capacidade, armazenamento) ficam de fora.' : null,
      s.reviewSkus ? t('Produtos "A classificar" não estão no catálogo de produtos da Microsoft que o portal usa (de {s}) ou têm dez mil unidades ou mais quase sem uso, típico de ofertas gratuitas. Os atribuídos por usuário com menos de dez mil unidades contam como lugares; os demais ficam fora dos totais. Um administrador pode classificá-los em "Preços e classificação".', { s: catalogDay || '—' })
        + (meta.catalogStale ? ' ' + t('A última atualização semanal do catálogo falhou: produtos lançados depois dessa data ainda não são reconhecidos.') : '') : null,
      pricing && priced ? 'Os preços são digitados pela organização em "Preços e classificação": o Microsoft Graph não tem tabela de preços. O custo mensal estimado é o preço unitário × os lugares de cada produto pago (compradas e em aviso) ou as unidades de um produto da organização; avaliações e produtos gratuitos não têm custo.' : null,
    ];
    if (rules.some(Boolean)) add(counting(...rules));

    const seatRows = p.rows.filter((r) => seatKind(r) && live(r));
    if (seatRows.length) {
      const review = Math.min(s.wasteSeats || 0, s.totalConsumed || 0);
      // The part is made of seats and its list of accounts: the name says how many of these there are.
      const toReview = [t('A revisar'), accounts(s.wasteAccounts)].filter(Boolean).join(' ');
      add(vizRow(
        vizCard('Lugares', donut([['Em uso', Math.max(0, (s.totalConsumed || 0) - review), null, 'info'], [toReview, review, show('waste', recover), 'warn'], ['Disponíveis', Math.max(0, s.totalAvailable || 0), null, 'muted']], { centerLabel: t('lugares') })),
        vizCard('Consumo por produto', barList([...seatRows].sort((a, b) => b.consumed - a.consumed).map((r) => [raw(r.name), r.consumed, () => skuTable.setMatch('skuId', r.skuId, r.name)]), s.totalConsumed, { limit: 8 }))));
    }
    add(h('h3', null, 'Produtos (SKUs)'), skuTable);

    if (p.subscriptions?.length) {
      const near = (r) => r.days !== null && r.days <= 30;
      // The date of a subscription that already ended is another one: the day its data is deleted.
      const within30 = (r) => near(r) && r.days >= 0 && (r.status === 'Enabled' || r.status === 'Warning');
      add(h('h3', null, 'Assinaturas e avaliações'), h('p', { class: 'muted small' }, 'A data indica quando a assinatura muda de estado se não for renovada. A Microsoft não informa aqui se a renovação automática está ligada.'));
      add(tables.subscriptions = DataTable({ rows: p.subscriptions, name: 'assinaturas', sheet: 'Licenças · Assinaturas', pageSize: 25, columns: [
        { key: 'name', label: 'Produto', render: (r) => product(r.name, r.part), export: (r) => r.name, wrap: true }, { key: 'part', label: 'Código (skuPartNumber)', exportOnly: true },
        { key: 'trial', label: 'Contrato', value: (r) => (r.trial ? 'Avaliação' : 'Assinatura'), render: (r) => badge(r.trial ? 'Avaliação' : 'Assinatura', r.trial ? 'warn' : 'info') },
        { key: 'units', label: 'Unidades', render: (r) => num(r.units) },
        { key: 'statusLabel', label: 'Status', render: (r) => badge(r.statusLabel || '—', SKU_STATUS_CLS[r.status] || '') },
        { key: 'next', label: 'Fim do período', render: (r) => fmtDay(r.next), export: (r) => r.next },
        { key: 'days', label: 'Dias restantes', render: (r) => (r.days === null ? '—' : near(r) ? badge(raw(num(r.days)), r.days < 8 ? 'danger' : 'warn') : num(r.days)) },
        { key: 'created', label: 'Criada em', render: (r) => fmtDay(r.created), export: (r) => r.created },
      ], filters: [{ id: 'soon', label: 'A vencer', fn: (r) => r.soon }, { id: 'within30', label: 'Terminam em até 30 dias', fn: within30 }, { id: 'trial', label: 'Avaliações', fn: (r) => r.trial }, { id: 'off', label: 'Em aviso/suspensas', fn: (r) => r.status !== 'Enabled' }] }));
    }
    if (p.failed?.length) {
      add(h('h3', null, 'Licenças que o grupo não conseguiu atribuir'), h('p', { class: 'muted small' }, 'O usuário está no grupo, mas não recebeu a licença. Corrija a causa e reprocesse o usuário no Entra ID.'));
      // "groupName": the name of a group belongs to the organization and goes to Excel as it is written.
      add(tables.failed = DataTable({ rows: p.failed, name: 'licencas-falhas', sheet: 'Licenças · Falhas em grupos', pageSize: 25, columns: [
        { key: 'displayName', label: 'Usuário' }, { key: 'upn', label: 'UPN' }, { key: 'product', label: 'Produto', render: (r) => own(r.product), wrap: true },
        { key: 'groupName', label: 'Grupo', value: (r) => r.group, render: (r) => own(r.group), wrap: true },
        { key: 'error', label: 'Motivo', value: (r) => LICENSE_ERROR[r.error] || r.error, wrap: true }, { key: 'since', label: 'Desde', render: (r) => fmtDate(r.since), export: (r) => r.since },
      ] }));
    }

    add(h('h3', null, 'Licenças a revisar (candidatas a recuperação)'),
      h('p', { class: 'muted small' }, t('Contas desabilitadas, convidadas ou sem login há mais de {n} dias que ainda ocupam licença. Confira cada conta antes de remover a licença: este relatório não consegue distinguir uma caixa compartilhada, que pode manter de propósito uma licença do Exchange Online (acima de 50 GB, com arquivamento ou com retenção por litígio).', { n: num(meta.inactive_days ?? 90) })));
    if (s.sharedAccounts) add(h('p', { class: 'muted small' }, t('{n} conta(s) desabilitada(s) só com licenças do Exchange Online aparecem como "Possível caixa compartilhada": ficam na lista para conferência, fora dos lugares a revisar e do valor recuperável.', { n: num(s.sharedAccounts) })));
    if (meta.activity === 'refused') add(h('div', { class: 'alert warn' }, 'O Microsoft Graph recusou a leitura do último login para a conta conectada: o critério de inatividade não foi avaliado (só desabilitados e convidados). Neste portal, uma leitura nunca excede o que as funções do Entra da conta conectada permitem.'));
    else if (!meta.premium) add(h('div', { class: 'alert warn' }, 'Sem Entra ID P1/P2: o critério de inatividade não é avaliado (só desabilitados e convidados).'));
    const accountCostColumn = priced ? [costColumn('monthlyCost', 'Custo mensal ({s})', (r) => accountCost.get(r) ?? null)] : [];
    add(tables.waste = DataTable({ rows: waste, name: 'licencas-a-revisar', sheet: 'Licenças · A revisar', onRowClick: (r) => modal(r.displayName || r.upn, kv([['UPN', own(r.upn)], ['Motivo', reason(r.reason)], ['Licenças', own(r.licenses)], ['Lugares', r.seats],
      ...(priced ? [['Custo mensal', raw(cash(accountCost.get(r) ?? null))]] : []), ['Ativo', yesNo(r.enabled)], ['Último login', fmtDate(r.lastSignIn)]])), columns: [
      { key: 'displayName', label: 'Usuário' }, { key: 'upn', label: 'UPN' }, { key: 'reason', label: 'Motivo', render: (r) => badge(reason(r.reason), r.shared ? 'info' : 'warn'), export: (r) => reason(r.reason), wrap: true }, { key: 'seats', label: 'Lugares' }, { key: 'paidSeats', label: 'Lugares pagos', exportOnly: true },
      ...accountCostColumn, { key: 'licenses', label: 'Licenças', render: (r) => list(r.licenses, 3), wrap: true }, { key: 'lastSignIn', label: 'Último login', render: (r) => fmtDate(r.lastSignIn), export: (r) => r.lastSignIn },
    ], filters: [
      s.sharedAccounts ? { id: 'recover', label: 'A revisar', fn: (r) => !r.shared } : null, { id: 'disabled', label: 'Desabilitados', fn: (r) => !r.enabled },
      unread ? null : { id: 'paid', label: 'Com licença paga', fn: (r) => (r.paidSeats ?? r.seats) > 0 }, { id: 'guest', label: 'Convidados', fn: (r) => /Convidado/.test(r.reason) }, { id: 'inactive', label: 'Inativos/nunca logaram', fn: (r) => /Inativo|Nunca/.test(r.reason) },
      s.sharedAccounts ? { id: 'shared', label: 'Possíveis caixas compartilhadas', fn: (r) => r.shared } : null,
    ] }));

    add(h('h3', null, 'Licenças sobrepostas'), h('p', { class: 'muted small' }, 'O usuário tem um produto que já está incluído em outro produto dele (ex.: Enterprise Mobility + Security E3 junto com Microsoft 365 E3). O portal compara os serviços que a Microsoft lista para cada produto do tenant. Remover o redundante libera o lugar sem perda de serviço — confira antes se há planos desabilitados no produto maior.'));
    add(tables.overlaps = DataTable({ rows: overlaps, name: 'licencas-sobrepostas', sheet: 'Licenças · Sobreposições', emptyText: 'Nenhuma sobreposição encontrada.', columns: [
      { key: 'displayName', label: 'Usuário' }, { key: 'upn', label: 'UPN' },
      { key: 'redundant', label: 'Licença redundante', render: (r) => list(r.redundant, 3), wrap: true }, { key: 'coveredBy', label: 'Já incluída em', render: (r) => list(r.coveredBy, 2), wrap: true },
      { key: 'seats', label: 'Lugares' }, ...accountCostColumn, { key: 'check', label: 'Verificar', render: (r) => r.check ? badge('Planos desabilitados', 'warn') : '—', export: (r) => (r.check ? 'Planos desabilitados' : '') },
      { key: 'enabled', label: 'Ativo', render: (r) => bool(r.enabled) },
    ] }));
    if (catalogDay) add(h('p', { class: 'muted small foot-note' }, t('Nomes oficiais da Microsoft (catálogo de {s}).', { s: catalogDay })));
    return out;
  }

  views.licensing = () => {
    let payload = null, redraw = null;
    const pricing = () => App.me?.tenant?.settings?.licensing || null;
    /* After a change in "Preços e classificação". Another price only changes the sums of this screen. */
    const changed = (classes) => {
      if (classes) {
        // Another classification changes what the reports count: they are read again.
        for (const key of Object.keys(App.cache)) if (/^(licensing|identity|overview)\b/.test(key)) delete App.cache[key];
        if (App.go && App.view === 'licensing') { App.go('licensing', true); return; }
      }
      if (redraw) redraw();
    };
    const open = () => { if (payload && pricing()) pricingDialog(payload, changed); };
    // Only who can open this report receives the prices (Rest_Api::me).
    const button = pricing() ? h('button', { class: 'btn sm glass', type: 'button', disabled: true, onclick: open }, icon('sliders'), 'Preços e classificação') : null;
    return reportPanel('licensing', {}, 'Licenciamento & custo', (p) => {
      const box = h('div');
      payload = p;
      redraw = () => box.replaceChildren(...licensingBody(p, pricing(), open));
      redraw();
      if (button) button.disabled = false;
      return box;
    }, { tools: button, subtitle: 'Compare as licenças compradas e atribuídas e, com os preços que a organização registrar, o custo de cada produto. Revise contas desabilitadas ou inativas, convidados licenciados e usuários com produtos sobrepostos.', graphSource: '/subscribedSkus /directory/subscriptions /users /groups', ring: (p) => {
      const s = p.summary, pc = pctOf(s.totalConsumed, s.totalEnabled);
      return s.totalEnabled ? { pct: pc, label: 'dos lugares em uso', caption: t('Lugares a revisar: {n}', { n: num(s.wasteSeats || 0) }), tone: pc > 100 ? 'danger' : pc >= 80 ? ((s.wasteSeats || 0) > (s.totalConsumed || 0) * 0.15 ? 'warn' : 'ok') : 'warn' } : null;
    } });
  };
});
