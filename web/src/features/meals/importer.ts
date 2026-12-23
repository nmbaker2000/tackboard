import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImportedRecipe, ImportJob } from '../../../../shared/mealImport.ts';
import { api, post } from '../../api.ts';

const POLL_MS = 1500;

/**
 * Starts an import and polls its job until it's done, passing each `working` status on. Returns the draft,
 * or null if `cancelled()` turns true first (the sheet closed). A failed import throws with its message.
 */
export async function runImport(
  start: () => Promise<ImportJob>,
  poll: (id: string) => Promise<ImportJob>,
  onStatus: (status: string) => void,
  { cancelled = () => false, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) }: { cancelled?: () => boolean; wait?: (ms: number) => Promise<void> } = {},
): Promise<ImportedRecipe | null> {
  let job = await start();
  while (job.state === 'working') {
    if (cancelled()) return null;
    onStatus(job.status);
    await wait(POLL_MS);
    if (cancelled()) return null;
    job = await poll(job.id);
  }
  if (job.state === 'failed') throw new Error(job.error);
  return cancelled() ? null : job.draft;
}

const pollJob = (id: string) => api<ImportJob>(`/meals/import/${id}`);

/** Import state for a sheet: `status` while working (shown in place of the form), `error` after a failure. */
export function useImport() {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  /** POSTs to `path` (`/meals/import` or a recipe's `/reimport`) and resolves with the draft, or null. */
  const run = useCallback(async (path: string, body: unknown = {}) => {
    setError(null);
    setStatus('Loading the page…');
    try {
      return await runImport(() => post<ImportJob>(path, body), pollJob, setStatus, { cancelled: () => closed.current });
    } catch (err) {
      if (!closed.current) setError(err instanceof Error ? err.message : 'Could not import that link.');
      return null;
    } finally {
      if (!closed.current) setStatus(null);
    }
  }, []);

  return { status, error, run };
}

/** "allrecipes.com" from a link, for "Imported from …". */
export function hostOf(url?: string) {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
}
