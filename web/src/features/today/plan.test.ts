import { describe, expect, it } from 'vitest';
import type { CalEvent } from '../../../../shared/calendar.ts';
import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { toLocalIso } from '../../dates.ts';
import { planToday, type TodayItem } from './plan.ts';

const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

const timed = (id: string, start: Date, end: Date): CalEvent => ({
  id,
  calendarId: 'c',
  title: id,
  allDay: false,
  start: toLocalIso(start),
  end: toLocalIso(end),
  color: '#000',
  writable: true,
});
const allDay = (id: string, start: string, end: string): CalEvent => ({ ...timed(id, new Date(), new Date()), allDay: true, start, end });
const chore = (title: string, date: string, over: Partial<ChoreOccurrence> = {}): ChoreOccurrence => ({ choreId: title.length, date, title, overdue: false, ...over });

const names = (items: TodayItem[]) => items.map((i) => (i.kind === 'event' ? i.event.id : i.chore.title));

describe('planToday', () => {
  const now = local(2026, 10, 20, 12, 0);

  it('merges events and timed chores in time order, all-day first', () => {
    const plan = planToday(
      [timed('dentist', local(2026, 10, 20, 9), local(2026, 10, 20, 10)), timed('soccer', local(2026, 10, 20, 18), local(2026, 10, 20, 19)), allDay('holiday', '2026-10-20', '2026-10-21')],
      [chore('bins', '2026-10-20', { dueTime: '19:00' }), chore('meds', '2026-10-20', { dueTime: '08:00' })],
      now,
    );
    expect(names(plan.scheduled)).toEqual(['holiday', 'meds', 'dentist', 'soccer', 'bins']);
  });

  it('separates overdue and any-time chores, done ones last', () => {
    const plan = planToday(
      [],
      [
        chore('plants', '2026-10-20', { done: { at: '2026-10-20T10:00:00Z' } }),
        chore('dishes', '2026-10-20'),
        chore('laundry', '2026-10-19', { overdue: true }),
        chore('upstairs', '2026-10-21'),
      ],
      now,
    );
    expect(plan.overdue.map((o) => o.title)).toEqual(['laundry']);
    expect(plan.anytime.map((o) => o.title)).toEqual(['dishes', 'plants']);
    expect(plan.scheduled).toEqual([]);
  });

  it('counts what is left: future events, undone chores, overdue', () => {
    const plan = planToday(
      [timed('past', local(2026, 10, 20, 8), local(2026, 10, 20, 9)), timed('later', local(2026, 10, 20, 15), local(2026, 10, 20, 16))],
      [chore('a', '2026-10-20'), chore('bb', '2026-10-20', { done: { at: 'x' } }), chore('ccc', '2026-10-19', { overdue: true })],
      now,
    );
    expect(plan.left).toBe(3);
    expect(plan.empty).toBe(false);
    expect(planToday([], [], now).empty).toBe(true);
  });
});
