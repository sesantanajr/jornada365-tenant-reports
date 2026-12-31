import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvParts, distributions, formatValue, percentage, servicePlans, sortable } from '../src/model.ts';
import { createTableEngine } from '../src/engine.ts';

const column = (key, type = 'text') => ({ key, label: key, type });

test('CSV preserves Unicode, numbers and quoted data, neutralizing formula prefixes in headers and cells', () => {
  const fields = [{ key: 'text', label: '=header', type: 'text' }, column('amount', 'number')];
  for (const input of ['=cmd()', '  +12', '\r-123', '@foo', '\uFEFF=1', '\u0000+2', '＝1', '\tdata']) {
    const csv = csvParts(fields, [{ text: input, amount: -3.25 }]).join('');
    assert.ok(csv.startsWith('\uFEFF"\'=header";"amount"\r\n"\''));
    assert.ok(csv.endsWith(';"-3,25"\r\n'));
  }
  assert.equal(csvParts([column('text')], [{ text: 'Licença; "A"\nB' }]).join(''), '\uFEFF"text"\r\n"Licença; ""A""\nB"\r\n');
});

test('charts include records with missing data and omit identifying columns and high cardinality', () => {
  const rows = Array.from({ length: 9 }, (_, n) => ({
    Nome: 'Pessoa', Departamento: 'Setor ' + n, Tipo: n % 2 ? 'B' : 'A', Ativa: n ? n % 3 === 0 : null
  }));
  const charts = distributions([column('Nome'), column('Departamento'), column('Tipo'), column('Ativa','boolean')], rows);
  // The higher-cardinality field goes to the horizontal plot, the other to the dial.
  assert.deepEqual(charts.map(c => c.column.key), ['Ativa', 'Tipo']);
  for (const c of charts) {
    assert.equal(c.total, rows.length);
    assert.equal(c.buckets.reduce((sum, b) => sum + b.count, 0), rows.length);
    for (const b of c.buckets) assert.equal(rows.filter(r => c.bucketOf(r) === b.key).length, b.count);
  }
  assert.equal(charts[0].buckets.find(b => b.label === 'Não informado')?.count, 1);
});

test('empty results have no chart, zero and missing values stay distinct', () => {
  const fields = [column('taxa', 'percent')];
  assert.deepEqual(distributions(fields, []), []);
  assert.deepEqual(distributions(fields, [{taxa:null}]), []);
  assert.equal(formatValue(null, fields[0]), '—');
  assert.equal(formatValue(0, fields[0]), '0%');
  assert.equal(formatValue(false, column('estado', 'boolean')), 'Não');
  assert.equal(percentage(1, 5000), '<0,1%');
  assert.equal(percentage(4999, 5000), '>99,9%');
  assert.equal(formatValue('2026-01-02', column('data', 'date')), '02/01/2026');
});

test('plan totals must be complete and consistent before displaying other states', () => {
  const plans = (total, enabled, warning) => servicePlans([
    { label: 'Planos de serviço', value: total }, { label: 'Planos habilitados', value: enabled },
    { label: 'Em aviso', value: warning }
  ]);
  assert.equal(plans(33, null, 1), null);
  assert.equal(plans(33, 32, 4), null);
  assert.deepEqual(plans(33, 24, 3).buckets.map(b => b.count), [24, 3, 6]);
  assert.deepEqual(distributions([column('Aplicativo')], [{ Aplicativo: 'A' }, { Aplicativo: 'B' }]), []);
});

test('local search and sort use the same values returned by the API and preserve source order', () => {
  const rows = [{ nome:'São Paulo', n:4 }, { nome:'São João', n:13 }, { nome:'Recife', n:15 }];
  const engine = createTableEngine(rows, row => [row.nome, row.n]);
  assert.deepEqual(engine.query('SAO', r => r.n, -1).map(r => r.n), [13, 4]);
  assert.deepEqual(engine.query('São J').map(r => r.n), [13]);
  assert.deepEqual(engine.query(''), rows);
  assert.equal(sortable(false, column('flag', 'boolean')), 0);
  assert.equal(sortable('2026-01-01T00:00:00Z', column('date', 'date')), Date.UTC(2026, 0, 1));
});
