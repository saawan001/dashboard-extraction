import { ArrowDown, ArrowDownUp, ArrowUp, ChevronLeft, ChevronRight, Search, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { compareCell } from './analytics-data';

export function AnalyticsPanel({ title, subtitle, icon, actions, children, className = '' }: {
  title: string; subtitle?: string; icon?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={'analytics-panel ' + className} aria-label={title}>
    <div className="analytics-panel-head">
      <div className="analytics-panel-label">{icon && <span className="analytics-panel-icon">{icon}</span>}
        <div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>
      </div>
      {actions}
    </div>
    {children}
  </section>;
}

export interface AnalyticsRow { cells: string[]; render?: ReactNode[] }

interface TableProps {
  title: string;
  columns: string[];
  rows: AnalyticsRow[];
  defaultFacet?: number;
  emptyMessage?: string;
}

const PAGE_SIZE = 8;

export function AnalyticsTable({ title, columns, rows, defaultFacet, emptyMessage = 'This document contains no matching records.' }: TableProps) {
  const [query, setQuery] = useState('');
  const [facet, setFacet] = useState<number | undefined>(defaultFacet);
  const [value, setValue] = useState('');
  const [sort, setSort] = useState<{ index: number; direction: 1 | -1 }>();
  const [page, setPage] = useState(0);
  const facets = useMemo(() => columns.map((label, index) => {
    const distinct = new Set<string>();
    for (const row of rows) {
      const cell = row.cells[index]?.trim();
      if (cell) distinct.add(cell);
      if (distinct.size > 40) break;
    }
    return { label, index, values: [...distinct].sort(compareCell) };
  }).filter(item => item.label && item.values.length > 1 && item.values.length <= 40), [columns, rows]);
  const activeFacet = facets.find(item => item.index === facet);
  const activeValue = activeFacet?.values.includes(value) ? value : '';
  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    const matching = rows.filter(row => (!search || row.cells.some(cell => cell.toLocaleLowerCase().includes(search))) &&
      (!activeValue || row.cells[activeFacet!.index]?.trim() === activeValue));
    if (sort) matching.sort((a, b) => compareCell(a.cells[sort.index] || '', b.cells[sort.index] || '') * sort.direction);
    return matching;
  }, [rows, query, activeFacet, activeValue, sort]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount - 1);
  const start = activePage * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, visible.length);

  function sortBy(index: number) {
    setSort(previous => ({ index, direction: previous?.index === index && previous.direction === 1 ? -1 : 1 }));
    setPage(0);
  }

  return <div className="analytics-table" role="region" aria-label={title}>
    {rows.length > 0 && <div className="analytics-table-toolbar">
      <label className="analytics-search"><Search size={16} aria-hidden /><span className="sr-only">Search {title}</span>
        <input type="search" value={query} placeholder="Search records" onChange={event => { setQuery(event.target.value); setPage(0); }} />
      </label>
      {facets.length > 0 && <div className="analytics-table-facets">
        <label><span className="sr-only">Filter {title} by column</span>
          <select value={activeFacet?.index ?? ''} onChange={event => {
            setFacet(event.target.value === '' ? undefined : Number(event.target.value));
            setValue('');
            setPage(0);
          }}>
            <option value="">Filter by column</option>
            {facets.map(item => <option key={item.index} value={item.index}>{item.label}</option>)}
          </select>
        </label>
        {activeFacet && <label><span className="sr-only">Filter value for {activeFacet.label}</span>
          <select value={activeValue} onChange={event => { setValue(event.target.value); setPage(0); }}>
            <option value="">All values</option>{activeFacet.values.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>}
      </div>}
    </div>}
    {visible.length > 0 ? <div className="table-scroll" tabIndex={0} aria-label={title + ' table'}><table>
      <thead><tr>{columns.map((label, index) => {
        const active = sort?.index === index;
        const Icon = !active ? ArrowDownUp : sort.direction === 1 ? ArrowUp : ArrowDown;
        return <th scope="col" key={index} aria-sort={active ? (sort.direction === 1 ? 'ascending' : 'descending') : undefined}>
          <button type="button" onClick={() => sortBy(index)}>{label || 'Column ' + (index + 1)}<Icon size={13} aria-hidden /></button>
        </th>;
      })}</tr></thead>
      <tbody>{visible.slice(start, end).map((row, index) => <tr key={start + index}>
        {columns.map((_label, cell) => <td key={cell}>{row.render?.[cell] ?? (row.cells[cell] || '—')}</td>)}
      </tr>)}</tbody>
    </table></div> : <div className="analytics-table-empty"><Table2 size={18} aria-hidden />
      <p>{rows.length ? 'No records match your search and filters.' : emptyMessage}</p>
      {rows.length > 0 && <button type="button" onClick={() => { setQuery(''); setValue(''); setPage(0); }}>Clear table filters</button>}
    </div>}
    {rows.length > 0 && <div className="analytics-table-footer"><span aria-live="polite">
      {visible.length ? (start + 1) + '–' + end + ' of ' + visible.length : '0'} {visible.length === 1 ? 'record' : 'records'}
    </span>{pageCount > 1 && <div className="analytics-pagination">
      <button type="button" aria-label="Previous page" onClick={() => setPage(activePage - 1)} disabled={activePage === 0}><ChevronLeft size={16} /></button>
      <button type="button" aria-label="Next page" onClick={() => setPage(activePage + 1)} disabled={activePage + 1 >= pageCount}><ChevronRight size={16} /></button>
    </div>}</div>}
  </div>;
}
