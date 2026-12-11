import { useCallback, useEffect, useRef, useState } from 'react';
import type { DocumentRecord } from './types';

interface RequestOptions {
  method?: string;
  data?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function api<T>(path: string, { method = 'GET', data, headers, signal }: RequestOptions = {}): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    signal,
    headers: {
      'X-Folio-Client': '1',
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (response.status === 204) return undefined as T;
  if (response.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new Event('folio-session-expired'));
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof result.detail === 'string' ? result.detail :
      Array.isArray(result.detail) ? result.detail.map((issue: { msg: string }) => issue.msg).join(' ') : '';
    throw new ApiError(detail || 'Folio could not complete this request.', response.status);
  }
  return result as T;
}

export function documentPath(id: string) {
  return '/documents/' + encodeURIComponent(id);
}

type RequestState<T> = { data?: T; error?: Error; pending: boolean };

export function useRequest<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>) {
  const loadRef = useRef(load);
  loadRef.current = load;
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<RequestState<T> & { key: string | null }>({ key, pending: key !== null });
  const reload = useCallback(() => setVersion(value => value + 1), []);

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    setResult(previous => ({ key, pending: true, data: previous.key === key ? previous.data : undefined }));
    loadRef.current(controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ key, data, pending: false });
    }, (error: Error) => {
      if (!controller.signal.aborted) setResult({ key, error, pending: false });
    });
    return () => controller.abort();
  }, [key, version]);

  const value: RequestState<T> = result.key === key ? result : { pending: key !== null };
  return { ...value, reload };
}

export function uploadDocument(file: File, onProgress: (percentage: number) => void): Promise<DocumentRecord> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents');
    xhr.timeout = 180_000;
    xhr.setRequestHeader('X-Folio-Client', '1');
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100));
    };
    xhr.onload = () => {
      try {
        const result = JSON.parse(xhr.responseText);
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new ApiError(typeof result.detail === 'string' ? result.detail : 'Upload failed.', xhr.status));
          return;
        }
        resolve(result);
      } catch {
        reject(new Error('Folio returned an unreadable upload response.'));
      }
    };
    xhr.onerror = xhr.ontimeout = () => reject(new Error('Upload interrupted. Try the file again.'));
    const data = new FormData();
    data.append('file', file);
    xhr.send(data);
  });
}
