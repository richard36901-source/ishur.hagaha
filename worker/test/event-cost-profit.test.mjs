/* 22/12/26 (Richard): a cost typed on an event (the "עלויות לפי אירוע" rows, /api/event-cost, KV evextra:<tok8>) lowers the
   profit of the month of its day in the ONE profit calculation, so the bottom line, the journal, the tiles and
   /api/ops/profit all carry it. Hostess pay that the assignments already count is not counted a second time. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { eventCostRows, monthProfit, profitReport, asPnl, COST_LINES } from '../profit.js';
import { eventEconomics } from '../ops-money.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const plain = (x) => JSON.parse(JSON.stringify(x));
const entries = [{ day: '2026-12-03', sum: 1180, ref: 'r1', source: 'grow', method: 'card' }, { day: '2026-11-20', sum: 590, ref: 'r2', source: 'grow', method: 'bit' }];
const hostess = [{ line: 'hostess', name: 'דיילות', day: '2026-12-10', ils: 400, tok8: 'aaaaaaaa', verified: true, source: 'assignments' }];

test('a typed event cost: ₪ as typed, on its own day, no exchange rate', () => {
  const rows = eventCostRows([{ tok8: 'bbbbbbbb', id: 'x1', label: 'שליח', ils: 120.5, day: '2026-12-05' }], {});
  assert.deepEqual(plain(rows), [{ line: 'event', name: 'שליח', day: '2026-12-05', tok8: 'bbbbbbbb', verified: false, source: 'event-cost', ils: 120.5 }]);
  assert.equal(rows[0].usd, undefined);
  assert.deepEqual(eventCostRows([{ tok8: 'b', label: 'x', ils: 0, day: '2026-12-05' }, { tok8: 'b', label: 'x', ils: 50, day: '' }, null], {}), [], 'no amount or no day: nothing');
});

test('the month of the row\'s day carries it: total and profit move by exactly the typed sum', () => {
  const base = monthProfit({ month: '2026-12', entries, costs: hostess, today: '2026-12-22' });
  const typed = eventCostRows([{ tok8: 'bbbbbbbb', id: 'x1', label: 'שליח', ils: 300, day: '2026-12-05' }, { tok8: 'bbbbbbbb', id: 'x2', label: 'הדפסה', ils: 80, day: '2026-11-30' }], {});
  const dec = monthProfit({ month: '2026-12', entries, costs: [...hostess, ...typed], today: '2026-12-22' });
  const nov0 = monthProfit({ month: '2026-11', entries, costs: hostess, today: '2026-12-22' }), nov = monthProfit({ month: '2026-11', entries, costs: [...hostess, ...typed], today: '2026-12-22' });
  assert.ok(COST_LINES.includes('event'));
  assert.equal(dec.costs.event, 300); assert.equal(base.costs.event, 0);
  assert.equal(dec.costs.total, Math.round((base.costs.total + 300) * 100) / 100);
  assert.equal(dec.profit, Math.round((base.profit - 300) * 100) / 100);
  assert.equal(dec.costs.hostess, 400, 'the assignment pay is untouched');
  assert.equal(nov.costs.event, 80); assert.equal(nov.profit, Math.round((nov0.profit - 80) * 100) / 100);
  const l = dec.lines.find((x) => x.line === 'event');
  assert.deepEqual(plain(l), { line: 'event', name: 'שליח', ils: 300, verified: false, source: 'event-cost', day: '2026-12-05', tok8: 'bbbbbbbb' });
  assert.ok(!dec.unverified.includes('event'), 'a hand entry is not a missing source');
  assert.equal(asPnl(dec).costs.event, 300); assert.equal(asPnl(dec).net, dec.profit);
  const rep = profitReport({ entries, costs: [...hostess, ...typed], today: '2026-12-22' }), rep0 = profitReport({ entries, costs: hostess, today: '2026-12-22' });
  assert.equal(rep.total.profit, Math.round((rep0.total.profit - 380) * 100) / 100, 'the all-time profit falls by both rows');
});

test('hostess pay is counted once: a typed hostess row counts only above the assignment pay of the same event', () => {
  const asg = { aaaaaaaa: 400 };
  /* the same pay typed again */
  let rows = eventCostRows([{ tok8: 'aaaaaaaa', id: 'x1', label: 'שכר דיילת', ils: 400, day: '2026-12-10' }], asg);
  assert.deepEqual(rows.map((r) => [r.ils, !!r.covered]), [[400, true]]);
  let m = monthProfit({ month: '2026-12', entries, costs: [...hostess, ...rows], today: '2026-12-22' });
  assert.equal(m.costs.event, 0); assert.equal(m.costs.hostess, 400);
  assert.deepEqual(plain(m.ignored), [{ name: 'שכר דיילת', ils: 400, why: 'hostess-in-assignments' }]);
  /* typed more than the assignments: only the part above them is new money */
  rows = eventCostRows([{ tok8: 'aaaaaaaa', id: 'x1', label: 'דיילות', ils: 550, day: '2026-12-10' }], asg);
  assert.deepEqual(rows.map((r) => [r.ils, !!r.covered]), [[150, false], [400, true]]);
  m = monthProfit({ month: '2026-12', entries, costs: [...hostess, ...rows], today: '2026-12-22' });
  assert.equal(m.costs.event, 150); assert.equal(m.costs.hostess + m.costs.event, 550);
  /* two typed rows: the assignment pay is used up oldest first */
  rows = eventCostRows([{ tok8: 'aaaaaaaa', id: 'x2', label: 'דיילת שנייה', ils: 300, day: '2026-12-11' }, { tok8: 'aaaaaaaa', id: 'x1', label: 'דיילת', ils: 300, day: '2026-12-10' }], asg);
  assert.deepEqual(rows.map((r) => [r.day, r.ils, !!r.covered]), [['2026-12-10', 300, true], ['2026-12-11', 200, false], ['2026-12-11', 100, true]]);
  /* not a hostess row, or an event with no assignment pay: counted in full */
  rows = eventCostRows([{ tok8: 'aaaaaaaa', id: 'x1', label: 'שליח', ils: 90, day: '2026-12-10' }, { tok8: 'cccccccc', id: 'x2', label: 'דיילת', ils: 350, day: '2026-12-12' }], asg);
  assert.deepEqual(rows.map((r) => [r.tok8, r.ils, !!r.covered]), [['aaaaaaaa', 90, false], ['cccccccc', 350, false]]);
});

test('the event row carries the typed cost in its margin (extraIls)', () => {
  const ev = [{ tok8: 'bbbbbbbb', token: 'bbbbbbbbxx', name: 'אירוע בדיקה', date: '2026-12-05', plan: 'pro', sum: 1180, paid: true }];
  const a = eventEconomics(ev, { vat: true })[0], b = eventEconomics(ev, { vat: true, extraIls: { bbbbbbbb: 300 } })[0];
  assert.equal(b.extra_cost, 300); assert.equal(b.margin, Math.round((a.margin - 300) * 100) / 100);
});

test('the screens: the bottom line and the journal show the month with the typed cost', () => {
  const typed = eventCostRows([{ tok8: 'bbbbbbbb', id: 'x1', label: 'שליח', ils: 300, day: '2026-12-05' }], {});
  const R = profitReport({ entries, costs: [...hostess, ...typed], today: '2026-12-22' });
  const income_days = {}; for (const e of entries) income_days[e.day] = { revenue: e.sum, refunds: 0, fees: 0, payments: 1 };
  /* the fee of each day, as buildProfit gives it */
  for (const m of R.months) { const ds = Object.keys(income_days).filter((d) => d.slice(0, 7) === m.month); if (ds.length) income_days[ds[0]].fees = m.fees; }
  const profit = plain({ ...R, income_days });
  const g = {}; runInNewContext(readFileSync(join(ROOT, 'assets/profit-statement.js'), 'utf8'), { window: g, globalThis: g });
  const dec = R.months.find((m) => m.month === '2026-12'), st = g.IshurStatement.build(profit, '2026-12');
  assert.equal(st.costs.event, 300); assert.equal(st.total, dec.costs.total); assert.equal(st.profit, dec.profit);
  assert.ok(st.lines.some((l) => l.line === 'event' && l.ils === 300));
  assert.ok(g.IshurStatement.html(st, {}).includes('עלויות שהוזנו לאירועים'));
  const j = {}; runInNewContext(readFileSync(join(ROOT, 'assets/pnl-journal.js'), 'utf8'), { window: j, self: j, globalThis: j });
  const lines = j.IshurJournal.profitLines(profit, {}), day = lines.find((l) => l.date === '2026-12-05'), t = j.IshurJournal.monthTotals(lines, '2026-12');
  assert.equal(day.evc, 300); assert.equal(day.evItems[0].label, 'שליח');
  assert.equal(t.evc, 700, 'the typed row and the hostess pay of the month');
  assert.equal(t.total, dec.costs.total); assert.equal(t.net, dec.profit);
});

/* ── through the real Worker: type a row with /api/event-cost, read /api/ops/profit ── */
import { before, after } from 'node:test';
import worker from '../index.js';
const TOK = 'c1c5fcf5-0000-4000-8000-0000000000aa';
function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
let realFetch;
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url), J = (o) => new Response(JSON.stringify(o));
    if (u === 'https://hook.test/status') { const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = 'אירוע בדיקה'; ev[3] = '972500000001'; ev[5] = 'חתונה'; ev[6] = '2026-11-20'; ev[7] = 'כן'; ev[8] = '1180'; ev[25] = '2026-10-15 10:00'; ev[34] = 'בדיקה ובדיקה'; ev[31] = 'premium'; ev[45] = '543000111'; return J({ events: { values: [ev] }, guests: { values: [] } }); }
    if (/boi\.gov\.il/.test(u)) return new Response('SERIES,TIME_PERIOD,OBS_VALUE\nx,2026-09-01,3.4\nx,2026-12-01,3.28');
    return J({});
  };
});
after(() => { globalThis.fetch = realFetch; });
test('through the Worker: a row typed with /api/event-cost is in /api/ops/profit at once, in the month of its day, and leaves when removed', async () => {
  const e = { ADMIN_KEY: 'k', HOOK_STATUS: 'https://hook.test/status', RATE: kv() }, ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const get = (path) => worker.fetch(new Request('https://go.ishur.io' + path, { headers: { 'X-Admin-Key': 'k' } }), e, ctx).then((r) => r.json());
  const post = (path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k', ...body }) }), e, ctx).then((r) => r.json());
  const oct = (p) => p.months.find((m) => m.month === '2026-10');
  const p0 = await get('/api/ops/profit');
  assert.equal(p0.ok, true, JSON.stringify(p0).slice(0, 300)); assert.equal(oct(p0).costs.event, 0);
  const add = await post('/api/event-cost', { action: 'add', tok8: 'c1c5fcf5', label: 'שליח', ils: 250, day: '2026-10-16' });
  assert.equal(add.ok, true); const id = add.items[0].id;
  const p1 = await get('/api/ops/profit');                       /* not ?fresh: saving the row cleared the 10-minute copy */
  assert.equal(oct(p1).costs.event, 250);
  assert.equal(oct(p1).costs.total, Math.round((oct(p0).costs.total + 250) * 100) / 100);
  assert.equal(oct(p1).profit, Math.round((oct(p0).profit - 250) * 100) / 100);
  assert.equal(p1.total.profit, Math.round((p0.total.profit - 250) * 100) / 100);
  assert.ok(oct(p1).lines.some((l) => l.line === 'event' && l.name === 'שליח' && l.ils === 250 && l.day === '2026-10-16' && l.tok8 === 'c1c5fcf5'));
  for (const m of p1.months) if (m.month !== '2026-10') assert.equal(m.costs.event, 0, m.month);
  const ev = (p1.events || []).find((x) => x.tok8 === 'c1c5fcf5'); if (ev) assert.equal(ev.extra_cost, 250, 'the event row carries it too');
  await post('/api/event-cost', { action: 'remove', tok8: 'c1c5fcf5', id });
  const p2 = await get('/api/ops/profit');
  assert.equal(oct(p2).costs.event, 0); assert.equal(oct(p2).profit, oct(p0).profit);
});

test('KV list() lags its own writes: a row typed a moment ago is still counted, and a removed one is not', async () => {
  /* a KV whose list() does not see the evextra: writes of this test (what Cloudflare does for about a minute) */
  const store = kv(), frozen = { on: false, names: [] };
  const list = store.list; store.list = async (o = {}) => (frozen.on && String(o.prefix || '') === 'evextra:' ? { keys: frozen.names.map((name) => ({ name })), list_complete: true } : list(o));
  const e = { ADMIN_KEY: 'k', HOOK_STATUS: 'https://hook.test/status', RATE: store }, ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const get = (path) => worker.fetch(new Request('https://go.ishur.io' + path, { headers: { 'X-Admin-Key': 'k' } }), e, ctx).then((r) => r.json());
  const post = (path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k', ...body }) }), e, ctx).then((r) => r.json());
  const oct = (p) => p.months.find((m) => m.month === '2026-10');
  frozen.on = true;                                                    /* list() shows no evextra: key */
  const add = await post('/api/event-cost', { action: 'add', tok8: 'c1c5fcf5', label: 'שליח', ils: 250, day: '2026-10-16' });
  assert.equal(add.items.length, 1, 'the answer of the save shows the new row');
  assert.equal(oct(await get('/api/ops/profit')).costs.event, 250, 'the profit counts it although list() does not show it yet');
  frozen.names = ['evextra:c1c5fcf5'];                                 /* now list() still shows a key that was removed */
  await post('/api/event-cost', { action: 'remove', tok8: 'c1c5fcf5', id: add.items[0].id });
  assert.equal(oct(await get('/api/ops/profit')).costs.event, 0);
});
