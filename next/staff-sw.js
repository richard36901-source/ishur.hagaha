/* ishur back office · alerts service worker (05/12/2026). Scope /next/. It shows the alert of an empty Web Push
   (worker/staff-push.js) and opens the right screen on a tap. It never caches and never touches a page's request.
   16/12: two kinds of alert. The push is still empty, so the worker asks our API what it is about, with its own push
   address as the proof (POST /api/staff-push-kind). The answer is a kind and, for a task, the task id; never a name or a text.
     task   → "משימה חדשה", a tap opens the tasks panel on that task
     inbox  → a customer answered a conversation that is yours (as before), a tap opens the inbox
   No answer within 3 seconds, or nothing known about this push → one neutral line (an alert is always shown; a silent push can cost the subscription). */
const API = /^(staging\.ishur\.io|localhost|127\.0\.0\.1)$/.test(self.location.hostname) || /\.(pages|workers)\.dev$/.test(self.location.hostname) ? 'https://go-staging.ishur.io' : 'https://go.ishur.io';
const ICON = '/assets/icons/icon-192.png?v=2';
const base = { lang: 'he', dir: 'rtl', renotify: true, icon: ICON, badge: ICON };
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
function kindOfPush() {
  const ask = self.registration.pushManager.getSubscription().then((sub) => (sub
    ? fetch(API + '/api/staff-push-kind', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).then((r) => r.json())
    : null));
  return Promise.race([ask, new Promise((ok) => setTimeout(() => ok(null), 3000))]).catch(() => null);
}
self.addEventListener('push', (e) => {
  e.waitUntil(kindOfPush().then((j) => {
    if (j && j.ok && j.kind === 'task' && /^t[in][A-Za-z0-9]{8,40}$/.test(String(j.id || ''))) {
      return self.registration.showNotification('ishur · משימה חדשה', { ...base, body: 'נפתחה משימה חדשה בשבילך. לחיצה פותחת אותה.', tag: 'ishur-task-' + j.id, data: { url: '/next/admin.html#team=' + j.id, page: '/next/' } });
    }
    if (j && j.ok && j.kind === 'inbox') {
      return self.registration.showNotification('ishur · תשובה חדשה', { ...base, body: 'לקוח ענה בשיחה שמשויכת אליך. פתחו את האינבוקס.', tag: 'ishur-inbox', data: { url: '/next/inbox.html?own=mine', page: '/next/inbox.html' } });
    }
    return self.registration.showNotification('ishur · עדכון חדש', { ...base, body: 'יש עדכון חדש בשבילך במערכת.', tag: 'ishur-update', data: { url: '/next/admin.html', page: '/next/' } });
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const d = e.notification.data || {}, url = d.url || '/next/inbox.html', page = d.page || '/next/inbox.html', isTask = url.indexOf('#team=') >= 0;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) {
      if (w.url.indexOf(page) < 0 || !('focus' in w)) continue;
      /* a task: an open back-office page (the panel is on every one of them and listens to the address) is taken to the task, then brought to the front */
      /* only the #… part of the page's own address changes, so the page is not reloaded and nothing typed in it is lost */
      if (isTask && 'navigate' in w) return w.navigate(w.url.split('#')[0] + url.slice(url.indexOf('#'))).then((c) => (c || w).focus()).catch(() => self.clients.openWindow(url));
      if (!isTask) return w.focus();
    }
    return self.clients.openWindow(url);
  }));
});
