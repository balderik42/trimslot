/* TrimSlot service worker: shows appointment alerts even when the app is closed. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'TrimSlot', {
    body: d.body || '',
    tag: d.tag || undefined,          // a newer delay update replaces the older one
    renotify: !!d.tag,
    icon: 'assets/icon-192.png',
    badge: 'assets/badge-96.png',
    data: { url: d.url || '#/c/bookings' },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || '#/c/bookings', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find(c => c.url.startsWith(self.registration.scope));
    if (w) { await w.focus(); return w.navigate ? w.navigate(target).catch(() => {}) : undefined; }
    return self.clients.openWindow(target);
  })());
});
