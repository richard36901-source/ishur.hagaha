// node scripts/live-refresh-check.mjs
// 06/12/2026 Richard: admin lists update by themselves (assets/live-refresh.js). Real browser, every /api/ stubbed here.
// Proves: on לקוחות a change on the server shows without a reload; the scroll position and an open menu are kept;
// nothing refreshes while he types in a field (it runs right after); paused while the tab is hidden; after the
// computer "slept" (a long clock jump) it catches up at once; on the inbox the list is read again when he comes back.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const PW = [process.env.PW_PATH, path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs')].filter(Boolean).find(p => fs.existsSync(p));
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (name, c, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };

const day = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const T = (i) => String(i).padStart(8, '0') + '-0000-4000-8000-' + String(i).padStart(12, '0');
let EVENTS = [];
const reset = () => { EVENTS = Array.from({ length: 40 }, (_, i) => ({ token: T(i + 1), client: 'לקוח ' + (i + 1), name: 'אירוע ' + (i + 1), occasion: 'חתונה', date: day(5 + i), sum: 199, paid_at: '2026-11-20', paid_ts: '2026-11-20T10:00:00Z', phone: '05212345' + String(i).padStart(2, '0'), plan: 'בסיס', tier: '100' })); };
const counts = {};
function answer(p, b) {
  const name = p.replace(/^\/api\//, '').split('?')[0];
  counts[name] = (counts[name] || 0) + 1;
  if (name === 'status' && b && b.view === 'biz') return { ok: true, events: EVENTS, subevents: [] };
  if (name === 'client-flags') return { ok: true, flags: {} };
  if (name === 'inbox') return { ok: true, convs: [], messages: [] };
  return { ok: true };
}
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(url) {
  const cx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL' });
  await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'test-key'); } catch (e) {} });
  const page = await cx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.clock.install();
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const hdr = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: hdr, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/admin/home') return route.fulfill({ status: 200, contentType: 'application/json', headers: hdr, body: JSON.stringify({ results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(answer(c.p, c.b)) })) }) });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: hdr, body: JSON.stringify(answer(u.pathname, b)) });
  });
  await page.goto(base + url);
  return { cx, page, errs };
}
const rowText = (page, i) => page.evaluate((t) => { const r = document.querySelector('#list .cr[data-t="' + t + '"]'); return r ? r.textContent : ''; }, T(i));
const tick = async (page, ms) => { await page.clock.runFor(ms); for (let i = 0; i < 8; i++) { await page.waitForTimeout(120); await page.clock.runFor(60); } };   /* batch.js holds reads ~30-250ms on timers: let the fake clock move while the network answers */

/* ── לקוחות ── */
{
  reset();
  const { cx, page, errs } = await open('/next/clients.html');
  await page.waitForSelector('#list .cr', { timeout: 10000 });
  await page.evaluate(() => { window.__noReload = 1; });
  ok('clients: the list is there', (await rowText(page, 1)).includes('לקוח 1'));
  ok('clients: the page joined the background refresh', await page.evaluate(() => (window.__live || []).length >= 1));

  EVENTS[0].client = 'לקוח אחד מעודכן';
  const sb = counts.status || 0;
  await tick(page, 47000);
  ok('clients: a change on the server shows by itself within ~45s, no reload', (await rowText(page, 1)).includes('לקוח אחד מעודכן') && await page.evaluate(() => window.__noReload === 1));

  await page.evaluate(() => window.scrollTo(0, 900)); await page.waitForTimeout(100);
  const y0 = await page.evaluate(() => window.scrollY);
  EVENTS[1].client = 'לקוח שתיים מעודכן';
  await tick(page, 47000);
  const y1 = await page.evaluate(() => window.scrollY);
  ok('clients: the scroll position is kept across a refresh', y0 > 300 && Math.abs(y1 - y0) < 5 && (await rowText(page, 2)).includes('לקוח שתיים מעודכן'), `${y0} → ${y1}`);

  /* typing in the search box: no refresh while the field is focused; it runs right after he leaves it */
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#q'); await page.keyboard.type('לקוח');
  EVENTS[2].client = 'לקוח שלוש מעודכן';
  const before = counts.status || 0;
  await tick(page, 50000);
  ok('clients: nothing refreshes while he types (no list read, the row stays)', (counts.status || 0) === before && !(await rowText(page, 3)).includes('מעודכן'), `${before}→${counts.status}`);
  ok('clients: his search text is untouched', (await page.inputValue('#q')) === 'לקוח');
  await page.evaluate(() => document.activeElement.blur());
  await tick(page, 4500);
  ok('clients: right after he stops typing the waiting refresh runs, and the search filter stays', (await rowText(page, 3)).includes('לקוח שלוש מעודכן') && (await page.inputValue('#q')) === 'לקוח');

  /* an open row menu is kept: no refresh while it is open */
  await page.fill('#q', ''); await page.dispatchEvent('#q', 'input'); await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await tick(page, 300);
  const more = await page.evaluate((t) => { const b = document.querySelector('#list .cr[data-t="' + t + '"] [data-go=more]'); if (!b) return false; b.click(); return true; }, T(4));
  if (more) {
    await tick(page, 300);
    const openNow = () => page.evaluate(() => { const m = document.getElementById('crMenu') || document.querySelector('[id^=crMenu]'); return !!document.querySelector('#list .cr.on'); });
    EVENTS[3].client = 'לקוח ארבע מעודכן';
    await tick(page, 50000);
    ok('clients: an open row menu stays open through the interval and the list is not redrawn under it', await openNow() && !(await rowText(page, 4)).includes('מעודכן'));
    await page.keyboard.press('Escape'); await page.evaluate(() => { const s = document.getElementById('crScrim'); if (s && !s.hidden) s.click(); });
    await tick(page, 47000);
  } else ok('clients: row menu button found', false);

  /* hidden tab: paused; back → refreshed at once */
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  const hb = counts.status || 0; EVENTS[4].client = 'לקוח חמש מעודכן';
  await tick(page, 100000);
  ok('clients: paused while the tab is hidden', (counts.status || 0) === hb, `${hb}→${counts.status}`);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(300); await tick(page, 100);
  ok('clients: coming back to the tab refreshes at once', (await rowText(page, 5)).includes('לקוח חמש מעודכן'));

  /* the computer slept: the clock jumps 10 minutes in one go → caught up at the next heartbeat */
  EVENTS[5].client = 'לקוח שש מעודכן';
  await page.clock.fastForward(10 * 60000); await tick(page, 2100);
  ok('clients: after a sleep (clock jump) it catches up at once', (await rowText(page, 6)).includes('לקוח שש מעודכן'));
  ok('clients: no script errors', errs.length === 0, errs.join(' | ').slice(0, 300));
  await cx.close();
}

/* ── inbox: back from another tab → the conversation list is read again ── */
{
  const { cx, page, errs } = await open('/next/inbox.html');
  await page.waitForTimeout(800); await tick(page, 100);
  ok('inbox: the page joined the background refresh', await page.evaluate(() => (window.__live || []).length >= 1));
  const c0 = counts.inbox || 0;
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await tick(page, 60000);
  const c1 = counts.inbox || 0;
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(300); await tick(page, 100);
  const c2 = counts.inbox || 0;
  ok('inbox: quiet while hidden, read again the moment he comes back', c1 === c0 && c2 > c1, `${c0} / ${c1} / ${c2}`);
  ok('inbox: no script errors', errs.length === 0, errs.join(' | ').slice(0, 300));
  await cx.close();
}

/* ── leads: the page joins (its own 10s change poll stays; this adds the catch-up after sleep) ── */
{
  const { cx, page, errs } = await open('/next/leads.html');
  await page.waitForTimeout(800);
  ok('leads: the page joined the background refresh', await page.evaluate(() => (window.__live || []).length >= 1));
  await cx.close();
}
/* ── כספים (admin.html?view=money): joins too ── */
{
  const { cx, page } = await open('/next/admin.html?view=money');
  await page.waitForTimeout(800);
  ok('money view: the page joined the background refresh', await page.evaluate(() => (window.__live || []).length >= 1));
  await cx.close();
}

await browser.close(); server.close();
console.log(`\n${n - fail}/${n} passed${fail ? ' · ' + fail + ' FAILED' : ''}`);
process.exit(fail ? 1 : 0);
