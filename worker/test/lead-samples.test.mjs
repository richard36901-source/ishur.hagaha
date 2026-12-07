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
  /* 07/12: a send now names the recordings ticked in the picker */
  const r = await handleLeadSamples(req({ admin_key: 'k', send: 1, phone: '0521234567', keys: ['samples/1.mp3'] }), env, '', d);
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

/* 07/12 Richard: a picker — only the ticked recordings go, each must be on the list, nothing ticked is refused */
const LIST = JSON.stringify([{ key: 'samples/a.mp3', label: 'א' }, { key: 'samples/b.mp3', label: 'ב' }, { key: 'samples/c.mp3', label: 'ג' }]);
const openEnv = (graph) => ({ RATE: kv({ 'cfg:sample_calls': LIST, 'conv:972521234567': JSON.stringify({ last_in_ts: Date.now() - 3600e3 }) }),
  WA_TOKEN_CLIENT: 't', WA_TOKEN: 't', WA_PHONE_ID_CLIENT: 'N', AUDIT_R2: { get: async k => ({ arrayBuffer: async () => new TextEncoder().encode(k).buffer }) } });
test('nothing ticked → 400, an unknown key → 400, and nothing is sent', async () => {
  const sent = [];
  const dd = { ...d, fetch: async (u) => { sent.push(u); return new Response('{}'); } };
  assert.equal((await handleLeadSamples(req({ admin_key: 'k', send: 1, phone: '0521234567', keys: [] }), openEnv(), '', dd)).denied, 400);
  assert.equal((await handleLeadSamples(req({ admin_key: 'k', send: 1, phone: '0521234567' }), openEnv(), '', dd)).denied, 400);
  const bad = await handleLeadSamples(req({ admin_key: 'k', send: 1, phone: '0521234567', keys: ['samples/a.mp3', 'samples/zzz.mp3'] }), openEnv(), '', dd);
  assert.equal(bad.denied, 400); assert.equal(bad.e, 'unknown-sample');
  assert.equal(sent.length, 0);
});
test('only the ticked recordings are uploaded and sent', async () => {
  const up = [], realFetch = globalThis.fetch, wa = [];
  globalThis.fetch = async (u, init = {}) => { wa.push(String(u)); return new Response(JSON.stringify({ messages: [{ id: 'w' + wa.length }] })); };
  try {
    const dd = { ...d, fetch: async (u, init) => { up.push(init.body.get('file').name); return new Response(JSON.stringify({ id: 'M' + up.length })); } };
    const r = await handleLeadSamples(req({ admin_key: 'k', send: 1, phone: '0521234567', keys: ['samples/c.mp3', 'samples/a.mp3', 'samples/a.mp3'] }), openEnv(), '', dd);
    assert.deepEqual(up, ['c.mp3', 'a.mp3']);
    assert.equal(r.total, 2); assert.deepEqual(r.results.map(x => x.key), ['samples/c.mp3', 'samples/a.mp3']);
  } finally { globalThis.fetch = realFetch; }
});
