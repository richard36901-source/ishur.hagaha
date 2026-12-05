// 05/12/2026 "who handles, who spoke when": the conversation record keeps the sender of the last outgoing message,
// every owner change is appended to a log (names only), and a send from our screens carries the signed-in person's name.
import test from 'node:test'; import assert from 'node:assert/strict';
import { touchConversation } from '../whatsapp.js';
import { handleCallers } from '../callers.js';
import { whoOf } from '../inbox-send.js';

function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); return { m, meta, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
const dOf = store => ({ deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }), okJson: o => new Response(JSON.stringify(o)), isAdmin: (env, k) => k === 'k', normPhone: v => String(v || '').replace(/\D/g, '').replace(/^0/, '972'),
  kvPrefix: async (env, p) => Object.fromEntries([...store.m].filter(([k]) => k.startsWith(p)).map(([k, v]) => [k.slice(p.length), v])) });
const post = (store, body, user) => handleCallers(new Request('https://x/api/callers', { method: 'POST', headers: user ? { 'x-ishur-user': user } : {}, body: JSON.stringify({ admin_key: 'k', ...body }) }), { RATE: store }, '', dOf(store)).then(r => r.json());

test('the conversation record keeps who sent the last outgoing message, and drops it when the customer writes', async () => {
  const RATE = kv(), env = { RATE }, P = '972541111111', rec = () => JSON.parse(RATE.m.get('conv:' + P));
  await touchConversation(env, P, { ts: 1000, dir: 'out', text: 'שלום', ch: 'client', who: 'שלו' });
  assert.deepEqual([rec().last_dir, rec().last_who], ['out', 'שלו']);
  assert.equal(RATE.meta.get('conv:' + P).v.last_who, 'שלו', 'the list reads it from the key metadata, with no extra read');
  await touchConversation(env, P, { ts: 900, dir: 'out', text: 'ישן', ch: 'client', who: 'דנה' });
  assert.equal(rec().last_who, 'שלו', 'an older message does not replace the last sender');
  await touchConversation(env, P, { ts: 2000, dir: 'in', text: 'תודה', ch: 'client' });
  assert.deepEqual([rec().last_dir, rec().last_who], ['in', undefined], 'the customer spoke last: no sender of ours');
  await touchConversation(env, P, { ts: 3000, dir: 'out', text: 'תבנית', ch: 'client' });
  assert.equal(rec().last_who, undefined, 'a send with no recorded sender does not invent one');
  await touchConversation(env, P, { ts: 4000, dir: 'out', text: 'x', ch: 'client', who: 'א'.repeat(90) });
  assert.equal(rec().last_who.length, 40, 'the name is cut so the record still fits the key metadata');
});

test('every owner change is appended to the log with names only; the same owner twice is one row; the log keeps the last 20', async () => {
  const store = kv(), C = '972541111111', log = () => JSON.parse(store.m.get('convownlog:' + C) || '[]');
  await post(store, { add: { name: 'דנה', phone: '0500000001', email: 'dana@x.co' } });
  await post(store, { add: { name: 'מיכל', phone: '0500000002' } });
  await post(store, { own: { phone: C, owner: 'me' } }, 'dana@x.co');
  assert.deepEqual(log().map(x => [x.name, x.by]), [['דנה', 'דנה']], 'she took it herself');
  await post(store, { own: { phone: C, owner: 'me' } }, 'dana@x.co');
  assert.equal(log().length, 1, 'no second row for the same owner');
  await post(store, { own: { phone: C, owner: '972500000002' } });
  assert.deepEqual(log().map(x => [x.name, x.by]), [['דנה', 'דנה'], ['מיכל', 'מנהל']], 'the admin key is shown as "מנהל"');
  await post(store, { own: { phone: C, owner: '0509999999' } });
  assert.equal(log().length, 2, 'a refused owner writes nothing');
  await post(store, { own: { phone: C, owner: '' } }, 'someone@x.co');
  assert.deepEqual([log()[2].name, log()[2].by], ['', ''], 'removal is a row with no name; a person with no caller record is never shown by email');
  assert.ok(!JSON.stringify(log()).includes('@'), 'no email address is ever stored in the log');
  for (let i = 0; i < 30; i++) await post(store, { own: { phone: C, owner: i % 2 ? '972500000001' : '972500000002' } });
  assert.equal(log().length, 20);
  assert.ok(log().every(x => Number.isFinite(Date.parse(x.at))));
});

test('the sender name of a send from our screens is the signed-in person, never taken from the request body', async () => {
  const d = { getUser: async (env, email) => (email === 'shalev@x.co' ? { name: 'שלו' } : null), readSession: async (env, k) => (k === 'us.good' ? { email: 'rep@x.co', name: 'דנה' } : null) };
  const rq = (h = {}) => new Request('https://x', { method: 'POST', headers: h });
  assert.equal((await whoOf({}, rq({ 'x-ishur-user': 'shalev@x.co' }), { who: 'ריצארד', name: 'ריצארד' }, d)).name, 'שלו');
  assert.equal((await whoOf({}, rq(), { admin_key: 'us.good' }, d)).name, 'דנה');
  assert.equal((await whoOf({}, rq(), { admin_key: 'plain-admin-key', who: 'שלו' }, d)).name, 'מנהל', 'the bare admin key is "מנהל", not a person');
});

test('the conversation record keeps the guest line it runs on (either direction); a client line is never stored as one', async () => {
  const RATE = kv(), env = { RATE, WA_PHONE_ID_GUESTS: '111', WA_PHONE_IDS_GUESTS: '222', WA_PHONE_ID_CLIENT: '999' }, P = '972542222222', rec = () => JSON.parse(RATE.m.get('conv:' + P));
  await touchConversation(env, P, { ts: 1000, dir: 'out', text: 'הזמנה', ch: 'guests', who: 'שיר (מערכת)', pid: '222' });
  assert.equal(rec().gpid, '222');
  await touchConversation(env, P, { ts: 2000, dir: 'in', text: 'מגיעים', ch: 'guests', line: 'guests', pid: '111' });
  assert.equal(rec().gpid, '111', 'the guest answered on the other number: that is the line now');
  await touchConversation(env, P, { ts: 3000, dir: 'out', text: 'קישור', ch: 'client', who: 'שלו', pid: '999' });
  assert.equal(rec().gpid, '111', 'a send from the clients number does not change the guest line');
});

test('who changed the owner: a signed-in lead with no caller record is named from her own user record', async () => {
  const store = kv(), C = '972543333333';
  const d = { ...dOf(store), access: async (rq) => (rq.headers.get('x-ishur-user') === 'shalev@x.co' ? { lead: true, me: { role: 'manager', name: 'שלו' } } : rq.headers.get('x-ishur-user') ? null : { lead: true, me: { role: 'owner', name: '' } }) };
  const postA = (body, user) => handleCallers(new Request('https://x/api/callers', { method: 'POST', headers: user ? { 'x-ishur-user': user } : {}, body: JSON.stringify({ admin_key: 'k', ...body }) }), { RATE: store }, '', d).then(r => r.json());
  await postA({ add: { name: 'דנה', phone: '0500000001' } });
  await postA({ own: { phone: C, owner: '972500000001' } }, 'shalev@x.co');
  await postA({ own: { phone: C, owner: '' } });
  assert.deepEqual(JSON.parse(store.m.get('convownlog:' + C)).map(x => [x.name, x.by]), [['דנה', 'שלו'], ['', 'מנהל']]);
});
