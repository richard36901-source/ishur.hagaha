// node --test worker/test/manual-client.test.mjs — 07/12/2026 a client opened by hand from the clients screen.
// Runs the real payment pipeline (processGrowPayment) through /api/admin/manual-client with stubbed fetch.
// Proves: admin only; name and phone required; the event gets the chosen package (paid:<token>) and every chosen
// add-on; nothing reaches Morning/Grow invoices, Meta (CAPI or WhatsApp); manual:<token> keeps paid yes/no.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { validateManual, manualFlat, manualPhone, manualAddonPrices, MANUAL_PURCHASE } from '../manual-client.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, String(v)]));
  return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async () => ({ value: null }) };
}
let realFetch, calls = [];
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); calls.push({ u, body: typeof init.body === 'string' ? init.body : '' });
    if (u === 'https://hook.test/grow') return new Response('ok', { status: 200 });
    if (/morning\.co\/idp/.test(u)) return new Response(JSON.stringify({ accessToken: 't' }));   /* 07/12 v2: the invoice test */
    if (/\/documents$/.test(u)) return new Response(JSON.stringify({ id: 'd1', number: '9001', url: { he: 'https://inv.test/9001' } }));
    return new Response('{}');
  };
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { calls = []; });
const env = () => ({ ADMIN_KEY: 'k', APP_KEY: 'app', GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/grow', SLACK_ALERT_HOOK: 'https://hook.test/slack', SLACK_HOOK: 'https://hook.test/slack',
  WA_PHONE_ID_CLIENT: 'N', WA_TOKEN: 'ct', META_PIXEL_ID: 'P', META_CAPI_TOKEN: 'c', MORNING_KEY_ID: 'x', MORNING_KEY_SECRET: 'y', RATE: kv() });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const post = async (e, body) => { const r = await worker.fetch(new Request('https://go.ishur.io/api/admin/manual-client', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4', Origin: 'https://ishur.io' }, body: JSON.stringify(body) }), e, ctx); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const BODY = { admin_key: 'k', name: 'רוני לוי', phone: '052-555-1234', paid: true, method: 'bit', total: '0', records: 200, plan: 'pro', addons: { hostesses: 1, design: true, calls: true, extra_wave: true, std: true, selfreg: true } };

test('pure: phone and fields are checked, the package rides on a Symbol only', () => {
  assert.equal(manualPhone('052-555-1234'), '972525551234'); assert.equal(manualPhone('+972 52 555 1234'), '972525551234'); assert.equal(manualPhone('03-5551234'), '');
  assert.equal(validateManual({ phone: '0525551234', records: 100, plan: 'basic' }).why, 'no-name');
  assert.equal(validateManual({ name: 'א', records: 100, plan: 'basic' }).why, 'bad-phone');
  assert.equal(validateManual({ name: 'א', phone: '0525551234', records: 123, plan: 'basic' }).why, 'bad-records');
  assert.equal(validateManual({ name: 'א', phone: '0525551234', records: 100, plan: 'gold' }).why, 'bad-plan');
  const v = validateManual({ name: 'א', phone: '0525551234', records: 100, plan: 'basic', method: 'none', total: '0', addons: { hostesses: 9, travel: true } }).v;
  assert.equal(v.addons.hostesses, 3); assert.equal(v.paid, false);
  const f = manualFlat(v, 'MANUAL-x');
  assert.equal(f.paymentSum, '0'); assert.equal(f[MANUAL_PURCHASE].records, 100);
  assert.equal(JSON.parse(JSON.stringify(f))[MANUAL_PURCHASE], undefined, 'a JSON payload can never carry the package');
});

test('admin only: no key → 403, and nothing is created', async () => {
  const e = env();
  const r = await post(e, { ...BODY, admin_key: 'nope' });
  assert.equal(r.status, 403); assert.equal([...e.RATE.m.keys()].some(k => k.startsWith('grow:')), false);
});

test('name and phone are required → 400', async () => {
  const e = env();
  assert.equal((await post(e, { ...BODY, name: '' })).status, 400);
  assert.equal((await post(e, { ...BODY, phone: '' })).status, 400);
  assert.equal([...e.RATE.m.keys()].some(k => k.startsWith('grow:')), false);
});

test('a manual client: the package and every add-on, free, no invoice, no Meta, no WhatsApp', async () => {
  const e = env();
  const r = await post(e, BODY);
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.ok, true);
  const tok = r.j.token; assert.match(tok, /^[0-9a-f-]{36}$/); assert.match(r.j.board, /dashboard\.html\?t=/);
  const paid = JSON.parse(e.RATE.m.get('paid:' + tok));
  assert.equal(paid.tier, 200); assert.equal(paid.plan, 'pro'); assert.equal(paid.sum, '0');
  assert.ok(e.RATE.m.has('hostess:' + tok)); assert.ok(e.RATE.m.has('design:' + tok)); assert.ok(e.RATE.m.has('callsaddon:' + tok));
  assert.ok(e.RATE.m.has('extrasend:' + tok)); assert.equal(JSON.parse(e.RATE.m.get('std:' + tok)).on, true); assert.ok(e.RATE.m.has('selfregpaid:' + tok));
  const man = JSON.parse(e.RATE.m.get('manual:' + tok)); assert.equal(man.paid, true); assert.equal(man.records, 200);
  assert.equal(calls.filter(c => /greeninvoice|morning\.co/.test(c.u)).length, 0, 'no invoice');
  assert.equal(calls.filter(c => /graph\.facebook\.com/.test(c.u)).length, 0, 'no CAPI and no WhatsApp');
  const hook = calls.filter(c => c.u === 'https://hook.test/grow').map(c => JSON.parse(c.body));
  assert.equal(hook.length, 1); assert.equal(hook[0].sum, '0'); assert.equal(hook[0].tier, '200'); assert.match(hook[0].payMethod, /ידני/);
});

test('paid = no is remembered; a second client with the same phone is a separate event', async () => {
  const e = env();
  const a = await post(e, { ...BODY, paid: false, method: 'none', addons: {} });
  const b = await post(e, { ...BODY, paid: false, method: 'none', addons: {} });
  assert.notEqual(a.j.token, b.j.token);
  assert.equal(JSON.parse(e.RATE.m.get('manual:' + a.j.token)).paid, false);
  assert.equal(e.RATE.m.has('std:' + a.j.token), false); assert.equal(e.RATE.m.has('hostess:' + a.j.token), false);
});

/* 07/12 v2: method, sums, per-add-on free/paid, invoice flag, total */
test('v2 pure: method and total are required; add-ons carry their catalog value and free/paid', () => {
  const base = { name: 'א', phone: '0525551234', records: 200, plan: 'pro' };
  assert.equal(validateManual({ ...base, total: '0' }).why, 'no-method');
  assert.equal(validateManual({ ...base, method: 'gold', total: '0' }).why, 'no-method');
  assert.equal(validateManual({ ...base, method: 'cash' }).why, 'no-total');
  assert.equal(validateManual({ ...base, method: 'cash', total: '' }).why, 'no-total');
  assert.equal(validateManual({ ...base, method: 'cash', total: 'abc' }).why, 'no-total');
  const v = validateManual({ ...base, method: 'paybox', pkg_sum: '279', total: '358', invoice: true,
    addons: { design: true, calls: true }, addon_paid: { design: true, calls: false } }).v;
  assert.equal(v.pkg_sum, 279); assert.equal(v.total, 358); assert.equal(v.invoice, true);
  assert.deepEqual(v.addon_pay, { design: { paid: true, value: 79 }, calls: { paid: false, value: 420 } });
  const n = validateManual({ ...base, method: 'none', pkg_sum: '500', total: '0', invoice: true, addons: { design: true }, addon_paid: { design: true } }).v;
  assert.equal(n.pkg_sum, 0); assert.equal(n.invoice, false, 'no invoice without payment'); assert.equal(n.addon_pay.design.paid, false); assert.equal(n.paid, false);
  assert.equal(manualAddonPrices(100, 2).hostesses, 1990); assert.equal(manualAddonPrices(100, 2).travel, 500); assert.equal(manualAddonPrices(100, 0).travel, 0);
  const f = manualFlat(v, 'MANUAL-y');
  assert.equal(f.paymentSum, '358'); assert.match(f.paymentType, /פייבוקס/); assert.equal(f._manualInvoice, true);
});

test('v2: the total is the event sum (profit table), everything stored on manual:<token>', async () => {
  const e = env();
  const r = await post(e, { ...BODY, method: 'transfer', pkg_sum: '279', total: '1500', invoice: false, addon_paid: { design: true, hostesses: true } });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.total, 1500);
  const tok = r.j.token;
  assert.equal(JSON.parse(e.RATE.m.get('paid:' + tok)).sum, '1500');
  const hook = calls.filter(c => c.u === 'https://hook.test/grow').map(c => JSON.parse(c.body));
  assert.equal(hook[0].sum, '1500'); assert.match(hook[0].payMethod, /העברה/);
  const man = JSON.parse(e.RATE.m.get('manual:' + tok));
  assert.equal(man.method, 'transfer'); assert.equal(man.pkg_sum, 279); assert.equal(man.total, 1500); assert.equal(man.invoice, false);
  assert.equal(man.addon_pay.design.paid, true); assert.equal(man.addon_pay.calls.paid, false); assert.equal(man.addon_pay.hostesses.value, 1790);
  assert.equal(calls.filter(c => /morning\.co|greeninvoice/.test(c.u)).length, 0, 'invoice off → no Morning call');
});

test('v2: missing total or method → 400, nothing created', async () => {
  const e = env();
  assert.equal((await post(e, { ...BODY, total: '' })).status, 400);
  assert.equal((await post(e, { ...BODY, method: '' })).status, 400);
  assert.equal([...e.RATE.m.keys()].some(k => k.startsWith('grow:')), false);
});

test('v2: invoice ticked → the Morning helper is called with the total and the method', async () => {
  const e = { ...env(), MORNING_ID: 'id', MORNING_SECRET: 'sec' };
  const r = await post(e, { ...BODY, method: 'bit', pkg_sum: '149', total: '149', invoice: true, addons: {} });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.invoice, true); assert.equal(r.j.invoice_made, true);
  const doc = calls.filter(c => /\/documents$/.test(c.u)).map(c => JSON.parse(c.body));
  assert.equal(doc.length, 1); assert.equal(doc[0].income[0].price, 149); assert.equal(doc[0].payment[0].type, 10);
});
