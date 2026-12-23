import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadCustomFeatures } from './custom.ts';

const dir = mkdtempSync(join(tmpdir(), 'skylight-custom-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const add = (id: string, server?: string) => {
  mkdirSync(join(dir, id));
  if (server) writeFileSync(join(dir, id, 'server.ts'), server);
};

describe('loadCustomFeatures', () => {
  it('finds each custom/<id>/server.ts, and reports the ones that cannot be used', async () => {
    add('cats', "export default { id: 'cats' };");
    add('web-only');
    add('misnamed', "export default { id: 'other' };");
    add('meals', "export default { id: 'meals' };");
    add('throws', "throw new Error('oops');");
    writeFileSync(join(dir, 'README.md'), '');
    const { features, problems } = await loadCustomFeatures(['meals'], dir);
    expect(features.map((f) => f.id)).toEqual(['cats']);
    expect(problems).toHaveLength(3);
    expect(problems.join('\n')).toMatch(/custom\/meals has the same id[\s\S]*custom\/misnamed[\s\S]*oops/);
  });

  it('is fine without a custom folder', async () => {
    expect(await loadCustomFeatures([], join(dir, 'nope'))).toEqual({ features: [], problems: [] });
  });
});
