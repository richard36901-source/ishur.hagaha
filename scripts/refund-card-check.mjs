// node scripts/refund-card-check.mjs [shots-dir]
// 16/12 Richard: "מי שזיכינו מופיע לנו ומציג בכרטיס לקוח". next/clients.html in a real browser, every /api/ call stubbed here
// (nothing is sent, no live route). Fake names only.
//   · a refunded client: "זיכוי ₪134" in the row and in the card's header; the card's "תשלום וזיכוי" block says
//     "זיכוי ₪134 · חשבונית זיכוי 18 · 16/12/2026", the reason, and "שולם נטו ₪15"
//   · the credit-invoice link shows for a manager only
//   · a client who holds a credit for a future purchase: "יתרת זיכוי ₪99", and no refund line
//   · a client with neither: no block at all
//   · the refunded client's event is cancelled: it is in the list after "הצגת אירועים שעברו ובוטלו" (the 12/11 rule, unchanged)
//   · no console errors, no sideways scroll, radius ≤ 8px, the link is a 44px target on a phone — 390 + 1440, light + dark
// PW_PATH=/path/to/playwright/index.mjs overrides where Playwright is read from.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const shots = process.argv[2] || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = [process.env.PW_PATH, path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs')].find(p => p && fs.existsSync(p));
if (!PW) { console.error('Playwright not found (set PW_PATH)'); process.exit(2); }
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  [' + extra + ']' : '')); };

const day = (d) => new Date(Date.now() + 2 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const T = (i) => (String(i).padStart(2, '0') + 'ab').repeat(4) + 'c0ffee00c0ffee00c0ffee00';
const REFUND = { amount_ils: 134, day: '2026-12-16', at: '2026-12-16T10:00:00.000Z', reason: 'האירוע בוטל · דמי סליקה נשארו <img src=x onerror=alert(1)>', credit_invoice_number: '18', credit_invoice_url: 'https://inv.test/c18', original_invoice_number: '9001', by: 'tester', line: 'זיכוי ₪134 · חשבונית זיכוי 18 · 16/12/2026' };
const EVENTS = [
  { token: T(1), client: 'דנה בדיקה', name: 'האירוע של דנה', occasion: 'חתונה', date: day(12), sum: 149, paid_at: '2026-12-10', phone: '0500000001', plan: 'בסיס', tier: '100', file_uploaded: true, guests: 80, confirmed: 10, declined: 2, cancelled: true, refunded_ils: 134, refunds: [REFUND] },
  { token: T(2), client: 'יואב בדיקה', name: 'האירוע של יואב', occasion: 'בר מצווה', date: day(20), sum: 99, paid_at: '2026-11-26', phone: '972500000002', plan: 'בסיס', tier: '50', file_uploaded: true, guests: 40, confirmed: 5, declined: 1 },
  { token: T(3), client: 'נועה בדיקה', name: 'ברית', occasion: 'ברית', date: day(25), sum: 199, paid_at: '2026-11-22', phone: '0500000003', plan: 'בסיס', tier: '100', file_uploaded: false, guests: 0 },
];
const FLAGS = { [T(1)]: { active: true }, [T(2)]: { active: true }, [T(3)]: { active: true } };
const LEDGERS = { '972500000002': { entries: [{ kind: 'זיכוי לשנה במקום החזר', ils: 99, at: '2026-12-16T08:00:00.000Z' }], redeemed: [], balance: 99 } };
const calls = [];
let manager = true;
function answer(p, b) {
  const name = p.split('?')[0].replace(/^\/api\//, '');
  calls.push({ name, b });
  if (name === 'status') return b && b.view === 'biz' ? { events: EVENTS, subevents: [], funnel: {} } : { invoices: [], guests: [{ status: 'confirmed', party: 2 }, { status: 'pending' }], sends: [] };
  if (name === 'rep-call') return { ok: true, can_dial: false };
  if (name === 'client-flags') return { flags: FLAGS };
  if (name === 'feedback-list') return { feedback: [] };
  if (name === 'referrals') return { ok: true, refs: [], records: [], claims: [], ledgers: LEDGERS, pending_line: '' };
  if (name === 'partner/list') return { ok: true, partners: [] };
  if (name === 'design-list') return { ok: true, designs: [] };
  if (name === 'client-contact') return { ok: true, email: '' };
  if (name === 'invite-style') return { ok: true, styles: [{ key: 'classic', he: 'קלאסי', ready: true }], style: 'classic', sent: false };
  if (name === 'send-board') return { ok: true, events: [] };
  if (name === 'callers') return { ok: true, owners: {}, callers: [] };
  if (name === 'admin/invoices') return manager ? { ok: true, manager: true, map: {} } : { __status: 403, ok: false };
  if (name === 'auth/me') return { ok: false };
  if (name === 'consent-proof') return { __status: 404, ok: false };
  return { ok: true };
}
const WRITES = /^(refund|client-link|preview-invite|voice-tools|oneoff|inbox-send|grant-addon|referrals\/act)$/;

let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme) {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme, hasTouch: viewport.width < 600 });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errs.push('console: ' + m.text()); });
  page.on('dialog', d => { errs.push('native dialog: ' + d.message().slice(0, 60)); d.dismiss().catch(() => {}); });
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/admin/home') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(answer(c.p, c.b)) })) }) });
    const o = answer(u.pathname + u.search, b), st = (o && o.__status) || 200; if (o) delete o.__status;
    return route.fulfill({ status: st, contentType: 'application/json', headers: H, body: JSON.stringify(o) });
  });
  await page.goto(base + '/next/clients.html');
  await page.waitForSelector('#list .cr[data-t]');
  await page.waitForTimeout(700);
  /* a cancelled event is hidden until the team asks for past and cancelled events (12/11 rule, unchanged) */
  const hiddenFirst = await page.$$eval('#list .cr[data-t]', rs => rs.length);
  await page.evaluate(() => document.getElementById('fPast').click()); await page.waitForTimeout(200);   /* the button sits inside the "סינון" menu */
  return { cx, page, errs, hiddenFirst };
}
const row = (i) => '#list .cr[data-t="' + T(i) + '"]';
const closePop = async (page) => { if (await page.$('#pop')) { await page.click('#pop .mg-x'); await page.waitForFunction(() => !document.getElementById('pop')); } };
const openCard = async (page, i) => { await closePop(page); await page.click(row(i) + ' .c-st'); if (await page.evaluate(() => !document.getElementById('pop') && !document.getElementById('crMenu').hidden)) await page.click('#crMenu [data-cr=manage]');   /* on a phone the row opens the short menu first */ await page.waitForSelector('#pop .pop[data-t="' + T(i) + '"]'); await page.waitForTimeout(250); };
const card = (page) => page.evaluate(() => {
  const pop = document.querySelector('#pop .pop'), box = pop.querySelector('#popMoney'), txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : '');
  const radius = [...pop.querySelectorAll('#popMoney, #popMoney *, .mg-sub [data-refunded], .mg-sub [data-credit]')].map(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0).reduce((a, b) => Math.max(a, b), 0);
  const link = box && box.querySelector('a[data-doc="invoice"]'), q = link && link.getBoundingClientRect();
  return { has: !!box, shown: !!box && box.getClientRects().length > 0, title: txt(box && box.closest('.mg-g').querySelector('.mg-gt')), refund: txt(box && box.querySelector('[data-refund] .v')), net: txt(box && box.querySelector('[data-netpaid] .v .num')), netNote: txt(box && box.querySelector('[data-netpaid] .mg-note')), credit: txt(box && box.querySelector('[data-credit]')),
    head: txt(pop.querySelector('.mg-sub [data-refunded]')), headCredit: txt(pop.querySelector('.mg-sub [data-credit]')), imgs: pop.querySelectorAll('#popMoney img').length, radius,
    link: link ? { href: link.getAttribute('href'), target: link.target, rel: link.rel, text: txt(link), w: Math.round(q.width), h: Math.round(q.height) } : null };
});

for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + 'x' + vh + '-' + scheme, desk = vw >= 1024;
  console.log('\nכרטיס לקוח · זיכוי ' + tag);
  manager = true;
  const { page, cx, errs, hiddenFirst } = await open({ width: vw, height: vh }, scheme);
  ok(hiddenFirst === 2 && await page.$$eval('#list .cr[data-t]', rs => rs.length) === 3, 'the cancelled client is in the list once "אירועים שעברו ובוטלו" is pressed (2 rows before, 3 after)', hiddenFirst);
  const rowMark = await page.evaluate((RS) => { const e = document.querySelector(RS + ' .c-pd [data-refunded]'); return e ? { t: e.textContent.trim(), shown: e.getClientRects().length > 0 } : null; }, row(1));
  ok(rowMark && rowMark.t === 'זיכוי ₪134' && (!desk || rowMark.shown), 'the row of a refunded client says "זיכוי ₪134" under what was paid' + (desk ? '' : ' (the paid column is hidden on a phone)'), JSON.stringify(rowMark));
  ok(await page.$$eval('#list .cr [data-refunded]', a => a.length) === 1, 'only the refunded client carries the mark');

  await openCard(page, 1);
  const c1 = await card(page);
  ok(c1.has && c1.shown && c1.title === 'תשלום וזיכוי', 'refunded client: the card has the block "תשלום וזיכוי"', c1.title);
  ok(c1.refund.indexOf('זיכוי ₪134 · חשבונית זיכוי 18 · 16/12/2026') === 0, 'the line: "זיכוי ₪134 · חשבונית זיכוי 18 · 16/12/2026"', c1.refund.slice(0, 60));
  ok(/האירוע בוטל · דמי סליקה נשארו/.test(c1.refund) && c1.imgs === 0, 'the reason is shown as text (no markup from it reaches the page)');
  ok(c1.net === '₪15' && /^שולם ₪149 פחות זיכוי ₪134\./.test(c1.netNote), 'net paid: ₪15 (149 paid, 134 back)', c1.net + ' · ' + c1.netNote.slice(0, 40));
  ok(c1.head === 'זיכוי ₪134', 'the header of the card says "זיכוי ₪134"', c1.head);
  ok(c1.credit === '' && c1.headCredit === '', 'no credit balance on this client');
  ok(c1.link && c1.link.href === 'https://inv.test/c18' && c1.link.target === '_blank' && /noopener/.test(c1.link.rel) && c1.link.text === 'חשבונית הזיכוי', 'manager: a link to the credit invoice, in a new tab', JSON.stringify(c1.link));
  if (!desk) ok(c1.link && c1.link.h >= 44, 'phone: the link is a 44px target', c1.link && (c1.link.w + 'x' + c1.link.h));
  ok(c1.radius <= 8, 'radius ≤ 8px', c1.radius);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && await page.evaluate(() => { const m = document.querySelector('#pop .mg-main'), b = document.getElementById('popMoney'); return b.getBoundingClientRect().right <= m.getBoundingClientRect().right + 1 && b.scrollWidth <= b.clientWidth + 1; }), 'no sideways scroll, the block stays inside the card');
  if (shots) await page.screenshot({ path: path.join(shots, 'refund-card-TEST-' + tag + '.png') });

  await openCard(page, 2);
  const c2 = await card(page);
  ok(c2.has && /יתרת זיכוי ₪99/.test(c2.credit) && /לא ירד מההכנסות/.test(c2.credit), 'a credit for a future purchase: "יתרת זיכוי ₪99", marked as not taken off income', c2.credit.slice(0, 80));
  ok(c2.refund === '' && c2.net === '' && c2.head === '' && c2.headCredit === 'יתרת זיכוי ₪99', 'a credit is not a refund: no refund line, no net line; the header says the balance', c2.headCredit);
  if (shots) await page.screenshot({ path: path.join(shots, 'credit-card-TEST-' + tag + '.png') });

  await openCard(page, 3);
  const c3 = await card(page);
  ok(!c3.has && c3.head === '' && c3.headCredit === '', 'a client with no refund and no credit: no block');
  await closePop(page);
  ok(errs.length === 0, 'no console errors', errs.join(' | ').slice(0, 200));
  await cx.close();

  /* not a manager: the refund is still on the card, without the document link */
  manager = false;
  const o2 = await open({ width: vw, height: vh }, scheme);
  await openCard(o2.page, 1);
  const c4 = await card(o2.page);
  ok(c4.has && c4.refund.indexOf('זיכוי ₪134 · חשבונית זיכוי 18 · 16/12/2026') === 0 && c4.net === '₪15' && !c4.link, 'the rest of the team sees the refund and the net sum, without the link to the document', JSON.stringify(c4.link));
  ok(o2.errs.length === 0, 'no console errors (not a manager)', o2.errs.join(' | ').slice(0, 200));
  await o2.cx.close();
}
ok(calls.filter(c => WRITES.test(c.name)).length === 0, 'the page wrote nothing and sent nothing');
await browser.close(); server.close();
console.log('\n' + (n - fail) + '/' + n + ' ✓' + (fail ? '  · ' + fail + ' ✗' : ''));
process.exit(fail ? 1 : 0);
