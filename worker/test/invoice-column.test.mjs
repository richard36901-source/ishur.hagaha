// 07/12/2026 the owner-only "חשבונית" column (worker/invoice-column.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { invoiceColumnRoute, produceInvoice } from '../invoice-column.js';

const T = '11111111-2222-3333-4444-555555555555', T2 = '11111111-2222-3333-4444-666666666666';
function kv(init = {}) { const m = new Map(Object.entries(init)); return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); } }; }
const row = (t, sum) => { const r = []; r[1] = t; r[2] = 'דנה כהן'; r[3] = '972525551234'; r[8] = sum; r[31] = 'פרמיום'; r[32] = '200'; return r; };
const deps = (owner, made = []) => ({ access: async () => (owner == null ? null : { owner, lead: owner }),   /* 07/12 v3: crew.js accessOf().lead = owner or manager */ okJson: (j) => ({ status: 200, j }), deny: (s, e) => ({ status: s, j: { ok: false, error: e } }),
  snapshot: async () => ({ events: { values: [row(T, '₪279'), row(T2, '')] } }), createInvoice: async (env, p) => { made.push(p); return { ok: true, url: 'https://inv/1', number: '9001', id: 'x' }; }, logEvent: async () => {} });
const req = b => new Request('https://go.ishur.io/x', { method: 'POST', body: JSON.stringify(b) });

test('not the owner → 403 and no invoice data; no key at all → 403', async () => {
  const env = { RATE: kv({ ['invoice:' + T]: JSON.stringify({ url: 'u', number: '1' }) }) };
  const r = await invoiceColumnRoute(req({ admin_key: 'k', tokens: [T] }), env, '', '/api/admin/invoices', deps(false));
  assert.equal(r.status, 403); assert.equal(r.j.map, undefined);
  assert.equal((await invoiceColumnRoute(req({ tokens: [T] }), env, '', '/api/admin/invoices', deps(null))).status, 403);
  const made = []; const p = await invoiceColumnRoute(req({ admin_key: 'k', token: T2 }), env, '', '/api/admin/invoice-produce', deps(false, made));
  assert.equal(p.status, 403); assert.equal(made.length, 0);
});

test('owner: the map has the issued invoices only', async () => {
  const env = { RATE: kv({ ['invoice:' + T]: JSON.stringify({ url: 'https://inv/7', number: '7' }) }) };
  const r = await invoiceColumnRoute(req({ admin_key: 'k', tokens: [T, T2, 'junk'] }), env, '', '/api/admin/invoices', deps(true));
  assert.deepEqual(r.j, { ok: true, owner: true, manager: true, map: { [T]: { url: 'https://inv/7', number: '7' } } });
});

test('owner: produce reads the sum from the event row, stores invoice:<token>, refuses a second one and a zero sum', async () => {
  const env = { RATE: kv({ ['manual:' + T]: JSON.stringify({ method: 'paybox', ref: 'MANUAL-abc' }) }) }, made = [];
  const r = await produceInvoice(env, T, deps(true, made));
  assert.equal(r.ok, true); assert.equal(made[0].sum, 279); assert.equal(made[0].payMethod, 'פייבוקס'); assert.equal(made[0].email, undefined);
  assert.equal(JSON.parse(env.RATE.m.get('invoice:' + T)).number, '9001');
  assert.equal((await produceInvoice(env, T, deps(true, made))).why, 'exists'); assert.equal(made.length, 1);
  assert.equal((await produceInvoice(env, T2, deps(true, made))).why, 'no-sum');
  assert.equal(env.RATE.m.has('invlock:' + T2), false, 'the lock is released');
});

/* 07/12 v3: the manager role (Shalev: "ניהול" on the users screen) opens the column; a worker who is not a manager is refused; the task closes */
test('v3: a manager who is not the owner sees the map; a non-manager is refused with no data and no Morning call', async () => {
  const env = { RATE: kv({ ['invoice:' + T]: JSON.stringify({ url: 'https://inv/7', number: '7' }) }) }, made = [];
  const mgr = { ...deps(true, made), access: async () => ({ owner: false, lead: true }) };
  assert.equal((await invoiceColumnRoute(req({ admin_key: 'k', tokens: [T] }), env, '', '/api/admin/invoices', mgr)).j.manager, true);
  const rep = { ...deps(true, made), access: async () => ({ owner: false, lead: false }) };
  const r = await invoiceColumnRoute(req({ admin_key: 'k', tokens: [T] }), env, '', '/api/admin/invoices', rep);
  assert.equal(r.status, 403); assert.equal(r.j.map, undefined);
  assert.equal((await invoiceColumnRoute(req({ admin_key: 'k', token: T2 }), env, '', '/api/admin/invoice-produce', rep)).status, 403); assert.equal(made.length, 0);
});
test('v3: making the invoice closes the "להפיק חשבונית" task', async () => {
  const { openInvoiceTask, closeInvoiceTask } = await import('../teamissues.js');
  const env = { RATE: kv() };
  const t = await openInvoiceTask(env, { token: T, name: 'דנה כהן', total: 279, method: 'bit', by: 'w@x.io' }, 1765100000000);
  assert.equal(JSON.parse(env.RATE.m.get('teamissue:' + t.id)).status, 'open');
  const r = await produceInvoice(env, T, { ...deps(true), closeTask: closeInvoiceTask });
  assert.equal(r.ok, true);
  const it = JSON.parse(env.RATE.m.get('teamissue:' + t.id));
  assert.equal(it.status, 'closed'); assert.match(it.history.at(-1).note, /החשבונית הופקה/);
  assert.equal(JSON.parse(env.RATE.m.get('teamissueidx')).find(x => x.id === t.id).status, 'closed');
});
