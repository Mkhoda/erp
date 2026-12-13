// Web Push service worker: shows notifications while no app tab is in the foreground
// (the open app already updates itself over the socket) and focuses/opens the right page on click.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'اعلان جدید', body: event.data ? event.data.text() : '' }; }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some((w) => w.visibilityState === 'visible' && w.focused)) return;
    await self.registration.showNotification(data.title || 'اعلان جدید', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/monochrome-192.png',
      dir: 'rtl',
      lang: 'fa-IR',
      tag: data.tag || undefined,
      renotify: !!data.tag,
      data: { url: data.url || '/dashboard' },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/dashboard';
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if ('focus' in w) { await w.focus(); if ('navigate' in w) { try { await w.navigate(url); } catch {} } return; }
    }
    await self.clients.openWindow(url);
  })());
});
