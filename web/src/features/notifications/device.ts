// This device's side of push notifications: the browser's permission and its PushSubscription.
// On an iPhone or iPad these exist only in the app added to the Home Screen (iOS 16.4+), not in a Safari tab.
import type { DeviceSubscription } from '../../../../shared/notifications.ts';

/** A VAPID public key (base64url, as the server gives it) → the bytes `pushManager.subscribe` wants. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** The screen a tapped notification asks for: its URL's `#/chores` when it's this app's, else null. */
export function hashToOpen(url: unknown, origin: string): string | null {
  try {
    const target = new URL(String(url), origin);
    return target.origin === origin && target.hash.startsWith('#/') ? target.hash : null;
  } catch {
    return null;
  }
}

export function pushSupported() {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** The app's service worker, or undefined when there is none (a dev server, or a browser that blocks it). */
async function registration() {
  return navigator.serviceWorker.getRegistration();
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

export class PermissionDenied extends Error {}

/**
 * Asks for permission and subscribes. Call it straight from a tap: iOS only shows the permission prompt
 * while handling one, so nothing may be awaited before `requestPermission`.
 */
export async function subscribeDevice(publicKey: string): Promise<DeviceSubscription> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new PermissionDenied();
  const reg = await registration();
  if (!reg) throw new Error('The app isn’t fully installed yet. Close it, open it again and try once more.');
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) };
  let subscription: PushSubscription;
  try {
    subscription = await reg.pushManager.subscribe(options);
  } catch {
    // A subscription left over from other server keys has to go before a new one can be made.
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    subscription = await reg.pushManager.subscribe(options);
  }
  return subscription.toJSON() as DeviceSubscription;
}
