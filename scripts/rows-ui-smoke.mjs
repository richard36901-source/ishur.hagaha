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
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean); const want = (x) => !ONLY.length || ONLY.includes(x);   /* ONLY=leads,phone … runs some sections while working; the pass condition is the full run */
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
  { phone: '972524444444', name: '', occasion: 'ברית', guests: '60', stage: 'התחיל טופס', source: '', sourceKind: 'ישיר', plan: '', date: '2026-11-08', firstAt: '2026-11-08', seen: 1, status: 'לא ענה', followup: day(2), notes: [{ at: '2026-11-08T15:40:00Z', text: 'לא ענתה, לנסות שוב' }], won: false, token: '', eventDate: '', callback: { he: 'ביקש/ה שנחזור: מחר 13:00–17:00', state: 'upcoming', date: day(1), from: '13:00', to: '17:00' } },
];
/* 12 leads for the phone list: two open groups, one paid, one without a phone */
const N12 = ['דנה לוי', 'יוסי כהן', 'מיכל אברהם', 'רות שמעוני', 'אבי מזרחי', 'נועה פרץ', 'עומר ביטון', 'שירה דהן', 'איתי אוחיון', 'ליאור חדד', 'תמר גולן', 'גיא שלום'];
const ST12 = ['שיחה חוזרת', 'חדש', 'סגר', 'לא ענה', 'נשלח פרטים', 'חדש', 'סגר במקום אחר', 'לא רלוונטי', 'חדש', 'שיחה חוזרת', 'נשלח פרטים', 'לא ענה'];
const LEADS12 = N12.map((name, i) => ({ phone: i === 11 ? '12345' : '9725' + String(20000000 + i * 1111111).slice(0, 8), name, occasion: ['חתונה', 'בר מצווה', 'חינה', 'ברית'][i % 4], guests: String(60 + i * 20), stage: i === 2 ? 'שילם' : 'שלח טופס', source: i % 2 ? 'google / cpc' : 'fb / paid / AS04', sourceKind: i % 2 ? 'גוגל' : 'מטא', plan: 'עד 300', date: '2026-11-' + String(10 + i), firstAt: '2026-11-' + String(10 + i), seen: 1 + (i % 3), status: ST12[i], group: i >= 8 ? 'חם' : 'פעילים', owner: i === 0 ? 'שלו' : '', followup: i === 0 ? day(0) : '', notes: i === 0 ? [{ at: '2026-11-20T10:00:00Z', text: 'לחזור אחרי 18:00' }] : [], won: i === 2, token: i === 2 ? T(3) : '', eventDate: i === 2 ? day(25) : '', email: i === 0 ? 'dana@example.com' : '' }));
/* 12 current events for the phone list of clients */
const EVENTS12 = N12.map((client, i) => ({ token: T(20 + i), client, name: 'האירוע של ' + client, occasion: ['חתונה', 'בר מצווה', 'חינה', 'ברית'][i % 4], date: day(5 + i * 3), sum: 249 + i * 10, paid_at: '2026-11-' + String(10 + i), paid_ts: '2026-11-' + String(10 + i) + 'T10:00:00Z', phone: '05' + String(20000000 + i * 1111111).slice(0, 8), plan: 'פרו', tier: '300', file_uploaded: i % 3 !== 0, guests: i % 3 ? 100 + i * 20 : 0, confirmed: i % 3 ? 40 + i * 5 : 0, declined: 5, undecided: 0, pending: 10 }));
let eventsFx = EVENTS, repOn = false;   /* repOn: the server lets this person use the recorded dial (assets/repcall.js) */
let leadsFx = LEADS, patch = {};   /* patch: what this page changed, kept apart from the fixtures and reset on every open() */
/* 28/11 the leads page is the monday board now: it reads the Worker's mirror (GET /api/crm/leads/board, /changes) and writes
   POST /api/crm/leads/m<item> {fields, base}. The same fixture people, as board items; a lead's id is "m" + its number here. */
const BOARD_FX = JSON.parse(fs.readFileSync(path.join(root, 'scripts/fixtures-leads-board-structure.json'), 'utf8'));
const lid = (l) => 'm' + l.phone;
const toItem = (l) => { const p = patch[lid(l)] || { f: {}, notes: [] }, real = /^972\d{8,9}$/.test(l.phone);
  return { id: lid(l), item_id: l.phone, name: l.name, phone: real ? l.phone : '', phone_text: real ? '' : l.phone, event: l.occasion, guests: Number(l.guests) || null, visits: l.seen, stage: l.stage, package: l.plan, price: null, source: l.source, ad: '',
    status: l.status, owner: l.owner || '', dial: false, notes: (l.notes || []).map(n => n.text).concat(p.notes).join('\n'), next: l.followup || '', touch_text: '', group: l.group || 'פעילים', created_at: l.date + 'T08:00:00Z', first_at: l.firstAt,
    m_at: '2026-11-27T08:00:00Z', touch_at: '2026-11-27T08:00:00Z', email: l.email || '', client_token: l.won ? l.token : '', ...(l.callback ? { callback: l.callback } : {}), ...p.f }; };
let statusDown = false;   /* the event-state read is refused */
let consentOn = false;   /* the terms-consent route is deployed */
let boardDown = false, sideDeny = false;   /* boardDown: the mirror has nothing and monday cannot be read; sideDeny: the side reads answer 403 */
let remote = [], editAnswer = null, reachAnswer = { ok: true, state: 'sent', via: 'template', he: 'נשלח' };   /* remote: what "changed in monday", served by the next /changes; editAnswer: the next save's answer (a conflict, a failure) */
const lastEdit = (from) => { const c = calls.slice(from).filter(c => c.method === 'POST' && /^crm\/leads\/m\d+$/.test(c.name)).pop(); return c ? { id: c.name.split('/').pop(), f: (c.b && c.b.fields) || {}, base: (c.b && c.b.base) || {} } : null; };
const calls = [];
const SB = JSON.parse(fs.readFileSync(path.join(root, 'send-board.fixture.json'), 'utf8'));
function answer(p, b, method = 'POST') {
  const name = p.split('?')[0].replace(/^\/api\//, '');
  calls.push({ name, b, method, search: p.split('?')[1] || '' });
  if (name === 'status') {
    if (b && b.view === 'biz') return { events: eventsFx, subevents: eventsFx === EVENTS ? SUBS : [], funnel: {} };
    if (b && b.view === 'dashboard' && statusDown) return { __status: 401, ok: false, error: 'pin-required' };
    if (b && b.view === 'dashboard') return { invoices: [{ url: 'https://www.greeninvoice.co.il/d/10231', number: '10231', at: '2026-11-20T10:00:00Z', kind: 'רכישה', sum: 379 }, { url: 'https://www.greeninvoice.co.il/d/10240', number: '10240', at: '2026-11-24T09:00:00Z', kind: 'תוספת', sum: 120 }, { url: 'javascript:alert(1)', number: 'x', kind: 'רכישה' }], guests: [{ status: 'confirmed', party: 2 }, { status: 'declined' }, { status: 'pending' }], sends: [{ key: 'invite', label: 'הזמנה', date: day(-6), status: 'sent', sent_n: 448, stats: { answered: 329, confirmed: 289, declined: 40 } }, { key: 'reminder', label: 'תזכורת', date: day(-2), status: 'sent', sent_n: 119, stats: { answered: 60, confirmed: 41, declined: 9 } }, { key: 'calls', label: 'סבב שיחות', date: day(3), status: 'running', stats: { dialed: 58, answered: 31 } }, { key: 'event_day', label: 'יום האירוע', date: day(12), status: 'scheduled' }, { key: 'day_after', label: 'הודעת תודה', date: day(13), status: 'scheduled' }] };
  }
  if (name === 'rep-call') return b && b.action === 'status' ? { ok: true, can_dial: repOn } : { ok: false };
  if (name === 'client-flags') return { flags: FLAGS };
  /* 28/11 "מסמכים ותיעוד" in ניהול לקוח: the proof of the terms acceptance (worker/consent.js; the route may not be deployed yet) and the client's own calls */
  if (name === 'consent-proof') return consentOn ? { ok: true, client: { name: 'דנה ואבי', phone: '972521234567' }, token: b.token, chain_ok: true, purchase: true, setup: true, board: false, status: 'ok', label: 'יש אישור תקנון',
    governing: { hash: 'ab12'.repeat(16), updated: '26.11.2026', url: 'https://go.ishur.io/terms/v/' + 'ab12'.repeat(16), current: true }, terms_now: { hash: 'ab12'.repeat(16), updated: '26.11.2026' },
    records: [{ id: 'r1', kind: 'purchase', at: '2026-11-20T08:00:05Z', at_il: '20.11.2026 10:00:05', ticked: true, verified: true, actor: { label: 'הלקוח' }, where: { ip: '203.0.113.7', country: 'IL', city: 'Tel Aviv', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1' }, terms: { hash: 'ab12'.repeat(16), updated: '26.11.2026' } },
      { id: 'r2', kind: 'setup', at: '2026-11-21T17:30:00Z', at_il: '21.11.2026 19:30:00', ticked: true, verified: true, actor: { label: 'הלקוח' }, where: { ip: '198.51.100.24', country: 'IL', city: '', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' }, terms: { hash: 'ab12'.repeat(16), updated: '26.11.2026' } },
      { id: 'r3', kind: 'board_entry', at: '2026-11-22T06:10:00Z', at_il: '22.11.2026 08:10:00', ticked: null, verified: true, note: 'אישור קיים', actor: { label: 'הלקוח' }, where: { ip: '198.51.100.24', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36' } }] } : { __status: 404, ok: false, error: 'not-found' };
  if (name === 'calls-log') { const row = (id, ts, agent, kind, o) => ({ id, ts, day: new Date(ts).toISOString().slice(0, 10), src: 'audit', agent, kind, name: 'דנה ואבי', phone: '972521234567', event: 'החתונה של דנה ואבי', event_date: '', token: EVENTS[0].token, guest_id: '', outcome: '', answer: o.answer || '', duration_s: o.dur, disconnection: 'agent_hangup', cost: o.cost, recording: o.rec ? '/rec/' + id : '', recording_name: '', summary: '', sentiment: 'Neutral', transcript: o.tx || '', state: o.dur ? 'done' : 'noanswer', review: false, voicemail: false });
    return b && b.cursor ? { ok: true, rows: [row('call_b2', Date.now() - 5 * 864e5, 'שיר', 'guest', { dur: 0, cost: 0 })], cursor: null } : { ok: true, rows: [row('call_a1', Date.now() - 864e5, 'נועה', 'lead', { dur: 95, cost: 0.42, rec: true, answer: 'ביקשה לחזור מחר', tx: 'Agent: שלום דנה\nUser: היי' })], cursor: 'c1' }; }
  if (name === 'feedback-list') return { feedback: FEEDBACK };
  if (name === 'referrals') return REFS;
  if (name === 'partner/list') return { ok: true, partners: [] };
  if (name === 'design-list') return { ok: true, designs: [] };
  if (name === 'client-contact') return { ok: true, email: 'dana@example.com' };
  if (name === 'client-pin') return { ok: true, pin: '4821' };
  if (name === 'invite-style') return { ok: true, styles: [{ key: 'classic', he: 'קלאסי', ready: true }, { key: 'warm', he: 'חם', ready: true }], style: 'classic', sent: false };
  if (name === 'send-board') { const ev = SB.events.find(e => e.types && e.types.length); return { ...SB, fixture: undefined, events: [{ ...ev, token: T(1), short: T(1).slice(0, 8) }] }; }   /* the popup reads the shared board and keeps its own event */
  if (name === 'leads') return { ok: true, sheetOk: true, leads: [{ phone: '972521111111', name: 'ליד ישן מהגיליון', status: 'לא רלוונטי', owner: 'ריצארד', followup: '2026-12-01', group: 'ארכיון', notes: [{ at: '2026-10-30T10:00:00Z', text: 'הערה מהמסך הישן' }] }] };   /* the OLD route (the sheet + our own KV): only its notes are still read */
  if (name === 'crm/leads/board') return boardDown ? { ok: true, monday: 'no-token', items: [], cursor: Date.now(), synced_at: '', statuses: [], owners: [], colors: { status: {}, owner: {} } } : { ok: true, monday: 'ok', items: leadsFx.map(toItem), cursor: Date.now(), synced_at: new Date(Date.now() - 40e3).toISOString(), statuses: BOARD_FX.status.map(x => x.label), owners: BOARD_FX.owner.map(x => x.label),
    colors: { status: Object.fromEntries(BOARD_FX.status.map(x => [x.label, x.hex])), owner: Object.fromEntries(BOARD_FX.owner.map(x => [x.label, x.hex])) } };
  if (name === 'crm/leads/changes') return { ok: true, monday: 'ok', cursor: Date.now(), synced_at: new Date().toISOString(), items: remote.splice(0), deleted: [] };
  { const mm = /^crm\/leads\/(m\d+)(\/tried-reach)?$/.exec(name);
    if (mm) {
      const l = leadsFx.find(x => lid(x) === mm[1]); if (!l) return { __status: 404, ok: false, error: 'not-found' };
      if (mm[2]) return reachAnswer;
      if (method !== 'POST') return { ok: true, lead: toItem(l), notes: [], activities: [{ at: '2026-11-20T09:00:00Z', kind: 'status', text: 'סטטוס: חדש → שיחה חוזרת', meta: { who: 'שלו' } }] };
      if (editAnswer) { const f = editAnswer; editAnswer = null; return f(toItem(l)); }
      const p = patch[mm[1]] = patch[mm[1]] || { f: {}, notes: [] };   /* monday accepted it: the answer is the lead as it now stands */
      for (const k of ['status', 'owner', 'next', 'price']) if (b.fields[k] !== undefined) p.f[k] = b.fields[k];
      if (b.fields.note) p.notes.push('28.11 · ' + b.fields.note);
      return { ok: true, lead: toItem(l), saved_at: new Date().toISOString() };
    } }
  if (sideDeny && (name === 'leads-monday' || name === 'leads')) return { __status: 403, ok: false, error: 'bad-admin-key' };
  if (name === 'leads-monday') return { ok: true, updates: [{ text: 'עדכון ממאנדיי', who: 'נועה', at: '2026-11-21T09:00:00Z' }] };
  if (name === 'inbox') return { ok: true, conversations: [{ phone: '972541112233', name: 'משפחת כהן', last_ts: Date.now() - 3600e3, last_text: 'תודה!', last_dir: 'in' }], messages: [{ ts: Date.now() - 3600e3, dir: 'in', text: 'תודה!' }], counts: {} };
  if (name === 'callers') return { ok: true, owners: {}, callers: [] };
  if (name === 'auth/me') return { ok: false };
  return { ok: true };
}

let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
const blocked = [];
async function open(url, viewport, scheme) {
  patch = {}; remote = []; editAnswer = null;
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); localStorage.setItem('ishur_leads_view', 'all'); /* 05/12 this file checks the full monday table; the short row (the default since 05/12) is checked in leads-popup-check.mjs */ } catch (e) {} }, scheme);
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
    const o = answer(u.pathname + u.search, b, rq.method()), st = (o && o.__status) || 200; if (o) delete o.__status;
    return route.fulfill({ status: st, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' }, body: JSON.stringify(o) });
  });
  await page.goto(base + url);
  return { cx, page, errs };
}
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const maxRadius = (page, sel) => page.evaluate((sel) => { let m = 0, who = ''; document.querySelectorAll(sel).forEach(r => { [r, ...r.querySelectorAll('*')].forEach(el => { const cs = getComputedStyle(el); if (cs.display === 'none' || !el.getClientRects().length) return;   /* not drawn (inside a hidden parent): no corner to measure */
  const v = parseFloat(cs.borderTopLeftRadius) || 0; const isCircle = el.offsetWidth && v >= el.offsetWidth / 2 && el.offsetWidth === el.offsetHeight && el.offsetWidth <= 12; if (v > m && !isCircle) { m = v; who = el.tagName + '.' + el.className; } }); }); return [m, who]; }, sel);
/* how many elements matching sel are really on screen (in the DOM is not enough: the phone list keeps the desktop cells, hidden) */
const shown = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).opacity !== '0' || (e.getClientRects().length && e.matches('select'))).length, sel);
const lastCall = (name, from) => calls.slice(from).filter(c => c.name === name).pop();
/* our own menu (assets/menu.js): open it from its trigger and choose a row by its exact label */
async function pick(page, triggerSel, text) {
  await page.click(triggerSel); await page.waitForSelector('.im-pop.in');
  try { await page.locator('.im-pop .im-o').filter({ hasText: new RegExp('^\\s*' + text + '\\s*$') }).click({ timeout: 5000 }); }
  catch (e) { throw new Error('menu option "' + text + '" from ' + triggerSel + ': ' + await page.evaluate(() => { const p = document.querySelector('.im-pop'); return p ? [...p.querySelectorAll('.im-o')].map(o => o.textContent.trim()).join('|') : 'the menu is not open'; })); }
  await page.waitForTimeout(300);
}
/* 22/12 Richard: the client card has four tabs (overview · sends · pay · client) instead of seven categories, some controls sit behind an
   "עוד" fold, and the client-state choice is inside the one "סינון" menu. These helpers only get the check to the same control. */
const mgFold = async (page, k) => { const d = '#pop details[data-more="' + k + '"]'; if (!(await page.$eval(d, e => e.open))) { await page.click(d + ' > summary'); await page.waitForTimeout(150); } };
const mgFoldsOpen = (page, cat) => page.evaluate((cat) => document.querySelectorAll('#pop [data-mgp="' + cat + '"] details').forEach(d => { d.open = true; }), cat);
async function pickState(page, text) {
  const was = await page.isVisible('#cfMenu');
  if (!was) { await page.click('#cfBtn'); await page.waitForSelector('#cfMenu.on'); }
  try { await page.locator('#cfMenu [data-fa]').filter({ hasText: new RegExp('^\\s*' + text + '\\s*$') }).click({ timeout: 5000 }); }
  catch (e) { throw new Error('"סינון" option "' + text + '": ' + await page.evaluate(() => [...document.querySelectorAll('#cfMenu [data-fa]')].map(o => o.textContent.trim()).join('|'))); }
  if (!was) await page.click('#cfBtn');
  await page.waitForTimeout(300);
}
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
if (want('clients')) for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + 'x' + vh + '-' + scheme, desk = vw > 1023;
  console.log('\nלקוחות ' + tag); const pg0 = calls.length;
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
  const RS = '#list .cr[data-t="' + EVENTS[0].token + '"]';
  if (desk) ok(await shown(page, RS + ' .cr-m i') === 1, 'progress meter in the row');
  else {
    /* 28/11: the phone row is the name, one quiet line, the state pill and the two icons */
    const cr = await page.evaluate((RS) => { const r = document.querySelector(RS), vis = (e) => e.getClientRects().length > 0; return { kids: [...r.children].filter(vis).map(c => c.className), sub: r.querySelector('.c-n .ms').textContent, fx: vis(r.querySelector('.c-n .fx')), num: vis(r.querySelector('.cr-ph .num')), pill: r.querySelector('.c-st .cr-b').textContent, ic: [...r.querySelectorAll('.cr-ic')].map(a => Math.round(a.getBoundingClientRect().width) + 'x' + Math.round(a.getBoundingClientRect().height)), hs: [...document.querySelectorAll('#list .cr[data-t]')].map(x => x.getBoundingClientRect().height) }; }, RS);
    ok(cr.kids.join() === 'c-n,c-ph,c-st' && !cr.fx && cr.num, 'phone row: the name, the state pill, the number (05/12: it is the dial control) and the chat icon, nothing else', cr.kids.join());
    ok(/^חתונה · \d\d\.\d\d\.\d\d · 289\/448$/.test(cr.sub), 'phone row: one quiet line, occasion · event date · confirmations', cr.sub);
    ok(cr.pill === 'הזמנות יצאו' && cr.ic.join() === '44x44', 'phone row: state pill, chat at 44px (05/12: no call icon, the number dials)', cr.pill + ' ' + cr.ic.join());
    ok(Math.max(...cr.hs) <= 72 && Math.min(...cr.hs) >= 56, 'phone row height 56–72px', cr.hs.join());
    const sub = await page.evaluate(() => { const x = document.querySelector('#list .cr.sub'); return [...x.querySelectorAll('a.cr-lk')].filter(a => a.getClientRects().length && a.getBoundingClientRect().height >= 44).length; });
    ok(sub === 2, 'the sub-event row keeps its two links, 44px');
    const bar = await page.evaluate(() => { const q = document.getElementById('q').getBoundingClientRect(), f = document.querySelector('.flt'), fr = f.getBoundingClientRect(), tops = new Set([...f.children].filter(c => c.getClientRects().length).map(c => Math.round(c.getBoundingClientRect().top))); return { above: q.bottom <= fr.top, one: tops.size === 1, h: Math.round(fr.height), qh: q.height, min: Math.min(...[...f.children].filter(c => c.getClientRects().length).map(c => c.getBoundingClientRect().height)) }; });
    ok(bar.above && bar.one && bar.h <= 48 && bar.qh >= 44 && bar.min >= 44, 'search on top, the filters under it in one line, 44px targets', JSON.stringify(bar));
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(150);
    const end = await page.evaluate(() => { const rs = document.querySelectorAll('#list .cr'), l = rs[rs.length - 1].getBoundingClientRect(), b = document.querySelector('.ibar').getBoundingClientRect(), q = document.getElementById('q'), qr = q.getBoundingClientRect(); return { bottom: Math.round(l.bottom), tab: Math.round(b.top), sticky: window.scrollY < 60 || document.elementFromPoint(qr.left + qr.width / 2, qr.top + qr.height / 2) === q }; });
    ok(end.bottom <= end.tab && end.sticky, 'the last row is above the tab bar; the search stays in reach', JSON.stringify(end));
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  ok(await shown(page, 'select, input[type=date]') === 0, 'no native select or date input on screen');
  await pickState(page, 'לא פעילים');
  ok(await page.$$eval('#list .cr[data-t]', rs => rs.length) === 0 && await shown(page, '#empty') === 1, 'the active filter, from our menu, filters the list');
  await pickState(page, 'הכל');
  ok(!(await page.content()).includes('<b>x</b>'), 'client name is escaped');
  const chat = await r1.$eval('a[data-chat]', a => a.getAttribute('href'));
  ok(chat === 'inbox.html#p=972521234567', 'chat bubble → inbox with the phone', chat);
  ok(await r1.$eval('a[href^="tel:"]', a => a.getAttribute('href')) === 'tel:+972521234567', 'phone icon is a tel: link');
  if (!(await page.isVisible('#fPast'))) await page.click('.cf-btn'); /* 07/12 inside the "סינון" menu */ await page.click('#fPast'); await page.waitForTimeout(100);
  const pills = await page.$$eval('#list .cr[data-t] .c-st .cr-b', bs => bs.map(b => b.textContent.trim()));
  ok(pills.length === 5 && pills.some(p => /נדחה עד|מוחזק/.test(p)) && pills.includes('עבר') && pills.includes('הזמנות יצאו') && pills.includes('הלקוח עצר'), '"הצג אירועים שעברו" brings back past + held, each with its pill', pills.join(' | '));
  if (!(await page.isVisible('#fPast'))) await page.click('.cf-btn'); /* 07/12 inside the "סינון" menu */ await page.click('#fPast'); await page.waitForTimeout(100);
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
  ok(!(await page.$('#crMenu:not([hidden])')) && !(await page.$('#pop')), 'chat icon does not open the chooser or the sheet');
  /* the way into a client. Wide screens (28/11): two icon buttons at the row's start, no popup on the way.
     Short rows (≤ 1023px): a tap offers both in a sheet. */
  const openManageOf = async (tok) => {
    if (desk) await page.click('#list .cr[data-t="' + tok + '"] [data-go=manage]');
    else await page.click('#list .cr[data-t="' + tok + '"] .c-n');   /* 05/12 Richard: a tap on the row opens the window on every width */
    await page.waitForSelector('#pop .pop');
  };
  if (desk) {
    const go = await page.evaluate((RS) => { const r = document.querySelector(RS), a = r.querySelector('a[data-go=dash]'), m = r.querySelector('button[data-go=manage]'), n = r.querySelector('.c-n').getBoundingClientRect(); const box = (e) => { const q = e.getBoundingClientRect(); return { w: q.width, h: q.height, right: q.right }; }; return { href: a.getAttribute('href'), target: a.target, at: a.title, aa: a.getAttribute('aria-label'), mt: m.title, ma: m.getAttribute('aria-label'), a: box(a), m: box(m), nameRight: n.right, text: (a.textContent + m.textContent).trim(), svg: !!a.querySelector('svg') && !!m.querySelector('svg') }; }, RS);
    ok(go.href === '/dashboard.html?t=' + EVENTS[0].token && go.target === '_blank', 'row: the dashboard icon opens the client\'s board in a new tab', go.href);
    ok(go.at === 'הדשבורד של הלקוח' && go.aa === go.at && go.mt === 'ניהול לקוח' && go.ma === go.mt, 'row: both icons have a title and an aria-label');
    ok(go.text === '' && go.svg && [go.a, go.m].every(b => b.w >= 36 && b.w <= 40 && b.h >= 36 && b.h <= 40), 'row: icon only, 36–40px', go.a.w + 'x' + go.a.h);
    ok(go.a.right > go.nameRight && go.m.right > go.nameRight, 'row: the two icons sit before the client name (the right edge)');
    /* 05/12 Richard: rarely used row actions under three dots. The third icon is the menu; the client file is inside it. */
    const mo = await page.$eval(RS + ' button[data-go=more]', b => { const q = b.getBoundingClientRect(), m = b.previousElementSibling; return { title: b.title, aria: b.getAttribute('aria-label'), w: q.width, h: q.height, third: m && m.dataset.go === 'manage' && b.parentNode.children.length === 3, text: b.textContent.trim(), fileInRow: !!b.closest('.cr').querySelector('[data-go=file]') }; });
    ok(mo.third && mo.text === '' && mo.w >= 36 && mo.w <= 40 && mo.h >= 36 && /תיק לקוח/.test(mo.title) && mo.aria === 'עוד פעולות' && !mo.fileInRow, 'row: the third icon is the three dots (more actions), with its tooltip; the client file is not a row icon', JSON.stringify(mo).slice(0, 160));
    await page.click(RS + ' button[data-go=more]'); await page.waitForSelector('#crMenu:not([hidden])');
    const fl = await page.$eval('#crMenu [data-cr=file]', a => ({ href: a.getAttribute('href'), target: a.target, title: a.title, text: a.textContent }));
    ok(fl.href === 'client-file.html?t=' + EVENTS[0].token && fl.target === '_blank' && /ציר זמן מלא/.test(fl.text) && /מסמך תיעוד/.test(fl.title) && !(await page.$('#pop')), 'three dots: the client file (client-file.html?t=<token>), in a new tab, with its tooltip; the sheet stays closed', JSON.stringify(fl).slice(0, 160));
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    await page.click(RS + ' .c-dt'); await page.waitForSelector('#pop .pop');
    ok(await shown(page, '#crMenu') === 0 && await shown(page, '#crScrim') === 0, 'a click on the row opens "ניהול לקוח", no chooser popup');
    ok(await page.$eval('#pop .pop', p => p.dataset.t) === EVENTS[0].token, 'the row click opened this client');
    await page.click('#pop .mg-x'); await page.waitForTimeout(100);
    await page.focus(RS); await page.keyboard.press('Enter'); await page.waitForSelector('#pop .pop');
    ok(await shown(page, '#crMenu') === 0, 'Enter on the row: the same, no chooser');
    await page.click('#pop .mg-x'); await page.waitForTimeout(100);
    await page.click(RS + ' [data-go=manage]');
    await page.waitForSelector('#pop .pop'); await page.waitForTimeout(700);
    ok(await shown(page, '#crMenu') === 0, 'the manage icon opens the sheet, no chooser popup');
  } else {
    /* 06/12 Richard: on a phone a tap on the row opens the three choices first; "ניהול לקוח" opens the window */
    await page.click(RS + ' .c-n'); await page.waitForTimeout(400);
    ok(await shown(page, '#crMenu') === 1 && (await page.$$('#crMenu [data-cr]')).length === 3, 'phone: a tap on the row opens the three-choice chooser');
    await page.click('#crMenu [data-cr=manage]');
    await page.waitForSelector('#pop .pop'); await page.waitForTimeout(700);
    ok(await shown(page, '#crMenu') === 0, 'phone: "ניהול לקוח" in the chooser opens the window and closes the chooser');
    const mx = await page.$eval('#pop .pop', m => m.innerText);
    ok(/052-1234567/.test(mx) && mx.includes('₪379') && mx.includes('פרו') && mx.includes('היה מעולה'), 'the window: what the short row leaves out (phone, plan, paid, feedback)', mx.replace(/\s+/g, ' ').slice(0, 120));
    ok(await noHScroll(page), 'no horizontal scroll with the window open');
  }
  ok(await page.$eval('#pop .pop', p => p.dataset.t) === EVENTS[0].token, 'ניהול לקוח opens the manage popup for that client');
  const inv = await inventory(page);
  const missing = BASE.filter(x => !inv.includes(x));
  ok(!missing.length, 'every control of the old popup is present (' + BASE.length + ')', missing.join(', '));
  ok((await page.$eval('#popSum', b => b.textContent)).includes('מגיעים'), 'event state loaded into #popSum');
  ok((await page.$eval('#popMail', i => i.value)) === 'dana@example.com', 'email loaded into #popMail');
  const cats = await page.$$eval('#pop [data-mgcat]', bs => bs.map(b => b.textContent.trim()));
  ok(cats.join('|') === 'סקירה|שליחות והודעות|תשלומים ותוספות|לקוח ומסמכים', 'category navigation: ' + cats.join(' · '));
  const emoji = await page.$eval('#pop .pop', p => /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(p.innerText));
  ok(!emoji, 'no emoji icons in the popup');
  for (const cat of ['overview', 'sends', 'pay', 'client']) {
    const b = await page.$('#pop [data-mgcat="' + cat + '"]'); if (!b) { ok(false, 'category ' + cat + ' exists'); continue; }
    await b.click(); await page.waitForTimeout(cat === 'sends' ? 400 : cat === 'client' || cat === 'pay' ? 1200 : 150);
    await mgFoldsOpen(page, cat); await page.waitForTimeout(150);   /* what the old categories showed at once is partly behind "עוד" now: open it, so the checks below see the same controls */
    ok(await page.$eval('#pop [data-mgp="' + cat + '"]', p => !p.hidden) && await page.$$eval('#pop [data-mgp]:not([hidden])', ps => ps.length) === 1, cat + ': only its panel shows');
    ok(await noHScroll(page), cat + ': no horizontal page scroll');
    const ov = await page.evaluate(() => { const m = document.querySelector('#pop .mg-main'), r = m.getBoundingClientRect(); const bad = [...m.querySelectorAll('*')].filter(el => { if (!el.offsetParent) return false; const q = el.getBoundingClientRect(); return q.width && (q.left < r.left - 1 || q.right > r.right + 1); }).map(el => el.tagName + '.' + el.className); return { sw: m.scrollWidth <= m.clientWidth + 1, bad: bad.slice(0, 3) }; });
    ok(ov.sw && !ov.bad.length, cat + ': nothing sticks out sideways', ov.bad.join(', '));
    const [prad, pwho] = await maxRadius(page, '#pop');
    ok(prad <= 8, cat + ': radius ≤ 8px', prad + 'px ' + pwho);
    const min = vw < 600 ? 44 : 36;
    const small = await page.evaluate((min) => [...document.querySelectorAll('#pop .mg-main button, #pop .mg-main a.mg-btn, #pop .mg-main label.mg-btn, #pop .mg-main select.mg-in, #pop .mg-main input.mg-in')].filter(b => b.offsetParent && !b.closest('.opsEdit') && !b.closest('#popSb') && !b.closest('#popSum') && !b.closest('#popCalls') && b.getBoundingClientRect().height < min).map(b => (b.textContent || b.id).trim().slice(0, 20)), min);
    ok(!small.length, cat + ': targets ≥ ' + min + 'px', small.join(', '));
    /* 28/11: every button says what it does and what follows */
    const tips = await page.evaluate(() => [...document.querySelectorAll('#pop button, #pop a.mg-btn, #pop label.mg-btn')].filter(b => b.getClientRects().length).map(b => ({ n: (b.textContent || b.getAttribute('aria-label') || b.className).trim().slice(0, 24), tip: b.dataset.tip || '', title: b.title })));
    const bare = tips.filter(x => x.tip.length < 12 || x.title !== x.tip);
    ok(tips.length >= 8 && !bare.length, cat + ': every button has a tooltip (' + tips.length + ')', bare.map(x => x.n).join(', '));
    ok(await shown(page, '#pop select, #pop input[type=date]') === 0, cat + ': no native select or date input');
    if (shots) await page.screenshot({ path: path.join(shots, 'popup-' + cat + '-' + tag + '.png') });
  }
  ok((await page.$eval('#popSum', b => b.textContent)).includes('סבב שיחות') && (await page.$eval('#popSb', b => b.textContent)).length > 40, 'state: sends table + send board filled');
  {
    /* 28/11 "מסמכים ותיעוד": the client's invoices, and the calls with the client's own number (the terms proof has its own run below) */
    const d0 = pg0;
    await page.click('#pop [data-mgcat="pay"]'); await page.waitForTimeout(1000);   /* the invoices are in "תשלומים ותוספות" */
    const inv = await page.$$eval('#popInv .mg-doc', ds => ds.map(d => ({ t: d.innerText.replace(/\s+/g, ' '), href: d.querySelector('a').getAttribute('href'), target: d.querySelector('a').target })));
    ok(inv.length === 2 && inv[0].href === 'https://www.greeninvoice.co.il/d/10231' && inv[1].href === 'https://www.greeninvoice.co.il/d/10240' && inv.every(i => i.target === '_blank') && /רכישה · 10231/.test(inv[0].t) && /₪379/.test(inv[0].t) && /תוספת · 10240/.test(inv[1].t), 'docs: a link to each invoice of the event (purchase + add-on), with number, date and sum; a link that is not https is left out', inv.map(i => i.t).join(' | '));
    ok(await shown(page, '#pop [data-mgp="pay"] [data-ops="invoice_resend"]') === 1 && await page.$$eval('#pop [data-ops="invoice_resend"]', b => b.length) === 1, 'docs: "שליחת חשבונית מחדש" sits beside the invoices (once in the sheet)');
    await page.click('#pop [data-mgcat="client"]'); await page.waitForSelector('#popCalls .x-row[data-i]'); await page.waitForTimeout(500);   /* the terms proof, the calls and the client file are in "לקוח ומסמכים" */
    ok(await page.$eval('#popConsG', g => g.hidden), 'docs: while the terms-proof route is not deployed (404) the block is not shown');
    const cl = calls.slice(d0).filter(c => c.name === 'calls-log');
    ok(cl.length === 2 && cl.every(c => c.b.q === '521234567' && c.b.queue === false) && cl[1].b.cursor === 'c1' && !calls.slice(d0).some(c => c.name === 'calls-totals'), 'docs: the calls are read once per client (redraws of the sheet do not read again) by the client\'s number only, no queue, no totals, walking every page of the range', JSON.stringify(cl.map(c => [c.b.q, c.b.cursor, c.b.from])));
    const rows = await page.$$eval('#popCalls .x-row[data-i]', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ')));
    ok(rows.length >= 1 && rows.join(' ').includes('דנה ואבי') && await shown(page, '#popCalls .x-tot, #popCalls .x-bar, #popCalls .x-kpis') === 0, 'docs: the calls log\'s own rows, without its totals and filter bar', rows.join(' | ').slice(0, 160));
    await page.click('#popCalls .x-row[data-i]'); await page.waitForSelector('#popCalls .x-exp'); await page.waitForTimeout(300);
    const ex = await page.$eval('#popCalls .x-exp', x => x.innerText.replace(/\s+/g, ' '));
    ok(/הורדת הקלטה/.test(ex) && /העתק קישור/.test(ex) && /שלום דנה/.test(ex), 'docs: a call opens in place with the log\'s player row: download, copy link, transcript', ex.slice(0, 140));
    const pf = await page.$eval('#popFile', a => ({ href: a.getAttribute('href'), target: a.target, tip: a.dataset.tip, first: a.closest('.mg-g') === document.querySelector('#pop [data-mgp="client"] .mg-g'), primary: a.classList.contains('p'), t: a.textContent.trim() }));
    ok(pf.href === 'client-file.html?t=' + EVENTS[0].token && pf.target === '_blank' && pf.first && pf.primary && pf.t === 'תיק לקוח · ציר זמן מלא' && pf.tip.startsWith('כל ההודעות, השיחות, התשלומים והפעולות של הלקוח בלוח, עם מי ביצע כל פעולה, ואפשרות להוריד מסמך תיעוד'), 'docs: "תיק לקוח · ציר זמן מלא" on top of the category, the primary button, new tab, with the tooltip', JSON.stringify(pf).slice(0, 200));
    ok(await page.$eval('#popCallsAll', a => a.getAttribute('href')) === 'admin.html?view=calls&ev=' + EVENTS[0].token.slice(0, 8) && await page.$eval('#popCallsAll', a => a.target === '_blank'), 'docs: "כל השיחות של האירוע" opens the calls log on this event (first 8 of the token)');
    ok(await noHScroll(page) && await page.$eval('#pop .mg-main', m => m.scrollWidth <= m.clientWidth + 1), 'docs: nothing wider than the sheet');
    if (shots) await page.screenshot({ path: path.join(shots, 'popup-docs-calls-' + tag + '.png') });
  }
  {
    /* what the tooltips say is the code path: spot checks against the handlers */
    const T = await page.evaluate(() => { const o = {}; document.querySelectorAll('#pop [data-tip]').forEach(b => { const k = b.dataset.act || b.dataset.ops || b.dataset.pin || b.dataset.mgcat || ''; if (k) o[k] = b.dataset.tip; }); return o; });
    ok(/לא נוצר חיוב ולא נשלחת חשבונית/.test(T.mark_paid || '') && /שואל לפני/.test(T.mark_paid), 'tooltip "סימון שולם": only the mark, no charge, no invoice', T.mark_paid);
    ok(/חשבונית הקיימת/.test(T.invoice_resend || '') && /21:00/.test(T.invoice_resend), 'tooltip "שליחת חשבונית מחדש": the existing invoice, by WhatsApp, not in quiet hours');
    ok(/כולל תשובות שכבר התקבלו/.test(T.reset || '') && /נחסמת/.test(T.reset), 'tooltip "איפוס רשימה": answers go too; blocked after the invitations went out');
    ok(/10:00 ל-20:00/.test(T['shir-demo'] || '') && /עכשיו/.test(T['shir-demo']), 'tooltip "שיחת דוגמה": calls the client now, 10:00–20:00 only');
    ok(/בלי חיוב ובלי חשבונית/.test(T.guests || '') && /בלי חיוב/.test(T.extrasend || '') && /בלי חיוב/.test(T.calls || ''), 'tooltips of the add-ons: free, no invoice');
    ok(/מהמספר של נועה/.test(T['link-dashboard'] || '') && /מייל/.test(T['link-dashboard']) && /בלי שאלה/.test(T['link-dashboard']), 'tooltip "שלח קישור ללוח": one WhatsApp from Noa\'s number, also by mail, sent at once');
    ok(/לא נשלח כלום/.test(T['copy-upload'] || '') && /לא נשלח כלום/.test(T.fblinks || ''), 'tooltips of the copy buttons: nothing is sent');
    if (desk) {
      await page.click('#pop [data-mgcat="pay"]'); await page.waitForTimeout(100);   /* "סימון שולם" is in "תשלומים ותוספות" */
      await page.hover('#pop [data-ops="mark_paid"]'); await page.waitForSelector('.mg-tip.in');
      const tp = await page.evaluate(() => { const t = document.querySelector('.mg-tip'), b = document.querySelector('#pop [data-ops="mark_paid"]'), r = t.getBoundingClientRect(); return { same: t.textContent === b.dataset.tip, native: b.hasAttribute('title'), inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, rad: parseFloat(getComputedStyle(t).borderTopLeftRadius) }; });
      ok(tp.same && !tp.native && tp.inside && tp.rad <= 8, 'hover shows our tooltip (not the browser\'s) with the button\'s text', JSON.stringify(tp));
      if (shots) await page.screenshot({ path: path.join(shots, 'popup-tooltip-' + tag + '.png') });
      await page.mouse.move(5, 5); await page.waitForTimeout(250);
      ok(await page.$('.mg-tip.in') === null && await page.$eval('#pop [data-ops="mark_paid"]', b => b.title === b.dataset.tip), 'it goes away with the mouse; the title attribute is back');
      await page.focus('#pop [data-mgcat="pay"]'); await page.keyboard.press('Tab'); await page.waitForTimeout(150);
      ok(await page.evaluate(() => { const t = document.querySelector('.mg-tip.in'); return !!t && t.textContent === document.activeElement.dataset.tip; }), 'keyboard focus shows the tooltip of the focused button');
      await page.keyboard.press('Escape'); await page.waitForSelector('#pop .pop', { state: 'detached' }).catch(() => {});
      await openManageOf(EVENTS[0].token); await page.waitForTimeout(500);
    } else {
      /* a long press on a touch screen writes the line under the button's group and does not press the button */
      await page.click('#pop [data-mgcat="client"]'); await page.waitForTimeout(100); await mgFold(page, 'dz');   /* "סמן לא פעיל" is in "לקוח ומסמכים", inside the closed danger zone */
      const c0 = calls.length;
      await page.evaluate(() => { const b = document.querySelector('#pop [data-act="active"]'), r = b.getBoundingClientRect(), o = { bubbles: true, pointerType: 'touch', clientX: r.left + 20, clientY: r.top + 20, pointerId: 7 }; b.dispatchEvent(new PointerEvent('pointerdown', o)); setTimeout(() => { b.dispatchEvent(new PointerEvent('pointerup', o)); b.click(); }, 700); });
      await page.waitForSelector('#mgHelp'); await page.waitForTimeout(400);
      const hp = await page.evaluate(() => { const h = document.getElementById('mgHelp'), b = document.querySelector('#pop [data-act="active"]'); return { text: h.textContent.includes(b.dataset.tip), vis: h.getClientRects().length > 0, after: !!(b.closest('.mg-acts').nextElementSibling === h) }; });
      ok(hp.text && hp.vis && hp.after, 'a long press writes the button\'s explanation under its group', JSON.stringify(hp));
      ok(!calls.slice(c0).some(c => c.name === 'client-active'), 'the long press itself does not press the button');
      if (shots) await page.screenshot({ path: path.join(shots, 'popup-longpress-' + tag + '.png') });
    }
  }
  // the old handlers still fire: a click on "שלח קישור ללוח" posts client-link for this token
  page.once('dialog', d => d.accept());
  await page.click('#pop [data-mgcat="overview"]'); await mgFold(page, 'ov-send');   /* "שלח קישור ללוח" is in "סקירה" → קישורים, behind "שליחת קישורים ללקוח" */
  const before = calls.length;
  await page.click('#pop [data-act="link-dashboard"]'); await page.waitForTimeout(400);
  const hit = calls.slice(before).find(c => c.name === 'client-link');
  ok(hit && hit.b.token === EVENTS[0].token && hit.b.kind === 'dashboard', 'שלח קישור ללוח → client-link (same handler)');
  ok(await page.$eval('#pop [data-mgp="overview"]', p => !p.hidden), 'the redraw after an action keeps the chosen category');
  await page.click('#pop [data-mgcat="client"]');   /* the entry code is in "לקוח ומסמכים" */
  await page.click('#pop [data-pin="toggle"]'); await page.waitForTimeout(300);
  ok((await page.$eval('#popPinV', v => v.textContent)).includes('4821'), 'הצג shows the entry code (same handler)');
  await page.click('#pop .mg-x'); await page.waitForTimeout(100);
  ok(!(await page.$('#pop')), 'close button closes the popup');
  // a client who stopped: the conditional buttons of the old popup (ביטול ההודעה לאורחים / שחרור עצירת לקוח) are there
  await openManageOf(EVENTS[4].token); await page.waitForTimeout(300);
  ok(await page.$('#pop [data-act="notice-cancel"]') && await page.$('#pop [data-act="client-stop-lift"]') && !(await page.$('#pop [data-act="freeze"]')), 'client stop: notice-cancel + client-stop-lift instead of freeze');
  ok(await page.$eval('#pop [data-mgp="overview"]', p => !p.hidden) && await page.$$eval('#pop [data-mgp]:not([hidden])', ps => ps.length) === 1, 'a new client opens on סקירה');
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  ok(!(await page.$('#pop')), 'Escape closes the popup');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}

/* ════ leads ════ */
if (want('leads')) for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + 'x' + vh + '-' + scheme, desk = vw > 1240;
  console.log('\nלידים ' + tag);
  const { page, cx, errs } = await open('/next/leads.html', { width: vw, height: vh }, scheme);
  await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(300);
  const n0 = await page.$$eval('#rows .lead[data-p]', r => r.length);
  ok(n0 === 4, 'lead rows render', n0);
  const R = '#rows .lead[data-p="m972521111111"]';
  const r = await page.$(R);
  ok(await r.$eval('a[data-chat]', a => a.getAttribute('href')) === 'inbox.html#p=972521111111&only=1', 'chat bubble → inbox with the phone, this conversation only');
  ok(await r.$eval('a[href^="tel:"]', a => a.getAttribute('href')) === 'tel:+972521111111', 'phone icon is a tel: link');
  ok(await shown(page, R + ' a[data-chat]') === 1 && await shown(page, R + ' a[href^="tel:"]') === 1, 'both icons are on screen in the row');
  if (desk) {
    ok(await shown(page, R + ' a[href^="https://wa.me/972521111111"]') === 1, 'the WhatsApp action is in the row');
    ok(await shown(page, R + ' .stc[data-im-host]') === 1 && await shown(page, R + ' .im-btn.ow') === 1 && await shown(page, R + ' .im-btn.fu') === 1, 'status / owner / follow-up controls in the row (our own triggers)');
  } else {
    ok(await shown(page, R + ' .acts, ' + R + ' .im-btn, ' + R + ' .stc, ' + R + ' .note, ' + R + ' .ev') === 0, 'phone row: no buttons, selects, dates or notes in the row');
    ok(await shown(page, R + ' .mp') === 1 && (await page.$eval(R + ' .mp', e => e.textContent)) === 'שיחה חוזרת', 'phone row: the status as a pill');
  }
  ok(await shown(page, 'select, input[type=date]') === 0, 'no native select or date input on screen');
  ok(await noHScroll(page), 'no horizontal scroll');
  const [rad, who] = await maxRadius(page, '#rows');
  ok(rad <= 8, 'radius ≤ 8px in the list', rad + 'px ' + who);
  if (shots) await page.screenshot({ path: path.join(shots, 'leads-' + tag + '.png'), fullPage: vw < 600 });
  await page.fill('#q', 'יוסי'); await page.waitForTimeout(100);
  ok(await page.$$eval('#rows .lead[data-p]', r => r.length) === 1, 'search "יוסי" leaves 1 row');
  await page.fill('#q', ''); await page.waitForTimeout(100);
  if (desk) {
    await page.click(R + ' .acts [data-tog]'); await page.waitForTimeout(150);
    ok(await page.$eval('#more-m972521111111', m => m.classList.contains('on')), 'notes drawer still opens');
    ok(await shown(page, '#lsheet') === 0, 'desktop: a click on the row does not open the sheet');
    /* the status menu: our popover, each status as its coloured pill, a check on the current one */
    await page.click(R + ' .stc'); await page.waitForSelector('.im-pop.in');
    const m = await page.evaluate(() => { const p = document.querySelector('.im-pop'), cs = getComputedStyle(p), os = [...p.querySelectorAll('.im-o')]; const cur = os.filter(o => o.getAttribute('aria-selected') === 'true'); return { n: os.length, pills: os.filter(o => { const x = o.querySelector('.im-pl'); return x && getComputedStyle(x).backgroundColor !== 'rgba(0, 0, 0, 0)'; }).length, cur: cur.map(o => o.textContent.trim()).join(), check: cur.length === 1 && getComputedStyle(cur[0].querySelector('.im-ck')).visibility === 'visible', rad: parseFloat(cs.borderTopLeftRadius), font: cs.fontFamily, pill: getComputedStyle(os[0].querySelector('.im-pl')).backgroundColor, rowPill: getComputedStyle(document.querySelector('#rows .lead[data-p="m972522222222"] .stc')).backgroundColor, bg: cs.backgroundColor, card: getComputedStyle(document.querySelector('.list')).backgroundColor }; });
    ok(m.n === BOARD_FX.status.length && m.pills === m.n, 'status menu: the board\'s ' + BOARD_FX.status.length + ' statuses, each a coloured pill', m.n + '/' + m.pills);
    ok(m.cur === 'שיחה חוזרת' && m.check, 'status menu: a check mark on the current status', m.cur);
    ok(m.pill === m.rowPill, 'status menu: "חדש" has the colour of the row\'s "חדש"', m.pill + ' vs ' + m.rowPill);
    ok(m.rad <= 8 && /Heebo/.test(m.font) && m.bg === m.card, 'status menu: our card surface, our font, radius ≤ 8px', m.rad + ' ' + m.bg);
    if (shots) await page.screenshot({ path: path.join(shots, 'leads-status-menu-' + tag + '.png') });
    /* keyboard: arrows move, type-ahead jumps, Esc closes and gives the focus back, Enter chooses */
    await page.keyboard.press('ArrowDown');
    ok(await page.$eval('.im-pop .im-o.im-a', o => o.textContent.trim()) === 'נשלח פרטים', 'menu keyboard: ↓ moves to the next status (the order of monday\'s own menu)');
    await page.evaluate(() => { for (const k of 'לא ר') document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });   /* a Hebrew keyboard: one keydown per letter (playwright's type() would insert text without key events) */
    ok(await page.$eval('.im-pop .im-o.im-a', o => o.textContent.trim()) === 'לא רלוונטי', 'menu keyboard: typing jumps to the status');
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    ok(!(await page.$('.im-pop')) && await page.evaluate((R) => document.activeElement === document.querySelector(R + ' .stc'), R), 'menu keyboard: Esc closes, focus back on the status', await page.evaluate(() => document.activeElement.outerHTML.slice(0, 90)));
    await page.keyboard.press('Enter'); await page.waitForSelector('.im-pop.in');
    await page.mouse.click(700, 80); await page.waitForTimeout(100);
    ok(!(await page.$('.im-pop')), 'menu: a click outside closes it');
    let c0 = calls.length;
    await page.focus(R + ' .stc'); await page.keyboard.press('ArrowDown'); await page.waitForSelector('.im-pop.in');
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    let hit = lastEdit(c0);
    ok(hit && hit.id === 'm972521111111' && hit.f.status === 'לא ענה' && hit.base.status === 'שיחה חוזרת', 'a status chosen from the menu is saved to monday: POST crm/leads/<id> {fields:{status}}, with the value it replaced as base', hit && JSON.stringify(hit.f));
    ok((await page.$eval(R + ' .stc', e => e.innerText.trim())) === 'לא ענה', 'the row shows the new status');
    c0 = calls.length; await pick(page, R + ' .im-btn.ow', 'נועה');
    hit = lastEdit(c0); ok(hit && hit.f.owner === 'נועה', 'owner from the menu → fields.owner');
    /* the follow-up date: our calendar, not the browser's */
    c0 = calls.length; await page.click(R + ' .im-btn.fu'); await page.waitForSelector('.im-pop.im-cal.in');
    ok(await page.$$eval('.im-pop .im-d', d => d.length) >= 28 && await page.$('.im-pop .im-d.cur') !== null, 'follow-up opens our calendar with the current date marked');
    if (shots) await page.screenshot({ path: path.join(shots, 'leads-date-menu-' + tag + '.png') });
    await page.click('.im-pop .im-d:not(.cur):not([disabled]) >> nth=14'); await page.waitForTimeout(300);
    hit = lastEdit(c0); ok(hit && /^\d{4}-\d{2}-15$/.test(hit.f.next), 'a day chosen in the calendar → fields.next (monday\'s מתי לחייג)', hit && hit.f.next);
    c0 = calls.length; await page.click(R + ' .im-btn.fu'); await page.waitForSelector('.im-pop.im-cal.in'); await page.click('.im-pop [data-clear]'); await page.waitForTimeout(300);
    hit = lastEdit(c0); ok(hit && hit.f.next === '', '"ללא תאריך" clears the follow-up');
    /* near the bottom of the window the menu opens upwards */
    await page.setViewportSize({ width: vw, height: 520 }); await page.waitForTimeout(150);
    const lastSt = '#rows .gbody:not([hidden]) .lead >> nth=-1';
    await page.locator(lastSt).evaluate(r => r.scrollIntoView({ block: 'end' })); await page.waitForTimeout(150);
    const tr = await page.locator(lastSt).locator('.stc').boundingBox();
    if (tr && tr.y > 250) { await page.locator(lastSt).locator('.stc').click(); await page.waitForSelector('.im-pop.in'); const pb = await page.locator('.im-pop').boundingBox(); ok(pb.y + pb.height <= tr.y + 1 && pb.y >= 0, 'menu flips up near the bottom of the window', Math.round(pb.y) + '+' + Math.round(pb.height) + ' above ' + Math.round(tr.y)); await page.keyboard.press('Escape'); }
    else ok(false, 'menu flips up near the bottom of the window', 'could not place a trigger low enough: ' + JSON.stringify(tr));
  }
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}

/* ════ leads on a phone: the list like the monday app + the lead's sheet (28/11) ════ */
if (want('phone')) for (const scheme of ['light', 'dark']) {
  console.log('\nלידים בטלפון 390x844-' + scheme + ' (12 לידים)');
  leadsFx = LEADS12;
  const { page, cx, errs } = await open('/next/leads.html', { width: 390, height: 844 }, scheme);
  await page.waitForSelector('#rows .lead[data-p]'); await page.waitForSelector('.ibar'); await page.waitForTimeout(400);
  const P = LEADS12[0].phone, ID = 'm' + P, R = '#rows .lead[data-p="' + ID + '"]';
  const g = await page.evaluate(() => {
    const bar = document.querySelector('.ibar').getBoundingClientRect(), top = document.querySelector('.bar').getBoundingClientRect().bottom;
    const rs = [...document.querySelectorAll('#rows .lead')].map(r => r.getBoundingClientRect());
    return { n: rs.length, tab: Math.round(bar.top), full: rs.filter(r => r.top >= top - 1 && r.bottom <= bar.top + 0.5).length, hmax: Math.max(...rs.map(r => r.height)), hmin: Math.min(...rs.map(r => r.height)) };
  });
  ok(g.n === 12, '12 lead rows', g.n);
  ok(g.tab > 700 && g.tab < 844, 'the bottom tab bar is there', 'top ' + g.tab);
  ok(g.full >= 8, '≥ 8 whole rows in the first screen, between the search bar and the tab bar', g.full);
  ok(g.hmax <= 72 && g.hmin >= 56, 'row height 56–72px', g.hmin + '–' + g.hmax);
  const row = await page.evaluate((R) => { const r = document.querySelector(R), vis = (e) => e.getClientRects().length > 0; return { kids: [...r.children].filter(vis).map(c => c.className.replace('cell ', '')), name: r.querySelector('.n .t').textContent, bold: getComputedStyle(r.querySelector('.n')).fontWeight, sub: r.querySelector('.n .ms').textContent, fx: vis(r.querySelector('.n .fx')), pill: r.querySelector('.mp').textContent, pillBg: getComputedStyle(r.querySelector('.mp')).backgroundColor, ic: [...r.querySelectorAll('.lic')].map(a => Math.round(a.getBoundingClientRect().width) + 'x' + Math.round(a.getBoundingClientRect().height)), num: vis(r.querySelector('.lph .ph')), ctl: [...r.querySelectorAll('button,select,input,.stc')].filter(vis).length, order: r.querySelector('.n').getBoundingClientRect().right > r.querySelector('.mp').getBoundingClientRect().right && r.querySelector('.mp').getBoundingClientRect().left > r.querySelector('.lic').getBoundingClientRect().right - 1 }; }, R);
  ok(row.kids.join() === 'n,c-mp,c-ph' && row.ctl === 0 && !row.fx && !row.num, 'a row is the name, the status pill and the two icons, nothing else', row.kids.join() + ' ctl ' + row.ctl);
  ok(row.name === 'דנה לוי' && +row.bold >= 600, 'the name, bold');
  ok(row.sub === 'חתונה · נכנס 10.11.26 · מטא', 'one quiet line: event type · date · source', row.sub);
  ok(row.pill === 'שיחה חוזרת' && row.pillBg === 'rgb(157, 80, 221)', 'status pill in the monday colour of the status', row.pill + ' ' + row.pillBg);
  ok(row.order, 'RTL: name first, then the pill, the icons at the row\'s end');
  ok(row.ic.length === 2 && row.ic.every(x => x === '44x44'), 'chat + call icons, 44px targets', row.ic.join());
  ok(await page.$eval(R + ' a[data-chat]', a => a.getAttribute('href')) === 'inbox.html#p=' + P + '&only=1', 'chat icon → the inbox on this lead only');
  ok(await page.$eval(R + ' a[href^="tel:"]', a => a.getAttribute('href')) === 'tel:+' + P, 'call icon → tel:');
  ok(await shown(page, '#rows .lead[data-p="m12345"] .lic') === 0 && await shown(page, '#rows .lead[data-p="m12345"] .mp') === 1, 'a lead without a real phone: no icons, the row still there');
  ok(await shown(page, 'select, input[type=date]') === 0, 'no native select or date input on screen');
  ok(await noHScroll(page), 'no horizontal scroll');
  const bar = await page.evaluate(() => { const t = document.getElementById('tiles'), q = document.getElementById('q').getBoundingClientRect(), tr = t.getBoundingClientRect(), tops = new Set([...t.children].map(c => Math.round(c.getBoundingClientRect().top))); return { above: q.bottom <= tr.top, oneLine: tops.size === 1, scrolls: t.scrollWidth > t.clientWidth, h: Math.round(tr.height), chipH: Math.min(...[...t.children].map(c => c.getBoundingClientRect().height)), qh: q.height, src: document.querySelector('.im-btn.msrc').getBoundingClientRect().height }; });
  ok(bar.above && bar.oneLine && bar.scrolls && bar.h <= 48, 'search on top, the status chips under it in one line that scrolls sideways', JSON.stringify(bar));
  ok(bar.chipH >= 44 && bar.qh >= 44 && bar.src >= 44, 'search, source filter and chips are 44px targets');
  if (shots) await page.screenshot({ path: path.join(shots, 'leads-list-390x844-' + scheme + '.png') });
  /* group headers still fold */
  await page.click('#rows .grp[data-g="חם"]'); await page.waitForTimeout(100);
  ok(await page.$$eval('#rows .lead', r => r.filter(x => x.getClientRects().length).length) === 8, 'a group header folds its rows');
  await page.click('#rows .grp[data-g="חם"]'); await page.waitForTimeout(100);
  /* the search stays in reach after scrolling, under the fixed top bar */
  await page.evaluate(() => window.scrollTo(0, 420)); await page.waitForTimeout(150);
  const stick = await page.evaluate(() => { const q = document.getElementById('q'), r = q.getBoundingClientRect(), top = document.querySelector('.ibar-top'), tb = top && top.getClientRects().length ? top.getBoundingClientRect().bottom : 0; return { hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === q, y: Math.round(r.top), tb: Math.round(tb), scrolled: window.scrollY }; });
  ok(stick.scrolled > 100 && stick.hit && stick.y >= stick.tb && stick.y < 120, 'after scrolling, the search is still on top and not under the fixed bar', JSON.stringify(stick));
  /* the last row clears the tab bar */
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(150);
  const end = await page.evaluate(() => { const rs = document.querySelectorAll('#rows .lead'), l = rs[rs.length - 1].getBoundingClientRect(), b = document.querySelector('.ibar').getBoundingClientRect(); const a = rs[rs.length - 1].querySelector('.n'), ar = a.getBoundingClientRect(); return { bottom: Math.round(l.bottom), tab: Math.round(b.top), hit: rs[rs.length - 1].contains(document.elementFromPoint(ar.left + ar.width / 2, ar.top + ar.height / 2)) }; });
  ok(end.bottom <= end.tab && end.hit, 'scrolled to the end, the last row is above the tab bar and can be tapped', JSON.stringify(end));
  await page.evaluate(() => window.scrollTo(0, 0));
  /* filters */
  await page.click('#tiles .chip[data-st="חדש"]'); await page.waitForTimeout(100);
  ok(await page.$$eval('#rows .lead', r => r.length) === 3, 'a status chip filters the list');
  await page.click('#tiles .chip[data-st="all"]');
  await pick(page, '.im-btn.msrc', 'גוגל');
  ok(await page.$$eval('#rows .lead', r => r.length) === 6, 'the source filter (our menu, a sheet on the phone) filters the list');
  await pick(page, '.im-btn.msrc', 'כל המקורות');
  await page.fill('#q', 'מזרחי'); await page.waitForTimeout(100);
  ok(await page.$$eval('#rows .lead', r => r.length) === 1, 'search finds one lead');
  await page.fill('#q', ''); await page.waitForTimeout(100);
  ok((await page.$eval('#tiles .chip[data-st="all"] b', b => b.textContent)) === '12', 'the chip counts are there');
  /* a tap on the chat icon is a link, not the sheet */
  await page.evaluate((R) => { const a = document.querySelector(R + ' a[data-chat]'); a.addEventListener('click', e => e.preventDefault(), { once: true }); a.click(); }, R);
  ok(await shown(page, '#lsheet') === 0, 'the chat icon does not open the sheet');
  /* the sheet */
  await page.click(R + ' .n'); await page.waitForSelector('#lsheet.in'); await page.waitForTimeout(450);
  const sh = await page.evaluate((P) => {
    const s = document.querySelector('#lsheet .lsh'), vis = (e) => !!e && e.getClientRects().length > 0, q = (x) => s.querySelector(x), r = s.getBoundingClientRect();
    return { title: q('#lsN').textContent, sub: q('.ls-t small').textContent, phone: vis(q('[data-f=phone]')) && q('[data-f=phone]').textContent, event: vis(q('[data-f=event]')) && q('[data-f=event]').textContent, source: vis(q('[data-f=source]')) && q('[data-f=source]').textContent,
      st: vis(q('.stc[data-im-host]')) && q('.stc').innerText.trim(), ow: vis(q('.im-btn.ow')) && q('.im-btn.ow').textContent.trim(), fu: vis(q('.im-btn.fu')), pr: vis(q('input.pr')), reach: vis(q('[data-reach]')) && q('[data-reach]').textContent.trim(),
      notes: [...s.querySelectorAll('ul.nl li')].map(l => l.textContent).join('|'), text: s.innerText, add: vis(q('.add input')) && vis(q('.add [data-add]')), chat: q('.ls-q a[data-chat]') && q('.ls-q a[data-chat]').getAttribute('href'), tel: q('.ls-q a[href^="tel:"]') && q('.ls-q a[href^="tel:"]').getAttribute('href'), wa: q('.ls-q a[href^="https://wa.me/"]') && q('.ls-q a[href^="https://wa.me/"]').getAttribute('href'),
      x: vis(q('.ls-x')), bottom: Math.round(r.bottom), top: Math.round(r.top), w: Math.round(r.width), role: s.getAttribute('role'), bodyLock: getComputedStyle(document.documentElement).overflow };
  }, P);
  ok(sh.title === 'דנה לוי' && sh.sub === 'חתונה · נכנס 10.11.26 · מטא' && sh.role === 'dialog', 'a tap on the row opens the lead\'s sheet', sh.title);
  ok(sh.bottom === 844 && sh.w === 390 && sh.top >= 20, 'it is a bottom sheet: full width, from the bottom edge', sh.top + '..' + sh.bottom);
  ok(/052/.test(sh.phone) && sh.event === 'חתונה' && sh.source === 'מטא', 'sheet: phone, event, source', [sh.phone, sh.event, sh.source].join(' · '));
  ok(sh.st === 'שיחה חוזרת' && sh.ow === 'שלו' && sh.fu && sh.pr && sh.reach === 'ניסינו להשיג', 'sheet: status, owner, when to call, price, "ניסינו להשיג"', [sh.st, sh.ow, sh.fu, sh.pr, sh.reach].join(' · '));
  ok(sh.notes.includes('לחזור אחרי 18:00') && sh.add, 'sheet: the notes and "add a note"', sh.notes);
  ok(sh.chat === 'inbox.html#p=' + P + '&only=1' && sh.tel === 'tel:+' + P && sh.wa === 'https://wa.me/' + P, 'sheet: inbox, call and WhatsApp', [sh.chat, sh.tel, sh.wa].join(' '));
  ok(await page.$eval('#lsheet .ls-q a[data-file]', (a, P) => a.getAttribute('href') === 'client-file.html?p=' + P && a.target === '_blank' && a.textContent.trim() === 'תיק' && /ציר|מסמך תיעוד/.test(a.title) && a.getBoundingClientRect().height >= 44, P), 'sheet: "תיק" opens the client file by the lead\'s phone (client-file.html?p=<972…>) in a new tab');
  ok(sh.text.includes('dana@example.com') && sh.text.includes('fb / paid / AS04') && sh.text.includes('שלח טופס'), 'sheet: the lead\'s mail, raw source and stage');
  await page.waitForTimeout(300);
  ok((await page.$eval('#lsheet [data-mup]', m => m.textContent)).includes('עדכון ממאנדיי') && (await page.$eval('#lsheet [data-tl]', m => m.textContent)).includes('חדש → שיחה חוזרת'), 'sheet: the monday updates and the lead\'s history load into it');
  ok(sh.bodyLock === 'hidden', 'the page behind does not scroll');
  ok(await shown(page, '#lsheet select, #lsheet input[type=date]') === 0, 'sheet: no native select or date input');
  const [srad, swho] = await maxRadius(page, '#lsheet'); ok(srad <= 8, 'sheet: radius ≤ 8px', srad + 'px ' + swho);
  const small = await page.evaluate(() => [...document.querySelectorAll('#lsheet button, #lsheet a, #lsheet .stc, #lsheet .add input')].filter(b => b.getClientRects().length && (b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44)).map(b => (b.textContent || b.className).trim().slice(0, 16)));
  ok(!small.length, 'sheet: every target ≥ 44px', small.join(', '));
  ok(await noHScroll(page) && await page.$eval('#lsB', b => b.scrollWidth <= b.clientWidth + 1), 'sheet: no sideways scroll');
  if (shots) await page.screenshot({ path: path.join(shots, 'leads-detail-390x844-' + scheme + '.png') });
  /* status from the sheet: our menu as a bottom sheet with 44px rows */
  let c0 = calls.length;
  await page.click('#lsheet .stc'); await page.waitForSelector('.im-pop.in'); await page.waitForTimeout(200);
  const mm = await page.evaluate(() => { const p = document.querySelector('.im-pop'), r = p.getBoundingClientRect(); return { bottom: Math.round(r.bottom), w: Math.round(r.width), rowH: Math.min(...[...p.querySelectorAll('.im-o')].map(o => o.getBoundingClientRect().height)), n: p.querySelectorAll('.im-o').length, onTop: p.contains(document.elementFromPoint(195, r.top + 60)) }; });
  ok(mm.bottom === 844 && mm.w === 390 && mm.rowH >= 44 && mm.n === BOARD_FX.status.length && mm.onTop, 'the status menu is a bottom sheet over the lead, 44px rows', JSON.stringify(mm));
  if (shots) await page.screenshot({ path: path.join(shots, 'leads-status-menu-390x844-' + scheme + '.png') });
  await page.locator('.im-pop .im-o').filter({ hasText: /^\s*לא ענה\s*$/ }).click(); await page.waitForTimeout(350);
  let hit = lastEdit(c0);
  ok(hit && hit.id === ID && hit.f.status === 'לא ענה', 'status change from the sheet is saved to monday', hit && JSON.stringify(hit.f));
  ok((await page.$eval('#lsheet .stc', e => e.innerText.trim())) === 'לא ענה' && (await page.$eval(R + ' .mp', e => e.textContent)) === 'לא ענה' && await shown(page, '#lsheet') === 1, 'the sheet stays open and shows the new status, so does the row\'s pill');
  c0 = calls.length; await pick(page, '#lsheet .im-btn.ow', 'נועה');
  hit = lastEdit(c0); ok(hit && hit.f.owner === 'נועה' && (await page.$eval('#lsheet .im-btn.ow', e => e.textContent.trim())) === 'נועה', 'owner change from the sheet');
  c0 = calls.length; await page.click('#lsheet .im-btn.fu'); await page.waitForSelector('.im-pop.im-cal.in'); await page.waitForTimeout(200);
  ok(await page.$eval('.im-pop', p => Math.round(p.getBoundingClientRect().bottom) === 844 && [...p.querySelectorAll('.im-d')].every(d => d.getBoundingClientRect().height >= 44)), 'the follow-up calendar is a bottom sheet, 44px days');
  await page.click('.im-pop [data-clear]'); await page.waitForTimeout(350);
  hit = lastEdit(c0); ok(hit && hit.f.next === '', 'follow-up change from the sheet', hit && JSON.stringify(hit.f));
  c0 = calls.length; await page.fill('#lsheet .add input', 'הערה מהטלפון'); await page.click('#lsheet .add [data-add]'); await page.waitForTimeout(350);
  hit = lastEdit(c0); ok(hit && hit.f.note === 'הערה מהטלפון' && (await page.$eval('#lsheet ul.nl', u => u.textContent)).includes('הערה מהטלפון'), 'a note added from the sheet is saved (monday\'s הערות) and listed');
  /* the end of the sheet is above everything: the archive button can be tapped, the tab bar does not cover it */
  await page.$eval('#lsB', b => b.scrollTo(0, b.scrollHeight)); await page.waitForTimeout(100);
  const ar = await page.evaluate(() => { const b = document.querySelector('#lsheet .add [data-add]'); b.scrollIntoView({ block: 'end' }); const r = b.getBoundingClientRect(); return { hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b, bottom: Math.round(r.bottom) }; });
  ok(ar.hit && ar.bottom <= 844, 'the sheet\'s last button is not covered by the tab bar', JSON.stringify(ar));
  /* closing: X */
  await page.click('#lsheet .ls-x'); await page.waitForTimeout(450);
  ok(await shown(page, '#lsheet') === 0 && await page.evaluate(() => getComputedStyle(document.documentElement).overflow !== 'hidden'), 'X closes the sheet, the page scrolls again');
  /* closing: the phone's back button */
  await page.click('#rows .lead[data-p="m' + LEADS12[2].phone + '"] .n'); await page.waitForSelector('#lsheet.in'); await page.waitForTimeout(350);
  ok((await page.$eval('#lsheet .ls-q a[data-ev]', a => a.getAttribute('href'))) === '/dashboard.html?t=' + T(3) , 'a lead that became a client: "האירוע" opens its board');
  await page.goBack(); await page.waitForTimeout(450);
  ok(await shown(page, '#lsheet') === 0 && /\/next\/leads\.html$/.test(page.url()) && await page.$$eval('#rows .lead', r => r.length) === 12, 'back closes the sheet and stays on the list', page.url());
  /* closing: drag the handle down */
  await page.click(R + ' .n'); await page.waitForSelector('#lsheet.in'); await page.waitForTimeout(350);
  const hb = await page.locator('#lsheet .ls-grab').boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + 2); await page.mouse.down(); await page.mouse.move(hb.x + hb.width / 2, hb.y + 40, { steps: 4 });
  const mid = await page.$eval('#lsIn', s => Math.round(s.getBoundingClientRect().top));
  await page.mouse.up(); await page.waitForTimeout(350);
  ok(mid > hb.y + 20 && await shown(page, '#lsheet') === 1, 'a short drag moves the sheet and lets it come back', 'top ' + mid);
  const hb2 = await page.locator('#lsheet .ls-grab').boundingBox();
  await page.mouse.move(hb2.x + hb2.width / 2, hb2.y + 2); await page.mouse.down(); await page.mouse.move(hb2.x + hb2.width / 2, hb2.y + 220, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500);
  ok(await shown(page, '#lsheet') === 0, 'a drag down closes the sheet');
  /* closing: Esc, and a tap on the dark area */
  await page.click(R + ' .n'); await page.waitForSelector('#lsheet.in'); await page.keyboard.press('Escape'); await page.waitForTimeout(450);
  ok(await shown(page, '#lsheet') === 0, 'Esc closes the sheet');
  await page.click('#rows .lead[data-p="m12345"] .n'); await page.waitForSelector('#lsheet.in'); await page.waitForTimeout(350);
  ok(await page.$('#lsheet .ls-q a[data-chat]') === null && await page.$('#lsheet .ls-q a[href^="https://wa.me/"]') === null && await page.$('#lsheet .ls-q a[data-file]') === null && await page.$eval('#lsheet [data-reach]', b => b.disabled), 'a lead without a real phone: no inbox / call / WhatsApp, and "ניסינו להשיג" is off');
  await page.mouse.click(195, 8); await page.waitForTimeout(450);
  ok(await shown(page, '#lsheet') === 0, 'a tap on the dark area closes the sheet');
  ok(await page.evaluate(() => history.length) < 12, 'closing does not pile up history entries');
  /* "ניסינו להשיג" from the sheet: one POST to the tried-reach route, the button says what the server answered */
  await page.click(R + ' .n'); await page.waitForSelector('#lsheet.in'); await page.waitForTimeout(350);
  c0 = calls.length; await page.click('#lsheet [data-reach]'); await page.waitForTimeout(350);
  const rc = calls.slice(c0).filter(c => /\/tried-reach$/.test(c.name));
  ok(rc.length === 1 && rc[0].name === 'crm/leads/' + ID + '/tried-reach' && rc[0].method === 'POST', '"ניסינו להשיג" posts once to crm/leads/<id>/tried-reach', rc.map(c => c.name).join());
  ok(await page.$eval('#lsheet [data-reach]', b => b.textContent.trim() === 'נשלח' && b.disabled), 'the button shows the server\'s answer ("נשלח") and cannot be pressed twice');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
  leadsFx = LEADS;
}

/* ════ the views the runs above do not open: the call-script fold, the other client tabs, a menu inside a dialog, a redraw under an open menu ════ */
if (want('more')) {
  console.log('\nמעבר לרשימה');
  /* a change arriving from monday redraws the rows while the status menu is open: the choice still lands on the lead */
  {
    const { page, cx, errs } = await open('/next/leads.html', { width: 1440, height: 900 }, 'light');
    await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(1800);
    const R = '#rows .lead[data-p="m972522222222"]';
    await page.click(R + ' .stc'); await page.waitForSelector('.im-pop.in');
    remote.push({ ...toItem(LEADS[0]), touch_text: 'נועה · 28.11 · לא ענה', rev: Date.now() });   /* somebody touched another lead in monday: the next /changes brings it and the rows are drawn again */
    await page.evaluate((R) => { window.__old = document.querySelector(R + ' .stc'); window.__leadsPoll(); }, R);
    await page.waitForFunction((R) => { const n = document.querySelector(R + ' .stc'); return n && n !== window.__old; }, R); await page.waitForTimeout(200);
    ok(await page.$('.im-pop.in') !== null && await page.evaluate(() => !window.__old.isConnected), 'the rows were redrawn under the open status menu; the menu is still open');
    const c0 = calls.length;
    await page.locator('.im-pop .im-o').filter({ hasText: /^\s*לא ענה\s*$/ }).click(); await page.waitForTimeout(350);
    const hit = lastEdit(c0);
    ok(hit && hit.id === 'm972522222222' && hit.f.status === 'לא ענה' && (await page.$eval(R + ' .stc', e => e.innerText.trim())) === 'לא ענה', 'the choice made after the redraw is saved on that lead', hit && JSON.stringify(hit.f));
    /* a half-written note survives a redraw of the open sheet */
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
    await page.click(R + ' .n'); await page.waitForSelector('#lsheet.in'); await page.fill('#lsheet .add input', 'חצי הערה');
    await pick(page, '#lsheet .im-btn.ow', 'שלו');
    ok(await page.$eval('#lsheet .add input', i => i.value) === 'חצי הערה', 'a half-written note survives the sheet\'s redraw');
    ok(!errs.length, 'no page errors', errs.join(' | '));
    await cx.close();
  }
  for (const [vw, vh] of [[390, 844], [1440, 900]]) {
    /* leads: the call script. Inside the admin frame it is its own part of the page (the bar's "תסריט שיחה");
       without the frame (embed=1) it is a fold whose handle sits, on a phone, on the title line */
    {
      const { page, cx, errs } = await open('/next/leads.html#script', { width: vw, height: vh }, 'light');
      await page.waitForFunction(() => document.body.dataset.sub === 'script'); await page.waitForTimeout(500);
      const p = await page.evaluate(() => { const d = document.getElementById('pbfold'), sec = document.getElementById('sales'), r = sec.getBoundingClientRect(), top = document.querySelector('.ibar-top'), tb = top && top.getClientRects().length ? top.getBoundingClientRect().bottom : 0; return { open: d.open, shown: sec.getClientRects().length > 0, y: Math.round(r.top), tb: Math.round(tb), list: document.querySelector('.list').getClientRects().length, handle: document.querySelector('#pbfold > summary').getClientRects().length }; });
      ok(p.open && p.shown && p.y >= p.tb && !p.list && !p.handle && await noHScroll(page), vw + ': "תסריט שיחה" shows the script alone, under the top bar, no horizontal scroll', JSON.stringify(p));
      if (shots) await page.screenshot({ path: path.join(shots, 'leads-script-' + vw + '.png') });
      ok(!errs.length, 'no page errors', errs.join(' | '));
      await cx.close();
    }
    {
      const { page, cx, errs } = await open('/next/leads.html?embed=1', { width: vw, height: vh }, 'light');
      await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(400);
      const f0 = await page.evaluate(() => { const s = document.querySelector('#pbfold > summary'), r = s.getBoundingClientRect(), h = document.querySelector('.top h1').getBoundingClientRect(); return { hit: s.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), h: r.height, sameLine: r.top < h.bottom && r.bottom > h.top, clear: r.right < h.left || r.left > h.right, inside: r.left >= 0 && r.right <= innerWidth }; });
      ok(f0.hit && f0.inside && f0.h >= (vw < 769 ? 40 : 30) && (vw > 768 || (f0.sameLine && f0.clear)), vw + ' without the frame: the call-script handle can be tapped' + (vw < 769 ? ', on the title line beside the title' : ''), JSON.stringify(f0));
      await page.click('#pbfold > summary'); await page.waitForTimeout(300);
      const f1 = await page.evaluate(() => { const d = document.getElementById('pbfold'), sec = document.getElementById('sales').getBoundingClientRect(), bar = document.querySelector('.bar').getBoundingClientRect(); return { open: d.open, below: sec.bottom <= bar.top + 1 }; });
      ok(f1.open && f1.below && await noHScroll(page), vw + ' without the frame: it opens above the search bar, no horizontal scroll', JSON.stringify(f1));
      ok(!errs.length, 'no page errors', errs.join(' | '));
      await cx.close();
    }
    /* clients: the other tabs keep working with our menu on their selects */
    for (const tab of ['referrals', 'designs']) {
      const { page, cx, errs } = await open('/next/clients.html#' + tab, { width: vw, height: vh }, 'light');
      await page.waitForSelector('#tab' + tab[0].toUpperCase() + tab.slice(1) + ':not([hidden])'); await page.waitForTimeout(600);
      ok(await shown(page, 'select, input[type=date]') === 0, vw + ' ' + tab + ': no native select or date input on screen');
      ok(await page.evaluate(() => [...document.querySelectorAll('select, input[type=date]')].every(el => { const n = el.nextElementSibling; return el.dataset.im === 'parent' || (n && n.classList.contains('im-btn') && !(n.nextElementSibling && n.nextElementSibling.classList.contains('im-btn'))); })), vw + ' ' + tab + ': each control has exactly one trigger');
      ok(await noHScroll(page), vw + ' ' + tab + ': no horizontal scroll');
      if (tab === 'referrals') {
        await pick(page, '#pKindBtn', 'אולם');
        ok(await page.$eval('#pKind', s => s.value) === 'venue' && (await page.$eval('#pKindBtn', b => b.innerText.trim())) === 'אולם', vw + ' referrals: the kind select takes the choice from our menu');
      }
      if (shots) await page.screenshot({ path: path.join(shots, 'clients-' + tab + '-' + vw + '.png') });
      ok(!errs.length, 'no page errors', errs.join(' | '));
      await cx.close();
    }
    /* a date inside a dialog (the add-round question): our calendar opens over the dialog and can be used */
    {
      const { page, cx, errs } = await open('/next/clients.html', { width: vw, height: vh }, 'light');
      await page.waitForSelector('#list .cr[data-t]'); await page.waitForTimeout(500);
      if (vw > 1023) await page.click('#list .cr[data-t="' + EVENTS[0].token + '"] [data-go=manage]');
      else await page.click('#list .cr[data-t="' + EVENTS[0].token + '"] .c-n');   /* 05/12: a tap on the row opens the window on every width */
      await page.waitForSelector('#pop .pop'); await page.click('#pop [data-mgcat="pay"]'); await page.click('#pop [data-act="extrasend"]');
      await page.waitForSelector('.im-btn.im-date:not(#pop .im-btn)'); await page.waitForTimeout(300);
      ok(await shown(page, 'input[type=date]') === 0, vw + ': the add-round dialog has no native date input');
      await page.click('.im-btn.im-date:not(#pop .im-btn)'); await page.waitForSelector('.im-pop.im-cal.in'); await page.waitForTimeout(250);
      const top = await page.evaluate(() => { const ds = [...document.querySelectorAll('.im-pop .im-d:not([disabled])')], d = ds[ds.length - 1], r = d.getBoundingClientRect(); return { hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === d, v: d.dataset.d, off: document.querySelectorAll('.im-pop .im-d[disabled]').length }; });
      ok(top.hit, vw + ': the calendar is on top of the dialog', JSON.stringify(top));
      ok(top.off > 0, vw + ': days before the dialog\'s earliest date cannot be chosen', top.off);
      if (shots) await page.screenshot({ path: path.join(shots, 'dialog-calendar-' + vw + '.png') });
      await page.locator('.im-pop .im-d:not([disabled])').last().click(); await page.waitForTimeout(250);
      ok(await page.$eval('input[data-ar-date]', (i, v) => i.value === v, top.v), vw + ': the chosen day is the dialog\'s date', top.v);
      ok(!errs.length, 'no page errors', errs.join(' | '));
      await cx.close();
    }
  }
  /* the recorded dial (assets/repcall.js), for a person the server allows: beside chat + call on wide rows, inside the sheet on a phone */
  {
    repOn = true;
    const inside = (page, rowSel, listSel) => page.evaluate(([rowSel, listSel]) => { const L = document.querySelector(listSel).getBoundingClientRect(); return [...document.querySelectorAll(rowSel)].every(r => [...r.children].every(c => { if (!c.getClientRects().length) return true; const q = c.getBoundingClientRect(); return q.left >= L.left - 1 && q.right <= L.right + 1; })); }, [rowSel, listSel]);
    for (const vw of [1440, 1100]) {
      let o = await open('/next/leads.html', { width: vw, height: 900 }, 'light');
      await o.page.waitForSelector('#rows .lead[data-p]'); await o.page.waitForFunction(() => document.documentElement.classList.contains('repcall-on')); await o.page.waitForTimeout(300);
      const lb = await o.page.$eval('#rows .lead[data-p="m972521111111"] .repcall-btn', b => ({ vis: b.getClientRects().length > 0, d: b.dataset.repcall, type: b.dataset.rcType, id: b.dataset.rcId, name: b.dataset.rcName, afterTel: !!b.previousElementSibling && /^tel:/.test(b.previousElementSibling.getAttribute('href') || '') }));
      ok(lb.vis && lb.d === '972521111111' && lb.type === 'lead' && lb.id === '972521111111' && lb.name === 'דנה לוי' && lb.afterTel, vw + ' leads row: the recorded-dial button beside chat + call, with the lead as its target', JSON.stringify(lb));
      ok(await o.page.evaluate(() => [...document.querySelectorAll('#rows .lead .c-ph')].every(c => { const C = c.getBoundingClientRect(); return [...c.querySelectorAll('.lph > *')].every(x => { if (!x.getClientRects().length) return true; const q = x.getBoundingClientRect(); return q.left >= C.left - 1 && q.right <= C.right + 1; }); })) && await noHScroll(o.page), vw + ' leads: with the button the phone cell still holds its number and icons, no page scroll');
      if (shots && vw === 1440) await o.page.screenshot({ path: path.join(shots, 'leads-repcall-1440.png') });
      ok(!o.errs.length, 'no page errors', o.errs.join(' | ')); await o.cx.close();
      o = await open('/next/clients.html', { width: vw, height: 900 }, 'light');
      await o.page.waitForSelector('#list .cr[data-t]'); await o.page.waitForFunction(() => document.documentElement.classList.contains('repcall-on')); await o.page.waitForTimeout(400);
      /* 05/12 Richard: no dial button on the clients list; the number itself starts the recorded dial */
      const cb = await o.page.evaluate((t) => { const got = []; window.IshurRepCall.dial = (x) => { got.push(x); return Promise.resolve(null); }; document.querySelector('#list .cr[data-t="' + t + '"] a[data-dial]').click(); const g = got[0] || {}; return { btn: document.querySelectorAll('#list .repcall-btn').length, n: got.length, type: g.type, token: g.token, id: g.id, phone: g.phone }; }, EVENTS[0].token);
      ok(cb.btn === 0 && cb.n === 1 && cb.phone === EVENTS[0].phone && cb.type === 'client' && cb.token === EVENTS[0].token && cb.id === EVENTS[0].token, vw + ' clients row: no recorded-dial button; a click on the number starts the recorded dial with the event token', JSON.stringify(cb));
      ok(await inside(o.page, '#list .cr', '#list .cr-list') && await noHScroll(o.page), vw + ' clients: every cell is still inside the list');
      await o.page.waitForTimeout(150);
      ok(!(await o.page.$('#pop')), vw + ' clients: a click on the number does not open the sheet');
      ok(!o.errs.length, 'no page errors', o.errs.join(' | ')); await o.cx.close();
    }
    let o = await open('/next/leads.html', { width: 390, height: 844 }, 'light');
    await o.page.waitForSelector('#rows .lead[data-p]'); await o.page.waitForFunction(() => document.documentElement.classList.contains('repcall-on')); await o.page.waitForTimeout(300);
    ok(await shown(o.page, '#rows .repcall-btn') === 0 && await shown(o.page, '#rows .lead[data-p="m972521111111"] .lic') === 2, '390 leads: the short row keeps its two icons');
    await o.page.click('#rows .lead[data-p="m972521111111"] .n'); await o.page.waitForSelector('#lsheet.in'); await o.page.waitForTimeout(350);
    const sb = await o.page.$eval('#lsheet .repcall-btn', b => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, d: b.dataset.repcall, type: b.dataset.rcType }; });
    ok(sb.w >= 44 && sb.h >= 44 && sb.d === '972521111111' && sb.type === 'lead', '390 leads: the recorded dial is in the lead\'s sheet, 44px', JSON.stringify(sb));
    if (shots) await o.page.screenshot({ path: path.join(shots, 'leads-detail-repcall-390.png') });
    ok(!o.errs.length, 'no page errors', o.errs.join(' | ')); await o.cx.close();
    o = await open('/next/clients.html', { width: 390, height: 844 }, 'light');
    await o.page.waitForSelector('#list .cr[data-t]'); await o.page.waitForFunction(() => document.documentElement.classList.contains('repcall-on')); await o.page.waitForTimeout(400);
    ok(await shown(o.page, '#list .repcall-btn') === 0, '390 clients: no recorded-dial button in the short row');
    const mb = await o.page.evaluate((t) => { const got = []; window.IshurRepCall.dial = (x) => { got.push(x); return Promise.resolve(null); }; const a = document.querySelector('#list .cr[data-t="' + t + '"] a[data-dial]'), r = a.getBoundingClientRect(); const hit = a.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); a.click(); return { h: r.height, token: got[0] && got[0].token, n: got.length, hit, pop: !!document.getElementById('pop') }; }, EVENTS[0].token);
    ok(mb.h >= 44 && mb.n === 1 && mb.token === EVENTS[0].token && mb.hit && !mb.pop, '390 clients: the number in the row starts the recorded dial, 44px, with the event token', JSON.stringify(mb));
    ok(!o.errs.length, 'no page errors', o.errs.join(' | ')); await o.cx.close();
    repOn = false;
  }
  /* clients on a phone with 12 events: 8 whole rows in the first screen */
  {
    eventsFx = EVENTS12;
    const { page, cx, errs } = await open('/next/clients.html', { width: 390, height: 844 }, 'light');
    await page.waitForSelector('#list .cr[data-t]'); await page.waitForSelector('.ibar'); await page.waitForTimeout(500);
    const g = await page.evaluate(() => { const bar = document.querySelector('.ibar').getBoundingClientRect(), top = document.querySelector('#tabClients > .bar').getBoundingClientRect().bottom; const rs = [...document.querySelectorAll('#list .cr[data-t]')].map(r => r.getBoundingClientRect()); return { n: rs.length, full: rs.filter(r => r.top >= top - 1 && r.bottom <= bar.top + 0.5).length, hmax: Math.max(...rs.map(r => r.height)) }; });
    ok(g.n === 12 && g.full >= 8 && g.hmax <= 72, 'clients, 12 events at 390x844: ≥ 8 whole rows between the search bar and the tab bar', JSON.stringify(g));
    if (shots) await page.screenshot({ path: path.join(shots, 'clients-list12-390x844-light.png') });
    ok(!errs.length, 'no page errors', errs.join(' | '));
    await cx.close();
    eventsFx = EVENTS;
  }
}

/* ════ ניהול לקוח · מסמכים ותיעוד: the proof that the client accepted the terms (contract of worker/consent.js, POST /api/consent-proof) ════ */
if (want('docs')) for (const [vw, vh, scheme] of [[1440, 900, 'light'], [390, 844, 'dark']]) {
  console.log('\nאישור תקנון ' + vw + '-' + scheme);
  consentOn = true;
  const { page, cx, errs } = await open('/next/clients.html', { width: vw, height: vh }, scheme);
  await page.waitForSelector('#list .cr[data-t]'); await page.waitForTimeout(500);
  if (vw > 1023) await page.click('#list .cr[data-t="' + EVENTS[0].token + '"] [data-go=manage]');
  else await page.click('#list .cr[data-t="' + EVENTS[0].token + '"] .c-n');   /* 05/12: a tap on the row opens the window on every width */
  await page.waitForSelector('#pop .pop'); const c0 = calls.length;
  await page.click('#pop [data-mgcat="client"]'); await page.waitForSelector('#popCons [data-cons="status"]'); await page.waitForTimeout(400);
  const cp = calls.slice(c0).filter(c => c.name === 'consent-proof');
  ok(cp.length === 1 && cp[0].b.token === EVENTS[0].token && cp[0].b.admin_key === 'test-key' && !cp[0].b.format, 'the block asks the admin proof route once, for this event, as data (not the downloadable file)');
  const st = await page.$eval('#popCons [data-cons="status"]', e => ({ t: e.textContent, good: e.classList.contains('good') }));
  ok(st.t === 'יש אישור תקנון' && st.good && await page.$eval('#popConsG', g => !g.hidden), 'status: "יש אישור תקנון"', st.t);
  const recs = await page.$$eval('#popCons .mg-doc[data-cons]', ds => ds.map(d => [d.dataset.cons, d.innerText.replace(/\s+/g, ' ')]));
  ok(recs.length === 3 && recs[0][0] === 'purchase' && /ברכישה/.test(recs[0][1]) && /20\.11\.2026 10:00:05/.test(recs[0][1]) && /203\.0\.113\.7/.test(recs[0][1]) && /IL Tel Aviv/.test(recs[0][1]) && /iPhone · Safari/.test(recs[0][1]) && /עודכנה 26\.11\.2026/.test(recs[0][1]) && /abab?12ab12ab|ab12ab12ab12/.test(recs[0][1]), 'each consent: where it was given, date-time, IP, place, device, terms version', recs[0][1]);
  ok(recs[1][0] === 'setup' && /בסיום הגדרת האירוע/.test(recs[1][1]) && /198\.51\.100\.24/.test(recs[1][1]) && /Windows · Chrome/.test(recs[1][1]) && recs[2][0] === 'board_entry', 'the setup consent and the board entry are listed too', recs[1][1]);
  const links = await page.$$eval('#popCons a[data-doc]', as => as.map(a => [a.dataset.doc, a.getAttribute('href'), a.target, a.dataset.tip || '']));
  ok(links.length === 2 && links[0][0] === 'proof' && links[0][1] === 'consent.html?t=' + EVENTS[0].token && links[1][0] === 'terms' && links[1][1] === 'https://go.ishur.io/terms/v/' + 'ab12'.repeat(16) && links.every(l => l[2] === '_blank' && l[3].length > 20), '"הורדת אסמכתא" → the proof page of this event; "התקנון שאישר" → the kept version; both with a tooltip', JSON.stringify(links.map(l => l.slice(0, 2))));
  const small = await page.evaluate((min) => [...document.querySelectorAll('#pop [data-mgp="client"] .mg-btn')].filter(b => b.getClientRects().length && b.getBoundingClientRect().height < min).length, vw < 600 ? 44 : 36);
  ok(!small && await noHScroll(page) && await page.$eval('#pop .mg-main', m => m.scrollWidth <= m.clientWidth + 1), 'targets and width hold on this screen');
  const [prad, pwho] = await maxRadius(page, '#pop'); ok(prad <= 8, 'radius ≤ 8px', prad + 'px ' + pwho);
  if (shots) await page.screenshot({ path: path.join(shots, 'popup-docs-consent-' + vw + '-' + scheme + '.png') });
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close(); consentOn = false;
}

/* ════ "כל השיחות של האירוע": the calls log opened on one event; and the documents block when its read is refused ════ */
if (want('docs')) {
  console.log('\nיומן שיחות לאירוע אחד');
  const tok8 = EVENTS[0].token.slice(0, 8), a0 = calls.length;
  const { page, cx, errs } = await open('/next/admin.html?view=calls&ev=' + tok8, { width: 1440, height: 900 }, 'light');
  const c0 = 0; await page.waitForSelector('#callsUnified .x-row[data-i]', { timeout: 20000 }); await page.waitForTimeout(1500);
  const cl = calls.slice(a0).filter(c => c.name === 'calls-log');
  ok(cl.length >= 1 && cl.filter(c => !c.b.count_day).every(c => c.b.event === tok8 && c.b.from === '2026-10-22'), 'the log asks for this event only, from the first day of the log', JSON.stringify(cl.slice(0, 2).map(c => [c.b.event, c.b.from, c.b.cursor])));
  ok(cl.filter(c => c.b.count_day).length === 0, 'opened on one event it does not send a request per day of the range for the header count', cl.filter(c => c.b.count_day).length);
  ok(await page.$eval('#callsUnified [data-noevent]', b => b.textContent.includes(b.ownerDocument.location.search.slice(-8))) && /שיחות/.test(await page.$eval('#callsUnified #xH', h => h.textContent)), 'a chip says the log shows one event; the header counts what was loaded', await page.$eval('#callsUnified #xH', h => h.textContent));
  const n0 = calls.length; await page.click('#callsUnified [data-noevent]'); await page.waitForTimeout(800);
  const after = calls.slice(n0).filter(c => c.name === 'calls-log' && !c.b.count_day);
  ok(after.length >= 1 && after.every(c => !c.b.event) && await page.$('#callsUnified [data-noevent]') === null, 'the chip drops the event filter and the log reads all calls again');
  ok(!errs.length, 'no page errors on the calls page', errs.join(' | ').slice(0, 300));
  await cx.close();
  /* the event-state read refused: the invoices block says so instead of staying on "טוען…" */
  statusDown = true;
  const o = await open('/next/clients.html', { width: 1440, height: 900 }, 'light');
  await o.page.waitForSelector('#list .cr[data-t]'); await o.page.waitForTimeout(500);
  await o.page.click('#list .cr[data-t="' + EVENTS[0].token + '"] [data-go=manage]'); await o.page.waitForSelector('#pop .pop');
  await o.page.click('#pop [data-mgcat="client"]'); await o.page.waitForTimeout(900);   /* the calls log starts reading here ("לקוח ומסמכים") */
  await o.page.click('#pop [data-mgcat="pay"]'); await o.page.waitForTimeout(900);      /* the invoices are in "תשלומים ותוספות" */
  ok(await o.page.$('#popInv [data-doc-fail]') !== null && !/טוען/.test(await o.page.$eval('#popInv', b => b.textContent)), 'invoices: when the event read is refused the block says it was not loaded');
  /* closing the sheet: the calls log stops reading */
  const w0 = calls.filter(c => c.name === 'calls-log').length;
  await o.page.click('#pop .mg-x'); await o.page.waitForTimeout(700);
  ok(calls.filter(c => c.name === 'calls-log').length - w0 <= 1, 'after the sheet closes the calls log does not go on reading');
  ok(!o.errs.length, 'no page errors', o.errs.join(' | ')); await o.cx.close(); statusDown = false;
}

/* ════ 28/11 phase 2: the leads page IS the monday leads board (structure parity, live sync both ways, "ניסינו להשיג") ════ */
if (want('board')) {
  console.log('\nלידים = הלוח במאנדיי');
  const { page, cx, errs } = await open('/next/leads.html', { width: 1440, height: 900 }, 'light');
  await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(600);
  const rgb = (hex) => 'rgb(' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ') + ')';
  const R1 = '#rows .lead[data-p="m972521111111"]', R2 = '#rows .lead[data-p="m972522222222"]', R4 = '#rows .lead[data-p="m972524444444"]';
  /* the old cached list (lite.js keeps /api/leads for six hours) is not what the page shows */
  await page.evaluate(() => { localStorage.setItem('lite:leads:{}', JSON.stringify({ at: Date.now() - 3600e3, t: JSON.stringify({ ok: true, sheetOk: true, leads: [{ phone: '972500000001', name: 'ליד ישן מהמטמון', occasion: 'חתונה', status: 'חדש', notes: [], date: '2026-10-01', sourceKind: 'מטא' }] }) })); });
  let c0 = calls.length; await page.reload(); await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(600);
  const first = calls.slice(c0).find(c => /^(leads|crm\/leads\/board)$/.test(c.name));
  const names = await page.$$eval('#rows .lead .n .t', ts => ts.map(t => t.textContent));
  ok(first && first.name === 'crm/leads/board' && first.method === 'GET' && names.length === 4 && !names.some(n => n.includes('ליד ישן')), 'with a stale cached copy of the old list in the browser, the page still shows the board: 4 leads from GET crm/leads/board', (first && first.name) + ' · ' + names.join(','));
  /* structure parity with the board (scripts/fixtures-leads-board-structure.json, read from monday) */
  const want21 = BOARD_FX.columns.filter(c => c.page !== null).map(c => c.page || c.title);
  const heads = await page.$$eval('#hd > *', hs => hs.map(h => h.textContent.trim()));
  ok(want21.length === 21 && JSON.stringify(heads.slice(0, 21)) === JSON.stringify(want21), 'the columns are the board\'s columns, in the board\'s order (21)', heads.join(' · '));
  const cellsOf = await page.$$eval(R1 + ' > *', cs => cs.filter(c => c.getClientRects().length).map(c => c.getAttribute('data-l') || (c.classList.contains('n') ? 'שם' : '')));
  ok(JSON.stringify(cellsOf.slice(0, 21)) === JSON.stringify(want21), 'a row has one cell per column, in the same order', cellsOf.join(' · '));
  const chips = await page.$$eval('#tiles .chip', cs => cs.map(c => c.dataset.st));
  ok(BOARD_FX.status.every(x => chips.includes(x.label)) && chips[0] === 'all' && chips[1] === 'due', 'a chip for each of the board\'s ' + BOARD_FX.status.length + ' statuses (the old page knew 7)', chips.length);
  await page.click(R2 + ' .stc'); await page.waitForSelector('.im-pop.in');
  const opt = await page.$$eval('.im-pop .im-o', os => os.map(o => [o.textContent.trim(), getComputedStyle(o.querySelector('.im-pl')).backgroundColor]));
  ok(JSON.stringify(opt) === JSON.stringify(BOARD_FX.status.map(x => [x.label, rgb(x.hex)])), 'the status menu: monday\'s labels, in monday\'s order, each in monday\'s colour', opt.filter((o, i) => !BOARD_FX.status[i] || o[0] !== BOARD_FX.status[i].label || o[1] !== rgb(BOARD_FX.status[i].hex)).map(o => o.join(' ')).join(' | '));
  await page.keyboard.press('Escape');
  await page.click(R2 + ' .im-btn.ow'); await page.waitForSelector('.im-pop.in');
  ok(JSON.stringify(await page.$$eval('.im-pop .im-o', os => os.slice(1).map(o => [o.textContent.trim(), getComputedStyle(o.querySelector('.im-pl')).backgroundColor]))) === JSON.stringify(BOARD_FX.owner.map(x => [x.label, rgb(x.hex)])), 'the טיפול menu: the board\'s three people in the board\'s colours');
  await page.keyboard.press('Escape');
  const grp = await page.$$eval('#rows .grp', gs => gs.map(g => [g.dataset.g, g.querySelector('.cnt').textContent, g.getAttribute('aria-expanded')]));
  ok(JSON.stringify(grp) === JSON.stringify([['חם', '1', 'true'], ['פעילים', '3', 'true']]), 'the groups are the board\'s groups, each with its count, open', JSON.stringify(grp));
  await page.click('#rows .grp[data-g="פעילים"]'); await page.waitForTimeout(100);
  ok(await page.$$eval('#rows .lead', r => r.filter(x => x.getClientRects().length).length) === 1, 'a group folds');
  await page.click('#rows .grp[data-g="פעילים"]'); await page.waitForTimeout(100);
  /* sticky header and name column */
  const stick = await page.evaluate(() => { const L = document.getElementById('list'), far = L.scrollWidth - L.clientWidth; L.scrollLeft = -Math.round(far / 2); const R = L.getBoundingClientRect(), n = document.querySelector('#rows .lead .n').getBoundingClientRect(), h = document.getElementById('hd').getBoundingClientRect(); const o = { far, nameAtEdge: Math.abs(n.right - R.right) < 4, headTop: Math.abs(h.top - R.top) < 3 }; L.scrollLeft = 0; return o; });
  ok(stick.far > 500 && stick.nameAtEdge && stick.headTop, 'scrolled sideways: the name column and the header row stay in place', JSON.stringify(stick));
  ok(await noHScroll(page), 'the page itself does not scroll sideways');
  if (shots) await page.screenshot({ path: path.join(shots, 'leads-board-1440.png') });
  /* the sync stamp and the manual refresh */
  ok(/^עודכן ממאנדיי לפני/.test(await page.$eval('#syncT', e => e.textContent)) && await page.$eval('#sync', e => !e.classList.contains('bad')), 'the stamp says when the board was last read', await page.$eval('#syncT', e => e.textContent));
  /* 22/12 Richard: "רענון ממאנדיי" and "כל העמודות" were removed; the rows are there without them, and the saved "all" view (set above) fell back */
  ok(await page.$$eval('#refresh, #viewTog', e => e.length) === 0 && await page.$$eval('#rows .lead', r => r.length) > 0 && await page.evaluate(() => !document.documentElement.classList.contains('lv-all') && localStorage.getItem('ishur_leads_view') === null), 'no refresh button and no "כל העמודות"; the rows are loaded; a saved "all" view falls back to the normal row');
  /* monday → the page: a change made in monday lands without a reload */
  await page.evaluate(() => { window.__mark = 1; });
  remote.push({ ...toItem(LEADS[1]), status: 'סגר', owner: 'נועה', rev: Date.now() });
  await page.evaluate(() => window.__leadsPoll()); await page.waitForFunction((R2) => document.querySelector(R2 + ' .stc').innerText.trim() === 'סגר', R2);
  ok(await page.evaluate(() => window.__mark === 1) && (await page.$eval(R2 + ' .im-btn.ow', b => b.innerText.trim())) === 'נועה' && (await page.$eval('#tiles .chip[data-st="סגר"] b', b => b.textContent)) === '2', 'a status and an owner changed in monday show on the row and in the chip counts, without reloading the page');
  /* the page → monday: one field, with what the user was looking at */
  c0 = calls.length; await page.fill(R1 + ' input.pr', '1990'); await page.keyboard.press('Enter'); await page.waitForTimeout(350);
  let hit = lastEdit(c0);
  ok(hit && hit.id === 'm972521111111' && hit.f.price === 1990 && Object.keys(hit.f).length === 1 && hit.base.price === '', 'a price typed in the row is saved to monday as a number, only that field', hit && JSON.stringify(hit));
  ok(await page.$eval(R1 + ' input.pr', i => i.value) === '1990', 'and stays in the row');
  /* both sides changed the same field: monday wins, the row says so */
  editAnswer = (l) => ({ __status: 409, ok: false, error: 'conflict', fields: ['status'], lead: { ...l, status: 'דיילת' } });
  await pick(page, R1 + ' .stc', 'חדש');
  ok((await page.$eval(R1 + ' .stc', e => e.innerText.trim())) === 'דיילת' && (await page.$eval(R1 + ' .ss', e => e.textContent)) === 'השתנה במאנדיי', 'a conflict (409): the row shows monday\'s value and says it changed in monday', await page.$eval(R1 + ' .stc', e => e.innerText.trim()));
  /* monday refused: the row goes back, nothing is shown as saved */
  editAnswer = () => ({ __status: 502, ok: false, error: 'monday-failed', why: 'label not found' });
  await pick(page, R1 + ' .stc', 'סגר');
  ok((await page.$eval(R1 + ' .stc', e => e.innerText.trim())) === 'דיילת' && (await page.$eval(R1 + ' .ss', e => e.textContent)) === 'לא נשמר', 'a save monday refuses: the row goes back to what it was and says "לא נשמר"');
  /* sort, filter */
  await page.click('#hd [data-sort="name"]'); await page.waitForTimeout(100);
  const asc = await page.$$eval('#rows .grp[data-g="פעילים"] + .gbody .lead .n .t', ts => ts.map(t => t.childNodes[0].textContent));
  await page.click('#hd [data-sort="name"]'); await page.waitForTimeout(100);
  const desc = await page.$$eval('#rows .grp[data-g="פעילים"] + .gbody .lead .n .t', ts => ts.map(t => t.childNodes[0].textContent));
  ok(JSON.stringify(asc) === JSON.stringify(['יוסי כהן', 'מיכל אברהם', 'ללא שם']) && JSON.stringify(desc) === JSON.stringify(['מיכל אברהם', 'יוסי כהן', 'ללא שם']) && await page.$eval('#hd [data-sort="name"]', b => b.getAttribute('aria-sort')) === 'descending', 'a click on a column header sorts by it, a second click reverses; a lead without a value stays last', asc.join(',') + ' / ' + desc.join(','));
  await page.click('#fltBtn'); await pick(page, '#owSelBtn', 'שלו');   /* 22/12 the four filters sit behind the one "סינון" button */
  ok(await page.$$eval('#rows .lead', r => r.length) === 1 && (await page.$eval('#shown', e => e.textContent)) === '1 מוצגים', 'the טיפול filter (our menu) filters the list');
  await pick(page, '#owSelBtn', 'טיפול: כולם');
  /* "ניסינו להשיג" in the row, and what the lead asked for */
  c0 = calls.length; reachAnswer = { ok: true, state: 'queued', reason: 'hours', he: 'יישלח ב-10:00' };
  await page.click(R2 + ' .c-rc [data-reach]'); await page.waitForTimeout(350);
  const rc = calls.slice(c0).filter(c => /tried-reach$/.test(c.name));
  ok(rc.length === 1 && rc[0].name === 'crm/leads/m972522222222/tried-reach' && rc[0].method === 'POST' && (await page.$eval(R2 + ' .c-rc [data-reach]', b => b.textContent.trim())) === 'יישלח ב-10:00', 'the row\'s "ניסינו להשיג": one POST to the tried-reach route, the button shows the server\'s words (queued → "יישלח ב-10:00")', rc.map(c => c.name).join());
  reachAnswer = { ok: false, state: 'failed', error: 'optout', he: 'הליד ביקש לא לקבל הודעות' };
  await page.click(R1 + ' .c-rc [data-reach]'); await page.waitForTimeout(350);
  ok((await page.$eval(R1 + ' .c-rc [data-reach]', b => b.textContent.trim())) === 'הליד ביקש לא לקבל הודעות' && await page.$eval(R1 + ' .c-rc [data-reach]', b => !b.disabled && b.classList.contains('failed')), 'a refusal shows its reason and the button can be pressed again');
  reachAnswer = { ok: true, state: 'sent', via: 'template', he: 'נשלח' };
  ok((await page.$eval(R4 + ' .n small.fx', e => e.textContent)) === 'ביקש/ה שנחזור: מחר 13:00–17:00' && await page.$eval(R4 + ' .n small.fx', e => e.classList.contains('cb')), 'a lead that answered: "ביקש/ה שנחזור: …" under its name');
  /* inside the lead: monday\'s updates, the notes column, the old screen\'s notes, the history; a new note goes to monday */
  await page.click(R1 + ' .acts [data-tog]'); await page.waitForTimeout(500);
  const more = await page.$eval('#more-m972521111111', m => ({ w: Math.round(m.getBoundingClientRect().width), lw: document.getElementById('list').clientWidth, text: m.innerText }));
  ok(more.text.includes('עדכון ממאנדיי') && more.text.includes('לחזור אחרי 18:00') && more.text.includes('הערה מהמסך הישן') && more.text.includes('חדש → שיחה חוזרת') && /סטטוס: לא רלוונטי · טיפול: ריצארד · מעקב: 01\.12\.26 · קבוצה: ארכיון/.test(more.text), 'the open lead: monday\'s updates, the הערות column, what the old screen held for this phone (its status, owner, follow-up, group and notes, read only), the history');
  ok(Math.abs(more.w - more.lw) <= 2, 'the open lead is as wide as the list, not as the 21 columns', more.w + ' vs ' + more.lw);
  const far = await page.evaluate(() => { const L = document.getElementById('list'), R = L.getBoundingClientRect(); L.scrollLeft = -(L.scrollWidth - L.clientWidth); const m = document.getElementById('more-m972521111111').getBoundingClientRect(), g = document.querySelector('#rows .grp').getBoundingClientRect(); const o = { more: [Math.round(m.left - R.left), Math.round(R.right - m.right)], grp: [Math.round(g.left - R.left), Math.round(R.right - g.right)] }; L.scrollLeft = 0; return o; });
  ok(far.more.every(d => d >= 0 && d <= 3) && far.grp.every(d => d >= 0 && d <= 3), 'with the table scrolled to its end, the open lead and the group header are still inside the list', JSON.stringify(far));
  c0 = calls.length; await page.fill('#more-m972521111111 .add input', 'הערה חדשה מהמסך'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  hit = lastEdit(c0);
  ok(hit && hit.f.note === 'הערה חדשה מהמסך' && (await page.$eval('#more-m972521111111 ul.nl', u => u.textContent)).includes('הערה חדשה מהמסך'), 'a new note is saved to monday (the הערות column) and listed');
  if (shots) await page.screenshot({ path: path.join(shots, 'leads-board-open-1440.png') });
  /* what the page asked the server for: reads, and only the writes it is allowed */
  const posts = [...new Set(calls.filter(c => c.method === 'POST' && /lead|crm/.test(c.name)).map(c => c.name.replace(/m\d+/, 'm<id>')))].sort();
  ok(posts.every(n => ['crm/leads/m<id>', 'crm/leads/m<id>/tried-reach', 'leads', 'leads-monday'].includes(n)) && !calls.some(c => c.name === 'lead-update'), 'the page writes only through crm/leads/<id> and tried-reach; the old lead-update route is not called', posts.join(' · '));
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
  /* the board cannot be read and there is no copy: the page says so, it does not say "no leads" */
  {
    boardDown = true;
    const { page, cx, errs } = await open('/next/leads.html', { width: 1440, height: 900 }, 'light');
    await page.waitForSelector('#rows .empty'); await page.waitForTimeout(200);
    ok(/הלוח במאנדיי לא נקרא/.test(await page.$eval('#rows .empty', e => e.textContent)) && /אין חיבור למאנדיי/.test(await page.$eval('#syncT', e => e.textContent)) && await page.$eval('#sync', e => e.classList.contains('bad')), 'monday cannot be read and nothing is stored: the page says the board was not read, the stamp turns to a warning', await page.$eval('#rows .empty', e => e.textContent));
    ok(!errs.length, 'no page errors', errs.join(' | ')); await cx.close(); boardDown = false;
  }
  /* a 403 on a side read (monday's updates of one lead, the old store) does not throw the user out to the key gate */
  {
    sideDeny = true;
    const { page, cx, errs } = await open('/next/leads.html', { width: 1440, height: 900 }, 'light');
    await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(500);
    await page.click(R1 + ' .acts [data-tog]'); await page.waitForTimeout(500);
    ok(await shown(page, '#gate') === 0 && await page.$$eval('#rows .lead', r => r.length) === 4 && (await page.$eval('#more-m972521111111', m => m.innerText)).includes('אין עדכונים במאנדיי'), 'refused side reads: the list stays, the lead opens, its updates block is simply empty');
    ok(!errs.length, 'no page errors', errs.join(' | ')); await cx.close(); sideDeny = false;
  }
  /* the board at its real size (203 leads on 28/11): everything in reach, and a redraw is quick */
  for (const [vw, vh] of [[1440, 900], [1366, 768], [390, 844]]) {
    const many = Array.from({ length: 203 }, (_, i) => ({ ...LEADS12[i % 12], phone: '9725' + String(30000000 + i * 7919).slice(0, 8), name: N12[i % 12] + ' ' + (i + 1), group: 'לידים', date: '2026-' + String(6 + (i % 6)).padStart(2, '0') + '-' + String(1 + (i % 27)).padStart(2, '0'), won: false, token: '' }));
    leadsFx = many;
    const { page, cx, errs } = await open('/next/leads.html', { width: vw, height: vh }, 'light');
    await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(700);
    ok(await page.$$eval('#rows .lead', r => r.length) === 203 && (await page.$eval('#meta', m => m.textContent)) === '203 לידים', vw + 'x' + vh + ': 203 rows');
    if (vw > 1240) {
      await page.evaluate(() => { const L = document.getElementById('list'); L.scrollTop = L.scrollHeight; L.scrollLeft = -(L.scrollWidth - L.clientWidth) / 2; }); await page.waitForTimeout(150);   /* rows outside the window are drawn when they come near (content-visibility): look one frame after the scroll, as a person does */
      const box = await page.evaluate(() => { const L = document.getElementById('list'), R = L.getBoundingClientRect(); const rs = document.querySelectorAll('#rows .lead'), last = rs[rs.length - 1], n = last.querySelector('.n'), q = n.getBoundingClientRect(), h = document.getElementById('hd').getBoundingClientRect(); const o = { bottom: Math.round(R.bottom), vh: innerHeight, pageScroll: document.documentElement.scrollHeight - innerHeight, lastHit: n.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)), lastBottom: Math.round(last.getBoundingClientRect().bottom), headTop: Math.abs(h.top - R.top) < 3, headOn: document.getElementById('hd').contains(document.elementFromPoint(R.left + 200, R.top + 12)), bar: L.offsetHeight - L.clientHeight }; L.scrollTop = 0; L.scrollLeft = 0; return o; });
      ok(box.bottom <= box.vh && box.lastHit && box.lastBottom <= box.bottom && box.headTop && box.headOn && box.pageScroll < 80, vw + 'x' + vh + ': the whole list (its last row, its sideways scrollbar) is inside the window; scrolled to the end the header row is still on top', JSON.stringify(box));
    } else {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(200);
      ok(await page.evaluate(() => { const rs = document.querySelectorAll('#rows .lead'), l = rs[rs.length - 1].getBoundingClientRect(), b = document.querySelector('.ibar').getBoundingClientRect(); return l.bottom <= b.top + 0.5; }), vw + 'x' + vh + ': the last of 203 rows is above the tab bar');
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    const t = await page.evaluate(async () => { const q = document.getElementById('q'), run = (v) => { const t0 = performance.now(); q.value = v; q.dispatchEvent(new Event('input', { bubbles: true })); void document.getElementById('rows').offsetHeight; return performance.now() - t0; }; const a = run('א'), b = run(''); await new Promise(r => setTimeout(r, 50)); return { narrow: Math.round(a), full: Math.round(b), menus: document.querySelectorAll('#rows .im-btn').length }; });
    ok(t.full < 250 && t.narrow < 250, vw + 'x' + vh + ': a search keystroke redraws 203 rows in under a quarter of a second', JSON.stringify(t));
    if (shots && vw !== 1366) await page.screenshot({ path: path.join(shots, 'leads-board-203-' + vw + '.png') });
    ok(!errs.length, 'no page errors', errs.join(' | ')); await cx.close(); leadsFx = LEADS;
  }
  /* the same on a phone: the callback in the row and on top of the sheet; a change from monday reaches an open sheet */
  {
    const { page, cx, errs } = await open('/next/leads.html', { width: 390, height: 844 }, 'dark');
    await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(500);
    ok((await page.$eval(R4 + ' .n small.ms', e => e.textContent)) === 'לחזור: מחר 13:00–17:00', 'phone row: what the lead asked for, in the quiet line');
    ok(/^עודכן ממאנדיי/.test(await page.$eval('#syncT', e => e.textContent)) && await shown(page, '#refresh') === 0 && await page.$eval('#fltBtn', b => b.getBoundingClientRect().height >= 44), 'phone: the stamp, no refresh button (removed 22/12), a 44px "סינון" button');
    await page.click(R4 + ' .n'); await page.waitForSelector('#lsheet.in'); await page.waitForTimeout(400);
    ok((await page.$eval('#lsheet .cbline', e => e.textContent)) === 'ביקש/ה שנחזור: מחר 13:00–17:00', 'phone sheet: "ביקש/ה שנחזור: …" on top');
    remote.push({ ...toItem(LEADS[3]), status: 'שיחה חוזרת', next: day(1), rev: Date.now() });
    await page.evaluate(() => window.__leadsPoll()); await page.waitForTimeout(400);
    ok((await page.$eval('#lsheet .stc', e => e.innerText.trim())) === 'שיחה חוזרת' && await shown(page, '#lsheet') === 1, 'a change from monday shows in the open sheet');
    if (shots) await page.screenshot({ path: path.join(shots, 'leads-board-sheet-390-dark.png') });
    ok(!errs.length, 'no page errors', errs.join(' | '));
    await cx.close();
  }
}

/* ════ leads between the phone and the desktop table: one-line rows, the sheet as a dialog ════ */
if (want('tablet')) for (const [vw, vh] of [[769, 1024], [1024, 768], [1240, 800]]) {
  console.log('\nלידים ' + vw + 'px');
  leadsFx = LEADS12;
  const { page, cx, errs } = await open('/next/leads.html', { width: vw, height: vh }, 'light');
  await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(400);
  const P = LEADS12[0].phone, ID = 'm' + P, R = '#rows .lead[data-p="' + ID + '"]';
  const hs = await page.$$eval('#rows .lead', rs => rs.map(r => r.getBoundingClientRect().height));
  ok(Math.max(...hs) <= 72, 'no tall cards: every row ≤ 72px', Math.max(...hs));
  ok(await shown(page, R + ' .stc[data-im-host]') === 1 && await shown(page, R + ' .lic') === 2 && await shown(page, R + ' .mp') === 0, 'the row: name, chat + call, the status edited in place');
  ok((await shown(page, R + ' .im-btn.fu') === 1) === (vw >= 1000), 'the follow-up date in the row from 1000px');
  const nameW = await page.$eval(R + ' .n', n => n.getBoundingClientRect().width); ok(nameW >= 120, 'the name keeps ≥ 120px', Math.round(nameW));
  ok(await shown(page, 'select, input[type=date]') === 0, 'no native select or date input on screen');
  let c0 = calls.length; await pick(page, R + ' .stc', 'חדש');
  let hit = lastEdit(c0); ok(hit && hit.f.status === 'חדש' && await shown(page, '#lsheet') === 0, 'status from the row\'s menu, without opening the lead');
  await page.click(R + ' .n'); await page.waitForSelector('#lsheet.in'); await page.waitForTimeout(350);
  const d = await page.$eval('#lsheet .lsh', s => { const r = s.getBoundingClientRect(); return { w: r.width, top: r.top, bottom: r.bottom, vh: innerHeight }; });
  ok(d.w <= 560 && d.top > 0 && d.bottom < d.vh, 'a click on the name opens the lead as a centred dialog', JSON.stringify(d));
  ok(await shown(page, '#lsheet .im-btn.ow') === 1 && await shown(page, '#lsheet .im-btn.fu') === 1 && await shown(page, '#lsheet .add input') === 1 && await shown(page, '#lsheet [data-reach]') === 1, 'the dialog has owner, when to call, notes and "ניסינו להשיג"');
  if (shots && vw !== 1240) await page.screenshot({ path: path.join(shots, 'leads-dialog-' + vw + '.png') });
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  ok(await shown(page, '#lsheet') === 0, 'Esc closes it');
  ok(await noHScroll(page), 'no horizontal scroll');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
  leadsFx = LEADS;
}

/* ════ in-between widths: every cell stays inside its list (no clipped columns) ════ */
if (want('widths')) for (const [vw, vh] of [[768, 1024], [1024, 768], [1100, 800], [820, 1180], [601, 900], [900, 800], [1000, 800], [1240, 800], [1300, 800], [1380, 800], [1440, 900]]) for (const rep of [false, true]) {
  repOn = rep; if (rep && vw < 769) continue;   /* rep: with the recorded-dial icon in the row (a person the server allows) */
  console.log('\nרוחב ' + vw + (rep ? ' + חיוג מוקלט' : ''));
  for (const [url, rowSel, listSel] of [['/next/clients.html', '#list .cr', '#list .cr-list'], ['/next/leads.html', '#rows .lead', '#rows']]) {
    const { page, cx, errs } = await open(url, { width: vw, height: vh }, 'light');
    await page.waitForSelector(rowSel); if (rep) await page.waitForFunction(() => document.documentElement.classList.contains('repcall-on')); await page.waitForTimeout(400);
    const board = /leads/.test(url) && vw > 1240;   /* 28/11: the wide leads table is the monday board (21 columns): it scrolls sideways INSIDE the list, the name column stays put */
    if (board) {
      const sc = await page.evaluate(() => { const L = document.getElementById('list'), R = L.getBoundingClientRect(), row = document.querySelector('#rows .lead'), far = L.scrollWidth - L.clientWidth; L.scrollLeft = -far; const n = row.querySelector('.n').getBoundingClientRect(), a = row.querySelector('.acts').getBoundingClientRect(), h = document.querySelector('#hd > :first-child').getBoundingClientRect(); const o = { far, name: n.right <= R.right + 1 && n.left >= R.left - 1 && n.width > 100, last: a.left >= R.left - 1 && a.right <= R.right + 1, head: Math.abs(h.right - n.right) < 2, hit: row.querySelector('.n').contains(document.elementFromPoint(n.left + n.width / 2, n.top + n.height / 2)) }; L.scrollLeft = 0; return o; });
      ok(sc.far > 200 && sc.name && sc.last && sc.head && sc.hit, 'leads.html ' + vw + 'px: the table scrolls inside the list; scrolled to its end the name column is still in place, on top, under its header, and the last column is in view', JSON.stringify(sc));
    }
    const out = board ? [] : await page.evaluate(([rowSel, listSel]) => { const L = document.querySelector(listSel).getBoundingClientRect(); const bad = []; if (document.querySelector(listSel).scrollWidth > document.querySelector(listSel).clientWidth + 1) bad.push('the list is wider than its box'); document.querySelectorAll(rowSel).forEach(r => [...r.children].forEach(c => { if (!c.offsetParent) return; const q = c.getBoundingClientRect(); if (q.width && (q.left < L.left - 1 || q.right > L.right + 1)) bad.push(c.className + ' ' + Math.round(q.left) + '..' + Math.round(q.right)); })); return bad; }, [rowSel, listSel]);
    if (!board) ok(!out.length, url.split('/').pop() + ' ' + vw + 'px: every cell inside the list', out.slice(0, 3).join(' | '));
    ok(await noHScroll(page), url.split('/').pop() + ' ' + vw + 'px: no horizontal scroll');
    if (shots && (vw === 768 || vw === 1024)) await page.screenshot({ path: path.join(shots, url.split('/').pop().replace('.html', '') + '-' + vw + 'x' + vh + '-light.png') });
    ok(!errs.length, 'no page errors', errs.join(' | '));
    await cx.close();
  }
}

repOn = false;
/* ════ inbox deep link ════ */
if (want('inbox')) {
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
