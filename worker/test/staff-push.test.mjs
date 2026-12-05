import test from 'node:test';
import assert from 'node:assert/strict';
import { okEndpoint, subscribe, unsubscribe, read, notifyOwner, vapidAuth, quiet, handleStaffPush } from '../staff-push.js';

const kv = () => { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); } }; };
const keys = async () => { const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', p.publicKey)); const pub = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { pub, jwk: JSON.stringify(await crypto.subtle.exportKey('jwk', p.privateKey)), publicKey: p.publicKey }; };
const EP = 'https://fcm.googleapis.com/fcm/send/abc', EP2 = 'https://web.push.apple.com/Qx1';
const DAY = new Date('2026-12-07T12:00:00+02:00'), NIGHT = new Date('2026-12-07T22:30:00+02:00');

test('only the browsers\' own push services are accepted as an address', () => {
  assert.ok(okEndpoint(EP)); assert.ok(okEndpoint(EP2)); assert.ok(okEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'));
  for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://googleapis.com.evil.io/x', '', 'x']) assert.equal(okEndpoint(bad), false, bad);
});
test('a person keeps at most 6 devices, the same device is one row, and removing the last one removes the record', async () => {
  const env = { RATE: kv() };
  for (let i = 0; i < 8; i++) await subscribe(env, 'a@x.io', EP + i);
  await subscribe(env, 'a@x.io', EP + 7);
  assert.equal((await read(env, 'a@x.io')).subs.length, 6);
  assert.equal((await subscribe(env, 'a@x.io', 'https://evil.example/x')).ok, false);
  const env2 = { RATE: kv() }; await subscribe(env2, 'b@x.io', EP); await unsubscribe(env2, 'b@x.io', EP); assert.equal(env2.RATE.m.size, 0);
});
test('the token is a valid ES256 signature for the push service origin and carries no person', async () => {
  const k = await keys(); const h = await vapidAuth({ VAPID_PUBLIC: k.pub, VAPID_PRIVATE_JWK: k.jwk }, EP, DAY.getTime());
  const t = /^vapid t=([^,]+), k=(.+)$/.exec(h); assert.ok(t); assert.equal(t[2], k.pub);
  const [a, b, c] = t[1].split('.'); const dec = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0));
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k.publicKey, dec(c), new TextEncoder().encode(a + '.' + b)));
  const claims = JSON.parse(new TextDecoder().decode(dec(b))); assert.equal(claims.aud, 'https://fcm.googleapis.com'); assert.equal(claims.sub, 'https://ishur.io'); assert.ok(!/@/.test(JSON.stringify(claims)));
});
test('a customer writes: the owner\'s devices get one empty push; no owner, night, the switch, or a second message within 2 minutes send nothing', async () => {
  const k = await keys(); const env = { RATE: kv(), VAPID_PUBLIC: k.pub, VAPID_PRIVATE_JWK: k.jwk }; const calls = [];
  const fetcher = async (u, o) => { calls.push({ u, o }); return { status: u.endsWith('gone') ? 410 : 201 }; };
  assert.equal((await notifyOwner(env, '972500000001', { now: DAY, fetcher })).why, 'no-owner');
  await env.RATE.put('convown:972500000001', JSON.stringify({ owner: '972541111111' }));
  assert.equal((await notifyOwner(env, '972500000001', { now: DAY, fetcher })).why, 'no-address');
  await env.RATE.put('caller:972541111111', JSON.stringify({ name: 'רותם', email: 'Rotem@X.io', active: true }));
  assert.equal((await notifyOwner(env, '972500000001', { now: DAY, fetcher })).why, 'no-device');
  await subscribe(env, 'rotem@x.io', EP); await subscribe(env, 'rotem@x.io', EP + 'gone');
  assert.equal((await notifyOwner(env, '972500000001', { now: NIGHT, fetcher })).why, 'quiet');
  await env.RATE.put('cfg:staff_push', '0'); assert.equal((await notifyOwner(env, '972500000001', { now: DAY, fetcher })).why, 'off'); await env.RATE.delete('cfg:staff_push');
  assert.equal(calls.length, 0);
  const r = await notifyOwner(env, '972500000001', { now: DAY, fetcher }); assert.deepEqual([r.ok, r.sent, r.gone], [true, 1, 1]);
  assert.equal(calls.length, 2); for (const c of calls) { assert.equal(c.o.body, undefined); assert.equal(c.o.headers['Content-Length'], '0'); assert.ok(!/97250|רותם|rotem/i.test(JSON.stringify(c))); }
  assert.equal((await read(env, 'rotem@x.io')).subs.length, 1, 'the device the service no longer knows is forgotten');
  assert.equal((await notifyOwner(env, '972500000001', { now: DAY, fetcher })).why, 'recent');
  assert.equal((await notifyOwner({ RATE: env.RATE }, '972500000001', { now: DAY, fetcher })).why, 'not-ready');
});
test('quiet is 21:00 to 09:00 in Israel', () => { assert.equal(quiet(NIGHT), true); assert.equal(quiet(DAY), false); assert.equal(quiet(new Date('2026-12-07T08:59:00+02:00')), true); });
test('the route: the person is the signed-in address; without one nothing is stored; a bad key is refused', async () => {
  const env = { RATE: kv(), VAPID_PUBLIC: 'PUB' }; const d = { okJson: x => x, deny: (c, e) => ({ denied: c, e }), isAdmin: (_, k) => k === 'K' };
  const req = (body, user) => ({ json: async () => body, headers: { get: h => (h === 'x-ishur-user' ? user || '' : '') } });
  assert.equal((await handleStaffPush(req({ admin_key: 'no' }), env, '', d)).denied, 403);
  const anon = await handleStaffPush(req({ admin_key: 'K', action: 'sub', endpoint: EP }), env, '', d); assert.equal(anon.signed_in, false); assert.equal(env.RATE.m.size, 0);
  const s = await handleStaffPush(req({ admin_key: 'K', action: 'sub', endpoint: EP }, 'a@x.io'), env, '', d); assert.equal(s.devices, 1);
  const st = await handleStaffPush(req({ admin_key: 'K', endpoint: EP }, 'a@x.io'), env, '', d); assert.deepEqual([st.mine, st.key, st.ready], [true, 'PUB', false]);
  assert.equal((await handleStaffPush(req({ admin_key: 'K', endpoint: EP }, 'b@x.io'), env, '', d)).mine, false);
});
