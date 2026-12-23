/* 22/12/2026: one event's day-before message can start at a later hour (KV dbfrom:<token> = "HH:MM") */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayBeforeNotYet } from '../eventday.js';

test('waits before the hour, sends from the hour on', () => {
  assert.equal(dayBeforeNotYet('12:00', '09:00'), true);
  assert.equal(dayBeforeNotYet('12:00', '11:59'), true);
  assert.equal(dayBeforeNotYet('12:00', '12:00'), false);
  assert.equal(dayBeforeNotYet('12:00', '15:30'), false);
});
test('no value or a bad value never holds a send', () => {
  for (const v of [null, '', '12', '25:00', 'noon', '9:00']) assert.equal(dayBeforeNotYet(v, '09:00'), false, String(v));
  assert.equal(dayBeforeNotYet('12:00', ''), false);
});
test('the engine reads dbfrom before the day-before send', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /'dbfrom:' \+ token/);
  assert.match(src, /fileUp && !addrDay && !dbWait && dayBeforeAllowed\(today, date\)/);
});
