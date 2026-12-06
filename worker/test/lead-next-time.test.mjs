/* 06/12 Richard: "מתי לחייג" carries a time like monday. Ours is Israel time, monday keeps UTC. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextToMonday, nextFromMonday, fieldsToColumns, MCOL } from '../leads-sync.js';
test('date only stays a date', () => { assert.deepEqual(nextToMonday('2026-12-07'), { date: '2026-12-07' }); assert.equal(nextFromMonday({ date: '2026-12-07' }, ''), '2026-12-07'); });
test('winter time: 10:00 Israel = 08:00 UTC, and back', () => {
  assert.deepEqual(nextToMonday('2026-12-07T10:00'), { date: '2026-12-07', time: '08:00:00' });
  assert.equal(nextFromMonday({ date: '2026-12-07', time: '08:00:00' }, ''), '2026-12-07T10:00');
});
test('summer time and a day change: 01:30 Israel on 1 Jul = 22:30 UTC the day before', () => {
  assert.deepEqual(nextToMonday('2027-07-01T01:30'), { date: '2027-06-30', time: '22:30:00' });
  assert.equal(nextFromMonday({ date: '2027-06-30', time: '22:30:00' }, ''), '2027-07-01T01:30');
});
test('the column value monday gets', () => { assert.deepEqual(fieldsToColumns({ next: '2026-12-07T10:00' })[MCOL.next], { date: '2026-12-07', time: '08:00:00' }); });
