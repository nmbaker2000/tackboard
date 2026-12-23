import { randomUUID } from 'node:crypto';
import { addDays, format, set } from 'date-fns';
import type { CalendarInfo, NewEvent, Person } from '../../shared/calendar.ts';
import type { CalendarSource, SourceEvent } from './source.ts';

const day = (d: Date) => format(d, 'yyyy-MM-dd');
const at = (d: Date, hours: number, minutes = 0) => set(d, { hours, minutes, seconds: 0, milliseconds: 0 }).toISOString();

/**
 * Sample data shown until Google is connected, generated around "today" so every view has
 * something in it. Events added in demo mode live in memory until the server restarts.
 */
export class DemoSource implements CalendarSource {
  readonly kind = 'demo' as const;
  private added: SourceEvent[] = [];
  private deleted = new Set<string>();

  /** `people` is the household: each person gets a demo calendar (`demo-<id>`), so nothing here names anyone. */
  constructor(
    private today = () => new Date(),
    private people: () => Person[] = () => [],
  ) {}

  async listCalendars() {
    const people = this.people();
    return [
      { id: 'demo-family', name: 'Family', color: '#34C759', writable: true },
      ...people.map((p, i): CalendarInfo => ({ id: `demo-${p.id}`, name: p.name, color: p.color, writable: true, ...(i === 0 ? { primary: true } : {}) })),
      { id: 'demo-holidays', name: 'Holidays', color: '#FF9500', writable: false },
    ];
  }

  async listEvents(calendarIds: string[], start: Date, end: Date) {
    const owners: Record<string, string> = Object.fromEntries(this.people().map((p) => [`demo-${p.id}`, p.id]));
    const all = [...this.generate(start, end), ...this.added].map((e) => ({ ...e, personId: e.personId ?? owners[e.calendarId] }));
    return all.filter((e) => calendarIds.includes(e.calendarId) && !this.deleted.has(e.id) && overlaps(e, start, end));
  }

  async createEvent(calendarId: string, event: NewEvent) {
    const created: SourceEvent = { ...event, id: `demo-${randomUUID()}`, calendarId };
    this.added.push(created);
    return created;
  }

  async deleteEvent(_calendarId: string, eventId: string) {
    this.deleted.add(eventId);
    this.added = this.added.filter((e) => e.id !== eventId);
  }

  private generate(start: Date, end: Date): SourceEvent[] {
    const events: SourceEvent[] = [];
    const today = this.today();
    // The first two people get the sample events; a household of one gets the first person's.
    const [first, second] = this.people();
    const cal1 = first ? `demo-${first.id}` : 'demo-family';
    const cal2 = second ? `demo-${second.id}` : cal1;
    for (let d = new Date(start); d < end; d = addDays(d, 1)) {
      const dow = d.getDay();
      const key = day(d);
      const ev = (calendarId: string, title: string, s: string, e: string, allDay = false, extra = {}) =>
        events.push({ id: `gen-${calendarId}-${key}-${title}`, calendarId, title, start: s, end: e, allDay, ...extra });

      if (dow === 1 || dow === 3) ev(cal1, 'Gym', at(d, 6, 30), at(d, 7, 30));
      if (dow >= 1 && dow <= 5) ev(cal2, 'Standup', at(d, 9), at(d, 9, 15));
      if (dow === 2) ev('demo-family', 'Trash night', at(d, 19), at(d, 19, 30));
      if (dow === 4) ev(cal2, 'Book club', at(d, 18, 30), at(d, 20), false, { location: 'Library' });
      if (dow === 6) ev('demo-family', 'Farmers market', at(d, 9), at(d, 11), false, { location: 'Main St' });
      if (dow === 0) ev('demo-family', 'Dinner with parents', at(d, 17, 30), at(d, 20));
      if (d.getDate() === 15) ev(cal1, 'Pay rent', key, day(addDays(d, 1)), true);
      if (d.getDate() === 1) ev('demo-holidays', 'First of the month', key, day(addDays(d, 1)), true);
    }
    // A few one-offs relative to today so the Today view is never empty.
    const t = today;
    events.push(
      { id: 'one-dentist', calendarId: cal1, title: 'Dentist', start: at(t, 14), end: at(t, 15), allDay: false, location: 'Smile Dental' },
      { id: 'one-trip', calendarId: 'demo-family', title: 'Weekend trip', start: day(addDays(t, 5)), end: day(addDays(t, 8)), allDay: true },
      { id: 'one-bday', calendarId: 'demo-family', title: "Sam's birthday", start: day(addDays(t, 2)), end: day(addDays(t, 3)), allDay: true, ...((second ?? first) ? { personId: (second ?? first).id } : {}) },
    );
    return events;
  }
}

function overlaps(e: SourceEvent, start: Date, end: Date) {
  const s = e.allDay ? new Date(`${e.start}T00:00:00`) : new Date(e.start);
  const en = e.allDay ? new Date(`${e.end}T00:00:00`) : new Date(e.end);
  return s < end && en > start;
}
