// node --test worker/test/manual-client.test.mjs — 07/12/2026 a client opened by hand from the clients screen.
// Runs the real payment pipeline (processGrowPayment) through /api/admin/manual-client with stubbed fetch.
// Proves: admin only; name and phone required; the event gets the chosen package (paid:<token>) and every chosen
// add-on; nothing reaches Morning/Grow invoices, Meta (CAPI or WhatsApp); manual:<token> keeps paid yes/no.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { validateManual, manualFlat, manualPhone, manualAddonPrices, manualCatalogTotal, createManualClient, MANUAL_PURCHASE } from '../manual-client.js';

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
  assert.equal(v.pkg_sum, undefined, '07/12 v3: the package-sum field is gone (ignored)'); assert.equal(v.total, 358); assert.equal(v.invoice, true);
  assert.deepEqual(v.addon_pay, { design: { paid: true, value: 79 }, calls: { paid: false, value: 420 } });
  const n = validateManual({ ...base, method: 'none', pkg_sum: '500', total: '0', invoice: true, addons: { design: true }, addon_paid: { design: true } }).v;
  assert.equal(n.invoice, false, 'no invoice without payment'); assert.equal(n.addon_pay.design.paid, false); assert.equal(n.paid, false);
  assert.equal(manualAddonPrices(100, 2).hostesses, 1990); assert.equal(manualAddonPrices(100, 2).travel, 250, '07/12 v3: flat ₪250'); assert.equal(manualAddonPrices(100, 0).travel, 0);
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
  assert.equal(man.method, 'transfer'); assert.equal(man.pkg_sum, undefined); assert.equal(man.total, 1500); assert.equal(man.invoice, false);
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

/* 07/12 v3 */
test('v3 pure: the prefill = package catalog price + paid add-ons; travel flat 250; ללא תשלום → 0', () => {
  assert.equal(manualCatalogTotal(200, 'pro', 'bit', {}, {}), 279);
  assert.equal(manualCatalogTotal(200, 'pro', 'bit', { design: true, calls: true }, { design: true, calls: false }), 279 + 79);
  const b100 = Date.now() >= Date.parse('2027-01-02T20:00:00+02:00') ? 129 : 99;   /* 29/12: the 100 package is ₪99 until 02/01/2027 20:00, ₪129 after (both sides are pinned in small-prices.test.mjs) */
  assert.equal(manualCatalogTotal(100, 'basic', 'cash', { hostesses: 2, travel: true }, { hostesses: true, travel: true }), b100 + 1990 + 250);
  assert.equal(manualCatalogTotal(100, 'basic', 'cash', { hostesses: 1, travel: true }, { travel: true }), b100 + 250);
  assert.equal(manualCatalogTotal(200, 'pro', 'none', { design: true }, { design: true }), 0);
});
test('v3: a user who is not a manager is refused by the route (403), nothing created', async () => {
  const e = env();
  e.RATE.m.set('user:w@x.io', JSON.stringify({ email: 'w@x.io', role: 'staff', pages: ['clients'], layers: [], active: true }));
  e.RATE.m.set('staffrole:w@x.io', JSON.stringify({ roles: ['staff'] }));
  const { createSession } = await import('../auth.js');
  const sess = await createSession(e, 'w@x.io'); const tok = typeof sess === 'string' ? sess : sess.token || sess.session;
  const r = await worker.fetch(new Request('https://go.ishur.io/api/admin/manual-client', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4', Origin: 'https://ishur.io' }, body: JSON.stringify({ ...BODY, admin_key: tok }) }), e, ctx);
  assert.equal(r.status, 403); assert.equal((await r.json()).error, 'manager-only');
  assert.equal([...e.RATE.m.keys()].some(k => k.startsWith('grow:')), false);
});
test('v3: a non-manager paid save → exactly one task, no invoice, no Morning call; a manager save makes no task', async () => {
  const { openInvoiceTask } = await import('../teamissues.js');
  const e = { ...env(), MORNING_ID: 'id', MORNING_SECRET: 'sec' };
  const tasks = [];
  const run = (manager, body) => createManualClient(e, body, { manager, user: 'w@x.io', invoiceTask: async (en, x) => { tasks.push(x); return openInvoiceTask(en, x); },
    runPayment: async f => { const tok = '11111111-2222-3333-4444-' + String(tasks.length + Math.random()).replace(/\D/g, '').padEnd(12, '0').slice(0, 12); await e.RATE.put('grow:' + f.asmachta, tok); return new Response('ok'); } });
  const r = await run(false, { ...BODY, method: 'bit', total: '279', invoice: true, addons: {} });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.invoice, undefined, 'no invoice data to a non-manager'); assert.equal(r.invoice_task, true);
  assert.equal(tasks.length, 1); assert.equal(tasks[0].total, 279); assert.equal(tasks[0].method, 'bit'); assert.equal(tasks[0].name, 'רוני לוי');
  const ids = [...e.RATE.m.keys()].filter(k => k.startsWith('teamissue:')); assert.equal(ids.length, 1);
  const it = JSON.parse(e.RATE.m.get(ids[0])); assert.equal(it.assignee, 'richardtomskiy@gmail.com'); assert.match(it.title, /להפיק חשבונית/); assert.match(it.text, new RegExp(r.token));
  assert.equal(JSON.parse(e.RATE.m.get('manual:' + r.token)).invoice, false);
  assert.equal(calls.filter(c => /morning\.co|greeninvoice|\/documents$/.test(c.u)).length, 0, 'no Morning call');
  assert.equal(await openInvoiceTask(e, { token: r.token, name: 'x', total: 1, method: 'bit' }).then(x => x.existed), true, 'never a second task for the same client');
  await run(false, { ...BODY, method: 'none', total: '0', addons: {} }); assert.equal(tasks.length, 1, 'unpaid → no task');
  await run(true, { ...BODY, method: 'cash', total: '100', addons: {} }); assert.equal(tasks.length, 1, 'a manager → no task');
});

/* 07/12 "הפוך ללקוח" from the lead card */
test('convert: duplicate guard (phone + event), pure', async () => {
  const { findDuplicateClient } = await import('../manual-client.js');
  const row = (tok, phone, date, occ, paid = 'כן') => { const r = []; r[1] = tok; r[2] = 'דנה'; r[3] = phone; r[5] = occ; r[6] = date; r[7] = paid; return r; };
  const T1 = '11111111-2222-3333-4444-555555555555';
  const rows = [row(T1, '972525551234', '2027-03-01', 'חתונה'), row('22222222-2222-3333-4444-555555555555', '972525559999', '2027-03-01', 'חתונה', 'לא')];
  assert.equal(findDuplicateClient(rows, '052-555-1234', { event_date: '2027-03-01' }).token, T1);
  assert.equal(findDuplicateClient(rows, '052-555-1234', { event_date: '2027-05-01' }), null, 'another event of the same person is not a duplicate');
  assert.equal(findDuplicateClient(rows, '052-555-1234', { occasion: 'חתונה' }).token, T1);
  assert.equal(findDuplicateClient(rows, '052-555-1234', { occasion: 'בר מצווה' }), null);
  assert.equal(findDuplicateClient(rows, '052-555-9999', {}), null, 'an unpaid row is no client');
});
test('convert: a manager converts a lead → the client is linked to the lead (leadclient:<item>) and the lead update is attempted', async () => {
  const e = env();
  const r = await post(e, { ...BODY, method: 'bit', total: '279', addons: {}, lead_id: 'm101', occasion: 'חתונה', event_date: '2027-03-01' });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.ok, true);
  assert.equal(e.RATE.m.get('leadclient:101'), r.j.token);
  assert.equal(r.j.lead.linked, true); assert.equal(r.j.lead.closed, false, 'no monday token in the test env: reported, not hidden');
  const man = JSON.parse(e.RATE.m.get('manual:' + r.j.token)); assert.equal(man.lead_id, 'm101'); assert.equal(man.event_date, '2027-03-01');
});
test('convert: a non-manager is refused even with a lead id', async () => {
  const e = env();
  e.RATE.m.set('user:w@x.io', JSON.stringify({ email: 'w@x.io', role: 'staff', pages: ['sales'], layers: [], active: true }));
  e.RATE.m.set('staffrole:w@x.io', JSON.stringify({ roles: ['sales'] }));
  const { createSession } = await import('../auth.js');
  const sess = await createSession(e, 'w@x.io'); const tok = typeof sess === 'string' ? sess : sess.token || sess.session;
  const r = await post(e, { ...BODY, admin_key: tok, lead_id: 'm101' });
  assert.equal(r.status, 403); assert.equal(e.RATE.m.has('leadclient:101'), false);
});

/* 09/12 Richard "רק דיילות": hostesses at the event and nothing else */
test('hostess-only client: flag kept for good, no send add-ons, and no template ever goes to its guests', async () => {
  const e = env();
  const r = await post(e, { ...BODY, hostess_only: true, plan: '', method: 'bit', total: '1690', addons: { hostesses: 3, std: true, calls: true, extra_wave: true, selfreg: true, design: true }, addon_paid: { hostesses: true } });
  assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.hostess_only, true);
  const tok = r.j.token;
  assert.ok(e.RATE.m.has('hostonly:' + tok)); assert.ok(e.RATE.m.has('hostess:' + tok));
  for (const k of ['std:', 'selfregpaid:', 'callsaddon:', 'extrasend:', 'design:']) assert.equal(e.RATE.m.has(k + tok), false, k);
  const man = JSON.parse(e.RATE.m.get('manual:' + tok)); assert.equal(man.hostess_only, true); assert.equal(man.total, 1690); assert.equal(man.addons.hostesses, 3);
  /* the one door every guest template goes through refuses it, and Meta is never called */
  const { sendTemplate } = await import('../whatsapp.js');
  calls = [];
  const g = { ...e, WA_PHONE_ID_GUESTS: 'G', WA_TOKEN_GUESTS: 'gt' };
  const wa = await sendTemplate(g, '972501234567', 'ishur_hazmana', ['a'], '', 'he', 'guests', { token: tok, wave: 1 });
  assert.equal(wa.ok, false); assert.equal(wa.error, 'hostess-only');
  assert.equal(calls.filter(c => /graph\.facebook\.com/.test(c.u)).length, 0);
  /* hostess-only with no hostesses is refused; the catalog total has no package in it */
  assert.equal(validateManual({ ...BODY, hostess_only: true, addons: {} }).why, 'no-hostesses');
  assert.equal(manualCatalogTotal(200, 'basic', 'bit', { hostesses: 2 }, { hostesses: true }, true), 1990);
});
