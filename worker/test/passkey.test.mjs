// node --test worker/test/passkey.test.mjs — passkeys (passkey.js) through the real Worker fetch(), with a software authenticator.
// The authenticator below builds real WebAuthn bytes (CBOR attestation object, COSE keys, DER ECDSA / PKCS#1 RSA signatures).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import * as P from '../passkey.js';
import { withAccepted } from '../consent.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init)), ttl = new Map();
  return { m, ttl, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v, o) => { m.set(k, typeof v === 'string' ? v : String(v)); if (o && o.expirationTtl) ttl.set(k, o.expirationTtl); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
const TOK = '11111111-2222-3333-4444-555555555555';
const PHONE = '972521234567';
const row = (tok, name, phone, date) => { const r = Array(47).fill(''); r[1] = tok; r[2] = name; r[3] = phone; r[4] = 'אולם'; r[5] = 'חתונה'; r[6] = date; r[7] = 'כן'; r[34] = name; return r; };
const SNAP = { events: { values: [row(TOK, 'דנה', '0521234567', '2026-12-20')] }, guests: { values: [] }, leads: { values: [] } };
let realFetch;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async (url) => String(url) === 'https://hook.test/status' ? new Response(JSON.stringify(SNAP)) : new Response(JSON.stringify({ messages: [{ id: 'w' }] })); });
after(() => { globalThis.fetch = realFetch; });

const env = (extra = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', WA_TOKEN: 't', WA_PHONE_ID_CLIENT: 'NOA', RATE: kv(withAccepted({})), ...extra });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
let ipN = 0; const freshIp = () => `10.9.${Math.floor(++ipN / 250)}.${ipN % 250}`;
const post = (e, path, body, ip = freshIp()) => worker.fetch(new Request('https://go.ishur.io/api/account/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }, body: JSON.stringify(body) }), e, ctx).then(r => r.json().then(j => ({ status: r.status, ...j })));
const audit = e => [...e.RATE.m.entries()].filter(([k]) => k.startsWith('evlog:')).map(([, v]) => JSON.parse(v).action).join('\n');

/* ── a software authenticator ─────────────────────────────────────────────── */
function cbor(v) {
  const head = (major, n) => n < 24 ? [major << 5 | n] : n < 256 ? [major << 5 | 24, n] : n < 65536 ? [major << 5 | 25, n >> 8, n & 255] : [major << 5 | 26, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  if (typeof v === 'number') return new Uint8Array(v >= 0 ? head(0, v) : head(1, -1 - v));
  if (typeof v === 'string') { const b = new TextEncoder().encode(v); return new Uint8Array([...head(3, b.length), ...b]); }
  if (v instanceof Uint8Array) return new Uint8Array([...head(2, v.length), ...v]);
  if (v instanceof Map) { const parts = [new Uint8Array(head(5, v.size))]; for (const [k, x] of v) parts.push(cbor(k), cbor(x)); return cat(...parts); }
  throw new Error('cbor type');
}
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const sha = async b => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const enc = s => new TextEncoder().encode(s);
function rawToDer(raw) {
  const int = b => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; let v = b.slice(i); if (v[0] & 0x80) v = cat(new Uint8Array([0]), v); return cat(new Uint8Array([2, v.length]), v); };
  const body = cat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return cat(new Uint8Array([0x30, body.length]), body);
}
async function makeAuthenticator({ alg = 'ES256', rpId = 'ishur.io', origin = 'https://ishur.io' } = {}) {
  const kp = alg === 'ES256'
    ? await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    : await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  const cose = alg === 'ES256'
    ? cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, P.unb64u(jwk.x)], [-3, P.unb64u(jwk.y)]]))
    : cbor(new Map([[1, 3], [3, -257], [-1, P.unb64u(jwk.n)], [-2, P.unb64u(jwk.e)]]));
  const credId = crypto.getRandomValues(new Uint8Array(32));
  const a = { credId: P.b64u(credId), counter: 0, userHandle: '' };
  const authData = async (flags, counter, withCred) => cat(await sha(enc(rpId)), new Uint8Array([flags, (counter >>> 24) & 255, (counter >> 16) & 255, (counter >> 8) & 255, counter & 255]),
    withCred ? cat(new Uint8Array(16), new Uint8Array([0, credId.length]), credId, cose) : new Uint8Array(0));
  a.create = async (options, { flags = 0x45, originOverride } = {}) => {
    a.userHandle = options.user.id;
    const cd = enc(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin: originOverride || origin }));
    const att = cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', await authData(flags, a.counter, true)]]));
    return { id: a.credId, rawId: a.credId, type: 'public-key', response: { clientDataJSON: P.b64u(cd), attestationObject: P.b64u(att) } };
  };
  a.get = async (options, { counter, flags = 0x05, userHandle } = {}) => {
    if (counter === undefined) counter = ++a.counter; else a.counter = counter;
    const cd = enc(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin }));
    const ad = await authData(flags, counter, false);
    const data = cat(ad, await sha(cd));
    const sig = alg === 'ES256'
      ? rawToDer(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, data)))
      : new Uint8Array(await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, kp.privateKey, data));
    return { id: a.credId, rawId: a.credId, type: 'public-key', response: { clientDataJSON: P.b64u(cd), authenticatorData: P.b64u(ad), signature: P.b64u(sig), userHandle: userHandle === undefined ? a.userHandle : userHandle } };
  };
  return a;
}
/* a real phone session, minted by account.js (the OTP route itself is covered in account.test.mjs) */
async function phoneSession(e) { return (await import('../account.js')).mintSession(e, PHONE); }
async function register(e, session, auth) {
  const o = await post(e, 'passkey/register-options', { session }); assert.equal(o.status, 200);
  const r = await post(e, 'passkey/register', { session, credential: await auth.create(o.options) });
  assert.equal(r.status, 200, JSON.stringify(r)); return r;
}

test('register-options follows the contract', async () => {
  const e = env(); const session = await phoneSession(e);
  const o = (await post(e, 'passkey/register-options', { session })).options;
  assert.deepEqual(o.rp, { id: 'ishur.io', name: 'ishur.io' });
  assert.equal(o.user.id, P.b64u(enc(PHONE))); assert.equal(o.user.name, PHONE); assert.ok(o.user.displayName);
  assert.deepEqual(o.pubKeyCredParams.map(x => x.alg), [-7, -257]);
  assert.equal(o.authenticatorSelection.residentKey, 'required'); assert.equal(o.authenticatorSelection.userVerification, 'required');
  assert.equal(o.attestation, 'none'); assert.deepEqual(o.excludeCredentials, []);
  assert.equal(e.RATE.ttl.get('passkeych:' + o.challenge), 300, 'challenge kept 5 minutes');
  const s = (await post(env({ STAGING: '1' }), 'passkey/login-options', {})).options;
  assert.equal(s.rpId, 'staging.ishur.io'); assert.deepEqual(s.allowCredentials, []); assert.equal(s.userVerification, 'required');
});

for (const alg of ['ES256', 'RS256']) {
  test(`${alg}: register, list, sign in, the session works, excludeCredentials`, async () => {
    const e = env(); const session = await phoneSession(e); const auth = await makeAuthenticator({ alg });
    const r = await register(e, session, auth);
    assert.equal(r.id, auth.credId);
    const l = await post(e, 'passkey/list', { session });
    assert.equal(l.passkeys.length, 1); assert.equal(l.passkeys[0].deviceLabel, 'iPhone'); assert.equal(l.passkeys[0].publicKey, undefined, 'no key material in the list');
    const o2 = await post(e, 'passkey/register-options', { session });
    assert.deepEqual(o2.options.excludeCredentials, [{ type: 'public-key', id: auth.credId }]);
    const lo = await post(e, 'passkey/login-options', {});
    const li = await post(e, 'passkey/login', { credential: await auth.get(lo.options) });
    assert.equal(li.status, 200, JSON.stringify(li)); assert.equal(li.ok, true); assert.match(li.session, /^acct\.972521234567\./);
    assert.equal((await post(e, 'identities', { session: li.session })).status, 200, 'the minted session is a working account session');
    const log = audit(e); assert.match(log, /מפתח נוסף/); assert.match(log, /Face ID \/ טביעת אצבע: כניסה/);
  });
}

test('synced passkey with counter 0 forever still signs in', async () => {
  const e = env(); const session = await phoneSession(e); const auth = await makeAuthenticator();
  await register(e, session, auth);
  for (let i = 0; i < 2; i++) { const lo = await post(e, 'passkey/login-options', {}); assert.equal((await post(e, 'passkey/login', { credential: await auth.get(lo.options, { counter: 0 }) })).status, 200); }
});

test('an unknown credential is refused', async () => {
  const e = env(); const session = await phoneSession(e);
  await register(e, session, await makeAuthenticator());
  const stranger = await makeAuthenticator(); stranger.userHandle = P.b64u(enc(PHONE));
  const lo = await post(e, 'passkey/login-options', {});
  const r = await post(e, 'passkey/login', { credential: await stranger.get(lo.options) });
  assert.equal(r.status, 404); assert.equal(r.error, 'unknown-credential'); assert.equal(r.session, undefined);
  assert.match(audit(e), /מפתח לא מוכר/);
});

test('a known credential id with a forged signature is refused', async () => {
  const e = env(); const session = await phoneSession(e); const auth = await makeAuthenticator();
  await register(e, session, auth);
  const lo = await post(e, 'passkey/login-options', {});
  const c = await auth.get(lo.options); const sig = P.unb64u(c.response.signature); sig[10] ^= 1; c.response.signature = P.b64u(sig);
  assert.equal((await post(e, 'passkey/login', { credential: c })).status, 403);
  const lo2 = await post(e, 'passkey/login-options', {});
  assert.equal((await post(e, 'passkey/login', { credential: await auth.get(lo2.options, { flags: 0x01 }) })).error, 'bad-assertion', 'no user verification → refused');
  const lo3 = await post(e, 'passkey/login-options', {});
  assert.equal((await post(e, 'passkey/login', { credential: await auth.get(lo3.options, { userHandle: P.b64u(enc('972529999999')) }) })).status, 403, 'userHandle of another account → refused');
});

test('a challenge is single use and expires', async () => {
  const e = env(); const session = await phoneSession(e); const auth = await makeAuthenticator();
  await register(e, session, auth);
  const lo = await post(e, 'passkey/login-options', {});
  const c = await auth.get(lo.options);
  assert.equal((await post(e, 'passkey/login', { credential: c })).status, 200);
  const again = await post(e, 'passkey/login', { credential: c });
  assert.equal(again.status, 403); assert.equal(again.error, 'bad-challenge', 'the same challenge twice is refused');
  /* expiry: the KV mock never forgets, so the stored exp is what refuses it */
  const lo2 = await post(e, 'passkey/login-options', {});
  const k = 'passkeych:' + lo2.options.challenge; const rec = JSON.parse(e.RATE.m.get(k)); rec.exp = Date.now() - 1; e.RATE.m.set(k, JSON.stringify(rec));
  const late = await post(e, 'passkey/login', { credential: await auth.get(lo2.options) });
  assert.equal(late.status, 403); assert.equal(late.error, 'bad-challenge');
  assert.equal(e.RATE.m.has(k), false, 'an expired challenge is deleted too');
  /* a challenge nobody issued */
  assert.equal((await post(e, 'passkey/login', { credential: await auth.get({ challenge: P.b64u(crypto.getRandomValues(new Uint8Array(32))) }) })).error, 'bad-challenge');
  /* a registration challenge cannot sign in, and a failed attempt burns its challenge */
  const ro = await post(e, 'passkey/register-options', { session });
  assert.equal((await post(e, 'passkey/login', { credential: await auth.get(ro.options) })).error, 'bad-challenge');
  const lo3 = await post(e, 'passkey/login-options', {});
  const bad = await auth.get(lo3.options); bad.response.signature = P.b64u(new Uint8Array(70));
  assert.equal((await post(e, 'passkey/login', { credential: bad })).status, 403);
  assert.equal((await post(e, 'passkey/login', { credential: await auth.get(lo3.options) })).error, 'bad-challenge', 'burnt by the failed try');
});

test('a counter that does not move forward is refused', async () => {
  const e = env(); const session = await phoneSession(e); const auth = await makeAuthenticator();
  await register(e, session, auth);
  let lo = await post(e, 'passkey/login-options', {});
  assert.equal((await post(e, 'passkey/login', { credential: await auth.get(lo.options, { counter: 5 }) })).status, 200);
  for (const n of [5, 4, 0]) {
    lo = await post(e, 'passkey/login-options', {});
    const r = await post(e, 'passkey/login', { credential: await auth.get(lo.options, { counter: n }) });
    assert.equal(r.status, 403, 'counter ' + n); assert.equal(r.error, 'counter-replay');
  }
  lo = await post(e, 'passkey/login-options', {});
  assert.equal((await post(e, 'passkey/login', { credential: await auth.get(lo.options, { counter: 6 }) })).status, 200);
  assert.match(audit(e), /counter-replay/);
});

test('delete needs the owner\'s session', async () => {
  const e = env(); const session = await phoneSession(e); const auth = await makeAuthenticator();
  await register(e, session, auth);
  assert.equal((await post(e, 'passkey/delete', { id: auth.credId })).status, 403, 'no session');
  assert.equal((await post(e, 'passkey/delete', { session: session.slice(0, -1) + (session.endsWith('0') ? '1' : '0'), id: auth.credId })).status, 403, 'forged session');
  /* another client's real session cannot touch it */
  const e2s = await (async () => { const A = await import('../account.js'); return A.mintSession(e, '972529999999'); })();
  const other = await post(e, 'passkey/delete', { session: e2s, id: auth.credId });
  assert.equal(other.status, 404); assert.equal((await post(e, 'passkey/list', { session })).passkeys.length, 1, 'still there');
  assert.equal((await post(e, 'passkey/list', { session: e2s })).passkeys.length, 0, 'the other account sees nothing');
  assert.equal((await post(e, 'passkey/delete', { session, id: auth.credId })).status, 200);
  assert.equal((await post(e, 'passkey/list', { session })).passkeys.length, 0);
  const lo = await post(e, 'passkey/login-options', {});
  const gone = await post(e, 'passkey/login', { credential: await auth.get(lo.options) });
  assert.equal(gone.status, 404); assert.equal(gone.error, 'unknown-credential', 'a deleted passkey cannot sign in');
  assert.match(audit(e), /מפתח נמחק/);
});

test('the login rate limit works per IP', async () => {
  const e = env(); const ip = '10.200.0.1';
  for (let i = 0; i < 30; i++) assert.equal((await post(e, 'passkey/login', { credential: { id: 'x', response: {} } }, ip)).status, 403);
  const r = await post(e, 'passkey/login', { credential: { id: 'x', response: {} } }, ip);
  assert.equal(r.status, 429); assert.equal(r.error, 'rate-limited');
  assert.equal((await post(e, 'passkey/login', { credential: { id: 'x', response: {} } }, '10.200.0.2')).status, 403, 'another IP is not limited');
});

test('registration checks: origin, rp, user verification, challenge owner, master', async () => {
  const e = env(); const session = await phoneSession(e);
  const bad = async (opts) => { const a = await makeAuthenticator(opts.auth); const o = await post(e, 'passkey/register-options', { session }); return post(e, 'passkey/register', { session, credential: await a.create(o.options, opts.create || {}) }); };
  assert.equal((await bad({ create: { originOverride: 'https://evil.example' } })).status, 403);
  assert.equal((await bad({ auth: { rpId: 'evil.example' } })).status, 403);
  assert.equal((await bad({ create: { flags: 0x41 } })).status, 403, 'no UV');
  assert.equal((await post(e, 'passkey/list', { session })).passkeys.length, 0);
  /* a challenge issued to one account cannot register on another */
  const other = await (await import('../account.js')).mintSession(e, '972529999999');
  const o = await post(e, 'passkey/register-options', { session });
  assert.equal((await post(e, 'passkey/register', { session: other, credential: await (await makeAuthenticator()).create(o.options) })).error, 'bad-challenge');
  assert.equal((await post(e, 'passkey/register-options', { session: 'acctx.a.b.c' })).error, 'master-account');
  /* the Android app's origin is accepted */
  const and = await makeAuthenticator({ origin: 'android:apk-key-hash:' + P.ANDROID_KEY_HASHES[0] });
  await register(e, session, and);
});

test('an email-only account can hold a passkey and gets an email session back', async () => {
  const e = env(); const A = await import('../account.js');
  const session = await A.mintEmailSession(e, 'new@example.com'); const auth = await makeAuthenticator();
  const o = await post(e, 'passkey/register-options', { session });
  assert.equal(o.options.user.name, 'new@example.com');
  assert.equal((await post(e, 'passkey/register', { session, credential: await auth.create(o.options) })).status, 200);
  const lo = await post(e, 'passkey/login-options', {});
  const li = await post(e, 'passkey/login', { credential: await auth.get(lo.options) });
  assert.equal(li.status, 200); assert.match(li.session, /^acctm\./);
});

test('pure: CBOR, DER and base64url helpers', () => {
  assert.equal(P.b64u(P.unb64u('AQID_-8')), 'AQID_-8');
  assert.deepEqual([...P.cborDecode(cbor(new Map([[1, 2], [-3, enc('x')]]))).value.keys()], [1, -3]);
  const raw = crypto.getRandomValues(new Uint8Array(64)); raw[0] = 0; raw[32] = 0x80;
  assert.deepEqual([...P.derToRaw(rawToDer(raw))], [...raw]);
  assert.throws(() => P.cborDecode(new Uint8Array([0x5f])), /cbor/);
});

test('app request shapes: challenge_id, device, app:1, go.ishur.io origin', async () => {
  const e = env(); const session = await phoneSession(e); const auth = await makeAuthenticator({ origin: 'https://go.ishur.io' });
  const o = await post(e, 'passkey/register-options', { session });
  assert.equal(o.challenge_id, o.options.challenge);
  const r = await post(e, 'passkey/register', { session, credential: await auth.create(o.options), challenge_id: o.challenge_id, device: 'android' });
  assert.equal(r.status, 200); assert.equal(r.ok, true);
  assert.equal((await post(e, 'passkey/list', { session })).passkeys[0].deviceLabel, 'Android');
  const lo = await post(e, 'passkey/login-options', { app: 1 });
  assert.equal(lo.challenge_id, lo.options.challenge);
  const li = await post(e, 'passkey/login', { credential: await auth.get(lo.options), challenge_id: lo.challenge_id, app: 1 });
  assert.equal(li.status, 200); assert.match(li.session, /^acct\./);
  /* a challenge_id that is not the signed one is refused, and burns both */
  const a1 = await post(e, 'passkey/login-options', { app: 1 }), a2 = await post(e, 'passkey/login-options', { app: 1 });
  const x = await post(e, 'passkey/login', { credential: await auth.get(a1.options), challenge_id: a2.challenge_id, app: 1 });
  assert.equal(x.status, 403); assert.equal(x.error, 'bad-challenge');
  /* staging accepts staging.ishur.io only */
  assert.deepEqual(P.rpOf({ STAGING: '1' }).origins.filter(o => o.startsWith('https')), ['https://staging.ishur.io']);
});
