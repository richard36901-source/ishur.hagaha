/* ============================================================================
   ishur.io · passkey.js · Face ID / fingerprint sign-in (WebAuthn passkeys) for client accounts (07/12/2026)
   ----------------------------------------------------------------------------
   Richard 07/12: "כניסה עם Face ID / טביעת אצבע" in the app and on the website.
   No npm dependency: CBOR, COSE and the ES256 / RS256 checks are WebCrypto (attestation 'none', so no
   attestation chain is checked — the same trust model as @simplewebauthn with attestationType 'none').

   Routes (all POST, inside /api/account/, account.js hands them here):
     passkey/register-options {session}            → {ok, options, challenge_id}   PublicKeyCredentialCreationOptionsJSON
     passkey/register         {session, credential, challenge_id?, device?:'iphone'|'android', deviceLabel?} → {ok, id}
     passkey/login-options    {app?}               → {ok, options, challenge_id}   discoverable, allowCredentials []
     passkey/login            {credential, challenge_id?, app?} → {ok, session}  (the id-login shape); 404 unknown-credential
     (challenge_id = options.challenge; when sent it must match the clientDataJSON challenge)
     passkey/list             {session}            → {ok, passkeys:[{id, created, deviceLabel, last}]}
     passkey/delete           {session, id}        → {ok}

   Account id = the phone (972…) of a phone session, or the email of an email-only session. Master sessions
   (acctx.) cannot hold passkeys. user.id = base64url(utf8(account id)); a login's userHandle must match it.

   RP: ishur.io on production, staging.ishur.io on staging (env.STAGING === '1'). env.PASSKEY_RP_ID /
   env.PASSKEY_ORIGINS (comma list) override both, for local tests only.
   Allowed origins: https://<rp>; production also https://www.ishur.io and https://go.ishur.io; and the Android app's
   android:apk-key-hash:<base64url SHA-256 of the signing cert> (upload key ~/.ishur-keys/ishur-upload.jks).

   KV (binding RATE):
     passkey:<account>       [{credId, publicKey (COSE, base64url), alg, counter, created, deviceLabel, last}]
     passkeycred:<credId>    {owner}                            the login index (never KV list())
     passkeych:<challenge>   {kind:'reg'|'login', owner, exp}   5 minutes, deleted on first use
   ========================================================================== */

export const CHALLENGE_TTL = 300, MAX_PASSKEYS = 10;
export const ANDROID_KEY_HASHES = ['AdkohYHY5WN-jvtfo6HndTQrYYe1pWyWDMbZ18OKwsg'];   /* upload key SHA-256 01:D9:28:85:…:C2:C8. With Play App Signing, add Google's app-signing key hash too. */
const ALG_ES256 = -7, ALG_RS256 = -257;

/* ── base64url ─────────────────────────────────────────────────────────────── */
export function b64u(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*$/.test(s)) throw new Error('bad-base64');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
const utf8 = s => new TextEncoder().encode(String(s));
const sha256 = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const eqBytes = (a, b) => { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a[i] ^ b[i]; return x === 0; };
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

/* ── CBOR (the subset WebAuthn uses) → {value, end} ────────────────────────── */
export function cborDecode(buf, pos = 0) {
  const u = buf;
  const need = n => { if (pos + n > u.length) throw new Error('cbor-short'); };
  function arg(info) {
    if (info < 24) return info;
    const n = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : -1;
    if (n < 0) throw new Error('cbor-indefinite');
    need(n); let v = 0; for (let i = 0; i < n; i++) v = v * 256 + u[pos + i]; pos += n; return v;
  }
  function item(depth) {
    if (depth > 16) throw new Error('cbor-deep');
    need(1); const ib = u[pos++], major = ib >> 5, info = ib & 31;
    if (major === 7) { if (info === 20) return false; if (info === 21) return true; if (info === 22) return null; throw new Error('cbor-simple'); }
    const n = arg(info);
    if (major === 0) return n;
    if (major === 1) return -1 - n;
    if (major === 2) { need(n); const b = u.slice(pos, pos + n); pos += n; return b; }
    if (major === 3) { need(n); const t = new TextDecoder().decode(u.slice(pos, pos + n)); pos += n; return t; }
    if (major === 4) { const a = []; for (let i = 0; i < n; i++) a.push(item(depth + 1)); return a; }
    if (major === 5) { const m = new Map(); for (let i = 0; i < n; i++) { const k = item(depth + 1); m.set(k, item(depth + 1)); } return m; }
    throw new Error('cbor-type');
  }
  const value = item(0);
  return { value, end: pos };
}

/* ── authenticator data ────────────────────────────────────────────────────── */
export function parseAuthData(ad) {
  if (!(ad instanceof Uint8Array) || ad.length < 37) throw new Error('authdata-short');
  const flags = ad[32];
  const out = { rpIdHash: ad.slice(0, 32), flags, up: !!(flags & 1), uv: !!(flags & 4), at: !!(flags & 64),
    counter: ((ad[33] << 24) >>> 0) + (ad[34] << 16) + (ad[35] << 8) + ad[36] };
  if (out.at) {
    if (ad.length < 55) throw new Error('authdata-short');
    const len = (ad[53] << 8) + ad[54];
    out.credId = ad.slice(55, 55 + len);
    if (out.credId.length !== len) throw new Error('authdata-short');
    const { end } = cborDecode(ad, 55 + len);
    out.cosePublicKey = ad.slice(55 + len, end);
  }
  return out;
}

/* ── COSE key → WebCrypto key ──────────────────────────────────────────────── */
export async function importCose(coseBytes) {
  const m = cborDecode(coseBytes).value;
  if (!(m instanceof Map)) throw new Error('cose-bad');
  const kty = m.get(1), alg = m.get(3);
  if (kty === 2 && alg === ALG_ES256) {
    const x = m.get(-2), y = m.get(-3);
    if (m.get(-1) !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) throw new Error('cose-bad');
    return { alg, key: await crypto.subtle.importKey('raw', concat(new Uint8Array([4]), x, y), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']) };
  }
  if (kty === 3 && alg === ALG_RS256) {
    const n = m.get(-1), e = m.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array)) throw new Error('cose-bad');
    return { alg, key: await crypto.subtle.importKey('jwk', { kty: 'RSA', n: b64u(n), e: b64u(e), alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']) };
  }
  throw new Error('unsupported-alg');
}

/* ECDSA signatures arrive as DER SEQUENCE{r, s}; WebCrypto wants r||s, 32 bytes each */
export function derToRaw(der) {
  let p = 0;
  if (der[p++] !== 0x30) throw new Error('sig-bad');
  if (der[p] & 0x80) p += 1 + (der[p] & 0x7f); else p++;
  const int = () => {
    if (der[p++] !== 0x02) throw new Error('sig-bad');
    const len = der[p++]; let v = der.slice(p, p + len); p += len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    if (v.length > 32) throw new Error('sig-bad');
    const o = new Uint8Array(32); o.set(v, 32 - v.length); return o;
  };
  return concat(int(), int());
}
async function verifySig(alg, key, sig, data) {
  if (alg === ALG_ES256) return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(sig), data);
  return crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, sig, data);
}

/* ── relying party ─────────────────────────────────────────────────────────── */
export function rpOf(env) {
  const id = String((env && env.PASSKEY_RP_ID) || ((env && env.STAGING === '1') ? 'staging.ishur.io' : 'ishur.io'));
  const origins = (env && env.PASSKEY_ORIGINS) ? String(env.PASSKEY_ORIGINS).split(',').map(s => s.trim()).filter(Boolean)
    : ['https://' + id, ...(id === 'ishur.io' ? ['https://www.ishur.io', 'https://go.ishur.io'] : []), ...ANDROID_KEY_HASHES.map(h => 'android:apk-key-hash:' + h)];
  return { id, name: 'ishur.io', origins };
}

function clientData(credential, type) {
  const raw = unb64u(credential && credential.response && credential.response.clientDataJSON);
  let c; try { c = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new Error('bad-client-data'); }
  if (!c || c.type !== type) throw new Error('bad-type');
  if (typeof c.challenge !== 'string' || !c.challenge) throw new Error('bad-challenge');
  return { c, raw };
}
function checkFlags(a, rpHash) {
  if (!eqBytes(a.rpIdHash, rpHash)) throw new Error('bad-rp');
  if (!a.up) throw new Error('no-user-presence');
  if (!a.uv) throw new Error('no-user-verification');
}

/* registration response → {credId, publicKey, alg, counter}. throws Error(code) */
export async function verifyRegistration(credential, { challenge, rp }) {
  const { c } = clientData(credential, 'webauthn.create');
  if (c.challenge !== challenge) throw new Error('bad-challenge');
  if (!rp.origins.includes(c.origin)) throw new Error('bad-origin');
  const att = cborDecode(unb64u(credential.response.attestationObject)).value;
  if (!(att instanceof Map) || !(att.get('authData') instanceof Uint8Array)) throw new Error('bad-attestation');
  const a = parseAuthData(att.get('authData'));
  checkFlags(a, await sha256(utf8(rp.id)));
  if (!a.at || !a.credId || !a.cosePublicKey) throw new Error('no-credential');
  const credId = b64u(a.credId);
  if (credential.id && credential.id !== credId) throw new Error('id-mismatch');
  const { alg } = await importCose(a.cosePublicKey);
  return { credId, publicKey: b64u(a.cosePublicKey), alg, counter: a.counter };
}

/* assertion response → {counter}. stored = {publicKey, counter}. throws Error(code) */
export async function verifyAssertion(credential, { challenge, rp, stored }) {
  const { c, raw } = clientData(credential, 'webauthn.get');
  if (c.challenge !== challenge) throw new Error('bad-challenge');
  if (!rp.origins.includes(c.origin)) throw new Error('bad-origin');
  const ad = unb64u(credential.response.authenticatorData);
  const a = parseAuthData(ad);
  checkFlags(a, await sha256(utf8(rp.id)));
  const { alg, key } = await importCose(unb64u(stored.publicKey));
  const ok = await verifySig(alg, key, unb64u(credential.response.signature), concat(ad, await sha256(raw))).catch(() => false);
  if (!ok) throw new Error('bad-signature');
  /* synced passkeys (iCloud Keychain, Google Password Manager) report 0 forever; a non-zero counter must move forward */
  const prev = Number(stored.counter) || 0;
  if ((a.counter !== 0 || prev !== 0) && a.counter <= prev) throw new Error('counter-replay');
  return { counter: a.counter };
}

/* ── KV ────────────────────────────────────────────────────────────────────── */
const kvJson = async (env, k) => { try { return JSON.parse((await env.RATE.get(k)) || 'null'); } catch { return null; } };
export async function listPasskeys(env, owner) { const l = await kvJson(env, 'passkey:' + owner); return Array.isArray(l) ? l : []; }
const savePasskeys = (env, owner, l) => env.RATE.put('passkey:' + owner, JSON.stringify(l));
async function newChallenge(env, kind, owner = '') {
  const ch = b64u(crypto.getRandomValues(new Uint8Array(32)));
  await env.RATE.put('passkeych:' + ch, JSON.stringify({ kind, owner, exp: Date.now() + CHALLENGE_TTL * 1000 }), { expirationTtl: CHALLENGE_TTL });
  return ch;
}
/* single use: the row is deleted before anything is checked, so a failed attempt burns it too */
async function takeChallenge(env, ch, kind) {
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(String(ch || ''))) return null;
  const rec = await kvJson(env, 'passkeych:' + ch);
  if (!rec) return null;
  await env.RATE.delete('passkeych:' + ch).catch(() => {});
  if (rec.kind !== kind || !(Number(rec.exp) > Date.now())) return null;
  return rec;
}
function challengeOf(credential) { try { return JSON.parse(new TextDecoder().decode(unb64u(credential.response.clientDataJSON))).challenge; } catch { return ''; } }
export function deviceLabelOf(given, ua) {
  const g = String(given || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 40);
  if (g) return g;
  const u = String(ua || '');
  return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Macintosh|Mac OS X/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'מכשיר';
}
export const publicView = p => ({ id: p.credId, created: p.created || '', deviceLabel: p.deviceLabel || '', last: p.last || '' });

/* ── routes ────────────────────────────────────────────────────────────────── */
/* a: { verifySession, verifyEmailSession, mintSession, mintEmailSession } from account.js */
export async function handlePasskey(path, b, env, origin, d, a, request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rp = rpOf(env);
  const log = (action, ok, x = {}) => d.logEvent(env, { area: 'אזור אישי', action: 'Face ID / טביעת אצבע: ' + action, ok, review: !ok && !!x.review, phone: x.phone || '', detail: String(x.detail || '').slice(0, 200) }).catch(() => {});
  const phoneOf = o => (/^972\d{8,9}$/.test(o) ? o : '');

  if (path === 'passkey/login-options') {
    if ((d.memOver && d.memOver('pkopt:' + ip, 60, 3600)) || await d.overBudget(env, 'rl:pkopt:' + ip, 60, 3600)) return d.deny(429, 'rate-limited', origin);
    const challenge = await newChallenge(env, 'login');
    return d.okJson({ ok: true, options: { challenge, rpId: rp.id, timeout: CHALLENGE_TTL * 1000, userVerification: 'required', allowCredentials: [] }, challenge_id: challenge }, origin);
  }
  if (path === 'passkey/login') {
    if ((d.memOver && d.memOver('pklogin:' + ip, 30, 3600)) || await d.overBudget(env, 'rl:pklogin:' + ip, 30, 3600)) { await log('כניסה נחסמה (יותר מדי ניסיונות מאותה כתובת)', false, { detail: ip }); return d.deny(429, 'rate-limited', origin); }
    const cred = b.credential;
    if (!cred || typeof cred !== 'object' || !cred.response) return d.deny(400, 'bad-credential', origin);
    if (b.challenge_id && String(b.challenge_id) !== challengeOf(cred)) { await takeChallenge(env, String(b.challenge_id), 'login'); await log('כניסה נדחתה: אתגר לא תואם', false); return d.deny(403, 'bad-challenge', origin); }
    const ch = await takeChallenge(env, challengeOf(cred), 'login');
    if (!ch) { await log('כניסה נדחתה: אתגר לא בתוקף או שכבר נוצל', false); return d.deny(403, 'bad-challenge', origin); }
    const credId = String(cred.id || cred.rawId || '');
    const idx = /^[A-Za-z0-9_-]{16,1400}$/.test(credId) ? await kvJson(env, 'passkeycred:' + credId) : null;
    const owner = idx && String(idx.owner || '');
    const list = owner ? await listPasskeys(env, owner) : [];
    const stored = list.find(p => p.credId === credId);
    if (!stored) { await log('כניסה נדחתה: מפתח לא מוכר', false, { detail: credId.slice(0, 16) }); return d.deny(404, 'unknown-credential', origin); }   /* 404: the app drops its local passkey hint */
    if (cred.response.userHandle) {
      let uh = ''; try { uh = new TextDecoder().decode(unb64u(cred.response.userHandle)); } catch {}
      if (uh !== owner) { await log('כניסה נדחתה: המפתח לא שייך לחשבון', false, { phone: phoneOf(owner), review: true }); return d.deny(403, 'unknown-credential', origin); }
    }
    let r;
    try { r = await verifyAssertion(cred, { challenge: ch && challengeOf(cred), rp, stored }); }
    catch (e) { const why = String((e && e.message) || e); await log('כניסה נדחתה: ' + why, false, { phone: phoneOf(owner), review: why === 'counter-replay' }); return d.deny(403, why === 'counter-replay' ? 'counter-replay' : 'bad-assertion', origin); }
    if (env.RATE && phoneOf(owner) && await env.RATE.get('acctblock:' + owner).catch(() => null)) { await log('כניסה נדחתה: החשבון חסום', false, { phone: owner }); return d.deny(403, 'blocked', origin); }
    stored.counter = r.counter; stored.last = new Date().toISOString();
    await savePasskeys(env, owner, list);
    const session = phoneOf(owner) ? await a.mintSession(env, owner) : await a.mintEmailSession(env, owner);
    await log('כניסה (' + (stored.deviceLabel || 'מכשיר') + ')', true, { phone: phoneOf(owner), detail: phoneOf(owner) ? '' : owner });
    return d.okJson({ ok: true, session }, origin);
  }

  /* everything below needs the owner's session (phone or email; master sessions have no passkeys) */
  const s = String(b.session || '');
  if (/^acctx\./.test(s)) return d.deny(403, 'master-account', origin);
  const owner = (await a.verifySession(env, s, d.safeEqual)) || (await a.verifyEmailSession(env, s, d.safeEqual));
  if (!owner) return d.deny(403, 'bad-session', origin);
  const phone = phoneOf(owner);

  if (path === 'passkey/register-options') {
    if (await d.overBudget(env, 'rl:pkreg:' + owner, 20, 3600)) return d.deny(429, 'rate-limited', origin);
    const list = await listPasskeys(env, owner);
    if (list.length >= MAX_PASSKEYS) return d.deny(409, 'too-many-passkeys', origin);
    const challenge = await newChallenge(env, 'reg', owner);
    await log('התחלת הוספת מפתח', true, { phone, detail: phone ? '' : owner });
    return d.okJson({ ok: true, options: {
      rp: { id: rp.id, name: rp.name },
      user: { id: b64u(utf8(owner)), name: owner, displayName: phone ? '0' + phone.slice(3) : owner },
      challenge,
      pubKeyCredParams: [{ type: 'public-key', alg: ALG_ES256 }, { type: 'public-key', alg: ALG_RS256 }],
      timeout: CHALLENGE_TTL * 1000,
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      excludeCredentials: list.map(p => ({ type: 'public-key', id: p.credId })),
      attestation: 'none',
    }, challenge_id: challenge }, origin);
  }
  if (path === 'passkey/register') {
    const cred = b.credential;
    if (!cred || typeof cred !== 'object' || !cred.response) return d.deny(400, 'bad-credential', origin);
    if (b.challenge_id && String(b.challenge_id) !== challengeOf(cred)) { await takeChallenge(env, String(b.challenge_id), 'reg'); return d.deny(403, 'bad-challenge', origin); }
    const ch = await takeChallenge(env, challengeOf(cred), 'reg');
    if (!ch || ch.owner !== owner) { await log('הוספת מפתח נדחתה: אתגר לא בתוקף', false, { phone }); return d.deny(403, 'bad-challenge', origin); }
    let r;
    try { r = await verifyRegistration(cred, { challenge: challengeOf(cred), rp }); }
    catch (e) { const why = String((e && e.message) || e); await log('הוספת מפתח נדחתה: ' + why, false, { phone }); return d.deny(403, 'bad-registration', origin); }
    const taken = await kvJson(env, 'passkeycred:' + r.credId);
    if (taken && taken.owner !== owner) { await log('הוספת מפתח נדחתה: המפתח כבר רשום לחשבון אחר', false, { phone, review: true }); return d.deny(409, 'credential-taken', origin); }
    const list = (await listPasskeys(env, owner)).filter(p => p.credId !== r.credId);
    if (list.length >= MAX_PASSKEYS) return d.deny(409, 'too-many-passkeys', origin);
    const rec = { credId: r.credId, publicKey: r.publicKey, alg: r.alg, counter: r.counter, created: new Date().toISOString(), deviceLabel: deviceLabelOf(b.deviceLabel || ({ iphone: 'iPhone', android: 'Android' })[String(b.device || '').toLowerCase()], request.headers.get('User-Agent')), last: '' };
    list.push(rec);
    await savePasskeys(env, owner, list);
    await env.RATE.put('passkeycred:' + r.credId, JSON.stringify({ owner }));
    await log('מפתח נוסף (' + rec.deviceLabel + ')', true, { phone, detail: phone ? '' : owner });
    return d.okJson({ ok: true, id: r.credId }, origin);
  }
  if (path === 'passkey/list') return d.okJson({ ok: true, passkeys: (await listPasskeys(env, owner)).map(publicView) }, origin);
  if (path === 'passkey/delete') {
    const id = String(b.id || '');
    const list = await listPasskeys(env, owner);
    const hit = list.find(p => p.credId === id);
    if (!hit) { await log('מחיקת מפתח נדחתה: לא נמצא בחשבון', false, { phone }); return d.deny(404, 'not-found', origin); }
    await savePasskeys(env, owner, list.filter(p => p.credId !== id));
    await env.RATE.delete('passkeycred:' + id).catch(() => {});
    await log('מפתח נמחק (' + (hit.deviceLabel || 'מכשיר') + ')', true, { phone, detail: phone ? '' : owner });
    return d.okJson({ ok: true }, origin);
  }
  return d.deny(404, 'unknown-account-route', origin);
}
