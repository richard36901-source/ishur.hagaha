#!/usr/bin/env node
/* 05/12 the menu after Richard's request: management pages in the rail pinned to its bottom (admins only), the collapse
   control as an icon beside the logo, the tasks button next to the moon (computer) / a slot of the bottom bar (phone).
   Serves this checkout, stubs every /api/* call, blocks every other host.
   Run from the repo root:  PLAYWRIGHT_PATH=…/playwright/index.mjs node scripts/menu-dock-check.mjs <shots-dir> */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = process.cwd(); const OUT = process.argv[2] || '.'; fs.mkdirSync(OUT, { recursive: true });
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let b; try { b = await chromium.launch(); } catch (e) { b = await chromium.launch({ channel: 'chrome' }); }
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };
const team = (roles) => ({ ok: true, me: { email: 'x@ishur.io', name: 'בדיקה', roles, lead: roles.includes('admin') }, team: [], items: [], counts: { badge: 3 }, pages: [], page_of: {}, hide: [] });
async function open(w, h, roles) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 769, isMobile: w < 769, locale: 'he-IL' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'us.fixture'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === BASE) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    if (u.pathname === '/api/team') return route.fulfill({ json: team(roles) });
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true, events: [] } }); });
  await p.goto(BASE + '/next/clients.html'); await p.waitForTimeout(1800);
  return { ctx, p, errs };
}
const look = (p) => p.evaluate(() => {
  const r = (el) => { if (!el) return null; const x = el.getBoundingClientRect(); return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height), r: Math.round(x.right), b: Math.round(x.bottom) }; };
  const shown = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
  const mg = document.querySelector('.ibar-mg'), col = document.querySelector('.ibar-col'), brand = document.querySelector('.ibar-brand');
  const corner = [...document.querySelectorAll('.ibar-corner > *')];
  const dock = document.querySelector('.ibar-corner .tp-dock'), bar = document.querySelector('.ibar-in .tp-dock'), tab = document.querySelector('.tp-tab');
  const barKids = [...document.querySelectorAll('.ibar-in > *')].filter(shown).map((e) => (e.querySelector('.ls') || e.querySelector('span') || e).textContent.trim());
  return { vh: innerHeight, mgShown: shown(mg), mg: r(mg), mgLinks: mg ? [...mg.querySelectorAll('a .lf')].map((a) => a.textContent.trim()) : [], nav: r(document.querySelector('nav.ibar')),
    col: r(col), colText: col ? col.textContent.trim() : null, colInHead: !!document.querySelector('.ibar-hd .ibar-col'), brand: r(brand),
    dockShown: shown(dock), dockIx: corner.indexOf(dock), moonIx: corner.findIndex((e) => /תצוגה/.test(e.getAttribute('aria-label') || '')), dockDot: dock ? (dock.querySelector('.tp-dot') || {}).textContent : null,
    barShown: shown(bar), barKids, tabShown: shown(tab),
    tmenu: [...document.querySelectorAll('.ibar-tmenu a')].map((a) => a.textContent.trim()), menu: [...document.querySelectorAll('.ibar-menu a')].map((a) => a.textContent.trim()),
    sw: document.documentElement.scrollWidth, vw: innerWidth };
});

{ const { ctx, p, errs } = await open(1440, 900, ['admin']); const g = await look(p);
  ok('computer, admin: ONE "ניהול" entry at the rail bottom (Richard 05/12 evening)', g.mgShown && g.mgLinks.join('|') === 'ניהול', g.mgLinks.join('|'));
  { await p.goto(BASE + '/next/automations.html'); await p.waitForTimeout(1500); const row = await p.evaluate(() => [...document.querySelectorAll('.ibar-sub a')].map((a) => a.textContent.trim() + (a.classList.contains('on') ? '*' : '')));
    ok('computer: a management page shows the five pages as its top row, the open one lit', row.join('|') === 'שליטה|המוח|אוטומציות*|משתמשים והרשאות' && await p.evaluate(() => getComputedStyle(document.querySelector('.ibar-tools')).display !== 'none'), row.join('|')); await p.goto(BASE + '/next/clients.html'); await p.waitForTimeout(1200); }
  { await p.click('.ibar-col'); await p.waitForTimeout(400); const c = await p.evaluate(() => { const b = document.querySelector('.ibar-brand'), col = document.querySelector('.ibar-col').getBoundingClientRect(), hd = document.querySelector('.ibar-hd').getBoundingClientRect(); return { brand: getComputedStyle(b).display, colW: col.width, mid: Math.abs((col.x + col.width / 2) - (hd.x + hd.width / 2)), kids: [...document.querySelectorAll('.ibar-hd > *')].filter((e) => getComputedStyle(e).display !== 'none').length }; });
    ok('computer, collapsed: the arrow alone stands in the logo place; no logo', c.brand === 'none' && c.kids === 1 && c.colW > 20 && c.mid <= 3, JSON.stringify(c));
    await p.click('.ibar-col'); await p.waitForTimeout(400); ok('computer, open again: the logo is back', await p.evaluate(() => getComputedStyle(document.querySelector('.ibar-brand')).display !== 'none')); }
  { const t = await p.evaluate(() => ({ tools: getComputedStyle(document.querySelector('.ibar-tools')).display, acct: !!document.querySelector('.ibar-corner button.ibar-acct') && !!document.querySelector('.ibar-amenu a[href$="login.html"]'), rail: [...document.querySelectorAll('.ibar-in > a .lf')].map((e) => e.textContent.trim()) }));
    ok('computer, outside ניהול: no ☰; the account icon is there; the rail has the צוות section', t.tools === 'none' && t.acct && t.rail.join('|') === 'נתונים|מכירות|לקוחות|שליחות ושיחות|צוות', JSON.stringify(t));
    await p.goto(BASE + '/next/calendar.html'); await p.waitForTimeout(1500); const row = await p.evaluate(() => [...document.querySelectorAll('.ibar-sub a')].map((a) => a.textContent.trim() + (a.classList.contains('on') ? '*' : '')));
    /* 29/12 the צוות row is six entries in working order; the hostess screen is the last one */ ok('computer: the צוות section holds recruiting, the team, the schedule, attendance, pay and the hostess screen', row.join('|') === 'השבוע|גיוס|הצוות|סידור עבודה|נוכחות|שכר|דיילות*', row.join('|')); await p.goto(BASE + '/next/clients.html'); await p.waitForTimeout(1200); }
  ok('computer, admin: the group is pinned to the bottom of the rail', g.mg && g.vh - g.mg.b <= 2 && g.mg.y > 400, JSON.stringify(g.mg));
  ok('computer: the ☰ no longer repeats the pages that moved', !g.tmenu.includes('שליטה') && !g.tmenu.includes('המוח') && g.tmenu.includes('החשבון שלי · התנתקות'), g.tmenu.slice(0, 6).join('|'));
  ok('computer: collapse is an icon with no word, in the logo row, on its left', g.colInHead && g.colText === '' && g.col.r <= g.brand.x + 1 && Math.abs((g.col.y + g.col.h / 2) - (g.brand.y + g.brand.h / 2)) <= 6, JSON.stringify([g.col, g.brand]));
  ok('computer: tasks button sits right beside the moon, with its count', g.dockShown && g.moonIx >= 0 && Math.abs(g.dockIx - g.moonIx) === 1 && g.dockDot === '3', JSON.stringify([g.dockIx, g.moonIx, g.dockDot]));
  ok('computer: the floating tab on the left is gone', g.tabShown === false);
  await p.click('.ibar-corner .tp-dock'); await p.waitForTimeout(300);
  ok('computer: the button opens the tasks panel', await p.evaluate(() => { const t = document.querySelector('aside.tp'); return !!t && !t.hidden; }));
  await p.screenshot({ path: path.join(OUT, 'menu-1440-admin-panel.png') });
  await p.click('aside.tp .tp-x'); await p.waitForTimeout(200);   /* the open panel covers the corner, so it closes from its own × (or Esc) */
  ok('computer: the panel closes from its ×, the button is back', await p.evaluate(() => document.querySelector('aside.tp').hidden));
  await p.screenshot({ path: path.join(OUT, 'menu-1440-admin.png') });
  await p.click('.ibar-col'); await p.waitForTimeout(350); const c = await look(p);
  ok('computer, collapsed: rail is 64 wide, the group stays as icons at the bottom', c.nav.w === 64 && c.mgShown && c.vh - c.mg.b <= 2 && c.sw <= c.vw, JSON.stringify([c.nav.w, c.mg]));
  await p.screenshot({ path: path.join(OUT, 'menu-1440-admin-collapsed.png') });
  ok('computer, admin: no script errors', errs.length === 0, errs.join(' | ').slice(0, 300)); await ctx.close(); }
{ const { ctx, p, errs } = await open(1440, 760, ['admin']); const g = await look(p);
  ok('short screen (760 high): the whole rail still fits, nothing cut', g.mg.b <= g.vh && g.mg.y >= 48 + 4 * 44, JSON.stringify(g.mg)); await ctx.close(); }
{ const { ctx, p, errs } = await open(1440, 900, ['sales']); const g = await look(p);
  ok('computer, not an admin: no management group in the rail', g.mgShown === false);
  ok('computer, not an admin: no script errors', errs.length === 0, errs.join(' | ').slice(0, 300)); await ctx.close(); }
{ const { ctx, p, errs } = await open(390, 844, ['admin']); const g = await look(p);
  /* 29/12 Richard ("הבר למטה כמו באינסטגרם"): five slots. Tasks left the bar and is the first row of "עוד" (next/assets/adminbar.js TASKS_IN_BAR; scripts/admin-app-feel-check.mjs) */
  ok('phone: the bottom bar is the four sections and more', g.barKids.join('|') === 'נתונים|מכירות|לקוחות|שליחות|עוד', g.barKids.join('|'));
  ok('phone: no management group in the bar, no floating tab, no sideways scroll', g.mgShown === false && g.tabShown === false && g.sw <= g.vw, JSON.stringify([g.sw, g.vw]));
  ok('phone: "עוד" still holds the management pages', ['שליטה', 'המוח', 'צוות ומשמרות', 'משתמשים והרשאות'].every((x) => g.menu.includes(x)), g.menu.slice(0, 9).join('|'));
  await p.screenshot({ path: path.join(OUT, 'menu-390-admin.png') });
  await p.tap('.ibar-in > .ibar-more:not(.tp-dock)'); await p.waitForTimeout(450); await p.tap('.ibar-menu a.af-tasks'); await p.waitForTimeout(900);
  ok('phone: the tasks row of "עוד" opens the tasks page', /\/next\/tasks\.html$/.test(new URL(p.url()).pathname), p.url());
  ok('phone: no script errors', errs.length === 0, errs.join(' | ').slice(0, 300)); await ctx.close(); }
await b.close(); server.close();
const bad = res.filter((x) => !x).length; console.log(`\n${res.length - bad}/${res.length} passed`); process.exit(bad ? 1 : 0);
