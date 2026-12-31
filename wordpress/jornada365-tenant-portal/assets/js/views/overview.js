"use strict";
/* Tenant Jornada365 — tenant overview. Build from frontend/ with npm run build.
 * This view consumes the existing overview report. It does not initiate other Graph reads. */
(() => {
    // Keep the shared registration queue global, and the contract for this pack local to the view.
    const host = window;
    (host.J365Packs ?? (host.J365Packs = [])).push(function installOverview(P) {
        const { App, badge, barList, DataTable, donut, executiveDialog, fmtDate, fmtDay, fmtPct, h, icon, insightList, KIND, kpis, kv, list, meter, num, own, pctOf, product, raw, reportPanel, seatKind, SEVERITY, t, TABLE_DATA, views, vizCard, vizRow, } = P;
        const isCount = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
        const count = (value) => isCount(value) ? value : null;
        const assigned = (l) => isCount(l.consumed);
        const measured = (l) => assigned(l) && isCount(l.enabled);
        function occupancy(l) {
            if (!seatKind(l) || !measured(l) || l.enabled === 0)
                return null;
            // Multiply first so 57 / 200 displays 29% rather than rounding 28.499999… down.
            return { ratio: l.consumed / l.enabled, percent: Math.round(100 * l.consumed / l.enabled) };
        }
        const complete = (source) => source === undefined || source?.status === 'ok';
        const unavailable = (source) => !complete(source) && source?.status !== 'partial';
        // Preserve the older payload without source metadata when the collection is present.
        // An absent license array, even with a successful source flag, is not an empty inventory.
        function sourcesFor(p) {
            const sources = p.sources ?? {};
            if (Array.isArray(p.licenses))
                return sources;
            return { ...sources, licenses: { checked_at: sources.licenses?.checked_at, status: 'unavailable' } };
        }
        const licenseStates = new Map([
            ['Warning', ['Em aviso (expirando)', 'warn']], ['Suspended', ['Suspensa', 'danger']],
            ['LockedOut', ['Bloqueada', 'danger']], ['Deleted', ['Excluída', 'danger']],
        ]);
        const kind = (key) => key && Object.prototype.hasOwnProperty.call(KIND, key) ? KIND[key] : null;
        function licenseType(l) {
            if (l.unclassed ?? l.kind === 'review')
                return KIND.review;
            if (l.why === 'unread')
                return ['Tipo não lido', 'warn'];
            return l.kind === 'paid' ? null : kind(l.kind);
        }
        const licenseState = (l) => licenseStates.get(l.status ?? '') ?? (l.state === 'ended' ? ['Assinatura encerrada', 'danger'] : null);
        /** A distribution and a warning must agree. Don't infer a disabled policy from an incomplete collection. */
        function policyRemainder(c, source) {
            if (!complete(source) || !isCount(c.caTotal) || !isCount(c.caEnabled) || !isCount(c.caReportOnly))
                return null;
            if (c.caDisabled !== undefined && !isCount(c.caDisabled))
                return null;
            const rest = c.caTotal - c.caEnabled - c.caReportOnly - (c.caDisabled ?? 0);
            return rest >= 0 ? rest : null;
        }
        /** Each chart links only to rows the signed-in reader can open. */
        function overviewCharts(counts, licenses, sources, go, securityDefaults, remainder) {
            const empty = (text, view, label) => {
                const open = go(view);
                return h('div', { class: 'overview-empty' }, h('p', null, text), open ? h('button', { type: 'button', class: 'btn sm', onclick: open }, label, h('span', { class: 'focus-go', 'aria-hidden': 'true' })) : null);
            };
            const detail = (name, value, tone = '') => h('div', { class: 'overview-detail' }, h('dt', null, name), h('dd', { class: tone }, value));
            const users = count(counts.users);
            // Individual directory counts can succeed independently. A part larger than a known
            // population is inconsistent, so neither that part nor its complement can be drawn.
            const withinUsers = (value) => isCount(value) && (users === null || value <= users) ? value : null;
            const guests = withinUsers(counts.guests);
            const disabled = withinUsers(counts.disabled);
            const members = users !== null && guests !== null ? users - guests : null;
            const enabled = users !== null && disabled !== null ? users - disabled : null;
            const accounts = barList([
                ['Membros', members, go('identity', 'members')], ['Convidados', guests, go('identity', 'guests')],
                ['Contas habilitadas', enabled, go('identity', 'enabled'), 'ok'],
                ['Contas desabilitadas', disabled, go('identity', 'disabled'), 'muted'],
            ], users ?? 0, { every: true });
            const states = [
                ['Ativas', counts.caEnabled, go('ca', 'enabled'), 'ok'],
                ['Somente relatório', counts.caReportOnly, go('ca', 'report'), 'warn'],
            ];
            if (isCount(counts.caDisabled))
                states.push(['Desativadas', counts.caDisabled, go('ca', 'disabled'), 'muted']);
            if (remainder !== null && remainder > 0)
                states.push(['Outros estados', remainder, null, 'info']);
            const policies = remainder === null ? empty('A distribuição por estado está indisponível nesta consulta.', 'ca', 'Acesso Condicional')
                : !counts.caTotal ? empty('Nenhuma política foi retornada pelo Acesso Condicional.', 'ca', 'Acesso Condicional')
                    : donut(states, { centerLabel: t('políticas'), every: true });
            const policyChart = h('div', { class: 'overview-policy' }, policies, typeof securityDefaults === 'boolean' ? h('dl', null, detail('Padrões de segurança', securityDefaults ? 'Sim' : 'Não')) : null);
            const seats = licenses.filter(seatKind);
            const ranked = seats.filter(assigned).filter(l => l.consumed > 0).sort((a, b) => b.consumed - a.consumed).slice(0, 5);
            function licenseRow(l, tone) {
                const label = l.sku || l.part || '—';
                return [raw(label), l.consumed, l.part ? go('licensing', { key: 'part', value: l.part, label }) : null, tone];
            }
            const first = seats[0];
            const single = seats.length === 1 && complete(sources.licenses) && first && measured(first) ? first : null;
            let products, caption = 'Até cinco produtos por número de atribuições.';
            if (single) {
                // A ranking of one would always draw a full bar. Use the product's own capacity instead.
                caption = 'Atribuições em relação às licenças habilitadas.';
                const spare = single.enabled - single.consumed;
                const type = licenseType(single) ?? kind(single.kind);
                const near = single.enabled > 0 && single.consumed >= .95 * single.enabled;
                const usage = barList([licenseRow(single, spare < 0 ? 'danger' : near ? 'warn' : 'ok')], single.enabled, { every: true });
                if (spare < 0 && single.enabled > 0) {
                    usage.querySelector('.bv')?.append(h('small', null, raw(' · ' + fmtPct(100 * single.consumed / single.enabled))));
                }
                products = h('div', { class: 'overview-capacity' }, usage, h('dl', null, detail('Habilitadas', raw(num(single.enabled))), detail(spare < 0 ? 'Excedidas' : 'Disponíveis', raw(num(Math.abs(spare))), spare < 0 ? 'danger' : ''), type ? detail('Tipo', type[0]) : null));
            }
            else if (ranked.length) {
                const total = complete(sources.licenses) && seats.every(assigned)
                    ? seats.reduce((sum, l) => sum + l.consumed, 0) : 0;
                products = barList(ranked.map(l => licenseRow(l)), total);
            }
            else {
                products = empty(!complete(sources.licenses) || seats.some(l => !assigned(l))
                    ? 'As atribuições de licenças estão indisponíveis nesta consulta.' : licenses.some(l => !seatKind(l) && assigned(l) && l.consumed > 0)
                    ? 'Só há licenças atribuídas de produtos que não contam como lugares: gratuitos, da organização, a classificar ou ignorados.'
                    : 'Nenhuma atribuição de licença por usuário foi retornada.', 'licensing', 'Licenças');
            }
            return vizRow(vizCard('Contas no diretório', accounts, 'Por tipo e situação. Cada conta aparece nos dois recortes.'), vizCard('Estado das políticas', policyChart, 'Acesso Condicional por estado de aplicação.'), vizCard(single ? 'Licenças atribuídas' : 'Licenças mais atribuídas', products, caption));
        }
        function licenseGauge(p) {
            if (!Array.isArray(p.licenses) || !complete(p.sources?.licenses))
                return null;
            const products = p.licenses.filter(seatKind);
            if (!products.every(measured))
                return null;
            const used = products.reduce((sum, product) => sum + product.consumed, 0);
            const bought = products.reduce((sum, product) => sum + product.enabled, 0);
            const pc = pctOf(used, bought);
            return pc === null ? null : {
                pct: pc, pctText: fmtPct(pc), label: 'Licenças atribuídas',
                caption: t('{a} atribuídas de {b} habilitadas', { a: num(used), b: num(bought) }),
                tone: pc > 100 ? 'danger' : pc >= 95 ? 'warn' : 'info',
            };
        }
        function licenseTable(licenses, source) {
            return h('section', { class: 'panel' }, h('h3', null, 'Licenças'), DataTable({
                rows: licenses, name: 'licencas-visao-geral', sheet: 'Produtos do tenant', compact: true,
                emptyText: complete(source) ? 'Nenhum produto foi retornado.' : 'Indisponível.',
                columns: [
                    { key: 'sku', label: 'Produto', wrap: true, render: l => {
                            const type = licenseType(l), state = licenseState(l);
                            return h('div', null, product(l.sku, l.part), type ? badge(...type) : null, state ? badge(...state) : null);
                        } },
                    { key: 'kind', label: 'Tipo', exportOnly: true, export: l => (licenseType(l) ?? kind(l.kind || 'paid'))?.[0] ?? l.kind ?? null },
                    { key: 'status', label: 'Status', exportOnly: true, export: l => licenseState(l)?.[0] ?? (l.status === 'Enabled' ? 'Ativa' : null) },
                    { key: 'part', label: 'SKU', exportOnly: true },
                    { key: 'consumed', label: 'Atribuídas', render: l => num(count(l.consumed)), export: l => count(l.consumed) },
                    { key: 'enabled', label: 'Habilitadas', render: l => num(count(l.enabled)), export: l => count(l.enabled) },
                    { key: 'occupancy', label: 'Atribuição (%)', render: l => {
                            const share = occupancy(l);
                            return share === null ? '—' : meter(share.percent, share.ratio > 1 ? 'danger' : share.ratio >= .95 ? 'warn' : 'ok');
                        }, sortValue: l => occupancy(l)?.ratio ?? null, export: l => occupancy(l)?.percent ?? null },
                ],
            }));
        }
        function findings(p, licenses, go, hours, unprotected, knownPolicies) {
            const o = p.org ?? {}, c = p.counts ?? {};
            const notes = [];
            function note(tone, text, label, open) {
                notes.push({ tone, text, act: open && label ? [label, open] : null });
            }
            const paid = licenses.filter(seatKind).filter(measured);
            if (o.adSync) {
                if (hours === null)
                    note('warn', t('Sincronização com o AD habilitada, mas sem data da última sincronização.'), 'Saúde dos serviços', go('health'));
                else if (hours >= 24)
                    note('danger', t('Última sincronização do AD (Entra Connect / Cloud Sync) há {n} horas — verifique o servidor de sincronização.', { n: num(hours) }), 'Saúde dos serviços', go('health'));
                else if (hours >= 3)
                    note('warn', t('Última sincronização do AD registrada há {n} horas. Confira o horário esperado no seu ambiente.', { n: num(hours) }), 'Saúde dos serviços', go('health'));
            }
            const over = paid.filter((l) => l.consumed > l.enabled);
            const full = paid.filter((l) => l.enabled > 0 && l.consumed <= l.enabled && l.consumed / l.enabled >= 0.95);
            // A product whose type was not read may be a trial: it is not called a paid license.
            const idle = paid.filter((l) => (l.kind || 'paid') === 'paid' && l.why !== 'unread' && l.enabled > 0 && l.consumed === 0);
            const credentials = p.portalApp;
            if (credentials) {
                const { secrets, certificates, federated, addresses, publicClient } = credentials;
                const unexpected = [
                    isCount(secrets) && secrets > 0 ? t('segredos: {n}', { n: num(secrets) }) : '',
                    isCount(certificates) && certificates > 0 ? t('certificados: {n}', { n: num(certificates) }) : '',
                    isCount(federated) && federated > 0 ? t('credenciais federadas: {n}', { n: num(federated) }) : '',
                    addresses?.length ? t('endereços de retorno: {s}', { s: list(addresses, 3, String) }) : '',
                    publicClient === true ? t('entrada sem navegador ativada') : '',
                ].filter(Boolean);
                if (unexpected.length) {
                    const tenantId = App.me?.tenant?.id;
                    const connect = host.J365Landing?.openConnect;
                    const update = connect && tenantId && App.me?.user?.can?.updateTenantApp
                        ? () => connect({ tenantId, update: true }) : null;
                    note('danger', t('O aplicativo do portal neste tenant tem itens que o portal não criou ({s}). Com eles, outra pessoa pode pedir acesso em nome do aplicativo. A atualização do aplicativo remove esses itens.', { s: unexpected.join('; ') }), update ? 'Atualizar o aplicativo' : 'Apps e consentimentos', update ?? go('appsec'));
                }
            }
            if (over.length)
                note('danger', t('Revise os produtos com mais atribuições que licenças habilitadas ({n}).', { n: over.length }), 'Excedidas', go('licensing', 'over'));
            if (full.length)
                note('warn', t('Revise os produtos com pelo menos 95% das licenças atribuídas ({n}).', { n: full.length }), 'Quase esgotadas (≥ 95%)', go('licensing', 'near'));
            if (idle.length)
                note('warn', t('{n} licença(s) paga(s) sem nenhum usuário atribuído.', { n: idle.length }), 'Sem atribuição', go('licensing', 'unused'));
            // Some of them count as seats and some do not (Sku_Catalog::describe): the licensing report says which.
            const unclassified = licenses.filter((l) => l.unclassed ?? l.kind === 'review').length;
            if (unclassified)
                note('info', t('{n} produto(s) "A classificar". Veja no relatório de licenças como cada um entra nos totais.', { n: num(unclassified) }), 'A classificar', go('licensing', 'review'));
            const renewals = p.renewals || [];
            const first = renewals[0];
            if (first)
                note('warn', t('{n} assinatura(s) ou avaliação(ões) chegam ao fim do período nos próximos 30 dias. A primeira é {s}, em {d} dia(s).', { n: num(renewals.length), s: first.name, d: num(first.days) }), 'A vencer', go('licensing', 'within30'));
            if (unprotected) {
                const off = p.securityDefaults === false ? ' ' + t('Os padrões de segurança também estão desativados.') : ' ' + t('Confira os padrões de segurança e a estratégia de MFA do tenant.');
                note('danger', (c.caTotal === 0 ? t('O tenant não tem políticas de Acesso Condicional.')
                    : t('Nenhuma política de Acesso Condicional está em vigor: {n} só registram o que fariam, sem exigir MFA nem bloquear acessos.', { n: num(c.caReportOnly) })) + off, c.caTotal === 0 ? 'Autenticação' : 'Acesso Condicional', go(c.caTotal === 0 ? 'authpolicies' : 'ca'));
            }
            else if (knownPolicies && isCount(c.caReportOnly) && c.caReportOnly > 0)
                note('info', t('{n} política(s) em modo somente relatório. Revise os resultados da simulação antes de decidir pela ativação.', { n: c.caReportOnly }), 'Acesso Condicional', go('ca', 'report'));
            if (!notes.length)
                note('info', t('As contagens disponíveis não acionaram os critérios de atenção desta visão.'));
            notes.sort((a, b) => SEVERITY[a.tone] - SEVERITY[b.tone]);
            return notes;
        }
        function highlightsPanel(notes) {
            const highlights = insightList(notes, 'Pontos de atenção');
            const severity = { danger: 'Crítico', warn: 'Atenção', info: 'Informativo' };
            highlights.querySelectorAll('.dot').forEach((marker, i) => {
                const item = notes[i];
                if (!item)
                    return;
                marker.removeAttribute('aria-hidden');
                marker.setAttribute('role', 'img');
                marker.setAttribute('aria-label', t(severity[item.tone]));
            });
            return highlights;
        }
        /** Each card uses only the data already returned in the overview. */
        function securityFocus(available, locked, caEnabled, unprotected, hrs) {
            const focusNumber = {
                posture: isCount(caEnabled) ? [num(caEnabled), 'política(s) de Acesso Condicional em vigor', unprotected ? 'danger' : ''] : null,
                health: hrs === null ? null : [hrs < 1 ? '<1' : num(hrs), 'hora(s) desde a última sincronização do AD', hrs >= 24 ? 'danger' : hrs >= 3 ? 'warn' : ''],
            };
            const cards = [
                ['posture', 'target', 'Ataque e defesa', 'Caminhos de ataque abertos, controles reprovados e o que corrigir primeiro.'],
                ['defender', 'siren', 'Incidentes e alertas', 'Incidentes do Defender XDR em aberto, alertas por técnica e simulações de phishing.'],
                ['health', 'heart', 'Saúde dos serviços', 'Serviços degradados, certificados que vencem, sincronização e compartilhamento.'],
            ];
            const focus = cards.filter(([view]) => available.includes(view));
            if (!focus.length)
                return null;
            return h('section', { class: 'panel focus' }, h('h3', null, 'Segurança em foco'), h('div', { class: 'focus-grid' }, ...focus.map(([view, ic, title, text]) => {
                const marker = focusNumber[view];
                return h('button', { class: 'focus-card', type: 'button', onclick: () => App.go(view) }, h('span', { class: 'focus-ic' }, icon(ic)), h('span', { class: 'focus-txt' }, h('strong', null, title), h('span', null, text), marker ? h('span', { class: ('focus-n ' + marker[2]).trim() }, h('b', null, raw(marker[0])), ' ', h('span', null, marker[1])) : null, locked.includes(view) ? h('small', null, icon('lock2'), h('span', null, 'Requer novas permissões')) : null), h('span', { class: 'focus-go', 'aria-hidden': 'true' }));
            })));
        }
        function addShortcuts(box, available, locked, notes, highlights) {
            const entries = [
                ['aigov', 'shield', 'Segurança de IA'], ['copilot', 'chart', 'Uso do Copilot'], ['changes', 'list', 'Alterações no Entra'],
            ];
            const intelligence = entries.filter(([view]) => available.includes(view));
            const critical = notes.filter(n => n.tone === 'danger').length;
            const heading = highlights.querySelector('h3');
            if (!critical && !intelligence.length)
                return;
            const shortcuts = h('div', { class: 'overview-shortcuts' });
            if (critical && heading) {
                heading.tabIndex = -1;
                shortcuts.append(h('button', { class: 'overview-jump', type: 'button', onclick: () => {
                        heading.focus({ preventScroll: true });
                        highlights.scrollIntoView({ block: 'start' });
                    } }, h('b', null, raw(num(critical))), critical === 1 ? 'Crítico' : 'Críticos', h('span', null, 'Pontos de atenção')));
            }
            if (intelligence.length)
                shortcuts.append(h('nav', { class: 'overview-intelligence', 'aria-label': t('Segurança e IA') }, ...intelligence.map(([view, ic, label]) => h('button', { type: 'button', onclick: () => App.go(view) }, icon(ic), h('span', null, label), locked.includes(view) ? h('small', null, icon('lock2'), 'Requer novas permissões') : null, h('span', { class: 'focus-go', 'aria-hidden': 'true' })))));
            box.append(shortcuts);
        }
        function sourcePanel(sources) {
            const names = [
                ['organization', 'Organização'], ['directory', 'Diretório Microsoft Entra'], ['ca', 'Acesso Condicional'],
                ['intune', 'Intune'], ['licenses', 'Licenças'],
            ];
            const statuses = { ok: 'Consultado', partial: 'Parcial', unavailable: 'Indisponível' };
            const rows = [];
            for (const [id, label] of names) {
                const info = sources[id];
                if (info === undefined)
                    continue;
                const state = info?.status === 'ok' || info?.status === 'partial' ? info.status : 'unavailable';
                rows.push({ source: t(label), state, status: t(statuses[state]), checked: info?.checked_at });
            }
            if (!rows.length)
                return null;
            const panel = h('section', { class: 'panel overview-sources' }, h('h3', null, 'Fontes e horários de consulta'), h('ul', null, ...rows.map(row => h('li', null, h('strong', null, raw(row.source)), h('span', { class: 'source-' + row.state }, raw(row.status)), h('time', { datetime: row.checked }, raw(fmtDate(row.checked)))))));
            TABLE_DATA.set(panel, { sheet: t('Fontes da visão geral'), title: t('Fontes e horários de consulta'), name: 'fontes', rows,
                columns: [{ key: 'source', label: 'Fonte' }, { key: 'status', label: 'Estado' }, { key: 'checked', label: 'Consultado em' }],
            });
            return panel;
        }
        function factsPanel(o, domains, sources) {
            const sync = o.adSync == null ? '—' : o.adSync
                ? t('Sim — último sync {s}', { s: fmtDate(o.adLastSync) }) : t('Não (cloud-only)');
            const organization = h('section', { class: 'panel' }, h('h3', null, 'Organização'), kv([
                ['Nome', own(o.name)], ['Tenant ID', h('span', { class: 'mono-val' }, own(o.id))],
                ['País', own(o.country)], ['Criado em', fmtDay(o.created)], ['Tipo', own(o.tenantType)], ['Sincronização AD', sync],
            ]));
            const verified = h('section', { class: 'panel' }, h('h3', null, 'Domínios verificados'), domains?.length ? h('ul', { class: 'list' }, ...domains.map(d => h('li', null, raw(d.name), d.default ? ' ' : '', d.default ? badge('padrão', 'info') : null, d.type === 'Federated' ? ' ' : '', d.type === 'Federated' ? badge('Federado', 'info') : null)))
                : h('p', { class: 'muted' }, sources.organization?.status === 'ok' && domains ? 'Nenhum domínio foi retornado.' : 'Indisponível.'));
            return h('div', { class: 'overview-facts' }, organization, verified, sourcePanel(sources));
        }
        function render(p, offscreen) {
            const sources = sourcesFor(p);
            const c = { ...p.counts };
            if (unavailable(sources.directory)) {
                c.users = c.guests = c.disabled = c.groups = c.devices = c.apps = c.sps = null;
            }
            if (unavailable(sources.intune))
                c.intuneDevices = null;
            const o = p.org ?? {};
            const box = h('div', { class: 'overview-report' });
            const available = App.me?.reports ?? [];
            const locked = App.me?.permissions?.blocked ?? [];
            const licenses = unavailable(sources.licenses) ? [] : p.licenses ?? [];
            const go = (view, filter) => available.includes(view) ? () => App.open(view, filter) : null;
            const rest = policyRemainder(c, sources.ca);
            // A future state can be shown in the distribution without assuming how it enforces access.
            const unprotected = rest === 0 && c.caEnabled === 0 && p.securityDefaults !== true;
            const syncTime = o.adSync && o.adLastSync ? Date.parse(o.adLastSync) : NaN;
            const hours = Number.isFinite(syncTime) ? Math.max(0, Math.floor((Date.now() - syncTime) / 3600000)) : null;
            const numbers = kpis([
                { label: 'Usuários', value: count(c.users), onclick: go('identity') },
                { label: 'Grupos', value: count(c.groups), onclick: go('groups') },
                { label: 'Dispositivos (Entra)', value: count(c.devices), onclick: go('devices') },
                { label: 'Dispositivos (Intune)', value: count(c.intuneDevices), onclick: go('devices', 'intune') },
                { label: 'Políticas CA', value: complete(sources.ca) ? count(c.caTotal) : null, onclick: go('ca') },
                { label: 'App registrations', value: count(c.apps), onclick: go('appsec') },
                { label: 'Service principals', value: count(c.sps), onclick: go('appsec') },
            ]);
            const notes = findings(p, licenses, go, hours, unprotected, rest !== null);
            const highlights = highlightsPanel(notes);
            const security = securityFocus(available, locked, rest === null ? null : c.caEnabled, unprotected, hours);
            box.append(numbers);
            if (!offscreen)
                addShortcuts(box, available, locked, notes, highlights);
            box.append(overviewCharts(c, licenses, sources, go, p.securityDefaults, rest), h('div', { class: 'overview-lead' }, highlights, security), factsPanel(o, p.domains, sources), licenseTable(licenses, sources.licenses));
            return box;
        }
        views.overview = () => {
            const offscreen = Array.isArray(App.harvesting);
            return reportPanel('overview', {}, 'Visão geral do tenant', p => render(p, offscreen), {
                subtitle: 'Identidades, licenças e dispositivos da sua organização.', icon: 'home',
                tools: offscreen ? null : h('button', { class: 'btn sm primary', type: 'button', onclick: executiveDialog, title: t('Excel pronto para a diretoria: indicadores, gráficos, destaques e planilhas com filtros de cada área — montado no seu navegador.') }, icon('sheet'), 'Gerar Excel executivo'),
                ring: licenseGauge,
            });
        };
    });
})();
