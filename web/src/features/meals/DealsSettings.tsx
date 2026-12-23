import { useEffect, useState } from 'react';
import type { DealsStatusResponse, DealStoreStatus } from '../../../../shared/deals.ts';
import { dealsFooter, missingConfigText, useDealStores } from './deals.ts';
import { api, invalidateAll, put, useQuery } from '../../api.ts';
import { Group, Row, Switch } from '../../components/controls.tsx';

const IDLE_POLL_MS = 60_000;
const RUNNING_POLL_MS = 3_000;

/** "Wed 10/21, 6:02 AM". */
function when(iso?: string) {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function storeLine(s: DealStoreStatus, running: boolean) {
  if (running) return 'Fetching…';
  if (!s.lastRunAt) return 'Not fetched yet';
  const parts = [`Last fetch ${when(s.lastRunAt)}`];
  if (s.outcome === 'ok') parts.push(`${s.itemCount} deals`);
  if (s.outcome === 'unchanged') parts.push(`unchanged, ${s.itemCount} deals`);
  if (s.outcome === 'stale') parts.push('still last week’s ad');
  if ((s.outcome === 'error' || s.outcome === 'blocked') && s.lastOkAt) parts.push(`last good ${when(s.lastOkAt)}`);
  return parts.join(' · ');
}

/** Settings → Grocery deals: the on/off switch (off by default), each store's last fetch and error, and Fetch now. */
export function DealsSettings() {
  const [pollMs, setPollMs] = useState(IDLE_POLL_MS);
  const { data } = useQuery<DealsStatusResponse>('/meals/deals/status', pollMs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stores = useDealStores();
  const running = data?.running ?? [];
  // Poll quickly while a fetch runs, so the times and errors appear when it's done.
  useEffect(() => setPollMs(running.length ? RUNNING_POLL_MS : IDLE_POLL_MS), [running.length]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      invalidateAll();
    }
  };

  // Nothing to switch on until the fork has a store: say how to add one instead.
  if (stores && !stores.length) {
    return (
      <Group header="Grocery deals" footer={dealsFooter(stores)}>
        <Row label="Stores">
          <span className="muted">None yet</span>
        </Row>
      </Group>
    );
  }

  const enabled = data?.enabled ?? false;
  return (
    <Group
      header="Grocery deals"
      footer={
        error ? (
          <span className="danger-text">{error}</span>
        ) : (
          dealsFooter(stores)
        )
      }
    >
      <Row label="Fetch deals">
        <Switch on={enabled} onChange={(on) => run(() => put('/meals/deals/enabled', { enabled: on }))} label="Fetch grocery deals" disabled={busy || !data} />
      </Row>
      {enabled &&
        data?.stores.map((s) => {
          // A store whose details aren't in data/.env yet says what to add, instead of a fetch that can't work.
          const missing = missingConfigText(stores?.find((info) => info.id === s.store));
          return (
            <div key={s.store} className="row deals-store-row">
              <span className="row-label">{s.label}</span>
              <span className="deals-store-text">
                <span className="muted">{missing ? 'Not set up' : storeLine(s, running.includes(s.store))}</span>
                {missing ? <span className="muted">{missing}</span> : s.error && <span className={s.outcome === 'ok' || s.outcome === 'stale' ? 'muted' : 'danger-text'}>{s.error}</span>}
              </span>
            </div>
          );
        })}
      {enabled && (
        <button className="row-button" onClick={() => run(() => api('/meals/deals/fetch', { method: 'POST' }))} disabled={busy || running.length > 0}>
          {running.length ? 'Fetching…' : 'Fetch now'}
        </button>
      )}
    </Group>
  );
}
