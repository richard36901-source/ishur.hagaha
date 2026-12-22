// node --test worker/test/overview-profit.test.mjs — 05/12/2026 (Richard): the events table of the overview screen by
// profitability (a % column, bands, sorting, the "why" cards) and the growth chart by hour / day / week / month.
// The arithmetic is the marked block of next/admin.html, loaded here as it is; the hour of a lead is worker/traffic.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ilHour, hoursOf, recordHit, trafficReport } from '../traffic.js';
import { eventLine } from '../profit.js';

const html = fs.readFileSync(new URL('../../next/admin.html', import.meta.url), 'utf8');
const P = new Function(html.split('/*PROFIT*/')[1].split('/*END-PROFIT*/')[0] + '; return IshurProfit;')();
const ev = (o) => ({ name: 'אירוע', date: '2026-11-01', plan: 'premium', tier: '300', sum: 449, guests: 300, confirmed: 0, seats: 0, pending: 0, need_call: 0, ...o });
/* 22/12 (Richard): the page no longer calculates a profit. A row gets the server's line of its event, so the fixtures build
   that line with the real worker/profit.js eventLine from the same (paid, cost of messages and calls) pairs as before. */
const row = (e, cost, o) => P.rowOf(e, eventLine({ revenue: e.sum, msgs_cost: cost, calls_cost: 0, fee: 0, hostess_pay: 0, extra_cost: 0 }), o);

test('bands: one constant, in falling order, and every edge lands on the band that names it', () => {
  assert.deepEqual(P.BANDS.map(b => b.k), ['top', 'ok', 'low', 'weak', 'loss']);
  assert.deepEqual(P.BANDS.map(b => b.min), [85, 70, 40, 0, -Infinity]);
  for (const [pct, k] of [[100, 'top'], [85, 'top'], [84.9, 'ok'], [70, 'ok'], [69.9, 'low'], [40, 'low'], [39.9, 'weak'], [0, 'weak'], [-0.1, 'loss'], [-300, 'loss']]) assert.equal(P.bandOf(pct).k, k, String(pct));
  assert.equal(P.bandOf(null), null); assert.equal(P.bandOf(NaN), null);
  for (const b of P.BANDS) assert.ok(html.includes('pf-' + b.k + ' td.pf-pct b{'), 'the page tints the number for ' + b.k);
  assert.ok(!/tr\.pf-\w+ td\{/.test(html), 'no band paints a whole row (Richard 05/12)');
});
test('a row: profit and % are the server line of the event; no % when cancelled with a known refund, when nothing was paid, or before the lines arrive', () => {
  const r = row(ev({ sum: 400 }), 100, { done: true });
  assert.equal(r.profit, 238.98, '400 − VAT 61.02 − 100'); assert.equal(r.pct, 70.5, '238.98 of the 338.98 without VAT'); assert.equal(r.band, 'ok'); assert.equal(r.vat, 61.02); assert.equal(r.net, 338.98); assert.equal(r.cost, 100); assert.equal(r.sum, 400); assert.equal(r.tierN, 300); assert.equal(r.done, true);
  assert.equal(row(ev({ sum: 300 }), 31.4).pct, 87.6);
  assert.equal(row(ev({ sum: 100 }), 150).band, 'loss');
  assert.equal(row(ev({ sum: 0 }), 10).pct, null);
  assert.equal(row(ev({ cancelled: true }), 10, { refunded: true }).pct, null);
  assert.notEqual(row(ev({ cancelled: true }), 10).pct, null, 'Richard 05/12: a cancelled event still counts as long as no refund is known');
  assert.equal(row(ev({ cancelled: true, sum: 400 }), 100).pct, 70.5);
  assert.equal(row(ev({}), 0, { costKnown: false }).pct, null, 'a row whose cost is not loaded yet must not read 100%');
  assert.equal(row(ev({}), 0, { costKnown: false }).band, '');
});
test('sorting: numbers as numbers, dates as dates, Hebrew by the Hebrew alphabet; empty last both ways; the input is not touched', () => {
  const rows = [row(ev({ name: 'תמר', sum: 1000, date: '2026-12-01' }), 100), row(ev({ name: 'אבי', sum: 99, date: '2027-01-15' }), 0),
    row(ev({ name: 'גל', sum: 0, date: '' }), 5), row(ev({ name: 'בני', sum: 250, date: '2026-02-03' }), 300)];
  const names = (k, d) => P.sortRows(rows, k, d).map(r => r.name).join(',');
  assert.equal(names('sum', 'asc'), 'גל,אבי,בני,תמר', '99 before 250 before 1000: not text order');
  assert.equal(names('sum', 'desc'), 'תמר,בני,אבי,גל');
  assert.equal(names('name', 'asc'), 'אבי,בני,גל,תמר'); assert.equal(names('name', 'desc'), 'תמר,גל,בני,אבי');
  assert.equal(names('date', 'asc'), 'בני,תמר,אבי,גל', 'the row with no date is last'); assert.equal(names('date', 'desc'), 'אבי,תמר,בני,גל', 'and last again when reversed');
  assert.equal(names('pct', 'asc'), 'בני,תמר,אבי,גל', 'no % is last'); assert.equal(names('pct', 'desc'), 'אבי,תמר,בני,גל');
  assert.equal(rows.map(r => r.name).join(','), 'תמר,אבי,גל,בני');
  const tie = [row(ev({ name: 'א', guests: 5 }), 0), row(ev({ name: 'ב', guests: 5 }), 0)];
  assert.equal(P.sortRows(tie, 'guests', 'desc').map(r => r.name).join(''), 'אב', 'equal rows keep their order');
});
test('the strip: average, median, totals and a count per band over the rows that have a %', () => {
  const rows = [row(ev({ name: 'א', sum: 1000 }), 100, { done: true }), row(ev({ name: 'ב', sum: 200 }), 100, { done: true }),
    row(ev({ name: 'ג', sum: 100 }), 150, { done: true }), row(ev({ name: 'ד', cancelled: true }), 20, { refunded: true }), row(ev({ name: 'ה', sum: 500 }), 0)];
  const s = P.summary(rows);
  assert.equal(s.n, 4); assert.equal(s.skipped, 1);
  assert.equal(s.rev, 1800); assert.equal(s.cost, 350); assert.equal(s.profit, 1175.43, '747.46 + 69.49 − 65.25 + 423.73'); assert.equal(s.net, 1525.43);
  assert.equal(s.avg, 38.1, '(88.2 + 41 − 77 + 100) / 4 = 38.05'); assert.equal(s.median, 64.6); assert.equal(s.total, 77.1, '1175.43 of 1525.43');
  assert.deepEqual(s.bands, { top: 2, ok: 0, low: 1, weak: 0, loss: 1 });
  assert.equal(s.fromDone, true); assert.equal(s.best.name, 'א', 'ה has 100% but has not taken place: it is not the most profitable'); assert.equal(s.worst.name, 'ג');
  const open = P.summary([row(ev({ name: 'א', sum: 1000 }), 100), row(ev({ name: 'ב', sum: 200 }), 100)]);
  assert.equal(open.fromDone, false); assert.equal(open.best.name, 'א'); assert.equal(open.worst.name, 'ב');
  assert.equal(s.noCost, 1);
  const free = P.summary([row(ev({ name: 'ישן', sum: 300 }), 0, { done: true }), row(ev({ name: 'א', sum: 1000 }), 100, { done: true }), row(ev({ name: 'ג', sum: 100 }), 150, { done: true })]);
  assert.equal(free.best.name, 'א', 'a finished event with no recorded cost shows 100% but is not "most profitable"'); assert.equal(free.worst.name, 'ג'); assert.equal(free.noCost, 1);
  const allFree = P.summary([row(ev({ name: 'א' }), 0, { done: true }), row(ev({ name: 'ב' }), 0, { done: true })]); assert.equal(allFree.best, null); assert.equal(allFree.noCost, 2);
  const none = P.summary([row(ev({ cancelled: true }), 1, { refunded: true })]); assert.equal(none.n, 0); assert.equal(none.avg, null); assert.equal(none.best, null);
  assert.equal(P.summary([row(ev({}), 10, { done: true })]).best, null, 'one event: nothing to compare');
  assert.equal(P.median([3, 1, 2]), 2); assert.equal(P.median([4, 1, 3, 2]), 2.5); assert.equal(P.median([]), null);
});
test('why: the line is built only from the row\'s numbers and the medians of the rows shown', () => {
  const med = { share: 10, cpg: 0.2, rpg: 1.5 };
  const over = P.whyLine(row(ev({ sum: 449, guests: 412, tier: '300' }), 220, { done: true }), med, 'worst');
  assert.match(over, /שולם ₪449, ההודעות והשיחות עלו ₪220 \(49% מהתשלום, החציון 10%\)\./);
  assert.match(over, /ברשימה 412 אורחים על חבילה של 300\./); assert.match(over, /חבילה: premium 300\.$/);
  const dear = P.whyLine(row(ev({ sum: 449, guests: 300 }), 150, { done: true }), med, 'worst');
  assert.match(dear, /עלות לאורח ₪0\.5, מעל החציון ₪0\.2\./);
  const cheapPay = P.whyLine(row(ev({ sum: 200, guests: 300 }), 60, { done: true }), med, 'worst');
  assert.match(cheapPay, /תשלום לאורח ₪0\.67, מתחת לחציון ₪1\.5\./);
  const best = P.whyLine(row(ev({ sum: 449, guests: 300 }), 30, { done: true }), med, 'best');
  assert.match(best, /עלות לאורח ₪0\.1, מתחת לחציון ₪0\.2\./); assert.doesNotMatch(best, /עוד לא התקיים/);
  assert.match(P.whyLine(row(ev({ sum: 449 }), 0, { done: true }), med, 'best'), /לא נרשמה עלות לאירוע הזה, אז האחוז לא מלמד על הרווח\./);
  assert.match(P.whyLine(row(ev({ guests: 0 }), 20, { done: true }), med, 'worst'), /אין רשימת אורחים/);
  assert.match(P.whyLine(row(ev({}), 20), med, 'best'), /האירוע עוד לא התקיים, העלות עוד תגדל\.$/);
  const plain = P.whyLine(row(ev({ sum: 300, guests: 200, plan: '', tier: '' }), 40, { done: true }), {}, 'worst');
  assert.equal(plain, 'שולם ₪300, ההודעות והשיחות עלו ₪40 (13.3% מהתשלום). 200 אורחים: עלות לאורח ₪0.2, תשלום לאורח ₪1.5.');
  for (const s of [over, dear, cheapPay, best, plain]) assert.doesNotMatch(s, /דיילות|קמפיין|מודעות/, 'no reason the page has no number for');
});
test('chart by day: the last 30 days, one bucket a day, ending today', () => {
  const b = P.rangeBuckets('day', '2026-03-02');
  assert.equal(b.length, 30); assert.deepEqual([b[0].from, b[0].to], ['2026-02-01', '2026-02-01']); assert.equal(b[29].from, '2026-03-02');
  assert.equal(b[28].label, '01/03'); assert.equal(b[27].label, '28/02', 'February of a plain year has 28 days'); assert.match(b[29].title, /עד עכשיו/);
  assert.equal(new Set(b.map(x => x.from)).size, 30);
});
test('chart by month: the last 12 calendar months across the new year, the current one cut at today', () => {
  const b = P.rangeBuckets('month', '2027-02-10');
  assert.equal(b.length, 12); assert.deepEqual([b[0].from, b[0].to], ['2026-03-01', '2026-03-31']);
  assert.deepEqual([b[9].from, b[9].to, b[9].label], ['2026-12-01', '2026-12-31', '12/26']); assert.deepEqual([b[10].from, b[10].to], ['2027-01-01', '2027-01-31']);
  assert.deepEqual([b[11].from, b[11].to], ['2027-02-01', '2027-02-10']); assert.match(b[11].title, /חודש 02\/2027 \(עד היום\)/);
  assert.equal(P.rangeBuckets('month', '2028-03-01')[10].to, '2028-02-29', 'a leap February');
  for (let i = 1; i < 12; i++) assert.equal(P.addDays(b[i - 1].to, 1), b[i].from, 'no gap and no overlap');
});
test('lead coverage: a bucket before the counter\'s first day has no data, the one it starts in is partial', () => {
  assert.equal(P.coverage({ from: '2026-08-01', to: '2026-08-31' }, '2026-09-07'), 'none');
  assert.equal(P.coverage({ from: '2026-09-01', to: '2026-09-30' }, '2026-09-07'), 'part');
  assert.equal(P.coverage({ from: '2026-10-01', to: '2026-10-31' }, '2026-09-07'), 'all');
  assert.equal(P.coverage({ from: '2026-10-01', to: '2026-10-31' }, ''), 'none');
});
test('the hour is Israel\'s, in winter (UTC+2) and in summer (UTC+3), for ms, seconds and ISO text', () => {
  const winter = Date.parse('2026-12-05T21:30:00Z'), summer = Date.parse('2026-07-05T21:30:00Z');
  assert.equal(P.ilHour(winter), 23); assert.equal(P.ilHour(summer), 0, '21:30 UTC in July is 00:30 the next day in Israel');
  assert.equal(P.ilHour(winter / 1000), 23); assert.equal(P.ilHour('2026-12-05T08:05:00.000Z'), 10);
  assert.equal(P.ilHour(null), null); assert.equal(P.ilHour(''), null); assert.equal(P.ilHour('nope'), null);
  assert.equal(ilHour(new Date(winter)), 23); assert.equal(ilHour(new Date(summer)), 0, 'the worker agrees with the page');
});
test('chart by hour: 24 buckets; only what is in the range counts; a payment with no moment is left out and counted', () => {
  const lead_h = new Array(24).fill(0); lead_h[9] = 2; lead_h[22] = 1;
  const o = P.hourBuckets({ from: '2026-12-01', to: '2026-12-05',
    pays: [{ day: '2026-12-05', at: Date.parse('2026-12-05T08:05:00Z'), sum: 449 }, { day: '2026-12-04', at: '2026-12-04T08:59:00Z', sum: 99.4 }, { day: '2026-12-03', at: null, sum: 300 },
      { day: '2026-11-30', at: Date.parse('2026-11-30T08:00:00Z'), sum: 1000 }, { day: '2026-12-02', at: Date.parse('2026-12-02T22:10:00Z'), sum: 50 }],
    leadDays: [{ date: '2026-12-05', lead: 3, lead_h }, { date: '2026-12-04', lead: 7 }, { date: '2026-11-20', lead: 1, lead_h }] });
  assert.equal(o.buckets.length, 24); assert.deepEqual(o.buckets.map(b => b.label).slice(0, 3), ['00', '01', '02']); assert.equal(o.buckets[23].label, '23');
  assert.equal(o.buckets[10].v.rev, 548); assert.match(o.buckets[10].title, /שעה 10:00–10:59 · 2 תשלומים/);
  assert.equal(o.buckets[0].v.rev, 50, '22:10 UTC is 00:10 in Israel');
  assert.equal(o.pays, 3); assert.equal(o.noTime, 1);
  assert.equal(o.buckets[9].v.leads, 2); assert.equal(o.buckets[22].v.leads, 1); assert.equal(o.leads, 3, 'the day without hours adds nothing, and is not spread over the day');
  assert.equal(o.leadFrom, '2026-12-05');
  const empty = P.hourBuckets({ from: '2026-12-01', to: '2026-12-05' }); assert.equal(empty.leads, 0); assert.equal(empty.leadFrom, ''); assert.equal(empty.buckets.length, 24);
});
test('the page: the new column and every old one are there, the week chart code is untouched, the choice is remembered', () => {
  const head = html.split('<table id="tbl">')[1].split('</thead>')[0];
  const cols = [...head.matchAll(/<th[^>]*>(?:<button[^>]*>)?([^<]+)/g)].map(m => m[1]);
  assert.deepEqual(cols, ['אירוע', 'תאריך', 'חבילה', '₪', 'עלות ₪', 'רווח ₪', 'רווח %', 'חשבונית', 'קובץ', 'אורחים', 'אישרו', 'סועדים', 'ממתינים', 'לשיחה', 'משוב']);
  assert.equal((head.match(/class="ic-go pf-sort"/g) || []).length, 14, 'every column but the feedback button sorts');
  assert.ok(html.includes("aria: 'הכנסות, פרסום ורווח לפי שבוע', line: { k: 'leads', label: 'לידים' }"), 'the week chart is the call it was');
  assert.match(html, /name="gmode" value="week" checked/);
  assert.doesNotMatch(html.split('/*PROFIT*/')[1].split('function renderOps()')[0], /05\.12\.26/, 'no start date is written into the page: it comes from the data');
  for (const v of ['hour', 'day', 'week', 'month']) assert.ok(html.includes(`name="gmode" value="${v}"`), v);
  assert.ok(html.includes("localStorage.setItem('ishur_gchart'") && html.includes("localStorage.getItem('ishur_gchart')"));
  assert.doesNotMatch(html, /requestFullscreen/);
});

/* ── the worker: a lead's hour is kept on its own key and comes back per day ── */
function kv() { const m = new Map(), meta = new Map(); return { m, meta,
  get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, ...(meta.has(name) ? { metadata: meta.get(name) } : {}) })), list_complete: true }) }; }
test('hoursOf: 24 counts from the keys that carry an hour; null when none does', () => {
  assert.equal(hoursOf([{ name: 'a' }, { name: 'b', metadata: null }]), null); assert.equal(hoursOf([]), null);
  const h = hoursOf([{ name: 'a', metadata: { h: 9 } }, { name: 'b', metadata: { h: 9 } }, { name: 'c', metadata: { h: 23 } }, { name: 'd' }, { name: 'e', metadata: { h: 24 } }, { name: 'f', metadata: { h: 'x' } }]);
  assert.equal(h.length, 24); assert.equal(h[9], 2); assert.equal(h[23], 1); assert.equal(h.reduce((a, b) => a + b, 0), 3);
});
test('a lead step is stored with the Israel hour, and the report gives lead_h only for days that have it', async () => {
  const RATE = kv(), env = { RATE };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  const yday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() - 86400e3));
  assert.deepEqual(await recordHit(env, { vid: 'v1', path: '/', kind: 'lead' }), { ok: true });
  await recordHit(env, { vid: 'v2', path: '/', kind: 'lead' });
  const key = `t:e:${today}:lead:v1`;
  assert.equal(RATE.m.get(key), '1', 'the value is what it was'); assert.deepEqual(RATE.meta.get(key), { h: ilHour() });
  await RATE.put(`t:e:${yday}:lead:old`, '1');   /* a lead from before the change: counted, no hour */
  const r = await trafficReport(env, 2);
  const [d0, d1] = r.days;
  assert.equal(d0.date, yday); assert.equal(d0.lead, 1); assert.equal('lead_h' in d0, false);
  assert.equal(d1.date, today); assert.equal(d1.lead, 2); assert.equal(d1.lead_h.length, 24); assert.equal(d1.lead_h[ilHour()], 2);
  assert.equal(r.funnel.lead, 3);
});

test('the table filter: by state and by period (event date, else the day it was paid); the week is Sunday to Saturday', () => {
  const rows = [
    row(ev({ name: 'עבר', date: '2026-11-20', guests: 100, scheduled: 0 }), 5, { done: true }),
    row(ev({ name: 'השבוע', date: '2026-12-03', guests: 100, scheduled: 40 }), 5),
    row(ev({ name: 'טרם', date: '2026-12-20', guests: 80, scheduled: 80 }), 0),
    row(ev({ name: 'ריק', date: '', paid_at: '2026-12-01', guests: 0 }), 0),
    row(ev({ name: 'בוטל', date: '2027-01-10', cancelled: true }), 0),
    row(ev({ name: 'קפוא', date: '2027-01-12', guests: 50, scheduled: 0 }), 0, { hold: true })];
  const f = (state, period) => P.filterRows(rows, { state, period }, '2026-12-05').map(r => r.name).join(',');
  assert.equal(f('all', 'all'), 'עבר,השבוע,טרם,ריק,בוטל,קפוא');
  assert.equal(f('done', 'all'), 'עבר');
  assert.equal(f('open', 'all'), 'השבוע,טרם,ריק,קפוא');
  assert.equal(f('nosend', 'all'), 'טרם,ריק', 'nothing sent yet: every guest still scheduled, or no list at all');
  assert.equal(f('cancel', 'all'), 'בוטל'); assert.equal(f('hold', 'all'), 'קפוא');
  assert.equal(f('all', 'week'), 'השבוע,ריק', '29/11 to 05/12; the row with no date goes by its payment day');
  assert.equal(f('all', 'month'), 'השבוע,טרם,ריק'); assert.equal(f('all', 'prev'), 'עבר'); assert.equal(f('all', 'next'), 'בוטל,קפוא', 'December rolls into January of the next year');
  assert.equal(f('all', 'year'), 'עבר,השבוע,טרם,ריק'); assert.equal(f('hold', 'month'), '');
  assert.equal(rows.length, 6);
});
