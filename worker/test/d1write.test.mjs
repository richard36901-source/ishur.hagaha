// node --test worker/test/d1write.test.mjs — D1 gate 2 (31/12): the switch, the queue, the failure rules and family (a) sends.
// Real SQLite, the real migration files, the real KV wrapper (kvmeter.js) with the real tap. Fake names and phones only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meterEnv, setKvTap } from '../kvmeter.js';
import { installD1Dual, d1Drain, d1Ctx, dualOn, dualStatus, statementFor, makeKvTap, _resetD1Write, _d1WriteState,
  DUAL_FLAG, BATCH, QUEUE_MAX, BATCH_WAIT_MS } from '../d1write.js';
import { fakeD1, fakeKv } from '../d1/testkit.mjs';

const ON = { [DUAL_FLAG]: JSON.stringify({ value: 'on' }) };
const TOK = 'aaaaaaaa-0000-4000-8000-000000000001', T8 = 'aaaaaaaa';
const P1 = '972500001001', P2 = '972500001002', G1 = `G-${T8}-1`, G2 = `G-${T8}-2`;
/* an env the way index.js builds it: the KV wrapper, then the tap */
function mk({ on = true, db = fakeD1(), kv } = {}) {
  const raw = kv || fakeKv(on ? ON : {});
  const env = meterEnv({ DB: db, RATE: raw });
  if (db) { _resetD1Write(env); installD1Dual(env, setKvTap); }
  return { env, raw, db };
}
const tick = () => new Promise(r => setTimeout(r, 0));
const flagReads = raw => raw.gets[DUAL_FLAG] || 0;
const send = (db, wave = '1', phone = P1) => db.row('SELECT * FROM sends WHERE token = ? AND wave = ? AND phone = ?', TOK, wave, phone);

/* ── 1. the switch ──────────────────────────────────────────────────── */
test('switch OFF: any number of copied writes costs exactly ONE read of cfg:d1_dual and ZERO D1 calls', async () => {
  const { env, raw, db } = mk({ on: false });
  /* three requests start cold at the same moment */
  await Promise.all([1, 2, 3].map(async i => { await env.RATE.put(`wsent:${TOK}:1:97250000200${i}`, '1'); return d1Drain(env); }));
  for (let i = 0; i < 300; i++) {
    await env.RATE.put(`wsent:${TOK}:2:9725000030${i}`, '1', { expirationTtl: 86400 });
    await env.RATE.delete(`wfail:${TOK}:2:9725000030${i}`);
    if (i % 50 === 0) await d1Drain(env);
  }
  await d1Drain(env, { stats: true }); await tick();
  assert.equal(flagReads(raw), 1, 'one memoised flag read');
  assert.equal(db.n.calls, 0, 'no D1 call at all');
  assert.equal(_d1WriteState(env).buf.length, 0, 'nothing is kept in memory');
  assert.equal(raw.n.list, 0);
  assert.equal(raw.m.size, 300 + 3, 'the KV writes themselves all happened');
});

test('no DB binding: no tap, no flag read, ctx untouched', async () => {
  const raw = fakeKv(ON); const env = meterEnv({ RATE: raw });
  assert.equal(installD1Dual(env, setKvTap), false);
  const ctx = { waitUntil() {} }; assert.equal(d1Ctx(env, ctx), ctx);
  await env.RATE.put(`wsent:${TOK}:1:${P1}`, '1');
  assert.equal(await d1Drain(env), null);
  assert.equal(flagReads(raw), 0);
});

test('switch ON: the flag is read once per minute per isolate, not per write', async () => {
  const { env, raw, db } = mk();
  for (let i = 0; i < 20; i++) { await env.RATE.put(`wsent:${TOK}:1:9725000040${10 + i}`, '1'); await d1Drain(env); }
  assert.equal(flagReads(raw), 1);
  assert.equal(db.row('SELECT COUNT(*) AS n FROM sends').n, 20);
  assert.equal(await dualOn(env), true);
});

/* ── 2. (a) sends ───────────────────────────────────────────────────── */
/* every marker the fake KV holds for (token, wave, phone) equals the D1 column, and an absent key is NULL */
function assertSendsEqualKv(raw, db) {
  const col = { wsent: 'sent', wfail: 'fail', wferr: 'err', wdead: 'dead', wst: 'dlv' };
  let n = 0;
  for (const r of db.rows('SELECT * FROM sends')) for (const [p, c] of Object.entries(col)) {
    const k = `${p}:${r.token}:${r.wave}:${r.phone}`;
    assert.equal(r[c], raw.m.has(k) ? raw.m.get(k) : null, k.replace(r.phone, '<phone>')); n++;
  }
  for (const k of raw.m.keys()) { const p = k.split(':')[0]; if (col[p]) { const [, t, w, ph] = k.split(':'); assert.ok(db.row('SELECT 1 AS x FROM sends WHERE token=? AND wave=? AND phone=?', t, w, ph), 'row for ' + p); } }
  return n;
}
test('sends: sent, failure strikes, error code, give-up, delivery status and the reopen deletes all land in one row per (token, wave, phone)', async () => {
  const { env, raw, db } = mk();
  const k = p => `${p}:${TOK}:1:${P1}`;
  await env.RATE.put(k('wsent'), '1', { expirationTtl: 30 * 86400 });
  await env.RATE.put('wamid:wamid.TEST1', JSON.stringify({ token: TOK, wave: 1, phone: P1, gk: k('wsent') }), { expirationTtl: 3 * 86400 });
  await env.RATE.put(k('wst'), 'sent', { expirationTtl: 30 * 86400 });
  await d1Drain(env);
  let r = send(db);
  assert.equal(r.sent, '1'); assert.equal(r.status, 'sent'); assert.equal(r.wa_id, 'wamid.TEST1'); assert.equal(r.dlv, 'sent');
  assert.ok(Math.abs(r.sent_exp - (Math.floor(Date.now() / 1000) + 30 * 86400)) <= 2, 'the KV expiry is kept');
  assert.equal(r.day, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()));
  /* Meta: failed 131026 → strike 1, the guest is reopened (the sent marker is deleted) */
  await env.RATE.put(k('wst'), 'failed'); await env.RATE.put(k('wferr'), '131026', { expirationTtl: 30 * 86400 });
  await env.RATE.put(k('wfail'), '1', { expirationTtl: 7 * 86400 }); await env.RATE.delete(k('wsent'));
  await d1Drain(env);
  r = send(db);
  assert.equal(r.sent, null); assert.equal(r.fail, '1'); assert.equal(r.err, '131026'); assert.equal(r.status, 'failed'); assert.equal(r.code, '131026'); assert.equal(r.tries, 1); assert.equal(r.dlv, 'failed');
  /* second strike, then give up */
  await env.RATE.put(k('wfail'), '2', { expirationTtl: 7 * 86400 }); await env.RATE.put(k('wdead'), '131026', { expirationTtl: 120 * 86400 });
  await d1Drain(env);
  r = send(db); assert.equal(r.status, 'dead'); assert.equal(r.tries, 2); assert.equal(r.dead, '131026');
  assertSendsEqualKv(raw, db);
  /* the team clears the failure and it is sent again: healed */
  for (const p of ['wfail', 'wdead', 'wferr']) await env.RATE.delete(k(p));
  await env.RATE.put(k('wsent'), '1'); await env.RATE.put(k('wst'), 'delivered');
  await d1Drain(env);
  r = send(db); assert.equal(r.status, 'sent'); assert.equal(r.code, null); assert.equal(r.tries, 0); assert.equal(r.dlv, 'delivered'); assert.equal(r.dead, null);
  assert.equal(r.sent_exp, null, 'a put without TTL has no expiry');
  /* waves are text: named waves and a second phone are their own rows */
  await env.RATE.put(`wsent:${TOK}:daybefore:${P1}`, '1'); await env.RATE.put(`wsent:${TOK}:1:${P2}`, '1'); await env.RATE.put(`wst:sub-1:shabbat:${P2}`, 'read');
  await d1Drain(env);
  assert.equal(db.row('SELECT COUNT(*) AS n FROM sends').n, 4);
  assert.ok(assertSendsEqualKv(raw, db) >= 20);
  /* a lead's wamid record (no event token) and a malformed key are skipped, not failed */
  await env.RATE.put('wamid:wamid.LEAD', JSON.stringify({ phone: P2, lead: true })); await env.RATE.put('wsent:odd', '1');
  const out = await d1Drain(env);
  assert.deepEqual(out, { written: 0, failed: 0, dropped: 0 });
});

test('sends are idempotent: the same writes replayed, or applied by two isolates in the wrong order, end in the same single row', async () => {
  const k = `wsent:${TOK}:1:${P1}`;
  const ops = [
    { p: 'wsent', k, v: '1', del: false, t: 1000, exp: 5000 },
    { p: 'wfail', k: k.replace('wsent', 'wfail'), v: '1', del: false, t: 2000, exp: 6000 },
    { p: 'wsent', k, v: null, del: true, t: 3000, exp: null },
    { p: 'wfail', k: k.replace('wsent', 'wfail'), v: '2', del: false, t: 4000, exp: 7000 },
    { p: 'wst', k: k.replace('wsent', 'wst'), v: 'failed', del: false, t: 4500, exp: null },
    { p: 'wsent', k, v: '1', del: false, t: 5000, exp: 9000 },
    { p: 'wfail', k: k.replace('wsent', 'wfail'), v: null, del: true, t: 6000, exp: null },
  ];
  const run = order => { const d = fakeD1(); for (const i of order) { const q = statementFor(ops[i]); d.db.prepare(q.sql).run(...q.args); } const r = d.row('SELECT * FROM sends'); assert.equal(d.row('SELECT COUNT(*) AS n FROM sends').n, 1); delete r.at; return r; };
  const straight = run([0, 1, 2, 3, 4, 5, 6]);
  assert.equal(straight.sent, '1'); assert.equal(straight.fail, null); assert.equal(straight.status, 'sent'); assert.equal(straight.tries, 0); assert.equal(straight.sent_exp, 9000);
  assert.deepEqual(run([0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6]), straight, 'a full replay');
  assert.deepEqual(run([6, 5, 4, 3, 2, 1, 0]), straight, 'reverse order');
  assert.deepEqual(run([5, 0, 6, 2, 3, 1, 4, 2, 0]), straight, 'mixed order with repeats');
});

/* ── 7. D1 can never hurt the real write ────────────────────────────── */
test('D1 that throws, rejects or hangs: the KV write and its result are untouched, the wait is bounded, the loss is counted, nothing is printed', async () => {
  const seen = []; const orig = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = (...a) => { seen.push(a.join(' ')); };
  try {
    for (const mode of ['throw', 'reject', 'hang']) {
      const db = fakeD1({ mode }); const { env, raw } = mk({ db });
      const res = await env.RATE.put(`wsent:${TOK}:1:${P1}`, '1'); assert.equal(res, undefined);
      assert.equal(raw.m.get(`wsent:${TOK}:1:${P1}`), '1', mode + ': the KV write happened');
      await env.RATE.delete(`wfail:${TOK}:1:${P1}`);
      const t0 = Date.now();
      const out1 = await d1Drain(env, { waitMs: 60 });               /* first failure: kept for one more try */
      const out2 = await d1Drain(env, { waitMs: 60 });
      assert.ok(Date.now() - t0 < 1000, mode + ': bounded');
      assert.deepEqual(out1, { written: 0, failed: 0, dropped: 0 });
      assert.deepEqual(out2, { written: 0, failed: 2, dropped: 0 }, mode + ': counted as failed after the second try');
      assert.equal(_d1WriteState(env).buf.length + _d1WriteState(env).retry.length, 0, 'not kept for ever');
      /* a third failure opens the breaker: the next rows are counted as dropped and D1 is not called */
      await env.RATE.put(`wsent:${TOK}:1:${P2}`, '1'); await d1Drain(env, { waitMs: 60 }); await d1Drain(env, { waitMs: 60 });
      const calls = db.n.calls;
      await env.RATE.put(`wsent:${TOK}:2:${P2}`, '1'); await env.RATE.put(`wsent:${TOK}:3:${P2}`, '1'); await d1Drain(env, { waitMs: 60 });
      assert.equal(db.n.calls, calls, mode + ': breaker open, D1 left alone');
      const st = Object.values(_d1WriteState(env).stats).find(c => c.fam === 'sends');
      assert.equal(st.written, 0); assert.ok(st.failed >= 3); assert.equal(st.dropped, 2);
      assert.equal(raw.m.get(`wsent:${TOK}:3:${P2}`), '1');
    }
    assert.equal(BATCH_WAIT_MS, 3000);
  } finally { Object.assign(console, orig); }
  assert.deepEqual(seen, [], 'no log line at all (so no phone and no text can leak)');
});

test('a KV write that fails is not copied; the caller sees the same rejection as before', async () => {
  const { env, raw, db } = mk();
  raw.fail = k => k.startsWith('wsent:');
  await assert.rejects(env.RATE.put(`wsent:${TOK}:1:${P1}`, '1'), /KV put failed/);
  await env.RATE.put(`wsent:${TOK}:1:${P2}`, '1').catch(() => {});
  await tick(); await d1Drain(env);
  assert.equal(db.row('SELECT COUNT(*) AS n FROM sends').n, 0);
});

test('production before migration 0002 (only 0001 applied) with the switch turned on by mistake: writes fail quietly and are counted', async () => {
  const db = fakeD1({ upTo: 1 }); const { env, raw } = mk({ db });
  await env.RATE.put(`wsent:${TOK}:1:${P1}`, '1'); await env.RATE.put(`wst:${TOK}:1:${P1}`, 'sent');
  await d1Drain(env); const out = await d1Drain(env);
  assert.equal(out.failed, 2); assert.equal(raw.m.get(`wsent:${TOK}:1:${P1}`), '1');
  const st = await dualStatus(env);
  assert.equal(st.flag, true); assert.equal(st.migrated, false, 'status says the migration is missing');
});

test('the queue is bounded, batches hold at most 100 statements, and a request context drains after its background jobs', async () => {
  const { env, db } = mk();
  await d1Drain(env);                                              /* flag known: on */
  const tap = makeKvTap(env.DB);
  for (let i = 0; i < QUEUE_MAX + 40; i++) tap('put', `wsent:${TOK}:9:9725${String(i).padStart(8, '0')}`, '1', undefined, null);
  assert.equal(_d1WriteState(env).buf.length, QUEUE_MAX);
  const out = await d1Drain(env, { stats: true });
  assert.equal(out.written, QUEUE_MAX); assert.equal(db.n.batches, QUEUE_MAX / BATCH + 1, '50 data batches + 1 counters batch');
  assert.deepEqual({ ...db.row("SELECT written, failed, dropped FROM dual_stats WHERE fam = 'sends'") }, { written: QUEUE_MAX, failed: 0, dropped: 40 });
  /* d1Ctx: a background job writes KV after the handler returned; its copy is written when the job ends */
  const waits = []; const ctx = d1Ctx(env, { waitUntil: p => waits.push(p) });
  ctx.waitUntil((async () => { await tick(); await env.RATE.put(`wsent:${TOK}:bg:${P1}`, '1'); })());
  await Promise.all(waits);
  assert.equal(send(db, 'bg').sent, '1');
});
