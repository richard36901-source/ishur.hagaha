/* ishur client dashboard service worker (03/11, docs/DESIGN-FLOW-PWA-2026-11-03.md).
   Registered ONLY by dashboard.html, with scope "dashboard.html", so no other
   page on the site is ever controlled by it.
     · the shell (dashboard.html + the assets it loads + config.js) is precached
     · navigations and /api/* GETs: network first, cache as the fallback
     · other same-origin static GETs: cache first, refreshed in the background
     · POSTs and cross-origin requests are never touched */
const VERSION = 'ishur-dash-v40';
const SHELL = [
  'dashboard.html', 'config.js', 'manifest.webmanifest',
  'assets/ux.js', 'assets/tracking.js', 'assets/guard.js', 'assets/lead.js', 'assets/design-card.js', 'assets/pwa.js', 'assets/board-guide.js', 'assets/board-guide.css',
  'assets/datepicker.js', 'assets/select.js', 'assets/icons.js', 'assets/controls.css', 'assets/menu.js', 'assets/boardprefs.js', 'assets/terms.js', 'assets/custom-buttons.js', 'assets/board-modules.js', 'assets/i18n.js', 'assets/theme3.js', 'assets/app-track.js', 'assets/lux.css', 'assets/picker.css',
  'assets/favicon.png', 'assets/logo-gold.png', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('ishur-dash-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const c = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) c.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    if (req.mode === 'navigate') { const shell = await c.match('dashboard.html', { ignoreSearch: true }); if (shell) return shell; }
    throw err;
  }
}
async function cacheFirst(req) {
  const c = await caches.open(VERSION);
  /* 18/11: a file asked for under a new ?v= must come from the network. Falling
     back to the same path under an OLD ?v= handed returning clients yesterday's
     guard.js and config.js, and the board came up empty. The old copy is now
     only the offline fallback. */
  const hit = await c.match(req);
  const fresh = fetch(req).then((res) => { if (res && res.ok && res.type === 'basic') c.put(req, res.clone()).catch(() => {}); return res; }).catch(() => null);
  return hit || (await fresh) || (await c.match(req, { ignoreSearch: true })) || fetch(req);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) { e.respondWith(networkFirst(req)); return; }
  if (url.origin !== self.location.origin) return;
  /* 28/11 the board's intro video: the browser asks for it in ranges; left to the network, never cached here */
  if (/\.(mp4|webm)$/.test(url.pathname)) return;
  /* 18/11: the page and the two scripts that decide where it talks to (config.js, guard.js) always come from the
     network when there is one, past the browser's own 10-minute copy. A stale one of these broke signing in. */
  if (req.mode === 'navigate' || /\/(config\.js|assets\/guard\.js)$/.test(url.pathname)) { e.respondWith(networkFirst(new Request(req, { cache: 'no-store' }))); return; }
  e.respondWith(cacheFirst(req));
});
