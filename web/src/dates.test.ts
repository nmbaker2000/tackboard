import { describe, expect, it } from 'vitest';
import type { CalEvent } from '../../shared/calendar.ts';
import { describeTime, eventsOnDay, isOnDay, monthGrid, toLocalIso, weekDays, ymd } from './dates.ts';

const ev = (over: Partial<CalEvent>): CalEvent => ({
  id: 'x',
  calendarId: 'c',
  title: 't',
  allDay: false,
  start: '',
  end: '',
  color: '#000',
  writable: true,
  ...over,
});

const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe('dates', () => {
  it('treats all-day end dates as exclusive', () => {
    const trip = ev({ allDay: true, start: '2026-10-20', end: '2026-10-23' });
    expect(isOnDay(trip, local(2026, 10, 19))).toBe(false);
    expect(isOnDay(trip, local(2026, 10, 20))).toBe(true);
    expect(isOnDay(trip, local(2026, 10, 22))).toBe(true);
    expect(isOnDay(trip, local(2026, 10, 23))).toBe(false);
    expect(describeTime(trip)).toBe('All day · 3 days');
  });

  it('puts overnight timed events on both days', () => {
    const late = ev({ start: local(2026, 10, 14, 22).toISOString(), end: local(2026, 10, 15, 1).toISOString() });
    expect(eventsOnDay([late], local(2026, 10, 14))).toHaveLength(1);
    expect(eventsOnDay([late], local(2026, 10, 15))).toHaveLength(1);
    expect(eventsOnDay([late], local(2026, 10, 16))).toHaveLength(0);
    expect(describeTime(late, local(2026, 10, 14))).toMatch(/^Starts 10/);
    expect(describeTime(late, local(2026, 10, 15))).toMatch(/^Until 1/);
  });

  it('does not spill an event ending at midnight into the next day', () => {
    const e = ev({ start: local(2026, 10, 14, 20).toISOString(), end: local(2026, 10, 15, 0).toISOString() });
    expect(eventsOnDay([e], local(2026, 10, 15))).toHaveLength(0);
  });

  it('builds weeks starting Sunday and month grids of whole weeks', () => {
    expect(ymd(weekDays(local(2026, 10, 14))[0])).toBe('2026-10-11');
    const grid = monthGrid(local(2026, 10, 14));
    expect(ymd(grid[0][0])).toBe('2026-09-27');
    expect(grid.length).toBe(5);
    expect(grid.flat().some((d) => ymd(d) === '2026-10-31')).toBe(true);
    // February 2026 starts on a Sunday and fits in exactly 4 weeks.
    expect(monthGrid(local(2026, 2, 10)).length).toBe(4);
  });

  it('formats local ISO times with an offset', () => {
    expect(toLocalIso(local(2026, 10, 15, 10))).toMatch(/^2026-10-15T10:00:00[+-]\d{2}:\d{2}$/);
  });
});
