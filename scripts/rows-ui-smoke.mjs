// node scripts/rows-ui-smoke.mjs [shots-dir] [--baseline out.json]
// next/clients.html + next/leads.html (+ the inbox deep link) in a real browser with every /api/ call stubbed here.
// Checks (28/11 Richard: the ops-center row style on לקוחות and לידים; a row opens "דשבורד" / "ניהול לקוח";
// the chat bubble opens the inbox on that person; the manage popup redesigned with every old control kept):
//   rows render, search filters, demo events stay hidden, chooser has both buttons, "ניהול לקוח" opens the popup,
//   the popup still carries every control the old one had (compared with a baseline captured from the old page),
//   chat href = inbox.html#p=<972…>, tel: link, no horizontal scroll, radius ≤ 8px, light + dark, 1440 + 390.
// --baseline: open the popup the way the OLD page did (button[data-act=manage]) and write its control inventory.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const args = process.argv.slice(2);
const bi = args.indexOf('--baseline'); const baselineOut = bi > -1 ? args[bi + 1] : '';
const shots = args.find((a, i) => !a.startsWith('--') && (bi < 0 || i !== bi + 1)) || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const BASE_FILE = path.join(root, 'scripts/fixtures-rows-popup-baseline.json');
const PW = [path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs')].find(p => fs.existsSync(p));
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };

/* ── fixtures ── */
const day = (d) => new Date(Date.now() + 2 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const T = (i) => (String(i).padStart(2, '0') + 'ab').repeat(4) + 'c0ffee00c0ffee00c0ffee00c0ffee00'.slice(0, 24);
const EVENTS = [
  { token: T(1), client: 'דנה ואבי <b>x</b>', name: 'החתונה של דנה ואבי', occasion: 'חתונה', date: day(12), sum: 379, paid_at: '2026-11-20', paid_ts: '2026-11-20T10:00:00Z', phone: '0521234567', plan: 'פרו', tier: '300', file_uploaded: true, guests: 448, confirmed: 289, declined: 40, undecided: 10, pending: 109 },
  { token: T(2), client: 'משפחת כהן', name: 'בר המצווה של יונתן', occasion: 'בר מצווה', date: day(3), sum: 249, paid_at: '2026-11-21', paid_ts: '2026-11-21T10:00:00Z', phone: '972541112233', plan: 'בסיס', tier: '150', file_uploaded: true, guests: 140, confirmed: 30, declined: 5, undecided: 0, pending: 105 },
  { token: T(3), client: 'רותם לוי', name: 'ברית', occasion: 'ברית', date: day(25), sum: 199, paid_at: '2026-11-22', paid_ts: '2026-11-22T10:00:00Z', phone: '0509998877', plan: 'בסיס', tier: '100', file_uploaded: false, guests: 0, confirmed: 0, declined: 0, undecided: 0, pending: 0 },
  { token: T(4), client: 'דמו ישראלי', name: 'אירוע דמו', occasion: 'חתונה', date: day(30), sum: 0, paid_at: '2026-11-23', paid_ts: '2026-11-23T10:00:00Z', phone: '0500000000', plan: 'פרו', tier: '300', file_uploaded: true, guests: 10, confirmed: 2, declined: 0, undecided: 0, pending: 8 },
  { token: T(5), client: 'שיר ועומר', name: 'חתונה', occasion: 'חתונה', date: day(40), sum: 459, paid_at: '2026-11-24', paid_ts: '2026-11-24T10:00:00Z', phone: '0527776655', plan: 'פרימיום', tier: '500', file_uploaded: true, guests: 500, confirmed: 120, declined: 30, undecided: 5, pending: 345 },
  { token: T(6), client: 'אירוע שעבר', name: 'חינה', occasion: 'חינה', date: day(-10), sum: 199, paid_at: '2026-10-01', paid_ts: '2026-10-01T10:00:00Z', phone: '0525550000', plan: 'בסיס', tier: '100', file_uploaded: true, guests: 90, confirmed: 70, declined: 10, undecided: 0, pending: 10 },
];
const FLAGS = {
  [T(1)]: { active: true, sent: true, video: true, addon: 50, calls: true },
  [T(2)]: { active: true, hold: true, hold_till: day(5) },
  [T(3)]: { active: true },
  [T(5)]: { active: true, sending: true, extrasend: true, client_stop: { mode: 'postpone', new_date: day(60), notice: { label_he: 'הודעה לאורחים מתוזמנת', status: 'scheduled', final: false } } },
};
const SUBS = [{ token: 'sub0000000000000000000000000001', parent: T(1), name: 'שבת חתן', kind: 'shabbat', kind_he: 'שבת חתן', template: 'shabbat_1' }];
const FEEDBACK = [{ token: T(1), who: 1, nps: 9, exp: 10, note: 'היה מעולה', at: '2026-11-25T10:00:00Z' }];
const REFS = { ok: true, refs: [], records: [{ id: 'r1', friend_token: T(1), referrer_name: 'מיכל', path: 'discount', discount_given: 76, status: 'pending' }], claims: [], ledgers: {}, pending_line: '' };
const LEADS = [
  { phone: '972521111111', name: 'דנה לוי', occasion: 'חתונה', guests: '200', stage: 'הגיע לתשלום', source: 'fb / paid / AS04', sourceKind: 'מטא', plan: 'עד 300', date: '2026-11-20', firstAt: '2026-11-19', seen: 3, status: 'שיחה חוזרת', group: 'חם', owner: 'שלו', followup: day(0), notes: [{ at: '2026-11-20T10:00:00Z', text: 'לחזור אחרי 18:00' }], won: false, token: '', eventDate: '' },
  { phone: '972522222222', name: 'יוסי כהן', occasion: 'בר מצווה', guests: '120', stage: 'שלח טופס', source: 'google / cpc', sourceKind: 'גוגל', plan: 'עד 150', date: '2026-11-21', firstAt: '2026-11-21', seen: 1, status: 'חדש', followup: '', notes: [], won: false, token: '', eventDate: '' },
  { phone: '972523333333', name: 'מיכל אברהם', occasion: 'חינה', guests: '80', stage: 'שילם', source: 'referral:a1b2c3d4', sourceKind: 'הפניה', plan: 'עד 100', date: '2026-11-05', firstAt: '2026-11-05', seen: 2, status: 'סגר', group: 'פעילים', followup: '', notes: [], won: true, token: T(3), eventDate: day(25) },
  { phone: '972524444444', name: '', occasion: 'ברית', guests: '60', stage: 'התחיל טופס', source: '', sourceKind: 'ישיר', plan: '', date: '2026-11-08', firstAt: '2026-11-08', seen: 1, status: 'לא ענה', followup: day(2), notes: [{ at: '2026-11-08T15:40:00Z', text: 'לא ענתה, לנסות שוב' }], won: false, token: '', eventDate: '' },
];
const calls = [];
const SB = JSON.parse(fs.readFileSync(path.join(root, 'send-board.fixture.json'), 'utf8'));
function answer(p, b) {
  const name = p.split('?')[0].replace(/^\/api\//, '');
  calls.push({ name, b });
  if (name === 'status') {
    if (b && b.view === 'biz') return { events: EVENTS, subevents: SUBS, funnel: {} };
    if (b && b.view === 'dashboard') return { guests: [{ status: 'confirmed', party: 2 }, { status: 'declined' }, { status: 'pending' }], sends: [{ key: 'invite', label: 'הזמנה', date: day(-6), status: 'sent', sent_n: 448, stats: { answered: 329, confirmed: 289, declined: 40 } }, { key: 'reminder', label: 'תזכורת', date: day(-2), status: 'sent', sent_n: 119, stats: { answered: 60, confirmed: 41, declined: 9 } }, { key: 'calls', label: 'סבב שיחות', date: day(3), status: 'running', stats: { dialed: 58, answered: 31 } }, { key: 'event_day', label: 'יום האירוע', date: day(12), status: 'scheduled' }, { key: 'day_after', label: 'הודעת תודה', date: day(13), status: 'scheduled' }] };
  }
  if (name === 'client-flags') return { flags: FLAGS };
  if (name === 'feedback-list') return { feedback: FEEDBACK };
  if (name === 'referrals') return REFS;
  if (name === 'partner/list') return { ok: true, partners: [] };
  if (name === 'design-list') return { ok: true, designs: [] };
  if (name === 'client-contact') return { ok: true, email: 'dana@example.com' };
  if (name === 'client-pin') return { ok: true, pin: '4821' };
  if (name === 'invite-style') return { ok: true, styles: [{ key: 'classic', he: 'קלאסי', ready: true }, { key: 'warm', he: 'חם', ready: true }], style: 'classic', sent: false };
  if (name === 'send-board') { const ev = SB.events.find(e => e.types && e.types.length); return { ...SB, fixture: undefined, events: [{ ...ev, token: T(1), short: T(1).slice(0, 8) }] }; }   /* the popup reads the shared board and keeps its own event */
  if (name === 'leads') return { ok: true, leads: LEADS, sheetOk: true };
  if (name === 'inbox') return { ok: true, conversations: [{ phone: '972541112233', name: 'משפחת כהן', last_ts: Date.now() - 3600e3, last_text: 'תודה!', last_dir: 'in' }], messages: [{ ts: Date.now() - 3600e3, dir: 'in', text: 'תודה!' }], counts: {} };
  if (name === 'callers') return { ok: true, owners: {}, callers: [] };
  if (name === 'auth/me') return { ok: false };
  return { ok: true };
}

let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
const blocked = [];
async function open(url, viewport, scheme) {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) { if (!/fonts\.g/.test(u.host)) blocked.push(u.host + u.pathname); return route.abort(); }
    const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' }, body: JSON.stringify(o) });
    if (rq.method() === 'OPTIONS') return json({});
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/admin/home') return json({ results: (b.calls || []).map(c => ({ s: 200, t: JSON.stringify(answer(c.p, c.b)) })) });
    return json(answer(u.pathname + u.search, b));
  });
  await page.goto(base + url);
  return { cx, page, errs };
}
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const maxRadius = (page, sel) => page.evaluate((sel) => { let m = 0, who = ''; document.querySelectorAll(sel).forEach(r => { [r, ...r.querySelectorAll('*')].forEach(el => { const cs = getComputedStyle(el); if (cs.display === 'none') return; const v = parseFloat(cs.borderTopLeftRadius) || 0; const isCircle = el.offsetWidth && v >= el.offsetWidth / 2 && el.offsetWidth === el.offsetHeight && el.offsetWidth <= 12; if (v > m && !isCircle) { m = v; who = el.tagName + '.' + el.className; } }); }); return [m, who]; }, sel);
/* the popup's controls: what each one is wired to (the old page's handlers key on these attributes) */
const inventory = (page) => page.evaluate(() => {
  const p = document.querySelector('#pop .pop'); if (!p) return null;
  const out = [];
  p.querySelectorAll('[data-act],[data-ops],[data-pin],[data-phone],[data-mail],[data-ract],[data-img],[data-move]').forEach(el => {
    for (const a of ['act', 'ops', 'pin', 'phone', 'mail', 'ract', 'img', 'move']) if (el.dataset[a] !== undefined) out.push(a + '=' + el.dataset[a]);
  });
  p.querySelectorAll('a[href]').forEach(a => out.push('href=' + a.getAttribute('href')));
  ['popPin', 'popPinV', 'popPhone', 'popMail', 'popMailS', 'popSum', 'popOps', 'opsEdit', 'popStyle', 'popStyleNote', 'popSb'].forEach(id => { if (document.getElementById(id)) out.push('id=' + id); });
  return [...new Set(out)].sort();
});

/* ════ baseline mode: the OLD page's popup ════ */
if (baselineOut) {
  const { page, cx } = await open(process.env.OLD_PAGE || '/next/clients.html', { width: 1440, height: 900 }, 'light');
  await page.waitForSelector('[data-act=manage]');
  await page.evaluate(() => { [...document.querySelectorAll('.card[data-t]')].find(c => c.textContent.includes('דנה ואבי')).querySelector('[data-act=manage]').click(); });
  await page.waitForSelector('#pop .pop'); await page.waitForTimeout(1500);
  const inv = await inventory(page);
  fs.writeFileSync(baselineOut, JSON.stringify(inv, null, 1));
  console.log('baseline: ' + inv.length + ' controls → ' + baselineOut);
  if (shots) await page.screenshot({ path: path.join(shots, 'old-popup-1440.png') });
  await cx.close(); await browser.close(); server.close(); process.exit(0);
}
const BASE = JSON.parse(fs.readFileSync(BASE_FILE, 'utf8'));

/* ════ clients ════ */
for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + 'x' + vh + '-' + scheme;
  console.log('\nלקוחות ' + tag);
  const { page, cx, errs } = await open('/next/clients.html', { width: vw, height: vh }, scheme);
  await page.waitForSelector('#list .cr[data-t]');
  await page.waitForTimeout(500);
  const rows = await page.$$eval('#list .cr[data-t]', rs => rs.map(r => r.textContent));
  ok(rows.length === 3, 'rows render: 3 current events (past, held and demo hidden by the page rule)', rows.length);
  ok(!rows.some(t => t.includes('דמו')), 'the demo event is not listed');
  ok(await page.$eval('html', h => h.getAttribute('data-theme') === 'dark') === (scheme === 'dark'), 'theme is ' + scheme);
  const r1 = await page.$('#list .cr[data-t="' + EVENTS[0].token + '"]');
  const txt = await r1.textContent();
  ok(txt.includes('289') && txt.includes('448'), 'confirmations 289 / 448 in the row');
  ok(await r1.$('.cr-m i') !== null, 'progress meter in the row');
  ok(!(await page.content()).includes('<b>x</b>'), 'client name is escaped');
  const chat = await r1.$eval('a[data-chat]', a => a.getAttribute('href'));
  ok(chat === 'inbox.html#p=972521234567', 'chat bubble → inbox with the phone', chat);
  ok(await r1.$eval('a[href^="tel:"]', a => a.getAttribute('href')) === 'tel:+972521234567', 'phone icon is a tel: link');
  await page.click('#fPast'); await page.waitForTimeout(100);
  const pills = await page.$$eval('#list .cr[data-t] .c-st .cr-b', bs => bs.map(b => b.textContent.trim()));
  ok(pills.length === 5 && pills.some(p => /נדחה עד|מוחזק/.test(p)) && pills.includes('עבר') && pills.includes('הזמנות יצאו') && pills.includes('הלקוח עצר'), '"הצג אירועים שעברו" brings back past + held, each with its pill', pills.join(' | '));
  await page.click('#fPast'); await page.waitForTimeout(100);
  ok(await page.$('#list .cr.sub') !== null, 'the linked sub-event keeps its row');
  ok(await noHScroll(page), 'no horizontal scroll');
  const [rad, who] = await maxRadius(page, '#list');
  ok(rad <= 8, 'radius ≤ 8px in the list', rad + 'px ' + who);
  if (shots) await page.screenshot({ path: path.join(shots, 'clients-' + tag + '.png'), fullPage: vw < 600 });
  // search
  await page.fill('#q', 'כהן'); await page.waitForTimeout(100);
  const after = await page.$$eval('#list .cr[data-t]', rs => rs.length);
  ok(after === 1, 'search "כהן" leaves 1 row', after);
  await page.fill('#q', 'דמו'); await page.waitForTimeout(100);
  ok(await page.$$eval('#list .cr[data-t]', rs => rs.length) === 1, 'search still finds the demo event');
  await page.fill('#q', ''); await page.waitForTimeout(100);
  // chat icon click must not open the chooser
  await page.evaluate(() => { const a = document.querySelector('#list .cr a[data-chat]'); a.addEventListener('click', e => e.preventDefault(), { once: true }); a.click(); });
  ok(!(await page.$('#crMenu:not([hidden])')), 'chat icon does not open the chooser');
  // chooser
  await page.click('#list .cr[data-t="' + EVENTS[0].token + '"] .c-n');
  await page.waitForSelector('#crMenu:not([hidden])');
  const dash = await page.$eval('#crMenu [data-cr=dash]', a => a.getAttribute('href'));
  ok(dash === '/dashboard.html?t=' + EVENTS[0].token, 'chooser: דשבורד → the client board', dash);
  ok((await page.$eval('#crMenu', m => m.textContent)).includes('ניהול לקוח'), 'chooser: ניהול לקוח button');
  ok(await noHScroll(page), 'no horizontal scroll with the chooser open');
  await page.waitForTimeout(250);
  if (shots) await page.screenshot({ path: path.join(shots, 'clients-chooser-' + tag + '.png') });
  await page.click('#crMenu [data-cr=manage]');
  await page.waitForSelector('#pop .pop'); await page.waitForTimeout(700);
  ok(await page.$eval('#pop .pop', p => p.dataset.t) === EVENTS[0].token, 'ניהול לקוח opens the manage popup for that client');
  ok(!(await page.$('#crMenu:not([hidden])')), 'chooser closes');
  const inv = await inventory(page);
  const missing = BASE.filter(x => !inv.includes(x));
  ok(!missing.length, 'every control of the old popup is present (' + BASE.length + ')', missing.join(', '));
  ok((await page.$eval('#popSum', b => b.textContent)).includes('מגיעים'), 'event state loaded into #popSum');
  ok((await page.$eval('#popMail', i => i.value)) === 'dana@example.com', 'email loaded into #popMail');
  const cats = await page.$$eval('#pop [data-mgcat]', bs => bs.map(b => b.textContent.trim()));
  ok(cats.length >= 5, 'category navigation: ' + cats.join(' · '));
  const emoji = await page.$eval('#pop .pop', p => /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(p.innerText));
  ok(!emoji, 'no emoji icons in the popup');
  for (const cat of ['details', 'state', 'invite', 'links', 'addons', 'actions']) {
    const b = await page.$('#pop [data-mgcat="' + cat + '"]'); if (!b) { ok(false, 'category ' + cat + ' exists'); continue; }
    await b.click(); await page.waitForTimeout(cat === 'state' ? 400 : 150);
    ok(await page.$eval('#pop [data-mgp="' + cat + '"]', p => !p.hidden) && await page.$$eval('#pop [data-mgp]:not([hidden])', ps => ps.length) === 1, cat + ': only its panel shows');
    ok(await noHScroll(page), cat + ': no horizontal page scroll');
    const ov = await page.evaluate(() => { const m = document.querySelector('#pop .mg-main'), r = m.getBoundingClientRect(); const bad = [...m.querySelectorAll('*')].filter(el => { if (!el.offsetParent) return false; const q = el.getBoundingClientRect(); return q.width && (q.left < r.left - 1 || q.right > r.right + 1); }).map(el => el.tagName + '.' + el.className); return { sw: m.scrollWidth <= m.clientWidth + 1, bad: bad.slice(0, 3) }; });
    ok(ov.sw && !ov.bad.length, cat + ': nothing sticks out sideways', ov.bad.join(', '));
    const [prad, pwho] = await maxRadius(page, '#pop');
    ok(prad <= 8, cat + ': radius ≤ 8px', prad + 'px ' + pwho);
    const min = vw < 600 ? 44 : 36;
    const small = await page.evaluate((min) => [...document.querySelectorAll('#pop .mg-main button, #pop .mg-main a.mg-btn, #pop .mg-main label.mg-btn, #pop .mg-main select.mg-in, #pop .mg-main input.mg-in')].filter(b => b.offsetParent && !b.closest('.opsEdit') && !b.closest('#popSb') && !b.closest('#popSum') && b.getBoundingClientRect().height < min).map(b => (b.textContent || b.id).trim().slice(0, 20)), min);
    ok(!small.length, cat + ': targets ≥ ' + min + 'px', small.join(', '));
    if (shots) await page.screenshot({ path: path.join(shots, 'popup-' + cat + '-' + tag + '.png') });
  }
  ok((await page.$eval('#popSum', b => b.textContent)).includes('סבב שיחות') && (await page.$eval('#popSb', b => b.textContent)).length > 40, 'state: sends table + send board filled');
  // the old handlers still fire: a click on "שלח קישור ללוח" posts client-link for this token
  page.once('dialog', d => d.accept());
  await page.click('#pop [data-mgcat="links"]');
  const before = calls.length;
  await page.click('#pop [data-act="link-dashboard"]'); await page.waitForTimeout(400);
  const hit = calls.slice(before).find(c => c.name === 'client-link');
  ok(hit && hit.b.token === EVENTS[0].token && hit.b.kind === 'dashboard', 'שלח קישור ללוח → client-link (same handler)');
  ok(await page.$eval('#pop [data-mgp="links"]', p => !p.hidden), 'the redraw after an action keeps the chosen category');
  await page.click('#pop [data-mgcat="details"]');
  await page.click('#pop [data-pin="toggle"]'); await page.waitForTimeout(300);
  ok((await page.$eval('#popPinV', v => v.textContent)).includes('4821'), 'הצג shows the entry code (same handler)');
  await page.click('#pop .mg-x'); await page.waitForTimeout(100);
  ok(!(await page.$('#pop')), 'close button closes the popup');
  // a client who stopped: the conditional buttons of the old popup (ביטול ההודעה לאורחים / שחרור עצירת לקוח) are there
  await page.click('#list .cr[data-t="' + EVENTS[4].token + '"] .c-n'); await page.waitForSelector('#crMenu:not([hidden])');
  await page.click('#crMenu [data-cr=manage]'); await page.waitForSelector('#pop .pop'); await page.waitForTimeout(300);
  ok(await page.$('#pop [data-act="notice-cancel"]') && await page.$('#pop [data-act="client-stop-lift"]') && !(await page.$('#pop [data-act="freeze"]')), 'client stop: notice-cancel + client-stop-lift instead of freeze');
  ok(await page.$eval('#pop [data-mgp="details"]', p => !p.hidden), 'a new client opens on פרטים');
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  ok(!(await page.$('#pop')), 'Escape closes the popup');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}

/* ════ leads ════ */
for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + 'x' + vh + '-' + scheme;
  console.log('\nלידים ' + tag);
  const { page, cx, errs } = await open('/next/leads.html', { width: vw, height: vh }, scheme);
  await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(300);
  const n0 = await page.$$eval('#rows .lead[data-p]', r => r.length);
  ok(n0 === 4, 'lead rows render', n0);
  const r = await page.$('#rows .lead[data-p="972521111111"]');
  ok(await r.$eval('a[data-chat]', a => a.getAttribute('href')) === 'inbox.html#p=972521111111', 'chat bubble → inbox with the phone');
  ok(await r.$eval('a[href^="tel:"]', a => a.getAttribute('href')) === 'tel:+972521111111', 'phone icon is a tel: link');
  ok(await r.$('a[href^="https://wa.me/972521111111"]') !== null, 'the WhatsApp action is still there');
  ok(await r.$('select.st') !== null && await r.$('select.ow') !== null && await r.$('input.fu') !== null, 'status / owner / follow-up controls kept');
  ok(await noHScroll(page), 'no horizontal scroll');
  const [rad, who] = await maxRadius(page, '#rows');
  ok(rad <= 8, 'radius ≤ 8px in the list', rad + 'px ' + who);
  if (shots) await page.screenshot({ path: path.join(shots, 'leads-' + tag + '.png'), fullPage: vw < 600 });
  await page.fill('#q', 'יוסי'); await page.waitForTimeout(100);
  ok(await page.$$eval('#rows .lead[data-p]', r => r.length) === 1, 'search "יוסי" leaves 1 row');
  await page.fill('#q', ''); await page.waitForTimeout(100);
  await page.click('#rows .lead[data-p="972521111111"] .acts [data-tog]'); await page.waitForTimeout(150);
  ok(await page.$eval('#more-972521111111', m => m.classList.contains('on')), 'notes drawer still opens');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}

/* ════ in-between widths: every cell stays inside its list (no clipped columns) ════ */
for (const [vw, vh] of [[768, 1024], [1024, 768], [1100, 800], [820, 1180], [601, 900]]) {
  console.log('\nרוחב ' + vw);
  for (const [url, rowSel, listSel] of [['/next/clients.html', '#list .cr', '#list .cr-list'], ['/next/leads.html', '#rows .lead', '#rows']]) {
    const { page, cx, errs } = await open(url, { width: vw, height: vh }, 'light');
    await page.waitForSelector(rowSel); await page.waitForTimeout(400);
    const out = await page.evaluate(([rowSel, listSel]) => { const L = document.querySelector(listSel).getBoundingClientRect(); const bad = []; document.querySelectorAll(rowSel).forEach(r => [...r.children].forEach(c => { if (!c.offsetParent) return; const q = c.getBoundingClientRect(); if (q.width && (q.left < L.left - 1 || q.right > L.right + 1)) bad.push(c.className + ' ' + Math.round(q.left) + '..' + Math.round(q.right)); })); return bad; }, [rowSel, listSel]);
    ok(!out.length, url.split('/').pop() + ' ' + vw + 'px: every cell inside the list', out.slice(0, 3).join(' | '));
    ok(await noHScroll(page), url.split('/').pop() + ' ' + vw + 'px: no horizontal scroll');
    if (shots && (vw === 768 || vw === 1024)) await page.screenshot({ path: path.join(shots, url.split('/').pop().replace('.html', '') + '-' + vw + 'x' + vh + '-light.png') });
    ok(!errs.length, 'no page errors', errs.join(' | '));
    await cx.close();
  }
}

/* ════ inbox deep link ════ */
{
  console.log('\nאינבוקס');
  const { page, cx, errs } = await open('/next/inbox.html#p=972541112233', { width: 1440, height: 900 }, 'light');
  await page.waitForTimeout(1500);
  const asked = calls.filter(c => c.name === 'inbox' && c.b && c.b.phone).map(c => c.b.phone);
  ok(asked.includes('972541112233'), 'inbox.html#p=… asks for that conversation', asked.join(','));
  ok(await page.$eval('#composer', c => !c.hidden), 'the conversation pane is open');
  ok((await page.$eval('#pPhone', e => e.textContent)).replace(/\D/g, '').endsWith('541112233'), 'header shows the phone');
  if (shots) await page.screenshot({ path: path.join(shots, 'inbox-deeplink-1440.png') });
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}
{
  const { page, cx, errs } = await open('/next/inbox.html#p=0507654321', { width: 390, height: 844 }, 'dark');
  await page.waitForTimeout(1500);
  ok(calls.some(c => c.name === 'inbox' && c.b && c.b.phone === '972507654321'), 'a phone that is not in the list (05… form) still opens, as 972…');
  ok(await page.$eval('#composer', c => !c.hidden) && (await page.$eval('#pPhone', e => e.textContent)).replace(/\D/g, '').endsWith('507654321'), 'its header shows the number (name: לא מזוהה until the list knows it)');
  if (shots) await page.screenshot({ path: path.join(shots, 'inbox-deeplink-unknown-390-dark.png') });
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}


await browser.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed' + (blocked.length ? ' · blocked: ' + [...new Set(blocked)].slice(0, 5).join(', ') : ''));
process.exit(fail ? 1 : 0);
