import { defineFeature } from '../types.ts';
import { hashToOpen } from './device.ts';
import { NotificationsSection } from './NotificationsSettings.tsx';

// A tapped notification: the service worker (web/public/push-sw.js) says which screen it's about.
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type !== 'skylight:open') return;
    const hash = hashToOpen(event.data.url, location.origin);
    if (hash) location.hash = hash;
  });
}

export default defineFeature({
  id: 'notifications',
  settings: { order: 40, component: NotificationsSection },
});
