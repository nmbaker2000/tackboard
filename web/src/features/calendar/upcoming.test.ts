import { describe, expect, it } from 'vitest';
import type { CalEvent } from '../../../../shared/calendar.ts';
import type { ChoreOccurrence } from '../../../../shared/chores.ts';
import { toLocalIso } from '../../dates.ts';
import { upcoming } from './upcoming.ts';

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

describe('upcoming', () => {
  const now = local(2026, 10, 20, 12, 0);

  it('skips empty days and today', () => {
    const { days, more } = upcoming(
      [timed('today', local(2026, 10, 20, 15), local(2026, 10, 20, 16)), timed('thu', local(2026, 10, 22, 9), local(2026, 10, 22, 10)), timed('sat', local(2026, 10, 24, 9), local(2026, 10, 24, 10))],
      now,
    );
    expect(days.map((d) => d.day.getDate())).toEqual([22, 24]);
    expect(more).toBe(false);
  });

  it('shows a multi-day event once, and not if it started today', () => {
    const { days } = upcoming([allDay('trip', '2026-10-22', '2026-10-25'), allDay('ongoing', '2026-10-20', '2026-10-23')], now);
    expect(days.map((d) => [d.day.getDate(), d.events.map((e) => e.id)])).toEqual([[22, ['trip']]]);
  });

  it('stops after the limit', () => {
    const events = Array.from({ length: 5 }, (_, i) => timed(`e${i}`, local(2026, 10, 21 + i, 9), local(2026, 10, 21 + i, 10)));
    const { days, more } = upcoming(events, now, 14, 3);
    expect(days).toHaveLength(3);
    expect(more).toBe(true);
  });

  it('shows tomorrow under its own day when it has chores but no events', () => {
    const { days, more } = upcoming(
      [timed('thu', local(2026, 10, 22, 9), local(2026, 10, 22, 10))],
      now,
      14,
      8,
      [chore('bins', '2026-10-21'), chore('missed', '2026-10-19', { overdue: true }), chore('today', '2026-10-20')],
    );
    expect(days.map((d) => [d.day.getDate(), d.events.map((e) => e.id), d.chores.map((c) => c.title)])).toEqual([
      [21, [], ['bins']],
      [22, ['thu'], []],
    ]);
    expect(more).toBe(false);
  });

  it("lists tomorrow's chores after its events, timed ones first", () => {
    const { days } = upcoming([timed('dentist', local(2026, 10, 21, 9), local(2026, 10, 21, 10))], now, 14, 8, [
      chore('laundry', '2026-10-21'),
      chore('meds', '2026-10-21', { dueTime: '20:00' }),
      chore('dog', '2026-10-21', { dueTime: '07:00' }),
    ]);
    expect(days).toHaveLength(1);
    expect(days[0].events.map((e) => e.id)).toEqual(['dentist']);
    expect(days[0].chores.map((c) => c.title)).toEqual(['dog', 'meds', 'laundry']);
  });

  it('counts chores toward the limit', () => {
    const events = [timed('wed', local(2026, 10, 21, 9), local(2026, 10, 21, 10)), timed('thu', local(2026, 10, 22, 9), local(2026, 10, 22, 10))];
    const { days, more } = upcoming(events, now, 14, 3, [chore('a', '2026-10-21'), chore('bb', '2026-10-21')]);
    expect(days.map((d) => d.day.getDate())).toEqual([21]);
    expect(more).toBe(true);
  });

  it('gives a day with only a dinner its heading, and puts dinners on days with events', () => {
    const { days } = upcoming([timed('thu', local(2026, 10, 22, 9), local(2026, 10, 22, 10))], now, 14, 8, [], [
      { date: '2026-10-20', freeText: 'tonight' },
      { date: '2026-10-22', recipeId: 1, recipeName: 'Tacos', cookPersonId: 'sam' },
      { date: '2026-10-23', freeText: 'leftovers' },
    ]);
    expect(days.map((d) => [d.day.getDate(), d.events.map((e) => e.id), d.dinner?.recipeName ?? d.dinner?.freeText])).toEqual([
      [22, ['thu'], 'Tacos'],
      [23, [], 'leftovers'],
    ]);
  });

  it("doesn't count dinners toward the limit", () => {
    const events = [timed('wed', local(2026, 10, 21, 9), local(2026, 10, 21, 10)), timed('thu', local(2026, 10, 22, 9), local(2026, 10, 22, 10))];
    const { days, more } = upcoming(events, now, 14, 2, [], [{ date: '2026-10-21', freeText: 'out' }]);
    expect(days.map((d) => d.day.getDate())).toEqual([21, 22]);
    expect(more).toBe(false);
  });
});
