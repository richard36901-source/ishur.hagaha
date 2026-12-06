#!/usr/bin/env node
/* 05/12 night, Richard: the bell (staff alerts) and the install-as-app icon left the top row and live inside the account
   icon: a small menu with the account link + two rows (next/assets/adminbar.js, assets/staff-alerts.js,
   assets/staff-install.js). On the phone the corner is hidden, so the same two rows sit in "עוד" under the account link.
   Serves this checkout, stubs every /api/* call, answers every other host with an empty reply, fakes the browser's
   Notification / serviceWorker / push so nothing real is asked.
   Run from the repo root:  PW_PATH=…/playwright/index.mjs node scripts/account-menu-check.mjs [shots-dir] */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = process.cwd(); const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PW_PATH || process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let b; try { b = await chromium.launch(); } catch (e) { b = await chromium.launch({ channel: 'chrome' }); }
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };
const VAPID = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

async function open(pg, w, h, theme, opt = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 769, isMobile: w < 769, locale: 'he-IL', ...(opt.ua ? { userAgent: opt.ua } : {}) });
  await ctx.addInitScript(([theme, standalone]) => {
    try { localStorage.setItem('ishur_calls_key', 'us.fixture'); localStorage.setItem('ishur_theme', theme); } catch (e) {}
    window.__calls = []; window.__sub = null;
    const reg = { pushManager: {
      getSubscription: async () => window.__sub,
      subscribe: async (o) => { window.__calls.push('subscribe:' + (o && o.userVisibleOnly === true && o.applicationServerKey && o.applicationServerKey.length)); window.__sub = { endpoint: 'https://push.invalid/ep1', unsubscribe: async () => { window.__calls.push('unsubscribe'); window.__sub = null; return true; } }; return window.__sub; } } };
    const sw = { register: async (u, o) => { window.__calls.push('register:' + u); return reg; } };
    try { Object.defineProperty(Navigator.prototype, 'serviceWorker', { configurable: true, get: () => sw }); } catch (e) {}
    const N = { permission: 'default', requestPermission: async () => { window.__calls.push('requestPermission'); N.permission = 'granted'; return 'granted'; } };
    try { Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: N }); } catch (e) {}
    if (!('PushManager' in window)) window.PushManager = function () {};
    if (standalone) { try { Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true }); } catch (e) {} }
  }, [theme, !!opt.standalone]);
  const p = await ctx.newPage(); const errs = [], push = []; let mine = false;
  p.on('pageerror', (e) => errs.push('pageerror: ' + String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text() + ' @ ' + (m.location().url || '')); });
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === BASE) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.fulfill({ status: 200, contentType: /\.css(\?|$)/.test(u.pathname) || /fonts\.googleapis/.test(u.host) ? 'text/css' : 'text/plain', body: '' });
    if (u.pathname === '/api/staff-push') { let j = {}; try { j = JSON.parse(route.request().postData() || '{}'); } catch (e) {} push.push(j);
      if (j.action === 'sub') mine = true; if (j.action === 'unsub') mine = false;
      return route.fulfill({ json: { ok: true, ready: true, signed_in: true, key: VAPID, mine } }); }
    if (u.pathname === '/api/team') return route.fulfill({ json: { ok: true, me: { email: 'x@ishur.io', name: 'בדיקה', roles: opt.roles || ['admin'], lead: !opt.roles }, team: [], items: [], counts: { badge: 0 }, pages: [], page_of: {}, hide: [] } });
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true, events: [], items: [], leads: [], rows: [] } }); });
  await p.goto(BASE + '/next/' + pg);
  await p.waitForSelector('#saBtn', { state: 'attached', timeout: 8000 });
  if (!opt.standalone) await p.waitForSelector('#siBtn', { state: 'attached', timeout: 8000 });
  await p.waitForTimeout(700);
  return { ctx, p, errs, push };
}
const look = (p) => p.evaluate(() => {
  const vis = (el) => !!el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;
  const r = (el) => { if (!el) return null; const x = el.getBoundingClientRect(); return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height * 10) / 10, r: Math.round(x.right), b: Math.round(x.bottom) }; };
  const sa = document.getElementById('saBtn'), si = document.getElementById('siBtn'), am = document.querySelector('.ibar-amenu'), acct = document.querySelector('.ibar-acct'), mm = document.querySelector('.ibar-menu');
  const topKids = [...document.querySelectorAll('.ibar-top button, .ibar-top a')].filter(vis);
  const rad = (el) => Math.max(...['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].map((k) => parseFloat(getComputedStyle(el)[k]) || 0));
  const box = sa && sa.closest('.ibar-amenu, .ibar-menu');
  return { theme: document.documentElement.getAttribute('data-theme'), vw: innerWidth, sw: document.documentElement.scrollWidth,
    topLabels: topKids.map((e) => e.getAttribute('aria-label') || e.title || e.textContent.trim()),
    topHasBell: topKids.some((e) => e.id === 'saBtn' || e.classList.contains('sa-btn') || /התראות/.test((e.getAttribute('aria-label') || '') + e.title)),
    topHasInstall: topKids.some((e) => e.id === 'siBtn' || e.classList.contains('si-btn') || /מסך הבית|התקנה/.test((e.getAttribute('aria-label') || '') + e.title)),
    inTop: !!document.querySelector('.ibar-top #saBtn, .ibar-top #siBtn, .ibar-top .sa-btn, .ibar-top .si-btn'),
    acctShown: vis(acct), acctTag: acct ? acct.tagName : '', acctExp: acct ? acct.getAttribute('aria-expanded') : null, acctDot: acct ? getComputedStyle(acct, '::after').content : '',
    amOn: !!am && getComputedStyle(am).display !== 'none', am: r(am), amRad: am ? rad(am) : -1, mmOn: !!mm && getComputedStyle(mm).display !== 'none',
    home: sa ? (sa.closest('.ibar-amenu') ? 'account' : sa.closest('.ibar-menu') ? 'more' : 'other') : 'none', siHome: si ? (si.closest('.ibar-amenu') ? 'account' : si.closest('.ibar-menu') ? 'more' : 'other') : 'none',
    order: box ? [...box.querySelectorAll('a, button')].map((e) => e.textContent.trim()) : [],
    saVis: vis(sa), siVis: vis(si), sa: r(sa), si: r(si), saText: sa ? sa.textContent.trim() : '', siText: si ? si.textContent.trim() : '', saTitle: sa ? sa.title : '', siTitle: si ? si.title : '', saPressed: sa ? sa.getAttribute('aria-pressed') : '',
    saIcon: !!(sa && sa.querySelector('svg')), siIcon: !!(si && si.querySelector('svg')), saRad: sa ? rad(sa) : -1, siRad: si ? rad(si) : -1, saDir: sa ? getComputedStyle(sa).direction : '',
    link: r(document.querySelector('.ibar-amenu a[href$="login.html"]')), linkText: (document.querySelector('.ibar-amenu a[href$="login.html"]') || {}).textContent || '',
    active: document.activeElement ? (document.activeElement.id || document.activeElement.className || document.activeElement.tagName) : '', tip: (document.getElementById('saTip') || {}).textContent || '',
    sheet: !!document.getElementById('siBack'), sheetGo: !!document.querySelector('#siBack [data-si-go]'), sheetSteps: !!document.querySelector('#siBack ol'), prompted: window.__prompted || 0, calls: window.__calls.slice() };
});
const bip = (p) => p.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = () => { window.__prompted = (window.__prompted || 0) + 1; return Promise.resolve(); }; window.dispatchEvent(e); return e.defaultPrevented; });
const shot = async (p, name) => { if (OUT) await p.screenshot({ path: path.join(OUT, name + '.png') }); };

for (const pg of ['admin.html', 'leads.html']) for (const theme of ['light', 'dark']) {
  /* ── the computer ── */
  { const tag = `${pg} 1440 ${theme}`; const { ctx, p, errs, push } = await open(pg, 1440, 900, theme);
    let g = await look(p);
    ok(`${tag}: the page runs in the ${theme} theme`, theme === 'dark' ? g.theme === 'dark' : g.theme !== 'dark', String(g.theme));   /* light = no data-theme on <html>, or 'light' */
    ok(`${tag}: the top row has no bell and no install icon`, !g.topHasBell && !g.topHasInstall && !g.inTop, g.topLabels.join(' | '));
    ok(`${tag}: the account icon is a button in the top row, menu closed, no dot on it (the bell never had an "off" dot)`, g.acctShown && g.acctTag === 'BUTTON' && g.acctExp === 'false' && !g.amOn && g.acctDot === 'none' && !g.saVis && !g.siVis, JSON.stringify([g.acctTag, g.acctExp, g.amOn, g.acctDot]));
    await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); g = await look(p);
    ok(`${tag}: the account menu shows the account link, alerts, install, in this order`, g.amOn && g.acctExp === 'true' && g.home === 'account' && g.siHome === 'account' && g.saVis && g.siVis && g.order.join('|') === 'החשבון שלי · התנתקות|התראות: כבויות|צליל התראות: פועל|התקנה כאפליקציה', g.order.join('|'));
    ok(`${tag}: each row has its icon and the old title`, g.saIcon && g.siIcon && g.saTitle === 'הפעלת התראות על תשובות בשיחות שלי' && g.siTitle === 'הוספה למסך הבית' && g.saPressed === 'false', g.saTitle + ' / ' + g.siTitle);
    ok(`${tag}: rows are at least 44px tall`, g.link.h >= 44 && g.sa.h >= 44 && g.si.h >= 44, [g.link.h, g.sa.h, g.si.h].join(','));
    ok(`${tag}: right to left, radius ≤ 8px, the menu inside the screen, no sideways scroll`, g.saDir === 'rtl' && g.amRad <= 8 && g.saRad <= 8 && g.siRad <= 8 && g.am.x >= 0 && g.am.r <= g.vw && g.sw <= g.vw, JSON.stringify([g.saDir, g.amRad, g.saRad, g.am, g.sw, g.vw]));
    ok(`${tag}: opening puts the focus on the first row`, /ibar-arow/.test(g.active), g.active);
    await shot(p, `acct-${pg.replace('.html', '')}-1440-${theme}`);
    await p.keyboard.press('Tab'); const a1 = (await look(p)).active; await p.keyboard.press('Tab'); const aS = (await look(p)).active; await p.keyboard.press('Tab'); const a2 = (await look(p)).active;   /* 06/12: the sound row (assets/staff-island.js) sits between the two */
    await p.keyboard.press('ArrowUp'); const a3 = (await look(p)).active;
    ok(`${tag}: keyboard reaches both rows (Tab, Tab, arrow up)`, a1 === 'saBtn' && aS === 'isMute' && a2 === 'siBtn' && a3 === 'isMute', [a1, aS, a2, a3].join(','));
    await p.keyboard.press('Escape'); g = await look(p);
    ok(`${tag}: Escape closes the menu and the focus returns to the account icon`, !g.amOn && g.acctExp === 'false' && /ibar-acct/.test(g.active), g.active);
    await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); await p.evaluate(() => document.body.click()); g = await look(p);
    ok(`${tag}: a click outside closes the menu`, !g.amOn && g.acctExp === 'false');
    await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); await p.keyboard.press('Tab'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => /פועלות/.test(document.getElementById('saBtn').textContent), null, { timeout: 4000 }).catch(() => {}); g = await look(p);
    ok(`${tag}: the alerts row (Enter on the keyboard) runs the bell's path: permission, subscribe, "sub" to the server`, g.calls.includes('requestPermission') && g.calls.includes('subscribe:65') && g.calls.includes('register:/next/staff-sw.js') && push.some((x) => x.action === 'sub' && x.endpoint === 'https://push.invalid/ep1' && x.admin_key === 'us.fixture'), g.calls.join(',') + ' · ' + push.map((x) => x.action).join(','));
    ok(`${tag}: the row now says the alerts are on (and the bell's "on" tip shows)`, g.saText === 'התראות: פועלות' && g.saPressed === 'true' && g.saTitle === 'התראות פועלות במכשיר הזה · לחיצה מכבה' && /ההתראות פועלות/.test(g.tip), g.saText + ' · ' + g.tip.slice(0, 40));
    await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); await p.click('#saBtn');
    await p.waitForFunction(() => /כבויות/.test(document.getElementById('saBtn').textContent), null, { timeout: 4000 }).catch(() => {}); g = await look(p);
    ok(`${tag}: a second click turns them off: unsubscribe + "unsub" to the server`, g.saText === 'התראות: כבויות' && g.calls.includes('unsubscribe') && push.some((x) => x.action === 'unsub' && x.endpoint === 'https://push.invalid/ep1'), g.saText + ' · ' + push.map((x) => x.action).join(','));
    const prevented = await bip(p);
    await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); await p.click('#siBtn'); g = await look(p);
    ok(`${tag}: the install row opens the install sheet with the "הוספה" button`, prevented && g.sheet && g.sheetGo && !g.amOn, JSON.stringify([prevented, g.sheet, g.sheetGo]));
    await p.click('#siBack [data-si-go]'); g = await look(p);
    ok(`${tag}: "הוספה" calls the browser's install prompt once, the sheet closes`, g.prompted === 1 && !g.sheet, String(g.prompted));
    await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); await p.click('#siBtn'); g = await look(p);
    ok(`${tag}: with no browser prompt the row opens the written steps`, g.sheet && !g.sheetGo && g.sheetSteps);
    await p.keyboard.press('Escape'); g = await look(p);
    ok(`${tag}: Escape closes the steps, the focus returns to the account icon`, !g.sheet && /ibar-acct/.test(g.active), g.active);
    await p.evaluate(() => window.dispatchEvent(new Event('appinstalled'))); await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); g = await look(p);
    ok(`${tag}: once installed the install row is gone, alerts stays`, g.siHome === 'none' && g.saVis && g.order.join('|') === 'החשבון שלי · התנתקות|התראות: כבויות|צליל התראות: פועל', g.order.join('|'));
    ok(`${tag}: no console errors, no script errors`, errs.length === 0, errs.join(' | ').slice(0, 400)); await ctx.close(); }

  /* ── the phone ── */
  { const tag = `${pg} 390 ${theme}`; const { ctx, p, errs, push } = await open(pg, 390, 844, theme);
    let g = await look(p);
    ok(`${tag}: the page runs in the ${theme} theme`, theme === 'dark' ? g.theme === 'dark' : g.theme !== 'dark', String(g.theme));   /* light = no data-theme on <html>, or 'light' */
    ok(`${tag}: the top row has no bell and no install icon; no sideways scroll`, !g.topHasBell && !g.topHasInstall && !g.inTop && g.sw <= g.vw, g.topLabels.join(' | ') + ' · ' + g.sw + '/' + g.vw);
    await p.tap('.ibar-more:not(.tp-dock)'); await p.waitForSelector('.ibar-menu.on'); await p.evaluate(() => document.getElementById('saBtn').scrollIntoView({ block: 'center' })); g = await look(p);
    ok(`${tag}: "עוד" holds both rows right under the account entry`, g.mmOn && g.home === 'more' && g.siHome === 'more' && g.saVis && g.siVis && (() => { const i = g.order.indexOf('החשבון שלי · התנתקות'); return i >= 0 && g.order[i + 1] === 'התראות: כבויות' && g.order[i + 2] === 'צליל התראות: פועל' && g.order[i + 3] === 'התקנה כאפליקציה'; })(), g.order.slice(Math.max(0, g.order.indexOf('החשבון שלי · התנתקות')), g.order.indexOf('החשבון שלי · התנתקות') + 4).join('|'));
    ok(`${tag}: rows at least 44px, icons, radius ≤ 8px, inside the screen, no sideways scroll`, g.sa.h >= 44 && g.si.h >= 44 && g.saIcon && g.siIcon && g.saRad <= 8 && g.siRad <= 8 && g.sa.x >= 0 && g.sa.r <= g.vw && g.sw <= g.vw, JSON.stringify([g.sa, g.si, g.sw, g.vw]));
    await shot(p, `acct-${pg.replace('.html', '')}-390-${theme}`);
    await p.tap('#saBtn'); await p.waitForFunction(() => /פועלות/.test(document.getElementById('saBtn').textContent), null, { timeout: 4000 }).catch(() => {}); g = await look(p);
    ok(`${tag}: the alerts row runs the bell's path and says "on"`, g.saText === 'התראות: פועלות' && g.calls.includes('requestPermission') && g.calls.includes('subscribe:65') && push.some((x) => x.action === 'sub'), g.saText + ' · ' + g.calls.join(','));
    const prevented = await bip(p);
    await p.tap('.ibar-more:not(.tp-dock)'); await p.waitForSelector('.ibar-menu.on'); await p.evaluate(() => document.getElementById('siBtn').scrollIntoView({ block: 'center' })); await p.tap('#siBtn'); g = await look(p);
    ok(`${tag}: the install row opens the install sheet`, prevented && g.sheet && g.sheetGo);
    await p.tap('#siBack [data-si-go]'); g = await look(p);
    ok(`${tag}: "הוספה" calls the browser's install prompt once`, g.prompted === 1 && !g.sheet, String(g.prompted));
    ok(`${tag}: no console errors, no script errors`, errs.length === 0, errs.join(' | ').slice(0, 400)); await ctx.close(); }
}

/* a worker who is not an admin (the people the two rows are for): both rows are there on the computer and on the phone */
for (const w of [1440, 390]) { const { ctx, p, errs } = await open('leads.html', w, w > 768 ? 900 : 844, 'light', { roles: ['sales'] });
  await p.evaluate(() => { try { localStorage.removeItem('ishur_adm'); } catch (e) {} document.documentElement.classList.remove('ibar-adm'); });
  if (w > 768) { await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); } else { await p.tap('.ibar-more:not(.tp-dock)'); await p.waitForSelector('.ibar-menu.on'); await p.evaluate(() => document.getElementById('saBtn').scrollIntoView({ block: 'center' })); }
  const g = await look(p), adm = await p.evaluate(() => document.documentElement.classList.contains('ibar-adm'));
  ok(`not an admin, ${w}: both rows show, 44px, nothing in the top row`, !adm && g.saVis && g.siVis && g.sa.h >= 44 && g.si.h >= 44 && !g.inTop && g.home === (w > 768 ? 'account' : 'more') && g.sw <= g.vw, JSON.stringify([adm, g.saVis, g.siVis, g.home]));
  ok(`not an admin, ${w}: no console errors`, errs.length === 0, errs.join(' | ').slice(0, 400)); await ctx.close(); }

/* an iPhone in Safari (not from the home screen): alerts cannot work there, so the alerts row opens the add-to-home-screen steps, as the bell did */
{ const { ctx, p, errs, push } = await open('leads.html', 390, 844, 'light', { ua: IPHONE });
  await p.tap('.ibar-more:not(.tp-dock)'); await p.waitForSelector('.ibar-menu.on'); await p.evaluate(() => document.getElementById('saBtn').scrollIntoView({ block: 'center' })); await p.tap('#saBtn'); const g = await look(p);
  ok('iPhone Safari: the alerts row opens the home-screen steps and explains why; nothing is asked from the browser', g.sheet && g.sheetSteps && /ממסך הבית/.test(g.tip) && !g.calls.includes('requestPermission') && !push.some((x) => x.action === 'sub'), g.tip.slice(0, 60));
  ok('iPhone Safari: no console errors', errs.length === 0, errs.join(' | ').slice(0, 400)); await ctx.close(); }
/* already running from the home screen: no install row, as the icon hid itself before */
{ const { ctx, p, errs } = await open('admin.html', 1440, 900, 'light', { standalone: true });
  await p.waitForTimeout(1200); await p.click('.ibar-acct'); await p.waitForSelector('.ibar-amenu.on'); const g = await look(p);
  ok('installed (home screen) mode: the menu has the account link and alerts only', g.siHome === 'none' && g.order.join('|') === 'החשבון שלי · התנתקות|התראות: כבויות|צליל התראות: פועל', g.order.join('|'));
  ok('installed mode: no console errors', errs.length === 0, errs.join(' | ').slice(0, 400)); await ctx.close(); }
/* the window narrows from computer to phone: the same two rows move to "עוד" (one copy, never two) */
{ const { ctx, p } = await open('leads.html', 1440, 900, 'light');
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300);
  const g = await p.evaluate(() => ({ n: document.querySelectorAll('#saBtn').length + document.querySelectorAll('#siBtn').length, more: !!document.querySelector('.ibar-menu #saBtn') && !!document.querySelector('.ibar-menu #siBtn') }));
  ok('narrowing the window moves the rows to "עוד", one copy of each', g.n === 2 && g.more, JSON.stringify(g)); await ctx.close(); }

await b.close(); server.close();
const bad = res.filter((x) => !x).length;
console.log(`\n${res.length - bad}/${res.length} passed` + (bad ? ` · ${bad} FAILED` : ''));
process.exit(bad ? 1 : 0);
