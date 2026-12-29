// node scripts/no-list-draft-check.mjs [shots-dir]
// 29/12 "אין לי עדיין רשימה" (start.html) and the draft line on the leads screen, in a real browser.
// Every /api/ call is answered here by a small in-memory draft store; nothing leaves the machine.
// Checks: code sign-in, event details, the list (banner, live counter, keyboard entry, paste of several lines, removal,
// the 3-month note, delete), the checkout (calls question, hostesses, recommended package, other packages selectable,
// total updates, terms tick, the payment redirect), above 910 rows → WhatsApp, quiet fallback without error wording,
// no draft data in the address, touch targets ≥ 44px, radius ≤ 8px, light + dark, 390 and 1440, no script errors.
// Pass condition: the last line reads "N passed, 0 failed". Fake names only; the screenshots carry a TEST label.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const { priceOptions, readRows } = await import(path.join(root, 'worker/drafts.js'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 300) + ']' : '')); };
const ERR_WORDS = /שגיאה|תקלה|נכשל|error|failed|undefined|NaN|null/i;

/* the stand-in for worker/drafts.js: same answers, the REAL price function */
function store() { return { draft: null, rows: [], seen: [], down: false, payDown: false }; }
function view(S) { const r = readRows(S.rows); return { state: 'draft', name: 'דנה בדיקה', setup: S.draft.setup, img: !!S.draft.img, rows: S.rows, typed: S.rows.length, n: r.n, bad: r.bad, edit: Date.now(), keep_days: 90, max: 910 }; }
async function wire(page, S) {
  await page.route(/^https?:\/\/fonts\.(googleapis|gstatic)\.com\//, r => r.abort());
  await page.route(/\/api\//, async route => {
    const u = new URL(route.request().url()), op = u.pathname.replace(/^.*\/api\/draft\//, '');
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch {}
    S.seen.push({ op, url: u.href, b });
    const J = (o, status = 200) => route.fulfill({ status, json: o });
    if (S.off) return J({ ok: false, error: 'off' }, 503);
    if (S.down) return J({ ok: false, error: 'not-ready' }, 503);
    if (!/\/api\/draft\//.test(u.pathname)) return J({ ok: true });
    if (op === 'otp') return J({ ok: true });
    if (op === 'login') return b.code === '123456' ? J({ ok: true, session: 'drf.fixture', draft: S.draft ? view(S) : null }) : J({ ok: false, error: 'bad-login' }, 403);
    if (b.session !== 'drf.fixture' && !/multipart/.test(route.request().headers()['content-type'] || '')) return J({ ok: false, error: 'no-session' }, 403);
    if (op === 'get') return J({ ok: true, draft: S.draft ? view(S) : null });
    if (op === 'setup') { S.draft = Object.assign(S.draft || { img: false, phone: '972500001234' }, { setup: b.setup }); return J({ ok: true, draft: view(S) }); }
    if (op === 'rows') { if (b.draft.rows.length > 910) return J({ ok: false, error: 'too-many' }, 422); S.rows = b.draft.rows; return J({ ok: true, draft: view(S) }); }
    if (op === 'price' || op === 'checkout') {
      const r = readRows(S.rows); if (!r.n) return J({ ok: false, why: 'empty' });
      const p = priceOptions({ phone: '972500001234', name: 'דנה בדיקה', setup: S.draft.setup, img: S.draft.img }, r.n, { calls: b.calls, hostesses: b.hostesses, design: b.design });
      if (!p) return J({ ok: false, why: 'too-many' });
      if (op === 'price') return J({ ok: true, price: p });
      if (S.payDown) return J({ ok: false, why: 'no-link' });
      const o = p.options.find(x => x.key === b.option) || p.options[0]; S.paid = { option: o.key, sum: o.sum, consent: b.consent };
      return J({ ok: true, url: base + '/config.js?paid=1', sum: o.sum });
    }
    if (op === 'delete') { S.draft = null; S.rows = []; return J({ ok: true, deleted: true }); }
    return J({ ok: false, error: 'unknown-route' }, 404);
  });
}
const b = await chromium.launch({ channel: 'chrome' });
async function open(w, h, scheme, S, session) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700, deviceScaleFactor: 2, locale: 'he-IL' });
  await ctx.addInitScript(s => { try { localStorage.removeItem('ishur_theme'); if (s) localStorage.setItem('ishur_draft_session', s); } catch (e) {} }, session || '');
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', e => p.errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
  await wire(p, S);
  await p.goto(base + '/start.html?test=1'); await p.waitForFunction(() => [...document.querySelectorAll('main > section')].some(s => !s.hidden));
  return p;
}
const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, name + '-TEST.png'), fullPage: true }); };
const visible = p => p.evaluate(() => [...document.querySelectorAll('main > section')].filter(s => !s.hidden).map(s => s.id).join(','));
const bodyText = p => p.evaluate(() => document.querySelector('main').innerText);
async function design(p, label) {
  const r = await p.evaluate(() => { const out = { small: [], round: [], wide: document.documentElement.scrollWidth > innerWidth + 1 };
    document.querySelectorAll('button, a.btn, input:not([type=checkbox]):not([type=file]), select').forEach(el => { const c = el.getBoundingClientRect(); if (!c.width || !c.height) return; if (c.height < 43.5) out.small.push((el.id || el.className || el.tagName) + ':' + Math.round(c.height)); });
    document.querySelectorAll('main *').forEach(el => { const c = el.getBoundingClientRect(); if (!c.width) return; const rr = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0; if (rr > 8) out.round.push(el.className + ':' + rr); });
    return out; });
  ok(!r.small.length, label + ': every control is at least 44px high', r.small.join(' '));
  ok(!r.round.length, label + ': no corner above 8px', r.round.slice(0, 4).join(' '));
  ok(!r.wide, label + ': no sideways scroll');
}

/* ── phone, light: the whole journey ── */
{
  const S = store(); const p = await open(390, 844, 'light', S);
  ok(await visible(p) === 'v1', 'opens on the sign-in screen');
  ok(/שלחו לי קוד/.test(await bodyText(p)), 'the button reads "שלחו לי קוד"');
  await shot(p, '1-signin-390-light'); await design(p, 'sign-in 390');
  await p.fill('#fName', 'דנה בדיקה'); await p.fill('#fPhone', '050-0001234'); await p.click('#bSend');
  await p.waitForSelector('#codeBox:not([hidden])');
  ok(S.seen.filter(x => x.op === 'otp').length === 1, 'one code request');
  await p.fill('#fCode', '111111'); await p.click('#bLogin'); await p.waitForFunction(() => /לא תואם/.test(document.getElementById('m1').textContent));
  ok(!ERR_WORDS.test(await bodyText(p)), 'a wrong code is answered in plain words');
  await p.fill('#fCode', '123456'); await p.click('#bLogin'); await p.waitForSelector('#v2:not([hidden])');
  ok(true, 'the code opens the event details');
  await p.selectOption('#fOcc', { index: 0 }); await p.fill('#fN1', 'דנה'); if (await p.isVisible('#fN2')) await p.fill('#fN2', 'יואב');
  await p.fill('#fDate', '2027-06-10'); await p.fill('#fVenue', 'אולם בדיקה');
  ok(/העלאת הזמנה \(לא חובה\)/.test(await bodyText(p)), 'the invitation upload is marked not required');
  await shot(p, '2-details-390-light'); await design(p, 'details 390');
  await p.click('#bSetup'); await p.waitForSelector('#v3:not([hidden])');
  const t3 = await bodyText(p);
  ok(/לא שולם, השליחה לא יוצאת/.test(t3), 'the red banner');
  ok(/הקלדתם 0 רשומות/.test(t3), 'the counter starts at 0');
  ok(/טיוטה שלא שולמה נשמרת 3 חודשים מהעריכה האחרונה/.test(t3), 'the 3-month note');
  ok(/מחיקת הטיוטה/.test(t3), 'the delete button');
  /* keyboard only: name, Enter, phone, Enter */
  for (let i = 0; i < 3; i++) { await p.keyboard.type('אורח בדיקה ' + (i + 1)); await p.keyboard.press('Enter'); await p.keyboard.type('05200010' + String(10 + i)); await p.keyboard.press('Enter'); }
  ok(/הקלדתם 3 רשומות/.test(await bodyText(p)), 'three guests typed with the keyboard only', await p.textContent('#cnt'));
  ok(await p.evaluate(() => document.activeElement.id) === 'aName', 'the cursor is back on the name field');
  /* paste of several lines */
  const lines = Array.from({ length: 129 }, (_, i) => 'מוזמן בדיקה ' + (i + 1) + '\t053' + String(2000000 + i) + '\t2').join('\n');
  await p.evaluate(t => { const e = new Event('paste', { bubbles: true, cancelable: true }); e.clipboardData = { getData: () => t }; document.getElementById('aName').dispatchEvent(e); }, lines);
  ok(/הקלדתם 132 רשומות/.test(await bodyText(p)), 'a paste of 129 lines → "הקלדתם 132 רשומות"', await p.textContent('#cnt'));
  await p.fill('#aName', 'כפול בדיקה'); await p.fill('#aPhone', '0532000000'); await p.click('#bAdd');
  ok(/הקלדתם 132 רשומות/.test(await bodyText(p)) && /כבר ברשימה/.test(await p.textContent('#m3')), 'a number already in the list is not added twice');
  await p.fill('#aName', ''); await p.fill('#aPhone', '');
  await p.waitForFunction(() => document.getElementById('m3').textContent === 'נשמר', null, { timeout: 5000 }).catch(() => {});
  ok(S.rows.length === 132, 'the list is saved on the server while typing', S.rows.length);
  await shot(p, '3-list-390-light'); await design(p, 'list 390');
  await p.click('#tb .x'); ok(/הקלדתם 131 רשומות/.test(await bodyText(p)), 'a guest can be removed');
  await p.fill('#aName', 'חוזר בדיקה'); await p.fill('#aPhone', '0541112233'); await p.click('#bAdd');
  /* checkout */
  await p.click('#bPay'); await p.waitForSelector('#coBody:not([hidden])');
  const t4 = await bodyText(p);
  ok(/החבילה שמתאימה ל-132 רשומות/.test(t4), 'the title names the typed count');
  ok(/רוצים שנתקשר למי שלא ענה בוואטסאפ\?/.test(t4) && /בלי שיחות/.test(t4) && /שיחה אחת/.test(t4) && /3 סבבי שיחות/.test(t4), 'the calls question with its three options');
  ok(/להוסיף דיילות\?/.test(t4), 'the hostess question');
  ok(/החבילה שהכי מתאימה לכם/.test(t4), 'the recommendation line');
  ok(/10 רשומות נוספות עלינו\. מעבר לזה משדרגים חבילה ומשלמים רק את ההפרש/.test(t4), 'the note about 10 more records');
  const want = c => priceOptions({ phone: '972500001234', setup: S.draft.setup, img: false }, 132, { calls: c });
  const w0 = want(0), r0 = w0.options.find(o => o.key === w0.recommended);
  ok(w0.tier === 200, '132 records → the 200 package (the real price list)', w0.tier);
  const nm = async () => (await p.textContent('#bestNm')).replace(/[\u200e\u200f]/g, '');
  ok((await nm()) === r0.name + ' · ₪' + r0.sum.toLocaleString('he-IL'), 'no calls → ' + r0.name + ' ₪' + r0.sum, await nm());
  ok(await p.isDisabled('#bGo'), 'the pay button waits for the terms tick');
  await shot(p, '4-checkout-390-light'); await design(p, 'checkout 390');
  for (const c of [1, 3]) { const w = want(c), r = w.options.find(o => o.key === w.recommended);
    await p.click('#qCalls [data-calls="' + c + '"]'); await p.waitForFunction(t => document.getElementById('bestNm').textContent.indexOf(t) === 0, r.name);
    ok((await nm()) === r.name + ' · ₪' + r.sum.toLocaleString('he-IL'), 'calls=' + c + ' → ' + r.name + ' ₪' + r.sum, await nm()); }
  const others = await p.$$eval('#others .opt', els => els.map(e => e.getAttribute('data-k')));
  ok(others.length === w0.options.length - 1, 'the other packages are listed under it', others.join(','));
  await p.click('#others .opt[data-k="basic"]'); const rb = want(3).options.find(o => o.key === 'basic');
  ok((await nm()) === rb.name + ' · ₪' + rb.sum.toLocaleString('he-IL') && (await p.textContent('#bGo')).includes(rb.sum.toLocaleString('he-IL')), 'choosing another package updates the total at once', await p.textContent('#bGo'));
  const hs = await p.$$eval('#qHost .opt', els => els.map(e => e.getAttribute('data-h')));
  if (hs.length > 1) { const w = priceOptions({ phone: '972500001234', setup: S.draft.setup, img: false }, 132, { calls: 3, hostesses: Number(hs[1]) }), r = w.options.find(o => o.key === w.recommended);
    await p.click('#qHost .opt[data-h="' + hs[1] + '"]'); await p.waitForFunction(t => document.getElementById('bGo').textContent.indexOf(t) >= 0, r.sum.toLocaleString('he-IL'));
    ok((await nm()) === r.name + ' · ₪' + r.sum.toLocaleString('he-IL'), 'a hostess changes the package and the total (real prices)', await nm());
    await shot(p, '4b-checkout-hostess-390-light');
    await p.click('#qHost .opt[data-h="0"]'); await p.waitForFunction(() => document.querySelector('#qHost .opt[data-h="0"]').getAttribute('aria-pressed') === 'true'); }
  else ok(true, 'no hostess choice in the price list for this size (nothing shown)');
  ok(await p.isVisible('#designCard'), 'no invitation uploaded → the design offer shows');
  await p.check('#fDesign'); const wd = priceOptions({ phone: '972500001234', setup: S.draft.setup, img: false }, 132, { calls: 3, design: true }), rd = wd.options.find(o => o.key === wd.recommended);
  await p.waitForFunction(t => document.getElementById('bGo').textContent.indexOf(t) >= 0, rd.sum.toLocaleString('he-IL')).catch(() => {});
  ok((await p.textContent('#bGo')).includes(rd.sum.toLocaleString('he-IL')), 'the design add-on adds its real price', await p.textContent('#bGo'));
  await p.uncheck('#fDesign'); await p.waitForTimeout(300);
  /* a payment page that does not open: quiet words + WhatsApp */
  await p.check('#fTerms'); S.payDown = true; await p.click('#bGo'); await p.waitForFunction(() => /וואטסאפ/.test(document.getElementById('m4').textContent));
  ok(!ERR_WORDS.test(await p.textContent('#m4')) && (await p.getAttribute('#m4 a', 'href')).includes('wa.me/972559504499'), 'no payment page → plain words and a WhatsApp link to the client number');
  S.payDown = false; const final = await p.textContent('#bGo'); await p.click('#bGo'); await p.waitForURL(/paid=1/, { waitUntil: 'commit' });
  ok(S.paid && S.paid.consent === true && final.includes(S.paid.sum.toLocaleString('he-IL')), 'the button goes to the payment page with the sum it showed', final + ' / ' + JSON.stringify(S.paid));
  const leaked = S.seen.filter(x => /\?|#/.test(x.url.replace(base, '')) );
  ok(!leaked.length, 'no draft data in any address', leaked.map(x => x.url).join(' '));
  ok(!p.errs.length, 'no script errors (phone journey)', p.errs.join(' | '));
  await p.context().close();
}

/* ── a returning phone lands back in her draft; delete; above 910; an uploaded invitation hides the design offer ── */
{
  const S = store(); S.draft = { setup: { occasion: 'wedding', name1: 'דנה', name2: 'יואב', event_date: '2027-06-10', venue_name: 'אולם בדיקה' }, img: true, phone: '972500001234' };
  S.rows = Array.from({ length: 105 }, (_, i) => ({ name: 'אורח בדיקה ' + (i + 1), phone: '052' + String(3000000 + i), count: 2 }));
  const p = await open(1440, 900, 'light', S, 'drf.fixture');
  ok(await visible(p) === 'v3' && /הקלדתם 105 רשומות/.test(await bodyText(p)), 'a saved session opens her own list');
  await shot(p, '3-list-1440-light'); await design(p, 'list 1440');
  await p.click('#bPay'); await p.waitForSelector('#coBody:not([hidden])');
  ok(/החבילה שמתאימה ל-105 רשומות/.test(await bodyText(p)) && /חבילה של 100 רשומות/.test(await bodyText(p)), '105 typed buys the 100 package', await p.textContent('#coSub'));
  ok(/נשארו לכם 5 רשומות/.test(await p.textContent('#freeTxt')), 'the free records left are shown', await p.textContent('#freeTxt'));
  ok(!(await p.isVisible('#designCard')), 'an uploaded invitation → no design offer');
  await shot(p, '4-checkout-1440-light'); await design(p, 'checkout 1440');
  await p.click('#bBack');
  const big = Array.from({ length: 820 }, (_, i) => 'גדול בדיקה ' + i + ',054' + String(4000000 + i)).join('\n');
  await p.evaluate(t => { const e = new Event('paste', { bubbles: true, cancelable: true }); e.clipboardData = { getData: () => t }; document.getElementById('aName').dispatchEvent(e); }, big);
  await p.waitForSelector('#vHelp:not([hidden])');
  ok(/וואטסאפ/.test(await bodyText(p)) && !ERR_WORDS.test(await bodyText(p)) && (await p.getAttribute('#helpA', 'href')).includes('wa.me/972559504499'), 'above 910 rows → a quiet WhatsApp handoff');
  await shot(p, '5-handoff-1440-light');
  await p.click('#helpBack'); await p.click('#bDel'); await p.click('#bDelYes'); await p.waitForSelector('#v2:not([hidden])');
  ok(S.draft === null && S.rows.length === 0, 'the delete button removes the draft');
  ok(!p.errs.length, 'no script errors (desktop)', p.errs.join(' | '));
  await p.context().close();
}

/* ── dark theme + the server is down ── */
{
  const S = store(); S.draft = { setup: { occasion: 'wedding', name1: 'דנה', name2: 'יואב' }, img: false, phone: '972500001234' };
  S.rows = Array.from({ length: 12 }, (_, i) => ({ name: 'אורח בדיקה ' + (i + 1), phone: '052' + String(3000000 + i), count: 2 }));
  const p = await open(390, 844, 'dark', S, 'drf.fixture');
  const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(/rgb\(15, 22, 19\)/.test(bg), 'dark theme follows the device', bg);
  await shot(p, '3-list-390-dark');
  await p.click('#bPay'); await p.waitForSelector('#coBody:not([hidden])'); await shot(p, '4-checkout-390-dark');
  const contrast = await p.evaluate(() => { const lum = c => { const m = c.match(/[\d.]+/g).map(Number).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
    const el = document.getElementById('bestNm'), card = el.closest('.card'); const a = lum(getComputedStyle(el).color), b2 = lum(getComputedStyle(card).backgroundColor); return (Math.max(a, b2) + 0.05) / (Math.min(a, b2) + 0.05); });
  ok(contrast >= 4.5, 'dark: text contrast ≥ 4.5', contrast.toFixed(1));
  await p.context().close();
  const S2 = store(); S2.down = true; const p2 = await open(390, 844, 'light', S2);
  await p2.fill('#fName', 'דנה בדיקה'); await p2.fill('#fPhone', '0500001234'); await p2.click('#bSend'); await p2.waitForFunction(() => /וואטסאפ/.test(document.getElementById('m1').textContent));
  ok(!ERR_WORDS.test(await bodyText(p2)) && (await p2.getAttribute('#m1 a', 'href')).includes('wa.me/972559504499'), 'the flow switched off / server down → plain words and a WhatsApp link');
  await shot(p2, '1-signin-down-390-light');
  ok(!p2.errs.length, 'no script errors (down)', p2.errs.join(' | '));
  await p2.context().close();
}
/* ── the flow switched off (production today): the page opens on the quiet WhatsApp handoff, no form ── */
{
  const S = store(); S.off = true; const p = await open(390, 844, 'light', S);
  ok(await visible(p) === 'vHelp', 'switched off: the page opens on the WhatsApp handoff', await visible(p));
  ok(!ERR_WORDS.test(await bodyText(p)) && (await p.getAttribute('#helpA', 'href')).includes('wa.me/972559504499') && !(await p.isVisible('#helpBack')) && !(await p.isVisible('#fPhone')), 'switched off: plain words, the WhatsApp link, no form');
  ok(S.seen.length === 1 && !S.seen.some(x => x.op === 'otp'), 'switched off: one request, no code asked', S.seen.map(x => x.op).join(','));
  await shot(p, '0-switched-off-390-light'); await p.context().close();
}
/* ── the setup step after the payment (upload.html): the draft's details fill the empty fields only ── */
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' }); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.route(/^https?:\/\/fonts\.(googleapis|gstatic)\.com\//, r => r.abort());
  let asked = null;
  await p.route(/\/api\//, async route => { const u = new URL(route.request().url());
    if (/\/api\/draft\/prefill$/.test(u.pathname)) { asked = JSON.parse(route.request().postData()); await new Promise(r => setTimeout(r, 900)); return route.fulfill({ json: { ok: true, setup: { occasion: 'wedding', name1: 'דנה', name2: 'יואב', event_date: '2027-06-10', venue_name: 'אולם בדיקה' }, image: true } }); }
    return route.fulfill({ json: { ok: true } }); });
  await p.route(/\/img\//, r => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') }));
  const T = 'cccccccc-0000-4000-8000-00000000d7af';
  await p.goto(base + '/upload.html?t=' + T, { waitUntil: 'domcontentloaded' });
  await p.evaluate(() => { const el = document.getElementById('f-name1'); el.value = 'נכתב ביד'; });
  await p.waitForFunction(() => document.getElementById('f-venue').value !== '', null, { timeout: 8000 }).catch(() => {});
  const v = await p.evaluate(() => ({ n1: document.getElementById('f-name1').value, n2: document.getElementById('f-name2').value, venue: document.getElementById('f-venue').value, date: document.getElementById('f-edate').value, chip: !document.getElementById('imgChip').hidden, thumb: document.getElementById('imgThumb').getAttribute('src') }));
  ok(asked && asked.token === T && Object.keys(asked).length === 1, 'setup step: the prefill is asked by the event token only');
  ok(v.venue === 'אולם בדיקה' && v.n2 === 'יואב' && v.date === '2027-06-10', 'setup step: empty fields are filled from the draft', JSON.stringify(v));
  ok(v.n1 === 'נכתב ביד', 'setup step: a field already filled is not replaced', v.n1);
  ok(v.chip && /\/img\//.test(v.thumb || ''), 'setup step: the invitation from the draft shows as uploaded', v.thumb);
  ok(!errs.length, 'setup step: no script errors', errs.join(' | '));
  await ctx.close();
}
await b.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
