import { Activity, ArrowUpRight, BarChart3, CalendarDays, CheckCircle2, FileText, ListChecks, ShieldAlert, Sparkles, Table2 } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDate, Skeleton, StatusBadge } from './ui';
import { AnalyticsPanel, AnalyticsTable } from './analytics-ui';
import { FindingsExplorer } from './findings-explorer';
import { DeadlineProfile, SourceProfile } from './document-graphics';
import { isTemporalSeries, matchesRange, parsePeriod, temporalColumn } from './analytics-data';
import type { DateRange } from './analytics-data';
import type { ChartWidget, DocumentDetail, Fact, Widget } from './types';

const Chart = lazy(() => import('./charts'));
const emptyRange: DateRange = { from: '', to: '' };

export function Citation({ doc, id, shared = false }: { doc: DocumentDetail; id: string; shared?: boolean }) {
  const label = doc.sources?.find(item => item.id === id)?.label || id;
  return shared ? <span className="analytics-source">{label}</span> :
    <Link className="analytics-source" to={'/document/' + doc.id + '/sources/' + id}>{label}<ArrowUpRight size={12} aria-hidden /></Link>;
}

function DateFilters({ range, update }: { range: DateRange; update: (range: DateRange) => void }) {
  const active = !!(range.from || range.to);
  return <div className="analytics-filterbar">
    <div className="analytics-filter-label"><CalendarDays size={17} aria-hidden /><div><strong>Date range</strong><small>Applies to dated series and records</small></div></div>
    <div className="analytics-date-fields">
      <label>From <input type="date" value={range.from} max={range.to || undefined}
        onChange={event => update({ from: event.target.value, to: range.to && event.target.value > range.to ? '' : range.to })} /></label>
      <label>To <input type="date" value={range.to} min={range.from || undefined}
        onChange={event => update({ to: event.target.value, from: range.from && event.target.value && event.target.value < range.from ? '' : range.from })} /></label>
      {active && <button type="button" onClick={() => update(emptyRange)}>Clear</button>}
    </div>
  </div>;
}

function Summary({ doc, shared }: { doc: DocumentDetail; shared: boolean }) {
  const data = doc.extraction!;
  const [expanded, setExpanded] = useState(false);
  const long = data.summary.length > 540;
  const visible = long && !expanded ? data.summary.slice(0, 540).replace(/\s+\S*$/, '') + '…' : data.summary;
  return <AnalyticsPanel title="Executive summary" icon={<FileText size={17} aria-hidden />} className="analytics-summary">
    <div className="analytics-text-body">
      <p>{visible || 'No executive summary was extracted.'}</p>
      {long && <button className="analytics-text-action" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Show less' : 'Read full summary'}
      </button>}
      {data.summary_sources.length > 0 && <div className="analytics-citations">
        {data.summary_sources.map(id => <Citation key={id} doc={doc} id={id} shared={shared} />)}
      </div>}
    </div>
  </AnalyticsPanel>;
}

function ReviewNotes({ doc, shared }: { doc: DocumentDetail; shared: boolean }) {
  const data = doc.extraction!;
  return <AnalyticsPanel title="Extraction notes" icon={<ShieldAlert size={17} aria-hidden />} className="analytics-review">
    <div className="analytics-text-body"><ul>{data.warnings.map((note, index) => <li key={index}>{note}</li>)}</ul>
      {!shared && doc.permission !== 'viewer' && <Link className="analytics-text-action" to={'/document/' + doc.id + '/edit'}>Review extracted data <ArrowUpRight size={14} /></Link>}
    </div>
  </AnalyticsPanel>;
}

function Recommendations({ doc }: { doc: DocumentDetail }) {
  return <AnalyticsPanel title="AI recommendations" subtitle="Suggestions generated from this document" icon={<Sparkles size={17} aria-hidden />}>
    <div className="analytics-text-body"><ul>{doc.extraction!.recommendations.map((note, index) => <li key={index}>{note}</li>)}</ul></div>
  </AnalyticsPanel>;
}

function ExtractedHighlights({ doc, shared, items }: { doc: DocumentDetail; shared: boolean; items: Fact[] }) {
  return <AnalyticsPanel title="Key observations" icon={<CheckCircle2 size={17} aria-hidden />}>
    <ul className="analytics-observations">{items.map((item, index) => <li key={index}>
      <div><strong>{item.label}</strong>{item.quote !== item.label && <p>{item.quote}</p>}</div>
      <Citation doc={doc} id={item.source} shared={shared} />
    </li>)}</ul>
  </AnalyticsPanel>;
}

interface Metric { label: string; value: string; detail: string; source?: string; period?: string }

function buildMetrics(facts: Fact[], charts: ChartWidget[], dated: Fact[], range: DateRange): Metric[] {
  const reported = facts.map(item => ({ label: item.label, value: item.value, detail: 'Extracted figure', source: item.source }));
  if (reported.length) return reported;
  const current: Metric[] = charts.filter(isTemporalSeries).flatMap(chart => {
    const matching = chart.points.filter(point => matchesRange(parsePeriod(point.label), range));
    const latest = matching.reduce<typeof matching[number] | undefined>((best, point) =>
      !best || parsePeriod(point.label)!.end > parsePeriod(best.label)!.end ? point : best, undefined);
    return latest ? [{ label: chart.title, value: latest.display, detail: chart.source, period: latest.label }] : [];
  });
  if (current.length) return current;
  const comparisons = charts.filter(chart => !isTemporalSeries(chart)).flatMap(chart => {
    const highest = chart.points.reduce<typeof chart.points[number] | undefined>((best, point) =>
      !best || point.value > best.value ? point : best, undefined);
    return highest ? [{ label: chart.title, value: highest.display, detail: chart.source + ' · Highest reported value', period: highest.label }] : [];
  });
  if (comparisons.length) return comparisons;
  const within = dated.filter(item => matchesRange(parsePeriod(item.due), range));
  if (!within.length) return [];
  const milestones = within.filter(item => item.kind === 'milestone').length;
  return [{ label: 'Dated items', value: String(within.length), detail: 'Count of timeline entries' },
    ...(milestones ? [{ label: 'Dated milestones', value: String(milestones), detail: 'Count of extracted milestones' }] : [])];
}

function Metrics({ items, doc, shared }: { items: Metric[]; doc: DocumentDetail; shared: boolean }) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  return <section className="analytics-metrics" aria-label="Key figures">
    <div className="analytics-section-head"><h2>Key figures</h2>
      {items.length > 4 && <button className="analytics-text-action" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Show fewer' : 'Show all ' + items.length}
      </button>}
    </div>
    <div className="analytics-metric-grid">{items.slice(0, expanded ? items.length : 4).map((item, index) =>
      <article className="analytics-metric" key={index}><div className="analytics-metric-top"><h3>{item.label}</h3><Activity size={16} aria-hidden /></div>
        <strong>{item.value}</strong>
        <div className="analytics-metric-foot">{item.source ? <Citation doc={doc} id={item.source} shared={shared} /> : <span>{item.detail}</span>}
          {item.period && <span className="analytics-period">{item.period}</span>}
        </div>
      </article>)}
    </div>
  </section>;
}

function MonthCalendar({ month, dates, highlight }: { month: string; dates: string[]; highlight: (day: string) => void }) {
  const [year, number] = month.split('-').map(Number);
  if (!year || number < 1 || number > 12) return null;
  const first = new Date(Date.UTC(year, number - 1, 1));
  const end = new Date(Date.UTC(year, number, 0));
  return <details className="month-calendar"><summary>Calendar view</summary><div className="calendar-grid">
    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => <strong key={day}>{day}</strong>)}
    {Array.from({ length: first.getUTCDay() }, (_, index) => <span key={'blank-' + index} />)}
    {Array.from({ length: end.getUTCDate() }, (_, index) => {
      const day = index + 1;
      const date = month + '-' + String(day).padStart(2, '0');
      return dates.includes(date) ? <button type="button" key={day} onClick={() => highlight(date)} aria-label={'Show items on ' + date}>{day}</button> :
        <span key={day}>{day}</span>;
    })}
  </div></details>;
}

function statusTone(text: string): 'success' | 'info' | 'warn' | 'danger' | '' {
  const value = text.trim().toLowerCase();
  if (!value) return '';
  if (/^(completed|complete|done|active|verified|achieved|passed|valid|approved)$/.test(value)) return 'success';
  if (/^(in progress|underway|ongoing|scheduled|professional|specialty|associate)$/.test(value)) return 'info';
  if (/^(pending|open|not started|planned|expiring soon|foundational|practitioner|review)$/.test(value)) return 'warn';
  if (/^(overdue|expired|failed|blocked|at risk|high|critical)$/.test(value)) return 'danger';
  return '';
}

function renderCellBadge(value: string, heading = '') {
  const tone = statusTone(value);
  if (tone && /^(status|state|level|tier|priority|stage|readiness)$/i.test(heading.trim())) {
    return <span className={'analytics-pill is-' + tone}>{value}</span>;
  }
  if (tone && /^(completed|in progress|pending|not started|active|verified|achieved|overdue|expired|expiring soon|at risk)$/i.test(value.trim())) {
    return <span className={'analytics-pill is-' + tone}>{value}</span>;
  }
  return value || '—';
}

function CertificationSummary({ widgets }: { widgets: Widget[] }) {
  const certTables = widgets.filter((w): w is Extract<Widget, { type: 'table' }> =>
    w.type === 'table' && w.columns.some(col => /\b(certification|credential|certificate)\b/i.test(col))
  );
  if (!certTables.length) return null;
  let active = 0;
  let inProgress = 0;
  let pending = 0;
  let attention = 0;
  let total = 0;
  for (const table of certTables) {
    const statusIdx = table.columns.findIndex(col => /\b(status|state|readiness)\b/i.test(col));
    if (statusIdx < 0) continue;
    for (const row of table.rows) {
      total += 1;
      const val = (row[statusIdx] || '').trim().toLowerCase();
      if (/^(completed|complete|done|active|verified|achieved|passed|valid)$/.test(val)) active += 1;
      else if (/^(in progress|underway|ongoing)$/.test(val)) inProgress += 1;
      else if (/^(expiring soon|expired|overdue|at risk|failed)$/.test(val)) attention += 1;
      else pending += 1;
    }
  }
  if (!total) return null;
  const pct = Math.round((active / total) * 100);
  return <AnalyticsPanel title="Certification status & progress" subtitle={`${total} extracted certification ${total === 1 ? 'record' : 'records'}`}
    icon={<CheckCircle2 size={17} aria-hidden />}>
    <div className="roadmap-summary">
      <div className="roadmap-summary-head">
        <span><strong>{pct}%</strong> active / completed ({active} of {total})</span>
        <div className="roadmap-summary-counts">
          {active > 0 && <span className="analytics-pill is-success">{active} Completed / Active</span>}
          {inProgress > 0 && <span className="analytics-pill is-info">{inProgress} In progress</span>}
          {pending > 0 && <span className="analytics-pill is-warn">{pending} Pending / Scheduled</span>}
          {attention > 0 && <span className="analytics-pill is-danger">{attention} Needs attention</span>}
        </div>
      </div>
      <div className="roadmap-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        {active > 0 && <span className="is-success" style={{ width: (active / total * 100) + '%' }} />}
        {inProgress > 0 && <span className="is-info" style={{ width: (inProgress / total * 100) + '%' }} />}
        {pending > 0 && <span className="is-warn" style={{ width: (pending / total * 100) + '%' }} />}
        {attention > 0 && <span className="is-danger" style={{ width: (attention / total * 100) + '%' }} />}
      </div>
    </div>
  </AnalyticsPanel>;
}

function RoadmapSummary({ items }: { items: Fact[] }) {
  if (!items.length) return null;
  const today = new Date().toLocaleDateString('sv-SE');
  let completed = 0;
  let inProgress = 0;
  let overdue = 0;
  let pending = 0;
  for (const item of items) {
    const tone = statusTone(item.status);
    const period = parsePeriod(item.due);
    const date = period?.start === period?.end ? period?.start || '' : '';
    if (tone === 'success') completed += 1;
    else if (date && date < today && /^(pending|open|not started|in progress)$/i.test(item.status)) overdue += 1;
    else if (tone === 'info') inProgress += 1;
    else pending += 1;
  }
  const total = items.length;
  const pct = Math.round((completed / total) * 100);
  return <div className="roadmap-summary" aria-label="Roadmap completion">
    <div className="roadmap-summary-head">
      <span><strong>{pct}%</strong> completed ({completed} of {total})</span>
      <div className="roadmap-summary-counts">
        {completed > 0 && <span className="analytics-pill is-success">{completed} Completed</span>}
        {inProgress > 0 && <span className="analytics-pill is-info">{inProgress} In progress</span>}
        {pending > 0 && <span className="analytics-pill is-warn">{pending} Pending</span>}
        {overdue > 0 && <span className="analytics-pill is-danger">{overdue} Overdue</span>}
      </div>
    </div>
    <div className="roadmap-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      {completed > 0 && <span className="is-success" style={{ width: (completed / total * 100) + '%' }} />}
      {inProgress > 0 && <span className="is-info" style={{ width: (inProgress / total * 100) + '%' }} />}
      {pending > 0 && <span className="is-warn" style={{ width: (pending / total * 100) + '%' }} />}
      {overdue > 0 && <span className="is-danger" style={{ width: (overdue / total * 100) + '%' }} />}
    </div>
  </div>;
}

function Timeline({ doc, shared, items }: { doc: DocumentDetail; shared: boolean; items: Fact[] }) {
  const [selected, setSelected] = useState('');
  const groups = new Map<string, { item: Fact; date: string }[]>();
  const today = new Date().toLocaleDateString('sv-SE');
  for (const item of items) {
    const period = parsePeriod(item.due);
    const date = period?.start === period?.end ? period?.start || '' : '';
    const month = date ? date.slice(0, 7) : 'Other dates';
    groups.set(month, [...(groups.get(month) || []), { item, date }]);
  }
  const months = [...groups].sort(([a], [b]) => a.localeCompare(b));
  return <AnalyticsPanel title="Timeline and deadlines" subtitle={items.length + (items.length === 1 ? ' dated entry' : ' dated entries')}
    icon={<CalendarDays size={17} aria-hidden />} className="analytics-timeline">
    {!items.length && <div className="analytics-table-empty">No timeline entries fall within this date range.</div>}
    <RoadmapSummary items={items} />
    {months.map(([month, entries]) => {
      const label = month === 'Other dates' ? month : new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(month + '-01T00:00:00Z'));
      const highlight = (date: string) => {
        setSelected(date);
        document.getElementById('deadline-' + doc.id + '-' + date)?.scrollIntoView({ block: 'nearest' });
      };
      return <section key={month}><div className="analytics-timeline-month"><h4>{label}</h4>
        <MonthCalendar month={month} dates={entries.map(entry => entry.date)} highlight={highlight} /></div>
        <ol>{[...entries].sort((a, b) => a.date.localeCompare(b.date)).map(({ item, date }, index, sorted) =>
          <li key={index} className={date && date === selected ? 'is-highlighted' : undefined}
            id={date && sorted.findIndex(entry => entry.date === date) === index ? 'deadline-' + doc.id + '-' + date : undefined}>
            <time dateTime={date || undefined}>{item.due}</time><div><strong>{item.label}</strong>
              {(item.owner || item.status) && <small>{[item.owner, item.status].filter(Boolean).join(' · ')}</small>}</div>
            {date && date < today && /^(pending|open|not started|in progress)$/i.test(item.status) && <span className="status failed"><i />Overdue</span>}
            <Citation doc={doc} id={item.source} shared={shared} />
          </li>)}</ol>
      </section>;
    })}
  </AnalyticsPanel>;
}

function ChartPanel({ chart, range }: { chart: ChartWidget; range: DateRange }) {
  const points = isTemporalSeries(chart) ? chart.points.filter(point => matchesRange(parsePeriod(point.label), range)) : chart.points;
  return <Suspense fallback={<div className="analytics-panel"><Skeleton /></div>}>
    <Chart widget={{ ...chart, points }} />
  </Suspense>;
}

function RecordPanels({ widgets, doc, shared, range }: { widgets: Widget[]; doc: DocumentDetail; shared: boolean; range: DateRange }) {
  return <section className="analytics-records" aria-label="Extracted records">{widgets.map((widget, index) => {
    if (widget.type === 'table') {
      const column = temporalColumn(widget.columns, widget.rows);
      const rows = column < 0 ? widget.rows : widget.rows.filter(row => matchesRange(parsePeriod(row[column] || ''), range));
      return <AnalyticsPanel key={index} title={widget.title} subtitle="Source table" icon={<Table2 size={17} aria-hidden />}>
        <AnalyticsTable title={widget.title} columns={widget.columns} rows={rows.map(cells => ({
          cells,
          render: widget.columns.map((heading, colIndex) => renderCellBadge(cells[colIndex] || '', heading)),
        }))}
          emptyMessage="No rows fall within this date range." />
      </AnalyticsPanel>;
    }
    if (widget.type !== 'facts') return null;
    const dates = widget.items.some(item => !!parsePeriod(item.due));
    const facts = dates ? widget.items.filter(item => matchesRange(parsePeriod(item.due), range)) : widget.items;
    const fields = (['owner', 'due', 'priority', 'status', 'value'] as const).filter(field => widget.items.some(item => item[field]));
    const labels = { owner: 'Owner', due: 'Due date', priority: 'Priority', status: 'Status', value: 'Value' };
    const rows = facts.map(item => ({
      cells: [item.label + ' ' + item.quote, ...fields.map(field => item[field]), doc.sources?.find(source => source.id === item.source)?.label || item.source],
      render: [<><strong>{item.label}</strong>{item.quote !== item.label && <small className="analytics-fact-quote">{item.quote}</small>}</>,
        ...fields.map(field => renderCellBadge(item[field] || '', labels[field])), <Citation doc={doc} id={item.source} shared={shared} />],
    }));
    return <AnalyticsPanel key={index} title={widget.title} subtitle="Extracted findings" icon={<ListChecks size={17} aria-hidden />}>
      <AnalyticsTable title={widget.title} columns={['Item', ...fields.map(field => labels[field]), 'Source']}
        rows={rows} defaultFacet={fields.includes('status') ? fields.indexOf('status') + 1 : undefined}
        emptyMessage="No findings fall within this date range." />
    </AnalyticsPanel>;
  })}</section>;
}

export function Dashboard({ doc, shared = false }: { doc: DocumentDetail; shared?: boolean }) {
  const data = doc.extraction;
  const [range, updateRange] = useState<DateRange>(emptyRange);
  const widgets = doc.dashboard?.widgets || [];
  const charts = widgets.filter((widget): widget is ChartWidget => widget.type === 'chart')
    .sort((a, b) => Number(isTemporalSeries(b)) - Number(isTemporalSeries(a)));
  const records = widgets.filter(widget => widget.type === 'table' || (widget.type === 'facts' && widget.title !== 'Highlights'));
  const highlights = widgets.flatMap(widget => widget.type === 'facts' && widget.title === 'Highlights' ? widget.items : []);
  const facts = widgets.flatMap(widget => widget.type === 'metrics' ? widget.items : []);
  const dated = widgets.flatMap(widget => widget.type === 'timeline' ? widget.items : []);
  const filterable = charts.some(isTemporalSeries) || dated.some(item => !!parsePeriod(item.due)) ||
    records.some(widget => widget.type === 'table' ? temporalColumn(widget.columns, widget.rows) >= 0 :
      widget.type === 'facts' && widget.items.some(item => !!parsePeriod(item.due)));
  if (!data) return <div className="analytics-panel analytics-unavailable">
    <span className="analytics-panel-icon">{doc.status === 'Failed' ? <ShieldAlert size={20} /> : <Activity size={20} />}</span>
    <h2>{doc.status === 'Failed' ? 'Extraction failed' : 'Dashboard is being prepared'}</h2>
    <p>{doc.error || 'Metrics and insights will appear here once document processing finishes.'}</p>
    {!shared && <Link className="analytics-text-action" to={'/document/' + doc.id + '/processing'}>View processing details <ArrowUpRight size={14} /></Link>}
  </div>;

  const factsInRange = dated.some(item => !!parsePeriod(item.due)) ? dated.filter(item => matchesRange(parsePeriod(item.due), range)) : dated;
  const summary = <Summary doc={doc} shared={shared} />;
  const timeline = <Timeline doc={doc} shared={shared} items={factsInRange} />;
  const observations = highlights.length > 0 ? <ExtractedHighlights doc={doc} shared={shared} items={highlights} /> : null;
  const notes = data.warnings.length > 0 ? <ReviewNotes doc={doc} shared={shared} /> : null;
  const recommendations = data.recommendations.length > 0 ? <Recommendations doc={doc} /> : null;
  const layout = charts.length ? 'chart' : dated.length ? 'schedule' : 'narrative';
  const genericCategory = !data.category || /^(Structured data|Unclassified document)$/i.test(data.category);
  const heading = !genericCategory
    ? data.category + ' dashboard'
    : layout === 'schedule' ? 'Delivery overview' : layout === 'chart' ? 'Performance overview' : 'Document overview';

  return <div className="analytics-dashboard" data-layout={layout}>
    <div className="analytics-context">
      <div><span className="analytics-view-icon"><BarChart3 size={19} aria-hidden /></span><h2>{heading}</h2></div>
      <ul><li><StatusBadge status={doc.status} /></li><li>{data.mode}</li>
        <li>{doc.sources?.length || 0} sources</li>{doc.revision && <li>Revision {doc.revision}</li>}
        {shared && <li>Uploaded {formatDate(doc.created)}</li>}
      </ul>
    </div>
    {filterable && <DateFilters range={range} update={updateRange} />}
    <Metrics items={buildMetrics(facts, charts, dated, range)} doc={doc} shared={shared} />
    <CertificationSummary widgets={widgets} />
    {layout === 'chart' && <>
      <div className="analytics-split"><ChartPanel chart={charts[0]} range={range} /><div className="analytics-rail">{summary}{notes || (!data.facts?.length && observations)}</div></div>
      {charts.length > 1 && <section aria-label="Additional visualizations" className="analytics-chart-grid">
        {charts.slice(1).map((chart, index) => <ChartPanel key={index} chart={chart} range={range} />)}
      </section>}
      {dated.length > 0 && timeline}
    </>}
    {layout === 'schedule' && <><div className="analytics-split"><DeadlineProfile items={factsInRange} /><div className="analytics-rail">{summary}{notes}</div></div>{timeline}</>}
    {layout === 'narrative' && (data.facts?.length ? <FindingsExplorer doc={doc} shared={shared} /> : !shared && <SourceProfile doc={doc} />)}
    {layout === 'narrative' && <div className={notes || recommendations ? 'analytics-split' : 'analytics-rail'}>
      {summary}{(notes || recommendations) && <div className="analytics-rail">{notes}{recommendations}</div>}
    </div>}
    {layout !== 'narrative' && data.facts?.length ? <FindingsExplorer doc={doc} shared={shared} /> : !data.facts?.length && (layout !== 'chart' || notes) && observations}
    {layout === 'narrative' && !data.facts?.length && !shared && !!doc.sources?.length && <section className="source-directory">
      <h3>Document sections</h3><nav aria-label="Explore document sections">{doc.sources.map(source =>
        <Link key={source.id} to={'/document/' + doc.id + '/sources/' + source.id}>
          <FileText size={16} aria-hidden /><span>{source.label}</span><ArrowUpRight size={14} aria-hidden />
        </Link>)}</nav>
    </section>}
    {records.length > 0 && <RecordPanels doc={doc} shared={shared} widgets={records} range={range} />}
    {layout !== 'narrative' && recommendations}
  </div>;
}

export function DocumentOverview({ doc }: { doc: DocumentDetail }) {
  const data = doc.extraction;
  if (!data) return <div className="analytics-panel analytics-unavailable">
    <span className="analytics-panel-icon">{doc.status === 'Failed' ? <ShieldAlert size={20} /> : <Activity size={20} />}</span>
    <h2>{doc.status === 'Failed' ? 'Extraction failed' : 'Overview is being prepared'}</h2>
    <p>{doc.error || 'Document summary and insights will appear here once processing finishes.'}</p>
    <Link className="analytics-text-action" to={'/document/' + doc.id + '/processing'}>View processing details <ArrowUpRight size={14} /></Link>
  </div>;

  const widgets = doc.dashboard?.widgets || [];
  const highlights = widgets.flatMap(widget => widget.type === 'facts' && widget.title === 'Highlights' ? widget.items : []);
  const notes = data.warnings.length > 0 ? <ReviewNotes doc={doc} shared={false} /> : null;
  const recommendations = data.recommendations.length > 0 ? <Recommendations doc={doc} /> : null;
  const observations = highlights.length > 0 ? <ExtractedHighlights doc={doc} shared={false} items={highlights} /> : null;

  return <div className="analytics-dashboard">
    <div className="analytics-context">
      <div><span className="analytics-view-icon"><FileText size={19} aria-hidden /></span><h2>Document overview</h2></div>
      <ul><li><StatusBadge status={doc.status} /></li><li>{data.mode}</li>
        <li>{doc.sources?.length || 0} sources</li>{doc.revision && <li>Revision {doc.revision}</li>}
        <li><Link className="analytics-text-action" to={'/document/' + doc.id + '/dashboard'}>Open Dashboard <ArrowUpRight size={14} /></Link></li>
      </ul>
    </div>
    <div className={notes || recommendations || observations ? 'analytics-split' : 'analytics-rail'}>
      <Summary doc={doc} shared={false} />
      {(notes || recommendations || observations) && <div className="analytics-rail">{notes}{recommendations}{observations}</div>}
    </div>
    <SourceProfile doc={doc} />
    {!!doc.sources?.length && <section className="source-directory">
      <h3>Document sections</h3><nav aria-label="Explore document sections">{doc.sources.map(source =>
        <Link key={source.id} to={'/document/' + doc.id + '/sources/' + source.id}>
          <FileText size={16} aria-hidden /><span>{source.label}</span><ArrowUpRight size={14} aria-hidden />
        </Link>)}</nav>
    </section>}
  </div>;
}

