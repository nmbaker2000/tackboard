// Push notification types shared by the server API and the web app.

/** What a notification shows. `url` is where tapping it goes (`/#/chores`); `tag` replaces an earlier one with the same tag. */
export type PushMessage = { title: string; body?: string; url?: string; tag?: string };

/** `GET /api/notifications/config`. Off (no key) in a feature-request preview. */
export type NotificationsConfig = { enabled: boolean; publicKey?: string };

/** The browser's `PushSubscription.toJSON()`. */
export type DeviceSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

/** A device with notifications on, and whose it is. */
export type DeviceInfo = { personId: string };
