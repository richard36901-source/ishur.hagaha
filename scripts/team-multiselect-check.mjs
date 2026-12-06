/* 06/12 Richard: "סגירה במקביל של כמה משימות" — the team panel's multi-select close.
   Serves the repo, loads a bare page with assets/teampanel.js, stubs POST /api/team.
   Checks: "בחירה" shows a checkbox per open card, "הכל" selects every visible open task,
   one status-many call closes the batch, the undo toast sends the reverse, 44px targets, radius ≤ 8px.
   Usage: PW_PATH=<playwright/index.mjs> node scripts/team-multiselect-check.mjs   Exit 0 = all passed. */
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
const port = srv.address().port, ME = 'shalevdrix3@gmail.com';
const items = ['א', 'ב', 'ג'].map((t, i) => ({ id: 'ti' + i, type: 'request', title: 'משימה ' + t, opener: ME, assignee: ME, status: 'open', updated_at: '2026-12-06T10:0' + i + ':00Z' }));
items.push({ id: 'ti9', type: 'request', title: 'סגורה', opener: ME, assignee: ME, status: 'closed', updated_at: '2026-12-05T10:00:00Z' });
const calls = [];
const browser = await pw.chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(u => /\/api\/team$/.test(String(u)), async route => {
    const b = JSON.parse(route.request().postData() || '{}'); calls.push(b);
    if (b.action === 'status-many') {
      const done = b.moves.map(m => { const it = items.find(i => i.id === m.id); const from = it.status; it.status = m.to; return { id: m.id, from, to: m.to }; });
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, done, failed: [], items }) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, me: { email: ME, name: 'שלו', roles: ['admin'] }, team: [{ email: ME, name: 'שלו' }], items, counts: {}, types: { request: 'בקשה' }, status_he: { open: 'פתוח', closed: 'סגור' } }) });
  });
  await page.route(u => !String(u).startsWith(`http://localhost:${port}/`) && !/\/api\/team$/.test(String(u)), r => r.fulfill({ status: 204, body: '' }));
  await page.goto(`http://localhost:${port}/t.html`);
  await page.waitForSelector('.tp .tp-row', { timeout: 6000 });
  ok(await page.$$eval('.tp-row', r => r.length) === 3, 'three open tasks listed (closed hidden)');
  const sb = await page.$('.tp-selbtn'); ok(!!sb, '"בחירה" button shown');
  ok((await sb.boundingBox()).height >= 44, '"בחירה" is 44px high');
  await sb.click();
  ok(await page.$$eval('.tp-ck input', r => r.length) === 3, 'a checkbox on each open card');
  const ck = await page.$('.tp-ck'); const bb = await ck.boundingBox();
  ok(bb.width >= 44 && bb.height >= 44, 'checkbox target ≥ 44px', bb.width + 'x' + bb.height);
  ok(parseFloat(await ck.evaluate(e => getComputedStyle(e).borderRadius)) <= 8, 'radius ≤ 8px');
  ok(await page.$eval('.tp-selclose', e => e.disabled), 'סגירה disabled with nothing picked');
  await page.click('.tp-row >> nth=0');
  ok(/^1 נבחרו/.test(await page.$eval('.tp-seln', e => e.textContent)), 'tapping a card in select mode picks it, not opens it');
  await page.click('.tp-selall');
  ok(/^3 נבחרו/.test(await page.$eval('.tp-seln', e => e.textContent)), '"הכל" selects every visible open task');
  const bar = await page.$('.tp-selbar'); ok(await bar.evaluate(e => getComputedStyle(e).position) === 'sticky', 'the bar is sticky');
  await page.click('.tp-selclose');
  await page.waitForSelector('.tp-undo', { timeout: 4000 });
  const many = calls.filter(c => c.action === 'status-many');
  ok(many.length === 1 && many[0].moves.length === 3 && many[0].moves.every(m => m.to === 'closed'), 'ONE server call closes all three');
  ok(/3 נסגרו/.test(await page.$eval('.tp-undo', e => e.textContent)), 'toast says 3 closed');
  ok(!(await page.$('.tp-selbar')), 'select mode ends after closing');
  ok((await (await page.$('.tp-undobtn')).boundingBox()).height >= 44, 'undo button 44px');
  await page.click('.tp-undobtn'); await page.waitForTimeout(400);
  const un = calls.filter(c => c.action === 'status-many')[1];
  ok(!!un && un.moves.length === 3 && un.moves.every(m => m.to === 'open' && m.undo === true), 'undo sends the reverse in one call');
  await page.click('.tp-selbtn'); await page.click('.tp-selcancel');
  ok(!(await page.$('.tp-selbar')) && !(await page.$('.tp-ck')), 'ביטול leaves select mode');
  ok(!errs.length, 'no page errors', errs.join(' | '));
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
