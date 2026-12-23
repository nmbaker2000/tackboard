// The household: who lives here, with a colour each. Kept in the `people` setting and edited in Settings → People
// (and in first-run setup, server/setup.ts).
//
// A person's id is stored on chores, completions, meal plans, calendar prefs and calendar events,
// so ids are made here, never change and are never handed out twice.
//
// Removing someone: features that point at people tidy up through `personRemoved` in server/features.ts.
// Chores assigned to them go back to anyone, they stop being the cook on planned dinners, and calendars stop being
// theirs. History keeps the id: who ticked off a chore, and events already tagged with
// them in Google Calendar. The web app shows those without a name or colour (`personById` finds nobody).
import { Hono } from 'hono';
import type { Person } from '../shared/calendar.ts';
import type { Db } from './db/index.ts';
import { errorHandler, HttpError } from './http.ts';
import { getSetting, setSetting } from './settings.ts';

type DrizzleDb = Db['db'];

const PEOPLE_KEY = 'people';
/** The number in the next new id (`p7`). Only ever goes up, so a removed person's id is never reused. */
const NEXT_ID_KEY = 'people.nextId';

export const MAX_PEOPLE = 12;
export const DEFAULT_COLOR = '#8E8E93';

/** Everyone in the household. Empty on a new database, until first-run setup saves them. */
export function getPeople(db: DrizzleDb) {
  return getSetting<Person[]>(db, PEOPLE_KEY, []);
}

const cleanName = (raw: unknown) => (typeof raw === 'string' ? raw : '').trim().slice(0, 40) || 'Someone';
const cleanColor = (raw: unknown) => (typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw : DEFAULT_COLOR);

/**
 * Saves the whole household from `body`, a list of `{ id?, name, color }`:
 * an entry with a current person's id renames or recolours them, an entry without one (or with an id nobody
 * has) is a new person and gets a new id, and anyone left out is removed. Returns the saved list and who was removed.
 */
export function savePeople(db: DrizzleDb, body: unknown): { people: Person[]; removed: string[] } {
  if (!Array.isArray(body) || body.length === 0) throw new HttpError('At least one person is required.');
  if (body.length > MAX_PEOPLE) throw new HttpError(`That's more than ${MAX_PEOPLE} people.`);
  const current = getPeople(db);
  const known = new Set(current.map((p) => p.id));
  const used = new Set<string>();
  let next = getSetting<number>(db, NEXT_ID_KEY, 1);
  const newId = () => {
    let id = `p${next++}`;
    while (known.has(id)) id = `p${next++}`;
    return id;
  };

  const people = body.map((raw): Person => {
    const entry = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const existing = typeof entry.id === 'string' && known.has(entry.id);
    if (existing && used.has(entry.id as string)) throw new HttpError('The same person is listed twice.');
    const id = existing ? (entry.id as string) : newId();
    used.add(id);
    return { id, name: cleanName(entry.name), color: cleanColor(entry.color) };
  });

  const removed = current.filter((p) => !used.has(p.id)).map((p) => p.id);
  // The counter first: if the second write failed, an id would be skipped, never reused.
  setSetting(db, NEXT_ID_KEY, next);
  setSetting(db, PEOPLE_KEY, people);
  return { people, removed };
}

/** `onRemoved` runs once for each person a save removes, after the new list is stored. */
export function peopleRoutes(db: DrizzleDb, onRemoved: (personId: string) => void = () => {}) {
  const app = new Hono();
  app.onError(errorHandler('people', 'Saving people failed'));
  app.get('/people', (c) => c.json(getPeople(db)));
  app.put('/people', async (c) => {
    const { people, removed } = savePeople(db, await c.req.json().catch(() => null));
    for (const id of removed) onRemoved(id);
    return c.json(people);
  });
  return app;
}
