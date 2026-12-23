import {
  addDays,
  addMinutes,
  differenceInCalendarDays,
  format,
  isSameDay,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import type { CalEvent } from '../../shared/calendar.ts';
import { WEEK_STARTS_ON, parseYmd, ymd } from '../../shared/dates.ts';

export { WEEK_STARTS_ON, parseYmd, ymd };

/** ISO string with the local offset, e.g. 2026-10-15T10:00:00-05:00 (what Google expects for local times). */
export function toLocalIso(d: Date) {
  return format(d, "yyyy-MM-dd'T'HH:mm:ssxxx");
}

export function eventStart(e: CalEvent) {
  return e.allDay ? parseYmd(e.start) : new Date(e.start);
}

export function eventEnd(e: CalEvent) {
  return e.allDay ? parseYmd(e.end) : new Date(e.end);
}

/** Does the event touch this calendar day? (All-day ends are exclusive.) */
export function isOnDay(e: CalEvent, day: Date) {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  const s = eventStart(e);
  const en = eventEnd(e);
  // A zero-length timed event still belongs to its day.
  return s < dayEnd && (en > dayStart || (+en === +s && s >= dayStart));
}

export function eventsOnDay(events: CalEvent[], day: Date) {
  return events.filter((e) => isOnDay(e, day));
}

export function weekDays(anchor: Date) {
  const start = startOfWeek(anchor, { weekStartsOn: WEEK_STARTS_ON });
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The 5 or 6 weeks of days a month view shows, starting on the week containing the 1st. */
export function monthGrid(anchor: Date) {
  const first = startOfMonth(anchor);
  const start = startOfWeek(first, { weekStartsOn: WEEK_STARTS_ON });
  const weeks: Date[][] = [];
  for (let d = start; weeks.length < 6; ) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(d, i));
    if (weeks.length >= 4 && week[0].getMonth() !== first.getMonth()) break;
    weeks.push(week);
    d = addDays(d, 7);
  }
  return weeks;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
export const formatTime = (d: Date) => timeFmt.format(d).replace(':00', '').replace(' ', ' ');

/** "All day", "All day · 3 days", "2–3:30 PM", "Starts 9 PM", … as seen from a given day. */
export function describeTime(e: CalEvent, day?: Date) {
  const s = eventStart(e);
  const en = eventEnd(e);
  if (e.allDay) {
    const days = differenceInCalendarDays(en, s);
    return days > 1 ? `All day · ${days} days` : 'All day';
  }
  if (day && !isSameDay(s, day)) {
    return isSameDay(en, day) || +en === +addDays(startOfDay(day), 1) ? `Until ${formatTime(en)}` : 'All day';
  }
  if (+en === +s) return formatTime(s);
  if (!isSameDay(s, addMinutes(en, -1))) return `Starts ${formatTime(s)}`;
  return `${formatTime(s)} – ${formatTime(en)}`;
}

export function isPast(e: CalEvent, now: Date) {
  return eventEnd(e) <= now;
}

export function isHappening(e: CalEvent, now: Date) {
  return !e.allDay && eventStart(e) <= now && eventEnd(e) > now;
}
