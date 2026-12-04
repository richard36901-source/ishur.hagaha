/* ishur client dashboard service worker (03/11, docs/DESIGN-FLOW-PWA-2026-11-03.md; 28/11 board-speed,
   docs/BOARD-SPEED-2026-11-28.md). Registered ONLY by dashboard.html, with scope "dashboard.html", so no other
   page on the site is ever controlled by it.
     · the shell (dashboard.html + the assets it loads + config.js) is precached
     · the page itself, config.js and assets/guard.js ("the core"): the cached copy is answered AT ONCE and the network
       copy is fetched behind it. When the network copy differs, it replaces the cached one and every open board is
       told ({type:'ishur-shell-update'}); assets/pwa.js reloads a board that has not been touched yet, so a fix
       reaches the client in the same visit, and at the latest on the next open. With no cached copy: the network.
     · other same-origin static GETs: the copy stored under the SAME address (?v= included) first, refreshed behind;
       an address never seen (a new ?v=) always comes from the network
     · /api/* GETs: network first, cache as the fallback
     · POSTs (the board's data) and cross-origin requests are never touched
     · 29/11: the self-hosted fonts.css and the two Heebo files dashboard.html preloads are in the shell */
const VERSION = 'ishur-dash-v52';
const SHELL = [
  'dashboard.html', 'config.js', 'manifest.webmanifest',
  'assets/ux.js', 'assets/tracking.js', 'assets/guard.js', 'assets/consent-gate.js', 'assets/lead.js', 'assets/design-card.js', 'assets/pwa.js', 'assets/board-guide.js', 'assets/board-guide.css',
  'assets/datepicker.js', 'assets/select.js', 'assets/icons.js', 'assets/controls.css', 'assets/dialog.js', 'assets/skeleton.css', 'assets/skeleton.js', 'assets/motion.css', 'assets/motion.js', 'assets/menu.js', 'assets/boardprefs.js', 'assets/terms.js', 'assets/custom-buttons.js', 'assets/board-modules.js', 'assets/i18n.js', 'assets/theme3.js', 'assets/app-track.js', 'assets/lux.css', 'assets/picker.css',
  'assets/fonts.css', 'assets/fonts/heebo-hebrew-v28.woff2', 'assets/fonts/heebo-latin-v28.woff2',
  'assets/favicon.png', 'assets/logo-gold.png', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
];
const CORE = /\/(dashboard\.html|config\.js|assets\/guard\.js)$/;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('ishur-dash-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const storable = (res) => !!(res && res.ok && (res.type === 'basic' || res.type === 'cors'));
/* the same file: by its ETag when both have one, else by its bytes */
async function sameFile(a, b) {
  const ea = a.headers.get('ETag'), eb = b.headers.get('ETag');
  if (ea && eb) return ea.replace(/^W\//, '') === eb.replace(/^W\//, '');
  const [ta, tb] = await Promise.all([a.clone().text(), b.clone().text()]);
  return ta === tb;
}
/* 04/12 (Zagori): the current page is usually fetched before the page that is opening exists as a client, so the one
   message was sent to nobody and a returning client stayed on the old page until the next open. It is now said three
   times (at once, after 1.5 s, after 4 s); the page reloads at most once a minute, so repeats are harmless. */
async function tellBoards(path) {
  for (const wait of [0, 1500, 2500]) {
    try {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const cl of list) cl.postMessage({ type: 'ishur-shell-update', path, version: VERSION });
    } catch (err) {}
  }
}

async function networkFirst(req) {
  const c = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (storable(res)) c.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await c.match(req);
    if (hit) return hit;
    throw err;
  }
}

/* The core. `key` is where the copy lives: the page under its bare address (one copy, whatever ?t= it was opened
   with), config.js / guard.js under the exact address asked for, ?v= included. 18/11: a page that asks for a NEW ?v=
   must never be handed the copy stored under an old one, so that case goes to the network and waits for it. */
async function core(req, url, e) {
  const c = await caches.open(VERSION);
  const nav = req.mode === 'navigate' || /\/dashboard\.html$/.test(url.pathname);
  const key = nav ? url.origin + url.pathname : req.url;
  const hit = await c.match(key);
  const mine = hit ? hit.clone() : null;   /* compared behind the answer: by then the browser has read `hit` itself */
  const net = fetch(req.url, { cache: 'no-store', credentials: 'same-origin' }).then(async (res) => {
    if (!storable(res)) return res;
    const changed = mine ? !(await sameFile(mine, res)) : false;
    await c.put(key, res.clone());
    if (hit && changed) await tellBoards(url.pathname);
    return res;
  });
  if (hit) { const bg = net.catch(() => null); if (e && e.waitUntil) e.waitUntil(bg); return hit; }
  try { return await net; }
  catch (err) {
    /* offline and never stored under this address: any copy of the file beats an error page */
    const old = await c.match(req, { ignoreSearch: true });
    if (old) return old;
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
  if (req.mode === 'navigate' || CORE.test(url.pathname)) { e.respondWith(core(req, url, e)); return; }
  e.respondWith(cacheFirst(req));
});
