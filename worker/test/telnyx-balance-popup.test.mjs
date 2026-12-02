/* 02/12 (Richard): the Telnyx balance ran out at 10:50 and nobody was told. A low balance must become a red
   "needs you" problem with popup + a link, and a healthy balance must not. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { todayStatus, TELNYX_PAY_URL } from '../ops-plan.js';
import { telnyxBalanceState } from '../index.js';

const ctx = (telnyx) => ({ rt: null, call_rounds: null, now: Date.parse('2026-12-02T10:00:00Z'), today: '2026-12-02', telnyx });

test('empty balance → popup problem that needs Richard, with the link', () => {
  const st = todayStatus([], ctx(telnyxBalanceState(-0.11)));
  const p = st.problems.find(x => x.code === 'telnyx_balance');
  assert.ok(p, 'problem exists');
  assert.equal(p.needs_you, true); assert.equal(p.popup, true); assert.equal(p.fix_url, TELNYX_PAY_URL);
  assert.match(p.title_he, /היתרה נגמרה/); assert.match(p.title_he, /-0\.11/);
  assert.equal(st.all_ok, false);
});
test('low but positive balance → popup with the "low" wording', () => {
  const p = todayStatus([], ctx(telnyxBalanceState(2.5))).problems.find(x => x.code === 'telnyx_balance');
  assert.ok(p); assert.match(p.title_he, /יתרה נמוכה/);
});
test('healthy balance or no reading → no problem', () => {
  assert.equal(todayStatus([], ctx(telnyxBalanceState(49.89))).problems.some(x => x.code === 'telnyx_balance'), false);
  assert.equal(todayStatus([], ctx(null)).problems.some(x => x.code === 'telnyx_balance'), false);
});
test('state thresholds', () => {
  assert.deepEqual([telnyxBalanceState(0).empty, telnyxBalanceState(0).low, telnyxBalanceState(3).low, telnyxBalanceState(2.99).low], [true, true, false, true]);
});
