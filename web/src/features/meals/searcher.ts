import { useCallback, useEffect, useRef, useState } from 'react';
import type { RecipeOption, SearchAvailability, SearchJob } from '../../../../shared/mealSearch.ts';
import { api, ApiError, post, useQuery } from '../../api.ts';

const POLL_MS = 2000;

/**
 * Polls a search job until it's done, passing each `working` status on. Returns the options, or null if
 * `cancelled()` turns true first (the tab closed). A failed search throws with its message.
 */
export async function runSearch(
  first: SearchJob,
  poll: (id: string) => Promise<SearchJob>,
  onStatus: (status: string) => void,
  { cancelled = () => false, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) }: { cancelled?: () => boolean; wait?: (ms: number) => Promise<void> } = {},
): Promise<RecipeOption[] | null> {
  let job = first;
  while (job.state === 'working') {
    if (cancelled()) return null;
    onStatus(job.status);
    await wait(POLL_MS);
    if (cancelled()) return null;
    job = await poll(job.id);
  }
  if (job.state === 'failed') throw new Error(job.error);
  return cancelled() ? null : job.options;
}

const pollJob = (id: string) => api<SearchJob>(`/meals/search/${id}`);

// The last search, so leaving the Catalogue tab and coming back picks it up again (the server keeps it a while).
let last: { query: string; id: string } | null = null;

/** False once the server says its AI can't search the web. */
export const useCanSearch = () => useQuery<SearchAvailability>('/meals/search').data?.available !== false;

/** Search state for the Catalogue tab: `status` while the AI works, then `options` (or `error`). */
export function useRecipeSearch() {
  const [query, setQuery] = useState(last?.query ?? '');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<RecipeOption[] | null>(null);
  // Bumped by each search, Clear and unmount, so an older search stops quietly.
  const run = useRef(0);

  const follow = useCallback(async (first: Promise<SearchJob>, resumed = false) => {
    const mine = ++run.current;
    const stale = () => run.current !== mine;
    setError(null);
    setOptions(null);
    setStatus(resumed ? 'Checking on your search…' : 'Starting the search…');
    try {
      const job = await first;
      if (last && !stale()) last.id = job.id;
      const found = await runSearch(job, pollJob, setStatus, { cancelled: stale });
      if (found) setOptions(found);
    } catch (err) {
      if (stale()) return;
      // A search from earlier that the server has dropped: just start fresh.
      if (resumed && err instanceof ApiError && err.status === 404) last = null;
      else setError(err instanceof Error ? err.message : 'Could not search for recipes.');
    } finally {
      if (!stale()) setStatus(null);
    }
  }, []);

  useEffect(() => {
    if (last?.id) void follow(pollJob(last.id), true);
    return () => {
      run.current++;
    };
  }, [follow]);

  const search = useCallback(
    (text: string) => {
      const q = text.trim();
      if (!q) return;
      last = { query: q, id: '' };
      void follow(post<SearchJob>('/meals/search', { query: q }));
    },
    [follow],
  );

  const clear = useCallback(() => {
    run.current++;
    last = null;
    setQuery('');
    setStatus(null);
    setOptions(null);
    setError(null);
  }, []);

  return { query, setQuery, status, error, options, search, clear };
}
