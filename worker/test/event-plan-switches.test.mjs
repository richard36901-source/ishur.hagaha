/* 15/12 Richard (איה, בסיס): the first reminder becomes a call round, the second reminder becomes the day-after thank-you —
   for ONE event. remoff / rem2off / todaon are per-event switches; every other event keeps its plan's rows. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDashboard } from '../dashboard.js';

function sends(sent, { reminder = '2099-01-10' } = {}) {
  const ev = Array(45).fill(''); ev[1] = 'TOKX'; ev[6] = '2099-01-20'; ev[31] = 'בסיס'; ev[39] = '2099-01-05'; ev[40] = reminder;
  const g = Array(35).fill(''); g[1] = 'c'; g[2] = 'G1'; g[3] = 'a'; g[4] = '972501234561'; g[28] = 'TOKX';
  return buildDashboard('TOKX', { events: { values: [Array(45).fill('h'), ev] }, guests: { values: [Array(35).fill('h'), g] } }, 0, sent).sends;
}
const keys = s => s.map(x => x.key);

test('a בסיס event without the switches is unchanged: reminders, no thank-you, no calls', () => {
  const k = keys(sends({}));
  assert.ok(k.includes('invite') && k.includes('reminder') && k.includes('reminder2'));
  assert.ok(!k.includes('day_after'), 'no thank-you on בסיס');
  assert.ok(!k.some(x => /^calls/.test(x)), 'no call round on בסיס');
});

test('the three switches + a granted call round: invitation, calls the next day, address reminder, thank-you', () => {
  const s = sends({ remOff: true, rem2Off: true, todaOn: true, callsAddon: true });
  const k = keys(s);
  assert.ok(!k.includes('reminder') && !k.includes('reminder2'), 'no reminder rows: ' + k.join(','));
  assert.ok(k.includes('invite') && k.includes('event_day') && k.includes('day_after'), k.join(','));
  const calls = s.find(x => /^calls/.test(x.key));
  assert.ok(calls, 'the call round has a row: ' + k.join(','));
  assert.equal(calls.date, '2099-01-06', 'the morning after the invitation, not after the switched-off reminder');
  assert.equal(s.find(x => x.key === 'day_after').date, '2099-01-21');
});

test('remoff alone hides only the first reminder; a reminder that already went out stays on the board', () => {
  assert.ok(!keys(sends({ remOff: true })).includes('reminder'));
  assert.ok(keys(sends({ remOff: true })).includes('reminder2'));
  assert.ok(keys(sends({ remOff: true, 2: '2099-01-10' })).includes('reminder'));
});

test('todaon alone adds only the thank-you', () => {
  const k = keys(sends({ todaOn: true }));
  assert.ok(k.includes('day_after') && k.includes('reminder') && k.includes('reminder2'));
});

test('the engine and the routes honour the switches', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /const EVENT_FLAGS = \[[^\]]*'remoff', 'rem2off', 'todaon'\]/);
  assert.match(src, /const waveDay = w => w\.kv \? rem2Day : \(w\.key === 2 && remOff\) \? ''/, 'wave 2 has no day when remoff is set');
  assert.match(src, /const lastSend = WAVES\.map\(waveDay\)/, 'the call round follows the last send that is really planned');
  assert.match(src, /spec\.n === 2 && env\.RATE && await env\.RATE\.get\('remoff:' \+ token\)\) return deny\(409, 'rem-off'/);
  assert.match(src, /else if \(!promoWait && env\.RATE && await env\.RATE\.get\('todaon:' \+ token\)\.catch\(\(\) => null\)\) todaGo = true;/);
  assert.match(src, /if \(todaGo && !\(env\.RATE && await env\.RATE\.get\('toda:' \+ token\)\)\)/);
  assert.match(src, /const autoDay = String\(b\.when == null \? '' : b\.when\)\.trim\(\) === 'auto';/);
});
