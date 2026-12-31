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
/* 31/12 Richard: no status on the board for a hostess-only guest, unless the guest has an answer of its own */
test('board: a guest confirmed by the rule carries auto; a guest with its own answer does not', async () => {
  const { buildDashboard } = await import('../dashboard.js');
  const T = 'aaaaaaaa-0000-4000-8000-00000000h001';
  const mk = (id, rsvp) => { const r = new Array(31).fill(''); r[2] = id; r[3] = 'אורח בדיקה ' + id; r[28] = T; r[15] = rsvp; r[30] = '4'; return r; };
  const ev = new Array(40).fill(''); ev[1] = T;
  const raw = { events: { values: [ev] }, guests: { values: [mk('G1', ''), mk('G2', 'מגיע'), mk('G3', 'מתלבט')] } };
  confirmHostOnlyGuests(raw, new Set([T]));
  const d = buildDashboard(T, raw, 0, {});
  const by = Object.fromEntries(d.guests.map(g => [g.id, g]));
  assert.equal(by.G1.status, 'confirmed'); assert.equal(by.G1.auto, true);
  assert.equal(by.G2.status, 'confirmed'); assert.equal(by.G2.auto, undefined);
  assert.equal(by.G3.auto, undefined);
  confirmHostOnlyGuests(raw, new Set([T]));
  assert.equal(buildDashboard(T, raw, 0, {}).guests.find(g => g.id === 'G1').auto, true, 'kept on a second read of the same snapshot');
});
