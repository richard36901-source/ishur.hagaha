#!/usr/bin/env node
/* board-speed: the cache worker (sw.js) and the board's last-answer copy (assets/ux.js), run in a fake browser.
     node --test scripts/board-speed/check.mjs
   The 18/11 failure is replayed first: a page asking for a NEW config.js?v= must never be handed the old copy. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const O = 'https://ishur.io';

/* ── sw.js ─────────────────────────────────────────────────────────────── */
function swScope(netImpl) {
  const store = new Map(), handlers = {}, msgs = [], asked = [];
  const cache = {
    match: async (req, o = {}) => { const u = typeof req === 'string' ? new URL(req, O + '/').href : req.url;
      if (store.has(u)) return store.get(u).clone();
      if (o.ignoreSearch) { const p = u.split('?')[0]; for (const [k, v] of store) if (k.split('?')[0] === p) return v.clone(); }
      return undefined; },
    put: async (req, res) => { store.set(typeof req === 'string' ? new URL(req, O + '/').href : req.url, res); },
    add: async u => { store.set(new URL(u, O + '/').href, await netImpl(new URL(u, O + '/').href)); },
  };
  const self = { location: { origin: O }, addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [{ postMessage: m => msgs.push(m) }] } };
  vm.runInNewContext(read('sw.js'), { self, caches: { open: async () => cache, keys: async () => [], delete: async () => true }, fetch: async (u, o) => { const url = typeof u === 'string' ? u : u.url; asked.push(url); return netImpl(url, o); }, URL, Response, Promise, console });
  const fire = (url, { method = 'GET', mode = 'no-cors' } = {}) => { let out = null; const waits = [];
    handlers.fetch({ request: { url, method, mode }, respondWith: p => { out = p; }, waitUntil: p => waits.push(p) }); return { out, waits }; };
  return { store, msgs, asked, fire, put: (u, body, etag) => store.set(u, new Response(body, { headers: etag ? { ETag: etag } : {} })) };
}
/* a same-origin network answer: in a browser its type is 'basic' (node builds 'default'), and a clone keeps it */
const basic = r => { Object.defineProperty(r, 'type', { value: 'basic' }); const c0 = r.clone.bind(r); r.clone = () => basic(c0()); return r; };
const res = (body, etag) => basic(new Response(body, { status: 200, headers: etag ? { ETag: etag } : {} }));

test('sw 18/11 replay: a NEW config.js?v= and guard.js?v= come from the network, never the copy under the old ?v=', async () => {
  const s = swScope(async u => res('NEW ' + u));
  s.put(O + '/config.js?v=96', 'OLD config'); s.put(O + '/assets/guard.js?v=21', 'OLD guard');
  assert.equal(await (await s.fire(O + '/config.js?v=97').out).text(), 'NEW ' + O + '/config.js?v=97');
  assert.equal(await (await s.fire(O + '/assets/guard.js?v=22').out).text(), 'NEW ' + O + '/assets/guard.js?v=22');
  assert.equal(await (await s.fire(O + '/assets/lead.js?v=25').out).text(), 'NEW ' + O + '/assets/lead.js?v=25', 'any other script under a new ?v= too');
});
test('sw: with no network the old copy is still better than an error page', async () => {
  const s = swScope(async () => { throw new Error('offline'); });
  s.put(O + '/config.js?v=96', 'OLD config'); s.put(O + '/dashboard.html', 'SHELL');
  assert.equal(await (await s.fire(O + '/config.js?v=97').out).text(), 'OLD config');
  assert.equal(await (await s.fire(O + '/dashboard.html?t=abc', { mode: 'navigate' }).out).text(), 'SHELL');
});
test('sw: the page opens from its stored copy at once, whatever ?t= it is opened with, even when the network never answers', async () => {
  const s = swScope(() => new Promise(() => {}));
  s.put(O + '/dashboard.html', 'SHELL v1', '"a"');
  const t = Date.now(); const r = await s.fire(O + '/dashboard.html?t=11111111-2222-3333-4444-555555555555&pwa=1', { mode: 'navigate' }).out;
  assert.equal(await r.text(), 'SHELL v1'); assert.ok(Date.now() - t < 50);
});
test('sw: a changed page / config.js / guard.js replaces the copy behind the answer and every open board is told; an unchanged one tells nobody', async () => {
  let body = 'SHELL v1', etag = '"a"';
  const s = swScope(async () => res(body, etag));
  s.put(O + '/dashboard.html', 'SHELL v1', '"a"'); s.put(O + '/config.js?v=97', 'CFG 1');
  let f = s.fire(O + '/dashboard.html?t=x', { mode: 'navigate' }); assert.equal(await (await f.out).text(), 'SHELL v1'); await Promise.all(f.waits);
  assert.equal(s.msgs.length, 0, 'same ETag: nobody is told');
  assert.match(s.asked[0], /dashboard\.html\?t=x$/);
  body = 'SHELL v2'; etag = '"b"';
  f = s.fire(O + '/dashboard.html?t=x', { mode: 'navigate' }); assert.equal(await (await f.out).text(), 'SHELL v1', 'this open still gets the copy'); await Promise.all(f.waits);
  assert.deepEqual(s.msgs.map(m => m.type + ' ' + m.path), ['ishur-shell-update /dashboard.html']);
  f = s.fire(O + '/dashboard.html?t=y', { mode: 'navigate' }); assert.equal(await (await f.out).text(), 'SHELL v2', 'the next open is the new page'); await Promise.all(f.waits);
  /* config.js has no ETag here: compared by its bytes */
  body = 'CFG 2'; etag = '';
  f = s.fire(O + '/config.js?v=97'); assert.equal(await (await f.out).text(), 'CFG 1'); await Promise.all(f.waits);
  assert.equal(s.msgs.length, 2); assert.equal(s.msgs[1].path, '/config.js');
  f = s.fire(O + '/config.js?v=97'); assert.equal(await (await f.out).text(), 'CFG 2'); await Promise.all(f.waits);
  assert.equal(s.msgs.length, 2, 'unchanged bytes: nobody is told');
});
test('sw: a failed or non-200 network answer never replaces a good copy', async () => {
  const s = swScope(async () => basic(new Response('gateway', { status: 502 })));
  s.put(O + '/dashboard.html', 'SHELL v1', '"a"');
  const f = s.fire(O + '/dashboard.html', { mode: 'navigate' }); await f.out; await Promise.all(f.waits);
  assert.equal(await s.store.get(O + '/dashboard.html').clone().text(), 'SHELL v1'); assert.equal(s.msgs.length, 0);
});
test('sw: the board\'s data (a POST) and other hosts are never touched; the shell lists every local file the page loads', () => {
  const s = swScope(async () => res('x'));
  assert.equal(s.fire('https://go.ishur.io/api/status', { method: 'POST' }).out, null);
  assert.equal(s.fire('https://fonts.googleapis.com/css2?family=Heebo').out, null);
  assert.ok(s.fire('https://go.ishur.io/api/design-file?t=a').out);
  const sw = read('sw.js'), dash = read('dashboard.html');
  const shell = JSON.parse('[' + sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].replace(/'/g, '"').replace(/,\s*$/, '') + ']');
  const used = [...new Set([...dash.matchAll(/(?:src|href)="((?:assets\/|config)[^"?]+)/g)].map(m => m[1]))].filter(u => !/\.webmanifest$/.test(u));
  assert.deepEqual(used.filter(u => !shell.includes(u)), []);
});

/* ── assets/ux.js: the board's last answer ─────────────────────────────── */
const TOK = '11111111-2222-3333-4444-555555555555', TOK2 = '99999999-2222-3333-4444-555555555555', URLS = 'https://go.ishur.io/api/status';
const answer = (n, extra = {}) => JSON.stringify({ ok: true, event: { name1: 'נועה' }, totals: { invitations: n }, guests: Array.from({ length: 20 }, (_, i) => ({ id: 'g' + i, name: 'אורח ' + i, phone: '05012345' + String(i).padStart(2, '0'), status: 'pending' })), extra: { yes: [{ name: 'x', phone: '0501111111' }] }, followups: { answers: { g1: { a: 1 } } }, parts: { answers: {} }, gifts: { on: true }, ...extra });
/* what may be on the device for that answer: no full list, no phone in full, no bus list, no answers */
const slimOf = t => { const j = JSON.parse(t), o = {}; for (const k of Object.keys(j)) if (!['guests', 'extra', 'followups', 'parts'].includes(k)) o[k] = j[k];
  o.guests = j.guests.slice(0, 8).map(g => ({ ...g, phone: g.phone.slice(0, 2) + '•••••' + g.phone.slice(-2) })); o.partial = { guests: j.guests.length }; return JSON.stringify(o); };
function page(ls, netImpl, { path = '/dashboard.html', search = '?t=' + TOK, copyOn = true, consent = '' } = {}) {
  const events = [], net = [], ss = new Map();
  const node = () => new Proxy(function () {}, { get: (t, k) => (k === 'classList' ? { add() {}, remove() {}, toggle() {}, contains: () => false } : k === 'style' ? {} : k === 'querySelectorAll' ? () => [] : k === 'querySelector' || k === 'getElementById' || k === 'closest' ? () => null : k === Symbol.toPrimitive ? () => '' : node()), set: () => true, apply: () => node() });
  const document = { readyState: 'complete', documentElement: node(), head: { appendChild() {} }, body: { appendChild() {} }, createElement: () => node(), querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, hidden: false };
  const w = { document, location: { pathname: path, search, hostname: 'ishur.io', origin: O, href: O + path + search },
    sessionStorage: { getItem: k => (ss.has(k) ? ss.get(k) : null), setItem: (k, v) => ss.set(k, String(v)), removeItem: k => ss.delete(k) },
    localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k), key: i => [...ls.keys()][i] ?? null, get length() { return ls.size; } },
    fetch: async (url, opts) => { net.push(JSON.parse(opts.body)); return netImpl(net.length, JSON.parse(opts.body)); },
    addEventListener() {}, dispatchEvent: e => { events.push(e.type); return true; },
    CustomEvent: class { constructor(t) { this.type = t; } }, Response, Promise, JSON, Date, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, requestAnimationFrame: f => f(),
    MutationObserver: class { observe() {} }, navigator: { userAgent: 'node' }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    ISHUR_CONFIG: { endpoint: () => URLS, isSet: () => true, boardDeviceCopy: copyOn }, IshurGuard: { stamp: b => Object.assign(b, { app: 'ishur-web', nonce: 'n', stamp_ts: 1, sig: 's' }) } };
  if (consent) w.IshurConsent = { state: consent };
  w.window = w; w.self = w;
  vm.createContext(w); vm.runInContext(read('assets/ux.js'), w);
  const ask = (body = { token: TOK }) => w.fetch(URLS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { w, events, net, ask };
}
const ok200 = t => new Response(t, { status: 200, headers: { 'Content-Type': 'application/json' } });

test('board copy: the first open asks the network and keeps the answer; the next open shows it at once, then the page is told and handed the new answer with no second call', async () => {
  const ls = new Map();
  const a = page(ls, async () => ok200(answer(100)));
  assert.equal(await (await a.ask()).text(), answer(100)); await sleep(350);
  assert.deepEqual(a.events, [], 'nothing was shown before it: no reload');
  assert.equal(JSON.parse(ls.get('ishur_board:' + TOK)).text, slimOf(answer(100)));
  { const kept = ls.get('ishur_board:' + TOK); assert.ok(!/0501234500|0501111111|followups|"extra"|אורח 8/.test(kept), 'no full phone, no bus list, no answers, no ninth guest on the device'); assert.match(kept, /05•••••00/); }
  /* a new open (new tab / the home-screen app): the server now says 101 */
  let release; const b = page(ls, () => new Promise(r => { release = () => r(ok200(answer(101))); }));
  const t = Date.now(); assert.equal(await (await b.ask()).text(), slimOf(answer(100)), 'the copy'); assert.ok(Date.now() - t < 30);
  assert.deepEqual(b.events, []); release(); await sleep(350);
  assert.deepEqual(b.events, ['ishur:fresh']);
  assert.equal(await (await b.ask()).text(), answer(101), 'the page reloads and gets the new answer');
  assert.equal(b.net.length, 1, 'one network call for the whole open');
  assert.equal(JSON.parse(ls.get('ishur_board:' + TOK)).text, slimOf(answer(101)));
});
test('board copy: the real answer always replaces the partial copy (one repaint, no second call); every later call of the same open goes to the network', async () => {
  const ls = new Map(); await (await page(ls, async () => ok200(answer(100))).ask()).text(); await sleep(20);
  let n = 100; const b = page(ls, async () => ok200(answer(n)));
  assert.equal(await (await b.ask()).text(), slimOf(answer(100))); await sleep(350); assert.deepEqual(b.events, ['ishur:fresh']);
  assert.equal(await (await b.ask()).text(), answer(100), 'the whole list, handed over'); assert.equal(b.net.length, 1);
  n = 102; assert.equal(await (await b.ask()).text(), answer(102), 'after an action the board reads the server, never the copy');
  assert.equal(b.net.length, 2);
});
test('board copy: one event\'s copy is never shown for another event, and a staff open (admin key) is neither kept nor answered from a copy', async () => {
  const ls = new Map(); await (await page(ls, async () => ok200(answer(100))).ask()).text(); await sleep(20);
  const b = page(ls, async (i, body) => ok200(answer(body.token === TOK2 ? 7 : 100)), { search: '?t=' + TOK2 });
  assert.equal(await (await b.ask({ token: TOK2 })).text(), answer(7)); assert.equal(b.net.length, 1);
  const keys = [...ls.keys()].filter(k => k.startsWith('ishur_board:')); assert.deepEqual(keys.sort(), ['ishur_board:' + TOK, 'ishur_board:' + TOK2].sort());
  const c = page(new Map(), async () => ok200(answer(5)));
  await (await c.ask({ token: TOK, admin_key: 'k' })).text(); await sleep(20);
});
test('board copy: a refused link (401/403/404) drops the copy at once; an event that asked for the code is never opened from a copy again', async () => {
  for (const st of [401, 403, 404]) {
    const ls = new Map(); await (await page(ls, async () => ok200(answer(100))).ask()).text(); await sleep(20);
    assert.ok(ls.has('ishur_board:' + TOK));
    const b = page(ls, async () => new Response(JSON.stringify({ ok: false, error: 'pin-required' }), { status: st }));
    assert.equal(await (await b.ask()).text(), slimOf(answer(100))); await sleep(350);
    assert.ok(!ls.has('ishur_board:' + TOK), st + ': copy dropped');
    assert.deepEqual(b.events, ['ishur:fresh'], st + ': the page is told to load again');
    assert.equal((await b.ask()).status, st, 'and that load gets the refusal itself');
    if (st === 401) {
      ls.set('ishur_board:' + TOK, JSON.stringify({ at: Date.now(), text: answer(100) }));
      let hit = 0; const c = page(ls, async () => { hit++; await sleep(40); return ok200(answer(100)); });
      const t = Date.now(); await (await c.ask()).text(); assert.ok(hit === 1 && Date.now() - t >= 35, 'waited for the server');
    }
  }
});
test('board copy: a copy older than 7 days, a broken one, or a limited (no guest list) answer is never shown or kept', async () => {
  const ls = new Map([['ishur_board:' + TOK, JSON.stringify({ at: Date.now() - 8 * 86400e3, text: answer(100) })]]);
  const b = page(ls, async () => { await sleep(30); return ok200(answer(1, { limited: true })); });
  assert.equal(await (await b.ask()).text(), answer(1, { limited: true })); await sleep(20);
  assert.ok(!ls.has('ishur_board:' + TOK));
  ls.set('ishur_board:' + TOK, '{broken'); const c = page(ls, async () => ok200(JSON.stringify({ ok: true, events: [] })));
  await (await c.ask()).text(); await sleep(20); assert.ok(!ls.has('ishur_board:' + TOK), 'an events list (phone login) is not a board');
});
test('board copy: storage that throws (private mode) changes nothing: the board reads the network', async () => {
  const b = page(new Map(), async () => ok200(answer(3)));
  b.w.localStorage.getItem = () => { throw new Error('denied'); }; b.w.localStorage.setItem = () => { throw new Error('denied'); };
  assert.equal(await (await b.ask()).text(), answer(3));
});
test('early call: started from the <head>, the page\'s own call joins it: one request, same answer; nothing is sent on other pages or in a demo', async () => {
  let release; const b = page(new Map(), () => new Promise(r => { release = () => r(ok200(answer(9))); }));
  b.w.IshurUX.boardEarly(); await sleep(5);
  assert.equal(b.net.length, 1); assert.deepEqual(Object.keys(b.net[0]).sort(), ['app', 'nonce', 'sig', 'stamp_ts', 'token']);
  const p = b.ask({ token: TOK, ph: 'x' }); release();
  assert.equal(await (await p).text(), answer(9)); assert.equal(b.net.length, 1);
  /* the early answer lands BEFORE the page's script runs (a fast server, a slow phone): still one request */
  const e2 = page(new Map(), async () => ok200(answer(11))); e2.w.IshurUX.boardEarly(); await sleep(30);
  assert.equal(await (await e2.ask()).text(), answer(11)); assert.equal(e2.net.length, 1, 'answered early, asked once');
  assert.equal(await (await e2.ask()).text(), answer(11)); assert.equal(e2.net.length, 2, 'the next call is a real one');
  /* an early call that failed is simply asked again by the page */
  let nth = 0; const e3 = page(new Map(), async () => { if (++nth === 1) throw new TypeError('Failed to fetch'); return ok200(answer(12)); }); e3.w.IshurUX.boardEarly(); await sleep(30);
  assert.equal(await (await e3.ask()).text(), answer(12)); assert.equal(e3.net.length, 2);
  for (const o of [{ path: '/upload.html' }, { search: '?demo=1&t=' + TOK }, { search: '' }, { search: '?t=nope' }]) { const c = page(new Map(), async () => ok200('{}'), o); c.w.IshurUX.boardEarly(); await sleep(5); assert.equal(c.net.length, 0, JSON.stringify(o)); }
});
test('a client who is typing is not interrupted: the new answer waits until the field is left', async () => {
  const ls = new Map(); await (await page(ls, async () => ok200(answer(100))).ask()).text(); await sleep(20);
  const b = page(ls, async () => ok200(answer(101)));
  b.w.document.activeElement = { tagName: 'INPUT' };
  await (await b.ask()).text(); await sleep(900);
  assert.deepEqual(b.events, [], 'held while a field has the focus');
  b.w.document.activeElement = { tagName: 'BODY' }; await sleep(600);
  assert.deepEqual(b.events, ['ishur:fresh']);
  assert.equal(await (await b.ask()).text(), answer(101)); assert.equal(b.net.length, 1, 'still the one call');
});
test('the home-screen launch (?pwa=1, no token in the address) asks early with the kept token; the head call sits below the script that stores the app session', async () => {
  const ls = new Map([['ishur_pwa_t', TOK]]);
  const b = page(ls, async () => ok200(answer(4)), { search: '?pwa=1' }); b.w.IshurUX.boardEarly(); await sleep(10);
  assert.equal(b.net.length, 1); assert.equal(b.net[0].token, TOK);
  const dash = read('dashboard.html'), head = dash.slice(0, dash.indexOf('</head>'));
  const store = head.indexOf("localStorage.setItem('ishur_acct_session', m[1])"), early = head.indexOf('IshurUX.boardEarly()');
  assert.ok(store > 0 && early > store, 'boardEarly() must come after the session from the address is stored');
  const firstSite = head.indexOf('IshurUX.boardEarly(1)'); assert.ok(firstSite > head.indexOf('assets/guard.js') && firstSite > head.indexOf('assets/consent-gate.js') && firstSite < store, 'the first call site is after guard.js and the consent gate');
  /* inside the app the first site sends nothing; the second sends once; outside the app the first sends and the second adds nothing */
  const app = page(new Map(), async () => ok200(answer(4)), { search: '?t=' + TOK + '&app=1&nav=1' });
  app.w.IshurUX.boardEarly(1); await sleep(10); assert.equal(app.net.length, 0);
  app.w.IshurUX.boardEarly(); await sleep(10); assert.equal(app.net.length, 1);
  const web = page(new Map(), async () => ok200(answer(4)));
  web.w.IshurUX.boardEarly(1); await sleep(10); web.w.IshurUX.boardEarly(); await sleep(10); assert.equal(web.net.length, 1, 'answered already: the second site does not ask again');
  assert.equal(await (await web.ask()).text(), answer(4)); assert.equal(web.net.length, 1);
});
test('the "asked for the code" mark goes when the board opens by its link alone again', async () => {
  const ls = new Map([['ishur_board_lock:' + TOK, '1']]);
  const b = page(ls, async () => ok200(answer(6))); await (await b.ask()).text(); await sleep(20);
  assert.ok(!ls.has('ishur_board_lock:' + TOK));
  ls.set('ishur_board_lock:' + TOK, '1'); const c = page(ls, async () => ok200(answer(6))); await (await c.ask({ token: TOK, board_session: 'acct.x' })).text(); await sleep(20);
  assert.ok(ls.has('ishur_board_lock:' + TOK), 'opened with a session: still a locked board');
});
test('the switch is OFF in production: nothing is kept, nothing is shown from the device, an older copy is removed; the early call still joins', async () => {
  const cfg = read('config.js'); assert.match(cfg, /boardDeviceCopy: PROXY_BASE === STAGING_PROXY_BASE/);
  const ctx = { window: { location: { hostname: 'ishur.io' } } }; vm.createContext(ctx); vm.runInContext(cfg, ctx);
  assert.equal(ctx.window.ISHUR_CONFIG.boardDeviceCopy, false, 'ishur.io → off');
  const ls = new Map([['ishur_board:' + TOK, JSON.stringify({ at: Date.now(), text: answer(100) })], ['other', '1']]);
  let hit = 0; const b = page(ls, async () => { hit++; await sleep(40); return ok200(answer(101)); }, { copyOn: false });
  assert.ok(!ls.has('ishur_board:' + TOK) && ls.has('other'), 'removed on load, nothing else touched');
  b.w.IshurUX.boardEarly(1); const t = Date.now(); assert.equal(await (await b.ask()).text(), answer(101)); assert.ok(Date.now() - t >= 30 && hit === 1);
  await sleep(350); assert.deepEqual(b.events, []); assert.ok(![...ls.keys()].some(k => k.startsWith('ishur_board:')));
});
test('terms not accepted: a 428 drops the copy, and while the sheet is up nothing is shown or kept; sign-out forgets every copy', async () => {
  const ls = new Map(); await (await page(ls, async () => ok200(answer(100))).ask()).text(); await sleep(20);
  const b = page(ls, async () => new Response('{"ok":false,"error":"consent-required"}', { status: 428 }));
  await (await b.ask()).text(); await sleep(350); assert.ok(!ls.has('ishur_board:' + TOK)); assert.ok(!ls.has('ishur_board_lock:' + TOK), 'not a lock');
  ls.set('ishur_board:' + TOK, JSON.stringify({ at: Date.now(), text: answer(100) }));
  let hit = 0; const c = page(ls, async () => { hit++; await sleep(40); return ok200(answer(100)); }, { consent: 'asking' });
  const t = Date.now(); await (await c.ask()).text(); assert.ok(Date.now() - t >= 30); await sleep(20); assert.ok(!ls.has('ishur_board:' + TOK));
  ls.set('ishur_board:' + TOK, 'x'); ls.set('ishur_board:' + TOK2, 'y'); page(ls, async () => ok200('{}')).w.IshurUX.boardForget();
  assert.ok(![...ls.keys()].some(k => k.startsWith('ishur_board:')));
  const acct = read('account.html'); assert.equal((acct.match(/indexOf\('ishur_board:'\) === 0\) localStorage\.removeItem/g) || []).length, 2, 'both ways out of the personal area forget the copies');
});
test('other pages are untouched: on an admin page a status read goes through the old path', async () => {
  const b = page(new Map(), async () => ok200(answer(1)), { path: '/clients.html', search: '' });
  await (await b.ask({ token: TOK })).text(); await sleep(20);
  assert.equal(b.w.localStorage.getItem('ishur_board:' + TOK), null);
});
