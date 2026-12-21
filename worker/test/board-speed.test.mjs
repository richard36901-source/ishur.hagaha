// node --test worker/test/board-speed.test.mjs — 28/11 board-speed (docs/BOARD-SPEED-2026-11-28.md):
// the client board's data route starts its KV reads together instead of one after another.
// §1 the answer is byte-identical with the switch off (BOARD_FAST=0 = the route as it was);
// §2 no KV read is added (fewer are made); §3 with a modelled per-call delay and the platform's six connections at a time
// the route answers in under half the time (a model clock, not the real one: 22/12 note above §3); §4 an unknown token costs no more reads than before;
// §5 the warm copies never outlive a write, never cross keys, and expire.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { meterEnv, warmKv, WARM_MS } from '../kvmeter.js';
import { statusWarmPlan } from '../status-warm.js';

const TOK = '11111111-2222-3333-4444-555555555555', OTHER = '99999999-2222-3333-4444-555555555555';
/* a KV fake that logs every call, and can answer slowly through at most `conc` calls at a time (Workers: 6 connections).
   The delay is on a model clock (22/12): a slow call waits until step() lets it through. step() starts waiting calls while a
   connection is free, then moves the clock to the earliest call still running and answers it. No real time passes. */
function kv(init = {}, { lat = 0, conc = 6 } = {}) {
  const m = new Map(Object.entries(init)), log = []; const q = [], busy = []; const clock = { now: 0 };
  const slot = async () => { if (!lat) return; await new Promise(r => q.push(r)); };
  const step = () => { while (q.length && busy.length < conc) busy.push({ end: clock.now + lat, r: q.shift() });
    if (!busy.length) return false; const c = busy.shift(); clock.now = c.end; c.r(); return true; };
  return { m, log, clock, step,
    get: async k => { log.push('G ' + k); await slot(); return m.has(k) ? m.get(k) : null; },
    getWithMetadata: async k => { log.push('M ' + k); await slot(); return { value: m.has(k) ? m.get(k) : null, metadata: null }; },
    put: async (k, v) => { log.push('P ' + k); await slot(); m.set(k, typeof v === 'string' ? v : 'bin'); },
    delete: async k => { log.push('D ' + k); m.delete(k); },
    list: async (o = {}) => { log.push('L ' + (o.prefix || '')); await slot(); return { keys: [...m.keys()].filter(k => k.startsWith(o.prefix || '')).sort().slice(0, o.limit || 1000).map(name => ({ name, expiration: 1800000000 })), list_complete: true }; } };
}
const phone = i => '97250000' + String(i).padStart(4, '0');
const evRow = () => { const r = Array(48).fill(''); r[1] = TOK; r[2] = 'דנה'; r[3] = '0521234567'; r[4] = 'אולם'; r[5] = 'חתונה'; r[6] = '2026-12-20'; r[7] = 'כן'; r[31] = 'פרמיום'; r[34] = 'דנה ויוסי'; r[36] = '19:30'; r[39] = '2026-11-12'; r[40] = '2026-11-22'; return r; };
const RSVP = ['מגיע', 'לא מגיע', 'מתלבט', '', '', ''];
const guestRow = i => { const r = Array(30).fill(''); r[2] = 'g' + i; r[3] = 'אורח ' + i; r[4] = phone(i); r[5] = '2'; r[15] = RSVP[i % 6]; r[28] = TOK; if (i % 6 === 5) r[21] = 'נדרשת שיחה'; return r; };
const snap = n => ({ events: { values: [Array(48).fill('h'), evRow()] }, guests: { values: [Array(30).fill('h'), ...Array.from({ length: n }, (_, i) => guestRow(i))] }, leads: { values: [] } });
/* a busy event: three waves, every kind of per-guest key, add-ons, invoices, gift links, a stop-free plan */
function data(n) {
  const d = { ['token:' + TOK]: JSON.stringify({ clientId: 'C1', name: 'דנה', phone: '0521234567' }), ['wave:' + TOK + ':1']: '1', ['wave:' + TOK + ':2']: '1',
    ['pubof:' + TOK]: '77777777-2222-3333-4444-555555555555', ['pubtok:77777777-2222-3333-4444-555555555555']: TOK,
    ['giftlinks:' + TOK]: JSON.stringify({ bit: 'https://bit.example/x', paybox: '', on: true }), ['invoice:' + TOK]: JSON.stringify({ url: 'https://inv.example/1', number: '1192', at: '2026-10-21' }),
    ['invoice:' + TOK + ':a1']: JSON.stringify({ url: 'https://inv.example/2', number: '1200', at: '2026-11-01' }), ['extrasend:' + TOK]: '1', ['calldate:' + TOK]: '2026-11-23',
    ['callround:' + TOK]: JSON.stringify({ at: '2026-11-23', guest_ids: ['g5', 'g11'], done: true }), ['dialed:g5']: '1', ['wdlvn:' + TOK + ':1']: '31', ['sentdate:' + TOK]: '2026-12-20',
    ['wrong:' + TOK + ':g17']: '1', ['hostess:' + TOK]: JSON.stringify({ n: 2, city: 'תל אביב', date: '2026-12-20' }) };
  for (let i = 0; i < n; i++) { const ph = phone(i);
    if (i % 20 === 19) { d[`wdead:${TOK}:1:${ph}`] = '131049'; continue; }   /* failed for good */
    if (i % 10 === 9) { d[`wfail:${TOK}:1:${ph}`] = '1'; d[`wferr:${TOK}:1:${ph}`] = '131026'; continue; }   /* retrying */
    if (i % 10 === 8) { d[`wsent:${TOK}:2:${ph}`] = '1'; d[`wst:${TOK}:2:${ph}`] = 'read'; continue; }   /* nothing in wave 1, went out with the reminder */
    d[`wsent:${TOK}:1:${ph}`] = '1'; if (i % 3) d[`wst:${TOK}:1:${ph}`] = i % 2 ? 'read' : 'delivered';
    if (i % 4 === 3) { d[`wsent:${TOK}:2:${ph}`] = '1'; d[`wst:${TOK}:2:${ph}`] = 'delivered'; } }
  return d;
}
let realFetch, SNAP;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async url => String(url) === 'https://hook.test/status' ? new Response(JSON.stringify(SNAP)) : new Response('{}');
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-28T10:00:00Z') }); });
after(() => { globalThis.fetch = realFetch; mock.timers.reset(); });
const env = (n, fast, opts) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', CONSENT_GATE: 'off', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events', ...(fast ? {} : { BOARD_FAST: '0' }), RATE: kv(data(n), opts) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const ask = (e, token = TOK, ip = '1.2.3.4') => worker.fetch(new Request('https://go.ishur.io/api/status', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, 'User-Agent': 'Mozilla/5.0' }, body: JSON.stringify({ token }) }), e, ctx);
const reads = log => log.filter(l => /^[GLM] /.test(l));

test('§1 the board answer is byte-identical with the reads started together (195 guests, every kind of key)', async () => {
  SNAP = snap(195);
  const a = env(195, false), b = env(195, true);
  const ra = await ask(a), rb = await ask(b);
  assert.equal(ra.status, 200); assert.equal(rb.status, 200);
  const ta = await ra.text(), tb = await rb.text();
  const j = JSON.parse(tb);
  assert.equal(j.guests.length, 195); assert.ok(j.guests.some(g => g.sent === 'failed') && j.guests.some(g => g.sent === 'retrying') && j.guests.some(g => g.delivery === 'delivered') && j.guests.some(g => g.delivery === 'read'), 'the fixture exercises every guest state');
  assert.equal(j.invoices.length, 2); assert.equal(j.gifts.on, true); assert.equal(j.hostess.n, 2);
  assert.equal(tb, ta, 'same bytes');
  assert.match(rb.headers.get('Server-Timing') || '', /gate;dur=\d+, sheet;dur=\d+, kv;dur=\d+, total;dur=\d+/);
  assert.equal(rb.headers.get('Access-Control-Allow-Origin'), ra.headers.get('Access-Control-Allow-Origin'));
});

test('§1b the same holds for an event with nothing on it yet (no guests, no keys)', async () => {
  SNAP = snap(0);
  const mk = fast => ({ ADMIN_KEY: 'k', APP_KEY: 'app', CONSENT_GATE: 'off', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events', ...(fast ? {} : { BOARD_FAST: '0' }), RATE: kv({ ['token:' + TOK]: JSON.stringify({ clientId: 'C1', phone: '0521234567' }), ['pubof:' + TOK]: '77777777-2222-3333-4444-555555555555' }) });
  const a = mk(false), b = mk(true);
  assert.equal(await (await ask(b)).text(), await (await ask(a)).text());
  /* §2 for the empty event: every warmed key is one the old route read too → not one read more */
  const ca = reads(a.RATE.log), cb = reads(b.RATE.log);
  const extra = cb.filter(l => !ca.includes(l));
  assert.deepEqual(extra, [], 'reads the old route never made: ' + extra.join(' | '));
  assert.ok(cb.length <= ca.length, `reads ${cb.length} > ${ca.length}`);
});

test('§2 fewer KV reads, never more: a warmed key is read once, answered guests cost none', async () => {
  SNAP = snap(195);
  const a = env(195, false), b = env(195, true);
  await ask(a); await ask(b);
  const ca = reads(a.RATE.log), cb = reads(b.RATE.log);
  const count = l => l.reduce((m, x) => (m.set(x, (m.get(x) || 0) + 1), m), new Map());
  const na = count(ca), nb = count(cb);
  for (const [k, n] of nb) assert.ok(n <= (na.get(k) || 0), `more reads of ${k}: ${n} > ${na.get(k) || 0}`);
  assert.ok(cb.length < ca.length * 0.6, `reads ${ca.length} → ${cb.length}`);
  /* every key in the plan is one the route really reads (a key that drifted out of the route would be a wasted read) */
  const plan = statusWarmPlan(TOK);
  for (const k of plan.gets) assert.ok(na.has('G ' + k), 'plan lists a key the route does not read: ' + k);
  for (const o of plan.lists) assert.ok(na.has('L ' + o.prefix), 'plan lists a listing the route does not make: ' + o.prefix);
});

/* 22/12: §3 used the real clock (performance.now around two requests). That stopwatch also counted the timer overhead of
   every 4 ms setTimeout and the CPU work of the route, both of which grow with machine load and sit in both readings, so the
   ratio moved toward 1 on a busy machine and the test failed in about half of the full-suite runs. The claim is about KV
   waits only, so the clock is now the model's own: the route runs until it is waiting on KV (one turn of the event loop
   with no hash still being computed), then the KV fake answers the earliest call and moves its clock. The result is the
   exact modelled wait, the same on every run. The 0.5 limit is unchanged. */
async function modelled(e) {
  const names = ['digest', 'sign', 'importKey', 'verify'], real = names.map(f => crypto.subtle[f]); let hashing = 0;
  names.forEach((f, i) => { crypto.subtle[f] = (...x) => { hashing++; return real[i].apply(crypto.subtle, x).finally(() => { hashing--; }); }; });
  try {
    let res, err, done = false, idle = 0; ask(e).then(r => { res = r; done = true; }, x => { err = x; done = true; });
    while (!done) { await new Promise(r => setImmediate(r)); if (done || hashing) continue;
      if (e.RATE.step()) idle = 0; else if (++idle > 100000) throw new Error('the route waits on something that is not KV'); }
    if (err) throw err; return { res, ms: e.RATE.clock.now };
  } finally { names.forEach((f, i) => { crypto.subtle[f] = real[i]; }); }
}

test('§3 with 4 ms per KV call and six at a time the answer comes in under half the time', async () => {
  SNAP = snap(195);
  const a = env(195, false, { lat: 4 }), b = env(195, true, { lat: 4 });
  const { res: ra, ms: slow } = await modelled(a); const { res: rb, ms: fast } = await modelled(b);
  assert.equal(ra.status, 200); assert.equal(rb.status, 200);
  console.log(`  modelled: ${slow} ms → ${fast} ms (${reads(a.RATE.log).length} → ${reads(b.RATE.log).length} reads)`);
  assert.ok(fast < slow * 0.5, `${fast} ms is not under half of ${slow} ms`);
});

test('§4 an unknown token: 404 and not one read more than before (nothing is warmed until the event exists)', async () => {
  SNAP = snap(5);
  const a = env(5, false), b = env(5, true);
  assert.equal((await ask(a, OTHER, '5.5.5.5')).status, 404);
  assert.equal((await ask(b, OTHER, '5.5.5.5')).status, 404);
  assert.deepEqual(reads(b.RATE.log), reads(a.RATE.log));
  assert.ok(!b.RATE.log.some(l => l.includes('wave:') || l.includes('wsent:')));
});

test('§4b the board lock and the token record are never answered from a warm copy', async () => {
  const plan = statusWarmPlan(TOK);
  assert.ok(!plan.gets.some(k => /^(token:|cfg:|acct|otp:|pubtok:)/.test(k)), plan.gets.join(' '));
  SNAP = snap(5); const e = env(5, true);
  assert.equal((await ask(e)).status, 200);
  e.RATE.m.set('cfg:board_pin', '1');   /* switched on from another isolate: this one must see it on the very next open */
  assert.equal((await ask(e)).status, 401);
  e.RATE.m.delete('cfg:board_pin'); e.RATE.m.delete('token:' + TOK);
  assert.equal((await ask(e)).status, 404);
});

test('§4c a locked board that refuses the caller (401) costs not one read more than before', async () => {
  SNAP = snap(5);
  const a = env(5, false), b = env(5, true);
  a.RATE.m.set('cfg:board_pin', '1'); b.RATE.m.set('cfg:board_pin', '1');
  assert.equal((await ask(a)).status, 401); assert.equal((await ask(b)).status, 401);
  assert.deepEqual(reads(b.RATE.log), reads(a.RATE.log));
  assert.ok(!b.RATE.log.some(l => l.includes('wave:') || l.includes('wsent:') || l.includes('giftlinks:')));
});

test('§4d terms not accepted (the consent gate on): 428, and not one read more than before', async () => {
  SNAP = snap(5);
  const a = env(5, false), b = env(5, true); delete a.CONSENT_GATE; delete b.CONSENT_GATE;
  const ra = await ask(a), rb = await ask(b);
  assert.equal(ra.status, 428); assert.equal(rb.status, 428);
  assert.deepEqual(reads(b.RATE.log), reads(a.RATE.log));
});

test('§5 a warmed read is reused only for the same key, dropped by a write, and gone WARM_MS after it answered', async () => {
  const raw = kv({ a: '1', 'p:x': '1' }); const e = meterEnv({ RATE: raw });
  warmKv(e, ['a'], [{ prefix: 'p:', limit: 10 }]);
  assert.equal(await e.RATE.get('a'), '1'); assert.equal(await e.RATE.get('a'), '1');
  assert.equal((await e.RATE.list({ prefix: 'p:', limit: 10 })).keys.length, 1);
  assert.deepEqual(raw.log, ['G a', 'L p:'], 'one call each');
  await e.RATE.get('b'); await e.RATE.list({ prefix: 'p:', limit: 11 }); await e.RATE.get('a', { type: 'json' });
  assert.deepEqual(raw.log.slice(2), ['G b', 'L p:', 'G a'], 'another key, another limit, another type: all real calls');
  await e.RATE.put('a', '2'); assert.equal(await e.RATE.get('a'), '2', 'a write drops the warm copy');
  warmKv(e, [], [{ prefix: 'p:', limit: 10 }]); await e.RATE.put('p:y', '1');
  assert.equal((await e.RATE.list({ prefix: 'p:', limit: 10 })).keys.length, 2, 'a write under a warmed listing drops the listing');
  warmKv(e, ['a'], []); await e.RATE.get('a'); const n = raw.log.length;
  mock.timers.tick(WARM_MS + 1); await e.RATE.get('a');
  assert.equal(raw.log.length, n + 1, 'expired: read again');
  /* an env that is not metered (a unit test calling a handler directly) is left alone */
  const bare = { RATE: kv({ a: '1' }) }; warmKv(bare, ['a'], []); assert.deepEqual(bare.RATE.log, []);
});

test('§6 the view marker is written behind the answer, and a second open inside the minute writes none', async () => {
  SNAP = snap(5);
  const e = env(5, true); const waits = []; const c2 = { waitUntil: p => waits.push(p), passThroughOnException: () => {} };
  const go = () => worker.fetch(new Request('https://go.ishur.io/api/status', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '7.7.7.7', 'User-Agent': 'Mozilla/5.0' }, body: JSON.stringify({ token: TOK }) }), e, c2);
  assert.equal((await go()).status, 200); await Promise.all(waits);
  assert.equal(e.RATE.m.get('dview:' + TOK.slice(0, 8) + ':7.7.7.7'), '1');
  const puts = e.RATE.log.filter(l => l.startsWith('P dview:')).length;
  assert.equal((await go()).status, 200); await Promise.all(waits);
  assert.equal(e.RATE.log.filter(l => l.startsWith('P dview:')).length, puts);
});
