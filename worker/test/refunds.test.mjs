// node --test worker/test/refunds.test.mjs — 16/12/2026 Richard: "מי שזיכינו מופיע לנו ומציג בכרטיס לקוח, וזה ירד מחישובי ההכנסה והרווח".
// Proves: POST /api/refund (managers only; dry writes nothing; a write keeps the record, the list and a journal row; the same
// refund twice is one record; bad input is refused; Morning is never reached unless issue:true), the income of every money
// function drops by the refund exactly once (also for a cancelled event), a credit for a future purchase does not touch
// income, and the client's file carries the refund. Fake names only.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { normRefund, recordRefund, readRefunds, refundsOf, refundByTok8, refundSum, refundLine, refundView, refundKey } from '../refunds.js';
import { createCreditInvoice } from '../invoice.js';
import { revenueEntries, incomeDays, revenueSeries, eventEconomics, vatOf, FEE_DEFAULT } from '../ops-money.js';
import { buildLedgerRows, ledgerTotals } from '../ledger.js';
import { monthIncome, reportText } from '../periodic-report.js';
import { incomeMonth } from '../bills.js';
import { buildStats } from '../crm.js';
import { readAnchors, makeBudget, mergeTimeline } from '../client-file.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async () => ({ value: null }) };
}
const TOK = 'aaaa1111-2222-4333-8444-555566667777', T8 = TOK.slice(0, 8), TOK2 = 'bbbb1111-2222-4333-8444-555566667777';
const NOW = Date.parse('2026-12-16T12:00:00Z');
let realFetch, calls = [];
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async (url, init = {}) => { calls.push({ u: String(url), body: typeof init.body === 'string' ? init.body : '' }); return new Response('{}'); }; });
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { calls = []; });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const mkEnv = (init = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', RATE: kv({ ['paid:' + TOK]: { sum: '149', at: '2026-12-10T09:00:00.000Z', planText: 'בסיס' }, ['invoice:' + TOK]: { number: '9001', url: 'https://inv.test/9001', id: '11111111-2222-4333-8444-555555555555', at: '2026-12-10T09:00:05.000Z' }, ...init }) });
const post = async (e, body) => { const r = await worker.fetch(new Request('https://go.ishur.io/api/refund', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4', Origin: 'https://ishur.io' }, body: JSON.stringify(body) }), e, ctx); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const BODY = { admin_key: 'k', token: TOK, amount: 134, reason: 'האירוע בוטל · דמי סליקה נשארו', credit_invoice: '18', original_invoice: '9001', at: '2026-12-16' };
const morningCalls = () => calls.filter(c => /greeninvoice|morning\.co/.test(c.u));

test('pure: the request is checked field by field', () => {
  const why = b => normRefund({ ...BODY, ...b }, NOW).why;
  assert.equal(why({ token: 'nope' }), 'bad-token');
  for (const a of [0, -5, 'abc', '', null, '12.345', 1e9]) assert.equal(why({ amount: a }), 'bad-amount', String(a));
  assert.equal(why({ reason: '  ' }), 'no-reason');
  assert.equal(why({ credit_invoice: '' }), 'no-credit-invoice');
  assert.equal(why({ credit_invoice: '18; drop' }), 'bad-credit-invoice');
  assert.equal(why({ credit_invoice_url: 'http://plain.test/x' }), 'bad-url');
  assert.equal(why({ at: 'yesterday' }), 'bad-date');
  assert.equal(why({ at: '2026-12-17' }), 'date-in-future');
  const ok = normRefund(BODY, NOW); assert.equal(ok.ok, true);
  assert.deepEqual([ok.rec.amount_ils, ok.rec.day, ok.rec.tok8, ok.rec.credit_invoice_number, ok.rec.original_invoice_number], [134, '2026-12-16', T8, '18', '9001']);
  assert.equal(normRefund({ ...BODY, amount: '134.50', at: undefined }, NOW).rec.day, '2026-12-16', 'no date = today in Israel');
  assert.equal(refundLine(ok.rec), 'זיכוי ₪134 · חשבונית זיכוי 18 · 16/12/2026');
});

test('/api/refund: managers only; a dry run writes nothing; a write keeps the record, the list and a journal row', async () => {
  const e = mkEnv(); e.RATE.m.set('incdays', '{"at":1,"data":{}}');
  assert.equal((await post(e, { ...BODY, admin_key: 'wrong' })).status, 403);
  assert.equal((await post(e, { ...BODY, admin_key: undefined })).status, 403);
  const dry = await post(e, { ...BODY, dry: true });
  assert.equal(dry.status, 200); assert.equal(dry.j.dry, true); assert.equal(dry.j.written, false);
  assert.deepEqual([dry.j.refund.amount_ils, dry.j.paid_ils, dry.j.net_paid_ils], [134, 149, 15]);
  assert.deepEqual([...e.RATE.m.keys()].filter(k => /^refund/.test(k)), [], 'a dry run writes no refund record and no list');
  assert.equal(e.RATE.m.has('incdays'), true, 'a dry run leaves the cached income alone');
  assert.equal([...e.RATE.m.values()].some(v => /זיכוי ₪134/.test(v)), false, 'and no journal row');
  const w = await post(e, BODY);
  assert.equal(w.status, 200); assert.equal(w.j.ok, true); assert.equal(w.j.written, true); assert.equal(w.j.net_paid_ils, 15);
  const rec = JSON.parse(e.RATE.m.get(refundKey(TOK, '18')));
  assert.deepEqual([rec.amount_ils, rec.day, rec.reason, rec.credit_invoice_number, rec.original_invoice_number, rec.token], [134, '2026-12-16', BODY.reason, '18', '9001', TOK]);
  assert.ok(rec.by, 'who recorded it is kept'); assert.ok(Date.parse(rec.at) && Date.parse(rec.recorded_at));
  const list = await readRefunds(e); assert.equal(list.length, 1); assert.equal(list[0].amount_ils, 134);
  assert.equal(e.RATE.m.has('incdays'), false, 'the cached daily income is dropped so the money screen reads again');
  const journal = [...e.RATE.m.entries()].filter(([k, v]) => /^(stream|evlog|log|ev):/.test(k) && /זיכוי ₪134/.test(v));
  assert.ok(journal.length >= 1, 'a journal row says the refund was recorded');
  assert.ok(journal.some(([, v]) => /"area":"תשלום"/.test(v)), 'area תשלום');
  assert.equal(morningCalls().length, 0, 'recording a refund never reaches Morning');
  const l = await post(e, { admin_key: 'k', action: 'list', token: TOK });
  assert.equal(l.j.refunds.length, 1); assert.equal(l.j.total_ils, 134);
});

test('/api/refund: the same (token, credit invoice) twice is one record; a different amount is refused; bad input is refused', async () => {
  const e = mkEnv();
  assert.equal((await post(e, BODY)).j.written, true);
  const again = await post(e, BODY);
  assert.equal(again.status, 200); assert.equal(again.j.existing, true); assert.equal(again.j.written, false);
  assert.equal((await readRefunds(e)).length, 1); assert.equal(refundSum(await readRefunds(e)), 134);
  const diff = await post(e, { ...BODY, amount: 100 });
  assert.equal(diff.status, 409); assert.equal(diff.j.error, 'exists-different');
  assert.equal(JSON.parse(e.RATE.m.get(refundKey(TOK, '18'))).amount_ils, 134, 'the first record stands');
  /* the list lost the record: sending the same refund again puts it back, still once */
  e.RATE.m.delete('refunds'); await post(e, BODY); assert.equal((await readRefunds(e)).length, 1);
  for (const [b, err] of [[{ amount: 0 }, 'bad-amount'], [{ amount: 'x' }, 'bad-amount'], [{ token: 'short' }, 'bad-token'], [{ reason: '' }, 'no-reason'], [{ credit_invoice: '' }, 'no-credit-invoice'], [{ at: '2031-01-01' }, 'date-in-future']]) {
    const r = await post(e, { ...BODY, credit_invoice: '19', ...b }); assert.equal(r.status, 400, err); assert.equal(r.j.error, err);
  }
  /* more than was paid (149 paid, 134 already back): refused unless said on purpose */
  const over = await post(e, { ...BODY, credit_invoice: '20', amount: 20 });
  assert.equal(over.status, 400); assert.equal(over.j.error, 'amount-over-paid');
  assert.equal((await post(e, { ...BODY, credit_invoice: '20', amount: 15 })).j.written, true);
  assert.equal(refundByTok8(await readRefunds(e))[T8], 149);
  const bad = await worker.fetch(new Request('https://go.ishur.io/api/refund', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, body: '{not json' }), e, ctx);
  assert.equal(bad.status, 400);
  assert.equal(morningCalls().length, 0);
});

test('issue:true creates the credit invoice first (stubbed), off by default; createCreditInvoice sends the shape Morning accepted', async () => {
  const e = mkEnv(); const made = [];
  const d = { now: () => NOW, by: 'tester', createCreditInvoice: async (_env, p) => { made.push(p); return { ok: true, id: '99999999-2222-4333-8444-555555555555', number: '77', url: 'https://inv.test/c77' }; } };
  const dry = await recordRefund(e, { token: TOK, amount: 134, reason: 'בדיקה', issue: true, dry: true }, d);
  assert.equal(dry.would_issue, true); assert.equal(made.length, 0, 'a dry run issues nothing');
  const r = await recordRefund(e, { token: TOK, amount: 134, reason: 'בדיקה', issue: true }, d);
  assert.equal(r.ok, true); assert.equal(r.issued, true); assert.equal(made.length, 1);
  assert.deepEqual([made[0].sum, made[0].originalDocId, made[0].originalNumber], [134, '11111111-2222-4333-8444-555555555555', '9001']);
  assert.deepEqual([r.refund.credit_invoice_number, r.refund.credit_invoice_url, r.refund.original_invoice_number], ['77', 'https://inv.test/c77', '9001']);
  assert.ok(e.RATE.m.has(refundKey(TOK, '77')));
  assert.equal((await recordRefund(e, { token: TOK, amount: 10, reason: 'שוב', issue: true }, d)).why, 'already-refunded'); assert.equal(made.length, 1);
  assert.equal((await recordRefund(mkEnv({ ['invoice:' + TOK]: { number: '9001' } }), { token: TOK, amount: 10, reason: 'x', issue: true }, d)).why, 'no-original-document');
  const failing = await recordRefund(mkEnv(), { token: TOK, amount: 10, reason: 'x', issue: true }, { ...d, createCreditInvoice: async () => ({ ok: false, why: 'rejected' }) });
  assert.equal(failing.why, 'issue-failed');
  /* the document itself */
  const sent = [];
  const fetchFn = async (u, init) => { sent.push({ u: String(u), body: JSON.parse(init.body) }); return /oauth/.test(String(u)) ? new Response(JSON.stringify({ accessToken: 't' })) : new Response(JSON.stringify({ id: 'd-1', number: 55, url: { he: 'https://inv.test/55' } })); };
  assert.equal((await createCreditInvoice({}, { sum: 134 }, fetchFn)).why, 'not-configured');
  assert.equal((await createCreditInvoice({ MORNING_ID: 'a', MORNING_SECRET: 'b' }, { sum: 134, originalDocId: '9001' }, fetchFn)).why, 'no-original-document');
  const inv = await createCreditInvoice({ MORNING_ID: 'a', MORNING_SECRET: 'b' }, { sum: 134, name: 'דנה בדיקה', phone: '972500000001', originalDocId: '11111111-2222-4333-8444-555555555555', originalNumber: '9001', reason: 'ביטול' }, fetchFn);
  assert.deepEqual(inv, { ok: true, id: 'd-1', number: '55', url: 'https://inv.test/55' });
  const doc = sent[sent.length - 1].body;
  assert.equal(doc.type, 330); assert.deepEqual(doc.linkedDocumentIds, ['11111111-2222-4333-8444-555555555555']);
  assert.deepEqual(doc.income, [{ description: doc.description, quantity: 1, price: 134, currency: 'ILS', vatType: 1 }]);
  assert.equal('payment' in doc, false, 'a credit invoice has no payment block');
  assert.equal(calls.length, 0, 'the real network was not used');
});

/* ── the money ── */
const payRow = (day, sum, ref, tok8, name) => ({ kind: 'pay', ts: Date.parse(day + 'T10:00:00Z'), token: tok8, data: { ipn: { paymentSum: String(sum), paymentDesc: 'חבילת בסיס 100 מוזמנים · ' + tok8, asmachta: ref, payerPhone: '0500000001', fullName: name } } });
const parsePaidDesc = () => ({ planText: 'בסיס', tier: 100 });
const REFUND = { token: TOK, tok8: T8, amount_ils: 134, day: '2026-12-16', at: '2026-12-16T10:00:00.000Z', reason: 'האירוע בוטל', credit_invoice_number: '18', original_invoice_number: '9001', name: 'דנה בדיקה' };
const EVENTS = [{ paid: true, cancelled: true, paid_day: '2026-12-10', sum: 149, phone: '972500000001', ref: '531234567', tok8: T8, token: TOK, name: 'דנה בדיקה', plan: 'בסיס', client: 'דנה בדיקה' },
  { paid: true, cancelled: false, paid_day: '2026-12-11', sum: 300, phone: '972500000002', ref: 'BIT-1', tok8: 'bbbb1111', token: TOK2, name: 'יואב בדיקה', plan: 'פרו', client: 'יואב בדיקה' }];
const sumRev = inc => Math.round(Object.values(inc).reduce((s, d) => s + d.revenue, 0) * 100) / 100;

test('income: a cancelled, refunded event that paid ₪149 through Grow counts ₪15, once; nothing changes when there is no refund', () => {
  const entries = revenueEntries([payRow('2026-12-10', 149, '531234567', T8, 'דנה בדיקה')], EVENTS, { parsePaidDesc });
  const plain = incomeDays(entries, { cfg: FEE_DEFAULT, actual: {} });
  assert.deepEqual(incomeDays(entries, { cfg: FEE_DEFAULT, actual: {}, refunds: [] }), plain, 'no refunds = exactly today\'s answer');
  assert.equal(sumRev(plain), 449);
  const inc = incomeDays(entries, { cfg: FEE_DEFAULT, actual: {}, refunds: [REFUND] });
  assert.equal(sumRev(inc), 315, '449 − 134');
  assert.equal(Math.round((inc['2026-12-10'].revenue + inc['2026-12-16'].revenue) * 100) / 100, 15, 'her event: 149 in, 134 back = ₪15 kept');
  assert.deepEqual(inc['2026-12-10'], plain['2026-12-10'], 'the payment day is untouched: the refund is booked on its own day');
  const day = inc['2026-12-16'];
  assert.deepEqual([day.revenue, day.vat, day.fees, day.payments, day.refunds, day.deals.length], [-134, -vatOf(134), 0, 0, 134, 0]);
  assert.deepEqual([day.refund_deals[0].sum, day.refund_deals[0].credit_invoice, day.refund_deals[0].tok8], [134, '18', T8]);
  const fees = x => Math.round(Object.values(x).reduce((s, d) => s + d.fees, 0) * 100) / 100, pays = x => Object.values(x).reduce((s, d) => s + d.payments, 0);
  assert.equal(fees(inc), fees(plain), 'Grow\'s fee on the first payment stays a cost'); assert.equal(pays(inc), pays(plain), 'a refund is not a payment');
  /* the readers of the same days */
  const m = monthIncome(inc, '2026-12', '2026-12-16'), m0 = monthIncome(plain, '2026-12', '2026-12-16');
  assert.equal(m.revenue, 315); assert.equal(m.refunds, 134); assert.equal(m.vat, Math.round((m0.vat - vatOf(134)) * 100) / 100); assert.equal('refunds' in m0, false);
  assert.match(reportText(m, '2026-12', '2026-12-16'), /זיכויים ללקוחות: ₪134/); assert.doesNotMatch(reportText(m0, '2026-12', '2026-12-16'), /זיכוי/);
  assert.equal(incomeMonth(inc, '2026-12-16').gross, 315); assert.equal(incomeMonth(plain, '2026-12-16').gross, 449);
});

test('income: a cancelled event paid outside Grow is dropped whole as before; with a recorded refund its payment stays and the refund comes off', () => {
  const noRefund = revenueEntries([], EVENTS, { parsePaidDesc });
  assert.deepEqual(noRefund.map(e => e.tok8), ['bbbb1111'], 'cancelled, nothing recorded: as today');
  const withRefund = revenueEntries([], EVENTS, { parsePaidDesc, refundedTok8: new Set([T8]) });
  assert.deepEqual(withRefund.map(e => e.tok8).sort(), [T8, 'bbbb1111']);
  assert.equal(sumRev(incomeDays(withRefund, { cfg: FEE_DEFAULT, actual: {}, refunds: [REFUND] })), 315, '300 + (149 − 134): never minus 134 on a payment that was not counted');
});

test('income: the Grow payment and the sheet row of the same cancelled event are one payment, also when the payer\'s phone and the reference differ', () => {
  const other = { kind: 'pay', ts: Date.parse('2026-12-10T10:00:00Z'), token: T8, data: { ipn: { paymentSum: '149', paymentDesc: 'חבילת בסיס 100 מוזמנים · ' + T8, asmachta: '539999999', payerPhone: '0500000099', fullName: 'משלם אחר' } } };
  const ev = [{ ...EVENTS[0], ref: '' }];
  const entries = revenueEntries([other], ev, { parsePaidDesc, refundedTok8: new Set([T8]) });
  assert.equal(entries.length, 1, 'one payment, not two');
  assert.equal(sumRev(incomeDays(entries, { cfg: FEE_DEFAULT, actual: {}, refunds: [REFUND] })), 15);
  /* an add-on paid through Grow does not hide a package that was paid directly */
  const addon = { kind: 'pay', ts: Date.parse('2026-12-12T10:00:00Z'), token: T8, data: { ipn: { paymentSum: '49', paymentDesc: 'תוספת · שליחה נוספת · ' + T8, asmachta: '538888888', payerPhone: '0500000099' } } };
  const e2 = revenueEntries([addon], ev, { parsePaidDesc, refundedTok8: new Set([T8]) });
  assert.deepEqual(e2.map(x => x.sum).sort((a, b) => a - b), [49, 149]);
  assert.equal(sumRev(incomeDays(e2, { cfg: FEE_DEFAULT, actual: {}, refunds: [REFUND] })), 64, '149 + 49 − 134');
});

test('ledger, monthly series, per-event table and the CRM chart are net of the refund; a credit for later changes nothing', () => {
  const entries = revenueEntries([payRow('2026-12-10', 149, '531234567', T8, 'דנה בדיקה')], EVENTS, { parsePaidDesc });
  const cost = r => ({ income: incomeDays(entries, { cfg: FEE_DEFAULT, actual: {}, refunds: r }), events: [], days: [], fixed: {}, extras: [] });
  const L0 = buildLedgerRows(cost([])), L1 = buildLedgerRows(cost([REFUND]));
  const row = L1.rows.find(x => x.id === 'refund:' + T8 + ':18');
  assert.ok(row); assert.deepEqual([row.day, row.type, row.cat, row.amount, row.vat, row.src], ['2026-12-16', 'הכנסה', 'זיכוי', -134, -vatOf(134), 'חשבונית זיכוי 18']);
  assert.equal(L1.rows.length, L0.rows.length + 1);
  const t0 = ledgerTotals(L0.rows), t1 = ledgerTotals(L1.rows);
  assert.equal(t1.income, Math.round((t0.income - 134) * 100) / 100); assert.equal(t1.expenses, t0.expenses);
  assert.equal(t1.profit_before_vat, Math.round((t0.profit_before_vat - 134) * 100) / 100, 'profit follows income');
  assert.equal(t1.vat, Math.round((t0.vat - vatOf(134)) * 100) / 100);
  const rng = { from: '2026-12-01', to: '2026-12-31', group: 'month' };
  const s0 = revenueSeries(entries, rng), s1 = revenueSeries(entries, rng, [REFUND]);
  assert.deepEqual(revenueSeries(entries, rng, []), s0);
  assert.equal(s1[0].total, s0[0].total - 134); assert.equal(s1[0].refunds, 134); assert.equal(s1[0].payments, s0[0].payments); assert.equal(s1[0].package, s0[0].package);
  /* a partial refund on a live event: the per-event row shows what is left; a cancelled event stays out of the table */
  const live = [{ ...EVENTS[1] }], ec0 = eventEconomics(live, {}), ec1 = eventEconomics(live, { refundIls: { bbbb1111: 100 } });
  assert.equal(ec0[0].revenue, 300); assert.equal(ec1[0].revenue, 200); assert.equal(ec1[0].refunded, 100); assert.equal(ec1[0].margin, ec0[0].margin - 100);
  assert.equal(eventEconomics(EVENTS, { refundIls: { [T8]: 134 } }).some(x => x.tok8 === T8), false);
  const base = { range: '30d', today: '2026-12-16', pay: [payRow('2026-12-10', 149, '531234567', T8, 'דנה בדיקה')], parsePaidDesc };
  const st0 = buildStats(base), st1 = buildStats({ ...base, refunds: [REFUND] });
  assert.equal(st0.revenue_total, 149); assert.equal(st1.revenue_total, 15);
  assert.equal(st1.revenue.reduce((s, x) => s + x.orders, 0), 1, 'a refund is not an order');
  /* ₪99 kept as a credit for a year: no refund record, so no money function sees anything */
  assert.equal(refundSum([], '2026-12-01', '2026-12-31'), 0);
  assert.equal(refundSum([REFUND], '2026-12-01', '2026-12-15'), 0); assert.equal(refundSum([REFUND], '2026-12-16', '2026-12-16'), 134);
});

test('the client\'s file: the refund is an entry on its day, with the credit invoice, the reason and what is left; a credit for later is shown as a credit', async () => {
  const e = mkEnv({ refunds: [{ ...REFUND, by: 'tester@x.io' }, { ...REFUND, token: TOK2, tok8: 'bbbb1111', amount_ils: 5, credit_invoice_number: '19' }],
    'credit:972500000001': { entries: [{ kind: 'זיכוי ₪99 לשנה במקום החזר', ils: 99, at: '2026-12-16T08:00:00.000Z' }], redeemed: [] } });
  const out = await readAnchors(e, { token: TOK, phones: ['972500000001'], event: { date: '2027-01-01' } }, makeBudget(200));
  const rf = out.entries.filter(x => x.source === 'refund');
  assert.equal(rf.length, 1, 'only this client\'s refund');
  assert.equal(rf[0].title_he, 'זיכוי ₪134 · חשבונית זיכוי 18 · 16/12/2026'); assert.equal(rf[0].kind, 'payment'); assert.equal(rf[0].at, '2026-12-16T10:00:00.000Z');
  assert.match(rf[0].detail, /האירוע בוטל/); assert.match(rf[0].detail, /מול חשבונית 9001/); assert.match(rf[0].detail, /שולם ₪149 · סה״כ זוכה ₪134 · נשאר ₪15/);
  assert.deepEqual([rf[0].refs.invoice, rf[0].refs.key, rf[0].actor.type, rf[0].dispute], ['18', 'refund:' + TOK + ':18', 'team', true]);
  assert.deepEqual(out.stamps.refund, { total_ils: 134, n: 1, net_paid_ils: 15 }); assert.equal(out.sources.refunds.ok, true);
  const cr = out.entries.filter(x => x.source === 'credit');
  assert.equal(cr.length, 1); assert.equal(cr[0].title_he, 'זיכוי לרכישה עתידית ₪99'); assert.match(cr[0].detail, /יתרת זיכוי ₪99/); assert.deepEqual(out.stamps.credit, { balance_ils: 99 });
  /* the journal line written when the refund was recorded is the same fact: one entry in the timeline, not two */
  const jl = { id: 'j1', ts: NOW, title_he: rf[0].title_he + ' · נרשם', kind: 'payment', journal: true, source: 'audit', refs: { audit: 'stream:20261216:1' }, detail: '' };
  const other = { id: 'j2', ts: NOW + 1, title_he: 'התשלום התקבל', kind: 'payment', journal: true, source: 'audit', refs: { audit: 'stream:20261216:2' }, detail: '' };
  const merged = mergeTimeline([rf[0], jl, other]);
  assert.deepEqual(merged.map(x => x.id).sort(), [rf[0].id, 'j2'].sort()); assert.equal(merged.find(x => x.id === rf[0].id).refs.audit, 'stream:20261216:1');
  const none = await readAnchors(mkEnv(), { token: TOK, phones: [], event: {} }, makeBudget(200));
  assert.equal(none.entries.some(x => x.source === 'refund'), false); assert.equal('refund' in none.stamps, false);
});

test('the card: the team sees the line, the reason and the credit invoice; the view is built from the record', () => {
  const v = refundView({ ...REFUND, credit_invoice_url: 'https://inv.test/c18', by: 'tester' });
  assert.deepEqual(v, { amount_ils: 134, day: '2026-12-16', at: '2026-12-16T10:00:00.000Z', reason: 'האירוע בוטל', credit_invoice_number: '18', credit_invoice_url: 'https://inv.test/c18', original_invoice_number: '9001', by: 'tester', line: 'זיכוי ₪134 · חשבונית זיכוי 18 · 16/12/2026' });
  assert.equal(refundsOf([REFUND, { ...REFUND, token: TOK2, tok8: 'bbbb1111' }], TOK).length, 1);
});
