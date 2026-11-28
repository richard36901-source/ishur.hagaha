// node --test worker/test/ledger-routes.test.mjs — the "תנועות" tab through the worker itself:
// the Grow IPN route queues one key (only with the switch on), /api/ledger is admin-only, and its preview is
// built from the worker's own cost log + Meta read. Everything outbound is stubbed; nothing leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
const ilDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(t));
const day = (n) => ilDay(Date.now() - n * 864e5);
const TOK = 'a1b2c3d4-0000-4000-8000-000000000001', DEMO = '09806420-0000-4000-8000-000000000002';
function snapshot() {
  const ev = (token, client, sum, paidDaysAgo) => { const r = Array(50).fill(''); r[1] = token; r[2] = client; r[3] = '972501112233'; r[5] = 'חתונה'; r[6] = day(-20); r[7] = 'כן'; r[8] = String(sum); r[25] = day(paidDaysAgo) + ' 10:00'; r[31] = 'פרמיום'; r[34] = client; return r; };
  return { ok: true, events: { values: [ev(TOK, 'רון ומאיה', 449, 5), ev(DEMO, 'דמו נועה ויונתן', 199, 6)] }, guests: { values: [] }, leads: { values: [] } };
}
let realFetch, sheetCalls = 0;
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u === 'https://hook.test/status') return new Response(JSON.stringify(snapshot()));
    if (u === 'https://hook.test/brain') { sheetCalls++; return new Response('{}'); }
    if (/graph\.facebook\.com.*\/insights\?level=campaign&time_increment=1/.test(u)) return new Response(JSON.stringify({ data: [{ campaign_id: 'c1', spend: '61.5', date_start: day(3) }, { campaign_id: 'c2', spend: '10', date_start: day(3) }, { campaign_id: 'c1', spend: '7.25', date_start: day(0) }] }));
    return new Response('{}');
  };
});
after(() => { globalThis.fetch = realFetch; });
const envOf = (init = {}) => ({ ADMIN_KEY: 'k', GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/grow', HOOK_STATUS: 'https://hook.test/status', BRAIN_HOOK: 'https://hook.test/brain', META_ADS_TOKEN: 'mt', SLACK_ALERT_HOOK: 'https://hook.test/slack',
  RATE: kv({ ['wacost:' + day(3)]: '2.57', ['wastat:' + day(3)]: JSON.stringify({ out: 20, tmpl: 12 }), ['wastat:' + day(0)]: JSON.stringify({ out: 4, tmpl: 2 }), ['shircost:' + day(3)]: '150',
    ...Object.fromEntries(Array.from({ length: 50 }, (_, i) => ['payday:' + day(i + 2), '[]'])),   /* the payment log of past days, already read and kept (as in production; a cold start reads 12 days a call and says truncated) */
    fixedcosts: JSON.stringify([{ id: 'sim4499', name: 'SIM 4499 (נועה)', ils: 19.8, from_month: '2026-01', day: 1 }]), ...init }) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const post = (e, path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), e, ctx);
const flat = { paymentDesc: '200 מוזמנים בסיס', paymentSum: '199', asmachta: '531234567', payerPhone: '0501234567', fullName: 'יעל כהן' };
const queued = (e) => [...e.RATE.m.keys()].filter(k => k.startsWith('ledgerq:'));

test('the Grow IPN route: nothing queued with the switch off; one key with it on; the answer to Grow is the same either way', async () => {
  const off = envOf(), on = envOf({ 'cfg:ledger_tab': JSON.stringify({ value: 'on' }) });
  let c0 = sheetCalls; const a = await post(off, '/api/grow-ipn?k=gk', flat); const callsOff = sheetCalls - c0;
  c0 = sheetCalls; const b = await post(on, '/api/grow-ipn?k=gk', { ...flat, asmachta: '531234568' }); const callsOn = sheetCalls - c0;
  assert.equal(a.status, 200); assert.equal(b.status, 200); assert.equal(await a.text(), await b.text());
  assert.equal(queued(off).length, 0);
  assert.equal(queued(on).length, 1);
  const item = JSON.parse(on.RATE.m.get(queued(on)[0]));
  assert.equal(item.mode, 'add'); assert.deepEqual(item.rows.map(r => [r.id, r.amount]), [['pay:531234568', 199], ['fee:531234568', -4.71]]);
  assert.equal(callsOn, callsOff, 'the ledger adds no sheet call to the IPN (the payment path has its own, the same with the switch off)');
  assert.equal((await post(on, '/api/grow-ipn?k=wrong', flat)).status, 403); assert.equal(queued(on).length, 1);
});

test('/api/ledger: admin only; preview is built by the worker from its own cost log, Meta read and receipts, and writes nothing', async () => {
  const e = envOf();
  assert.equal((await post(e, '/api/ledger', { action: 'status' })).status, 403);
  const st = await (await post(e, '/api/ledger', { admin_key: 'k', action: 'status' })).json();
  assert.deepEqual([st.ok, st.on, st.queued], [true, false, 0]);
  const before = sheetCalls, keys = e.RATE.m.size;
  const pv = await (await post(e, '/api/ledger', { admin_key: 'k', action: 'preview', from: day(40), to: day(0) })).json();
  assert.equal(pv.ok, true, JSON.stringify(pv).slice(0, 300));
  const by = Object.fromEntries(pv.rows.map(r => [r.id, r]));
  assert.equal(by['pay:sheet:a1b2c3d4'].amount, 449);                                  /* the paid event of the sheet */
  /* 28/11: the money page itself now drops demo income (ops-money revenueEntries), so the demo never reaches the ledger;
     the ledger's own demo rule is still covered by the unit test in ledger.test.mjs */
  assert.deepEqual(pv.excluded, []);
  assert.ok(!pv.rows.some(r => /דמו נועה/.test(JSON.stringify(r))), 'no demo row in the ledger');
  assert.equal(by['wa:' + day(3)].amount, -2.57);
  assert.equal(by['calls:' + day(3)].amount, -5.55);                                   /* 150 cents × 3.7 */
  assert.equal(by['ads:' + day(3)].amount, -71.5);                                     /* two campaigns of one day, summed */
  assert.equal(by['ads:' + day(0)].open, true);
  assert.ok(pv.rows.some(r => /^fixed:\d{4}-\d{2}:SIM_4499/.test(r.id) && r.amount === -19.8 && r.cat === 'קבועות'), JSON.stringify(pv.rows.filter(r => /^fixed/.test(r.id))));   /* the cost log names a recurring cost, it does not carry its id */
  assert.equal(pv.weak_ids, 0);
  assert.equal(pv.totals.income, 449); assert.ok(pv.totals_closed_days.expenses < pv.totals.expenses);
  assert.equal(sheetCalls, before, 'a preview does not touch the sheet');
  assert.equal([...e.RATE.m.keys()].some(k => k.startsWith('ledger')), false);
  /* the cost log route still answers as before, now with the payment references the tab needs */
  const cl = await (await post(e, '/api/cost-log', { admin_key: 'k' })).json();
  assert.equal(cl.ok, true); assert.ok(Array.isArray(cl.days) && cl.income && cl.fixed && 'income_truncated' in cl);
  const deal = Object.values(cl.income).flatMap(d => d.deals).find(d => d.sum === 449);
  assert.deepEqual([deal.tok8, deal.source, deal.method], ['a1b2c3d4', 'sheet', 'direct']);
  /* a backfill with the switch off is refused before anything is read from or written to the sheet */
  const bf = await (await post(e, '/api/ledger', { admin_key: 'k', action: 'backfill', confirm: 'ledger' })).json();
  assert.deepEqual([bf.ok, bf.error], [false, 'switch-off']); assert.equal(sheetCalls, before);
});
