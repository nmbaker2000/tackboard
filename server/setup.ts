// First-run setup: a brand-new database opens on a short setup screen (who lives here, then optional weather and
// Google Calendar) instead of the Overview.
//
// "Brand new" is decided once, in openDb: a database file with no tables in it gets the `setup.pending` setting
// as it's created. A database that existed before this (every install already in use) never has it, so it never
// sees setup. Neither does a feature-request preview, which runs on a copy of a live database.
import { Hono } from 'hono';
import type { SetupStatus } from '../shared/setup.ts';
import type { Db } from './db/index.ts';
import { getPeople } from './people.ts';
import { deleteSetting, getSetting } from './settings.ts';

type DrizzleDb = Db['db'];

export const SETUP_PENDING_KEY = 'setup.pending';

export function setupStatus(db: DrizzleDb, { preview = false } = {}): SetupStatus {
  const needed = !preview && getSetting<boolean>(db, SETUP_PENDING_KEY, false) === true;
  // The people entered so far, so setup picks up where it left off on another device or after a reload.
  return { needed, people: needed ? getPeople(db) : [] };
}

/** Setup saves the household with `PUT /people`, like Settings does; this only reports and ends it. */
export function setupRoutes(db: DrizzleDb, options: { preview?: boolean } = {}) {
  const app = new Hono();
  app.get('/setup', (c) => c.json(setupStatus(db, options)));
  app.post('/setup/done', (c) => {
    deleteSetting(db, SETUP_PENDING_KEY);
    return c.json(setupStatus(db, options));
  });
  return app;
}
