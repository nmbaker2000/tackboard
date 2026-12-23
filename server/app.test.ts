import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { CalendarService } from './calendar/service.ts';
import { openDb } from './db/index.ts';

const version = { commit: 'abc123', describe: 'deploy-1' };

describe('api', () => {
  const { db } = openDb(':memory:');
  const app = createApp({ db, calendar: new CalendarService(db, null), version });

  it('reports health with version', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.version).toEqual(version);
  });

  it('returns JSON 404 for unknown api routes', async () => {
    const res = await app.request('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not found' });
  });

  it('runs migrations', () => {
    const tables = db.$client.prepare("select name from sqlite_master where type='table'").all() as { name: string }[];
    expect(tables.map((t) => t.name)).toContain('settings');
  });

  it('saves the overview layout, dropping bad and repeated ids', async () => {
    expect(await (await app.request('/api/overview/layout')).json()).toEqual({ order: [], enabled: [], disabled: [] });
    const put = await app.request('/api/overview/layout', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ order: ['up-next', 'today', 'today', 'Bad Id!', 7], disabled: ['up-next'], places: { today: 'left', 'up-next': 'middle', 'Bad Id!': 'tr' } }),
    });
    expect(put.status).toBe(200);
    expect(await (await app.request('/api/overview/layout')).json()).toEqual({ order: ['up-next', 'today'], enabled: [], disabled: ['up-next'], places: { today: 'left' } });
  });

  it('mounts feature routes under /api', async () => {
    const hello = () => new Hono().get('/hello', (c) => c.json({ hi: true }));
    const custom = createApp({ db, calendar: new CalendarService(db, null), version, features: [{ id: 'hello', routes: hello }] });
    expect(await (await custom.request('/api/hello')).json()).toEqual({ hi: true });
    expect((await custom.request('/api/chores')).status).toBe(404);
  });
});
