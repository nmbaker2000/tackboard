import { differenceInMinutes, startOfDay } from 'date-fns';
import type { CalEvent } from '../../../../shared/calendar.ts';
import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { eventStart, eventsOnDay, isPast, ymd } from '../../dates.ts';

export type TodayItem = { kind: 'event'; event: CalEvent } | { kind: 'chore'; chore: ChoreOccurrence };

export type TodayPlan = {
  /** Missed chores from earlier days. */
  overdue: ChoreOccurrence[];
  /** All-day events, then timed events and timed chores in time order. */
  scheduled: TodayItem[];
  /** Chores with no due time: to-do first, done last. */
  anytime: ChoreOccurrence[];
  /** Events not yet over plus chores not yet done. */
  left: number;
  empty: boolean;
};

/** Minutes after midnight, for ordering events and chores together. All-day events go first. */
function minutesInto(item: TodayItem, day: Date) {
  if (item.kind === 'chore') {
    const [h, m] = item.chore.dueTime!.split(':').map(Number);
    return h * 60 + m;
  }
  if (item.event.allDay) return -1;
  return Math.max(0, differenceInMinutes(eventStart(item.event), day));
}

/** Today's events and chores as one list. */
export function planToday(events: CalEvent[], occurrences: ChoreOccurrence[], now: Date): TodayPlan {
  const day = startOfDay(now);
  const todays = eventsOnDay(events, day);
  const overdue = occurrences.filter((o) => o.overdue && !o.done);
  const chores = occurrences.filter((o) => !o.overdue && o.date === ymd(day));

  const scheduled: TodayItem[] = [
    ...todays.map((event) => ({ kind: 'event' as const, event })),
    ...chores.filter((c) => c.dueTime).map((chore) => ({ kind: 'chore' as const, chore })),
  ];
  // Stable sort: at the same minute, events stay ahead of chores.
  scheduled.sort((a, b) => minutesInto(a, day) - minutesInto(b, day));

  const anytime = chores.filter((c) => !c.dueTime).sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)));
  const left = todays.filter((e) => !isPast(e, now)).length + overdue.length + chores.filter((c) => !c.done).length;

  return { overdue, scheduled, anytime, left, empty: todays.length + chores.length + overdue.length === 0 };
}
