// node --test worker/test/rep-calls.test.mjs — 28/11 recorded outbound calls of the human reps (rep-calls.js):
// the bridge flow against a fake Telnyx, the signed webhook, the recording in a fake R2, hours / Shabbat / do-not-call,
// who may dial, a dial the carrier refuses (empty balance), webhooks delivered twice, retention and delete-on-request.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { shabbatHold } from '../index.js';
import { handleRepCall, handleTelnyxVoice, handleRepVoice, handleEvent, hoursOk, ilNumber, callIdOk, newCallId, repCallsDaily, sweepOpen, purge, kindOf, retentionMonths, maskPhone, ACK_TEXT, PROVIDERS } from '../rep-calls.js';
import { telnyx as telnyxProvider, stateOf, readState, verifySig as verifyTelnyx } from '../rep-provider-telnyx.js';
import { handleCallers } from '../callers.js';
import { rolesOf } from '../roles.js';
import { createSession } from '../auth.js';
import { SETTINGS } from '../cfg.js';
import * as audit from '../audit.js';
import { rowFromAudit, matches } from '../calls-log.js';
import { costSplit } from '../ops-calls.js';
import { aggregateDay, callView, isCallRecord } from '../calls-totals.js';
import { okJson, deny, isAdmin, normPhone, kvPrefix } from '../lib.js';

const R = 'richardtomskiy@gmail.com', S = 'shalevdrix3@gmail.com', REP = 'rep@example.com', DEVONLY = 'dev@example.com', NOBODY = 'staff@example.com';
const REP_PHONE = '972501112233', S_PHONE = '972502223344', LEAD = '972521234567', CLIENT = '972529876543', TOKEN = 'aaaaaaaa-1111-4222-8333-444444444444';
/* Israel is UTC+2 on these dates (winter) */
const TUE_NOON = Date.parse('2026-12-01T10:00:00Z');   /* Tue 12:00 */
const TUE_0930 = Date.parse('2026-12-01T07:30:00Z');   /* Tue 09:30: clients yes, leads not yet */
const TUE_2030 = Date.parse('2026-12-01T18:30:00Z');   /* Tue 20:30: clients yes, leads no more */
const TUE_2130 = Date.parse('2026-12-01T19:30:00Z');   /* Tue 21:30: nobody */
const FRI_1500 = Date.parse('2026-12-04T13:00:00Z');   /* Fri 15:00: Shabbat hold */
const SAT_2200 = Date.parse('2026-12-05T20:00:00Z');   /* Sat 22:00: still held (until Sun 06:00) */

function kv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, meta, get: async (k, t) => (m.has(k) ? (t === 'arrayBuffer' ? m.get(k) : m.get(k)) : null),
    put: async (k, v, o = {}) => { m.set(k, typeof v === 'string' ? v : v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); },
    delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) };
}
function r2() {
  const m = new Map(), ops = { put: 0, delete: 0 };
  const obj = (k, v) => ({ key: k, size: v.buf.byteLength, httpMetadata: v.httpMetadata, customMetadata: v.customMetadata, arrayBuffer: async () => v.buf.buffer });
  return { m, ops,
    put: async (k, val, o = {}) => { ops.put++; const buf = val instanceof ArrayBuffer ? new Uint8Array(val) : new TextEncoder().encode(String(val)); m.set(k, { buf, httpMetadata: o.httpMetadata || {}, customMetadata: o.customMetadata || {} }); },
    head: async k => (m.has(k) ? obj(k, m.get(k)) : null), get: async k => (m.has(k) ? obj(k, m.get(k)) : null),
    delete: async k => { ops.delete++; m.delete(k); } };
}

/* ── a fake Telnyx: every request is recorded; POST /v2/calls hands out leg ids ── */
let realFetch, T;
const MP3 = new Uint8Array(4096).fill(7);
function telnyx() {
  const t = { reqs: [], n: 0, refuseDial: null, refuseAction: {}, recStatus: 200, telnyxRecs: [{ id: 'recA' }], refuseRecDelete: false };
  t.fetch = async (u, init = {}) => {
    const url = String(u);
    if (url.startsWith('https://api.telnyx.com/v2')) {
      const path = url.slice('https://api.telnyx.com/v2'.length), body = JSON.parse(init.body || '{}');
      assert.equal(init.headers.Authorization, 'Bearer tk');
      t.reqs.push({ path, body, method: init.method });
      /* Telnyx's own copy of a recording: listed by the recorded leg, deleted by id */
      if (path.startsWith('/recordings?')) return new Response(JSON.stringify({ data: t.telnyxRecs }), { status: 200 });
      if (path.startsWith('/recordings/')) { if (t.refuseRecDelete) return new Response('{}', { status: 500 }); t.telnyxRecs = t.telnyxRecs.filter(x => x.id !== path.split('/').pop()); return new Response(JSON.stringify({ data: {} }), { status: 200 }); }
      if (path === '/calls') {
        if (t.refuseDial) return new Response(JSON.stringify({ errors: [t.refuseDial] }), { status: t.refuseDial.http || 403 });
        return new Response(JSON.stringify({ data: { call_control_id: 'v3:leg' + (++t.n), call_leg_id: 'leg' + t.n, call_session_id: 'sess1' } }), { status: 200 });
      }
      const name = path.split('/').pop();
      if (t.refuseAction[name]) return new Response(JSON.stringify({ errors: [{ code: '90018', detail: 'refused' }] }), { status: 422 });
      return new Response(JSON.stringify({ data: { result: 'ok' } }), { status: 200 });
    }
    if (url.startsWith('https://rec.telnyx.test/')) { t.reqs.push({ path: 'GET ' + url }); return t.recStatus === 200 ? new Response(MP3, { status: 200, headers: { 'content-type': 'audio/mpeg' } }) : new Response('gone', { status: t.recStatus }); }
    t.reqs.push({ path: 'OTHER ' + url });
    return new Response('{}');
  };
  t.cmds = () => t.reqs.filter(r => r.path.startsWith('/calls')).map(r => (r.path === '/calls' ? 'dial:' + r.body.to : r.path.split('/').pop()));
  t.dials = () => t.reqs.filter(r => r.path === '/calls');
  t.recDeletes = () => t.reqs.filter(r => r.method === 'DELETE' && r.path.startsWith('/recordings/')).map(r => r.path);
  return t;
}
before(() => { realFetch = globalThis.fetch; });
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { T = telnyx(); globalThis.fetch = T.fetch; });

const users = () => ({
  ['user:' + R]: JSON.stringify({ email: R, name: 'ריצארד', role: 'owner', pages: 'all', layers: 'all', active: true }),
  ['user:' + S]: JSON.stringify({ email: S, name: 'שלו', role: 'staff', pages: 'all', layers: 'all', active: true }),
  ['user:' + REP]: JSON.stringify({ email: REP, name: 'דנה', role: 'staff', pages: ['sales'], layers: [], active: true }),
  ['user:' + DEVONLY]: JSON.stringify({ email: DEVONLY, name: 'מפתח', role: 'staff', pages: [], layers: [], active: true }),
  ['user:' + NOBODY]: JSON.stringify({ email: NOBODY, name: 'צוות', role: 'staff', pages: [], layers: [], active: true }),
  ['staffrole:' + REP]: JSON.stringify({ roles: ['sales'] }),
  ['staffrole:' + DEVONLY]: JSON.stringify({ roles: ['dev'] }),
  ['caller:' + REP_PHONE]: JSON.stringify({ name: 'דנה', email: REP, active: true }),
  ['caller:' + S_PHONE]: JSON.stringify({ name: 'שלו', email: S, active: true }),
  ['token:' + TOKEN]: JSON.stringify({ phone: CLIENT, name: 'החתונה של נועם' }),
  ['repack:' + REP]: JSON.stringify({ email: REP, name: 'דנה', at: '2026-11-29T08:00:00.000Z', text: 'x', v: 1 }),
  ['repack:' + S]: JSON.stringify({ email: S, name: 'שלו', at: '2026-11-29T09:00:00.000Z', text: 'x', v: 1 }),
  ['repack:' + R]: JSON.stringify({ email: R, name: 'ריצארד', at: '2026-11-29T07:00:00.000Z', text: 'x', v: 1 }),
});
const on = () => ({ 'cfg:rep_calls': JSON.stringify({ value: 'on' }) });
function mkEnv(extraKv = {}, extra = {}) {
  return { ADMIN_KEY: 'k', TELNYX_KEY: 'tk', TELNYX_CC_APP_ID: 'app1', REP_CALLS_FROM: '+972555077733', REP_CALLS_NOTICE_URL: 'https://ishur.io/assets/audio/call-recorded-he.mp3',
    TELNYX_PUBLIC_KEY: PUB, RATE: kv({ ...users(), ...on(), ...extraKv }), AUDIT_R2: r2(), ...extra };
}
function mkD(now, over = {}) {
  const d = { slack: [], log: [], now: () => d.t, t: now };
  return Object.assign(d, { shabbatHold: n => shabbatHold(n), tokenRecord: async (e, t) => { try { return JSON.parse(await e.RATE.get('token:' + t)); } catch { return null; } },
    slackPost: async (_e, text, o) => { d.slack.push({ text, o }); }, logEvent: async (_e, row) => { d.log.push(row); },
    getUser: async (e, m) => { try { return JSON.parse(await e.RATE.get('user:' + m)); } catch { return null; } } }, over);
}
const call = async (env, d, who, body, key = 'k') => {
  const r = await handleRepCall(new Request('https://x/api/rep-call', { method: 'POST', headers: who ? { 'x-ishur-user': who } : {}, body: JSON.stringify({ admin_key: key, ...body }) }), env, '', d);
  return { status: r.status, ...(await r.json()) };
};
const rec = async (env, id) => JSON.parse(await env.RATE.get('repcall:' + id));
let evN = 0;
/* a Telnyx webhook event, as Telnyx sends it (our id and the leg ride in client_state) */
const ev = (type, id, leg, payload = {}) => ({ id: 'ev' + (++evN), event_type: type, payload: { client_state: stateOf(id, leg), ...payload } });
const rows = async env => (await audit.query(env, { kind: 'call', days: 3, limit: 100 })).map(rowFromAudit);

/* ── Ed25519 key for the signed webhook ── */
let PUB = '', PRIV = null;
const b64 = u => Buffer.from(u).toString('base64');
before(async () => {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  PRIV = kp.privateKey; PUB = b64(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
});
const signed = async (body, { ts = Math.floor(Date.now() / 1000), key = PRIV } = {}) => {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const sig = b64(new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(`${ts}|${raw}`))));
  return { raw, headers: { 'Content-Type': 'application/json', 'telnyx-signature-ed25519': sig, 'telnyx-timestamp': String(ts) } };
};
/* signed at the handler's own clock (d.t): the 5-minute window is checked against it */
const hook = async (env, d, event, opt) => { const s = await signed({ data: event, meta: { attempt: 1 } }, { ts: Math.floor(d.t / 1000), ...(opt || {}) }); const r = await handleTelnyxVoice(new Request('https://x/api/telnyx-voice', { method: 'POST', headers: s.headers, body: s.raw }), env, '', d); return { status: r.status, ...(await r.json()) }; };

/* dial + walk the happy path up to (and including) the recording; returns the call id */
async function fullCall(env, d, { who = REP, phone = LEAD, ref = { type: 'lead', name: 'יוסי כהן' }, talkMs = 65000 } = {}) {
  const r = await call(env, d, who, { action: 'dial', phone, ref });
  assert.equal(r.ok, true, JSON.stringify(r));
  const id = r.call.id;
  await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  await hook(env, d, ev('call.answered', id, 'c', { call_control_id: 'v3:leg2' }));
  await hook(env, d, ev('call.bridged', id, 'r'));
  const t0 = d.t; d.t += talkMs;
  await hook(env, d, ev('call.hangup', id, 'c', { hangup_cause: 'normal_clearing', hangup_source: 'callee' }));
  await hook(env, d, ev('call.hangup', id, 'r', { hangup_cause: 'normal_clearing' }));
  return { id, t0 };
}
const saved = (id, extra = {}) => ev('call.recording.saved', id, 'r', { channels: 'dual', call_leg_id: '428c31b6-7af4-4bcb-b7f5-5013ef9657c1', recording_urls: { mp3: 'https://rec.telnyx.test/' + id + '.mp3' }, recording_started_at: '2026-12-01T10:00:05Z', recording_ended_at: '2026-12-01T10:01:10Z', ...extra });

/* ── pure ──────────────────────────────────────────────────────────────── */
test('hours: leads 10:00–20:00, clients 09:00–21:00 (Israel time); Shabbat hold Fri 14:00 → Sun 06:00', () => {
  assert.equal(hoursOk('lead', TUE_NOON), true); assert.equal(hoursOk('client', TUE_NOON), true);
  assert.equal(hoursOk('lead', TUE_0930), false); assert.equal(hoursOk('client', TUE_0930), true);
  assert.equal(hoursOk('lead', TUE_2030), false); assert.equal(hoursOk('client', TUE_2030), true);
  assert.equal(hoursOk('lead', TUE_2130), false); assert.equal(hoursOk('client', TUE_2130), false);
  assert.equal(hoursOk('lead', Date.parse('2026-12-01T08:00:00Z')), true, '10:00 sharp'); assert.equal(hoursOk('lead', Date.parse('2026-12-01T18:00:00Z')), false, '20:00 sharp');
  assert.equal(hoursOk('anything-else', TUE_0930), false, 'an unknown kind gets the lead window');
  assert.equal(shabbatHold(FRI_1500), true); assert.equal(shabbatHold(SAT_2200), true); assert.equal(shabbatHold(TUE_NOON), false);
});
test('ids, client_state, numbers, settings', () => {
  const id = newCallId(TUE_NOON);
  assert.equal(callIdOk(id), true); assert.match(id, /^[A-Za-z0-9_]{8,80}$/, 'fits /rec/<id> and /api/rec-archive');
  assert.deepEqual(readState(stateOf(id, 'c')), { rc: id, leg: 'c' });
  assert.equal(readState('bm90LW91cnM='), null); assert.equal(readState(Buffer.from(JSON.stringify({ rc: 'call_abc12345', leg: 'r' })).toString('base64')), null, 'a Retell id is not ours');
  for (const ok of ['972521234567', '97231234567', '972771234567']) assert.equal(ilNumber(ok), true, ok);
  for (const bad of ['15551234567', '447700900123', '97212', '', '9721234567890']) assert.equal(ilNumber(bad), false, bad);
  assert.equal(SETTINGS.rep_calls.default, 'off', 'the switch is OFF by default'); assert.equal(SETTINGS.rep_calls_retention.default, 12);
  assert.equal(retentionMonths({}), 12); assert.equal(retentionMonths({ rep_calls_retention: 6 }), 6); assert.equal(retentionMonths({ rep_calls_retention: 0 }), 12);
  assert.equal(maskPhone('972501112233'), '050•••••33');
});

/* ── the signature ─────────────────────────────────────────────────────── */
test('webhook signature: Ed25519 over "<timestamp>|<raw body>"; wrong key, changed body, old timestamp and a missing key are refused', async () => {
  const env = mkEnv(), d = mkD(Date.now());
  const s = await signed({ data: { id: 'e1', event_type: 'call.initiated', payload: {} } });
  assert.equal(await verifyTelnyx(env, s.raw, s.headers['telnyx-signature-ed25519'], s.headers['telnyx-timestamp']), true);
  assert.equal(await verifyTelnyx(env, s.raw + ' ', s.headers['telnyx-signature-ed25519'], s.headers['telnyx-timestamp']), false, 'body changed');
  assert.equal(await verifyTelnyx(env, s.raw, s.headers['telnyx-signature-ed25519'], String(Number(s.headers['telnyx-timestamp']) + 1)), false, 'timestamp changed');
  const other = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const forged = await signed(JSON.parse(s.raw), { key: other.privateKey });
  assert.equal(await verifyTelnyx(env, forged.raw, forged.headers['telnyx-signature-ed25519'], forged.headers['telnyx-timestamp']), false, 'another key');
  const old = await signed(JSON.parse(s.raw), { ts: Math.floor(Date.now() / 1000) - 301 });
  assert.equal(await verifyTelnyx(env, old.raw, old.headers['telnyx-signature-ed25519'], old.headers['telnyx-timestamp']), false, 'older than 5 minutes');
  assert.equal(await verifyTelnyx({ ...env, TELNYX_PUBLIC_KEY: '' }, s.raw, s.headers['telnyx-signature-ed25519'], s.headers['telnyx-timestamp']), false);
  assert.equal(await verifyTelnyx(env, s.raw, '', s.headers['telnyx-timestamp']), false); assert.equal(await verifyTelnyx(env, s.raw, 'not-base64!!', 'abc'), false);
  /* through the handler */
  const post = (e, hdr, raw) => handleTelnyxVoice(new Request('https://x/api/telnyx-voice', { method: 'POST', headers: hdr, body: raw }), e, '', d);
  assert.equal((await post(env, s.headers, s.raw)).status, 200);
  assert.equal((await post(env, forged.headers, forged.raw)).status, 401);
  assert.equal((await post(env, { 'Content-Type': 'application/json' }, s.raw)).status, 401, 'no signature headers');
  assert.equal((await post({ ...env, TELNYX_PUBLIC_KEY: '' }, s.headers, s.raw)).status, 503, 'no public key configured = closed');
});
test('route wiring: /api/telnyx-voice through the Worker refuses an unsigned body and accepts a signed one', async () => {
  const env = mkEnv(); const ctx = { waitUntil: p => { if (p && p.catch) p.catch(() => {}); }, passThroughOnException: () => {} };
  const bad = await worker.fetch(new Request('https://go.ishur.io/api/telnyx-voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"data":{"event_type":"call.hangup"}}' }), env, ctx);
  assert.equal(bad.status, 401);
  const s = await signed({ data: { id: 'wire1', event_type: 'call.initiated', payload: {} } });
  const good = await worker.fetch(new Request('https://go.ishur.io/api/telnyx-voice', { method: 'POST', headers: s.headers, body: s.raw }), env, ctx);
  assert.equal(good.status, 200); assert.equal((await good.json()).ignored, 'not-a-rep-call');
  assert.equal(T.dials().length, 0);
});

/* ── who may dial ──────────────────────────────────────────────────────── */
test('permissions: no person, a role outside sales/admin/client_comms, a wrong key — refused, and Telnyx is never called', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  assert.equal((await call(env, d, '', { action: 'dial', phone: LEAD })).status, 401, 'the shared key alone carries no person');
  assert.deepEqual([(await call(env, d, DEVONLY, { action: 'dial', phone: LEAD })).status, (await call(env, d, DEVONLY, { action: 'dial', phone: LEAD })).error], [403, 'role']);
  assert.equal((await call(env, d, NOBODY, { action: 'dial', phone: LEAD })).error, 'role');
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD }, 'wrong')).status, 403);
  assert.equal((await call(env, d, 'not-a-user@example.com', { action: 'dial', phone: LEAD })).status, 403, 'unknown e-mail has no roles');
  /* status says the same, quietly: the pages hide the button */
  assert.deepEqual([(await call(env, d, DEVONLY, { action: 'status' })).can_dial, (await call(env, d, '', { action: 'status' })).can_dial], [false, false]);
  assert.equal((await call(env, d, REP, { action: 'status' })).can_dial, true);
  assert.equal(T.reqs.length, 0);
});
test('permissions through the Worker: a signed-in rep gets status, the same request without a session gets nothing; x-ishur-user cannot be spoofed', async () => {
  const env = mkEnv(); const ctx = { waitUntil: p => { if (p && p.catch) p.catch(() => {}); }, passThroughOnException: () => {} };
  const tok = await createSession(env, REP);
  const post = (headers, body) => worker.fetch(new Request('https://go.ishur.io/api/rep-call', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io', ...headers }, body: JSON.stringify(body) }), env, ctx);
  const me = await (await post({}, { session: tok, action: 'status', sweep: false })).json();
  assert.equal(me.ok, true); assert.equal(me.my_phone, '050•••••33'); assert.equal(me.enabled, true);
  const spoof = await post({ 'x-ishur-user': REP }, { admin_key: 'k', action: 'dial', phone: LEAD });
  assert.equal(spoof.status, 401, 'a header typed by the client is dropped by the gate');
  const anon = await post({}, { action: 'dial', phone: LEAD });
  assert.equal(anon.status, 403);
  assert.equal(T.dials().length, 0);
});
test('the rep phone: only the caller record with HER e-mail; never from the request; no record = no dial', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const r = await call(env, d, REP, { action: 'dial', phone: LEAD, rep_phone: '972509999999', from: '+15550001111', to_rep: '972509999999' });
  assert.equal(r.ok, true);
  assert.deepEqual(T.dials().map(x => [x.body.to, x.body.from, x.body.connection_id]), [['+' + REP_PHONE, '+972555077733', 'app1']]);
  /* Richard is an admin but has no phone on file */
  const r2 = await call(env, d, R, { action: 'dial', phone: LEAD });
  assert.deepEqual([r2.status, r2.error], [409, 'no-rep-phone']);
  /* an inactive caller record does not count */
  await env.RATE.put('caller:' + S_PHONE, JSON.stringify({ name: 'שלו', email: S, active: false }));
  assert.equal((await call(env, d, S, { action: 'dial', phone: LEAD })).error, 'no-rep-phone');
  assert.equal(T.dials().length, 1);
});
test('callers: a signed-in person without the admin role cannot add or remove a caller phone (so she cannot repoint "her" phone)', async () => {
  const env = mkEnv();
  const d = { okJson, deny, isAdmin, normPhone, kvPrefix, rolesOf };
  const post = async (who, body) => { const r = await handleCallers(new Request('https://x/api/callers', { method: 'POST', headers: who ? { 'x-ishur-user': who } : {}, body: JSON.stringify({ admin_key: 'k', ...body }) }), env, '', d); return { status: r.status, ...(await r.json()) }; };
  assert.deepEqual([(await post(REP, { add: { name: 'דנה', phone: '0509999999', email: REP } })).status, (await post(REP, { remove: { phone: S_PHONE } })).status], [403, 403]);
  assert.equal(await env.RATE.get('caller:972509999999'), null); assert.ok(await env.RATE.get('caller:' + S_PHONE));
  assert.equal((await post(REP, { clock: { on: true } })).ok, true, 'her own shift still works');
  assert.equal((await post(S, { add: { name: 'מיכל', phone: '0509999999', email: 'm@example.com' } })).ok, true, 'an admin adds');
});

/* ── the switch ────────────────────────────────────────────────────────── */
test('kill switch: default OFF dials nothing; only an admin turns it on; it is read fresh', async () => {
  const env = mkEnv(); await env.RATE.delete('cfg:rep_calls');
  const d = mkD(TUE_NOON);
  const off = await call(env, d, REP, { action: 'dial', phone: LEAD });
  assert.deepEqual([off.status, off.error], [503, 'off']);
  assert.deepEqual([(await call(env, d, REP, { action: 'status' })).can_dial, (await call(env, d, REP, { action: 'status' })).reason], [false, 'off']);
  assert.equal((await call(env, d, REP, { action: 'switch', on: true })).error, 'admin-only');
  assert.equal(T.reqs.length, 0);
  assert.equal((await call(env, d, S, { action: 'switch', on: true })).enabled, true);
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).ok, true, 'on at once, no 60 s wait');
  assert.equal(JSON.parse(await env.RATE.get('cfg:rep_calls')).by, S);
  assert.ok(d.log.some(r => /הופעל/.test(r.action)));
  await call(env, d, S, { action: 'switch', on: false });
  await call(env, d, REP, { action: 'hangup', id: (await call(env, d, REP, { action: 'status' })).live.id });
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).error, 'off');
});
test('not configured: any missing piece (app id, caller id, public key, R2) refuses before the carrier; the notice file is NOT one of them', async () => {
  const d = mkD(TUE_NOON);
  for (const k of ['TELNYX_KEY', 'TELNYX_CC_APP_ID', 'REP_CALLS_FROM', 'TELNYX_PUBLIC_KEY', 'AUDIT_R2']) {
    const env = mkEnv(); delete env[k];
    const r = await call(env, d, S, { action: 'dial', phone: LEAD });
    assert.deepEqual([r.status, r.error, r.missing], [503, 'not-configured', [k]], k);
  }
  assert.equal(T.reqs.length, 0);
  const env = mkEnv(); delete env.REP_CALLS_NOTICE_URL;
  assert.equal((await call(env, d, S, { action: 'dial', phone: LEAD })).ok, true, 'no notice file: the call goes out');
  const unknown = await call({ ...mkEnv(), REP_CALLS_PROVIDER: 'nobody' }, d, S, { action: 'dial', phone: LEAD });
  assert.deepEqual([unknown.error, unknown.missing], ['not-configured', ['REP_CALLS_PROVIDER']], 'an unknown provider name dials nothing');
});

/* ── hours, Shabbat, do-not-call ───────────────────────────────────────── */
test('guards: lead and client windows, Shabbat, do-not-call, foreign and own numbers — nothing reaches Telnyx', async () => {
  const env = mkEnv();
  const at = (now, body) => call(env, mkD(now), REP, { action: 'dial', ...body });
  assert.equal((await at(TUE_0930, { phone: LEAD })).error, 'hours-lead');
  assert.equal((await at(TUE_2030, { phone: LEAD })).error, 'hours-lead');
  assert.equal((await at(TUE_2130, { phone: CLIENT, ref: { type: 'client', token: TOKEN } })).error, 'hours-client');
  assert.equal((await at(FRI_1500, { phone: LEAD })).error, 'shabbat');
  assert.equal((await at(SAT_2200, { phone: CLIENT, ref: { token: TOKEN } })).error, 'shabbat');
  /* "client" is decided by the server: the token's record must carry this phone */
  assert.equal((await at(TUE_0930, { phone: LEAD, ref: { type: 'client', token: TOKEN } })).error, 'hours-lead', 'a lead number with somebody else\'s token');
  assert.equal((await at(TUE_0930, { phone: LEAD, ref: { type: 'client', token: 'bbbbbbbb-1111-4222-8333-444444444444' } })).error, 'hours-lead', 'an unknown token');
  assert.equal(await kindOf(env, CLIENT, { token: TOKEN }, mkD(0)), 'client'); assert.equal(await kindOf(env, LEAD, { token: TOKEN }, mkD(0)), 'lead');
  /* do-not-call */
  await env.RATE.put('nocall:' + LEAD, '1');
  assert.deepEqual([(await at(TUE_NOON, { phone: LEAD })).status, (await at(TUE_NOON, { phone: '052-123-4567' })).error], [423, 'dnc']);
  await env.RATE.delete('nocall:' + LEAD); await env.RATE.put('block:' + LEAD, '1');
  assert.equal((await at(TUE_NOON, { phone: LEAD })).error, 'dnc');
  await env.RATE.delete('block:' + LEAD);
  /* numbers */
  assert.equal((await at(TUE_NOON, { phone: '+15551234567' })).error, 'bad-phone');
  assert.equal((await at(TUE_NOON, { phone: '' })).error, 'bad-phone');
  assert.equal((await at(TUE_NOON, { phone: REP_PHONE })).error, 'own-number');
  assert.equal((await at(TUE_NOON, { phone: '0555077733' })).error, 'own-number');
  assert.equal(T.reqs.length, 0);
  /* and inside the window they pass: the client at 09:30 and at 20:30 */
  const ok = await at(TUE_0930, { phone: CLIENT, ref: { type: 'client', token: TOKEN, name: 'נועם' } });
  assert.equal(ok.ok, true); assert.equal(ok.call.kind, 'client');
  assert.equal(T.dials().length, 1);
});
test('no Shabbat check wired = nothing dials (fail closed)', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON, { shabbatHold: undefined });
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).error, 'shabbat');
  assert.equal(T.reqs.length, 0);
});

/* ── the bridge ────────────────────────────────────────────────────────── */
test('bridge flow: rep first, then the customer with our caller id and ringback for the rep, connected on answer, recorded from the connection; the recording lands in R2 and ONE row in the calls log', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const r = await call(env, d, REP, { action: 'dial', phone: '052-1234567', ref: { type: 'lead', id: LEAD, name: 'יוסי כהן' } });
  assert.equal(r.ok, true); const id = r.call.id;
  assert.equal(r.call.to, '052•••••67', 'the page gets a masked number back');
  assert.deepEqual(T.cmds(), ['dial:+' + REP_PHONE], 'only the rep rings so far');
  assert.equal(T.dials()[0].body.command_id, id + '-dr'); assert.deepEqual(readState(T.dials()[0].body.client_state), { rc: id, leg: 'r' });
  assert.equal((await call(env, d, REP, { action: 'dial', phone: CLIENT })).error, 'busy', 'one live call per rep');

  await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  assert.deepEqual(T.cmds(), ['dial:+' + REP_PHONE, 'dial:+' + LEAD, 'bridge']);
  const cust = T.dials()[1].body;
  assert.deepEqual([cust.from, cust.link_to, cust.connection_id, cust.command_id], ['+972555077733', 'v3:leg1', 'app1', id + '-dc']);
  assert.equal(cust.record, undefined);
  assert.deepEqual([T.dials()[0].body.time_limit_secs, cust.time_limit_secs], [5400, 5400], 'a leg is cut at 90 minutes');
  /* ringback: the rep leg is bridged to the still-ringing customer leg with an Israeli ring tone, so she never hears silence */
  const br = T.reqs.at(-1);
  assert.deepEqual([br.path, br.body.call_control_id, br.body.play_ringtone, br.body.ringtone], ['/calls/v3%3Aleg1/actions/bridge', 'v3:leg2', true, 'il']);
  assert.equal((await rec(env, id)).state, 'ringing_customer');

  await hook(env, d, ev('call.answered', id, 'c', { call_control_id: 'v3:leg2' }));
  assert.equal(T.cmds().length, 3, 'the customer answering needs no command: the carrier connects the two');
  const bz = await hook(env, d, ev('call.bridged', id, 'r'));
  assert.deepEqual([bz.did, bz.notice], ['record', 'off']);
  assert.deepEqual([T.reqs.at(-1).path, T.reqs.at(-1).body.format, T.reqs.at(-1).body.channels], ['/calls/v3%3Aleg1/actions/record_start', 'mp3', 'dual']);
  assert.deepEqual(T.cmds(), ['dial:+' + REP_PHONE, 'dial:+' + LEAD, 'bridge', 'record_start'], 'connected at once and recorded from the connection; NO notice by default');
  assert.equal((await call(env, d, REP, { action: 'get', id })).call.state, 'bridged');

  d.t += 65000;
  await hook(env, d, ev('call.hangup', id, 'c', { hangup_cause: 'normal_clearing', hangup_source: 'callee' }));
  assert.equal(T.reqs.at(-1).path, '/calls/v3%3Aleg1/actions/hangup', 'the customer hung up → the rep leg is closed');
  await hook(env, d, ev('call.hangup', id, 'r', { hangup_cause: 'normal_clearing' }));
  assert.equal((await rows(env)).length, 0, 'the row waits for the recording');
  await hook(env, d, ev('call.cost', id, 'r', { status: 'success', total_cost: '0.0150', billed_duration_secs: 120 }));
  await hook(env, d, ev('call.cost', id, 'c', { status: 'success', total_cost: '0.0300', billed_duration_secs: 120 }));
  const sv = await hook(env, d, saved(id));
  assert.equal(sv.did, 'recording-saved');
  assert.deepEqual(T.recDeletes(), ['/recordings/recA'], 'Telnyx\'s own copy is removed once ours is in R2');
  assert.ok(T.reqs.findIndex(x => x.path.startsWith('GET https://rec.telnyx.test/')) < T.reqs.findIndex(x => x.method === 'DELETE'), 'copied first, deleted after');
  assert.equal((await rec(env, id)).rec.provider_deleted, true);

  /* the archive: the same keys Shir's recordings use */
  const o = env.AUDIT_R2.m.get('rec/' + id);
  assert.ok(o, 'rec/<id> in R2'); assert.equal(o.buf.byteLength, MP3.byteLength); assert.equal(o.httpMetadata.contentType, 'audio/mpeg');
  assert.equal(decodeURIComponent(o.customMetadata.agent), 'דנה'); assert.equal(o.customMetadata.phone, LEAD);
  const info = JSON.parse(new TextDecoder().decode(env.AUDIT_R2.m.get('rec-info/' + id + '.json').buf));
  assert.deepEqual([info.call_id, info.agent, info.phone, info.duration_ms], [id, 'דנה', LEAD, 65000]);
  assert.ok(await env.RATE.get('recmeta:' + id));
  const play = await audit.serveRecording(env, new URL('https://go.ishur.io/rec/' + id), true);
  assert.equal(play.status, 200); assert.equal(play.headers.get('Content-Type'), 'audio/mpeg'); assert.match(decodeURIComponent(play.headers.get('Content-Disposition')), /\.mp3$/);

  /* the calls log */
  const list = await rows(env);
  assert.equal(list.length, 1);
  const row = list[0];
  assert.deepEqual([row.id, row.agent, row.kind, row.phone, row.name, row.state, row.review, row.duration_s, row.recording, row.rep_email, row.customer_kind],
    [id, 'דנה', 'rep', LEAD, 'יוסי כהן', 'done', false, 65, '/rec/' + id, REP, 'lead']);
  assert.equal(row.cost, Math.round(0.045 * 3.7 * 100) / 100, 'the cost Telnyx reported, in ₪');
  assert.equal((await rec(env, id)).provider, 'telnyx');
  assert.equal(row.token, '', 'no event token on the row: per-event readers (client board, answers log, guest card) never count a rep call as a guest call');
  assert.deepEqual(costSplit(row, 0.5), { retell: 0, telnyx: row.cost, total: row.cost, minutes: 2 }, 'the finance screen: Telnyx cost as reported, nothing under Retell, no estimate added');
  assert.equal(matches(row, { kind: 'rep' }), true); assert.equal(matches(row, { agent: 'דנה' }), true); assert.equal(matches(row, { kind: 'guest' }), false);
  const c = await rec(env, id);
  assert.deepEqual([c.rep.email, c.rep.phone, c.to, c.kind, c.cost_usd, c.logged, c.ref.name], [REP, REP_PHONE, LEAD, 'lead', 0.045, true, 'יוסי כהן']);
  assert.equal(await env.RATE.get('repbusy:' + REP), null, 'the rep is free again'); assert.equal(await env.RATE.get('repopen:' + id), null);
  assert.ok(d.log.some(x => /חייג\/ה לליד/.test(x.action) && x.detail.includes(REP)), 'the dial is in the journal with the actor');
});
test('idempotent: every webhook delivered twice (same event id, and again under a new id) → one customer dial, one bridge, one record, one R2 object, one row', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const id = (await call(env, d, REP, { action: 'dial', phone: LEAD, ref: { name: 'יוסי' } })).call.id;
  const twice = async e => { const a = await hook(env, d, e); const b = await hook(env, d, e); assert.equal(b.dup, true, e.event_type + ' same id'); const c = await hook(env, d, { ...e, id: e.id + '-redelivered' }); return [a, c]; };
  await twice(ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  await twice(ev('call.answered', id, 'c', { call_control_id: 'v3:leg2' }));
  await twice(ev('call.bridged', id, 'r'));
  d.t += 30000;
  await twice(ev('call.hangup', id, 'r', { hangup_cause: 'normal_clearing' }));
  await twice(ev('call.hangup', id, 'c', { hangup_cause: 'normal_clearing' }));
  await twice(ev('call.cost', id, 'r', { status: 'success', total_cost: '0.01' }));
  const [, again] = await twice(saved(id));
  assert.equal(again.dup, true);
  const n = name => T.cmds().filter(x => x === name).length;
  assert.deepEqual([T.dials().length, n('playback_start'), n('bridge'), n('record_start')], [2, 0, 1, 1]);
  assert.equal(T.reqs.filter(x => x.path.startsWith('GET https://rec.telnyx.test/')).length, 1, 'the file is fetched once');
  assert.equal([...env.AUDIT_R2.m.keys()].filter(k => k === 'rec/' + id).length, 1);
  assert.equal((await rows(env)).length, 1);
  assert.equal((await rec(env, id)).cost_usd, 0.01);
});
test('the notice is optional (cfg:rep_calls_notice, default off): on + a file → played to the customer after the recording started; a refused playback or a missing file never stops or un-records the call', async () => {
  const run = async (kvExtra, envExtra, tweak) => {
    T = telnyx(); globalThis.fetch = T.fetch; if (tweak) tweak(T);
    const env = mkEnv(kvExtra, envExtra), d = mkD(TUE_NOON);
    if (envExtra && envExtra.REP_CALLS_NOTICE_URL === null) delete env.REP_CALLS_NOTICE_URL;
    const { id } = await fullCall(env, d); await hook(env, d, saved(id));
    return { env, id, cmds: T.cmds(), c: await rec(env, id), row: (await rows(env))[0], st: await call(env, d, S, { action: 'status' }) };
  };
  const NOTICE_ON = { 'cfg:rep_calls_notice': JSON.stringify({ value: 'on' }) };
  /* default: off */
  let x = await run();
  assert.equal(x.cmds.includes('playback_start'), false); assert.deepEqual([x.c.notice, x.st.notice, x.row.recording], ['off', 'off', '/rec/' + x.id]);
  /* on, with the file */
  x = await run(NOTICE_ON);
  assert.deepEqual(x.cmds.slice(0, 5), ['dial:+' + REP_PHONE, 'dial:+' + LEAD, 'bridge', 'record_start', 'playback_start'], 'the recording starts first; the notice plays into it');
  const pb = T.reqs.find(r => r.path.endsWith('/playback_start'));
  assert.deepEqual([pb.path, pb.body.audio_url], ['/calls/v3%3Aleg2/actions/playback_start', x.env.REP_CALLS_NOTICE_URL], 'on the CUSTOMER leg');
  assert.deepEqual([x.c.notice, x.st.notice, x.row.state, x.row.recording], ['played', 'on', 'done', '/rec/' + x.id]);
  /* on, the carrier refuses the playback: the call and its recording are untouched */
  x = await run(NOTICE_ON, {}, t => { t.refuseAction.playback_start = true; });
  assert.deepEqual([x.c.notice, x.c.end_reason, x.row.state, x.row.review, x.row.recording, x.row.duration_s], ['failed', 'answered', 'done', false, '/rec/' + x.id, 65]);
  assert.equal(x.cmds.filter(n => n === 'hangup').length, 1, 'only the ordinary hang-up of the other leg');
  /* on, but no file configured: the same as off, and the admin is told */
  x = await run(NOTICE_ON, { REP_CALLS_NOTICE_URL: null });
  assert.equal(x.cmds.includes('playback_start'), false); assert.deepEqual([x.c.notice, x.st.notice, x.row.recording], ['off', 'on-no-file', '/rec/' + x.id]);
});
test('the notice setting: an admin only; logged with who', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  assert.equal((await call(env, d, REP, { action: 'notice', on: true })).error, 'admin-only');
  assert.equal((await call(env, d, S, { action: 'notice', on: true })).notice, 'on');
  assert.equal(JSON.parse(await env.RATE.get('cfg:rep_calls_notice')).by, S);
  assert.equal((await call(env, d, S, { action: 'notice', on: false })).notice, 'off');
  assert.equal(d.log.filter(r => /השיחה מוקלטת/.test(r.action)).length, 2);
});
test('the customer leg exists but the carrier refuses to link it (bridge refused): BOTH legs are closed, nothing is recorded', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  T.refuseAction.bridge = true;
  const r = await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  assert.equal(r.did, 'customer-dial-refused');
  assert.deepEqual(T.reqs.slice(-2).map(x => x.path).sort(), ['/calls/v3%3Aleg1/actions/hangup', '/calls/v3%3Aleg2/actions/hangup']);
  assert.equal(T.cmds().includes('record_start'), false);
});
test('a connection that was never asked for (before the customer leg exists) does not start a recording', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  const r = await hook(env, d, ev('call.bridged', id, 'r'));
  assert.equal(r.ignored, 'bridged-before-customer');
  assert.equal(T.cmds().includes('record_start'), false);
});
test('edge legs: the rep does not answer; the rep hangs up while the customer rings; the customer is busy / does not answer', async () => {
  /* rep does not answer: the customer is never dialled */
  let env = mkEnv(), d = mkD(TUE_NOON);
  let id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  await hook(env, d, ev('call.hangup', id, 'r', { hangup_cause: 'timeout' }));
  assert.equal(T.dials().length, 1);
  let row = (await rows(env))[0];
  assert.deepEqual([row.state, row.review, row.answer], ['noanswer', false, 'הנציג/ה לא ענה/תה']);
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).ok, true, 'she can dial again at once');

  /* rep hangs up while the customer is ringing → the customer leg is killed */
  T = telnyx(); globalThis.fetch = T.fetch; env = mkEnv(); d = mkD(TUE_NOON);
  id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  await hook(env, d, ev('call.hangup', id, 'r', { hangup_cause: 'normal_clearing' }));
  assert.equal(T.reqs.at(-1).path, '/calls/v3%3Aleg2/actions/hangup');
  const late = await hook(env, d, ev('call.answered', id, 'c', { call_control_id: 'v3:leg2' }));
  assert.equal(T.cmds().includes('playback_start'), false, 'a late answer after the end starts nothing');
  assert.deepEqual([late.did, T.reqs.at(-1).path, T.reqs.at(-1).body.command_id], ['late-answer-closed', '/calls/v3%3Aleg2/actions/hangup', id + '-hclate'], 'and the customer who just picked up is hung up, not left on an open line');

  /* customer busy → the rep leg is closed, the row says so */
  T = telnyx(); globalThis.fetch = T.fetch; env = mkEnv(); d = mkD(TUE_NOON);
  id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  await hook(env, d, ev('call.hangup', id, 'c', { hangup_cause: 'user_busy', sip_hangup_cause: '486' }));
  assert.equal(T.reqs.at(-1).path, '/calls/v3%3Aleg1/actions/hangup');
  row = (await rows(env))[0];
  assert.deepEqual([row.state, row.answer, row.recording], ['noanswer', 'תפוס', '']);

  /* the rep cancels from the page */
  T = telnyx(); globalThis.fetch = T.fetch; env = mkEnv(); d = mkD(TUE_NOON);
  id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  assert.equal((await call(env, d, S, { action: 'hangup', id })).ok, true, 'an admin may close it too');
  assert.equal((await call(env, d, DEVONLY, { action: 'get', id })).status, 403);
  assert.equal(T.cmds().at(-1), 'hangup');
  assert.equal((await rec(env, id)).end_reason, 'cancelled');
});
test('refused dial on an empty balance: nothing rings, a clear answer, Slack is told, no log row of a call, not counted, she is not left "busy"', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  T.refuseDial = { http: 403, code: '20100', title: 'Insufficient Funds', detail: 'Account has insufficient funds to place the call' };
  const r = await call(env, d, REP, { action: 'dial', phone: LEAD });
  assert.deepEqual([r.status, r.ok, r.error], [502, false, 'carrier-balance']);
  assert.match(r.he, /היתרה אצל ספק הטלפוניה נגמרה/);
  assert.equal(d.slack.length, 1); assert.match(d.slack[0].text, /נדחה אצל ספק הטלפוניה \(telnyx\)/); assert.equal(d.slack[0].o.key, 'repcall_refused');
  assert.equal(await env.RATE.get('repbusy:' + REP), null); assert.equal((await env.RATE.list({ prefix: 'repopen:' })).keys.length, 0); assert.equal((await env.RATE.list({ prefix: 'reprate:' })).keys.length, 0);
  assert.equal((await rows(env)).length, 0);
  assert.equal((await rec(env, r.id)).end_reason, 'carrier-refused');
  /* any other refusal reads as a plain carrier refusal */
  T.refuseDial = { http: 422, code: '10015', detail: 'Invalid connection' };
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).error, 'carrier-refused');
  /* topped up → it goes out */
  T.refuseDial = null;
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).ok, true);
});
test('refused on the customer leg (balance ran out between the two legs): the rep leg is closed, the row is "failed" and flagged', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  T.refuseDial = { http: 403, code: '20100', detail: 'insufficient funds' };
  const r = await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  assert.equal(r.did, 'customer-dial-refused');
  assert.equal(T.reqs.at(-1).path, '/calls/v3%3Aleg1/actions/hangup');
  const row = (await rows(env))[0];
  assert.deepEqual([row.state, row.review, row.answer], ['failed', true, 'הספק דחה את השיחה']);
  assert.match(d.slack[0].text, /היתרה נגמרה/);
});

/* ── the recording that does not arrive ────────────────────────────────── */
test('the recording cannot be copied (the 10-minute link died): Slack is told, the row is written without a player, nothing is claimed', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const { id } = await fullCall(env, d);
  T.recStatus = 403;
  const r = await hook(env, d, saved(id));
  assert.equal(r.did, 'recording-failed');
  assert.equal(env.AUDIT_R2.m.has('rec/' + id), false);
  assert.match(d.slack.at(-1).text, /לא נשמרה אצלנו/);
  const row = (await rows(env))[0];
  assert.deepEqual([row.recording, row.state, row.duration_s], ['', 'done', 65]);
  assert.equal((await rec(env, id)).rec.failed, 'copy-failed');
  assert.deepEqual(T.recDeletes(), [], 'Telnyx\'s copy is the only one left, so it is NOT deleted');
});
test('the recording event never arrives: the sweep writes the row after 15 minutes; a call with no hangup is closed after 3 hours', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const { id } = await fullCall(env, d);
  assert.equal((await rows(env)).length, 0);
  assert.equal(await sweepOpen(env, d, d.t + 5 * 60e3), 0, 'too early');
  assert.equal(await sweepOpen(env, d, d.t + 16 * 60e3), 1);
  assert.equal((await rows(env)).length, 1);
  assert.equal(await sweepOpen(env, d, d.t + 30 * 60e3), 0, 'once');
  assert.equal((await rows(env)).length, 1);
  /* a late recording still lands in the archive, without a second row */
  await hook(env, d, saved(id));
  assert.equal((await rows(env)).length, 1);
  /* no hangup at all */
  const env2 = mkEnv(), d2 = mkD(TUE_NOON);
  const id2 = (await call(env2, d2, REP, { action: 'dial', phone: LEAD })).call.id;
  assert.equal(await sweepOpen(env2, d2, TUE_NOON + 2 * 3600e3), 0);
  assert.equal(await sweepOpen(env2, d2, TUE_NOON + 3 * 3600e3 + 1), 1);
  assert.equal((await rec(env2, id2)).end_reason, 'stale');
  assert.equal(await env2.RATE.get('repbusy:' + REP), null);
});

/* ── retention, delete on request ──────────────────────────────────────── */
test('retention (default 12 months) removes only rep recordings; Shir\'s recording in the same archive stays', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const { id } = await fullCall(env, d); await hook(env, d, saved(id));
  d.t += 60e3; const second = await fullCall(env, d, { who: S, phone: CLIENT, ref: { token: TOKEN, name: 'נועם' } }); await hook(env, d, saved(second.id));
  await env.AUDIT_R2.put('rec/call_shir0000000001', new Uint8Array(10).buffer, { customMetadata: { agent: 'שיר' } });
  await env.AUDIT_R2.put('rec-info/call_shir0000000001.json', '{}');
  await env.RATE.put('recmeta:call_shir0000000001', '{}');
  const month = 31 * 86400e3;
  assert.equal((await repCallsDaily(env, d, TUE_NOON + 11 * month)).purged, 0, '11 months: kept');
  const out = await repCallsDaily(env, d, TUE_NOON + 13 * month);
  assert.deepEqual([out.purged, out.months], [2, 12]);
  assert.equal(env.AUDIT_R2.m.has('rec/' + id), false); assert.equal(env.AUDIT_R2.m.has('rec-info/' + id + '.json'), false); assert.equal(await env.RATE.get('recmeta:' + id), null);
  assert.equal(env.AUDIT_R2.m.has('rec/call_shir0000000001'), true, 'Shir\'s recording is not ours to delete');
  assert.equal(env.AUDIT_R2.m.has('rec-info/call_shir0000000001.json'), true); assert.ok(await env.RATE.get('recmeta:call_shir0000000001'));
  assert.equal((await repCallsDaily(env, d, TUE_NOON + 14 * month)).purged, 0, 'once');
  assert.equal((await purge(env, 'call_shir0000000001', 'x')).purged, false, 'purge refuses an id that is not a rep call');
  /* the setting: an admin only, 1–84 */
  assert.equal((await call(env, d, REP, { action: 'retention', months: 3 })).error, 'admin-only');
  assert.equal((await call(env, d, S, { action: 'retention', months: 0 })).status, 400);
  assert.equal((await call(env, d, S, { action: 'retention', months: 3 })).retention_months, 3);
  assert.equal((await call(env, d, S, { action: 'status' })).retention_months, 3);
});
test('retention honours a shorter setting', async () => {
  const env = mkEnv({ 'cfg:rep_calls_retention': JSON.stringify({ value: 2 }) }), d = mkD(TUE_NOON);
  const { id } = await fullCall(env, d); await hook(env, d, saved(id));
  assert.equal((await repCallsDaily(env, d, TUE_NOON + 40 * 86400e3)).purged, 0);
  assert.equal((await repCallsDaily(env, d, TUE_NOON + 70 * 86400e3)).purged, 1);
});
test('delete on request: an admin removes every rep recording of a customer number (audio, details, kept meta); a rep cannot; it is logged with the actor', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const a = await fullCall(env, d); await hook(env, d, saved(a.id));
  d.t += 60e3; const b = await fullCall(env, d); await hook(env, d, saved(b.id));
  d.t += 60e3; const other = await fullCall(env, d, { phone: '972528888888' }); await hook(env, d, saved(other.id));
  assert.deepEqual([(await call(env, d, REP, { action: 'delete', phone: LEAD })).status, (await call(env, d, REP, { action: 'delete', phone: LEAD })).error], [403, 'admin-only']);
  assert.equal(env.AUDIT_R2.m.has('rec/' + a.id), true);
  const r = await call(env, d, S, { action: 'delete', phone: '052-1234567', reason: 'הלקוח ביקש' });
  assert.deepEqual([r.ok, r.deleted], [true, 2]);
  for (const id of [a.id, b.id]) { assert.equal(env.AUDIT_R2.m.has('rec/' + id), false); assert.equal(env.AUDIT_R2.m.has('rec-info/' + id + '.json'), false); assert.equal(await env.RATE.get('recmeta:' + id), null); assert.match((await rec(env, id)).purged.why, /^request:shalevdrix3@gmail\.com/); }
  assert.equal(env.AUDIT_R2.m.has('rec/' + other.id), true, 'another customer is untouched');
  assert.equal((await audit.serveRecording(env, new URL('https://go.ishur.io/rec/' + a.id), true)).status, 404);
  assert.ok(d.log.some(x => /נמחקו לפי בקשה · שלו/.test(x.action) && /הלקוח ביקש/.test(x.detail)));
  assert.equal((await call(env, d, S, { action: 'delete', id: other.id })).deleted, 1);
  assert.equal((await call(env, d, S, { action: 'delete', phone: '972527777777' })).status, 404);
});
test('rate: 40 dials per rep per hour', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  await env.RATE.put(`reprate:${REP}:${Math.floor(TUE_NOON / 3600e3)}`, '40');
  assert.deepEqual([(await call(env, d, REP, { action: 'dial', phone: LEAD })).status, T.reqs.length], [429, 0]);
});
test('events that are not ours are ignored without touching Telnyx (Shir\'s number shares the account)', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  assert.deepEqual(telnyxProvider.parse(JSON.stringify({ data: { id: 'x', event_type: 'call.hangup', payload: { client_state: '' } } })), [], 'no state of ours → no event');
  assert.equal(telnyxProvider.parse('not json'), null);
  assert.equal((await hook(env, d, { id: 'x1', event_type: 'call.hangup', payload: { client_state: '' } })).ignored, 'not-a-rep-call');
  assert.equal((await hook(env, d, ev('call.answered', newCallId(), 'r'))).ignored, 'unknown-call');
  assert.equal((await handleEvent(env, { type: 'answered', legId: 'nobody-knows-this-leg' }, d)).ignored, 'not-a-rep-call');
  assert.equal(T.reqs.length, 0);
});
test('the switch is turned off while the rep\'s phone is ringing: she answers, the customer is NOT dialled, her leg is closed', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  await call(env, d, S, { action: 'switch', on: false });
  const r = await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  assert.equal(r.did, 'switched-off');
  assert.equal(T.dials().length, 1, 'only the rep leg was ever dialled');
  assert.equal(T.reqs.at(-1).path, '/calls/v3%3Aleg1/actions/hangup');
  assert.equal((await rec(env, id)).end_reason, 'switched-off');
  assert.equal(await env.RATE.get('repbusy:' + REP), null);
});
test('a late answer on the REP leg after the call was cancelled from the page is hung up too', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  await call(env, d, REP, { action: 'hangup', id });
  const r = await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  assert.equal(r.did, 'late-answer-closed');
  assert.equal(T.dials().length, 1); assert.equal(T.reqs.at(-1).path, '/calls/v3%3Aleg1/actions/hangup');
});
test('Telnyx could not delete its copy after ours was saved: retention / delete-on-request tries again', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const { id } = await fullCall(env, d);
  T.refuseRecDelete = true;
  await hook(env, d, saved(id));
  assert.equal((await rec(env, id)).rec.provider_deleted, false); assert.equal(env.AUDIT_R2.m.has('rec/' + id), true);
  T.refuseRecDelete = false;
  assert.equal((await call(env, d, S, { action: 'delete', id })).deleted, 1);
  assert.equal(T.telnyxRecs.length, 0, 'gone at Telnyx as well'); assert.equal((await rec(env, id)).rec.provider_deleted, true);
});
test('a long recording (above the 24MB cap of Shir\'s calls) is still archived for a rep call', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const { id } = await fullCall(env, d);
  const big = new Uint8Array(30 * 1024 * 1024).fill(1); const prev = globalThis.fetch;
  globalThis.fetch = async (u, init) => (String(u).startsWith('https://rec.telnyx.test/') ? new Response(big, { status: 200, headers: { 'content-type': 'audio/mpeg' } }) : prev(u, init));
  assert.equal((await hook(env, d, saved(id))).did, 'recording-saved');
  assert.equal(env.AUDIT_R2.m.get('rec/' + id).buf.byteLength, big.byteLength);
  /* Shir's cap is unchanged */
  const kept = await audit.keepCall(env, { call_id: 'call_shir0000000002', to_number: '+972521111111', recording_url: 'https://rec.telnyx.test/x.mp3' }, { kind: 'guest' });
  assert.equal(kept.has_recording, false);
});

test('the new calls log: a rep row reads "שיחה"-like in the list, and the minutes / cost tiles (the AI agents\' numbers) leave rep calls out', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  const { id } = await fullCall(env, d); await hook(env, d, ev('call.cost', id, 'r', { status: 'success', total_cost: '0.02' })); await hook(env, d, saved(id));
  const recs = await audit.query(env, { kind: 'call', days: 3, limit: 100 });
  assert.equal(recs.length, 1); assert.equal(isCallRecord(recs[0]), false);
  /* a Shir row next to it is still counted, alone */
  const shir = { kind: 'call', area: 'שיר', ts: recs[0].ts, phone: '972521111111', cost: 1.5, data: { call_id: 'call_shir0000000009', agent: 'שיר', outcome: 'מגיע', duration_s: 40 } };
  const day = rowFromAudit(recs[0]).day;
  assert.deepEqual(aggregateDay([recs[0], shir], day), { calls: 1, answered: 1, sec: 40, cost: 1.5 });
  const row = rowFromAudit(recs[0]), v = callView(row);
  assert.deepEqual([row.kind, row.agent, row.recording, v.duration, v.cost_ils, v.result === 'review'], ['rep', 'דנה', '/rec/' + id, '1:05', Math.round(0.02 * 3.7 * 100) / 100, false]);
  assert.deepEqual([v.result, v.result_he], ['answered', 'שיחה'], 'the pill says "שיחה", not "נענתה בלי תשובה"');
  assert.deepEqual([callView({ kind: 'rep', state: 'noanswer', answer: 'תפוס' }).result_he, callView({ kind: 'rep', state: 'failed', answer: 'הספק דחה את השיחה' }).result], ['תפוס', 'failed']);
});

/* ── the rep's one-time recording acknowledgement (29/11) ──────────────── */
test('acknowledgement: without it a rep cannot dial; she confirms once, it is stored with who / when / the exact words, and the מוקד page lists it per rep', async () => {
  const env = mkEnv(), d = mkD(TUE_NOON);
  await env.RATE.delete('repack:' + REP);
  let st = await call(env, d, REP, { action: 'status' });
  assert.deepEqual([st.can_dial, st.reason, st.needs_ack, st.ack, st.ack_text], [false, 'ack-required', true, null, ACK_TEXT]);
  assert.equal(st.acks, undefined, 'a rep does not get the list of everybody');
  const no = await call(env, d, REP, { action: 'dial', phone: LEAD });
  assert.deepEqual([no.status, no.error, no.needs_ack], [428, 'ack-required', true]);
  assert.equal(T.reqs.length, 0, 'nothing was dialled');
  assert.equal((await call(env, d, REP, { action: 'ack' })).status, 400, 'the confirmation must be explicit (agree:true)');
  assert.equal((await call(env, d, REP, { action: 'ack', agree: 'yes' })).status, 400);
  assert.equal(await env.RATE.get('repack:' + REP), null);
  assert.equal((await call(env, d, DEVONLY, { action: 'ack', agree: true })).status, 403, 'only somebody who may dial');
  assert.equal((await call(env, d, '', { action: 'ack', agree: true })).status, 401);
  const ok = await call(env, d, REP, { action: 'ack', agree: true });
  assert.deepEqual([ok.ok, ok.already, ok.ack.at], [true, false, new Date(TUE_NOON).toISOString()]);
  const stored = JSON.parse(await env.RATE.get('repack:' + REP));
  assert.deepEqual([stored.email, stored.name, stored.at, stored.text, stored.v], [REP, 'דנה', new Date(TUE_NOON).toISOString(), 'ידוע לי שהשיחות שאני מבצע/ת דרך המערכת מוקלטות ונשמרות', 1]);
  assert.ok(d.log.some(r => r.action.includes(ACK_TEXT) && r.detail === REP), 'in the journal, with the account');
  /* once: a second confirmation keeps the first timestamp */
  d.t += 3600e3;
  assert.equal((await call(env, d, REP, { action: 'ack', agree: true })).already, true);
  assert.equal(JSON.parse(await env.RATE.get('repack:' + REP)).at, new Date(TUE_NOON).toISOString());
  st = await call(env, d, REP, { action: 'status' });
  assert.deepEqual([st.can_dial, st.needs_ack, st.ack.at], [true, false, new Date(TUE_NOON).toISOString()]);
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).ok, true);
  /* an admin sees who confirmed and when, newest first */
  assert.equal((await call(env, d, S, { action: 'status' })).acks, undefined, 'the list is read only when the מוקד page asks for it');
  const admin = await call(env, d, S, { action: 'status', acks: true });
  assert.deepEqual(admin.acks.map(a => a.email), [REP, S, R]);
  assert.equal((await call(env, d, REP, { action: 'status', acks: true })).acks, undefined);
  assert.deepEqual(admin.acks[0], { email: REP, name: 'דנה', at: new Date(TUE_NOON).toISOString() });
  /* somebody else's confirmation does not cover her */
  const env2 = mkEnv(); await env2.RATE.delete('repack:' + S);
  assert.equal((await call(env2, mkD(TUE_NOON), S, { action: 'dial', phone: LEAD })).error, 'ack-required', 'an admin confirms too');
});

/* ── the provider interface, with a SECOND (fake) carrier ──────────────────
   "kolil" behaves unlike Telnyx on purpose: it does not echo our state (calls are found by its own leg ids), signs webhooks
   with HMAC, sends several events in one webhook, records by itself, reports the cost in agorot (₪), wants a token header
   to hand a recording over, and has no notice playback. Nothing in rep-calls.js knows any of that. */
function kolil() {
  const k = { reqs: [], n: 0, recs: new Set(), refuse: null };
  const api = async (path, body, method = 'POST') => {
    k.reqs.push({ path, body, method });
    if (path === '/originate') { if (k.refuse) return { err: k.refuse }; return { uuid: 'K-' + (++k.n) }; }
    return { ok: 1 };
  };
  const hmac = async (secret, raw) => { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw))).toString('hex'); };
  k.sign = hmac;
  k.provider = {
    id: 'kolil',
    missing: env => (env.KOLIL_TOKEN ? [] : ['KOLIL_TOKEN']),
    async dialRep(env, o) { const r = await api('/originate', { dst: o.to, cid: o.from }); return r.uuid ? { ok: true, leg: r.uuid } : { ok: false, leg: '', status: 402, detail: r.err, money: /יתרה/.test(r.err) }; },
    async dialCustomer(env, o) { const r = await api('/originate', { dst: o.to, cid: o.from, join: o.repLeg, ringback: 'il', record: 1 }); return r.uuid ? { ok: true, leg: r.uuid } : { ok: false, leg: '', status: 402, detail: r.err, money: /יתרה/.test(r.err) }; },
    async startRecording() { return { ok: true }; },                         /* this carrier records by itself */
    async hangup(env, o) { await api('/kill', { uuid: o.leg }); return { ok: true }; },
    async verify(env, request, raw) { if (!env.KOLIL_SECRET) return 'unconfigured'; return (request.headers.get('x-kolil-sign') || '') === await hmac(env.KOLIL_SECRET, raw) ? 'ok' : 'bad'; },
    parse(raw) {
      let j; try { j = JSON.parse(raw); } catch { return null; }
      if (!j || !Array.isArray(j.events)) return null;
      const out = [];
      for (const e of j.events) {
        const base = { eventId: String(e.eid), legId: String(e.uuid) };
        if (e.kind === 'ANSWER') out.push({ ...base, type: 'answered' });
        /* this carrier's CONNECT is sent for the customer leg and already means she picked up: both of the core's events come from it */
        if (e.kind === 'CONNECT') { out.push({ ...base, eventId: e.eid + ':a', type: 'answered' }); out.push({ ...base, eventId: e.eid + ':b', legId: String(e.rep_uuid), type: 'bridged' }); }
        if (e.kind === 'HANGUP') out.push({ ...base, type: 'hangup', cause: { BUSY: 'busy', NOANSWER: 'no_answer', BLOCKED: 'refused' }[e.reason] || 'normal', money: e.reason === 'BLOCKED' });
        if (e.kind === 'CDR') { out.push({ ...base, eventId: e.eid + ':rec', type: 'recording', recording: { url: e.rec_url, started_at: e.t0, ended_at: e.t1, channels: 'dual', ref: e.rec_id } }); out.push({ ...base, eventId: e.eid + ':cost', type: 'cost', amount: e.price_agorot / 100, currency: 'ILS' }); }
      }
      return out;
    },
    fetchRecording: (env, rec) => fetch(rec.url, { headers: { 'X-Token': env.KOLIL_TOKEN } }),
    async dropRecording(env, ref) { await api('/rec/' + ref, null, 'DELETE'); k.recs.delete(ref); return true; },
  };
  return k;
}
function kolilSetup(now = TUE_NOON) {
  const K = kolil(); K.recs.add('REC-9');
  const env = mkEnv({}, { REP_CALLS_PROVIDER: 'kolil', KOLIL_TOKEN: 'kt', KOLIL_SECRET: 'ks' });
  delete env.TELNYX_KEY; delete env.TELNYX_CC_APP_ID; delete env.TELNYX_PUBLIC_KEY;   /* nothing of Telnyx is needed */
  const d = mkD(now, { providers: { kolil: K.provider } });
  const prev = globalThis.fetch; K.recFetches = [];
  globalThis.fetch = async (u, init = {}) => { if (String(u).startsWith('https://files.kolil.test/')) { K.recFetches.push((init.headers || {})['X-Token'] || ''); return (init.headers || {})['X-Token'] === 'kt' ? new Response(MP3, { status: 200, headers: { 'content-type': 'audio/mpeg' } }) : new Response('no', { status: 401 }); } return prev(u, init); };
  let n = 0;
  const post = async (events, { secret = 'ks', provider = 'kolil' } = {}) => {
    const raw = JSON.stringify({ events: events.map(e => ({ eid: e.eid || 'k' + (++n), ...e })) });
    const r = await handleRepVoice(new Request('https://x/api/rep-voice/' + provider, { method: 'POST', headers: { 'x-kolil-sign': await K.sign(secret, raw) }, body: raw }), env, '', d, provider);
    return { status: r.status, ...(await r.json()) };
  };
  return { K, env, d, post };
}
test('provider interface: both carriers expose the same functions', () => {
  const K = kolil();
  for (const p of [PROVIDERS.telnyx, K.provider]) for (const f of ['missing', 'dialRep', 'dialCustomer', 'startRecording', 'hangup', 'verify', 'parse', 'fetchRecording', 'dropRecording']) assert.equal(typeof p[f], 'function', p.id + '.' + f);
  assert.deepEqual(Object.keys(PROVIDERS), ['telnyx'], 'production knows Telnyx only; the second one here is a test double');
});
test('second provider, same core: the whole call (dial → ringback → connect → record → hangup → file + cost) with no Telnyx call at all, and the SAME log row / archive', async () => {
  const { K, env, d, post } = kolilSetup();
  const r = await call(env, d, REP, { action: 'dial', phone: LEAD, ref: { type: 'lead', name: 'יוסי כהן' } });
  assert.equal(r.ok, true, JSON.stringify(r)); const id = r.call.id;
  assert.deepEqual(K.reqs.map(x => [x.path, x.body.dst, x.body.cid]), [['/originate', '+' + REP_PHONE, '+972555077733']]);
  assert.equal(JSON.parse(await env.RATE.get('repleg:kolil:K-1')).id, id, 'the call is found by the carrier\'s own leg id');
  assert.equal((await post([{ kind: 'ANSWER', uuid: 'K-1' }])).did, 'dial-customer');
  assert.deepEqual([K.reqs[1].body.dst, K.reqs[1].body.join, K.reqs[1].body.ringback], ['+' + LEAD, 'K-1', 'il']);
  /* several events in one webhook */
  const both = await post([{ kind: 'CONNECT', uuid: 'K-2', rep_uuid: 'K-1' }]);
  assert.deepEqual(both.results.map(x => x.did), ['customer-answered', 'record'], 'one carrier event, the two things the core waits for');
  assert.equal((await rec(env, id)).notice, 'off');
  d.t += 65000;
  await post([{ kind: 'HANGUP', uuid: 'K-2', reason: 'NORMAL' }]);
  assert.deepEqual(K.reqs.at(-1), { path: '/kill', body: { uuid: 'K-1' }, method: 'POST' }, 'the other leg is closed through the provider');
  await post([{ kind: 'HANGUP', uuid: 'K-1', reason: 'NORMAL' }]);
  assert.equal((await rows(env)).length, 0, 'the row waits for the file, as with Telnyx');
  const cdr = { eid: 'cdr1', kind: 'CDR', uuid: 'K-1', rec_url: 'https://files.kolil.test/a.mp3', rec_id: 'REC-9', t0: TUE_NOON, t1: TUE_NOON + 65000, price_agorot: 42 };
  const fin = await post([cdr]);
  assert.deepEqual(fin.results.map(x => x.did), ['recording-saved', 'cost']);
  assert.equal((await rows(env))[0].cost, 0.42, 'the cost that came in the same webhook as the file is ON the row (₪, not multiplied)');
  assert.deepEqual(K.recFetches, ['kt'], 'the file was fetched with the provider\'s own auth');
  assert.equal(env.AUDIT_R2.m.get('rec/' + id).buf.byteLength, MP3.byteLength);
  assert.equal(K.recs.has('REC-9'), false, 'the provider\'s copy is removed after ours is in R2');
  const c = await rec(env, id);
  assert.deepEqual([c.provider, c.rec.provider_deleted, c.cost_ils, c.cost_usd, c.logged], ['kolil', true, 0.42, undefined, true]);
  const row = (await rows(env))[0];
  assert.deepEqual([row.id, row.agent, row.kind, row.phone, row.name, row.state, row.review, row.duration_s, row.recording, row.rep_email],
    [id, 'דנה', 'rep', LEAD, 'יוסי כהן', 'done', false, 65, '/rec/' + id, REP]);
  assert.equal(T.reqs.filter(x => String(x.path).startsWith('/calls')).length, 0, 'Telnyx was never called');
  /* replay of the whole webhook: nothing twice */
  const again = await post([cdr]);
  assert.deepEqual(again.results.map(x => x.dup), [true, true]);
  assert.deepEqual([K.recFetches.length, (await rows(env)).length], [1, 1]);
  assert.equal((await call(env, d, REP, { action: 'get', id })).call.recorded, true);
});
test('second provider: every guard is the core\'s — role, switch, acknowledgement, do-not-call, hours, Shabbat — and none reaches the carrier', async () => {
  const { K, env, d } = kolilSetup();
  assert.equal((await call(env, d, DEVONLY, { action: 'dial', phone: LEAD })).error, 'role');
  await env.RATE.put('nocall:' + LEAD, '1'); assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).error, 'dnc'); await env.RATE.delete('nocall:' + LEAD);
  d.t = TUE_2030; assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).error, 'hours-lead');
  d.t = FRI_1500; assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).error, 'shabbat');
  d.t = TUE_NOON;
  await env.RATE.delete('repack:' + REP); assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).error, 'ack-required');
  await call(env, d, REP, { action: 'ack', agree: true });
  await env.RATE.put('cfg:rep_calls', JSON.stringify({ value: 'off' })); assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).error, 'off');
  await env.RATE.put('cfg:rep_calls', JSON.stringify({ value: 'on' }));
  const e2 = { ...env }; delete e2.KOLIL_TOKEN;
  const miss = await call(e2, d, S, { action: 'dial', phone: LEAD });
  assert.deepEqual([miss.error, miss.missing], ['not-configured', ['KOLIL_TOKEN']], 'what is missing is the provider\'s own list');
  assert.equal(K.reqs.length, 0);
  assert.equal((await call(env, d, S, { action: 'status' })).provider, 'kolil');
});
test('second provider: its own signature check; a refused dial for no credit; busy; the notice with a carrier that cannot play one', async () => {
  let { K, env, d, post } = kolilSetup();
  const id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  assert.equal((await post([{ kind: 'ANSWER', uuid: 'K-1' }], { secret: 'wrong' })).status, 401);
  assert.equal(K.reqs.length, 1, 'a forged webhook dials nobody');
  const noSecret = { ...env }; delete noSecret.KOLIL_SECRET;
  const raw = JSON.stringify({ events: [] });
  assert.equal((await handleRepVoice(new Request('https://x/api/rep-voice/kolil', { method: 'POST', body: raw }), noSecret, '', d, 'kolil')).status, 503);
  assert.equal((await handleRepVoice(new Request('https://x/api/rep-voice/nobody', { method: 'POST', body: raw }), env, '', d, 'nobody')).status, 404);
  /* a Telnyx-signed webhook about a kolil call is not acted on */
  const viaTelnyx = await hook({ ...env, TELNYX_PUBLIC_KEY: PUB }, d, ev('call.answered', id, 'r', { call_control_id: 'v3:x' }));
  assert.equal(viaTelnyx.ignored, 'other-provider'); assert.equal(K.reqs.length, 1);
  /* customer busy */
  await post([{ kind: 'ANSWER', uuid: 'K-1' }]);
  await post([{ kind: 'HANGUP', uuid: 'K-2', reason: 'BUSY' }]);
  assert.deepEqual([(await rows(env))[0].answer, K.reqs.at(-1).path], ['תפוס', '/kill']);
  /* refused for no credit */
  ({ K, env, d, post } = kolilSetup());
  K.refuse = 'אין יתרה בחשבון';
  const r = await call(env, d, REP, { action: 'dial', phone: LEAD });
  assert.deepEqual([r.status, r.error], [502, 'carrier-balance']);
  assert.match(d.slack[0].text, /ספק הטלפוניה \(kolil\).*היתרה נגמרה/);
  assert.equal(await env.RATE.get('repbusy:' + REP), null);
  /* notice switched on, but this carrier has no playNotice: the call is connected and recorded all the same */
  ({ K, env, d, post } = kolilSetup());
  await env.RATE.put('cfg:rep_calls_notice', JSON.stringify({ value: 'on' }));
  const id2 = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  await post([{ kind: 'ANSWER', uuid: 'K-1' }]);
  const b = await post([{ kind: 'CONNECT', uuid: 'K-2', rep_uuid: 'K-1' }]);
  assert.deepEqual([b.results[1].did, b.results[1].notice, (await rec(env, id2)).state], ['record', 'failed', 'bridged']);
});
test('a call in flight finishes with the provider it started on, even after REP_CALLS_PROVIDER changes; retention removes that provider\'s copy', async () => {
  const { K, env, d, post } = kolilSetup();
  K.provider.dropRecording = async () => false;                                  /* the copy could not be removed at save time */
  const id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  env.REP_CALLS_PROVIDER = 'telnyx'; env.TELNYX_KEY = 'tk'; env.TELNYX_CC_APP_ID = 'app1'; env.TELNYX_PUBLIC_KEY = PUB;
  await post([{ kind: 'ANSWER', uuid: 'K-1' }]);
  assert.equal(K.reqs.at(-1).path, '/originate', 'the customer leg went out through kolil, not Telnyx');
  assert.equal(T.dials().length, 0);
  await post([{ kind: 'CONNECT', uuid: 'K-2', rep_uuid: 'K-1' }]); d.t += 20000;
  await post([{ kind: 'HANGUP', uuid: 'K-1', reason: 'NORMAL' }, { kind: 'HANGUP', uuid: 'K-2', reason: 'NORMAL' }]);
  await post([{ kind: 'CDR', uuid: 'K-1', rec_url: 'https://files.kolil.test/b.mp3', rec_id: 'REC-9', t0: d.t - 20000, t1: d.t, price_agorot: 10 }]);
  assert.equal((await rec(env, id)).rec.provider_deleted, false);
  let dropped = ''; K.provider.dropRecording = async (_e, ref) => { dropped = ref; return true; };
  assert.equal((await repCallsDaily(env, d, TUE_NOON + 13 * 31 * 86400e3)).purged, 1);
  assert.equal(dropped, 'REC-9', 'retention asked kolil (the call\'s own provider) to remove its copy');
  assert.equal(env.AUDIT_R2.m.has('rec/' + id), false);
  /* the next call uses the new provider */
  assert.equal((await call(env, d, REP, { action: 'dial', phone: LEAD })).ok, true);
  assert.equal(T.dials().length, 1);
});

test('linked is not answered: Telnyx may report the bridge while the customer still rings — nothing is recorded and no duration runs until she picks up; an unanswered call reads "לא ענה"', async () => {
  /* bridged first, then no answer */
  let env = mkEnv(), d = mkD(TUE_NOON);
  let id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  const early = await hook(env, d, ev('call.bridged', id, 'r'));
  assert.equal(early.did, 'linked-waiting-for-answer');
  assert.equal(T.cmds().includes('record_start'), false, 'ringback is not recorded');
  assert.deepEqual([(await rec(env, id)).state, (await rec(env, id)).bridged_at], ['ringing_customer', undefined]);
  d.t += 30000;
  await hook(env, d, ev('call.hangup', id, 'c', { hangup_cause: 'timeout' }));
  await hook(env, d, ev('call.hangup', id, 'r', { hangup_cause: 'normal_clearing' }));
  const row = (await rows(env))[0];
  assert.deepEqual([row.state, row.answer, row.duration_s, row.recording], ['noanswer', 'לא ענה', 0, '']);
  assert.equal(T.cmds().includes('record_start'), false);
  /* bridged first, then she answers: the conversation (and the recording) starts at the answer */
  T = telnyx(); globalThis.fetch = T.fetch; env = mkEnv(); d = mkD(TUE_NOON);
  id = (await call(env, d, REP, { action: 'dial', phone: LEAD })).call.id;
  await hook(env, d, ev('call.answered', id, 'r', { call_control_id: 'v3:leg1' }));
  await hook(env, d, ev('call.bridged', id, 'r'));
  d.t += 12000;
  const ans = await hook(env, d, ev('call.answered', id, 'c', { call_control_id: 'v3:leg2' }));
  assert.equal(ans.did, 'record'); assert.equal(T.cmds().at(-1), 'record_start');
  assert.equal((await rec(env, id)).bridged_at, TUE_NOON + 12000, 'the duration counts from her answer, not from the ring');
  assert.equal((await hook(env, d, ev('call.bridged', id, 'r'))).dup, true);
  assert.equal(T.cmds().filter(x => x === 'record_start').length, 1);
});
