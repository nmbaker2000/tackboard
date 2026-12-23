import { useEffect, useRef, useState } from 'react';

type Health = { ok: boolean; version: { commit: string; describe: string }; startedAt: string };

export type ServerStatus =
  | { state: 'connecting' }
  | { state: 'online'; health: Health }
  | { state: 'offline'; since: Date; lastHealth?: Health };

const POLL_MS = 30_000;

/**
 * Polls /api/health. When the server comes back with a different commit
 * (a deploy or rollback happened), reload so the fridge picks up the new app.
 */
export function useServerStatus(): ServerStatus {
  const [status, setStatus] = useState<ServerStatus>({ state: 'connecting' });
  const firstCommit = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        const health = (await res.json()) as Health;
        if (cancelled) return;
        firstCommit.current ??= health.version.commit;
        if (health.version.commit !== firstCommit.current) {
          location.reload();
          return;
        }
        setStatus({ state: 'online', health });
      } catch {
        if (cancelled) return;
        setStatus((prev) =>
          prev.state === 'offline'
            ? prev
            : { state: 'offline', since: new Date(), lastHealth: prev.state === 'online' ? prev.health : undefined },
        );
      }
    };
    check();
    const id = setInterval(check, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return status;
}
