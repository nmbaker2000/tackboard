import { format } from 'date-fns';
import type { CalendarStatus } from '../../../../shared/calendar.ts';

const WARN_MS = 2 * 86_400_000;

/** The message for every screen when Google has stopped, or is about to stop, accepting the sign-in. */
export function connectionNotice(status: CalendarStatus | undefined, now: Date): string | null {
  if (status?.source !== 'google') return null;
  if (status.needsReconnect) return 'Calendar disconnected · reconnect';
  const left = status.expiresAt ? Date.parse(status.expiresAt) - now.getTime() : Infinity;
  if (left > WARN_MS) return null;
  return left > 0 ? `Calendar disconnects ${format(new Date(status.expiresAt!), 'EEEE')}` : null;
}
