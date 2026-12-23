import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { startBackups } from './backup.ts';
import { CalendarService } from './calendar/service.ts';
import { startChoreReminders } from './chores/reminderScheduler.ts';
import { ChoreStore } from './chores/store.ts';
import { openDb } from './db/index.ts';
import { startPush } from './notifications/push.ts';
import { device, fakeSender } from './notifications/testing.ts';
import { getSetting, setSetting } from './settings.ts';

const version = { commit: 't', describe: 't' };
const googleConfig = { clientId: 'cid', clientSecret: 'secret', redirectUri: 'http://127.0.0.1:3000/api/google/callback' };

/** A calendar service connected to a fake Google, recording every request that isn't a token refresh. */
function googleApp(preview: boolean) {
  const { db } = openDb(':memory:');
  setSetting(db, 'google.tokens', { refreshToken: 'rt', account: 'family@example.com' });
  const calls: string[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'at', expires_in: 3600 });
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url.pathname}`);
    if (method === 'DELETE') return new Response(null, { status: 204 });
    if (method === 'POST') return Response.json({ id: 'new', summary: 'Swim', start: { date: '2026-10-14' }, end: { date: '2026-10-15' } });
    if (url.pathname.endsWith('/calendarList')) return Response.json({ items: [{ id: 'fam', summary: 'Family', accessRole: 'owner' }] });
    return Response.json({ items: [] });
  }) as typeof fetch;
  const calendar = new CalendarService(db, googleConfig, fetchFn, undefined, { preview });
  const app = createApp({ db, calendar, version, preview: preview ? { requestId: '42' } : undefined });
  const writes = () => calls.filter((c) => !c.startsWith('GET'));
  return { app, writes };
}

const newEvent = { title: 'Swim', allDay: true, start: '2026-10-14', end: '2026-10-15', calendarId: 'fam' };
const postEvent = (app: ReturnType<typeof createApp>) =>
  app.request('/api/calendar/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(newEvent) });

describe('PREVIEW=1', () => {
  it('reads Google Calendar but refuses to write to it', async () => {
    const { app, writes } = googleApp(true);
    expect((await app.request('/api/calendar/events?start=2026-10-11&end=2026-10-18')).status).toBe(200);

    const add = await postEvent(app);
    expect(add.status).toBe(403);
    expect((await add.json()).error).toMatch(/preview/);
    expect((await app.request('/api/calendar/events/fam/abc', { method: 'DELETE' })).status).toBe(403);
    expect(writes()).toEqual([]);
  });

  it('writes to Google Calendar as before when off', async () => {
    const { app, writes } = googleApp(false);
    expect((await postEvent(app)).status).toBe(201);
    expect((await app.request('/api/calendar/events/fam/abc', { method: 'DELETE' })).status).toBe(204);
    expect(writes()).toEqual(['POST /calendar/v3/calendars/fam/events', 'DELETE /calendar/v3/calendars/fam/events/abc']);
  });

  it('still lets a preview add events to demo data', async () => {
    const { db } = openDb(':memory:');
    const app = createApp({ db, calendar: new CalendarService(db, null, fetch, undefined, { preview: true }), version });
    const res = await app.request('/api/calendar/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...newEvent, calendarId: 'demo-family' }),
    });
    expect(res.status).toBe(201);
  });

  it('tells the web app it is a preview, and which request', async () => {
    expect(await (await googleApp(true).app.request('/api/health')).json()).toMatchObject({ preview: true, previewRequestId: '42' });
    expect(await (await googleApp(false).app.request('/api/health')).json()).not.toHaveProperty('preview');
  });

  describe('push notifications', () => {
    const message = { title: 'Bins', body: 'Due at 7 PM' };

    it('sends none in a preview, even to the devices copied over with the live database', async () => {
      const { db } = openDb(':memory:');
      const fake = fakeSender();
      startPush(db, { preview: false, send: fake.send }).subscribe(device('alex-phone'), 'alex'); // the live app, before the copy

      const push = startPush(db, { preview: true, send: fake.send });
      expect(push.enabled).toBe(false);
      expect(await push.notify(null, message)).toBe(0);
      expect(await push.notify(['alex'], message)).toBe(0);
      expect(await push.notifyDevice(device('alex-phone').endpoint, message)).toMatchObject({ ok: false });
      expect(fake.sent).toEqual([]);
      expect(getSetting(db, 'notifications.vapid', null)).toBeNull();

      const app = createApp({ db, calendar: new CalendarService(db, null), version, preview: { requestId: '42' }, push });
      expect(await (await app.request('/api/notifications/config')).json()).toEqual({ enabled: false });
      const test = await app.request('/api/notifications/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: device('alex-phone').endpoint }) });
      expect(test.status).toBe(403);
      expect(fake.sent).toEqual([]);
    });

    it('sends as before when off', async () => {
      const { db } = openDb(':memory:');
      const fake = fakeSender();
      const push = startPush(db, { preview: false, send: fake.send });
      push.subscribe(device('alex-phone'), 'alex');
      expect(await push.notify(['alex'], message)).toBe(1);
      expect(fake.sent).toHaveLength(1);
    });

    it('never runs the chore reminder scheduler in a preview', async () => {
      const { db } = openDb(':memory:');
      const store = new ChoreStore(db);
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      // Due this minute with a reminder at the due time: the live scheduler's first check sends it.
      store.create({ title: 'Bins', schedule: { kind: 'once', date: today }, dueTime: `${pad(now.getHours())}:${pad(now.getMinutes())}`, reminderMinutes: 0 });
      const sent: string[] = [];
      const notify = async (_people: string[] | null, m: { title: string }) => void sent.push(m.title);

      expect(startChoreReminders(store, notify, { preview: true })).toBeNull();
      await new Promise((r) => setTimeout(r, 20));
      expect(sent).toEqual([]);

      const timer = startChoreReminders(store, notify, { preview: false });
      clearInterval(timer!);
      await new Promise((r) => setTimeout(r, 20));
      expect(sent).toEqual(['Bins']);
    });
  });

  describe('backups', () => {
    const dirs: string[] = [];
    const tempDir = () => {
      const dir = mkdtempSync(join(tmpdir(), 'skylight-preview-'));
      dirs.push(dir);
      return join(dir, 'backups');
    };
    afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

    it('makes none in a preview', async () => {
      const { sqlite } = openDb(':memory:');
      const dir = tempDir();
      expect(await startBackups(sqlite, dir, { preview: true })).toBeNull();
      expect(existsSync(dir)).toBe(false);
    });

    it('makes the startup and daily backups when off', async () => {
      const { sqlite } = openDb(':memory:');
      const dir = tempDir();
      const timer = await startBackups(sqlite, dir, { preview: false });
      clearInterval(timer!);
      await new Promise((r) => setTimeout(r, 50)); // the daily backup isn't awaited
      const files = readdirSync(dir);
      expect(files.some((f) => f.startsWith('startup-'))).toBe(true);
      expect(files.some((f) => f.startsWith('daily-'))).toBe(true);
    });
  });
});
