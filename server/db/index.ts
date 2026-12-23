import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.ts';

export type Db = ReturnType<typeof openDb>;

export function openDb(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  // A file with no tables is a new install: it starts with first-run setup (server/setup.ts). One that already
  // has tables is in use, and never sees setup.
  const brandNew = (sqlite.prepare("select count(*) as n from sqlite_master where type = 'table'").get() as { n: number }).n === 0;
  migrate(db, { migrationsFolder: join(import.meta.dirname, 'migrations') });
  if (brandNew) sqlite.prepare("insert or ignore into settings (key, value, updated_at) values ('setup.pending', 'true', unixepoch())").run();
  return { db, sqlite };
}
