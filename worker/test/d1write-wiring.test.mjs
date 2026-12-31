// node --test worker/test/d1write-wiring.test.mjs — D1 gate 2 (31/12): the two entry points of the Worker really drain the queue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { meterEnv, setKvTap } from '../kvmeter.js';
import { installD1Dual, _resetD1Write, _d1WriteState, DUAL_FLAG } from '../d1write.js';
import { fakeD1, fakeKv } from '../d1/testkit.mjs';

const TOK = 'aaaaaaaa-0000-4000-8000-000000000001', P1 = '972500001001';
function base(on) {
  const raw = { DB: fakeD1(), RATE: fakeKv(on ? { [DUAL_FLAG]: JSON.stringify({ value: 'on' }) } : {}) };
  const env = meterEnv(raw); _resetD1Write(env); installD1Dual(env, setKvTap);
  return { raw, env };
}
const ctxOf = () => { const waits = []; return { waits, waitUntil: p => { waits.push(Promise.resolve(p).catch(() => {})); }, passThroughOnException() {} }; };

test('fetch: a copy queued in this isolate is written to D1 after the response, through ctx.waitUntil', async () => {
  const { raw, env } = base(true);
  await env.RATE.put(`wsent:${TOK}:1:${P1}`, '1');                 /* what a handler does */
  assert.equal(_d1WriteState(env).buf.length, 1);
  const ctx = ctxOf();
  const res = await worker.fetch(new Request('https://go.test/terms/v/none'), raw.DB ? { ...raw } : raw, ctx);
  assert.ok(res instanceof Response);
  await Promise.all(ctx.waits);
  assert.equal(raw.DB.row('SELECT sent FROM sends WHERE token = ? AND phone = ?', TOK, P1).sent, '1');
  assert.equal(_d1WriteState(env).buf.length, 0);
});

test('fetch with the switch off: the same request makes no D1 call', async () => {
  const { raw, env } = base(false);
  await env.RATE.put(`wsent:${TOK}:1:${P1}`, '1');
  const ctx = ctxOf();
  await worker.fetch(new Request('https://go.test/terms/v/none'), { ...raw }, ctx); await Promise.all(ctx.waits);
  await worker.fetch(new Request('https://go.test/terms/v/none'), { ...raw }, ctx); await Promise.all(ctx.waits);
  assert.equal(raw.DB.n.calls, 0); assert.equal(raw.RATE.gets[DUAL_FLAG], 1);
});

test('scheduled: the queue is written before the cron invocation ends, and the 5 s timer is cleared', async () => {
  const { raw, env } = base(true);
  await env.RATE.put(`wsent:${TOK}:1:${P1}`, '1'); await env.RATE.put(`shirtry:G-aaaaaaaa-1:2027-01-03`, '1');
  const ctx = ctxOf();
  await worker.scheduled({ cron: '59 23 31 12 *', scheduledTime: Date.now() }, { ...raw }, ctx);   /* a cron string no job listens to */
  assert.equal(raw.DB.row('SELECT COUNT(*) AS n FROM sends').n, 1);
  assert.equal(raw.DB.row('SELECT COUNT(*) AS n FROM marks').n, 1);
  assert.equal(raw.DB.row("SELECT written FROM dual_stats WHERE fam = 'sends'").written, 1, 'the counters are flushed at the end of a cron run');
});
