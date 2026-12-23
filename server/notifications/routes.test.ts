import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { CalendarService } from '../calendar/service.ts';
import { openDb } from '../db/index.ts';
import { setSetting } from '../settings.ts';
import { PushService } from './push.ts';
import { device, fakeSender } from './testing.ts';

const version = { commit: 't', describe: 't' };

describe('notifications api', () => {
  let app: ReturnType<typeof createApp>;
  let fake: ReturnType<typeof fakeSender>;

  beforeEach(() => {
    const { db } = openDb(':memory:');
    setSetting(db, 'people', [
      { id: 'alex', name: 'Alex', color: '#007AFF' },
      { id: 'sam', name: 'Sam', color: '#AF52DE' },
    ]);
    fake = fakeSender();
    app = createApp({ db, calendar: new CalendarService(db, null), version, push: new PushService({ db, send: fake.send, log: () => {} }) });
  });

  const post = (path: string, body: unknown) => app.request(`/api/notifications${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  const phone = device('alex-phone');

  it('gives the public key to subscribe with', async () => {
    const config = await (await app.request('/api/notifications/config')).json();
    expect(config).toEqual({ enabled: true, publicKey: expect.stringMatching(/^[A-Za-z0-9_-]{80,}$/) });
    expect(await (await app.request('/api/notifications/config')).json()).toEqual(config);
  });

  it('turns a device on, changes whose it is, and turns it off', async () => {
    expect((await post('/subscriptions/lookup', { endpoint: phone.endpoint })).status).toBe(404);

    const on = await post('/subscriptions', { subscription: phone, personId: 'alex' });
    expect(on.status).toBe(201);
    expect(await on.json()).toEqual({ personId: 'alex' });
    expect(await (await post('/subscriptions/lookup', { endpoint: phone.endpoint })).json()).toEqual({ personId: 'alex' });

    expect((await post('/subscriptions', { subscription: phone, personId: 'sam' })).status).toBe(201);
    expect(await (await post('/subscriptions/lookup', { endpoint: phone.endpoint })).json()).toEqual({ personId: 'sam' });

    expect((await post('/subscriptions/remove', { endpoint: phone.endpoint })).status).toBe(204);
    expect((await post('/subscriptions/lookup', { endpoint: phone.endpoint })).status).toBe(404);
  });

  it('rejects bad subscriptions', async () => {
    const bad = [
      { subscription: phone },
      { subscription: phone, personId: 'stranger' },
      { personId: 'alex' },
      { subscription: { endpoint: phone.endpoint }, personId: 'alex' },
      { subscription: { ...phone, keys: { p256dh: 'short', auth: phone.keys.auth } }, personId: 'alex' },
      // Only real push services: the server posts to this address.
      { subscription: { ...phone, endpoint: 'https://internal.example/hook' }, personId: 'alex' },
      { subscription: { ...phone, endpoint: 'http://web.push.apple.com/abc' }, personId: 'alex' },
      { subscription: { ...phone, endpoint: 'https://web.push.apple.com.evil.example/abc' }, personId: 'alex' },
    ];
    for (const body of bad) expect((await post('/subscriptions', body)).status, JSON.stringify(body)).toBe(400);
    expect((await post('/test', {})).status).toBe(400);
  });

  it('sends a test to that device only', async () => {
    await post('/subscriptions', { subscription: phone, personId: 'alex' });
    await post('/subscriptions', { subscription: device('sam-phone'), personId: 'sam' });

    expect((await post('/test', { endpoint: phone.endpoint })).status).toBe(204);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toMatchObject({ endpoint: phone.endpoint, message: { title: 'Tackboard', url: '/#/settings' } });

    expect((await post('/test', { endpoint: device('unknown').endpoint })).status).toBe(404);
  });

  it('reports a test the push service refused, and forgets a device that has gone', async () => {
    await post('/subscriptions', { subscription: phone, personId: 'alex' });
    fake.replies.set(phone.endpoint, { ok: false, gone: false, error: 'The push service answered 403 BadJwtToken' });
    const refused = await post('/test', { endpoint: phone.endpoint });
    expect(refused.status).toBe(502);
    expect((await refused.json()).error).toContain('BadJwtToken');

    fake.replies.set(phone.endpoint, { ok: false, gone: true, error: '410' });
    expect((await post('/test', { endpoint: phone.endpoint })).status).toBe(404);
    expect((await post('/subscriptions/lookup', { endpoint: phone.endpoint })).status).toBe(404);
  });

  it('is off when the app has no sender (a preview): no key, no new devices, no tests', async () => {
    const { db } = openDb(':memory:');
    const off = createApp({ db, calendar: new CalendarService(db, null), version });
    const send = (path: string, body: unknown) => off.request(`/api/notifications${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
    expect(await (await off.request('/api/notifications/config')).json()).toEqual({ enabled: false });
    expect((await send('/subscriptions', { subscription: phone, personId: 'alex' })).status).toBe(403);
    expect((await send('/test', { endpoint: phone.endpoint })).status).toBe(403);
  });
});
