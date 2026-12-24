/* 24/12 Richard: a call round paid for an event that is today or tomorrow opens at once, for guests with no final answer. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { paidRoundPlan } from '../index.js';
const TOK = 'aaaaaaaa-0000-4000-8000-000000000001';
const ev = d => { const r = []; r[1] = TOK; r[6] = d; return r; };
const g = (id, rsvp, tok = TOK) => { const r = []; r[2] = id; r[15] = rsvp; r[28] = tok; return r; };
const guests = [g('g1', ''), g('g2', 'מגיע'), g('g3', 'לא מגיע'), g('g4', 'אולי'), g('g5', '', 'other')];
test('event today: every guest without a final answer, only of this event', () => {
  assert.deepEqual(paidRoundPlan([ev('2026-12-24')], guests, TOK, '2026-12-24', '2026-12-25'), { now: true, ids: ['g1', 'g4'] });
});
test('event tomorrow: the same', () => { assert.equal(paidRoundPlan([ev('2026-12-25')], guests, TOK, '2026-12-24', '2026-12-25').now, true); });
test('event further away, or passed, or unknown: the engine keeps its own day', () => {
  for (const d of ['2026-12-26', '2026-12-23', '']) assert.equal(paidRoundPlan([ev(d)], guests, TOK, '2026-12-24', '2026-12-25').now, false);
  assert.equal(paidRoundPlan([], guests, TOK, '2026-12-24', '2026-12-25').now, false);
});
test('the payment of a calls add-on calls it', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /if \(addon\.kind === 'calls'\) \{ try \{ await paidRoundNow\(env, token\); \}/);
});
