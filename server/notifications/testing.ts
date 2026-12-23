// A push sender for tests: records what would have been sent instead of talking to a push service.
import type { DeviceSubscription, PushMessage } from '../../shared/notifications.ts';
import type { PushSender, SendResult } from './push.ts';

export function fakeSender() {
  const sent: Array<{ endpoint: string; message: PushMessage; publicKey: string; subject: string }> = [];
  /** endpoint → what the push service answers for it, instead of success. */
  const replies = new Map<string, SendResult>();
  const send: PushSender = async (target, payload, vapid) => {
    const reply = replies.get(target.endpoint);
    if (reply) return reply;
    sent.push({ endpoint: target.endpoint, message: JSON.parse(payload) as PushMessage, publicKey: vapid.publicKey, subject: vapid.subject });
    return { ok: true };
  };
  return { send, sent, replies };
}

/** A subscription as an iPhone would give it. */
export const device = (name: string): DeviceSubscription => ({
  endpoint: `https://web.push.apple.com/${name}`,
  keys: { p256dh: `p256dh-key-of-${name}-padded-out`, auth: `auth-secret-${name}-padded` },
});
