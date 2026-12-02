// node --test worker/test/guest-draft.test.mjs — 02/12: the typed guest list is kept per event on our side
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDraft, handleGuestDraft } from '../gldraft.js';

const TOK = '11111111-2222-3333-4444-555555555555';
function kv() { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); } }; }
const deps = (over = false) => ({
  okJson: (o) => ({ status: 200, body: o }), deny: (status, error) => ({ status, body: { ok: false, error } }),
  tokenRecord: async (env, t) => (t === TOK ? { phone: '972500000000' } : null), overBudget: async () => over,
});
const req = (b) => ({ json: async () => b });

test('draft rows are trimmed, capped and blank rows dropped', () => {
  const c = cleanDraft({ at: 5, rows: [{ name: ' דנה לוי ', phone: '052-7654321<script>', count: '2' }, { name: '', phone: '' }, null, { name: 'x'.repeat(200), phone: '', count: 500 }] }, 1000);
  assert.equal(c.rows.length, 2);
  assert.deepEqual(c.rows[0], { name: 'דנה לוי', phone: '052-7654321', count: 2 });
  assert.equal(c.rows[1].name.length, 80); assert.equal(c.rows[1].count, 1);
  assert.equal(c.at, 5);
  assert.equal(cleanDraft({ at: 9e15, rows: [] }, 1000).at, 1000);   // a clock in the future does not win forever
  assert.equal(cleanDraft({ rows: 'no' }), null);
});

test('a list saved from one device is read back from another', async () => {
  const env = { RATE: kv() };
  const put = await handleGuestDraft(req({ token: TOK, action: 'put', draft: { v: 1, at: Date.now(), rows: [{ name: 'משפחת כהן', phone: '0501234567', count: 4 }] } }), env, '', deps());
  assert.equal(put.body.ok, true); assert.equal(put.body.n, 1);
  const got = await handleGuestDraft(req({ token: TOK, action: 'get' }), env, '', deps());
  assert.equal(got.body.draft.rows[0].name, 'משפחת כהן'); assert.equal(got.body.draft.rows[0].count, 4);
});

test('an emptied list deletes the copy; a wrong token and a flood are refused', async () => {
  const env = { RATE: kv() };
  await handleGuestDraft(req({ token: TOK, action: 'put', draft: { rows: [{ name: 'א', phone: '', count: 1 }] } }), env, '', deps());
  const clr = await handleGuestDraft(req({ token: TOK, action: 'put', draft: { rows: [] } }), env, '', deps());
  assert.equal(clr.body.cleared, true);
  assert.equal((await handleGuestDraft(req({ token: TOK, action: 'get' }), env, '', deps())).body.draft, null);
  assert.equal((await handleGuestDraft(req({ token: '99999999-2222-3333-4444-555555555555', action: 'get' }), env, '', deps())).status, 404);
  assert.equal((await handleGuestDraft(req({ token: TOK, action: 'put', draft: { rows: [{ name: 'א' }] } }), env, '', deps(true))).status, 429);
  assert.equal((await handleGuestDraft(req({ token: TOK, action: 'nope' }), env, '', deps())).status, 400);
});
