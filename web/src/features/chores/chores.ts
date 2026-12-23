import { format, isToday, isYesterday } from 'date-fns';
import { useState } from 'react';
import type { Chore, ChoreOccurrence, OccurrencesResponse, Schedule } from '../../../../shared/chores.ts';
import { del, invalidateAll, put, useQuery } from '../../api.ts';
import { formatTime, parseYmd, ymd } from '../../dates.ts';

const CHORE_POLL_MS = 60_000;

/** Occurrences from `start` (inclusive) to `end` (exclusive day), plus overdue ones. */
export function useChoreOccurrences(start: Date, end: Date) {
  const q = useQuery<OccurrencesResponse>(`/chores/occurrences?start=${ymd(start)}&end=${ymd(end)}`, CHORE_POLL_MS);
  return { ...q, occurrences: q.data?.occurrences ?? [] };
}

export function useChores() {
  const q = useQuery<Chore[]>('/chores', CHORE_POLL_MS);
  return { ...q, chores: q.data ?? [] };
}

export const occurrenceKey = (o: ChoreOccurrence) => `${o.choreId}:${o.date}`;

/** Tick off / un-tick an occurrence, tracking which ones are in flight so their buttons can't double-fire. */
export function useCompleteChore() {
  const [busy, setBusy] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);

  const run = async (o: ChoreOccurrence, action: () => Promise<unknown>) => {
    const key = occurrenceKey(o);
    setBusy((b) => new Set(b).add(key));
    setError(null);
    try {
      await action();
      invalidateAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the chore.');
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(key);
        return next;
      });
    }
  };

  return {
    busy: (o: ChoreOccurrence) => busy.has(occurrenceKey(o)),
    error,
    complete: (o: ChoreOccurrence, personId?: string) => run(o, () => put(`/chores/${o.choreId}/completions/${o.date}`, personId ? { personId } : {})),
    undo: (o: ChoreOccurrence) => run(o, () => del(`/chores/${o.choreId}/completions/${o.date}`)),
  };
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** "Every day", "Every 2 weeks on Mon, Thu", "Monthly on the 15th", "Once on Oct 20". */
export function describeSchedule(s: Schedule) {
  if (s.kind === 'once') return `Once on ${format(parseYmd(s.date), 'EEE, MMM d')}`;
  const start = parseYmd(s.start);
  const every = (unit: string, plain: string) => (s.every === 1 ? plain : `Every ${s.every} ${unit}s`);
  if (s.unit === 'day') return every('day', 'Every day');
  if (s.unit === 'week') {
    const days = (s.weekdays?.length ? s.weekdays : [start.getDay()]).map((d) => WEEKDAY_SHORT[d]).join(', ');
    return `${every('week', 'Weekly')} on ${days}`;
  }
  return `${every('month', 'Monthly')} on the ${ordinal(start.getDate())}`;
}

/** 'HH:mm' → "7 PM". */
export function formatDueTime(t: string) {
  const [h, m] = t.split(':').map(Number);
  return formatTime(new Date(2000, 0, 1, h, m));
}

export function describeOverdueDay(date: string) {
  const d = parseYmd(date);
  if (isYesterday(d)) return 'Yesterday';
  if (isToday(d)) return 'Today';
  return format(d, 'EEE, MMM d');
}

/** Past its due time today (and not done). */
export function isLate(o: ChoreOccurrence, now: Date) {
  if (o.done || !o.dueTime || o.date !== ymd(now)) return false;
  return o.dueTime < format(now, 'HH:mm');
}
