// PW_PATH=…/playwright/index.mjs node scripts/manage-pay-check.mjs [shots-dir]
// 29/11 "ניהול לקוח" → תוספות: what the event got (free / paid / included), the quick payment link, the fixed board items,
// the history. Every /api/ call is stubbed here; nothing is minted or sent. 390 + 1440, light + dark.
// Checks: the section renders, free vs paid labels, empty state, form validation (no call on a bad form), the confirm
// dialog appears and the send call fires ONLY after "שלח" (cancel = no call), a refused send shows the Hebrew reason,
// the special price rides in the spec, no horizontal scroll, radius ≤ 8px.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const shots = process.argv[2] || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = [process.env.PW_PATH, process.env.PLAYWRIGHT_PATH, path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs')].filter(Boolean).find(p => fs.existsSync(p));
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };

const day = (d) => new Date(Date.now() + 2 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const TA = 'aaaaaaaa-1111-4000-8000-00000000000a', TB = 'bbbbbbbb-2222-4000-8000-00000000000b';
const EVENTS = [
  { token: TA, client: 'דנה ואבי', name: 'החתונה של דנה ואבי', occasion: 'חתונה', date: day(12), sum: 379, paid_at: '2026-11-20', paid_ts: '2026-11-20T10:00:00Z', phone: '0521234567', plan: 'פרו', tier: '300', file_uploaded: true, guests: 300, confirmed: 100, declined: 10, undecided: 5, pending: 185 },
  { token: TB, client: 'רותם לוי', name: 'ברית', occasion: 'ברית', date: day(25), sum: 199, paid_at: '2026-11-22', paid_ts: '2026-11-22T10:00:00Z', phone: '0509998877', plan: 'בסיס', tier: '100', file_uploaded: true, guests: 80, confirmed: 20, declined: 0, undecided: 0, pending: 60 },
];
const FIXED = [
  { key: 'extrasend_all', kind: 'extrasend', scope: 'all', label: 'שליחה נוספת לכולם', n: 300, price: 110, can: true },
  { key: 'calls', kind: 'calls', label: 'סבב שיחות AI למתלבטים', n: 76, price: 172, can: true },
  { key: 'upgrade:300:premium', kind: 'upgrade', label: 'שדרוג חבילה ל-300 מוזמנים הכל כלול', n: 300, price: 70, can: true },
  { key: 'hostess', kind: 'hostess', label: 'דיילת לאירוע', n: 0, price: null, can: true, hostess: true },
];
const ADDONS = {
  [TA]: { ok: true, client: { name: 'דנה ואבי', phone_masked: '052-•••-••67', has_phone: true }, package: { tier: 300, plan: 'פרמיום', sum: '379', at: '2026-11-20' },
    items: [
      { kind: 'guests', label: '2 רשומות נוספות', n: 2, status: 'free', at: '', sum: null, ref: '' },
      { kind: 'calls', label: 'סבב שיחות נוסף', status: 'paid', at: '2026-11-21T10:00:00Z', sum: 172, ref: 'A-1234' },
      { kind: 'extrasend', label: 'שליחה נוספת', status: 'included', at: '2026-11-20T10:00:00Z', sum: null, ref: '' }],
    used: { gadd: 3, limit: 12 }, fixed: FIXED,
    history: [{ id: 'aaaaaaaaaaa1', at: '2026-11-28T10:00:00Z', by: 'ריצארד', kind: 'custom', title: 'הדפסת שלטים', sum: 120, url: 'https://pay.grow.link/H1', sent: [{ at: '2026-11-28T10:01:00Z', ok: true, via: 'text' }] }],
    gate: { ok: true, via: 'text', error: '', he: '', window_open: true }, template: { name: '', approved: false } },
  [TB]: { ok: true, client: { name: 'רותם לוי', phone_masked: '050-•••-••77', has_phone: true }, package: null, items: [], used: { gadd: 0, limit: 10 }, fixed: FIXED.slice(0, 2), history: [],
    gate: { ok: false, error: 'window-closed', he: 'החלון של 24 שעות סגור — העתיקו את הקישור ושלחו ידנית', window_open: false }, template: { name: '', approved: false } },
};
let calls = [], sendAnswer = null;
function answer(name, b) {
  calls.push({ name, b });
  if (name === 'status') return b && b.view === 'biz' ? { events: EVENTS, subevents: [], funnel: {} } : { ok: true };
  if (name === 'client-flags') return { flags: { [TA]: { active: true }, [TB]: { active: true } } };
  if (name === 'admin/event-addons') return ADDONS[b.token] || { ok: false };
  if (name === 'admin/paylink') return { ok: true, link: { id: 'newlink00001', title: b.spec.title || 'פריט', sum: b.spec.sum || b.spec.override || 172, url: 'https://pay.grow.link/NEW', sent: [] } };
  if (name === 'admin/paylink-send') return sendAnswer || { ok: true, via: 'text', link: { id: 'newlink00002', title: (b.spec && b.spec.title) || 'x', sum: 1, url: 'https://pay.grow.link/SENT', sent: [{ ok: true }] } };
  if (name === 'feedback-list') return { feedback: [] };
  if (name === 'referrals') return { ok: true, refs: [], records: [], claims: [], ledgers: {} };
  if (name === 'invite-style') return { ok: true, styles: [], style: '', sent: false };
  if (name === 'auth/me') return { ok: false };
  return { ok: true };
}
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme) {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' }, body: JSON.stringify(o) });
    if (rq.method() === 'OPTIONS') return json({});
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/admin/home') return json({ results: (b.calls || []).map(c => ({ s: 200, t: JSON.stringify(answer(c.p.replace(/^\/api\//, ''), c.b)) })) });
    return json(answer(u.pathname.replace(/^\/api\//, ''), b));
  });
  await page.goto(base + '/next/clients.html');
  await page.waitForSelector('#list .cr[data-t]'); await page.waitForTimeout(400);
  return { cx, page, errs };
}
async function openAddons(page, tok, desk) {
  if (desk) await page.click('#list .cr[data-t="' + tok + '"] [data-go=manage]');
  else await page.click('#list .cr[data-t="' + tok + '"] .c-n');   /* 05/12 Richard: a tap on the row opens the window on every width, no chooser on the way */
  await page.waitForSelector('#pop .pop'); await page.click('#pop [data-mgcat="pay"]');   /* 22/12 four tabs: "תשלומים ותוספות"; the links that were made are behind its "עוד" fold */
  if (!(await page.$eval('#pop details[data-more="pay-hist"]', d => d.open))) await page.click('#pop details[data-more="pay-hist"] > summary');
  await page.waitForSelector('#popAdd .mg-doc, #popAdd [data-empty]'); await page.waitForTimeout(200);
}
const sent = (from) => calls.slice(from).filter(c => c.name === 'admin/paylink-send');
const minted = (from) => calls.slice(from).filter(c => c.name === 'admin/paylink');
const dlg = (page) => page.$('.ux-dlg.on');
async function confirmDlg(page, yes) { await page.waitForSelector('.ux-dlg.on'); const txt = await page.$eval('.ux-dlg.on', d => d.textContent); await page.click(yes ? '.ux-dlg.on button.ok' : '.ux-dlg.on .ic-btn-secondary'); await page.waitForTimeout(350); return txt; }

for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const desk = vw > 1023, tag = vw + '-' + scheme;
  console.log('\nתוספות ושדרוגים ' + tag);
  const { page, cx, errs } = await open({ width: vw, height: vh }, scheme);
  await openAddons(page, TA, desk);
  /* listing */
  const rows = await page.$$eval('#popAdd [data-addon]', rs => rs.map(r => ({ k: r.dataset.addon, st: r.querySelector('[data-st]').dataset.st, chip: r.querySelector('[data-st]').textContent.trim(), t: r.textContent })));
  ok(rows.length === 3, 'the three add-ons are listed', rows.length);
  ok(rows.find(r => r.k === 'guests').chip === 'בחינם (צוות)', 'a team grant reads "בחינם (צוות)"', JSON.stringify(rows.find(r => r.k === 'guests')));
  ok(rows.find(r => r.k === 'calls').chip === 'שולם ₪172' && /A-1234/.test(rows.find(r => r.k === 'calls').t), 'a paid one reads "שולם ₪172" with its ref');
  ok(rows.find(r => r.k === 'extrasend').chip === 'כלול ברכישת החבילה', 'bought with the package reads "כלול ברכישת החבילה"');
  ok(await page.$('#popAdd [data-pkg]') !== null, 'the package line is there');
  ok(await page.$$eval('#popFix [data-fix]', r => r.length) === 4, 'four quick items (with hostess)');
  ok(await page.$eval('#popFix [data-fix="hostess"]', r => !r.querySelector('[data-fx=send]') && !!r.querySelector('[data-fx=copy]')), 'hostess: copy only (price set by date and travel)');
  ok(await page.$eval('#popHist [data-hist]', r => r.querySelector('[data-hst]').dataset.hst === 'sent'), 'history shows the sent link');
  ok(!(await page.$('#plGate [data-gate]')), 'no gate note while sending is allowed');
  /* form validation: nothing is called on a bad form */
  let c0 = calls.length;
  await page.click('#pop [data-pl="send"]'); await page.waitForTimeout(250);
  ok(!(await dlg(page)) && !sent(c0).length && !minted(c0).length, 'empty form: no dialog, no call');
  ok(await page.$eval('#plErr', e => !e.hidden && /כותרת/.test(e.textContent)), 'empty title says what is missing');
  await page.fill('#plTitle', 'הדפסת שלטים'); await page.fill('#plSum', '0');
  await page.click('#pop [data-pl="make"]'); await page.waitForTimeout(250);
  ok(!minted(c0).length && await page.$eval('#plErr', e => /סכום/.test(e.textContent)), 'zero sum: no call, says the sum');
  /* create a link: one mint call, link shown, nothing sent */
  await page.fill('#plSum', '120');
  c0 = calls.length; await page.click('#pop [data-pl="make"]'); await page.waitForSelector('#plOut [data-made]');
  const m = minted(c0)[0];
  ok(m && m.b.spec.mode === 'custom' && m.b.spec.title === 'הדפסת שלטים' && m.b.spec.sum === 120 && m.b.spec.link_event === true, 'צור קישור: the spec (custom, title, sum, linked to the event)', JSON.stringify(m && m.b.spec));
  ok(!sent(c0).length, 'צור קישור sends nothing');
  /* send: the dialog first, the call only after "שלח"; cancel = no call */
  c0 = calls.length; await page.click('#pop [data-pl="send"]');
  const t1 = await confirmDlg(page, false);
  ok(/דנה ואבי/.test(t1) && /הדפסת שלטים/.test(t1) && /₪120/.test(t1), 'the confirm names the client, the item and the sum', t1.replace(/\s+/g, ' ').slice(0, 140));
  ok(!sent(c0).length, 'cancel in the dialog: no send call');
  c0 = calls.length; await page.click('#pop [data-pl="send"]');
  ok(!sent(c0).length, 'before the confirm: still no send call');
  await confirmDlg(page, true);
  const s1 = sent(c0);
  ok(s1.length === 1 && s1[0].b.spec.title === 'הדפסת שלטים' && /^pl[a-z0-9]{6,}$/.test(s1[0].b.idem), 'after "שלח": exactly one send call, with an idem key', JSON.stringify(s1.map(x => x.b)));
  /* the special price on a fixed item rides in the spec, and the dialog says it */
  await page.fill('#popFix [data-ov="1"]', '50');
  c0 = calls.length; await page.click('#popFix [data-fx="send"][data-i="1"]');
  const t2 = await confirmDlg(page, true);
  const s2 = sent(c0)[0];
  ok(s2 && s2.b.spec.mode === 'fixed' && s2.b.spec.key === 'calls' && s2.b.spec.override === 50, 'fixed item with a special price: spec {fixed, calls, override 50}', JSON.stringify(s2 && s2.b));
  ok(/₪50/.test(t2) && /מחיר מיוחד/.test(t2) && /172/.test(t2), 'the confirm shows the special price and the regular one');
  await page.fill('#popFix [data-ov="1"]', '999');
  c0 = calls.length; await page.click('#popFix [data-fx="send"][data-i="1"]'); await page.waitForTimeout(250);
  ok(!(await dlg(page)) && !sent(c0).length, 'a special price above the list price is refused before any call');
  await page.fill('#popFix [data-ov="1"]', '');
  /* a refused send shows the server's Hebrew reason */
  sendAnswer = { ok: false, error: 'night', he: 'לא שולחים ללקוחות בין 21:00 ל-09:00.' };
  await page.click('#popHist [data-hx="send"]'); await confirmDlg(page, true);
  ok(/21:00/.test(await page.$eval('#toast', t => t.textContent)), 'a refused send says why (toast)');
  sendAnswer = null;
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'no horizontal scroll');
  const rad = await page.evaluate(() => { let m = 0, who = ''; document.querySelectorAll('#popAddG, #popAddG *, #popFix, #popFix *, #plOut *').forEach(el => { const cs = getComputedStyle(el); if (!el.getClientRects().length) return; const v = parseFloat(cs.borderTopLeftRadius) || 0; if (v > m && !(el.offsetWidth <= 12)) { m = v; who = el.tagName + '.' + el.className; } }); return { m, who }; });
  ok(rad.m <= 8, 'radius ≤ 8px in the section', JSON.stringify(rad));
  /* a per-link option, not a standing setting: the design-language checkbox (a switch's round track would break the sheet's radius ≤ 8px rule) */
  const sw = await page.$eval('#plBind', i => { const l = i.closest('label'); return !!l && l.classList.contains('ic-check') && i.checked; });
  ok(sw, 'the "link to this event" choice is the design-language checkbox, on by default');
  await page.click('#plBind'); c0 = calls.length; await page.click('#pop [data-pl="make"]'); await page.waitForTimeout(300);
  ok(minted(c0)[0] && minted(c0)[0].b.spec.link_event === false, 'unticked: the spec says link_event false');
  await page.click('#plBind');
  if (shots) { await page.$eval('#popAddG', e => e.scrollIntoView()); await page.screenshot({ path: path.join(shots, 'addons-' + tag + '.png') }); await page.$eval('#popFix', e => e.scrollIntoView()); await page.screenshot({ path: path.join(shots, 'fixed-' + tag + '.png') }); }
  /* the other client: nothing given, the window closed */
  await page.click('#pop [data-close]'); await page.waitForTimeout(200);
  await openAddons(page, TB, desk);
  ok(await page.$('#popAdd [data-empty]') !== null && !(await page.$('#popAdd [data-addon]')), 'no add-ons: the empty line');
  ok(/24 שעות/.test(await page.$eval('#plGate [data-gate]', e => e.textContent)), 'closed window: the note says so before anything is pressed');
  ok(await page.$('#popHist [data-empty]') !== null, 'no links yet: the empty line');
  if (shots) { await page.$eval('#popAddG', e => e.scrollIntoView()); await page.screenshot({ path: path.join(shots, 'empty-' + tag + '.png') }); }
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}
await browser.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
