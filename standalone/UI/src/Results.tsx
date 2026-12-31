import { useDeferredValue, useMemo, useState, type CSSProperties } from 'react';
import { createTableEngine } from './engine';
import { Icon } from './Icon';
import {
  distributions, downloadCsv, formatDate, formatNumber, formatValue, missing, percentage, servicePlans, sortable,
  type Bucket, type Chart, type Column, type Filter, type Metric, type Report, type Row
} from './model';

function MetricStrip({ items }: { items: Metric[] }) {
  if (!items.length) return null;
  return <dl className="metrics" aria-label="Indicadores">
    {items.map((metric, index) => {
      const absent = metric.value === null;
      const tone = absent ? 'missing' : metric.tone || 'info';
      return <div key={index} data-tone={tone}>
        <dt>
          {tone === 'danger' || tone === 'warn' ? <Icon name="warning" size={15} /> : null}
          {metric.label}
        </dt>
        <dd>{metric.value === null ? <span aria-label="Indisponível">—</span> :
          <>{formatNumber(metric.value)}{metric.unit && <small>{metric.unit}</small>}</>}</dd>
      </div>;
    })}
  </dl>;
}

function Dial({ chart, selected, unit }: { chart: Pick<Chart, 'total' | 'buckets'>; selected?: Bucket; unit?: string }) {
  let offset = 0;
  return <div className="dial" aria-hidden="true">
    <svg viewBox="0 0 128 128">
      {chart.buckets.map(bucket => {
        const arc = 100 * bucket.count / chart.total;
        const start = offset;
        offset += arc;
        return <circle key={bucket.key} cx="64" cy="64" r="54" pathLength="100" fill="none"
          strokeWidth="13" stroke={'var(--' + bucket.color + ')'} strokeDasharray={arc + ' ' + (100 - arc)}
          strokeDashoffset={-start} transform="rotate(-90 64 64)"
          opacity={selected && selected !== bucket ? 0.22 : 1} />;
      })}
    </svg>
    <div><b>{selected ? percentage(selected.count, chart.total) : formatNumber(chart.total)}</b>
      <span>{selected ? 'do total' : unit || (chart.total === 1 ? 'registro' : 'registros')}</span>
    </div>
  </div>;
}

function Overview({ data }: { data: Report }) {
  const plans = servicePlans(data.metrics);
  const org = data.rows[0];
  const details = [
    ['Domínio padrão', data.rows.find(r => r.default === true)?.domain],
    ['Domínio inicial', data.rows.find(r => r.initial === true)?.domain],
    ['País', org?.country],
    ['Criação', typeof org?.created === 'string' && org.created ? formatDate(org.created) : null]
  ];
  if (!plans && !org) return null;
  return <section className="summary" aria-label="Dados da organização">
    <div className="charts">
      {org && <section className="chart">
        <h3>Organização</h3>
        <dl className="facts">{details.map(([name, value]) => <div key={String(name)}>
          <dt>{name}</dt><dd>{value || '—'}</dd>
        </div>)}</dl>
      </section>}
      {plans && <section className="chart">
        <h3>Estado dos planos de serviço</h3>
        <div className="plot donut">
          <Dial chart={plans} unit={plans.total === 1 ? 'plano' : 'planos'} />
          <ul className="legend">{plans.buckets.map(b => <li key={b.key}>
            <div className="readout" style={{ '--series': 'var(--' + b.color + ')' } as CSSProperties}>
              <i aria-hidden="true" /><span>{b.label}</span>
              <span className="quantity"><b>{formatNumber(b.count)}</b> · {percentage(b.count, plans.total)}</span>
            </div>
          </li>)}</ul>
        </div>
      </section>}
    </div>
  </section>;
}

type ChartProps = { chart: Chart; ring: boolean; filter: Filter | null; onFilter: (next: Filter | null) => void };

function Distribution({ chart, ring, filter, onFilter }: ChartProps) {
  const selected = filter?.chart === chart ? filter.bucket : undefined;
  return <section className="chart">
    <h3>{chart.column.label}</h3>
    <div className={ring ? 'plot donut' : 'plot'}>
      {ring && <Dial chart={chart} selected={selected} />}
      <ul className={ring ? 'legend' : 'bars'}>
        {chart.buckets.map(bucket => {
          const active = selected === bucket;
          return <li key={bucket.key}>
            <button type="button" aria-pressed={active} aria-controls="details"
              onClick={() => onFilter(active ? null : { chart, bucket })}
              style={{ '--series': 'var(--' + bucket.color + ')' } as CSSProperties}>
              {ring && <i aria-hidden="true" />}
              <span className="category">{bucket.label}</span>
              <span className="quantity"><b>{formatNumber(bucket.count)}</b>{' · '}{percentage(bucket.count, chart.total)}</span>
              {!ring && <span aria-hidden="true" className="track"><i style={{ width: 100 * bucket.count / chart.total + '%' }} /></span>}
            </button>
          </li>;
        })}
      </ul>
    </div>
  </section>;
}

function Cell({ row, column }: { row: Row; column: Column }) {
  const value = row[column.key];
  if (missing(value)) return <span className="unknown"><span aria-hidden="true">—</span><span className="sr">Não informado</span></span>;
  const label = formatValue(value, column);
  if (column.type === 'boolean' && typeof value === 'boolean') {
    return <span className={'bool' + (value ? ' yes' : '')}>{label}</span>;
  }
  if (column.type === 'percent' && typeof value === 'number') {
    return <span className="ratio"><span className="track" aria-hidden="true"><i style={{ width: Math.min(100, Math.max(0, value)) + '%' }} /></span>{label}</span>;
  }
  if (column.type === 'date' && typeof value === 'string') return <time dateTime={value}>{label}</time>;
  return label;
}

type Sort = { column: Column; direction: 1 | -1 };

function ResultsTable({ id, columns, rows, filter, onClear }: {
  id: string; columns: Column[]; rows: Row[]; filter: Filter | null; onClear: () => void;
}) {
  const [term, setTerm] = useState('');
  const query = useDeferredValue(term);
  const [field, setField] = useState('');
  const [sort, setSort] = useState<Sort | null>(null);
  const [position, setPosition] = useState({ filter, page: 0 });
  const page = position.filter === filter ? position.page : 0;
  const setPage = (next: number) => setPosition({ filter, page: next });
  const [size, setSize] = useState(25);
  const engine = useMemo(() => {
    const pool = filter ? rows.filter(row => filter.chart.bucketOf(row) === filter.bucket.key) : rows;
    const fields = field ? columns.filter(c => c.key === field) : columns;
    return createTableEngine(pool, row => fields.flatMap(column => {
      const cell = row[column.key];
      if (cell == null) return [];
      return typeof cell === 'string' && column.type !== 'date' ? [cell] : [cell, formatValue(cell, column)];
    }), 'pt-BR');
  }, [rows, columns, filter, field]);
  const list = useMemo(() => engine.query(query, sort
    ? row => sortable(row[sort.column.key], sort.column) : undefined, sort?.direction), [engine, query, sort]);
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(pages - 1, page);
  const start = current * size;
  const clear = () => { setTerm(''); setField(''); setPage(0); onClear(); };
  const changeSort = (column: Column) => {
    setPage(0);
    setSort(prev => prev?.column !== column ? { column, direction: 1 } :
      prev.direction === 1 ? { column, direction: -1 } : null);
  };
  const total = formatNumber(rows.length);
  const count = formatNumber(list.length);
  const active = !!filter || !!term;
  return <section id="details" className="details" aria-labelledby="details-title" aria-busy={query !== term}>
    <div className="table-toolbar">
      <div className="table-title">
        <h2 id="details-title">Registros</h2>
        <span role="status">{active ? count + ' de ' + total : total}</span>
      </div>
      {columns.length > 0 && rows.length > 0 && <>
        <div className="table-search">
          <label className="search">
            <Icon name="search" size={16} /><span className="sr">Pesquisar registros</span>
            <input type="search" placeholder="Buscar nos registros" autoComplete="off" value={term}
              onChange={event => { setTerm(event.target.value); setPage(0); }} />
          </label>
          <select aria-label="Coluna da busca" value={field} onChange={event => { setField(event.target.value); setPage(0); }}>
            <option value="">Todas as colunas</option>
            {columns.map(column => <option key={column.key} value={column.key}>{column.label}</option>)}
          </select>
        </div>
        <button className="action" type="button" title="Baixar todos os registros da seleção em CSV"
          disabled={!list.length || query !== term} onClick={() => downloadCsv(id, columns, list)}>
          <Icon name="download" size={16} />Exportar CSV
        </button>
      </>}
    </div>
    {active && <div className="filters">
      {filter && <button type="button" className="chip" onClick={onClear} title="Remover filtro do gráfico">
        <Icon name="filter" size={15} />{filter.chart.column.label} · {filter.bucket.label}<Icon name="close" size={14} />
      </button>}
      <button type="button" className="text-button" onClick={clear}>Limpar filtros</button>
    </div>}
    {!list.length || !columns.length ? <div className="blank">
      <Icon name={active ? 'search' : 'table'} size={26} />
      <strong>{active ? 'Nenhum registro corresponde aos filtros' : 'Nenhum registro retornado'}</strong>
      {active && <p>Altere a busca ou remova um filtro para ver mais resultados.</p>}
    </div> : <>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Registros do relatório">
        <table>
          <thead><tr>{columns.map(column => {
            const selected = sort?.column === column;
            return <th key={column.key} data-type={column.type} scope="col"
              aria-sort={selected ? sort.direction === 1 ? 'ascending' : 'descending' : undefined}>
              <button type="button" onClick={() => changeSort(column)} title={selected && sort.direction === -1 ? 'Remover ordenação' : 'Ordenar por ' + column.label}>
                {column.label}<Icon name={selected ? sort.direction === 1 ? 'up' : 'down' : 'sort'} size={14} />
              </button>
            </th>;
          })}</tr></thead>
          <tbody>{list.slice(start, start + size).map((row, i) => <tr key={start + i}>
            {columns.map(column => <td key={column.key} data-type={column.type}><Cell column={column} row={row} /></td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="pager">
        <span aria-live="polite">{formatNumber(start + 1)}–{formatNumber(Math.min(start + size, list.length))} de {count}</span>
        <label>Por página
          <select value={size} onChange={event => { setSize(Number(event.target.value)); setPage(0); }}>
            {[10, 25, 50, 100].map(n => <option key={n}>{n}</option>)}
          </select>
        </label>
        <div>
          <button className="icon-button" aria-label="Página anterior" disabled={current === 0} onClick={() => setPage(current - 1)}><Icon name="prev" /></button>
          <span>{current + 1} / {pages}</span>
          <button className="icon-button" aria-label="Próxima página" disabled={current + 1 === pages} onClick={() => setPage(current + 1)}><Icon name="next" /></button>
        </div>
      </div>
    </>}
  </section>;
}

export function Results({ id, data }: { id: string; data: Report }) {
  const [filter, setFilter] = useState<Filter | null>(null);
  const charts = useMemo(() => id === 'overview' ? [] : distributions(data.columns, data.rows), [data, id]);
  const partial = data.notes?.some(note => note.startsWith('Leitura parcial'));
  return <>
    {!!data.notes?.length && <aside className={partial ? 'notice partial' : 'notice'} role="status">
      <Icon name={partial ? 'warning' : 'info'} size={19} />
      <div><strong>{partial ? 'Resultados parciais' : 'Notas da consulta'}</strong>{data.notes.map((note, i) => <p key={i}>{note}</p>)}</div>
    </aside>}
    <MetricStrip items={data.metrics} />
    {id === 'overview' && <Overview data={data} />}
    {charts.length > 0 && <section className="summary" aria-label="Distribuição dos registros">
      <div className="summary-title">
        <h2>Distribuição</h2>
        <p>Os gráficos incluem todos os registros. Selecione um item para filtrar a tabela.</p>
      </div>
      <div className="charts">
        {charts.map((chart, i) => <Distribution key={chart.column.key} chart={chart} ring={i === 1}
          filter={filter} onFilter={setFilter} />)}
      </div>
    </section>}
    <ResultsTable id={id} columns={data.columns} rows={data.rows} filter={filter} onClear={() => setFilter(null)} />
  </>;
}
