#!/usr/bin/env node
// 29/12 ניהול אלכוהול באירוע in a real browser: the board card (offer, list, summary, nothing while off), the printable
// summary, the hostess bar sheet at 390 (opening count, hand-out, undo, no connection, closing, lock), her link on the staff
// page, the option in the draft checkout, and the missing alcohol hostess on the hostess calendar.
// Serves this checkout on 127.0.0.1 and stubs every /api/* call in the browser: nothing reaches the Worker, nothing is sent.
// The bar stub runs the REAL sheet functions of worker/alcohol.js, and the checkout stub the REAL price function of worker/drafts.js.
// Run from the repo root:  node scripts/alcohol-addon-check.mjs <shots-dir>
// Pass condition: the last line reads "N passed, 0 failed". Fake names only; every screenshot name ends with -TEST.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const A = await import(path.join(root, 'worker/alcohol.js'));
const { priceOptions, readRows } = await import(path.join(root, 'worker/drafts.js'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 320) + ']' : '')); };
const ERR_WORDS = /שגיאה|תקלה|נכשל|error|failed|undefined|NaN|\bnull\b/i;
const TOK = 'abcdef12-0000-4000-8000-0000000000aa', SID = 'a'.repeat(24);
const LIST = { items: [{ id: 'd0000', name: 'וודקה', size: '1 ליטר', count: 12 }, { id: 'd0001', name: 'ויסקי', size: '700 מ״ל', count: 6 }, { id: 'd0002', name: 'יין אדום', size: '750 מ״ל', count: 24 }] };
const SUMMARY = { rows: [{ name: 'וודקה', size: '1 ליטר', brought: 12, opened: 9, returned: 3 }, { name: 'ויסקי', size: '700 מ״ל', brought: 6, opened: 6, returned: 0 }, { name: 'יין אדום', size: '750 מ״ל', brought: 22, opened: 15, returned: 7 }], total: { brought: 40, opened: 30, returned: 10 }, note: 'הבקבוקים הסגורים נמסרו לאבי בדיקה בסוף הערב.', closed_at: '2027-03-02T00:05:00.000Z', by: 'נועה' };
const EVENT = { name: 'דנה ואבי בדיקה', date: '2027-03-01', time: '19:30', city: 'עיר בדיקה' };

const b = await chromium.launch({ channel: 'chrome' });
async function ctxOf(w, h, scheme, init) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700, deviceScaleFactor: 2, locale: 'he-IL' });
  await ctx.addInitScript(() => { try { localStorage.removeItem('ishur_theme'); localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'essential', until: Date.now() + 864e5 })); } catch (e) {} });
  if (init) await ctx.addInitScript(init.fn, init.arg);
  return ctx;
}
async function pageOf(ctx, handler) {
  const p = await ctx.newPage(); p.errs = []; p.seen = [];
  p.on('pageerror', e => p.errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) p.errs.push(m.text()); });
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  await p.route(/\/api\//, async route => {
    const u = new URL(route.request().url()); let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch {}
    p.seen.push({ path: u.pathname, b: body });
    const out = await handler(u.pathname, body, route);
    if (out === undefined) return route.fulfill({ json: { ok: true } });
    if (out === null) return;   /* the handler answered (or aborted) itself */
    return route.fulfill({ json: out });
  });
  return p;
}
const shot = async (p, name, full) => { if (shots) await p.screenshot({ path: path.join(shots, name + '-TEST.png'), fullPage: !!full }); };
const noScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const small = (p, sel) => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.offsetParent !== null).map(e => { const r = e.getBoundingClientRect(); const a = getComputedStyle(e, '::after'); const extra = a.content !== 'none' && a.position === 'absolute' ? 18 : 0; return { t: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 18), h: Math.round(r.height) + extra, w: Math.round(r.width) }; }).filter(x => x.h < 44 || x.w < 44), sel);
const radii = (p, sel) => p.evaluate(s => Math.max(0, ...[...document.querySelectorAll(s)].filter(e => e.offsetParent !== null).map(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0)), sel);

/* ───────── 1 · the client board ───────── */
console.log('\nthe client board');
for (const [w, h, scheme] of [[390, 844, 'light'], [390, 844, 'dark'], [1440, 900, 'light']]) {
  const tag = w + 'x' + h + '-' + scheme;
  const S = { mode: 'offer', saved: null };
  const ctx = await ctxOf(w, h, scheme);
  const p = await pageOf(ctx, (pathname, body) => {
    if (pathname === '/api/alcohol') {
      if (S.mode === 'off') return { ok: true, on: false };
      if (S.mode === 'nohost') return { ok: true, on: true, bought: false, offer: null };   /* an event without our hostesses */
      if (S.mode === 'offer') return { ok: true, on: true, bought: false, offer: { price: 590, with_hostess: true, label: 'ניהול אלכוהול באירוע' } };
      if (S.mode === 'list') { if (body.action === 'list') { S.saved = body.items; const items = A.normList(body.items); return { ok: true, on: true, bought: true, saved: true, editable: true, event: EVENT, list: { items } }; } return { ok: true, on: true, bought: true, editable: true, event: EVENT, list: { items: S.saved ? A.normList(S.saved) : [] } }; }
      if (S.mode === 'closed') return { ok: true, on: true, bought: true, editable: false, event: EVENT, list: LIST };
      if (S.mode === 'summary') return { ok: true, on: true, bought: true, editable: false, event: EVENT, list: LIST, summary: SUMMARY };
    }
    if (pathname === '/api/addon-pay') return { ok: true, url: '#alc-pay', price: 590 };
    return undefined;
  });
  const open = async (mode) => { S.mode = mode; const at = p.seen.length; await p.goto(base + '/dashboard.html?demo=1' + (S.preview ? '&preview=1' : '') + '&t=' + TOK, { waitUntil: 'load' }); await p.waitForSelector('#statusCard', { state: 'attached' }); for (let i = 0; i < 60 && !p.seen.slice(at).some(x => x.path === '/api/alcohol'); i++) await p.waitForTimeout(100); await p.waitForTimeout(500); };
  const cardShown = () => p.evaluate(() => { const c = document.getElementById('alcoholCard'); return !!c && !c.hidden && c.offsetParent !== null; });

  await open('off');
  ok(!(await cardShown()), tag + ': while the add-on is off the board shows no alcohol card');
  ok(!p.errs.length, tag + ': the board opens with no page errors', p.errs.slice(0, 2).join(' | '));

  await open('nohost');
  ok(!(await cardShown()), tag + ': an event without our hostesses is not asked about alcohol');

  await open('offer');
  ok(await cardShown(), tag + ': an event with our hostesses gets the question on the board');
  if (process.env.DBG) console.log('DBG', JSON.stringify(p.seen.filter(x => x.path === '/api/alcohol').slice(-3)), await p.evaluate(() => document.getElementById('alcoholCard') && document.getElementById('alcoholCard').outerHTML.slice(0, 300)), p.errs);
  const offer = await p.evaluate(() => { const c = document.getElementById('alcoholCard'); return { title: c.querySelector('.alc-h span').textContent, what: (c.querySelector('[data-alc="what"]') || {}).textContent, hidden: document.getElementById('alcWhat').hidden, price: c.querySelector('.alc-price').firstChild.textContent, text: c.innerText, cards: document.querySelectorAll('#alcoholCard').length }; });
  ok(/^להוסיף ניהול אלכוהול\? · ₪590$/.test(offer.title) && offer.cards === 1, tag + ': one card: "להוסיף ניהול אלכוהול? · ₪590"', offer.title);
  ok(offer.what === 'מה זה ניהול אלכוהול?' && offer.hidden, tag + ': a small "מה זה ניהול אלכוהול?" button; the explanation is closed at first');
  ok(!/800/.test(offer.text) && /₪590/.test(offer.price), tag + ': the only price is ₪590', offer.price);
  ok(await p.evaluate(() => { const a = document.getElementById('addonsCard'), c = document.getElementById('alcoholCard'); return !!a && a.nextElementSibling === c && c.getBoundingClientRect().top >= a.getBoundingClientRect().bottom - 1; }), tag + ': the question sits right under the add-ons card, where hostesses are bought and upgraded');
  S.preview = true; await open('offer'); ok(!(await cardShown()), tag + ': in the preview view, where purchases are hidden, the question is hidden too'); S.preview = false; await open('offer');
  await p.click('#alcoholCard [data-alc="what"]');
  const what = await p.evaluate(() => { const w = document.getElementById('alcWhat'); return { open: !w.hidden && w.offsetParent !== null, n: w.querySelectorAll('li').length, t: w.innerText, ex: document.querySelector('#alcoholCard [data-alc="what"]').getAttribute('aria-expanded') }; });
  ok(what.open && what.n >= 3 && what.n <= 4 && what.ex === 'true' && /סופרת/.test(what.t) && /בשלבים/.test(what.t) && /סגור/.test(what.t) && /סיכום/.test(what.t), tag + ': it opens in place: 3-4 short lines (count, hand out in stages, return sealed, summary)', what.n + ' lines');
  ok(!ERR_WORDS.test(offer.text + what.t), tag + ': no error wording on the card');
  await p.locator('#alcoholCard').scrollIntoViewIfNeeded(); await shot(p, 'board-offer-' + tag);
  ok(await noScroll(p), tag + ': no sideways scroll on the board');
  let sm = await small(p, '#alcoholCard button, #alcoholCard a.ic-btn'); ok(!sm.length, tag + ': the buy button is 44px or more', JSON.stringify(sm));
  ok(await radii(p, '#alcoholCard, #alcoholCard *') <= 8, tag + ': corners are 8px or less');
  await p.click('#alcoholCard [data-alc="buy"]'); await p.waitForFunction(() => location.hash === '#alc-pay');
  const pay = p.seen.filter(x => x.path === '/api/addon-pay').pop();
  ok(pay && pay.b.kind === 'alcohol' && pay.b.token === TOK, tag + ': the button asks for a payment link of kind alcohol for this event', JSON.stringify(pay && pay.b));

  await open('list');
  ok(await p.evaluate(() => !!document.querySelector('#alcoholCard [data-alc="list"]') && !!document.querySelector('#alcoholCard [data-alc="empty"]')), tag + ': after the purchase the card is "רשימת האלכוהול", empty at first');
  const chips = await p.$$eval('#alcQuick button', a => a.length); ok(chips >= 12, tag + ': quick add from the fixed list of drinks', chips + ' drinks');
  await p.click('#alcQuick button >> nth=0'); await p.click('#alcQuick button >> nth=0'); await p.click('#alcQuick button >> nth=3');
  let rows = await p.$$eval('#alcRows .alc-row', a => a.map(r => [r.querySelector('.alc-n').value, r.querySelector('.alc-s').value, r.querySelector('.alc-c').value]));
  ok(rows.length === 2 && rows[0][2] === '2' && rows[1][2] === '1' && rows[0][0] && rows[0][1], tag + ': a tap adds the drink with its size; a second tap raises the count', JSON.stringify(rows));
  await p.click('#alcRows .alc-row >> nth=1 >> [data-st="1"]'); await p.click('#alcoholCard [data-alc="add"]');
  await p.fill('#alcRows .alc-row >> nth=2 >> .alc-n', 'ליקר בדיקה'); await p.fill('#alcRows .alc-row >> nth=2 >> .alc-s', '500 מ״ל'); await p.fill('#alcRows .alc-row >> nth=2 >> .alc-c', '4');
  ok(/לא נשמרו/.test(await p.textContent('#alcMsg')), tag + ': the card says there are changes not saved yet');
  await p.locator('#alcoholCard').scrollIntoViewIfNeeded(); await shot(p, 'board-list-' + tag);
  sm = await small(p, '#alcoholCard button'); ok(!sm.length, tag + ': every button of the list is 44px or more', JSON.stringify(sm));
  ok(await noScroll(p), tag + ': the list does not scroll sideways');
  await p.click('#alcoholCard [data-alc="save"]'); await p.waitForFunction(() => document.getElementById('alcMsg').textContent === 'נשמר');
  ok(S.saved && S.saved.length === 3 && S.saved[1].count === 2 && S.saved[2].name === 'ליקר בדיקה' && S.saved[2].count === 4, tag + ': save sends drink, size and count', JSON.stringify(S.saved && S.saved.map(x => [x.name, x.size, x.count])));
  await p.click('#alcRows .alc-row >> nth=0 >> [data-del]');
  ok((await p.$$eval('#alcRows .alc-row', a => a.length)) === 2, tag + ': a drink can be removed');
  await p.evaluate(() => { window.onbeforeunload = null; });

  await open('closed');
  ok(await p.evaluate(() => !!document.querySelector('#alcoholCard [data-alc="closed"]') && !document.querySelector('#alcoholCard input') && document.querySelectorAll('#alcoholCard .alc-ro li').length === 3), tag + ': once the event started the list is shown and cannot be edited');

  await open('summary');
  const sum = await p.evaluate(() => { const c = document.getElementById('alcoholCard'); return { th: [...c.querySelectorAll('thead th')].map(x => x.textContent), rows: [...c.querySelectorAll('tbody tr')].map(r => [...r.children].map(x => x.textContent)), foot: [...c.querySelectorAll('tfoot td')].map(x => x.textContent), note: (c.querySelector('[data-alc="note"]') || {}).textContent || '', print: (c.querySelector('[data-alc="print"]') || {}).href || '', text: c.innerText }; });
  ok(sum.th.join('|') === 'משקה|הובאו|נפתחו|חזרו סגורים' && sum.rows.length === 3, tag + ': the summary is a table per drink: הובאו / נפתחו / חזרו סגורים', sum.th.join('|'));
  ok(sum.rows[0].slice(1).join(',') === '12,9,3' && sum.foot.slice(1).join(',') === '40,30,10', tag + ': the numbers and the total are the ones the Worker gave', JSON.stringify([sum.rows[0], sum.foot]));
  ok(/נמסרו לאבי בדיקה/.test(sum.note) && /alcohol-summary\.html\?t=/.test(sum.print) && !ERR_WORDS.test(sum.text), tag + ': her note and the link to the printable page', sum.note);
  await p.locator('#alcoholCard').scrollIntoViewIfNeeded(); await shot(p, 'board-summary-' + tag);
  ok(await noScroll(p), tag + ': the summary does not scroll sideways');
  ok(!p.errs.length, tag + ': no page errors through the board states', p.errs.slice(0, 2).join(' | '));

  /* the printable page */
  await p.goto(base + '/alcohol-summary.html?t=' + TOK); await p.waitForSelector('#body:not([hidden])');
  const pr = await p.evaluate(() => ({ rows: document.querySelectorAll('#rows tr').length, tot: [...document.querySelectorAll('tfoot td')].map(x => x.textContent).join(','), meta: document.getElementById('meta').textContent, note: document.getElementById('noteT').textContent, btn: !document.getElementById('print').hidden, text: document.body.innerText }));
  ok(pr.rows === 3 && pr.tot === 'סך הכול,40,30,10' && /דנה ואבי בדיקה · 01\.03\.2027/.test(pr.meta) && /נמסרו/.test(pr.note) && pr.btn && !ERR_WORDS.test(pr.text), tag + ': the printable page shows the same table, the event, her note and a print button', JSON.stringify([pr.rows, pr.tot, pr.meta]));
  await shot(p, 'summary-print-' + tag, true);
  if (w === 1440) {
    await p.emulateMedia({ media: 'print' });
    const one = await p.evaluate(() => ({ h: document.documentElement.scrollHeight, acts: getComputedStyle(document.getElementById('acts')).display }));
    ok(one.h <= 1050 && one.acts === 'none', tag + ': in print it is one page and the buttons are not printed', JSON.stringify(one));
    await p.emulateMedia({ media: 'screen' });
  }
  S.mode = 'closed'; await p.goto(base + '/alcohol-summary.html?t=' + TOK); await p.waitForFunction(() => /בבוקר שאחרי האירוע/.test(document.getElementById('wait').textContent));
  ok(await p.evaluate(() => document.getElementById('body').hidden && document.getElementById('print').hidden), tag + ': before the summary exists the page says when it will appear, and shows no numbers');
  await ctx.close();
}

/* ───────── 2 · the hostess phone: bar.html at 390 ───────── */
console.log('\nthe bar sheet on her phone');
for (const scheme of ['dark', 'light']) {
  const tag = '390x844-' + scheme;
  const K = { sheet: A.emptySheet(), down: false, syncs: 0 };
  const answer = (done = [], refused = []) => { const items = A.sheetItems(LIST, K.sheet), t = A.sheetTotals(items, K.sheet); return { ok: true, name: 'נועה', event: EVENT, rows: t.rows, total: t.total, outs: Object.entries(K.sheet.outs).map(([id, o]) => ({ id, item: o.item, n: o.n, at: o.at })).sort((x, y) => y.at - x.at), note: K.sheet.note, locked: K.sheet.locked ? { at: K.sheet.locked.at } : null, done, refused }; };
  const ctx = await ctxOf(390, 844, scheme);
  const p = await pageOf(ctx, (pathname, body, route) => {
    if (pathname !== '/api/bar') return undefined;
    if (K.down) { route.abort('internetdisconnected'); return null; }
    if (body.s !== SID) { route.fulfill({ status: 403, json: { ok: false, error: 'bad-link' } }); return null; }
    if (body.action === 'who') return { ok: true, name: 'נועה', has: true };
    if (body.action === 'sync' && body.ops && body.ops.length) { K.syncs++; const r = A.applyOps(K.sheet, body.ops, { items: A.sheetItems(LIST, K.sheet), now: Date.now(), by: 'נועה בדיקה' }); K.sheet = r.sheet; return answer(r.done, r.refused); }
    return answer();
  });
  const top = () => p.evaluate(() => ['sB', 'sG', 'sS'].map(i => Number(document.getElementById(i).textContent)));
  const settle = () => p.waitForTimeout(700);
  await p.goto(base + '/bar.html?s=' + SID); await p.waitForSelector('#app:not([hidden])');
  ok(/דנה ואבי בדיקה/.test(await p.textContent('#evN')), tag + ': her link opens the sheet of her event');
  let pre = await p.$$eval('#view .d', a => a.map(d => [d.querySelector('.dh b').firstChild.textContent, d.querySelector('output').firstChild.textContent, d.querySelector('output').className]));
  ok(pre.length === 3 && pre.map(x => x[1]).join(',') === '12,6,24' && pre.every(x => x[2] === 'pre'), tag + ': the opening count is pre-filled from the couple\'s list, marked as not counted yet', JSON.stringify(pre));
  ok((await top()).join(',') === '0,0,0', tag + ': nothing counts as brought before she confirms');
  await shot(p, 'bar-open-' + tag);
  let sm = await small(p, 'button'); ok(!sm.length, tag + ': opening count: every button is 44px or more', JSON.stringify(sm));
  ok(await noScroll(p), tag + ': the page does not scroll sideways');
  /* she corrects one drink (22 instead of 24) and confirms the others */
  await p.click('#view .d[data-id="d0002"] [data-open="-1"]'); await p.click('#view .d[data-id="d0002"] [data-open="-1"]');
  await p.click('#allOk'); await settle();
  ok((await top()).join(',') === '40,0,40' && K.sheet.open.d0002 === 22 && K.sheet.open.d0000 === 12 && K.sheet.open.d0001 === 6, tag + ': she corrects a count and confirms the rest: 40 brought, saved on the server', JSON.stringify(K.sheet.open));
  /* a drink that is not on the list */
  await p.click('#aOpen'); await p.fill('#aName', 'ערק בדיקה'); await p.fill('#aSize', '700 מ״ל'); await p.click('#aYes'); await settle();
  ok(K.sheet.extra.length === 1 && K.sheet.extra[0].name === 'ערק בדיקה' && (await top())[0] === 41, tag + ': a drink that is not on the list can be added at the hall', JSON.stringify(K.sheet.extra));
  /* hand-outs */
  await p.click('#tabs [data-v="out"]');
  await p.click('#view .d[data-id="d0000"] [data-out="3"]'); await settle();
  let outs = Object.values(K.sheet.outs);
  ok(outs.length === 1 && outs[0].item === 'd0000' && outs[0].n === 3 && Math.abs(outs[0].at - Date.now()) < 60000 && (await top()).join(',') === '41,3,38', tag + ': "הוצאה לבר" is one tap: drink + count, with the time', JSON.stringify(outs));
  ok(await p.evaluate(() => !document.getElementById('undo').hidden && /וודקה/.test(document.getElementById('undoT').textContent)), tag + ': an undo bar follows the tap');
  ok(/\d\d:\d\d/.test(await p.textContent('#view .x small')), tag + ': the hand-out is listed with its hour');
  await p.click('#view .d[data-id="d0001"] [data-out="2"]'); await p.click('#undoB'); await settle();
  outs = Object.values(K.sheet.outs);
  ok(outs.length === 1 && (await top()).join(',') === '41,3,38', tag + ': undo cancels the hand-out, on the phone and on the server', JSON.stringify(outs));
  await shot(p, 'bar-out-' + tag);
  sm = await small(p, 'button'); ok(!sm.length, tag + ': hand-out screen: every button is 44px or more', JSON.stringify(sm));
  ok(await p.evaluate(() => document.querySelector('#view .d[data-id="d0001"] [data-out="6"]').disabled === false && document.querySelector('#view .d[data-id="d0001"] [data-out="1"]').disabled === false), tag + ': 6 whisky in storage: 6 can go out');
  /* no connection */
  K.down = true; await ctx.setOffline(true);
  const before = K.syncs;
  await p.click('#view .d[data-id="d0001"] [data-out="6"]'); await p.click('#view .d[data-id="d0002"] [data-out="2"]'); await p.waitForTimeout(900);
  ok((await top()).join(',') === '41,11,30', tag + ': with no connection the taps still count on her screen', (await top()).join(','));
  ok(await p.evaluate(() => { const n = document.getElementById('net'); return !n.hidden && /אין חיבור/.test(n.textContent) && /2 פעולות יישלחו/.test(n.textContent); }), tag + ': a calm line says 2 actions wait for the connection', await p.textContent('#net'));
  ok(await p.evaluate(() => document.querySelector('#view .d[data-id="d0001"] [data-out="1"]').disabled), tag + ': nothing more can go out of an empty storage');
  ok(!ERR_WORDS.test(await p.evaluate(() => document.body.innerText)), tag + ': no error wording while offline');
  await shot(p, 'bar-offline-' + tag);
  ok(K.syncs === before && Object.keys(K.sheet.outs).length === 1, tag + ': (the server really got nothing meanwhile)');
  /* the waiting taps are written on the phone, so closing the page does not lose them */
  const kept = await p.evaluate(s => { try { const v = JSON.parse(localStorage.getItem('ishur_bar_' + s)); return v && v.q ? v.q.length : -1; } catch (e) { return -2; } }, SID);
  ok(kept === 2, tag + ': the 2 waiting taps are stored on the phone', String(kept));
  K.down = false; await ctx.setOffline(false);
  await p.goto(base + '/bar.html?s=' + SID); await p.waitForSelector('#app:not([hidden])'); await p.waitForTimeout(1500);
  outs = Object.values(K.sheet.outs);
  ok(outs.length === 3 && outs.reduce((a, o) => a + o.n, 0) === 11 && (await top()).join(',') === '41,11,30', tag + ': the page is opened again with a connection: the waiting taps reach the server, once', JSON.stringify(outs.map(o => [o.item, o.n])));
  ok(await p.evaluate(() => document.getElementById('net').hidden), tag + ': and the line goes away');
  /* closing count, note, lock */
  await p.click('#tabs [data-v="close"]');
  const cpre = await p.$$eval('#view .d', a => a.map(d => d.querySelector('output').firstChild.textContent).join(','));
  ok(cpre === '9,0,20,1', tag + ': the closing count starts from what is in storage', cpre);
  await p.click('#view .d[data-id="d0000"] [data-close="-1"]'); await settle();   /* one more vodka was opened at the bar side: 8 sealed return */
  ok(K.sheet.close.d0000 === 8, tag + ': she corrects a closing count', JSON.stringify(K.sheet.close));
  await p.fill('#nt', 'הבקבוקים הסגורים נמסרו לאבי בדיקה.'); await p.locator('#nt').blur(); await settle();
  ok(K.sheet.note === 'הבקבוקים הסגורים נמסרו לאבי בדיקה.', tag + ': the note is saved');
  await shot(p, 'bar-close-' + tag, true);
  sm = await small(p, 'button'); ok(!sm.length, tag + ': closing screen: every button is 44px or more', JSON.stringify(sm));
  await p.click('#lock'); ok(!K.sheet.locked && /לחיצה נוספת/.test(await p.textContent('#lock')), tag + ': "סיום ומסירה" asks for a second tap');
  await p.click('#lock'); await p.waitForSelector('[data-bar="locked"]'); await settle();
  ok(!!K.sheet.locked && K.sheet.close.d0001 === 0 && K.sheet.close.d0002 === 20, tag + ': the second tap locks the sheet; drinks she did not count are recorded as they stand in storage', JSON.stringify(K.sheet.close));
  ok(await p.evaluate(() => document.getElementById('tabs').hidden && !document.querySelector('#view button') && document.querySelectorAll('#view tbody tr').length === 4), tag + ': a locked sheet shows the totals and has nothing to press');
  const s2 = A.summaryOf(A.sheetItems(LIST, K.sheet), K.sheet);
  ok(s2.total.brought === 41 && s2.total.returned === 29 && s2.total.opened === 12 && s2.rows.find(r => r.name === 'וודקה').opened === 4, tag + ': the couple\'s summary from this night: 41 brought, 12 opened, 29 returned sealed', JSON.stringify(s2.total));
  await shot(p, 'bar-locked-' + tag);
  const r = A.applyOps(K.sheet, [{ id: 'lateop000001', t: 'out', item: 'd0000', n: 1, at: Date.now() }], { items: A.sheetItems(LIST, K.sheet) });
  ok(r.refused.length === 1 && !r.changed, tag + ': after the lock the server takes no more changes');
  ok(await radii(p, 'body *') <= 8, tag + ': corners are 8px or less');
  ok(!p.errs.length, tag + ': no page errors on the bar sheet', p.errs.slice(0, 2).join(' | '));

  /* a link that is not hers, and a day with no event */
  await p.goto(base + '/bar.html?s=' + 'c'.repeat(24)); await p.waitForFunction(() => /הקישור האישי/.test(document.getElementById('note').textContent));
  ok(await p.evaluate(() => document.getElementById('app').hidden), tag + ': another link opens nothing');
  await ctx.close();
}
{
  const ctx = await ctxOf(390, 844, 'light');
  const p = await pageOf(ctx, (pathname, body) => pathname === '/api/bar' ? { ok: true, none: true, name: 'נועה', next: { date: '2027-03-01', name: 'דנה ואבי בדיקה' } } : undefined);
  await p.goto(base + '/bar.html?s=' + SID); await p.waitForFunction(() => /נפתח ביום האירוע/.test(document.getElementById('note').textContent));
  ok(/01\.03, דנה ואבי בדיקה/.test(await p.textContent('#note')) && await p.evaluate(() => document.getElementById('app').hidden), 'before the event day the page says when the sheet opens', await p.textContent('#note'));
  await ctx.close();
}

/* ───────── 3 · her staff page ───────── */
console.log('\nthe staff page');
for (const has of [true, false]) {
  const ctx = await ctxOf(390, 844, 'light');
  const p = await pageOf(ctx, (pathname, body) => { if (pathname === '/api/bar') return { ok: true, name: 'נועה', has }; if (/staff-checkin/.test(pathname)) return { ok: true, name: 'נועה בדיקה', event: 'דנה ואבי בדיקה', today: [] }; return undefined; });
  await p.goto(base + '/staff.html?s=' + SID); await p.waitForFunction(() => /נועה/.test(document.getElementById('hi').textContent)); await p.waitForTimeout(400);
  const a = await p.evaluate(() => { const e = document.getElementById('barA'); return { hidden: e.hidden, href: e.getAttribute('href'), h: e.getBoundingClientRect().height }; });
  if (has) { ok(!a.hidden && a.href === 'bar.html?s=' + SID && a.h >= 44, 'the alcohol hostess sees the link to the bar sheet, with her own link id', JSON.stringify(a)); await shot(p, 'staff-link-390x844-light'); }
  else ok(a.hidden, 'a hostess who is not the alcohol hostess does not see it');
  ok(!p.errs.length, 'no page errors on the staff page', p.errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ───────── 4 · the draft checkout ───────── */
console.log('\nthe draft checkout (start.html)');
for (const offer of [true, false]) {
  const D = { setup: { occasion: 'wedding', name1: 'דנה', name2: 'אבי', event_date: '2027-06-10', venue_name: 'אולם בדיקה' }, img: true, phone: '972500001234' };
  const rowsD = Array.from({ length: 105 }, (_, i) => ({ name: 'אורח בדיקה ' + (i + 1), phone: '052' + String(3000000 + i), count: 2 }));
  const view = () => { const r = readRows(rowsD); return { state: 'draft', name: 'דנה בדיקה', setup: D.setup, img: true, rows: rowsD, typed: rowsD.length, n: r.n, bad: r.bad, edit: Date.now(), keep_days: 90, max: 910 }; };
  let paid = null;
  const ctx = await ctxOf(390, 844, 'light', { fn: () => { try { localStorage.setItem('ishur_draft_session', 'drf.fixture'); } catch (e) {} } });
  const p = await pageOf(ctx, (pathname, body) => {
    const op = pathname.replace(/^.*\/api\/draft\//, ''); if (!/\/api\/draft\//.test(pathname)) return undefined;
    if (op === 'get') return { ok: true, draft: view() };
    if (op === 'rows') return { ok: true, draft: view() };
    if (op === 'price' || op === 'checkout') {
      const pr = priceOptions(D, readRows(rowsD).n, { calls: body.calls, hostesses: body.hostesses, design: body.design, alcohol: offer && body.alcohol }, Date.now(), { alcoholOffer: offer });
      if (op === 'price') return { ok: true, price: pr };
      const o = pr.options.find(x => x.key === body.option) || pr.options[0]; paid = { sum: o.sum, alcohol: body.alcohol, hostesses: pr.hostesses, lines: o.lines }; return { ok: true, url: base + '/config.js?paid=1', sum: o.sum };
    }
    return undefined;
  });
  await p.goto(base + '/start.html?test=1'); await p.waitForSelector('#v3:not([hidden])'); await p.click('#bPay'); await p.waitForSelector('#coBody:not([hidden])');
  const shown = await p.evaluate(() => !document.getElementById('alcCard').hidden);
  if (!offer) { const hs0 = await p.$$eval('#qHost .opt', a => a.map(x => Number(x.dataset.h)).filter(Boolean)); await p.click('#qHost .opt[data-h="' + hs0[0] + '"]'); await p.waitForFunction(h => document.querySelector('#qHost .opt[data-h="' + h + '"]').getAttribute('aria-pressed') === 'true', hs0[0]); await p.waitForTimeout(300);
    ok(!shown && await p.evaluate(() => document.getElementById('alcCard').hidden), 'while the add-on is off the checkout does not ask about alcohol, with hostesses or without'); ok(!p.errs.length, 'no page errors', p.errs.join(' | ')); await ctx.close(); continue; }
  ok(!shown, 'before a YES to hostesses the checkout does not ask about alcohol');
  const sumOf = async () => Number((await p.textContent('#bGo')).replace(/[^\d]/g, ''));
  const hs = await p.$$eval('#qHost .opt', a => a.map(x => Number(x.dataset.h)).filter(Boolean));
  ok(hs.length > 0, 'the checkout offers hostesses', JSON.stringify(hs));
  await p.click('#qHost .opt[data-h="' + hs[0] + '"]'); await p.waitForSelector('#alcCard:not([hidden])');
  ok(/^להוסיף ניהול אלכוהול\? · ₪590$/.test((await p.textContent('#alcCard label')).replace(/\s+/g, ' ').trim()), 'after a YES to hostesses a second question appears: "להוסיף ניהול אלכוהול? · ₪590"', (await p.textContent('#alcCard label')).replace(/\s+/g, ' ').trim());
  ok(await p.evaluate(() => document.getElementById('hostCard').contains(document.getElementById('alcCard')) && document.getElementById('alcCard').getBoundingClientRect().top > document.getElementById('qHost').getBoundingClientRect().bottom), 'it sits under the hostess question, in the same card');
  ok(await p.evaluate(() => document.getElementById('alcWhat').hidden) && (await p.textContent('#alcWhatB')) === 'מה זה ניהול אלכוהול?', 'with a small "מה זה ניהול אלכוהול?" button, closed at first');
  await p.click('#alcWhatB');
  const wl = await p.evaluate(() => { const w = document.getElementById('alcWhat'); return { open: !w.hidden && w.offsetParent !== null, n: w.querySelectorAll('li').length, h: Math.round(document.getElementById('alcWhatB').getBoundingClientRect().height) }; });
  ok(wl.open && wl.n >= 3 && wl.n <= 4 && wl.h >= 44, 'the explanation opens in place: 3-4 short lines; the button is 44px high', JSON.stringify(wl));
  const s0 = await sumOf(); ok(!(await p.isChecked('#fAlc')), 'it is not ticked for them');
  await p.check('#fAlc'); await p.waitForFunction(v => Number(document.getElementById('bGo').textContent.replace(/[^\d]/g, '')) === v + 590, s0);
  ok(await sumOf() === s0 + 590, 'ticking it adds exactly ₪590 to the total', s0 + ' → ' + await sumOf());
  /* back to "no hostesses": the question goes away and nothing of it stays in the price */
  await p.click('#qHost .opt[data-h="0"]'); await p.waitForSelector('#alcCard', { state: 'hidden' }); await p.waitForTimeout(300);
  const noH = await sumOf();
  await p.click('#qHost .opt[data-h="' + hs[0] + '"]'); await p.waitForSelector('#alcCard:not([hidden])'); await p.waitForTimeout(300);
  ok(!(await p.isChecked('#fAlc')) && await sumOf() === s0 && noH < s0, 'choosing "בלי דיילות" removes the question and its ₪590; choosing hostesses again asks again, unticked', JSON.stringify([noH, s0, await sumOf()]));
  await p.check('#fAlc'); await p.waitForFunction(v => Number(document.getElementById('bGo').textContent.replace(/[^\d]/g, '')) === v + 590, s0);
  await p.locator('#alcCard').scrollIntoViewIfNeeded(); await shot(p, 'checkout-390x844-light');
  ok(await noScroll(p), 'the checkout does not scroll sideways');
  await p.check('#fTerms'); const final = await sumOf(); await p.click('#bGo'); await p.waitForURL(/paid=1/, { waitUntil: 'commit' });
  ok(paid && paid.alcohol === true && paid.hostesses > 0 && paid.sum === final && paid.lines.some(l => /ניהול אלכוהול/.test(l.label) && l.price === 590), 'the payment carries the add-on, and the sum on the button is the sum asked for', JSON.stringify(paid && [paid.sum, final]));
  ok(!p.errs.length, 'no page errors on the checkout', p.errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ───────── 5 · the hostess calendar ───────── */
console.log('\nthe hostess calendar');
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const tag = w + 'x' + h;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  const staff = [{ name: 'נועה בדיקה', phone: '972500000201', g: 'f', unavail: [] }, { name: 'מיכל בדיקה', phone: '972500000202', g: 'f', unavail: [] }];
  const events = [{ date: today, name: 'דנה ואבי בדיקה', tok8: 'abcdef12', need: 1, assigned: ['972500000202'], city: 'עיר בדיקה', time: '19:30', occasion: 'חתונה' }, { date: today, name: 'אירוע בדיקה אחר', tok8: 'aaaa0002', need: 0, assigned: [], city: 'עיר בדיקה', time: '20:00' }];
  const H = { ok: true, days: {}, off: {}, events, staff, alcohol: { abcdef12: { phone: '' } } };
  const ctx = await ctxOf(w, h, 'light', { fn: () => { try { localStorage.setItem('ishur_calls_key', 'fixture-key'); } catch (e) {} } });
  const p = await pageOf(ctx, (pathname, body) => {
    if (/journal-hostess/.test(pathname)) return H;
    if (/alcohol-admin/.test(pathname)) { if (body.action === 'assign') { H.alcohol.abcdef12 = { phone: body.on ? body.phone : '' }; return { ok: true, changed: true, alcohol: H.alcohol }; } return { ok: true, on: true }; }
    if (/\/api\/staff/.test(pathname)) return { ok: true, staff: [], log: [] };
    if (/hostess-pay/.test(pathname)) return { ok: true, totals: [], shifts: [] };
    if (/auth\/config/.test(pathname)) return { configured: false, enforce: false };
    return undefined;
  });
  await p.goto(base + '/next/calendar.html#d=' + today); await p.waitForTimeout(1500);
  const txt = await p.evaluate(() => document.body.innerText);
  ok(/ניהול אלכוהול · חסרה דיילת/.test(txt), tag + ': the event shows "ניהול אלכוהול · חסרה דיילת"');
  ok(await p.evaluate(() => !!document.querySelector('[data-al]')), tag + ': a link with the day opens the day window, with a row to assign the alcohol hostess');
  const btns = await p.$$eval('[data-al]', a => a.map(x => ({ al: x.dataset.al, off: x.disabled, t: x.textContent.trim(), h: Math.round(x.getBoundingClientRect().height) })));
  ok(btns.length === 2 && btns.find(x => /0202$/.test(x.al)).off && !btns.find(x => /0201$/.test(x.al)).off, tag + ': the event\'s regular hostess cannot be picked; the other can', JSON.stringify(btns));
  await shot(p, 'calendar-missing-' + tag);
  await p.click('[data-al="abcdef12|972500000201"]'); await p.waitForFunction(() => /ניהול אלכוהול · נועה בדיקה/.test(document.body.innerText));
  const sent = p.seen.filter(x => /alcohol-admin/.test(x.path) && x.b.action === 'assign').pop();
  ok(sent && sent.b.tok8 === 'abcdef12' && sent.b.phone === '972500000201' && sent.b.on === true && sent.b.admin_key === 'fixture-key', tag + ': the tap assigns her with the role "אלכוהול"', JSON.stringify(sent && { tok8: sent.b.tok8, on: sent.b.on }));
  ok(!/ניהול אלכוהול · חסרה דיילת/.test(await p.evaluate(() => document.body.innerText)), tag + ': and the "missing" label is gone');
  await shot(p, 'calendar-assigned-' + tag);
  ok(!p.errs.length, tag + ': no page errors on the calendar', p.errs.slice(0, 2).join(' | '));
  await ctx.close();
}

/* ───────── 6 · the admin quote builder (assets/paylink-gen.js, the real module on a bare test page) ───────── */
console.log('\nthe admin quote builder');
for (const [w, h, on] of [[390, 844, true], [1440, 900, true], [390, 844, false]]) {
  const tag = w + 'x' + h + (on ? '' : ' · add-on off');
  const ctx = await ctxOf(w, h, 'light'); let made = null;
  const p = await pageOf(ctx, (pn, body) => {
    if (pn === '/api/alcohol-admin') return { ok: true, on };
    if (pn === '/api/pay-link' || pn === '/api/paylink') { made = body; return { ok: true, url: 'https://127.0.0.1/pay-TEST', sum: 0 }; }
  });
  await p.route(base + '/__plg-TEST.html', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/controls.css"><link rel="stylesheet" href="/next/assets/ic-admin.css"></head><body style="margin:0;padding:16px"><div id="plg" style="max-width:560px;margin:0 auto"></div><script src="/config.js"></script><script src="/assets/paylink-gen.js"></script><script>IshurPayLinkGen.mount("plg", "test-key-TEST")</script></body></html>' }));
  await p.goto(base + '/__plg-TEST.html', { waitUntil: 'load' }); await p.waitForSelector('#plg [data-dd="hostesses"]'); await p.waitForTimeout(400);
  const asked = () => p.evaluate(() => !!document.querySelector('#plg [data-tg="alcohol"]'));
  ok(!(await asked()), tag + ': with no hostesses in the quote the builder does not ask about alcohol');
  await p.click('#plg [data-dd="hostesses"]'); await p.click('#plg [data-set="hostesses"][data-v="1"]'); await p.waitForTimeout(150);
  if (!on) { ok(!(await asked()), tag + ': hostesses chosen, switch off: still no question'); ok(!p.errs.length, tag + ': no page errors', p.errs.slice(0, 2).join(' | ')); await ctx.close(); continue; }
  const q = await p.evaluate(() => { const t = document.querySelector('#plg [data-tg="alcohol"]'), wb = document.querySelector('#plg [data-plg="alc-what"]'), hd = document.querySelector('#plg [data-dd="hostesses"]'); return { t: t ? t.innerText.replace(/\s+/g, ' ').trim() : '', wb: wb ? wb.textContent : '', open: !!document.querySelector('#plg .plg-whatb'), under: !!t && !!hd && t.getBoundingClientRect().top >= hd.getBoundingClientRect().bottom - 1, hT: t ? Math.round(t.getBoundingClientRect().height) : 0, hW: wb ? Math.round(wb.getBoundingClientRect().height) : 0, text: document.getElementById('plg').innerText }; });
  ok(/להוסיף ניהול אלכוהול\?/.test(q.t) && /₪\s?590|590\s?₪/.test(q.t), tag + ': after hostesses are chosen the second question appears with ₪590', q.t);
  ok(q.under, tag + ': it sits under the hostess choice');
  ok(q.wb === 'מה זה ניהול אלכוהול?' && !q.open, tag + ': "מה זה ניהול אלכוהול?" is there, closed at first');
  ok(q.hT >= 44 && q.hW >= 44, tag + ': both controls are 44px high or more', q.hT + ' / ' + q.hW);
  ok(!/800/.test(q.text), tag + ': no ₪800 anywhere');
  await p.click('#plg [data-plg="alc-what"]'); await p.waitForSelector('#plg .plg-whatb');
  const wt = await p.textContent('#plg .plg-whatb');
  ok(/סופר/.test(wt) && /בשלבים/.test(wt) && /סגור/.test(wt) && /סיכום/.test(wt), tag + ': the explanation opens in place (count, stages, sealed back, summary)', wt);
  const sumOf = () => p.evaluate(() => { const t = document.querySelector('#plg .tot span:last-child'); return t ? Number(t.textContent.replace(/[^\d]/g, '')) : -1; });
  const s0 = await sumOf(); await p.click('#plg [data-tg="alcohol"]'); await p.waitForTimeout(150); const s1 = await sumOf();
  ok(s0 > 0 && s1 === s0 + 590, tag + ': ticking it adds exactly ₪590 to the quote total', s0 + ' → ' + s1);
  await p.locator('#plg [data-tg="alcohol"]').scrollIntoViewIfNeeded(); await shot(p, 'builder-' + w + 'x' + h + '-light');
  ok(await noScroll(p), tag + ': no sideways scroll');
  await p.click('#plg [data-dd="hostesses"]'); await p.click('#plg [data-set="hostesses"][data-v="0"]'); await p.waitForTimeout(150);
  ok(!(await asked()) && await sumOf() < s0, tag + ': back to no hostesses: the question and its ₪590 are gone', String(await sumOf()));
  await p.click('#plg [data-dd="hostesses"]'); await p.click('#plg [data-set="hostesses"][data-v="1"]'); await p.waitForTimeout(150);
  ok(await sumOf() === s0, tag + ': hostesses chosen again: asked again, not ticked', String(await sumOf()));
  ok(!made, tag + ': no pay link was created by the check');
  ok(!p.errs.length, tag + ': no page errors', p.errs.slice(0, 2).join(' | '));
  await ctx.close();
}

await b.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
