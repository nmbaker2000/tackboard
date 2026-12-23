import { describe, expect, it } from 'vitest';
import type { Schedule } from '../../shared/chores.ts';
import { lastBefore, occurrencesBetween, occursOn } from './recurrence.ts';

const repeat = (start: string, every: number, unit: 'day' | 'week' | 'month', weekdays?: number[]): Schedule => ({ kind: 'repeat', start, every, unit, weekdays });

describe('occurrencesBetween', () => {
  it('handles one-off chores', () => {
    const once: Schedule = { kind: 'once', date: '2026-10-20' };
    expect(occurrencesBetween(once, '2026-10-01', '2026-11-01')).toEqual(['2026-10-20']);
    expect(occurrencesBetween(once, '2026-10-21', '2026-11-01')).toEqual([]);
    expect(occurrencesBetween(once, '2026-10-01', '2026-10-20')).toEqual([]); // end is exclusive
  });

  it('repeats every N days from the start', () => {
    expect(occurrencesBetween(repeat('2026-10-01', 3, 'day'), '2026-10-05', '2026-10-15')).toEqual(['2026-10-07', '2026-10-10', '2026-10-13']);
  });

  it('never returns days before the start', () => {
    expect(occurrencesBetween(repeat('2026-10-10', 1, 'day'), '2026-10-08', '2026-10-12')).toEqual(['2026-10-10', '2026-10-11']);
  });

  it('crosses daylight-saving changes without drifting', () => {
    // US clocks fall back on 2026-11-01.
    expect(occurrencesBetween(repeat('2026-10-30', 1, 'day'), '2026-10-31', '2026-11-03')).toEqual(['2026-10-31', '2026-11-01', '2026-11-02']);
  });

  it('defaults weekly chores to the start weekday', () => {
    // 2026-10-06 is a Tuesday.
    expect(occurrencesBetween(repeat('2026-10-06', 1, 'week'), '2026-10-01', '2026-10-25')).toEqual(['2026-10-06', '2026-10-13', '2026-10-20']);
  });

  it('supports several weekdays every other week', () => {
    // Mon + Thu, every 2 weeks, from the week of Sun 2026-10-04.
    expect(occurrencesBetween(repeat('2026-10-05', 2, 'week', [1, 4]), '2026-10-01', '2026-11-01')).toEqual([
      '2026-10-05',
      '2026-10-08',
      '2026-10-19',
      '2026-10-22',
    ]);
  });

  it('counts the start week even when a chosen weekday is before the start', () => {
    // Starts Wed 2026-10-07 with Mon + Fri: the Monday of that week is skipped, the Friday counts.
    expect(occurrencesBetween(repeat('2026-10-07', 1, 'week', [1, 5]), '2026-10-01', '2026-10-14')).toEqual(['2026-10-09', '2026-10-12']);
  });

  it('repeats monthly on the same day, clamped to short months', () => {
    expect(occurrencesBetween(repeat('2026-01-31', 1, 'month'), '2026-01-01', '2026-05-01')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('repeats every N months from the start, even far into the future', () => {
    expect(occurrencesBetween(repeat('2026-01-15', 3, 'month'), '2027-01-01', '2027-12-31')).toEqual(['2027-01-15', '2027-04-15', '2027-07-15', '2027-10-15']);
  });
});

describe('lastBefore / occursOn', () => {
  it('finds the previous occurrence', () => {
    expect(lastBefore(repeat('2026-10-06', 1, 'week'), '2026-10-17')).toBe('2026-10-13');
    expect(lastBefore(repeat('2026-01-15', 12, 'month'), '2026-12-01')).toBe('2026-01-15');
    expect(lastBefore(repeat('2026-10-20', 1, 'day'), '2026-10-17')).toBeUndefined();
  });

  it('checks a single day', () => {
    expect(occursOn(repeat('2026-10-06', 1, 'week'), '2026-10-13')).toBe(true);
    expect(occursOn(repeat('2026-10-06', 1, 'week'), '2026-10-14')).toBe(false);
  });
});
