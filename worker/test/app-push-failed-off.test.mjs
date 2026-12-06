import test from 'node:test'; import assert from 'node:assert/strict';
import { notifyFailed } from '../app-push.js';
test('06/12 the "invitation not delivered" app push is never sent', async () => {
  let calls = 0;
  const env = { RATE: { get: async () => 'on', put: async () => {} } };
  const r = await notifyFailed(env, '972500000000', { failed: 3 }, { now: new Date('2026-12-07T10:00:00Z'), send: async () => { calls++; return { ok: true }; } });
  assert.equal(r.sent, 0); assert.equal(calls, 0);
});
