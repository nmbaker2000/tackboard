import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../db/index.ts';
import { getSetting } from '../settings.ts';
import { PushService } from './push.ts';
import { device, fakeSender } from './testing.ts';

const message = { title: 'Bins', body: 'Due at 7 PM', url: '/#/chores' };

describe('push service', () => {
  let db: Db['db'];
  let fake: ReturnType<typeof fakeSender>;
  let push: PushService;

  beforeEach(() => {
    db = openDb(':memory:').db;
    fake = fakeSender();
    push = new PushService({ db, send: fake.send, subject: 'mailto:family@example.com', log: () => {} });
  });

  it('makes its VAPID keys once and keeps them in settings', () => {
    expect(getSetting(db, 'notifications.vapid', null)).toBeNull();
    const key = push.publicKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(getSetting<{ publicKey: string; privateKey: string } | null>(db, 'notifications.vapid', null)).toMatchObject({ publicKey: key, privateKey: expect.any(String) });
    // The same after a restart.
    expect(new PushService({ db, send: fake.send }).publicKey()).toBe(key);
  });

  it('sends to the devices of the people named, or to everyone', async () => {
    push.subscribe(device('alex-phone'), 'alex');
    push.subscribe(device('alex-ipad'), 'alex');
    push.subscribe(device('sam-phone'), 'sam');

    expect(await push.notify(['alex'], message)).toBe(2);
    expect(fake.sent.map((s) => s.endpoint)).toEqual([device('alex-phone').endpoint, device('alex-ipad').endpoint]);
    expect(fake.sent[0]).toMatchObject({ message, publicKey: push.publicKey(), subject: 'mailto:family@example.com' });

    expect(await push.notify(null, message)).toBe(3);
    expect(await push.notify([], message)).toBe(0);
    expect(await push.notify(['nobody'], message)).toBe(0);
  });

  it('moves a device to another person instead of adding it twice', async () => {
    push.subscribe(device('phone'), 'alex');
    push.subscribe(device('phone'), 'sam');
    expect(push.device(device('phone').endpoint)).toEqual({ personId: 'sam' });
    expect(await push.notify(null, message)).toBe(1);
    expect(await push.notify(['alex'], message)).toBe(0);
  });

  it('drops a subscription the push service says has gone, and keeps one that only failed', async () => {
    push.subscribe(device('gone'), 'alex');
    push.subscribe(device('flaky'), 'alex');
    push.subscribe(device('fine'), 'alex');
    fake.replies.set(device('gone').endpoint, { ok: false, gone: true, error: '410 Gone' });
    fake.replies.set(device('flaky').endpoint, { ok: false, gone: false, error: '500' });

    expect(await push.notify(['alex'], message)).toBe(1);
    expect(push.device(device('gone').endpoint)).toBeUndefined();
    expect(push.device(device('flaky').endpoint)).toEqual({ personId: 'alex' });
  });

  it('survives a sender that throws', async () => {
    const throwing = new PushService({
      db,
      send: async () => {
        throw new Error('network down');
      },
      log: () => {},
    });
    throwing.subscribe(device('phone'), 'alex');
    expect(await throwing.notify(null, message)).toBe(0);
    expect(throwing.device(device('phone').endpoint)).toBeDefined();
  });

  it('is off without a sender: nothing sent, no keys made', async () => {
    const off = new PushService({ db });
    off.subscribe(device('phone'), 'alex');
    expect(off.enabled).toBe(false);
    expect(off.publicKey()).toBeUndefined();
    expect(await off.notify(null, message)).toBe(0);
    expect(await off.notifyDevice(device('phone').endpoint, message)).toMatchObject({ ok: false });
    expect(getSetting(db, 'notifications.vapid', null)).toBeNull();
  });
});
