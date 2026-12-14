import {
  Activity, BarChart3, Building2, CalendarDays, CheckCircle2, Circle, Clock3, FileText, ListChecks,
  MessageSquare, Pencil, Plus, RotateCcw, Save, Send, ShieldAlert, Sparkles, Table2, Trash2, X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { parsePeriod } from './analytics-data';
import { AnalyticsPanel, AnalyticsTable } from './analytics-ui';
import type { DocumentDetail, Fact, Widget } from './types';

function inferTableHeading(table: Extract<Widget, { type: 'table' }>): string {
  const title = (table.title || '').trim();
  const isGeneric = !title || /^(page \d+,\s*table \d+|slide \d+,\s*table \d+|table \d+|extracted table|csv)$/i.test(title);
  if (!isGeneric) return title;
  const cols = table.columns.map(c => c.trim()).filter(Boolean);
  const low = cols.join(' ').toLowerCase();
  if (/certification|credential|certificate/.test(low)) return 'Certifications & Credentials';
  if (/field/.test(low) && /detail/.test(low)) return 'Enterprise & Partnership Brief';
  if (/area/.test(low) && /status/.test(low)) return 'Where We Stand';
  if (/due/.test(low) && /action|milestone|task/.test(low)) return 'Roadmap';
  if (/requirement/.test(low)) return 'Tier Requirements & Gap';
  if (/question/.test(low)) return 'Open Questions';
  if (/attachment/.test(low)) return 'Attachments to Collect';
  if (/route/.test(low) && /earn/.test(low)) return 'Ways to Earn';
  if (/week/.test(low) && /topic/.test(low)) return 'Training & Enablement Plan';
  return cols.slice(0, 2).join(' & ') || 'Document Data';
}

function isEnterpriseBriefTable(table: Extract<Widget, { type: 'table' }>): boolean {
  const title = (table.title || '').toLowerCase();
  const cols = table.columns.map(c => c.trim().toLowerCase());
  return (
    /partnership brief|enterprise/.test(title) ||
    (cols.length === 2 && cols[0] === 'field' && cols[1] === 'detail') ||
    table.rows.some(r => /enterprise platform|partnership company/i.test(r[0] || ''))
  );
}

function EnterpriseBrief({ widgets }: { widgets: Widget[] }) {
  const brief = widgets.find((w): w is Extract<Widget, { type: 'table' }> =>
    w.type === 'table' && isEnterpriseBriefTable(w)
  );
  if (!brief || !brief.rows.length) return null;
  return <AnalyticsPanel title={inferTableHeading(brief)} subtitle="Enterprise & partnership overview"
    icon={<Building2 size={17} aria-hidden />} className="enterprise-brief-panel">
    <dl className="enterprise-brief-grid">
      {brief.rows.map((row, idx) => {
        const label = (row[0] || '').trim();
        const detail = (row[1] || '').trim();
        if (!label && !detail) return null;
        return <div key={idx} className="enterprise-brief-item">
          <dt>{label}</dt>
          <dd>{detail || '—'}</dd>
        </div>;
      })}
    </dl>
  </AnalyticsPanel>;
}

function statusTone(text: string): 'success' | 'info' | 'warn' | 'danger' | '' {
  const value = text.trim().toLowerCase();
  if (!value) return '';
  if (/\b(overdue|expired|expiring soon|failed|blocked|at risk|delayed|critical)\b/.test(value)) return 'danger';
  if (/\b(not started|pending|awaiting|to pull|to write|to count|unstarted|open|planned)\b/.test(value)) return 'warn';
  if (/\b(in progress|underway|ongoing|started|scheduled|aligned|training|onboarding|working)\b/.test(value)) return 'info';
  if (/\b(achieved|completed|complete|done|active|verified|passed|valid|approved|paid|ready|live)\b/.test(value)) return 'success';
  if (/^(professional|specialty|associate)$/.test(value)) return 'info';
  if (/^(foundational|practitioner|review)$/.test(value)) return 'warn';
  return '';
}

function CertificationSummary({ widgets }: { widgets: Widget[] }) {
  const certTables = widgets.filter((w): w is Extract<Widget, { type: 'table' }> =>
    w.type === 'table' && w.columns.some(col => /\b(certification|credential|certificate)\b/i.test(col))
  );
  if (!certTables.length) return null;

  interface CertEntry { name: string; holder: string; level: string; status: string; bucket: 'done' | 'progress' | 'pending' | 'attention' }
  const entries: CertEntry[] = [];

  for (const table of certTables) {
    const certIdx = table.columns.findIndex(col => /\b(certification|credential|certificate)\b/i.test(col));
    const statusIdx = table.columns.findIndex(col => /\b(status|state|readiness)\b/i.test(col));
    const holderIdx = table.columns.findIndex(col => /\b(holder|person|engineer|member|owner|name|employee)\b/i.test(col));
    const levelIdx = table.columns.findIndex(col => /\b(level|tier|category|domain)\b/i.test(col));
    if (certIdx < 0 || statusIdx < 0) continue;
    for (const row of table.rows) {
      const name = (row[certIdx] || '').trim();
      const status = (row[statusIdx] || '').trim();
      if (!name && !status) continue;
      const val = status.toLowerCase();
      const bucket: CertEntry['bucket'] =
        /^(completed|complete|done|active|verified|achieved|passed|valid)$/.test(val) ? 'done'
          : /^(in progress|underway|ongoing|scheduled)$/.test(val) ? 'progress'
            : /^(expiring soon|expired|overdue|at risk|failed)$/.test(val) ? 'attention'
              : 'pending';
      entries.push({
        name: name || 'Certification',
        holder: holderIdx >= 0 ? (row[holderIdx] || '').trim() : '',
        level: levelIdx >= 0 ? (row[levelIdx] || '').trim() : '',
        status: status || 'Pending',
        bucket,
      });
    }
  }
  if (!entries.length) return null;

  const doneList = entries.filter(e => e.bucket === 'done');
  const progressList = entries.filter(e => e.bucket === 'progress');
  const pendingList = entries.filter(e => e.bucket === 'pending');
  const attentionList = entries.filter(e => e.bucket === 'attention');
  const total = entries.length;
  const pct = Math.round((doneList.length / total) * 100);

  const groups = [
    { title: 'Done / Active', tone: 'success', items: doneList },
    { title: 'In progress / Scheduled', tone: 'info', items: progressList },
    { title: 'Pending', tone: 'warn', items: pendingList },
    { title: 'Needs attention', tone: 'danger', items: attentionList },
  ].filter(g => g.items.length > 0);

  return <AnalyticsPanel title="Certification status & progress" subtitle={`${total} extracted certification ${total === 1 ? 'record' : 'records'}`}
    icon={<CheckCircle2 size={17} aria-hidden />}>
    <div className="roadmap-summary">
      <div className="roadmap-summary-head">
        <span><strong>{pct}%</strong> completed / active ({doneList.length} of {total})</span>
        <div className="roadmap-summary-counts">
          {doneList.length > 0 && <span className="analytics-pill is-success">{doneList.length} Done / Active</span>}
          {progressList.length > 0 && <span className="analytics-pill is-info">{progressList.length} In progress</span>}
          {pendingList.length > 0 && <span className="analytics-pill is-warn">{pendingList.length} Pending</span>}
          {attentionList.length > 0 && <span className="analytics-pill is-danger">{attentionList.length} Needs attention</span>}
        </div>
      </div>
      <div className="roadmap-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        {doneList.length > 0 && <span className="is-success" style={{ width: (doneList.length / total * 100) + '%' }} />}
        {progressList.length > 0 && <span className="is-info" style={{ width: (progressList.length / total * 100) + '%' }} />}
        {pendingList.length > 0 && <span className="is-warn" style={{ width: (pendingList.length / total * 100) + '%' }} />}
        {attentionList.length > 0 && <span className="is-danger" style={{ width: (attentionList.length / total * 100) + '%' }} />}
      </div>
    </div>
    <div className="cert-tracker-grid">
      {groups.map(group => <div key={group.title} className="cert-tracker-col">
        <div className="cert-tracker-col-head">
          <span className={'analytics-pill is-' + group.tone}>{group.title}</span>
          <small>{group.items.length}</small>
        </div>
        <ul>
          {group.items.map((item, idx) => <li key={idx}>
            <div>
              <strong>{item.name}</strong>
              {(item.holder || item.level) && <small>{[item.holder, item.level].filter(Boolean).join(' · ')}</small>}
            </div>
            <span className={'analytics-pill is-' + group.tone}>{item.status}</span>
          </li>)}
        </ul>
      </div>)}
    </div>
  </AnalyticsPanel>;
}

function isReadinessTable(table: Extract<Widget, { type: 'table' }>): boolean {
  return (
    !table.columns.some(c => /\b(certification|credential|certificate)\b/i.test(c)) && (
      /where we stand|readiness/i.test(table.title) ||
      (table.columns.some(c => /\b(area|workstream|pillar)\b/i.test(c)) &&
        table.columns.some(c => /\b(status|status today|state)\b/i.test(c)))
    )
  );
}

function isKpiTable(table: Extract<Widget, { type: 'table' }>): boolean {
  const low = table.columns.map(c => c.trim().toLowerCase());
  return low.some(c => /\b(kpi|metric)\b/.test(c)) && low.some(c => /\b(value|amount|count)\b/.test(c));
}

function ReadinessTracker({ widgets }: { widgets: Widget[] }) {
  const table = widgets.find((w): w is Extract<Widget, { type: 'table' }> =>
    w.type === 'table' && isReadinessTable(w)
  );
  if (!table || !table.rows.length) return null;
  const areaIdx = table.columns.findIndex(c => /\b(area|workstream|pillar|item)\b/i.test(c));
  const statusIdx = table.columns.findIndex(c => /\b(status|status today|state|readiness)\b/i.test(c));
  const nextIdx = table.columns.findIndex(c => /\b(next step|action|owner|detail)\b/i.test(c));
  if (areaIdx < 0 || statusIdx < 0) return null;

  interface AreaItem { area: string; status: string; next: string; tone: 'success' | 'info' | 'warn' | 'danger' }
  const items: AreaItem[] = table.rows
    .map(r => {
      const area = (r[areaIdx] || '').trim();
      const status = (r[statusIdx] || '').trim();
      const next = nextIdx >= 0 ? (r[nextIdx] || '').trim() : '';
      const rawTone = statusTone(status);
      const tone: AreaItem['tone'] = rawTone || 'warn';
      return { area, status, next, tone };
    })
    .filter(item => item.area);
  if (!items.length) return null;

  const done = items.filter(i => i.tone === 'success');
  const progress = items.filter(i => i.tone === 'info');
  const pending = items.filter(i => i.tone === 'warn');
  const attention = items.filter(i => i.tone === 'danger');
  const total = items.length;
  const pct = Math.round((done.length / total) * 100);

  const groups = [
    { title: 'Achieved / Done', tone: 'success', items: done },
    { title: 'In progress', tone: 'info', items: progress },
    { title: 'Pending / Not started', tone: 'warn', items: pending },
    { title: 'Needs attention', tone: 'danger', items: attention },
  ].filter(g => g.items.length > 0);

  return <AnalyticsPanel title={inferTableHeading(table)} subtitle={`${total} readiness areas tracked`}
    icon={<Activity size={17} aria-hidden />}>
    <div className="roadmap-summary">
      <div className="roadmap-summary-head">
        <span><strong>{pct}%</strong> achieved / completed ({done.length} of {total})</span>
        <div className="roadmap-summary-counts">
          {done.length > 0 && <span className="analytics-pill is-success">{done.length} Achieved / Done</span>}
          {progress.length > 0 && <span className="analytics-pill is-info">{progress.length} In progress</span>}
          {pending.length > 0 && <span className="analytics-pill is-warn">{pending.length} Pending / Not started</span>}
          {attention.length > 0 && <span className="analytics-pill is-danger">{attention.length} Needs attention</span>}
        </div>
      </div>
      <div className="roadmap-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        {done.length > 0 && <span className="is-success" style={{ width: (done.length / total * 100) + '%' }} />}
        {progress.length > 0 && <span className="is-info" style={{ width: (progress.length / total * 100) + '%' }} />}
        {pending.length > 0 && <span className="is-warn" style={{ width: (pending.length / total * 100) + '%' }} />}
        {attention.length > 0 && <span className="is-danger" style={{ width: (attention.length / total * 100) + '%' }} />}
      </div>
    </div>
    <div className="cert-tracker-grid">
      {groups.map(group => <div key={group.title} className="cert-tracker-col">
        <div className="cert-tracker-col-head">
          <span className={'analytics-pill is-' + group.tone}>{group.title}</span>
          <small>{group.items.length}</small>
        </div>
        <ul>
          {group.items.map((item, idx) => <li key={idx}>
            <div>
              <strong>{item.area}</strong>
              {item.next && <small>Next: {item.next}</small>}
            </div>
            <span className={'analytics-pill is-' + group.tone}>{item.status}</span>
          </li>)}
        </ul>
      </div>)}
    </div>
  </AnalyticsPanel>;
}

function RoadmapSummary({ items }: { items: Fact[] }) {
  if (!items.length) return null;
  const today = new Date().toLocaleDateString('sv-SE');
  let completed = 0, inProgress = 0, overdue = 0, pending = 0;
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

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  citations?: { label: string; quote: string }[];
  suggestions?: string[];
}

function DocumentChat({ doc, onAddRecommendation }: { doc: DocumentDetail; onAddRecommendation: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState('');

  const quickPrompts = [
    'Summarize key gaps & next steps',
    'Suggest actions for the team',
    'What are the upcoming deadlines?',
    'What are the major risks & open questions?',
  ];

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setError('');
    setMessages(prev => [...prev, { role: 'user', text: q }]);
    setQuestion('');
    setBusy(true);
    try {
      const response = await fetch('/api/public/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Folio-Client': '1' },
        body: JSON.stringify({
          question: q,
          filename: doc.filename,
          sources: doc.sources || [],
          facts: doc.extraction?.facts || [],
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Unable to answer question.');
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: data.answer || 'No answer found.',
        citations: data.citations || [],
        suggestions: data.suggestions || [],
      }]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="screen-bot" aria-label="Document chat assistant">
    {open && <section className="screen-bot-window" aria-label="Document chat & team suggestions">
      <header className="screen-bot-head">
        <div className="screen-bot-title">
          <span className="analytics-panel-icon"><MessageSquare size={16} aria-hidden /></span>
          <div><h3>Document Assistant</h3><small>Ask about this PDF or get team suggestions</small></div>
        </div>
        <button type="button" className="mini-icon-btn screen-bot-close" aria-label="Close chat" onClick={() => setOpen(false)}>
          <X size={16} />
        </button>
      </header>
      <div className="doc-chat-body">
        <div className="doc-chat-prompts" aria-label="Suggested questions">
          {quickPrompts.map(prompt => <button type="button" key={prompt} className="doc-chat-chip"
            disabled={busy} onClick={() => ask(prompt)}>{prompt}</button>)}
        </div>
        {messages.length > 0 && <div className="doc-chat-messages" aria-live="polite">
          {messages.map((msg, idx) => <div key={idx} className={'doc-chat-msg is-' + msg.role}>
            <p>{msg.text}</p>
            {msg.citations && msg.citations.length > 0 && <ul className="doc-chat-citations">
              {msg.citations.map((c, i) => <li key={i}><strong>{c.label}:</strong> {c.quote}</li>)}
            </ul>}
            {msg.suggestions && msg.suggestions.length > 0 && <div className="doc-chat-suggestions">
              <small>Suggested team actions:</small>
              {msg.suggestions.map((s, i) => <div key={i} className="doc-chat-suggestion-row">
                <span>{s}</span>
                <button type="button" className="analytics-text-action" onClick={() => onAddRecommendation(s)}>
                  <Plus size={14} /> Add to dashboard
                </button>
              </div>)}
            </div>}
          </div>)}
        </div>}
        {error && <div className="upload-error" role="alert">{error}</div>}
        <form className="doc-chat-form" onSubmit={e => { e.preventDefault(); ask(question); }}>
          <input type="text" value={question} placeholder="Ask about this PDF or team actions…"
            aria-label="Ask a question about this document" onChange={e => setQuestion(e.target.value)} />
          <button type="submit" className="button primary" disabled={busy || question.trim().length < 2}>
            <Send size={15} aria-hidden /> {busy ? '…' : 'Ask'}
          </button>
        </form>
      </div>
    </section>}
    <button type="button" className="screen-bot-trigger" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      {open ? <X size={18} aria-hidden /> : <MessageSquare size={18} aria-hidden />}
      <span>{open ? 'Close assistant' : 'Ask AI & Suggestions'}</span>
    </button>
  </div>;
}

export function EditableDashboard({ initialDoc, onReset, onSave, onDelete }: {
  initialDoc: DocumentDetail;
  onReset: () => void;
  onSave?: (updated: DocumentDetail) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [doc, setDoc] = useState<DocumentDetail>(() => structuredClone(initialDoc));
  const [editingSections, setEditingSections] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [savedLabel, setSavedLabel] = useState('');
  const [roadmapFilter, setRoadmapFilter] = useState<'all' | 'past' | 'upcoming'>('all');
  const firstRender = useRef(true);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!onSaveRef.current) return;
    setSaving(true);
    const timer = window.setTimeout(async () => {
      try {
        await onSaveRef.current!(doc);
        setSavedLabel('Saved');
      } finally {
        setSaving(false);
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [doc]);

  const isEditing = (section: string) => !!editingSections[section];
  const toggleSection = (section: string) => setEditingSections(prev => ({ ...prev, [section]: !prev[section] }));
  const editButton = (section: string, label = section) => (
    <button type="button" className="analytics-text-action section-edit-btn" aria-pressed={isEditing(section)}
      aria-label={(isEditing(section) ? 'Done editing ' : 'Edit ') + label}
      onClick={() => toggleSection(section)}>
      <Pencil size={14} aria-hidden /> {isEditing(section) ? 'Done' : 'Edit'}
    </button>
  );

  const extraction = doc.extraction!;
  const widgets = doc.dashboard?.widgets || [];
  const allFacts = extraction.facts || [];
  const metrics = widgets.flatMap(w => w.type === 'metrics' ? w.items : []);
  const tables = widgets.filter((w): w is Extract<Widget, { type: 'table' }> => w.type === 'table');
  const dated = allFacts.filter(f => !!f.due);

  const today = new Date().toLocaleDateString('sv-SE');
  const isPastItem = (item: Fact) => {
    if (statusTone(item.status) === 'success') return true;
    const p = parsePeriod(item.due);
    return !!(p && p.end < today);
  };
  const factsInRange = dated.slice().sort((a, b) => {
    const da = parsePeriod(a.due)?.start || a.due;
    const db = parsePeriod(b.due)?.start || b.due;
    return da.localeCompare(db);
  });
  const roadmapItems = factsInRange.filter(item =>
    roadmapFilter === 'all' ? true : roadmapFilter === 'past' ? isPastItem(item) : !isPastItem(item)
  );

  function updateExtraction(patch: Partial<NonNullable<DocumentDetail['extraction']>>) {
    setDoc(prev => ({ ...prev, extraction: { ...prev.extraction!, ...patch } }));
  }

  function updateMetric(index: number, patch: Partial<Fact>) {
    setDoc(prev => {
      const next = structuredClone(prev);
      const list = next.dashboard?.widgets.find(w => w.type === 'metrics');
      if (list && list.type === 'metrics') list.items[index] = { ...list.items[index], ...patch };
      return next;
    });
  }

  function addMetric() {
    setDoc(prev => {
      const next = structuredClone(prev);
      if (!next.dashboard) next.dashboard = { widgets: [] };
      let m = next.dashboard.widgets.find(w => w.type === 'metrics');
      if (!m) {
        m = { type: 'metrics', title: 'Key metrics', items: [] };
        next.dashboard.widgets.unshift(m);
      }
      if (m.type === 'metrics') {
        m.items.push({ kind: 'metric', label: 'New KPI', value: '0', owner: '', due: '', priority: '', status: '', source: 'Manual', quote: '' });
      }
      return next;
    });
  }

  function removeMetric(index: number) {
    setDoc(prev => {
      const next = structuredClone(prev);
      const m = next.dashboard?.widgets.find(w => w.type === 'metrics');
      if (m && m.type === 'metrics') m.items.splice(index, 1);
      return next;
    });
  }

  function updateTableTitle(tableIndex: number, title: string) {
    setDoc(prev => {
      const next = structuredClone(prev);
      const tableWidgets = next.dashboard?.widgets.filter(w => w.type === 'table') || [];
      if (tableWidgets[tableIndex]?.type === 'table') tableWidgets[tableIndex].title = title;
      return next;
    });
  }

  function updateTableCell(tableIndex: number, rowIndex: number, colIndex: number, value: string) {
    setDoc(prev => {
      const next = structuredClone(prev);
      const tableWidgets = next.dashboard?.widgets.filter(w => w.type === 'table') || [];
      const target = tableWidgets[tableIndex];
      if (target && target.type === 'table') target.rows[rowIndex][colIndex] = value;
      return next;
    });
  }

  function addTableRow(tableIndex: number) {
    setDoc(prev => {
      const next = structuredClone(prev);
      const tableWidgets = next.dashboard?.widgets.filter(w => w.type === 'table') || [];
      const target = tableWidgets[tableIndex];
      if (target && target.type === 'table') {
        target.rows.push(target.columns.map(() => ''));
      }
      return next;
    });
  }

  function removeTableRow(tableIndex: number, rowIndex: number) {
    setDoc(prev => {
      const next = structuredClone(prev);
      const tableWidgets = next.dashboard?.widgets.filter(w => w.type === 'table') || [];
      const target = tableWidgets[tableIndex];
      if (target && target.type === 'table') target.rows.splice(rowIndex, 1);
      return next;
    });
  }

  function updateFact(factRef: Fact, patch: Partial<Fact>) {
    setDoc(prev => {
      const next = structuredClone(prev);
      const idx = next.extraction!.facts.findIndex(f =>
        f.kind === factRef.kind && f.label === factRef.label && f.due === factRef.due && f.source === factRef.source
      );
      if (idx >= 0) next.extraction!.facts[idx] = { ...next.extraction!.facts[idx], ...patch };
      return next;
    });
  }

  function addMilestone() {
    setDoc(prev => {
      const next = structuredClone(prev);
      next.extraction!.facts.push({
        kind: 'milestone',
        label: 'New milestone',
        value: '',
        owner: 'Owner',
        due: new Date().toISOString().slice(0, 10),
        priority: '',
        status: 'Pending',
        source: 'Manual',
        quote: 'New milestone',
      });
      return next;
    });
  }

  function removeFact(factRef: Fact) {
    setDoc(prev => {
      const next = structuredClone(prev);
      next.extraction!.facts = next.extraction!.facts.filter(f =>
        !(f.kind === factRef.kind && f.label === factRef.label && f.due === factRef.due && f.source === factRef.source)
      );
      return next;
    });
  }

  function resetAll() {
    setDoc(structuredClone(initialDoc));
    setEditingSections({});
    onReset();
  }

  const layout = dated.length ? 'schedule' : 'narrative';
  const genericCategory = !extraction.category || /^(Structured data|Unclassified document)$/i.test(extraction.category);
  const heading = !genericCategory
    ? `${extraction.category} dashboard`
    : layout === 'schedule' ? 'Delivery overview' : 'Document overview';

  const isRoadmapTable = (table: Extract<Widget, { type: 'table' }>) =>
    /roadmap/i.test(inferTableHeading(table)) ||
    (table.columns.some(c => /\b(due|deadline|date)\b/i.test(c)) &&
      table.columns.some(c => /\b(action|milestone|task|deliverable)\b/i.test(c)));
  const hasRoadmapTable = tables.some(isRoadmapTable);

  const seenFindings = new Set<string>();
  const nonMetricFacts = allFacts.filter(f => {
    if (f.kind === 'metric') return false;
    if (hasRoadmapTable && f.kind === 'milestone') return false;
    const key = `${f.kind}:${f.label.trim().toLowerCase()}`;
    if (!f.label.trim() || seenFindings.has(key)) return false;
    seenFindings.add(key);
    return true;
  });

  const findingTone = (kind: Fact['kind']) =>
    kind === 'risk' ? 'danger' : kind === 'opportunity' ? 'success' : kind === 'task' ? 'warn' : 'info';

  return <div className="analytics-dashboard" data-layout={layout}>
    <header className="analytics-document-header">
      <div className="analytics-document-identity">
        <span className="analytics-document-icon"><BarChart3 size={26} strokeWidth={1.7} aria-hidden /></span>
        <div className="editable-title-wrap">
          {isEditing('header') ? (
            <input className="editable-h1" aria-label="Document title" value={extraction.title || doc.filename}
              onChange={e => updateExtraction({ title: e.target.value })} />
          ) : <h1>{extraction.title || doc.filename}</h1>}
          <div className="analytics-document-meta">
            {isEditing('header') ? (
              <input className="editable-meta" aria-label="Document category" value={extraction.category || ''}
                placeholder="Category" onChange={e => updateExtraction({ category: e.target.value })} />
            ) : <span>{extraction.category || 'Document analysis'}</span>}
            <span>{doc.filename}</span>
            <span>{doc.sources?.length || 0} sections</span>
          </div>
        </div>
      </div>
      <div className="analytics-document-actions">
        <button type="button" className={'button ' + (isEditing('header') ? 'primary' : 'quiet-dark')}
          onClick={() => toggleSection('header')} aria-pressed={isEditing('header')} aria-label="Edit title and category">
          <Pencil size={15} aria-hidden /> {isEditing('header') ? 'Done' : 'Edit title'}
        </button>
        {onSave && <button type="button" className="button quiet-dark" disabled={saving}
          onClick={async () => {
            setSaving(true);
            setSavedLabel('');
            try {
              await onSave(doc);
              setSavedLabel('Saved');
              window.setTimeout(() => setSavedLabel(''), 2500);
            } finally {
              setSaving(false);
            }
          }}>
          <Save size={15} aria-hidden /> {saving ? 'Saving…' : savedLabel || 'Save changes'}
        </button>}
        <button type="button" className="button quiet-dark" onClick={resetAll} title="Reset to extracted data">
          <RotateCcw size={15} aria-hidden /> Reset
        </button>
        {onDelete && <button type="button" className="button quiet-dark danger-dark" title="Delete saved document"
          aria-label="Delete document" onClick={onDelete}>
          <Trash2 size={15} aria-hidden />
        </button>}
      </div>
    </header>

    <div className="analytics-context">
      <div><span className="analytics-view-icon"><Activity size={18} aria-hidden /></span><h2>{heading}</h2></div>
      <ul>
        <li>{extraction.mode}</li>
        <li>{tables.length} {tables.length === 1 ? 'table' : 'tables'}</li>
        {dated.length > 0 && <li>{dated.length} dated {dated.length === 1 ? 'item' : 'items'}</li>}
      </ul>
    </div>

    <EnterpriseBrief widgets={widgets} />

    {(metrics.length > 0 || isEditing('kpis')) && <section className="analytics-metrics" aria-label="Key figures">
      <div className="analytics-section-head">
        <h2>Key figures & KPIs</h2>
        <div className="table-edit-actions">
          {isEditing('kpis') && <button type="button" className="analytics-text-action" onClick={addMetric}><Plus size={15} /> Add KPI</button>}
          {editButton('kpis', 'KPIs')}
        </div>
      </div>
      {metrics.length > 0 && <div className="analytics-metric-grid">
        {metrics.map((item, idx) => <article className="analytics-metric" key={idx}>
          <div className="analytics-metric-top">
            {isEditing('kpis') ? <input className="editable-inline-muted" aria-label="KPI label" value={item.label}
              onChange={e => updateMetric(idx, { label: e.target.value })} /> : <h3>{item.label}</h3>}
            {isEditing('kpis') ? <button type="button" className="mini-icon-btn" aria-label="Remove KPI" onClick={() => removeMetric(idx)}><Trash2 size={14} /></button>
              : <Activity size={16} aria-hidden />}
          </div>
          {isEditing('kpis') ? <input className="editable-kpi-value" aria-label="KPI value" value={item.value}
            onChange={e => updateMetric(idx, { value: e.target.value })} /> : <strong>{item.value}</strong>}
          <div className="analytics-metric-foot">
            <span>{item.source || 'Extracted figure'}</span>
            {item.due && <span className="analytics-period">{item.due}</span>}
          </div>
        </article>)}
      </div>}
    </section>}

    <CertificationSummary widgets={widgets} />
    <ReadinessTracker widgets={widgets} />

    <div className={extraction.warnings.length > 0 ? 'analytics-split' : 'analytics-rail'}>
      <AnalyticsPanel title="Executive summary" icon={<FileText size={17} aria-hidden />} className="analytics-summary"
        actions={editButton('summary', 'executive summary')}>
        <div className="analytics-text-body">
          {isEditing('summary') ? <textarea className="editable-textarea" rows={5} aria-label="Executive summary"
            value={extraction.summary} onChange={e => updateExtraction({ summary: e.target.value })} />
            : <p>{extraction.summary || 'No executive summary was extracted.'}</p>}
        </div>
      </AnalyticsPanel>
      {extraction.warnings.length > 0 && <AnalyticsPanel title="Extraction notes" icon={<ShieldAlert size={17} aria-hidden />} className="analytics-review">
        <div className="analytics-text-body"><ul>{extraction.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
      </AnalyticsPanel>}
    </div>

    {!hasRoadmapTable && (dated.length > 0 || isEditing('roadmap')) && <AnalyticsPanel title="Roadmap"
      subtitle={`Past progress & upcoming plans · ${factsInRange.length} ${factsInRange.length === 1 ? 'entry' : 'entries'}`}
      icon={<CalendarDays size={17} aria-hidden />} className="analytics-timeline"
      actions={<div className="table-edit-actions">
        <div className="analytics-chart-modes" role="group" aria-label="Roadmap filter">
          <button type="button" aria-pressed={roadmapFilter === 'all'} onClick={() => setRoadmapFilter('all')}>All ({factsInRange.length})</button>
          <button type="button" aria-pressed={roadmapFilter === 'past'} onClick={() => setRoadmapFilter('past')}>Previous</button>
          <button type="button" aria-pressed={roadmapFilter === 'upcoming'} onClick={() => setRoadmapFilter('upcoming')}>Upcoming</button>
        </div>
        {isEditing('roadmap') && <button type="button" className="analytics-text-action" onClick={addMilestone}><Plus size={15} /> Add milestone</button>}
        {editButton('roadmap', 'roadmap')}
      </div>}>
      <RoadmapSummary items={factsInRange} />
      {roadmapItems.length === 0 ? <div className="analytics-table-empty">No roadmap entries match this filter.</div> : (
        <div className="editable-timeline-list">
          {roadmapItems.map((item, idx) => {
            const statusText = item.status || 'Pending';
            const tone = statusTone(statusText);
            const isDone = tone === 'success';
            const isInProg = tone === 'info';
            const toggleDone = () => updateFact(item, { status: isDone ? 'Pending' : 'Completed' });
            const statusOptions = ['Completed', 'In Progress', 'Pending', 'Not Started', 'Overdue'];
            const tick = (
              <button type="button" className={'roadmap-tick ' + (isDone ? 'is-done' : isInProg ? 'is-progress' : 'is-pending')}
                aria-label={isDone ? `Mark "${item.label}" as pending` : `Mark "${item.label}" as completed`}
                title={isDone ? 'Completed — click to mark pending' : 'Click to mark completed'}
                onClick={toggleDone}>
                {isDone ? <CheckCircle2 size={18} /> : isInProg ? <Clock3 size={18} /> : <Circle size={18} />}
              </button>
            );
            return <div className={'editable-timeline-row' + (isDone ? ' is-completed' : '')} key={idx}>
              {isEditing('roadmap') ? <>
                <input className="editable-cell" aria-label="Due date" value={item.due} placeholder="YYYY-MM-DD"
                  onChange={e => updateFact(item, { due: e.target.value })} />
                <input className="editable-cell editable-wide" aria-label="Milestone" value={item.label}
                  onChange={e => updateFact(item, { label: e.target.value })} />
                <input className="editable-cell" aria-label="Owner" value={item.owner} placeholder="Owner"
                  onChange={e => updateFact(item, { owner: e.target.value })} />
                <select className="editable-cell roadmap-status-select" aria-label="Status" value={statusText}
                  onChange={e => updateFact(item, { status: e.target.value })}>
                  {item.status && !statusOptions.includes(item.status) && <option value={item.status}>{item.status}</option>}
                  {statusOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </select>
                {tick}
                <button type="button" className="mini-icon-btn" aria-label="Delete milestone" onClick={() => removeFact(item)}><Trash2 size={14} /></button>
              </> : <>
                <time>{item.due}</time>
                <div><strong>{item.label}</strong>{item.owner && <small>{item.owner}</small>}</div>
                <span className={'analytics-pill is-' + (tone || 'warn')}>{statusText}</span>
                {tick}
              </>}
            </div>;
          })}
        </div>
      )}
    </AnalyticsPanel>}

    {tables.length > 0 && <section className="analytics-records" aria-label="Extracted tables">
      {(() => {
        const usedTitles = new Set<string>(['certification status & progress', 'where we stand', 'executive summary', 'key findings & insights']);
        return tables.map((table, tableIndex) => {
        if (isEnterpriseBriefTable(table) || isReadinessTable(table)) return null;
        if (metrics.length > 0 && isKpiTable(table)) return null;
        const tableKey = `table:${tableIndex}`;
        const tableEditing = isEditing(tableKey);
        let displayTitle = inferTableHeading(table);
        if (usedTitles.has(displayTitle.toLowerCase())) {
          const cols = table.columns.map(c => c.trim()).filter(Boolean);
          const candidate = cols.slice(0, 2).join(' & ');
          if (candidate && !usedTitles.has(candidate.toLowerCase())) {
            displayTitle = candidate;
          } else {
            displayTitle = `${displayTitle} (${tableIndex + 1})`;
          }
        }
        usedTitles.add(displayTitle.toLowerCase());
        const visibleRows = table.rows.map((row, rowIndex) => ({ row, rowIndex }));
        const hasDataPerCol = table.columns.map((_, i) => table.rows.some(r => (r[i] || '').trim() !== ''));
        const resolvedHeaders = table.columns.map(c => c.trim());
        for (let i = 0; i < table.columns.length; i += 1) {
          if (!hasDataPerCol[i] && resolvedHeaders[i]) {
            for (const j of [i - 1, i + 1]) {
              if (j >= 0 && j < table.columns.length && hasDataPerCol[j] && !resolvedHeaders[j]) {
                resolvedHeaders[j] = resolvedHeaders[i];
                break;
              }
            }
          }
        }
        const activeCols = table.columns.map((_, i) => i).filter(i => hasDataPerCol[i]);
        const colsToRender = activeCols.length ? activeCols : table.columns.map((_, i) => i);
        const statusChoices = ['Completed', 'Active', 'In Progress', 'Scheduled', 'Pending', 'Not Started', 'Expiring Soon', 'Overdue'];
        const roadmapSummaryRows: Fact[] = isRoadmapTable(table) ? (() => {
          const dueIdx = table.columns.findIndex(c => /\b(due|deadline|date)\b/i.test(c));
          const statusIdx = table.columns.findIndex(c => /\b(status|state|readiness)\b/i.test(c));
          const labelIdx = table.columns.findIndex(c => /\b(action|milestone|task|deliverable)\b/i.test(c));
          return table.rows.map(r => ({
            kind: 'milestone',
            label: labelIdx >= 0 ? (r[labelIdx] || '') : (r[0] || ''),
            value: '',
            owner: '',
            due: dueIdx >= 0 ? (r[dueIdx] || '') : '',
            priority: '',
            status: statusIdx >= 0 ? (r[statusIdx] || 'Pending') : 'Pending',
            source: displayTitle,
            quote: '',
          }));
        })() : [];
        return <AnalyticsPanel key={tableIndex} title={displayTitle} subtitle={`${visibleRows.length} rows`}
          icon={<Table2 size={17} aria-hidden />}
          actions={<div className="table-edit-actions">
            {tableEditing && <>
              <input className="editable-table-title" aria-label="Table title" value={table.title}
                onChange={e => updateTableTitle(tableIndex, e.target.value)} />
              <button type="button" className="analytics-text-action" onClick={() => addTableRow(tableIndex)}><Plus size={15} /> Add row</button>
            </>}
            {editButton(tableKey, displayTitle)}
          </div>}>
          {roadmapSummaryRows.length > 0 && <RoadmapSummary items={roadmapSummaryRows} />}
          {tableEditing ? <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {colsToRender.map(colIndex => <th key={colIndex}>{resolvedHeaders[colIndex] || `Column ${colIndex + 1}`}</th>)}
                  <th className="col-action"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(({ row, rowIndex }) => <tr key={rowIndex}>
                  {colsToRender.map(colIndex => {
                    const col = resolvedHeaders[colIndex] || '';
                    const val = row[colIndex] || '';
                    const isStatusCol = /\b(status|state|readiness)\b/i.test(col);
                    return <td key={colIndex}>
                      {isStatusCol ? (
                        <select className="editable-cell roadmap-status-select" aria-label={`${col || 'Status'} row ${rowIndex + 1}`}
                          value={val || 'Pending'} onChange={e => updateTableCell(tableIndex, rowIndex, colIndex, e.target.value)}>
                          {val && !statusChoices.includes(val) && <option value={val}>{val}</option>}
                          {statusChoices.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      ) : (
                        <input className="editable-cell" aria-label={`${col || 'Cell'} row ${rowIndex + 1}`}
                          value={val} onChange={e => updateTableCell(tableIndex, rowIndex, colIndex, e.target.value)} />
                      )}
                    </td>;
                  })}
                  <td className="col-action">
                    <button type="button" className="mini-icon-btn" aria-label="Delete row" onClick={() => removeTableRow(tableIndex, rowIndex)}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div> : <AnalyticsTable
            title={displayTitle}
            columns={colsToRender.map(colIndex => resolvedHeaders[colIndex] || `Column ${colIndex + 1}`)}
            rows={visibleRows.map(({ row }) => ({
              cells: colsToRender.map(colIndex => row[colIndex] || ''),
              render: colsToRender.map(colIndex => {
                const col = resolvedHeaders[colIndex] || '';
                const val = row[colIndex] || '';
                const tone = statusTone(val);
                const isBadge = val && tone && /\b(status|state|level|tier|priority|stage|readiness)\b/i.test(col);
                return isBadge ? <span className={'analytics-pill is-' + tone}>{val}</span> : (val || '—');
              }),
            }))}
            emptyMessage="This table has no rows."
          />}
        </AnalyticsPanel>;
      });
      })()}
    </section>}

    {nonMetricFacts.length > 0 && <AnalyticsPanel title="Key findings & insights"
      subtitle={`${nonMetricFacts.length} extracted ${nonMetricFacts.length === 1 ? 'item' : 'items'}`} icon={<ListChecks size={17} aria-hidden />}
      actions={editButton('findings', 'findings')}>
      <ul className="findings-cards-list">
        {nonMetricFacts.map((fact, idx) => {
          const quoteExtra = fact.quote && fact.quote.trim() !== fact.label.trim() && !fact.quote.includes(fact.label)
            ? fact.quote.trim()
            : fact.quote && fact.quote.length > fact.label.length + 12 ? fact.quote.trim() : '';
          const meta = [fact.owner && `Owner: ${fact.owner}`, fact.due && `Due: ${fact.due}`, fact.status && `Status: ${fact.status}`].filter(Boolean);
          return <li key={idx} className="finding-card-row">
            <span className={'analytics-pill is-' + findingTone(fact.kind)}>{fact.kind}</span>
            {isEditing('findings') ? <>
              <input className="editable-cell editable-wide" aria-label="Finding" value={fact.label}
                onChange={e => updateFact(fact, { label: e.target.value })} />
              <button type="button" className="mini-icon-btn" aria-label="Remove finding" onClick={() => removeFact(fact)}><Trash2 size={14} /></button>
            </> : <div className="finding-card-body">
              <div className="finding-card-head">
                <strong>{fact.label}</strong>
                {fact.value && <span className="analytics-pill is-info">{fact.value}</span>}
              </div>
              {quoteExtra && <p>{quoteExtra}</p>}
              {meta.length > 0 && <small>{meta.join(' · ')}</small>}
            </div>}
          </li>;
        })}
      </ul>
    </AnalyticsPanel>}

    {(extraction.recommendations.length > 0 || isEditing('recommendations')) && <AnalyticsPanel title="Team recommendations & next steps"
      subtitle="Suggestions generated from this document or added via chat" icon={<Sparkles size={17} aria-hidden />}
      actions={<div className="table-edit-actions">
        {isEditing('recommendations') && <button type="button" className="analytics-text-action"
          onClick={() => updateExtraction({ recommendations: [...extraction.recommendations, 'New team recommendation'] })}>
          <Plus size={15} /> Add suggestion</button>}
        {editButton('recommendations', 'recommendations')}
      </div>}>
      {extraction.recommendations.length > 0 ? <ul className="editable-findings-list">
        {extraction.recommendations.map((rec, i) => <li key={i}>
          {isEditing('recommendations') ? <>
            <input className="editable-cell editable-wide" aria-label="Recommendation" value={rec}
              onChange={e => {
                const next = [...extraction.recommendations];
                next[i] = e.target.value;
                updateExtraction({ recommendations: next });
              }} />
            <button type="button" className="mini-icon-btn" aria-label="Remove recommendation"
              onClick={() => updateExtraction({ recommendations: extraction.recommendations.filter((_, idx) => idx !== i) })}>
              <Trash2 size={14} />
            </button>
          </> : <span>{rec}</span>}
        </li>)}
      </ul> : <div className="analytics-table-empty">No recommendations yet. Ask the Document Chat below or add one manually.</div>}
    </AnalyticsPanel>}

    <DocumentChat doc={doc} onAddRecommendation={text => {
      if (!extraction.recommendations.includes(text)) {
        updateExtraction({ recommendations: [...extraction.recommendations, text] });
      }
    }} />
  </div>;
}
