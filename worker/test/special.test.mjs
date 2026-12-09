// node --test worker/test/special.test.mjs — 09/12/2026 special instructions per client
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleSpecial } from '../special.js';

const T = '11111111-2222-3333-4444-555555555555';
function mk() {
  const kv = new Map(), slack = [];
  const env = { RATE: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } } };
  const d = { okJson: o => o, deny: (s, e) => ({ ok: false, status: s, error: e }), isOwner: async (e, u) => u === 'owner@x',
    authorize: async (r, e, b) => b.admin_key === 'k' ? { ok: true, user: r.user || '' } : { ok: false, status: 403, error: 'bad-admin-key' },
    slack: async (e, t) => { slack.push(t); }, now: (() => { let n = 1e12; return () => (n += 1000); })() };
  const call = (b, user) => handleSpecial({ json: async () => ({ admin_key: 'k', ...b }), user }, env, '', d);
  return { call, slack, kv, d, env };
}
test('add → pending → done by Claude with the exact how; the record keeps it', async () => {
  const { call, slack } = mk();
  assert.equal((await handleSpecial({ json: async () => ({ action: 'list', token: T }) }, {}, '', mk().d)).error, 'bad-admin-key');
  assert.equal((await call({ action: 'add', token: T, text: ' ' })).error, 'text-required');
  const a = await call({ action: 'add', token: T, client: 'משפחת כהן', text: 'תזכורת אחרונה ב-30/12 לכולם' }, 'owner@x');
  assert.equal(a.item.status, 'draft'); assert.equal(a.item.owner, true); assert.equal(a.item.by, 'owner@x');
  assert.equal(slack.length, 0, 'saving sends nothing'); assert.equal((await call({ action: 'pending' })).items.length, 0);
  const r = await call({ action: 'run', token: T, id: a.item.id }, 'owner@x');
  assert.equal(r.item.status, 'open'); assert.equal(slack.length, 1); assert.match(slack[0], /הנחיה מיוחדת הופעלה · משפחת כהן/);
  assert.equal((await call({ action: 'run', token: T, id: a.item.id }, 'owner@x')).error, 'already-running'); assert.equal(slack.length, 1, 'one webhook, once');
  let p = await call({ action: 'pending' });
  assert.equal(p.items.length, 1); assert.equal(p.items[0].client, 'משפחת כהן'); assert.equal(p.items[0].token, T);
  assert.equal((await call({ action: 'done', token: T, id: a.item.id })).error, 'how-required');
  const n = await call({ action: 'note', token: T, id: a.item.id, how: 'מחכה לאישור' });
  assert.equal(n.item.status, 'open'); assert.equal((await call({ action: 'pending' })).items.length, 1);
  const dn = await call({ action: 'done', token: T, id: a.item.id, how: 'שיניתי את מועד "תזכורת עם הכתובת" ל-30/12 דרך /api/send-date' });
  assert.equal(dn.item.status, 'done'); assert.equal(dn.item.done_by, 'קלוד'); assert.equal(dn.item.log.at(-1).done, true); assert.equal(slack.length, 2);
  assert.equal((await call({ action: 'pending' })).items.length, 0);
  assert.match(slack.at(-1), /בוצעה · משפחת כהן \(קלוד\)/);
  const l = await call({ action: 'list', token: T });
  assert.equal(l.items[0].log.length, 3);
});
test('an edit makes it a draft again, keeps the old text in the log, and a staff writer is not the owner', async () => {
  const { call } = mk();
  const a = await call({ action: 'add', token: T, text: 'א' }, 'staff@x');
  assert.equal(a.item.owner, false);
  await call({ action: 'run', token: T, id: a.item.id }); await call({ action: 'done', token: T, id: a.item.id, how: 'בוצע' });
  const e = await call({ action: 'edit', token: T, id: a.item.id, text: 'ב' }, 'owner@x');
  assert.equal(e.item.status, 'draft'); assert.equal(e.item.text, 'ב'); assert.equal(e.item.owner, true); assert.match(e.item.log.at(-1).how, /הנוסח הקודם: א/);
  assert.equal((await call({ action: 'pending' })).items.length, 0, 'an edited instruction waits for הפעל again');
  await call({ action: 'run', token: T, id: a.item.id }); assert.equal((await call({ action: 'pending' })).items.length, 1);
  assert.equal((await call({ action: 'done', token: T, id: 'nope', how: 'x' })).error, 'not-found');
});
