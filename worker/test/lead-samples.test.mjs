/* 06/12 Richard: "שליחת הקלטות" — fixed sample recordings of Shir to a lead, only inside the 24h window */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleLeadSamples } from '../lead-samples.js';
const kv = (o) => ({ get: async (k) => (k in o ? o[k] : null), put: async () => {} });
const d = { isAdmin: (e, k) => k === 'k', okJson: (b) => b, deny: (s, e) => ({ denied: s, e }) };
const req = (b) => ({ json: async () => b });
test('no samples chosen: nothing is sent', async () => {
  const r = await handleLeadSamples(req({ admin_key: 'k', send: 1, phone: '0521234567' }), { RATE: kv({}) }, '', d);
  assert.equal(r.error, 'no-samples');
});
test('window closed: nothing is sent', async () => {
  const env = { RATE: kv({ 'cfg:sample_calls': JSON.stringify([{ key: 'samples/1.mp3' }]), 'conv:972521234567': JSON.stringify({ last_in_ts: Date.now() - 30 * 3600e3 }) }) };
  const r = await handleLeadSamples(req({ admin_key: 'k', send: 1, phone: '0521234567' }), env, '', d);
  assert.equal(r.error, 'window-closed');
});
test('a wrong key is refused', async () => {
  const r = await handleLeadSamples(req({ admin_key: 'x', send: 1 }), { RATE: kv({}) }, '', d);
  assert.equal(r.denied, 403);
});
test('the list only keeps mp3 files under samples/', async () => {
  const r = await handleLeadSamples(req({ admin_key: 'k' }), { RATE: kv({ 'cfg:sample_calls': JSON.stringify([{ key: 'samples/a.mp3', label: 'מגיע' }, { key: '../x.wav' }]) }) }, '', d);
  assert.deepEqual(r.samples, [{ key: 'samples/a.mp3', label: 'מגיע' }]);
});
