/* 18/12 incident: two engine runs at the same second sent the same message twice.
   The pass condition: two runs started together → exactly one runs the send body. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EngineLock, withEngineLock, decide, LEASE_MS } from '../engine-lock.js';

/* A Durable Object namespace with the runtime's one-request-at-a-time rule:
   each fetch waits for the previous one to finish (the input gate). */
function fakeNamespace() {
  const store = new Map();
  const obj = new EngineLock({ storage: {
    get: async k => store.get(k),
    put: async (k, v) => { await new Promise(r => setTimeout(r, 2)); store.set(k, v); },
    delete: async k => { store.delete(k); },
  } });
  let chain = Promise.resolve();
  const stub = { fetch: (url, init) => {
    const p = chain.then(() => obj.fetch(new Request(url, init)));
    chain = p.catch(() => {});
    return p;
  } };
  return { get: () => stub, idFromName: n => n, store };
}

test('two runs started together: exactly one runs the body, the other is engine-busy', async () => {
  const env = { ENGINE_LOCK: fakeNamespace() };
  let runs = 0;
  const body = async () => { runs++; await new Promise(r => setTimeout(r, 30)); return { ok: true, sent: 67 }; };
  const [a, b] = await Promise.all([withEngineLock(env, 'pacer', body), withEngineLock(env, 'manual', body)]);
  assert.equal(runs, 1);
  const skipped = [a, b].filter(r => r.skipped === 'engine-busy');
  const sent = [a, b].filter(r => r.sent === 67);
  assert.equal(skipped.length, 1);
  assert.equal(sent.length, 1);
});

test('five callers at once (pacer, morning cron, daily-run, wave-retry, pacer all): one body run', async () => {
  const env = { ENGINE_LOCK: fakeNamespace() };
  let runs = 0;
  const body = async () => { runs++; await new Promise(r => setTimeout(r, 20)); return { ok: true }; };
  const rs = await Promise.all(['pacer', 'morning', 'daily-run', 'wave-retry', 'pacer-all'].map(o => withEngineLock(env, o, body)));
  assert.equal(runs, 1);
  assert.equal(rs.filter(r => r.skipped === 'engine-busy').length, 4);
});

test('the lock is released after a run, so the next tick runs', async () => {
  const env = { ENGINE_LOCK: fakeNamespace() };
  let runs = 0;
  const body = async () => { runs++; return { ok: true }; };
  await withEngineLock(env, 'a', body);
  await withEngineLock(env, 'b', body);
  assert.equal(runs, 2);
  assert.equal(env.ENGINE_LOCK.store.has('lease'), false);
});

test('a run that throws still releases the lock', async () => {
  const env = { ENGINE_LOCK: fakeNamespace() };
  await assert.rejects(withEngineLock(env, 'a', async () => { throw new Error('boom'); }));
  let ran = false;
  await withEngineLock(env, 'b', async () => { ran = true; return { ok: true }; });
  assert.equal(ran, true);
});

test('a lease left by a dead run ends by itself', () => {
  const now = 1_000_000;
  const held = { owner: 'dead', until: now - 1 };
  assert.equal(decide(held, { op: 'acquire', owner: 'next' }, now).ok, true);
  const live = { owner: 'alive', until: now + 5000 };
  assert.equal(decide(live, { op: 'acquire', owner: 'next' }, now).ok, false);
});

test('only the owner releases; the lease never exceeds LEASE_MS', () => {
  const now = 5_000;
  const held = { owner: 'me', until: now + 1000 };
  assert.equal(decide(held, { op: 'release', owner: 'other' }, now).write, null);
  assert.equal(decide(held, { op: 'release', owner: 'me' }, now).write, 'delete');
  assert.equal(decide(null, { op: 'acquire', owner: 'x', ttl: 10 * LEASE_MS }, now).write.until, now + LEASE_MS);
});

test('lock unreachable → fail closed: nothing runs, one alert', async () => {
  const env = { ENGINE_LOCK: { idFromName: n => n, get: () => ({ fetch: async () => { throw new Error('down'); } }) } };
  let ran = false; const alerts = [];
  const r = await withEngineLock(env, 'pacer', async () => { ran = true; }, { alert: async (...a) => { alerts.push(a); } });
  assert.equal(ran, false);
  assert.equal(r.skipped, 'lock-unreachable');
  assert.equal(alerts.length, 1);
});

test('no binding (unit tests elsewhere) → runs as before', async () => {
  let ran = false;
  await withEngineLock({}, 'x', async () => { ran = true; });
  assert.equal(ran, true);
});
