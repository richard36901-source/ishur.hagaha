// node --test worker/test/addon-owes.test.mjs — 02/12: a bought call round still owes a call to a guest at the tries cap
import test from 'node:test';
import assert from 'node:assert/strict';
import { addonOwesDial, addonUnserved, ilDayOf } from '../send-plan.js';
import { realDial, carrierRefused, roundCards } from '../ops-calls.js';

const ADDON = JSON.stringify({ ref: '538364281', at: '2026-12-01T05:51:16.642Z', sum: '50' });
const base = { tries: 2, cap: 2, dialedDay: '2026-11-25', served: false, eventDate: '2026-12-03', today: '2026-12-01' };

test('zagori: at the cap, last dialled before the purchase → the bought round rings them', () => {
  assert.equal(ilDayOf('2026-12-01T05:51:16.642Z'), '2026-12-01');
  assert.equal(addonOwesDial(ADDON, base), true);
  assert.equal(addonOwesDial(ADDON, { ...base, dialedDay: '' }), true);
});
test('not owed: already rung by the round, dialled since the purchase, under the cap, on the event day, or no add-on', () => {
  assert.equal(addonOwesDial(ADDON, { ...base, served: true }), false);
  assert.equal(addonOwesDial(ADDON, { ...base, dialedDay: '2026-12-01' }), false);
  assert.equal(addonOwesDial(ADDON, { ...base, tries: 1 }), false);
  assert.equal(addonOwesDial(ADDON, { ...base, today: '2026-12-03' }), false);
  assert.equal(addonOwesDial(null, base), false);
});
test('watchdog rule: unserved two hours after the purchase, served by a real call after it', () => {
  const now = Date.parse('2026-12-01T09:30:00Z');
  assert.equal(addonUnserved(ADDON, { realAt: '', now, today: '2026-12-01', eventDate: '2026-12-03' }), true);
  assert.equal(addonUnserved(ADDON, { realAt: '2026-12-01T08:10:00Z', now, today: '2026-12-01', eventDate: '2026-12-03' }), false);
  assert.equal(addonUnserved(ADDON, { realAt: '', now: Date.parse('2026-12-01T06:30:00Z'), today: '2026-12-01', eventDate: '2026-12-03' }), false);
  assert.equal(addonUnserved(JSON.stringify({ at: '2026-12-01T05:51:16Z', start: '2026-12-05' }), { realAt: '', now, today: '2026-12-01', eventDate: '2026-12-08' }), false);
});
test('a dial the carrier refused and a QA note are not dials (the 672 card)', () => {
  assert.equal(carrierRefused({ disconnection: 'telephony_provider_permission_denied' }), true);
  assert.equal(realDial({ agent: 'שיר', disconnection: 'telephony_provider_permission_denied' }), false);
  assert.equal(realDial({ agent: 'בקרה', disconnection: '' }), false);
  assert.equal(realDial({ agent: 'שיר', disconnection: 'dial_no_answer' }), true);
  const T = 'aaaaaaaa-0000-4000-8000-000000000001';
  const row = (o) => ({ kind: 'guest', token: T, event: 'א', agent: 'שיר', duration_s: 0, outcome: 'no_answer', disconnection: 'dial_no_answer', cost: { total: 0 }, ...o });
  const cards = roundCards({ today: '2026-12-02', todayRows: [row({}), row({ duration_s: 30, outcome: 'coming', disconnection: 'agent_hangup' }), row({ disconnection: 'telephony_provider_permission_denied' }), row({ agent: 'בקרה', disconnection: '' })] });
  const c = cards.find(x => x.token === T);
  assert.equal(c.dialed_today, 2); assert.equal(c.answered_today, 1); assert.equal(c.refused_today, 1);
});
