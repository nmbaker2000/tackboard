// Guards the migrations folder: a schema change without `npx drizzle-kit generate`, or two branches
// that each generated the same migration number, fails here instead of on the fridge.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from 'drizzle-kit/api';
import { describe, expect, it } from 'vitest';
import * as schema from './schema.ts';

const dir = join(import.meta.dirname, 'migrations');
const journal = JSON.parse(readFileSync(join(dir, 'meta', '_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
const number = (idx: number) => String(idx).padStart(4, '0');

describe('migrations', () => {
  it('are numbered in order, one file and one snapshot each', () => {
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, i) => i));
    for (const { idx, tag } of journal.entries) expect(tag.slice(0, 5), `migration ${tag} should be number ${number(idx)}`).toBe(`${number(idx)}_`);

    const tags = journal.entries.map((e) => e.tag);
    const sqlFiles = readdirSync(dir).filter((f) => f.endsWith('.sql'));
    expect(sqlFiles.sort(), 'every .sql file is in meta/_journal.json, and the other way round').toEqual(tags.map((t) => `${t}.sql`).sort());

    const snapshots = readdirSync(join(dir, 'meta')).filter((f) => f.endsWith('_snapshot.json'));
    expect(snapshots.sort()).toEqual(journal.entries.map((e) => `${number(e.idx)}_snapshot.json`).sort());
  });

  it('match server/db/schema.ts (if this fails, run `npx drizzle-kit generate` and commit the migration)', async () => {
    const last = journal.entries.at(-1)!;
    const snapshot = JSON.parse(readFileSync(join(dir, 'meta', `${number(last.idx)}_snapshot.json`), 'utf8'));
    const current = await generateSQLiteDrizzleJson(schema, snapshot.id);
    expect(await generateSQLiteMigration(snapshot, current)).toEqual([]);
  });
});
