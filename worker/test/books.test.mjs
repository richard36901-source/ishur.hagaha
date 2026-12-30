// node --test worker/test/books.test.mjs — the "כספים" + "סיכום" tabs (22/12/2026).
// The rows are the lines of the one profit calculation: every month of the rows equals profitReport to the agora,
// no document and no id appears twice, a row with no document is marked, and days / weeks / months / quarters /
// years of the same rows add up to the all-time figures. All names here are made up.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { profitReport, eventCostRows } from '../profit.js';
import * as B from '../books.js';

const r2 = (n) => Math.round(n * 100) / 100;
function fixture() {
  const pay = (day, ref, sum, tok8, kind, more = {}) => ({ day, at: Date.parse(day + 'T09:30:00Z'), ref, source: 'grow', method: '', phone: '', name: 'בדיקה ' + tok8, desc: 'תיאור בדיקה · ' + tok8, sum, tok8, lines: [{ kind, ils: sum, estimated: false }], ...more });
  const entries = [
    pay('2026-10-20', '171234567', 99, 'dddd4444', 'addon'),                        /* a bit reference */
    pay('2026-11-03', '531000001', 449, 'aaaa1111', 'package'),
    pay('2026-11-03', '531000002', 1790, 'aaaa1111', 'hostess'),
    { day: '2026-11-12', ref: 'sheet:bbbb2222', source: 'sheet', grow_ref: '', phone: '', name: 'בדיקה בית', desc: 'בסיס', sum: 199, tok8: 'bbbb2222', lines: [{ kind: 'package', ils: 199, estimated: false }] },
    pay('2026-11-18', '531000003', 199.9, 'eeee5555', 'package'),
  ];
  const refunds = [{ token: 'aaaa1111-0000', tok8: 'aaaa1111', day: '2026-11-20', amount_ils: 134, credit_invoice_number: '1300', reason: 'בדיקה' }];
  const rec = (line, name, day, usd, vendor, ref, more = {}) => ({ line, name, day, usd, vendor, receipt: true, verified: true, source: 'receipt:' + ref, ...more });
  const costs = [
    { line: 'wa', name: 'WhatsApp · הערכה', day: '2026-10-20', usd: 2, verified: false, source: 'estimate' },
    { line: 'calls', name: 'Retell · שימוש', day: '2026-10-21', usd: 1.5, vendor: 'retell', verified: false, source: 'usage' },
    { line: 'wa', name: 'WhatsApp · Meta', day: '2026-11-03', usd: 12.5, verified: true, source: 'meta-pricing_analytics' },
    rec('calls', 'Retell · טעינת יתרה', '2026-11-23', 11, 'retell', 'R-1'), rec('calls', 'Retell · טעינת יתרה', '2026-11-23', 11, 'retell', 'R-2'),
    rec('calls', 'Retell · טעינת יתרה', '2026-11-24', 10, 'retell', 'R-F', { failed: true }),
    rec('fixed', 'Make · קרדיטים נוספים', '2026-11-13', 15.06, 'make', 'M-1'), rec('fixed', 'Make · קרדיטים נוספים', '2026-11-13', 8.1, 'make', 'M-2'),
    rec('fixed', 'Cloudflare · חשבון חודשי', '2026-11-02', 6.5, 'cloudflare', 'CF-1'),
    { line: 'fixed', name: 'Make', day: '2026-11-10', ils: 50, vendor: 'make', recurring: true, verified: false, source: 'fixed-list' },        /* gives way to the receipts */
    { line: 'fixed', name: 'Monday', day: '2026-11-10', ils: 259.2, vendor: 'monday', recurring: true, verified: false, source: 'fixed-list' },  /* shared whole */
    { line: 'fixed', name: 'SIM 4499', day: '2026-11-10', ils: 39.8, vendor: '', recurring: true, verified: false, source: 'fixed-list' },
    { line: 'ads', name: 'Meta ads', day: '2026-11-01', ils: 2777.6, verified: true, source: 'meta-insights:act_1' },
    { line: 'hostess', name: 'דיילות', day: '2026-11-28', ils: 600, tok8: 'cccc3333', verified: true, source: 'assignments' },
    ...eventCostRows([{ tok8: 'aaaa1111', id: 'x1', label: 'שליח', ils: 123.45, day: '2026-11-15' }], {}),
  ];
  const x = { today: '2026-11-30', entries, refunds, costs, fx: { '2026-10-01': 3.3, '2026-11-02': 3.2, '2026-11-10': 3.25, '2026-11-23': 3.199 }, actual: { 531000002: 3.11 }, share: { make: 0.91 },
    flags: { truncated: false, gaps: { '2026-10': [], '2026-11': [{ kind: 'invoice-without-payment', number: '1212', day: '2026-11-05', ils: 80 }] } },
    events: [{ tok8: 'aaaa1111', token: 'aaaa1111-0000', name: 'בדיקה אלף', date: '2026-12-01', invoice: '1301 · https://x.test/1301' }, { tok8: 'eeee5555', token: 'eeee5555-0000', name: 'בדיקה הא', date: '2026-12-09', invoice: '' }],
    tokOf: (e) => e.tok8 || '' };
  const rep = profitReport({ entries, refunds, costs, fx: x.fx, actual: x.actual, share: x.share, today: x.today, flags: x.flags });
  return { x, rep };
}
const ADS = { '2026-11': [{ day: '2026-11-04', id: 'c1', name: 'קמפיין א', ils: 1000 }, { day: '2026-11-05', id: 'c1', name: 'קמפיין א', ils: 1000.1 }, { day: '2026-11-05', id: 'c2', name: 'קמפיין ב', ils: 777 }] };

test('spread: the parts add up to the total to the agora, also with a negative weight (a refund)', () => {
  for (const [total, w] of [[68.49, [449, 1790, 199, 199.9, -134]], [15.1, [99]], [0.01, [1, 1, 1]], [100, [33.33, 33.33, 33.34]], [0, []]]) {
    const parts = B.spread(total, w);
    assert.equal(Math.round(parts.reduce((t, p) => t + Math.round(p * 100), 0)), Math.round(total * 100), JSON.stringify([total, w, parts]));
    assert.equal(parts.length, w.length);
  }
});

test('(a) every month of the rows equals the profit calculation to 0.00: income, VAT, each cost line, profit, shared', () => {
  const { x, rep } = fixture(), { rows } = B.buildRows(x, rep, { adsDaily: ADS });
  const tot = B.totals(rows);
  assert.deepEqual(B.compareToProfit(tot, rep), []);
  const nov = rep.months.find((m) => m.month === '2026-11');
  assert.ok(nov.revenue > 0 && nov.costs.calls > 0 && nov.costs.fixed > 0 && nov.costs.ads > 0 && nov.costs.hostess > 0 && nov.costs.event > 0 && nov.costs.fees > 0 && nov.shared_total > 0, 'the fixture really has every line');
  /* and the comparison is not blind: one agora off is seen */
  const bad = rows.map((r) => (r.id === 'vexp:R-1' ? { ...r, counted: r.counted - 0.01 } : r));
  assert.ok(B.compareToProfit(B.totals(bad), rep).some((d) => d.what === '2026-11 calls'));
});

test('(b) no document number and no id twice; a receipt that is partly shared is ONE row with two amounts', () => {
  const { x, rep } = fixture(), { rows } = B.buildRows(x, rep, { adsDaily: ADS }), c = B.checkRows(rows);
  assert.deepEqual(c.dup_docs, []); assert.deepEqual(c.dup_ids, []);
  const make = rows.filter((r) => r.doc === 'M-1');
  assert.equal(make.length, 1);
  assert.equal(make[0].cur, 'USD'); assert.equal(make[0].amt, -15.06); assert.equal(make[0].fx, 3.25);
  assert.equal(make[0].full, r2(make[0].counted + make[0].shared)); assert.equal(make[0].full, -r2(15.06 * 3.25));
  assert.equal(make[0].counted, -r2(15.06 * 3.25 * 0.91)); assert.ok(make[0].shared < 0);
  /* the two top-ups of the same day and sum stay two rows, each with its own receipt number */
  const tops = rows.filter((r) => r.cat === B.CAT.calls && r.day === '2026-11-23');
  assert.deepEqual(tops.map((r) => r.doc).sort(), ['R-1', 'R-2']); assert.ok(tops.every((r) => r.verified === B.V.yes && r.amt === -11 && r.fx === 3.199));
  assert.ok(!rows.some((r) => r.doc === 'R-F'), 'a failed charge is not money');
  /* a vendor that is shared whole: shown, tagged, not counted */
  const monday = rows.find((r) => r.desc === 'Monday');
  assert.equal(monday.type, B.T.shared); assert.equal(monday.counted, 0); assert.equal(monday.shared, -259.2); assert.equal(monday.is_counted, 'לא');
  /* the same id twice would be seen */
  assert.deepEqual(B.checkRows([...rows, { ...rows[0] }]).dup_ids, [rows[0].id]);
});

test('(b) two rows with no document on one day and one label (the same typed cost twice) are two rows with two ids; a document twice still stops', () => {
  const { x } = fixture();
  x.costs.push(...eventCostRows([{ tok8: 'aaaa1111', id: 'x2', label: 'שליח', ils: 50, day: '2026-11-15' }, { tok8: 'aaaa1111', id: 'x3', label: 'שליח', ils: 50, day: '2026-11-15' }], {}));
  const rep = profitReport({ entries: x.entries, refunds: x.refunds, costs: x.costs, fx: x.fx, actual: x.actual, share: x.share, today: x.today, flags: x.flags });
  const { rows } = B.buildRows(x, rep, {}), ev = rows.filter((r) => r.cat === 'עלויות אירוע');
  assert.equal(ev.length, 3); assert.equal(new Set(ev.map((r) => r.id)).size, 3);
  assert.deepEqual(B.checkRows(rows).dup_ids, []); assert.deepEqual(B.compareToProfit(B.totals(rows), rep), []);
  const twice = [...rows, { ...rows.find((r) => r.id === 'vexp:R-1') }];
  assert.deepEqual([B.checkRows(twice).dup_docs, B.checkRows(twice).dup_ids], [['R-1'], ['vexp:R-1']]);
});

test('(c) a row with no document number is marked, and the ₪ of such rows is added up', () => {
  const { x, rep } = fixture(), { rows } = B.buildRows(x, rep, {}), c = B.checkRows(rows);
  assert.deepEqual(c.no_doc_unmarked, []);
  for (const r of rows) assert.ok(r.doc || (r.verified && r.verified !== B.V.yes), r.id);
  assert.equal(rows.find((r) => r.cat === B.CAT.wa && r.day === '2026-11-03').verified, B.V.metered);
  assert.equal(rows.find((r) => r.cat === B.CAT.wa && r.day === '2026-10-20').verified, B.V.est);
  assert.equal(rows.find((r) => r.id === 'pay:sheet:bbbb2222').verified, B.V.hand);
  assert.ok(c.not_verified_counted_ils > 2777, 'the ad spend has no document, so it is in the total');
  assert.equal(B.checkRows([{ id: 'z', doc: '', verified: B.V.yes, counted: -5 }]).no_doc_unmarked.length, 1);
});

test('income rows: Morning number + Grow reference, VAT of the month spread to the agora, the fee as its own row, the refund as its own row', () => {
  const { x, rep } = fixture(), { rows, warnings } = B.buildRows(x, rep, { morningDocs: [{ number: '1305', type: 320, day: '2026-11-18', ils: 199.9 }, { number: '1299', type: 320, day: '2026-10-20', ils: 99 }] });
  const p1 = rows.find((r) => r.id === 'pay:531000001'), p2 = rows.find((r) => r.id === 'pay:531000002'), p3 = rows.find((r) => r.id === 'pay:531000003');
  assert.equal(p1.morning, '1301'); assert.equal(p1.doc, '1301'); assert.equal(p1.grow, '531000001'); assert.equal(p1.counted, 449); assert.equal(p1.time, '11:30');
  assert.equal(p2.morning, '', 'the event invoice is given to its package payment only'); assert.equal(p2.doc, '531000002'); assert.match(p2.note, /לא שויכה/);
  assert.equal(p3.morning, '1305', 'one payment and one document of that day and sum');
  const nov = rep.months.find((m) => m.month === '2026-11'), inc = rows.filter((r) => (r.type === B.T.in || r.type === B.T.refund) && r.day.startsWith('2026-11'));
  assert.equal(r2(inc.reduce((t, r) => t + r.vat, 0)), nov.vat);
  const ref = rows.find((r) => r.type === B.T.refund); assert.equal(ref.counted, -134); assert.equal(ref.doc, '1300'); assert.ok(ref.vat < 0);
  const fee = rows.find((r) => r.id === 'fee:531000002'); assert.equal(fee.counted, -3.11); assert.equal(fee.verified, B.V.metered); assert.equal(fee.doc, '');
  assert.equal(rows.find((r) => r.id === 'fee:531000001').verified, B.V.est);
  assert.ok(!rows.some((r) => r.id === 'fee:sheet:bbbb2222'), 'a payment that did not pass through Grow has no fee');
  /* the invoice with no payment: shown, flagged, not counted */
  const gap = rows.find((r) => r.doc === '1212'); assert.equal(gap.type, B.T.flag); assert.equal(gap.full, 80); assert.equal(gap.counted, 0);
  /* paid for hostesses, no hostess cost on that event */
  assert.deepEqual(warnings.hostess.map((h) => [h.tok8, h.paid_ils]), [['aaaa1111', 1790]]);
});

test('the Morning number is never a guess: two payments of the same day and sum get none', () => {
  const e = (ref, tok8) => ({ day: '2026-11-03', ref, source: 'grow', sum: 449, tok8, lines: [{ kind: 'package' }] }), a = e('1', 'aa'), b = e('2', 'bb'), c = e('3', 'aa');
  const docs = [{ number: '10', type: 320, day: '2026-11-03', ils: 449 }, { number: '11', type: 320, day: '2026-11-03', ils: 449 }];
  assert.equal(B.morningNumbers([a, b], { docs }).size, 0);
  assert.equal(B.morningNumbers([a], { docs }).size, 0, 'one payment, two documents that fit');
  assert.equal(B.morningNumbers([a], { docs: [docs[0]] }).get(a), '10');
  const m = B.morningNumbers([a, c, b], { evByTok: { aa: { invoice: '777 · https://x.test' } }, addonInv: { 2: '88' }, docs: [] });
  assert.equal(m.get(a), '777'); assert.equal(m.get(c), undefined, 'the second package payment of the same event does not take the same number'); assert.equal(m.get(b), '88');
  assert.equal(B.morningNumbers([a], { docs: [{ number: '12', type: 330, day: '2026-11-03', ils: 449 }] }).size, 0, 'a credit note is not an invoice');
});

test('ads: rows per day and campaign that add up to the month figure, with one visible difference row; a daily read that is far off is not used', () => {
  const { x, rep } = fixture(), { rows } = B.buildRows(x, rep, { adsDaily: ADS }), ads = rows.filter((r) => r.cat === B.CAT.ads);
  assert.equal(ads.length, 4); assert.equal(r2(-ads.reduce((t, r) => t + r.counted, 0)), 2777.6);
  const diff = ads.find((r) => r.id === 'ads:2026-11:diff'); assert.equal(diff.counted, -0.5);
  assert.equal(ads.find((r) => r.id === 'ads:2026-11-05:c2').event, 'קמפיין ב');
  const far = B.buildRows(x, rep, { adsDaily: { '2026-11': [{ day: '2026-11-04', id: 'c1', name: 'א', ils: 1000 }] } }).rows.filter((r) => r.cat === B.CAT.ads);
  assert.equal(far.length, 1); assert.equal(far[0].counted, -2777.6); assert.match(far[0].desc, /חודשי/);
  assert.deepEqual(B.compareToProfit(B.totals(B.buildRows(x, rep, {}).rows), rep), []);
});

test('flagged rows and cards (KV books:notes): shown with their amount, never counted; a flag whose document has arrived is dropped', () => {
  const { x, rep } = fixture();
  const notes = { flags: [{ id: 'retell-2', day: '2026-11-15', cat: 'שיחות · חיוב שני אפשרי', vendor: 'Retell', desc: 'חיוב שני אפשרי · ממתין לדף כרטיס', doc: 'TEST-0005', currency: 'USD', amount: 10, card: '0000', note: 'ממתין לדף כרטיס' },
    { id: 'gone', day: '2026-11-23', cat: 'שיחות', vendor: 'Retell', desc: 'כבר נקלט', doc: 'R-1', currency: 'USD', amount: 11 }], cards: { 'R-2': { last4: '0000', ils: 35.6 }, 'M-1': { last4: '1111' } } };
  const { rows } = B.buildRows(x, rep, { notes }), f = rows.find((r) => r.id === 'flag:retell-2');
  assert.equal(f.type, B.T.flag); assert.equal(f.counted, 0); assert.equal(f.amt, -10); assert.equal(f.full, -r2(10 * 3.25)); assert.equal(f.card, '0000'); assert.equal(f.is_counted, 'לא');
  assert.ok(!rows.some((r) => r.id === 'flag:gone'));
  assert.deepEqual(B.compareToProfit(B.totals(rows), rep), [], 'a flagged row does not move a number');
  assert.deepEqual(B.checkRows(rows).dup_docs, []);
  const r2row = rows.find((r) => r.doc === 'R-2'); assert.equal(r2row.card, '0000'); assert.equal(r2row.card_ils, 35.6); assert.equal(r2row.fx_diff, r2(35.6 - 11 * 3.199));
  assert.equal(rows.find((r) => r.doc === 'M-1').card, '1111'); assert.equal(rows.find((r) => r.doc === 'M-1').fx_diff, '');
  assert.equal(B.checkRows(rows).fx_diff_ils, r2(35.6 - r2(11 * 3.199)));
  assert.equal(B.cleanNotes({ flags: [{ id: 'a', day: '2026-11-01', amount: 5 }, { id: 'a', day: '2026-11-02', amount: 5 }] }).error, 'duplicate-flag-id');
  assert.equal(B.cleanNotes({ flags: [{ id: 'a', day: 'x', amount: 5 }] }).error, 'bad-flag');
  assert.deepEqual(B.cleanNotes({ cards: { D1: { last4: '4580-1234-0000-9194' } } }).cards, { D1: { last4: '9194' } }, 'only the last 4 digits of a card are ever kept');
});

test('calls: the charge is what is counted; the metered usage of a month with top-ups is its own line and moves nothing', () => {
  const { x, rep } = fixture(), usage = { retell: { '2026-11-05': 4, '2026-11-20': 2.5, '2026-10-21': 1.5 }, telnyx: { '2026-11-06': 0.5 } };
  const { rows } = B.buildRows(x, rep, { usage }), info = rows.filter((r) => r.type === B.T.info);
  assert.deepEqual(info.map((r) => r.id).sort(), ['usage:retell:2026-11', 'usage:telnyx:2026-11'], 'October has no top-up: its usage rows are the counted ones already');
  assert.equal(info.find((r) => r.id === 'usage:retell:2026-11').amt, -6.5); assert.ok(info.every((r) => r.counted === 0 && r.is_counted === 'לא'));
  assert.deepEqual(B.compareToProfit(B.totals(rows), rep), []);
  assert.equal(rows.find((r) => r.cat === B.CAT.calls && r.day === '2026-10-21').basis, 'שימוש');
});

test('(d) days, weeks, months, quarters and years of the same rows add up to the all-time figures; the summary formulas are one rule per row', () => {
  const { x, rep } = fixture(), { rows, warnings } = B.buildRows(x, rep, { adsDaily: ADS }), s = B.summaryMatrix(rows, { today: x.today, warnings });
  assert.deepEqual(B.checkAdditive(rows, s.where), []);
  const all = B.rangeSums(rows, s.where.all.from, s.where.all.to);
  assert.equal(all[0], rep.total.revenue); assert.equal(all[15 - 3], rep.total.profit); assert.equal(all[14 - 3], rep.total.costs);
  /* a row dated outside every listed day would break it, and is seen */
  const stray = [...rows, { ...rows.find((r) => r.type === B.T.out), id: 'stray', day: '2026-11-29' }];
  assert.ok(B.checkAdditive(stray, s.where).some((d) => /days/.test(d.what)));
  /* every data row of the tab carries the same formulas, only the row number differs */
  const f5 = B.sumRowFormulas(5), f9 = B.sumRowFormulas(9);
  assert.deepEqual(f9, f5.map((f) => f.replace(/\$B5/g, '$B9').replace(/\$C5/g, '$C9').replace(/([A-Z])5\b/g, '$19')));
  for (const w of [...s.where.months, ...s.where.weeks, ...s.where.days, ...s.where.periods]) assert.deepEqual(s.matrix[w.row - 1].slice(3).map((c) => c.f), B.sumRowFormulas(w.row), 'row ' + w.row);
  assert.equal(s.matrix[s.where.periods.find((p) => p.label === 'השבוע').row - 1][1].f, '=TODAY()-WEEKDAY(TODAY())+1');
  assert.deepEqual(s.where.months.map((m) => m.month), ['2026-09', '2026-10', '2026-11']);
  assert.equal(s.where.weeks[0].from, '2026-08-30', 'the week of 01/09/2026 starts on Sunday 30/08');
  assert.ok(s.matrix.some((r) => /אירועים עם דיילות בלי עלות דיילת רשומה: 1 · שולם ₪1790/.test(String(r[0]))), 'the hostess warning is on the tab');
});

test('the evaluated summary cells are held against the profit calculation: equal passes, one agora off is named', () => {
  const { x, rep } = fixture(), { rows } = B.buildRows(x, rep, { adsDaily: ADS }), s = B.summaryMatrix(rows, { today: x.today });
  /* what Google would return for the tab: every block row evaluated by the same rule */
  const values = s.matrix.map((r) => r.map(B.plainCell));
  const put = (row, from, to) => { values[row - 1].splice(3, 15, ...B.rangeSums(rows, from, to)); };
  for (const k of ['months', 'quarters', 'years', 'weeks', 'days']) {
    for (const w of s.where[k]) put(w.row, w.from, w.to);
    const t = s.where.totals[k]; for (let c = 3; c < 18; c++) values[t - 1][c] = r2(s.where[k].reduce((sum, w) => sum + values[w.row - 1][c], 0));
  }
  put(s.where.totals.all, s.where.all.from, s.where.all.to);
  for (const c of s.where.checks) { values[c.row - 1][3] = 0; values[c.row - 1][4] = 0; values[c.row - 1][5] = 0; }
  assert.deepEqual(B.compareSheet(values, s.where, rep), []);
  const nov = s.where.months.find((m) => m.month === '2026-11');
  values[nov.row - 1][15] += 0.01;
  assert.deepEqual(B.compareSheet(values, s.where, rep).map((d) => d.what), ['2026-11 profit']);
  values[nov.row - 1][15] = '#NAME?';
  assert.ok(B.compareSheet(values, s.where, rep).some((d) => d.what === '2026-11 profit' && d.sheet === 'NaN'), 'a formula error is a difference, not a pass');
});

test('cells: text is always text (a name can never become a formula), a date is a date, money keeps two decimals', () => {
  assert.deepEqual(B.apiCell('=IMPORTXML("x")').userEnteredValue, { stringValue: '=IMPORTXML("x")' });
  assert.deepEqual(B.apiCell({ d: '2026-11-03' }).userEnteredValue, { numberValue: 46329 }); assert.equal(B.serialDay(46329), '2026-11-03');
  assert.equal(B.apiCell(-12.5).userEnteredFormat.numberFormat.pattern, '#,##0.00');
  assert.deepEqual(B.apiCell({ f: '=A1' }).userEnteredValue, { formulaValue: '=A1' });
  const { x, rep } = fixture(), { rows } = B.buildRows(x, rep, {}), m = B.rowsMatrix(rows, { at: 'now' });
  assert.equal(m[2].length, B.HEADER.length); assert.equal(m[2][B.COL.counted], 'נספר ברווח ₪');
  assert.equal(m.length, 3 + rows.length + 1 + 6);
  assert.ok(m.slice(3, 3 + rows.length).every((r) => r.length === B.HEADER.length));
  assert.match(m[3 + rows.length + 4][B.COL.counted].f, /^=ROUND\(SUM\(N4:N\d+\)-SUM\(P4:P\d+\),2\)$/, 'the bottom line under the rows');
  const req = B.tabRequests(7, m, { frozen: 3, cols: B.HEADER.length });
  assert.equal(req.length, 3); assert.deepEqual(req[1].updateCells.range, { sheetId: 7 }); assert.equal(req[2].updateCells.rows.length, m.length);
});

/* ── through the real Worker ── */
import worker from '../index.js';
const TOK = 'f00dbeef-0000-4000-8000-0000000000aa';
function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
const ilDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(t));
const dayAgo = (n) => ilDay(Date.now() - n * 864e5);
let realFetch, sheet;
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url), J = (o) => new Response(JSON.stringify(o));
    if (u === 'https://hook.test/status') { const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = '=HYPERLINK("x")'; ev[3] = '972500000001'; ev[5] = 'חתונה'; ev[6] = dayAgo(-20); ev[7] = 'כן'; ev[8] = '449'; ev[25] = dayAgo(6) + ' 10:00'; ev[34] = '=HYPERLINK("x")'; ev[31] = 'premium'; return J({ events: { values: [ev] }, guests: { values: [] } }); }
    if (/boi\.gov\.il/.test(u)) return new Response('SERIES,TIME_PERIOD,OBS_VALUE\nx,2026-09-01,3.4\nx,2026-12-01,3.28');
    if (u === 'https://hook.test/brain') {
      const b = JSON.parse(init.body); sheet.calls.push(b);
      if (!b.method) { if (/\/values\//.test(b.url)) return J({ values: sheet.values || [] }); return J({ sheets: sheet.tabs.map((t, i) => ({ properties: { sheetId: 100 + i, title: t } })) }); }
      const p = JSON.parse(b.payload);
      if (p.requests[0].addSheet) { const replies = p.requests.map((r) => { sheet.tabs.push(r.addSheet.properties.title); return { addSheet: { properties: { sheetId: 99 + sheet.tabs.length, title: r.addSheet.properties.title } } }; }); return J({ replies }); }
      sheet.written = p.requests; return J({ replies: p.requests.map(() => ({})) });
    }
    return J({});
  };
});
after(() => { globalThis.fetch = realFetch; });
function envOf(more = {}) {
  const d5 = dayAgo(5), month = d5.slice(0, 7);
  const payRow = (ref, sum, desc, name) => ({ kind: 'pay', ts: Date.parse(d5 + 'T09:00:00Z'), token: TOK, data: { ipn: { paymentSum: String(sum), paymentDesc: desc, asmachta: ref, fullName: name, payerPhone: '0500000001' } } });
  return { ADMIN_KEY: 'k', HOOK_STATUS: 'https://hook.test/status', ...more,
    RATE: kv({ ...Object.fromEntries(Array.from({ length: 130 }, (_, i) => ['payday:' + dayAgo(i + 2), '[]'])),
      ['payday:' + d5]: JSON.stringify([payRow('531999001', 449, '300 מוזמנים פרמיום · f00dbeef', 'בדיקה ראשונה'), payRow('531999002', 150, 'תוספת 100 מוזמנים · f00dbeef', '=HYPERLINK("x")')]),
      ['vexp:' + month]: JSON.stringify([{ ref: 'T-100', day: d5, vendor: 'retell', amount: 11, currency: 'USD', desc: 'top-up', source: 'test' }, { ref: 'T-101', day: d5, vendor: 'retell', amount: 11, currency: 'USD', desc: 'top-up', source: 'test' }, { ref: 'T-200', day: d5, vendor: 'make', amount: 20, currency: 'USD', desc: 'Extra credits', source: 'test' }]),
      ['shircost:' + d5]: '250', ['invoice:' + TOK + ':531999002']: JSON.stringify({ number: '2002', url: 'https://x.test' }) }) };
}
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const call = (e, body, key = 'k') => worker.fetch(new Request('https://go.ishur.io/api/books', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key, ...body }) }), e, ctx);

test('through the Worker: /api/books is admin-only; its preview equals /api/ops/profit of the same data and writes nothing', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 30/12 clock pin: envOf() seeds 130 read days back from today, the calculation starts on the fixed 2026-09-01; from 11/01/2027 the days no longer covered it */
  sheet = { calls: [], tabs: ['אירועים'] };
  const e = envOf({ BRAIN_HOOK: 'https://hook.test/brain' });
  assert.equal((await call(e, { action: 'preview' }, 'wrong')).status, 403);
  const before0 = new Set(e.RATE.m.keys());
  const p = await (await call(e, { action: 'preview', tabs: true })).json();
  assert.equal(p.ok, true, JSON.stringify([p.diffs, p.additive, p.checks]).slice(0, 600));
  assert.deepEqual([p.diffs, p.additive, p.checks.dup_docs, p.checks.dup_ids, p.checks.no_doc_unmarked], [[], [], [], [], []]);
  assert.equal(sheet.calls.length, 0, 'a preview never talks to the sheet');
  const profit = await worker.fetch(new Request('https://go.ishur.io/api/ops/profit?fresh=1', { headers: { 'X-Admin-Key': 'k' } }), e, ctx).then((r) => r.json());
  assert.equal(profit.total.revenue, 599); assert.equal(p.total.revenue, 599);
  for (const m of profit.months) { const b = p.months.find((y) => y.month === m.month) || { revenue: 0, profit: 0, costs: { total: 0 } }; assert.deepEqual([b.revenue, b.costs.total, b.profit], [m.revenue, m.costs.total, m.profit], m.month); }
  assert.equal(p.total.profit, profit.total.profit);
  /* the calls rows carry the receipt number (the gap that was fixed), the add-on its own Morning number, the usage its own line */
  assert.deepEqual(p.rows.filter((r) => r.cat === 'שיחות').map((r) => r.doc).sort(), ['T-100', 'T-101']);
  assert.ok(profit.months.some((m) => m.lines.some((l) => l.line === 'calls' && l.source === 'receipt:T-100')));
  assert.equal(p.rows.find((r) => r.id === 'pay:531999002').morning, '2002'); assert.equal(p.rows.find((r) => r.id === 'pay:531999001').grow, '531999001');
  assert.equal(p.rows.find((r) => r.id.startsWith('usage:retell')).amt, -2.5);
  const make = p.rows.filter((r) => r.doc === 'T-200'); assert.equal(make.length, 1); assert.ok(make[0].counted < 0 && make[0].shared < 0);
  assert.ok(Array.isArray(p.tabs.rows) && Array.isArray(p.tabs.summary) && typeof p.tabs.summary[4][3] === 'string' && p.tabs.summary[4][3].startsWith('=ROUND(SUMIFS('));
  const fresh = [...e.RATE.m.keys()].filter((k) => !before0.has(k));
  assert.ok(!fresh.some((k) => /^(books:|cfg:|vexp:|payday|invoice:|evextra)/.test(k)), 'only the caches of the reads: ' + fresh.join(' '));
});

test('through the Worker: write needs the confirm word and a sheet; it creates its two tabs once, rewrites them whole, and never writes over a tab it did not create', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 30/12 clock pin: envOf() seeds 130 read days back from today, the calculation starts on the fixed 2026-09-01; from 11/01/2027 the days no longer covered it */
  sheet = { calls: [], tabs: ['אירועים'] };
  const noHook = envOf();
  assert.deepEqual(await (await call(noHook, { action: 'write' })).json(), { ok: false, error: 'confirm-required', confirm: 'books' });
  assert.equal((await (await call(noHook, { action: 'write', confirm: 'books' })).json()).error, 'no-sheet-hook');
  const e = envOf({ BRAIN_HOOK: 'https://hook.test/brain' });
  const w = await (await call(e, { action: 'write', confirm: 'books' })).json();
  assert.equal(w.ok, true, JSON.stringify(w).slice(0, 400));
  assert.deepEqual(sheet.tabs, ['אירועים', 'כספים', 'סיכום']);
  assert.equal(sheet.written.length, 6, 'one batch: size, clear and cells for each of the two tabs');
  const cells = sheet.written[2].updateCells.rows, flat = cells.flatMap((r) => r.values);
  assert.equal(cells.length >= 3 + w.rows, true);
  assert.ok(flat.some((c) => c.userEnteredValue && c.userEnteredValue.stringValue === '=HYPERLINK("x")'), 'the client name is written as text');
  assert.ok(!flat.some((c) => c.userEnteredValue && c.userEnteredValue.formulaValue && /HYPERLINK/.test(c.userEnteredValue.formulaValue)));
  assert.deepEqual(JSON.parse(e.RATE.m.get('books:sids')), { rows: 101, summary: 102 });
  /* a second write: no new tab, the same rows (nothing is appended) */
  const n = sheet.written[2].updateCells.rows.length; await call(e, { action: 'write', confirm: 'books' });
  assert.deepEqual(sheet.tabs, ['אירועים', 'כספים', 'סיכום']); assert.equal(sheet.written[2].updateCells.rows.length, n);
  /* a sheet that already has a tab of that name, not ours */
  sheet = { calls: [], tabs: ['אירועים', 'סיכום'] };
  const other = envOf({ BRAIN_HOOK: 'https://hook.test/brain' });
  const refused = await (await call(other, { action: 'write', confirm: 'books' })).json();
  assert.deepEqual([refused.ok, refused.error, refused.tab], [false, 'tab-exists-not-ours', 'סיכום']); assert.equal(sheet.written, undefined);
});

test('through the Worker: the automatic write is off until switched on; a money change marks the tab; verify reads the summary back', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 30/12 clock pin: envOf() seeds 130 read days back from today, the calculation starts on the fixed 2026-09-01; from 11/01/2027 the days no longer covered it */
  sheet = { calls: [], tabs: [] };
  const e = envOf({ BRAIN_HOOK: 'https://hook.test/brain' });
  const st = await (await call(e, { action: 'status' })).json();
  assert.deepEqual([st.ok, st.on, st.dirty], [true, false, false]);
  assert.deepEqual(await B.booksTick(e, {}, { force: true }), { idle: 'off' }); assert.equal(sheet.calls.length, 0);
  assert.equal((await (await call(e, { action: 'on' })).json()).on, true);
  assert.deepEqual(await B.booksTick(e, {}), { idle: 'clean' });
  await (await call(e, { action: 'notes-set', notes: { flags: [{ id: 't1', day: dayAgo(5), cat: 'בדיקה', vendor: 'ספק בדיקה', desc: 'שורה מסומנת', doc: 'TEST-1', currency: 'ILS', amount: 63.72, note: 'ממתין להחלטה' }], cards: { 'T-100': { last4: '0000' } } } })).json();
  assert.equal((await (await call(e, { action: 'status' })).json()).dirty, true);
  const p = await (await call(e, { action: 'preview' })).json();
  const f = p.rows.find((r) => r.id === 'flag:t1'); assert.deepEqual([f.type, f.full, f.counted], ['מסומן', -63.72, 0]); assert.equal(p.rows.find((r) => r.doc === 'T-100').card, '0000'); assert.equal(p.ok, true);
  /* the sheet answers with wrong numbers → verify names them; nothing is "passed" on an empty read */
  sheet.values = []; const v = await (await call(e, { action: 'verify' })).json();
  assert.equal(v.ok, false); assert.ok(v.diffs.length > 0);
  assert.ok(v.diffs.some((d) => /^bottom line of the rows tab · profit$/.test(d.what)), 'the bottom line under the rows is read back too');
});
