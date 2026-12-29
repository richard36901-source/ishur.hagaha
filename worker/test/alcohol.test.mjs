// node --test worker/test/alcohol.test.mjs — 29/12 ניהול אלכוהול באירוע (worker/alcohol.js): the price in both cases, the
// purchase (package and board), the off switch, the one alcohol hostess and her shift, the couple's list, the bar sheet of the
// night (retries, undo, after midnight, lock), the summary of the next morning, and the profit lines.
// Fake KV, fake names, fake phones. Grow (Make hook), the sheet and Slack are stubbed; nothing leaves the machine.
import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker, { _parseAddonDesc as parseAddonDesc, _parsePaidDesc as parsePaidDesc } from '../index.js';
import { priceQuote, readQuoteRef, purchaseCovered, addonList } from '../paylink.js';
import { alcoholOn, offerable, listEditable, shiftDefault, barWindow, summaryVisible, normList, applyOps, sheetItems, sheetTotals, summaryOf, emptySheet, boardDesc, isBoardDesc } from '../alcohol.js';
import { buildShifts } from '../hostess-pay.js';
import { hostessCosts, alcoholIncome, shiftPay } from '../profit.js';
import { classifyPay } from '../ops-money.js';
import { classifyAddons } from '../manage-pay.js';
import { priceOptions } from '../drafts.js';
import { withAccepted } from '../consent.js';

const TOK = 'abcdef12-0000-4000-8000-0000000000aa', T8 = TOK.slice(0, 8);
const PHONE = '972500000101', HOST_A = '972500000201', HOST_B = '972500000202', HOST_C = '972500000203';
const SID_A = 'a'.repeat(24), SID_B = 'b'.repeat(24);
const EV_DATE = '2027-03-01';
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, String(v)]));
  return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async () => ({ value: null }) };
}
let evTime = '19:30';
function snapshot() {
  const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = 'דנה בדיקה'; ev[3] = '0500000101'; ev[5] = 'חתונה'; ev[6] = EV_DATE; ev[7] = 'כן'; ev[8] = '549'; ev[31] = 'פרמיום'; ev[32] = '300'; ev[34] = 'דנה ואבי בדיקה'; ev[36] = evTime; ev[37] = 'חיפה';
  return { events: { values: [ev] }, guests: { values: [] } };
}
let realFetch, calls = [];
const hookBodies = () => calls.filter(c => c.u === 'https://hook.test/grow-link').map(c => JSON.parse(c.body));
const graphSends = () => calls.filter(c => /graph\.facebook\.com/.test(c.u) && /\/messages/.test(c.u));
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); calls.push({ u, body: init.body && typeof init.body === 'string' ? init.body : '' });
    if (u === 'https://hook.test/status') return new Response(JSON.stringify(snapshot()));
    if (u === 'https://hook.test/grow-link') return new Response(JSON.stringify({ url: 'https://pay.grow.link/L' + calls.length }));
    if (u === 'https://hook.test/grow') return new Response('ok', { status: 200 });
    return new Response('{}');
  };
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-02T10:00:00+02:00') });
});
after(() => { globalThis.fetch = realFetch; mock.timers.reset(); });
beforeEach(() => { calls = []; evTime = '19:30'; mock.timers.setTime(Date.parse('2026-12-02T10:00:00+02:00')); });
const at = iso => mock.timers.setTime(Date.parse(iso));
const STAFF = { ['staff:' + HOST_A]: JSON.stringify({ name: 'נועה בדיקה', sid: SID_A }), ['staffsid:' + SID_A]: HOST_A, ['staff:' + HOST_B]: JSON.stringify({ name: 'מאיה בדיקה', sid: SID_B }), ['staffsid:' + SID_B]: HOST_B,
  ['staff:' + HOST_C]: JSON.stringify({ name: 'טל בדיקה' }) };
const env = (init = {}, vars = { ALCOHOL_ADDON: 'on' }) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', GROW_KEY: 'gk', HOOK_STATUS: 'https://hook.test/status', HOOK_GROW: 'https://hook.test/grow', GROW_LINK_HOOK: 'https://hook.test/grow-link',
  SLACK_ALERT_HOOK: 'https://hook.test/slack', SLACK_HOOK: 'https://hook.test/slack', ...vars,
  RATE: kv(withAccepted({ ['token:' + TOK]: JSON.stringify({ phone: PHONE, name: 'דנה בדיקה' }), ...STAFF, ...init })) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const post = async (e, path, body) => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify(body) }), e, ctx); let j = null, t = ''; try { t = await r.text(); j = JSON.parse(t); } catch {} return { status: r.status, body: j, text: t }; };
const admin = (e, path, body) => post(e, path, { admin_key: 'k', ...body });
const ipn = (e, flat) => post(e, '/api/grow-ipn?k=gk', flat);
const rec = (e, k) => { const v = e.RATE.m.get(k); return v ? JSON.parse(v) : null; };
const BOUGHT = { ['alcohol:' + T8]: JSON.stringify({ token: TOK, who: { name: 'דנה בדיקה', phone: PHONE }, at: '2026-12-01T10:00:00.000Z', sum: 590, ref: 'R-1', src: 'board' }), alcoholidx: JSON.stringify([T8]) };
const HOSTED = { ['hostess:' + TOK]: JSON.stringify({ n: 2, ref: 'R-H', at: '2026-11-20T10:00:00Z' }) };   /* the event already has our hostesses */
const BEFORE_WINTER = Date.parse('2026-12-02T10:00:00+02:00'), AFTER_WINTER = Date.parse('2027-02-10T10:00:00+02:00');   /* 29/12 prices-small: 10/01 is now inside מבצע תחילת שנה (02-31/01/2027), so the list-price side moved to February */

/* ── the price ── */
test('price: 590, only with our hostesses in the same purchase, on both sides of the winter-deal end; refused without hostesses', () => {
  const base = { plan: 'premium', records: 100, name: 'דנה בדיקה', phone: '0500000101' };
  /* the two moments are on the two sides: the hostess purchase is a winter bundle before, list prices after */
  assert.ok(priceQuote({ ...base, addons: { hostesses: 2 }, now: BEFORE_WINTER }).quote.bundle); assert.equal(priceQuote({ ...base, addons: { hostesses: 2 }, now: AFTER_WINTER }).quote.bundle, undefined);
  for (const now of [BEFORE_WINTER, AFTER_WINTER]) {
    /* there is no alcohol management without our hostesses: no price, no quote */
    assert.deepEqual(priceQuote({ ...base, addons: { alcohol: true }, now }), { ok: false, why: 'alcohol-without-hostesses' });
    assert.deepEqual(priceQuote({ ...base, addons: { alcohol: true, hostesses: 0 }, now }), { ok: false, why: 'alcohol-without-hostesses' });
    const plain = priceQuote({ ...base, now }).quote;
    const with0 = priceQuote({ ...base, addons: { hostesses: 2 }, now }).quote, withH = priceQuote({ ...base, addons: { hostesses: 2, alcohol: true }, now }).quote;
    assert.equal(withH.sum - with0.sum, 590, 'with hostesses: +590');
    assert.deepEqual(withH.lines.find(l => l.key === 'alcohol'), { key: 'alcohol', label: 'ניהול אלכוהול באירוע', price: 590 });
    assert.equal(withH.alcohol, true); assert.match(withH.code, /;alc:1$/); assert.match(withH.description, / \+ ניהול אלכוהול באירוע$/);
    for (const h of [1, 2, 3]) { const a = priceQuote({ ...base, records: 800, addons: { hostesses: h }, now }), b2 = priceQuote({ ...base, records: 800, addons: { hostesses: h, alcohol: true }, now }); if (a.ok) assert.equal(b2.quote.sum - a.quote.sum, 590, h + ' hostesses'); }
    /* a purchase without the add-on is byte-for-byte what it was: no key, no code part */
    assert.equal('alcohol' in plain, false); assert.doesNotMatch(plain.code, /alc/); assert.doesNotMatch(with0.code, /alc/);
    assert.equal(with0.lines.some(l => l.key === 'alcohol'), false);
  }
  assert.deepEqual(addonList({ alcohol: true }), ['ניהול אלכוהול']);
});
test('the code in the payment: alc:1 is read back, and it counts only when the paid sum covers it', () => {
  const q = priceQuote({ plan: 'basic', records: 100, name: 'דנה בדיקה', phone: '0500000101', addons: { hostesses: 2, alcohol: true }, now: BEFORE_WINTER }).quote;
  const plain = priceQuote({ plan: 'basic', records: 100, name: 'דנה בדיקה', phone: '0500000101', addons: { hostesses: 2 }, now: BEFORE_WINTER }).quote;
  const back = readQuoteRef({ cField1: 'q:0123456789ab|' + q.code });
  assert.equal(back.code.alcohol, true);
  assert.equal('alcohol' in readQuoteRef({ cField1: 'q:0123456789ab|' + plain.code }).code, false);
  assert.equal(purchaseCovered(back.code, q.sum, BEFORE_WINTER).ok, true);
  /* a code with alc:1 added by hand, paid at the plain package price: refused */
  const forged = purchaseCovered(back.code, plain.sum, BEFORE_WINTER);
  assert.equal(forged.ok, false); assert.ok(forged.expected > plain.sum + 500, 'the add-on is inside what the code must cover');
  /* alc:1 on a code with no hostesses is not a purchase that exists: it is never covered */
  assert.equal(purchaseCovered({ plan: 'basic', records: 100, hostesses: 0, alcohol: true }, 99999, BEFORE_WINTER).ok, false);
});
test('the switch: on only by the exact word, missing = off', () => {
  assert.equal(alcoholOn({ ALCOHOL_ADDON: 'on' }), true);
  for (const v of [undefined, '', 'off', 'true', '1']) assert.equal(alcoholOn({ ALCOHOL_ADDON: v }), false, String(v));
  assert.equal(alcoholOn({}), false); assert.equal(alcoholOn(null), false);
});

/* ── the admin quote link and the package payment ── */
test('/api/pay-link: the add-on is priced with the switch on and dropped with it off; refused without hostesses', async () => {
  {
    const r = (await admin(env(), '/api/pay-link', { plan: 'basic', records: 100, addons: { alcohol: true }, name: 'דנה בדיקה', phone: '0500000101', occasion: 'wedding', event_date: EV_DATE }));
    assert.equal(r.status, 400); assert.equal(r.body.ok, false); assert.equal(r.body.error, 'alcohol-without-hostesses'); assert.equal(hookBodies().length, 0, 'no link');
  }
  const body = { plan: 'basic', records: 100, addons: { hostesses: 2, alcohol: true }, name: 'דנה בדיקה', phone: '0500000101', occasion: 'wedding', event_date: EV_DATE };
  const on = env(), off = env({}, {});
  const a = (await admin(on, '/api/pay-link', body)).body, b = (await admin(off, '/api/pay-link', body)).body;
  assert.equal(a.ok, true); assert.equal(b.ok, true);
  assert.equal(a.sum - b.sum, 590);
  const [ha, hb] = hookBodies();
  assert.match(ha.cField1, /;alc:1$/); assert.match(ha.description, /ניהול אלכוהול באירוע/);
  assert.doesNotMatch(hb.cField1, /alc/); assert.doesNotMatch(hb.description, /אלכוהול/);
  assert.equal(rec(on, 'quote:' + a.id).alcohol, true); assert.equal('alcohol' in rec(off, 'quote:' + b.id), false);
});
test('package payment with the add-on: alcohol:<tok8> is written with who, when, sum and ref; a plain package writes nothing', async () => {
  const e = env({}, { ALCOHOL_ADDON: 'on' }); e.RATE.m.delete('token:' + TOK);
  const j = (await admin(e, '/api/pay-link', { plan: 'basic', records: 100, addons: { hostesses: 2, alcohol: true }, name: 'דנה בדיקה', phone: '0500000101', occasion: 'wedding', event_date: EV_DATE })).body;
  const h = hookBodies()[0];
  const r = await ipn(e, { paymentDesc: h.description, paymentSum: String(j.sum), asmachta: 'PK-1', payerPhone: '0500000101', fullName: 'דנה בדיקה', cField1: h.cField1 });
  assert.equal(r.text, 'ok');
  const token = e.RATE.m.get('grow:PK-1'); assert.match(token, /^[0-9a-f-]{36}$/);
  const a = rec(e, 'alcohol:' + token.slice(0, 8));
  assert.equal(a.token, token); assert.equal(a.ref, 'PK-1'); assert.equal(a.sum, 590); assert.equal(a.src, 'package');
  assert.equal(a.who.phone, '972500000101'); assert.match(a.at, /^2026-12-02T/);
  assert.deepEqual(rec(e, 'alcoholidx'), [token.slice(0, 8)]);
  /* the same package without the add-on */
  const e2 = env(); e2.RATE.m.delete('token:' + TOK); calls = [];
  const j2 = (await admin(e2, '/api/pay-link', { plan: 'basic', records: 100, name: 'דנה בדיקה', phone: '0500000101' })).body, h2 = hookBodies()[0];
  await ipn(e2, { paymentDesc: h2.description, paymentSum: String(j2.sum), asmachta: 'PK-2', payerPhone: '0500000101', fullName: 'דנה בדיקה', cField1: h2.cField1 });
  assert.equal([...e2.RATE.m.keys()].some(k => k.startsWith('alcohol')), false);
});
test('a payment whose code was given alc:1 by hand, paid at the plain price: no alcohol record', async () => {
  const e = env(); e.RATE.m.delete('token:' + TOK);
  const j = (await admin(e, '/api/pay-link', { plan: 'basic', records: 100, name: 'דנה בדיקה', phone: '0500000101' })).body, h = hookBodies()[0];
  const code = h.cField1.split('|')[1] + ';alc:1';
  const r = await ipn(e, { paymentDesc: h.description, paymentSum: String(j.sum), asmachta: 'PK-3', payerPhone: '0500000101', fullName: 'דנה בדיקה', cField1: code });
  assert.equal(r.text, 'ok');
  assert.equal([...e.RATE.m.keys()].some(k => k.startsWith('alcohol')), false, 'nothing granted');
});

/* ── the board purchase ── */
test('/api/addon-pay kind alcohol: 590 for an event that has our hostesses, refused for one that has none; the link carries the event', async () => {
  const none = env();
  for (const quote of [true, false]) assert.deepEqual((await post(none, '/api/addon-pay', { token: TOK, kind: 'alcohol', quote })).body, { ok: false, why: 'no-hostesses' });
  assert.equal(hookBodies().length, 0, 'no link for an event without hostesses');
  const e2 = env(HOSTED);
  const q = (await post(e2, '/api/addon-pay', { token: TOK, kind: 'alcohol', quote: true })).body;
  assert.deepEqual({ ok: q.ok, price: q.price, desc: q.desc }, { ok: true, price: 590, desc: 'תוספת: ניהול אלכוהול באירוע · ' + T8 });
  assert.equal(hookBodies().length, 0, 'a quote makes no link');
  const e3 = env({ ['hostessbook:' + TOK]: JSON.stringify({ n: 1, date: EV_DATE }) });
  assert.equal((await post(e3, '/api/addon-pay', { token: TOK, kind: 'alcohol', quote: true })).body.price, 590);
  const m = (await post(e2, '/api/addon-pay', { token: TOK, kind: 'alcohol' })).body;
  assert.equal(m.ok, true); assert.equal(m.price, 590); assert.match(m.url, /^https:\/\/pay\.grow\.link\//);
  const h = hookBodies()[0];
  assert.equal(h.sum, 590); assert.equal(h.cField1, TOK); assert.equal(h.kind, 'alcohol'); assert.equal(h.description, 'תוספת: ניהול אלכוהול באירוע · ' + T8);
  /* the description is read by none of the other add-on readers */
  assert.deepEqual(parseAddonDesc(h.description), { kind: 'alcohol', tok8: T8, desc: h.description });
  assert.doesNotMatch(h.description, /דייל|נסיע|שליחה נוספת|סבב שיחות|מוזמנים/);
  assert.equal(isBoardDesc(boardDesc(TOK)), true); assert.equal(isBoardDesc('100 רשומות בסיס + ניהול אלכוהול באירוע'), false);
});
test('/api/addon-pay kind alcohol is refused: switch off, 3 days or less to the event, already bought, unknown event', async () => {
  const off = env({}, {});
  assert.deepEqual((await post(off, '/api/addon-pay', { token: TOK, kind: 'alcohol' })).body, { ok: false, why: 'off' });
  assert.deepEqual((await post(env({}, { ALCOHOL_ADDON: 'off' }), '/api/addon-pay', { token: TOK, kind: 'alcohol', quote: true })).body, { ok: false, why: 'off' });
  assert.equal(hookBodies().length, 0, 'no link while off');
  const e = env(HOSTED);
  at('2027-02-26T10:00:00+02:00');   /* 3 days ahead: not offered */
  assert.equal((await post(e, '/api/addon-pay', { token: TOK, kind: 'alcohol' })).body.why, 'too-late');
  at('2027-02-25T10:00:00+02:00');   /* 4 days ahead: offered */
  assert.equal((await post(e, '/api/addon-pay', { token: TOK, kind: 'alcohol', quote: true })).body.ok, true);
  assert.equal((await post(env({ ...HOSTED, ...BOUGHT }), '/api/addon-pay', { token: TOK, kind: 'alcohol' })).body.why, 'already-bought');
  assert.equal((await post(e, '/api/addon-pay', { token: 'abcdef12-0000-4000-8000-0000000000bb', kind: 'alcohol' })).status, 404);
});
test('the Grow notice of a board purchase: the record is written once; a sum under the price switches nothing on', async () => {
  const e = env(HOSTED);
  await post(e, '/api/addon-pay', { token: TOK, kind: 'alcohol' }); const h = hookBodies()[0];
  const flat = { paymentDesc: h.description, paymentSum: '590', asmachta: 'AL-1', payerPhone: '0500000101', fullName: 'דנה בדיקה', cField1: h.cField1, cField2: 'alcohol:all' };
  const tokens = () => [...e.RATE.m.keys()].filter(k => k.startsWith('token:')).length, n0 = tokens();
  assert.equal((await ipn(e, flat)).text, 'addon-applied');
  const a = rec(e, 'alcohol:' + T8);
  assert.deepEqual({ token: a.token, sum: a.sum, ref: a.ref, src: a.src, who: a.who }, { token: TOK, sum: 590, ref: 'AL-1', src: 'board', who: { name: 'דנה בדיקה', phone: '972500000101' } });
  assert.deepEqual(rec(e, 'alcoholidx'), [T8]); assert.equal(tokens(), n0, 'no new event');
  assert.equal(e.RATE.m.get('hostess:' + TOK), HOSTED['hostess:' + TOK], 'the regular hostess record is not touched');
  assert.equal(graphSends().length, 0, 'no WhatsApp went out');
  /* a low sum */
  const e2 = env(HOSTED);
  assert.equal((await ipn(e2, { ...flat, paymentSum: '10', asmachta: 'AL-2' })).text, 'addon-parked');
  assert.equal(e2.RATE.m.get('alcohol:' + T8), undefined);
});

/* ── the draft checkout ── */
test('draft checkout price: the add-on is there only when offered; without the offer the answer is what it was', () => {
  const d = { phone: PHONE, name: 'דנה בדיקה', setup: { occasion: 'wedding', event_date: EV_DATE } };
  const plain = priceOptions(d, 120, { calls: 0 }, BEFORE_WINTER);
  assert.deepEqual(priceOptions(d, 120, { calls: 0, alcohol: true }, BEFORE_WINTER), plain, 'not offered: asking for it changes nothing');
  assert.equal('alcohol_offer' in plain, false);
  /* offered, but no hostesses chosen: the question is not asked, and asking for it anyway changes nothing */
  const noHost = priceOptions(d, 120, { calls: 0 }, BEFORE_WINTER, { alcoholOffer: true });
  assert.deepEqual(noHost, plain);
  assert.deepEqual(priceOptions(d, 120, { calls: 0, alcohol: true }, BEFORE_WINTER, { alcoholOffer: true }), plain, 'alcohol without hostesses is never priced');
  /* YES to hostesses: the second question appears, at 590 */
  const host = priceOptions(d, 120, { calls: 0, hostesses: 1 }, BEFORE_WINTER);
  const asked = priceOptions(d, 120, { calls: 0, hostesses: 1 }, BEFORE_WINTER, { alcoholOffer: true });
  assert.deepEqual({ o: asked.alcohol_offer, a: asked.alcohol, p: asked.alcohol_price }, { o: true, a: false, p: 590 });
  assert.deepEqual(asked.options, host.options);
  const picked = priceOptions(d, 120, { calls: 0, hostesses: 1, alcohol: true }, BEFORE_WINTER, { alcoholOffer: true });
  assert.equal(picked.alcohol, true); assert.ok(picked.options.length > 0);
  picked.options.forEach((o, i) => { assert.equal(o.sum - host.options[i].sum, 590); assert.deepEqual(o.lines.at(-1), { label: 'ניהול אלכוהול באירוע', price: 590 }); });
});

/* ── rules of time ── */
test('offered more than 3 days ahead; the list is open until the event starts; the bar sheet lives through the night', () => {
  const now = Date.parse('2027-02-25T10:00:00+02:00');
  assert.equal(offerable({ date: '2027-03-01' }, now), true); assert.equal(offerable({ date: '2027-02-28' }, now), false);
  assert.equal(offerable({ date: '2027-03-01', cancelled: true }, now), false); assert.equal(offerable({ date: '' }, now), false); assert.equal(offerable(null, now), false);
  assert.equal(listEditable({ date: EV_DATE, time: '19:30' }, Date.parse('2027-03-01T19:29:00+02:00')), true);
  assert.equal(listEditable({ date: EV_DATE, time: '19:30' }, Date.parse('2027-03-01T19:30:00+02:00')), false);
  assert.equal(listEditable({ date: EV_DATE, time: '' }, Date.parse('2027-03-01T15:59:00+02:00')), true, 'no hour on the event: until 16:00');
  assert.equal(listEditable({ date: EV_DATE, time: '' }, Date.parse('2027-03-01T16:00:00+02:00')), false);
  assert.deepEqual(shiftDefault('19:30'), { def_in: '18:30', def_out: '00:00' });
  assert.deepEqual(shiftDefault('00:30'), { def_in: '23:30', def_out: '00:00' });
  assert.deepEqual(shiftDefault(''), { def_in: '', def_out: '' });
  assert.equal(barWindow(EV_DATE, Date.parse('2027-02-28T23:59:00+02:00')), 'before');
  assert.equal(barWindow(EV_DATE, Date.parse('2027-03-01T00:01:00+02:00')), 'open');
  assert.equal(barWindow(EV_DATE, Date.parse('2027-03-02T00:20:00+02:00')), 'open', 'after midnight the sheet is still hers');
  assert.equal(barWindow(EV_DATE, Date.parse('2027-03-02T12:00:00+02:00')), 'after');
  const locked = { locked: { at: 'x' } };
  assert.equal(summaryVisible(EV_DATE, locked, Date.parse('2027-03-02T07:59:00+02:00')), false);
  assert.equal(summaryVisible(EV_DATE, locked, Date.parse('2027-03-02T08:00:00+02:00')), true);
  assert.equal(summaryVisible(EV_DATE, {}, Date.parse('2027-03-03T08:00:00+02:00')), false, 'not closed by the hostess: nothing shown');
});

/* ── the couple's list ── */
test('normList: names cleaned, rows capped, counts bounded, ids kept or made', () => {
  const l = normList([{ id: 'vodka750', name: '  וודקה  ', size: '750 מ״ל', count: 12 }, { name: '<b>ויסקי</b>', count: -4 }, { name: '', count: 3 }, { id: 'vodka750', name: 'ג׳ין', count: 5000 }, 'x', null]);
  assert.equal(l.length, 3);
  assert.deepEqual(l[0], { id: 'vodka750', name: 'וודקה', size: '750 מ״ל', count: 12 });
  assert.equal(l[1].name, 'b ויסקי /b'); assert.equal(l[1].count, 0);
  assert.notEqual(l[2].id, 'vodka750'); assert.equal(l[2].count, 999);
  assert.equal(normList(Array.from({ length: 150 }, (_, i) => ({ name: 'משקה ' + i, count: 1 }))).length, 60);
  assert.deepEqual(normList('x'), []);
});
test('/api/alcohol on the board: offer, list saved and read back, closed when the event starts, nothing while off', async () => {
  const off = env({}, {});
  assert.deepEqual((await post(off, '/api/alcohol', { token: TOK, action: 'get' })).body, { ok: true, on: false });
  assert.deepEqual((await post(env(), '/api/alcohol', { token: TOK, action: 'get' })).body, { ok: true, on: true, bought: false, offer: null }, 'an event without our hostesses gets no offer');
  const e = env(HOSTED);
  assert.deepEqual((await post(e, '/api/alcohol', { token: TOK, action: 'get' })).body, { ok: true, on: true, bought: false, offer: { price: 590, with_hostess: true, label: 'ניהול אלכוהול באירוע' } });
  at('2027-02-27T10:00:00+02:00');
  assert.equal((await post(e, '/api/alcohol', { token: TOK })).body.offer, null, '2 days ahead: no offer');
  assert.equal((await post(e, '/api/alcohol', { token: TOK, action: 'list', items: [{ name: 'וודקה', count: 3 }] })).body.bought, false, 'no list without a purchase');
  assert.equal(e.RATE.m.get('alclist:' + T8), undefined);
  assert.equal((await post(e, '/api/alcohol', { token: 'abcdef12-0000-4000-8000-0000000000bb' })).status, 404);
  /* bought */
  const b = env(BOUGHT, {});   /* the switch went off after the purchase: the couple keeps the list */
  const s = (await post(b, '/api/alcohol', { token: TOK, action: 'list', items: [{ name: 'וודקה', size: '750 מ״ל', count: 12 }, { name: 'ויסקי', size: '700 מ״ל', count: 6 }] })).body;
  assert.equal(s.saved, true); assert.equal(s.list.items.length, 2);
  const g = (await post(b, '/api/alcohol', { token: TOK, action: 'get' })).body;
  assert.equal(g.bought, true); assert.equal(g.editable, true); assert.deepEqual(g.list.items.map(x => [x.name, x.count]), [['וודקה', 12], ['ויסקי', 6]]); assert.equal('summary' in g, false);
  at('2027-03-01T19:30:00+02:00');
  const late = (await post(b, '/api/alcohol', { token: TOK, action: 'list', items: [] })).body;
  assert.deepEqual({ ok: late.ok, why: late.why, n: late.list.items.length }, { ok: false, why: 'closed', n: 2 });
  assert.equal(rec(b, 'alclist:' + T8).items.length, 2, 'the stored list did not change');
});

/* ── staffing ── */
test('the alcohol hostess: only on an event that bought it, only staff, never one of its regular hostesses, exactly one', async () => {
  const none = env();
  const j0 = (await admin(none, '/api/journal-hostess', {})).body;
  assert.equal('alcohol' in j0, false, 'no purchase anywhere: the journal answer has no alcohol key');
  assert.equal((await admin(none, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: HOST_A, on: true })).body.why, 'not-bought');
  assert.equal((await post(none, '/api/alcohol-admin', { admin_key: 'bad', action: 'assign', tok8: T8, phone: HOST_A, on: true })).status, 403);
  const e = env({ ...BOUGHT, ['hostassign:' + T8]: JSON.stringify([HOST_B]) });
  const j1 = (await admin(e, '/api/journal-hostess', {})).body;
  assert.deepEqual(j1.alcohol, { [T8]: { phone: '' } }, 'bought, nobody yet');
  assert.equal((await admin(e, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: HOST_B, on: true })).body.why, 'regular-hostess');
  assert.equal((await admin(e, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: '972500000999', on: true })).body.why, 'not-staff');
  assert.equal(e.RATE.m.get('alcassign:' + T8), undefined);
  const a = (await admin(e, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: HOST_A, on: true, who: 'מנהל' })).body;
  assert.deepEqual({ ok: a.ok, changed: a.changed, alc: a.alcohol }, { ok: true, changed: true, alc: { [T8]: { phone: HOST_A } } });
  const asg = rec(e, 'alcassign:' + T8);
  assert.deepEqual({ phone: asg.phone, date: asg.date, time: asg.time, name: asg.name, city: asg.city }, { phone: HOST_A, date: EV_DATE, time: '19:30', name: 'דנה ואבי בדיקה', city: 'חיפה' });
  assert.deepEqual(rec(e, 'hostassign:' + T8), [HOST_B], 'the regular hostesses of the event are untouched');
  /* her shift: one hour before the event until 00:00, by the pay screen's own builder */
  const sh = rec(e, `hostshift:${T8}:${HOST_A}`);
  assert.deepEqual({ date: sh.date, role: sh.role, i: sh.def_in, o: sh.def_out }, { date: EV_DATE, role: 'alcohol', i: '18:30', o: '00:00' });
  assert.ok(rec(e, 'hostshiftidx').includes(`${T8}:${HOST_A}`));
  const built = buildShifts({ stored: { [`${T8}:${HOST_A}`]: sh }, names: { [HOST_A]: 'נועה בדיקה' } })[0];
  assert.deepEqual({ in: built.in, out: built.out, hours: built.hours, role: built.role, im: built.in_manual }, { in: '18:30', out: '00:00', hours: 5.5, role: 'alcohol', im: false });
  /* hours typed by hand win over the default; her own reports win over the default too */
  assert.equal(buildShifts({ stored: { [`${T8}:${HOST_A}`]: { ...sh, in: '18:00', out: '01:00' } } })[0].hours, 7);
  assert.equal(buildShifts({ stored: { [`${T8}:${HOST_A}`]: sh }, log: [{ phone: HOST_A, day: EV_DATE, ts: 1, kind: 'arrive', time: '18:10' }] })[0].in, '18:10');
  /* the same press again changes nothing; another hostess replaces her */
  assert.equal((await admin(e, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: HOST_A, on: true })).body.changed, false);
  const c = (await admin(e, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: HOST_C, on: true })).body;
  assert.equal(c.alcohol[T8].phone, HOST_C);
  assert.equal(e.RATE.m.get(`hostshift:${T8}:${HOST_A}`), undefined, 'the first one has no shift any more');
  assert.equal(rec(e, `hostshift:${T8}:${HOST_C}`).role, 'alcohol');
  /* taken off */
  const o = (await admin(e, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: HOST_C, on: false })).body;
  assert.equal(o.alcohol[T8].phone, ''); assert.equal(e.RATE.m.get('alcassign:' + T8), undefined); assert.equal(e.RATE.m.get(`hostshift:${T8}:${HOST_C}`), undefined);
  assert.equal(graphSends().length, 0, 'assigning sends nothing');
});
test('an event with no start hour: the shift has no default hours (they are typed on the pay screen)', async () => {
  evTime = '';
  const e = env(BOUGHT);
  await admin(e, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: HOST_A, on: true });
  const sh = rec(e, `hostshift:${T8}:${HOST_A}`);
  assert.deepEqual({ role: sh.role, i: sh.def_in, o: sh.def_out }, { role: 'alcohol', i: '', o: '' });
  assert.equal(buildShifts({ stored: { [`${T8}:${HOST_A}`]: sh } })[0].hours, 0);
});
test('a regular shift is built exactly as before (no role, no default hours)', () => {
  const s = buildShifts({ stored: { [`${T8}:${HOST_B}`]: { date: EV_DATE, name: 'דנה ואבי בדיקה', city: 'חיפה' } }, pay: { [HOST_B]: { mode: 'hour', rate: 50 } } })[0];
  assert.equal('role' in s, false); assert.deepEqual({ in: s.in, out: s.out, hours: s.hours, missing: s.missing }, { in: '', out: '', hours: 0, missing: 'hours' });
});

/* ── the bar sheet ── */
const ITEMS = [{ id: 'vodka', name: 'וודקה', size: '750 מ״ל', listed: 12 }, { id: 'whisky', name: 'ויסקי', size: '700 מ״ל', listed: 6 }];
test('applyOps: counts are absolute, each tap is applied once, undo cancels a hand-out, after the lock nothing changes', () => {
  let r = applyOps(null, [{ id: 'op0001', t: 'open', item: 'vodka', n: 11 }, { id: 'op0002', t: 'open', item: 'whisky', n: 6 }, { id: 'op0003', t: 'out', item: 'vodka', n: 3, at: 1000 }, { id: 'op0004', t: 'out', item: 'vodka', n: 2, at: 2000 }], { items: ITEMS, now: 5000 });
  assert.deepEqual(r.done, ['op0001', 'op0002', 'op0003', 'op0004']); assert.equal(r.changed, true);
  let t = sheetTotals(ITEMS, r.sheet);
  assert.deepEqual(t.rows[0], { id: 'vodka', name: 'וודקה', size: '750 מ״ל', listed: 12, brought: 11, given: 5, storage: 6, returned: null, opened: null });
  /* the phone sends the same taps again (no answer reached it): nothing is counted twice */
  const again = applyOps(r.sheet, [{ id: 'op0003', t: 'out', item: 'vodka', n: 3 }, { id: 'op0004', t: 'out', item: 'vodka', n: 2 }], { items: ITEMS, now: 6000 });
  assert.equal(again.changed, false); assert.deepEqual(again.done, ['op0003', 'op0004']); assert.equal(sheetTotals(ITEMS, again.sheet).rows[0].given, 5);
  /* undo, a note, a drink that was not on the list, the closing count */
  r = applyOps(r.sheet, [{ id: 'op0005', t: 'undo', ref: 'op0004' }, { id: 'op0006', t: 'note', text: ' בקבוק אחד הגיע סדוק ' }, { id: 'op0007', t: 'item', item: 'arak', name: 'ערק', size: '700 מ״ל' },
    { id: 'op0008', t: 'open', item: 'arak', n: 4 }, { id: 'op0009', t: 'close', item: 'vodka', n: 7 }, { id: 'op0010', t: 'close', item: 'whisky', n: 6 }, { id: 'op0011', t: 'close', item: 'arak', n: 9 }], { items: ITEMS, now: 7000 });
  assert.equal(r.refused.length, 0);
  const items = sheetItems({ items: [{ id: 'vodka', name: 'וודקה', size: '750 מ״ל', count: 12 }, { id: 'whisky', name: 'ויסקי', size: '700 מ״ל', count: 6 }] }, r.sheet);
  assert.equal(items.length, 3); assert.equal(items[2].added, true);
  t = sheetTotals(items, r.sheet);
  assert.equal(t.rows[0].given, 3); assert.equal(t.rows[0].opened, 4); assert.equal(t.rows[1].opened, 0);
  assert.equal(t.rows[2].opened, 0, 'more counted back than brought never goes below 0');
  assert.equal(r.sheet.note, 'בקבוק אחד הגיע סדוק');
  /* bad taps are refused, never applied */
  const bad = applyOps(r.sheet, [{ id: 'op0012', t: 'out', item: 'nope', n: 1 }, { id: 'op0013', t: 'out', item: 'vodka', n: 0 }, { id: 'x', t: 'note', text: 'a' }, { id: 'op0014', t: 'boom' }], { items, now: 8000 });
  assert.deepEqual(bad.refused, ['op0012', 'op0013', 'op0014']); assert.equal(bad.changed, false);
  /* the lock */
  const lk = applyOps(r.sheet, [{ id: 'op0020', t: 'lock' }, { id: 'op0021', t: 'out', item: 'vodka', n: 1 }], { items, now: 9000, by: 'נועה בדיקה' });
  assert.equal(lk.sheet.locked.by, 'נועה בדיקה'); assert.deepEqual(lk.done, ['op0020']); assert.deepEqual(lk.refused, ['op0021']);
  assert.equal(sheetTotals(items, lk.sheet).rows[0].given, 3);
  const sum = summaryOf(items, lk.sheet);
  assert.deepEqual(sum.rows, [{ name: 'וודקה', size: '750 מ״ל', brought: 11, opened: 4, returned: 7 }, { name: 'ויסקי', size: '700 מ״ל', brought: 6, opened: 0, returned: 6 }, { name: 'ערק', size: '700 מ״ל', brought: 4, opened: 0, returned: 9 }]);
  assert.deepEqual(sum.total, { brought: 21, opened: 4, returned: 22 }); assert.equal(sum.note, 'בקבוק אחד הגיע סדוק'); assert.equal(sum.by, 'נועה');
});
test('an undo that reaches the server before its hand-out cancels it; a drink with no closing count is taken as not opened beyond the bar', () => {
  const r = applyOps(null, [{ id: 'op0001', t: 'open', item: 'vodka', n: 10 }, { id: 'op0003', t: 'undo', ref: 'op0002' }, { id: 'op0002', t: 'out', item: 'vodka', n: 4 }, { id: 'op0004', t: 'out', item: 'vodka', n: 2 }], { items: ITEMS, now: 1 });
  assert.equal(sheetTotals(ITEMS, r.sheet).rows[0].given, 2);
  assert.deepEqual(summaryOf(ITEMS, r.sheet).rows, [{ name: 'וודקה', size: '750 מ״ל', brought: 10, opened: 2, returned: 8 }]);
  assert.deepEqual(summaryOf(ITEMS, emptySheet()).rows, []);
});
test('/api/bar: her own link opens her own event on its day, through the night, and the sheet locks', async () => {
  const e = env({ ...BOUGHT, ['alclist:' + T8]: JSON.stringify({ items: [{ id: 'vodka', name: 'וודקה', size: '750 מ״ל', count: 12 }, { id: 'whisky', name: 'ויסקי', size: '700 מ״ל', count: 6 }] }) });
  await admin(e, '/api/alcohol-admin', { action: 'assign', tok8: T8, phone: HOST_A, on: true });
  assert.equal((await post(e, '/api/bar', { s: 'zz', action: 'load' })).status, 403);
  assert.equal((await post(e, '/api/bar', { s: 'c'.repeat(24), action: 'load' })).status, 403);
  /* before the day */
  const early = (await post(e, '/api/bar', { s: SID_A, action: 'load' })).body;
  assert.deepEqual({ none: early.none, next: early.next }, { none: true, next: { date: EV_DATE, name: 'דנה ואבי בדיקה' } });
  assert.equal((await post(e, '/api/bar', { s: SID_A, action: 'who' })).body.has, false);
  /* the event day */
  at('2027-03-01T18:40:00+02:00');
  assert.equal((await post(e, '/api/bar', { s: SID_A, action: 'who' })).body.has, true);
  assert.equal((await post(e, '/api/bar', { s: SID_B, action: 'who' })).body.has, false, 'another hostess has no bar sheet');
  assert.equal((await post(e, '/api/bar', { s: SID_B, action: 'sync', ops: [{ id: 'op9001', t: 'lock' }] })).body.none, true);
  assert.equal(e.RATE.m.get('alcsheet:' + T8), undefined, 'she cannot write the sheet');
  const l = (await post(e, '/api/bar', { s: SID_A, action: 'load' })).body;
  assert.deepEqual(l.rows.map(r => [r.id, r.listed, r.brought]), [['vodka', 12, null], ['whisky', 6, null]]);
  assert.equal(l.event.name, 'דנה ואבי בדיקה'); assert.equal(l.locked, null);
  assert.equal(JSON.stringify(l).includes(TOK), false, 'the board link of the couple never reaches her phone');
  const ops = [{ id: 'op0001', t: 'open', item: 'vodka', n: 12 }, { id: 'op0002', t: 'open', item: 'whisky', n: 5 }, { id: 'op0003', t: 'out', item: 'vodka', n: 4, at: Date.now() }];
  const s1 = (await post(e, '/api/bar', { s: SID_A, action: 'sync', ops })).body;
  assert.deepEqual(s1.done, ['op0001', 'op0002', 'op0003']);
  assert.deepEqual(s1.total, { brought: 17, given: 4, storage: 13, returned: 0, opened: 0 });
  assert.equal(s1.outs.length, 1); assert.equal(s1.outs[0].item, 'vodka');
  /* the same request again after a lost answer */
  const s2 = (await post(e, '/api/bar', { s: SID_A, action: 'sync', ops })).body;
  assert.deepEqual(s2.done, ['op0001', 'op0002', 'op0003']); assert.equal(s2.total.given, 4);
  /* 00:20 the next day: the closing count and the hand-over */
  at('2027-03-02T00:20:00+02:00');
  const s3 = (await post(e, '/api/bar', { s: SID_A, action: 'sync', ops: [{ id: 'op0004', t: 'out', item: 'whisky', n: 2, at: Date.now() }, { id: 'op0005', t: 'close', item: 'vodka', n: 7 }, { id: 'op0006', t: 'close', item: 'whisky', n: 3 }, { id: 'op0007', t: 'note', text: 'הכול נמסר לאבא של החתן' }, { id: 'op0008', t: 'lock' }] })).body;
  assert.equal(s3.refused.length, 0); assert.ok(s3.locked && s3.locked.at);
  assert.deepEqual(s3.total, { brought: 17, given: 6, storage: 11, returned: 10, opened: 7 });
  const s4 = (await post(e, '/api/bar', { s: SID_A, action: 'sync', ops: [{ id: 'op0009', t: 'out', item: 'vodka', n: 1 }] })).body;
  assert.deepEqual(s4.refused, ['op0009']); assert.equal(s4.total.given, 6, 'locked');
  /* the couple: nothing at night, the summary from 08:00 */
  at('2027-03-02T07:30:00+02:00');
  assert.equal('summary' in (await post(e, '/api/alcohol', { token: TOK })).body, false);
  at('2027-03-02T08:00:00+02:00');
  const g = (await post(e, '/api/alcohol', { token: TOK })).body;
  assert.deepEqual(g.summary.rows, [{ name: 'וודקה', size: '750 מ״ל', brought: 12, opened: 5, returned: 7 }, { name: 'ויסקי', size: '700 מ״ל', brought: 5, opened: 2, returned: 3 }]);
  assert.equal(g.summary.note, 'הכול נמסר לאבא של החתן'); assert.equal(g.editable, false);
  /* noon of the next day: her page is closed */
  at('2027-03-02T12:00:00+02:00');
  assert.equal((await post(e, '/api/bar', { s: SID_A, action: 'load' })).body.none, true);
  /* the admin reads the same summary */
  const ad = (await admin(e, '/api/alcohol-admin', { action: 'summary', tok8: T8 })).body;
  assert.equal(ad.locked, true); assert.deepEqual(ad.summary.total, { brought: 17, opened: 7, returned: 10 }); assert.equal(ad.hostess.phone, HOST_A);
  assert.equal(graphSends().length, 0, 'no message to anybody');
});

/* ── admin chips and profit ── */
test('the admin add-on list shows the purchase: paid from the board, included when it came with the package', () => {
  const a = classifyAddons({ alcohol: BOUGHT['alcohol:' + T8] }).find(x => x.kind === 'alcohol');
  assert.deepEqual({ label: a.label, status: a.status, sum: a.sum, ref: a.ref }, { label: 'ניהול אלכוהול באירוע', status: 'paid', sum: 590, ref: 'R-1' });
  const p = classifyAddons({ alcohol: JSON.stringify({ token: TOK, at: '2026-12-01T10:00:00Z', sum: 590, ref: 'PK', src: 'package' }) }).find(x => x.kind === 'alcohol');
  assert.deepEqual({ status: p.status, sum: p.sum, note: p.note }, { status: 'included', sum: null, note: '₪590 מתוך תשלום החבילה' });
  assert.equal(classifyAddons({}).some(x => x.kind === 'alcohol'), false);
});
test('profit: the alcohol payment is one add-on line, the alcohol hostess is one hostess cost, each counted once', async () => {
  const pay = (desc, sum, extra = {}) => ({ kind: 'pay', ts: Date.parse('2026-12-02T10:00:00+02:00'), data: { ipn: { paymentDesc: desc, paymentSum: String(sum), ...extra } } });
  const board = classifyPay(pay('תוספת: ניהול אלכוהול באירוע · ' + T8, 590));
  assert.deepEqual(board.lines, [{ kind: 'addon', ils: 590, estimated: false, alcohol: true }]);
  assert.equal(board.lines.reduce((s, l) => s + l.ils, 0), 590, 'the lines add up to the payment');
  {
    const q = priceQuote({ plan: 'basic', records: 100, name: 'דנה בדיקה', phone: '0500000101', addons: { hostesses: 2, alcohol: true }, now: BEFORE_WINTER }).quote;
    const pk = classifyPay(pay(q.description, q.sum), { parsePaidDesc });
    assert.equal(pk.lines.reduce((s, l) => s + l.ils, 0), q.sum, 'package + add-on = the payment');
    assert.deepEqual(pk.lines.filter(l => l.alcohol), [{ kind: 'addon', ils: 590, estimated: true, alcohol: true }]);
  }
  assert.deepEqual(alcoholIncome([{ tok8: T8, lines: board.lines }, { tok8: T8, lines: [{ kind: 'package', ils: 500 }] }, { lines: board.lines }]), { [T8]: 590 });
  /* her shift, by the existing rule: hours x 50 + 50 travel; the owners' own shifts cost nothing */
  const shifts = [{ tok8: T8, phone: HOST_A, date: EV_DATE, hours: 5.5, mode: 'hour', rate: 0, role: 'alcohol' }, { tok8: T8, phone: HOST_B, date: EV_DATE, hours: 6, mode: 'hour', rate: 0 }];
  const hc = hostessCosts([], shifts, { from: '2026-01-01' });
  assert.equal(shiftPay(shifts[0]), 325);
  assert.deepEqual(hc.alcohol, { [T8]: 325 });
  assert.equal(hc.byTok[T8], 325 + 350, 'inside the event hostess cost exactly once');
  assert.equal(hc.rows.length, 2); assert.ok(hc.rows.every(r => r.line === 'hostess' && r.name === 'דיילות'));
  assert.deepEqual(hostessCosts([], shifts, { from: '2026-01-01', own: [HOST_A] }).alcohol, {}, 'an owner works it unpaid');
  assert.deepEqual(hostessCosts([], [shifts[1]], { from: '2026-01-01' }).alcohol, {});
});

// ── the screens: the admin quote builder asks for the switch, and the clients screen counts the missing alcohol hostess ──
import { readFileSync as readSrc } from 'node:fs';
import vmScreens from 'node:vm';
const srcOf = p => readSrc(new URL('../../' + p, import.meta.url), 'utf8');

test('admin: the quote builder learns from the Worker whether the add-on is offered (action state), and only an admin may ask', async () => {
  assert.deepEqual((await admin(env(), '/api/alcohol-admin', { action: 'state' })).body, { ok: true, on: true });
  assert.deepEqual((await admin(env({}, { ALCOHOL_ADDON: 'off' }), '/api/alcohol-admin', { action: 'state' })).body, { ok: true, on: false });
  const noVar = env({}, {});
  assert.equal((await admin(noVar, '/api/alcohol-admin', { action: 'state' })).body.on, false, 'a missing switch is off');
  assert.equal((await post(env(), '/api/alcohol-admin', { admin_key: 'bad', action: 'state' })).status, 403);
});

test('admin quote builder: the alcohol question exists only under hostesses, at 590, and is never sent without them or while the add-on is off', () => {
  const w = { Intl, Date, Promise, console }; w.window = w; w.self = w;
  vmScreens.runInNewContext(srcOf('config.js'), w); vmScreens.runInNewContext(srcOf('assets/paylink-gen.js'), w);
  const G = w.IshurPayLinkGen, cfg = w.ISHUR_CONFIG;
  const base = { plan: 'basic', records: 100, hostesses: 2, name: 'דנה בדיקה', phone: '0500000101', occasion: 'wedding', event_date: '', alcohol: true };
  assert.equal(G.payload({ ...base, alcohol_on: false }, cfg).addons.alcohol, false, 'switch off: not sent');
  assert.equal(G.payload({ ...base, alcohol_on: true }, cfg).addons.alcohol, true);
  assert.equal(G.payload({ ...base, alcohol_on: true, hostesses: 0 }, cfg).addons.alcohol, false, 'no hostesses: not sent');
  const line = s => (G.price(s, cfg).lines.find(l => /ניהול אלכוהול/.test(l.label)) || {}).price;
  assert.equal(line({ ...base, alcohol_on: true }), 590);
  assert.equal(line({ ...base, alcohol_on: true, hostesses: 0 }), undefined);
  assert.equal(line({ ...base, alcohol_on: false }), undefined);
  const html = s => G.render({ ...G.fresh(), ...s }, cfg);
  assert.match(html({ ...base, alcohol_on: true }), /data-tg="alcohol"/); assert.match(html({ ...base, alcohol_on: true }), /להוסיף ניהול אלכוהול\?/);
  assert.match(html({ ...base, alcohol_on: true }), /מה זה ניהול אלכוהול\?/);
  assert.doesNotMatch(html({ ...base, alcohol_on: true, hostesses: 0 }), /אלכוהול/, 'without hostesses the builder does not ask');
  assert.doesNotMatch(html({ ...base, alcohol_on: false }), /אלכוהול/);
  /* the preview equals the server's price */
  const q = priceQuote({ plan: 'basic', records: 100, name: 'דנה בדיקה', phone: '0500000101', occasion: 'wedding', addons: { hostesses: 2, alcohol: true } }).quote;
  assert.equal(q.lines.find(l => l.key === 'alcohol').price, line({ ...base, alcohol_on: true }));
});

test('clients screen: an event that bought the add-on counts in "דורש שיבוץ" until its alcohol hostess is assigned', () => {
  const w = { Intl, Date, Promise }; w.window = w; vmScreens.runInNewContext(srcOf('assets/client-card.js'), w);
  const C = w.IshurClientCard, NOW = Date.parse('2026-12-22T10:00:00Z');
  const tA = 'aaaa0001', tB = 'aaaa0002', tC = 'aaaa0003', full = t => t + '-0000-4000-8000-000000000000';
  const J = { ok: true, staff: [{ phone: HOST_A, name: 'נועה בדיקה' }, { phone: HOST_B, name: 'מיכל בדיקה' }], events: [
    { tok8: tA, date: '2027-02-01', need: 0, assigned: [] },             /* alcohol alone, nobody yet */
    { tok8: tB, date: '2027-02-01', need: 1, assigned: [HOST_B] },      /* hostesses complete, alcohol hostess assigned */
    { tok8: tC, date: '2026-12-25', need: 2, assigned: [HOST_B] }],     /* one regular hostess missing and the alcohol one, in 3 days */
    alcohol: { [tA]: { phone: '' }, [tB]: { phone: HOST_A }, [tC]: { phone: '' } } };
  assert.equal(C._take(J), true);
  const a = C.needs({ token: full(tA), date: '2027-02-01' }, {}, NOW);
  assert.equal(a.label, 'ניהול אלכוהול · חסרה דיילת'); assert.equal(a.missing, 0); assert.equal(a.alcohol, true);
  assert.equal(C.needs({ token: full(tB), date: '2027-02-01' }, {}, NOW), null, 'everything assigned: not in the chip');
  const c = C.needs({ token: full(tC), date: '2026-12-25' }, {}, NOW);
  assert.equal(c.missing, 1); assert.equal(c.urgent, true); assert.match(c.label, /^חסרה דיילת · עוד 3 ימים \+ אלכוהול$/);
  assert.equal(C.needs({ token: full(tA), date: '2027-02-01' }, { hold: true }, NOW), null, 'a held event is not chased');
  assert.equal(C.needs({ token: full(tA), date: '2027-02-01', cancelled: true }, {}, NOW), null);
  assert.equal(C.alcohol({ token: full(tB) }).name, 'נועה בדיקה');
  assert.equal(C.alcohol({ token: 'bbbb0009-0000-4000-8000-000000000000' }), null, 'an event that did not buy it');
  assert.match(C.hostBlock({ token: full(tA), date: '2027-02-01' }, NOW), /ניהול אלכוהול · חסרה דיילת/);
  /* an answer of the Worker without the alcohol field (switch off, nothing bought) changes nothing */
  const C2 = (() => { const x = { Intl, Date, Promise }; x.window = x; vmScreens.runInNewContext(srcOf('assets/client-card.js'), x); return x.IshurClientCard; })();
  C2._take({ ok: true, staff: J.staff, events: J.events });
  assert.equal(C2.needs({ token: full(tA), date: '2027-02-01' }, {}, NOW), null);
  assert.equal(C2.needs({ token: full(tC), date: '2026-12-25' }, {}, NOW).label, 'חסרה דיילת · עוד 3 ימים');
});

/* 29/12: no final quote, on any tier, plan, hostess count or date (bundle or list prices), carries the alcohol line with zero hostesses */
test('price: an alcohol line never comes out with zero hostesses', async () => {
  const { RECORD_TIERS } = await import('../paylink.js');
  let withLine = 0;
  for (const now of [Date.UTC(2026, 11, 29), Date.UTC(2027, 6, 1)]) for (const records of RECORD_TIERS) for (const plan of ['basic', 'pro', 'premium']) for (const hostesses of [0, 1, 2, 3]) for (const no_calls of [false, true]) {
    const r = priceQuote({ plan, records, phone: '0500000001', name: 'דנה בדיקה', occasion: 'wedding', no_calls, now, addons: { hostesses, alcohol: true } });
    if (!r.ok) { if (!hostesses) assert.equal(r.why, 'alcohol-without-hostesses'); continue; }
    const line = r.quote.lines.filter(l => l.key === 'alcohol');
    assert.ok(r.quote.hostesses > 0, `hostesses in the final quote · ${records}/${plan}/${hostesses}`);
    assert.equal(line.length, 1); assert.equal(line[0].price, 590); assert.equal(r.quote.alcohol, true); withLine++;
    assert.equal(readQuoteRef({ cField1: r.quote.code }).code.alcohol, true);
  }
  assert.ok(withLine > 20);
});
