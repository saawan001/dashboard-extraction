import { FileText, Menu, Moon, Plus, Sun, Trash2, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { EditableDashboard } from './editable-dashboard';
import type { DocumentDetail } from './types';

interface SavedDocSummary {
  id: string;
  filename: string;
  extension: string;
  size: number;
  created: number;
  updated: number;
  title: string;
  category: string;
}

function formatBytes(size: number) {
  return size >= 1048576 ? (size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(size / 1024)) + ' KB';
}

function formatDate(ts: number) {
  return new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getInitialDocId() {
  const hash = window.location.hash;
  const match = hash.match(/^#\/doc\/([^/?#]+)/);
  if (match) return decodeURIComponent(match[1]);
  return window.localStorage.getItem('folio-active-doc') || '';
}

function persistActiveDocId(id: string | null) {
  if (id) {
    window.localStorage.setItem('folio-active-doc', id);
    window.location.hash = '#/doc/' + encodeURIComponent(id);
  } else {
    window.localStorage.removeItem('folio-active-doc');
    window.location.hash = '#/';
  }
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = window.localStorage.getItem('folio-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState<{ name: string; size: number } | null>(null);
  const [loadingId, setLoadingId] = useState('');
  const [error, setError] = useState('');
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [restoring, setRestoring] = useState(() => !!getInitialDocId());
  const [savedList, setSavedList] = useState<SavedDocSummary[]>([]);
  const [resetKey, setResetKey] = useState(0);

  const loadSaved = useCallback(async () => {
    try {
      const response = await fetch('/api/public/documents');
      if (response.ok) {
        setSavedList(await response.json());
      }
    } catch {
      // Ignore transient network errors when listing saved docs
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('folio-theme', theme);
  }, [theme]);

  useEffect(() => {
    loadSaved();
    const initialId = getInitialDocId();
    if (!initialId) return;
    fetch('/api/public/documents/' + encodeURIComponent(initialId))
      .then(res => (res.ok ? res.json() : null))
      .then(payload => {
        if (payload) {
          setDoc(payload as DocumentDetail);
        } else {
          persistActiveDocId(null);
        }
      })
      .catch(() => {})
      .finally(() => setRestoring(false));
  }, [loadSaved]);

  async function handleFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError('');
    setUploading({ name: file.name, size: file.size });
    const body = new FormData();
    body.append('file', file);
    try {
      const response = await fetch('/api/public/analyze', {
        method: 'POST',
        headers: { 'X-Folio-Client': '1' },
        body,
      });
      const text = await response.text();
      let payload: unknown = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        payload = null;
      }
      if (!response.ok) {
        const msg = (payload as { detail?: string } | null)?.detail || response.statusText || 'Unable to analyze document.';
        throw new Error(msg);
      }
      const loaded = payload as DocumentDetail;
      setDoc(loaded);
      persistActiveDocId(loaded.id);
      setResetKey(0);
      setSidebarOpen(false);
      loadSaved();
    } catch (err) {
      setError((err as Error).message || 'Upload failed. Please try again.');
    } finally {
      setUploading(null);
    }
  }

  async function openSaved(id: string) {
    setError('');
    setLoadingId(id);
    try {
      const response = await fetch('/api/public/documents/' + encodeURIComponent(id));
      if (!response.ok) throw new Error('Could not open saved document.');
      const payload = (await response.json()) as DocumentDetail;
      setDoc(payload);
      persistActiveDocId(payload.id);
      setResetKey(0);
      setSidebarOpen(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingId('');
    }
  }

  async function saveChanges(updated: DocumentDetail) {
    const response = await fetch('/api/public/documents/' + encodeURIComponent(updated.id), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Folio-Client': '1' },
      body: JSON.stringify({ extraction: updated.extraction, dashboard: updated.dashboard }),
    });
    if (!response.ok) throw new Error('Unable to save changes.');
    setDoc(updated);
    loadSaved();
  }

  async function deleteSaved(id: string, title: string) {
    if (!window.confirm(`Delete "${title}" and its saved dashboard?`)) return;
    setError('');
    try {
      const response = await fetch('/api/public/documents/' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: { 'X-Folio-Client': '1' },
      });
      if (!response.ok) throw new Error('Unable to delete document.');
      if (doc?.id === id) {
        setDoc(null);
        persistActiveDocId(null);
      }
      setSavedList(prev => prev.filter(item => item.id !== id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return <div className="single-app">
    <header className="single-topbar">
      <div className="single-topbar-inner">
        <div className="single-topbar-left">
          <button type="button" className="icon-button sidebar-toggle" aria-label="Toggle saved documents"
            aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(v => !v)}>
            {sidebarOpen ? <X size={17} /> : <Menu size={17} />}
          </button>
          <a href="#/" className="brand" onClick={e => { e.preventDefault(); setDoc(null); persistActiveDocId(null); setError(''); }}>
            <span className="brand-icon" aria-hidden><FileText size={18} /></span>
            <span>Folio<span className="brand-dot">.</span></span>
          </a>
        </div>
        <div className="single-topbar-actions">
          {doc && <button type="button" className="button primary" onClick={() => { setDoc(null); persistActiveDocId(null); setError(''); }}>
            <Upload size={16} aria-hidden /> Upload another PDF
          </button>}
          <button type="button" className="icon-button" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}>
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </div>
    </header>

    <div className="single-workspace">
      <aside className={'saved-sidebar' + (sidebarOpen ? ' is-open' : '')} aria-label="Saved documents sidebar">
        <div className="saved-sidebar-top">
          <button type="button" className="button primary saved-new-btn" onClick={() => { setDoc(null); persistActiveDocId(null); setError(''); setSidebarOpen(false); }}>
            <Plus size={16} aria-hidden /> Upload new PDF
          </button>
        </div>
        <div className="saved-sidebar-head">
          <span>Saved documents</span>
          <strong>{savedList.length}</strong>
        </div>
        <div className="saved-sidebar-list">
          {savedList.length === 0 ? <p className="saved-sidebar-empty">
            Uploaded PDFs and edited dashboards will appear here automatically.
          </p> : savedList.map(item => <div key={item.id} className={'saved-sidebar-item' + (doc?.id === item.id ? ' is-active' : '')}>
            <button type="button" className="saved-sidebar-link" disabled={loadingId === item.id} onClick={() => openSaved(item.id)}>
              <span className="saved-doc-badge">{item.category}</span>
              <strong>{item.title}</strong>
              <small>{item.filename} · {formatDate(item.updated)}</small>
            </button>
            <button type="button" className="mini-icon-btn saved-sidebar-del" aria-label={'Delete ' + item.title}
              title="Delete saved document" onClick={() => deleteSaved(item.id, item.title)}>
              <Trash2 size={14} />
            </button>
          </div>)}
        </div>
      </aside>

      <main className="single-main">
        {restoring ? <section className="upload-stage" aria-label="Restoring saved dashboard">
          <div className="single-drop-zone is-busy">
            <div className="upload-spinner" role="status" aria-label="Restoring dashboard" />
            <h2>Loading saved dashboard…</h2>
          </div>
        </section> : !doc ? <section className="upload-stage" aria-label="Upload PDF document">
          <div className="upload-stage-copy">
            <span className="eyebrow">Document intelligence</span>
            <h1>Upload a PDF. Get an editable dashboard.</h1>
            <p>Drop any partnership roadmap, certification report, financial statement, or project document to automatically extract structured data and build a live, editable dashboard.</p>
          </div>

          <div className={'single-drop-zone' + (drag ? ' is-drag' : '') + (uploading ? ' is-busy' : '')}
            onDragOver={e => { e.preventDefault(); if (!uploading) setDrag(true); }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
            onDrop={e => {
              e.preventDefault();
              setDrag(false);
              if (!uploading) handleFiles(Array.from(e.dataTransfer.files));
            }}>
            <span className="upload-stage-icon" aria-hidden><Upload size={26} /></span>
            {uploading ? <>
              <h2>Analyzing {uploading.name}</h2>
              <p>{formatBytes(uploading.size)} · Extracting text, tables, milestones, and metrics…</p>
              <div className="upload-spinner" role="status" aria-label="Analyzing document" />
            </> : <>
              <h2>Drag and drop your PDF here</h2>
              <p>Supports PDF documents (up to 25 MB) · Automatically saved in the sidebar</p>
              <label className="button primary picker">
                <Plus size={17} aria-hidden /> Choose PDF file
                <input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.jpg,.jpeg,.png"
                  aria-label="Choose PDF file"
                  onChange={e => {
                    const files = Array.from(e.currentTarget.files || []);
                    e.currentTarget.value = '';
                    handleFiles(files);
                  }} />
              </label>
            </>}
          </div>

          {error && <div className="upload-error" role="alert">{error}</div>}
        </section> : (
          <EditableDashboard
            key={doc.id + ':' + resetKey}
            initialDoc={doc}
            onReset={() => setResetKey(k => k + 1)}
            onSave={saveChanges}
            onDelete={() => deleteSaved(doc.id, doc.extraction?.title || doc.filename)}
          />
        )}
      </main>
    </div>
  </div>;
}
