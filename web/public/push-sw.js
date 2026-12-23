// Push notifications for the service worker. vite-plugin-pwa generates the worker itself (generateSW)
// and pulls this file in with `workbox.importScripts` (vite.config.ts), so it is plain JavaScript that
// runs as-is. The server sends `{ title, body, url, tag }` (shared/notifications.ts).

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : '' };
  }
  // iOS takes push permission away from an app whose pushes don't show a notification, so always show one.
  event.waitUntil(
    self.registration.showNotification(message.title || 'Tackboard', {
      body: message.body || '',
      tag: message.tag,
      icon: '/icon-192.png',
      data: { url: message.url || '/' },
    }),
  );
});

// Tapping a notification opens the screen it is about (`/#/chores`), in the app that's already open if there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => w.focused) || windows[0];
      if (!open) return self.clients.openWindow(url);
      // The page changes screen itself (web/src/features/notifications/feature.tsx): a hash change needs no reload.
      open.postMessage({ type: 'skylight:open', url });
      return open.focus();
    })(),
  );
});
