// Checks every screen at phone and iPad size, light and dark, before a PR: `npm run check:layout`.
//
// Builds the app, runs it on a throwaway database filled with awkward sample data (long names, lots of
// ingredients), walks through first-run setup, visits every view, every tab inside a view and the sheet behind each view's + button, and
// looks for things that keep going wrong on real devices (see scripts/layout-audit.ts). Screenshots of every
// state land in layout-report/ for a person, or Claude, to look over; layout-report/report.md sums it up.
//
// Uses the Chrome or Edge already installed, so there's no browser download. CHROME_PATH picks another one.
//   --no-build      skip `vite build` (when dist/web is already current)
//   --only=meals    only views whose id contains this
import { spawn, execSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import { addDays } from 'date-fns';
import { chromium, type Browser, type Page } from 'playwright-core';
import { ymd } from '../shared/dates.ts';
import { auditLayout, type LayoutIssue } from './layout-audit.ts';
import type { LayoutCheck } from './layout-check-types.ts';

const root = resolve(import.meta.dirname, '..');
const reportDir = join(root, 'layout-report');
const port = 3199;
const base = `http://127.0.0.1:${port}`;
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7);

const DEVICES = [
  { name: 'phone', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
  { name: 'ipad', viewport: { width: 1080, height: 810 }, isMobile: false, hasTouch: true },
] as const;
const THEMES = ['light', 'dark'] as const;

type Result = { state: string; device: string; theme: string; shot: string; problems: LayoutIssue[]; warnings: LayoutIssue[] };

async function launchBrowser(): Promise<Browser> {
  if (process.env.CHROME_PATH) return chromium.launch({ executablePath: process.env.CHROME_PATH });
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel });
    } catch {
      // try the next one
    }
  }
  throw new Error('No Chrome or Edge found. Install one of them, or set CHROME_PATH to another Chromium browser, to run the layout check.');
}

async function startServer(): Promise<{ server: ChildProcess; dataDir: string }> {
  const dataDir = mkdtempSync(join(tmpdir(), 'skylight-layout-'));
  // A fresh data dir means no Google account (demo calendar) and no deals.
  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: root,
    // Not a preview, even when this is run from one: no preview banner in the screenshots.
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, DB_PATH: join(dataDir, 'app.db'), PREVIEW: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout?.on('data', (d) => (output += d));
  server.stderr?.on('data', (d) => (output += d));
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return { server, dataDir };
    } catch {
      // not up yet
    }
    if (server.exitCode != null) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  server.kill();
  throw new Error(`The app didn't start on port ${port}:\n${output.slice(-2000)}`);
}

async function api(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(`Seeding ${method} ${path} failed: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

/** Sample data and extra screens for a fork's own features: every custom/<id>/layout-check.ts. */
async function customChecks(): Promise<LayoutCheck[]> {
  const dir = join(root, 'custom');
  const files = (existsSync(dir) ? readdirSync(dir) : []).map((id) => join(dir, id, 'layout-check.ts')).filter((f) => existsSync(f));
  return Promise.all(files.map(async (f) => ((await import(pathToFileURL(f).href)) as { default: LayoutCheck }).default));
}

/** The Overview the sample household has: a tall widget and a single one, with a quadrant free. */
const SAMPLE_LAYOUT = { order: ['today', 'up-next'], enabled: ['today', 'up-next'], disabled: [] as string[], places: { today: 'left', 'up-next': 'tr' } as Record<string, string> };

/** Edit Widgets, and every widget at every size (so one a fork added is checked without being on the sample Overview). */
async function auditWidgets(page: Page, results: Result[], device: string, theme: string) {
  const open = async (hash: string) => {
    await page.goto('about:blank'); // the layout was changed behind the page's back: load it again
    await page.goto(`${base}/#/${hash}`);
    await page.waitForLoadState('networkidle');
  };
  await open('overview?edit=1');
  await audit(page, results, 'overview › edit widgets', device, theme);
  await page.getByRole('button', { name: /^Today, / }).click();
  await audit(page, results, 'overview › edit widgets, one picked', device, theme);
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Add a widget to the top left' }).click();
  await audit(page, results, 'overview › add a widget', device, theme);
  await page.keyboard.press('Escape');
  await audit(page, results, 'overview › edit widgets, with gaps', device, theme);

  const ids = (await page.evaluate(() => window.__tackboardWidgets)) ?? [];
  for (const id of ids) {
    for (const [shape, place] of [['single', 'tl'], ['wide', 'top'], ['tall', 'left']]) {
      // A second widget keeps the grid from giving this one the whole screen.
      const beside = id === 'today' ? 'up-next' : 'today';
      const places = { [id]: place, [beside]: shape === 'tall' ? 'right' : 'br' };
      await api('PUT', '/overview/layout', { order: [id, beside], enabled: [id, beside], disabled: ids.filter((w) => w !== id && w !== beside), places });
      await open('');
      await audit(page, results, `widget › ${id} ${shape}`, device, theme);
    }
  }
  await api('PUT', '/overview/layout', SAMPLE_LAYOUT);
  await open('');
}

/** Sample data chosen to stress layouts: long titles, long ingredient names, every kind of row. */
async function seed(dataDir: string, checks: LayoutCheck[]) {
  const today = new Date();
  // The household, whose ids the rest of the sample data uses. Then setup is over: main() reopens it to check it.
  const [alex, sam] = (await api('PUT', '/people', [
    { name: 'Alex', color: '#007AFF' },
    { name: 'Sam', color: '#AF52DE' },
  ])) as { id: string }[];
  await api('POST', '/setup/done');
  const once = (d: Date) => ({ kind: 'once', date: ymd(d) });
  await api('POST', '/chores', { title: 'Take out the recycling and the yard waste bins to the curb', personId: alex.id, schedule: once(today), dueTime: '19:00', reminderMinutes: 15 });
  await api('POST', '/chores', { title: 'Wipe down the fridge shelves', schedule: once(today) });
  await api('POST', '/chores', { title: 'Water the plants', personId: sam.id, schedule: once(addDays(today, 1)) });
  await api('POST', '/chores', { title: 'Vacuum the stairs', personId: alex.id, schedule: { kind: 'repeat', start: ymd(today), every: 1, unit: 'week' } });

  const recipe = (await api('POST', '/meals/recipes', {
    name: 'Slow Cooker Honey Garlic Chicken Thighs with Roasted Vegetables',
    servings: 4,
    sourceUrl: 'https://example.com/recipes/honey-garlic-chicken',
    videoUrl: 'https://www.tiktok.com/@cook/video/1234567890',
    ingredients: [
      { quantity: 907, unit: 'g', item: 'boneless skinless chicken thighs', category: 'meat' },
      { quantity: 4.93, unit: 'ml', item: 'ground cumin', category: 'pantry' },
      { quantity: 118.29, unit: 'ml', item: 'honey', category: 'pantry' },
      { quantity: 4, unit: 'clove', item: 'garlic', category: 'produce' },
      { quantity: 2, item: 'yellow onion', category: 'produce' },
      { quantity: 1, unit: 'can', item: 'fire roasted diced tomatoes with green chiles', category: 'pantry' },
      { item: 'salt and freshly ground black pepper to taste', category: 'pantry' },
    ],
    steps: ['Season the chicken thighs generously on both sides and lay them in the slow cooker.', 'Whisk the honey, garlic and cumin, pour it over, and cook on low for six hours.'],
    notes: 'Double the sauce if serving over rice.',
  })) as { id: number };
  await api('POST', '/meals/recipes', { name: 'Tacos', servings: 4, ingredients: [{ quantity: 454, unit: 'g', item: 'ground beef', category: 'meat' }] });
  await api('PUT', `/meals/plan/${ymd(today)}`, { recipeId: recipe.id, cookPersonId: sam.id });
  await api('PUT', `/meals/plan/${ymd(addDays(today, 1))}`, { freeText: 'Leftovers', cookPersonId: alex.id });
  await api('POST', '/meals/shopping/extras', { text: 'Paper towels and dish soap' }); // the current trip's list
  for (const text of ['Coffee', 'Bananas', 'Sparkling water, the lime one']) await api('POST', '/meals/shopping/extras', { text });
  await api('PUT', '/meals/shopping/have', { key: 'ground cumin', have: true }); // fills "Already have"
  await api('PUT', '/meals/staples', { item: 'honey', staple: true }); // a pantry staple, in Settings and "Already have"
  await api('PUT', '/meals/shopping/edit', { key: 'salt and freshly ground black pepper to taste', removed: true }); // fills "Removed"
  await api('PUT', '/meals/shopping/edit', { key: 'yellow onion', text: 'One big bag of yellow onions from the farm stand' });
  await api('PUT', '/overview/layout', SAMPLE_LAYOUT);

  const db = new Database(join(dataDir, 'app.db'));
  // A phone with notifications on (the page gets a matching fake subscription below), so Settings shows the whole group.
  db.prepare(`INSERT INTO push_subscriptions (endpoint, p256dh, auth, person_id, created_at) VALUES (?, ?, ?, ?, unixepoch())`).run(FAKE_PUSH.endpoint, FAKE_PUSH.keys.p256dh, FAKE_PUSH.keys.auth, sam.id);
  for (const check of checks) await check.seed?.({ api, db, today });
  db.close();
}

// Nothing is ever sent to it: example.push.apple.com doesn't exist, and the check never taps "Send a Test".
const FAKE_PUSH = { endpoint: 'https://example.push.apple.com/layout-check', keys: { p256dh: 'layout-check-p256dh-key', auth: 'layout-check-auth' } };

/** Runs in the page: this browser "has" the seeded subscription, as an iPhone with notifications on would. */
const fakePushDevice = `(() => {
  const subscription = { ...${JSON.stringify(FAKE_PUSH)}, toJSON() { return ${JSON.stringify(FAKE_PUSH)}; }, async unsubscribe() { return true; } };
  if (!navigator.serviceWorker || !window.Notification) return;
  navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription: async () => subscription } });
  Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
})()`;

/** Puts the database back into first-run setup, as a new install is until someone finishes it. */
function reopenSetup(dataDir: string) {
  const db = new Database(join(dataDir, 'app.db'));
  db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('setup.pending', 'true', unixepoch())").run();
  db.close();
}

const LONG_NAME = 'Bartholomew-Alexander the Third';

/** First-run setup, every step, ending on the app the way a new household would. */
async function auditSetup(page: Page, results: Result[], dataDir: string, device: string, theme: string) {
  reopenSetup(dataDir);
  await page.goto(`${base}/#/`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('heading', { name: 'Welcome to Tackboard' }).waitFor();
  await audit(page, results, 'setup › people', device, theme);
  // A third person with a long name, then removed again so the sample household stays as seeded.
  await page.getByRole('button', { name: 'Add Person' }).click();
  await page.getByLabel('Name of person 3').fill(LONG_NAME);
  await audit(page, results, 'setup › people, one added', device, theme);
  await page.getByRole('button', { name: `Remove ${LONG_NAME}` }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  for (;;) {
    await page.getByRole('button', { name: 'Back' }).waitFor();
    await page.waitForLoadState('networkidle');
    const title = (await page.locator('.setup .large-title').innerText()).trim();
    await audit(page, results, `setup › ${title}`, device, theme);
    const done = page.getByRole('button', { name: 'Done', exact: true });
    if (await done.count()) {
      await done.click();
      break;
    }
    await page.getByRole('button', { name: 'Continue' }).click();
  }
  await page.locator('.topbar').waitFor();
}

// Tabs inside a view (Meals' Dinners / Catalogue / Shopping List), not the main nav.
const TABS = '.panel .segmented button';

async function audit(page: Page, results: Result[], state: string, device: string, theme: string) {
  await page.waitForTimeout(450); // let sheets and tabs finish animating
  const shot = `${state.replace(/[^a-z0-9]+/gi, '-')}.${device}.${theme}.png`;
  await page.screenshot({ path: join(reportDir, shot), fullPage: false });
  const { problems, warnings } = await page.evaluate(auditLayout);
  results.push({ state, device, theme, shot, problems, warnings });
}

async function main() {
  if (!args.includes('--no-build')) {
    console.log('Building…');
    execSync('npx vite build', { cwd: root, stdio: 'ignore' });
  }
  rmSync(reportDir, { recursive: true, force: true });
  mkdirSync(reportDir, { recursive: true });

  const checks = await customChecks();
  const { server, dataDir } = await startServer();
  const browser = await launchBrowser();
  const results: Result[] = [];
  const consoleErrors = new Set<string>();
  try {
    await seed(dataDir, checks);
    for (const device of DEVICES) {
      for (const theme of THEMES) {
        const context = await browser.newContext({ viewport: device.viewport, isMobile: device.isMobile, hasTouch: device.hasTouch, colorScheme: theme, serviceWorkers: 'block' });
        // tsx keeps function names with a `__name` helper the page doesn't have.
        await context.addInitScript('globalThis.__name = (f) => f');
        await context.addInitScript(fakePushDevice);
        const page = await context.newPage();
        page.on('console', (m) => m.type() === 'error' && consoleErrors.add(m.text()));
        page.on('pageerror', (e) => consoleErrors.add(e.message));
        if (!only || 'setup'.includes(only)) await auditSetup(page, results, dataDir, device.name, theme);
        await page.goto(`${base}/#/`);
        await page.waitForLoadState('networkidle');
        const views = ['', 'settings', ...((await page.evaluate(() => window.__tackboardViews)) ?? [])].filter((v) => !only || (v || 'overview').includes(only));
        console.log(`${device.name} ${theme}: ${views.length} screens`);

        for (const view of views) {
          const name = view || 'overview';
          await page.goto(`${base}/#/${view}`);
          await page.waitForLoadState('networkidle');
          await audit(page, results, name, device.name, theme);

          // Not in Settings: its segmented controls change settings (like Appearance) rather than tabs.
          const tabs = page.locator(TABS);
          const count = view === 'settings' ? 0 : await tabs.count();
          for (let i = 0; i < count; i++) {
            const tab = tabs.nth(i);
            const label = ((await tab.innerText()) || `tab ${i + 1}`).trim();
            await tab.click();
            await page.waitForLoadState('networkidle');
            await audit(page, results, `${name} › ${label}`, device.name, theme);
          }

          // The sheet behind the + button (Overview's opens a menu instead, which is audited the same way).
          const fab = page.locator('button.fab');
          if (await fab.count()) {
            await fab.click();
            await audit(page, results, `${name} › + button`, device.name, theme);
            await page.keyboard.press('Escape');
            if (!view) await fab.click().catch(() => {}); // close the add menu
          }
        }

        if (!only || 'overview widgets'.includes(only)) await auditWidgets(page, results, device.name, theme);
        for (const check of checks) {
          if (only && !check.id.includes(only)) continue;
          await check.steps?.({
            page,
            open: async (hash) => {
              await page.goto(`${base}/#/${hash}`);
              await page.waitForLoadState('networkidle');
            },
            audit: (state) => audit(page, results, `${check.id} › ${state}`, device.name, theme),
          });
        }

        // Settings → People with someone being added and someone being removed: the rows, the warning and Save.
        if (!only || 'settings'.includes(only)) {
          await page.goto(`${base}/#/settings`);
          await page.waitForLoadState('networkidle');
          await page.getByRole('button', { name: 'Add Person' }).click();
          await page.getByLabel('Name of person 3').fill(LONG_NAME);
          await page.getByRole('button', { name: 'Remove Sam' }).click();
          await audit(page, results, 'settings › people being edited', device.name, theme);
          await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        }

        // The recipe sheet with a long, imported-looking recipe: where the cramped ingredient rows were.
        if (!only || 'meals'.includes(only)) {
          await page.goto(`${base}/#/meals?tab=catalogue`);
          await page.waitForLoadState('networkidle');
          const card = page.getByText('Slow Cooker Honey Garlic', { exact: false }).first();
          if (await card.count()) {
            await card.click();
            await audit(page, results, 'meals › recipe sheet', device.name, theme);
            await page.keyboard.press('Escape');
          }
        }
        // The shopping dates sheet, behind the Dinners tab's Dates button.
        if (!only || 'meals'.includes(only)) {
          await page.goto(`${base}/#/meals?tab=week`);
          await page.waitForLoadState('networkidle');
          await page.getByRole('button', { name: 'Dates', exact: true }).click();
          await audit(page, results, 'meals › dates sheet', device.name, theme);
          await page.keyboard.press('Escape');
          await page.getByRole('button', { name: 'Add to List', exact: true }).click();
          await audit(page, results, 'meals › add to list sheet', device.name, theme);
          await page.keyboard.press('Escape');
          // Stepped to other dates, where "This Week" joins the row of buttons.
          await page.getByRole('button', { name: 'Next dates' }).click();
          await audit(page, results, 'meals › Dinners next dates', device.name, theme);
        }

        // A shopping item's Edit sheet, behind each row's Edit button.
        if (!only || 'meals'.includes(only)) {
          await page.goto(`${base}/#/meals?tab=shopping`);
          await page.waitForLoadState('networkidle');
          await page.getByRole('button', { name: /^Edit One big bag/ }).click();
          await audit(page, results, 'meals › shopping item sheet', device.name, theme);
          await page.keyboard.press('Escape');
          // Scrolled down to the list: on a phone the whole panel scrolls so the list can fill the screen.
          await page.locator('.shopping-groups').evaluate((el) => el.scrollIntoView());
          await audit(page, results, 'meals › shopping list scrolled', device.name, theme);
          // The next dates, where nothing is planned: the list starts empty and can still be added to.
          await page.getByRole('button', { name: 'Next dates' }).click();
          await audit(page, results, 'meals › Shopping List next dates', device.name, theme);
          await page.getByRole('button', { name: 'Add to List', exact: true }).click();
          await audit(page, results, 'meals › add to next list sheet', device.name, theme);
          await page.keyboard.press('Escape');
        }

        // A chore with a due time and a reminder: the sheet's longest form.
        if (!only || 'chores'.includes(only)) {
          await page.goto(`${base}/#/chores`);
          await page.waitForLoadState('networkidle');
          const timed = page.getByText('Take out the recycling', { exact: false }).first();
          if (await timed.count()) {
            await timed.click();
            await audit(page, results, 'chores › chore sheet with reminder', device.name, theme);
            await page.locator('select[aria-label="Reminder"]').scrollIntoViewIfNeeded();
            await audit(page, results, 'chores › chore sheet reminder row', device.name, theme);
            await page.keyboard.press('Escape');
          }
        }

        // Settings scrolled to Notifications, with this "device" subscribed.
        if (!only || 'settings'.includes(only)) {
          await page.goto(`${base}/#/settings`);
          await page.waitForLoadState('networkidle');
          await page.getByRole('button', { name: 'Send a Test Notification' }).scrollIntoViewIfNeeded();
          await audit(page, results, 'settings › notifications', device.name, theme);
        }

        // "Who did it?" for a shared chore: it used to open inside the screen and run off the bottom.
        if (!only || 'chores'.includes(only)) {
          await page.goto(`${base}/#/chores`);
          await page.waitForLoadState('networkidle');
          const shared = page.locator('.chore-card:has(.either-badge) .chore-check').first();
          if (await shared.count()) {
            await shared.click();
            await audit(page, results, 'chores › who did it', device.name, theme);
            await page.keyboard.press('Escape');
          }
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
    // Windows keeps the database locked until the server has really gone.
    const exited = new Promise((r) => server.once('exit', r));
    server.kill();
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
    try {
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      console.warn(`Couldn't delete the sample data in ${dataDir}; it's safe to delete by hand.`);
    }
  }

  writeReport(results, [...consoleErrors]);
  const failed = results.filter((r) => r.problems.length);
  console.log(`\n${results.length} screens checked: ${failed.length} with problems, ${consoleErrors.size} console errors.`);
  console.log(`Report: layout-report/report.md (screenshots alongside)`);
  for (const r of failed) for (const p of r.problems) console.log(`  ✗ ${r.state} [${r.device} ${r.theme}] ${p.kind}: ${p.detail}`);
  for (const e of consoleErrors) console.log(`  ✗ console: ${e}`);
  process.exitCode = failed.length || consoleErrors.size ? 1 : 0;
}

function writeReport(results: Result[], consoleErrors: string[]) {
  const lines = ['# Layout check', '', `${new Date().toISOString()}. Phone 375×812 and iPad 1080×810, light and dark.`, ''];
  const failed = results.filter((r) => r.problems.length);
  lines.push(failed.length || consoleErrors.length ? `**${failed.length} screens with problems.**` : '**No problems found.** Still look over the screenshots: the check can’t see blur, contrast or clumsy layouts.', '');
  if (consoleErrors.length) lines.push('## Console errors', '', ...consoleErrors.map((e) => `- ${e}`), '');
  for (const r of results) {
    if (!r.problems.length && !r.warnings.length) continue;
    lines.push(`## ${r.state} · ${r.device} · ${r.theme}`, '', `![](${r.shot})`, '');
    lines.push(...r.problems.map((p) => `- ✗ **${p.kind}:** ${p.detail}`));
    lines.push(...r.warnings.map((w) => `- ⚠ ${w.kind}: ${w.detail}`), '');
  }
  lines.push('## All screenshots', '', ...results.map((r) => `- [${r.state} · ${r.device} · ${r.theme}](${r.shot})`));
  writeFileSync(join(reportDir, 'report.md'), lines.join('\n'));
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
