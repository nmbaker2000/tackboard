import { beforeEach, describe, expect, it } from 'vitest';
import type { PushMessage } from '../../shared/notifications.ts';
import { openDb, type Db } from '../db/index.ts';
import { sendDueReminders } from './reminderScheduler.ts';
import { ChoreStore } from './store.ts';

const at = (hours: number, minutes: number, day = 10) => new Date(2026, 10, day, hours, minutes);
const daily = { kind: 'repeat', start: '2026-11-01', every: 1, unit: 'day' } as const;

describe('chore reminders', () => {
  let db: Db['db'];
  let store: ChoreStore;
  let sent: Array<{ people: string[] | null; message: PushMessage }>;
  const notify = async (people: string[] | null, message: PushMessage) => void sent.push({ people, message });

  beforeEach(() => {
    db = openDb(':memory:').db;
    store = new ChoreStore(db);
    sent = [];
  });

  it('reminds the assignee once per occurrence, even after a restart', async () => {
    store.create({ title: 'Bins', personId: 'alex', schedule: daily, dueTime: '19:00', reminderMinutes: 15 });

    expect(await sendDueReminders(store, notify, at(18, 44))).toBe(0);
    expect(await sendDueReminders(store, notify, at(18, 45))).toBe(1);
    expect(sent).toEqual([{ people: ['alex'], message: { title: 'Bins', body: 'Due at 7 PM, in 15 min', url: '/#/chores', tag: expect.stringContaining('2026-11-10') } }]);

    // The next minute, and a new process over the same database: nothing more.
    expect(await sendDueReminders(store, notify, at(18, 46))).toBe(0);
    expect(await sendDueReminders(new ChoreStore(db), notify, at(18, 47))).toBe(0);
    expect(sent).toHaveLength(1);

    // Tomorrow's occurrence gets its own.
    expect(await sendDueReminders(store, notify, at(18, 45, 11))).toBe(1);
    expect(sent[1].message.tag).toContain('2026-11-11');
  });

  it('reminds everyone when the chore has no assignee', async () => {
    store.create({ title: 'Laundry', schedule: { kind: 'once', date: '2026-11-10' }, dueTime: '08:00', reminderMinutes: 0 });
    await sendDueReminders(store, notify, at(8, 0));
    expect(sent.map((s) => s.people)).toEqual([null]);
  });

  it('says nothing about an occurrence that is already done, or a chore with no reminder', async () => {
    const done = store.create({ title: 'Dishes', personId: 'sam', schedule: daily, dueTime: '19:00', reminderMinutes: 15 });
    store.create({ title: 'No reminder', schedule: daily, dueTime: '19:00' });
    store.create({ title: 'No time', schedule: daily });
    store.complete(done.id, '2026-11-10');
    expect(await sendDueReminders(store, notify, at(18, 50))).toBe(0);
    expect(sent).toEqual([]);
  });

  it('reminds again when the due time or the reminder changes, not when only the title does', async () => {
    const chore = store.create({ title: 'Bins', personId: 'alex', schedule: daily, dueTime: '19:00', reminderMinutes: 15 });
    await sendDueReminders(store, notify, at(18, 45));

    store.update(chore.id, { title: 'Bins and recycling', personId: 'alex', schedule: daily, dueTime: '19:00', reminderMinutes: 15 });
    expect(await sendDueReminders(store, notify, at(18, 50))).toBe(0);

    store.update(chore.id, { title: 'Bins and recycling', personId: 'alex', schedule: daily, dueTime: '20:00', reminderMinutes: 15 });
    expect(await sendDueReminders(store, notify, at(19, 44))).toBe(0);
    expect(await sendDueReminders(store, notify, at(19, 45))).toBe(1);
    expect(sent).toHaveLength(2);
  });

  it('does not repeat a reminder whose push failed', async () => {
    store.create({ title: 'Bins', personId: 'alex', schedule: daily, dueTime: '19:00', reminderMinutes: 0 });
    const failing = async () => {
      throw new Error('push service down');
    };
    await expect(sendDueReminders(store, failing, at(19, 0))).rejects.toThrow('push service down');
    expect(await sendDueReminders(store, notify, at(19, 1))).toBe(0);
  });
});
