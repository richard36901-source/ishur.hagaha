// node --test worker/test/ella-schedule.test.mjs — 06/12 Ella (9cc7f9ba) was stuck: reminders deadlocked, call rounds on/after the event day
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rem2DateError } from '../index.js';
import { buildDashboard } from '../dashboard.js';

const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const TOK = 'aaaa1111-2222-4333-8444-555566667777';

test('rem2 before the first reminder: its own reason; a passed first reminder does not block', () => {
  const o = { today: '2027-01-01', d1: '2026-12-27', d2: '2027-01-17', evDate: '2027-01-24' };
  assert.equal(rem2DateError('2027-01-11', o), 'rem2-before-rem1');
  assert.equal(rem2DateError('2027-01-11', { ...o, d2: '2027-01-06' }), '');
  assert.equal(rem2DateError('2027-01-11', { ...o, today: '2027-01-10', d2: '2026-12-30' }), '', 'a reminder already in the past');
});

test('send-date: an unpaid wave-3 day is ignored; moving the first reminder onto/after rem2 has its own reason', () => {
  assert.match(src, /3: extraOn \|\| spec\.n === 3 \? String\(ev\[41\]/);
  assert.match(src, /date >= r2\) return deny\(422, 'rem1-after-rem2'/);
});

test('call rounds never on the event day or after it', () => {
  const row = Array(47).fill(''); row[1] = TOK; row[6] = '2099-01-24'; row[31] = 'הכל כלול'; row[39] = '2098-12-27'; row[40] = '2099-01-17';
  const raw = { events: { values: [Array(47).fill('h'), row] }, guests: { values: [] } };
  const sends = buildDashboard(TOK, raw, 0, { rem2: '2099-01-20' }).sends;
  const calls = sends.filter(s => /^calls/.test(s.key));
  assert.ok(calls.length >= 1, JSON.stringify(sends.map(s => s.key)));
  for (const c of calls) assert.ok(c.date < '2099-01-24', c.key + ' ' + c.date);
  const sends2 = buildDashboard(TOK, raw, 0, { rem2: '2099-01-11' }).sends.filter(s => /^calls/.test(s.key));
  assert.equal(sends2.length, 3, 'all three fit when the sends end early');
  for (const c of sends2) assert.ok(new Date(c.date + 'T12:00:00Z').getUTCDay() < 5, 'Sun–Thu only: ' + c.date);
});
