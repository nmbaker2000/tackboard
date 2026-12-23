import { eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { settings } from './db/schema.ts';

type DrizzleDb = Db['db'];

export function getSetting<T>(db: DrizzleDb, key: string, fallback: T): T {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(db: DrizzleDb, key: string, value: unknown) {
  const json = JSON.stringify(value);
  db.insert(settings)
    .values({ key, value: json, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value: json, updatedAt: new Date() } })
    .run();
}

export function deleteSetting(db: DrizzleDb, key: string) {
  db.delete(settings).where(eq(settings.key, key)).run();
}
