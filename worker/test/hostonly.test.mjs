// node --test worker/test/hostonly.test.mjs — 09/12/2026 hostess-only client: every uploaded guest counts as "מגיע"
import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmHostOnlyGuests, hostOnlyTokens, resetHostOnlyMemo } from '../hostonly.js';

const row = (tok, rsvp, len = 30) => { const r = new Array(len).fill(''); r[28] = tok; r[15] = rsvp; return r; };
test('only the hostess-only event, only guests with no answer; a hand-set answer stays', () => {
  const short = ['', 'id', 'n']; short[28] = 'H';   /* a sparse row: still has col 28 */
  const raw = { guests: { values: [row('H', ''), row('H', 'לא מגיע'), row('H', 'מתלבט'), row('X', ''), short] } };
  assert.equal(confirmHostOnlyGuests(raw, new Set(['H'])), 2);
  assert.deepEqual(raw.guests.values.map(g => g[15]), ['מגיע', 'לא מגיע', 'מתלבט', '', 'מגיע']);
  assert.equal(confirmHostOnlyGuests(raw, new Set(['H'])), 0, 'a second pass changes nothing');
  assert.equal(confirmHostOnlyGuests(raw, new Set()), 0); assert.equal(confirmHostOnlyGuests(null, new Set(['H'])), 0);
});
test('the token list comes from KV and is kept for a minute', async () => {
  resetHostOnlyMemo(); let calls = 0;
  const env = { RATE: { list: async ({ prefix }) => { calls++; assert.equal(prefix, 'hostonly:'); return { keys: [{ name: 'hostonly:abc' }] }; } } };
  assert.deepEqual([...(await hostOnlyTokens(env, 1e6))], ['abc']);
  await hostOnlyTokens(env, 1e6 + 30000); assert.equal(calls, 1);
  await hostOnlyTokens(env, 1e6 + 61000); assert.equal(calls, 2);
});
