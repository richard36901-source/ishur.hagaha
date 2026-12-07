import test from 'node:test'; import assert from 'node:assert/strict';
import { configAnswer } from '../app-config.js';
const kv = m => ({ RATE: { get: async k => (k in m ? m[k] : null), put: async () => {} } });
test('passkeys is false unless KV apppasskeys = on', async () => {
  const a = await configAnswer(kv({}), { platform: 'ios', version: '1.2' });
  assert.equal(a.body.passkeys, false);
  const b = await configAnswer(kv({ apppasskeys: 'on' }), { platform: 'ios', version: '1.2' });
  assert.equal(b.body.passkeys, true);
});
