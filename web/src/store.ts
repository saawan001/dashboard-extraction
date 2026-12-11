import { create } from 'zustand';
import { api, uploadDocument } from './api';
import type { AuthConfig, ChatMessage, DocumentRecord, Profile } from './types';

interface Notice { id: string; message: string; error: boolean }
type Theme = 'light' | 'dark';
type Upload = { id: string; file: File; progress: number; status: 'queued' | 'uploading' | 'done' | 'failed'; result?: DocumentRecord; error?: string };

interface FolioState {
  user: Profile | null;
  config: AuthConfig;
  ready: boolean;
  theme: Theme;
  notices: Notice[];
  chats: Record<string, ChatMessage[]>;
  uploads: Upload[];
  initialize: () => Promise<void>;
  setUser: (user: Profile | null) => void;
  toggleTheme: () => void;
  notify: (message: string, error?: boolean) => void;
  pushChat: (id: string, message: ChatMessage) => void;
  enqueue: (files: File[]) => void;
  retryUpload: (id: string) => void;
}

let initialization: Promise<void> | undefined;

export const useFolio = create<FolioState>((set, get) => ({
  user: null,
  config: { email: false, google: false, development_links: false },
  ready: false,
  theme: localStorage.getItem('folio-theme') === 'dark' ? 'dark' : 'light',
  notices: [],
  chats: {},
  uploads: [],
  initialize: () => initialization ??= (async () => {
    const [session, config] = await Promise.allSettled([api<Profile | null>('/auth/session'), api<AuthConfig>('/auth/config')]);
    set({
      ready: true,
      user: session.status === 'fulfilled' ? session.value : null,
      config: config.status === 'fulfilled' ? config.value : get().config,
    });
  })(),
  setUser: user => set(user ? { user } : { user, chats: {}, uploads: [] }),
  toggleTheme: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('folio-theme', theme);
    set({ theme });
  },
  notify: (message, error = false) => {
    const id = crypto.randomUUID();
    set(state => ({ notices: [...state.notices, { id, message, error }] }));
    window.setTimeout(() => set(state => ({ notices: state.notices.filter(item => item.id !== id) })), 6500);
  },
  pushChat: (id, message) => set(state => ({
    chats: { ...state.chats, [id]: [...(state.chats[id] || []), message] },
  })),
  enqueue: files => {
    set(state => ({
      uploads: [...state.uploads, ...files.map((file): Upload => ({
        id: crypto.randomUUID(), file, progress: 0,
        status: !file.size || file.size > 25 * 1024 * 1024 ? 'failed' : 'queued',
        error: !file.size ? 'The file is empty.' : file.size > 25 * 1024 * 1024 ? 'File exceeds 25 MB.' : undefined,
      }))],
    }));
    drainUploads();
  },
  retryUpload: id => {
    patchUpload(id, { status: 'queued', progress: 0, error: undefined });
    drainUploads();
  },
}));

function patchUpload(id: string, change: Partial<Upload>) {
  useFolio.setState(state => ({
    uploads: state.uploads.map(item => item.id === id ? { ...item, ...change } : item),
  }));
}

function drainUploads() {
  const { uploads } = useFolio.getState();
  const slots = 3 - uploads.filter(item => item.status === 'uploading').length;
  for (const job of uploads.filter(item => item.status === 'queued').slice(0, slots)) {
    patchUpload(job.id, { status: 'uploading' });
    void uploadDocument(job.file, progress => patchUpload(job.id, { progress })).then(
      result => patchUpload(job.id, { result, status: 'done', progress: 100 }),
      (error: Error) => patchUpload(job.id, { status: 'failed', error: error.message }),
    ).finally(drainUploads);
  }
}
