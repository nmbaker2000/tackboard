import { addDays, addMonths, differenceInCalendarDays, differenceInCalendarMonths, differenceInCalendarWeeks, getDaysInMonth } from 'date-fns';
import type { RepeatUnit, Schedule } from '../../shared/chores.ts';
import { WEEK_STARTS_ON, parseYmd, ymd } from '../../shared/dates.ts';

export { parseYmd, ymd };

/** Largest "every N" per unit, so a year of look-back always finds the previous occurrence. */
export const MAX_EVERY: Record<RepeatUnit, number> = { day: 90, week: 52, month: 12 };
const LOOKBACK_DAYS = 400;

export const addDaysYmd = (s: string, n: number) => ymd(addDays(parseYmd(s), n));

/** Days the schedule falls on, from `from` (inclusive) to `to` (exclusive), in order. */
export function occurrencesBetween(schedule: Schedule, from: string, to: string): string[] {
  if (schedule.kind === 'once') return schedule.date >= from && schedule.date < to ? [schedule.date] : [];

  const { start, every, unit } = schedule;
  const anchor = parseYmd(start);
  const lo = parseYmd(from > start ? from : start);
  const hi = parseYmd(to);
  const out: string[] = [];

  if (unit === 'month') {
    // Same day of the month as the start, or the month's last day when it's shorter (31st → 30th, 28th/29th).
    const firstOfAnchor = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const skip = Math.max(0, differenceInCalendarMonths(lo, anchor) - 1);
    for (let k = skip - (skip % every); ; k += every) {
      const month = addMonths(firstOfAnchor, k);
      const d = new Date(month.getFullYear(), month.getMonth(), Math.min(anchor.getDate(), getDaysInMonth(month)));
      if (d >= hi) break;
      if (d >= lo) out.push(ymd(d));
    }
    return out;
  }

  const weekdays = unit === 'week' ? new Set(schedule.weekdays?.length ? schedule.weekdays : [anchor.getDay()]) : null;
  for (let d = lo; d < hi; d = addDays(d, 1)) {
    const hit = weekdays
      ? weekdays.has(d.getDay()) && differenceInCalendarWeeks(d, anchor, { weekStartsOn: WEEK_STARTS_ON }) % every === 0
      : differenceInCalendarDays(d, anchor) % every === 0;
    if (hit) out.push(ymd(d));
  }
  return out;
}

/** The latest occurrence before `date`, if there is one within the look-back window. */
export function lastBefore(schedule: Schedule, date: string): string | undefined {
  return occurrencesBetween(schedule, addDaysYmd(date, -LOOKBACK_DAYS), date).at(-1);
}

export function occursOn(schedule: Schedule, date: string) {
  return occurrencesBetween(schedule, date, addDaysYmd(date, 1)).length > 0;
}
