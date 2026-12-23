/* 23/12 Richard: "הזמן חבר" and "הוסיפו למסך הבית" leave the board's flow and open from the account menu, in a window
   (dashboard.html + assets/pwa.js). Local server, the board's own demo data; nothing real.
   Usage: PW_PATH=<playwright/index.mjs> node scripts/board-menu-cards-check.mjs [SHOTS=<dir>] */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c, n, x = '') => { c ? passes++ : fails++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? ' · ' + x : '')); };
const pw = await import(pathToFileURL(process.env.PW_PATH || 'playwright'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const srv = createServer((q, s) => { const p = join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(ROOT) || !existsSync(p)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }); s.end(readFileSync(p)); });
await new Promise(r => srv.listen(0, r));
const port = srv.address().port, SHOTS = process.env.SHOTS || '';
const browser = await pw.chromium.launch({ channel: 'chrome' });
const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, userAgent: UA_IOS });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.route(/^(?!http:\/\/localhost)/, r => r.abort());
  await page.addInitScript(() => { try { localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'essential', until: Date.now() + 864e5 })); } catch (e) {} });
  const open = async () => { await page.goto(`http://localhost:${port}/dashboard.html?demo=1&preview=1`, { waitUntil: 'load' }); await page.waitForSelector('#statusCard', { state: 'attached' }); await page.waitForTimeout(900);
    /* the demo event has no referral code: give it a made-up one, the way the worker's answer would */
    await page.evaluate(() => { const d = window.__ishurBoard && __ishurBoard.data(); if (d) { d.referral_code = 'TEST20'; __ishurBoard.render(); } }); await page.waitForTimeout(200); };
  const shown = id => page.evaluate(i => { const e = document.getElementById(i); return !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.offsetParent !== null; }, id);
  const menu = async () => { await page.click('#acctBtn'); await page.waitForSelector('#acctMenu:not([hidden])'); return page.$$eval('#acctMenu .am-i', a => a.map(x => x.innerText.replace(/\s+/g, ' ').trim())); };
  await open();
  ok(!errs.length, 'the board opens with no page errors', errs.slice(0, 2).join(' | '));
  const hasRef = await page.evaluate(() => !!(window.__ishurBoard && __ishurBoard.data() && __ishurBoard.data().referral_code));
  ok(hasRef, 'the test event has a (made-up) referral code, so the card has something to show');
  ok(!(await shown('refCard')), '"הזמן חבר" is not a section of the board');
  ok(!(await page.$$eval('.toc a', a => a.some(x => /הזמן חבר/.test(x.textContent)))), 'and it is not in the side list of sections');
  ok(await shown('pwaCard'), 'first visit: the home-screen card is on the board');
  let items = await menu();
  ok(items.some(t => /^האירועים שלי/.test(t)) && items.includes('הגדרות') && items.includes('הזמן חבר') && items.includes('הוספה למסך הבית'), 'the menu lists: my events, settings, invite a friend, add to home screen', items.join(' | '));
  ok(await page.$$eval('#acctMenu [data-pop]', a => a.every(b => b.getBoundingClientRect().height >= 44)), 'both new rows are 44px high or more');
  await page.click('#amRef'); await page.waitForSelector('#cardPop[open]');
  let st = await page.evaluate(() => { const d = document.getElementById('cardPop'), c = d.querySelector('#refCard'); const r = d.getBoundingClientRect(); return { in: !!c, vis: !!c && c.offsetParent !== null && !c.classList.contains('sec-closed'), text: c ? c.innerText.length : 0, fits: r.left >= 0 && r.right <= innerWidth + 1, x: !!d.querySelector('[data-cp-x]') && d.querySelector('[data-cp-x]').offsetParent !== null, radius: parseFloat(getComputedStyle(d).borderRadius) }; });
  ok(st.in && st.vis && st.text > 20, 'invite a friend opens in a window, with its content open', JSON.stringify(st));
  ok(st.fits && st.x && st.radius <= 8, 'the window fits a 390px screen, has a close button, radius ≤ 8px');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'board-menu-referral-TEST.png') });
  await page.click('#cardPop [data-cp-x]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.getElementById('cardPop').open && document.getElementById('refCard').parentNode.id === 'main' && !document.getElementById('cardPopPh')), 'closing puts the card back in its place');
  ok(!(await shown('refCard')), 'and it stays off the board');
  /* the home-screen card: ✕ on the board hides it for good; the menu still opens it */
  await page.click('#pwaCard [data-pwa-x]'); await page.waitForTimeout(150);
  ok(!(await shown('pwaCard')), '✕ on the home-screen card hides it');
  await open();
  ok(!(await shown('pwaCard')), 'and it stays hidden on the next visit');
  items = await menu();
  ok(items.includes('הוספה למסך הבית'), 'the menu still offers it');
  await page.click('#amInstall'); await page.waitForSelector('#cardPop[open]');
  st = await page.evaluate(() => { const d = document.getElementById('cardPop'), c = d.querySelector('#pwaCard'); return { in: !!c, vis: !!c && !c.hidden && c.offsetParent !== null, how: c ? /הוספה למסך הבית/.test(c.innerText) : false }; });
  ok(st.in && st.vis && st.how, 'it opens in a window with the steps', JSON.stringify(st));
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'board-menu-install-TEST.png') });
  await page.click('#cardPop #pwaCard [data-pwa-x]'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.getElementById('cardPop').open && document.getElementById('pwaCard').parentNode.id === 'main'), 'its ✕ closes the window and the card goes back');
  ok(!(await shown('pwaCard')), 'and the board does not show it again');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll at 390px');
  ok(!errs.length, 'no page errors through the whole flow', errs.slice(0, 2).join(' | '));
  await ctx.close();
  /* the app keeps its own account tab with the card */
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: UA_IOS });
  const p2 = await c2.newPage(); await p2.route(/^(?!http:\/\/localhost)/, r => r.abort());
  await p2.goto(`http://localhost:${port}/dashboard.html?demo=1&preview=1&app=1&view=account`, { waitUntil: 'load' }); await p2.waitForTimeout(900);
  await p2.evaluate(() => { const d = window.__ishurBoard && __ishurBoard.data(); if (d) { d.referral_code = 'TEST20'; __ishurBoard.render(); } }); await p2.waitForTimeout(200);
  const app = await p2.evaluate(() => ({ inApp: document.documentElement.classList.contains('in-app'), ref: (() => { const e = document.getElementById('refCard'); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; })() }));
  ok(app.inApp && app.ref, 'in the app the account tab still shows invite a friend', JSON.stringify(app));
  await c2.close();
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
