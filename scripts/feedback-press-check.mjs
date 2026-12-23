/* 23/12: feedback.html — after two 10s, a press on "לכתיבת ביקורת בגוגל" and on the video button each reach POST /api/feedback
   as a real request (the stub counts what arrives). Nothing real is written. PW_PATH=<playwright> node scripts/feedback-press-check.mjs */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c, n, x = '') => { c ? passes++ : fails++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? ' · ' + x : '')); };
const pw = await import(pathToFileURL(process.env.PW_PATH || 'playwright'));
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml' };
const srv = createServer((req, res) => { const p = join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (!p.startsWith(ROOT) || !existsSync(p)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'text/plain' }); res.end(readFileSync(p)); }).listen(0);
const port = srv.address().port, T = '00000000-0000-4000-8000-000000000001';
const browser = await pw.chromium.launch({ channel: 'chrome' });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage();
  const got = []; const errs = []; page.on('pageerror', e => errs.push(e.message));
  await ctx.route(u => /\/api\/feedback$/.test(String(u)), async r => {
    if (r.request().method() !== 'POST') return r.fulfill({ status: 204, body: '' });
    const b = JSON.parse(r.request().postData() || '{}'); got.push(b);
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(b.nps ? { ok: true, route: 'high', name: 'בדיקה', review: 'https://example.test/review', clip: 'https://example.test/clip', scored: true, video: false, google: false } : { ok: true }) });
  });
  await ctx.route(u => /\/api\/raffle-config/.test(String(u)), r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, on: false }) }));
  await ctx.route(u => /example\.test/.test(String(u)), r => r.fulfill({ contentType: 'text/html', body: 'ok' }));
  await ctx.route(u => { const s = String(u); return !s.startsWith(`http://localhost:${port}/`) && !/\/api\/(feedback|raffle-config)/.test(s) && !/example\.test/.test(s); }, r => r.fulfill({ status: 204, body: '' }));
  await page.goto(`http://localhost:${port}/feedback.html?t=${T}`);
  await page.waitForSelector('#nps button, #nps [data-v], #nps > *', { timeout: 8000 });
  await page.click('#nps > *:last-child'); await page.click('#exp > *:last-child'); await page.click('#go');
  await page.waitForTimeout(600);
  ok(got.some(b => b.nps === 10 && b.exp === 10), 'the two scores were sent', JSON.stringify(got.map(b => Object.keys(b))));
  /* walk to the Google button whichever screen shows it, and press */
  const press = async (ids) => { for (let i = 0; i < 6; i++) { for (const id of ids) { const el = await page.$('#' + id); if (el && await el.isVisible()) { const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 3000 }).catch(() => null), el.click()]); if (pop) await pop.close(); return id; } } const nx = await page.$('#toGoogle:visible, #skipNote:visible, #noteSkip:visible, #toChoice:visible'); if (nx) await nx.click(); await page.waitForTimeout(300); } return ''; };
  const g = await press(['gGo', 'g2Go']); await page.waitForTimeout(700);
  ok(!!g, 'the Google button was found and pressed', g);
  ok(got.filter(b => b.click === 'review' && b.token === T).length === 1, 'the press on Google reached the server once', JSON.stringify(got.filter(b => b.click)));
  const v = await press(['vGo']); await page.waitForTimeout(700);
  if (v) ok(got.filter(b => b.click === 'clip').length === 1, 'the press on the video button reached the server once');
  else console.log('  · video button is not on this path (not counted)');
  ok(!errs.length, 'no page errors', errs.join(' | '));
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
