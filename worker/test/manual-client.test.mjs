// node --test worker/test/manual-client.test.mjs — 07/12/2026 a client opened by hand from the clients screen.
// Runs the real payment pipeline (processGrowPayment) through /api/admin/manual-client with stubbed fetch.
// Proves: admin only; name and phone required; the event gets the chosen package (paid:<token>) and every chosen
// add-on; nothing reaches Morning/Grow invoices, Meta (CAPI or WhatsApp); manual:<token> keeps paid yes/no.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { validateManual, manualFlat, manualPhone, MANUAL_PURCHASE } from '../manual-client.js';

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
    return new Response('{}');
  };
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { calls = []; });
const env = () => ({ ADMIN_KEY: 'k', APP_KEY: 'app', GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/grow', SLACK_ALERT_HOOK: 'https://hook.test/slack', SLACK_HOOK: 'https://hook.test/slack',
  WA_PHONE_ID_CLIENT: 'N', WA_TOKEN: 'ct', META_PIXEL_ID: 'P', META_CAPI_TOKEN: 'c', MORNING_KEY_ID: 'x', MORNING_KEY_SECRET: 'y', RATE: kv() });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const post = async (e, body) => { const r = await worker.fetch(new Request('https://go.ishur.io/api/admin/manual-client', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4', Origin: 'https://ishur.io' }, body: JSON.stringify(body) }), e, ctx); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const BODY = { admin_key: 'k', name: 'רוני לוי', phone: '052-555-1234', paid: true, records: 200, plan: 'pro', addons: { hostesses: 1, design: true, calls: true, extra_wave: true, std: true, selfreg: true } };

test('pure: phone and fields are checked, the package rides on a Symbol only', () => {
  assert.equal(manualPhone('052-555-1234'), '972525551234'); assert.equal(manualPhone('+972 52 555 1234'), '972525551234'); assert.equal(manualPhone('03-5551234'), '');
  assert.equal(validateManual({ phone: '0525551234', records: 100, plan: 'basic' }).why, 'no-name');
  assert.equal(validateManual({ name: 'א', records: 100, plan: 'basic' }).why, 'bad-phone');
  assert.equal(validateManual({ name: 'א', phone: '0525551234', records: 123, plan: 'basic' }).why, 'bad-records');
  assert.equal(validateManual({ name: 'א', phone: '0525551234', records: 100, plan: 'gold' }).why, 'bad-plan');
  const v = validateManual({ name: 'א', phone: '0525551234', records: 100, plan: 'basic', addons: { hostesses: 9, travel: true } }).v;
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
  const a = await post(e, { ...BODY, paid: false, addons: {} });
  const b = await post(e, { ...BODY, paid: false, addons: {} });
  assert.notEqual(a.j.token, b.j.token);
  assert.equal(JSON.parse(e.RATE.m.get('manual:' + a.j.token)).paid, false);
  assert.equal(e.RATE.m.has('std:' + a.j.token), false); assert.equal(e.RATE.m.has('hostess:' + a.j.token), false);
});
