// App service worker. Push: shows notifications unless an open page confirms the person already sees the news
// there (lib/push.ts, answerPushChecks), and focuses/opens the right page on click.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Older Chromium browsers only offer a real install to a site whose worker handles page loads. Pages always come
// from the network (nothing is cached, so no stale builds); this only replaces the browser's own offline error.
const OFFLINE_PAGE = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ارزش</title>
<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#0F2A12;color:#fff;font-family:Tahoma,sans-serif;text-align:center}button{font:inherit;padding:10px 28px;border:0;border-radius:12px;background:#fff;color:#0F2A12}</style></head>
<body><div>اتصال به سامانه برقرار نشد. اینترنت خود را بررسی کنید.</div><button onclick="location.reload()">تلاش دوباره</button></body></html>`;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode !== 'navigate' || request.destination !== 'document' || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || /^\/(api|uploads)\//.test(url.pathname)) return;
  event.respondWith(fetch(request).catch(() =>
    new Response(OFFLINE_PAGE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});

// iOS/Safari cancels the subscription when a push shows no notification, so there it is always shown.
const MUST_SHOW = /iPhone|iPad|Macintosh/.test(self.navigator.userAgent) && !/Chrome|Firefox/.test(self.navigator.userAgent);

// On a phone only the chat being read is left out. The page used to work out by itself whether it runs on a phone,
// from the pointer type, and phones with a pen or a mouse were taken for computers.
const PHONE = /Android|iPhone|iPad|Mobile/.test(self.navigator.userAgent);

// Asks a page instead of trusting visibilityState/focused: a phone can still report a closed or frozen app as
// focused, and the notification was then dropped. No answer in time means nobody is looking.
function alreadySeen(win, tag) {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 700);
    ch.port1.onmessage = (e) => { clearTimeout(timer); resolve(!!(e.data && (PHONE ? e.data.reading : e.data.seen))); };
    win.postMessage({ type: 'push:seen?', tag }, [ch.port2]);
  });
}

self.addEventListener('push', (event) => {
  // Declarative push (iOS 18.4+): the system shows the notification and its badge by itself.
  if (event.notification) return;
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'اعلان جدید', body: event.data ? event.data.text() : '' }; }
  event.waitUntil((async () => {
    // Not awaited: a badge that fails or hangs must never keep the notification itself from showing.
    const badge = (async () => {
      if (typeof data.badge !== 'number' || !self.navigator.setAppBadge) return;
      await (data.badge ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge());
    })().catch(() => undefined);
    if (!MUST_SHOW && !data.force) {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const seen = await Promise.all(wins.filter((w) => w.visibilityState === 'visible').map((w) => alreadySeen(w, data.tag)));
      if (seen.some(Boolean)) return;
    }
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
    await badge;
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
