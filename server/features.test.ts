// Guards the rules docs/features.md gives a feature's API: paths start with the feature id, and no
// two features (or the shell's own routes) answer the same path.
import { describe, expect, it, vi } from 'vitest';
import { CalendarService } from './calendar/service.ts';
import { openDb } from './db/index.ts';
import { createFeatureTables } from './featureTables.ts';
import { customProblems, serverFeatures, startFeatures, type FeatureContext, type StartContext } from './features.ts';
import { overviewRoutes } from './overview.ts';
import { peopleRoutes } from './people.ts';
import { WeatherService } from './weather.ts';

/** Paths from before the rule that a new feature shouldn't copy: Google's sign-in redirect is registered with Google as /api/google/callback. */
const EXTRA_PREFIXES: Record<string, string[]> = { calendar: ['google'] };

const { db } = openDb(':memory:');
const ctx: FeatureContext = { db, calendar: new CalendarService(db, null), weather: new WeatherService(db) };
const routesOf = (app: { routes: { method: string; path: string }[] }) => app.routes.filter((r) => r.method !== 'ALL');
createFeatureTables(db, serverFeatures);
const features = serverFeatures.flatMap((f) => (f.routes ? [{ id: f.id, routes: routesOf(f.routes(ctx)) }] : []));

describe('server features', () => {
  it('all load from custom/ too', () => {
    expect(customProblems).toEqual([]);
  });

  it('have unique ids', () => {
    const ids = serverFeatures.map((f) => f.id);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it.each(features)('$id: every path starts with /$id', ({ id, routes }) => {
    expect(routes.length).toBeGreaterThan(0);
    const prefixes = [id, ...(EXTRA_PREFIXES[id] ?? [])];
    const stray = routes.filter((r) => !prefixes.some((p) => r.path === `/${p}` || r.path.startsWith(`/${p}/`)));
    expect(stray.map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });

  it('never register the same method and path twice', () => {
    const core = [...routesOf(peopleRoutes(db)), ...routesOf(overviewRoutes(db))];
    const all = [...core, ...features.flatMap((f) => f.routes)].map((r) => `${r.method} ${r.path}`);
    expect(all.filter((r, i) => all.indexOf(r) !== i)).toEqual([]);
  });
});

describe('startFeatures', () => {
  it('starts and stops each feature, and one that fails does not stop the others', async () => {
    const log: string[] = [];
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stop = startFeatures(
      [
        { id: 'broken', start: () => { throw new Error('no'); } },
        { id: 'none' },
        { id: 'fine', start: () => { log.push('start'); return () => void log.push('stop'); } },
      ],
      {} as StartContext,
    );
    expect(log).toEqual(['start']);
    await stop();
    expect(log).toEqual(['start', 'stop']);
    expect(quiet).toHaveBeenCalledOnce();
    quiet.mockRestore();
  });
});
