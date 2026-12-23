import { describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { openDb } from '../db/index.ts';
import { getSetting, setSetting } from '../settings.ts';
import { DemoSource } from './demo.ts';
import { CalendarService } from './service.ts';

const people = [
  { id: 'alex', name: 'Alex', color: '#007AFF' },
  { id: 'sam', name: 'Sam', color: '#AF52DE' },
];
const today = new Date(2026, 9, 14, 8, 0); // Wed 14 Oct 2026, 08:00 local
const weekStart = new Date(2026, 9, 11);
const weekEnd = new Date(2026, 9, 18);

function setup() {
  const { db } = openDb(':memory:');
  setSetting(db, 'people', people);
  const demo = new DemoSource(() => today, () => people);
  const service = new CalendarService(db, null, fetch, demo);
  const app = createApp({ db, calendar: service, version: { commit: 't', describe: 't' } });
  return { db, demo, service, app };
}

describe('CalendarService (demo source)', () => {
  it('starts in demo mode with a writable Family default', async () => {
    const { service } = setup();
    await service.calendars();
    expect(service.status()).toMatchObject({ source: 'demo', googleConfigured: false, defaultCalendarId: 'demo-family' });
  });

  it('returns sorted events with calendar colours applied', async () => {
    const { service } = setup();
    const { events, stale } = await service.events(weekStart, weekEnd);
    expect(stale).toBe(false);
    expect(events.length).toBeGreaterThan(5);
    const dentist = events.find((e) => e.title === 'Dentist')!;
    expect(dentist).toMatchObject({ color: '#007AFF', writable: true });
    // All-day before timed on the same day; overall ascending.
    const keys = events.map((e) => (e.allDay ? `${e.start}T00` : new Date(e.start).toISOString()));
    expect([...keys].sort()).toEqual(keys);
  });

  it('hides disabled calendars and applies person/colour overrides', async () => {
    const { service } = setup();
    await service.savePrefs([
      { id: 'demo-family', enabled: true, personId: 'alex', color: '#000000' },
      { id: 'demo-alex', enabled: false },
    ]);
    const { events } = await service.events(weekStart, weekEnd);
    expect(new Set(events.map((e) => e.calendarId))).toEqual(new Set(['demo-family']));
    expect(events.every((e) => e.color === '#000000' && e.personId)).toBe(true);
  });

  it('refuses to write to read-only calendars', async () => {
    const { service } = setup();
    await expect(
      service.create({ title: 'x', allDay: true, start: '2026-10-14', end: '2026-10-15', calendarId: 'demo-holidays' }),
    ).rejects.toThrow(/Can't add/);
    await expect(service.savePrefs([], 'demo-holidays')).rejects.toThrow(/write/);
  });

  it('serves the last good list as stale when the source fails', async () => {
    const { service, demo } = setup();
    await service.events(weekStart, weekEnd);
    // Expire the cache and break the source.
    (service as unknown as { cache: Map<string, { at: number }> }).cache.forEach((v) => (v.at = 0));
    demo.listEvents = async () => {
      throw new Error('Google down');
    };
    const res = await service.events(weekStart, weekEnd);
    expect(res.stale).toBe(true);
    expect(res.events.length).toBeGreaterThan(0);
    expect(service.status().error).toBe('Google down');
  });
});

describe('CalendarService (Google connection)', () => {
  const config = { clientId: 'cid', clientSecret: 'secret', redirectUri: 'http://127.0.0.1:3000/api/google/callback' };

  /** Connected to a fake Google whose token endpoint answers with whatever `token` returns. */
  function connected(token: () => Response) {
    const { db } = openDb(':memory:');
    setSetting(db, 'google.tokens', { refreshToken: 'rt', account: 'family@example.com' });
    const fetchFn = (async (input: string | URL | Request) =>
      new URL(String(input)).hostname === 'oauth2.googleapis.com' ? token() : Response.json({ items: [] })) as typeof fetch;
    return { db, service: new CalendarService(db, config, fetchFn) };
  }

  it('says so when Google rejects the sign-in, until it is connected again', async () => {
    let ok = false;
    const { service } = connected(() =>
      ok ? Response.json({ access_token: 'at', expires_in: 3600, refresh_token: 'rt2' }) : Response.json({ error: 'invalid_grant' }, { status: 400 }),
    );
    await expect(service.events(weekStart, weekEnd)).rejects.toThrow(/reconnect/);
    expect(service.status()).toMatchObject({ source: 'google', needsReconnect: true });

    ok = true;
    await service.completeConnect('code', new URL(service.connectUrl()).searchParams.get('state')!);
    expect(service.status().needsReconnect).toBeUndefined();
    expect(service.status().error).toBeUndefined();
  });

  it('does not ask for a reconnect when Google is just unreachable', async () => {
    const { service } = connected(() => {
      throw new TypeError('fetch failed');
    });
    await expect(service.events(weekStart, weekEnd)).rejects.toThrow('fetch failed');
    expect(service.status().needsReconnect).toBeUndefined();
  });

  it('learns the end date of an existing connection, and drops it after a permanent one', async () => {
    let refresh: object = { refresh_token_expires_in: 3 * 86_400 };
    const { db, service } = connected(() => Response.json({ access_token: 'at', expires_in: 3600, ...refresh }));
    await service.calendars();
    expect(Date.parse(service.status().expiresAt!)).toBeGreaterThan(Date.now() + 2 * 86_400_000);
    expect(getSetting(db, 'google.tokens', null)).toMatchObject({ refreshToken: 'rt', account: 'family@example.com' });

    refresh = { refresh_token: 'rt2' };
    await service.completeConnect('code', new URL(service.connectUrl()).searchParams.get('state')!);
    expect(service.status().expiresAt).toBeUndefined();
  });
});

describe('calendar API', () => {
  it('creates, lists and deletes an event', async () => {
    const { app } = setup();
    const created = await app.request('/api/calendar/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: '  Vet  ', allDay: false, start: '2026-10-15T10:00:00-05:00', end: '2026-10-15T11:00:00-05:00', personId: 'sam' }),
    });
    expect(created.status).toBe(201);
    const ev = await created.json();
    expect(ev).toMatchObject({ title: 'Vet', calendarId: 'demo-family', personId: 'sam' });

    const list = await (await app.request('/api/calendar/events?start=2026-10-11&end=2026-10-18')).json();
    expect(list.events.some((e: { id: string }) => e.id === ev.id)).toBe(true);

    const del = await app.request(`/api/calendar/events/demo-family/${ev.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const after = await (await app.request('/api/calendar/events?start=2026-10-11&end=2026-10-18')).json();
    expect(after.events.some((e: { id: string }) => e.id === ev.id)).toBe(false);
  });

  it('validates input', async () => {
    const { app } = setup();
    const post = (body: unknown) =>
      app.request('/api/calendar/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    expect((await post({ title: '', allDay: true, start: '2026-10-14', end: '2026-10-15' })).status).toBe(400);
    expect((await post({ title: 'x', allDay: true, start: '2026-10-15', end: '2026-10-15' })).status).toBe(400);
    expect((await post({ title: 'x', allDay: false, start: '2026-10-15T10:00', end: '2026-10-15T09:00' })).status).toBe(400);
    expect((await app.request('/api/calendar/events?start=2026-10-18&end=2026-10-11')).status).toBe(400);
    expect((await app.request('/api/calendar/events?start=2026-01-01&end=2026-12-31')).status).toBe(400);
  });

  it('says Google is not configured when connecting without a client', async () => {
    const { app } = setup();
    const res = await app.request('/api/google/connect');
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/not configured/);
  });

  it('stores people', async () => {
    const { app } = setup();
    const res = await app.request('/api/people', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([{ id: 'alex', name: 'Alex', color: '#123456' }, { id: 'sam', name: ' Sam ', color: 'red' }]),
    });
    expect(await res.json()).toEqual([
      { id: 'alex', name: 'Alex', color: '#123456' },
      { id: 'sam', name: 'Sam', color: '#8E8E93' },
    ]);
  });
});
