import { Hono } from 'hono';
import type { DeviceInfo, DeviceSubscription, NotificationsConfig } from '../../shared/notifications.ts';
import { errorHandler, HttpError, jsonObject } from '../http.ts';
import type { PushService } from './push.ts';

// The server posts to whatever endpoint a device hands it, so only the push services browsers really use.
const PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

function endpointParam(raw: unknown): string {
  let url: URL | undefined;
  try {
    url = new URL(typeof raw === 'string' ? raw : '');
  } catch {
    // handled below
  }
  if (!url || url.protocol !== 'https:' || !PUSH_HOSTS.some((host) => host.test(url.hostname)) || url.href.length > 2000) {
    throw new HttpError('That isn’t a push subscription this app can send to.');
  }
  return url.href;
}

function subscriptionParam(raw: unknown): DeviceSubscription {
  const s = (raw ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const key = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{16,200}=*$/.test(v) ? v : null);
  const p256dh = key(s.keys?.p256dh);
  const auth = key(s.keys?.auth);
  if (!p256dh || !auth) throw new HttpError('The subscription is missing its keys.');
  return { endpoint: endpointParam(s.endpoint), keys: { p256dh, auth } };
}

/** `people` returns the valid person ids. */
export function notificationRoutes(push: PushService, people: () => string[]) {
  const app = new Hono();

  app.onError(errorHandler('notifications', 'Notification request failed'));

  const requireOn = () => {
    if (!push.enabled) throw new HttpError('Notifications are off in a preview.', 403);
  };
  const personParam = (raw: unknown) => {
    if (typeof raw !== 'string' || !people().includes(raw)) throw new HttpError('Pick who this device belongs to.');
    return raw;
  };

  app.get('/notifications/config', (c) => {
    const publicKey = push.publicKey();
    return c.json<NotificationsConfig>(publicKey ? { enabled: true, publicKey } : { enabled: false });
  });

  // Turn notifications on for a device, or change who it belongs to.
  app.post('/notifications/subscriptions', async (c) => {
    requireOn();
    const body = await jsonObject(c);
    const personId = personParam(body.personId);
    push.subscribe(subscriptionParam(body.subscription), personId);
    return c.json<DeviceInfo>({ personId }, 201);
  });

  // The endpoint is as good as a password for sending to that device, so it travels in the body, not the URL.
  app.post('/notifications/subscriptions/lookup', async (c) => {
    const device = push.device(endpointParam((await jsonObject(c)).endpoint));
    if (!device) throw new HttpError('Notifications aren’t on for this device.', 404);
    return c.json<DeviceInfo>(device);
  });

  app.post('/notifications/subscriptions/remove', async (c) => {
    push.unsubscribe(endpointParam((await jsonObject(c)).endpoint));
    return c.body(null, 204);
  });

  app.post('/notifications/test', async (c) => {
    requireOn();
    const result = await push.notifyDevice(endpointParam((await jsonObject(c)).endpoint), {
      title: 'Tackboard',
      body: 'Notifications are working on this device.',
      url: '/#/settings',
      tag: 'test',
    });
    if (!result) throw new HttpError('Notifications aren’t on for this device.', 404);
    if (!result.ok) throw new HttpError(result.gone ? 'This device’s subscription has expired. Turn notifications on again.' : `The test couldn’t be sent. ${result.error}`, result.gone ? 404 : 502);
    return c.body(null, 204);
  });

  return app;
}
