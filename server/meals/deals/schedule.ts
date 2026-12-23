// When a store is due, in US Central time. Pure, so tests pass a clock.
// A store's adapter picks its rule in `due` (adapter.ts); `dueDaily` is there for any store checked once a day.
// A run missed while the computer was off happens on the next hourly tick.
import type { DealFetchOutcome } from '../../../shared/deals.ts';

const ZONE = 'America/Chicago';

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Central wall-clock parts of an instant. */
export function centralParts(d: Date) {
  const parts = Object.fromEntries(formatter.formatToParts(d).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24, weekday: WEEKDAYS.indexOf(parts.weekday) };
}

/** "2026-10-21T06": sortable Central wall-clock hour. */
const hourKey = (date: string, hour: number) => `${date}T${String(hour).padStart(2, '0')}`;
const centralHourKey = (d: Date) => {
  const p = centralParts(d);
  return hourKey(p.date, p.hour);
};
const addDays = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type FetchLog = { lastRunAt?: Date | null; outcome?: DealFetchOutcome | null };

/** Once a day from `hour`:00 Central: 'daily' when today's run hasn't happened yet. */
export function dueDaily(now: Date, log: FetchLog, hour: number): 'daily' | null {
  const p = centralParts(now);
  const day = p.hour < hour ? addDays(p.date, -1) : p.date;
  const last = log.lastRunAt ? centralHourKey(log.lastRunAt) : '';
  return last < hourKey(day, hour) ? 'daily' : null;
}
