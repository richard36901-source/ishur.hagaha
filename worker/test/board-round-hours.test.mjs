/* 13/12 Richard's rule for call-round rows: a day to come = מתוזמן; today between 10:00 and the end of the calling
   hours = בתהליך; finished = בוצע. (אליה: round 3 of tomorrow read "בתהליך" because one guest already had three calls.) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboard } from '../dashboard.js';

function board(t, utc, tries) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(utc) });
  const day = n => new Date(Date.parse('2026-12-13T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const ev = Array(45).fill(''); ev[1] = 'TOKR'; ev[6] = day(4); ev[31] = 'הכל כלול'; ev[39] = day(-16); ev[40] = day(-4);
  const guests = tries.map((n, i) => { const g = Array(35).fill(''); g[1] = 'c'; g[2] = 'G' + i; g[3] = 'a'; g[4] = '97250123456' + i; g[28] = 'TOKR'; g[29] = String(n); g[21] = 'נדרשת שיחה'; return g; });
  const d = buildDashboard('TOKR', { events: { values: [Array(45).fill('h'), ev] }, guests: { values: [Array(35).fill('h'), ...guests] } }, 0, { callDate: day(-3), callRoundDays: { 2: day(0), 3: day(1) } });
  return { rows: d.sends.filter(s => /^calls/.test(s.key)), day };
}
test('round 2 is today, round 3 tomorrow, one guest already has three calls: 11:00 → done / running / scheduled on its own day', (t) => {
  const { rows, day } = board(t, '2026-12-13T09:00:00Z', [3, 1, 1, 1, 1]);
  assert.deepEqual(rows.map(r => [r.key, r.status, r.date]), [['calls', 'sent', day(-3)], ['calls_r2', 'running', day(0)], ['calls_r3', 'scheduled', day(1)]]);
});
test('the same board at 08:00: today\'s round is still scheduled; at 22:00 it is done', (t) => {
  const a = board(t, '2026-12-13T06:00:00Z', [3, 1, 1, 1, 1]);
  assert.equal(a.rows[1].status, 'scheduled'); assert.equal(a.rows[2].status, 'scheduled');
  t.mock.timers.reset();
  const b = board(t, '2026-12-13T20:00:00Z', [3, 2, 2, 1, 1]);
  assert.equal(b.rows[1].status, 'sent'); assert.equal(b.rows[2].status, 'scheduled'); assert.equal(b.rows[2].date, b.day(1));
});
