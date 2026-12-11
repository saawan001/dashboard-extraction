import { Check, ChevronLeft, ChevronRight, FileCheck2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnalyticsPanel } from './analytics-ui';
import { api, documentPath } from './api';
import { useFolio } from './store';
import type { DocumentDetail, Fact } from './types';
import { Button, Empty } from './ui';

const fields = { label: 'Label', value: 'Value', owner: 'Owner', due: 'Due date', priority: 'Priority', status: 'Status' } as const;
const kinds: Fact['kind'][] = ['metric', 'highlight', 'task', 'milestone', 'risk', 'opportunity', 'decision'];
const pageSize = 6;

export function ReviewData({ doc, refresh }: { doc: DocumentDetail; refresh: () => void }) {
  const notify = useFolio(state => state.notify);
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState(doc.extraction?.facts || []);
  const [json, setJson] = useState<string>();
  const [page, setPage] = useState(0);
  const start = page * pageSize;

  function parseDraft() {
    if (json === undefined) return draft;
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed) || parsed.length > 200 || parsed.some(item =>
      !item || typeof item !== 'object' || typeof item.source !== 'string' || typeof item.quote !== 'string' || !kinds.includes(item.kind))) {
      throw new Error('Enter up to 200 facts with a supported kind, source ID, and exact quote.');
    }
    return parsed as Fact[];
  }

  function change(index: number, fields: Partial<Fact>) {
    setDraft(items => items.map((item, position) => position === index ? { ...item, ...fields } : item));
  }

  function add() {
    setDraft([...draft, { kind: 'highlight', source: doc.sources?.[0]?.id || '', quote: '', label: '', value: '', owner: '', due: '', priority: '', status: '' }]);
    setPage(Math.floor(draft.length / pageSize));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      await api(documentPath(doc.id) + '/extraction', { method: 'PATCH', data: { facts: parseDraft(), revision: doc.revision } });
      notify('Extraction saved and dashboard regenerated.');
      refresh();
      navigate('/document/' + doc.id);
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setPending(false); }
  }

  if (!doc.extraction) return <Empty title="No extraction to review" message="Wait for the document to finish processing." />;
  return <AnalyticsPanel title="Review extracted data" subtitle={'Revision ' + (doc.revision || 1)} icon={<FileCheck2 size={17} aria-hidden />}
    actions={<Button onClick={() => {
      try {
        if (json === undefined) setJson(JSON.stringify(draft, null, 2));
        else { setDraft(parseDraft()); setJson(undefined); setPage(0); }
      } catch (error) { notify((error as Error).message, true); }
    }}>{json === undefined ? 'JSON editor' : 'Form editor'}</Button>}>
    <form className="analytics-review-form" onSubmit={save}>
      <p>Check each fact against its source passage. Values, owners, dates, priorities, and statuses must appear in the quote.</p>
      {json !== undefined ? <label>Cited facts JSON<textarea value={json} onChange={event => setJson(event.target.value)} rows={15} spellCheck={false} required /></label> :
        <>
          {!draft.length && <Empty title="No facts in this extraction" message="Add a fact and cite the document section that supports it." />}
          {draft.slice(start, start + pageSize).map((fact, position) => {
            const index = start + position;
            const source = doc.sources?.find(source => source.id === fact.source);
            return <details key={index} className="analytics-review-item" open={position === 0 || !fact.quote ? true : undefined}>
              <summary><strong>{fact.label || 'New fact'}</strong><span>{fact.kind}{source ? ' · ' + source.label : ''}</span></summary>
              <div className="analytics-review-fields">
                <label>Kind<select value={fact.kind} onChange={event => change(index, { kind: event.target.value as Fact['kind'] })}>
                  {kinds.map(kind => <option key={kind} value={kind}>{kind}</option>)}
                </select></label>
                <label>Source<select value={fact.source} onChange={event => change(index, { source: event.target.value })}>
                  <option value="">Select a source</option>{doc.sources?.map(source => <option key={source.id} value={source.id}>{source.label}</option>)}
                </select></label>
                {Object.entries(fields).map(([field, label]) => <label key={field}>{label}<input value={fact[field as keyof typeof fields] || ''}
                  onChange={event => change(index, { [field]: event.target.value })} /></label>)}
                <label className="analytics-review-quote">Exact quote<textarea rows={3} value={fact.quote}
                  onChange={event => change(index, { quote: event.target.value })} /></label>
                {source?.text && <details className="analytics-review-source"><summary>Read source passage</summary><pre>{source.text}</pre></details>}
                <Button variant="danger" icon={Trash2} onClick={() => {
                  setDraft(draft.filter((_item, itemIndex) => itemIndex !== index));
                  if (draft.length - 1 <= start) setPage(Math.max(0, page - 1));
                }}>Remove fact</Button>
              </div>
            </details>;
          })}
          {draft.length > pageSize && <div className="analytics-review-pagination">
            <Button icon={ChevronLeft} disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>{start + 1}–{Math.min(start + pageSize, draft.length)} of {draft.length} facts</span>
            <Button icon={ChevronRight} disabled={start + pageSize >= draft.length} onClick={() => setPage(page + 1)}>Next</Button>
          </div>}
        </>}
      <div className="actions"><Button disabled={pending} type="submit" icon={Check} variant="primary">Save and regenerate</Button>
        {json === undefined && <Button icon={Plus} disabled={draft.length >= 200} onClick={add}>Add fact</Button>}</div>
    </form>
  </AnalyticsPanel>;
}
