// node --test worker/test/app-admin.test.mjs — the app admin API (app-admin.js) + the block/unlink effects in account.js
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleAppAdmin } from '../app-admin.js';

function kv() {
  const m = new Map();
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }) };
}
const P = '972521234567', TOK = '11111111-2222-3333-4444-555555555555';
let env, audits, d;
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => {
  env = { RATE: kv() }; audits = [];
  env.RATE.m.set('apppush:' + P, JSON.stringify({ devices: [{ platform: 'ios', device: 'abcdef123456', at: '2026-12-06T10:00:00Z', ver: '1.2' }] }));
  env.RATE.m.set('acctsess:n1', JSON.stringify({ phone: P, at: '2026-12-06T09:00:00Z' }));
  env.RATE.m.set('acctpin:' + P, 'x');
  d = { okJson: o => J(o), deny: (s, e) => J({ ok: false, error: e }, s),
    authorize: async (r, e, b) => (b.admin_key === 'good' ? { ok: true, user: 'r@x' } : { ok: false, status: 403, error: 'bad-admin-key' }),
    readSnapshot: async () => ({}), eventsForPhone: () => [{ token: TOK, event_name: 'חתונה', event_date: '2027-01-01' }], audit: async (e, r) => audits.push(r),
    unlinkAll: async () => 1, linkedTo: async () => [{ provider: 'apple', email: 'a@b' }], evReport: async () => ({ ok: true }), evRecent: async () => [], evPurge: async () => {}, uidFor: async (e, p) => 'u' + p,
    listBlocked: async () => [], unblockIp: async () => true, blockIp: async () => ({}) };
});
const call = b => handleAppAdmin(new Request('https://go.ishur.io/api/app-admin', { method: 'POST', body: JSON.stringify(b) }), env, '', d);

test('admin only: a bad key is refused and nothing is changed', async () => {
  const r = await call({ admin_key: 'bad', action: 'block', phone: P });
  assert.equal(r.status, 403); assert.ok(!env.RATE.m.has('acctblock:' + P)); assert.equal(audits.length, 0);
});
test('accounts lists the phone with methods, device and event', async () => {
  const j = await (await call({ admin_key: 'good', action: 'accounts' })).json();
  assert.equal(j.total, 1); const a = j.items[0];
  assert.equal(a.phone, P); assert.ok(a.methods.includes('pin') && a.methods.includes('apple')); assert.equal(a.platform, 'ios'); assert.equal(a.events[0].token, TOK);
  assert.equal((await (await call({ admin_key: 'good', action: 'accounts', q: 'zzz' })).json()).items.length, 0);
});
test('block / unblock write KV and the journal', async () => {
  await call({ admin_key: 'good', action: 'block', phone: '0521234567' });
  assert.ok(env.RATE.m.has('acctblock:' + P)); assert.equal(audits.length, 1);
  await call({ admin_key: 'good', action: 'unblock', phone: P });
  assert.ok(!env.RATE.m.has('acctblock:' + P)); assert.equal(audits.length, 2);
});
test('unlink from one event and relink', async () => {
  const j = await (await call({ admin_key: 'good', action: 'unlink', phone: P, token: TOK })).json();
  assert.deepEqual(j.unlinked, [TOK]);
  await call({ admin_key: 'good', action: 'relink', phone: P, token: TOK });
  assert.ok(!env.RATE.m.has('acctunlink:' + P));
  assert.equal((await call({ admin_key: 'good', action: 'unlink', phone: P, token: 'nope' })).status, 400);
});
test('delete needs the phone typed back; then wipes devices, PIN, and revokes sessions', async () => {
  assert.equal((await call({ admin_key: 'good', action: 'delete', phone: P })).status, 400);
  assert.ok(env.RATE.m.has('apppush:' + P));
  const j = await (await call({ admin_key: 'good', action: 'delete', phone: P, confirm: P })).json();
  assert.equal(j.ok, true); assert.equal(j.sessions_revoked, 1);
  assert.ok(!env.RATE.m.has('apppush:' + P) && !env.RATE.m.has('acctpin:' + P)); assert.ok(env.RATE.m.has('acctrev:n1'));
  assert.equal(audits.at(-1).review, true);
});

test('07/12 passkeys: an account with a passkey shows it in the detail, without key material', async () => {
  const Q = '972529990000';
  env.RATE.m.set('passkey:' + Q, JSON.stringify([{ credId: 'AAAAAAAAAAAAAAAAcred1234', publicKey: 'SECRETCOSE', counter: 0, created: '2026-12-07T10:00:00Z', deviceLabel: 'iPhone', last: '' }]));
  const j = await (await call({ admin_key: 'good', action: 'detail', phone: Q })).json();
  assert.equal(j.account.phone, Q, 'a passkey alone makes an account');
  assert.ok(j.account.methods.includes('passkey'));
  assert.deepEqual(j.account.passkeys, [{ id: 'cred1234', device: 'iPhone', created: '2026-12-07T10:00:00Z', last: '' }]);
  assert.ok(!JSON.stringify(j).includes('SECRETCOSE'));
});
