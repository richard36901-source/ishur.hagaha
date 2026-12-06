// node --test worker/test/master.test.mjs — 06/12 master app login (account.js + /api/app/master-session)
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import * as I from '../identity.js';
import { pinFor, mintEmailSession, mintMasterSession, boardSessionOk, verifyMasterSession } from '../account.js';

const b64u = b => Buffer.from(b).toString('base64url');
let keys;
async function jwt(claims) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' })), p = b64u(JSON.stringify(claims));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(h + '.' + p));
  return h + '.' + p + '.' + b64u(new Uint8Array(sig));
}
const now = () => Math.floor(Date.now() / 1000);
const MASTER = 'boss@gmail.com';
const google = (x = {}) => ({ iss: 'https://accounts.google.com', aud: 'g-ios-client', sub: 'g-boss', email: MASTER, email_verified: true, iat: now(), exp: now() + 600, ...x });
const T1 = '11111111-2222-3333-4444-555555555555', T2 = '22222222-3333-4444-5555-666666666666', T3 = '33333333-4444-5555-6666-777777777777', T4 = '44444444-5555-6666-7777-888888888888';
const row = (tok, name, phone, paid = 'כן', cancelled = '') => { const r = Array(47).fill(''); r[1] = tok; r[2] = name; r[3] = phone; r[5] = 'חתונה'; r[6] = '2026-12-20'; r[7] = paid; r[27] = cancelled; r[34] = name; return r; };
const SNAP = { events: { values: [row(T1, 'דנה', '0521234567'), row(T2, 'יוסי', '0531112222'), row(T3, 'לא שולם', '0541112222', ''), row(T4, 'בוטל', '0551112222', 'כן', 'כן')] }, guests: { values: [] }, leads: { values: [] } };
let realFetch;
before(async () => {
  keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const JWK = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  realFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const u = String(url);
    if (u === 'https://hook.test/status') return new Response(JSON.stringify(SNAP));
    if (/googleapis\.com\/oauth2\/v3\/certs|appleid\.apple\.com\/auth\/keys/.test(u)) return new Response(JSON.stringify({ keys: [JWK] }));
    return new Response('{}');
  };
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => I._resetKeyCache());
function kv(init = {}) { const m = new Map(Object.entries(init)); return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) }; }
const env = (extra = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', RATE: kv(), GOOGLE_CLIENT_IDS: 'g-ios-client', MASTER_EMAILS: MASTER + ', other@x.io', ...extra });
const post = (e, path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify(body) }), e, { waitUntil: () => {}, passThroughOnException: () => {} }).then(async r => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));

test('a master Google email signs in with no phone and sees every paid, not-cancelled event', async () => {
  const e = env();
  const s = await post(e, '/api/account/id-login', { provider: 'google', id_token: await jwt(google()) });
  assert.equal(s.status, 200); assert.equal(s.master, true); assert.match(s.session, /^acctx\.[0-9a-f]{32}\.[0-9a-f]{32}$/);
  const me = await post(e, '/api/account/me', { session: s.session });
  assert.equal(me.master, true); assert.equal(me.phone, '');
  assert.deepEqual(me.events.map(x => x.token).sort(), [T1, T2], 'unpaid and cancelled are left out');
  assert.ok(me.events.every(x => x.stats && 'past' in x), 'same shape + stats + past');
  assert.equal((await post(e, '/api/account/contact', { session: s.session, email: 'a@b.co' })).status, 403, 'master has no personal area writes');
});
test('the same email upper-cased still counts; an unverified email does not', async () => {
  const e = env();
  assert.equal((await post(e, '/api/account/id-login', { provider: 'google', id_token: await jwt(google({ email: 'BOSS@gmail.com' })) })).master, true);
  const u = await post(e, '/api/account/id-login', { provider: 'google', id_token: await jwt(google({ email_verified: false })) });
  assert.notEqual(u.master, true); assert.equal(u.status, 404);
});
test('a non-master Google email gets nothing extra', async () => {
  const r = await post(env(), '/api/account/id-login', { provider: 'google', id_token: await jwt(google({ email: 'dana@gmail.com', sub: 'g-dana' })) });
  assert.equal(r.status, 404); assert.equal(r.error, 'not-linked'); assert.ok(!r.session);
});
test('an email-otp session for the master email is NOT master', async () => {
  const e = env(), s = await mintEmailSession(e, MASTER);
  const me = await post(e, '/api/account/me', { session: s });
  assert.equal(me.kind, 'email'); assert.notEqual(me.master, true); assert.deepEqual(me.events, []);
  assert.equal(await verifyMasterSession(e, s, (a, b) => a === b), '');
});
test('a forged, revoked, or de-listed master session fails', async () => {
  const e = env(), good = await mintMasterSession(e, MASTER);
  const [, n, sig] = good.split('.');
  for (const bad of [`acctx.${n}.${'0'.repeat(32)}`, `acctx.${'a'.repeat(32)}.${sig}`, `acctx.${n}`])
    assert.equal((await post(e, '/api/account/me', { session: bad })).status, 403, bad);
  assert.equal((await post({ ...e, MASTER_EMAILS: 'other@x.io' }, '/api/account/me', { session: good })).status, 403, 'removed from MASTER_EMAILS → ends');
  assert.equal(await mintMasterSession(e, 'dana@gmail.com'), '', 'never minted for a non-master');
  assert.equal((await post(e, '/api/account/logout', { session: good })).ok, true);
  assert.equal((await post(e, '/api/account/me', { session: good })).status, 403, 'logged out');
});
test('a phone session still sees only its own events', async () => {
  const e = env(), pin = await pinFor(e, '972521234567');
  const s = await post(e, '/api/account/pin-login', { phone: '0521234567', pin });
  const me = await post(e, '/api/account/me', { session: s.session });
  assert.deepEqual(me.events.map(x => x.token), [T1]); assert.notEqual(me.master, true);
});
test('board: a master session opens any event like the owner, and the open is journaled', async () => {
  const e = env(), s = await mintMasterSession(e, MASTER), logs = [];
  const d = { safeEqual: (a, b) => a === b, logEvent: async (_e, x) => logs.push(x), allPaidEvents: () => [{ token: T2, event_name: 'יוסי' }], eventsForPhone: () => [], normPhone: p => p };
  assert.equal(await boardSessionOk(e, d, SNAP, T2, s), true);
  assert.equal(logs.length, 1); assert.equal(logs[0].area, 'אפליקציה'); assert.match(logs[0].action, /^כניסת מאסטר · יוסי$/);
  assert.equal(await boardSessionOk(e, d, SNAP, T2, mintEmailSession.length ? await mintEmailSession(e, MASTER) : ''), false, 'email session opens nothing');
  /* through the Worker: the board lock is on, the master session reads a stranger's event */
  e.RATE.m.set('cfg:board_pin', '1'); e.RATE.m.set('token:' + T2, JSON.stringify({ phone: '972531112222' }));
  const st = await post(e, '/api/status', { token: T2, board_session: s });
  assert.notEqual(st.status, 401, JSON.stringify(st).slice(0, 200)); assert.notEqual(st.error, 'pin-required');   /* past the board lock; the next gate (consent) is the owner's own */
  assert.equal((await post(e, '/api/status', { token: T2 })).error, 'pin-required', 'lock ON, no session → refused');
  const pin1 = await pinFor(e, '972521234567'), ph = (await post(e, '/api/account/pin-login', { phone: '0521234567', pin: pin1 })).session;
  assert.match(ph, /^acct\./);
  assert.equal((await post(e, '/api/status', { token: T2, board_session: ph })).error, 'pin-required', "lock ON, a phone session of another event's owner → refused");
  assert.equal((await post(e, '/api/status', { token: T2, board_session: 'acctx.' + 'b'.repeat(32) + '.' + 'c'.repeat(32) })).error, 'pin-required');
});
test('/api/app/master-session: production answers 404 even with a valid admin_key; staging returns a working session', async () => {
  const prod = await post(env(), '/api/app/master-session', { admin_key: 'k' });
  assert.equal(prod.status, 404);
  const e = env({ STAGING: '1' });
  assert.equal((await post(e, '/api/app/master-session', { admin_key: 'bad' })).status, 403);
  const r = await post(e, '/api/app/master-session', { admin_key: 'k' });
  assert.equal(r.status, 200); assert.match(r.session, /^acctx\./);
  assert.equal(JSON.parse(e.RATE.m.get('acctxsess:' + r.session.split('.')[1])).email, MASTER, 'first MASTER_EMAILS entry');
  assert.equal(await verifyMasterSession(e, r.session, (a, b) => a === b), MASTER, 'the session verifies as master (staging blocks the sheet fetch in tests)');
  assert.equal((await post(env({ STAGING: '1', MASTER_EMAILS: '' }), '/api/app/master-session', { admin_key: 'k' })).status, 503);
});
