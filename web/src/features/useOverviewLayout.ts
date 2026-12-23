import { useRef, useState } from 'react';
import { EMPTY_LAYOUT, type OverviewLayout } from '../../../shared/overview.ts';
import { put, useQuery } from '../api.ts';
import { registry } from './index.ts';
import { resolveLayout, toLayout, type PlacedWidget } from './layout.ts';

/** Every widget in Overview order with its on/off state and place, and a way to save a new arrangement. */
export function useOverviewLayout() {
  const { data, loading, reload } = useQuery<OverviewLayout>('/overview/layout');
  // What's been arranged but not yet saved and read back, so a change shows straight away.
  const [draft, setDraft] = useState<PlacedWidget[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const save = async (next: PlacedWidget[]) => {
    const mine = ++latest.current;
    setDraft(next);
    setError(null);
    // One at a time, so quick changes in a row can't reach the server out of order.
    const request = saving.current.then(() => put('/overview/layout', toLayout(next, data)));
    saving.current = request.catch(() => {});
    try {
      await request;
      if (mine === latest.current) await reload();
    } catch (err) {
      if (mine === latest.current) setError(err instanceof Error ? err.message : String(err));
    }
    // A later change is still on its way: keep showing that one.
    if (mine === latest.current) setDraft(null);
  };

  return {
    placed: draft ?? resolveLayout(registry.widgets, data ?? EMPTY_LAYOUT),
    /** The family's own arrangement is here. Until then `placed` is the default one, which must not be saved over theirs. */
    ready: Boolean(data),
    loading: loading && !data,
    error,
    save,
  };
}
