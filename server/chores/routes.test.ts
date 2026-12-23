import { beforeEach, describe, expect, it } from 'vitest';
import type { Chore, OccurrencesResponse } from '../../shared/chores.ts';
import { createApp } from '../app.ts';
import { CalendarService } from '../calendar/service.ts';
import { openDb } from '../db/index.ts';

const version = { commit: 'abc123', describe: 'deploy-1' };

describe('chores api', () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    const { db } = openDb(':memory:');
    app = createApp({ db, calendar: new CalendarService(db, null), version });
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });

  const create = async (body: unknown) => {
    const res = await send('POST', '/chores', body);
    expect(res.status).toBe(201);
    return (await res.json()) as Chore;
  };

  const occurrences = async (start: string, end: string) => ((await (await send('GET', `/chores/occurrences?start=${start}&end=${end}`)).json()) as OccurrencesResponse).occurrences;

  it('creates, lists, updates and deletes chores', async () => {
    const chore = await create({ title: ' Take out bins ', personId: 'alex', dueTime: '19:00', schedule: { kind: 'repeat', start: '2026-10-06', every: 1, unit: 'week' } });
    expect(chore).toMatchObject({ title: 'Take out bins', personId: 'alex', dueTime: '19:00' });

    const updated = await (await send('PUT', `/chores/${chore.id}`, { title: 'Bins', schedule: { kind: 'once', date: '2026-10-20' } })).json();
    expect(updated).toEqual({ id: chore.id, title: 'Bins', schedule: { kind: 'once', date: '2026-10-20' } });

    expect(await (await send('GET', '/chores')).json()).toEqual([updated]);
    expect((await send('DELETE', `/chores/${chore.id}`)).status).toBe(204);
    expect(await (await send('GET', '/chores')).json()).toEqual([]);
  });

  it('rejects bad chores', async () => {
    const bad = [
      { schedule: { kind: 'once', date: '2026-10-20' } },
      { title: 'x', schedule: { kind: 'once', date: 'tomorrow' } },
      { title: 'x', schedule: { kind: 'repeat', start: '2026-10-20', every: 0, unit: 'day' } },
      { title: 'x', schedule: { kind: 'repeat', start: '2026-10-20', every: 1, unit: 'year' } },
      { title: 'x', dueTime: '25:00', schedule: { kind: 'once', date: '2026-10-20' } },
    ];
    for (const body of bad) expect((await send('POST', '/chores', body)).status).toBe(400);
    expect((await send('PUT', '/chores/999', { title: 'x', schedule: { kind: 'once', date: '2026-10-20' } })).status).toBe(404);
  });

  it('saves a reminder with a due time, and drops it without one', async () => {
    const schedule = { kind: 'once', date: '2026-10-20' };
    const chore = await create({ title: 'Bins', dueTime: '19:00', reminderMinutes: 15, schedule });
    expect(chore).toMatchObject({ dueTime: '19:00', reminderMinutes: 15 });
    expect((await occurrences('2026-10-20', '2026-10-21'))[0]).toMatchObject({ dueTime: '19:00', reminderMinutes: 15 });

    expect(await create({ title: 'At due time', dueTime: '19:00', reminderMinutes: 0, schedule })).toMatchObject({ reminderMinutes: 0 });
    expect(await create({ title: 'No time', reminderMinutes: 15, schedule })).not.toHaveProperty('reminderMinutes');

    const updated = await (await send('PUT', `/chores/${chore.id}`, { title: 'Bins', dueTime: '19:00', schedule })).json();
    expect(updated).not.toHaveProperty('reminderMinutes');

    for (const reminderMinutes of [-5, 1.5, 100_000, 'soon']) {
      expect((await send('POST', '/chores', { title: 'x', dueTime: '19:00', reminderMinutes, schedule })).status).toBe(400);
    }
  });

  it('lists occurrences and only the latest missed one as overdue', async () => {
    const daily = await create({ title: 'Feed cat', schedule: { kind: 'repeat', start: '2026-10-10', every: 1, unit: 'day' } });
    await create({ title: 'Dentist forms', schedule: { kind: 'once', date: '2026-10-18' } });

    const list = await occurrences('2026-10-17', '2026-10-19');
    expect(list.map((o) => [o.title, o.date, o.overdue])).toEqual([
      ['Feed cat', '2026-10-16', true],
      ['Feed cat', '2026-10-17', false],
      ['Dentist forms', '2026-10-18', false],
      ['Feed cat', '2026-10-18', false],
    ]);

    // Doing yesterday's clears the overdue card.
    expect((await send('PUT', `/chores/${daily.id}/completions/2026-10-16`, {})).status).toBe(204);
    expect((await occurrences('2026-10-17', '2026-10-18')).map((o) => o.date)).toEqual(['2026-10-17']);
  });

  it('records who completed a shared chore, and can undo it', async () => {
    const chore = await create({ title: 'Laundry', schedule: { kind: 'repeat', start: '2026-10-17', every: 1, unit: 'day' } });
    await send('PUT', `/chores/${chore.id}/completions/2026-10-17`, { personId: 'sam' });
    const [done] = await occurrences('2026-10-17', '2026-10-18');
    expect(done.done?.personId).toBe('sam');
    expect(Date.parse(done.done!.at)).not.toBeNaN();

    await send('DELETE', `/chores/${chore.id}/completions/2026-10-17`);
    expect((await occurrences('2026-10-17', '2026-10-18'))[0].done).toBeUndefined();
  });

  it('credits the assignee by default and refuses days the chore is not due', async () => {
    const chore = await create({ title: 'Mow', personId: 'alex', schedule: { kind: 'repeat', start: '2026-10-03', every: 1, unit: 'week' } });
    expect((await send('PUT', `/chores/${chore.id}/completions/2026-10-04`, {})).status).toBe(400);
    await send('PUT', `/chores/${chore.id}/completions/2026-10-17`, {});
    const today = (await occurrences('2026-10-17', '2026-10-18')).find((o) => o.date === '2026-10-17');
    expect(today?.done?.personId).toBe('alex');
  });

  it('validates the occurrence range', async () => {
    expect((await send('GET', '/chores/occurrences?start=2026-10-17&end=2026-10-17')).status).toBe(400);
    expect((await send('GET', '/chores/occurrences?start=2026-10-17&end=2027-10-17')).status).toBe(400);
  });
});
