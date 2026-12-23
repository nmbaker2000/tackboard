import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init.body ? { 'content-type': 'application/json', ...init.headers } : init.headers,
    cache: 'no-store',
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((body as { error?: string }).error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

export const post = <T>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body: JSON.stringify(body) });
export const del = (path: string) => api<void>(path, { method: 'DELETE' });

// Last good responses, so the fridge still shows something after a reload while the server is down.
// The app's first name was Skylight. Saved keys keep it (here, theme.ts and others), so nobody loses their settings.
const CACHE_PREFIX = 'skylight.cache:';
function readCache<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}
function writeCache(key: string, value: unknown) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: not important */
  }
}

// Mutations anywhere in the app ask every query to refetch.
const listeners = new Set<() => void>();
export function invalidateAll() {
  listeners.forEach((l) => l());
}

export type Query<T> = {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  /** True when showing cached data because the latest fetch failed. */
  offline: boolean;
  reload: () => Promise<void>;
};

const DEFAULT_POLL_MS = 5 * 60_000;

/** GET a path, poll it, refetch when the app becomes visible or after any mutation. */
export function useQuery<T>(path: string | null, pollMs = DEFAULT_POLL_MS): Query<T> {
  const [state, setState] = useState<Omit<Query<T>, 'reload'>>(() => ({
    data: path ? readCache<T>(path) : undefined,
    error: null,
    loading: Boolean(path),
    offline: false,
  }));
  const current = useRef(path);
  current.current = path;

  const load = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api<T>(path);
      if (current.current !== path) return;
      writeCache(path, data);
      setState({ data, error: null, loading: false, offline: false });
    } catch (err) {
      if (current.current !== path) return;
      const offline = !(err instanceof ApiError);
      setState((s) => ({ ...s, error: err instanceof Error ? err.message : String(err), loading: false, offline }));
    }
  }, [path]);

  useEffect(() => {
    if (!path) return;
    setState((s) => ({ ...s, data: readCache<T>(path), loading: true }));
    load();
    const id = setInterval(load, pollMs);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    listeners.add(load);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      listeners.delete(load);
    };
  }, [path, pollMs, load]);

  return { ...state, reload: load };
}
