// node --test worker/test/cc-wiring.test.mjs — 24/12 the call centre through the real Worker: the signed webhook reaches
// cc-inbound.js with the REAL dependencies (who is calling, the team task), a rep's call still reaches rep-calls.js,
// the prompts route, and who may use the manager actions of /api/cc. Fake names and numbers only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { handleCc } from '../cc.js';
import { rolesOf } from '../roles.js';
import { stateOf } from '../cc-inbound.js';
import { rowFromAudit, matches } from '../calls-log.js';
import { okJson, deny, isAdmin } from '../lib.js';

const CC = '972790000000', CALLER = '972521234567', A1 = '972501111111', OWNER = 'owner@example.com', STAFF = 'staff@example.com';
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map();
  return { m, get: async (k, t) => { if (!m.has(k)) return null; const v = m.get(k); return t === 'json' ? JSON.parse(v) : v; }, put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) }; }
function r2() { const m = new Map(); const obj = v => ({ body: v.v, size: 1, httpMetadata: {}, customMetadata: {}, arrayBuffer: async () => v.v });
  return { m, put: async (k, v, o = {}) => { m.set(k, { v, o }); }, get: async k => (m.has(k) ? obj(m.get(k)) : null), head: async k => (m.has(k) ? obj(m.get(k)) : null), delete: async k => { m.delete(k); } }; }
let PUB = '', PRIV = null, realFetch, reqs = [];
const b64 = u => Buffer.from(u).toString('base64');
before(async () => {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  PRIV = kp.privateKey; PUB = b64(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
  realFetch = globalThis.fetch; let n = 0;
  globalThis.fetch = async (u, init = {}) => { const url = String(u);
    if (url.startsWith('https://api.telnyx.com/v2')) { const path = url.slice(25); reqs.push({ path, body: JSON.parse(init.body || '{}') });
      return new Response(JSON.stringify({ data: path === '/calls' ? { call_control_id: 'agentleg' + (++n) } : {} }), { status: 200 }); }
    if (url.startsWith('https://rec.test/')) return new Response(new Uint8Array(2048).fill(7), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    return new Response('{}', { status: 200 }); };
});
after(() => { globalThis.fetch = realFetch; });
const mkEnv = (extra = {}) => ({ ADMIN_KEY: 'k', TELNYX_KEY: 'tk', TELNYX_CC_APP_ID: 'app1', TELNYX_PUBLIC_KEY: PUB, CC_NUMBER: '+' + CC, CC_AUDIO_BASE: 'https://x.test/cc-audio', AUDIT_R2: r2(),
  RATE: kv({ 'ccset:inbound': 'on', ['caller:' + A1]: JSON.stringify({ name: 'דנה בדיקה', email: STAFF, active: true }),
    ['user:' + OWNER]: JSON.stringify({ email: OWNER, name: 'בעלים', role: 'owner', active: true }), ['user:' + STAFF]: JSON.stringify({ email: STAFF, name: 'דנה בדיקה', role: 'staff', pages: ['sales'], active: true }), ...extra }) });
const ctx = { waitUntil: p => { if (p && p.catch) p.catch(() => {}); }, passThroughOnException: () => {} };
let evN = 0;
const hook = async (env, type, payload) => { const raw = JSON.stringify({ data: { id: 'w' + (++evN), event_type: type, payload } }), ts = Math.floor(Date.now() / 1000);
  const sig = b64(new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, PRIV, new TextEncoder().encode(`${ts}|${raw}`))));
  const r = await worker.fetch(new Request('https://go.ishur.io/api/telnyx-voice', { method: 'POST', headers: { 'Content-Type': 'application/json', 'telnyx-signature-ed25519': sig, 'telnyx-timestamp': String(ts) }, body: raw }), env, ctx);
  return { status: r.status, ...(await r.json()) }; };

test('through the Worker, real dependencies: a call nobody takes → voicemail → the recording, ONE calls-log row with the caller\'s phone, and a team task in KV', async () => {
  const env = mkEnv(); reqs = [];
  const a = await hook(env, 'call.initiated', { call_control_id: 'cleg', direction: 'incoming', from: '+' + CALLER, to: '+' + CC });
  assert.equal(a.status, 200); assert.equal(a.did, 'answer');
  const id = JSON.parse([...env.RATE.m.entries()].find(([k]) => k.startsWith('ccin:'))[1]).id;
  const cs = pb => ({ call_control_id: 'cleg', client_state: stateOf(id, 'c', null, pb) });
  const g = await hook(env, 'call.answered', cs());
  assert.equal(g.status, 200);
  assert.ok(reqs.some(r => /playback_start$/.test(r.path) && /hello_no_agent(_closed)?\.mp3$|closed_vm\.mp3$/.test(r.body.audio_url)), 'no agent has her switch on: a voicemail prompt, whatever the hour of this run');
  await hook(env, 'call.playback.ended', cs('g'));
  assert.ok(reqs.some(r => /record_start$/.test(r.path)));
  await hook(env, 'call.hangup', cs());
  await hook(env, 'call.recording.saved', { ...cs(), recording_urls: { mp3: 'https://rec.test/v.mp3' } });
  const stream = [...env.RATE.m.entries()].filter(([k]) => k.startsWith('stream:')).map(([, v]) => JSON.parse(v));
  assert.equal(stream.length, 1);
  const row = rowFromAudit(stream[0]);
  assert.equal(row.kind, 'rep'); assert.equal(row.phone, CALLER, 'the caller\'s phone is on the row, so the client card and a phone search find it');
  assert.equal(matches(row, { q: CALLER.slice(-7) }), true);
  assert.ok([...env.AUDIT_R2.m.keys()].some(k => k.startsWith('rec/in_')));
  const sys = [...env.RATE.m.keys()].filter(k => k.startsWith('systask:'));
  assert.equal(sys.length, 1, 'the real openSystemTask wrote the task');
  const tid = env.RATE.m.get(sys[0]);
  const task = [...env.RATE.m.entries()].map(([, v]) => { try { return JSON.parse(v); } catch { return null; } }).find(o => o && o.id === tid && o.title);
  assert.ok(task && /הודעה קולית במוקד/.test(task.title), 'the task is stored with its title');
});
test('a webhook that is not an incoming centre call still reaches the recorded-dial handler', async () => {
  const r = await hook(mkEnv(), 'call.initiated', {});
  assert.equal(r.status, 200); assert.equal(r.ignored, 'not-a-rep-call');
});
test('the prompts route: a stored prompt is served as audio; a missing or odd name is 404', async () => {
  const env = mkEnv(); await env.AUDIT_R2.put('ccaudio/greet_open.mp3', new Uint8Array([1, 2, 3]).buffer);
  const get = p => worker.fetch(new Request('https://go.ishur.io' + p), env, ctx);
  const ok = await get('/cc-audio/greet_open.mp3'); assert.equal(ok.status, 200); assert.equal(ok.headers.get('content-type'), 'audio/mpeg');
  assert.equal((await get('/cc-audio/none.mp3')).status, 404);
  assert.equal((await get('/cc-audio/..%2Frec%2Fx.mp3')).status, 404);
});
test('/api/cc manager actions: an owner may; a staff agent may not; no key = 403; the bare key cannot listen; not configured = refused and nothing written', async () => {
  const posts = [];
  const d = { okJson, deny, isAdmin, rolesOf, slackPost: async (_e, t) => { posts.push(t); }, logEvent: async () => {}, live: async () => [], listen: async () => ({ ok: true }), inboundOn: async e => (await e.RATE.get('ccset:inbound')) === 'on', configured: e => !!e.CC_NUMBER };
  const call = async (env, who, body, key = 'k') => { const r = await handleCc(new Request('https://x/api/cc', { method: 'POST', headers: who ? { 'x-ishur-user': who } : {}, body: JSON.stringify({ admin_key: key, ...body }) }), env, '', d); return { status: r.status, ...(await r.json()) }; };
  const env = mkEnv();
  assert.equal((await call(env, OWNER, { action: 'live' })).ok, true);
  assert.equal((await call(env, STAFF, { action: 'live' })).error, 'admin-only');
  assert.equal((await call(env, STAFF, { action: 'inbound', on: false })).error, 'admin-only');
  assert.equal(await env.RATE.get('ccset:inbound'), 'on', 'a staff agent did not switch it');
  assert.equal((await call(env, STAFF, { action: 'listen', id: 'x' })).error, 'admin-only');
  assert.equal((await call(env, OWNER, { action: 'live' }, 'wrong')).status, 403);
  assert.equal((await call(env, '', { action: 'listen', id: 'x' })).error, 'no-phone');
  const off = await call(env, OWNER, { action: 'inbound', on: false }); assert.equal(off.inbound, false); assert.equal(await env.RATE.get('ccset:inbound'), 'off'); assert.equal(posts.length, 1);
  assert.equal((await call(env, STAFF, { action: 'margin', minutes: 5 })).error, 'admin-only');
  assert.equal((await call(env, OWNER, { action: 'margin', minutes: 'x' })).error, 'bad-minutes');
  assert.equal((await call(env, OWNER, { action: 'margin', minutes: 2 })).margin_min, 2); assert.equal(await env.RATE.get('ccset:pay_margin_min'), '2');
  assert.equal((await call(env, OWNER, { action: 'live' })).margin_min, 2);
  assert.equal((await call(env, OWNER, { action: 'margin', minutes: '' })).margin_min, null); assert.equal(await env.RATE.get('ccset:pay_margin_min'), null);
  const bare = { ...mkEnv({ 'ccset:inbound': 'off' }), CC_NUMBER: '' };
  assert.equal((await call(bare, OWNER, { action: 'inbound', on: true })).error, 'not-configured'); assert.equal(await bare.RATE.get('ccset:inbound'), 'off');
});
