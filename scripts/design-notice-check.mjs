/* 23/12 Richard: a paid invitation design that waits for the client must be seen on the board (dashboard.html +
   assets/design-card.js). Local server, the board's own demo data and the design stand-in (?designmock=…); nothing real.
   brief  → notice on top "עיצוב ההזמנה שלכם מחכה לכם", the section is open, the wishes box is there
   sent   → no notice, the closed section says the request was received
   v1     → notice "העיצוב מוכן לבדיקה שלכם", the section is open with approve / changes
   approved → no notice
   Usage: PW_PATH=<playwright/index.mjs> node scripts/design-notice-check.mjs [SHOTS=<dir>] */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c, n, x = '') => { c ? passes++ : fails++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? ' · ' + x : '')); };
const pw = await import(pathToFileURL(process.env.PW_PATH || 'playwright'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = createServer((q, s) => { const p = join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(ROOT) || !existsSync(p)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }); s.end(readFileSync(p)); }).listen(0);
const port = srv.address().port, SHOTS = process.env.SHOTS || '';
const browser = await pw.chromium.launch({ channel: 'chrome' });
try {
  for (const [k, want] of [['brief', { notice: /עיצוב ההזמנה שלכם מחכה לכם/, open: true, sum: 'מחכה לבקשה שלכם' }], ['sent', { notice: null, open: null, sum: 'הבקשה התקבלה, עובדים על העיצוב' }], ['v1', { notice: /העיצוב מוכן לבדיקה שלכם/, open: true, sum: 'גרסה מחכה לאישור שלכם' }], ['approved', { notice: null, open: null, sum: 'העיצוב אושר' }]]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.route(/^(?!http:\/\/localhost)/, r => r.abort());
    await page.addInitScript(() => { try { localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'essential', until: Date.now() + 864e5 })); } catch (e) {} });
    await page.goto(`http://localhost:${port}/dashboard.html?demo=1&preview=1&designmock=${k}`, { waitUntil: 'load' });
    await page.waitForSelector('#designCard:not([hidden]) [data-dz-body] *', { timeout: 6000, state: 'attached' }).catch(() => {});
    await page.waitForTimeout(700);
    const st = await page.evaluate(() => { const c = document.getElementById('designCard'), n = document.getElementById('designNeed'), sc = document.getElementById('statusCard');
      return { vis: !c.hidden, closed: c.classList.contains('sec-closed'), sum: (c.querySelector('.card-h .sec-sum') || {}).textContent || '', notice: n ? n.innerText.replace(/\s+/g, ' ') : '',
        above: !!(n && sc && (n.compareDocumentPosition(sc) & Node.DOCUMENT_POSITION_FOLLOWING)), first: !!(n && n.parentNode.id === 'main' && [...n.parentNode.children].filter(x => x.offsetParent !== null)[0] === n), btn: n ? (() => { const a = n.querySelector('a'); const r = a.getBoundingClientRect(); return [a.getAttribute('href'), Math.round(r.height)]; })() : null,
        wide: document.documentElement.scrollWidth <= innerWidth + 1, box: !!c.querySelector('textarea') && c.querySelector('textarea').offsetParent !== null }; });
    ok(st.vis && !errs.length, k + ': the design section is on the board, no page errors', errs.slice(0, 2).join(' | '));
    ok(st.sum === want.sum, k + ': the section line says where the design stands', st.sum);
    if (want.notice) {
      ok(want.notice.test(st.notice) && st.above, k + ': the notice is on top of the board, above the status', st.notice.slice(0, 80));
      ok(st.first, k + ': the notice is the first thing shown on the board');
      ok(st.btn && st.btn[0] === '#designCard' && st.btn[1] >= 44, k + ': its button leads to the design section, 44px high', JSON.stringify(st.btn));
      ok(!st.closed, k + ': the section is open without a tap');
      if (k === 'brief') ok(st.box, 'brief: the box for the wishes is visible');
      /* the client may close it, and it stays closed while the page is open */
      await page.click('#designCard .sec-tog'); await page.waitForTimeout(500);
      ok(await page.$eval('#designCard', c => c.classList.contains('sec-closed')), k + ': the client can close the section');
      await page.click('#designNeed a'); await page.waitForTimeout(600);
      ok(await page.$eval('#designCard', c => !c.classList.contains('sec-closed')), k + ': the notice button opens it again');
    } else ok(!st.notice, k + ': no notice when nothing waits for the client', st.notice);
    /* 23/12 Richard: the design is never offered on the board; the other add-ons still are */
    const ad = await page.evaluate(() => ({ design: document.querySelectorAll('#addons [data-addon="design"], #addons [data-change="design"]').length, others: document.querySelectorAll('#addons [data-addon], #addons [data-change]').length, text: /עיצוב הזמנה/.test((document.getElementById('addons') || {}).innerText || '') }));
    ok(ad.design === 0 && !ad.text && ad.others > 0, k + ': the add-ons list does not offer the design, and still lists the others', JSON.stringify(ad));
    ok(st.wide, k + ': no sideways scroll at 390px');
    if (SHOTS && want.notice) { await page.waitForTimeout(900); const n = await page.$('#designNeed'); await n.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await n.screenshot({ path: `${SHOTS}/board-design-notice-${k}-TEST.png` }); }
    await page.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
