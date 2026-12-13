/* 13/12 Richard (מורן אדיבי): the second reminder taken off one event — no row on the board. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboard } from '../dashboard.js';

function rows(sent) {
  const ev = Array(45).fill(''); ev[1] = 'TOKX'; ev[6] = '2099-01-20'; ev[31] = 'בסיס'; ev[39] = '2099-01-05'; ev[40] = '2099-01-10';
  const g = Array(35).fill(''); g[1] = 'c'; g[2] = 'G1'; g[3] = 'a'; g[4] = '972501234561'; g[28] = 'TOKX';
  return buildDashboard('TOKX', { events: { values: [Array(45).fill('h'), ev] }, guests: { values: [Array(35).fill('h'), g] } }, 0, sent).sends.map(s => s.key);
}
test('the second reminder shows by default (with a day or waiting for one) and not at all when it is off', () => {
  assert.ok(rows({ rem2: '2099-01-15' }).includes('reminder2'));
  assert.ok(rows({}).includes('reminder2'));
  assert.ok(!rows({ rem2Off: true }).includes('reminder2'));
  assert.ok(!rows({ rem2Off: true, rem2: '2099-01-15' }).includes('reminder2'));
  assert.ok(rows({ rem2Off: true }).includes('reminder'), 'the first reminder stays');
});
