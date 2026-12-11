import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { DocumentDetail, Fact } from './types';
import { graphicColors } from './document-graphics';

const labels: Record<Fact['kind'], string> = {
  metric: 'Metrics', task: 'Actions', milestone: 'Milestones', risk: 'Risks',
  opportunity: 'Opportunities', decision: 'Decisions', highlight: 'Highlights',
};

export function FindingsExplorer({ doc, shared }: { doc: DocumentDetail; shared: boolean }) {
  const [selected, select] = useState<Fact['kind']>();
  const [limit, setLimit] = useState(4);
  const facts = doc.extraction?.facts || [];
  const groups = (Object.keys(labels) as Fact['kind'][]).map(kind => ({
    kind, items: facts.filter(fact => fact.kind === kind),
  })).filter(group => group.items.length).sort((a, b) => b.items.length - a.items.length);
  if (!groups.length) return null;
  const active = groups.find(group => group.kind === selected) || groups[0];
  let cumulative = 0;
  const color = (kind: Fact['kind']) => graphicColors[Object.keys(labels).indexOf(kind)];
  const segments = groups.map(group => {
    const start = cumulative;
    cumulative += group.items.length / facts.length * 100;
    return color(group.kind) + ' ' + start + '% ' + cumulative + '%';
  });
  return <section className="finding-explorer" aria-label="Findings explorer">
    <div className="finding-index"><header><h3>Findings explorer</h3><span>{facts.length} findings</span></header>
      <div className="findings-ring" role="img" aria-label={groups.map(g => labels[g.kind] + ': ' + g.items.length).join(', ')}
        style={{ background: 'conic-gradient(' + segments.join(',') + ')' }}>
        <div><strong>{active.items.length}</strong><small>{labels[active.kind]}</small></div>
      </div>
      {groups.map(group => <button type="button" key={group.kind} aria-pressed={group.kind === active.kind}
        onClick={() => { select(group.kind); setLimit(4); }}>
        <span className="finding-kind"><em className="finding-dot" aria-hidden style={{ background: color(group.kind) }} />{labels[group.kind]}</span>
        <i aria-hidden><b style={{ background: color(group.kind), width: (100 * group.items.length / groups[0].items.length) + '%' }} /></i>
        <strong>{group.items.length}</strong>
      </button>)}
    </div>
    <div className="finding-detail"><header><h3>{labels[active.kind]}</h3><span>{active.items.length} {active.items.length === 1 ? 'item' : 'items'} · Source evidence</span></header>
      <ul>{active.items.slice(0, limit).map((item, index) => {
        const source = doc.sources?.find(entry => entry.id === item.source)?.label || item.source;
        return <li key={index}><div><strong>{item.label}</strong>{item.value && <b>{item.value}</b>}</div>
          {item.quote !== item.label && <p>{item.quote}</p>}
          {shared ? <small className="analytics-source">{source}</small> : <Link className="analytics-source" to={'/document/' + doc.id + '/sources/' + item.source}>{source}</Link>}
        </li>;
      })}</ul>
      {limit < active.items.length && <button className="analytics-text-action" onClick={() => setLimit(limit + 8)}>Show more findings</button>}
    </div>
  </section>;
}
