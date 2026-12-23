import { describe, expect, it } from 'vitest';
import type { ChoreOccurrence } from '../../shared/chores.ts';
import { dueReminders, reminderMessage, remindAt } from './reminders.ts';

const occurrence = (patch: Partial<ChoreOccurrence> = {}): ChoreOccurrence => ({
  choreId: 1,
  date: '2026-11-10',
  title: 'Take out bins',
  dueTime: '19:00',
  reminderMinutes: 15,
  overdue: false,
  ...patch,
});
const at = (hours: number, minutes: number, day = 10) => new Date(2026, 10, day, hours, minutes);
const due = (o: ChoreOccurrence, now: Date, sent: string[] = []) => dueReminders([o], now, new Set(sent)).length === 1;

describe('remindAt', () => {
  it('counts back from the due time, across midnight too', () => {
    expect(remindAt(occurrence())).toEqual(at(18, 45));
    expect(remindAt(occurrence({ reminderMinutes: 0 }))).toEqual(at(19, 0));
    expect(remindAt(occurrence({ dueTime: '00:30', reminderMinutes: 60 }))).toEqual(at(23, 30, 9));
  });

  it('is null without a due time or a reminder', () => {
    expect(remindAt(occurrence({ dueTime: undefined }))).toBeNull();
    expect(remindAt(occurrence({ reminderMinutes: undefined }))).toBeNull();
  });
});

describe('dueReminders', () => {
  it('waits for the reminder time', () => {
    expect(due(occurrence(), at(18, 44))).toBe(false);
    expect(due(occurrence(), at(18, 45))).toBe(true);
    expect(due(occurrence({ reminderMinutes: 0 }), at(18, 59))).toBe(false);
    expect(due(occurrence({ reminderMinutes: 0 }), at(19, 0))).toBe(true);
  });

  it('still sends one the PC slept through, until 15 minutes past due', () => {
    expect(due(occurrence(), at(19, 14))).toBe(true);
    expect(due(occurrence(), at(19, 15))).toBe(false);
    expect(due(occurrence({ dueTime: '23:55', reminderMinutes: 0 }), at(0, 5, 11))).toBe(true);
  });

  it('skips occurrences that are done, already reminded about, or have no reminder', () => {
    const now = at(18, 50);
    expect(due(occurrence({ done: { at: '2026-11-10T20:00:00.000Z' } }), now)).toBe(false);
    expect(due(occurrence(), now, ['1:2026-11-10'])).toBe(false);
    expect(due(occurrence(), now, ['1:2026-11-09', '2:2026-11-10'])).toBe(true);
    expect(due(occurrence({ reminderMinutes: undefined }), now)).toBe(false);
    expect(due(occurrence({ dueTime: undefined }), now)).toBe(false);
  });

  it('reminds the day before for a chore due early tomorrow', () => {
    const early = occurrence({ date: '2026-11-11', dueTime: '06:00', reminderMinutes: 24 * 60 });
    expect(due(early, at(5, 59))).toBe(false);
    expect(due(early, at(6, 0))).toBe(true);
  });
});

describe('reminderMessage', () => {
  it('says when it is due and opens the Chores screen', () => {
    expect(reminderMessage(occurrence(), at(18, 45))).toEqual({ title: 'Take out bins', body: 'Due at 7 PM, in 15 min', url: '/#/chores', tag: 'chore-1:2026-11-10' });
    expect(reminderMessage(occurrence({ dueTime: '06:30', reminderMinutes: 120 }), at(4, 30)).body).toBe('Due at 6:30 AM');
    expect(reminderMessage(occurrence({ reminderMinutes: 0 }), at(19, 2)).body).toBe('Due now (7 PM)');
  });
});
