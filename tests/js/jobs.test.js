/** The job engine in the browser: delivery, waiting and remote actions on an unstable connection. */
'use strict';
const real = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms = 0, ...args) => real(fn, ms > 50 ? ms / 200 : ms, ...args); // 15 minutes become 4.5 seconds
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, text, answer } = require('./portal.js');
const samples = require('./samples.js');
const wait = (ms) => new Promise((resolve) => real(resolve, ms));
const until = async (check, what) => { for (let i = 0; i < 900; i++) { if (check()) return; await wait(10); } throw new Error('never happened: ' + what); };

/** A server with the rules of the PHP one. Each hook can replace an answer or throw, like a network that drops. */
function server({ steps = 2, start, run, result, payload = samples.domains } = {}) {
  const jobs = new Map(), calls = [];
  const fetch = async (url, init = {}) => {
    const route = String(url).split('/j365tp/v1/')[1], method = init.method || 'GET';
    calls.push(method + ' ' + route.replace(/job-\d+/, 'ID'));
    const aborted = new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
    aborted.catch(() => {});
    const id = route.match(/job-\d+/)?.[0], job = jobs.get(id);
    const reply = async () => {
      if (/^(reports|actions)\//.test(route)) {
        const special = start?.(calls);
        if (special) return special;
        const created = { job_id: 'job-' + (jobs.size + 1), type: route.startsWith('actions') ? 'act_sync' : route.slice(8), status: 'pending', progress: 0, total: steps, message: 'Lendo…' };
        jobs.set(created.job_id, created);
        return answer(200, { job: { ...created } });
      }
      if (route === 'jobs') return answer(200, { jobs: [...jobs.values()].map((j) => ({ ...j, updatedAt: samples.day(0) })) });
      if (!job) return answer(404, { code: 'j365_not_found', message: 'Relatório indisponível nesta sessão.' });
      if (route.endsWith('/run')) {
        const special = await run?.(job, calls);
        if (special) return special;
        if (job.status === 'pending' && ++job.progress >= steps) job.status = 'done';
        return answer(200, { ...job, advanced: true });
      }
      if (route.endsWith('/result')) return (await result?.(job, calls)) || answer(200, payload());
      if (route.endsWith('/discard')) { jobs.delete(id); return answer(200, { discarded: true }); }
      throw new Error('unexpected route: ' + route);
    };
    return Promise.race([reply(), aborted]);
  };
  return Object.assign(fetch, { calls, jobs, count: (part) => calls.filter((c) => c.includes(part)).length });
}
const open = (portal, view) => { const panel = portal.views[view](); portal.root.replaceChildren(panel); return panel; };
const drop = () => { throw new TypeError('Failed to fetch'); };

test('a delivery that fails is repeated, and the server deletes its copy only after the report arrived', async () => {
  let attempts = 0;
  const fetch = server({ result: () => (++attempts < 3 ? drop() : null) });
  const panel = open(boot({ fetch }), 'domains');
  await until(() => panel.querySelector('table'), 'the report on the screen');
  await wait(20);
  assert.equal(attempts, 3);
  assert.equal(fetch.count('POST reports/domains'), 1);
  assert.equal(fetch.count('/discard'), 1);
  assert.ok(fetch.calls.indexOf('POST jobs/ID/discard') > fetch.calls.lastIndexOf('GET jobs/ID/result'));
  assert.equal(fetch.jobs.size, 0);
});

test('a delivery that never arrives keeps the report available in Meus relatórios', async () => {
  const fetch = server({ result: drop });
  const panel = open(boot({ fetch }), 'domains');
  await until(() => !panel.querySelector('.rp-feedback').hidden, 'the failure on the screen');
  assert.equal(fetch.count('/discard'), 0);
  assert.equal(fetch.jobs.size, 1);
});

test('who comes back to a screen while it is read again waits for the new answer, and is not shown the one it replaces', async () => {
  let hold = null, release = null;
  const fetch = server({ run: async () => { if (hold) await hold; } });
  const portal = boot({ fetch });
  const first = open(portal, 'domains');
  await until(() => first.querySelector('table'), 'the report on the screen');
  hold = new Promise((done) => { release = done; });
  first.querySelectorAll('button').find((b) => text(b).startsWith('Gerar novamente')).click();
  await until(() => fetch.count('POST reports/domains') === 2, 'Microsoft being asked again');
  portal.root.replaceChildren(); // the reader goes to another screen…
  const again = open(portal, 'domains'); // …and comes back before the answer
  await wait(80);
  assert.ok(!again.querySelector('table'), 'the answer that is being replaced is not drawn as if it were the new one');
  release();
  await until(() => again.querySelector('table'), 'the new answer on the screen');
  assert.equal(fetch.count('POST reports/domains'), 2, 'the reading in progress was joined, not started a third time');
});

test('a long report is not cut while it makes progress', async () => {
  const fetch = server({ steps: 40, run: async () => { await wait(180); } }); // 40 steps of 36 s: 24 minutes
  const portal = boot({ fetch });
  const result = await portal.runReport('domains', {}, () => {}, new AbortController().signal);
  assert.equal(result.rows.length, 3);
});

test('a report that stopped is given up after 15 minutes without progress', async () => {
  const fetch = server({ run: (job) => answer(200, { ...job, status: 'running', retryAfter: 2 }) });
  await assert.rejects(boot({ fetch }).runReport('domains', {}, () => {}, new AbortController().signal), /excedeu o tempo de espera/);
});

test('the explanation written by the portal reaches the user', async () => {
  const memory = 'O servidor do portal ficou sem memória para este relatório. O administrador do site precisa aumentar o limite de memória do PHP (hoje: 256M).';
  let fetch = server({ run: (job) => answer(200, { ...job, status: 'error', message: memory, failure: { kind: 'explained' } }) });
  let panel = open(boot({ fetch }), 'domains');
  await until(() => !panel.querySelector('.rp-feedback').hidden, 'the memory failure');
  assert.match(text(panel.querySelector('.rp-feedback')), /ficou sem memória/);

  const busy = 'Há várias consultas em andamento. Aguarde a conclusão e tente novamente.';
  fetch = server({ start: () => answer(429, { code: 'j365_error', message: busy, data: { status: 429, failure: { kind: 'explained', status: 429, code: 'job_capacity' } } }) });
  panel = open(boot({ fetch }), 'domains');
  await until(() => !panel.querySelector('.rp-feedback').hidden, 'the capacity failure');
  assert.match(text(panel.querySelector('.rp-feedback')), /Há várias consultas em andamento/);
});

test('a report that just arrived leaves the list of pending queries at once', async () => {
  const fetch = server();
  const send = (url, init) => (String(url).endsWith('/discard') ? new Promise(() => {}) : fetch(url, init)); // the confirmation is still on its way
  const portal = boot({ fetch: send });
  await portal.runReport('domains', {}, () => {}, new AbortController().signal);
  const view = open(portal, 'activity');
  await until(() => fetch.count('GET jobs') && text(view.querySelectorAll('.activity-count')[1]) !== '—', 'the list');
  assert.equal(text(view.querySelectorAll('.activity-count')[1]), '0');
});

test('a remote action is sent once: a lost result is fetched again without repeating the command', async () => {
  let down = true, sent = 0;
  const rows = [{ id: 'i1', name: 'NB-1', os: 'Windows', status: 'ok', message: '' }];
  const fetch = server({
    steps: 1, run: (job) => { if (job.status === 'pending') sent++; }, result: () => (down ? drop() : null),
    payload: () => ({ rows, summary: { total: 1, ok: 1, failed: 0, skipped: 0, halted: '', byStatus: { ok: 1 } }, _meta: { ...samples.meta('act_sync'), action: 'restart' } }),
  });
  const portal = boot({ fetch });
  portal.App.me.actions = { intune: { enabled: true, allowed: true, roles: [], rbac: [], byRole: true, authorized: 3500 } };
  portal.Actions.init(portal.App.me);
  portal.App.cache['devices{"stale_days":90}'] = { rows: [samples.device(1)], summary: samples.deviceSummary(1), _meta: samples.meta('devices', { intune: true, stale_days: 90 }) };
  const panel = open(portal, 'devices');
  await until(() => panel.querySelector('tbody tr'), 'the devices');
  panel.querySelector('tbody tr').click();
  const last = () => portal.document.querySelectorAll('.dlg').at(-1);
  const press = (label) => last().querySelectorAll('button').filter((b) => text(b) === label).at(-1).click();
  press('Reiniciar');
  await wait(5);
  const confirm = last().querySelector('input');
  confirm.checked = true;
  confirm.dispatchEvent(new portal.Event('change', { bubbles: true }));
  // Whoever confirms with the keyboard is on the button, and the button leaves with the first stage.
  const button = (label) => last().querySelectorAll('button').filter((b) => text(b) === label).at(-1);
  button('Reiniciar').focus();
  press('Reiniciar');
  await until(() => /O resultado não chegou/.test(text(last())), 'the notice about the lost result');
  assert.match(text(last()), /Confira os dispositivos antes de repetir/);
  assert.equal(sent, 1);
  assert.equal(last().querySelectorAll('.alert').filter((a) => a.getAttribute('role') === 'alert').length, 1, 'the failure is announced');
  assert.equal(portal.document.activeElement, button('Buscar o resultado'), 'the focus is on what can be done next');
  down = false;
  press('Buscar o resultado');
  await until(() => last().querySelector('[role="status"]') || /NB-1/.test(text(last())), 'the progress');
  await until(() => /NB-1/.test(text(last())), 'the result');
  assert.equal(sent, 1);
  assert.equal(fetch.count('POST actions/intune'), 1);
  assert.equal(portal.document.activeElement, last().querySelector('.act-dlg'), 'the focus stays in the dialog, on the result');
});
