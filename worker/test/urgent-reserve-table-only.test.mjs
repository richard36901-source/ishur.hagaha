/* 01/12/2026: a table-only event (edextra.table_only) reserved the whole send tick for event-day messages it never
   sends (guests without a table), so every wave of every event stood still for a day. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('urgentGuestSends skips table-less guests of a table-only event', () => {
  const src = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('async function urgentGuestSends'), src.indexOf('async function releaseTimedHolds'));
  assert.match(fn, /const tableOnly = date === today && !!\(await edExtraOf\(env, token\)\)\.table_only;/);
  assert.match(fn, /if \(tableOnly && !String\(g\[30\] \|\| ''\)\.trim\(\)\) continue;/);
  assert.ok(fn.indexOf('if (tableOnly') < fn.indexOf('n++'), 'the skip comes before the count');
});
