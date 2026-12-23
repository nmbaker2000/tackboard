import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import type { CalendarListEntry, CalEvent, Person } from '../shared/calendar.ts';
import type { SetupStatus } from '../shared/setup.ts';
import { createApp } from './app.ts';
import { CalendarService } from './calendar/service.ts';
import { openDb } from './db/index.ts';
import { setSetting } from './settings.ts';

const version = { commit: 'x', describe: 'x' };
const dir = mkdtempSync(join(tmpdir(), 'skylight-setup-'));
const open: { close(): void }[] = [];
afterAll(() => {
  for (const db of open) db.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function appFor(path: string, preview?: { requestId?: string }) {
  const { db, sqlite } = openDb(path);
  open.push(sqlite);
  const app = createApp({ db, calendar: new CalendarService(db, null), version, preview });
  const send = async <T>(method: string, url: string, body?: unknown) => {
    const res = await app.request(`/api${url}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
    return (await res.json()) as T;
  };
  return { send, sqlite };
}

describe('first-run setup', () => {
  it('a brand-new database needs setup, and ends up with the people entered', async () => {
    const { send } = appFor(':memory:');
    expect(await send('GET', '/setup')).toEqual({ needed: true, people: [] });

    const people = await send<Person[]>('PUT', '/people', [
      { name: 'Robin', color: '#FF9500' },
      { name: 'Kit', color: '#30B0C7' },
      { name: 'Jo', color: '#34C759' },
    ]);
    expect(people.map((p) => [p.id, p.name])).toEqual([
      ['p1', 'Robin'],
      ['p2', 'Kit'],
      ['p3', 'Jo'],
    ]);
    // Still in setup (weather and Google come next), and it remembers who was entered.
    expect(await send('GET', '/setup')).toEqual({ needed: true, people });

    expect(await send('POST', '/setup/done')).toEqual({ needed: false, people: [] });
    expect(await send('GET', '/setup')).toEqual({ needed: false, people: [] });
    expect(await send('GET', '/people')).toEqual(people);
  });

  it('the demo calendar is the household’s own: no names from anywhere else', async () => {
    const { send } = appFor(':memory:');
    await send('PUT', '/people', [
      { name: 'Robin', color: '#FF9500' },
      { name: 'Kit', color: '#30B0C7' },
      { name: 'Jo', color: '#34C759' },
    ]);
    const calendars = await send<CalendarListEntry[]>('GET', '/calendar/calendars');
    expect(calendars.map((c) => [c.id, c.name, c.color])).toEqual([
      ['demo-family', 'Family', '#34C759'],
      ['demo-p1', 'Robin', '#FF9500'],
      ['demo-p2', 'Kit', '#30B0C7'],
      ['demo-p3', 'Jo', '#34C759'],
      ['demo-holidays', 'Holidays', '#FF9500'],
    ]);
    const { events } = await send<{ events: CalEvent[] }>('GET', '/calendar/events?start=2026-10-12&end=2026-10-19');
    const owners = new Set(events.map((e) => e.personId).filter(Boolean));
    expect([...owners].sort()).toEqual(['p1', 'p2']);
  });

  it('a household of one still gets sample events', async () => {
    const { send } = appFor(':memory:');
    await send('PUT', '/people', [{ name: 'Robin', color: '#FF9500' }]);
    const { events } = await send<{ events: CalEvent[] }>('GET', '/calendar/events?start=2026-10-12&end=2026-10-19');
    expect(events.some((e) => e.title === 'Standup' && e.personId === 'p1')).toBe(true);
    expect(events.every((e) => !e.personId || e.personId === 'p1')).toBe(true);
  });

  it('a database that already exists never sees setup and keeps its people', async () => {
    // A database from before setup existed: the tables are there, and nothing about setup in settings.
    const path = join(dir, 'existing.db');
    const first = openDb(path);
    const people = [{ id: 'sam', name: 'Sam', color: '#AF52DE' }];
    setSetting(first.db, 'people', people);
    first.sqlite.prepare("delete from settings where key = 'setup.pending'").run();
    first.sqlite.prepare("insert into chores (title, person_id, schedule, created_at) values ('Bins', 'sam', '{\"kind\":\"once\",\"date\":\"2026-10-20\"}', unixepoch())").run();
    first.sqlite.close();

    const { send } = appFor(path);
    expect(await send('GET', '/setup')).toEqual({ needed: false, people: [] });
    expect(await send('GET', '/people')).toEqual(people);
    // Opening it again doesn't change that.
    const again = appFor(path);
    expect(await again.send('GET', '/setup')).toEqual({ needed: false, people: [] });
  });

  it('an empty database file left by an older version that never migrated still counts as new', async () => {
    const path = join(dir, 'empty.db');
    new Database(path).close();
    expect(await appFor(path).send('GET', '/setup')).toEqual({ needed: true, people: [] });
  });

  it('a preview never shows setup, even on a copy of a database that is mid-setup', async () => {
    const path = join(dir, 'mid-setup.db');
    const live = appFor(path);
    expect((await live.send<SetupStatus>('GET', '/setup')).needed).toBe(true);
    const preview = appFor(path, { requestId: '7' });
    expect(await preview.send('GET', '/setup')).toEqual({ needed: false, people: [] });
  });

  it('setup survives a restart until it is finished', async () => {
    const path = join(dir, 'restart.db');
    await appFor(path).send('PUT', '/people', [{ name: 'Robin', color: '#FF9500' }]);
    const reopened = appFor(path);
    expect(await reopened.send('GET', '/setup')).toEqual({ needed: true, people: [{ id: 'p1', name: 'Robin', color: '#FF9500' }] });
    await reopened.send('POST', '/setup/done');
    expect((await appFor(path).send<SetupStatus>('GET', '/setup')).needed).toBe(false);
  });
});
