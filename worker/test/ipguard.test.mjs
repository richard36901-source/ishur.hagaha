// node --test worker/test/ipguard.test.mjs — honeypot traps and the IP blocklist (ipguard.js)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../ipguard.js';

function kv() {
  const m = new Map();
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
}
const req = (path, ip = '203.0.113.7', h = {}) => new Request('https://go.ishur.io' + path, { headers: { 'CF-Connecting-IP': ip, ...h } });
let env, slack, audit, d;
beforeEach(() => { env = { RATE: kv() }; slack = []; audit = []; d = { slack: async (e, t) => slack.push(t), audit: async (e, r) => audit.push(r) }; });

test('a trap path blocks the IP for 7 days, audits, alerts Slack once a day, answers 404', async () => {
  const r = await G.guard(req('/.env'), env, d);
  assert.equal(r.status, 404);
  const rec = JSON.parse(env.RATE.m.get('blk:ip:203.0.113.7'));
  assert.equal(rec.why, 'trap-path');
  assert.ok(Date.parse(rec.until) - Date.parse(rec.at) === 7 * 86400e3);
  assert.equal(audit.length, 1); assert.equal(slack.length, 1);
  await G.guard(req('/wp-login.php'), env, d);
  assert.equal(slack.length, 1, 'second hit the same day: no second Slack line');
  assert.equal(audit.length, 2);
});
test('a blocked IP gets 403 on /api routes; other IPs pass', async () => {
  await G.guard(req('/wp-admin'), env, d);
  const r = await G.guard(req('/api/status'), env, d);
  assert.equal(r.status, 403); assert.equal((await r.json()).error, 'blocked');
  assert.equal(await G.guard(req('/api/status', '198.51.100.1'), env, d), null);
});
test('the fake key in a header or the query blocks; the body check finds it', async () => {
  assert.equal((await G.guard(req('/api/status', '203.0.113.9', { 'x-admin-key': G.FAKE_KEY }), env, d)).status, 404);
  assert.ok(env.RATE.m.has('blk:ip:203.0.113.9'));
  assert.equal((await G.guard(req('/api/x?k=' + G.FAKE_KEY, '203.0.113.10'), env, d)).status, 404);
  const post = new Request('https://go.ishur.io/api/x', { method: 'POST', body: JSON.stringify({ admin_key: G.FAKE_KEY }), headers: { 'Content-Type': 'application/json' } });
  assert.equal(await G.bodyHasFakeKey(post), true);
  assert.equal(await G.bodyHasFakeKey(new Request('https://go.ishur.io/api/x', { method: 'POST', body: '{"a":1}' })), false);
});
test('allowlisted partner paths are never blocked, even from a blocked IP or with a trap-like key', async () => {
  await G.guard(req('/.env'), env, d);
  for (const p of ['/api/grow-ipn', '/api/health', '/api/wa-webhook', '/api/retell/x', '/api/telnyx/x', '/api/make/x', '/api/auth/google', '/api/account/apple', '/webhook/x'])
    assert.equal(await G.guard(req(p), env, d), null, p);
  assert.equal(await G.guard(req('/api/grow-ipn?k=' + G.FAKE_KEY, '203.0.113.50'), env, d), null);
  assert.ok(!env.RATE.m.has('blk:ip:203.0.113.50'));
});
test('no IP (internal call / cron) is never blocked; static pages are not refused', async () => {
  assert.equal(await G.guard(new Request('https://go.ishur.io/.env'), env, d), null);
  await G.guard(req('/.env'), env, d);
  assert.equal(await G.guard(req('/dashboard.html'), env, d), null);
});
test('unblock lifts it; list shows it before', async () => {
  await G.guard(req('/phpmyadmin'), env, d);
  assert.equal((await G.listBlocked(env)).length, 1);
  await G.unblockIp(env, '203.0.113.7');
  assert.equal(await G.guard(req('/api/status'), env, d), null);
  assert.equal((await G.listBlocked(env)).length, 0);
});
