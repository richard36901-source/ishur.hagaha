/* 13/12 Richard: "שלו סגרה משימות וזה לא נסגר אצלי מיידית" — assets/teampanel.js.
   Serves the repo, loads a bare page with the panel open, stubs POST /api/team.
   Checks: a task that ANOTHER user closes leaves the open list within 15 s with no click; a second one within 3 s of the
   window getting focus again; typed text and focus in the new-task box survive the redraw; an unchanged list is not redrawn;
   a list answer that is older than my own write does not put the old state back.
   Usage: PW_PATH=<playwright/index.mjs> node scripts/team-live-check.mjs   Exit 0 = all passed. */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c, n, x = '') => { c ? passes++ : fails++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? ' · ' + x : '')); };
const pw = await import(pathToFileURL(process.env.PW_PATH || 'playwright'));
const PAGE = '<!doctype html><html dir="rtl"><body><script>localStorage.setItem("ishur_calls_key","us.test");sessionStorage.setItem("ishur_tp_open","1")</script><script src="/assets/teampanel.js"></script></body></html>';
const srv = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/t.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
  const p = join(ROOT, decodeURIComponent(u.pathname));
  if (!p.startsWith(ROOT) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': extname(p) === '.js' ? 'text/javascript' : 'text/plain' }); res.end(readFileSync(p));
}).listen(0);
const port = srv.address().port, ME = 'richard@example.test';
const items = ['א', 'ב', 'ג', 'ד'].map((t, i) => ({ id: 'ti' + i, type: 'request', title: 'משימה ' + t, opener: ME, assignee: ME, status: 'open', updated_at: '2026-12-13T07:0' + i + ':00Z' }));
const calls = []; let slowList = 0;
const browser = await pw.chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(u => /\/api\/team$/.test(String(u)), async route => {
    const b = JSON.parse(route.request().postData() || '{}'); calls.push({ ...b, at: Date.now() });
    if (b.action === 'status') { const it = items.find(i => i.id === b.id); it.status = b.to === 'done' ? 'closed' : (b.to || 'closed'); return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, item: { ...it, comments: [] }, counts: {} }) }); }
    const snap = JSON.stringify({ ok: true, me: { email: ME, name: 'ריצארד', roles: ['admin'] }, team: [{ email: ME, name: 'ריצארד' }], items, counts: {}, types: { request: 'בקשה' }, status_he: { open: 'פתוח', closed: 'סגור' } });
    if (b.op === 'list' && slowList) { const ms = slowList; slowList = 0; await new Promise(r => setTimeout(r, ms)); }
    return route.fulfill({ contentType: 'application/json', body: snap });
  });
  await page.route(u => !String(u).startsWith(`http://localhost:${port}/`) && !/\/api\/team$/.test(String(u)), r => r.fulfill({ status: 204, body: '' }));
  await page.goto(`http://localhost:${port}/t.html`);
  await page.waitForSelector('.tp .tp-row', { timeout: 6000 });
  const rows = () => page.$$eval('.tp-row', r => r.length);
  ok(await rows() === 4, 'four open tasks listed');

  /* typing in the new-task box, then another user closes a task */
  const box = 'input[aria-label="משימה חדשה"]';
  await page.click(box); await page.keyboard.type('טיוטה');
  await page.evaluate(() => { window.__draws = 0; new MutationObserver(m => { if (m.some(x => x.removedNodes.length > 2)) window.__draws++; }).observe(document.querySelector('.tp'), { childList: true, subtree: true }); });
  const before = calls.filter(c => c.op === 'list').length;
  await page.waitForTimeout(13500);
  ok(calls.filter(c => c.op === 'list').length > before, 'the list is asked again within 13.5 s with no click');
  ok(await page.evaluate(() => window.__draws) === 0, 'an unchanged list does not redraw the panel');
  items[0].status = 'closed'; items[0].updated_at = '2026-12-13T07:47:32Z'; const t0 = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('.tp-row').length === 3, null, { timeout: 15000 }).catch(() => {});
  ok(await rows() === 3, 'a task closed by another user leaves the open list within 15 s', Math.round((Date.now() - t0) / 100) / 10 + ' s');
  ok(await page.$eval(box, e => e.value) === 'טיוטה', 'the typed text survives the redraw');
  ok(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label')) === 'משימה חדשה', 'the box keeps the focus');
  await page.keyboard.type('!'); ok(await page.$eval(box, e => e.value) === 'טיוטה!', 'typing goes on at the end of the text');

  /* looking at the tab again asks at once */
  items[1].status = 'closed'; await page.waitForTimeout(2200); const t1 = Date.now();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(() => document.querySelectorAll('.tp-row').length === 2, null, { timeout: 3000 }).catch(() => {});
  ok(await rows() === 2, 'coming back to the window shows it within 3 s', Math.round((Date.now() - t1) / 100) / 10 + ' s');

  /* a list asked before my own write answers after it: the old state must not come back */
  await page.waitForTimeout(2200);
  slowList = 2500; await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(300);
  const closeBtn = await page.$('.tp-done1');
  if (closeBtn) { await closeBtn.click(); await page.waitForTimeout(3200); ok(await rows() === 1, 'my own close is not undone by an older list answer', 'rows ' + await rows()); }
  else ok(false, 'a close control on the row', 'not found');
  ok(errs.length === 0, 'no page errors', errs.join(' | '));
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
