#!/usr/bin/env node
/* 06/12, Richard: the in-page alert (assets/staff-island.js, loaded by next/assets/adminbar.js): a pill at the top centre
   for a task given to me, a new lead, a sale or an upgrade; a soft sound; a mute row in the account menu.
   Serves this checkout, stubs every /api/* call (the feed is answered from a list this script fills), answers every other
   host with an empty reply. Phone and computer widths, light and dark.
   Run from the repo root:  PW_PATH=…/playwright/index.mjs node scripts/staff-island-check.mjs [shots-dir] */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = process.cwd(); const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PW_PATH || process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let b; try { b = await chromium.launch(); } catch (e) { b = await chromium.launch({ channel: 'chrome' }); }
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };

const LEAD = { id: 'lead:m77', n: 101, kind: 'lead', title: 'ליד חדש', body: 'דנה · חתונה', url: '/next/leads.html#lead=m77' };
const TASK = { id: 'task:t1', n: 102, kind: 'task', title: 'משימה חדשה בשבילך', body: 'לבדוק את הרשימה של משפחת לוי', url: '' };
const SALE = { id: 'sale:R1', n: 103, kind: 'sale', title: 'מכירה נסגרה', body: 'רון · 300 מוזמנים פרמיום', url: '' };
const UPG = { id: 'upgrade:R2', n: 104, kind: 'upgrade', title: 'שדרוג נרכש', body: 'מיכל · סבב שיחות', url: '' };
const BAD = { id: 'lead:x', n: 105, kind: 'lead', title: '<img src=x onerror=window.__xss=1>', body: '<b>שם</b>', url: 'https://evil.example/x' };
const BOARD = { ok: true, monday: 'ok', cursor: 1, synced_at: '2026-12-06T08:00:00Z', items: [
  { id: 'm77', name: 'דנה לוי', phone: '972521111111', event: 'חתונה', guests: 200, visits: 1, stage: 'LeadStart', package: '', price: null, source: 'ישיר', ad: '', status: 'חדש', owner: '', next: '', notes: '', dial: false, group: 'לידים', created_at: '2026-12-06T08:00:00Z', first_at: '2026-12-06', touch_at: '2026-12-06T08:00:00Z', touch_text: '' },
  { id: 'm78', name: 'יוסי כהן', phone: '972522222222', event: 'בר מצווה', guests: 120, visits: 1, stage: 'LeadStart', package: '', price: null, source: 'ישיר', ad: '', status: 'חדש', owner: '', next: '', notes: '', dial: false, group: 'לידים', created_at: '2026-12-05T08:00:00Z', first_at: '2026-12-05', touch_at: '2026-12-05T08:00:00Z', touch_text: '' }] };

async function open(pg, w, h, theme, opt = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 769, isMobile: w < 769, locale: 'he-IL', reducedMotion: opt.still ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(([theme, cur]) => { try { localStorage.setItem('ishur_calls_key', 'us.fixture'); if (!localStorage.getItem('ishur_theme')) localStorage.setItem('ishur_theme', theme); if (cur && !sessionStorage.getItem('seeded')) { localStorage.setItem('ishur_island_cur', cur); sessionStorage.setItem('seeded', '1'); } } catch (e) {} }, [theme, opt.cursor || '']);
  const p = await ctx.newPage(); const errs = [], asks = [], st = { wait: [], boards: [], signed: opt.signed !== false };
  p.on('pageerror', (e) => errs.push('pageerror: ' + String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text() + ' @ ' + (m.location().url || '')); });
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === BASE) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.fulfill({ status: 200, contentType: /\.css(\?|$)/.test(u.pathname) || /fonts\.googleapis/.test(u.host) ? 'text/css' : 'text/plain', body: '' });
    if (u.pathname === '/api/staff-feed') { let j = {}; try { j = JSON.parse(route.request().postData() || '{}'); } catch (e) {} asks.push(j);
      if (!st.signed) return route.fulfill({ json: { ok: true, signed_in: false, cursor: 0, events: [] } });
      if (!(Number(j.cursor) > 0)) return route.fulfill({ json: { ok: true, signed_in: true, cursor: 100, events: [] } });
      const events = st.wait.splice(0); return route.fulfill({ json: { ok: true, signed_in: true, cursor: events.length ? Math.max(...events.map((e) => e.n)) : Number(j.cursor), events } }); }
    if (u.pathname === '/api/staff-push') return route.fulfill({ json: { ok: true, ready: true, signed_in: true, key: '', mine: false } });
    if (u.pathname === '/api/team') return route.fulfill({ json: { ok: true, me: { email: 'x@ishur.io', name: 'בדיקה', roles: ['admin'], lead: true }, team: [], items: [], counts: { badge: 0 }, pages: [], page_of: {}, hide: [] } });
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    if (u.pathname === '/api/crm/leads/board') { st.boards.push(u.search); return route.fulfill({ json: opt.late && !/fresh=1/.test(u.search) ? { ...BOARD, items: BOARD.items.slice(1) } : BOARD }); }
    if (/^\/api\/crm\/leads\/m\d+$/.test(u.pathname)) return route.fulfill({ json: { ok: true, lead: BOARD.items.find((x) => x.id === u.pathname.split('/').pop()) || null, notes: [], activities: [] } });
    return route.fulfill({ json: { ok: true, events: [], items: [], leads: [], rows: [] } }); });
  await p.goto(BASE + '/next/' + pg);
  await p.waitForFunction(() => !!window.IshurIsland, null, { timeout: 8000 });
  await p.waitForSelector('#isMute', { state: 'attached', timeout: 8000 });
  await p.waitForFunction((want) => (want ? true : !!localStorage.getItem('ishur_island_cur')), !st.signed, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(400);
  return { ctx, p, errs, asks, st };
}
/* put events in the feed and ask now (the page asks by itself every 30 s) */
const feed = async (o, evs) => { o.st.wait.push(...evs); await o.p.evaluate(() => window.IshurIsland.poll()); await o.p.waitForTimeout(650); };
const look = (p) => p.evaluate(() => {
  const r = (el) => { if (!el) return null; const x = el.getBoundingClientRect(); return { x: Math.round(x.x * 10) / 10, y: Math.round(x.y * 10) / 10, w: Math.round(x.width * 10) / 10, h: Math.round(x.height * 10) / 10, r: Math.round(x.right * 10) / 10, cx: Math.round((x.x + x.width / 2) * 10) / 10 }; };
  const pills = [...document.querySelectorAll('.isl')].filter((e) => !e.classList.contains('out')), el = pills[0] || null, wrap = document.querySelector('.isl-wrap');
  const cs = el ? getComputedStyle(el) : null, main = el && el.querySelector('.isl-main'), x = el && el.querySelector('.isl-x');
  const sheet = document.getElementById('lsheet'), mute = document.getElementById('isMute');
  const css = (document.getElementById('isl-css') || {}).textContent || '';
  return { n: pills.length, all: document.querySelectorAll('.isl').length, wrap: !!wrap, vw: innerWidth, sw: document.documentElement.scrollWidth, theme: document.documentElement.getAttribute('data-theme'),
    pill: r(el), main: r(main), x: r(x), tag: main ? main.tagName : '', href: main ? main.getAttribute('href') || '' : '', kind: el ? el.getAttribute('data-kind') : '',
    title: el ? (el.querySelector('.isl-t') || {}).textContent || '' : '', body: el ? (el.querySelector('.isl-b') || {}).textContent || '' : '', html: el ? el.querySelector('.isl-tx').innerHTML : '',
    bg: cs ? cs.backgroundColor : '', dir: cs ? cs.direction : '', op: cs ? cs.opacity : '', tf: cs ? cs.transform : '', radius: cs ? parseFloat(cs.borderTopLeftRadius) : 0, font: cs ? cs.fontFamily : '', pos: wrap ? getComputedStyle(wrap).position : '', z: wrap ? Number(getComputedStyle(wrap).zIndex) : 0,
    padTop: wrap ? parseFloat(getComputedStyle(wrap).paddingTop) : -1, safe: /\.isl-wrap\{[^}]*padding:calc\(8px \+ env\(safe-area-inset-top/.test(css), still: /prefers-reduced-motion:reduce/.test(css),
    role: wrap ? wrap.getAttribute('role') : '', party: !!el && el.classList.contains('party'), bits: el ? el.querySelectorAll('.isl-c').length : 0, anim: cs ? cs.animationName : '',
    beeps: window.__islBeeps || 0, muteKey: localStorage.getItem('ishur_island_mute'), cur: localStorage.getItem('ishur_island_cur'), muteText: mute ? mute.textContent.trim() : '', mutePressed: mute ? mute.getAttribute('aria-pressed') : '', muteH: mute ? mute.getBoundingClientRect().height : 0,
    muteAfterAlerts: !!mute && !!mute.previousElementSibling && mute.previousElementSibling.id === 'saBtn', muteIcon: !!(mute && mute.querySelector('svg')),
    path: location.pathname, hash: location.hash, sheetOn: !!sheet && !sheet.hidden && sheet.classList.contains('in'), sheetName: sheet ? ((sheet.querySelector('#lsN') || {}).textContent || '') : '', sheetTel: !!(sheet && sheet.querySelector('a[href^="tel:"], [data-call], [data-rc]')), xss: window.__xss || 0 };
});
const shot = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, name + '.png') }); };
const openMenu = async (p, w) => { if (w > 768) { await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); } else { await p.tap('.ibar-more:not(.tp-dock)'); await p.waitForSelector('.ibar-menu.on'); await p.evaluate(() => document.getElementById('isMute').scrollIntoView({ block: 'center' })); } };
const closeMenu = async (p, w) => { if (w > 768) await p.keyboard.press('Escape'); else await p.evaluate(() => { document.body.click(); }); await p.waitForTimeout(150); };
const DARK_BG = 'rgb(15, 76, 53)', LIGHT_BG = 'rgb(15, 46, 34)';

for (const pg of ['admin.html', 'leads.html']) for (const theme of ['light', 'dark']) for (const w of [1440, 390]) {
  const tag = `${pg} ${w} ${theme}`; const o = await open(pg, w, w > 768 ? 900 : 844, theme); const { p, errs, asks } = o;
  let g = await look(p);
  ok(`${tag}: the page runs in the ${theme} theme`, theme === 'dark' ? g.theme === 'dark' : g.theme !== 'dark', String(g.theme));
  ok(`${tag}: the first ask carries no cursor, shows nothing, and keeps the end of the feed for later`, asks.length >= 1 && asks[0].cursor === undefined && asks[0].admin_key === 'us.fixture' && g.all === 0 && g.cur === '100', JSON.stringify([asks.length, asks[0], g.all, g.cur]));
  /* ── a lead and a task arrive together, before the person touched the page ── */
  await feed(o, [LEAD, TASK]); g = await look(p);
  ok(`${tag}: the next ask carries the cursor; one pill shows (the second waits its turn)`, asks[asks.length - 1].cursor === 100 && g.n === 1 && g.all === 1 && g.title === 'ליד חדש' && g.body === 'דנה · חתונה' && g.kind === 'lead' && g.cur === '102', JSON.stringify([asks[asks.length - 1].cursor, g.n, g.title, g.cur]));
  ok(`${tag}: the pill is at the top centre of the screen, inside it, no sideways scroll`, g.pos === 'fixed' && Math.abs(g.pill.cx - g.vw / 2) <= 1.5 && g.pill.x >= 8 && g.pill.r <= g.vw - 8 && g.pill.y <= 24 && g.sw <= g.vw, JSON.stringify([g.pill, g.vw, g.sw]));
  ok(`${tag}: it sits below the safe area (8px + env(safe-area-inset-top)) and above the menus`, g.safe && g.padTop >= 8 && g.pill.y >= 8 && g.z > 9001, JSON.stringify([g.safe, g.padTop, g.pill.y, g.z]));
  ok(`${tag}: at least 44px tall; the open target and the close button are at least 44px`, g.pill.h >= 44 && g.main.h >= 44 && g.x.h >= 44 && g.x.w >= 44, JSON.stringify([g.pill.h, g.main.h, g.x]));
  ok(`${tag}: our colours for the ${theme} theme, fully round, Heebo, right to left, fully shown, announced politely`, g.bg === (theme === 'dark' ? DARK_BG : LIGHT_BG) && g.radius >= g.pill.h / 2 && /Heebo/.test(g.font) && g.dir === 'rtl' && g.op === '1' && g.tf === 'none' && g.role === 'status', JSON.stringify([g.bg, g.radius, g.font, g.dir, g.op, g.tf, g.role]));
  ok(`${tag}: the lead pill is a link to the lead's card`, g.tag === 'A' && g.href === '/next/leads.html#lead=m77', g.tag + ' ' + g.href);
  ok(`${tag}: no sound before the person touched the page`, g.beeps === 0, String(g.beeps));
  await shot(p, `island-${pg.replace('.html', '')}-${w}-${theme}-lead`);
  /* ── the close button, then the task takes its turn (now the page was touched: one sound) ── */
  if (w > 768) await p.click('.isl:not(.out) .isl-x'); else await p.tap('.isl:not(.out) .isl-x');
  await p.waitForTimeout(900); g = await look(p);
  ok(`${tag}: the close button closes it and the waiting task shows next, with a sound`, g.n === 1 && g.all === 1 && g.kind === 'task' && g.title === 'משימה חדשה בשבילך' && g.tag === 'BUTTON' && g.beeps === 1, JSON.stringify([g.n, g.all, g.kind, g.tag, g.beeps]));
  ok(`${tag}: a long text stays on one line inside the screen`, g.pill.r <= g.vw - 8 && g.pill.x >= 8 && g.pill.h < 70 && Math.abs(g.pill.cx - g.vw / 2) <= 1.5, JSON.stringify(g.pill));
  await p.keyboard.press('Escape'); await p.waitForTimeout(500); g = await look(p);
  ok(`${tag}: Escape closes it; nothing is left on the page`, g.all === 0 && !g.wrap, JSON.stringify([g.all, g.wrap]));
  /* ── the mute row in the account menu ── */
  await openMenu(p, w); g = await look(p);
  ok(`${tag}: the account menu has the sound row right after the alerts row: icon, 44px, "on"`, g.muteAfterAlerts && g.muteIcon && g.muteH >= 44 && g.muteText === 'צליל התראות: פועל' && g.mutePressed === 'true' && g.muteKey === null, JSON.stringify([g.muteAfterAlerts, g.muteH, g.muteText, g.mutePressed, g.muteKey]));
  if (w > 768) await p.click('#isMute'); else await p.tap('#isMute'); g = await look(p);
  ok(`${tag}: a click mutes this device (kept in localStorage) and makes no sound`, g.muteText === 'צליל התראות: מושתק' && g.mutePressed === 'false' && g.muteKey === '1' && g.beeps === 1, JSON.stringify([g.muteText, g.muteKey, g.beeps]));
  await closeMenu(p, w);
  /* ── a sale: the celebration, muted ── */
  await feed(o, [SALE]); g = await look(p);
  ok(`${tag}: a sale shows as a celebration (gold glow + confetti), with no sound while muted and no amount in it`, g.n === 1 && g.kind === 'sale' && g.party && g.bits === 14 && g.anim === 'isl-glow' && g.beeps === 1 && !/₪|\d{4}/.test(g.title + g.body) && g.body === 'רון · 300 מוזמנים פרמיום', JSON.stringify([g.kind, g.party, g.bits, g.anim, g.beeps, g.body]));
  ok(`${tag}: the celebration pill is still top centre, inside the screen, 44px`, Math.abs(g.pill.cx - g.vw / 2) <= 1.5 && g.pill.h >= 44 && g.pill.x >= 8 && g.pill.r <= g.vw - 8 && g.sw <= g.vw, JSON.stringify(g.pill));
  await shot(p, `island-${pg.replace('.html', '')}-${w}-${theme}-sale`);
  /* swipe it away on the phone, click on the computer (a pill with no link closes on a click) */
  if (w <= 768) await p.evaluate(() => { const el = document.querySelector('.isl'), r = el.getBoundingClientRect(), mk = (y) => new Touch({ identifier: 1, target: el, clientX: r.x + r.width / 2, clientY: y });
    el.dispatchEvent(new TouchEvent('touchstart', { touches: [mk(r.y + 20)], changedTouches: [mk(r.y + 20)], bubbles: true })); el.dispatchEvent(new TouchEvent('touchmove', { touches: [mk(r.y - 20)], changedTouches: [mk(r.y - 20)], bubbles: true })); el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [mk(r.y - 20)], bubbles: true })); });
  else await p.click('.isl:not(.out) .isl-main');
  await p.waitForTimeout(500); g = await look(p);
  ok(`${tag}: ${w <= 768 ? 'a swipe up' : 'a click'} sends it away`, g.all === 0 && !g.wrap, JSON.stringify([g.all, g.wrap]));
  /* ── sound back on: the click itself plays the sample; the next alert sounds ── */
  await openMenu(p, w); if (w > 768) await p.click('#isMute'); else await p.tap('#isMute'); g = await look(p);
  ok(`${tag}: a second click turns the sound back on and plays it once`, g.muteText === 'צליל התראות: פועל' && g.muteKey === null && g.beeps === 2, JSON.stringify([g.muteText, g.muteKey, g.beeps]));
  await closeMenu(p, w);
  await feed(o, [UPG]); g = await look(p);
  ok(`${tag}: an upgrade is a celebration too, with its sound`, g.kind === 'upgrade' && g.party && g.title === 'שדרוג נרכש' && g.beeps === 3, JSON.stringify([g.kind, g.party, g.beeps]));
  await p.keyboard.press('Escape'); await p.waitForTimeout(450);
  /* ── text from outside is shown as text; a link that is not ours is not a link ── */
  await feed(o, [BAD]); g = await look(p);
  ok(`${tag}: a name with markup is shown as plain text, and a foreign address is dropped`, g.n === 1 && g.xss === 0 && g.title === BAD.title && !/<img|<b>/.test(g.html) && g.tag === 'BUTTON' && g.href === '', JSON.stringify([g.title, g.html.slice(0, 80), g.tag]));
  await p.keyboard.press('Escape'); await p.waitForTimeout(450);
  /* ── the same event twice is shown once; a hidden tab does not ask ── */
  await feed(o, [{ ...UPG, n: 110 }]); g = await look(p);
  ok(`${tag}: an event already shown is not shown again`, g.all === 0, String(g.all));
  const before = asks.length;
  await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); return window.IshurIsland.poll(); });
  ok(`${tag}: a tab that is not in front does not ask the server`, asks.length === before, `${before} → ${asks.length}`);
  await p.evaluate(() => { delete document.visibilityState; });
  /* ── the lead pill opens the lead's card ── */
  await feed(o, [{ ...LEAD, id: 'lead:m77b', n: 120 }]);
  if (pg === 'leads.html') { if (w > 768) await p.click('.isl:not(.out) .isl-main'); else await p.tap('.isl:not(.out) .isl-main'); await p.waitForTimeout(700); }
  else { await Promise.all([p.waitForURL('**/next/leads.html**', { timeout: 8000 }), w > 768 ? p.click('.isl:not(.out) .isl-main') : p.tap('.isl:not(.out) .isl-main')]); await p.waitForSelector('#lsheet.in', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(500); }
  g = await look(p);
  ok(`${tag}: a click on the lead pill opens that lead's card on the leads page${pg === 'leads.html' ? ' (no reload)' : ''}, ready to dial`, g.path === '/next/leads.html' && g.sheetOn && /דנה לוי/.test(g.sheetName) && g.sheetTel && g.hash === '' && g.n === 0, JSON.stringify([g.path, g.sheetOn, g.sheetName, g.sheetTel, g.hash, g.n]));
  await shot(p, `island-${pg.replace('.html', '')}-${w}-${theme}-card`);
  if (pg !== 'leads.html') { await p.waitForFunction(() => !!window.IshurIsland, null, { timeout: 8000 }); await p.waitForTimeout(1800); g = await look(p);
    ok(`${tag}: on the next page the kept cursor is sent, so nothing is lost and nothing old shows`, asks[asks.length - 1].cursor === 120 && g.all === 0, JSON.stringify([asks[asks.length - 1].cursor, g.all])); }
  ok(`${tag}: no console errors, no script errors`, errs.length === 0, errs.join(' | ').slice(0, 400)); await o.ctx.close();
}

/* it leaves by itself after about 6 seconds, and a pointer resting on it keeps it */
{ const o = await open('admin.html', 1440, 900, 'light'); const { p, errs } = o;
  await feed(o, [TASK]); const t0 = Date.now(); await p.hover('.isl .isl-main'); await p.waitForTimeout(6600); let g = await look(p);
  ok('a pointer resting on the pill keeps it open past 6 seconds', g.n === 1, String(g.n));
  await p.mouse.move(700, 600); await p.waitForTimeout(3000); g = await look(p);
  ok('after the pointer leaves it closes by itself', g.all === 0 && !g.wrap, JSON.stringify([g.all, g.wrap, Date.now() - t0]));
  await feed(o, [{ ...TASK, id: 'task:t2', n: 104 }]); await p.waitForTimeout(4600); g = await look(p); const at5 = g.n;
  await p.waitForTimeout(2200); g = await look(p);
  ok('left alone, a task pill is there at 5 seconds and gone by 7.5 (about 6 seconds); nothing covers the page after it', at5 === 1 && g.all === 0 && !g.wrap, JSON.stringify([at5, g.all, g.wrap]));
  await feed(o, [{ ...SALE, id: 'sale:R2', n: 105 }]); await p.waitForTimeout(12000); g = await look(p); const at12 = g.n;
  await p.waitForTimeout(4500); g = await look(p);
  ok('06/12: a sale pill stays longer: there at 12 seconds, gone by 16.5 (about 15 seconds)', at12 === 1 && g.all === 0 && !g.wrap, JSON.stringify([at12, g.all, g.wrap]));
  ok('auto-hide: no console errors', errs.length === 0, errs.join(' | ').slice(0, 400)); await o.ctx.close(); }
/* a lead that came in a moment ago is not in the list the page holds: one fresh read, then its card opens; a second pill works the same way */
for (const w of [1440, 390]) { const o = await open('leads.html', w, w > 768 ? 900 : 844, 'light', { late: true }); const { p, errs } = o;
  const had = await p.evaluate(() => !!document.querySelector('[data-p="m77"]')), other = await p.evaluate(() => !!document.querySelector('[data-p="m78"]'));
  await feed(o, [LEAD]); if (w > 768) await p.click('.isl:not(.out) .isl-main'); else await p.tap('.isl:not(.out) .isl-main');
  await p.waitForSelector('#lsheet.in', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(400); let g = await look(p);
  ok(`new lead ${w}: not in the list yet → the page reads the list fresh once and opens the card`, !had && other && g.sheetOn && /דנה לוי/.test(g.sheetName) && o.st.boards.filter((s) => /fresh=1/.test(s)).length === 1 && g.hash === '', JSON.stringify([had, g.sheetOn, g.sheetName, o.st.boards, g.hash]));
  await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  await feed(o, [{ ...LEAD, id: 'lead:m404', n: 130, url: '/next/leads.html#lead=m404' }]); if (w > 768) await p.click('.isl:not(.out) .isl-main'); else await p.tap('.isl:not(.out) .isl-main'); await p.waitForTimeout(900); g = await look(p);
  ok(`new lead ${w}: a lead the board does not have: one more fresh read, no card, nothing breaks`, !g.sheetOn && o.st.boards.filter((s) => /fresh=1/.test(s)).length === 2, JSON.stringify([g.sheetOn, o.st.boards]));
  ok(`new lead ${w}: no console errors`, errs.length === 0, errs.join(' | ').slice(0, 400)); await o.ctx.close(); }
/* reduced motion: no drop, no confetti, no glow */
for (const w of [1440, 390]) { const o = await open('admin.html', w, w > 768 ? 900 : 844, 'light', { still: true }); const { p, errs } = o;
  await feed(o, [SALE]); const g = await look(p);
  ok(`reduced motion ${w}: the celebration shows with no confetti, no glow animation and no movement`, g.n === 1 && g.party && g.bits === 0 && g.anim === 'none' && g.tf === 'none' && g.op === '1' && g.still && Math.abs(g.pill.cx - g.vw / 2) <= 1.5, JSON.stringify([g.party, g.bits, g.anim, g.tf, g.op]));
  ok(`reduced motion ${w}: no console errors`, errs.length === 0, errs.join(' | ').slice(0, 400)); await o.ctx.close(); }
/* the shared key with no person: the server says "nobody", nothing is kept and nothing shows */
{ const o = await open('admin.html', 1440, 900, 'light', { signed: false }); const { p, errs, asks } = o;
  await p.waitForTimeout(1500); o.st.wait.push(LEAD); await p.evaluate(() => window.IshurIsland.poll()); await p.waitForTimeout(500); const g = await look(p);
  ok('nobody signed in: asks, shows nothing, keeps no cursor', asks.length >= 2 && g.all === 0 && g.cur === null, JSON.stringify([asks.length, g.all, g.cur]));
  ok('nobody signed in: no console errors', errs.length === 0, errs.join(' | ').slice(0, 400)); await o.ctx.close(); }
/* an embedded page (inside the admin frame) never shows a second pill */
{ const o = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await o.newPage();
  await p.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'us.fixture'); } catch (e) {} });
  await p.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === BASE) return route.continue(); return route.fulfill(u.pathname.startsWith('/api/') ? { json: { ok: true, items: [], events: [] } } : { status: 200, contentType: 'text/plain', body: '' }); });
  await p.goto(BASE + '/next/leads.html?embed=1'); await p.addScriptTag({ url: BASE + '/assets/staff-island.js' }); await p.waitForTimeout(300);
  ok('an embedded page (embed=1) does not start the alert', await p.evaluate(() => !window.IshurIsland)); await o.close(); }

await b.close(); server.close();
const bad = res.filter((x) => !x).length;
console.log(`\n${res.length - bad}/${res.length} passed` + (bad ? ` · ${bad} FAILED` : ''));
process.exit(bad ? 1 : 0);
