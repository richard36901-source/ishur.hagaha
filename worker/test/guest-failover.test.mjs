/* 30/11/26 (Richard): "If the first time a message did not reach a guest from our
   number 1, send it from our second number." — guest-number failover (failover.js,
   whatsapp.js post/failoverGuestSend, index.js status webhook). Offline: fake KV,
   fake Graph API, the clock pinned with mock.timers. */
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { sendTemplate, failoverGuestSend, _resetBudgetMemory } from '../whatsapp.js';
import { failoverCode, failoverHoursOpen, codeOf, FAILOVER_CODES, NO_FAILOVER_CODES } from '../failover.js';
import worker, { shabbatHold } from '../index.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    m,
    get: async (k, type) => { if (!m.has(k)) return null; const v = m.get(k); return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { m.set(k, String(v)); },
    delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }),
  };
}
/* Israel is UTC+2 in December */
const TUE_11 = Date.parse('2026-12-01T09:00:00Z');   /* Tue 11:00 IL */
const TUE_20 = Date.parse('2026-12-01T18:00:00Z');   /* Tue 20:00 IL — after guest hours */
const FRI_15 = Date.parse('2026-12-04T13:00:00Z');   /* Fri 15:00 IL — Shabbat hold */
const SUN_05 = Date.parse('2026-12-06T03:00:00Z');   /* Sun 05:00 IL — still motzash hold */
const P = '972501234567';

let sent = []; let failOn = {}; let realFetch;
function installFetch() {
  realFetch = globalThis.fetch; sent = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
    const m = u.match(/graph\.facebook\.com\/v\d+\.\d+\/([^/?]+)\/messages$/);
    if (m && init.method === 'POST') {
      const body = JSON.parse(init.body); sent.push({ pid: m[1], body });
      const f = failOn[m[1]];
      if (f) return json({ error: { code: f, message: 'refused' } }, 400);
      return json({ messages: [{ id: 'wamid.' + m[1] + sent.length }] });
    }
    if (/message_templates/.test(u)) return json({ data: [] });
    return json({});
  };
}
function envOf(store = {}, extra = {}) {
  return { RATE: kv(store), WA_PHONE_ID_GUESTS: 'A', WA_PHONE_IDS_GUESTS: 'B', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'tc', WA_PHONE_ID: 'C',
    GUEST_FAILOVER: 'on', SLACK_STRICT: '1', ...extra };
}
const send = (env, ctx = { token: 'tok1', wave: 1 }) => sendTemplate(env, P, 'ishur_invite', ['דנה', 'יום שלישי'], '', 'he', 'guests', ctx);
const posts = () => sent.filter(x => x.body && x.body.type === 'template');

beforeEach(() => { _resetBudgetMemory(); installFetch(); failOn = {}; mock.timers.enable({ apis: ['Date'], now: TUE_11 }); });
afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); });

/* ── the code list ─────────────────────────────────────────────────────── */
test('codes: number-scoped fail over; recipient, content, template and WABA codes do not', () => {
  for (const c of ['131048', '131056', '130429', '131045', '133010']) assert.equal(failoverCode(c), true, c);
  for (const c of ['131026', '131030', '131051', '131049', '131050', '130472', '131047', '132000', '132001', '132012', '132015', '131042', '80007', '368', '131031', '131000', '', 'x'])
    assert.equal(failoverCode(c), false, c);
  for (const c of FAILOVER_CODES) assert.ok(!NO_FAILOVER_CODES.has(c), c);
  assert.equal(codeOf('131056: (#131056) pair rate limit'), '131056');
  assert.equal(codeOf('unreachable'), '');
});

test('hours: 09:00–19:00 Israel, Friday until 13:00, never Saturday — and never inside the Shabbat hold', () => {
  assert.equal(failoverHoursOpen(TUE_11), true);
  assert.equal(failoverHoursOpen(TUE_20), false);
  assert.equal(failoverHoursOpen(Date.parse('2026-12-01T16:59:00Z')), true);    /* 18:59 */
  assert.equal(failoverHoursOpen(Date.parse('2026-12-01T17:00:00Z')), false);   /* 19:00 */
  assert.equal(failoverHoursOpen(Date.parse('2026-12-01T06:59:00Z')), false);   /* 08:59 */
  assert.equal(failoverHoursOpen(FRI_15), false);
  assert.equal(failoverHoursOpen(Date.parse('2026-12-05T10:00:00Z')), false);   /* Sat noon */
  assert.equal(failoverHoursOpen(SUN_05), false);
  /* every hour of a week the local rule is open, index.js shabbatHold is not holding */
  for (let t = Date.parse('2026-11-29T00:00:00Z'); t < Date.parse('2026-12-06T00:00:00Z'); t += 30 * 60e3)
    if (failoverHoursOpen(t)) assert.equal(shabbatHold(t), false, new Date(t).toISOString());
});

/* ── synchronous: Meta refuses at send time ─────────────────────────────── */
test('sync: a number-side refusal (131056) on A → the same template once from B, the caller gets B\'s wamid', async () => {
  const env = envOf({ ['gph:' + P]: 'A' });
  failOn = { A: 131056 };
  const r = await send(env);
  assert.equal(r.ok, true);
  assert.deepEqual(posts().map(x => x.pid), ['A', 'B']);
  assert.deepEqual(posts()[1].body.template, posts()[0].body.template, 'identical template, language and components');
  assert.equal(r.failover.from, 'A'); assert.equal(r.failover.to, 'B'); assert.equal(r.failover.code, '131056');
  assert.equal(r.id, 'wamid.B2');
  assert.equal(env.RATE.m.get('fochild:wamid.B2'), 'A', 'the failover is marked — it never fails over again');
});

test('sync: 131026 (not on WhatsApp) → no failover, one Graph call', async () => {
  const env = envOf({ ['gph:' + P]: 'A' });
  failOn = { A: 131026 };
  const r = await send(env);
  assert.equal(r.ok, false);
  assert.deepEqual(posts().map(x => x.pid), ['A']);
});

test('sync: B refuses too → exactly two calls, no third, no loop back to A', async () => {
  const env = envOf({ ['gph:' + P]: 'A' });
  failOn = { A: 131048, B: 131048 };
  const r = await send(env);
  assert.equal(r.ok, false);
  assert.deepEqual(posts().map(x => x.pid), ['A', 'B']);
});

test('sync: only one guest number configured → nothing extra', async () => {
  const env = envOf({}, { WA_PHONE_IDS_GUESTS: '' });
  failOn = { A: 131048 };
  const r = await send(env);
  assert.equal(r.ok, false);
  assert.deepEqual(posts().map(x => x.pid), ['A']);
});

test('sync: kill switch GUEST_FAILOVER=off → nothing extra', async () => {
  const env = envOf({ ['gph:' + P]: 'A' }, { GUEST_FAILOVER: 'off' });
  failOn = { A: 131048 };
  await send(env);
  assert.deepEqual(posts().map(x => x.pid), ['A']);
});

test('sync: B held at the cap → no send from B, and never a second try on A', async () => {
  const env = envOf({ ['gph:' + P]: 'A', 'wacap:B': '1' });
  failOn = { A: 131048 };
  const r = await send(env);
  assert.equal(r.ok, false);
  assert.deepEqual(posts().map(x => x.pid), ['A']);
});

test('sync: outside guest hours (20:00) and on Shabbat → no failover', async () => {
  for (const now of [TUE_20, FRI_15]) {
    mock.timers.setTime(now); sent = [];
    const env = envOf({ ['gph:' + P]: 'A' });
    failOn = { A: 131048 };
    await send(env);
    assert.deepEqual(posts().map(x => x.pid), ['A'], new Date(now).toISOString());
  }
});

test('sync: optout guest → no failover', async () => {
  const env = envOf({ ['gph:' + P]: 'A', ['optout:' + P]: '1' });
  failOn = { A: 131048 };
  await send(env);
  assert.deepEqual(posts().map(x => x.pid), ['A']);
});

/* ── asynchronous: the status webhook says failed ───────────────────────── */
async function acceptedOnA(env) {
  env.RATE.m.set('gph:' + P, 'A');
  const r = await send(env);
  assert.equal(r.ok, true); assert.equal(posts()[0].pid, 'A');
  return r.id;
}

test('async: failed status 131048 on A → the stored body replayed once from B; a second webhook does nothing; the failover never fails over', async () => {
  const env = envOf();
  const id = await acceptedOnA(env);
  assert.ok(env.RATE.m.get('fosrc:' + id), 'the exact body is kept for a replay');
  const r = await failoverGuestSend(env, { wamid: id, code: '131048', pid: 'A' }, { shabbatHold });
  assert.equal(r.sent, true); assert.equal(r.from, 'A'); assert.equal(r.to, 'B');
  assert.deepEqual(posts().map(x => x.pid), ['A', 'B']);
  assert.deepEqual(posts()[1].body.template, posts()[0].body.template);
  assert.equal(env.RATE.m.get('gph:' + P), 'B', 'the guest\'s replies now belong to B');
  const again = await failoverGuestSend(env, { wamid: id, code: '131048', pid: 'A' }, { shabbatHold });
  assert.equal(again.sent, false); assert.equal(again.skip, 'done');
  const child = await failoverGuestSend(env, { wamid: r.id, code: '131048', pid: 'B' }, { shabbatHold });
  assert.equal(child.sent, false); assert.equal(child.skip, 'is-failover');
  assert.equal(posts().length, 2);
});

test('async: 131026 → no failover', async () => {
  const env = envOf();
  const id = await acceptedOnA(env);
  const r = await failoverGuestSend(env, { wamid: id, code: '131026', pid: 'A' }, { shabbatHold });
  assert.equal(r.sent, false); assert.equal(r.skip, 'code');
  assert.equal(posts().length, 1);
});

test('async: one guest number → no failover', async () => {
  const env = envOf({}, { WA_PHONE_IDS_GUESTS: '' });
  const id = await acceptedOnA(env);
  assert.equal(env.RATE.m.get('fosrc:' + id), undefined, 'nothing stored with one number');
  const r = await failoverGuestSend(env, { wamid: id, code: '131048', pid: 'A' }, { shabbatHold });
  assert.equal(r.sent, false); assert.equal(r.skip, 'one-number');
  assert.equal(posts().length, 1);
});

test('async: failure arrives at 20:00 / Friday 15:00 / Sunday 05:00 → skipped, nothing sent, the claim not burnt', async () => {
  for (const [now, why] of [[TUE_20, 'hours'], [FRI_15, 'hours'], [SUN_05, 'hours']]) {
    mock.timers.setTime(TUE_11); sent = [];
    const env = envOf();
    const id = await acceptedOnA(env);
    mock.timers.setTime(now);
    const r = await failoverGuestSend(env, { wamid: id, code: '131048', pid: 'A' }, { shabbatHold });
    assert.equal(r.sent, false); assert.equal(r.skip, why, new Date(now).toISOString());
    assert.equal(posts().length, 1);
    assert.equal(env.RATE.m.get('fo:' + id), undefined);
  }
  /* the injected Shabbat hold is honoured on its own too */
  mock.timers.setTime(TUE_11); sent = [];
  const env = envOf();
  const id = await acceptedOnA(env);
  const r = await failoverGuestSend(env, { wamid: id, code: '131048', pid: 'A' }, { shabbatHold: () => true });
  assert.equal(r.skip, 'shabbat');
  assert.equal(posts().length, 1);
});

test('async: B over budget → not sent from B, never re-sent from A', async () => {
  const env = envOf();
  const id = await acceptedOnA(env);
  env.RATE.m.set('wacap:B', '1');
  const r = await failoverGuestSend(env, { wamid: id, code: '131048', pid: 'A' }, { shabbatHold });
  assert.equal(r.sent, false); assert.equal(r.skip, 'no-room');
  assert.equal(posts().length, 1);
});

/* ── the status webhook end to end (index.js) ───────────────────────────── */
function statusHook(env, id, code, pid = 'A') {
  const body = { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: pid },
    statuses: [{ id, status: 'failed', recipient_id: P, timestamp: String(Math.floor(Date.now() / 1000)), errors: [{ code, title: 'x' }] }] } }] }] };
  return worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=VG', { method: 'POST', body: JSON.stringify(body) }), env, { waitUntil() {} });
}

test('webhook: failed 131048 on a wave invitation → sent from B, the guest stays closed (no third copy), the board shows sent', async () => {
  const env = envOf({}, { WA_VERIFY_GUESTS: 'VG' });
  const id = await acceptedOnA(env);
  const gk = `wsent:tok1:1:${P}`;
  env.RATE.m.set(gk, '1');
  env.RATE.m.set('wamid:' + id, JSON.stringify({ token: 'tok1', wave: 1, phone: P, gk }));
  env.RATE.m.set(`wst:tok1:1:${P}`, 'sent');
  const res = await statusHook(env, id, 131048);
  assert.equal(res.status, 200);
  assert.deepEqual(posts().map(x => x.pid), ['A', 'B']);
  assert.equal(env.RATE.m.get(gk), '1', 'wsent: kept — the next tick does not send again');
  assert.equal(env.RATE.m.get(`wst:tok1:1:${P}`), 'sent', 'the board is not stuck on failed');
  const newId = posts().length && [...env.RATE.m.keys()].find(k => k.startsWith('fochild:'))?.slice('fochild:'.length);
  assert.ok(newId && env.RATE.m.get('wamid:' + newId), 'the wave record follows the new message');
  assert.ok(env.RATE.m.get('wacap:A'), 'number A is still held after its cap code');
  /* the failover itself fails later → no second failover; the normal retry path reopens the guest */
  await statusHook(env, newId, 131048, 'B');
  assert.equal(posts().length, 2);
  assert.equal(env.RATE.m.get(gk), undefined, 'reopened by the existing path');
});

test('webhook: failed 131026 → no failover, the existing path closes the guest as before', async () => {
  const env = envOf({}, { WA_VERIFY_GUESTS: 'VG' });
  const id = await acceptedOnA(env);
  const gk = `wsent:tok1:1:${P}`;
  env.RATE.m.set(gk, '1');
  env.RATE.m.set('wamid:' + id, JSON.stringify({ token: 'tok1', wave: 1, phone: P, gk }));
  await statusHook(env, id, 131026);
  assert.equal(posts().length, 1);
  assert.equal(env.RATE.m.get(`wst:tok1:1:${P}`), 'failed');
  assert.ok(env.RATE.m.get(`wdead:tok1:1:${P}`), '131026 is terminal, as before');
});
