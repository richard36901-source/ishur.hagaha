/* 13/12: the check-in marks the board shows (arrivals.js) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrivedView, arrivedRecentAdd, ARR_RECENT_MS } from '../arrivals.js';
import { kvPrefix } from '../lib.js';

test('marks listed by guest id are counted', () => {
  const v = arrivedView({ 'G-1': '2', 'G-2': '1', 'G-3': '0' }, {});
  assert.deepEqual(v.byId, { 'G-1': 2, 'G-2': 1 }); assert.equal(v.total, 3); assert.equal(v.people, 2);
});
test('a mark of the last minutes shows before list() knows it, and a fresh 0 hides a listed mark', () => {
  const now = 1e12;
  const v = arrivedView({ 'G-1': '2' }, { 'G-2': { n: 4, at: now - 1000 }, 'G-1': { n: 0, at: now - 500 }, 'G-9': { n: 3, at: now - ARR_RECENT_MS - 1 } }, now);
  assert.deepEqual(v.byId, { 'G-2': 4 }); assert.equal(v.total, 4);
});
test('the recent record keeps the new mark and drops old ones', () => {
  const now = 1e12;
  assert.deepEqual(arrivedRecentAdd({ a: { n: 1, at: now - ARR_RECENT_MS - 5 }, b: { n: 2, at: now - 10 } }, 'c', '3', now), { b: { n: 2, at: now - 10 }, c: { n: 3, at: now } });
});
test('the board reads the marks the way kvPrefix returns them (by guest id, not by the full key)', async () => {
  const store = { 'arrived:TOK:G-1': '2' };
  const env = { RATE: { list: async ({ prefix }) => ({ keys: Object.keys(store).filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }), get: async k => store[k] } };
  const v = arrivedView(await kvPrefix(env, 'arrived:TOK:'), {});
  assert.equal(v.byId['G-1'], 2);
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.ok(!/arr\[`arrived:/.test(src), 'no lookup by the full key');
  assert.ok(/arrivedRecentPut\(env, tok, gid, n\)/.test(src));
});
