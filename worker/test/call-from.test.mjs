/* 16/12/2026 Richard: one event's calls start at a later hour on one day (callfrom:<token> = {day, hour}). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { callFromOk } from '../index.js';

test('no record, or a record that cannot be read: the call is never held', () => {
  assert.equal(callFromOk(null, '2026-12-17', 9), true);
  assert.equal(callFromOk('{bad', '2026-12-17', 9), true);
  assert.equal(callFromOk('{"day":"2026-12-17"}', '2026-12-17', 9), true);
  assert.equal(callFromOk('{"day":"2026-12-17","hour":99}', '2026-12-17', 9), true);
});
test('on the day: held before the hour, free from the hour on', () => {
  const r = JSON.stringify({ day: '2026-12-17', hour: 13 });
  assert.deepEqual([10, 12, 13, 14, 19].map(h => callFromOk(r, '2026-12-17', h)), [false, false, true, true, true]);
});
test('another day is untouched', () => {
  const r = JSON.stringify({ day: '2026-12-17', hour: 13 });
  assert.equal(callFromOk(r, '2026-12-16', 10), true);
  assert.equal(callFromOk(r, '2026-12-18', 10), true);
});
test('wiring: the dispatcher filters its queue by the record, and the admin route writes it within call hours only', () => {
  const idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(idx, /queue = queue\.filter\(g => callFromOk\(froms\[g\.token\], dNow, hNow\)\)/);
  assert.match(idx, /Number\.isInteger\(hour\) && hour >= 10 && hour <= 19/);
  /* the last look before each call reads the key itself, and `force` does not lift it */
  assert.match(idx, /if \(env\.RATE && !callFromOk\(await env\.RATE\.get\('callfrom:' \+ g\.token\)\.catch\(\(\) => null\), ilDate\(\), ilHourNow\(\)\)\) \{ blocked\+\+; continue; \}/);
  assert.match(idx, /callFromOk\(await env\.RATE\.get\('callfrom:' \+ target\.token\)/);
});
