/* 16/12/2026 — Kahlon: six guests shared G-279b82f8-162, so five guests' answers were written to the first one's row. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reidPlan, dupGuestIds } from '../parse.js';
const idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const T = 'aaaaaaaa-0000-4000-8000-000000000001', O = 'bbbbbbbb-0000-4000-8000-000000000002';

test('rows that repeat an id get a fresh one, the first row keeps it, other events are not touched', () => {
  const ids = [['מזהה'], ['G-aaaaaaaa-1'], ['G-aaaaaaaa-162'], ['G-bbbbbbbb-162'], ['G-aaaaaaaa-162'], ['G-aaaaaaaa-162'], ['G-aaaaaaaa-L3'], ['G-aaaaaaaa-L3'], ['G-bbbbbbbb-162']];
  const toks = [['טוקן'], [T], [T], [O], [T], [T], [T], [T], [O]];
  const plan = reidPlan(ids, toks, T);
  assert.deepEqual(plan, [{ row: 5, from: 'G-aaaaaaaa-162', to: 'G-aaaaaaaa-163' }, { row: 6, from: 'G-aaaaaaaa-162', to: 'G-aaaaaaaa-164' }, { row: 8, from: 'G-aaaaaaaa-L3', to: 'G-aaaaaaaa-L4' }]);
  const after = ids.map(r => r[0]); plan.forEach(x => { after[x.row - 1] = x.to; });
  const mine = after.filter((_, i) => toks[i][0] === T);
  assert.equal(new Set(mine).size, mine.length);
});
test('an event with no repeated id has an empty plan', () => {
  assert.deepEqual(reidPlan([['G-aaaaaaaa-1'], ['G-aaaaaaaa-2']], [[T], [T]], T), []);
});
test('every place that issues a guest id takes the number through the KV counter', () => {
  assert.equal((idx.match(/await claimGuestSeq\(env, /g) || []).length, 4);
  assert.match(idx, /if \(last >= n\) n = last \+ 1;/);
  assert.doesNotMatch(idx, /row\[2\] = newGuestId\(\);/);
  assert.match(idx, /b\.action === 'reid-guests'/);
});
test('the daily engine looks for an id two rows of one event hold, and says so once a day', () => {
  const row = (id, tok) => { const r = new Array(29).fill(''); r[2] = id; r[28] = tok; return r; };
  assert.deepEqual(dupGuestIds([row('G-a-1', T), row('G-a-1', T), row('G-a-1', T), row('G-a-1', O), row('G-a-2', T)]), { [T]: ['G-a-1'] });
  assert.deepEqual(dupGuestIds([row('G-a-1', T), row('G-a-1', O)]), {});
  assert.match(idx, /const dup = dupGuestIds\(\(raw\.guests && raw\.guests\.values\) \|\| \[\]\);/);
  assert.match(idx, /key: 'dup_guest_id', sev: 'P1'/);
});
