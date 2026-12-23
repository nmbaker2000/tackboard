// Web push: who has notifications on (one subscription per device, with the person it belongs to) and
// sending to them. The VAPID keys that identify this server to Apple's and Google's push services are
// made on first use and kept in the settings table, never in the repo.
// A feature-request preview runs on a copy of the live database, subscriptions included, so there the
// service is made without a sender (see `startPush`) and never sends anything.
import { eq, inArray } from 'drizzle-orm';
import { generateVAPIDKeys, sendNotification, WebPushError } from 'web-push';
import type { DeviceSubscription, PushMessage } from '../../shared/notifications.ts';
import type { Db } from '../db/index.ts';
import { pushSubscriptions } from '../db/schema.ts';
import { getSetting, setSetting } from '../settings.ts';

type DrizzleDb = Db['db'];

export type VapidKeys = { publicKey: string; privateKey: string };
export type PushTarget = { endpoint: string; p256dh: string; auth: string };
/** `gone`: the push service says the subscription no longer exists (the app was removed, or permission taken away). */
export type SendResult = { ok: true } | { ok: false; gone: boolean; error: string };
export type PushSender = (target: PushTarget, payload: string, vapid: VapidKeys & { subject: string }) => Promise<SendResult>;

const VAPID_SETTING = 'notifications.vapid';
/** How long the push service keeps a notification for a phone that's off or out of signal. */
const TTL_SECONDS = 60 * 60;

/** The real sender. Only `startPush` uses it, so tests and previews can't reach a push service. */
export const webPushSender: PushSender = async (target, payload, vapid) => {
  try {
    await sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, payload, {
      vapidDetails: vapid,
      TTL: TTL_SECONDS,
      urgency: 'high',
    });
    return { ok: true };
  } catch (err) {
    const status = err instanceof WebPushError ? err.statusCode : undefined;
    const detail = err instanceof WebPushError ? `${status} ${String(err.body).trim().slice(0, 200)}` : err instanceof Error ? err.message : String(err);
    return { ok: false, gone: status === 404 || status === 410, error: `The push service answered ${detail}` };
  }
};

export type PushOptions = {
  db: DrizzleDb;
  /** Without one the service is off: nothing is sent and no keys are made. */
  send?: PushSender;
  /** The contact the push services are given with every message: a `mailto:` or `https:` URL. */
  subject?: string;
  log?: (message: string) => void;
};

export class PushService {
  private db: DrizzleDb;
  private send?: PushSender;
  private subject: string;
  private say: (message: string) => void;

  constructor({ db, send, subject = 'https://github.com/nmbaker2000/tackboard', log = (m) => console.log(`[push] ${m}`) }: PushOptions) {
    this.db = db;
    this.send = send;
    this.subject = subject;
    this.say = log;
  }

  get enabled() {
    return Boolean(this.send);
  }

  private vapid(): VapidKeys {
    const saved = getSetting<VapidKeys | null>(this.db, VAPID_SETTING, null);
    if (saved?.publicKey && saved.privateKey) return saved;
    const keys = generateVAPIDKeys();
    setSetting(this.db, VAPID_SETTING, keys);
    this.say('made this server’s VAPID keys');
    return keys;
  }

  /** What a browser subscribes with. Undefined while the service is off. */
  publicKey(): string | undefined {
    return this.enabled ? this.vapid().publicKey : undefined;
  }

  /** Saves a device's subscription, or moves one already saved to another person. */
  subscribe(subscription: DeviceSubscription, personId: string) {
    const values = { endpoint: subscription.endpoint, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, personId };
    this.db
      .insert(pushSubscriptions)
      .values(values)
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { p256dh: values.p256dh, auth: values.auth, personId } })
      .run();
  }

  /** Whose device this is, if it has notifications on. */
  device(endpoint: string): { personId: string } | undefined {
    const row = this.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).get();
    return row ? { personId: row.personId } : undefined;
  }

  /** Someone was removed: their devices stop getting notifications until someone says whose they are now. */
  forgetPerson(personId: string) {
    this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.personId, personId)).run();
  }

  unsubscribe(endpoint: string) {
    this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).run();
  }

  /**
   * Sends to every device of these people (`null`: everyone's). Subscriptions the push service reports as
   * gone are dropped. Never throws: a failed send is logged. Resolves with how many devices it reached.
   */
  async notify(personIds: string[] | null, message: PushMessage): Promise<number> {
    if (!this.send) return 0;
    if (personIds && !personIds.length) return 0;
    const targets = this.db
      .select()
      .from(pushSubscriptions)
      .where(personIds ? inArray(pushSubscriptions.personId, personIds) : undefined)
      .all();
    const results = await Promise.all(targets.map((target) => this.deliver(target, message)));
    return results.filter((r) => r.ok).length;
  }

  /** Sends to one device, for the Settings "send a test" button. Undefined when that device isn't subscribed. */
  async notifyDevice(endpoint: string, message: PushMessage): Promise<SendResult | undefined> {
    const target = this.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).get();
    if (!target) return undefined;
    return this.deliver(target, message);
  }

  private async deliver(target: PushTarget, message: PushMessage): Promise<SendResult> {
    if (!this.send) return { ok: false, gone: false, error: 'Notifications are off.' };
    let result: SendResult;
    try {
      result = await this.send(target, JSON.stringify(message), { ...this.vapid(), subject: this.subject });
    } catch (err) {
      result = { ok: false, gone: false, error: err instanceof Error ? err.message : String(err) };
    }
    if (!result.ok) {
      if (result.gone) this.unsubscribe(target.endpoint);
      this.say(`${result.gone ? 'dropped a subscription that has gone' : 'send failed'} (${new URL(target.endpoint).host}): ${result.error}`);
    }
    return result;
  }
}

/** The push service for the live app. A preview (PREVIEW=1) gets one that never sends. */
export function startPush(db: DrizzleDb, { preview, send = webPushSender, subject }: { preview: boolean; send?: PushSender; subject?: string }): PushService {
  if (preview) {
    console.log('[push] preview: notifications are off');
    return new PushService({ db });
  }
  return new PushService({ db, send, subject });
}
