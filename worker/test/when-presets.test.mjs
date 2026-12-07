// 07/12/2026 "מתי לחייג" presets (assets/when-presets.js): pure date math in Israel time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const ctx = { window: {}, Intl, Date, Math };
vm.runInNewContext(fs.readFileSync(new URL('../../assets/when-presets.js', import.meta.url), 'utf8'), ctx);
const P = ctx.window.IshurWhen.preset;
const il = s => new Date(s + '+02:00');   /* December: Israel = UTC+2 */

test('today: before 10 → 10:00; in the day → next half hour; exactly on a half hour stays; up to 20:00', () => {
  assert.equal(P('today', il('2026-12-07T08:15')), '2026-12-07T10:00');   // Monday
  assert.equal(P('today', il('2026-12-07T10:01')), '2026-12-07T10:30');
  assert.equal(P('today', il('2026-12-07T13:30')), '2026-12-07T13:30');
  assert.equal(P('today', il('2026-12-10T19:40')), '2026-12-10T20:00');   // Thursday 19:40
});
test('today after 20:00 → next allowed day; Thursday night → Sunday; Friday/Saturday → Sunday', () => {
  assert.equal(P('today', il('2026-12-07T20:01')), '2026-12-08T10:00');
  assert.equal(P('today', il('2026-12-10T20:01')), '2026-12-13T10:00');   // Thu 20:01 → Sun
  assert.equal(P('today', il('2026-12-11T09:00')), '2026-12-13T10:00');   // Fri
  assert.equal(P('today', il('2026-12-12T15:00')), '2026-12-13T10:00');   // Sat
});
test('tomorrow / week / month / two months at 10:00, weekend → Sunday, month end clamps', () => {
  assert.equal(P('tomorrow', il('2026-12-10T12:00')), '2026-12-13T10:00');   // Thu → Fri → Sun
  assert.equal(P('tomorrow', il('2026-12-07T23:30')), '2026-12-08T10:00');
  assert.equal(P('week', il('2026-12-07T12:00')), '2026-12-14T10:00');
  assert.equal(P('week', il('2026-12-04T12:00')), '2026-12-13T10:00');      // Fri +7 = Fri → Sun
  assert.equal(P('month', il('2027-01-31T12:00')), '2027-02-28T10:00');     // Sunday Feb 28 2027
  assert.equal(P('month2', il('2026-12-31T12:00')), '2027-02-28T10:00');
  assert.equal(P('month', il('2026-10-31T12:00')), '2026-11-30T10:00');     // Mon
});
test('Israel time, not UTC: 23:30 in Israel is already the next day', () => {
  assert.equal(P('today', new Date('2026-12-07T22:30:00Z')), '2026-12-08T10:00');   // 00:30 Tuesday in Israel → Tuesday 10:00
});
