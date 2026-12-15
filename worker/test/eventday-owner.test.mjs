/* 15/12: one path owns each guest on the event day, so the blast and the table stage never both send. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventDayOwner } from '../eventday.js';

test('a confirmed guest with a table belongs to the table stage, with or without a blast job', () => {
  assert.equal(eventDayOwner({ hasJob: true, table: '7', confirmed: true }), 'table');
  assert.equal(eventDayOwner({ hasJob: false, table: '7', confirmed: true }), 'table');
});
test('a guest without a table belongs to the blast while a blast job exists', () => {
  assert.equal(eventDayOwner({ hasJob: true, table: '', confirmed: true }), 'blast');
  assert.equal(eventDayOwner({ hasJob: true, table: ' ', confirmed: true }), 'blast');
});
test('a guest who did not confirm is never left to the table stage (it sends only to confirmed guests)', () => {
  assert.equal(eventDayOwner({ hasJob: true, table: '7', confirmed: false }), 'blast');
});
test('with no blast job the table stage keeps everyone, as before', () => {
  assert.equal(eventDayOwner({ hasJob: false, table: '', confirmed: true }), 'table');
});
test('every guest has exactly one owner', () => {
  for (const hasJob of [true, false]) for (const table of ['', '3']) for (const confirmed of [true, false]) {
    const o = eventDayOwner({ hasJob, table, confirmed });
    assert.ok(o === 'blast' || o === 'table');
  }
});
test('both send loops ask the owner before they send', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /eventDayOwner\(\{ hasJob: true, table: p\.table, confirmed: p\.confirmed \}\) !== 'blast'/);
  assert.match(src, /eventDayOwner\(\{ hasJob: !!edJob, table, confirmed: true \}\) !== 'table'/);
});
