// node --test worker/test/d1write-messages.test.mjs — D1 gate 2 (31/12): family (c) the messages log.
// Real SQLite, the real migration files, the real KV wrapper (kvmeter.js) with the real tap. Fake names and phones only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meterEnv, setKvTap } from '../kvmeter.js';
import { installD1Dual, d1Drain, statementFor, _resetD1Write, DUAL_FLAG } from '../d1write.js';
import { putLog } from '../calendar-log.js';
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

test('messages: the log record, its later status rewrite and its delete are one row keyed by the KV key', async () => {
  const { env, raw, db } = mk();
  const ts = Date.parse('2027-01-03T08:15:00Z'), key = `log:${P1}:${ts}`;
  const rec = { dir: 'out', type: 'template', ch: 'guest', text: 'שלום דנה בדיקה', ok: true, id: 'wamid.M1', status: 'sent', tmpl: 'ishur_invite', wave: '1', tok: TOK, at: new Date(ts).toISOString() };
  await putLog(env, key, rec, { expirationTtl: 400 * 86400 });   /* the Worker's one log writer */
  await putLog(env, `log:${P2}:${ts + 1}`, { dir: 'in', type: 'text', ch: 'guest', text: 'מגיעים', at: new Date(ts + 1).toISOString() });
  await d1Drain(env);
  let m = db.row('SELECT * FROM messages WHERE id = ?', `${P1}:${ts}`);
  assert.equal(m.phone, P1); assert.equal(m.direction, 'out'); assert.equal(m.kind, 'template'); assert.equal(m.line, 'guest'); assert.equal(m.body, rec.text);
  assert.equal(m.status, 'sent'); assert.equal(m.wa_id, 'wamid.M1'); assert.equal(m.tmpl, 'ishur_invite'); assert.equal(m.token, TOK); assert.equal(m.day, '2027-01-03');
  assert.deepEqual(JSON.parse(m.extra), { ok: true, wave: '1' });
  /* the status webhook rewrites the same key */
  await putLog(env, key, { ...rec, status: 'read' }); await putLog(env, key, { ...rec, status: 'read' });
  await d1Drain(env);
  m = db.row('SELECT * FROM messages WHERE id = ?', `${P1}:${ts}`);
  assert.equal(m.status, 'read'); assert.equal(db.row('SELECT COUNT(*) AS n FROM messages').n, 2);
  /* every live log key equals its row */
  for (const [k, v] of raw.m) if (k.startsWith('log:')) { const j = JSON.parse(v); const r = db.row('SELECT * FROM messages WHERE id = ?', k.slice(4)); assert.equal(r.body, j.text); assert.equal(r.status, j.status || null); assert.equal(r.direction, j.dir); assert.equal(r.deleted_at, null); }
  await env.RATE.delete(key); await d1Drain(env);
  m = db.row('SELECT * FROM messages WHERE id = ?', `${P1}:${ts}`);
  assert.ok(m.deleted_at); assert.equal(m.body, rec.text, 'a delete marks the row, it does not erase it');
  /* out-of-order: an older rewrite arriving late does not win */
  const late = statementFor({ p: 'log', k: key, v: JSON.stringify({ ...rec, status: 'sent' }), del: false, t: 5, exp: null });
  db.db.prepare(late.sql).run(...late.args);
  assert.ok(db.row('SELECT deleted_at FROM messages WHERE id = ?', `${P1}:${ts}`).deleted_at);
});
