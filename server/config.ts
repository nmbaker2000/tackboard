import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const rootDir = resolve(import.meta.dirname, '..');

function git(...args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

const dataDir = resolve(process.env.DATA_DIR ?? join(rootDir, 'data'));

// Secrets (Google client ID/secret) and local details (which grocery stores) live in data/.env, outside the repo and
// shared by all releases. Grocery store adapters read their own values from it (server/meals/deals/adapter.ts).
const envFile = join(dataDir, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.PORT ?? 3000);
const googleId = process.env.GOOGLE_CLIENT_ID;
const googleSecret = process.env.GOOGLE_CLIENT_SECRET;

/**
 * A feature-request preview (PREVIEW=1) runs on a copy of the live DB. It must not touch real things:
 * no Google Calendar writes, no push notifications, no backups and no nested request runner.
 * Check `config.preview` in each of those places.
 */
const preview = process.env.PREVIEW === '1';

export const config = {
  port,
  preview,
  /** Which feature request this preview is for, shown in the web app's banner. */
  previewRequestId: preview ? process.env.PREVIEW_REQUEST_ID || undefined : undefined,
  // Only Tailscale (`tailscale serve`) and this machine talk to the app directly.
  host: process.env.HOST ?? '127.0.0.1',
  dataDir,
  dbPath: process.env.DB_PATH ?? join(dataDir, 'app.db'),
  backupDir: join(dataDir, 'backups'),
  webDist: join(rootDir, 'dist', 'web'),
  /** The contact sent to Apple's and Google's push services with each notification (`mailto:` or `https:`). Unset: the app's default. */
  vapidSubject: process.env.VAPID_SUBJECT || undefined,
  google:
    googleId && googleSecret
      ? { clientId: googleId, clientSecret: googleSecret, redirectUri: `http://127.0.0.1:${port}/api/google/callback` }
      : null,
  /** From git, or from the build argument APP_COMMIT in a Docker image, which has no git. */
  version: {
    commit: git('rev-parse', '--short', 'HEAD') ?? (process.env.APP_COMMIT || 'unknown'),
    describe: git('describe', '--tags', '--always', '--dirty') ?? (process.env.APP_COMMIT || 'unknown'),
  },
};
