import { ChevronDown, Download, Ellipsis, Eye, FileChartColumn, FileText, Link2, MessageSquare, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { api, documentPath, useRequest } from './api';
import { Dashboard, DocumentOverview } from './dashboard';
import { OriginalDocument } from './original';
import { ReviewData } from './review';
import { useFolio } from './store';
import type { Activity, ApiMessage, ChatAnswer, DocumentDetail, DocumentList, DocumentRecord, Grant } from './types';
import { Button, ButtonLink, Empty, Heading, LoadError, Panel, PublicLayout, Skeleton, StatusBadge, formatBytes, formatDate } from './ui';

function polling(status: DocumentDetail['status'] | undefined) {
  return status === 'Uploaded' || status === 'Processing';
}

function Sources({ doc, sourceId }: { doc: DocumentDetail; sourceId?: string }) {
  useEffect(() => {
    if (sourceId) document.getElementById('source-' + sourceId)?.scrollIntoView({ block: 'center' });
  }, [sourceId, doc.sources]);
  if (!doc.sources?.length) return <Empty title="Sources are processing" message="Readable excerpts appear here once processing finishes." />;
  return <Panel title="Document sources" extra={<ButtonLink to={'/document/' + doc.id + '/original'} icon={Eye}>View original</ButtonLink>}>
    <div className="source-list">{doc.sources.map(source =>
      <details key={source.id} id={'source-' + source.id} open={source.id === sourceId || undefined}>
        <summary>{source.label}</summary><pre>{source.text}</pre>
      </details>)}</div></Panel>;
}

function Processing({ doc, refresh }: { doc: DocumentDetail; refresh: () => void }) {
  const path = documentPath(doc.id);
  const request = useRequest(path + ':' + doc.status + ':' + doc.revision,
    signal => api<Pick<Activity, 'created' | 'kind' | 'message'>[]>(path + '/history', { signal }));
  const notify = useFolio(state => state.notify);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const canEdit = doc.permission !== 'viewer';
  async function run(action: 'process' | 'dashboard') {
    setBusy(true);
    try {
      if (action === 'process') {
        await api(path + '/process', { method: 'POST' });
        refresh();
      } else {
        const result = await api<ApiMessage>(path + '/dashboard', { method: 'POST' });
        notify(result.message);
        refresh();
        navigate('/document/' + doc.id);
      }
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setBusy(false); }
  }
  return <>
    <Panel title="Processing details"><div className="panel-body"><dl className="metadata">
      <div><dt>Status</dt><dd><StatusBadge status={doc.status} /></dd></div>
      <div><dt>Document ID</dt><dd><code>{doc.id}</code></dd></div>
      {doc.revision && <div><dt>Analysis revision</dt><dd>{doc.revision}</dd></div>}
      <div><dt>Uploaded</dt><dd>{formatDate(doc.created)}</dd></div>
    </dl>{doc.error && <p className="error-block">{doc.error}</p>}
      {canEdit && !polling(doc.status) && <div className="actions">
        <Button disabled={busy} onClick={() => void run('process')}>{doc.status === 'Failed' ? 'Retry processing' : 'Reprocess original'}</Button>
        {doc.extraction && <Button disabled={busy} onClick={() => void run('dashboard')}>Regenerate dashboard</Button>}
      </div>}
    </div></Panel>
    <Panel title="Activity history">{request.error ? <LoadError error={request.error} retry={request.reload} /> : !request.data ? <Skeleton /> :
      request.data.length ? <ul className="activity-list">{request.data.map((item, index) => <li key={index}><span>{item.message}</span>
        <time>{formatDate(item.created)}</time></li>)}</ul> : <Empty title="No processing events" message="New activity will appear here." />}</Panel>
  </>;
}

function Exports({ doc }: { doc: DocumentDetail }) {
  const config = useFolio(state => state.config);
  const notify = useFolio(state => state.notify);
  const [pending, setPending] = useState(false);
  const path = documentPath(doc.id);
  async function send() {
    setPending(true);
    try {
      const result = await api<ApiMessage>(path + '/email-report', { method: 'POST' });
      notify(result.message);
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setPending(false); }
  }
  if (!doc.extraction) return <Empty title="No report available" message="Processing must finish before you can export a report." />;
  return <Panel title="Export document"><div className="panel-body export-actions">
    <ButtonLink to={'/api' + path + '/exports/pdf'} external icon={Download} variant="primary">Executive PDF</ButtonLink>
    <ButtonLink to={'/api' + path + '/exports/xlsx'} external icon={Download}>Excel workbook</ButtonLink>
    <ButtonLink to={'/api' + path + '/exports/csv'} external icon={Download}>CSV data</ButtonLink>
    {config.email && <Button disabled={pending} onClick={send}>Email PDF to me</Button>}
  </div></Panel>;
}

function Sharing({ doc }: { doc: DocumentDetail }) {
  const path = documentPath(doc.id) + '/shares';
  const request = useRequest(path, signal => api<Grant[]>(path, { signal }));
  const notify = useFolio(state => state.notify);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy('create');
    try {
      const result = await api<{ url: string }>(path, { method: 'POST', data: {
        email: form.get('email') || null, permission: form.get('permission'), days: Number(form.get('days')),
      } });
      setUrl(result.url);
      request.reload();
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setBusy(''); }
  }
  async function revoke(id: string) {
    setBusy(id);
    try {
      await api(path + '/' + id, { method: 'DELETE' });
      setUrl('');
      request.reload();
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setBusy(''); }
  }
  return <>
    <Panel title="Grant access"><div className="panel-body"><form onSubmit={submit} className="inline-form">
      <label>Recipient email<input type="email" name="email" placeholder="Optional for a viewer link" /></label>
      <label>Permission<select name="permission"><option value="viewer">Viewer</option><option value="editor">Editor</option></select></label>
      <label>Expires in days<input type="number" name="days" min={1} max={90} defaultValue={7} required /></label>
      <Button disabled={!!busy} type="submit" icon={Link2} variant="primary">Create access</Button>
    </form>{url && <div className="grid gap-3" aria-live="polite"><label>Share URL<input readOnly value={url} /></label>
      <Button icon={Link2} onClick={async () => {
        try { await navigator.clipboard.writeText(url); notify('Share link copied.'); }
        catch { notify('Select and copy the share URL from the field.', true); }
      }}>Copy link</Button>
    </div>}</div></Panel>
    <Panel title="Access grants">{request.error ? <LoadError error={request.error} retry={request.reload} /> : !request.data ? <Skeleton /> :
      request.data.length ? <ul className="activity-list">{request.data.map(grant => <li key={grant.id}>
        <div><strong>{grant.email || 'Anyone with the link'}</strong><small>{grant.permission} · {grant.expires < Date.now() / 1000 ? 'Expired ' : 'Expires '} {formatDate(grant.expires)}</small></div>
        <Button disabled={!!busy} onClick={() => void revoke(grant.id)}>Revoke</Button>
      </li>)}</ul> : <Empty title="No access grants" message="Create a viewer link or invite a teammate." icon={Users} />}</Panel>
  </>;
}

function Chat({ doc }: { doc: DocumentDetail }) {
  const messages = useFolio(state => state.chats[doc.id]);
  const pushMessage = useFolio(state => state.pushChat);
  const notify = useFolio(state => state.notify);
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState(false);
  const request = useRequest(doc.extraction ? 'chat:' + doc.id : null, async signal => {
    const [owned, shared] = await Promise.all([api<DocumentList>('/documents', { signal }), api<DocumentRecord[]>('/shared', { signal })]);
    return [...owned.items, ...shared].filter(item => item.id !== doc.id && ['Completed', 'Needs Review'].includes(item.status));
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    try {
      const result = await api<ChatAnswer>(documentPath(doc.id) + '/chat', { method: 'POST', data: {
        question, compare_id: form.get('compare_id') || null,
      } });
      pushMessage(doc.id, { question, ...result });
      setQuestion('');
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setPending(false); }
  }
  if (!doc.extraction) return <Empty title="Chat is unavailable" message="Process the document to ask source-grounded questions." />;
  return <Panel title="Ask this document"><div className="panel-body">
    <div className="conversation" aria-live="polite">{messages?.map((message, index) => <article key={index} className="chat-message">
      <strong>You</strong><p>{message.question}</p><strong>Folio</strong><p>{message.answer}</p>
      {message.citations.map((cite, citeIndex) => <blockquote key={citeIndex}>{cite.quote}<footer>{cite.document} · {cite.label}</footer></blockquote>)}
    </article>)}</div>
    <form className="stack" onSubmit={submit}>
      <label>Compare with<select name="compare_id" disabled={request.pending || !!request.error}><option value="">This document only</option>
        {request.data?.map(item => <option key={item.id} value={item.id}>{item.filename}</option>)}</select></label>
      {request.error && <div className="flex flex-wrap items-center gap-2"><span className="subtle">Comparison documents are unavailable.</span>
        <Button onClick={request.reload}>Retry</Button></div>}
      <label>Your question<textarea name="question" rows={3} minLength={2} maxLength={2000} required
        placeholder="What risks and deadlines does this document mention?" value={question} onChange={event => setQuestion(event.target.value)} /></label>
      <Button type="submit" icon={MessageSquare} variant="primary" disabled={pending}>{pending ? 'Looking for evidence…' : 'Ask Folio'}</Button>
    </form>
  </div></Panel>;
}

export function DocumentPage() {
  const { id = '', tab = '', sourceId } = useParams();
  const path = documentPath(id);
  const request = useRequest(path, signal => api<DocumentDetail>(path, { signal }));
  const doc = request.data;
  const notify = useFolio(state => state.notify);
  const navigate = useNavigate();
  const setDocumentIdentity = useOutletContext<(value: { id: string; name: string }) => void>();
  const [deleting, setDeleting] = useState(false);
  const reload = request.reload;
  const title = doc?.extraction?.title || doc?.filename;
  useEffect(() => {
    if (title) setDocumentIdentity({ id, name: title });
  }, [id, title, setDocumentIdentity]);
  useEffect(() => {
    if (!polling(doc?.status) || !['', 'processing'].includes(tab) || request.pending) return;
    const timer = window.setTimeout(reload, 3500);
    return () => window.clearTimeout(timer);
  }, [doc?.status, tab, request.pending, reload]);
  async function remove() {
    if (!window.confirm('Delete this document, its dashboard, and all sharing grants?')) return;
    setDeleting(true);
    try {
      await api(path, { method: 'DELETE' });
      notify('Document deleted.');
      navigate('/documents');
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setDeleting(false); }
  }
  if (request.error) return <LoadError error={request.error} retry={reload} />;
  if (!doc) return <div className="analytics-loading" aria-busy="true"><div className="analytics-panel"><Skeleton /></div>
    <div className="analytics-split"><div className="analytics-panel"><Skeleton /></div><div className="analytics-panel"><Skeleton /></div></div></div>;
  const base = '/document/' + doc.id;
  const canEdit = doc.permission !== 'viewer';
  const tabs = [['', 'Overview'], ['dashboard', 'Dashboard'], ['sources', 'Sources'], ['original', 'Original'], ['processing', 'Processing'], ['chat', 'AI chat'], ['exports', 'Exports']];
  if (doc.permission === 'owner') tabs.push(['sharing', 'Sharing']);
  if (canEdit) tabs.push(['edit', 'Review data']);
  const active = tabs.some(([key]) => key === tab) ? tab : '';
  const views: Record<string, ReactNode> = {
    '': <DocumentOverview key={doc.id} doc={doc} />,
    dashboard: <Dashboard key={doc.id} doc={doc} />,
    sources: <Sources key={doc.id} doc={doc} sourceId={sourceId} />,
    original: <OriginalDocument key={doc.id} doc={doc} />,
    processing: <Processing key={doc.id} doc={doc} refresh={reload} />,
    chat: <Chat key={doc.id} doc={doc} />,
    exports: <Exports key={doc.id} doc={doc} />,
    sharing: <Sharing key={doc.id} doc={doc} />,
    edit: <ReviewData key={doc.id + ':' + doc.revision} doc={doc} refresh={reload} />,
  };
  return <div className="analytics-document">
    <header className="analytics-document-header">
      <div className="analytics-document-identity">
        <span className="analytics-document-icon"><FileChartColumn size={27} strokeWidth={1.6} aria-hidden /></span>
        <div><h1>{title}</h1><div className="analytics-document-meta">
          <span>{doc.extraction?.category || 'Document analysis'}</span><span>{doc.extension.toUpperCase()} · {formatBytes(doc.size)}</span>
          <span>Uploaded {formatDate(doc.created)}</span>
          {!doc.extraction && <StatusBadge status={doc.status} />}
        </div></div>
      </div>
      <div className="analytics-document-actions">
        <ButtonLink to={base + '/original'} icon={Eye}>View original</ButtonLink>
        {doc.extraction && <details className="analytics-menu">
          <summary className="button primary"><Download size={17} aria-hidden /> Export <ChevronDown size={15} aria-hidden /></summary>
          <div className="analytics-menu-list">
            <a href={'/api' + path + '/exports/pdf'}>Download PDF</a>
            <a href={'/api' + path + '/exports/xlsx'}>Download Excel</a>
            <a href={'/api' + path + '/exports/csv'}>Download CSV</a>
          </div>
        </details>}
        {doc.permission === 'owner' && <button type="button" className="icon-button danger-icon" disabled={deleting}
          aria-label="Delete document" title="Delete document" onClick={remove}><Trash2 size={17} aria-hidden /></button>}
        <details className="analytics-menu">
          <summary className="icon-button" aria-label="More document actions"><Ellipsis size={19} aria-hidden /></summary>
          <div className="analytics-menu-list">
            <a href={'/api' + path + '/download'}><Download size={15} aria-hidden /> Download original</a>
            <Link to={doc.permission === 'owner' ? '/documents' : '/shared'}>Back to documents</Link>
            {doc.permission === 'owner' && <button type="button" disabled={deleting} className="analytics-delete" onClick={remove}><Trash2 size={15} aria-hidden /> Delete document</button>}
          </div>
        </details>
      </div>
    </header>
    <nav className="tabs analytics-document-tabs" aria-label="Document views">{tabs.map(([key, label]) =>
      <Link key={key} to={base + (key ? '/' + key : '')} aria-current={key === active ? 'page' : undefined}>{label}</Link>)}</nav>
    <div className="dashboard-content">{views[active]}</div>
  </div>;
}

export function SharedDashboard() {
  const { id = '', token = '' } = useParams();
  const request = useRequest(id + ':' + token, signal => api<DocumentDetail>('/shared/' + encodeURIComponent(id), {
    signal, headers: { 'X-Folio-Share': token },
  }));
  const doc = request.data;
  return <PublicLayout><main className="content public-shared">
    {request.error ? <Empty title="Link unavailable" message={request.error.message} icon={FileText}>
      <ButtonLink to="/">Folio home</ButtonLink></Empty> : !doc ? <Skeleton /> : <>
      <Heading title={doc.extraction?.title || doc.filename} description={doc.filename + ' · Shared dashboard'} />
      <div className="dashboard-content"><Dashboard key={doc.id} doc={doc} shared /></div>
    </>}
  </main></PublicLayout>;
}
