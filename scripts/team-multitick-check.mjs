/* 23/12 Richard: "אם אני לוחץ על כמה משימות במקביל לסמן עליהם וי, תסמן על כולם" — assets/teampanel.js.
   Four open tasks of mine; the stubbed POST /api/team answers a status move only after 600 ms. The four ticks are
   pressed one after the other inside that wait. Every one must be sent and every task must leave the open list.
   Nothing real is written or sent. Usage: PW_PATH=<playwright/index.mjs> node scripts/team-multitick-check.mjs */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c, n, x = '') => { c ? passes++ : fails++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? ' · ' + x : '')); };
const pw = await import(pathToFileURL(process.env.PW_PATH || 'playwright'));
const srv = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/t.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end('<!doctype html><html dir="rtl" data-theme="light"><body><script>localStorage.setItem("ishur_calls_key","us.test");sessionStorage.setItem("ishur_tp_open","1")</script><script src="/assets/teampanel.js"></script></body></html>'); }
  const p = join(ROOT, decodeURIComponent(u.pathname));
  if (!p.startsWith(ROOT) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': extname(p) === '.js' ? 'text/javascript' : 'text/plain' }); res.end(readFileSync(p));
}).listen(0);
const port = srv.address().port, ME = 'me@x.test', DEV = 'dev@x.test';
const browser = await pw.chromium.launch({ channel: 'chrome' });
try {
  const items = ['בדיקה אחת', 'בדיקה שתיים', 'בדיקה שלוש', 'בדיקה ארבע'].map((t, i) => ({ id: 'm' + (i + 1), type: 'request', title: t, opener: DEV, assignee: ME, status: 'open', updated_at: '2026-12-2' + i + 'T10:00:00Z' }));
  const calls = []; let inFlight = 0, maxFlight = 0, failId = '';
  const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(u => /\/api\/team$/.test(String(u)), async route => {
    const b = JSON.parse(route.request().postData() || '{}'); calls.push(b);
    const base = () => ({ ok: true, me: { email: ME, name: 'אני', roles: [] }, team: [{ email: ME, name: 'אני' }, { email: DEV, name: 'דב' }], items, counts: {}, types: { request: 'בקשה', issue: 'באג' } });
    if (b.action === 'status') {
      inFlight++; maxFlight = Math.max(maxFlight, inFlight); await new Promise(r => setTimeout(r, 600)); inFlight--;
      if (b.id === failId) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'x' }) });
      const it = items.find(i => i.id === b.id); it.status = b.to;
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...base(), item: { ...it, comments: [], history: [] } }) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(base()) });
  });
  await page.route(u => !String(u).startsWith(`http://localhost:${port}/`) && !/\/api\/team$/.test(String(u)), r => r.fulfill({ status: 204, body: '' }));
  await page.goto(`http://localhost:${port}/t.html`);
  await page.waitForSelector('.tp-line .tp-done1', { timeout: 6000 });
  ok(await page.$$eval('.tp-line', a => a.length) === 4, 'four open tasks are listed');
  /* three ticks inside the first request's wait */
  for (const t of ['בדיקה אחת', 'בדיקה שתיים', 'בדיקה שלוש']) { await page.click(`.tp-line:has-text("${t}") .tp-done1`); await page.waitForTimeout(60); }
  const mid = await page.$$eval('.tp-line .tp-done1', a => a.filter(b => b.disabled).length);
  ok(mid >= 2, 'the ticked rows show as waiting while they are sent', String(mid));
  await page.waitForTimeout(2600);
  const st = calls.filter(c => c.action === 'status');
  ok(st.length === 3 && st.map(c => c.id).join() === 'm1,m2,m3' && st.every(c => c.to === 'done'), 'all three ticks were sent, in order', JSON.stringify(st.map(c => c.id)));
  ok(maxFlight === 1, 'one write at a time', String(maxFlight));
  ok(items.filter(i => i.status === 'done').length === 3, 'three tasks are done on the server stub');
  const left = await page.$$eval('.tp-line', ls => ls.map(l => l.querySelector('.tp-row b').textContent));
  ok(left.length === 1 && left[0] === 'בדיקה ארבע', 'only the task that was not ticked stays open', JSON.stringify(left));
  ok(/3 משימות סומנו/.test(await page.$eval('.tp-undo', e => e.textContent).catch(() => '')), 'one line says how many were marked', await page.$eval('.tp-undo', e => e.textContent).catch(() => ''));
  /* a tick on the same row twice is one request; a refused one says so and the row stays */
  failId = 'm4'; const n0 = calls.filter(c => c.action === 'status').length;
  await page.click('.tp-line:has-text("בדיקה ארבע") .tp-done1'); await page.click('.tp-line:has-text("בדיקה ארבע") .tp-done1', { force: true }).catch(() => {});
  await page.waitForTimeout(1300);
  ok(calls.filter(c => c.action === 'status').length === n0 + 1, 'two presses on one row send one request');
  ok(/לא עודכן/.test(await page.$eval('.tp-undo', e => e.textContent).catch(() => '')) && await page.$$eval('.tp-line', a => a.length) === 1, 'a refused tick says so and the task stays open');
  ok(await page.$eval('.tp-line .tp-done1', b => !b.disabled), 'the refused row can be ticked again');
  ok(!errs.length, 'no page errors', errs.join(' | '));
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
