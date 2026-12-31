"use strict";
/* WordPress table engine. The signed-in portal passes the active instance.
 * Keep locale-specific text and row objects in JS. Rust receives only numbers,
 * canonical ISO fields or integer codes. All buffers belong to a single call. */
var TenantTables;
(function (TenantTables) {
    const maxRows = 500000, maxLabels = 8192, isoWidth = 36;
    const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
    const isoKey = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?)?$/;
    const isoStart = /^\d{4}-\d{2}-\d{2}(?:T|$)/;
    const blank = (value) => value == null || value === '' ||
        (typeof value === 'string' && /^0001-01-01(?:T|$)/.test(value));
    // A cached or blocked engine must never prevent the native table from working.
    function buffer(x, bytes, fn) {
        if (!littleEndian || !x.memory || !x.j365_alloc || !x.j365_free)
            return null;
        try {
            const at = x.j365_alloc(bytes);
            if (!Number.isInteger(at) || at <= 0)
                return null;
            try {
                return fn(at);
            }
            finally {
                x.j365_free(at, bytes);
            }
        }
        catch {
            return null;
        }
    }
    function permutation(x, at, entries) {
        const n = entries.length, positions = new Uint32Array(x.memory.buffer, at, n);
        const seen = new Uint8Array(n), output = new Array(n);
        for (let i = 0; i < n; i++) {
            const k = positions[i];
            if (k >= n || seen[k])
                return null;
            seen[k] = 1;
            output[i] = entries[k].row;
        }
        return output;
    }
    // Rank equal labels together, including ties such as "ação" / "Acao".
    // Only distinct strings need a locale comparison. Never rank mixed ISO/text.
    function ranked(x, entries, descending, compare) {
        if (!x.j365_order_ranks)
            return null;
        const n = entries.length, ranks = new Map();
        const limit = Math.min(maxLabels, Math.floor(n / 4));
        for (const { value } of entries) {
            if (blank(value))
                continue;
            if (typeof value !== 'string' || isoStart.test(value))
                return null;
            ranks.set(value, 0);
            if (ranks.size > limit)
                return null;
        }
        if (!ranks.size)
            return null;
        let last, rank = 0;
        for (const key of [...ranks.keys()].sort(compare)) {
            if (last === undefined || compare(last, key) !== 0)
                rank++;
            ranks.set(key, rank);
            last = key;
        }
        return buffer(x, n * 4, at => {
            const input = new Uint32Array(x.memory.buffer, at, n);
            for (let i = 0; i < n; i++)
                input[i] = ranks.get(entries[i].value) ?? 0;
            if (x.j365_order_ranks(at, n * 4, n, rank, descending) !== 1)
                return null;
            return permutation(x, at, entries);
        });
    }
    function order(x, entries, direction, compare) {
        const n = entries.length;
        if (!x || n < 5000 || n > maxRows)
            return null;
        let previous, missing = false, ordered = true;
        for (const { value } of entries) {
            if (blank(value)) {
                missing = true;
                continue;
            }
            if (typeof value === 'string') {
                if (previous === undefined && !isoStart.test(value))
                    return ranked(x, entries, direction < 0, compare);
                if (!x.j365_order_iso || value.length >= isoWidth || !isoKey.test(value))
                    return null;
            }
            else if (typeof value !== 'number' || !Number.isFinite(value) || !x.j365_order)
                return null;
            if (previous !== undefined && typeof value !== typeof previous)
                return null;
            if (missing || (previous !== undefined && (direction < 0 ? value > previous : value < previous)))
                ordered = false;
            previous = value;
        }
        if (ordered)
            return entries.map(e => e.row);
        const dates = typeof previous === 'string', bytes = (dates ? isoWidth : 8) * n;
        return buffer(x, bytes, at => {
            if (dates) {
                const keys = new Uint8Array(x.memory.buffer, at, bytes);
                for (let i = 0; i < n; i++) {
                    const value = entries[i].value;
                    if (typeof value !== 'string' || blank(value))
                        continue;
                    for (let j = 0; j < value.length; j++)
                        keys[i * isoWidth + j] = value.charCodeAt(j);
                }
                if (!x.j365_order_iso(at, bytes, direction < 0))
                    return null;
            }
            else {
                const keys = new DataView(x.memory.buffer, at, bytes);
                for (let i = 0; i < n; i++) {
                    const value = entries[i].value;
                    keys.setFloat64(i * 8, typeof value === 'number' ? value : NaN, true);
                }
                if (!x.j365_order(at, bytes, direction < 0))
                    return null;
            }
            return permutation(x, at, entries);
        });
    }
    TenantTables.order = order;
    function indexFacets(rows, keys) {
        const codes = new Uint16Array(rows.length * keys.length);
        const labels = [], dictionaries = [];
        for (const [col, key] of keys.entries()) {
            const dictionary = new Map();
            dictionaries.push(dictionary);
            for (let i = 0; i < rows.length; i++) {
                const value = String(rows[i][key] ?? '');
                let id = dictionary.get(value);
                if (!id) {
                    if (labels.length === maxLabels)
                        return false;
                    id = labels.push({ col, value });
                    dictionary.set(value, id);
                }
                codes[i * keys.length + col] = id;
            }
        }
        return { codes, labels, dictionaries };
    }
    // This cache lives only as long as one search/segment in one table.
    function facets(keys) {
        let index = null;
        return (x, rows, active) => {
            const n = rows.length, cols = keys.length;
            if (!x?.j365_facets || cols < 2 || cols > 8 || n < 5000 || n > maxRows || (!active.size && !index))
                return null;
            for (const key of active.keys())
                if (!keys.includes(key))
                    return null;
            index ?? (index = indexFacets(rows, keys));
            if (!index)
                return null;
            const { labels, dictionaries, codes } = index;
            const values = labels.length, words = cols + 2 * values + n;
            const bytes = words * 4 + codes.byteLength;
            return buffer(x, bytes, at => {
                const input = new Uint32Array(x.memory.buffer, at, cols);
                keys.forEach((key, i) => {
                    input[i] = active.has(key) ? dictionaries[i].get(active.get(key)) ?? 0xffffffff : 0;
                });
                new Uint16Array(x.memory.buffer, at + words * 4, codes.length).set(codes);
                const length = x.j365_facets(at, bytes, n, cols, values);
                if (!Number.isInteger(length) || length < 0 || length > n)
                    return null;
                const output = new Uint32Array(x.memory.buffer, at, words);
                const counts = keys.map(() => new Map());
                for (let i = 0; i < values; i++) {
                    const id = output[cols + values + i];
                    if (!id)
                        break;
                    const label = labels[id - 1], count = output[cols + id - 1];
                    if (!label || !count || count > n || counts[label.col].has(label.value))
                        return null;
                    counts[label.col].set(label.value, count);
                }
                const matched = new Array(length);
                let previous = -1;
                for (let i = 0; i < length; i++) {
                    const position = output[cols + 2 * values + i];
                    if (position >= n || position <= previous)
                        return null;
                    matched[i] = rows[position];
                    previous = position;
                }
                return { counts, matched };
            });
        };
    }
    TenantTables.facets = facets;
    function category(input) {
        if (typeof input === 'boolean' || (typeof input === 'number' && Number.isFinite(input)))
            return input;
        return typeof input === 'string' && input !== '' ? input : null;
    }
    TenantTables.category = category;
    // A blank field has its own count. A failed or incompatible engine never
    // turns missing data into an empty result. The same codes feed both paths.
    function distribution(x, rows, key) {
        const n = rows.length;
        if (!n)
            return [];
        if (n > maxRows)
            return null;
        const codes = new Uint32Array(n), map = new Map([[null, 0]]);
        const labels = [null];
        for (let i = 0; i < n; i++) {
            const raw = rows[i][key];
            if (raw != null && !['string', 'number', 'boolean'].includes(typeof raw))
                return null;
            const value = category(raw);
            let code = map.get(value);
            if (code === undefined) {
                if (labels.length > maxLabels)
                    return null;
                code = labels.push(value) - 1;
                map.set(value, code);
            }
            codes[i] = code;
        }
        const length = labels.length, bytes = 4 * (n + 2 * length);
        const native = x?.j365_distribution && length > 1 && n >= 5000 ? buffer(x, bytes, at => {
            new Uint32Array(x.memory.buffer, at, n).set(codes);
            if (x.j365_distribution(at, bytes, n, length - 1) !== 1)
                return null;
            const info = new Uint32Array(x.memory.buffer, at + 4 * n, 2 * length);
            const bins = [];
            let total = 0;
            for (let i = 0; i < length; i++) {
                const count = info[i], first = info[i + length];
                if (!count && !i && first === 0xffffffff)
                    continue;
                if (!count || codes[first] !== i)
                    return null;
                bins.push({ count, first, value: labels[i] });
                total += count;
            }
            return total === n ? bins : null;
        }) : null;
        const bins = native ?? (() => {
            const results = labels.map(value => ({ value, count: 0, first: -1 }));
            for (let i = 0; i < n; i++) {
                const bin = results[codes[i]];
                if (bin.count++ === 0)
                    bin.first = i;
            }
            return results.filter(item => item.count > 0);
        })();
        return bins.sort((a, b) => b.count - a.count || a.first - b.first);
    }
    TenantTables.distribution = distribution;
    // Only visible, scalar categories. Never offer IDs, e-mail addresses,
    // display names, free text, internal flags or export-only columns.
    const dimensions = [
        'department', 'osRelease', 'type', 'severity', 'category', 'publisher', 'membership',
        'source', 'userType', 'jobTitle', 'company', 'usageLocation', 'licensed', 'enabled',
        'mfaRegistered', 'mfaCapable', 'passwordless', 'phishingResistant', 'strength',
        'platform', 'support', 'osVersion', 'manufacturer', 'model', 'compliance', 'ownership',
        'encrypted', 'inIntune', 'trustType', 'joinType', 'managementAgent', 'syncedFromAd',
        'state', 'kind', 'service', 'status', 'outcome', 'country', 'usageStatus', 'template'
    ];
    function element(tag, cls, label) {
        const node = document.createElement(tag);
        node.className = cls;
        if (label !== undefined)
            node.textContent = label;
        return node;
    }
    function panel(options) {
        const { columns, rows, translate: t, locale } = options;
        if (rows.length < 2 || rows.length > maxRows)
            return null;
        const fields = new Map();
        for (const key of dimensions) {
            const col = columns.find(c => c.key === key && typeof c.label === 'string' && c.label);
            if (col && rows.slice(0, 32).some(row => Object.prototype.hasOwnProperty.call(row, key)))
                fields.set(key, col);
        }
        if (!fields.size)
            return null;
        const box = element('div', 'dt-analysis');
        const trigger = element('button', 'da-toggle', t('Analisar resultados'));
        trigger.type = 'button';
        trigger.setAttribute('aria-expanded', 'false');
        const body = element('div', 'da-body');
        body.hidden = true;
        const top = element('div', 'da-top');
        const label = element('label', 'da-field', t('Agrupar por'));
        const selector = element('select', 'j365-input');
        selector.setAttribute('aria-label', t('Agrupar por'));
        for (const [key, col] of fields) {
            const option = element('option', '', t(col.label));
            option.setAttribute('value', key);
            selector.append(option);
        }
        selector.value = fields.keys().next().value;
        label.append(selector);
        const note = element('span', 'da-total');
        note.setAttribute('role', 'status');
        top.append(label, note);
        const plot = element('div', 'da-plot');
        const foot = element('p', 'da-note');
        body.append(top, plot, foot);
        box.append(trigger, body);
        const number = new Intl.NumberFormat(locale);
        const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
        const small = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
        const share = (n, total) => n / total < .001 ? '<' + small.format(.001) : percent.format(n / total);
        let current = [];
        function text(col, row, value) {
            if (value == null)
                return t('Não informado');
            const display = col.export ? col.export(row) : col.value ? col.value(row) : value;
            if (typeof display === 'boolean')
                return t(display ? 'Sim' : 'Não');
            return options.format(col.key, category(display) ?? value);
        }
        function describe(group) {
            const col = fields.get(group.key);
            if (!col)
                return '';
            const row = rows.find(r => category(r[group.key]) === group.value);
            return row ? t(col.label) + ' · ' + text(col, row, group.value) : '';
        }
        function close() {
            trigger.setAttribute('aria-expanded', 'false');
            body.hidden = true;
            plot.replaceChildren();
        }
        function render() {
            if (body.hidden)
                return;
            const key = selector.value, col = fields.get(key);
            if (!col)
                return;
            plot.replaceChildren();
            const bins = distribution(options.engine(), current, key);
            note.textContent = t('{n} registros filtrados', { n: number.format(current.length) });
            if (!bins?.length) {
                foot.textContent = bins ? t('Nenhum resultado para os filtros atuais.') : t('Escolha uma coluna com menos categorias e valores simples.');
                return;
            }
            const limit = 6;
            const top = bins.slice(0, limit);
            if (bins.length > limit) {
                note.textContent = t('{a} de {b} categorias · {n} registros', {
                    a: String(limit), b: number.format(bins.length), n: number.format(current.length)
                });
            }
            foot.textContent = t('As porcentagens consideram todas as páginas. Selecione uma barra para filtrar.');
            for (const { value, count, first } of top) {
                const title = text(col, current[first], value), pct = share(count, current.length);
                const row = element('button', 'da-row');
                row.type = 'button';
                row.title = title;
                row.setAttribute('aria-label', t('Filtrar por {s}', { s: title }) + ' · ' + number.format(count) + ' · ' + pct);
                row.append(element('span', 'da-name', title));
                const track = element('span', 'da-track'), fill = element('span', 'da-fill');
                fill.style.width = (100 * count / current.length) + '%';
                track.setAttribute('aria-hidden', 'true');
                track.append(fill);
                row.append(track, element('strong', 'da-count', number.format(count)), element('span', 'da-share', pct));
                row.addEventListener('click', () => { close(); options.choose({ key, value }); });
                plot.append(row);
            }
        }
        trigger.addEventListener('click', () => {
            if (!body.hidden) {
                close();
                return;
            }
            options.prepare();
            trigger.setAttribute('aria-expanded', 'true');
            body.hidden = false;
            render();
        });
        selector.addEventListener('change', render);
        return {
            box, trigger, describe,
            update(data) { current = data; render(); },
            matches(row, group) { return fields.has(group.key) && category(row[group.key]) === group.value; },
        };
    }
    TenantTables.panel = panel;
})(TenantTables || (TenantTables = {}));
window.J365Tables = TenantTables;
