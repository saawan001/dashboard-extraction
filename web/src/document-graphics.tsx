import { Link } from 'react-router-dom';
import { parsePeriod } from './analytics-data';
import type { DocumentDetail, Fact } from './types';

export const graphicColors = ['#0d9488', '#0284c7', '#6366f1', '#d97706', '#e11d48', '#059669', '#7c3aed'];

export function DeadlineProfile({ items }: { items: Fact[] }) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const period = parsePeriod(item.due);
    if (period && period.start === period.end) {
      const month = period.start.slice(0, 7);
      counts.set(month, (counts.get(month) || 0) + 1);
    }
  }
  const months = [...counts].sort(([a], [b]) => a.localeCompare(b));
  if (!months.length) return null;
  const peak = Math.max(...counts.values());
  return <section className="report-graphic"><header><div><h3>Deadline distribution</h3><small>Dated entries by month</small></div><span className="report-graphic-badge">{items.length} total</span></header>
    <div className="deadline-bars">{months.map(([month, count]) => {
      const label = new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(month + '-01T00:00:00Z'));
      return <div key={month} title={`${label}: ${count} ${count === 1 ? 'entry' : 'entries'}`}>
        <div className="deadline-track"><div style={{ height: Math.max(16, count / peak * 100) + '%' }}><b>{count}</b></div></div>
        <span>{label}</span>
      </div>;
    })}</div>
  </section>;
}

export function SourceProfile({ doc }: { doc: DocumentDetail }) {
  const sections = (doc.sources || []).map(source => ({
    ...source, words: source.text?.trim().split(/\s+/).filter(Boolean).length || 0,
  })).filter(source => source.words).sort((a, b) => b.words - a.words).slice(0, 6);
  if (!sections.length) return null;
  const totalWords = sections.reduce((sum, item) => sum + item.words, 0);
  return <section className="report-graphic"><header><div><h3>Section coverage</h3><small>Largest extracted sections by word count</small></div><span className="report-graphic-badge">{totalWords.toLocaleString()} words</span></header>
    <div className="coverage-bars">{sections.map((source, index) => <Link to={'/document/' + doc.id + '/sources/' + source.id} key={source.id}>
      <span className="coverage-label">{source.label}</span><i><b style={{ width: (100 * source.words / sections[0].words) + '%', background: graphicColors[index % graphicColors.length] }} /></i>
      <strong>{source.words.toLocaleString()}</strong>
    </Link>)}</div></section>;
}
