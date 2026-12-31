// node --test worker/test/d1write-team.test.mjs — D1 gate 2 (31/12): family (e) team items, the per-family counters, and all five families together.
// Real SQLite, the real migration files, the real KV wrapper (kvmeter.js) with the real tap. Fake names and phones only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meterEnv, setKvTap } from '../kvmeter.js';
import { installD1Dual, d1Drain, d1Call, d1Answer, dualStatus, _resetD1Write, _d1WriteState, DUAL_FLAG, FAMILY, FAMILIES } from '../d1write.js';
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
const tick = () => new Promise(r => setTimeout(r, 0));
const flagReads = raw => raw.gets[DUAL_FLAG] || 0;

test('team items: a note and a task, their status changes and a delete', async () => {
  const { env, db } = mk();
  const nk = 'teamnote:1798970000000:abc', ik = 'teamissue:i1';
  await env.RATE.put(nk, JSON.stringify({ at: '2027-01-03T08:00:00.000Z', text: 'לבדוק את האירוע של דנה בדיקה', type: 'text', status: 'open' }), { expirationTtl: 90 * 86400 });
  const it = { id: 'i1', type: 'request', title: 'כותרת בדיקה', text: 'גוף', event: { t8: T8, name: 'אירוע בדיקה' }, opener: 'a@test.il', assignee: 'b@test.il', status: 'open', created_at: '2027-01-03T08:05:00.000Z', updated_at: '2027-01-03T08:05:00.000Z', comments: [], history: [] };
  await env.RATE.put(ik, JSON.stringify(it));
  await d1Drain(env);
  let n = db.row('SELECT * FROM team_items WHERE id = ?', nk), i = db.row('SELECT * FROM team_items WHERE id = ?', ik);
  assert.equal(n.kind, 'note'); assert.equal(n.status, 'open'); assert.equal(n.at, '2027-01-03T08:00:00.000Z'); assert.ok(n.exp > Date.now() / 1000 + 89 * 86400);
  assert.equal(i.kind, 'issue'); assert.equal(i.type, 'request'); assert.equal(i.title, 'כותרת בדיקה'); assert.equal(i.event_token, T8); assert.equal(i.opener, 'a@test.il'); assert.equal(i.assignee, 'b@test.il');
  assert.deepEqual(JSON.parse(i.raw), it);
  await env.RATE.put(ik, JSON.stringify({ ...it, status: 'done', updated_at: '2027-01-03T10:00:00.000Z' })); await env.RATE.delete(nk);
  await d1Drain(env);
  n = db.row('SELECT * FROM team_items WHERE id = ?', nk); i = db.row('SELECT * FROM team_items WHERE id = ?', ik);
  assert.equal(i.status, 'done'); assert.equal(i.done_at, '2027-01-03T10:00:00.000Z'); assert.ok(n.deleted_at);
  assert.equal(db.row('SELECT COUNT(*) AS n FROM team_items').n, 2);
});

test('counters: written per family per Israel day, shown by dual-status', async () => {
  const { env } = mk();
  await env.RATE.put(`wsent:${TOK}:1:${P1}`, '1'); await env.RATE.put(`shirtry:${G1}:2027-01-03`, '1'); await env.RATE.put('rsvpfinal:' + G1, 'מגיע');
  await env.RATE.put(`log:${P1}:1798970000000`, JSON.stringify({ dir: 'in', text: 'x' })); await env.RATE.put('teamissue:i9', JSON.stringify({ id: 'i9', status: 'open' }));
  d1Answer(env, { guest_id: G1, rsvp: 'מגיע', ts: '2027-01-03T09:00:00Z' });
  await d1Drain(env, { stats: true });
  const st = await dualStatus(env);
  assert.equal(st.flag, true); assert.equal(st.migrated, true); assert.equal(st.queue, 0); assert.equal(st.breaker_open, false);
  assert.deepEqual(st.stats.map(r => [r.fam, r.written, r.failed, r.dropped]), [['answers', 2, 0, 0], ['calls', 1, 0, 0], ['messages', 1, 0, 0], ['sends', 1, 0, 0], ['team', 1, 0, 0]]);
});

test('switch OFF, every family at once (KV markers, the log, a call, an answer): ONE read of cfg:d1_dual and ZERO D1 calls', async () => {
  const { env, raw, db } = mk({ on: false });
  /* three requests start cold at the same moment */
  await Promise.all([1, 2, 3].map(async i => { await env.RATE.put(`wsent:${TOK}:1:97250000200${i}`, '1'); return d1Drain(env); }));
  for (let i = 0; i < 300; i++) {
    await env.RATE.put(`wsent:${TOK}:2:9725000030${i}`, '1', { expirationTtl: 86400 });
    await env.RATE.put(`log:9725000030${i}:${1790000000000 + i}`, JSON.stringify({ dir: 'out', text: 'שלום' }));
    await env.RATE.delete(`wfail:${TOK}:2:9725000030${i}`);
    if (i % 50 === 0) await d1Drain(env);
  }
  d1Call(env, { call_id: 'call_x', token: TOK }); d1Answer(env, { guest_id: G1, rsvp: 'מגיע' });
  await d1Drain(env, { stats: true }); await tick();
  assert.equal(flagReads(raw), 1, 'one memoised flag read');
  assert.equal(db.n.calls, 0, 'no D1 call at all');
  assert.equal(_d1WriteState(env).buf.length, 0, 'nothing is kept in memory');
  assert.equal(raw.n.list, 0);
  assert.equal(raw.m.size, 300 * 2 + 3, 'the KV writes themselves all happened');
});

test('the copied KV prefixes are exactly these twelve, in five families', () => {
  assert.deepEqual(Object.keys(FAMILY).sort(), ['log', 'recmeta', 'rsvpfinal', 'shirtry', 'teamissue', 'teamnote', 'wamid', 'wdead', 'wfail', 'wferr', 'wsent', 'wst']);
  assert.deepEqual([...new Set(Object.values(FAMILY))].sort(), [...FAMILIES].sort());
});
