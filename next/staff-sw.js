/* ishur back office · alerts service worker (05/12/2026). Scope /next/. It does ONE thing: shows the alert of an
   empty Web Push (worker/staff-push.js) and opens the inbox on a tap. It never caches and never touches a request. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  e.waitUntil(self.registration.showNotification('ishur · תשובה חדשה', {
    body: 'לקוח ענה בשיחה שמשויכת אליך. פתחו את האינבוקס.', tag: 'ishur-inbox', renotify: true, lang: 'he', dir: 'rtl',
    icon: '/assets/icons/icon-192.png?v=2', badge: '/assets/icons/icon-192.png?v=2', data: { url: '/next/inbox.html?own=mine' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/next/inbox.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.indexOf('/next/inbox.html') >= 0 && 'focus' in w) return w.focus();
    return self.clients.openWindow(url);
  }));
});
