import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';

const DAILY_KEEP = 30;
const STARTUP_KEEP = 10;

// Local time, so "today's" backup matches the household's day, not UTC.
const stamp = (d = new Date()) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().replace(/[:.]/g, '-').slice(0, 19);

function prune(dir: string, prefix: string, keep: number) {
  const files = readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith('.db')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) rmSync(join(dir, f));
}

/** Copy the live database safely (SQLite online backup works with WAL). */
export async function backup(sqlite: Database.Database, dir: string, kind: 'daily' | 'startup') {
  mkdirSync(dir, { recursive: true });
  const name = kind === 'daily' ? `daily-${stamp().slice(0, 10)}.db` : `startup-${stamp()}.db`;
  await sqlite.backup(join(dir, name));
  prune(dir, `${kind}-`, kind === 'daily' ? DAILY_KEEP : STARTUP_KEEP);
  return name;
}

/** One backup per calendar day; checked hourly so a sleeping/rebooted PC still catches up. */
export function scheduleDailyBackups(sqlite: Database.Database, dir: string) {
  const run = () => {
    const today = `daily-${stamp().slice(0, 10)}.db`;
    mkdirSync(dir, { recursive: true });
    if (readdirSync(dir).includes(today)) return;
    backup(sqlite, dir, 'daily')
      .then((name) => console.log(`[backup] wrote ${name}`))
      .catch((err) => console.error('[backup] failed', err));
  };
  run();
  return setInterval(run, 60 * 60 * 1000);
}

/** The startup backup plus daily ones. A preview runs on a throwaway copy of the DB, so it makes none. */
export async function startBackups(sqlite: Database.Database, dir: string, { preview }: { preview: boolean }) {
  if (preview) {
    console.log('[backup] preview: backups are off');
    return null;
  }
  await backup(sqlite, dir, 'startup');
  return scheduleDailyBackups(sqlite, dir);
}
