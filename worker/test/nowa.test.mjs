/* 07/12/26 (Richard, לירז ביטון): one ambiguous Meta 131026 must never paint a guest "אין וואטסאפ". */
import { test, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { noWaVerdict, noWaRateFindings, recordFailure, markReachable, noWaFor, failLabel, NOWA_MIN_DAYS } from '../nowa.js';
import worker from '../index.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m,
    get: async k => (m.has(k) ? m.get(k) : null),
    put: async (k, v) => { m.set(k, String(v)); },
    delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
const P = '972501234563';

test('guard: a single 131026 is never "no WhatsApp", whatever else is true', () => {
  assert.equal(NOWA_MIN_DAYS >= 2, true, 'the rule needs at least two separate days');
  assert.equal(noWaVerdict({ code: '131026', strikeDays: ['2026-12-03'] }), false);
  assert.equal(noWaVerdict({ code: '131026', strikeDays: ['2026-12-03', '2026-12-03', '2026-12-03'] }), false, 'three on one day = one day');
  assert.equal(noWaVerdict({ code: '131026', strikeDays: [] }), false);
  assert.equal(failLabel(false), 'לא נמסר');
});
test('two days of 131026, nothing against it → no WhatsApp', () => {
  assert.equal(noWaVerdict({ code: '131026', strikeDays: ['2026-12-01', '2026-12-03'] }), true);
  assert.equal(failLabel(true), 'אין וואטסאפ');
});
test('vetoes: delivered/read/inbound, or a marketing-limit code, or another code', () => {
  const d = ['2026-12-01', '2026-12-03'];
  assert.equal(noWaVerdict({ code: '131026', strikeDays: d, reachable: true }), false);
  assert.equal(noWaVerdict({ code: '131026', strikeDays: d, veto: true }), false);
  for (const c of ['131049', '130472', '131050', '131047', '', 'stale']) assert.equal(noWaVerdict({ code: c, strikeDays: d }), false, c);
});
test('KV evidence: מרסל קובי pattern (131049 day 1, 131026 day 3) is not no-WhatsApp', async () => {
  const env = { RATE: kv() };
  await recordFailure(env, P, '131049', '2026-12-01');
  await recordFailure(env, P, '131026', '2026-12-03');
  assert.equal(await noWaFor(env, P, '131026'), false);
  const env2 = { RATE: kv() };
  await recordFailure(env2, P, '131026', '2026-12-01'); await recordFailure(env2, P, '131026', '2026-12-03');
  assert.equal(await noWaFor(env2, P, '131026'), true);
  await markReachable(env2, P, 'read');
  assert.equal(await noWaFor(env2, P, '131026'), false, 'a read status vetoes it');
});
test('rate finder: over 8% of at least 20 sent', () => {
  const r = noWaRateFindings([{ token: 'a', name: 'x', sent: 100, nowa: 9 }, { token: 'b', name: 'y', sent: 100, nowa: 8 }, { token: 'c', name: 'z', sent: 10, nowa: 5 }]);
  assert.deepEqual(r.map(x => x.token), ['a']); assert.equal(r[0].rate, 9);
});
test('the board and the app never derive the label from the code alone', () => {
  for (const f of ['../../dashboard.html', '../../app/www/app.js']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(s, /sent_code === '131026' \? 'אין וואטסאפ'/, f);
    assert.match(s, /g\.no_wa \? 'אין וואטסאפ' : 'לא נמסר'/, f);
  }
});

/* webhook: failed then delivered + read on the SAME wamid (guest …303, 03/12) */
function hook(env, id, status, code) {
  const s = { id, status, recipient_id: P, timestamp: String(Math.floor(Date.now() / 1000)) };
  if (code) s.errors = [{ code, title: 'x' }];
  const body = { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'A' }, statuses: [s] } }] }] };
  return worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=VG', { method: 'POST', body: JSON.stringify(body) }), env, { waitUntil() {} });
}
let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = async () => new Response('{}', { status: 200 }); mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T07:05:00Z') }); });
afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); });

test('webhook: one 131026 still stops sending (no resend), records one strike, and the guest is not "no WhatsApp"', async () => {
  const env = { RATE: kv(), WA_PHONE_ID_GUESTS: 'A', WA_TOKEN_GUESTS: 't', WA_VERIFY_GUESTS: 'VG', SLACK_STRICT: '1' };
  const gk = `wsent:tok1:1:${P}`; env.RATE.m.set(gk, '1');
  env.RATE.m.set('wamid:w1', JSON.stringify({ token: 'tok1', wave: 1, phone: P, gk }));
  await hook(env, 'w1', 'failed', 131026);
  assert.ok(env.RATE.m.get(`wdead:tok1:1:${P}`), 'send behaviour unchanged: no automatic resend');
  assert.deepEqual(JSON.parse(env.RATE.m.get('w26:' + P)), ['2026-12-03']);
  assert.equal(await noWaFor(env, P, '131026'), false);
});
test('webhook: delivered after failed on the same message heals the guest (no resend: wsent kept)', async () => {
  const env = { RATE: kv(), WA_PHONE_ID_GUESTS: 'A', WA_TOKEN_GUESTS: 't', WA_VERIFY_GUESTS: 'VG', SLACK_STRICT: '1' };
  const gk = `wsent:tok1:1:${P}`; env.RATE.m.set(gk, '1');
  env.RATE.m.set('wamid:w2', JSON.stringify({ token: 'tok1', wave: 1, phone: P, gk }));
  await hook(env, 'w2', 'failed', 131026);
  await hook(env, 'w2', 'delivered');
  assert.equal(env.RATE.m.get(`wst:tok1:1:${P}`), 'delivered');
  assert.equal(env.RATE.m.get(`wdead:tok1:1:${P}`), undefined);
  assert.equal(env.RATE.m.get(`wfail:tok1:1:${P}`), undefined);
  assert.ok(env.RATE.m.get(gk), 'still marked sent, so the engine does not send again');
  assert.ok(env.RATE.m.get('wok:' + P));
});
