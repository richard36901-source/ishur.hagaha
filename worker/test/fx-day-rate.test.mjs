/* fx-day-rate.test.mjs — 22/12/2026 (Richard: "Anthropic $200 shows ₪740, Cloudflare $39 shows ₪144").
   Every ₪ a money screen shows for a USD amount is that USD × the Bank of Israel representative rate of the charge's own
   day, through ONE helper (worker/fx.js) over the table the profit calculation already reads. The flat 3.7 stays only as
   the labelled fallback for when the table cannot be read, and that state is shown, never hidden.
   And: the "שורה תחתונה" block of the money screen (assets/profit-statement.js) shows what worker/profit.js returns. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fxView, fxFor, fxOf, fxInfo, NO_FX, BAKED_USD, FX_FALLBACK } from '../fx.js';
import { fxTable, profitReport, feeExVat } from '../profit.js';
import { rowIls, callTopups, monthFixedItems } from '../vendorexp.js';
import { rowFromAudit, callUsd } from '../calls-log.js';
import { aggregateDay, sumPeriods } from '../calls-totals.js';
import { fixedForMonth, normFixed, callRowIls } from '../ops-money.js';
import { waSection, smsSection, prepaidRow, paidThisMonth } from '../bills.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..');
const r2 = (n) => Math.round(n * 100) / 100;
/* Monday 21/12/2026 = 3.327 (the day of Richard's two charges); Friday and Saturday publish no rate */
const RATES = { '2026-09-01': 3.4, '2026-10-01': 3.3, '2026-12-17': 3.35, '2026-12-18': 3.34, '2026-12-21': 3.327 };
const fx = fxView(RATES);

test('fx.js: the rate of the charge day; a day with no rate takes the last one; before the table the first one; never the flat one while a table exists', () => {
  assert.equal(fx.rate('2026-12-21'), 3.327);
  assert.equal(fx.rate('2026-12-19'), 3.34, 'Saturday takes Friday\'s... the last published rate');
  assert.equal(fx.rate('2026-12-20'), 3.34);
  assert.equal(fx.rate('2026-08-15'), 3.4, 'before the table starts: the first published rate, not 3.7');
  assert.equal(fx.fallback, false); assert.equal(fx.ok, true);
  /* the same lookup the profit calculation uses: no second table reader */
  for (const d of ['2026-09-01', '2026-10-05', '2026-12-19', '2026-12-21', '2026-12-22']) assert.equal(fx.rate(d), fxTable(RATES)(d).rate, d);
  /* Richard's two numbers */
  assert.equal(r2(fx.ils(200, '2026-12-21')), 665.4, 'Anthropic $200 is ₪665.40, not ₪740');
  assert.equal(r2(fx.ils(39, '2026-12-21')), 129.75, 'Cloudflare $39 is ₪129.75, not ₪144.30');
});

test('fx.js: a ₪ that was stored at the old flat rate is turned back by that rate and priced by its day', () => {
  assert.equal(BAKED_USD, 3.7);
  assert.equal(r2(fx.unbake(740, '2026-12-21')), 665.4);
  assert.equal(NO_FX.unbake(1.23, '2026-12-21'), 1.23, 'under the fallback a stored value comes back exactly as stored (no float drift)');
});

test('fx.js: the fallback is labelled. No table → 3.7 with fallback:true and a reason; a reader that failed is not "none"', async () => {
  assert.equal(NO_FX.fallback, true); assert.equal(NO_FX.none, true); assert.equal(NO_FX.rate('2026-12-21'), FX_FALLBACK);
  const i = fxInfo(NO_FX, '2026-12-22');
  assert.equal(i.source, 'fallback'); assert.equal(i.fallback, true); assert.equal(i.usd_ils, 3.7); assert.ok(i.error); assert.ok(i.he.includes('לא נקרא'));
  const ok = fxInfo(fx, '2026-12-22');
  assert.equal(ok.source, 'bank-of-israel'); assert.equal(ok.fallback, false); assert.equal(ok.usd_ils, 3.327); assert.equal(ok.rate_day, '2026-12-21'); assert.ok(ok.he.includes('בנק ישראל'));
  /* fxFor: reads the profit calculation's own table (KV fxusd / the Bank of Israel file), never throws */
  const kv = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, m }; };
  const csv = 'SERIES,TIME_PERIOD,OBS_VALUE\nx,2026-12-18,3.34\nx,2026-12-21,3.327';
  const good = await fxFor({ RATE: kv() }, '2026-12-22', { fresh: true, fetchFn: async () => new Response(csv) });
  assert.equal(good.fallback, false); assert.equal(good.rate('2026-12-21'), 3.327);
  const down = await fxFor({ RATE: kv() }, '2026-12-22', { fresh: true, fetchFn: async () => { throw new Error('offline'); } });
  assert.equal(down.fallback, true); assert.ok(!down.none, 'asked and failed: this one is an alert'); assert.equal(down.rate('2026-12-21'), 3.7); assert.ok(down.error);
  const threw = await fxFor({ RATE: { get: async () => { throw new Error('kv'); }, put: async () => {} } }, '2026-12-22', { fresh: true, fetchFn: async () => { throw new Error('offline'); } });
  assert.equal(threw.fallback, true);
  /* fxOf: the route builders take the injected reader; without one they stay on the labelled fallback */
  assert.equal((await fxOf({}, { fx: async () => fx }, '2026-12-22')).rate('2026-12-21'), 3.327);
  assert.equal((await fxOf({}, {}, '2026-12-22')).none, true);
  assert.equal((await fxOf({}, { fx: async () => { throw new Error('x'); } }, '2026-12-22')).fallback, true);
});

test('vendor receipts: a USD row is priced by its own day; a ₪ row is not touched; call top-ups keep their ₪ through the cents', () => {
  const share = { anthropic: 1, cloudflare: 1, make: 0.91, retell: 1, telnyx: 1 };
  const a = { vendor: 'anthropic', day: '2026-12-21', amount: 200, currency: 'USD', ref: 'a1' };
  assert.equal(rowIls(a, share, fx), 665.4);
  assert.equal(rowIls(a, share), 740, 'no table given: the labelled fallback');
  assert.equal(rowIls({ vendor: 'cloudflare', day: '2026-12-21', amount: 39, currency: 'USD', ref: 'c1' }, share, fx), 129.75);
  assert.equal(rowIls({ vendor: 'make', day: '2026-10-05', amount: 10, currency: 'USD', ref: 'm1' }, share, fx), 30.03, '$10 × 3.30 × 91%');
  assert.equal(rowIls({ vendor: 'monday', day: '2026-12-21', amount: 607, currency: 'ILS', ref: 'x' }, { monday: 1 }, fx), 607);
  const items = monthFixedItems([], [a], share, fx);
  assert.deepEqual(items.map((x) => [x.ils, x.usd, x.fx]), [[665.4, 200, 3.327]]);
  /* a top-up: cents × the rate of the same day = the ₪ of the row */
  const rows = [{ vendor: 'retell', day: '2026-12-17', amount: 20, currency: 'USD', ref: 'r1' }, { vendor: 'telnyx', day: '2026-12-21', amount: 33.27, currency: 'ILS', ref: 't1' }];
  const t = callTopups(rows, share, fx);
  assert.equal(t['2026-12-17'], 2000); assert.equal(t['2026-12-21'], 1000, '₪33.27 on a 3.327 day is $10');
  assert.equal(r2(Object.entries(t).reduce((s, [d, c]) => s + fx.ils(c / 100, d), 0)), r2(20 * 3.35 + 33.27));
});

test('calls: an old row (₪ at the flat rate) and a new row (USD cents beside it) show the same ₪, by the day of the call', () => {
  const ts = Date.parse('2026-12-21T10:00:00Z');
  const old = { ts, phone: '972500000001', cost: 0.74, data: { duration_sec: 60 } };                          /* $0.20 × 3.7 */
  const neu = { ts, phone: '972500000001', cost: 0.74, data: { duration_sec: 60, cost_usd_cents: 20 } };
  assert.equal(r2(callUsd(old)), 0.2); assert.equal(callUsd(neu), 0.2);
  assert.equal(rowFromAudit(old, fx).cost, 0.67); assert.equal(rowFromAudit(neu, fx).cost, 0.67, '$0.20 × 3.327');
  assert.equal(rowFromAudit(old).cost, 0.74, 'no table: the stored ₪ stands');
  assert.equal([old].map(rowFromAudit)[0].cost, 0.74, 'an array index is not a rate table');
  assert.equal(r2(callRowIls(old, fx)), 0.67); assert.equal(callRowIls(old), 0.74);
  /* a rep's call that Telnyx reported in ₪ is not a USD amount: it keeps its ₪ */
  const repIls = { ts, cost: 1.5, data: { kind: 'rep', duration_sec: 40 } };
  assert.equal(callUsd(repIls), null); assert.equal(rowFromAudit(repIls, fx).cost, 1.5);
  const repUsd = { ts, cost: 0.37, data: { kind: 'rep', duration_sec: 40, cost_usd: 0.1 } };
  assert.equal(rowFromAudit(repUsd, fx).cost, 0.33);
  /* the writer keeps both: the stored ₪ unchanged, and the USD cents beside it */
  const src = readFileSync(join(HERE, '../index.js'), 'utf8');
  assert.ok(/cost_usd_cents:/.test(src), 'index.js writes data.cost_usd_cents on a call row');
});

test('calls totals: every day is priced by its own rate (usage cents and the rows\' stored ₪)', () => {
  const day = '2026-12-21', rec = (id, cost) => ({ ts: Date.parse(day + 'T09:00:00Z'), phone: '97250000000' + id, cost, data: { call_id: 'c' + id, duration_sec: 30, outcome: 'answered' } });
  const agg = aggregateDay([rec(1, 0.74), rec(2, 0.37)], day);
  assert.equal(agg.cost, 1.11, 'the aggregate keeps what is stored');
  const p = sumPeriods({ '2026-12-17': { calls: 1, answered: 1, sec: 60, cost: 3.7 }, [day]: agg }, { '2026-12-17': 100, [day]: 200 }, day, '2026-12-17', fx);
  assert.equal(p.all.cost_ils, r2(1 * 3.35 + 2 * 3.327));
  assert.equal(p.all.cost_rows_ils, r2(3.35 + 0.3 * 3.327));
  assert.equal(p.today.cost_ils, 6.65);
  assert.equal(sumPeriods({ [day]: agg }, { [day]: 200 }, day, day).today.cost_ils, 7.4, 'no table: the labelled fallback');
});

test('the recurring list: a row entered in USD is priced by the rate of its charge day in each month; what is stored does not change', () => {
  const x = normFixed({ name: 'Anthropic', usd: 200, day: 21, from_month: '2026-10' });
  assert.equal(x.ils, 740, 'storage keeps the old ₪ so one stored value has one meaning');
  assert.equal(fixedForMonth([x], '2026-12').items[0].ils, 740, 'no table: stored ₪');
  const dec = fixedForMonth([x], '2026-12', [], fx).items[0], oct = fixedForMonth([x], '2026-10', [], fx).items[0];
  assert.equal(dec.ils, 665.4); assert.equal(dec.usd, 200); assert.equal(oct.ils, 660, '$200 × 3.30');
  const ils = normFixed({ name: 'שכירות', ils: 500, day: 1, from_month: '2026-10' });
  assert.equal(fixedForMonth([ils], '2026-12', [], fx).items[0].ils, 500, 'a ₪ row is never repriced');
});

test('the vendor bills: WhatsApp, SMS, a prepaid balance and the month\'s receipts by the day rate; each carries the rate it used', () => {
  const sms = smsSection({ smscost: { '2026-12-17': 100, '2026-12-21': 200 }, month: '2026-12', asOf: 'x', fx });
  assert.equal(sms.ils, r2(1 * 3.35 + 2 * 3.327)); assert.deepEqual(sms.by_day.map((d) => d.fx), [3.35, 3.327]);
  assert.equal(smsSection({ smscost: { '2026-12-17': 100, '2026-12-21': 200 }, month: '2026-12', asOf: 'x' }).ils, 11.1, 'no table: 3 × 3.7');
  const wa = waSection({ wacost: { '2026-12-21': 3.7 }, today: '2026-12-21', asOf: 'x', fx });
  assert.ok(JSON.stringify(wa).includes('3.33') || JSON.stringify(wa).includes('3.327'), '₪3.70 stored at the flat rate is $1 → ₪3.33 on 21/12');
  const paid = paidThisMonth([{ vendor: 'anthropic', day: '2026-12-21', amount: 200, currency: 'USD', ref: 'a1' }], { anthropic: 1 }, fx);
  assert.equal(paid.ils, 665.4); assert.equal(paid.rows[0].fx, 3.327);
  const pre = prepaidRow('retell', { bal: { amount: 10, currency: 'USD', source: 'manual' }, today: '2026-12-21', asOf: 'x', fx });
  assert.ok(pre && JSON.stringify(pre).includes('33.27'), '$10 balance is ₪33.27');
});

/* ── the "שורה תחתונה" block ── */
const g = {}; runInNewContext(readFileSync(join(ROOT, 'assets/profit-statement.js'), 'utf8'), { window: g, globalThis: g });
const S = g.IshurStatement;
/* one fixture through the ONE calculation: a shared tool, a fixed row that a real receipt replaces, three payment methods */
const REPORT = profitReport({ today: '2026-12-22', fx: RATES, share: { make: 0.91 }, flags: { gaps: {} },
  entries: [
    { day: '2026-12-02', sum: 1180, source: 'grow', ref: '900001', method: 'אשראי' },
    { day: '2026-12-03', sum: 590, source: 'grow', ref: '150000001', method: 'bit' },
    { day: '2026-12-04', sum: 2360, source: 'grow', ref: '900002', method: 'העברה בנקאית' },
    { day: '2026-12-05', sum: 1000, source: 'manual' },
    { day: '2026-11-10', sum: 1180, source: 'grow', ref: '900003', method: 'אשראי' }],
  costs: [
    { line: 'fixed', name: 'Anthropic · מנוי', day: '2026-12-21', usd: 200, vendor: 'anthropic', receipt: true, verified: true },
    { line: 'fixed', name: 'Make · מנוי', day: '2026-12-17', usd: 10, vendor: 'make', receipt: true, verified: true },
    { line: 'fixed', name: 'מייק קבוע', day: '2026-12-10', ils: 90, vendor: 'make', recurring: true, verified: false },
    { line: 'fixed', name: 'שרת בדיקות', day: '2026-12-10', ils: 50, verified: false },
    { line: 'ads', name: 'Meta ads', day: '2026-12-01', ils: 1000, verified: true },
    { line: 'wa', name: 'WhatsApp', day: '2026-12-21', usd: 10, verified: true },
    { line: 'calls', name: 'Retell · שימוש', day: '2026-12-17', usd: 20, vendor: 'retell', verified: false },
    { line: 'ads', name: 'Meta ads', day: '2026-11-01', ils: 400, verified: true }] });
REPORT.sources = { fx: { ok: true }, ads: { '2026-09': { ok: true }, '2026-10': { ok: true }, '2026-11': { ok: true }, '2026-12': { ok: true } } };

test('the bottom line shows exactly what profit.js returns: total, profit, fees per payment method, shared tools apart and not deducted', () => {
  const dec = REPORT.months.find((m) => m.month === '2026-12'), st = S.build(REPORT, '2026-12');
  assert.equal(st.total, dec.costs.total); assert.equal(st.profit, dec.profit); assert.equal(st.fees, dec.fees); assert.equal(st.vat, dec.vat); assert.equal(st.net, dec.net); assert.equal(st.revenue, dec.revenue);
  /* fees: card 1.4% + 1.2, Bit 1.7% + 1.2, a transfer ₪1, a direct payment 0 — not 2.2% of everything */
  assert.equal(dec.fees, r2(1180 * 0.014 + 1.2 + 590 * 0.017 + 1.2 + 1)); assert.notEqual(st.fees, r2(dec.revenue * 0.022));
  /* the lines add up to the total: nothing is deducted that profit.js did not deduct */
  assert.equal(r2(st.lines.reduce((t, l) => t + l.ils, 0) + st.fees), st.total);
  /* Anthropic is a shared tool: shown apart, at the day rate, and not inside the costs */
  assert.ok(st.shared.some((s) => s.vendor === 'anthropic')); assert.equal(st.shared_total, dec.shared_total);
  assert.equal(r2(st.shared.filter((s) => s.vendor === 'anthropic').reduce((t, s) => t + s.ils, 0) + st.lines.filter((l) => /Anthropic/.test(l.name)).reduce((t, l) => t + l.ils, 0)), 665.4, '$200 × 3.327 in all, never 740');
  assert.equal(r2(st.net - st.total), st.profit, 'the shared part does not lower the profit');
  /* "מייק קבוע ₪90" gives way to Make's real receipt: listed as not counted, not as a cost */
  assert.ok(!st.lines.some((l) => l.name === 'מייק קבוע')); assert.equal(JSON.stringify(st.ignored.filter((x) => x.why === 'receipt-exists').map((x) => [x.name, x.ils])), JSON.stringify([['מייק קבוע', 90]]));
  assert.ok(st.lines.some((l) => l.name === 'שרת בדיקות' && l.ils === 50), 'a fixed row with no receipt of its vendor still counts');
  /* an unfinished month is marked open */
  assert.equal(st.open.map((o) => o.month).join(), '2026-12');
  /* all time = the report's own total */
  const all = S.build(REPORT, 'all');
  assert.equal(all.total, REPORT.total.costs); assert.equal(all.profit, REPORT.total.profit); assert.equal(all.fees, REPORT.total.fees); assert.equal(all.shared_total, REPORT.total.shared);
});

test('the bottom line on the page: profit.js\'s numbers, the shared section, the open month, the rate label; no 2.2%, no 3.7', () => {
  const st = S.build(REPORT, '2026-12'), html = S.html(st, { taxPct: 0 });
  const shown = (n) => Math.round(n).toLocaleString('he-IL') + ' ₪';
  for (const v of [st.total, st.profit, st.fees, st.shared_total, st.net]) assert.ok(html.includes(shown(v)), 'shows ' + v);
  assert.ok(html.includes('כלים משותפים') && html.includes('לא יורדים מהרווח'));
  assert.ok(html.includes('חודשים פתוחים') && html.includes('12/2026'));
  assert.ok(html.includes('מייק קבוע') && html.includes('לא נספרו'));
  assert.ok(html.includes('השער היציג של בנק ישראל'));
  assert.ok(!/(?<![\d.,])2\.2%/.test(html) && !/(?<![\d.,])3\.7(?!\d)/.test(html), 'no flat fee percent and no flat rate (a margin like 72.2% is not one)');
  /* the fallback is said out loud */
  const fb = S.html(S.build({ ...REPORT, sources: { ...REPORT.sources, fx: { ok: false } } }, '2026-12'), {});
  assert.ok(fb.includes('שער הדולר של בנק ישראל לא נקרא'));
  /* Meta's spend not read → the block says so (and the page shows the manual input again) */
  const noAds = S.build({ ...REPORT, sources: { ...REPORT.sources, ads: { ...REPORT.sources.ads, '2026-12': { ok: false } } } }, '2026-12');
  assert.equal(noAds.ads_failed.join(), '2026-12'); assert.ok(S.html(noAds, {}).includes('הוצאת הפרסום לא נקראה ממטא'));
  /* nothing loaded → no other calculation in its place, and no error wording */
  assert.ok(S.html(null).includes('לא נטען')); assert.equal(S.build({ months: [] }, 'all'), null);
  /* the table under it: one row per period, the same totals */
  const rows = S.rowsHtml(REPORT); assert.ok(rows.includes('כל הזמן') && rows.includes('12/2026') && rows.includes(Math.round(REPORT.total.costs).toLocaleString('he-IL')));
});

test('a range of days (the range tile, the averages table): whole months equal the bottom line; a part of a month is split, never recalculated', () => {
  const dec = REPORT.months.find((m) => m.month === '2026-12'), nov = REPORT.months.find((m) => m.month === '2026-11');
  /* the month so far, and a range that covers it and more of the future: exactly the month */
  for (const [a, b] of [['2026-12-01', '2026-12-22'], ['2026-12-01', '2026-12-31']]) { const r = S.range(REPORT, a, b, '2026-12-22', {});
    assert.equal(r.total, dec.costs.total); assert.equal(r.profit, dec.profit); assert.equal(r.fees, dec.fees); assert.equal(r.revenue, dec.revenue); assert.equal(r.partial, false); }
  /* two whole months = their sum; all time = the report total */
  const two = S.range(REPORT, '2026-11-01', '2026-12-22', '2026-12-22', {});
  assert.equal(two.total, r2(nov.costs.total + dec.costs.total)); assert.equal(two.profit, r2(nov.profit + dec.profit)); assert.equal(two.shared_total, r2(nov.shared_total + dec.shared_total));
  const all = S.range(REPORT, '2026-01-01', '2026-12-22', '2026-12-22', {});
  assert.equal(all.total, REPORT.total.costs); assert.equal(all.profit, REPORT.total.profit); assert.equal(all.before, true, 'days before the report starts are said, not counted');
  /* the last 7 days: income and fees by where the month's income fell, the other costs by days; profit = net − total; shared tools stay out */
  const rev = { '2026-12-02': 1180, '2026-12-03': 590, '2026-12-04': 2360, '2026-12-05': 1000, '2026-12-18': 0 };
  const wk = S.range(REPORT, '2026-12-16', '2026-12-22', '2026-12-22', rev);
  assert.equal(wk.partial, true); assert.equal(wk.revenue, 0); assert.equal(wk.fees, 0, 'no payment in these days → no clearing fee');
  assert.equal(wk.total, r2((dec.costs.total - dec.fees) * 7 / 22)); assert.equal(wk.profit, r2(-wk.total));
  const first = S.range(REPORT, '2026-12-01', '2026-12-05', '2026-12-22', rev);
  assert.equal(first.revenue, dec.revenue); assert.equal(first.fees, dec.fees, 'all the month\'s payments fell here → all its real fees');
  assert.equal(r2(first.net - first.total), first.profit); assert.notEqual(first.fees, r2(first.revenue * 0.022));
  assert.equal(S.range({ months: [] }, '2026-12-01', '2026-12-05', '2026-12-22', {}), null);
});

test('the pages: no flat dollar rate and no flat 2.2% left in the bottom line; the rate shown is the server\'s', () => {
  for (const f of ['next/admin.html', 'admin.html']) {
    const p = readFileSync(join(ROOT, f), 'utf8');
    assert.ok(!/\bUSD_ILS\b/.test(p), f + ': no USD_ILS constant');
    assert.ok(!p.includes('₪3.7') && !p.includes('סליקה 2.2%'), f + ': no "₪3.7" and no "סליקה 2.2%" text');
    assert.ok(p.includes('profit-statement.js') && p.includes('IshurStatement.rowsHtml(profitData)') && p.includes('profitData = d.profit || null'), f + ': the block reads the one calculation');
    const a = p.indexOf('function renderStatement()'), body = p.slice(a, p.indexOf('function renderBottomLine()', a) + 400);
    assert.ok(a > 0 && !/0\.022|21 \/ 121|fixedItemsFor|adSpendIls/.test(body), f + ': the block calculates nothing itself');
    assert.ok(p.includes('function paintAdFallback(') && p.includes('.ok === false'), f + ': the manual ad cost shows only when Meta\'s spend was not read');
    assert.ok(p.includes('fxSet(d.fx)') && p.includes('class="fx-note"'), f + ': the rate label comes from the answer');
    assert.ok(!p.includes('0.022') && !/function (adSpendIls|fixedSpendIls)[\s\S]{0,4000}p-cost/.test(''), f + ': no flat clearing percent anywhere on the page');
    const ro = p.slice(p.indexOf('function renderOps()'), p.indexOf('function renderOps()') + 1600), av = p.slice(p.indexOf('function renderAvgs()'), p.indexOf('function renderAvgs()') + 1800);
    assert.ok(ro.includes('profitRange(b.from, b.to)') && !/adSpendIls|fixedSpendIls|usdIls/.test(ro), f + ': the range tile reads the one calculation');
    assert.ok(av.includes('profitRange(from, to)') && !/adSpendIls|fixedSpendIls|usdIls/.test(av), f + ': the averages table reads the one calculation');
  }
  for (const [f, bad] of [['next/bills.html', "' · דולר = ₪' + j.usd_ils;"], ['next/report.html', 'adByDay, 3.7,'], ['assets/fixed-costs.js', '₪3.7'], ['assets/ops/lazy/calls.js', '× 3.7'], ['assets/callslog.js', "בשער ' + d.usd_ils + ' ₪ לדולר.'"]])
    assert.ok(!readFileSync(join(ROOT, f), 'utf8').includes(bad), f);
  /* the journal prices a day by the rate on its own row */
  const j = {}; runInNewContext(readFileSync(join(ROOT, 'assets/pnl-journal.js'), 'utf8'), { window: j, self: j, globalThis: j });
  const lines = j.IshurJournal.buildLines({ days: [{ date: '2026-12-21', wa_cost_usd_cents: 100, shir_cost_usd_cents: 200, usd_ils: 3.327 }, { date: '2026-12-17', wa_cost_usd_cents: 100, shir_cost_usd_cents: 0, usd_ils: 3.35 }], income: {}, fixed: {}, extras: [], fx: { usd_ils: 3.327 } }, {}, null, '2026-12-22');
  const by = Object.fromEntries(lines.map((l) => [l.date, l]));
  assert.equal(r2(by['2026-12-21'].wa), 3.33); assert.equal(r2(by['2026-12-21'].shir), 6.65); assert.equal(r2(by['2026-12-17'].wa), 3.35);
});

test('the journal (calendar, list, graph, CSV): its day lines are the one calculation; every month card equals the profit month exactly', () => {
  const j = {}; runInNewContext(readFileSync(join(ROOT, 'assets/pnl-journal.js'), 'utf8'), { window: j, self: j, globalThis: j });
  const J = j.IshurJournal;
  /* per-day income the way ops-money buildProfit sends it: the same entries, the same fee function */
  const ENT = [{ day: '2026-12-02', sum: 1180, source: 'grow', ref: '900001', method: 'אשראי' }, { day: '2026-12-03', sum: 590, source: 'grow', ref: '150000001', method: 'bit' }, { day: '2026-12-04', sum: 2360, source: 'grow', ref: '900002', method: 'העברה בנקאית' },
    { day: '2026-12-05', sum: 1000, source: 'manual' }, { day: '2026-12-05', sum: 333.33, source: 'grow', ref: '900009', method: 'אשראי' }, { day: '2026-11-10', sum: 1180, source: 'grow', ref: '900003', method: 'אשראי' }];
  const REF = [{ day: '2026-12-15', amount_ils: 134 }];
  const R = profitReport({ today: '2026-12-22', fx: RATES, share: { make: 0.91 }, flags: { gaps: {} }, entries: ENT, refunds: REF, costs: [
    { line: 'fixed', name: 'Anthropic · מנוי', day: '2026-12-21', usd: 200, vendor: 'anthropic', receipt: true, verified: true },
    { line: 'fixed', name: 'Monday', day: '2026-12-10', usd: 82, vendor: 'monday', recurring: true, verified: false },
    { line: 'fixed', name: 'Make · מנוי', day: '2026-12-17', usd: 10, vendor: 'make', receipt: true, verified: true },
    { line: 'fixed', name: 'מייק קבוע', day: '2026-12-10', ils: 90, vendor: 'make', recurring: true, verified: false },
    { line: 'fixed', name: 'SIM', day: '2026-12-28', ils: 19.8, verified: false },
    { line: 'ads', name: 'Meta ads', day: '2026-12-01', ils: 1000.01, verified: true },
    { line: 'wa', name: 'WhatsApp · Meta', day: '2026-12-21', usd: 10, verified: true }, { line: 'wa', name: 'WhatsApp · Meta', day: '2026-12-17', usd: 3.33, verified: true },
    { line: 'calls', name: 'Retell · שימוש', day: '2026-12-17', usd: 20, vendor: 'retell', verified: false },
    { line: 'hostess', name: 'דיילות', day: '2026-12-12', ils: 400, verified: true },
    { line: 'ads', name: 'Meta ads', day: '2026-11-01', ils: 400, verified: true }] });
  const inc = {}; for (const e of ENT) { const o = (inc[e.day] = inc[e.day] || { revenue: 0, refunds: 0, fees: 0, payments: 0 }); o.revenue = r2(o.revenue + e.sum); o.fees = r2(o.fees + feeExVat(e, {}).ils); o.payments++; }
  for (const x of REF) { const o = (inc[x.day] = inc[x.day] || { revenue: 0, refunds: 0, fees: 0, payments: 0 }); o.refunds = r2(o.refunds + x.amount_ils); }
  R.income_days = inc;
  const adByDay = { '2026-12-01': 300, '2026-12-02': 333, '2026-12-20': 377.77 };
  const lines = J.profitLines(R, { adByDay, income: { '2026-12-02': { deals: [{ name: 'דנה כהן', sum: 1180, fee: 99 }] } }, today: '2026-12-22' });
  for (const m of R.months) { const t = J.monthTotals(lines, m.month);
    assert.equal(t.total, m.costs.total, m.month + ' total'); assert.equal(t.net, m.profit, m.month + ' profit after VAT'); assert.equal(t.rev, m.revenue); assert.equal(t.vat, m.vat); assert.equal(t.fee, m.fees);
    assert.equal(t.wa, m.costs.wa); assert.equal(t.shir, m.costs.calls); assert.equal(t.ads, m.costs.ads); assert.equal(t.fixed, r2(m.costs.fixed + m.costs.manual)); assert.equal(t.evc, m.costs.hostess); assert.equal(t.shared, m.shared_total); assert.equal(t.pay, m.payments); }
  const day = (d) => lines.find((l) => l.date === d), dec = R.months.find((m) => m.month === '2026-12');
  /* each cost on its own day; the shared tools beside the day, not in its total */
  assert.equal(day('2026-12-21').wa, 33.27); assert.equal(day('2026-12-21').fixed, 0); assert.equal(day('2026-12-21').shared, 665.4); assert.equal(day('2026-12-21').total, 33.27);
  assert.equal(day('2026-12-10').fixed, 0, 'Monday is shared and "מייק קבוע" gave way to the receipt'); assert.equal(day('2026-12-10').shared, r2(82 * fx.rate('2026-12-10')));
  assert.equal(day('2026-12-28').fixed, 19.8, 'a fixed row keeps its day of the month, also a day that has not come yet');
  assert.equal(day('2026-12-12').evc, 400); assert.equal(day('2026-12-15').rev, -134, 'a refund lowers its own day');
  /* the fee of a day is its payments by their real method; who paid is shown without the older fee number */
  assert.equal(day('2026-12-02').fee, r2(1180 * 0.014 + 1.2)); assert.equal(day('2026-12-04').fee, 1); assert.equal(day('2026-12-02').deals[0].name, 'דנה כהן'); assert.equal(day('2026-12-02').deals[0].fee, undefined);
  /* Meta's month spend goes over Meta's own days; without them it stays on the 1st */
  assert.equal(r2(day('2026-12-01').ads + day('2026-12-02').ads + day('2026-12-20').ads), dec.costs.ads); assert.equal(day('2026-12-01').ads, r2(1000.01 * 300 / 1010.77));
  assert.equal(J.profitLines(R, {}).find((l) => l.date === '2026-12-01').ads, 1000.01);
  /* a range of the list / graph / tiles adds up the same lines */
  const t = J.totals(lines, '2026-12-01', '2026-12-31'); assert.equal(t.total, dec.costs.total); assert.equal(t.net, dec.profit);
  /* the month card says it: profit, total, the shared row */
  const card = J.render(lines, { month: '2026-12', today: '2026-12-22' });
  assert.ok(card.includes('כלים משותפים (לא נוכה)') && card.includes(dec.costs.total.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) && !card.includes('מע״מ עסקאות לתשלום'));
  /* an older answer (no per-day income) keeps the older lines; days before the calculation starts stay as they were */
  assert.equal(J.profitLines({ months: R.months }, {}), null);
  const merged = J.mergeLines([{ date: '2026-08-30', rev: 5, total: 1 }, { date: '2026-12-02', rev: 999, total: 999 }], R, {});
  assert.equal(merged[0].date, '2026-08-30'); assert.equal(merged.filter((l) => l.date === '2026-12-02').length, 1); assert.equal(merged.find((l) => l.date === '2026-12-02').rev, 1180);
  assert.equal(J.buildLines({ days: [], income: {}, fixed: {}, extras: [], profit: R }, adByDay, null, '2026-12-22').find((l) => l.date === '2026-12-21').total, 33.27, 'report.html reads the same lines');
  /* the worker sends the per-day income and the charge day of each line */
  assert.ok(readFileSync(join(HERE, '../ops-money.js'), 'utf8').includes('income_days: incomeDays') && dec.lines.every((l) => l.day) && dec.shared.every((x) => x.day));
  for (const f of ['next/admin.html', 'admin.html']) { const p = readFileSync(join(ROOT, f), 'utf8');
    assert.ok(p.includes('J.mergeLines(old, profitData,') && !p.includes('21/121') && p.includes('18/118'), f + ': journal from the one calculation; VAT text is 18/118'); }
});
