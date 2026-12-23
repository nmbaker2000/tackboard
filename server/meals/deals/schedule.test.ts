import { describe, expect, it } from 'vitest';
import { centralParts, dueDaily, type FetchLog } from './schedule.ts';
import { wednesdayAt } from './testing.ts';

describe('central time', () => {
  it('reads the wall clock in Central', () => {
    expect(centralParts(wednesdayAt(6))).toEqual({ date: '2026-10-21', hour: 6, weekday: 3 });
    // 3:30 am UTC Wednesday is still Tuesday evening in Central time.
    expect(centralParts(new Date('2026-10-21T03:30:00Z'))).toEqual({ date: '2026-10-20', hour: 22, weekday: 2 });
  });
});

describe('a daily store', () => {
  const due = (now: Date, log: FetchLog) => dueDaily(now, log, 5);

  it('runs once a day from 5:00 Central', () => {
    expect(due(wednesdayAt(4), { lastRunAt: wednesdayAt(5, 20) })).toBeNull();
    expect(due(wednesdayAt(5), { lastRunAt: wednesdayAt(5, 20) })).toBe('daily');
    expect(due(wednesdayAt(5), {})).toBe('daily');
    expect(due(wednesdayAt(18), { lastRunAt: wednesdayAt(5) })).toBeNull();
    expect(due(wednesdayAt(4, 22), { lastRunAt: wednesdayAt(5) })).toBeNull();
    expect(due(wednesdayAt(5, 22), { lastRunAt: wednesdayAt(5) })).toBe('daily');
  });
});
