import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { sql } from 'drizzle-orm';
import type { CalendarService } from './calendar/service.ts';
import type { Db } from './db/index.ts';
import { serverFeatures, type FeatureContext, type ServerFeature } from './features.ts';
import { blockCrossSite } from './crossSite.ts';
import { createFeatureTables } from './featureTables.ts';
import { overviewRoutes } from './overview.ts';
import { peopleRoutes } from './people.ts';
import { setupRoutes } from './setup.ts';
import { WeatherService } from './weather.ts';

export type AppOptions = {
  db: Db['db'];
  calendar: CalendarService;
  /** Defaults to one that talks to Open-Meteo. */
  weather?: WeatherService;
  version: { commit: string; describe: string };
  webDist?: string;
  /** Defaults to every feature in features.ts. */
  features?: ServerFeature[];
  /** Grocery deals, made once in index.ts. */
  deals?: FeatureContext['deals'];
  /** Web push, made once in index.ts. */
  push?: FeatureContext['push'];
  /** Set when running as a feature-request preview (PREVIEW=1); the web app shows a banner. */
  preview?: { requestId?: string };
};

export function createApp({ db, calendar, weather = new WeatherService(db), version, webDist, features: wanted = serverFeatures, preview, deals, push }: AppOptions) {
  const app = new Hono();
  const startedAt = new Date().toISOString();
  const features = createFeatureTables(db, wanted);

  app.use('/api/*', blockCrossSite);

  app.get('/api/health', (c) => {
    let dbOk = true;
    try {
      db.run(sql`select 1`);
    } catch {
      dbOk = false;
    }
    const previewInfo = preview ? { preview: true, previewRequestId: preview.requestId } : {};
    return c.json({ ok: dbOk, version, startedAt, now: new Date().toISOString(), ...previewInfo }, dbOk ? 200 : 503);
  });

  const ctx: FeatureContext = { db, calendar, weather, deals, push };
  // Removing someone in Settings lets every feature drop what pointed at them.
  const personRemoved = (personId: string) => {
    for (const feature of features) feature.personRemoved?.(ctx, personId);
  };
  app.route('/api', peopleRoutes(db, personRemoved));
  app.route('/api', setupRoutes(db, { preview: Boolean(preview) }));
  app.route('/api', overviewRoutes(db));
  for (const feature of features) if (feature.routes) app.route('/api', feature.routes(ctx));

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

  if (webDist && existsSync(webDist)) {
    // serveStatic resolves `root` against the working directory.
    const root = relative(process.cwd(), webDist) || '.';
    app.use('/*', serveStatic({ root }));
    // Single-page app: unknown paths get index.html.
    app.get('*', serveStatic({ root, path: 'index.html' }));
  } else if (webDist) {
    // Started without building first: say so, rather than an empty 404.
    app.get('*', (c) => c.text('Tackboard is running, but the web app has not been built yet. Run "npm run build" in the project folder, then restart.', 503));
  }

  return app;
}
