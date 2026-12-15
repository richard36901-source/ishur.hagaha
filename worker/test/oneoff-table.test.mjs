/* 15/12/2026: the 'table' one-off (short table-number follow-up) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateJob, runJob, PER_TICK } from '../oneoff.js';
const T = '07239a62-68ec-4e5d-9e61-156c02113f73';
test('table is a valid kind, per_tick is clamped', () => {
  assert.equal(validateJob({ kind: 'table', token: T }).job.kind, 'table');
  assert.equal(validateJob({ kind: 'table', token: T }).job.per_tick, PER_TICK);
  assert.equal(validateJob({ kind: 'table', token: T, per_tick: 500 }).job.per_tick, 60);
});
test('a guest without a table is skipped for good, one with a table is sent, never before the hour', async () => {
  const sent = [];
  const deps = { now: () => Date.parse('2026-12-15T15:00:00Z'), shabbatHold: () => false, expandItems: async () => ['a', 'b', 'c'],
    sendItem: async (e, j, it) => { if (it === 'b') return { ok: false, skip: true, error: 'no-table' }; sent.push(it); return { ok: true }; } };
  const early = await runJob({}, { kind: 'table', token: T, at: '2026-12-15T15:00:01Z', items: [], results: {}, status: 'pending' }, deps);
  assert.equal(early.status, 'pending'); assert.deepEqual(sent, []);
  const j = await runJob({}, { kind: 'table', token: T, at: '2026-12-15T15:00:00Z', items: [], results: {}, status: 'pending', per_tick: 50 }, deps);
  assert.deepEqual(sent, ['a', 'c']); assert.equal(j.results.b.skip, true); assert.equal(j.status, 'done');
});
test('the sender refuses a guest with no table, marks once, and respects the two-hour cutoff', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function sendTableFollowup'), src.indexOf('export async function sendConfirmedReminder'));
  assert.match(fn, /if \(!table\) return \{ ok: false, skip: true, error: 'no-table' \}/);
  assert.match(fn, /!== 'מגיע'\) return \{ ok: false, skip: true/);
  assert.match(fn, /pastEventDayCutoff\(ev\[36\], ilTime\(\)\)/);
  assert.match(fn, /s5h:/);
  assert.ok(fn.indexOf("error: 'no-table'") < fn.indexOf('sendTemplate('));
});
