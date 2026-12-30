// 22/12/2026 (Richard): ONE profit calculation. The same fixture goes through the four surfaces that show profit
// (ops finance screen, periodic report, per-event profit, MCP finance tool) and they must agree line by line.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../index.js';
import { TOOLS } from '../mcp.js';
import { vatIn, feeExVat, payMethod, fxTable, monthProfit, profitReport, eventLine, eventView, morningGaps, asPnl, FX_FALLBACK } from '../profit.js';
import { reportProfit, reportText } from '../periodic-report.js';
import { eventEconomics, addonByTok } from '../ops-money.js';
import { parseBoiCsv } from '../profit-sources.js';

/* ── the rules, one by one ── */
test('VAT is inside the price: 18/118 of the gross', () => { assert.equal(vatIn(118), 18); assert.equal(vatIn(490), 74.75); assert.equal(vatIn(0), 0); });
test('Grow fee before VAT: card 1.4% + 1.20, Bit 1.7% + 1.20, transfer 1.00, outside Grow 0, Grow\'s own report wins', () => {
  assert.deepEqual(feeExVat({ source: 'grow', ref: '543555328', sum: 1000, method: 'רגיל' }), { ils: 15.2, method: 'card', actual: false });
  assert.deepEqual(feeExVat({ source: 'grow', ref: '171234567', sum: 1000 }), { ils: 18.2, method: 'bit', actual: false });
  assert.deepEqual(feeExVat({ source: 'grow', ref: '9', sum: 1000, method: 'העברה בנקאית' }), { ils: 1, method: 'transfer', actual: false });
  assert.deepEqual(feeExVat({ source: 'sheet', ref: 'sheet:abc', sum: 490 }), { ils: 0, method: 'direct', actual: true });
  assert.equal(payMethod({ source: 'sheet', grow_ref: '543000111', sum: 1 }), 'card');
  assert.deepEqual(feeExVat({ source: 'grow', ref: '543555328', sum: 1000 }, { actual: { 543555328: 14.9 } }), { ils: 14.9, method: 'card', actual: true });
});
test('USD by the Bank of Israel rate of the day; a day with no rate takes the last one; no table = the labelled fallback', () => {
  const fx = fxTable({ '2026-12-17': 3.26, '2026-12-18': 3.28 });
  assert.equal(fx('2026-12-18').rate, 3.28); assert.equal(fx('2026-12-20').rate, 3.28); assert.equal(fx('2026-12-17').rate, 3.26);
  assert.deepEqual(fx('2026-12-01'), { rate: FX_FALLBACK, fallback: true });
  assert.deepEqual(parseBoiCsv('A,TIME_PERIOD,OBS_VALUE\nx,2026-12-17,3.26\nx,2026-12-18,3.28'), { '2026-12-17': 3.26, '2026-12-18': 3.28 });
});
test('month: only ishur costs reduce the profit; shared tools listed apart; receipt beats the fixed line; failed charge is no cost', () => {
  const m = monthProfit({ month: '2026-10', today: '2026-12-22', fx: { '2026-10-01': 3.3 }, flags: { gaps: {} },
    entries: [{ day: '2026-10-05', sum: 1180, source: 'grow', ref: '543000001' }, { day: '2026-11-01', sum: 999, source: 'grow', ref: '543000002' }],
    refunds: [{ day: '2026-10-09', amount_ils: 118 }],
    costs: [
      { line: 'wa', name: 'WhatsApp · Meta', day: '2026-10-03', usd: 10, verified: true },
      { line: 'calls', name: 'Retell · שימוש', day: '2026-10-03', usd: 2, vendor: 'retell', verified: false },
      { line: 'ads', name: 'Meta ads', day: '2026-10-01', ils: 200, verified: true },
      { line: 'fixed', name: 'Make · מנוי', day: '2026-10-05', usd: 100, vendor: 'make', receipt: true, verified: true },
      { line: 'fixed', name: 'מייק', day: '2026-10-10', ils: 90, recurring: true },                    /* the hand-kept twin of the Make receipt */
      { line: 'manual', name: 'make', day: '2026-10-01', ils: 35 },                                    /* and the manual one */
      { line: 'fixed', name: 'Anthropic · מנוי', day: '2026-10-07', usd: 200, vendor: 'anthropic', receipt: true, verified: true },
      { line: 'fixed', name: 'Monday', day: '2026-10-10', ils: 303.4, recurring: true },
      { line: 'fixed', name: 'Cloudflare · חשבון חודשי', day: '2026-10-02', usd: 25, vendor: 'cloudflare', receipt: true, verified: true },
      { line: 'fixed', name: 'Cloudflare Workers Paid', day: '2026-10-10', usd: 5, vendor: 'cloudflare', recurring: true },
      { line: 'fixed', name: 'Telnyx · טעינת יתרה', day: '2026-10-11', usd: 50, vendor: 'telnyx', receipt: true, verified: true, failed: true },
      { line: 'fixed', name: 'SIM', day: '2026-10-10', ils: 10, recurring: true },
      { line: 'ads', name: 'Meta ads', day: '2026-11-01', ils: 9999, verified: true },                 /* another month */
    ] });
  assert.equal(m.revenue, 1062); assert.equal(m.refunds, 118); assert.equal(m.vat, 162); assert.equal(m.net, 900);
  assert.equal(m.fees, 17.72);                                  /* 1180 × 1.4% + 1.20 */
  assert.equal(m.costs.wa, 33); assert.equal(m.costs.calls, 6.6); assert.equal(m.costs.ads, 200);
  /* fixed = Make 330 × 0.91 = 300.3 + Cloudflare (82.5 − the $5 base 16.5) = 66 + SIM 10 */
  assert.equal(m.costs.fixed, 376.3); assert.equal(m.costs.manual, 0);
  assert.equal(m.costs.total, 633.62); assert.equal(m.profit, 266.38);
  assert.deepEqual(m.shared.map((s) => [s.vendor, s.ils]), [['make', 29.7], ['anthropic', 660], ['monday', 303.4], ['cloudflare', 16.5]]);
  assert.deepEqual(m.ignored.map((x) => x.why).sort(), ['failed-charge', 'receipt-exists', 'receipt-exists', 'receipt-exists']);
  assert.deepEqual(m.unverified, ['calls', 'SIM']);
  assert.equal(m.open, true); assert.deepEqual(m.open_why, ['grow-report-missing']);
});
test('Anthropic is not shown before 2026-10; a month is closed only when ended, with Grow\'s report and no Morning gap', () => {
  const base = { today: '2026-12-22', fx: { '2026-09-01': 3.4 }, flags: { gaps: { '2026-09': [] } }, actual: { 543000001: 2.6 },
    entries: [{ day: '2026-09-05', sum: 100, source: 'grow', ref: '543000001' }], costs: [{ line: 'fixed', name: 'Anthropic · מנוי', day: '2026-09-07', usd: 200, vendor: 'anthropic', receipt: true, verified: true }] };
  const sep = monthProfit({ ...base, month: '2026-09' });
  assert.equal(sep.shared_total, 0); assert.equal(sep.costs.fixed, 0); assert.equal(sep.ignored[0].why, 'before-2026-10');
  assert.equal(sep.open, false); assert.equal(sep.fees, 2.6);
  assert.deepEqual(monthProfit({ ...base, month: '2026-09', flags: { gaps: { '2026-09': [{ kind: 'invoice-without-payment', number: '1261', ils: 490 }] } } }).open_why, ['morning-gap']);
  assert.deepEqual(monthProfit({ ...base, month: '2026-09', flags: {} }).open_why, ['morning-not-checked']);
  assert.ok(monthProfit({ ...base, month: '2026-12' }).open_why.includes('month-not-ended'));
});
test('Morning against payment rows, both ways: invoice 1261 is a gap until a payment row exists', () => {
  const docs = [{ number: '1260', type: 320, day: '2026-12-16', ils: 199 }, { number: '1261', type: 320, day: '2026-12-17', ils: 490 },
    { number: '1250', type: 320, day: '2026-12-03', ils: 1990 }, { number: '1251', type: 330, day: '2026-12-04', ils: 1990 },      /* invoice cancelled in full by a credit note */
    { number: '1262', type: 330, day: '2026-12-20', ils: 134 }];                                                                   /* credit note for a refund */
  const entries = [{ day: '2026-12-16', sum: 199, ref: 'a' }, { day: '2026-12-19', sum: 100, ref: 'b' }], refunds = [{ day: '2026-12-20', amount_ils: 134 }];
  const g = morningGaps({ docs, entries, refunds });
  assert.deepEqual(g['2026-12'], [{ kind: 'invoice-without-payment', number: '1261', day: '2026-12-17', ils: 490 }, { kind: 'payment-without-invoice', ref: 'b', day: '2026-12-19', ils: 100 }]);
  const closed = morningGaps({ docs: [...docs, { number: '1263', type: 320, day: '2026-12-19', ils: 100 }], entries: [...entries, { day: '2026-12-17', sum: 490, ref: 'sheet:5b999f48' }], refunds });
  assert.deepEqual(closed['2026-12'], []);
});
test('per event by the same rule, and events + the rest = the months', () => {
  const rep = profitReport({ today: '2026-10-31', fx: {}, flags: { gaps: {} }, entries: [{ day: '2026-10-05', sum: 1180, source: 'sheet', ref: 'sheet:aaaaaaaa' }], costs: [{ line: 'ads', name: 'Meta ads', day: '2026-10-01', ils: 200, verified: true }] });
  const e = eventLine({ tok8: 'aaaaaaaa', revenue: 1180, fee: 0, msgs_cost: 30, calls_cost: 10, hostess_pay: 0, extra_cost: 0 });
  assert.equal(e.vat, 180); assert.equal(e.net, 1000); assert.equal(e.profit, 960);
  const v = eventView([e], rep);
  assert.equal(Math.round((v.events_profit + v.unattributed) * 100) / 100, rep.total.profit); assert.equal(rep.total.profit, 800);
});

/* ── one fixture, four surfaces, through the real Worker ── */
const TOK = 'c1c5fcf5-0000-4000-8000-0000000000aa', ACCT = '1944903292858482';
function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
function snapshot() {
  const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = 'דנה כהן'; ev[3] = '972500000001'; ev[5] = 'חתונה'; ev[6] = '2026-11-20'; ev[7] = 'כן'; ev[8] = '1180'; ev[25] = '2026-10-15 10:00'; ev[34] = 'דנה ואבי'; ev[31] = 'premium'; ev[45] = '543000111';
  return { events: { values: [ev, ...moreEvents] }, guests: { values: [] } };
}
let realFetch, moreEvents = [];   /* extra sheet rows for one test (fake names only) */
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), J = (o) => new Response(JSON.stringify(o));
    if (u === 'https://hook.test/status') return J(snapshot());
    if (/boi\.gov\.il/.test(u)) return new Response('SERIES,TIME_PERIOD,OBS_VALUE\nx,2026-09-01,3.4\nx,2026-10-01,3.3\nx,2026-11-02,3.25\nx,2026-12-01,3.28');
    if (/pricing_analytics/.test(decodeURIComponent(u))) { const start = Number((decodeURIComponent(u).match(/start\((\d+)\)/) || [])[1]); return J({ pricing_analytics: { data: [{ data_points: [{ start, end: start + 86400, cost: 2, volume: 40 }] }] } }); }
    if (/insights\?level=account/.test(u)) return J({ data: [{ spend: '1000', account_id: ACCT, account_currency: 'ILS' }, { spend: '777', account_id: '999', account_currency: 'ILS' }] });
    if (/oauth\/token/.test(u)) return J({ accessToken: 'mt', access_token: 'mt', expires: 9e12 });
    if (/documents\/search/.test(u)) return J({ items: [{ number: '900', type: 320, documentDate: '2026-10-15', amount: 1180, description: 'אישורי הגעה בוואטסאפ · חבילת פרמיום' },
      { number: '1261', type: 320, documentDate: '2026-10-20', amount: 490, description: 'אישורי הגעה בוואטסאפ · חבילת פרמיום' }, { number: '901', type: 320, documentDate: '2026-10-21', amount: 295, description: 'תמיכה חודשית' },
      { number: '950', type: 320, documentDate: '2026-10-22', amount: 600, description: 'אישורי הגעה בוואטסאפ · חבילת בסיס' }, { number: '951', type: 330, documentDate: '2026-10-23', amount: 600, description: 'זיכוי מלא לחשבונית 950' },
      { number: '952', type: 330, documentDate: '2026-10-24', amount: 1730, description: 'זיכוי שירות חודשי' }] });
    return J({});
  };
});
after(() => { globalThis.fetch = realFetch; });
const fixture = () => ({ ADMIN_KEY: 'k', HOOK_STATUS: 'https://hook.test/status', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'ct', META_ADS_TOKEN: 'mt', MORNING_ID: 'id', MORNING_SECRET: 'sec', RATE: kv({
  'adspend:2026-10': '150', 'fixedcost:2026-10': JSON.stringify([{ name: 'מייק', ils: 90 }]), 'costman:2026-10': JSON.stringify({ make: 35 }), 'evcost:c1c5fcf5': '3000',
  'vexp:2026-10': JSON.stringify([{ ref: 'mk1', day: '2026-10-05', vendor: 'make', amount: 10, currency: 'USD', desc: 'Make subscription', source: 'mail' }, { ref: 'an1', day: '2026-10-07', vendor: 'anthropic', amount: 20, currency: 'USD', desc: 'Claude Max', source: 'mail' }]),
  'vexp:2026-09': JSON.stringify([{ ref: 'an0', day: '2026-09-07', vendor: 'anthropic', amount: 20, currency: 'USD', desc: 'Claude Max', source: 'mail' }]) }) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const get = (e, path) => worker.fetch(new Request('https://go.ishur.io' + path, { headers: { 'X-Admin-Key': 'k' } }), e, ctx);
const post = (e, path, body = {}) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k', ...body }) }), e, ctx);
const core = (m) => ({ month: m.month, revenue: m.revenue, vat: m.vat, net: m.net, fees: m.fees, costs: m.costs, profit: m.profit, shared_total: m.shared_total, lines: m.lines.map((l) => [l.line, l.name, l.ils]) });

test('ONE fixture → finance screen, periodic report, per-event profit and the MCP finance tool: equal revenue, VAT, fees, every cost line and profit', async (t) => {
  /* 29/12 (Richard: "תתקן מה שצריך"): the fixture is dated Sept-Dec 2026 and the route reads the real clock; from 29/12 the 90-day window no longer
     reached 2026-09 and the month lists differed. The clock is pinned to the fixture's own time; the assertions are unchanged. */
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });
  const e = fixture();
  /* 1 · the ops finance screen */
  const fin = await (await get(e, '/api/ops/finance?range=90d')).json();
  assert.equal(fin.ok, true, JSON.stringify(fin).slice(0, 300)); assert.ok(fin.profit && fin.profit.months.length >= 2, 'the screen carries the one calculation');
  const screen = fin.profit.months.map(core);
  /* 2 · the periodic report (what it would say now; nothing is sent) */
  const rep = await (await post(e, '/api/report3')).json();
  assert.equal(rep.ok, true, JSON.stringify(rep).slice(0, 300));
  const report = rep.profit_months.map(core);
  /* 3 · per-event profit + the read-only months route */
  const prof = await (await get(e, '/api/ops/profit')).json();
  const perEvent = prof.months.map(core);
  /* 4 · the MCP finance tool, its real code against the real Worker */
  const tool = TOOLS.find((t) => t.name === 'finance');
  const mcp = await tool.run({ env: e, ctx, email: 'owner@example.test', deps: { homeReadOk: () => true, fetchMain: (rq, en, c) => worker.fetch(rq, en, c) } }, {});
  assert.equal(mcp.pnl, undefined, 'the older month table never leaves through the tool');
  const viaMcp = mcp.profit.months.map(core);
  assert.deepEqual(report, screen); assert.deepEqual(perEvent, screen); assert.deepEqual(viaMcp, screen);
  /* and the numbers themselves, October of the fixture */
  const oct = fin.profit.months.find((m) => m.month === '2026-10');
  assert.equal(oct.revenue, 1180); assert.equal(oct.vat, 180); assert.equal(oct.net, 1000);
  assert.equal(oct.fees, 17.72);                                                     /* the sheet keeps a Grow reference → card tariff, before VAT */
  assert.equal(oct.costs.wa, 19.8);                                                   /* Meta's own spend, $2 on each of the three WABAs × the day's 3.30; not templates × 0.0053 × 3.7 */
  assert.equal(oct.costs.ads, 1000);                                                  /* the account's own spend: not the hand-kept 150, not the other account's 777 */
  const make = oct.lines.filter((l) => l.vendor === 'make'); assert.deepEqual(make.map((l) => [l.name, l.ils]), [['Make · מנוי', 30.03]]);   /* $10 × 3.30 × 91%; "מייק 90" and manual 35 gone */
  assert.equal(oct.costs.manual, 0);
  assert.deepEqual(oct.shared.filter((s) => s.vendor !== 'cloudflare' && s.vendor !== 'monday').map((s) => [s.vendor, s.ils]), [['make', 2.97], ['anthropic', 66]]);
  assert.equal(fin.profit.months.find((m) => m.month === '2026-09').shared.some((s) => s.vendor === 'anthropic'), false);
  assert.equal(oct.profit, Math.round((oct.net - oct.costs.total) * 100) / 100);
  /* the report text and the screen rows are that same month */
  const dec = fin.profit.months[fin.profit.months.length - 1];
  assert.deepEqual(core(reportProfit({ months: rep.profit_months }, dec.month)), core(dec)); assert.equal(rep.profit.profit, dec.profit);
  assert.ok(reportText({ last3: 0 }, dec.month, dec.month + '-22', { profit: dec }).includes('רווח ishur החודש'));
  assert.equal(fin.profit.pnl.find((p) => p.month === '2026-10').net, oct.profit); assert.deepEqual(asPnl(oct).costs.total, oct.costs.total);
  /* per event: the same VAT and fee, and events + the rest = the months */
  const ev = fin.profit.events[0];
  assert.equal(ev.tok8, 'c1c5fcf5'); assert.equal(ev.vat, 180); assert.equal(ev.fee, 17.72); assert.equal(ev.profit, 955.93);   /* 22/12 (approved by Richard): the stored event cost ₪30 was written at 3.7 = $8.108, priced by the event day's 3.25 = ₪26.35; was 952.28 */
  assert.equal(Math.round((fin.profit.events_profit + fin.profit.unattributed) * 100) / 100, fin.profit.total.profit);
  assert.deepEqual(mcp.events.map((x) => x.profit), fin.profit.events.map((x) => x.profit));
  /* 22/12 (Richard: "עדכן בדיקות"): the older arithmetic is gone from the payload. The older field names carry the same rows. */
  assert.equal(fin.pnl.find((p) => p.month === '2026-10').vat, oct.vat); assert.equal(fin.pnl.find((p) => p.month === '2026-10').net, oct.profit);
  assert.deepEqual(fin.events, fin.profit.events); assert.deepEqual(fin.growth, fin.profit.growth);
});

test('daily Morning check through the Worker: 1261 is reported, the month goes open, AutoScale documents are not ishur\'s', async () => {
  const e = fixture();
  assert.equal((await get(e, '/api/ops/morning-check')).status, 405);
  const before1 = await (await get(e, '/api/ops/profit')).json();
  assert.ok(before1.months.find((m) => m.month === '2026-10').open_why.includes('morning-not-checked'));
  const chk = await (await post(e, '/api/ops/morning-check')).json();
  assert.equal(chk.ok, true, JSON.stringify(chk)); assert.equal(chk.documents, 4);   /* two invoices, the invoice a credit note cancelled, and that credit note; AutoScale's invoice and credit are not ishur's */
  assert.deepEqual(chk.gaps['2026-10'], [{ kind: 'invoice-without-payment', number: '1261', day: '2026-10-20', ils: 490 }]);
  const oct = (await (await get(e, '/api/ops/profit')).json()).months.find((m) => m.month === '2026-10');
  assert.ok(oct.open_why.includes('morning-gap')); assert.equal(oct.gap_ils, 490);
});

test('the daily alert of the check goes to Slack (alert), never through a WhatsApp send', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const i = src.indexOf("await step('morning_check'"), block = src.slice(i, src.indexOf('}).catch(() => {});', i));
  assert.ok(i > 0 && /await alert\(env, 'כספים'/.test(block));
  assert.equal(/sendText|sendClient|sendTemplate|sendReplyButtons|waSend/.test(block), false);
});

test('the ops finance screen draws the one calculation, and says so instead of drawing the older numbers when it is missing', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 30/12 clock pin: the same fixture and 90-day window as the first route test above; 2026-10 left the window by itself */
  let mod; try { mod = await import('../../assets/ops/lazy/finance.js'); } catch (e) { assert.fail('finance.js does not load outside a browser: ' + e.message); }
  const e = fixture(), fin = await (await get(e, '/api/ops/finance?range=90d')).json();
  const d = mod.withProfit(fin), oct = fin.profit.months.find((m) => m.month === '2026-10');
  assert.equal(d.one_calc, true); assert.equal(d.pnl.find((p) => p.month === '2026-10').net, oct.profit);
  const html = mod.pnlCard(d);
  assert.ok(html.includes('רווח ishur') && html.includes('מע״מ') && html.includes('עמלות Grow') && html.includes('כלים משותפים'));
  assert.ok(html.includes('פתוח'), 'an open month is marked');
  const full = mod.view(fin, { range: '90d', month: '', vendor: 'cloudflare', fixed: null });
  assert.ok(full.includes('רווח ishur ₪ לפי חודש'));
  const { profit: _p, ...old } = fin, miss = mod.withProfit({ ...old, profit_error: 'x' });
  assert.equal(miss.profit_missing, true); assert.deepEqual(miss.pnl, []);
  assert.ok(mod.pnlCard(miss).includes('הרווח לא חושב כרגע')); assert.ok(mod.view({ ...old, profit_error: 'x' }, { range: '90d', month: '', vendor: 'cloudflare', fixed: null }).includes('הרווח לא חושב כרגע'));
});
test('a USD row priced by the flat rate, and a month Meta answers "no spend" for although templates went out, are both flagged', async () => {
  const m = monthProfit({ month: '2026-09', today: '2026-12-22', fx: {}, flags: { gaps: { '2026-09': [] } }, entries: [], costs: [{ line: 'wa', name: 'WhatsApp · Meta', day: '2026-09-03', usd: 1, verified: true }] });
  assert.ok(m.open_why.includes('fx-fallback')); assert.equal(m.costs.wa, FX_FALLBACK);
  const { loadMetaWa } = await import('../profit-sources.js');
  const zero = async () => new Response(JSON.stringify({ pricing_analytics: { data: [{ data_points: [] }] } }));
  const d = { clientWaba: () => '1060242146337688', clientToken: () => 'ct' }, envK = { WA_TOKEN_GUESTS: 't', RATE: kv() };
  const r = await loadMetaWa(envK, d, ['2026-09'], '2026-12-22', { fetchFn: zero, sentDays: ['2026-09-10'] });
  assert.equal(r['2026-09'].ok, false); assert.match(r['2026-09'].error, /no-spend/); assert.equal(await envK.RATE.get('wameta:2026-09'), null);
  const quiet = await loadMetaWa(envK, d, ['2026-09'], '2026-12-22', { fetchFn: zero, sentDays: [] });
  assert.equal(quiet['2026-09'].ok, true); assert.equal(quiet['2026-09'].usd, 0);
});

test('one gather stays far below the Worker read allowance, and the daily check does not gather a second time', async () => {
  const e = fixture(); let reads = 0, lists = 0; const g = e.RATE.get, l = e.RATE.list;
  e.RATE.get = async (k) => { reads++; return g(k); }; e.RATE.list = async (o) => { lists++; return l(o); };
  await (await get(e, '/api/ops/profit?fresh=1')).json();
  const cold = reads + lists; assert.ok(cold < 400, 'cold gather: ' + cold + ' KV operations');
  reads = 0; lists = 0;
  const chk = await (await post(e, '/api/ops/morning-check')).json(); assert.equal(chk.ok, true);
  assert.ok(reads + lists < 20, 'the check reuses the rows of the build: ' + (reads + lists) + ' KV operations');
});

test('the Morning gap alert is important: it is posted to Slack, not only kept for the next digest', async () => {
  const { slackImportant } = await import('../slack.js');
  assert.equal(slackImportant('⚠️ *כספים*\n\nMorning מול תשלומים: 2 פערים, ₪570', { key: 'morning_gap' }), true);
  assert.equal(slackImportant('⚠️ *כספים*\n\nMorning מול תשלומים: 2 פערים, ₪570', { key: 'morning_gap:1212,1261' }), true);
  assert.equal(slackImportant('⚠️ *כספים*\n\nMorning מול תשלומים: 2 פערים, ₪570', {}), false, 'only by its key: other money lines keep their class');
});

test('the Morning gap in strict Slack: posted when it opens, silent while it stays the same, posted again for another document, closed when gone', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 29/12: a fixed midday. Slack holds info lines 21:00-09:00, so this test failed every night */
  const { alert, slackResolve } = await import('../slack.js'); const { morningGapKey } = await import('../ops-money.js');
  const posts = []; const real = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => { if (String(u) === 'https://hooks.test/slack') { posts.push(JSON.parse(init.body).text || ''); return new Response('ok'); } return new Response('{}'); };
  try {
    const e = { SLACK_ALERT_HOOK: 'https://hooks.test/slack', SLACK_STRICT: '1', RATE: kv() };
    const gaps = [{ kind: 'invoice-without-payment', number: '1261', ils: 490 }, { kind: 'invoice-without-payment', number: '1212', ils: 80 }];
    const k1 = morningGapKey(gaps); assert.equal(k1, 'morning_gap:1212,1261'); assert.equal(morningGapKey([]), '');
    await alert(e, 'כספים', 'Morning מול תשלומים: 2 פערים, ₪570', 'חשבונית בלי שורת תשלום · מס׳ 1261 · ₪490', { key: k1 });
    assert.equal(posts.filter((t) => /Morning מול תשלומים/.test(t)).length, 1, 'day 1: the line reaches Slack');
    await alert(e, 'כספים', 'Morning מול תשלומים: 2 פערים, ₪570', 'חשבונית בלי שורת תשלום · מס׳ 1261 · ₪490', { key: k1 });
    assert.equal(posts.filter((t) => /Morning מול תשלומים/.test(t)).length, 1, 'day 2, the same two documents: no second line');
    for (const k of [...e.RATE.m.keys()]) if (k.startsWith('slackmute:')) e.RATE.m.delete(k);   /* a day later: the 24-hour title mute has run out */
    const k2 = morningGapKey([...gaps, { kind: 'payment-without-invoice', ref: '530009', ils: 199 }]); assert.notEqual(k2, k1);
    await alert(e, 'כספים', 'Morning מול תשלומים: 3 פערים, ₪769', 'תשלום בלי חשבונית · אסמכתא 530009 · ₪199', { key: k2 });
    assert.equal(posts.filter((t) => /Morning מול תשלומים/.test(t)).length, 2, 'another document joins: a new line');
    const r = await slackResolve(e, k1); assert.ok(r && r.state, 'the first gap was an open condition and is closed now');
    assert.equal((await slackResolve(e, k1)).why, 'not-open');
  } finally { globalThis.fetch = real; }
});

/* 22/12 (Richard: "כן, להעביר"): the overview table of the admin page shows, per event, the line of the one calculation */
test('the overview table: /api/ops/event-lines carries the finance screen\'s line of every paid event; a cancelled one sits beside the list, outside every total', async () => {
  const c = Array(50).fill(''); c[1] = 'dddd0000-0000-4000-8000-0000000000bb'; c[2] = 'רוני לוי'; c[3] = '972500000002'; c[5] = 'חתונה'; c[6] = '2026-11-25'; c[7] = 'כן'; c[8] = '590'; c[25] = '2026-10-18 10:00'; c[27] = 'כן'; c[31] = 'premium'; c[34] = 'רוני ונועם';
  const before1 = (await (await get(fixture(), '/api/ops/finance?range=90d')).json()).profit;
  moreEvents = [c];
  try {
    const e = fixture(), fin = (await (await get(e, '/api/ops/finance?range=90d')).json()).profit;
    assert.deepEqual(fin.events.map((x) => x.tok8), ['c1c5fcf5'], 'the list of the finance screen stays without the cancelled event');
    assert.deepEqual(fin.events, before1.events, 'and its line did not move');
    assert.equal(fin.events_profit, before1.events_profit); assert.equal(Math.round((fin.events_profit + fin.unattributed) * 100) / 100, fin.total.profit, 'events + the rest = the months');
    assert.equal(fin.cancelled_events.length, 1);
    const cl = fin.cancelled_events[0];
    assert.equal(cl.tok8, 'dddd0000'); assert.equal(cl.cancelled, true); assert.equal(cl.revenue, 590); assert.equal(cl.vat, 90, '590 × 18/118'); assert.equal(cl.net, 500);
    assert.equal(cl.profit, Math.round((cl.net - cl.fee - cl.msgs_cost - cl.calls_cost - cl.hostess_pay - cl.extra_cost) * 100) / 100);
    assert.equal(cl.margin_pct, Math.round(1000 * cl.profit / cl.net) / 10);
    const res = await get(e, '/api/ops/event-lines'), lines = await res.json(), slim = ({ token, ...x }) => x;
    assert.equal(res.status, 200); assert.equal(lines.ok, true); assert.equal(lines.vat_pct, 18);
    assert.deepEqual(lines.events, fin.events.map(slim), 'the same lines the finance screen shows'); assert.deepEqual(lines.cancelled, fin.cancelled_events.map(slim));
    assert.ok(![...lines.events, ...lines.cancelled].some((x) => 'token' in x), 'no full event token in this answer');
    assert.equal((await worker.fetch(new Request('https://go.ishur.io/api/ops/event-lines'), e, ctx)).status, 403, 'no key, no lines');
    /* the page: every row repeats its line, and no line means a dash, never "paid minus cost" */
    const html = readFileSync(new URL('../../next/admin.html', import.meta.url), 'utf8'), old = readFileSync(new URL('../../admin.html', import.meta.url), 'utf8');
    const block = html.split('/*PROFIT*/')[1].split('/*END-PROFIT*/')[0], P = new Function(block + '; return IshurProfit;')();
    for (const l of [...lines.events, ...lines.cancelled]) {
      const r = P.rowOf({ token: l.tok8, sum: l.revenue, cancelled: !!l.cancelled, name: l.name }, l, { costKnown: true });
      assert.equal(r.profit, l.profit, l.tok8); assert.equal(r.pct, l.margin_pct, l.tok8); assert.equal(r.vat, l.vat); assert.equal(r.fee, l.fee); assert.equal(r.cost, Math.round((l.msgs_cost + l.calls_cost) * 100) / 100);
    }
    assert.notEqual(P.rowOf({ sum: 590, cancelled: true }, lines.cancelled[0], {}).pct, null, 'Richard 05/12: cancelled with no known refund still has a %');
    assert.equal(P.rowOf({ sum: 590, cancelled: true }, lines.cancelled[0], { refunded: true }).pct, null);
    for (const none of [undefined, null, 100, 0]) { const r = P.rowOf({ sum: 400 }, none, { costKnown: true }); assert.equal(r.profit, null, 'no line: no profit'); assert.equal(r.pct, null); assert.equal(r.band, ''); }
    assert.equal(P.rowOf({ sum: 400 }, lines.events[0], { costKnown: false }).pct, null, 'lines not loaded yet');
    assert.ok(!/sum\s*-\s*cost|118|0\.18/.test(block), 'the page block holds no profit or VAT formula');
    for (const [name, page] of [['next/admin.html', html], ['admin.html', old]]) {
      assert.ok(!/e\.sum\s*-\s*costIls/.test(page), name + ': the old "paid minus cost" cell is gone');
      assert.ok(page.includes("'/api/ops/event-lines'"), name + ' reads the lines from the server');
    }
  } finally { moreEvents = []; }
});

test('an add-on older than the finance screen\'s date range stays in its event\'s line; a typed event cost clears the screen\'s cache', () => {
  const events = [{ tok8: 'aaaa1111', token: 'aaaa1111-x', name: 'רוני ונועם', date: '2026-09-05', plan: 'premium', paid: true, cancelled: false, sum: 449 }];
  const all = [{ source: 'grow', tok8: 'aaaa1111', day: '2026-09-02', lines: [{ kind: 'package', ils: 449 }, { kind: 'addon', ils: 118 }] }], inRange = [];   /* 02/09 is outside a 90-day range on 22/12 */
  assert.deepEqual(addonByTok(all), { aaaa1111: 118 });
  const cut = eventEconomics(events, { entries: inRange, vat: true })[0], full = eventEconomics(events, { entries: inRange, vat: true, addonIls: addonByTok(all) })[0];
  assert.equal(cut.revenue, 449, 'the range-cut rows alone lose the add-on'); assert.equal(full.revenue, 567); assert.equal(full.vat, 86.49); assert.equal(full.margin, 480.51);
  const src = readFileSync(new URL('../ops-money.js', import.meta.url), 'utf8'), idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /addonIls: pr\.addon_by_tok/, 'the finance screen takes the add-ons from the one calculation'); assert.match(src, /addon_by_tok: addonByTok\(x\.entries, x\.tokOf\)/);
  assert.match(idx, /evextra:[\s\S]{0,700}delete\('profit:v1'\)[\s\S]{0,80}delete\('opsfin:90d'\)/, 'a typed event cost shows at once');
});


/* 23/12 Richard: "שילם 149, העלות 29, הרווח 87 — איך זה הגיוני". The client paid 149 + 130 + 74 in three payments; the two add-on
   rows did not name the event, so their income was left out while their fee and message cost were counted. */
test('an add-on payment that does not name its event still reaches it, by the same matcher the fee uses', () => {
  const entries = [
    { source: 'grow', ref: 'r1', phone: '972500000001', tok8: 'aaaa1111', sum: 149, lines: [{ kind: 'package', ils: 149 }] },
    { source: 'grow', ref: 'r2', phone: '972500000001', tok8: '', sum: 130, lines: [{ kind: 'addon', ils: 130 }] },
    { source: 'grow', ref: 'r3', phone: '972500000001', tok8: '', sum: 74, lines: [{ kind: 'addon', ils: 74 }] },
    { source: 'grow', ref: 'r4', phone: '972500000009', tok8: '', sum: 50, lines: [{ kind: 'addon', ils: 50 }] },          /* nobody's: stays out */
    { source: 'grow', ref: 'r5', phone: '972500000001', tok8: '', sum: 149, lines: [{ kind: 'package', ils: 149 }] },      /* a package line is the sheet's sum, never added twice */
    { source: 'manual', ref: 'r6', phone: '972500000001', tok8: '', sum: 30, lines: [{ kind: 'addon', ils: 30 }] },
    /* a package payment that carries hostesses, found by the phone: it is the sheet's sum, the hostess part is inside it */
    { source: 'grow', ref: 'r7', phone: '972500000001', tok8: '', sum: 1990, lines: [{ kind: 'package', ils: 200 }, { kind: 'hostess', ils: 1790, estimated: true }] },
  ];
  const byPhone = { '500000001': 'aaaa1111' }, tokOf = e => e.tok8 || byPhone[String(e.phone || '').slice(-9)] || '';
  assert.deepEqual(addonByTok(entries), {}, 'without the matcher: as before, only rows that name the event');
  assert.deepEqual(addonByTok(entries, tokOf), { aaaa1111: 204 });
  const ev = eventEconomics([{ tok8: 'aaaa1111', token: 'aaaa1111-x', name: 'בדיקה', date: '2027-01-01', plan: 'pro', paid: true, sum: 149 }],
    { vat: true, addonIls: addonByTok(entries, tokOf), feeByTok: { aaaa1111: 9.6 }, evcostIls: { aaaa1111: 29.15 }, callsIls: { aaaa1111: 0.07 } })[0];
  assert.equal(ev.revenue, 353); assert.equal(ev.vat, 53.85); assert.equal(ev.margin, 260.4);
  const src = readFileSync(new URL('../ops-money.js', import.meta.url), 'utf8');
  assert.match(src, /addon_by_tok: addonByTok\(x\.entries, x\.tokOf\)/, 'the one calculation matches add-ons the way it matches fees');
});
