/* 19/12: monday's renewal may fail. Pass condition: with monday refusing or hanging,
   a new lead is in ishur's own CRM table at once, the call returns within the time
   limit, and the lead reaches monday exactly once when monday answers again. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ownLead, mirrorOrQueue, drainMirrorQueue, MAX_TRIES } from '../lead-mirror.js';
import { makeStore } from '../store.js';
import { shrankTooMuch } from '../leads-sync.js';

function kv() {
  const m = new Map();
  return { m,
    get: async k => (m.has(k) ? m.get(k) : null),
    put: async (k, v) => { m.set(k, String(v)); },
    delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })) }),
  };
}
const envOf = () => ({ RATE: kv(), MONDAY_API_TOKEN: 'x' });
const PHONE = '972500000001';
const REC = { name: 'בדיקה כהן', occasion: 'חתונה', page: 'instant-form' };

test('monday refuses: the lead is in our own table and waits in the retry queue', async () => {
  const env = envOf();
  await ownLead(makeStore(env), PHONE, REC, 'meta_leadform');
  const r = await mirrorOrQueue(env, PHONE, REC, async () => { throw new Error('monday 402: account frozen'); });
  assert.equal(r.ok, false); assert.equal(r.queued, true);
  const row = await makeStore(env).get('leads', 'L' + PHONE);
  assert.equal(row.phone, PHONE); assert.equal(row.status, 'new'); assert.equal(row.source, 'meta_leadform'); assert.equal(row.name, 'בדיקה כהן');
  assert.ok(env.RATE.m.has('mmq:' + PHONE));
});

test('monday hangs: we stop waiting at the limit', async () => {
  const env = envOf();
  const t0 = Date.now();
  const r = await mirrorOrQueue(env, PHONE, REC, () => new Promise(() => {}), { ms: 50 });
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(r.queued, true); assert.match(r.why, /monday 50ms/);
});

test('monday comes back: the queued lead is written once, the queue empties', async () => {
  const env = envOf();
  await mirrorOrQueue(env, PHONE, REC, async () => ({ ok: false, why: 'monday 500' }));
  let calls = 0;
  const up = async (e, p, rec) => { calls++; assert.equal(p, PHONE); assert.equal(rec.name, 'בדיקה כהן'); return { ok: true, id: '1', created: true }; };
  const a = await drainMirrorQueue(env, up);
  const b = await drainMirrorQueue(env, up);
  assert.equal(a.done, 1); assert.equal(b.tried, 0); assert.equal(calls, 1);
  assert.equal(env.RATE.m.has('mmq:' + PHONE), false);
});

test('still down: the try count grows and the lead stays queued; gives up after MAX_TRIES and says so', async () => {
  const env = envOf();
  await mirrorOrQueue(env, PHONE, REC, async () => ({ ok: false, why: 'x' }));
  await drainMirrorQueue(env, async () => ({ ok: false, why: 'monday 503' }));
  assert.equal(JSON.parse(env.RATE.m.get('mmq:' + PHONE)).tries, 1);
  env.RATE.m.set('mmq:' + PHONE, JSON.stringify({ rec: REC, tries: MAX_TRIES - 1 }));
  const gave = [];
  const r = await drainMirrorQueue(env, async () => ({ ok: false, why: 'monday 503' }), { onGiveUp: async p => { gave.push(p); } });
  assert.equal(r.gave_up, 1); assert.deepEqual(gave, [PHONE]);
  assert.equal(await makeStore(env).get('leads', 'L' + PHONE), null);   // giving up on monday never touches our own copy
});

test('monday answers in time: nothing is queued', async () => {
  const env = envOf();
  const r = await mirrorOrQueue(env, PHONE, REC, async () => ({ ok: true, id: '9', created: true }));
  assert.equal(r.ok, true); assert.equal(env.RATE.m.has('mmq:' + PHONE), false);
});

test('own table: a second submission fills blanks only and never resets the team status', async () => {
  const env = envOf(); const store = makeStore(env);
  await ownLead(store, PHONE, { name: '' }, 'web');
  await store.upsert('leads', { id: 'L' + PHONE, status: 'contacted' });
  await ownLead(store, PHONE, { name: 'שם חדש', occasion: 'בר מצווה' }, 'whatsapp');
  const row = await store.get('leads', 'L' + PHONE);
  assert.equal(row.status, 'contacted'); assert.equal(row.source, 'web'); assert.equal(row.name, 'שם חדש');
});

test('the leads screen is never blanked by a board that lost most of its items', () => {
  assert.equal(shrankTooMuch(286, 0), true);
  assert.equal(shrankTooMuch(286, 120), true);
  assert.equal(shrankTooMuch(286, 280), false);
  assert.equal(shrankTooMuch(5, 0), false);
});
