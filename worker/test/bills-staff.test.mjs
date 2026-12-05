/* 05/12 bills.js: the staff section, the expense mix, the six months of receipts, and who may see staff pay. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { staffSection, expenseMix, byMonth, lastMonths, monthSummary, viewFor, staffAllowed, buildBills, CACHE_KEY } from '../bills.js';
import { earnings } from '../crew.js';

const month = '2026-12';
/* the shape crew.js monthOf(…, withPay) returns, with the real earnings() */
const person = (role, name, hours, shifts, pay, planned = []) => ({ pid: 'x', role, name, month, hours, shifts, rows: [{ event: 'חתונת לקוח סודי' }],
  pay: earnings(pay, Array.from({ length: shifts }, () => ({ hours: hours / (shifts || 1) })), planned, { eventHours: role === 'hostess' ? 6 : 0 }) });

test('staffSection: totals per role, with a rate', () => {
  const s = staffSection({ month, months: [
    person('rep', 'דנה', 10, 2, { mode: 'hour', rate: 50 }, [{ hours: 4 }]),
    person('rep', 'מיכל', 3, 1, { mode: 'hour', rate: 40 }),
    person('hostess', 'נועם', 12, 2, { mode: 'event', rate: 300 }, [{ hours: 0 }]),
  ] });
  const rep = s.roles.find((r) => r.key === 'rep'), host = s.roles.find((r) => r.key === 'hostess');
  assert.equal(rep.he, 'מוקדניות'); assert.equal(host.he, 'דיילות');
  assert.equal(rep.earned, 620); assert.equal(rep.planned, 200); assert.equal(rep.hours, 13); assert.equal(rep.missing_rate, 0);
  assert.deepEqual(rep.people.map((p) => [p.name, p.hours, p.earned, p.missing_rate]), [['דנה', 10, 500, false], ['מיכל', 3, 120, false]]);
  assert.equal(host.earned, 600); assert.equal(host.planned, 300);
  assert.equal(s.earned, 1220); assert.equal(s.planned, 500); assert.equal(s.hours, 25); assert.equal(s.partial, false); assert.equal(s.error, '');
});

test('staffSection: a worker with no rate keeps her hours, earns null (not 0), and the total is partial', () => {
  const s = staffSection({ month, months: [person('rep', 'דנה', 10, 2, { mode: 'hour', rate: 50 }), person('rep', 'שני', 7.5, 2, null), person('hostess', 'רות', 0, 1, { mode: 'event', rate: 0 })] });
  const rep = s.roles[0], shani = rep.people.find((p) => p.name === 'שני');
  assert.equal(shani.hours, 7.5); assert.equal(shani.earned, null); assert.equal(shani.planned, null); assert.equal(shani.missing_rate, true);
  assert.equal(rep.earned, 500, 'only the known pay is summed'); assert.equal(rep.hours, 17.5); assert.equal(rep.missing_rate, 1);
  assert.equal(s.roles[1].people[0].missing_rate, true); assert.equal(s.roles[1].earned, 0); assert.equal(s.roles[1].missing_rate, 1);
  assert.equal(s.partial, true);
});

test('staffSection: nobody idle is listed; nothing personal beyond the name leaves', () => {
  const s = staffSection({ month, months: [person('rep', 'דנה', 4, 1, { mode: 'hour', rate: 50 }), person('rep', 'לא עבדה', 0, 0, { mode: 'hour', rate: 50 })] });
  assert.deepEqual(s.roles[0].people.map((p) => p.name), ['דנה']);
  assert.deepEqual(Object.keys(s.roles[0].people[0]).sort(), ['earned', 'estimated', 'hours', 'missing_rate', 'name', 'planned', 'shifts']);
  assert.ok(!JSON.stringify(s).includes('לקוח סודי') && !/"rate"|phone|pid/.test(JSON.stringify(s)));
});

test('staffSection: unreadable → no numbers, a plain Hebrew line', () => {
  const s = staffSection({ months: null, month });
  assert.equal(s.earned, null); assert.deepEqual(s.roles, []); assert.match(s.error, /אין נתון/); assert.ok(!/[A-Za-z]/.test(s.error));
});

const staff = staffSection({ month, months: [person('rep', 'דנה', 10, 2, { mode: 'hour', rate: 50 }), person('hostess', 'נועם', 12, 2, { mode: 'event', rate: 300 })] });
const full = { wa: { ils: 120.5, estimated: false }, calls: { estimated: true, total: { retell_ils: 200, telnyx_ils: 30 } }, ads: { month_spend: 1500 },
  fixedItems: [{ name: 'SIM', ils: 19.8 }, { name: 'Make · מנוי', ils: 100, actual: true }, { name: 'Monday', ils: 0, unknown: true }], staff, month };

test('expenseMix: one number per category and they add up', () => {
  const m = expenseMix(full);
  assert.deepEqual(m.rows.map((r) => [r.key, r.ils, r.estimated]), [['whatsapp', 120.5, false], ['calls', 230, true], ['ads', 1500, false], ['tools', 119.8, true], ['staff_rep', 500, false], ['staff_hostess', 600, false]]);
  assert.equal(m.ils, 3070.3); assert.equal(m.ils, Math.round(m.rows.reduce((t, r) => t + r.ils, 0) * 100) / 100);
  assert.equal(m.partial, false); assert.equal(m.missing, 0); assert.equal(m.estimated, true);
});

test('expenseMix: an unread category is null, never 0, and the total says partial', () => {
  const m = expenseMix({ ...full, wa: { ils: null }, calls: { total: null }, ads: { month_spend: null }, fixedItems: null, staff: staffSection({ months: null }) });
  assert.ok(m.rows.every((r) => r.ils === null)); assert.equal(m.ils, 0); assert.equal(m.partial, true); assert.equal(m.missing, 6);
  const t = expenseMix({ ...full, calls: { estimated: false, total: { retell_ils: 200, telnyx_ils: null } } }).rows[1];
  assert.equal(t.ils, 200); assert.equal(t.estimated, true, 'Telnyx unknown → the calls number is marked');
  const noRate = expenseMix({ ...full, staff: staffSection({ month, months: [person('rep', 'שני', 5, 1, null)] }) }).rows[4];
  assert.equal(noRate.ils, 0); assert.equal(noRate.estimated, true, 'a missing rate marks the staff number');
});

test('byMonth: six months of receipts per category, share and currency applied', () => {
  const months = lastMonths('2026-12', 6);
  assert.deepEqual(months, ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepEqual(lastMonths('2026-02', 3), ['2025-12', '2026-01', '2026-02']);
  const share = { make: 0.5, retell: 1, telnyx: 1, cloudflare: 1, monday: 1, anthropic: 1, from: { anthropic: '2026-12' } };
  const b = byMonth({ '2026-11': [{ day: '2026-11-03', vendor: 'retell', amount: 10, currency: 'USD' }, { day: '2026-11-05', vendor: 'telnyx', amount: 20, currency: 'USD' }, { day: '2026-11-06', vendor: 'make', amount: 100, currency: 'USD' }, { day: '2026-11-07', vendor: 'anthropic', amount: 50, currency: 'USD' }],
    '2026-12': [{ day: '2026-12-01', vendor: 'cloudflare', amount: 5, currency: 'USD' }, { day: '2026-12-02', vendor: 'monday', amount: 100, currency: 'ILS' }] }, share, months);
  assert.equal(b.months.length, 6);
  assert.deepEqual(b.months[4].v, { calls: 111, make: 185, tools: 0 });   /* Anthropic before its first counted month = 0 */
  assert.deepEqual(b.months[5].v, { calls: 0, make: 0, tools: 118.5 });
  assert.equal(b.months[5].label, '12/26'); assert.equal(b.months[4].ils, 296); assert.equal(b.has_data, true);
  assert.equal(byMonth({}, share, months).has_data, false);
});

test('monthSummary: income without VAT − every known expense; viewFor hides staff everywhere', () => {
  const mix = expenseMix(full), income = { gross: 11800, ex_vat: 10000, payments: 9 };
  const sum = monthSummary({ income, mix, staff });
  assert.deepEqual([sum.income_ex_vat, sum.expenses, sum.profit, sum.staff], [10000, 3070.3, 6929.7, 1100]);
  assert.equal(monthSummary({ income: { gross: null }, mix, staff }).profit, null);
  const out = { ok: true, staff, expense_mix: mix, totals: { income, month: sum }, by_month: { months: [] } };
  assert.equal(viewFor(out, true), out);
  const v = viewFor(out, false);
  assert.equal(v.staff, undefined); assert.equal(v.staff_hidden, true);
  assert.deepEqual(v.expense_mix.rows.map((r) => r.key), ['whatsapp', 'calls', 'ads', 'tools']);
  assert.equal(v.expense_mix.ils, 1970.3); assert.equal(v.totals.month.expenses, 1970.3); assert.equal(v.totals.month.profit, 8029.7); assert.equal(v.totals.month.staff, null);
  assert.ok(!/דנה|נועם|staff_rep|1100|3070\.3|6929\.7/.test(JSON.stringify(v)), 'no staff name or staff-bearing total is left');
  assert.equal(out.staff, staff, 'the cached object itself is not changed');
});

/* ── I/O ── */
function memKV(init = {}) { const m = new Map(Object.entries(init)); return { get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, _m: m }; }
const asOf = '2026-12-05T10:00:00.000Z';
const d = { ilDate: () => '2026-12-05', kvPrefix: async () => ({}), metaAds: async () => null, snapshotCached: async () => null };
const deps = { buildBalances: async () => ({ vendors: [] }), buildCallCosts: async () => ({ telnyx_rate_per_min: null, by_event: [{ key: 'lead', calls: 2, minutes: 4, retell: 10, telnyx: null, total: 10 }] }), buildIncomeDays: async () => ({ income: { '2026-12-02': { revenue: 1180, payments: 2 } } }),
  readStaff: async () => [person('rep', 'דנה', 10, 2, { mode: 'hour', rate: 50 }), person('rep', 'שני', 7.5, 2, null)] };

test('buildBills: staff, mix and six months are in the JSON; the 45-minute cache serves both viewers correctly', async () => {
  const env = { RATE: memKV({ 'vexp:2026-12': JSON.stringify([{ ref: 'a', day: '2026-12-01', vendor: 'make', amount: 10, currency: 'USD', desc: 'plan' }]), 'vexp:2026-08': JSON.stringify([{ ref: 'b', day: '2026-08-01', vendor: 'telnyx', amount: 100, currency: 'USD' }]) }) };
  const b = await buildBills(env, d, { now: Date.parse(asOf), deps, fresh: true, seesStaff: true });
  assert.equal(b.cached, false);
  assert.equal(b.staff.roles[0].earned, 500); assert.equal(b.staff.roles[0].missing_rate, 1); assert.equal(b.staff.partial, true);
  assert.equal(b.expense_mix.rows.length, 6);
  assert.equal(b.expense_mix.rows.find((r) => r.key === 'calls').ils, 50);   /* five days of the month, 10 each */
  assert.equal(b.expense_mix.rows.find((r) => r.key === 'whatsapp').ils, null, 'WhatsApp was not readable → null');
  assert.ok(b.expense_mix.rows.find((r) => r.key === 'tools').ils >= 33.67, 'the Make receipt (10 × 3.7 × 0.91) stands in for the Make row');
  assert.equal(b.by_month.months.length, 6); assert.equal(b.by_month.months[1].v.calls, 370); assert.equal(b.by_month.months[5].v.make, 33.67);
  assert.equal(b.totals.month.income_ex_vat, 1000); assert.equal(b.totals.month.staff, 500);
  /* the burn rate still reads three months only: the August top-up must not be in it */
  assert.equal(b.prepaid.find((p) => p.vendor === 'telnyx').burn_per_day, null);
  assert.equal(env.RATE._m.has('fixedcosts'), false, 'nothing but the cache is written');
  assert.ok(JSON.parse(env.RATE._m.get(CACHE_KEY)).staff, 'the cache keeps the whole answer');
  const boss = await buildBills(env, d, { now: Date.parse(asOf) + 60e3, deps, seesStaff: true });
  assert.equal(boss.cached, true); assert.equal(boss.staff.roles[0].earned, 500);
  const mgr = await buildBills(env, d, { now: Date.parse(asOf) + 60e3, deps });   /* the default is closed */
  assert.equal(mgr.cached, true); assert.equal(mgr.staff, undefined); assert.equal(mgr.staff_hidden, true);
  assert.ok(!JSON.stringify(mgr).includes('דנה')); assert.equal(mgr.expense_mix.rows.length, 4); assert.equal(mgr.totals.month.staff, null);
  /* a cache written before 05/12 has no expense_mix: it is not served */
  const old = { RATE: memKV({ [CACHE_KEY]: JSON.stringify({ ok: true, at: asOf, totals: {} }) }) };
  assert.equal((await buildBills(old, d, { now: Date.parse(asOf) + 60e3, deps, seesStaff: true })).cached, false);
  const mgrFresh = await buildBills(env, d, { now: Date.parse(asOf) + 120e3, deps, fresh: true, seesStaff: false });
  assert.equal(mgrFresh.cached, false); assert.equal(mgrFresh.staff, undefined);
});

test('buildBills: the staff read fails → "אין נתון", the rest of the page still builds', async () => {
  const b = await buildBills({ RATE: memKV() }, d, { now: Date.parse(asOf), fresh: true, seesStaff: true, deps: { ...deps, readStaff: async () => { throw new Error('kv list failed'); } } });
  assert.equal(b.ok, true); assert.equal(b.staff.earned, null); assert.match(b.staff.error, /אין נתון/);
  assert.equal(b.expense_mix.rows.find((r) => r.key === 'staff_rep').ils, null); assert.equal(b.expense_mix.partial, true);
});

test('staffAllowed: the shared key is the owner; a signed-in manager only while the owner\'s switch is on; errors close', async () => {
  const req = (who) => new Request('https://go.ishur.io/api/ops/bills', { headers: who ? { 'x-ishur-user': who, 'x-admin-key': 'k' } : { 'x-admin-key': 'k' } });
  const kv = (init) => ({ ...memKV(init), list: async () => ({ keys: [], list_complete: true }) });
  assert.equal(await staffAllowed({ ADMIN_KEY: 'k', RATE: kv() }, req(''), 'k'), true);
  assert.equal(await staffAllowed({ ADMIN_KEY: 'k', RATE: kv() }, req('richardtomskiy@gmail.com'), 'k'), true, 'the owner');
  assert.equal(await staffAllowed({ ADMIN_KEY: 'k', RATE: kv() }, req('shalevdrix3@gmail.com'), 'k'), false, 'the manager, switch off');
  assert.equal(await staffAllowed({ ADMIN_KEY: 'k', RATE: kv({ crewcfg: JSON.stringify({ manager_sees_pay: true }) }) }, req('shalevdrix3@gmail.com'), 'k'), true, 'the manager, switch on');
  assert.equal(await staffAllowed({ ADMIN_KEY: 'k' }, req('shalevdrix3@gmail.com'), 'k'), false, 'no KV → closed');
  assert.equal(await staffAllowed({ ADMIN_KEY: 'k', RATE: kv() }, req('stranger@x.com'), 'k'), false);
});

test('readStaff on an empty KV: no workers → zero, not an error', async () => {
  const b = await buildBills({ RATE: memKV() }, d, { now: Date.parse(asOf), fresh: true, seesStaff: true, deps: { ...deps, readStaff: undefined } });
  assert.equal(b.staff.error, ''); assert.equal(b.staff.earned, 0); assert.deepEqual(b.staff.roles.map((r) => r.people.length), [0, 0]);
});
