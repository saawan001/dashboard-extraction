import { AlertCircle, Bell, ChartNoAxesColumn, Check, Clock3, Download, FileText, Plus, Search, Upload, Users } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, documentPath, useRequest } from './api';
import { useFolio } from './store';
import { statuses } from './types';
import type { Activity, AdminStats, ApiMessage, Digest, DocumentList, DocumentRecord, Profile, Status } from './types';
import { Art, Button, ButtonLink, DataTable, DocumentTable, Empty, FileCell, Heading, LoadError, Metric, Panel, Skeleton, StatusBadge, formatBytes, formatDate } from './ui';

function useDeleteDocument(reload: () => void) {
  const notify = useFolio(state => state.notify);
  const [deletingId, setDeletingId] = useState('');
  async function remove(doc: DocumentRecord) {
    if (!window.confirm(`Delete "${doc.filename}", its dashboard, and all sharing grants?`)) return;
    setDeletingId(doc.id);
    try {
      await api(documentPath(doc.id), { method: 'DELETE' });
      notify('Document deleted.');
      reload();
    } catch (error) {
      notify((error as Error).message, true);
    } finally {
      setDeletingId('');
    }
  }
  return { remove, deletingId };
}

export function Workspace() {
  const request = useRequest('workspace', async signal => {
    const [stats, list] = await Promise.all([
      api<Partial<Record<Status, number>>>('/workspace', { signal }),
      api<DocumentList>('/documents?limit=6', { signal }),
    ]);
    return { stats, list };
  });
  const { remove, deletingId } = useDeleteDocument(request.reload);
  const stats = request.data?.stats;
  if (request.error) return <LoadError error={request.error} retry={request.reload} />;
  if (!stats || !request.data) return <Skeleton />;
  const { list } = request.data;
  return <>
    <div className="workspace-hero"><div className="hero-copy"><span className="eyebrow">Document intelligence</span>
      <h1>From documents<br />to decisions.</h1><p>Analyze a file and see its metrics, risks, and next steps in one place.</p>
      <ButtonLink to="/upload" variant="hero-button" icon={Upload}>Upload document</ButtonLink></div><Art /></div>
    <div className="section-title"><h2>Workspace overview</h2></div>
    <div className="stats">
      <Metric label="Total documents" value={list.total} icon={FileText} />
      <Metric label="Dashboards complete" value={stats.Completed || 0} icon={ChartNoAxesColumn} />
      <Metric label="In progress" value={(stats.Uploaded || 0) + (stats.Processing || 0)} icon={Clock3} tone="blue" />
      <Metric label="Needs attention" value={(stats['Needs Review'] || 0) + (stats.Failed || 0)} icon={AlertCircle} tone="amber" />
    </div>
    <Panel title="Recent documents" extra={<ButtonLink to="/documents" variant="quiet">View all documents</ButtonLink>}>
      <DocumentTable documents={list.items} onDelete={remove} deletingId={deletingId} />
    </Panel>
  </>;
}

export function Documents() {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const query = new URLSearchParams({ q: search, status, offset: String(offset), limit: '25' }).toString();
  const request = useRequest(query, signal => api<DocumentList>('/documents?' + query, { signal }));
  const { remove, deletingId } = useDeleteDocument(request.reload);
  const list = request.data;
  return <>
    <Heading title="All documents" description="Search and manage files in your workspace."
      actions={<ButtonLink to="/upload" icon={Upload} variant="primary">Upload document</ButtonLink>} />
    <form className="filter-bar" onSubmit={event => { event.preventDefault(); setSearch(input.trim()); setOffset(0); }}>
      <label className="search-field"><Search size={18} className="icon" aria-hidden />
        <input type="search" placeholder="Search documents" aria-label="Search documents" value={input} onChange={event => setInput(event.target.value)} /></label>
      <label className="select-field"><span className="sr-only">Status</span><select value={status} onChange={event => { setStatus(event.target.value); setOffset(0); }}>
        <option value="">All statuses</option>{statuses.map(value => <option key={value}>{value}</option>)}</select></label>
      <Button type="submit">Search</Button>
    </form>
    <section className="panel" aria-live="polite">
      {request.error ? <LoadError error={request.error} retry={request.reload} /> : !list ? <Skeleton /> :
        <><DocumentTable documents={list.items} onDelete={remove} deletingId={deletingId}
          fallback={search || status ? <Empty title="No matching documents" message="Try another name or status." /> : undefined} />
          {list.total > 25 && <div className="pagination"><Button disabled={!offset} onClick={() => setOffset(value => value - 25)}>Previous</Button>
            <span>{offset + 1}–{Math.min(offset + 25, list.total)} of {list.total}</span>
            <Button disabled={offset + 25 >= list.total} onClick={() => setOffset(value => value + 25)}>Next</Button></div>}</>}
    </section>
  </>;
}

export function UploadPage() {
  const enqueue = useFolio(state => state.enqueue);
  const retry = useFolio(state => state.retryUpload);
  const uploads = useFolio(state => state.uploads);
  const [drag, setDrag] = useState(false);
  return <>
    <Heading title="Upload documents" description="Add files to your workspace and generate a dashboard for each one." />
    <section className="panel upload-panel">
      <div className={'drop-zone' + (drag ? ' drag' : '')}
        onDragOver={event => { event.preventDefault(); setDrag(true); }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDrag(false); }}
        onDrop={event => { event.preventDefault(); setDrag(false); enqueue(Array.from(event.dataTransfer.files)); }}>
        <span className="empty-icon"><Upload size={25} aria-hidden /></span><h2>Drag and drop documents</h2>
        <p>PDF, Word, Excel, PowerPoint, CSV, TXT, JPG, and PNG · Up to 25 MB each</p>
        <label className="button primary picker"><Plus size={18} aria-hidden /> Choose files
          <input aria-label="Choose files" type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.jpg,.jpeg,.png"
            onChange={event => { enqueue(Array.from(event.currentTarget.files || [])); event.currentTarget.value = ''; }} /></label>
      </div>
      <div className="upload-queue" aria-live="polite">{uploads.map(job =>
        <div className="upload-row" key={job.id}><div className="file-cell"><FileCell name={job.file.name} subtitle={formatBytes(job.file.size)} /></div>
          <div className="upload-progress">
            {job.status === 'queued' && <span>Queued</span>}
            {job.status === 'uploading' && <><progress max={100} value={job.progress} aria-label={'Upload progress for ' + job.file.name} /><span>{job.progress}%</span></>}
            {job.status === 'failed' && <><span>{job.error}</span>{job.file.size > 0 && job.file.size <= 25 * 1024 * 1024 &&
              <Button onClick={() => retry(job.id)}>Retry</Button>}</>}
            {job.result && <ButtonLink to={'/document/' + job.result.id}>{job.result.duplicate ? 'Open existing document' : 'View processing'}</ButtonLink>}
          </div>
        </div>)}
      </div>
    </section>
  </>;
}

export function SharedList() {
  const request = useRequest('shared', signal => api<DocumentRecord[]>('/shared', { signal }));
  return <><Heading title="Shared with me" description="Open dashboards people have shared with your account." />
    <Panel title="Shared documents">{request.error ? <LoadError error={request.error} retry={request.reload} /> : !request.data ? <Skeleton /> :
      <DocumentTable documents={request.data} fallback={<Empty title="Nothing shared yet" message="Invitations sent to your email appear here." icon={Users} />} />}</Panel>
  </>;
}

export function Reports() {
  const request = useRequest('reports', signal => api<DocumentList>('/documents', { signal }));
  const ready = request.data?.items.filter(doc => ['Completed', 'Needs Review'].includes(doc.status));
  return <><Heading title="Reports & exports" description="Download executive reports and extracted data." />
    <Panel title="Available reports">{request.error ? <LoadError error={request.error} retry={request.reload} /> : !ready ? <Skeleton /> :
      ready.length ? <DataTable columns={['Document', 'Status', 'Download']} rows={ready.map(doc => [
        <Link to={'/document/' + doc.id + '/exports'}>{doc.filename}</Link>, <StatusBadge status={doc.status} />,
        <div className="actions">{['pdf', 'xlsx', 'csv'].map(format => <ButtonLink key={format} external icon={Download}
          to={'/api' + documentPath(doc.id) + '/exports/' + format}>{format.toUpperCase()}</ButtonLink>)}</div>,
      ])} /> : <Empty title="No reports available" message="Complete a document analysis to export a report." icon={ChartNoAxesColumn} />}</Panel>
  </>;
}

export function Notifications() {
  const request = useRequest('notifications', signal => api<Activity[]>('/notifications', { signal }));
  const notify = useFolio(state => state.notify);
  const [pending, setPending] = useState(false);
  async function markRead() {
    setPending(true);
    try {
      await api('/notifications/read', { method: 'POST' });
      request.reload();
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setPending(false); }
  }
  return <><Heading title="Notifications" description="Follow uploads, processing, and sharing activity."
    actions={request.data?.some(item => !item.read) && <Button disabled={pending} onClick={markRead} icon={Check}>Mark all as read</Button>} />
    <Panel title="Activity">{request.error ? <LoadError error={request.error} retry={request.reload} /> : !request.data ? <Skeleton /> :
      request.data.length ? <ul className="activity-list">{request.data.map(item => <li key={item.id} className={item.read ? '' : 'unread'}>
        <span>{item.message}</span><time>{formatDate(item.created)}</time></li>)}</ul> :
        <Empty title="You’re all caught up" message="Document activity will appear here." icon={Bell} />}</Panel>
  </>;
}

export function Settings() {
  const user = useFolio(state => state.user);
  const config = useFolio(state => state.config);
  const setUser = useFolio(state => state.setUser);
  const notify = useFolio(state => state.notify);
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  if (!user) return null;
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    try {
      setUser(await api<Profile>('/me', { method: 'PATCH', data: {
        name: form.get('name'), email_updates: form.has('email_updates'), digest: (form.get('digest') || undefined) as Digest | undefined,
      } }));
      notify('Settings saved.');
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setPending(false); }
  };
  const signOut = async () => {
    setPending(true);
    try {
      await api('/auth/logout', { method: 'POST' });
      setUser(null);
      navigate('/', { replace: true });
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setPending(false); }
  };
  return <><Heading title="Settings" description="Manage your profile, email preferences, and session." />
    <Panel title="Your profile"><div className="panel-body"><form onSubmit={save} className="stack settings-form">
      <label>Display name<input name="name" required maxLength={100} defaultValue={user.name} /></label>
      <label>Email address<input type="email" value={user.email} readOnly /></label>
      <label className="checkbox"><input type="checkbox" name="email_updates" defaultChecked={user.email_updates} /> Email me about uploads and processing updates</label>
      {config.email && <label>Document summary emails<select name="digest" defaultValue={user.digest}>
        <option value="off">Off</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>}
      <Button disabled={pending} type="submit" variant="primary" icon={Check}>Save settings</Button>
    </form></div></Panel>
    <Panel title="Account"><div className="panel-body actions"><ButtonLink to="/forgot">Reset password</ButtonLink>
      <Button disabled={pending} onClick={signOut}>Sign out</Button></div></Panel>
  </>;
}

export function Admin() {
  const user = useFolio(state => state.user);
  const notify = useFolio(state => state.notify);
  const request = useRequest(user?.role === 'admin' ? 'admin' : null, signal => api<AdminStats>('/admin', { signal }));
  const [busy, setBusy] = useState('');
  if (user?.role !== 'admin') return <Navigate to="/workspace" replace />;
  const data = request.data;
  async function setRole(id: string, role: string) {
    setBusy(id);
    try {
      const result = await api<ApiMessage>('/admin/users/' + id, { method: 'PATCH', data: { role } });
      notify(result.message);
    } catch (error) {
      notify((error as Error).message, true);
    } finally { setBusy(''); request.reload(); }
  }
  return <><Heading title="Administration" description="Manage account roles and monitor document processing." />
    {request.error ? <LoadError error={request.error} retry={request.reload} /> : !data ? <Skeleton /> : <>
      <div className="stats">{statuses.map(status => <Metric key={status} label={status} value={data.documents[status] || 0} icon={ChartNoAxesColumn} />)}</div>
      <Panel title="Accounts"><DataTable columns={['Name', 'Email', 'Verified', 'Role']} rows={data.accounts.map(account => [
        account.name, account.email, account.verified ? 'Yes' : 'Pending',
        <select aria-label={'Role for ' + account.email} value={account.role} disabled={account.id === user.id || busy === account.id}
          onChange={event => void setRole(account.id, event.target.value)}><option value="user">User</option><option value="admin">Admin</option></select>,
      ])} /></Panel>
    </>}
  </>;
}
