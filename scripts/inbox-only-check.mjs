/* 05/12: inbox.html?embed=1#p=<phone>&only=1 (the frame inside a lead card): the real inbox page with every API stubbed.
   The list of other conversations is hidden, the pane shows, there is no top bar, and the thread of that phone is asked for.
   Run from the repo root: PW_PATH=…/playwright/index.mjs node scripts/inbox-only-check.mjs */
import http from 'http'; import fs from 'fs'; import path from 'path';
const { chromium } = await import(process.env.PW_PATH);
const ROOT = process.cwd(), MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split('?')[0]); const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); s.end(fs.readFileSync(f)); }).listen(0);
const BASE = 'http://127.0.0.1:' + server.address().port; let n = 0, fail = 0;
const ok = (c, t, x) => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + t + (c || x == null ? '' : '  [' + x + ']')); };
const P = '972521111111'; let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const cx = await browser.newContext({ viewport: { width: w, height: h } }), page = await cx.newPage(), asked = [], errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message)));
  await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'k'); } catch (e) {} });
  await page.route(/\/api\//, async (r) => { let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {} const u = new URL(r.request().url()); asked.push(u.pathname + ' ' + JSON.stringify(b).slice(0, 200) + ' ' + u.search);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, conversations: [{ phone: P, name: 'ליד לדוגמה', last: 'שלום', at: new Date().toISOString() }, { phone: '972520000002', name: 'אחר', last: 'היי', at: new Date().toISOString() }], convs: [], messages: [], thread: [], rows: [], users: [], people: [] }) }); });
  await page.goto(BASE + '/next/inbox.html?embed=1#p=' + P + '&only=1', { waitUntil: 'load' }); await page.waitForTimeout(1200);
  const st = await page.evaluate(() => { const v = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; return { only: document.documentElement.classList.contains('only-one'), list: v(document.getElementById('listCol')), pane: v(document.querySelector('.pane')), bar: v(document.querySelector('nav.ibar, .ibar, #ibar')), side: document.documentElement.scrollWidth > innerWidth + 1 }; });
  ok(st.only && !st.list && st.pane, w + ': only this conversation shows, the list of the others is hidden', JSON.stringify(st));
  ok(!st.bar, w + ': no top bar inside the frame'); ok(!st.side, w + ': no sideways scroll');
  ok(asked.some((a) => a.includes(P)), w + ': the page asks for this phone\'s conversation', asked.slice(0, 6).join(' ; '));
  await page.evaluate(() => { location.hash = '#p=972521111111'; }); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.documentElement.classList.contains('only-one')), w + ': without only=1 the usual inbox is back');
  ok(!errs.length, w + ': no page errors', errs.join(' | ')); await cx.close();
}
await browser.close(); server.close(); console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
