// node --test worker/test/app-config.test.mjs — 07/12 minimum app version (app-config.js) through the real Worker fetch()
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { cmpVersion } from '../app-config.js';
import { allowedPath } from '../ipguard.js';
import { handleAppAdmin } from '../app-admin.js';

function kv() { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }), getWithMetadata: async k => ({ value: m.get(k) ?? null, metadata: null }) }; }
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const call = (env, body, ip = '10.77.0.1') => worker.fetch(new Request('https://go.ishur.io/api/app/config', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }), env, ctx).then(r => r.json().then(j => ({ status: r.status, ...j })));

test('versions compare numerically per part', () => {
  assert.equal(cmpVersion('1.10', '1.9'), 1); assert.equal(cmpVersion('1.9', '1.10'), -1);
  assert.equal(cmpVersion('1.2', '1.2.0'), 0); assert.equal(cmpVersion('2.0.1', '2.0'), 1); assert.equal(cmpVersion('0.9.9', '1'), -1);
});

test('/api/app/config answers the min version per platform; admin sets it', async () => {
  const env = { ADMIN_KEY: 'k', RATE: kv() };
  const r0 = await call(env, { platform: 'ios', version: '1.0' });
  assert.equal(r0.status, 200); assert.equal(r0.min_version, '0'); assert.equal(r0.message, undefined); assert.equal(r0.update, false);
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  const audits = [];
  const d = { okJson: o => J(o), deny: (s, e) => J({ ok: false, error: e }, s), authorize: async (r, e, b) => (b.admin_key === 'good' ? { ok: true, user: 'r@x' } : { ok: false, status: 403, error: 'bad' }), audit: async (e, x) => audits.push(x) };
  const adm = b => handleAppAdmin(new Request('https://go.ishur.io/api/app-admin', { method: 'POST', body: JSON.stringify(b) }), env, '', d).then(r => r.json().then(j => ({ status: r.status, ...j })));
  assert.equal((await adm({ admin_key: 'bad', action: 'min-version-set', platform: 'ios', min_version: '1.10' })).status, 403);
  assert.equal((await adm({ admin_key: 'good', action: 'min-version-set', platform: 'ios', min_version: 'abc' })).status, 400);
  assert.equal((await adm({ admin_key: 'good', action: 'min-version-set', platform: 'ios', min_version: '1.10', message: 'יש גרסה חדשה' })).status, 200);
  assert.equal(audits.length, 1);
  const r1 = await call(env, { platform: 'ios', version: '1.9' });
  assert.equal(r1.min_version, '1.10'); assert.equal(r1.message, 'יש גרסה חדשה'); assert.equal(r1.update, true, '1.9 < 1.10');
  assert.equal((await call(env, { platform: 'ios', version: '1.10.0' })).update, false);
  assert.equal((await call(env, { platform: 'android', version: '1.0' })).min_version, '0', 'per platform');
  assert.equal((await call(env, { platform: 'windows' })).status, 400);
  const g = await adm({ admin_key: 'good', action: 'min-version-get' });
  assert.equal(g.ios.min_version, '1.10'); assert.equal(g.android, null);
});

test('/api/app/config never counts toward the IP guard', async () => {
  assert.equal(allowedPath('/api/app/config'), true);
  const env = { ADMIN_KEY: 'k', RATE: kv() };
  env.RATE.m.set('blk:ip:10.66.0.1', JSON.stringify({ ip: '10.66.0.1' }));
  assert.equal((await call(env, { platform: 'ios', version: '1' }, '10.66.0.1')).status, 200, 'even a blocked IP gets the version answer');
});
