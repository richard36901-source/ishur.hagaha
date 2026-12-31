// node --test worker/test/d1write-calls.test.mjs — D1 gate 2 (31/12): family (b) calls.
// Real SQLite, the real migration files, the real KV wrapper (kvmeter.js) with the real tap. Fake names and phones only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meterEnv, setKvTap } from '../kvmeter.js';
import { installD1Dual, d1Drain, d1Call, _resetD1Write, DUAL_FLAG } from '../d1write.js';
import { fakeD1, fakeKv } from '../d1/testkit.mjs';

const ON = { [DUAL_FLAG]: JSON.stringify({ value: 'on' }) };
const TOK = 'aaaaaaaa-0000-4000-8000-000000000001', T8 = 'aaaaaaaa';
const P1 = '972500001001', P2 = '972500001002', G1 = `G-${T8}-1`, G2 = `G-${T8}-2`;
/* an env the way index.js builds it: the KV wrapper, then the tap */
function mk({ on = true, db = fakeD1(), kv } = {}) {
  const raw = kv || fakeKv(on ? ON : {});
  const env = meterEnv({ DB: db, RATE: raw });
  if (db) { _resetD1Write(env); installD1Dual(env, setKvTap); }
  return { env, raw, db };
}

test('calls: the day marker (put, skip, given back), the kept record and the end-of-call note make one row per call, in either order', async () => {
  const { env, db } = mk();
  await env.RATE.put(`shirtry:${G1}:2027-01-03`, '1', { expirationTtl: 2 * 86400 });
  await env.RATE.put(`shirtry:${G2}:2027-01-03`, 'skip', { expirationTtl: 2 * 86400 });
  await d1Drain(env);
  assert.deepEqual(db.rows("SELECT k, guest_id, day, value FROM marks WHERE fam='shirtry' ORDER BY k").map(r => ({ ...r })),
    [{ k: `${G1}:2027-01-03`, guest_id: G1, day: '2027-01-03', value: '1' }, { k: `${G2}:2027-01-03`, guest_id: G2, day: '2027-01-03', value: 'skip' }]);
  await env.RATE.delete(`shirtry:${G1}:2027-01-03`);   /* the try is given back (the carrier refused) */
  await d1Drain(env);
  assert.equal(db.row("SELECT value FROM marks WHERE k = ?", `${G1}:2027-01-03`).value, null);
  assert.equal(db.row('SELECT COUNT(*) AS n FROM calls').n, 0, 'a try marker is never a call row');
  /* order A: the kept record first, then the webhook's note */
  const rec = { at: '2027-01-03T09:00:00.000Z', phone: P1, agent: 'שיר', mime: 'audio/wav', bytes: 1234, name: 'דנה בדיקה', token: TOK, duration_ms: 42000, outcome: 'מגיע' };
  const note = { call_id: 'call_A', token: TOK, guest_id: G1, kind: 'guest', started_at: '2027-01-03T09:00:00.000Z', duration_ms: 42000, rsvp: 'מגיע', party: 3, disconnection_reason: 'agent_hangup', summary: 'סיכום בדיקה' };
  await env.RATE.put('recmeta:call_A', JSON.stringify(rec), { expirationTtl: 90 * 86400 }); await d1Drain(env);
  d1Call(env, note); await d1Drain(env);
  /* order B: the note first */
  d1Call(env, { ...note, call_id: 'call_B' }); await d1Drain(env);
  await env.RATE.put('recmeta:call_B', JSON.stringify(rec)); await d1Drain(env);
  /* and everything once more (a webhook retry) */
  d1Call(env, note); await env.RATE.put('recmeta:call_A', JSON.stringify(rec)); await d1Drain(env);
  const [a, b] = db.rows('SELECT * FROM calls ORDER BY call_id');
  assert.equal(db.row('SELECT COUNT(*) AS n FROM calls').n, 2);
  for (const r of [a, b]) {
    assert.equal(r.guest_id, G1); assert.equal(r.token, TOK); assert.equal(r.phone, P1); assert.equal(r.agent, 'שיר'); assert.equal(r.kind, 'guest');
    assert.equal(r.rsvp, 'מגיע'); assert.equal(r.party, 3); assert.equal(r.duration_ms, 42000); assert.equal(r.outcome, 'מגיע'); assert.equal(r.disconnection_reason, 'agent_hangup');
    assert.equal(r.day, '2027-01-03'); assert.equal(r.recording_key, 'rec/' + r.call_id);
  }
  const { call_id: _a, recording_key: _ra, ...ra } = a, { call_id: _b, recording_key: _rb, ...rb } = b;
  assert.deepEqual(ra, rb, 'both orders give the same row');
});
