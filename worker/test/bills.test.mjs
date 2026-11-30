import test from 'node:test';
import assert from 'node:assert/strict';
import { waSection, callsSection, prepaidRow, adsSection, cloudflareRow, paidThisMonth, upcoming, redFlags, burnPerDay, daysLeft, nextMonthFirst, incomeMonth, lastTopup, buildBills, CACHE_KEY } from '../bills.js';
import { handleOps } from '../ops.js';

const today = '2026-11-20', asOf = '2026-11-20T10:00:00.000Z';

test('nextMonthFirst / burnPerDay / daysLeft', () => {
  assert.equal(nextMonthFirst('2026-11-20'), '2026-12-01');
  assert.equal(nextMonthFirst('2026-12-05'), '2027-01-01');
  assert.equal(burnPerDay({ '2026-11-19': 14, '2026-11-18': 14, '2026-11-20': 999 }, today, 14), 2);   /* today excluded, divided by the window */
  assert.equal(burnPerDay({}, today), null);
  assert.equal(daysLeft(30, 3), 10);
  assert.equal(daysLeft(0, 3), 0);
  assert.equal(daysLeft(30, null), null);
  assert.equal(daysLeft(null, 3), null);
});

test('waSection: Graph per WABA → Shir / Noa split, USD → ₪', () => {
  const metaWa = { checked_at: asOf, extra: { wabas: [{ name: 'guests', waba: '1378764257421712', spend_mtd: 10, volume: 500 }, { name: 'client', waba: '1060242146337688', spend_mtd: 2.5, volume: 40 }] } };
  const w = waSection({ metaWa, today, asOf });
  assert.equal(w.estimated, false);
  assert.deepEqual(w.accounts.map((a) => [a.key, a.ils]), [['guests', 37], ['client', 9.25]]);
  assert.equal(w.ils, 46.25);
  assert.equal(w.native.currency, 'USD');
  assert.equal(w.due, '2026-12-01'); assert.equal(w.due_estimated, true);
});

test('waSection: one WABA unreadable → partial, that account null (not 0)', () => {
  const w = waSection({ metaWa: { extra: { wabas: [{ name: 'guests', spend_mtd: 4 }, { name: 'client', error: 'token expired' }] } }, today, asOf });
  assert.equal(w.partial, true);
  assert.equal(w.accounts[1].ils, null);
  assert.equal(w.ils, 14.8);
});

test('waSection: Graph down → KV fallback, labelled estimate, no split invented', () => {
  const w = waSection({ metaWa: { error: 'http 400', extra: { wabas: [{ name: 'guests', error: 'x' }] } }, wacost: { '2026-11-01': 10, '2026-10-30': 99 }, wastat: { '2026-11-02': JSON.stringify({ tmpl: 100 }) }, today, asOf });
  assert.equal(w.estimated, true);
  assert.equal(w.ils, 11.96);   /* 10 + 100 × 0.0053 × 3.7; October ignored */
  assert.ok(w.accounts.every((a) => a.ils === null));
  const none = waSection({ metaWa: null, today, asOf });
  assert.equal(none.ils, null); assert.match(none.error, /אין נתון/);
});

test('callsSection: Shir = guest events, Noa = lead, inbound/rep apart; Telnyx null without a rate', () => {
  const rollup = { telnyx_rate_per_min: null, by_event: [
    { key: 'aaaa1111', calls: 10, minutes: 12, retell: 20, telnyx: null }, { key: 'bbbb2222', calls: 5, minutes: 4, retell: 8, telnyx: null },
    { key: 'lead', calls: 3, minutes: 6, retell: 11, telnyx: null }, { key: 'inbound', calls: 1, minutes: 1, retell: 1, telnyx: null }, { key: 'rep', calls: 2, minutes: 3, retell: 0, telnyx: 0.6 }] };
  const c = callsSection({ rollup, today, asOf });
  const g = Object.fromEntries(c.groups.map((x) => [x.key, x]));
  assert.equal(g.shir.retell_ils, 28); assert.equal(g.shir.calls, 15);
  assert.equal(g.noa.retell_ils, 11);
  assert.equal(g.inbound.calls, 1); assert.equal(g.rep.calls, 2);
  assert.equal(g.shir.telnyx_ils, null);
  assert.equal(c.total.telnyx_ils, null);
  assert.equal(c.total.retell_ils, 40);
  assert.match(c.error, /אין נתון/);
  const withRate = callsSection({ rollup: { telnyx_rate_per_min: 0.2, by_event: [{ key: 'lead', calls: 1, minutes: 5, retell: 3, telnyx: 1 }] }, today, asOf });
  assert.equal(withRate.groups.find((x) => x.key === 'noa').total_ils, 4);
  assert.equal(withRate.estimated, true);
  assert.equal(callsSection({ rollup: null, rollupError: 'boom', today, asOf }).total, null);
});

test('prepaidRow: API balance → days left; manual balance minus usage since = estimate; missing = אין נתון', () => {
  const t = prepaidRow('telnyx', { bal: { amount: 30, currency: 'USD', source: 'api', checked_at: asOf }, burnPerDayNative: 3, today, asOf, lowThreshold: 10 });
  assert.equal(t.days_left, 10); assert.equal(t.due, '2026-11-30'); assert.equal(t.estimated, false); assert.equal(t.balance_ils, 111);
  const r = prepaidRow('retell', { bal: { amount: 50, currency: 'USD', source: 'manual', checked_at: '2026-11-10T08:00:00Z', used_since: 20 }, burnPerDayNative: 5, today, asOf });
  assert.equal(r.balance, 30); assert.equal(r.estimated, true); assert.equal(r.days_left, 6);
  const m = prepaidRow('retell', { bal: { amount: null, source: 'manual' }, today, asOf });
  assert.equal(m.balance, null); assert.match(m.error, /אין נתון/);
});

test('adsSection: owed from balance, status, due; no account → null + error', () => {
  const a = adsSection({ account: { balance: 812.4, amount_spent: 15000, spend_cap: null, currency: 'ILS', account_status: 1, disable_reason: 0 }, threshold: 1000, monthSpend: 2100, shalevSpend: 300, today, asOf });
  assert.equal(a.owed, 812.4); assert.equal(a.status_ok, true); assert.equal(a.near_threshold, true); assert.equal(a.due, today);
  const b = adsSection({ account: { balance: 100, account_status: 3 }, today, asOf });
  assert.equal(b.status_ok, false); assert.equal(b.due, '2026-12-01');
  const n = adsSection({ account: null, accountError: 'Invalid OAuth', today, asOf });
  assert.equal(n.owed, null); assert.match(n.error, /Invalid OAuth/);
});

test('cloudflareRow: only requests above the 10M plan cost money (estimate)', () => {
  assert.equal(cloudflareRow({ cf: { amount: 4_000_000, currency: 'requests_mtd' }, today, asOf }).usd, 0);
  const c = cloudflareRow({ cf: { amount: 13_000_000, currency: 'requests_mtd' }, today, asOf });
  assert.equal(c.usd, 0.9); assert.equal(c.estimated, true);
  assert.equal(cloudflareRow({ cf: { amount: null, error: 'no token' }, today, asOf }).ils, null);
  /* a manual Cloudflare row is dollars typed in, not a request count: never priced as usage */
  assert.equal(cloudflareRow({ cf: { amount: 5, currency: 'USD', source: 'manual' }, today, asOf }).ils, null);
});

test('paidThisMonth / lastTopup / incomeMonth', () => {
  const rows = [{ day: '2026-11-03', vendor: 'telnyx', amount: 20, currency: 'USD', ref: 'a', desc: '' }, { day: '2026-11-05', vendor: 'make', amount: 9, currency: 'USD', ref: 'b', desc: 'extra credits' }, { day: '2026-11-01', vendor: 'monday', amount: 40, currency: 'USD', ref: 'c', desc: 'plan' }];
  const p = paidThisMonth(rows, { make: 1, telnyx: 1, monday: 1 });
  assert.equal(p.ils, 255.3); assert.equal(p.usage_ils, 107.3);
  assert.equal(p.rows[0].vendor, 'monday');
  assert.equal(lastTopup({ '2026-10': [{ day: '2026-10-02', vendor: 'telnyx', amount: 10, currency: 'USD' }], '2026-11': rows }, 'telnyx', { telnyx: 1 }).day, '2026-11-03');
  assert.equal(lastTopup({}, 'retell', {}), null);
  const inc = incomeMonth({ '2026-11-02': { revenue: 118, payments: 1 }, '2026-10-30': { revenue: 500, payments: 2 } }, today);
  assert.deepEqual(inc, { gross: 118, ex_vat: 100, payments: 1 });
});

test('upcoming + redFlags: unknown amounts kept as missing, problems red, passed due red', () => {
  const wa = { he: 'WA', ils: 40, due: '2026-12-01' }, ads = { he: 'ads', owed: null, owed_ils: null, due: null, error: 'אין נתון: x' };
  const prepaid = [{ vendor: 'telnyx', he: 'Telnyx', balance: 3, currency: 'USD', low_threshold: 10, due: '2026-11-22', days_left: 2, last_payment: { ils: 74 } },
    { vendor: 'retell', he: 'Retell', balance: null, error: 'אין נתון: no api' }];
  const up = upcoming({ wa, ads, cf: null, prepaid, today });
  assert.equal(up.ils, 114); assert.equal(up.missing, 1);
  assert.equal(up.rows[0].vendor, 'telnyx');
  const f = redFlags({ wa, ads, prepaid, calls: { total: { retell_ils: 1 } }, billing: { client: true }, today, upcomingRows: [{ vendor: 'x', he: 'X', due: '2026-11-01' }] });
  const v = f.map((x) => x.vendor);
  assert.ok(v.includes('meta_ads') && v.includes('meta_wa') && v.includes('telnyx') && v.includes('x'));
  assert.ok(!v.includes('retell'), 'no balance API = אין נתון on the row, not red');
  assert.ok(f.every((x) => x.level === 'red' && x.he));
  assert.ok(f.find((x) => x.vendor === 'meta_wa').he.includes('131042'));
  const badStatus = redFlags({ ads: { owed: 5, status_ok: false, account_status: 2 }, today });
  assert.match(badStatus[0].he, /מושבת/);
});

/* ── I/O: every source fails → no number anywhere, everything flagged ── */
function memKV(init = {}) { const m = new Map(Object.entries(init)); return { get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, _m: m }; }
const failingD = { ilDate: () => today, kvPrefix: async () => ({}), metaAds: async () => null, snapshotCached: async () => null };
const failDeps = { buildBalances: async () => { throw new Error('down'); }, buildCallCosts: async () => { throw new Error('audit down'); }, buildIncomeDays: async () => { throw new Error('no log'); } };

test('buildBills: all sources down → amounts null, red flags, nothing invented', async () => {
  const env = { RATE: memKV() };
  const b = await buildBills(env, failingD, { now: Date.parse(asOf), deps: failDeps, fresh: true });
  assert.equal(b.ok, true);
  assert.equal(b.whatsapp.ils, null);
  assert.equal(b.calls.total, null);
  assert.equal(b.ads.owed, null);
  assert.ok(b.prepaid.every((p) => p.balance === null));
  assert.equal(b.cloudflare.ils, null);
  assert.equal(b.totals.income.gross, null);
  assert.equal(b.totals.upcoming.ils, 0); assert.ok(b.totals.upcoming.missing >= 2);
  for (const v of ['meta_ads', 'meta_wa', 'calls', 'telnyx', 'cloudflare', 'income']) assert.ok(b.flags.some((f) => f.vendor === v), 'flag for ' + v);
  assert.ok(env.RATE._m.has(CACHE_KEY));
});

test('buildBills: real-shaped inputs → numbers with sources; the cache is used on the second call', async () => {
  const env = { RATE: memKV({ 'vexp:2026-11': JSON.stringify([{ day: '2026-11-04', vendor: 'telnyx', amount: 20, currency: 'USD', ref: 't1', source: 'ledger' }]) }) };
  let graphCalls = 0;
  const d = { ...failingD,
    kvPrefix: async (e, p) => (p === 'shircost:' ? { 'shircost:2026-11-19': '280' } : {}),
    metaAds: async (e, path) => { graphCalls++;
      if (path.includes('/insights')) return { ok: true, data: { data: [{ campaign_id: '120250670197650731', spend: '50' }, { campaign_id: '1', spend: '150.5' }] } };
      if (path.includes('adspaymentcycle')) return { ok: false, status: 400, data: { error: { message: 'unsupported' } } };
      if (path.includes('/activities')) return { ok: true, data: { data: [] } };
      if (path.includes('funding_source_details')) return { ok: true, data: { funding_source_details: { display_string: 'Visa *1234' } } };
      return { ok: true, data: { balance: '43210', amount_spent: '900000', currency: 'ILS', account_status: 1, disable_reason: 0 } }; } };
  const deps = {
    buildBalances: async () => ({ vendors: [
      { vendor: 'telnyx', amount: 25, currency: 'USD', source: 'api', checked_at: asOf, low_threshold: 10 },
      { vendor: 'meta_wa', amount: 3, currency: 'USD', source: 'api', checked_at: asOf, extra: { wabas: [{ name: 'guests', spend_mtd: 2 }, { name: 'client', spend_mtd: 1 }] } },
      { vendor: 'retell', amount: null, currency: 'USD', source: 'manual', extra: {} }, { vendor: 'cloudflare', amount: 2e6, currency: 'requests_mtd', source: 'api' }] }),
    /* per-day contract: monthCalls asks one day at a time */
    buildCallCosts: async (e, dd, { from }) => ({ telnyx_rate_per_min: null, by_day: [], by_event: from === '2026-11-19' ? [{ key: 'aaaa1111', calls: 4, minutes: 4, retell: 10.36, telnyx: null, total: 10.36 }] : [] }),
    buildIncomeDays: async () => ({ income: { '2026-11-03': { revenue: 590, payments: 2 } } }) };
  const b = await buildBills(env, d, { now: Date.parse(asOf), deps, fresh: true });
  assert.equal(b.ads.owed, 432.1); assert.equal(b.ads.month_spend, 200.5); assert.equal(b.ads.shalev_spend, 50);
  assert.equal(b.ads.threshold, null); assert.match(b.ads.errors.threshold, /unsupported/);
  assert.match(b.ads.method_he, /Visa/);
  assert.equal(b.whatsapp.ils, 11.1);
  assert.equal(b.calls.groups.find((g) => g.key === 'shir').retell_ils, 10.36);
  assert.equal(b.calls.partial, true); assert.deepEqual(b.calls.missing_days, ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10']);
  assert.ok(env.RATE._m.has('billcalls:2026-11-11') && !env.RATE._m.has('billcalls:2026-11-19'));   /* past days sealed, yesterday/today never
  const tel = b.prepaid.find((p) => p.vendor === 'telnyx');
  assert.equal(tel.balance, 25); assert.equal(tel.last_payment.day, '2026-11-04');
  assert.equal(b.totals.paid.ils, 74);
  assert.equal(b.totals.income.gross, 590);
  assert.ok(!b.flags.some((f) => f.vendor === 'meta_ads'));
  assert.equal(b.prepaid.find((p) => p.vendor === 'retell').balance, null);   /* unknown stays null, never 0 */
  const n = graphCalls;
  const again = await buildBills(env, d, { now: Date.parse(asOf) + 60e3, deps });
  assert.equal(again.cached, true); assert.equal(graphCalls, n);
});

test('GET /api/ops/bills without a valid admin key → 403, no vendor read', async () => {
  let read = false;
  const d = { adminKeyOk: async () => false, deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }), cors: () => ({}), okJson: (o) => new Response(JSON.stringify(o)),
    ilDate: () => today, metaAds: async () => { read = true; return null; } };
  const req = new Request('https://go.ishur.io/api/ops/bills', { method: 'GET' });
  const r = await handleOps(req, { RATE: memKV() }, '', new URL(req.url), d);
  assert.equal(r.status, 403);
  assert.equal(read, false);
});

/* ── real shapes: the real call reader over stubbed audit rows, the real balances with an empty env ── */
import { buildCallCosts as realCallCosts } from '../ops-calls.js';

import { billingEvents, monthCalls, billsAllowed, mergeRollups } from '../bills.js';

const ts = Date.parse('2026-11-19T10:00:00Z');
const auditRows = [
  { ts, kind: 'call', area: 'שיר', phone: '972501111111', token: 'aaaa1111-0000-0000-0000-000000000000', cost: 3.7, data: { agent: 'שיר', duration_s: 70, call_id: 'c1' } },
  { ts, kind: 'call', area: 'נועה', phone: '972502222222', token: '', cost: 1.85, data: { agent: 'נועה', duration_s: 40, call_id: 'c2' } },
  { ts, kind: 'call', area: 'נציגה', phone: '972503333333', token: '', cost: 0.4, data: { agent: 'דנה', kind: 'rep', duration_s: 90, call_id: 'c3' } },
];
const auditD = { ilDate: () => today, auditQuery: async (e, q) => (q.from === '20261119' ? auditRows : []) };

test('real buildCallCosts rows → callsSection: Shir/Noa by agent, rep Telnyx cost kept although no rate', async () => {
  const r = await monthCalls({ RATE: memKV() }, auditD, realCallCosts, today, Date.parse(asOf));
  const c = callsSection({ rollup: r, today, asOf });
  const g = Object.fromEntries(c.groups.map((x) => [x.key, x]));
  assert.equal(g.shir.retell_ils, 3.7); assert.equal(g.shir.calls, 1);
  assert.equal(g.noa.retell_ils, 1.85);
  assert.equal(g.rep.retell_ils, 0); assert.equal(g.rep.telnyx_ils, 0.4); assert.equal(g.rep.total_ils, 0.4);
  assert.equal(g.shir.telnyx_ils, null);   /* no TELNYX rate in env → unknown, not 0 */
  assert.equal(c.total.telnyx_ils, null);
});

test('monthCalls: a sealed day is not read again', async () => {
  const env = { RATE: memKV() }; let reads = 0;
  const cc = async (e, dd, { from }) => { reads++; return { telnyx_rate_per_min: null, by_event: from === '2026-11-05' ? [{ key: 'lead', calls: 1, minutes: 1, retell: 2, telnyx: null, total: 2 }] : [] }; };
  const D = { ilDate: () => '2026-11-06' };
  const a = await monthCalls(env, D, cc, '2026-11-06', 0);
  assert.equal(reads, 6); assert.equal(a.partial, false);
  reads = 0;
  const b = await monthCalls(env, D, cc, '2026-11-06', 0);
  assert.equal(reads, 2);   /* only today and yesterday */
  assert.deepEqual(mergeRollups([b]).by_event.find((e) => e.key === 'lead').retell, 2);
});

test('real buildBalances with no secrets → every vendor row null/manual; bills shows אין נתון, never a number', async () => {
  const env = { RATE: memKV() };
  const d = { ilDate: () => today, kvPrefix: async () => ({}), metaAds: async () => null, snapshotCached: async () => null, clientWaba: () => '1060242146337688', clientToken: () => undefined };
  const b = await buildBills(env, d, { now: Date.parse(asOf), fresh: true, deps: { buildCallCosts: async () => ({ telnyx_rate_per_min: null, by_event: [] }), buildIncomeDays: async () => ({ income: {} }) } });
  assert.equal(b.whatsapp.ils, null);
  assert.ok(b.prepaid.every((p) => p.balance === null));
  assert.equal(b.cloudflare.ils, null);
  assert.equal(b.ads.owed, null);
  assert.ok(b.flags.some((f) => f.vendor === 'telnyx'));
});

test('billingEvents: exact charge type; failed newer than success → flagged; failed older → not', () => {
  const ok = { event_type: 'ad_account_billing_charge', event_time: '2026-11-10T08:00:00+0000' };
  const bad = { event_type: 'ad_account_billing_charge_failed', event_time: '2026-11-15T08:00:00+0000' };
  const other = { event_type: 'update_ad_account_spend_limit', event_time: '2026-11-18T08:00:00+0000' };
  const a = billingEvents([other, ok, bad]);
  assert.equal(a.lastCharge.day, '2026-11-10'); assert.equal(a.lastCharge.ils, null);
  assert.equal(a.failedCharge.day, '2026-11-15');
  const b = billingEvents([{ ...bad, event_time: '2026-11-01T08:00:00+0000' }, ok]);
  assert.equal(b.failedCharge, null);
  assert.equal(billingEvents([other]).lastCharge, null);
  const ads = adsSection({ account: { balance: 1, account_status: 1 }, failedCharge: a.failedCharge, today, asOf });
  assert.match(redFlags({ ads, today })[0].he, /לא הצליחה לגבות/);
});

test('billsAllowed: shared key yes; signed-in admin yes; signed-in sales no', async () => {
  const rolesOf = async (e, who) => (who === 'boss@x' ? ['dev', 'admin'] : ['sales']);
  const req = (u) => new Request('https://go.ishur.io/api/ops/bills', { headers: u ? { 'x-ishur-user': u } : {} });
  assert.equal(await billsAllowed({}, req(''), rolesOf), true);
  assert.equal(await billsAllowed({}, req('boss@x'), rolesOf), true);
  assert.equal(await billsAllowed({}, req('rep@x'), rolesOf), false);
});

test('GET /api/ops/bills as a signed-in sales user → 403 admin-only, no vendor read', async () => {
  let read = false;
  const d = { adminKeyOk: async () => true, deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }), cors: () => ({}), okJson: (o) => new Response(JSON.stringify(o)),
    ilDate: () => today, metaAds: async () => { read = true; return null; } };
  const env = { RATE: memKV({ 'staffrole:rep@x.com': JSON.stringify({ roles: ['sales'] }) }) };
  const req = new Request('https://go.ishur.io/api/ops/bills', { method: 'GET', headers: { 'x-admin-key': 'k', 'x-ishur-user': 'rep@x.com' } });
  const r = await handleOps(req, env, '', new URL(req.url), d);
  assert.equal(r.status, 403); assert.equal((await r.json()).error, 'admin-only');
  assert.equal(read, false);
});
