#!/usr/bin/env node
/* 28/11 the hostess calendar (next/calendar.html) on a phone, Apple Calendar month view: a compact grid with dots, the
   selected day's events listed under it. Serves this checkout on 127.0.0.1:4181, stubs every /api/* call in the browser
   (no sign-in, no network to the Worker), and screenshots 390x844 light + dark and 1440x900 light.
   Run from the repo root:  PLAYWRIGHT_PATH=…/playwright/index.mjs node scripts/calendar-mobile-check.mjs <out-dir> [--before]
   --before only takes the screenshots (for a baseline of the old page) and skips the mobile assertions. */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
const ROOT = process.cwd(); const OUT = process.argv[2] || '.'; const BEFORE = process.argv.includes('--before');
fs.mkdirSync(OUT, { recursive: true });
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (!path.extname(u)) u += '.html'; const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
await new Promise((r) => server.listen(4181, '127.0.0.1', r));

/* the fixture month is the current Israel month, so "today" lands inside it */
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()); const M = today.slice(0, 7);
const d = (n) => M + '-' + String(n).padStart(2, '0'); const TD = Number(today.slice(8, 10));
const staff = [{ name: 'נועה לוי', phone: '972500000001', g: 'f', unavail: [] }, { name: 'דנה כהן', phone: '972500000002', g: 'f', unavail: [d(Math.min(TD + 1, 28))] }];
const events = [
  { date: today, name: 'חתונת שיר ואור', tok8: 'aaaa0001', need: 2, assigned: ['972500000001'], city: 'תל אביב', venue: 'אולמי הגן', time: '19:30', occasion: 'חתונה', buyer: 'שיר', phone: '972500000101' },
  { date: today, name: 'בר מצווה איתי', tok8: 'aaaa0002', need: 1, assigned: [], city: 'חיפה', time: '20:00', occasion: 'בר מצווה' },
  { date: today, name: 'אירוסין מאיה', tok8: 'aaaa0003', need: 0, assigned: [], city: 'רמת גן', time: '18:00' },
  { date: today, name: 'ברית לתינוק', tok8: 'aaaa0004', need: 0, assigned: [], city: 'נתניה', time: '11:00' },
  { date: d(3), name: 'חתונת רוני ותום', tok8: 'aaaa0005', need: 1, assigned: ['972500000002'], city: 'ירושלים', time: '19:00' },
  { date: d(12), name: 'יום הולדת 40', tok8: 'aaaa0006', need: 0, assigned: [], city: 'באר שבע' },
  { date: d(19), name: 'חתונת ליה ודן', tok8: 'aaaa0007', need: 3, assigned: [], city: 'הרצליה', state: 'bought' },
];
const H = { ok: true, days: {}, off: { [d(9)]: true }, events, staff };
const S = { ok: true, staff: [], log: [] };
const P = { ok: true, totals: [{ phone: '972500000001', name: 'נועה לוי', shifts: 1, hours: 5, total: 450, due: 450 }], shifts: [{ id: 's1', phone: '972500000001', date: today, event: 'חתונת שיר ואור', in: '19:00', out: '00:00', hours: 5, mode: 'hour', rate: 90, amount: 450, paid: false }], receipts: {}, pay: {} };

const { chromium } = await import(process.env.PLAYWRIGHT_PATH || 'playwright');
const b = await chromium.launch({ channel: 'chrome' });
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };

async function open(w, h, scheme) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'fixture-key'); localStorage.removeItem('ishur_theme'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route(/^https?:\/\/fonts\.(googleapis|gstatic)\.com\//, (r) => r.abort());
  await p.route(/\/api\//, (route) => { const u = route.request().url();
    if (/journal-hostess/.test(u)) return route.fulfill({ json: H });
    if (/\/api\/staff/.test(u)) return route.fulfill({ json: S });
    if (/hostess-pay/.test(u)) return route.fulfill({ json: P });
    if (/auth\/config/.test(u)) return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true } }); });
  await p.goto('http://127.0.0.1:4181/next/calendar.html'); await p.waitForTimeout(1200);
  return { ctx, p, errs };
}

/* phone, light + dark */
for (const scheme of ['light', 'dark']) {
  const { ctx, p, errs } = await open(390, 844, scheme);
  await p.screenshot({ path: path.join(OUT, `cal-390x844-${scheme}${BEFORE ? '-before' : ''}.png`) });
  await p.screenshot({ path: path.join(OUT, `cal-390x844-${scheme}${BEFORE ? '-before' : ''}-full.png`), fullPage: true });
  if (!BEFORE) {
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    ok(`${scheme}: no horizontal page scroll`, sw <= 390, 'scrollWidth=' + sw);
    const grid = await p.locator('#grid').boundingBox();
    ok(`${scheme}: month grid visible and fits the screen`, grid && grid.width <= 390 && grid.height > 200 && grid.y < 844, JSON.stringify(grid));
    const cells = await p.$$eval('#grid .cell[data-d]', (cs) => cs.map((c) => { const r = c.getBoundingClientRect(); return [r.width, r.height]; }));
    ok(`${scheme}: day cells ≥ 44px`, cells.length >= 28 && cells.every(([cw, ch]) => cw >= 44 && ch >= 44), JSON.stringify(cells[0]));
    ok(`${scheme}: event days carry dots`, (await p.locator(`#grid .cell[data-d="${today}"] .dots i`).count()) === 2);   /* 29/12 Richard: only events that bought hostesses show here — the fixture has 2 of today's 4 */
    ok(`${scheme}: today is selected and its 2 hostess events are listed under the grid`, (await p.locator(`#grid .cell.pick[data-d="${today}"]`).count()) === 1 && (await p.locator('#agenda .ag-row').count()) === 2);
    ok(`${scheme}: an event that bought no hostess is not on this screen`, !/אירוסין מאיה|ברית לתינוק|בלי דיילת/.test(await p.locator('body').innerText()));
    const rowH = await p.$$eval('#agenda .ag-row', (rs) => rs.map((r) => r.getBoundingClientRect().height));
    ok(`${scheme}: agenda rows ≥ 44px`, rowH.every((x) => x >= 44), JSON.stringify(rowH));
    const navH = await p.$$eval('.nav button', (bs) => bs.map((x) => Math.min(x.getBoundingClientRect().width, x.getBoundingClientRect().height)));
    ok(`${scheme}: prev / today / next ≥ 44px`, navH.every((x) => x >= 44), JSON.stringify(navH));
    /* tapping another day selects it and lists it; it does not open the dialog */
    await p.locator(`#grid .cell[data-d="${d(3)}"]`).tap();
    ok(`${scheme}: tap a day → its events below, no dialog`, (await p.locator('#agenda .ag-row').count()) === 1 && !(await p.locator('#dlg').evaluate((x) => x.open)));
    await p.locator(`#grid .cell[data-d="${d(5)}"]`).tap();
    ok(`${scheme}: an empty day says so`, (await p.locator('#agenda .ag-row').count()) === 0 && (await p.locator('#agenda .empty').count()) === 1);
    await p.locator(`#grid .cell[data-d="${today}"]`).tap();
    await p.locator('#agenda .ag-row').first().click(); await p.waitForTimeout(200);
    ok(`${scheme}: tapping an event opens the assignment dialog`, await p.locator('#dlg').evaluate((x) => x.open));
    const dlg = await p.locator('#dlg').boundingBox();
    ok(`${scheme}: the dialog fits the phone`, dlg && dlg.x >= 0 && dlg.x + dlg.width <= 390, JSON.stringify(dlg));
    await p.screenshot({ path: path.join(OUT, `cal-390x844-${scheme}-dialog.png`) });
    await p.locator('#dX').click();
    /* sticky header: scroll down, the month title stays on screen */
    await p.evaluate(() => window.scrollTo(0, 900)); await p.waitForTimeout(150);
    const mt = await p.locator('#mth').boundingBox();
    ok(`${scheme}: the month header stays at the top when scrolling`, mt && mt.y >= 0 && mt.y < 120, JSON.stringify(mt));
    await p.evaluate(() => window.scrollTo(0, 0));
    /* swipe: finger right → the next month (RTL: next is on the left) */
    const before = await p.locator('#mth').textContent();
    const cal = await p.locator('.cal').boundingBox();
    await p.evaluate(({ x, y }) => { const el = document.querySelector('.cal'); const t = (k, cx) => el.dispatchEvent(new TouchEvent(k, { bubbles: true, cancelable: true, changedTouches: [new Touch({ identifier: 1, target: el, clientX: cx, clientY: y })], touches: k === 'touchend' ? [] : [new Touch({ identifier: 1, target: el, clientX: cx, clientY: y })] })); t('touchstart', x - 120); t('touchmove', x); t('touchend', x + 120); }, { x: cal.x + cal.width / 2, y: cal.y + 150 });
    await p.waitForTimeout(150);
    const after = await p.locator('#mth').textContent();
    ok(`${scheme}: swipe changes the month`, before !== after, before + ' → ' + after);
    await p.locator('#today').click();
    ok(`${scheme}: היום returns to this month with today selected`, (await p.locator('#mth').textContent()) === before && (await p.locator(`#grid .cell.pick[data-d="${today}"]`).count()) === 1);
    ok(`${scheme}: no script errors`, !errs.length, errs.join(' | '));
  }
  await ctx.close();
}

/* desktop: the old layout (pills in the cells, a click opens the dialog, no agenda) */
{
  const { ctx, p, errs } = await open(1440, 900, 'light');
  await p.screenshot({ path: path.join(OUT, `cal-1440x900-light${BEFORE ? '-before' : ''}.png`) });
  if (!BEFORE) {
    ok('desktop: pills shown in the cells', (await p.locator(`#grid .cell[data-d="${today}"] .pill`).count()) === 2 && await p.locator(`#grid .cell[data-d="${today}"] .pill`).first().isVisible());
    ok('desktop: an event that bought no hostess is not on this screen', !/אירוסין מאיה|ברית לתינוק|יום הולדת 40|בלי דיילת/.test(await p.locator('body').innerText()));
    ok('desktop: no dots, no agenda', !(await p.locator('#grid .dots').first().isVisible().catch(() => false)) && !(await p.locator('#agenda').isVisible()));
    await p.locator(`#grid .cell[data-d="${d(3)}"]`).click(); await p.waitForTimeout(200);
    ok('desktop: a click on a day opens the dialog', await p.locator('#dlg').evaluate((x) => x.open));
    ok('desktop: no script errors', !errs.length, errs.join(' | '));
  }
  await ctx.close();
}
await b.close(); server.close();
if (!BEFORE) { console.log(res.filter(Boolean).length + '/' + res.length + ' passed'); process.exit(res.every(Boolean) ? 0 : 1); }
