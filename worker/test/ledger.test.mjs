/* worker/ledger.js — the "תנועות" tab. Rows per source, the id rule, dedupe, corrections, the failure path,
   and the reconcile: the tab's four totals equal the money page's (assets/pnl-journal.js) and ops-money's on one fixture. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLedgerRows, ledgerTotals, dealRows, payKey, isDemoDeal, diffRows, parseHave, appendRequest, headerRequest, topRows, rowCells, daySerial, serialDay, sweepHealth, sweepWindow,
  ledgerOn, ledgerOnIpn, ledgerTick, ledgerAction, requestSweep, LEDGER_TAB, LEDGER_HEADER, FIRST_ROW } from '../ledger.js';
import { revenueEntries, incomeDays, vatOf, feeOf, FEE_DEFAULT } from '../ops-money.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const g = {}; runInNewContext(readFileSync(join(HERE, '../../assets/pnl-journal.js'), 'utf8'), { window: g, self: g, globalThis: g });
const Journal = g.IshurJournal || Object.values(g)[0];
const r2 = (x) => Math.round(x * 100) / 100;
const parsePaidDesc = (d) => { const m = String(d).match(/(\d{2,4})\s*(?:מוזמנים|רשומות)/); if (!m) return null; const hx = d.match(/(\d)\s*דיילות/); return { tier: +m[1], hostess: hx ? +hx[1] : 0 }; };
const pay = (desc, sum, ref, extra = {}) => ({ kind: 'pay', ts: Date.parse((extra.day || '2026-11-18') + 'T10:30:00Z'), id: 'a' + ref, data: { ipn: { paymentDesc: desc, paymentSum: String(sum), asmachta: ref, payerPhone: extra.phone || '05011' + ref.slice(-5), fullName: extra.name || 'לקוח ' + ref, paymentType: extra.type || '' } } });

/* ── a fixture shaped like the real /api/cost-log answer, with its income built by ops-money itself ── */
function fixture() {
  const rows = [pay('500 רשומות הכל כלול כולל 2 דיילות', 1990, '530000001', { name: 'שיר מדמוני' }), pay('200 מוזמנים בסיס', 199, '170000002', { day: '2026-11-17', name: 'מיכל' }),
    pay('תוספת 50 מוזמנים · ab12cd34', 35, '530000003', { day: '2026-11-20', name: 'דנה' }), pay('תמיכה חודשית', 295, '530000009', { name: 'לקוח אוטוסקייל' })];
  const events = [{ paid: true, paid_day: '2026-10-27', sum: 199, tok8: '09806420', phone: '972500000001', name: 'נועה ויונתן', plan: 'הכל כלול', ref: '' },
    { paid: true, paid_day: '2026-10-30', sum: 449, tok8: 'feed0001', phone: '972500000002', name: 'רון ומאיה', plan: 'פרמיום', ref: '530000077' },
    { paid: true, paid_day: '2026-10-31', sum: 95, tok8: 'feed0002', phone: '972500000003', name: 'ברית לאורי', plan: 'בסיס', ref: 'BIT-1' }];
  const entries = revenueEntries(rows, events, { parsePaidDesc });
  const cost = { ok: true, income_truncated: false, income: incomeDays(entries, { cfg: FEE_DEFAULT, actual: {} }),
    days: [{ date: '2026-10-30', wa_out: 40, wa_tmpl: 30, wa_cost_usd_cents: 15.9, shir_cost_usd_cents: 63.7316786 },
      { date: '2026-11-17', wa_out: 217, wa_tmpl: 131, wa_cost_usd_cents: 69.43, wa_cost_ils: 2.57, shir_cost_usd_cents: 1350, shir_usage_usd_cents: 12.5 },
      { date: '2026-11-18', wa_out: 10, wa_tmpl: 4, wa_cost_usd_cents: 2.12, shir_cost_usd_cents: 0, shir_usage_usd_cents: 44 },
      { date: '2026-11-20', wa_out: 46, wa_tmpl: 28, wa_cost_usd_cents: 14.84, shir_cost_usd_cents: 0, shir_usage_usd_cents: 0 }],
    fixed: { '2026-10': [{ name: 'Make · מנוי', ils: 101.01, day: 24, actual: true, ref: '2646-5503' }, { name: 'Anthropic · מנוי', ils: 740, day: 21, actual: true, ref: '2440-8661' }],
      '2026-11': [{ name: 'SIM 4499 (נועה)', ils: 19.8, day: 10, approx: true }, { name: 'Monday', ils: 303.4, day: 10, approx: true }, { name: 'Make · קרדיטים נוספים', ils: 31.45, day: 2, actual: true, ref: '2627-6242' }, { name: 'עתידי', ils: 50, day: 28, approx: true }] },
    extras: [{ tok8: 'feed0001', name: 'רון ומאיה', id: 'x1', label: 'שכר דיילת', ils: 400, day: '2026-11-01' }],
    events: [{ token8: '09806420', client: 'דמו נועה ויונתן', name: 'נועה ויונתן', sum_ils: 199 }, { token8: 'feed0001', client: 'רון', name: 'רון ומאיה', sum_ils: 449 }] };
  const adByDay = { '2026-10-30': 61.337, '2026-11-17': 88.5, '2026-11-20': 12.25 };
  const topups = [{ ref: 'RT-551', day: '2026-11-17', vendor: 'retell', ils: 49.95, label: 'Retell · טעינת יתרה' }];
  return { cost, adByDay, topups, entries };
}
const OPT = { from: '2026-08-30', to: '2026-11-20', today: '2026-11-20' };

test('rows per source: payment + its Grow fee, metered per day, receipts, recurring, per-event cost', () => {
  const f = fixture(), { rows } = buildLedgerRows(f.cost, f.adByDay, { ...OPT, topups: f.topups });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  const p = by['pay:530000001'];
  assert.deepEqual([p.type, p.cat, p.amount, p.vat, p.day], ['הכנסה', 'חבילה', 1990, vatOf(1990), '2026-11-18']);
  assert.match(p.note, /דיילות ₪1990.*משוערת/); assert.match(p.src, /Grow · אשראי · 530000001/); assert.match(p.time, /^\d\d:\d\d$/);
  const fee = by['fee:530000001'];
  assert.deepEqual([fee.type, fee.cat, fee.amount, fee.vat], ['הוצאה', 'סליקה', -feeOf({ source: 'grow', ref: '530000001', sum: 1990 }, FEE_DEFAULT).ils, 0]);
  assert.equal(by['pay:170000002'].src.startsWith('Grow · ביט'), true);                 /* a 9-digit ref starting 17 is bit */
  assert.equal(by['pay:530000003'].cat, 'תוספת');
  assert.equal(by['pay:530000077'].amount, 449);                                        /* a sheet row that kept its Grow ref: the id is the Grow ref */
  assert.ok(by['fee:530000077'].amount < 0);
  assert.equal(by['pay:sheet:feed0002'].src, 'ישיר (לא דרך Grow)'); assert.equal(by['fee:sheet:feed0002'], undefined);
  assert.equal(rows.some((r) => /530000009/.test(r.id)), false);                        /* "תמיכה חודשית" is AutoScale's, as on the money page */
  assert.deepEqual([by['wa:2026-10-30'].amount, by['wa:2026-10-30'].cat, by['wa:2026-10-30'].note], [-0.59, 'וואטסאפ', 'הערכה לפי מספר התבניות']);
  assert.equal(by['wa:2026-11-17'].note, '');
  assert.equal(by['calls:2026-10-30'].amount, -2.36);                                   /* a month with no top-up: usage per day */
  assert.equal(by['calls:2026-11-17'], undefined);                                      /* a month with a top-up: the receipt, once */
  assert.deepEqual([by['vexp:RT-551'].cat, by['vexp:RT-551'].amount, by['vexp:RT-551'].day], ['שיחות', -49.95, '2026-11-17']);
  assert.deepEqual([by['ads:2026-10-30'].amount, by['ads:2026-10-30'].cat], [-61.34, 'פרסום']);
  assert.deepEqual([by['vexp:2646-5503'].cat, by['vexp:2646-5503'].amount, by['vexp:2646-5503'].day], ['ספק', -101.01, '2026-10-24']);
  assert.deepEqual([by['fixed:2026-11:Monday'].cat, by['fixed:2026-11:Monday'].amount, by['fixed:2026-11:Monday'].note], ['קבועות', -303.4, 'הערכה עד שתגיע קבלה']);
  assert.equal(rows.some((r) => /עתידי/.test(r.desc)), false);                           /* a charge day that has not come yet */
  assert.deepEqual([by['evx:feed0001:x1'].cat, by['evx:feed0001:x1'].amount], ['דיילות', -400]);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  assert.ok(rows.every((r) => (r.type === 'הכנסה') === (r.amount > 0) && LEDGER_HEADER.length === rowCells(r).length));
  assert.ok(by['wa:2026-11-20'].open && by['ads:2026-11-20'].open && !by['wa:2026-11-18'].open && !by['pay:530000003'].open);   /* today's metered costs are still open */
});

test('the demo event is left out by token or a name that STARTS with דמו; "שיר מדמוני" is a real client', () => {
  const f = fixture(), { rows, excluded } = buildLedgerRows(f.cost, f.adByDay, OPT);
  assert.deepEqual(excluded, [{ day: '2026-10-27', name: 'נועה ויונתן', sum: 199, vat: 30.36, fee: 0, why: 'demo' }]);
  assert.equal(rows.some((r) => /09806420/.test(r.id)), false);
  assert.ok(rows.some((r) => /שיר מדמוני/.test(r.desc) && r.amount === 1990));
  assert.equal(isDemoDeal({ name: 'שיר מדמוני', sum: 1990, method: 'card', tok8: 'aaaa0000' }, f.cost.events), false);
  assert.equal(isDemoDeal({ name: 'דמו בדיקה', sum: 1 }, []), true);
  /* an answer from before this build: no token on the deal, matched to the demo event's own row */
  assert.equal(isDemoDeal({ name: 'נועה ויונתן', desc: 'הכל כלול', sum: 199, fee: 0, method: 'direct' }, f.cost.events), true);
  assert.equal(isDemoDeal({ name: 'מירי', desc: '200 מוזמנים בסיס', sum: 199, fee: 5.4, method: 'bit' }, f.cost.events), false);
});

test('one id rule: Grow ref, then the sheet row\'s Grow ref, then sheet:tok8; none → weak', () => {
  assert.equal(payKey({ source: 'grow', ref: '53' }), '53');
  assert.equal(payKey({ source: 'sheet', ref: 'sheet:aa', grow_ref: '99', tok8: 'aa' }), '99');
  assert.equal(payKey({ source: 'sheet', ref: 'sheet:aa', tok8: 'aa' }), 'sheet:aa');
  assert.equal(payKey({ name: 'x', sum: 5 }), '');
  const w = dealRows('2026-11-01', { name: 'x', sum: 199, fee: 4.71, method: 'card' }, 2);
  assert.deepEqual(w.map((r) => [r.id, r.weak]), [['pay:~2026-11-01:199:2', true], ['fee:~2026-11-01:199:2', true]]);
});

test('reconcile: the tab\'s totals = the money page\'s totals = ops-money, on the same fixture', () => {
  const f = fixture();
  /* the money page: assets/pnl-journal.js over the same two answers */
  const page = Journal.totals(Journal.buildLines(f.cost, f.adByDay, 3.7, OPT.today), OPT.from, OPT.to);
  const DEMO_IN = { ...OPT, includeDemo: true };                    /* the page counts the demo event; the tab does not */
  const all = ledgerTotals(buildLedgerRows(f.cost, f.adByDay, DEMO_IN).rows);
  assert.equal(all.income, page.rev);
  assert.equal(all.vat, page.vat);
  assert.ok(Math.abs(all.expenses - page.total) <= 0.03, `expenses ${all.expenses} vs page ${page.total}`);   /* the page rounds a day, the tab rounds a row */
  assert.ok(Math.abs(all.profit_after_vat - page.net) <= 0.03);
  assert.equal(all.profit_before_vat, r2(all.income - all.expenses));
  assert.equal(all.profit_after_vat, r2(all.income - all.expenses - all.vat));
  /* ops-money: the same payments, their VAT and their fees */
  assert.equal(all.income, r2(f.entries.reduce((t, e) => t + e.sum, 0)));
  assert.equal(all.vat, r2(f.entries.reduce((t, e) => t + vatOf(e.sum), 0)));
  const fees = buildLedgerRows(f.cost, f.adByDay, DEMO_IN).rows.filter((r) => r.cat === 'סליקה').reduce((t, r) => t - r.amount, 0);
  assert.equal(r2(fees), r2(f.entries.reduce((t, e) => t + feeOf(e, FEE_DEFAULT, {}).ils, 0)));
  /* the tab itself: the demo's ₪199 and its VAT are out, nothing else moves */
  const led = ledgerTotals(buildLedgerRows(f.cost, f.adByDay, OPT).rows);
  assert.deepEqual([r2(all.income - led.income), r2(all.vat - led.vat), r2(all.expenses - led.expenses)], [199, 30.36, 0]);
  /* call top-ups as receipts instead of per-day sums: the same money */
  const top = ledgerTotals(buildLedgerRows(f.cost, f.adByDay, { ...OPT, topups: f.topups }).rows);
  assert.ok(Math.abs(top.expenses - led.expenses) <= 0.01);
});

test('the sheet payload: amounts and dates are numbers, text is never a formula, the totals are formulas over open ranges', () => {
  const row = { day: '2026-11-18', time: '12:30', type: 'הכנסה', cat: 'חבילה', desc: '=HYPERLINK("http://x","y")', amount: 1990, vat: 303.56, src: '+972', id: 'pay:1', note: '@x' };
  const req = appendRequest(77, [row]).appendCells;
  assert.equal(req.sheetId, 77); assert.match(req.fields, /userEnteredValue/);
  const v = req.rows[0].values;
  assert.equal(v[0].userEnteredValue.numberValue, daySerial('2026-11-18')); assert.equal(v[0].userEnteredFormat.numberFormat.type, 'DATE');
  assert.equal(serialDay(daySerial('2026-11-18')), '2026-11-18'); assert.equal(daySerial('1899-12-31'), 1);
  assert.equal(v[5].userEnteredValue.numberValue, 1990); assert.equal(v[6].userEnteredValue.numberValue, 303.56);
  for (const i of [1, 2, 3, 4, 7, 8, 9]) { assert.equal(typeof v[i].userEnteredValue.stringValue, 'string'); assert.equal(v[i].userEnteredValue.formulaValue, undefined); }
  assert.equal(v[4].userEnteredValue.stringValue, row.desc);
  const t = topRows();
  assert.equal(t.length, FIRST_ROW - 1); assert.deepEqual(t[3], LEDGER_HEADER);
  assert.match(t[1][0], /^=SUMIFS\(F5:F,C5:C,"הכנסה",A5:A,/); assert.match(t[1][1], /^=-SUMIFS\(F5:F,C5:C,"הוצאה",A5:A,/);   /* by type: a reversed expense is positive and still an expense */
  assert.match(t[1][2], /^=SUMIFS\(G5:G,/);                         /* VAT = the per-row column summed, not income×18/118 */
  assert.deepEqual([t[1][3], t[1][4]], ['=A2-B2', '=D2-C2']);
  const h = headerRequest(77).updateCells.rows;
  assert.equal(h[1].values[0].userEnteredValue.formulaValue, t[1][0]); assert.equal(h[3].values[5].userEnteredValue.stringValue, 'סכום ₪');
});

test('diffRows: a written id is never added again; a changed amount gets a correction; an estimate that vanished is reversed; a payment never', () => {
  const have = parseHave([[daySerial('2026-11-10'), '', 'הוצאה', 'קבועות', 'Monday', -303.4, 0, '', 'fixed:2026-11:Monday'], [daySerial('2026-11-17'), '', 'הוצאה', 'וואטסאפ', '', -2, 0, '', 'wa:2026-11-17'],
    [daySerial('2026-11-17'), '', 'הוצאה', 'וואטסאפ', '', -0.57, 0, '', 'wa:2026-11-17~2'], [daySerial('2026-11-18'), '10:00', 'הכנסה', 'חבילה', '', 1990, 303.56, '', 'pay:GONE'],
    [daySerial('2026-09-01'), '', 'הוצאה', 'פרסום', '', -50, 0, '', 'ads:2026-09-01'], ['', '', '', '', '', '', '', '', '']]);
  assert.deepEqual(have.get('wa:2026-11-17'), { sum: -2.57, vat: 0, n: 2, day: '2026-11-17' });
  const want = [{ day: '2026-11-17', time: '', type: 'הוצאה', cat: 'וואטסאפ', desc: 'd', amount: -3, vat: 0, src: 's', id: 'wa:2026-11-17', note: '' },
    { day: '2026-11-12', time: '', type: 'הוצאה', cat: 'ספק', desc: 'Monday · חיוב', amount: -310, vat: 0, src: 'קבלה M1', id: 'vexp:M1', note: '', weak: undefined, open: undefined }];
  const addOnly = diffRows(want, new Map(have), {});
  assert.deepEqual(addOnly.map((r) => r.id), ['vexp:M1']); assert.equal('weak' in addOnly[0], false);
  const out = diffRows(want, have, { correct: true, reverse: { from: '2026-10-01', to: '2026-11-20' } });
  assert.deepEqual(out.map((r) => [r.id, r.amount]), [['wa:2026-11-17~3', -0.43], ['vexp:M1', -310], ['fixed:2026-11:Monday~2', 303.4]]);
  assert.match(out[0].note, /תיקון: הסכום עודכן מ-2\.57 ל-3\.00/); assert.equal(out[2].day, '2026-11-10'); assert.equal(out[2].type, 'הוצאה');   /* a reversed expense stays an expense (positive amount), so the income total does not grow */
  assert.deepEqual(ledgerTotals(out), { income: 0, expenses: 7.03, vat: 0, profit_before_vat: -7.03, profit_after_vat: -7.03, rows: 3 });
  assert.equal(out.some((r) => /pay:GONE|ads:2026-09-01/.test(r.id)), false);            /* a payment is never reversed; neither is a row outside the window */
  assert.deepEqual(diffRows(want, have, { correct: true, reverse: { from: '2026-10-01', to: '2026-11-20' } }), []);   /* a second pass over the result adds nothing */
});

test('a sweep needs a whole read', () => {
  const ok = { cost: { ok: true, income_truncated: false, days: [{}], income: { d: {} } }, ads_ok: true, adByDay: { '2026-11-01': 5 } };
  assert.equal(sweepHealth(ok), '');
  assert.equal(sweepHealth(null), 'cost-log-failed');
  assert.equal(sweepHealth({ ...ok, cost: { ...ok.cost, income_truncated: true } }), 'income-truncated');
  assert.equal(sweepHealth({ ...ok, cost: { ...ok.cost, days: [] } }), 'cost-days-empty');
  assert.equal(sweepHealth({ ...ok, cost: { ...ok.cost, income: {} } }), 'income-empty');
  assert.equal(sweepHealth({ ...ok, ads_ok: false }), 'meta-ads-failed');
  assert.deepEqual(sweepWindow('2026-01-05'), { from: '2025-12-01', to: '2026-01-05' });
});

/* ── I/O: a KV, and a Google Sheets behind the BRAIN_HOOK pass-through ── */
function kv(init = {}) { const m = new Map(Object.entries(init)); return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async (k) => { m.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true }) }; }
function sheet({ failRead = false, failAppend = false } = {}) {
  const s = { tabs: [{ properties: { title: 'אירועים', sheetId: 0 } }], rows: [], top: null, calls: [], appends: 0, failRead, failAppend, lostAnswer: false };
  s.fetch = async (url, init) => {
    const b = JSON.parse(init.body), p = b.payload ? JSON.parse(b.payload) : null; s.calls.push(b.url + (b.method ? ' ' + b.method : ''));
    const J = (o, status = 200) => new Response(JSON.stringify(o), { status });
    if (/values:batchGet$/.test(b.url)) {
      if (s.failRead) return J({ error: 'x' }, 500);
      assert.equal(b.qv1, `'${LEDGER_TAB}'!A5:I`); assert.equal(b.qv2, 'UNFORMATTED_VALUE');
      return J({ valueRanges: [{ values: s.rows.map((r) => r.map((c) => (c.userEnteredValue.numberValue !== undefined ? c.userEnteredValue.numberValue : c.userEnteredValue.stringValue))) }] });
    }
    if (/:batchUpdate$/.test(b.url)) {
      const q = p.requests[0];
      if (q.addSheet) { s.tabs.push({ properties: { title: q.addSheet.properties.title, sheetId: 4242 } }); s.created = q.addSheet.properties; return J({ replies: [{ addSheet: { properties: { sheetId: 4242 } } }] }); }
      if (q.updateCells) { s.top = q.updateCells; return J({ replies: [{}] }); }
      if (q.appendCells) { if (s.failAppend) return J({ error: 'quota' }, 429); s.appends++; s.rows.push(...q.appendCells.rows.map((r) => r.values)); return s.lostAnswer ? J({ error: 'timeout' }, 502) : J({ replies: [{}] }); }
    }
    return J({ sheets: s.tabs });
  };
  return s;
}
const ON = { 'cfg:ledger_tab': JSON.stringify({ value: 'on' }) };
const envOf = (init = {}) => ({ RATE: kv(init), BRAIN_HOOK: 'https://hook.test/brain' });
const flat = { paymentDesc: '200 מוזמנים בסיס', paymentSum: '199', asmachta: '531234567', payerPhone: '0501234567', fullName: 'יעל כהן', paymentType: 'אשראי' };
const depsOf = (s, more = {}) => { const alerts = []; return { alerts, fetcher: s.fetch, today: '2026-11-20', hour: 3, alert: async (env, where, what, detail, opts) => { alerts.push({ where, what, detail, opts }); }, ...more }; };

test('the switch is off by default: the IPN writes nothing and the tick is idle', async () => {
  const env = envOf(), s = sheet();
  assert.equal(await ledgerOn(env), false);
  assert.deepEqual(await ledgerOnIpn(env, flat, { parsePaidDesc }), { ok: true, skipped: 'off' });
  assert.equal(env.RATE.m.size, 0);
  assert.deepEqual(await ledgerTick(env, depsOf(s)), { ok: true, idle: 'off' });
  await requestSweep(env); assert.equal(env.RATE.m.size, 0); assert.equal(s.calls.length, 0);
  assert.equal(await ledgerOn(envOf({ 'cfg:ledger_tab': 'on' })), true); assert.equal(await ledgerOn(envOf({ 'cfg:ledger_tab': '{"value":"off"}' })), false);
});

test('an IPN → one queue key; the tick creates the tab, writes the two rows; a replayed IPN and a second tick add nothing', async () => {
  const env = envOf(ON), s = sheet(), deps = depsOf(s);
  const now = Date.parse('2026-11-20T10:15:00Z');
  assert.deepEqual(await ledgerOnIpn(env, flat, { parsePaidDesc, now }), { ok: true, rows: 2 });
  assert.equal([...env.RATE.m.keys()].filter((k) => k.startsWith('ledgerq:')).length, 1);
  assert.equal(s.calls.length, 0);                                   /* the IPN never talks to the sheet */
  const t = await ledgerTick(env, deps);
  assert.equal(t.ok, true); assert.equal(t.appended, 2);
  assert.equal(s.created.title, LEDGER_TAB); assert.equal(s.created.gridProperties.frozenRowCount, 4); assert.equal(s.created.rightToLeft, true);
  assert.equal(s.top.rows.length, 4); assert.equal(env.RATE.m.get('ledger:sid'), '4242');
  const ids = s.rows.map((r) => r[8].userEnteredValue.stringValue);
  assert.deepEqual(ids, ['pay:531234567', 'fee:531234567']);
  assert.deepEqual(s.rows.map((r) => r[5].userEnteredValue.numberValue), [199, -4.71]);
  assert.equal(s.rows[0][1].userEnteredValue.stringValue, '12:15'); assert.equal(s.rows[0][6].userEnteredValue.numberValue, 30.36);
  assert.equal([...env.RATE.m.keys()].some((k) => k.startsWith('ledgerq:')), false);
  /* Grow sends the same notification again; and an idle tick reads nothing */
  await ledgerOnIpn(env, flat, { parsePaidDesc, now: now + 60e3 });
  assert.equal((await ledgerTick(env, deps)).appended, 0); assert.equal(s.rows.length, 2);
  const n = s.calls.length; assert.deepEqual(await ledgerTick(env, deps), { ok: true, idle: 'empty' }); assert.equal(s.calls.length, n);
  /* not ishur's money, and a notification with no reference: nothing is queued */
  assert.equal((await ledgerOnIpn(env, { ...flat, paymentDesc: 'תמיכה חודשית' }, { parsePaidDesc })).skipped, 'not-counted');
  assert.equal((await ledgerOnIpn(env, { paymentSum: '50', paymentDesc: 'x' }, { parsePaidDesc })).skipped, 'not-counted');
  assert.equal([...env.RATE.m.keys()].some((k) => k.startsWith('ledgerq:')), false);
});

test('the IPN path never throws, whatever the KV does', async () => {
  const boom = { RATE: { get: async () => { throw new Error('kv down'); }, put: async () => { throw new Error('kv down'); } } };
  assert.deepEqual(await ledgerOnIpn(boom, flat, { parsePaidDesc }), { ok: true, skipped: 'off' });
  const half = envOf(ON); half.RATE.put = async () => { throw new Error('kv full'); };
  assert.equal((await ledgerOnIpn(half, flat, { parsePaidDesc })).ok, false);
  assert.equal((await ledgerOnIpn(envOf(ON), null, { parsePaidDesc })).ok, true);
});

test('the sheet refuses: the rows stay queued, Slack hears on the 3rd failed tick, and the retry writes them once', async () => {
  for (const mode of ['failRead', 'failAppend']) {
    const env = envOf(ON), s = sheet({ [mode]: true }), deps = depsOf(s);
    await ledgerOnIpn(env, flat, { parsePaidDesc });
    for (let i = 1; i <= 3; i++) { const t = await ledgerTick(env, deps); assert.deepEqual([t.ok, t.fails, t.pending], [false, i, 2]); assert.match(t.why, mode === 'failRead' ? /read-failed/ : /append-failed/); }
    assert.equal(deps.alerts.length, 1); assert.equal(deps.alerts[0].where, 'גיליון תנועות'); assert.equal(deps.alerts[0].opts.key, 'ledger_tab_fail');
    assert.equal([...env.RATE.m.keys()].filter((k) => k.startsWith('ledgerq:')).length, 1); assert.equal(s.rows.length, 0);
    assert.equal(env.RATE.m.has('ledger:lock'), false);
    s[mode] = false;
    assert.equal((await ledgerTick(env, deps)).appended, 2); assert.equal(s.rows.length, 2); assert.equal(env.RATE.m.has('ledger:fails'), false);
    assert.equal([...env.RATE.m.keys()].some((k) => k.startsWith('ledgerq:')), false);
  }
});

test('a write whose answer was lost is not written twice: the next tick finds the rows in the tab', async () => {
  const env = envOf(ON), s = sheet(), deps = depsOf(s);
  await ledgerOnIpn(env, flat, { parsePaidDesc });
  s.lostAnswer = true;
  assert.equal((await ledgerTick(env, deps)).ok, false); assert.equal(s.rows.length, 2);       /* Google applied it, we never heard */
  s.lostAnswer = false;
  const t = await ledgerTick(env, deps);
  assert.deepEqual([t.ok, t.appended], [true, 0]); assert.equal(s.rows.length, 2); assert.equal(s.appends, 1);
});

test('the daily sweep: yesterday\'s metered rows, a receipt that replaces its estimate, a changed amount; today\'s open rows wait; a partial read writes nothing', async () => {
  const env = envOf(ON), s = sheet(), f = fixture();
  let data = { cost: f.cost, adByDay: f.adByDay, ads_ok: true, topups: f.topups };
  const deps = depsOf(s, { hour: 9, sweepData: async () => data });
  const t1 = await ledgerTick(env, deps);
  assert.equal(t1.swept, true); assert.equal(env.RATE.m.get('ledger:swept:2026-11-20'), '1');
  const ids = () => s.rows.map((r) => r[8].userEnteredValue.stringValue), sum = () => r2(s.rows.reduce((t, r) => t + r[5].userEnteredValue.numberValue, 0));
  /* the window is the previous month onward; today's WhatsApp and ads are not closed yet */
  assert.ok(ids().includes('wa:2026-11-17') && ids().includes('fixed:2026-11:Monday') && ids().includes('pay:530000003') && ids().includes('vexp:RT-551'));
  assert.equal(ids().includes('wa:2026-11-20') || ids().includes('ads:2026-11-20'), false);
  const want1 = r2(buildLedgerRows(f.cost, f.adByDay, { from: '2026-10-01', to: '2026-11-20', today: '2026-11-20', topups: f.topups }).rows.filter((r) => !r.open).reduce((t, r) => t + r.amount, 0));
  assert.equal(sum(), want1);
  /* same day, nothing asked: no second sweep, no read */
  const n = s.calls.length; assert.deepEqual(await ledgerTick(env, deps), { ok: true, idle: 'empty' }); assert.equal(s.calls.length, n);
  /* Monday's receipt arrives (the page drops the estimate), and the WhatsApp cost of the 17th is rebuilt */
  const cost2 = JSON.parse(JSON.stringify(f.cost));
  cost2.fixed['2026-11'] = cost2.fixed['2026-11'].filter((x) => x.name !== 'Monday').concat([{ name: 'Monday · חיוב', ils: 310, day: 12, actual: true, ref: 'MON-9' }]);
  cost2.days.find((d) => d.date === '2026-11-17').wa_cost_usd_cents = 100;
  data = { ...data, cost: cost2 };
  await requestSweep(env);
  const before = s.rows.length, t2 = await ledgerTick(env, deps);
  assert.equal(t2.appended, 3);
  assert.deepEqual(ids().slice(before).sort(), ['fixed:2026-11:Monday~2', 'vexp:MON-9', 'wa:2026-11-17~2']);
  const want2 = r2(buildLedgerRows(cost2, f.adByDay, { from: '2026-10-01', to: '2026-11-20', today: '2026-11-20', topups: f.topups }).rows.filter((r) => !r.open).reduce((t, r) => t + r.amount, 0));
  assert.equal(sum(), want2);                                       /* append-only, and still the page's numbers */
  assert.equal(env.RATE.m.has('ledger:sweep'), false);
  /* a partial read (income cut short): nothing is written, nothing is reversed, the request stays */
  data = { ...data, cost: { ...cost2, income_truncated: true, income: {} } };
  await requestSweep(env);
  const len = s.rows.length, t3 = await ledgerTick(env, deps);
  assert.deepEqual([t3.ok, t3.why], [false, 'sweep:income-truncated']); assert.equal(s.rows.length, len); assert.equal(env.RATE.m.get('ledger:sweep'), '1');
  /* an income answer with no refs (cached before this build) is read again fresh; still none → nothing written */
  const stale = JSON.parse(JSON.stringify(cost2)); for (const d of Object.values(stale.income)) d.deals = d.deals.map(({ ref, tok8, source, grow_ref, ...x }) => x);
  assert.equal(env.RATE.m.get('ledger:sweepwait'), '1'); env.RATE.m.delete('ledger:sweepwait');   /* the unhealthy read set an hour's wait; that hour has passed */
  const asked = []; const deps2 = depsOf(s, { hour: 9, sweepData: async (o) => { asked.push(o.fresh); return { cost: o.fresh ? cost2 : stale, adByDay: f.adByDay, ads_ok: true, topups: f.topups }; } });
  const t4 = await ledgerTick(env, deps2);
  assert.deepEqual(asked, [false, true]); assert.deepEqual([t4.ok, t4.appended], [true, 0]);
});

test('/api/ledger: preview writes nothing; backfill needs the switch and the typed confirm, and a second backfill adds nothing', async () => {
  const f = fixture(), s = sheet();
  const mk = (env) => depsOf(s, { sweepData: async () => ({ cost: f.cost, adByDay: f.adByDay, ads_ok: true, topups: f.topups }) });
  const off = envOf();
  const pv = await ledgerAction(off, { action: 'preview', from: '2026-08-30', to: '2026-11-20' }, mk(off));
  assert.equal(pv.ok, true); assert.equal(pv.totals.rows, pv.rows.length); assert.equal(pv.excluded.length, 1); assert.equal(pv.weak_ids, 0);
  assert.ok(pv.totals_closed_days.rows < pv.totals.rows); assert.equal(s.calls.length, 0); assert.equal(off.RATE.m.size, 0);
  assert.equal((await ledgerAction(off, { action: 'backfill', confirm: 'ledger' }, mk(off))).error, 'switch-off'); assert.equal(s.calls.length, 0);
  const env = envOf(ON);
  assert.equal((await ledgerAction(env, { action: 'backfill' }, mk(env))).error, 'confirm-required'); assert.equal(s.rows.length, 0);
  const b1 = await ledgerAction(env, { action: 'backfill', from: '2026-08-30', to: '2026-11-20', confirm: 'ledger' }, mk(env));
  assert.equal(b1.written.appended, b1.totals_closed_days.rows); assert.equal(s.rows.length, b1.totals_closed_days.rows);
  assert.equal(r2(s.rows.reduce((t, r) => t + r[5].userEnteredValue.numberValue, 0)), r2(b1.totals_closed_days.income - b1.totals_closed_days.expenses));
  const b2 = await ledgerAction(env, { action: 'backfill', from: '2026-08-30', to: '2026-11-20', confirm: 'ledger' }, mk(env));
  assert.equal(b2.written.appended, 0); assert.equal(s.rows.length, b1.totals_closed_days.rows);
  const st = await ledgerAction(env, { action: 'status' }, mk(env));
  assert.deepEqual([st.on, st.queued, st.fails, st.tab], [true, 0, 0, LEDGER_TAB]);
  assert.equal((await ledgerAction(env, { action: 'nope' }, mk(env))).error, 'unknown-action');
});

test('a payment that aged out of the 45-day log: the sweep leaves old payment rows alone, and a sheet-only twin is not added twice', async () => {
  /* written live under its Grow reference; two months later the page only knows the sheet row (no reference kept in the sheet) */
  const have = parseHave([[daySerial('2026-09-10'), '10:00', 'הכנסה', 'חבילה', 'דנה', 449, 68.49, 'Grow', 'pay:530000111'], [daySerial('2026-09-10'), '', 'הוצאה', 'סליקה', '', -8.83, 0, 'Grow', 'fee:530000111']]);
  const aged = dealRows('2026-09-10', { name: 'דנה ואבי', desc: 'פרמיום', sum: 449, fee: 0, method: 'direct', ref: 'sheet:feed0009', tok8: 'feed0009', source: 'sheet' });
  assert.deepEqual(diffRows(aged, have, {}), []);                                        /* the backfill run again: same day, same sum → the same payment */
  const other = dealRows('2026-09-10', { name: 'אחר', desc: 'בסיס', sum: 199, fee: 0, method: 'direct', ref: 'sheet:feed0010', tok8: 'feed0010', source: 'sheet' });
  assert.deepEqual(diffRows([...aged, ...other], have, {}).map((r) => r.id), ['pay:sheet:feed0010']);
  /* two real payments of the same day and sum, one already written: only one twin is swallowed */
  const two = [...aged, ...dealRows('2026-09-10', { name: 'שני', sum: 449, fee: 0, method: 'direct', tok8: 'feed0011', source: 'sheet' })];
  assert.deepEqual(diffRows(two, parseHave([[daySerial('2026-09-10'), '', 'הכנסה', 'חבילה', '', 449, 68.49, '', 'pay:530000111']]), {}).map((r) => r.id), ['pay:sheet:feed0011']);
  /* the sweep: a payment row older than PAY_SWEEP_DAYS is neither added nor corrected */
  const env = envOf(ON), s = sheet(), f = fixture();
  const deps = depsOf(s, { hour: 9, today: '2026-12-15', sweepData: async () => ({ cost: f.cost, adByDay: { ...f.adByDay, '2026-12-01': 5 }, ads_ok: true, topups: [] }) });
  const t = await ledgerTick(env, deps);
  assert.equal(t.ok, true);
  const ids = s.rows.map((r) => r[8].userEnteredValue.stringValue);
  assert.ok(ids.includes('pay:530000001') && ids.includes('fee:530000001'));               /* 18/11: 27 days back, inside the log */
  assert.equal(ids.some((x) => /^(pay|fee):(530000077|sheet:feed0002)/.test(x)), false);    /* 30-31/10: 45+ days back, left to the backfill */
  assert.ok(ids.includes('vexp:2627-6242'));                                               /* receipts have stable ids: the whole window */
});

test('a sweep that wants a mass of corrections writes nothing and says so; Meta answering nothing is not "no spend"; an unhealthy sweep waits an hour', async () => {
  const env = envOf(ON), s = sheet(), f = fixture();
  const days = []; for (let i = 1; i <= 28; i++) for (const m of ['2026-10', '2026-11']) days.push({ date: `${m}-${String(i).padStart(2, '0')}`, wa_out: 5, wa_tmpl: 5, wa_cost_usd_cents: 100, shir_cost_usd_cents: 0 });
  const cost = { ...f.cost, days };
  let data = { cost, adByDay: f.adByDay, ads_ok: true, topups: [] };
  const deps = depsOf(s, { hour: 9, today: '2026-11-29', sweepData: async () => data });
  assert.equal((await ledgerTick(env, deps)).ok, true);
  const n = s.rows.length; assert.ok(n > 56);
  /* one KV prefix came back short: every WhatsApp day reads 0 */
  data = { ...data, cost: { ...cost, days: days.map((d) => ({ ...d, wa_cost_usd_cents: 0 })) } };
  await requestSweep(env);
  const t = await ledgerTick(env, deps);
  assert.deepEqual([t.ok, t.why, t.appended], [false, 'sweep:too-many-changes:56', 0]); assert.equal(s.rows.length, n);
  assert.equal(deps.alerts.length, 1); assert.equal(deps.alerts[0].opts.key, 'ledger_tab_sweep'); assert.equal(env.RATE.m.get('ledger:sweep'), '1');
  /* not tried again on the next tick (an hour's wait), and no read of the sheet */
  let asked = 0; const deps2 = { ...deps, sweepData: async () => { asked++; return data; } };
  const c = s.calls.length; assert.deepEqual(await ledgerTick(env, deps2), { ok: true, idle: 'empty' }); assert.equal(asked, 0); assert.equal(s.calls.length, c);
  /* Richard confirms the change is real: the forced sweep writes the corrections */
  const forced = await ledgerAction(env, { action: 'sweep', force: true }, deps2);
  assert.equal(forced.appended, 56); assert.equal(asked, 1);
  /* Meta ok but with no rows at all */
  assert.equal(sweepHealth({ cost: f.cost, adByDay: {}, ads_ok: true }), 'meta-ads-empty');
  const env2 = envOf(ON), s2 = sheet(), d3 = depsOf(s2, { hour: 9, sweepData: async () => ({ cost: f.cost, adByDay: {}, ads_ok: true, topups: [] }) });
  const u = await ledgerTick(env2, d3);
  assert.deepEqual([u.ok, u.why], [false, 'sweep:meta-ads-empty']); assert.equal(s2.rows.length, 0); assert.equal(env2.RATE.m.get('ledger:sweepwait'), '1');
});

test('a backfill that could not write (another tick holds the lock) is a failure, not a quiet success', async () => {
  const f = fixture(), s = sheet(), env = envOf({ ...ON, 'ledger:lock': '1' });
  const out = await ledgerAction(env, { action: 'backfill', confirm: 'ledger', from: '2026-08-30', to: '2026-11-20' }, depsOf(s, { sweepData: async () => ({ cost: f.cost, adByDay: f.adByDay, ads_ok: true, topups: f.topups }) }));
  assert.deepEqual([out.ok, out.error], [false, 'not-written:locked']); assert.equal(s.rows.length, 0);
});
