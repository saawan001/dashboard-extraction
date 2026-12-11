import { AlertCircle, Bell, Check, ChevronRight, FileText, LayoutGrid, Menu, Moon, Settings, Shield, Sun, Trash2, Upload, Users, ChartNoAxesColumn } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useFolio } from './store';
import type { DocumentRecord, Status } from './types';

export function formatDate(value: number) {
  return new Date(value * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatBytes(size: number) {
  return size >= 1048576 ? (size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(size / 1024)) + ' KB';
}

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'hero-button';

export function Button({ icon: Icon, variant = 'secondary', className = '', type = 'button', children, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { icon?: LucideIcon; variant?: Variant }) {
  return <button type={type} className={'button ' + variant + ' ' + className} {...props}>
    {Icon && <Icon size={18} aria-hidden />} {children}
  </button>;
}

export function ButtonLink({ to, icon: Icon, variant = 'secondary', children, external = false }:
  { to: string; icon?: LucideIcon; variant?: Variant; children: ReactNode; external?: boolean }) {
  const contents = <>{Icon && <Icon size={18} aria-hidden />}{children}</>;
  const className = 'button ' + variant;
  return external ? <a className={className} href={to}>{contents}</a> : <Link className={className} to={to}>{contents}</Link>;
}

export function Brand() {
  return <Link className="brand" to="/"><span className="brand-icon"><FileText size={23} aria-hidden /></span> Folio<span className="brand-dot">.</span></Link>;
}

export function Art() {
  return <div className="hero-art" aria-hidden>
    <span className="orbit orbit-one" /><span className="orbit orbit-two" /><span className="decor-star">✦</span>
    <div className="paper paper-back" /><div className="paper paper-front"><i /><i /><i />
      <div className="paper-seal"><Check size={24} /></div>
    </div><span className="spark">✦</span>
  </div>;
}

export function Heading({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>
    {actions && <div className="actions">{actions}</div>}
  </div>;
}

export function Panel({ title, extra, children, className = '' }:
  { title: string; extra?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={'panel ' + className}><div className="panel-head"><h2>{title}</h2>{extra}</div>{children}</section>;
}

export function Empty({ title, message, icon: Icon = FileText, children }:
  { title: string; message: string; icon?: LucideIcon; children?: ReactNode }) {
  return <div className="empty"><span className="empty-icon"><Icon size={22} aria-hidden /></span>
    <h3>{title}</h3><p>{message}</p>{children}</div>;
}

export function Skeleton() {
  return <div className="skeleton" role="status" aria-label="Loading"><i /><i /><i /></div>;
}

export function LoadError({ error, retry }: { error: Error; retry: () => void }) {
  return <Empty title="Unable to load" message={error.message} icon={AlertCircle}><Button onClick={retry}>Retry</Button></Empty>;
}

export function StatusBadge({ status }: { status: Status }) {
  return <span className={'status ' + status.toLowerCase().replaceAll(' ', '-')}><i />{status}</span>;
}

export function DataTable({ columns, rows }: { columns: ReactNode[]; rows: ReactNode[][] }) {
  return <div className="table-scroll"><table>
    <thead><tr>{columns.map((column, index) => <th key={index}>{column}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function NoDocuments() {
  return <Empty title="No documents yet" message="Upload a document to generate your first dashboard.">
    <ButtonLink to="/upload" icon={Upload}>Upload document</ButtonLink>
  </Empty>;
}

export function FileCell({ name, subtitle }: { name: string; subtitle: string }) {
  return <><span className="file-icon"><FileText size={18} aria-hidden /></span><span><strong>{name}</strong><small>{subtitle}</small></span></>;
}

export function DocumentTable({ documents, fallback = <NoDocuments />, onDelete, deletingId }: {
  documents: DocumentRecord[];
  fallback?: ReactNode;
  onDelete?: (doc: DocumentRecord) => void | Promise<void>;
  deletingId?: string;
}) {
  if (!documents.length) return <>{fallback}</>;
  return <DataTable columns={['Document', 'Status', 'Uploaded', 'Size', <span className="sr-only">Actions</span>]}
    rows={documents.map(doc => [
      <Link className="file-cell" to={'/document/' + doc.id}><FileCell name={doc.filename} subtitle={doc.extension.toUpperCase()} /></Link>,
      <StatusBadge status={doc.status} />, formatDate(doc.created), formatBytes(doc.size),
      <div className="table-actions">
        {onDelete && doc.permission !== 'viewer' && <button type="button" className="icon-button danger-icon"
          disabled={deletingId === doc.id} aria-label={'Delete ' + doc.filename} title="Delete document"
          onClick={() => onDelete(doc)}><Trash2 size={15} /></button>}
        <Link className="icon-button" to={'/document/' + doc.id} aria-label={'Open ' + doc.filename}><ChevronRight size={16} /></Link>
      </div>,
    ])} />;
}

export function Metric({ label, value, icon: Icon, tone = 'mint' }: { label: string; value: number; icon: LucideIcon; tone?: string }) {
  return <article className="stat-card"><span className={'stat-icon ' + tone}><Icon size={18} aria-hidden /></span>
    <span className="stat-label">{label}</span><strong>{value}</strong></article>;
}

function Avatar({ name }: { name: string }) {
  return <span className="avatar" aria-hidden>{name.trim().slice(0, 1).toUpperCase()}</span>;
}

const primary = [
  { path: '/workspace', label: 'Workspace', icon: LayoutGrid }, { path: '/documents', label: 'All documents', icon: FileText },
  { path: '/upload', label: 'Upload', icon: Upload }, { path: '/shared', label: 'Shared with me', icon: Users },
  { path: '/reports', label: 'Reports & exports', icon: ChartNoAxesColumn },
];
const preferences = [
  { path: '/notifications', label: 'Notifications', icon: Bell }, { path: '/settings', label: 'Settings', icon: Settings },
];
const admin = { path: '/admin', label: 'Administration', icon: Shield };

export function AppShell() {
  const user = useFolio(state => state.user);
  const theme = useFolio(state => state.theme);
  const toggleTheme = useFolio(state => state.toggleTheme);
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [documentIdentity, setDocumentIdentity] = useState<{ id: string; name: string }>();
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);
  if (!user) return null;
  const active = pathname.startsWith('/document/') ? '/documents' : pathname;
  const documentName = documentIdentity?.id === pathname.split('/')[2] && active === '/documents'
    ? documentIdentity?.name : undefined;
  const links = (items: typeof primary) => items.map(({ path, label, icon: Icon }) =>
    <Link key={path} to={path} className={active === path ? 'active' : undefined} aria-current={active === path ? 'page' : undefined}>
      <Icon size={18} aria-hidden />{label}
    </Link>);
  return <div className="app-shell">
    <aside id="sidebar" className={'sidebar' + (menuOpen ? ' open' : '')}>
      <Brand />
      <div className="workspace-label"><span className="workspace-mark">F</span><span><strong>My workspace</strong><small>Personal workspace</small></span></div>
      <div className="nav-heading">Workspace</div><nav aria-label="Workspace">{links(primary)}</nav>
      <div className="nav-heading">Preferences</div><nav aria-label="Preferences">{links(user.role === 'admin' ? [...preferences, admin] : preferences)}</nav>
      <div className="sidebar-account"><Link to="/settings"><Avatar name={user.name} /><span><strong>{user.name}</strong><small>{user.email}</small></span></Link></div>
    </aside>
    <div className="main-shell"><header className="topbar">
      <button className="icon-button mobile-menu" aria-controls="sidebar" aria-label="Menu" aria-expanded={menuOpen}
        onClick={() => setMenuOpen(value => !value)}><Menu size={18} aria-hidden /></button>
      <div className="crumb">{documentName ? <>
        <Link to="/documents">Documents</Link><ChevronRight size={13} aria-hidden /><strong title={documentName}>{documentName}</strong>
      </> : <>Folio <span>/</span> {[...primary, ...preferences, admin].find(item => item.path === active)?.label || 'Document intelligence'}</>}</div>
      <div className="top-actions">
        <Link className="icon-button" to="/notifications" aria-label="Notifications"><Bell size={18} /></Link>
        <Link className="icon-button" to="/settings" aria-label="Settings"><Settings size={18} /></Link>
        <button className="icon-button" aria-label="Toggle color theme" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
        <Link className="top-avatar" to="/settings" aria-label="Account settings"><Avatar name={user.name} /></Link>
      </div>
    </header><main id="main" className="content"><Outlet context={setDocumentIdentity} /></main></div>
  </div>;
}

export function PublicLayout({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return <div className="public"><header className="public-header"><Brand />{actions && <div className="actions">{actions}</div>}</header>{children}</div>;
}
