import test from 'node:test';
import assert from 'node:assert/strict';
import { shabbatHold } from '../index.js';
const il = s => Date.parse(s + '+02:00');
test('28/11 shabbat hold: Fri 14:00 → Sun 06:00 Israel time, motzash included', () => {
  assert.equal(shabbatHold(il('2026-11-27T13:59:00')), false);
  assert.equal(shabbatHold(il('2026-11-27T14:00:00')), true);
  assert.equal(shabbatHold(il('2026-11-28T12:00:00')), true);
  assert.equal(shabbatHold(il('2026-11-28T19:14:00')), true, 'motzash');
  assert.equal(shabbatHold(il('2026-11-29T05:59:00')), true);
  assert.equal(shabbatHold(il('2026-11-29T09:00:00')), false);
  assert.equal(shabbatHold(il('2026-12-01T20:00:00')), false);
});
