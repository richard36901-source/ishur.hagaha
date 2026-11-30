import test from 'node:test';
import assert from 'node:assert/strict';
import { createJob, runJob, drainOneoffs, hoursOpen, tally, validateJob, PER_TICK, MAX_TRIES } from '../oneoff.js';
import { shabbatHold } from '../index.js';

const kv = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; };
const IL = s => Date.parse(s);   // ISO with +02:00
const T = '07bb5cc1-a669-44f8-9161-b934885bc774';
const deps = (now, over = {}) => ({ now: () => now, shabbatHold, sent: [], slack: [],
  sendItem: async function (env, job, it) { this.sent.push(it); return { ok: true }; },
  isOpen: async () => true, expandItems: async () => ['G1', 'G2', 'G3'],
  slackPost: async function (env, t) { this.slack.push(t); }, ...over });

test('hours: 09:00–19:00 Israel on weekdays, never Fri 14:00 → Sun 06:00', () => {
  assert.equal(hoursOpen(IL('2026-11-29T08:59:00+02:00'), shabbatHold), false);
  assert.equal(hoursOpen(IL('2026-11-29T09:00:00+02:00'), shabbatHold), true);
  assert.equal(hoursOpen(IL('2026-11-29T19:00:00+02:00'), shabbatHold), false);
  assert.equal(hoursOpen(IL('2026-12-04T13:59:00+02:00'), shabbatHold), true);    // Friday 13:59
  assert.equal(hoursOpen(IL('2026-12-04T14:00:00+02:00'), shabbatHold), false);   // Friday 14:00
  assert.equal(hoursOpen(IL('2026-12-05T12:00:00+02:00'), shabbatHold), false);   // Saturday
  assert.equal(hoursOpen(IL('2026-12-05T20:30:00+02:00'), shabbatHold), false);   // motzash
});

test('validate: kind, token, resend needs items', () => {
  assert.equal(validateJob({ kind: 'x', token: T }).error, 'bad-kind');
  assert.equal(validateJob({ kind: 'btnmap', token: 'abc' }).error, 'bad-token');
  assert.equal(validateJob({ kind: 'resend', token: T }).error, 'no-items');
  assert.ok(validateJob({ kind: 'btnmap', token: T }).job);
  assert.ok(validateJob({ kind: 'confirmed', token: T }).job, 'confirmed: items filled on the first run');
  assert.deepEqual(validateJob({ kind: 'confirmed', token: T }).job.items, []);
});

test('a job does not run before its time, outside hours, or on Shabbat', async () => {
  const env = { RATE: kv() };
  const { job } = await createJob(env, { kind: 'btnmap', token: T, at: '2026-11-30T09:30:00+02:00' }, IL('2026-11-29T20:00:00+02:00'));
  for (const now of ['2026-11-30T09:00:00+02:00', '2026-12-05T12:00:00+02:00']) {
    const d = deps(IL(now)); await runJob(env, job, d); assert.equal(d.sent.length, 0, now);
  }
  const d = deps(IL('2026-11-30T09:40:00+02:00')); await runJob(env, job, d);
  assert.deepEqual(d.sent, ['G1', 'G2', 'G3']); assert.equal(job.status, 'done'); assert.equal(d.slack.length, 1);
  assert.match(d.slack[0], /נשלחו 3/);
});

test('answered guests are skipped when only_open; failures retried up to MAX_TRIES, never a sent item twice', async () => {
  const env = { RATE: kv() };
  await createJob(env, { kind: 'resend', token: T, items: ['972500000001', '972500000002', '972500000003'] }, IL('2026-11-30T10:00:00+02:00'));
  let calls = 0;
  const d = deps(IL('2026-11-30T10:30:00+02:00'), {
    isOpen: async (e, j, it) => it !== '972500000002',
    sendItem: async function (e, j, it) { calls++; this.sent.push(it); return it === '972500000003' ? { ok: false, error: '131000' } : { ok: true }; },
  });
  for (let i = 0; i < MAX_TRIES + 2; i++) await drainOneoffs(env, d);
  assert.equal(d.sent.filter(x => x === '972500000001').length, 1);
  assert.equal(d.sent.filter(x => x === '972500000003').length, MAX_TRIES);
  assert.ok(!d.sent.includes('972500000002'));
  const job = JSON.parse([...env.RATE.m.values()][0]);
  assert.equal(job.status, 'done');
  assert.deepEqual({ ...tally(job), errors: undefined }, { sent: 1, skipped: 1, failed: 1, left: 0, errors: undefined });
  assert.equal(d.slack.length, 1);
});

test(`at most ${PER_TICK} items per tick`, async () => {
  const env = { RATE: kv() };
  const items = Array.from({ length: 60 }, (_, i) => 'G' + i);
  await createJob(env, { kind: 'btnmap', token: T, items }, IL('2026-11-30T10:00:00+02:00'));
  const d = deps(IL('2026-11-30T10:00:00+02:00'));
  await drainOneoffs(env, d); assert.equal(d.sent.length, PER_TICK);
  await drainOneoffs(env, d); await drainOneoffs(env, d); assert.equal(d.sent.length, 60);
  assert.equal(new Set(d.sent).size, 60);
});
