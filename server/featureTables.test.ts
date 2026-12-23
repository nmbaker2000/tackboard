import { describe, expect, it, vi } from 'vitest';
import { openDb } from './db/index.ts';
import { createFeatureTables } from './featureTables.ts';

describe('createFeatureTables', () => {
  const first = 'CREATE TABLE custom_cats (id INTEGER PRIMARY KEY)';
  const second = 'ALTER TABLE custom_cats ADD COLUMN name TEXT';

  it('runs each script once, and later ones when they are added', () => {
    const { db, sqlite } = openDb(':memory:');
    const columns = () => (sqlite.pragma('table_info(custom_cats)') as { name: string }[]).map((c) => c.name);
    createFeatureTables(db, [{ id: 'cats', tables: [first] }]);
    createFeatureTables(db, [{ id: 'cats', tables: [first] }]);
    expect(columns()).toEqual(['id']);
    expect(createFeatureTables(db, [{ id: 'cats', tables: [first, second] }])).toHaveLength(1);
    expect(columns()).toEqual(['id', 'name']);
  });

  it('leaves out a feature whose script fails, and undoes that script', () => {
    const { db, sqlite } = openDb(':memory:');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ok = createFeatureTables(db, [{ id: 'bad', tables: [`${first}; NOT SQL`] }, { id: 'fine' }]);
    expect(ok.map((f) => f.id)).toEqual(['fine']);
    expect(sqlite.pragma('table_info(custom_cats)')).toEqual([]);
    quiet.mockRestore();
  });
});
