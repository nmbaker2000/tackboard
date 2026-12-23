import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { ai } from './ai/index.ts';
import { createApp } from './app.ts';
import { startBackups } from './backup.ts';
import { CalendarService } from './calendar/service.ts';
import { startChoreReminders } from './chores/reminderScheduler.ts';
import { ChoreStore } from './chores/store.ts';
import { config, rootDir } from './config.ts';
import { openDb } from './db/index.ts';
import { serverFeatures, startFeatures } from './features.ts';
import { createFeatureTables } from './featureTables.ts';
import { DealService, startDealScheduler } from './meals/deals/service.ts';
import { allDealStores } from './meals/deals/stores.ts';
import { startPush } from './notifications/push.ts';
import { WeatherService } from './weather.ts';

const stampLog = (fn: (...a: unknown[]) => void) => (...a: unknown[]) => fn(new Date().toISOString(), ...a);
console.log = stampLog(console.log);
console.error = stampLog(console.error);

const { db, sqlite } = openDb(config.dbPath);
await startBackups(sqlite, config.backupDir, { preview: config.preview });

// ops/ scripts restart the app by stopping this PID; the service manager starts it again.
mkdirSync(config.dataDir, { recursive: true }); // DB_PATH can put the database somewhere else
writeFileSync(join(config.dataDir, 'server.pid'), String(process.pid));

const calendar = new CalendarService(db, config.google, fetch, undefined, { preview: config.preview });
console.log(`[calendar] source: ${calendar.status().source}${config.google ? '' : ' (no Google client configured)'}`);

// Web push to our phones: chore reminders, and whatever features send. A preview never sends any.
const push = startPush(db, { preview: config.preview, subject: config.vapidSubject });
const choreReminders = startChoreReminders(new ChoreStore(db), (people, message) => push.notify(people, message), { preview: config.preview });

const preview = config.preview ? { requestId: config.previewRequestId } : undefined;
const weather = new WeatherService(db);
// A feature whose own tables couldn't be made is left out, here and in what's started below.
const features = createFeatureTables(db, serverFeatures);

// Grocery deals: fetched on a schedule while the setting is on. Never scheduled in a preview.
// They and the recipes ask Claude Code, or whatever the AI_ settings in data/.env name (docs/ai.md).
console.log(`[ai] recipes and deals ask: ${ai.description}`);
const deals = new DealService({ db, askJson: ai.askJson, stores: allDealStores(features) });
const dealScheduler = startDealScheduler(deals, { preview: config.preview });

const app = createApp({ db, calendar, weather, features, version: config.version, webDist: config.webDist, preview, deals, push });

// Background work that features start themselves (`start` in server/features.ts).
const stopFeatures = startFeatures(features, { db, sqlite, calendar, weather, deals, push, config });

// There's no login: whoever can reach the port can read and change everything.
if (!['127.0.0.1', 'localhost', '::1'].includes(config.host)) {
  console.log(`[server] WARNING: listening on ${config.host}, not just this computer. Tackboard has no login, so only do this on a network you trust, and never on the open internet.`);
}

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`[server] ${config.version.describe}${preview ? ` PREVIEW of request #${preview.requestId ?? '?'}` : ''} listening on http://${info.address}:${info.port} (data: ${config.dataDir})`);
});

const shutdown = async () => {
  if (dealScheduler) clearInterval(dealScheduler);
  if (choreReminders) clearInterval(choreReminders);
  await stopFeatures();
  sqlite.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// The runner stops a preview with an IPC message: Windows has no SIGTERM to send it.
process.on('message', (message) => {
  if (message === 'shutdown') void shutdown();
});
