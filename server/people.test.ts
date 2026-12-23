import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { CalendarListEntry, Person } from '../shared/calendar.ts';
import type { Chore, OccurrencesResponse } from '../shared/chores.ts';
import type { PlannedMeal } from '../shared/meals.ts';
import { createApp } from './app.ts';
import { CalendarService } from './calendar/service.ts';
import { openDb } from './db/index.ts';
import { PushService } from './notifications/push.ts';
import { device, fakeSender } from './notifications/testing.ts';
import { MAX_PEOPLE } from './people.ts';
import { setSetting } from './settings.ts';

/** The household most tests start with. */
const HOME: Person[] = [
  { id: 'alex', name: 'Alex', color: '#007AFF' },
  { id: 'sam', name: 'Sam', color: '#AF52DE' },
];
const version = { commit: 'x', describe: 'x' };

function setup(people = HOME) {
  const { db } = openDb(':memory:');
  if (people.length) setSetting(db, 'people', people);
  const push = new PushService({ db, send: fakeSender().send, log: () => {} });
  const app = createApp({ db, calendar: new CalendarService(db, null), version, push });
  const send = async <T>(method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
    return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T };
  };
  const save = (people: unknown) => send<Person[]>('PUT', '/people', people);
  return { db, app, send, save };
}

describe('people', () => {
  it('a new database has nobody until someone is saved', async () => {
    const { send, save } = setup([]);
    expect((await send('GET', '/people')).body).toEqual([]);
    expect((await save([{ name: 'Robin', color: '#34C759' }])).body).toEqual([{ id: 'p1', name: 'Robin', color: '#34C759' }]);
  });

  it('renames and recolours without touching ids', async () => {
    const { save } = setup();
    const { body } = await save([{ id: 'alex', name: ' Alex B ', color: '#123456' }, { id: 'sam', name: '', color: 'red' }]);
    expect(body).toEqual([
      { id: 'alex', name: 'Alex B', color: '#123456' },
      { id: 'sam', name: 'Someone', color: '#8E8E93' },
    ]);
  });

  it('adds people with new ids, whatever id the request suggests', async () => {
    const { save, send } = setup();
    const { body } = await save([...HOME, { name: 'Kit', color: '#34C759' }, { id: 'admin', name: 'Jo', color: '#FF9500' }]);
    expect(body.map((p) => p.id)).toEqual(['alex', 'sam', 'p1', 'p2']);
    expect(body[2]).toEqual({ id: 'p1', name: 'Kit', color: '#34C759' });
    expect((await send('GET', '/people')).body).toEqual(body);
  });

  it('never reuses the id of someone who was removed', async () => {
    const { save } = setup();
    await save([...HOME, { name: 'Kit', color: '#34C759' }]); // p1
    await save(HOME); // Kit leaves
    const { body } = await save([...HOME, { name: 'Jo', color: '#34C759' }]);
    expect(body[2].id).toBe('p2');
    // Sending a removed person's id back doesn't bring the id back either.
    const again = await save([...HOME, { id: 'p1', name: 'Kit', color: '#34C759' }]);
    expect(again.body[2].id).toBe('p3');
  });

  it('needs at least one person, a list, and no one twice', async () => {
    const { save, send } = setup();
    for (const bad of [[], null, { id: 'alex' }, 'alex']) {
      const res = await save(bad);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'At least one person is required.' });
    }
    expect((await save([HOME[0], HOME[0]])).status).toBe(400);
    expect((await save(Array.from({ length: MAX_PEOPLE + 1 }, (_, i) => ({ name: `Person ${i}`, color: '#34C759' })))).status).toBe(400);
    expect((await send('GET', '/people')).body).toEqual(HOME);
    // One person is a household.
    expect((await save([HOME[1]])).body).toEqual([HOME[1]]);
  });
});

describe('removing a person', () => {
  it('hands their chores to anyone, takes them off dinners and calendars, and keeps the history', async () => {
    const { save, send } = setup();
    const chore = (await send<Chore>('POST', '/chores', { title: 'Bins', personId: 'sam', schedule: { kind: 'once', date: '2026-10-20' } })).body;
    const done = (await send<Chore>('POST', '/chores', { title: 'Mow', personId: 'sam', schedule: { kind: 'once', date: '2026-10-19' } })).body;
    await send('PUT', `/chores/${done.id}/completions/2026-10-19`, { personId: 'sam' });
    const mine = (await send<Chore>('POST', '/chores', { title: 'Dishes', personId: 'alex', schedule: { kind: 'once', date: '2026-10-20' } })).body;
    await send('POST', '/meals/recipes', { name: 'Tacos', ingredients: [{ item: 'beef', category: 'meat' }] });
    await send('PUT', '/meals/plan/2026-10-20', { freeText: 'Pizza night', cookPersonId: 'sam' });
    await send('PUT', '/meals/plan/2026-10-21', { freeText: 'Leftovers', cookPersonId: 'alex' });
    const calendars = (await send<CalendarListEntry[]>('GET', '/calendar/calendars')).body;
    expect(calendars.map((c) => c.id)).toEqual(['demo-family', 'demo-alex', 'demo-sam', 'demo-holidays']);
    const prefs = await send<CalendarListEntry[]>('PUT', '/calendar/calendars', {
      prefs: [
        { id: 'demo-family', enabled: true, personId: 'sam' },
        { id: 'demo-holidays', enabled: true, personId: 'alex' },
      ],
    });
    expect(prefs.body.find((c) => c.id === 'demo-family')?.personId).toBe('sam');
    const phone = (who: string) => device(`${who}-phone`);
    for (const who of ['sam', 'alex']) expect((await send('POST', '/notifications/subscriptions', { subscription: phone(who), personId: who })).status).toBe(201);

    expect((await save([HOME[0]])).body).toEqual([HOME[0]]);

    const chores = (await send<Chore[]>('GET', '/chores')).body;
    expect(chores.find((c) => c.id === chore.id)).not.toHaveProperty('personId');
    expect(chores.find((c) => c.id === mine.id)?.personId).toBe('alex');
    // Who did a chore is history: it stays.
    const { occurrences } = (await send<OccurrencesResponse>('GET', '/chores/occurrences?start=2026-10-19&end=2026-10-20')).body;
    expect(occurrences.find((o) => o.choreId === done.id)?.done?.personId).toBe('sam');

    expect((await send<{ meals: PlannedMeal[] }>('GET', '/meals/plan?start=2026-10-19&end=2026-10-26')).body.meals).toEqual([
      { date: '2026-10-20', freeText: 'Pizza night' },
      { date: '2026-10-21', freeText: 'Leftovers', cookPersonId: 'alex' },
    ]);

    const after = (await send<CalendarListEntry[]>('GET', '/calendar/calendars')).body;
    expect(after.find((c) => c.id === 'demo-family')).not.toHaveProperty('personId');
    expect(after.find((c) => c.id === 'demo-holidays')?.personId).toBe('alex');
    // The demo data has a calendar per person, so theirs goes too.
    expect(after.map((c) => c.id)).toEqual(['demo-family', 'demo-alex', 'demo-holidays']);

    // Their phone stops being anyone's; nobody else's is touched.
    expect((await send('POST', '/notifications/subscriptions/lookup', { endpoint: phone('sam').endpoint })).status).toBe(404);
    expect((await send('POST', '/notifications/subscriptions/lookup', { endpoint: phone('alex').endpoint })).body).toEqual({ personId: 'alex' });
  });

  it('tells every feature, once per person removed', async () => {
    const { db } = openDb(':memory:');
    setSetting(db, 'people', HOME);
    const gone: string[] = [];
    const app = createApp({
      db,
      calendar: new CalendarService(db, null),
      version,
      features: [{ id: 'spy', routes: () => new Hono(), personRemoved: (_ctx, id) => gone.push(id) }],
    });
    const put = (people: unknown) => app.request('/api/people', { method: 'PUT', body: JSON.stringify(people), headers: { 'content-type': 'application/json' } });
    await put([...HOME, { name: 'Kit', color: '#34C759' }]);
    expect(gone).toEqual([]);
    await put([{ id: 'p1', name: 'Kit', color: '#34C759' }]);
    expect(gone).toEqual(['alex', 'sam']);
  });
});
