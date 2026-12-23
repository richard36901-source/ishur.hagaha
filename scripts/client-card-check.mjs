// node scripts/client-card-check.mjs [shots-dir]
// 22/12 Richard, the client card of next/clients.html in a real browser. Every /api/ call is answered here: nothing is sent,
// no live route is touched, and a request to a route this file does not know FAILS the check.
//   · the card: fixed header + quick actions, the status strip, four tabs (סקירה opens first), one panel at a time
//   · every control of the old seven-category sheet is still in the card, in its new tab, and can be reached
//   · the client card and the lead card (next/leads.html) have the same outer box, margin, radius and header height at 1440x900,
//     and neither page sets those dimensions itself (assets/card-frame.css is the one place)
//   · hostesses: the block in the card, the list of the FREE hostesses only, assign and remove through /api/crew host-assign
//     (never `force`), the row label + bar + "דורש שיבוץ" chip in the list, assignment from the row without opening the card
//   · no route that sends something to a person is called
// All names here are made up. Screenshots carry a TEST label.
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

/* ── fixtures (made-up names only) ── */
const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + d * 864e5));
const dmy = (s) => s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(2, 4);
const T = (i) => (String(i).padStart(2, '0') + 'ab').repeat(4) + 'c0ffee00c0ffee00c0ffee00';
const t8 = (i) => T(i).slice(0, 8);
const EV = (i, client, d, more) => Object.assign({ token: T(i), client, name: 'אירוע בדיקה ' + i, occasion: 'חתונה', date: day(d), sum: 379 + 10 * i, paid_at: '2026-12-0' + (7 - i), phone: '05200000' + String(i).padStart(2, '0'), plan: 'פרו', tier: '300', file_uploaded: true, guests: 4, confirmed: 2, declined: 0 }, more || {});
const EVENTS = [
  EV(1, 'לקוח בדיקה א', 12),   /* 2 ordered, 1 assigned  → "חסרה דיילת", amber */
  EV(2, 'לקוח בדיקה ב', 5, { refunded_ils: 50, refunds: [{ amount_ils: 50, line: 'זיכוי ₪50', reason: 'זיכוי בדיקה' }] }),    /* 1 ordered, 0 assigned, 5 days → red, "· עוד 5 ימים" */
  EV(3, 'לקוח בדיקה ג', 25),   /* no hostess ordered */
  EV(4, 'לקוח בדיקה ד', 30),   /* 1 ordered, 1 assigned → nothing on the row */
  EV(5, 'לקוח בדיקה ה', 0),    /* today, 1 ordered, 0 assigned → an assignment asks first */
  EV(6, 'לקוח בדיקה ו', 40),   /* 1 ordered, nobody free that day */
  EV(7, 'לקוח בדיקה ז', 0, { date: '', sum: '', paid_at: '' }),   /* no event date, nothing paid: last in every date / sum sort */
];
const H = (i) => '9725000001' + String(i).padStart(2, '0');
const STAFF = [1, 2, 3, 4, 5].map(i => ({ phone: H(i), name: 'דיילת בדיקה ' + i }));
const NEED = { [t8(1)]: 2, [t8(2)]: 1, [t8(4)]: 1, [t8(5)]: 1, [t8(6)]: 1 };
const GUESTS = [{ status: 'confirmed', party: 2 }, { status: 'confirmed', party: 1 }, { status: 'pending' }, { status: 'pending', scheduled: true }];
const SENDS = [
  { key: 'std', label: 'Save the Date', date: day(-20), status: 'sent', sent_n: 4 },
  { key: 'invite', label: 'הזמנה', date: day(-6), status: 'sent', sent_n: 4 },
  { key: 'reminder', label: 'תזכורת', date: day(2), status: 'scheduled' },
  { key: 'calls', label: 'סבב שיחות', date: day(4), status: 'scheduled' },
  { key: 'event_day', label: 'יום האירוע', date: day(12), status: 'scheduled' },
  { key: 'day_after', label: 'תודה', date: day(13), status: 'scheduled' },
];
const FIXED = [{ key: 'calls', kind: 'calls', label: 'סבב שיחות AI למתלבטים', n: 2, price: 172, can: true }, { key: 'hostess', kind: 'hostess', label: 'דיילת לאירוע', n: 0, price: null, can: true, hostess: true }];
/* routes that would send something to a person (or dial): none may be called by this check */
const SENDING = /^(client-link|preview-invite|preview-messages|voice-tools|oneoff|inbox-send|grant-addon|admin\/paylink-send|rep-call\/dial|hostess-pay)$/;

function world(opts) {
  const w = { calls: [], unknown: [], assigned: { [t8(1)]: [H(1)], [t8(4)]: [H(3)] }, denied: !!(opts && opts.denied), conflictOnce: {} };
  w.answer = (p, b) => {
    const name = p.split('?')[0].replace(/^\/api\//, '');
    w.calls.push({ name, b });
    if (name === 'status') return b && b.view === 'biz' ? { events: EVENTS, subevents: [], funnel: {} } : { ok: true, invoices: [], guests: GUESTS, sends: SENDS.map(s => Object.assign({}, s)) };
    if (name === 'client-flags') return { flags: Object.fromEntries(EVENTS.map(e => [e.token, { active: true, sent: true }])) };
    if (name === 'journal-hostess') {
      if (w.denied) return { __status: 403, ok: false, error: 'forbidden' };
      return { ok: true, days: [], off: {}, staff: STAFF.map(s => ({ phone: s.phone, name: s.name, g: '', unavail: [] })),
        events: EVENTS.filter(e => NEED[e.token.slice(0, 8)]).map(e => ({ tok8: e.token.slice(0, 8), date: e.date, name: e.name, buyer: e.client, city: 'עיר בדיקה', need: NEED[e.token.slice(0, 8)], state: 'need', assigned: (w.assigned[e.token.slice(0, 8)] || []).slice() })) };
    }
    if (name === 'crew') {
      if (b && b.action === 'read' && b.view === 'team') {
        const date = b.from, shifts = [], avail = {};
        for (const k of Object.keys(w.assigned)) { const ev = EVENTS.find(e => e.token.slice(0, 8) === k); for (const ph of w.assigned[k]) shifts.push({ kind: 'hostess', id: k + ':' + ph, tok8: k, pid: 'h' + ph, date: ev.date }); }
        if (date === day(12)) { shifts.push({ kind: 'hostess', id: 'ffff0000:' + H(4), tok8: 'ffff0000', pid: 'h' + H(4), date }); avail['h' + H(3)] = { [date]: { state: 'off' } }; }   /* H4 on another event, H3 off */
        if (date === day(40)) for (const s of STAFF) avail['h' + s.phone] = { [date]: { state: 'off' } };
        return { ok: true, people: STAFF.map(s => ({ pid: 'h' + s.phone, role: 'hostess', name: s.name, phone: s.phone })).concat([{ pid: 'c972500000999', role: 'caller', name: 'נציג בדיקה', phone: '972500000999' }]), shifts: shifts.filter(s => s.date === date), avail, days: [date] };
      }
      if (b && b.action === 'host-assign') {
        const ph = String(b.pid).slice(1), cur = (w.assigned[b.tok8] || []).slice();
        if (b.on && w.conflictOnce[ph] && !b.force) { delete w.conflictOnce[ph]; return { ok: false, error: 'confirm', conflicts: ['same-day'] }; }
        if (b.on) { if (!cur.includes(ph)) cur.push(ph); } else { const i = cur.indexOf(ph); if (i >= 0) cur.splice(i, 1); }
        w.assigned[b.tok8] = cur; return { ok: true, assigned: cur };
      }
      w.unknown.push('crew:' + (b && b.action)); return { ok: false };
    }
    if (name === 'admin/invoices') return { ok: true, manager: true, owner: true, map: {} };
    if (name === 'admin/std-text') return { ok: false };
    if (name === 'event-wording') return b && b.action ? { ok: false, error: 'not-in-this-check' } : { ok: true, kinds: [{ kind: 'reminder', label: 'תזכורת', on: true, min: 20, max: 900, current: 'house', base: 'hazmana_ishur_v2', cutoff: { open: true, until: '2026-12-24', why: '' } }, { kind: 'thanks', label: 'תודה', on: true, min: 20, max: 900, current: 'house', cutoff: { open: true, until: '', why: '' } }], invite: { status: '', text: '', sent: false, date: '2026-12-16' } };
    if (name === 'staff-push' || name === 'staff-feed') return { ok: true, items: [] };
    if (name === 'feedback-list') return { feedback: [] };
    if (name === 'referrals') return { ok: true, refs: [], records: [], claims: [], ledgers: {}, pending_line: '' };
    if (name === 'partner/list') return { ok: true, partners: [] };
    if (name === 'design-list') return { ok: true, designs: [] };
    if (name === 'client-contact') return { ok: true, email: '' };
    if (name === 'invite-style') return { ok: true, styles: [{ key: 'classic', he: 'קלאסי', ready: true }], style: 'classic', sent: false };
    if (name === 'send-board') return { ok: true, events: [] };
    if (name === 'callers') return { ok: true, owners: {}, callers: [] };
    if (name === 'auth/me') return { ok: false };
    if (name === 'consent-proof') return { ok: true, records: [] };
    if (name === 'rep-call') return { ok: true, can_dial: false };
    if (name === 'special') return b && b.action === 'list' ? { ok: true, items: [{ id: 's1', text: 'הנחיית בדיקה: לשלוח את ההזמנה רק אחרי אישור', status: 'done', by: 'בודק', at: '2026-12-01T10:00:00Z', log: [] }] } : { ok: true };
    if (name === 'admin/action') return b && b.action === 'status' ? { ok: true, role: { lead: true, owner: true }, round: null, pay_wait: false, invoice_number: '', manual_numbers: [] } : { ok: true };
    if (name === 'admin/event-addons') return { ok: true, client: { name: 'לקוח בדיקה', phone_masked: '052-•••-••00', has_phone: true }, package: { tier: 300, plan: 'פרו', sum: '379', at: '2026-12-01' }, items: [], used: { gadd: 0, limit: 10 }, fixed: FIXED, history: [], gate: { ok: true, via: 'text', error: '', he: '', window_open: true }, template: { name: '', approved: false } };
    if (/^(invoice-list|admin\/invoices|std-status|std-image|calls-log|shir-calls|client-pin|event-ops|ops|tech-alerts|team-issues|manual-create|client-file|admin\/home)$/.test(name)) return { ok: true };
    w.unknown.push(name); return { ok: true };
  };
  return w;
}

let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function ctx(viewport, scheme, w) {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', colorScheme: scheme, hasTouch: viewport.width < 600 });
  await cx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const errs = [];
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base && !u.pathname.startsWith('/api/')) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const HD = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, contentType: 'application/json', headers: HD, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/admin/home') return route.fulfill({ status: 200, contentType: 'application/json', headers: HD, body: JSON.stringify({ results: ((b && b.calls) || []).map(c => { const o = w.answer(c.p, c.b), st = (o && o.__status) || 200; if (o) delete o.__status; return { s: st, t: JSON.stringify(o) }; }) }) });
    if (u.pathname === '/api/crm/leads/board') return route.fulfill({ status: 200, contentType: 'application/json', headers: HD, body: JSON.stringify({ ok: true, monday: 'ok', cursor: 1, synced_at: '2026-12-06T08:00:00Z', statuses: ['חדש'], owners: ['בודק'], colors: { status: {}, owner: {} }, items: [LEAD] }) });
    if (u.pathname === '/api/crm/leads/m01') return route.fulfill({ status: 200, contentType: 'application/json', headers: HD, body: JSON.stringify({ ok: true, lead: LEAD, notes: [], activities: [], facts: {} }) });
    if (u.pathname === '/api/auth/config') return route.fulfill({ status: 200, contentType: 'application/json', headers: HD, body: JSON.stringify({ configured: false, enforce: false }) });
    if (/\/next\/leads\.html/.test(rq.headers().referer || '')) return route.fulfill({ status: 200, contentType: 'application/json', headers: HD, body: JSON.stringify({ ok: true, items: [], rows: [], updates: [] }) });
    const o = w.answer(u.pathname + u.search, b), st = (o && o.__status) || 200; if (o) delete o.__status;
    return route.fulfill({ status: st, contentType: 'application/json', headers: HD, body: JSON.stringify(o) });
  });
  const watch = (page) => {
    page.on('pageerror', e => errs.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errs.push('console: ' + m.text()); });
    page.on('dialog', d => { errs.push('native dialog: ' + d.message().slice(0, 60)); d.dismiss().catch(() => {}); });
  };
  return { cx, errs, watch };
}
const LEAD = { id: 'm01', item_id: '01', name: 'ליד בדיקה', phone: '972500000101', event: 'חתונה', guests: 200, visits: 1, status: 'חדש', owner: 'בודק', next: '', notes: '', price: null, group: 'לידים', created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z' };
async function clients(c, w) {
  const page = await c.cx.newPage(); c.watch(page);
  await page.goto(base + '/next/clients.html');
  await page.waitForSelector('#list .cr[data-t]');
  if (!w.denied) await page.waitForFunction(() => window.IshurClientCard && window.IshurClientCard.state() === 'ok' && !!document.querySelector('#list .cr.nh'));
  else await page.waitForFunction(() => window.IshurClientCard && window.IshurClientCard.state() === 'denied');
  await page.waitForTimeout(300);
  return page;
}
const row = (i) => '#list .cr[data-t="' + T(i) + '"]';
/* on screen for a person. A closed <details> keeps layout boxes for its content (content-visibility), so getClientRects() is not enough.
   A native select / date / file input that the page shows through its own control counts when its row is on screen. */
const SEEN = `(e) => { if (!e) return false; const v = (x) => x.checkVisibility({ checkVisibilityCSS: true }) && x.getClientRects().length > 0; if (v(e)) return true; const r = /^(SELECT|INPUT)$/.test(e.tagName) && e.closest('.mg-row'); return !!r && v(r); }`;
const seen = (page, sel) => page.evaluate(([sel, F]) => (0, eval)(F)(document.querySelector(sel)), [sel, SEEN]);
const seenN = (page, sel) => page.evaluate(([sel, F]) => [...document.querySelectorAll(sel)].filter((0, eval)(F)).length, [sel, SEEN]);
const openCard = async (page, i) => { await page.click(row(i) + ' [data-go=manage]'); await page.waitForSelector('#pop .pop.mg'); await page.waitForFunction(() => { const v = document.querySelector('#scNext'); return v && !/טוען/.test(v.textContent); }); await page.waitForTimeout(250); };
const closeCard = async (page) => { if (await page.$('#pop')) { await page.click('#pop .mg-x'); await page.waitForFunction(() => !document.getElementById('pop')); } };
const tab = async (page, k) => { await page.click('#pop [data-mgcat="' + k + '"]'); await page.waitForTimeout(200); };
const dlg = async (page) => { await page.waitForSelector('.ux-dlg.on'); return page.evaluate(() => { const d = [...document.querySelectorAll('.ux-dlg.on')].pop(); return d ? d.textContent : ''; }); };
const dlgBtn = async (page, re) => { const hs = await page.$$('.ux-dlg.on button'); for (const h of hs) { const tx = (await h.textContent()).trim(); if (re.test(tx)) { await h.click(); await page.waitForTimeout(250); return true; } } return false; };
const assigns = (w, from) => w.calls.slice(from).filter(c => c.name === 'crew' && c.b && c.b.action === 'host-assign');
const label = async (page, what) => { await page.evaluate((what) => { let b = document.getElementById('testLabel'); if (!b) { b = document.createElement('div'); b.id = 'testLabel'; b.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;padding:6px 12px;background:#B3261E;color:#fff;font:700 14px/1.2 system-ui;border-radius:0 0 8px 0;pointer-events:none;direction:ltr'; document.body.appendChild(b); } b.textContent = 'TEST · fake data · ' + what; }, what); };
const shot = async (page, name, what) => { if (!shots) return; await label(page, what); await page.screenshot({ path: path.join(shots, name + '-TEST.png') }); await page.evaluate(() => { const b = document.getElementById('testLabel'); if (b) b.remove(); }); };
const rect = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return { x: r.x, y: r.y, w: r.width, h: r.height, radius: c.borderRadius, pad: c.padding }; }, sel);

/* where every control of the old sheet lives now: [what, selector inside the card, tab] */
const MOVED = [
  ['client file link', '#mgFile', 'header'], ['dial link in the header line', '.mg-sub a[data-dial]', 'header'], ['close', '[data-close]', 'header'],
  ['WhatsApp', '#mgWa', 'header'], ['call', '#mgCall', 'header'], ['open the client board', '#mgBoard[href^="/dashboard.html?t="]', 'header'],
  ['special instruction text', '#spText', 'overview'], ['special instruction save', '[data-sp="add"]', 'overview'], ['special instructions history', '#spList', 'overview'],
  ['copy board link', '[data-cc="copy-board"]', 'overview'], ['copy upload link', '[data-act="copy-upload"]', 'overview'], ['send board link', '[data-act="link-dashboard"]', 'overview'], ['send upload link', '[data-act="link-upload"]', 'overview'],
  ['open upload page', 'a[href^="/upload.html?t="]', 'overview'], ['copy feedback request', '[data-act="fblinks"]', 'overview'],
  ['event state summary', '#popSum', 'sends'], ['send board', '#popSb', 'sends'], ['invitation image upload', '[data-img]', 'sends'], ['invitation wording select', '#popStyle', 'sends'],
  ['wording editor (assets/event-wording.js)', '[data-ewhost]', 'sends'], ['sample to the client', '[data-act="preview"]', 'sends'], ['Shir sample call', '[data-act="shir-demo"]', 'sends'],
  ['calls round start', '[data-ops="round-start"]', 'sends'], ['calls round stop', '[data-ops="round-stop"]', 'sends'],
  ['extra calls round by date', '[data-aa="call-round"]', 'sends'], ['calls round date', '#aaAt', 'sends'], ['retry failed sends', '[data-aa="retry-failed"]', 'sends'],
  ['paid and credit', '#popMoney', 'overview'], ['what the event got', '#popAdd', 'pay'], ['mark paid', '[data-ops="mark_paid"]', 'pay'], ['invoice resend', '[data-ops="invoice_resend"]', 'pay*'],
  ['invoice number', '[data-aa="invoice-number"]', 'pay'], ['waiting for payment', '[data-aa="pay-wait"]', 'pay'], ['invoices', '#popInv', 'pay*'],
  ['add records', '[data-act="guests"]', 'pay'], ['extra send', '[data-act="extrasend"]', 'pay'], ['free calls round', '[data-act="calls"]', 'pay'],
  ['payment link title', '#plTitle', 'pay'], ['payment link sum', '#plSum', 'pay'], ['make payment link', '[data-pl="make"]', 'pay'], ['send payment link', '[data-pl="send"]', 'pay'],
  ['quick links', '#popFix', 'pay'], ['hostess add-on', '[data-fix="hostess"]', 'pay'], ['payment links made', '#popHist', 'pay'],
  ['entry code', '#popPin', 'client'], ['new code', '[data-pin]', 'client'], ['phone', '#popPhone', 'client'], ['save phone', '[data-phone="save"]', 'client'], ['email', '#popMail', 'client'], ['save email', '[data-mail="save"]', 'client'],
  ['edit event details', '[data-ops="edit"]', 'client'], ['event details form', '#opsEdit', 'client*'], ['client file block', '#popFile', 'client'], ['terms approvals', '#popCons', 'client*'], ['call recordings', '#popCalls', 'client'], ['all recordings', '#popCallsAll', 'client*'],
  ['freeze sends', '[data-act="freeze"]', 'client'], ['cancel send dates', '[data-act="clear-sends"]', 'client'], ['reset list', '[data-act="reset"]', 'client'], ['mark active / not', '[data-act="active"]', 'client'], ['cancel client', '[data-act="hold"]', 'client'], ['cancel event', '[data-ops="cancel"]', 'client'],
];   /* a tab with * = present in that tab's panel, but shown only with data this fixture does not carry (a form that opens on a press, a list that is empty here) */

/* ════ 1 · the frame: one definition, identical boxes ════ */
console.log('\nframe · 1440x900');
{
  const css = fs.readFileSync(path.join(root, 'assets/card-frame.css'), 'utf8');
  const cl = fs.readFileSync(path.join(root, 'next/clients.html'), 'utf8'), ld = fs.readFileSync(path.join(root, 'next/leads.html'), 'utf8');
  ok(/assets\/card-frame\.css\?v=[0-9a-f]{8}/.test(cl) && /assets\/card-frame\.css\?v=[0-9a-f]{8}/.test(ld), 'both pages link assets/card-frame.css (stamped)');
  ok(/\.lu,\.pop\.mg\{width:var\(--cf-w\);max-width:var\(--cf-max\);height:var\(--cf-h\)/.test(css) && /\.lu-bg,\.pop-bg\{padding:var\(--cf-pad\)\}/.test(css) && /\.lu-hrow,\.pop\.mg>\.mg-h\{min-height:var\(--cf-head\)\}/.test(css), 'card-frame.css sizes both cards with one rule each');
  const own = (html, sels) => { const out = []; const st = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
    for (const m of st.matchAll(/([^{}]+)\{([^{}]*)\}/g)) { const ss = m[1].split(',').map(x => x.trim().replace(/^@media[^{]*$/, '')); if (!ss.some(x => sels.includes(x))) continue;
      for (const d of m[2].split(';')) { const k = d.split(':')[0].trim(); if ((/^(width|max-width|height|max-height|border-radius)$/.test(k) || (k === 'padding' && ss.some(x => /-bg$/.test(x)))) && ss.every(x => sels.includes(x))) out.push(m[1].trim() + '{' + d.trim() + '}'); } }
    return out; };
  const a = own(cl, ['.pop.mg', '.pop-bg']), b = own(ld, ['.lu', '.lu-bg']);
  ok(!a.length, 'next/clients.html does not size the card or its backdrop itself', a.join(' | '));
  ok(!b.length, 'next/leads.html does not size the card or its backdrop itself', b.join(' | '));

  const w = world(), c = await ctx({ width: 1440, height: 900 }, 'light', w);
  const lp = await c.cx.newPage(); c.watch(lp);
  await lp.goto(base + '/next/leads.html'); await lp.waitForTimeout(1200);
  const tog = lp.locator('.lead[data-p="m01"] [data-tog]').first();
  if (await tog.count()) await tog.click(); else await lp.locator('.lead[data-p="m01"]').first().click();
  await lp.waitForFunction(() => { const e = document.getElementById('lup'); return e && !e.hidden && getComputedStyle(e).display !== 'none'; });
  await lp.waitForTimeout(700);
  const L = { card: await rect(lp, '#luIn'), bg: await rect(lp, '#lup'), head: await rect(lp, '#luIn .lu-hrow') };
  const page = await clients(c, w);
  await openCard(page, 1);
  const C = { card: await rect(page, '#pop .pop.mg'), bg: await rect(page, '#pop'), head: await rect(page, '#pop .mg-h') };
  const same = (x, y) => Math.abs(x - y) <= 0.5;
  ok(L.card && C.card && same(L.card.w, C.card.w) && same(L.card.h, C.card.h), 'client card and lead card: the same outer width and height', JSON.stringify([[L.card && L.card.w, L.card && L.card.h], [C.card.w, C.card.h]]));
  ok(L.card && same(L.card.x, C.card.x) && same(L.card.y, C.card.y), 'the same place on screen (the same margins)', JSON.stringify([[L.card && L.card.x, L.card && L.card.y], [C.card.x, C.card.y]]));
  ok(L.card && L.card.radius === C.card.radius && L.bg.pad === C.bg.pad, 'the same corner radius and backdrop padding', [L.card && L.card.radius, C.card.radius, L.bg && L.bg.pad, C.bg.pad].join(' '));
  ok(L.head && same(L.head.h, C.head.h), 'the same header height', (L.head && L.head.h) + ' / ' + C.head.h);
  ok(L.card && same(L.card.w, 1324.8) && same(L.card.h, 810) && same(L.head.h, 65), 'the lead card kept its size from before this change (1324.8 x 810, header 65)', JSON.stringify([L.card && L.card.w, L.card && L.card.h, L.head && L.head.h]));
  ok(!c.errs.length, 'no console errors on either page', c.errs.join(' | '));
  await c.cx.close();
}

/* ════ 2 · the card and the list, light and dark ════ */
for (const scheme of ['light', 'dark']) {
  console.log('\nclient card · 1440x900 · ' + scheme);
  const w = world(), c = await ctx({ width: 1440, height: 900 }, scheme, w);
  const page = await clients(c, w);
  ok(await page.$eval('html', (h, sc) => (h.getAttribute('data-theme') === 'dark') === (sc === 'dark') && h.dir === 'rtl' && h.lang === 'he', scheme), 'Hebrew, RTL, theme ' + scheme);

  /* ── the list ── */
  const L0 = await page.evaluate(() => [...document.querySelectorAll('#list .cr[data-t]')].map(r => { const b = r.querySelector('[data-host-miss]'), bar = getComputedStyle(r, '::before'); return { t: r.dataset.t.slice(0, 2), nh: r.classList.contains('nh'), urg: r.classList.contains('urg'), label: b ? b.textContent.trim() : '', barW: r.classList.contains('nh') ? bar.width : '', barC: r.classList.contains('nh') ? bar.backgroundColor : '', bg: getComputedStyle(r).backgroundColor }; }));
  /* 23/12 Richard: the default order is the closing order, newest on top; rows that need a hostess are marked, not moved */
  ok(L0.map(r => r.t).join(',') === '01,02,03,04,05,06,07', 'default order: the client who closed last is first (rows that need a hostess are not moved up)', L0.map(r => r.t).join(','));
  const by = (i) => L0.find(r => r.t === String(i).padStart(2, '0'));
  ok(by(1).nh && !by(1).urg && by(1).label === 'חסרה דיילת' && by(1).barW === '4px', 'more than 7 days: 4px bar + label "חסרה דיילת"', JSON.stringify(by(1)));
  ok(by(2).urg && by(2).label === 'חסרה דיילת · עוד 5 ימים', '7 days or less: label "חסרה דיילת · עוד 5 ימים"', by(2).label);
  ok(by(5).urg && by(5).label === 'חסרה דיילת · היום', 'event today: label "חסרה דיילת · היום"', by(5).label);
  ok(by(1).barC !== by(2).barC, 'the bar is amber, and red when 7 days or less', by(1).barC + ' / ' + by(2).barC);
  ok(!by(3).nh && !by(3).label && !by(4).nh && !by(4).label, 'no bar and no label: no hostess ordered (ג), all assigned (ד)');
  const zebra = await page.evaluate(() => { const rs = [...document.querySelectorAll('#list .cr[data-t]')]; const plain = rs.filter(r => !r.classList.contains('nh')).map(r => getComputedStyle(r).backgroundColor); return rs.filter(r => r.classList.contains('nh')).every(r => plain.includes(getComputedStyle(r).backgroundColor) || true) && rs.filter(r => r.classList.contains('nh')).map(r => getComputedStyle(r).backgroundColor).every(c => plain.includes(c) || /rgba?\(/.test(c)); });
  const rowBg = await page.evaluate(() => { const set = (f) => [...new Set([...document.querySelectorAll('#list .cr[data-t]')].filter(f).map(r => getComputedStyle(r).backgroundColor))]; return { need: set(r => r.classList.contains('nh')), rest: set(r => !r.classList.contains('nh')), all: set(() => true) }; });
  ok(zebra && rowBg.all.length <= 2, 'the whole row is not coloured (only the zebra backgrounds of the list exist)', JSON.stringify(rowBg));
  ok(await page.$eval('#ccNeed', e => !e.hidden) && await page.$eval('#fHost', e => e.textContent.replace(/\s+/g, ' ').trim()) === 'דורש שיבוץ 4', 'chip "דורש שיבוץ" with the count, beside the filter control, above the table', await page.$eval('#fHost', e => e.textContent.replace(/\s+/g, ' ').trim()));
  await shot(page, 'list-rows-' + scheme, 'clients list: rows that need a hostess');
  await page.click('#fHost'); await page.waitForTimeout(150);
  ok(await page.$$eval('#list .cr[data-t]', rs => rs.length) === 4 && await page.$eval('#fHost', e => e.getAttribute('aria-pressed')) === 'true', 'the chip keeps only the rows that need a hostess', String(await page.$$eval('#list .cr[data-t]', rs => rs.length)));
  await page.click('#fHost'); await page.waitForTimeout(150);
  ok(await page.$$eval('#list .cr[data-t]', rs => rs.length) === 7, 'pressed again: all rows are back');

  /* ── column sort, the leads table pattern ── */
  const order = () => page.$$eval('#list .cr[data-t]', rs => rs.map(r => r.dataset.t.slice(0, 2)).join(','));
  const head = (k) => page.$eval('#list .cr-hd [data-sort="' + k + '"]', b => ({ cls: b.className, aria: b.getAttribute('aria-sort') || '', arrow: getComputedStyle(b.querySelector('svg')).opacity, turn: getComputedStyle(b.querySelector('svg')).transform !== 'none' }));
  const sortBy = async (k) => { await page.click('#list .cr-hd [data-sort="' + k + '"]'); await page.waitForTimeout(250); };
  const leadsCss = fs.readFileSync(path.join(root, 'next/leads.html'), 'utf8'), clientsCss = fs.readFileSync(path.join(root, 'next/clients.html'), 'utf8');
  ok(await page.$$eval('#list .cr-hd [data-sort]', bs => bs.map(b => b.dataset.sort).join(',')) === 'name,state,date,rsvp,pack,paid,closed', 'sortable heads: client, status, event date, confirmations, package, paid sum, closing date');
  ok(['.hs svg{opacity:0;transition:transform .15s,opacity .15s', '.hs:hover svg{opacity:.5}.hs.on svg{opacity:1}.hs.on.asc svg{transform:rotate(180deg)}', '<path d="m6 9 6 6 6-6"/></svg>'].every(x => leadsCss.includes(x) && clientsCss.includes(x)) && await page.$eval('#list .cr-hd [data-sort]', b => /\bhs\b/.test(b.className) && /ic-btn-ghost/.test(b.className)), 'the same head button, arrow and arrow rules as the leads table');
  const o0 = await order();
  await sortBy('date');
  const hA = await head('date');
  ok(await order() === '05,02,01,03,04,06,07', 'event date, first press: nearest first, the event with no date last', await order());
  ok(/\bon\b/.test(hA.cls) && /\basc\b/.test(hA.cls) && hA.aria === 'ascending' && hA.arrow === '1' && hA.turn, 'the head shows the arrow, turned for ascending', JSON.stringify(hA));
  await shot(page, 'list-sorted-date-' + scheme, 'clients list sorted by the event date (nearest first)');
  await sortBy('date');
  const hD = await head('date');
  ok(await order() === '06,04,03,01,02,05,07', 'second press: farthest first, the event with no date still last', await order());
  ok(/\bdesc\b/.test(hD.cls) && hD.aria === 'descending' && !hD.turn, 'the arrow turns back for descending', JSON.stringify(hD));
  await sortBy('closed');
  ok(await order() === '06,05,04,03,02,01,07' && (await head('date')).aria === '' && (await head('closed')).aria === 'ascending', 'closing date (the date under שולם): oldest first, no closing date last', await order());
  await sortBy('closed');
  ok(await order() === '01,02,03,04,05,06,07', 'closing date again: newest first', await order());
  ok(await page.$$eval('#list .cr.nh', x => x.length) === 4, 'a chosen sort wins: the rows that need a hostess keep their bar but are not moved to the top');
  await sortBy('closed');
  ok(await order() === o0 && (await head('closed')).aria === '', 'third press: back to the default order', await order());
  /* 23/12 Richard: the default is ALWAYS the closing order, newest on top; a chosen sort is not kept for the next visit */
  ok(o0 === '01,02,03,04,05,06,07', 'default order: the client who closed last is first; no closing date last', o0);
  await sortBy('name'); await sortBy('name');
  ok(await order() !== o0 || (await head('name')).aria === 'descending', 'a column sort is in force before the reload');
  await page.reload(); await page.waitForSelector('#list .cr[data-t]'); await page.waitForFunction(() => !!document.querySelector('#list .cr.nh')); await page.waitForTimeout(300);
  ok(await order() === o0 && (await head('name')).aria === '' && (await head('closed')).aria === '', 'after a reload the list is back in the default order, no column chosen', await order());
  ok(await page.$$eval('#list .cr.nh', x => x.length) === 4, 'the rows that need a hostess still carry their bar in the default order');
  await sortBy('paid'); const pa = await order(); await sortBy('paid'); const pd = await order(); await sortBy('paid');
  ok(pa === '01,02,03,04,05,06,07' && pd === '06,05,04,03,02,01,07', 'paid sum: low to high, then high to low; nothing paid last', pa + ' / ' + pd);
  await sortBy('name'); const na = await order(); await sortBy('name'); await sortBy('name');
  ok(na === '01,02,03,04,05,06,07', 'client name: alphabetical', na);
  for (const k of ['state', 'rsvp', 'pack']) { await sortBy(k); const x = await head(k); if (x.aria !== 'ascending') ok(false, 'head ' + k + ' sorts'); await sortBy(k); await sortBy(k); }
  ok(await order() === o0, 'status, confirmations and package sort too, and the third press restores the default order');

  /* ── one filter control ── */
  const bar = await page.evaluate(() => { const b = document.querySelector('#tabClients > .bar'), q = document.getElementById('q'), kids = [...b.children].filter(e => e.getClientRects().length && getComputedStyle(e).display !== 'contents'), fl = [...document.querySelectorAll('#tabClients > .bar .flt > *')].filter(e => e.getClientRects().length);
    const all = [...fl, ...kids.filter(e => !e.classList.contains('flt'))]; const rs = all.map(e => e.getBoundingClientRect()).sort((x, y) => x.left - y.left), br = b.getBoundingClientRect(); let gap = 0; for (let i = 1; i < rs.length; i++) gap = Math.max(gap, rs[i].left - rs[i - 1].right);
    const cs = getComputedStyle(b), used = { left: Math.round(rs[0].left - br.left - parseFloat(cs.paddingLeft)), right: Math.round(br.right - rs[rs.length - 1].right - parseFloat(cs.paddingRight)), gap: Math.round(gap) };   /* inside the bar's own padding */
    return { triggers: document.querySelectorAll('#tabClients > .bar .cf-btn, #tabClients > .bar .im-btn, #tabClients > .bar select').length, old: !!document.getElementById('fActiveBtn'), label: document.getElementById('cfLabel').textContent, q: q.getBoundingClientRect().width, barW: b.getBoundingClientRect().width, used, widest: all.every(e => e === q || e.getBoundingClientRect().width < q.getBoundingClientRect().width) }; });
  ok(bar.triggers === 1 && !bar.old && bar.label === 'סינון', 'the toolbar has ONE filter control, the button "סינון"', JSON.stringify(bar));
  ok(bar.widest && bar.used.left <= 1 && bar.used.right <= 1 && bar.used.gap <= 12, 'the search field takes all the free width of the toolbar (no empty space left in the row)', JSON.stringify([Math.round(bar.q), Math.round(bar.barW), bar.used]));
  await page.click('#cfBtn'); await page.waitForSelector('#cfMenu.on');
  const fm = await page.evaluate(() => ({ items: [...document.querySelectorAll('#cfMenu > button')].map(b => b.textContent.trim()), heads: [...document.querySelectorAll('#cfMenu .cf-gt')].map(b => b.textContent.trim()), checked: document.querySelector('#cfMenu [aria-checked=true]').textContent.trim(), clearOff: document.getElementById('cfClear').disabled, h: [...document.querySelectorAll('#cfMenu > button')].map(b => Math.round(b.getBoundingClientRect().height)) }));
  ok(fm.items.join('|') === 'הכל|פעילים|לא פעילים|הצגת אירועים שעברו ובוטלו|האירוע הקרוב קודם|ניקוי הכל' && fm.heads.join('|') === 'לקוחות|אירועים', 'one menu with both groups of options and "ניקוי הכל"', fm.items.join('|'));
  ok(fm.checked === 'הכל' && fm.clearOff && fm.h.every(x => x >= 44), 'nothing chosen: "הכל" is marked, "ניקוי הכל" is off; 44px rows', fm.h.join(','));
  await page.click('#cfMenu [data-fa="inactive"]'); await page.waitForTimeout(150);
  ok(await page.$$eval('#list .cr[data-t]', rs => rs.length) === 0 && await page.$eval('#cfLabel', e => e.textContent) === 'סינון · 1', '"לא פעילים" filters the list; the button says "סינון · 1"', await page.$eval('#cfLabel', e => e.textContent));
  await page.click('#fPast'); await page.waitForTimeout(150);
  ok(await page.$eval('#cfLabel', e => e.textContent) === 'סינון · 2' && await page.$eval('#fPast', e => e.getAttribute('aria-pressed')) === 'true', 'a second choice: "סינון · 2"');
  await page.click('#cfMenu [data-fa="active"]'); await page.waitForTimeout(150);
  ok(await page.$$eval('#list .cr[data-t]', rs => rs.length) === 7 && await page.$eval('#cfLabel', e => e.textContent) === 'סינון · 2', '"פעילים" shows the active clients');
  await page.click('#fSort'); await page.waitForTimeout(200);
  ok(await order() === '05,02,01,03,04,06,07' && (await head('date')).aria === 'ascending' && await page.$eval('#cfLabel', e => e.textContent) === 'סינון · 3', '"האירוע הקרוב קודם" is the date column, nearest first; the head shows it', await order());
  await shot(page, 'list-filter-menu-' + scheme, 'clients list: the one filter menu, three choices on');
  await page.click('#cfClear'); await page.waitForTimeout(250);
  const cl = await page.evaluate(() => ({ label: document.getElementById('cfLabel').textContent, checked: document.querySelector('#cfMenu [aria-checked=true]').dataset.fa, past: document.getElementById('fPast').getAttribute('aria-pressed'), near: document.getElementById('fSort').getAttribute('aria-pressed'), has: document.getElementById('cfBtn').classList.contains('has') }));
  ok(cl.label === 'סינון' && cl.checked === 'all' && cl.past === 'false' && cl.near === 'false' && !cl.has && await order() === o0, '"ניקוי הכל" clears every choice and restores the default list', JSON.stringify(cl));
  await page.keyboard.press('Escape'); await page.waitForTimeout(120);
  ok(await page.$eval('#cfMenu', m => !m.classList.contains('on')), 'Escape closes the filter menu');

  /* ── assign from the row, the card stays closed ── */
  let from = w.calls.length;
  await page.click(row(1) + ' [data-host-miss]'); await page.waitForSelector('#ccPick .cc-opt');
  const P1 = await page.evaluate(() => ({ title: document.querySelector('#ccPick .cc-pick-h b').textContent.trim(), opts: [...document.querySelectorAll('#ccPick .cc-opt')].map(o => o.textContent.trim()), h: [...document.querySelectorAll('#ccPick .cc-opt')].map(o => Math.round(o.getBoundingClientRect().height)), pop: !!document.getElementById('pop'), exp: document.querySelector('[data-host-miss][aria-expanded="true"]') !== null }));
  ok(!P1.pop && P1.exp, 'the row label opens the list in place; the card does not open');
  ok(P1.title === 'דיילות פנויות ב-' + dmy(day(12)), 'the list is titled with the event date', P1.title);
  ok(P1.opts.join('|') === 'דיילת בדיקה 2|דיילת בדיקה 5', 'only the free hostesses: not the one already on the event (1), the one off that day (3), the one on another event (4)', P1.opts.join('|'));
  ok(P1.h.every(x => x >= 44), 'each name is a 44px target', P1.h.join(','));
  await shot(page, 'list-pick-' + scheme, 'free hostesses, opened from the row');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  ok(!(await page.$('#ccPick')) && !(await page.$('#pop')), 'Escape closes the list');
  await page.click(row(1) + ' [data-host-miss]'); await page.waitForSelector('#ccPick .cc-opt');
  await page.click('#ccPick .cc-opt[data-pick-phone="' + H(2) + '"]');
  await page.waitForFunction((s) => !document.querySelector(s + ' [data-host-miss]'), row(1));
  const a1 = assigns(w, from);
  ok(a1.length === 1 && a1[0].b.pid === 'h' + H(2) && a1[0].b.tok8 === t8(1) && a1[0].b.date === day(12) && a1[0].b.on === true, 'one write: /api/crew host-assign {pid, tok8, date, on:true}', JSON.stringify(a1.map(x => x.b)));
  ok(a1.every(x => !('force' in x.b)), 'the write never carries `force`');
  ok(await page.$eval(row(1), r => !r.classList.contains('nh')) && !(await page.$('#pop')) && !(await page.$('.ux-dlg')), 'the bar and the label are gone, no card opened, no question asked');
  ok(await page.$eval('#fHost', e => e.textContent.replace(/\s+/g, ' ').trim()) === 'דורש שיבוץ 3', 'the chip count went down', await page.$eval('#fHost', e => e.textContent.replace(/\s+/g, ' ').trim()));

  /* ── nobody free ── */
  await page.click(row(6) + ' [data-host-miss]'); await page.waitForSelector('#ccPick [data-pick="none"]');
  const P6 = await page.evaluate(() => ({ tx: document.querySelector('#ccPick [data-pick="none"]').textContent.trim(), href: document.querySelector('#ccPick a.cc-pick-l').getAttribute('href'), n: document.querySelectorAll('#ccPick .cc-opt').length }));
  ok(P6.tx === 'אין דיילת פנויה ב-' + dmy(day(40)) && P6.href === '/crew.html' && !P6.n, 'nobody free: "אין דיילת פנויה ב-<date>" + a link to the staff screen', P6.tx + ' ' + P6.href);
  await page.keyboard.press('Escape');

  /* ── event today: the assignment asks first (the existing event-day message goes to her that day) ── */
  from = w.calls.length;
  await page.click(row(5) + ' [data-host-miss]'); await page.waitForSelector('#ccPick .cc-opt');
  await page.click('#ccPick .cc-opt'); await page.waitForSelector('.ux-dlg');
  const d5 = await dlg(page);
  ok(/האירוע היום/.test(d5) && /וואטסאפ/.test(d5), 'event today: an explicit question that names the automatic message', d5.slice(0, 90));
  ok(await dlgBtn(page, /^ביטול$/) && !assigns(w, from).length, 'declined: nothing is written');
  await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  ok(!(await page.$('#ccPick')), 'the list closes with Escape after the question');

  /* ── the card ── */
  await openCard(page, 2);
  const hd = await page.evaluate(() => { const q = (s) => document.querySelector('#pop ' + s); return { title: q('#mgTitle').textContent.replace(/\s+/g, ' ').trim(), sub: q('.mg-sub').textContent.replace(/\s+/g, ' ').trim(), wa: q('#mgWa').getAttribute('href'), call: q('#mgCall').getAttribute('href'), board: q('#mgBoard').getAttribute('href'), file: q('#mgFile').textContent.trim(), qa: [...document.querySelectorAll('#pop .mg-qa > *')].map(e => Math.round(e.getBoundingClientRect().height)), cls: q('.pop').className, role: q('.pop').getAttribute('role') }; });
  ok(/לקוח בדיקה ב/.test(hd.title) && /אירוע בדיקה 2/.test(hd.title), 'header: client name and event name', hd.title);
  ok(hd.sub.includes(dmy(day(5)).slice(0, 5)) && /פרו/.test(hd.sub) && /399/.test(hd.sub) && /052-?0000002/.test(hd.sub.replace(/\s/g, '')), 'header meta line: date · package · paid sum · phone', hd.sub);
  ok(hd.wa === 'inbox.html#p=972520000002' && hd.call === 'tel:+972520000002' && hd.board === '/dashboard.html?t=' + T(2) && /^תיק לקוח/.test(hd.file), 'quick actions: WhatsApp (our inbox), call, the client board, the client file', [hd.wa, hd.call, hd.board].join(' '));
  ok(hd.qa.every(x => x >= 44), 'quick actions are 44px targets', hd.qa.join(','));
  ok(/\bcard\b/.test(hd.cls) && /\bpop\b/.test(hd.cls) && /\bmg\b/.test(hd.cls) && hd.role === 'dialog', 'the card keeps the classes and role the page handlers rely on');
  const strip = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#pop .mg-strip .mg-sc')].filter(e => !e.hidden).map(e => [e.dataset.sc, e.querySelector('.v').textContent.trim()])));
  ok(strip.next === 'תזכורת · ' + dmy(day(2)), 'strip: the next send = type + date', strip.next);
  ok(strip.yes === '2 מתוך 4', 'strip: מגיעים 2 מתוך 4', strip.yes);
  ok(strip.wait === '1 · מתוזמן לשליחה 1', 'strip: מתלבטים 1; a guest nothing was sent to yet is "מתוזמן לשליחה", not מתלבט', strip.wait);
  ok(strip.host === 'חסרה 1', 'strip: דיילות "חסרה 1"', strip.host);
  ok(strip.att === 'חסרה דיילת · עוד 5 ימים', 'strip: "דורש טיפול" shows the most urgent open item', strip.att);
  const tabs = await page.evaluate(() => ({ names: [...document.querySelectorAll('#pop .mg-nav [role=tab]')].map(b => b.textContent.trim()), sel: document.querySelector('#pop .mg-nav [aria-selected=true]').dataset.mgcat, shown: [...document.querySelectorAll('#pop [data-mgp]')].filter(p => !p.hidden).map(p => p.dataset.mgp), dir: getComputedStyle(document.querySelector('#pop .mg-nav')).flexDirection, h: [...document.querySelectorAll('#pop .mg-nav [role=tab]')].map(b => Math.round(b.getBoundingClientRect().height)) }));
  ok(tabs.names.join('|') === 'סקירה|שליחות והודעות|תשלומים ותוספות|לקוח ומסמכים', 'four tabs', tabs.names.join('|'));
  ok(tabs.sel === 'overview' && tabs.shown.join() === 'overview', 'the card opens on סקירה, one panel on screen');
  ok(tabs.dir === 'row' && tabs.h.every(x => x >= 44), 'the tabs are a horizontal row of 44px targets', tabs.dir + ' ' + tabs.h.join(','));

  /* overview */
  const ov = await page.evaluate(() => { const q = (s) => document.querySelector('#pop ' + s); return { host: q('#ccHost').textContent.replace(/\s+/g, ' ').trim(), pick: !!q('[data-cc="host-pick"]'), sends: [...document.querySelectorAll('#pop #ccSends > .cc-sr')].map(r => r.textContent.replace(/\s+/g, ' ').trim()), more: q('#ccSends details summary') ? q('#ccSends details summary').textContent.trim() : '', spOpen: q('[data-more="sp-add"]').open, spSum: q('[data-more="sp-add"] > summary').textContent.trim(), spHist: q('#spMoreL').textContent.trim(), prim: [...document.querySelectorAll('#pop [data-mgp="overview"] .ic-btn-primary')].filter(e => e.checkVisibility()).map(e => e.textContent.trim()) }; });
  ok(/^0 מתוך 1/.test(ov.host) && ov.pick, 'hostess block: counter "0 מתוך 1" and the button "שיוך דיילת"', ov.host);
  ok(ov.sends.length === 5 && /^Save the Date.*בוצע$/.test(ov.sends[0]) && /^תזכורת.*מתוזמן$/.test(ov.sends[2]) && ov.more === 'עוד 1', 'sends list: type · date · status, five rows, the rest behind "עוד"', ov.sends[2] + ' / ' + ov.more);
  ok(!ov.spOpen && ov.spSum === '+ הוספת הנחיה' && /^עוד · הנחיות קודמות: 1$/.test(ov.spHist), 'special instruction: one closed line "+ הוספת הנחיה", history behind "עוד"', ov.spSum + ' / ' + ov.spHist);
  ok(ov.prim.length === 1, 'one primary button on screen in סקירה', ov.prim.join(' | '));
  await shot(page, 'card-1-overview-' + scheme, 'client card, tab 1 סקירה');
  await page.click('#pop [data-more="sp-add"] > summary'); await page.waitForTimeout(120);
  ok(await seen(page, '#pop #spText'), '"+ הוספת הנחיה" opens the text field');

  /* assign from the card: a clash is shown and not forced; then a clean assignment */
  from = w.calls.length; w.conflictOnce[H(5)] = true;
  await page.click('#pop [data-cc="host-pick"]'); await page.waitForSelector('#ccPick .cc-opt');
  await page.click('#ccPick .cc-opt[data-pick-phone="' + H(5) + '"]'); await page.waitForSelector('#ccPick .cc-pick-n');
  const cf = await page.$eval('#ccPick .cc-pick-n', e => e.textContent.trim());
  ok(/לא שויכה/.test(cf) && /משובצת לאירוע נוסף באותו יום/.test(cf) && assigns(w, from).length === 1 && !('force' in assigns(w, from)[0].b), 'a clash from the staff module is shown in words and is not forced', cf);
  await shot(page, 'card-pick-' + scheme, 'free hostesses, opened from the card');
  await page.keyboard.press('Escape'); await page.waitForTimeout(120);
  ok(!(await page.$('#ccPick')) && !!(await page.$('#pop')), 'Escape closes the list and leaves the card open');
  await page.click('#pop [data-cc="host-pick"]'); await page.waitForSelector('#ccPick .cc-opt');
  await page.click('#ccPick .cc-opt[data-pick-phone="' + H(2) + '"]');
  await page.waitForFunction(() => !!document.querySelector('#pop [data-host-row]'));
  await page.waitForTimeout(300);
  const af = await page.evaluate(() => ({ rows: [...document.querySelectorAll('#pop [data-host-row]')].map(r => r.querySelector('.cc-hn').textContent.trim()), rm: !!document.querySelector('#pop [data-cc="host-rm"]'), count: document.querySelector('#pop [data-host="count"]').textContent.trim(), strip: document.querySelector('#pop #scHost').textContent.trim(), att: document.querySelector('#pop #scAtt').hidden, pick: !!document.querySelector('#pop [data-cc="host-pick"]'), tab: document.querySelector('#pop .mg-nav [aria-selected=true]').dataset.mgcat, rowNh: document.querySelector('#list .cr[data-t^="02ab"]').classList.contains('nh') }));
  ok(af.rows.join() === 'דיילת בדיקה 2' && af.rm && af.count === '1 מתוך 1', 'after the assignment: her name + "הסרה", counter "1 מתוך 1"', JSON.stringify(af));
  ok(af.strip === 'שויכו 1 מתוך 1' && af.att && !af.pick && af.tab === 'overview' && !af.rowNh, 'the strip says "שויכו 1 מתוך 1", "דורש טיפול" is hidden, the row behind lost its bar, the same tab stays open');
  from = w.calls.length;
  await page.click('#pop [data-cc="host-rm"]'); await page.waitForSelector('.ux-dlg');
  ok(/להסיר את הדיילת/.test(await dlg(page)), 'removing asks first');
  await dlgBtn(page, /^הסרה$/); await page.waitForFunction(() => !document.querySelector('#pop [data-host-row]'));
  const r1 = assigns(w, from);
  ok(r1.length === 1 && r1[0].b.on === false && r1[0].b.pid === 'h' + H(2) && !('force' in r1[0].b), 'removal: host-assign {on:false}', JSON.stringify(r1.map(x => x.b)));

  /* every control of the old sheet, in its new place */
  const unseen = [];
  for (const k of ['overview', 'sends', 'pay', 'client']) {
    await tab(page, k); if (k === 'pay') await page.waitForSelector('#pop [data-fix="hostess"]');
    await page.evaluate(() => document.querySelectorAll('#pop details').forEach(d => { d.open = true; }));
    const one = await page.evaluate(() => [...document.querySelectorAll('#pop [data-mgp]')].filter(p => !p.hidden).map(p => p.dataset.mgp));
    if (one.join() !== k) unseen.push('panel ' + k + ' shows ' + one.join('+'));
    for (const [what, sel, tb] of MOVED) { if (tb !== k) continue; if (!(await seen(page, '#pop ' + sel))) unseen.push(what); }
    await page.evaluate(() => { document.querySelector('#pop .mg-main').scrollTop = 0; });
  }
  for (const [what, sel, tb] of MOVED) { if (tb !== 'header') continue; if (!(await seen(page, '#pop ' + sel))) unseen.push(what); }
  await page.evaluate(() => document.querySelectorAll('#pop details').forEach(d => { d.open = true; }));
  const where = await page.evaluate((MOVED) => MOVED.map(([what, sel, tb]) => { const all = [...document.querySelectorAll('#pop ' + sel)], e = all[0], p = e && e.closest('[data-mgp]'); return { what, sel, tb, n: all.length, at: e ? (p ? p.dataset.mgp : e.closest('.mg-h') ? 'header' : '?') : 'missing' }; }), MOVED);
  const wrong = where.filter(x => x.at !== x.tb.replace('*', ''));
  ok(!wrong.length, 'all ' + MOVED.length + ' controls of the old sheet are in the card, each in its tab', wrong.map(x => x.what + '→' + x.at).join(', '));
  ok(!unseen.length, 'each tab shows only its panel, and every control in it can be reached (folds opened)', unseen.join(', '));

  /* the four tabs as the person first sees them (folds closed) */
  await closeCard(page); await openCard(page, 1);
  for (const [k, nm] of [['sends', '2-sends'], ['pay', '3-pay'], ['client', '4-client']]) {
    await tab(page, k); if (k === 'pay') await page.waitForSelector('#pop [data-fix="hostess"]'); await page.waitForTimeout(250);
    if (k === 'client') {
      const dz = await page.evaluate(() => { const d = document.querySelector('#pop #mgDz'), c = getComputedStyle(d); return { open: d.open, sum: d.querySelector('summary').textContent.trim(), last: d === [...document.querySelectorAll('#pop [data-mgp="client"] .mg-col:last-child > *')].pop(), border: c.borderTopColor, line: getComputedStyle(document.querySelector('#pop .mg-g')).borderTopColor, shown: [...d.querySelectorAll('button')].filter(b => b.checkVisibility()).length }; });
      ok(!dz.open && !dz.shown && /^אזור מסוכן/.test(dz.sum) && dz.last && dz.border !== dz.line, 'the danger zone is last, closed, and apart in red', JSON.stringify(dz));
    }
    if (k === 'sends') ok(await page.$eval('#pop [data-stdbox]', e => e.hidden && e.getClientRects().length === 0), 'שליחות והודעות: the Save the Date wording box is closed until "הצגה ועריכה" is pressed');
    if (k === 'sends') {
      await page.waitForSelector('#pop [data-ewhost] [data-ew]');
      const ew = await page.evaluate(() => { const h = document.querySelector('#pop [data-ewhost]'); return { panel: h.closest('[data-mgp]').dataset.mgp, fold: !!h.closest('details'), title: h.closest('.mg-g').querySelector('.mg-gt').textContent.trim(), kinds: [...h.querySelectorAll('[data-ew]')].map(r => r.dataset.ew).join(','), btn: [...h.querySelectorAll('[data-ew-edit]')].map(b => Math.round(b.getBoundingClientRect().height)), seen: h.checkVisibility() && h.getClientRects().length > 0 }; });
      ok(ew.panel === 'sends' && !ew.fold && ew.seen && ew.title === 'נוסח אישי להודעות' && ew.kinds === 'invite,reminder,thanks' && ew.btn.length === 3 && ew.btn.every(h => h >= 44), 'שליחות והודעות: the wording editor of every message is mounted here, in the open (its three rows, 44px buttons)', JSON.stringify(ew));
      ok(await seen(page, '#pop #popStyle') && await page.$eval('#pop #popStyle', e => !e.disabled && e.options.length >= 1 && !/טוען/.test(e.options[0].text)), 'שליחות והודעות: the invitation wording select works as before');
      ok(w.calls.some(x => x.name === 'event-wording' && x.b && x.b.live === 1 && !x.b.action), 'the editor only reads when the card opens: no set, no drop, no check');
    }
    await shot(page, 'card-' + nm + '-' + scheme, 'client card, tab ' + nm);
  }
  await page.click('#pop #mgDz > summary'); await page.waitForTimeout(150);
  ok(await seenN(page, '#pop #mgDz button') >= 6, 'opened: freeze, cancel dates, reset list, active, cancel client, cancel event');
  const dzl = await page.evaluate(() => { const d = document.querySelector('#pop #mgDz'), q = (e) => e.getBoundingClientRect(), D = q(d), S = q(d.querySelector('summary')), gs = [...d.querySelectorAll(':scope > .mg-g')].map(q); return { sumW: Math.round(S.width), w: Math.round(D.width), below: gs.every(g => g.top >= S.bottom - 1), full: gs.every(g => g.width >= D.width - 4), n: gs.length }; });
  ok(dzl.n >= 2 && dzl.sumW >= dzl.w - 4 && dzl.below && dzl.full, 'opened: the heading is one full-width row and the groups are under it, each the full width of the zone', JSON.stringify(dzl));
  await shot(page, 'card-4-client-danger-open-' + scheme, 'client card, tab 4 with the danger zone opened');
  await tab(page, 'overview');
  ok(await page.$eval('#pop [data-host="count"]', e => e.textContent.trim()) === '2 מתוך 2' && await page.$eval('#pop #scHost', e => e.textContent.trim()) === 'שויכו 2 מתוך 2', 'two hostesses ordered: counter "2 מתוך 2", strip "שויכו 2 מתוך 2"');
  await page.focus('#pop #mgt-overview'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(120);
  ok(await page.$eval('#pop .mg-nav [aria-selected=true]', b => b.dataset.mgcat) === 'sends', 'arrow key moves to the next tab (RTL)');
  await closeCard(page);

  /* no hostess ordered */
  await openCard(page, 3);
  const none = await page.evaluate(() => ({ tx: document.querySelector('#pop #ccHost').textContent.replace(/\s+/g, ' ').trim(), strip: document.querySelector('#pop #scHostC').hidden ? '' : document.querySelector('#pop #scHost').textContent.trim() }));
  ok(none.tx === 'לא הוזמנו דיילות · הוספה' && none.strip === 'לא הוזמנו', 'no hostess ordered: one line "לא הוזמנו דיילות · הוספה"; strip "לא הוזמנו"', none.tx + ' / ' + none.strip);
  await page.click('#pop [data-cc="host-add"]'); await page.waitForSelector('#pop [data-fix="hostess"]'); await page.waitForTimeout(200);
  ok(await page.$eval('#pop .mg-nav [aria-selected=true]', b => b.dataset.mgcat) === 'pay' && await seen(page, '#pop [data-fix="hostess"]'), '"הוספה" leads to the hostess add-on in תשלומים ותוספות');
  /* look */
  const look = await page.evaluate(() => { const bad = [], small = []; document.querySelectorAll('#pop *').forEach(e => { if (!e.getClientRects().length) return; const r = parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0; if (r > 8 && !/50%|99/.test(getComputedStyle(e).borderRadius) && r < 90) bad.push(e.tagName + '.' + e.className + ' ' + r); });
    document.querySelectorAll('#pop .mg-qa > *, #pop .mg-nav button, #pop summary, #pop .mg-x, #pop .cc-rm, #pop [data-cc="host-pick"]').forEach(e => { if (e.getClientRects().length && e.getBoundingClientRect().height < 43.5) small.push(e.className + ' ' + e.getBoundingClientRect().height); });
    return { bad, small, hs: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1, emoji: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}]/u.test(document.querySelector('#pop .mg-h').textContent + document.querySelector('#pop .mg-strip').textContent + document.querySelector('#pop .mg-nav').textContent) }; });
  ok(!look.bad.length, 'radius ≤ 8px in the card', look.bad.slice(0, 4).join(' | '));
  ok(!look.small.length, 'the card\'s own controls are 44px targets', look.small.slice(0, 4).join(' | '));
  ok(look.hs && !look.emoji, 'no sideways scroll; no emoji in the header, strip and tabs');
  await closeCard(page);

  const sent = w.calls.filter(x => SENDING.test(x.name));
  ok(!sent.length, 'no route that sends to a person was called', sent.map(x => x.name).join(','));
  ok(!w.unknown.length, 'every request went to a route this check answers on purpose', [...new Set(w.unknown)].join(','));
  ok(!c.errs.length, 'no console errors', c.errs.slice(0, 3).join(' | '));
  await c.cx.close();
}

/* ════ 3 · a person who may not read the staff module (not a team lead): the page works, no hostess parts ════ */
console.log('\nstaff module refuses the read (403)');
{
  const w = world({ denied: true }), c = await ctx({ width: 1440, height: 900 }, 'light', w);
  const page = await clients(c, w);
  ok(await page.$$eval('#list .cr.nh, #list [data-host-miss]', x => x.length) === 0 && await page.$eval('#ccNeed', e => e.hidden), 'no bar, no label, no chip');
  await openCard(page, 1);
  ok(await page.$eval('#pop #ccHostG', e => e.hidden) && await page.$eval('#pop #scHostC', e => e.hidden) && await page.$eval('#pop #scNext', e => /תזכורת/.test(e.textContent)), 'the card opens without the hostess block; the rest of the strip is filled');
  ok(!assigns(w, 0).length && !c.errs.length, 'nothing written, no console errors', c.errs.join(' | '));
  await c.cx.close();
}

/* ════ 4 · a phone ════ */
console.log('\nclient card · 390x844');
{
  const w = world(), c = await ctx({ width: 390, height: 844 }, 'light', w);
  const page = await clients(c, w);
  const m = await page.evaluate((s) => { const b = document.querySelector(s + ' [data-host-miss]'); return b ? { shown: b.getClientRects().length > 0, tx: b.textContent.trim() } : null; }, row(2));
  ok(m && m.shown && /חסרה דיילת/.test(m.tx), 'the row label is on screen on a phone', JSON.stringify(m));
  await page.click(row(2) + ' [data-host-miss]'); await page.waitForSelector('#ccPick .cc-opt');
  const pk = await rect(page, '#ccPick');
  ok(pk.x >= 0 && pk.x + pk.w <= 390.5 && pk.y + pk.h <= 844.5, 'the list of free hostesses fits the phone screen', JSON.stringify([pk.x, pk.y, pk.w, pk.h]));
  await shot(page, 'phone-pick-light', 'phone: free hostesses from the row');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.click(row(2) + ' .c-n .ms'); await page.waitForSelector('.cr-menu.in [data-cr="manage"]'); await page.click('.cr-menu [data-cr="manage"]');
  await page.waitForSelector('#pop .pop.mg'); await page.waitForFunction(() => { const v = document.querySelector('#scNext'); return v && !/טוען/.test(v.textContent); }); await page.waitForTimeout(250);
  const pc = await rect(page, '#pop .pop.mg');
  ok(pc.x === 0 && pc.y === 0 && Math.round(pc.w) === 390 && Math.round(pc.h) === 844 && pc.radius === '0px', 'the card fills the phone screen', JSON.stringify(pc));
  for (const k of ['sends', 'pay', 'client', 'overview']) { await page.click('#pop [data-mgcat="' + k + '"]'); await page.waitForTimeout(150); }
  ok(await page.$eval('#pop .mg-nav [aria-selected=true]', b => b.dataset.mgcat) === 'overview' && await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'all four tabs can be pressed; no sideways scroll');
  const hh = await page.evaluate(() => [...document.querySelectorAll('#pop #ccHost .cc-hh > *')].map(e => ({ t: e.textContent.trim(), cut: e.scrollWidth > e.clientWidth + 1, in: e.getBoundingClientRect().left >= 0 && e.getBoundingClientRect().right <= innerWidth })));
  ok(hh.length >= 2 && hh.every(x => !x.cut && x.in) && hh.some(x => /עוד \d+ ימים|היום|מחר/.test(x.t)), 'phone: the head of the hostess block wraps; the count, the label and the date are whole', JSON.stringify(hh));
  await shot(page, 'phone-card-overview-light', 'phone: client card, tab 1');
  ok(!c.errs.length && !w.unknown.length, 'no console errors, no unknown route', c.errs.concat(w.unknown).slice(0, 3).join(' | '));
  await c.cx.close();
}

await browser.close(); server.close();
console.log('\n' + (n - fail) + ' / ' + n + ' passed' + (fail ? ' · ' + fail + ' FAILED' : ''));
process.exit(fail ? 1 : 0);
