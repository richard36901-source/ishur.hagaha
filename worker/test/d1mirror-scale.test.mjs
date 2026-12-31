// node --test worker/test/d1mirror-scale.test.mjs — 31/12 gate 1 of the D1 move: the mirror at PRODUCTION size
// (≈11,100 guests, 80 events, 1,000 leads), with the flag off, and with a D1 that fails.
// The fake D1 runs the REAL d1/schema.sql and the module's real SQL on node:sqlite and counts what Cloudflare limits:
// bound values per statement (100), statements per batch, queries per invocation, rows written (sqlite changes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { mirrorSnapshot, mirrorAfterRefresh, reconcile, reconcileNightly, status, FLAG_KEY, MAX_WRITES_PER_PASS, _resetD1Memo } from '../d1mirror.js';
import { readSnapshot, _resetSnapshotState } from '../snapshot.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = fs.readFileSync(path.join(HERE, '..', 'd1', 'schema.sql'), 'utf8');
const D1_MAX_BOUND = 100;   /* developers.cloudflare.com/d1/platform/limits: "Maximum bound parameters per query 100" (read 31/12/2026) */

/* shared: one sqlite file can sit behind several D1 bindings (= several isolates of one Worker) */
function fakeD1(db = null) {
  if (!db) { db = new DatabaseSync(':memory:'); db.exec(SCHEMA); }
  const n = { reads: 0, written: 0, queries: 0, batches: 0, maxBound: 0, maxBatch: 0, maxSql: 0, prepares: 0 };
  const isWrite = sql => /^\s*(INSERT|UPDATE|DELETE)/i.test(sql);
  const exec = (sql, args) => { n.maxBound = Math.max(n.maxBound, args.length); n.maxSql = Math.max(n.maxSql, Buffer.byteLength(sql)); const r = db.prepare(sql).run(...args); if (isWrite(sql)) n.written += Number(r.changes); return { success: true, meta: { changes: Number(r.changes) } }; };
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...a) => stmt(sql, a),
    run: async () => { n.queries++; return exec(sql, args); },
    all: async () => { n.queries++; const rows = db.prepare(sql).all(...args); n.reads += rows.length; return { success: true, results: rows }; },
    first: async () => { n.queries++; n.reads++; return db.prepare(sql).get(...args) || null; },
    _exec: () => exec(sql, args),
  });
  return { db, n,
    prepare: sql => { n.prepares++; return stmt(sql); },
    batch: async list => {
      n.batches++; n.queries++; n.maxBatch = Math.max(n.maxBatch, list.length);   /* a batch is ONE query toward the per-invocation cap */
      db.exec('BEGIN');
      try { const out = list.map(s => s._exec()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    } };
}
function kv(init = {}) {
  const m = new Map(Object.entries(init)); const n = { get: 0, put: 0, del: 0 };
  return { m, n,
    get: async k => { n.get++; return m.has(k) ? m.get(k) : null; },
    put: async (k, v) => { n.put++; m.set(k, String(v)); },
    delete: async k => { n.del++; m.delete(k); },
    list: async () => ({ keys: [], list_complete: true }) };
}
const ON = { [FLAG_KEY]: JSON.stringify({ value: 'on' }) };

/* the production shape: 80 events (51 columns, every one filled), 11,100 guests (32 columns), 1,000 leads (26 columns) */
const GUESTS = 11100, EVENTS = 80, LEADS = 1000;
function bigSheet({ edit = null } = {}) {
  const events = [], guests = [], leads = [];
  for (let e = 0; e < EVENTS; e++) {
    const r = Array.from({ length: 51 }, (_, i) => `ערך ${e}-${i}`);
    r[1] = `tok${String(e).padStart(5, '0')}-0000-4000-8000-000000000000`; r[3] = '05000' + String(10000 + e); r[6] = '2027-01-15';
    events.push(r);
  }
  for (let i = 0; i < GUESTS; i++) {
    const r = Array(32).fill('');
    r[2] = `G-${i}`; r[3] = `אורחת בדיקה ${i}`; r[4] = '0550' + String(1000000 + i).slice(1); r[5] = String(1 + (i % 4)); r[8] = 'נשלח';
    r[13] = i % 2 ? '2' : ''; r[15] = i % 2 ? 'מגיע' : ''; r[24] = 'הערה ארוכה יחסית כדי שהשורה תהיה בגודל אמיתי של שורת אורח בגיליון'; r[25] = '2026-12-30T10:00:00.000Z';
    r[28] = events[i % EVENTS][1]; r[29] = String(i % 3); r[31] = 'סוף';
    guests.push(r);
  }
  for (let i = 0; i < LEADS; i++) { const r = Array.from({ length: 26 }, (_, c) => `ליד ${i}-${c}`); r[2] = '0520' + String(1000000 + i).slice(1); leads.push(r); }
  if (edit) edit({ events, guests, leads });
  return { ok: true, events: { values: events }, guests: { values: guests }, leads: { values: leads } };
}
const TOTAL = GUESTS + EVENTS + LEADS;
const mkEnv = (flag = true, db = null) => ({ DB: fakeD1(db), RATE: kv(flag ? ON : {}) });

test('production size, the first backfill through reconcile: one call writes all 12,180 rows inside every D1 limit, the next call is clean', async t => {
  const e = mkEnv();
  const s = bigSheet();
  const t0 = Date.now();
  const r1 = await reconcile(e, s, { quiet: true });
  const ms1 = Date.now() - t0;
  assert.equal(r1.ok, true); assert.equal(r1.clean, false, 'a backfill is not a clean night');
  assert.equal(r1.drift, TOTAL);
  assert.deepEqual([r1.counts.events.d1, r1.counts.guests.d1, r1.counts.leads.d1], [EVENTS, GUESTS, LEADS]);
  assert.ok(TOTAL < 20000, 'a full pass allows 20,000 statements: production fits in one');
  for (const tab of ['events', 'guests', 'leads']) assert.equal(r1.mirror.tabs[tab].capped, false);
  /* the limits */
  assert.ok(e.DB.n.maxBound <= D1_MAX_BOUND, `bound values per statement ${e.DB.n.maxBound} (D1 allows ${D1_MAX_BOUND})`);
  assert.equal(e.DB.n.maxBound, 51 + 6, 'the widest statement is an events upsert: 51 columns + key, sheet_row, raw, hash, updated_at, first_seen');
  assert.equal(e.DB.n.maxBatch, 100);
  assert.equal(e.DB.n.batches, 1 + 111 + 10, 'events 1 batch, guests 111, leads 10');
  assert.ok(e.DB.n.queries < 200, `queries in the invocation ${e.DB.n.queries} (production cap: 50,000 subrequests)`);
  assert.ok(e.DB.n.maxSql < 100000, 'statement text under D1\'s 100 KB');
  const biggestRow = e.DB.db.prepare('SELECT MAX(LENGTH(raw)) n FROM events').get().n;
  assert.ok(biggestRow < 2e6);
  /* the second night */
  const w = e.DB.n.written;
  const t1 = Date.now();
  const r2 = await reconcile(e, s, { quiet: true });
  const ms2 = Date.now() - t1;
  assert.equal(r2.clean, true); assert.equal(r2.drift, 0);
  assert.equal(e.DB.n.written - w, 2, 'a clean reconcile writes no sheet row: only its run-log row and its verdict row');
  t.diagnostic(`backfill ${TOTAL} rows: ${ms1} ms, ${e.DB.n.batches} batches, widest statement ${e.DB.n.maxBound} values; clean reconcile: ${ms2} ms`);
});

test('production size, the refresh path: the 3,000 cap spreads a backfill over 5 passes; then a one-cell change is one row and no D1 read', async t => {
  const e = mkEnv();
  const s = bigSheet();
  const passes = [];
  for (let i = 0; i < 8; i++) { const r = await mirrorSnapshot(e, s); assert.equal(r.ok, true); passes.push(r.changed); if (!r.changed) break; }
  assert.deepEqual(passes, [3000, 3000, 3000, 3000, TOTAL - 12000, 0]);
  assert.equal(MAX_WRITES_PER_PASS, 3000);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) n FROM guests WHERE deleted_at IS NULL').get().n, GUESTS);
  /* warm isolate, nothing changed: no query at all */
  const q0 = e.DB.n.queries;
  await mirrorSnapshot(e, s);
  assert.equal(e.DB.n.queries, q0, 'an unchanged sheet costs no D1 query');
  /* one guest answers */
  const s2 = bigSheet({ edit: x => { x.guests[7000][15] = 'לא מגיע'; } });
  const r0 = e.DB.n.reads, w0 = e.DB.n.written, b0 = e.DB.n.batches;
  const t0 = Date.now();
  const one = await mirrorSnapshot(e, s2);
  const ms = Date.now() - t0;
  assert.equal(one.tabs.guests.upserted, 1); assert.equal(one.tabs.events.upserted + one.tabs.leads.upserted, 0);
  assert.equal(e.DB.n.reads, r0, 'a warm isolate reads nothing from D1');
  assert.equal(e.DB.n.batches - b0, 1);
  assert.equal(e.DB.n.written - w0, 2, 'the guest row and the run-log row');
  assert.equal(e.DB.db.prepare("SELECT rsvp FROM guests WHERE key='G-7000'").get().rsvp, 'לא מגיע');
  t.diagnostic(`one changed cell on ${GUESTS} guests (hashing the whole tab): ${ms} ms`);
});

test('production size, a cold isolate: it loads the stored hashes once (12,180 rows read), then writes only what changed', async () => {
  const a = mkEnv();
  const s = bigSheet();
  await reconcile(a, s, { quiet: true });
  const b = mkEnv(true, a.DB.db);   /* a second isolate: its own binding object and memo, the same database */
  const r = await mirrorSnapshot(b, s);
  assert.equal(r.changed, 0);
  assert.equal(b.DB.n.reads, TOTAL, 'one SELECT key, hash per tab');
  assert.equal(b.DB.n.written, 0);
});

test('two isolates: a row one isolate already wrote costs the other NO row written (the upsert is conditional on the hash)', async () => {
  const a = mkEnv();
  const s1 = bigSheet();
  await reconcile(a, s1, { quiet: true });
  const b = mkEnv(true, a.DB.db);
  await mirrorSnapshot(b, s1);                                   /* b's memo now says: D1 holds v1 */
  const s2 = bigSheet({ edit: x => { x.guests[5][15] = 'מתלבט'; x.guests[6][15] = 'מתלבט'; } });
  const ra = await mirrorSnapshot(a, s2, { now: '2027-01-01T10:00:00.000Z' });
  assert.equal(ra.tabs.guests.upserted, 2);
  const before = b.DB.n.written;
  const rb = await mirrorSnapshot(b, s2, { now: '2027-01-01T10:05:00.000Z' });   /* b's memo is stale: it sends the same 2 statements */
  assert.equal(rb.tabs.guests.upserted, 2, 'b cannot know, so it sends the statements');
  assert.equal(b.DB.n.written - before, 1, 'but D1 changes no guest row: only the run-log row is written');
  assert.equal(a.DB.db.prepare("SELECT updated_at FROM guests WHERE key='G-5'").get().updated_at, '2027-01-01T10:00:00.000Z', 'the first write stands');
  /* a soft-deleted row with the same hash IS rewritten (revived) */
  a.DB.db.prepare("UPDATE guests SET deleted_at='x' WHERE key='G-5'").run();
  _resetD1Memo(b);
  await mirrorSnapshot(b, s2, { now: '2027-01-01T10:10:00.000Z' });
  assert.equal(a.DB.db.prepare("SELECT deleted_at FROM guests WHERE key='G-5'").get().deleted_at, null);
});

/* ── the flag off with the binding present: production from the day the binding ships until the lead turns the mirror on ── */
test('binding present, flag OFF: a refresh costs one memoised KV read and nothing else: no D1 call, no copy of the rows', async () => {
  const e = mkEnv(false);
  const s = bigSheet();
  let copies = 0;
  for (const tab of ['events', 'guests', 'leads']) { const v = s[tab].values; const map = v.map.bind(v); v.map = (...a) => { copies++; return map(...a); }; }
  for (let i = 0; i < 20; i++) assert.equal(await mirrorAfterRefresh(e, s), null);
  assert.equal(e.RATE.n.get, 1, '20 refreshes in one isolate inside 5 minutes: ONE read of cfg:d1_mirror');
  assert.equal(e.RATE.n.put, 0);
  assert.equal(e.DB.n.prepares, 0); assert.equal(e.DB.n.queries, 0); assert.equal(e.DB.n.batches, 0);
  assert.equal(copies, 0, 'the 11,100 rows are not copied while the mirror is off');
  /* through the real reader: the snapshot it returns is the sheet, and D1 is untouched */
  _resetSnapshotState(e);
  const raw = await readSnapshot(e, 'probe', { fetchRaw: async () => s });
  assert.equal(raw.guests.values.length, GUESTS);
  assert.equal(e.DB.n.prepares, 0);
  assert.equal(e.RATE.m.has(FLAG_KEY), false, 'nothing here ever sets the flag');
});

test('binding present, flag OFF: the nightly cron stops at the flag: no sheet read, no D1 query, no Slack line', async () => {
  const e = mkEnv(false);
  let reads = 0, posts = 0;
  const r = await reconcileNightly(e, { readSnapshot: async () => { reads++; return bigSheet(); }, slackPost: async () => { posts++; } });
  assert.deepEqual(r, { ok: false, skipped: 'off' });
  assert.equal(reads, 0); assert.equal(posts, 0); assert.equal(e.DB.n.prepares, 0);
  assert.equal(e.RATE.n.get, 1);
  /* without the binding: not even the KV read */
  const rate = kv(ON);
  assert.deepEqual(await reconcileNightly({ RATE: rate }, { readSnapshot: async () => { reads++; return null; } }), { ok: false, skipped: 'no-db' });
  assert.equal(rate.n.get, 0); assert.equal(reads, 0);
});

test('flag ON: the nightly cron reads the sheet fresh, reconciles, posts one line, and keeps its verdict in D1 (status shows it)', async () => {
  const e = mkEnv();
  const s = bigSheet();
  const classes = []; const posts = [];
  const deps = { readSnapshot: async (_e, cls) => { classes.push(cls); return s; }, slackPost: async (_e, text) => { posts.push(text); } };
  const r1 = await reconcileNightly(e, deps);
  assert.equal(r1.ok, true); assert.equal(r1.clean, false);
  const r2 = await reconcileNightly(e, deps);
  assert.equal(r2.clean, true);
  assert.deepEqual(classes, ['probe', 'probe']);
  /* 31/12 gate 2 part A (Richard: a Slack line only when something is wrong): the backfill night posts (counts did not match
     before the pass), the clean night does not. Was: one line every night. */
  assert.equal(posts.length, 1); assert.match(posts[0], /⚠️ guests: גיליון 11100 · D1 לפני 0 · אחרי 11100/);
  assert.equal(r1.posted, true); assert.equal(r2.posted, false); assert.equal(r2.problem, '');
  const st = await status(e);
  assert.equal(st.reconciles.length, 2);
  const last = JSON.parse(st.reconciles[0].note);
  assert.equal(last.clean, true); assert.equal(last.drift, 0); assert.deepEqual(last.before.guests, [GUESTS, GUESTS]);
  assert.equal(JSON.parse(st.reconciles[1].note).clean, false);
  /* a failed fresh read falls back to the cached snapshot; a reader that throws is an answer, not an exception */
  const r3 = await reconcileNightly(e, { readSnapshot: async (_e, cls) => (cls === 'probe' ? null : s), slackPost: async () => {} });
  assert.equal(r3.clean, true);
  const r4 = await reconcileNightly(e, { readSnapshot: async () => { throw new Error('sheet down'); }, slackPost: async () => {} });
  assert.deepEqual(r4, { ok: false, skipped: 'no-snapshot', posted: true });   /* part A: a night that could not be checked says so */
});

/* ── D1 fails: the snapshot reader (boards, sends, dialer) must get the sheet exactly as if D1 were not there ── */
function brokenD1(mode) {
  const n = { prepares: 0, batches: 0 };
  const never = () => new Promise(() => {});
  const fail = () => Promise.reject(new Error('D1_ERROR: ' + mode));
  const stmt = () => ({ bind: () => stmt(), run: mode === 'hang' ? never : fail, all: mode === 'hang' ? never : fail, first: mode === 'hang' ? never : fail });
  return { n,
    prepare: () => { n.prepares++; if (mode === 'throw') throw new Error('D1_ERROR: prepare threw'); return stmt(); },
    batch: () => { n.batches++; return mode === 'hang' ? never() : fail(); } };
}
for (const mode of ['throw', 'reject', 'hang']) {
  test(`D1 broken (${mode}): readSnapshot still returns the sheet with its overlay, caches it, and records no sheet failure`, async () => {
    const e = { DB: brokenD1(mode), RATE: kv(ON) };
    const s = bigSheet();
    const patch = [{ id: 'p1', at: Date.now() + 60e3, ops: [{ k: 'guests', row: 0, cells: { 15: 'PATCHED' } }] }];
    e.RATE.m.set('snappatch', JSON.stringify(patch));
    _resetSnapshotState(e);
    const t0 = Date.now();
    const raw = await readSnapshot(e, 'probe', { fetchRaw: async () => JSON.parse(JSON.stringify(s)) });
    const ms = Date.now() - t0;
    assert.ok(raw, 'the reader got a snapshot');
    assert.equal(raw.guests.values.length, GUESTS);
    assert.equal(raw.events.values.length, EVENTS);
    assert.equal(raw.guests.values[0][15], 'PATCHED', 'the overlay patch is still applied');
    assert.equal(raw.guests.values[1][15], 'מגיע');
    assert.ok(e.DB.n.prepares >= 1, 'the mirror did try');
    assert.ok(e.RATE.m.has('snapcache'), 'the snapshot was cached as on any good read');
    assert.equal(e.RATE.m.has('snapfail'), false, 'a D1 failure is not a sheet failure: no backoff is armed');
    if (mode === 'hang') assert.ok(ms >= 1900 && ms < 4000, `a hung D1 delays the read by the 2 s wait and no more (${ms} ms)`);
    else assert.ok(ms < 1500, `a failing D1 does not slow the read (${ms} ms)`);
    /* the next read works too (the memo was dropped, nothing is poisoned) */
    _resetSnapshotState(e);
    const again = await readSnapshot(e, 'probe', { fetchRaw: async () => JSON.parse(JSON.stringify(s)) });
    assert.equal(again.guests.values.length, GUESTS);
  });
}

test('D1 broken: mirrorSnapshot, reconcile and the nightly cron answer {ok:false} and never throw', async () => {
  for (const mode of ['throw', 'reject']) {
    const e = { DB: brokenD1(mode), RATE: kv(ON) };
    const m = await mirrorSnapshot(e, bigSheet());
    assert.equal(m.ok, false); assert.match(m.error, /D1_ERROR/);
    const r = await reconcile(e, bigSheet(), { quiet: true });
    assert.equal(r.ok, false); assert.equal(r.clean, false);
    let posted = '';
    const nightly = await reconcileNightly(e, { readSnapshot: async () => bigSheet(), slackPost: async (_e, t) => { posted = t; } });
    assert.equal(nightly.ok, false);
    assert.match(posted, /המעבר נכשל/, 'the failure is said in the nightly line');
  }
});

test('the 2 s wait: when the flag read itself is slow, the rows are NOT copied late (the caller has already changed them)', async () => {
  const e = mkEnv();
  const slow = e.RATE.get; e.RATE.get = k => new Promise(r => setTimeout(() => r(slow(k)), 80));
  const s = bigSheet();
  const out = await mirrorAfterRefresh(e, s, { waitMs: 20 });
  assert.deepEqual(out, { ok: false, waiting: true });
  s.guests.values[0][15] = 'PATCHED-BY-THE-CALLER';
  await new Promise(r => setTimeout(r, 150));
  assert.equal(e.DB.n.prepares, 0, 'the late pass was dropped, so a patched row can never reach D1 as "the sheet as read"');
});
