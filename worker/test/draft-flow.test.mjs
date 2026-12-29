// node --test worker/test/draft-flow.test.mjs — "אין לי עדיין רשימה" (drafts.js): the draft store, the code login,
// the caps, checkout → Grow IPN → one event with the reserved token and the typed list, the belt, the leads line,
// the retention job. Graph / Grow / Make / Slack are stubbed; nothing leaves the machine.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { pickTier, priceOptions, readRows, draftsTick, draftsOnBoard, verifyDraftSession, rowsCsv, DRAFT_STATUS, MAX_ROWS } from '../drafts.js';
import { PKG_PRICES } from '../paylink.js';
import { sendTemplate } from '../whatsapp.js';
import { safeEqual } from '../lib.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, get: async (k, o) => m.has(k) ? m.get(k) : null, put: async (k, v, o) => { m.set(k, typeof v === 'string' ? v : v); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) };
}
let realFetch, calls = [], sheet;
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), body = init.body ? String(init.body) : ''; calls.push({ u, body });
    if (u === 'https://hook.test/status') return new Response(JSON.stringify({ events: { values: sheet.events }, guests: { values: sheet.guests }, leads: { values: [] } }));
    if (u === 'https://hook.test/grow-link') return new Response(JSON.stringify({ url: 'https://pay.grow.link/TEST-LINK' }));
    if (u === 'https://hook.test/grow') { const j = JSON.parse(body); if (j.token) { const r = Array(50).fill(''); r[1] = j.token; r[3] = j.phone; r[32] = j.tier || ''; sheet.events.push(r); } return new Response('{}'); }
    if (u === 'https://hook.test/events') { const j = JSON.parse(body); if (j.append_body) sheet.guests.push(...JSON.parse(j.append_body).values); return new Response('{}'); }
    if (/graph\.facebook\.com\/.*\/messages/.test(u)) return new Response(JSON.stringify({ messages: [{ id: 'wamid.TEST1' }] }));
    return new Response('{}');
  };
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { calls = []; sheet = { events: [], guests: [] }; });
const env = (init = {}, extra = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/grow', GROW_LINK_HOOK: 'https://hook.test/grow-link', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events',
  SLACK_ALERT_HOOK: 'https://hook.test/slack', WA_PHONE_ID_CLIENT: 'N', WA_TOKEN: 'ct', LEADS_OWN: 'on', DRAFT_FLOW: 'on', RATE: kv(init), ...extra });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
let ipN = 0;
const api = async (e, op, body, ip) => { const r = await worker.fetch(new Request('https://go.ishur.io/api/draft/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip || '10.9.' + (++ipN % 250) + '.1' }, body: JSON.stringify(body) }), e, ctx); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const ipn = (e, flat) => worker.fetch(new Request('https://go.ishur.io/api/grow-ipn?k=gk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(flat) }), e, ctx).then(r => r.text());
const PH = '0500001234', P972 = '972500001234';
async function signIn(e, phone = PH, name = 'דנה בדיקה') {
  const o = await api(e, 'otp', { phone, name });
  assert.equal(o.status, 200, JSON.stringify(o.j));
  const code = JSON.parse(e.RATE.m.get('draftotp:' + phone.replace(/^0/, '972'))).code;
  const l = await api(e, 'login', { phone, code, name });
  assert.equal(l.status, 200); assert.match(l.j.session, /^drf\./);
  return l.j.session;
}
const rowsN = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ name: 'אורח בדיקה ' + (from + i + 1), phone: '052' + String(1000000 + from + i), count: 2 }));
async function draftWith(e, n, phone = PH) {
  const session = await signIn(e, phone);
  const s = await api(e, 'setup', { session, setup: { occasion: 'wedding', name1: 'דנה', name2: 'בדיקה', event_date: '2027-06-01', venue_name: 'אולם בדיקה' } });
  assert.equal(s.status, 200, JSON.stringify(s.j));
  if (n) { const r = await api(e, 'rows', { session, draft: { rows: rowsN(n) } }); assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.draft.n, n); }
  const id = e.RATE.m.get('draftby:' + phone.replace(/^0/, '972'));
  return { session, id, d: () => JSON.parse(e.RATE.m.get('draft:' + id) || 'null') };
}

/* ── slice 1: store, login, caps ── */
test('pricing rule: the smallest package where package + 10 free records covers the typed count', () => {
  assert.equal(pickTier(0), null); assert.equal(pickTier(1), 50); assert.equal(pickTier(60), 50); assert.equal(pickTier(61), 100);
  assert.equal(pickTier(105), 100); assert.equal(pickTier(110), 100); assert.equal(pickTier(111), 200); assert.equal(pickTier(132), 200);
  assert.equal(pickTier(910), 900); assert.equal(pickTier(911), null);
  const p = priceOptions({ phone: P972, name: 'דנה בדיקה', setup: {} }, 105, { calls: 0 });
  assert.equal(p.tier, 100); assert.equal(p.free_left, 5);
  assert.deepEqual(p.options.map(o => [o.plan, o.sum]), [['basic', PKG_PRICES[100].basic], ['pro', PKG_PRICES[100].pro], ['premium', PKG_PRICES[100].premium]]);
  assert.equal(p.recommended, 'basic');
  assert.equal(priceOptions({ phone: P972, name: 'דנה בדיקה' }, 105, { calls: 1 }).recommended, 'pro');
  assert.equal(priceOptions({ phone: P972, name: 'דנה בדיקה' }, 105, { calls: 3 }).recommended, 'premium');
});
test('design is offered only when no invitation was uploaded; hostess prices come from paylink.js', () => {
  const noImg = priceOptions({ phone: P972, name: 'דנה בדיקה', img: false }, 40, { design: true }, Date.parse('2027-02-01'));
  assert.equal(noImg.design_offer, true); assert.equal(noImg.options[0].sum, 89 + 79);   /* 29/12: the 50 package is ₪89 from 02/01/2027 20:00 */
  const withImg = priceOptions({ phone: P972, name: 'דנה בדיקה', img: true }, 40, { design: true }, Date.parse('2027-02-01'));
  assert.equal(withImg.design_offer, false); assert.equal(withImg.options[0].sum, 89);
  const h = priceOptions({ phone: P972, name: 'דנה בדיקה' }, 40, { hostesses: 1 }, Date.parse('2027-02-01'));
  assert.equal(h.options[0].sum, 89 + 1790, 'list price of one hostess when no bundle is live');
  const b = priceOptions({ phone: P972, name: 'דנה בדיקה' }, 40, { hostesses: 1, calls: 3 }, Date.parse('2026-12-29'));
  assert.ok(b.options.every(o => o.sum === 1790), 'the live bundle price, never an invented one');
});
test('login: a code sent once; a wrong code is refused; the session is its own kind', async () => {
  const e = env();
  assert.equal((await api(e, 'otp', { phone: PH, name: 'דנה בדיקה' })).status, 200);
  assert.equal(calls.filter(c => /\/messages/.test(c.u)).length, 1, 'one message');
  assert.equal((await api(e, 'login', { phone: PH, code: '000000' })).status, 403);
  const code = JSON.parse(e.RATE.m.get('draftotp:' + P972)).code;
  const l = await api(e, 'login', { phone: PH, code });
  assert.equal(l.status, 200); assert.equal(l.j.draft, null);
  assert.equal(await verifyDraftSession(e, l.j.session, safeEqual), P972);
  assert.equal(await verifyDraftSession(e, l.j.session.replace(/.$/, c => (c === '0' ? '1' : '0')), safeEqual), '');
  /* it opens nothing in the personal area */
  const acct = await worker.fetch(new Request('https://go.ishur.io/api/account/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: l.j.session }) }), e, ctx);
  assert.notEqual(acct.status, 200);
  assert.equal((await api(e, 'get', { session: 'drf.972500001234.9999999999.' + 'a'.repeat(32) + '.' + 'b'.repeat(32) })).status, 403);
});
test('no more than 3 codes an hour to one phone', async () => {
  const e = env();
  for (let i = 0; i < 3; i++) assert.equal((await api(e, 'otp', { phone: PH, name: 'דנה בדיקה' })).status, 200);
  assert.equal((await api(e, 'otp', { phone: PH, name: 'דנה בדיקה' })).status, 429);
});
test('a draft has no token record and no sheet row; the reserved token is locked; a returning phone lands in her own draft', async () => {
  const e = env();
  const { session, d } = await draftWith(e, 12);
  assert.match(d().token, /^[0-9a-f-]{36}$/);
  assert.equal(e.RATE.m.get('token:' + d().token), undefined);
  assert.ok(e.RATE.m.get('draftlock:' + d().token));
  assert.equal(sheet.events.length, 0);
  const again = await signIn(e);
  const g = await api(e, 'get', { session: again });
  assert.equal(g.j.draft.rows.length, 12); assert.equal(g.j.draft.setup.venue_name, 'אולם בדיקה');
  /* one open draft per phone: a second setup edits the same one */
  await api(e, 'setup', { session, setup: { occasion: 'bar', name1: 'דנה' } });
  assert.equal([...e.RATE.m.keys()].filter(k => /^draft:/.test(k)).length, 1);
  assert.equal(JSON.stringify(g.j).includes(d().token), false, 'the reserved token never reaches the page');
});
test('the session of one phone never reads or changes the draft of another', async () => {
  const e = env();
  const a = await draftWith(e, 6);
  const sB = await signIn(e, '0500001235', 'רון בדיקה');
  assert.equal((await api(e, 'get', { session: sB })).j.draft, null);
  assert.equal((await api(e, 'rows', { session: sB, draft: { rows: rowsN(2) } })).status, 404);
  assert.equal((await api(e, 'delete', { session: sB })).status, 404);
  assert.equal(a.d().n, 6);
  assert.equal((await api(e, 'get', {})).status, 403);
});
test('caps on the server: 911 rows refused, 910 kept; 3 new drafts per phone a day; 10 per address an hour', async () => {
  const e = env();
  const { session, d } = await draftWith(e, 0);
  assert.equal((await api(e, 'rows', { session, draft: { rows: rowsN(MAX_ROWS + 1) } })).status, 422);
  assert.equal(d().typed, 0);
  assert.equal((await api(e, 'rows', { session, draft: { rows: rowsN(MAX_ROWS) } })).status, 200);
  assert.equal(d().n, MAX_ROWS);
  for (let i = 0; i < 2; i++) { assert.equal((await api(e, 'delete', { session })).status, 200); assert.equal((await api(e, 'setup', { session, setup: {} })).status, 200); }
  await api(e, 'delete', { session });
  assert.equal((await api(e, 'setup', { session, setup: {} })).status, 429, 'the fourth draft of the day');
  const e2 = env();
  for (let i = 0; i < 10; i++) { const s = await signIn(e2, '05000020' + String(10 + i)); assert.equal((await api(e2, 'setup', { session: s, setup: {} }, '10.1.1.1')).status, 200); }
  const s11 = await signIn(e2, '0500002099');
  assert.equal((await api(e2, 'setup', { session: s11, setup: {} }, '10.1.1.1')).status, 429);
});
test('counting: distinct valid phones only, read exactly as the guest-file upload reads them', () => {
  const rows = [{ name: 'א', phone: '0521000001', count: 2 }, { name: 'ב', phone: '052-1000001', count: 1 }, { name: 'ג', phone: '123', count: 1 }, { name: 'ד', phone: '0521000002', count: 1 }];
  assert.equal(readRows(rows).n, 2);
  assert.match(rowsCsv([{ name: 'כהן, "דנה"', phone: '0521000001', count: 2 }]), /"כהן, ""דנה"""/);
});
test('an empty save does not erase a typed list unless it was cleared on purpose', async () => {
  const e = env(); const { session, d } = await draftWith(e, 8);
  assert.equal((await api(e, 'rows', { session, draft: { rows: [] } })).j.kept, true);
  assert.equal(d().n, 8);
  await api(e, 'rows', { session, draft: { rows: [] }, clear: true });
  assert.equal(d().n, 0);
});

/* ── slice 3: checkout, binding, import on payment ── */
async function checkout(e, n, sel = { calls: 0 }) {
  const dr = await draftWith(e, n);
  const p = await api(e, 'price', { session: dr.session, ...sel });
  assert.equal(p.j.ok, true, JSON.stringify(p.j));
  const c = await api(e, 'checkout', { session: dr.session, ...sel, option: p.j.price.recommended, consent: true });
  assert.equal(c.j.ok, true, JSON.stringify(c.j));
  const q = JSON.parse(e.RATE.m.get('quote:' + dr.d().quote));
  return { ...dr, price: p.j.price, url: c.j.url, q };
}
test('checkout: the server counts and prices; the quote carries the draft and its reserved token; no terms tick, no link', async () => {
  const e = env();
  const dr = await draftWith(e, 105);
  assert.equal((await api(e, 'checkout', { session: dr.session, calls: 0 })).status, 400);
  const p = await api(e, 'price', { session: dr.session, calls: 1 });
  assert.equal(p.j.price.tier, 100); assert.equal(p.j.price.free_left, 5); assert.equal(p.j.price.recommended, 'pro');
  const c = await api(e, 'checkout', { session: dr.session, calls: 1, option: 'pro', consent: true, records: 50, sum: 1 });
  assert.equal(c.j.sum, PKG_PRICES[100].pro, 'a sum or a size sent by the page is ignored');
  const q = JSON.parse(e.RATE.m.get('quote:' + dr.d().quote));
  assert.equal(q.draft, dr.id); assert.equal(q.token, dr.d().token); assert.equal(q.records, 100); assert.equal(q.plan, 'pro'); assert.equal(dr.d().state, 'checkout');
  const hook = JSON.parse(calls.find(x => x.u === 'https://hook.test/grow-link').body);
  assert.equal(hook.successUrl, 'https://ishur.io/thanks.html'); assert.equal(hook.token, '');
  assert.equal(JSON.stringify(hook).includes(dr.id), false, 'no draft id leaves in the link');
  const e0 = env(); assert.equal((await api(e0, 'price', { session: (await draftWith(e0, 0)).session })).j.why, 'empty', 'nothing typed: nothing to pay for');
});
test('payment → exactly one event with the reserved token and every typed row; a repeated IPN answers duplicate', async () => {
  const e = env();
  const c = await checkout(e, 23);
  const token = c.d().token;
  const flat = { paymentDesc: c.q.description, paymentSum: String(c.q.sum), asmachta: 'DRF-1', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${c.q.id}|${c.q.code}` };
  assert.equal(await ipn(e, flat), 'ok');
  assert.equal(e.RATE.m.get('grow:DRF-1'), token, 'the event took the reserved token');
  assert.equal(JSON.parse(e.RATE.m.get('token:' + token)).phone, P972);
  assert.equal(sheet.events.filter(r => r[1] === token).length, 1); assert.equal(sheet.events.length, 1);
  assert.equal(sheet.guests.filter(g => g[28] === token).length, 23, 'all rows went through the guest-file writer');
  assert.equal(sheet.guests[0][3], 'אורח בדיקה 1'); assert.equal(sheet.guests[0][5], '2');
  assert.equal(e.RATE.m.get('draftlock:' + token), undefined, 'the lock is lifted by the payment');
  assert.ok(e.RATE.m.get('uploaded:' + token));
  assert.equal(JSON.parse(e.RATE.m.get('draftsetup:' + token)).setup.venue_name, 'אולם בדיקה');
  assert.equal(JSON.parse(e.RATE.m.get('draft:' + c.id)).state, 'paid', 'the draft is kept until the rows are verified');
  assert.equal(await ipn(e, flat), 'duplicate');
  assert.equal(sheet.events.length, 1); assert.equal(sheet.guests.length, 23);
  /* the ten-minute job sees the rows in the sheet and only then deletes the draft */
  const t = await draftsTick(e, { tokenRecord: async (en, tk) => JSON.parse(en.RATE.m.get('token:' + tk) || 'null'), readSnapshot: async () => ({ events: { values: sheet.events }, guests: { values: sheet.guests } }), logEvent: async () => {}, alert: async () => {}, guestFile: async () => { throw new Error('must not write twice'); } });
  assert.equal(t.imported, 1);
  assert.deepEqual([...e.RATE.m.keys()].filter(k => /^draft(rows|img|by|lock)?:/.test(k)), []);
  assert.equal(e.RATE.m.get('draftpend'), '[]');
  /* a second payment on the same link opens its own event, never the same token again */
  assert.equal(await ipn(e, { ...flat, asmachta: 'DRF-2' }), 'ok');
  assert.notEqual(e.RATE.m.get('grow:DRF-2'), token);
});
test('an underpaid sum does not activate the draft', async () => {
  const e = env();
  const c = await checkout(e, 23, { calls: 3 });
  const token = c.d().token;
  const r = await ipn(e, { paymentDesc: c.q.description, paymentSum: '5', asmachta: 'DRF-LOW', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${c.q.id}|${c.q.code}` });
  assert.equal(e.RATE.m.get('token:' + token), undefined, 'no event with the reserved token (answer: ' + r + ')');
  assert.notEqual(e.RATE.m.get('grow:DRF-LOW'), token);
  assert.ok(e.RATE.m.get('draftlock:' + token)); assert.equal(c.d().state, 'checkout');
  assert.equal(sheet.guests.length, 0);
});
test('the trap: a link not minted from the draft, paid by the same phone at list price, adopts her open draft', async () => {
  const e = env();
  const dr = await draftWith(e, 30);
  /* 29/12: "list price" = the list in force when the test runs (₪50 until 02/01/2027 20:00, ₪89 after; the old ₪50 inside the grace is proven in small-prices.test.mjs) */
  assert.equal(await ipn(e, { paymentDesc: '50 רשומות בסיס', paymentSum: String(PKG_PRICES[50].basic), asmachta: 'SITE-1', payerPhone: PH, fullName: 'דנה בדיקה' }), 'ok');
  assert.equal(e.RATE.m.get('grow:SITE-1'), dr.d().token);
  assert.equal(sheet.guests.filter(g => g[28] === dr.d().token).length, 30);
  /* a phone with no draft: a random token as before */
  assert.equal(await ipn(e, { paymentDesc: '50 רשומות בסיס', paymentSum: '50', asmachta: 'SITE-2', payerPhone: '0500001299', fullName: 'רון בדיקה' }), 'ok');
  assert.match(e.RATE.m.get('grow:SITE-2'), /^[0-9a-f-]{36}$/);
  /* and a payment below the list price of the package it names adopts nothing */
  const e2 = env(); const d2 = await draftWith(e2, 30);
  await ipn(e2, { paymentDesc: '50 רשומות בסיס', paymentSum: '10', asmachta: 'SITE-3', payerPhone: PH, fullName: 'דנה בדיקה' });
  assert.notEqual(e2.RATE.m.get('grow:SITE-3'), d2.d().token); assert.equal(d2.d().state, 'draft');
});
test('rows added after the link was minted: the event opens, the import is held with one red line, the draft is kept', async () => {
  const e = env();
  const c = await checkout(e, 23);   /* package 50 → room for 60 */
  await api(e, 'rows', { session: c.session, draft: { rows: rowsN(75) } });
  sheet.events = [];
  assert.equal(await ipn(e, { paymentDesc: c.q.description, paymentSum: String(c.q.sum), asmachta: 'DRF-BIG', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${c.q.id}|${c.q.code}` }), 'ok');
  const token = c.d().token;
  assert.ok(e.RATE.m.get('token:' + token));
  sheet.events.find(r => r[1] === token)[32] = '50';
  const alerts = [];
  const deps = { tokenRecord: async (en, tk) => JSON.parse(en.RATE.m.get('token:' + tk) || 'null'), readSnapshot: async () => ({ events: { values: sheet.events }, guests: { values: sheet.guests } }), logEvent: async () => {}, alert: async (...a) => { alerts.push(a); }, guestFile: async () => ({ ok: false, why: 'over-tier' }) };
  await draftsTick(e, deps); await draftsTick(e, deps);
  assert.equal(JSON.parse(e.RATE.m.get('draft:' + c.id)).state, 'paid'); assert.ok(e.RATE.m.get('draftrows:' + c.id));
  assert.ok(alerts.length <= 1, 'at most one red line');
});

/* ── slice 4: the belt ── */
test('the belt: the guests number refuses a token that is still a locked draft, and sends once the lock is gone', async () => {
  const e = env({ 'draftlock:aaaaaaaa-0000-4000-8000-000000000001': 'x' }, { WA_PHONE_ID_GUESTS: 'G', WA_TOKEN_GUESTS: 'gt' });
  const r = await sendTemplate(e, '972521000001', 'ishur_hazmana', ['א', 'ב', 'ג', 'ד', 'ה', 'ו'], '', 'he', 'guests', { token: 'aaaaaaaa-0000-4000-8000-000000000001', wave: 1 });
  assert.equal(r.ok, false); assert.equal(r.error, 'draft-unpaid');
  assert.equal(calls.filter(c => /\/messages/.test(c.u)).length, 0, 'nothing reached Meta');
  await e.RATE.delete('draftlock:aaaaaaaa-0000-4000-8000-000000000001');
  const r2 = await sendTemplate(e, '972521000001', 'ishur_hazmana', ['א', 'ב', 'ג', 'ד', 'ה', 'ו'], '', 'he', 'guests', { token: 'aaaaaaaa-0000-4000-8000-000000000001', wave: 1 });
  assert.notEqual(r2.error, 'draft-unpaid');
});

/* ── slice 5: leads + Slack ── */
test('leads: the draft shows under its own status with the live count; one quiet Slack line at 5 guests, the count only', async () => {
  const e = env();
  const dr = await draftWith(e, 4);
  const slack = () => calls.filter(c => c.u === 'https://hook.test/slack' && /טיוטה בלי רשימה/.test(c.body));
  assert.equal(slack().length, 0);
  await api(e, 'rows', { session: dr.session, draft: { rows: rowsN(6) } });
  await api(e, 'rows', { session: dr.session, draft: { rows: rowsN(9) } });
  const lines = [...e.RATE.m.entries()].filter(([k, v]) => typeof v === 'string' && /טיוטה בלי רשימה/.test(v) && !/^mlb:|^mlp:/.test(k));
  assert.ok(slack().length + lines.length >= 1, 'the line was posted or queued on the quiet path');
  assert.ok(slack().length <= 1);
  for (const c of slack()) { assert.equal(/אורח בדיקה|052\d{7}|0500001234/.test(c.body), false, 'no draft content in Slack'); }
  const lead = [...e.RATE.m.entries()].filter(([k]) => k.startsWith('mlb:i:')).map(([, v]) => JSON.parse(v)).map(x => x.lead || x).find(l => l.phone === P972);
  assert.ok(lead, 'a lead exists for the phone'); assert.equal(lead.status, DRAFT_STATUS);
  assert.equal(e.RATE.m.get('lead:' + P972), undefined, 'no lead: record, so no chase and no reminder can start');
  const body = await draftsOnBoard(e, { ok: true, items: [{ id: 'm1', phone: P972, status: DRAFT_STATUS }, { id: 'm2', phone: '972500009999', status: 'חדש' }], statuses: ['חדש', 'סגר'], colors: { status: { 'חדש': '#c4c4c4' }, owner: {} } });
  assert.deepEqual(body.statuses, ['חדש', 'סגר'], 'the stored status labels are not touched'); assert.deepEqual(body.colors.status, { 'חדש': '#c4c4c4' });
  assert.equal(body.items[0].draft.n, 9); assert.ok(body.items[0].draft.at); assert.equal(body.items[1].draft, undefined);
});
test('a status the team set on a lead is never replaced by the draft status', async () => {
  const e = env();
  const first = await draftWith(e, 1);
  const key = [...e.RATE.m.keys()].find(k => k.startsWith('mlb:i:'));
  const rec = JSON.parse(e.RATE.m.get(key)); (rec.lead || rec).status = 'שיחה חוזרת'; e.RATE.m.set(key, JSON.stringify(rec));
  await api(e, 'delete', { session: first.session });
  await api(e, 'setup', { session: first.session, setup: {} });
  const now = JSON.parse(e.RATE.m.get(key)); assert.equal((now.lead || now).status, 'שיחה חוזרת');
});

/* ── slice 6: retention + delete ── */
test('the delete button leaves no key of the draft', async () => {
  const e = env(); const dr = await draftWith(e, 7); const token = dr.d().token;
  assert.equal((await api(e, 'delete', { session: dr.session })).j.deleted, true);
  assert.deepEqual([...e.RATE.m.keys()].filter(k => /^draft(rows|img|by|lock)?:/.test(k)), []);
  assert.equal(e.RATE.m.get('draftopen'), '{}'); assert.equal(e.RATE.m.get('draftlock:' + token), undefined);
});
test('retention, fake clock: 3 months after the last edit an unpaid draft has zero keys left; an edited one and a paid one stay', async () => {
  const e = env();
  const old = await draftWith(e, 7);
  const fresh = await draftWith(e, 3, '0500001236');
  const paid = await draftWith(e, 3, '0500001237');
  const deps = { tokenRecord: async () => null, readSnapshot: async () => null, logEvent: async () => {}, alert: async () => {}, guestFile: async () => ({ ok: false }) };
  const DAY = 86400e3, t0 = Date.now();
  const set = (id, patch) => e.RATE.m.set('draft:' + id, JSON.stringify({ ...JSON.parse(e.RATE.m.get('draft:' + id)), ...patch }));
  set(paid.id, { state: 'paid' });
  assert.equal((await draftsTick(e, deps, t0 + 89 * DAY)).deleted, 0);
  set(fresh.id, { edit: t0 + 80 * DAY });
  const r = await draftsTick(e, deps, t0 + 91 * DAY);
  assert.equal(r.deleted, 1);
  const left = [...e.RATE.m.keys()].filter(k => /^draft(rows|img|by|lock)?:/.test(k));
  assert.equal(left.filter(k => k.includes(old.id) || k === 'draftby:' + P972).length, 0, left.join(' '));
  assert.equal([...e.RATE.m.values()].some(v => typeof v === 'string' && v.includes(old.id)), false, 'the id is nowhere, the open index included');
  assert.ok(e.RATE.m.get('draft:' + fresh.id)); assert.ok(e.RATE.m.get('draftrows:' + fresh.id));
  assert.ok(e.RATE.m.get('draft:' + paid.id), 'a paid draft is never deleted by retention');
  assert.equal((await draftsTick(e, deps, t0 + 171 * DAY)).deleted, 1, 'the edited one goes 3 months after its own last edit');
});

test('off switch: DRAFT_FLOW=off sends no code and opens nothing', async () => {
  const e = env({}, { DRAFT_FLOW: 'off' });
  const before = calls.length;
  const r = await api(e, 'otp', { name: 'דנה בדיקה', phone: PH });
  assert.equal(r.status, 503);
  assert.equal(calls.length, before, 'no request left the Worker');
  assert.equal([...e.RATE.m.keys()].filter(k => k.startsWith('draft')).length, 0);
});

const mp = async (e, op, fields) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) { if (v instanceof File) fd.append(k, v, v.name); else fd.append(k, v); }
  const r = await worker.fetch(new Request('https://go.ishur.io/api/draft/' + op, { method: 'POST', headers: { 'CF-Connecting-IP': '10.8.' + (++ipN % 250) + '.1' }, body: fd }), e, ctx); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const csvFile = (lines, name = 'guests-test.csv') => new File(['שם,טלפון,כמות\n' + lines.join('\n')], name, { type: 'text/csv' });

test('file upload: a CSV is added to the typed list, a number already there is not added twice, above 910 is refused', async () => {
  const e = env();
  const dr = await draftWith(e, 3);
  const r = await mp(e, 'file', { session: dr.session, file: csvFile(['קובץ בדיקה א,0521000000,2', 'קובץ בדיקה ב,054-7000001,3', 'קובץ בדיקה ג,0547000002,1']) });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.draft.n, 5, '3 typed + 2 new (one number was already typed)');
  assert.equal(r.j.draft.rows.filter(x => x.name === 'קובץ בדיקה ב')[0].count, 3);
  const big = await mp(e, 'file', { session: dr.session, file: csvFile(Array.from({ length: 910 }, (_, i) => 'גדול בדיקה ' + i + ',053' + String(1000000 + i) + ',1')) });
  assert.equal(big.status, 422); assert.equal(big.j.error, 'too-many');
  assert.equal(dr.d().n, 5, 'the stored list did not change');
  assert.equal((await mp(e, 'file', { session: 'drf.bad', file: csvFile(['א,0521000009,1']) })).status, 403);
  assert.equal((await mp(e, 'file', { session: dr.session, file: new File(['x'], 'list.exe') })).status, 422);
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]);
test('invitation: stored with the draft, copied to the event at payment, the setup step can prefill it; no design offer', async () => {
  const e = env();
  const dr = await draftWith(e, 12);
  assert.equal((await mp(e, 'image', { session: dr.session, image: new File(['not an image'], 'a.png') })).status, 422);
  const up = await mp(e, 'image', { session: dr.session, image: new File([PNG], 'invite-test.png', { type: 'image/png' }) });
  assert.equal(up.status, 200, JSON.stringify(up.j));
  const pr = await api(e, 'price', { session: dr.session, calls: 0, design: true });
  assert.equal(pr.j.price.design_offer, false); assert.equal(pr.j.price.design, false);
  const token = dr.d().token;
  assert.equal((await api(e, 'prefill', { token })).status, 404, 'before the payment the token opens nothing');
  const co = await api(e, 'checkout', { session: dr.session, calls: 0, consent: true });
  const q = JSON.parse(e.RATE.m.get('quote:' + dr.d().quote));
  assert.equal(await ipn(e, { paymentDesc: q.description, paymentSum: String(co.j.sum), asmachta: 'DRF-IMG', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${q.id}|${q.code}` }), 'ok');
  assert.ok(e.RATE.m.get('img:' + token), 'the invitation is on the event');
  const pf = await api(e, 'prefill', { token });
  assert.equal(pf.status, 200); assert.equal(pf.j.image, true); assert.equal(pf.j.setup.venue_name, 'אולם בדיקה'); assert.equal(pf.j.setup.name1, 'דנה');
});

test('after the payment the lead is no longer "טיוטה · לא שולם" and carries no draft line', async () => {
  const e = env();
  const c = await checkout(e, 8);
  const before = await draftsOnBoard(e, { ok: true, items: [(x => x.lead || x)(JSON.parse([...e.RATE.m.entries()].filter(([k]) => k.startsWith('mlb:i:'))[0][1]))] });
  assert.equal(before.items[0].status, DRAFT_STATUS); assert.equal(before.items[0].draft.n, 8);
  assert.equal(await ipn(e, { paymentDesc: c.q.description, paymentSum: String(c.q.sum), asmachta: 'DRF-LEAD', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${c.q.id}|${c.q.code}` }), 'ok');
  await new Promise(r => setTimeout(r, 50));
  const lead = JSON.parse([...e.RATE.m.entries()].filter(([k]) => k.startsWith('mlb:i:'))[0][1]);
  assert.notEqual((lead.lead || lead).status, DRAFT_STATUS, 'a paying client does not stay under the draft status');
  const after = await draftsOnBoard(e, { ok: true, items: [lead.lead || lead] });
  assert.equal(after.items[0].draft, undefined);
});

test('after 31/12 (no winter bundle): the three calls answers still map to the three real packages at list price', () => {
  const now = Date.parse('2027-01-05T10:00:00Z');
  for (const [calls, plan] of [[0, 'basic'], [1, 'pro'], [3, 'premium']]) {
    const p = priceOptions({ phone: P972, name: 'דנה בדיקה' }, 132, { calls }, now);
    assert.equal(p.recommended, plan); assert.equal(p.options.find(o => o.key === plan).sum, PKG_PRICES[200][plan]);
  }
});

/* ── review 29/12: the switch (default off), the belt fails open, repair, the real payment path, the size edge ── */
const spy = e => { const seen = []; for (const f of ['get', 'put', 'delete', 'getWithMetadata']) { const o = e.RATE[f]; e.RATE[f] = async (k, ...a) => { seen.push(f + ' ' + k); return o(k, ...a); }; } return () => seen.filter(x => /draft/.test(x)); };
const tickDeps = (e, more = {}) => ({ tokenRecord: async (en, tk) => JSON.parse(en.RATE.m.get('token:' + tk) || 'null'), readSnapshot: async () => ({ events: { values: sheet.events }, guests: { values: sheet.guests } }), logEvent: async () => {}, alert: async () => {},
  guestFile: async (en, token, rec, file) => { const n = (await file.text()).trim().split('\r\n').length - 1; for (let i = 0; i < n; i++) { const g = Array(30).fill(''); g[28] = token; sheet.guests.push(g); } await en.RATE.put('uploaded:' + token, '1'); return { ok: true, guests: n }; }, ...more });
const T1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const sendG = (e, token = T1) => sendTemplate(e, '972521000001', 'ishur_hazmana', ['א', 'ב', 'ג', 'ד', 'ה', 'ו'], '', 'he', 'guests', { token, wave: 1 });

for (const [label, extra] of [['missing', { DRAFT_FLOW: undefined }], ['"off"', { DRAFT_FLOW: 'off' }]]) {
  test('switch ' + label + ': routes answer off, and a payment, a guest send and the job touch no draft key', async () => {
    const e = env({ ['draftlock:' + T1]: 'x', draftopen: '{"00000000000000000000000000000001":"972500001234"}', draftpend: '["00000000000000000000000000000001"]', 'draftby:972500001234': '00000000000000000000000000000001' }, { ...extra, WA_PHONE_ID_GUESTS: 'G', WA_TOKEN_GUESTS: 'gt' });
    const touched = spy(e), n0 = calls.length;
    for (const op of ['otp', 'login', 'get', 'setup', 'rows', 'price', 'checkout', 'delete', 'prefill']) { const r = await api(e, op, { name: 'דנה בדיקה', phone: PH, token: T1 }); assert.equal(r.status, 503, op); assert.equal(r.j.error, 'off'); }
    assert.equal(calls.length, n0, 'no code was sent');
    assert.equal(await ipn(e, { paymentDesc: '50 רשומות בסיס', paymentSum: '50', asmachta: 'OFF-1', payerPhone: PH, fullName: 'דנה בדיקה' }), 'ok');
    assert.match(e.RATE.m.get('grow:OFF-1'), /^[0-9a-f-]{36}$/, 'a random token, as before the feature');
    const r = await sendG(e); assert.notEqual(r.error, 'draft-unpaid');
    assert.deepEqual(await draftsTick(e, tickDeps(e)), { ok: false, off: true });
    assert.deepEqual((await draftsOnBoard(e, { ok: true, items: [{ phone: P972 }] })).items[0], { phone: P972 });
    assert.deepEqual(touched(), [], 'no draft key was read or written');
  });
}

test('the belt fails OPEN: a store read that throws does not hold a guest send', async () => {
  const e = env({}, { WA_PHONE_ID_GUESTS: 'G', WA_TOKEN_GUESTS: 'gt' });
  const T2 = 'aaaaaaaa-0000-4000-8000-000000000002', get = e.RATE.get; let threw = 0;
  e.RATE.get = async (k, ...a) => { if (k === 'draftlock:' + T2) { threw++; throw new Error('KV down'); } return get(k, ...a); };
  const r = await sendG(e, T2);
  assert.equal(threw, 1); assert.notEqual(r.error, 'draft-unpaid');
  await sendG(e, T2); assert.equal(threw, 2, 'a failed read is not remembered as "no lock"');
});

test('repair: the payment wrote the event but draftPaid threw; the next run lifts the lock and imports, sends are allowed', async () => {
  const e = env({}, { WA_PHONE_ID_GUESTS: 'G', WA_TOKEN_GUESTS: 'gt' });
  const c = await checkout(e, 23), token = c.d().token, put = e.RATE.put; let broke = 0;
  e.RATE.put = async (k, v, o) => { if (k === 'draft:' + c.id && /"state":"paid"/.test(String(v)) && !broke) { broke++; throw new Error('KV write lost'); } return put(k, v, o); };
  assert.equal(await ipn(e, { paymentDesc: c.q.description, paymentSum: String(c.q.sum), asmachta: 'DRF-REP', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${c.q.id}|${c.q.code}` }), 'ok');
  assert.equal(broke, 1);
  assert.ok(e.RATE.m.get('token:' + token), 'the event exists'); assert.equal(c.d().state, 'checkout'); assert.ok(e.RATE.m.get('draftlock:' + token), 'still locked');
  assert.equal((await sendG(e, token)).error, 'draft-unpaid');
  const t = await draftsTick(e, tickDeps(e));
  assert.equal(t.repaired, 1);
  assert.equal(e.RATE.m.get('draftlock:' + token), undefined); assert.equal(c.d().state, 'paid'); assert.equal(c.d().ref, 'DRF-REP');
  assert.equal(sheet.guests.filter(g => g[28] === token).length, 23, 'the typed list was imported');
  assert.notEqual((await sendG(e, token)).error, 'draft-unpaid');
  await draftsTick(e, tickDeps(e, { guestFile: async () => { throw new Error('must not write twice'); } }));
  assert.deepEqual([...e.RATE.m.keys()].filter(k => /^draft(rows|img|by|lock)?:/.test(k)), [], 'verified and cleaned');
});

test('repair: draftPaid marked the draft paid but the lock and the queue were not written; the next run finishes', async () => {
  const e = env();
  const c = await checkout(e, 9), token = c.d().token, del = e.RATE.delete, put = e.RATE.put; let on = true;
  e.RATE.delete = async k => { if (on && k === 'draftlock:' + token) throw new Error('x'); return del(k); };
  e.RATE.put = async (k, v, o) => { if (on && (k === 'draftpend' || k === 'draftopen')) throw new Error('x'); return put(k, v, o); };
  assert.equal(await ipn(e, { paymentDesc: c.q.description, paymentSum: String(c.q.sum), asmachta: 'DRF-REP2', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${c.q.id}|${c.q.code}` }), 'ok');
  on = false;
  assert.equal(c.d().state, 'paid'); assert.ok(e.RATE.m.get('draftlock:' + token));
  const t = await draftsTick(e, tickDeps(e));
  assert.equal(t.repaired, 1); assert.equal(e.RATE.m.get('draftlock:' + token), undefined);
  assert.equal(sheet.guests.filter(g => g[28] === token).length, 9);
});

test('real payment path: with no draft the token is random and no draft key is written; an underpaid draft link takes the random path', async () => {
  const e = env(); const touched = spy(e);
  assert.equal(await ipn(e, { paymentDesc: '100 רשומות פרמיום', paymentSum: String(PKG_PRICES[100].pro), asmachta: 'PLAIN-1', payerPhone: '0500001277', fullName: 'רון בדיקה' }), 'ok');
  assert.match(e.RATE.m.get('grow:PLAIN-1'), /^[0-9a-f-]{36}$/);
  assert.deepEqual(touched(), ['get draftby:972500001277'], 'one read by key, nothing written');
  const e2 = env(); const c = await checkout(e2, 23, { calls: 3 });
  await ipn(e2, { paymentDesc: c.q.description, paymentSum: '5', asmachta: 'DRF-LOW2', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${c.q.id}|${c.q.code}` });
  const tk = e2.RATE.m.get('grow:DRF-LOW2');
  if (tk) { assert.match(tk, /^[0-9a-f-]{36}$/); assert.notEqual(tk, c.d().token); }
  assert.equal(e2.RATE.m.get('token:' + c.d().token), undefined); assert.equal(c.d().state, 'checkout'); assert.ok(e2.RATE.m.get('draftrows:' + c.id));
});

test('size edge: 300 typed, a 100 package bought through a normal site link → the draft is not adopted, nothing is lost, one info line', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 29/12: a fixed midday. Slack holds info lines 21:00-09:00, so this test failed every night */
  const e = env();
  const dr = await draftWith(e, 300), token = dr.d().token;
  assert.equal(await ipn(e, { paymentDesc: '100 רשומות בסיס', paymentSum: String(PKG_PRICES[100].basic), asmachta: 'SITE-BIG', payerPhone: PH, fullName: 'דנה בדיקה' }), 'ok');
  assert.notEqual(e.RATE.m.get('grow:SITE-BIG'), token); assert.match(e.RATE.m.get('grow:SITE-BIG'), /^[0-9a-f-]{36}$/);
  assert.equal(dr.d().state, 'draft'); assert.equal(JSON.parse(e.RATE.m.get('draftrows:' + dr.id)).rows.length, 300, 'every typed row is still in the draft');
  assert.ok(e.RATE.m.get('draftlock:' + token)); assert.equal(sheet.guests.length, 0);
  const lines = calls.filter(c => c.u === 'https://hook.test/slack' && /הרשימה נשארה בטיוטה/.test(c.body));
  assert.equal(lines.length, 1); assert.equal(/דנה|0500001234|972500001234/.test(lines[0].body), false, 'counts only');
  const t = await draftsTick(e, tickDeps(e, { guestFile: async () => { throw new Error('nothing to import'); } }));
  assert.equal(t.repaired, 0); assert.equal(t.waiting, 0);
  /* 110 typed on a 100 package is inside the free 10: adopted */
  const e2 = env(); const d2 = await draftWith(e2, 110);
  assert.equal(await ipn(e2, { paymentDesc: '100 רשומות בסיס', paymentSum: String(PKG_PRICES[100].basic), asmachta: 'SITE-110', payerPhone: PH, fullName: 'דנה בדיקה' }), 'ok');
  assert.equal(e2.RATE.m.get('grow:SITE-110'), d2.d().token);
});

test('a held import is tried once a day, with one red line in all', async () => {
  const e = env();
  const c = await checkout(e, 23);
  await api(e, 'rows', { session: c.session, draft: { rows: rowsN(75) } });
  assert.equal(await ipn(e, { paymentDesc: c.q.description, paymentSum: String(c.q.sum), asmachta: 'DRF-HOLD', payerPhone: PH, fullName: 'דנה בדיקה', cField1: `q:${c.q.id}|${c.q.code}` }), 'ok');
  let tries = 0; const alerts = [];
  const deps = tickDeps(e, { alert: async (...a) => { alerts.push(a); }, guestFile: async () => { tries++; return { ok: false, why: 'over-tier' }; } });
  const t0 = Date.now();
  for (let i = 1; i <= 150; i++) await draftsTick(e, deps, t0 + i * 600e3);   /* 25 hours of ten-minute runs */
  assert.ok(tries <= 3, 'not every ten minutes: ' + tries + ' tries in 25 hours');
  assert.ok(alerts.length <= 1); assert.equal(JSON.parse(e.RATE.m.get('draftrows:' + c.id)).rows.length, 75);
  /* the client upgraded: the daily try imports the whole list */
  await draftsTick(e, tickDeps(e), t0 + 3 * 86400e3);
  assert.equal(sheet.guests.filter(g => g[28] === c.d().token).length, 75);
});
