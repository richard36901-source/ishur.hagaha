#!/usr/bin/env node
/* 29/12 the back office on a phone feels like an app (Richard: "שמה שבטלפון ירגיש קצת יותר אפליקציה, נוח, נייטיב").
   Serves this checkout, answers every /api/* call here (the staff page by the REAL worker/crew.js over an in-memory KV),
   blocks every other host. Nothing leaves the machine.

   Pass conditions (390x844, light and dark, on admin.html?view=week, inbox.html, leads.html, crew.html):
     1. the bottom bar shows exactly 5 slots, the last one is "עוד", the bar is 56px high, every slot is at least 44px
     2. the lit slot is the page's own section (crew: "עוד"), and exactly one slot is lit
     3. the end of the page can be scrolled fully above the bar (inbox: its fixed layout ends above the bar)
     4. the "עוד" sheet opens by tap, closes by a tap on the backdrop, by Escape, and by a drag down; a short drag springs back
     5. a tap on the lit slot scrolls the page to its top; the bar hides while the keyboard is open (simulated)
     6. the sub tabs row keeps the lit one inside the screen
     7. the opening screen shows only on a cold start of the installed app, and is gone in under 600 ms
     8. the computer (1440x900) looks the same as before: screenshots byte-identical to a baseline of origin/staging

   Usage, from the repo root:
     node scripts/admin-app-feel-check.mjs --baseline     (on a clean checkout of origin/staging: saves the computer baseline)
     node scripts/admin-app-feel-check.mjs [shots-dir]    (the check; exit 0 = every line passed) */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
import { crewRoute, ilEpoch } from '../worker/crew.js';

const ROOT = new URL('..', import.meta.url).pathname;
const BASELINE = process.argv.includes('--baseline');
const SDLC = '/Users/richardtomskiy/WA AUTOSCALE/.sdlc/admin-app-feel';
const OUT = process.argv.slice(2).filter((a) => !a.startsWith('--'))[0] || path.join(SDLC, 'shots');
const BASE_DIR = process.env.AF_BASELINE || path.join(SDLC, 'baseline');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(BASE_DIR, { recursive: true });
const J = JSON.stringify, NOW = ilEpoch('2027-01-13', '11:00');

const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let browser; try { browser = await chromium.launch({ channel: 'chrome' }); } catch (e) { browser = await chromium.launch(); }

/* ── made-up data: fake names, fake phones ── */
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); return { m,
  get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async (k) => { m.delete(k); meta.delete(k); },
  getWithMetadata: async (k) => (m.has(k) ? { value: m.get(k), metadata: meta.get(k) || null } : { value: null, metadata: null }),
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
const OWNER = 'owner@example.test', DANA = '972500000011', HILA = '972500000021';
const store = kv({
  ['user:' + OWNER]: J({ email: OWNER, name: 'דנה בדיקה', role: 'owner', pages: 'all', active: true }),
  ['caller:' + DANA]: J({ name: 'מאיה בדיקה', email: 'maya@example.test', active: true }),
  ['staff:' + HILA]: J({ name: 'הילה בדיקה', g: 'f', sid: 'a'.repeat(24) }),
  'crewshift:2027-01': J([{ id: '1'.repeat(12), pid: 'r' + DANA, date: '2027-01-13', from: '16:00', to: '18:00', note: 'בדיקה' }, { id: '2'.repeat(12), pid: 'r' + DANA, date: '2027-01-14', from: '10:00', to: '14:00' }]),
});
const P = '972500000101';
const convs = Array.from({ length: 14 }, (_, i) => ({ phone: '9725000001' + String(i).padStart(2, '0'), msgs: 3, last_ts: NOW - i * 3600e3, last_dir: i % 2 ? 'out' : 'in', last_text: 'הודעת בדיקה מספר ' + i, first_ts: NOW - 9 * 864e5, ch: ['client'], name: 'לקוח בדיקה ' + i, wa_name: 'בדיקה ' + i, kind: 'לקוח', event: '' }));
const inboxList = { ok: true, conversations: convs, total: convs.length, counts: { all: 14, client: 14, guests: 0 } };
const inboxState = { ok: true, phone: P, line: { channel: 'client', kind: 'client', label: 'בדיקה' }, window: { open: true, last_in_ts: NOW - 600e3, closes_at: NOW + 20 * 3600e3 }, quiet: { quiet: false, rule: 'clients', until: '09:00' }, who: { name: 'בדיקה' }, limits: { text: 4096, caption: 1024, media: {} } };
const team = { ok: true, me: { email: OWNER, name: 'דנה בדיקה', roles: ['admin'], lead: true }, team: [], items: [], counts: { badge: 3 }, pages: [], page_of: {}, hide: [] };
const H = { 'Access-Control-Allow-Origin': '*' };
function data(p, b) {
  if (p === '/api/team') return team;
  if (p === '/api/auth/config') return { configured: false, enforce: false };
  if (p === '/api/auth/me') return { ok: true, user: { email: OWNER, name: 'דנה בדיקה' } };
  if (p === '/api/design-list') return { ok: true, waiting: 2 };   /* the bar's own count: a dot on לקוחות */
  if (p === '/api/inbox/state') return inboxState;
  if (p === '/api/inbox') return b.phone ? { ok: true, phone: P, messages: [] } : inboxList;
  return { ok: true, events: [], leads: [] };
}
async function answer(route) {
  const q = route.request(), u = new URL(q.url());
  if (u.origin === BASE) return route.continue();
  if (!u.pathname.startsWith('/api/')) return route.abort();   /* fonts and every other host */
  const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: J(b) });
  let b = {}; try { b = JSON.parse(q.postData() || '{}'); } catch (e) {}
  const p = u.pathname;
  if (p === '/api/admin/home') return json({ results: (b.calls || []).map((c) => ({ s: 200, t: J(data(String(c.p || '').split('?')[0], c.b || {})) })) });   /* the pages batch their reads */
  if (p === '/api/crew') {
    const headers = { 'Content-Type': 'application/json' }; if (b.admin_key === 'us.owner') { headers['x-ishur-user'] = OWNER; b.admin_key = 'k'; }
    const res = await crewRoute(new Request('http://x/api/crew', { method: 'POST', headers, body: J(b) }), { RATE: store, ADMIN_KEY: 'k' }, '', { now: NOW });
    return route.fulfill({ status: res.status, contentType: 'application/json', headers: H, body: await res.text() });
  }
  return json(data(p, b));
}
const PAGES = [
  { id: 'week', url: '/next/admin.html?view=week', lit: 'שליחות' },
  { id: 'inbox', url: '/next/inbox.html', lit: 'שליחות' },
  { id: 'leads', url: '/next/leads.html', lit: 'מכירות' },
  { id: 'crew', url: '/next/crew.html', lit: 'עוד' },
  { id: 'clients', url: '/next/clients.html', lit: 'לקוחות' },
];
async function context(w, h, scheme, extra = {}) {
  const phone = w < 769;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone, deviceScaleFactor: phone ? 2 : 1, colorScheme: scheme, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', reducedMotion: extra.motion ? 'no-preference' : 'reduce', serviceWorkers: 'block' });
  await ctx.addInitScript((o) => { try { localStorage.setItem('ishur_calls_key', 'us.owner'); if (o.standalone) Object.defineProperty(navigator, 'standalone', { get: () => true }); } catch (e) {} }, { standalone: !!extra.standalone });
  await ctx.route('**/*', answer);
  return ctx;
}
async function page(ctx, url, wait = 1800) {
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.clock.setFixedTime(new Date(NOW));
  await p.goto(BASE + url); await p.waitForLoadState('networkidle').catch(() => {});
  await p.waitForSelector('.ibar-in .ibar-dot, .ibar-in .af-dot', { timeout: 4000 }).catch(() => {});   /* the bar's counts arrive a moment after the bar */
  await p.waitForTimeout(wait);
  return { p, errs };
}
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };

/* ── the computer: before / after ── */
async function desktop(dir) {
  const made = [];
  for (const scheme of ['light', 'dark']) {
    const ctx = await context(1440, 900, scheme);
    for (const pg of PAGES) {
      const { p } = await page(ctx, pg.url, 2200);
      const f = path.join(dir, `desk-${pg.id}-${scheme}-1440x900-TEST.png`);
      await p.screenshot({ path: f, animations: 'disabled', caret: 'hide' }); made.push(path.basename(f)); await p.close();
    }
    await ctx.close();
  }
  return made;
}
if (BASELINE) {
  const made = await desktop(BASE_DIR);
  console.log('baseline saved: ' + made.length + ' screenshots in ' + BASE_DIR);
  await browser.close(); server.close(); process.exit(0);
}

const DESK_ONLY = process.argv.includes('--desktop');   /* only the before / after of the computer */
if (!DESK_ONLY) {
/* ── the phone ── */
const look = (p) => p.evaluate(() => {
  const R = (el) => { if (!el) return null; const x = el.getBoundingClientRect(); return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height), b: Math.round(x.bottom) }; };
  const shown = (el) => !!el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
  const slots = [...document.querySelectorAll('.ibar-in > *')].filter(shown);
  const name = (e) => ((e.querySelector('.ls') || e.querySelector('span') || e).textContent || '').trim();
  const nav = document.querySelector('nav.ibar'), sub = document.querySelector('.ibar-sub'), on = sub && sub.querySelector('a.on');
  return { vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth,
    slots: slots.map(name), lit: slots.filter((e) => e.classList.contains('on')).map(name), slotR: slots.map(R), nav: R(nav),
    navIn: R(document.querySelector('.ibar-in')), dots: [...document.querySelectorAll('.ibar-in > * .ibar-dot, .ibar-in > * .af-dot')].filter(shown).map((d) => name(d.parentNode) + ':' + d.textContent.trim()),
    sub: R(sub), subOn: R(on), subOnText: on ? on.textContent.trim() : '',
    theme: (document.querySelector('meta[name=theme-color]') || {}).content || '', htmlBg: getComputedStyle(document.body).backgroundColor };
});
const sheetState = (p) => p.evaluate(() => { const m = document.querySelector('.ibar-menu'), s = document.querySelector('.ibar-shade'); const r = m.getBoundingClientRect(); const cs = getComputedStyle(m);
  return { on: m.classList.contains('on'), vis: cs.visibility, top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), vh: innerHeight, shade: !!s && getComputedStyle(s).visibility !== 'hidden' && getComputedStyle(s).display !== 'none',
    focusIn: m.contains(document.activeElement), rows: [...m.querySelectorAll('a,summary,button')].filter((e) => e.offsetParent !== null && !e.closest('details:not([open]) > :not(summary)')).map((e) => e.textContent.trim()), expanded: (document.querySelector('.ibar-in > .ibar-more:not(.tp-dock)') || {}).getAttribute ? document.querySelector('.ibar-in > .ibar-more:not(.tp-dock)').getAttribute('aria-expanded') : null }; });
const MORE = '.ibar-in > .ibar-more:not(.tp-dock)';

for (const scheme of ['light', 'dark']) {
  const ctx = await context(390, 844, scheme);
  for (const pg of PAGES.slice(0, 4)) {
    const { p, errs } = await page(ctx, pg.url); const tag = `phone ${scheme} · ${pg.id}: `;
    const g = await look(p);
    ok(tag + '5 slots, the last is "עוד"', g.slots.length === 5 && g.slots[4] === 'עוד' && g.slots.join('|') === 'נתונים|מכירות|לקוחות|שליחות|עוד', g.slots.join('|'));
    ok(tag + 'the bar is 56px high at the bottom, every slot at least 44px', g.navIn && g.navIn.h === 56 && g.nav.b === g.vh && g.slotR.every((r) => r.h >= 44 && r.w >= 44), J([g.navIn && g.navIn.h, g.nav && g.nav.b, g.slotR.map((r) => r.w + 'x' + r.h)]));
    ok(tag + 'one slot is lit and it is "' + pg.lit + '"', g.lit.length === 1 && g.lit[0] === pg.lit, g.lit.join('|'));
    ok(tag + 'no sideways scroll', g.sw <= g.vw, g.sw + '/' + g.vw);
    ok(tag + 'the phone status bar colour is set (theme-color) and the page paints its own background', /^#[0-9A-Fa-f]{6}$/.test(g.theme) && g.htmlBg !== 'rgba(0, 0, 0, 0)', g.theme + ' ' + g.htmlBg);
    if (g.sub) ok(tag + 'the lit sub tab is inside the screen', g.subOn && g.subOn.x >= 0 && g.subOn.x + g.subOn.w <= g.vw, g.subOnText + ' ' + J(g.subOn));
    await p.screenshot({ path: path.join(OUT, `phone-${pg.id}-${scheme}-390x844-TEST.png`) });
    /* content is not covered */
    if (pg.id === 'inbox') {
      const c = await p.evaluate(() => { const els = [...document.querySelectorAll('#convList .conv')]; const last = els[els.length - 1]; if (last) last.scrollIntoView({ block: 'end' }); const r = last ? last.getBoundingClientRect() : null; return { n: els.length, b: r ? Math.round(r.bottom) : -1, bar: Math.round(document.querySelector('nav.ibar').getBoundingClientRect().top) }; });
      ok(tag + 'the last conversation of the list ends above the bar', c.n > 0 && c.b <= c.bar, J(c));
    } else {
      const c = await p.evaluate(async () => { const host = document.body; const m = document.createElement('div'); m.id = 'afEnd'; m.textContent = 'סוף העמוד (בדיקה)'; m.style.cssText = 'margin-top:1400px;height:40px;background:#C7AE7A;color:#0A2119'; host.appendChild(m);
        window.scrollTo(0, document.documentElement.scrollHeight); await new Promise((r) => setTimeout(r, 250)); const r = m.getBoundingClientRect(); const out = { b: Math.round(r.bottom), bar: Math.round(document.querySelector('nav.ibar').getBoundingClientRect().top), y: Math.round(scrollY) }; return out; });
      ok(tag + 'the end of the page scrolls fully above the bar', c.y > 0 && c.b <= c.bar, J(c));
      /* a tap on the lit slot goes to the top (crew: the lit slot is "עוד", so the test is on the three section pages) */
      if (pg.lit !== 'עוד' && pg.id !== 'inbox') {
        const here = await p.evaluate(() => { const a = [...document.querySelectorAll('.ibar-in > a.on')][0]; return a ? a.getAttribute('href') : ''; });
        const same = await p.evaluate(() => { const a = document.querySelector('.ibar-in > a.on'); return !!a && new URL(a.href).pathname + new URL(a.href).search === location.pathname + location.search; });
        if (same) { const u0 = p.url(); await p.tap('.ibar-in > a.on'); await p.waitForTimeout(500); const y = await p.evaluate(() => Math.round(scrollY));
          ok(tag + 'a tap on the lit slot scrolls to the top and stays on the page', y === 0 && p.url() === u0, 'y=' + y + ' ' + here); }
      }
      await p.evaluate(() => { const m = document.getElementById('afEnd'); if (m) m.remove(); window.scrollTo(0, 0); });
    }
    /* the sheet */
    await p.tap(MORE); await p.waitForTimeout(450); let s = await sheetState(p);
    ok(tag + 'a tap on "עוד" opens the sheet from the bottom, with a backdrop, focus inside', s.on && s.vis === 'visible' && s.bottom === s.vh && s.top > 0 && s.shade && s.focusIn && s.expanded === 'true', J({ ...s, rows: s.rows.length }));
    if (pg.id === 'week') {
      ok(tag + 'the sheet keeps its rows and their order (tasks first, then the four rows and the two drawers)', s.rows.join('|').startsWith('משימות') && /צוות, דיילות וגיוס\|ניהול ושליטה\|החשבון שלי · התנתקות\|.*תצוגה כהה \/ בהירה\|מערכת\|כלים חיצוניים$/.test(s.rows.join('|')), s.rows.join('|'));
      await p.screenshot({ path: path.join(OUT, `phone-sheet-${scheme}-390x844-TEST.png`) });
      /* focus stays inside: Tab from the last row goes to the first */
      const trap = await p.evaluate(() => { const m = document.querySelector('.ibar-menu'); const f = [...m.querySelectorAll('a[href],button,summary')].filter((e) => e.offsetParent !== null); f[f.length - 1].focus(); return f.length; });
      await p.keyboard.press('Tab'); const inside = await p.evaluate(() => document.querySelector('.ibar-menu').contains(document.activeElement));
      ok(tag + 'Tab from the last row stays inside the sheet', trap > 3 && inside);
    }
    await p.keyboard.press('Escape'); await p.waitForTimeout(450); s = await sheetState(p);
    ok(tag + 'Escape closes the sheet, focus is back on "עוד"', !s.on && s.vis === 'hidden' && !s.shade && await p.evaluate((q) => document.activeElement === document.querySelector(q), MORE), J({ on: s.on, vis: s.vis, shade: s.shade }));
    await p.tap(MORE); await p.waitForTimeout(450);
    await p.touchscreen.tap(195, 60); await p.waitForTimeout(450); s = await sheetState(p);
    ok(tag + 'a tap on the backdrop closes the sheet', !s.on && s.vis === 'hidden' && !s.shade, J({ on: s.on, vis: s.vis }));
    /* drag: a short one springs back, a long one closes */
    await p.tap(MORE); await p.waitForTimeout(450); s = await sheetState(p);
    const drag = async (dy, ms, flick) => { const cdp = await ctx.newCDPSession(p); const x = 195, y0 = s.top + 12; const steps = 8;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
      let mid = null;
      for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + (dy * i) / steps }] }); await p.waitForTimeout(ms / steps); if (i === steps && !flick) mid = await p.evaluate(() => Math.round(document.querySelector('.ibar-menu').getBoundingClientRect().top)); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach(); return mid; };
    const mid1 = await drag(40, 400); await p.waitForTimeout(450); let s1 = await sheetState(p);
    ok(tag + 'the sheet follows the finger; a short slow drag springs back open', Math.abs(mid1 - (s.top + 40)) <= 3 && s1.on && s1.top === s.top, J({ start: s.top, mid: mid1, after: s1.top, on: s1.on }));
    const mid2 = await drag(Math.round(s.h * 0.6), 300); await p.waitForTimeout(450); s1 = await sheetState(p);
    ok(tag + 'a long drag down closes the sheet', mid2 > s.top + 100 && !s1.on && s1.vis === 'hidden' && !s1.shade, J({ mid: mid2, on: s1.on, vis: s1.vis }));
    if (pg.id === 'leads') {   /* a quick flick: short distance, high speed */
      await p.tap(MORE); await p.waitForTimeout(450); s = await sheetState(p);
      await drag(90, 48, true);   /* 90px in about a twentieth of a second, the finger lifts while still moving */ await p.waitForTimeout(450); s1 = await sheetState(p);
      ok(tag + 'a quick flick down closes the sheet (speed decides)', !s1.on && s1.vis === 'hidden', J({ on: s1.on, vis: s1.vis }));
    }
    ok(tag + 'no script errors', errs.length === 0, errs.join(' | ').slice(0, 300));
    await p.close();
  }
  /* the bar's own counts, the keyboard, the press feedback: once per theme, on the clients page */
  { const { p, errs } = await page(ctx, '/next/clients.html'); const tag = `phone ${scheme} · clients: `; const g = await look(p);
    ok(tag + 'the counts the bar knows show as dots (2 designs wait on לקוחות, 3 tasks on "עוד")', g.dots.includes('לקוחות:2') && g.dots.includes('עוד:3'), g.dots.join('|'));
    ok(tag + '5 slots, "לקוחות" lit', g.slots.join('|') === 'נתונים|מכירות|לקוחות|שליחות|עוד' && g.lit.join('|') === 'לקוחות', g.slots.join('|') + ' / ' + g.lit.join('|'));
    const pressed = await p.evaluate(() => { const a = document.querySelector('.ibar-in > a'); a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })); const on = a.classList.contains('af-press'); a.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' })); return on && !a.classList.contains('af-press'); });
    ok(tag + 'a slot answers the finger at once (pressed look on pointerdown, off on release)', pressed);
    const kb = await p.evaluate(async () => { const i = document.createElement('input'); i.id = 'afIn'; i.style.cssText = 'position:fixed;top:120px;left:20px;font-size:16px'; document.body.appendChild(i); i.focus();
      const vv = window.visualViewport; const real = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(vv), 'height'); Object.defineProperty(vv, 'height', { configurable: true, get: () => innerHeight - 320 }); vv.dispatchEvent(new Event('resize')); await new Promise((r) => setTimeout(r, 80));
      const hid = getComputedStyle(document.querySelector('nav.ibar')).display === 'none';
      delete vv.height; vv.dispatchEvent(new Event('resize')); await new Promise((r) => setTimeout(r, 80)); const back = getComputedStyle(document.querySelector('nav.ibar')).display !== 'none'; i.remove(); return { hid, back, real: !!real }; });
    ok(tag + 'the bar hides while the keyboard is open and returns after (keyboard simulated)', kb.hid && kb.back, J(kb));
    await p.tap('.ibar-in > .ibar-more:not(.tp-dock)'); await p.waitForTimeout(450); await p.tap('.ibar-menu a.af-tasks'); await p.waitForTimeout(900);
    ok(tag + 'the tasks row of the sheet opens the tasks page', /\/next\/tasks\.html$/.test(new URL(p.url()).pathname), p.url());
    ok(tag + 'no script errors', errs.length === 0, errs.join(' | ').slice(0, 300)); await p.close(); }
  await ctx.close();
}

/* ── moving between pages, with motion on: the new page is lit right, nothing breaks ── */
{ const ctx = await context(390, 844, 'light', { motion: true }); const { p, errs } = await page(ctx, '/next/admin.html?view=week');
  const vt = await p.evaluate(() => { let found = false; for (const s of document.styleSheets) { try { for (const r of s.cssRules) if (/view-transition/.test(r.cssText)) found = true; } catch (e) {} } return { found, api: 'CSSViewTransitionRule' in window }; });
  ok('phone, motion on: the pages ask for a cross-fade between them (View Transitions), where the browser has it', vt.found || !vt.api, J(vt));
  await Promise.all([p.waitForURL(/leads\.html/), p.tap('.ibar-in > a[href$="leads.html"]')]); await p.waitForTimeout(1500); const g = await look(p);
  ok('phone, motion on: a tap on "מכירות" opens the leads page, lit right', g.lit.join('|') === 'מכירות' && g.slots.length === 5, g.lit.join('|'));
  ok('phone, motion on: no script errors', errs.length === 0, errs.join(' | ').slice(0, 300)); await ctx.close(); }

/* ── the opening screen ── */
{ const ctx = await context(390, 844, 'light', { motion: true, standalone: true }); const p = await ctx.newPage(); await ctx.route('**/next/admin.html*', async (route) => { await new Promise((r) => setTimeout(r, 0)); route.continue(); });
  const t0 = Date.now(); await p.goto(BASE + '/next/admin.html?pwa=1', { waitUntil: 'commit' });
  let seen = false, shot = false, gone = -1;
  for (let i = 0; i < 80; i++) { const on = await p.evaluate(() => document.documentElement.classList.contains('af-boot')).catch(() => false);
    if (on) { seen = true; if (!shot) { shot = true; await p.screenshot({ path: path.join(OUT, 'phone-opening-390x844-TEST.png') }).catch(() => {}); } } else if (seen) { gone = Date.now() - t0; break; } await p.waitForTimeout(20); }
  ok('installed app, cold start: the opening screen shows and is gone in under 600 ms', seen && gone > 0 && gone < 600 + 150, 'seen=' + seen + ' gone after ' + gone + ' ms (the limit is 600 ms of its own clock; 150 ms is the measuring step of this script)');
  const own = await p.evaluate(() => window.__afBootMs || -1); ok('the opening screen measured by its own clock: under 600 ms', own > 0 && own < 600, own + ' ms');
  await p.goto(BASE + '/next/leads.html', { waitUntil: 'commit' }); let again = false; for (let i = 0; i < 15; i++) { if (await p.evaluate(() => document.documentElement.classList.contains('af-boot')).catch(() => false)) again = true; await p.waitForTimeout(20); }
  ok('installed app: the next page of the same visit shows no opening screen', !again); await ctx.close();
  const c2 = await context(390, 844, 'light', { motion: true }); const p2 = await c2.newPage(); await p2.goto(BASE + '/next/admin.html', { waitUntil: 'commit' }); let tab = false; for (let i = 0; i < 15; i++) { if (await p2.evaluate(() => document.documentElement.classList.contains('af-boot')).catch(() => false)) tab = true; await p2.waitForTimeout(20); }
  ok('a plain browser tab (not installed): no opening screen', !tab); await c2.close();
  const c3 = await context(390, 844, 'light', { standalone: true }); const p3 = await c3.newPage(); await p3.goto(BASE + '/next/admin.html', { waitUntil: 'commit' }); let rm = false; for (let i = 0; i < 15; i++) { if (await p3.evaluate(() => document.documentElement.classList.contains('af-boot')).catch(() => false)) rm = true; await p3.waitForTimeout(20); }
  ok('reduced motion: no opening screen', !rm); await c3.close(); }

/* ── nothing jumps when the bar arrives (every frame of the load is sampled); the staff page keeps the bar's place only where the bar was before ── */
{ const ctx = await context(390, 844, 'light');
  await ctx.addInitScript(() => { window.__f = []; window.__cls = 0;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
    const tick = () => { const b = document.body; if (b) { const c = getComputedStyle(b); window.__f.push({ pad: c.paddingTop + ' / ' + c.paddingBottom, bar: !!document.querySelector('nav.ibar'), ph: document.documentElement.classList.contains('af-ph'), css: !!document.getElementById('afCss') }); } requestAnimationFrame(tick); };
    requestAnimationFrame(tick); });
  const read = (p) => p.evaluate(() => { const f = window.__f; return { n: f.length, before: f.filter((x) => !x.bar).length, pads: [...new Set(f.map((x) => x.pad))], phBefore: f.filter((x) => !x.bar && x.ph).length, cssBefore: f.filter((x) => !x.bar && x.css).length, bar: !!document.querySelector('nav.ibar'), cls: Math.round(window.__cls * 10000) / 10000,
    tc: (document.querySelector('meta[name="theme-color"]') || {}).content || '', note: localStorage.getItem('ishur_af_sub') || '' }; });
  for (const pg of PAGES.slice(0, 4)) {
    const one = await page(ctx, pg.url, 900); const v1 = await read(one.p); await one.p.close();
    const two = await page(ctx, pg.url, 900); const v2 = await read(two.p);
    if (pg.id === 'crew') {
      ok('no jump · crew, first visit on this phone: the file does nothing before the bar is there (a hostess never gets a bar place)', v1.bar && v1.cssBefore === 0 && v1.phBefore === 0 && /crew\.html/.test(v1.note), J({ frames: v1.n, before: v1.before, note: v1.note }));
      ok('no jump · crew, next visits: the phone\'s status bar takes the bar\'s colour (first theme-color in the head)', /^#0a2119$/i.test(v2.tc), v2.tc);
    } else ok('no jump · ' + pg.id + ', first visit: the page\'s top and bottom space is the same in every frame, before and after the bar', v1.bar && v1.pads.length === 1, J({ frames: v1.n, before: v1.before, pads: v1.pads, cls: v1.cls }));
    ok('no jump · ' + pg.id + ', next visits: the page\'s top and bottom space is the same in every frame, before and after the bar', v2.bar && v2.pads.length === 1 && v2.n > 5, J({ frames: v2.n, before: v2.before, pads: v2.pads, cls: v2.cls }));
    if (pg.id === 'week') {
      await two.p.tap('.ibar-in > .ibar-more:not(.tp-dock)'); await two.p.waitForTimeout(450);
      const g = await two.p.evaluate(() => { const r = document.querySelector('.ibar-grab').getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + 40); return { h: Math.round(r.height), hit: !!(el && el.closest('.ibar-grab')) }; });
      ok('sheet: the handle takes the finger over 44px of height', g.hit, J(g));
      const shut = await two.p.evaluate(() => { document.querySelector('.ibar-shade').dispatchEvent(new MouseEvent('click', { bubbles: false })); return !document.querySelector('.ibar-menu').classList.contains('on'); });
      ok('sheet: the backdrop closes it by its own listener (a press that never reaches the document, as on the iPhone)', shut);
    }
    await two.p.close();
  }
  await ctx.close(); }

/* ── the manifest of the installed app ── */
{ const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'next/manifest.webmanifest'), 'utf8'));
  ok('manifest: name, short name, standalone, colours, scope and start inside /next/', !!m.name && !!m.short_name && m.display === 'standalone' && /^#/.test(m.theme_color) && /^#/.test(m.background_color) && m.scope === '/next/' && m.start_url.startsWith('/next/'), J([m.name, m.short_name, m.display]));
  ok('manifest: every icon file exists in the repo', m.icons.length >= 3 && m.icons.every((i) => fs.existsSync(path.join(ROOT, i.src.split('?')[0]))), m.icons.map((i) => i.src).join(' '));
  const pages = fs.readdirSync(path.join(ROOT, 'next')).filter((f) => f.endsWith('.html')).filter((f) => /next\/assets\/adminbar\.js/.test(fs.readFileSync(path.join(ROOT, 'next', f), 'utf8')));
  const miss = pages.filter((f) => { const s = fs.readFileSync(path.join(ROOT, 'next', f), 'utf8'); return !(/viewport-fit=cover/.test(s) && /rel="manifest"/.test(s) && /apple-mobile-web-app-capable/.test(s) && /apple-touch-icon/.test(s) && /next\/assets\/appfeel\.js/.test(s) && s.indexOf('appfeel.js') < s.indexOf('adminbar.js')); });
  ok('every back-office page (' + pages.length + ') has the app tags and loads the early script before the bar', pages.length >= 20 && miss.length === 0, miss.join(' ')); }

}
/* ── the computer did not change ── */
/* a screenshot that differs is taken ONE more time (a count that arrives late can miss the first take); the line says so, with where the first take differed */
async function where(fa, fb) { const ctx = await browser.newContext(); const p = await ctx.newPage(); const u = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
  const r = await p.evaluate(async ([a, b]) => { const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); ok(x.getImageData(0, 0, i.width, i.height)); }; i.src = src; });
    const A = await load(a), B = await load(b); if (A.width !== B.width || A.height !== B.height) return 'size ' + A.width + 'x' + A.height + ' / ' + B.width + 'x' + B.height;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0; for (let i = 0; i < A.data.length; i += 4) if (A.data[i] !== B.data[i] || A.data[i + 1] !== B.data[i + 1] || A.data[i + 2] !== B.data[i + 2]) { const px = (i / 4) % A.width, py = Math.floor(i / 4 / A.width); n++; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
    return n ? n + ' pixels inside x ' + x0 + '-' + x1 + ', y ' + y0 + '-' + y1 : 'no pixel differs (only the file bytes)'; }, [u(fa), u(fb)]); await ctx.close(); return r; }
{ const made = await desktop(OUT); let same = 0; const diff = [], notes = [];
  for (const f of made) { const a = path.join(BASE_DIR, f), b = path.join(OUT, f); if (!fs.existsSync(a)) { diff.push(f + ' (no baseline)'); continue; }
    if (Buffer.compare(fs.readFileSync(a), fs.readFileSync(b)) === 0) { same++; continue; }
    const first = await where(a, b); const m = /^desk-(\w+)-(light|dark)-/.exec(f), pg = PAGES.find((x) => x.id === m[1]);
    const ctx = await context(1440, 900, m[2]); const { p } = await page(ctx, pg.url, 3200); await p.screenshot({ path: b, animations: 'disabled', caret: 'hide' }); await ctx.close();
    if (Buffer.compare(fs.readFileSync(a), fs.readFileSync(b)) === 0) { same++; notes.push(f + ' needed a second take (the first differed: ' + first + ')'); } else diff.push(f + ' (' + await where(a, b) + ')'); }
  ok('computer 1440x900: ' + made.length + ' screenshots byte-identical to the baseline of origin/staging', same === made.length && made.length === 10, same + '/' + made.length + (notes.length ? ' · ' + notes.join('; ') : '') + (diff.length ? ' differ: ' + diff.join(', ') : '')); }

await browser.close(); server.close();
const bad = res.filter((x) => !x).length; console.log(`\n${res.length - bad}/${res.length} passed`); process.exit(bad ? 1 : 0);
