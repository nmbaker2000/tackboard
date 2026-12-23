import { addDays, startOfDay } from 'date-fns';
import type { CalEvent } from '../../../../shared/calendar.ts';
import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import type { PlannedMeal } from '../../../../shared/meals.ts';
import { eventStart, eventsOnDay, ymd } from '../../dates.ts';

export type UpcomingDay = { day: Date; events: CalEvent[]; chores: ChoreOccurrence[]; dinner?: PlannedMeal };

/** Timed chores in due order, then the ones for any time. */
const byDueTime = (a: ChoreOccurrence, b: ChoreOccurrence) => (a.dueTime ?? '99:99').localeCompare(b.dueTime ?? '99:99');

/**
 * The next events after today, grouped by day, skipping empty days. Multi-day events show once, on the
 * first day they're listed. Tomorrow's chores follow tomorrow's events (overdue ones are on the Today
 * panel already). A day with a planned dinner is listed even if that's all it has. Stops after `limit`
 * events and chores (finishing the day it's on); dinners don't count.
 */
export function upcoming(
  events: CalEvent[],
  now: Date,
  days = 14,
  limit = 8,
  tomorrowChores: ChoreOccurrence[] = [],
  dinners: PlannedMeal[] = [],
): { days: UpcomingDay[]; more: boolean } {
  const today = startOfDay(now);
  const tomorrow = ymd(addDays(today, 1));
  const dinnerOn = new Map(dinners.map((m) => [m.date, m]));
  const seen = new Set<string>();
  const result: UpcomingDay[] = [];
  let count = 0;
  for (let i = 1; i <= days; i++) {
    const day = addDays(today, i);
    const list = eventsOnDay(events, day).filter((e) => {
      const key = `${e.calendarId}:${e.id}`;
      // Something that started before today is already on the Today panel.
      if (seen.has(key) || eventStart(e) < addDays(today, 1)) return false;
      seen.add(key);
      return true;
    });
    const chores = i === 1 ? tomorrowChores.filter((o) => !o.overdue && o.date === tomorrow).sort(byDueTime) : [];
    const dinner = dinnerOn.get(ymd(day));
    if (!list.length && !chores.length && !dinner) continue;
    if (count >= limit) return { days: result, more: true };
    result.push({ day, events: list, chores, ...(dinner ? { dinner } : {}) });
    count += list.length + chores.length;
  }
  return { days: result, more: false };
}
