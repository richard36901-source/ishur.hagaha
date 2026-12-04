// node --test worker/test/kv-prefix-fast.test.mjs — 04/12 the two quick prefix readers agree with kvPrefix
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kvPrefix, kvPrefixKeys, kvPrefixPar } from '../lib.js';

function kv(seed) {
  const m = new Map(Object.entries(seed)); let gets = 0;
  return { m, gets: () => gets, get: async k => { gets++; return m.has(k) ? m.get(k) : null; },
    list: async ({ prefix, cursor, limit }) => {
      const all = [...m.keys()].filter(k => k.startsWith(prefix)).sort(), from = Number(cursor || 0), page = all.slice(from, from + Math.min(limit, 70));
      return { keys: page.map(name => ({ name })), list_complete: from + page.length >= all.length, cursor: String(from + page.length) };
    } };
}
test('names only reads no values; the parallel reader returns exactly what kvPrefix returns, across pages', async () => {
  const seed = { 'other:1': 'x' }; for (let i = 0; i < 173; i++) seed['shsent:s1:9725' + String(i).padStart(8, '0')] = JSON.stringify({ i });
  const env = { RATE: kv(seed) };
  const names = await kvPrefixKeys(env, 'shsent:s1:');
  assert.equal(names.length, 173); assert.equal(env.RATE.gets(), 0); assert.ok(names.every(n => /^9725\d{8}$/.test(n)));
  assert.deepEqual(await kvPrefixPar(env, 'shsent:s1:'), await kvPrefix(env, 'shsent:s1:'));
  assert.deepEqual(await kvPrefixKeys(env, 'none:'), []); assert.deepEqual(await kvPrefixPar({}, 'x:'), {});
});
