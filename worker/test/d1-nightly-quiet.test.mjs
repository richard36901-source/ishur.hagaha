// node --test worker/test/d1-nightly-quiet.test.mjs — 31/12 gate 2, part A.
// Richard: the nightly D1 check posts to Slack only when something is wrong. The sheet-cells P0 stays inside quiet hours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileNightly, reconcile, reconcileProblem, status, DRIFT_ALERT, FLAG_KEY, _resetD1Memo } from '../d1mirror.js';
import { checkSheetCells, ALERT_KEY } from '../sheetcells.js';
import { alert, slackResolve, flushSlackQueue, slackQuietHours, URGENT_ALERT_RE } from '../slack.js';
import { fakeD1, fakeKv } from '../d1/testkit.mjs';

const ON = { [FLAG_KEY]: JSON.stringify({ value: 'on' }) };
const TOK = 'aaaaaaaa-0000-4000-8000-000000000001';
function sheet(guests = 300, edit = {}) {
  const ev = Array(45).fill(''); ev[1] = TOK; ev[2] = 'לקוחה בדיקה';
  const g = [];
  for (let i = 1; i <= guests; i++) { const r = Array(31).fill(''); r[2] = `G-aaaaaaaa-${i}`; r[3] = `דנה בדיקה ${i}`; r[4] = '97250000' + String(1000 + i); r[15] = edit[i] || ''; r[28] = TOK; g.push(r); }
  return { ok: true, events: { values: [ev] }, guests: { values: g }, leads: { values: [['', 'ליד בדיקה', '972500000001']] } };
}
const mk = () => { const e = { DB: fakeD1(), RATE: fakeKv(ON) }; _resetD1Memo(e); return e; };
const deps = (s, posts) => ({ readSnapshot: async () => s, slackPost: async (_e, text) => { posts.push(text); } });

test('a clean night posts NOTHING to Slack; the verdict is in the run log that status returns', async () => {
  const e = mk(); const posts = [];
  await reconcile(e, sheet(), { quiet: true });                      /* the backfill, by hand, quiet */
  const r = await reconcileNightly(e, deps(sheet(), posts));
  assert.equal(r.ok, true); assert.equal(r.clean, true); assert.equal(r.problem, ''); assert.equal(r.posted, false);
  assert.equal(posts.length, 0);
  const st = await status(e);
  const last = JSON.parse(st.reconciles[0].note);
  assert.equal(last.ok, true); assert.equal(last.clean, true); assert.equal(last.problem, '');
});

test('small drift (rows changed between the two reads) is still a quiet night; drift above the threshold posts', async () => {
  assert.equal(DRIFT_ALERT, 100);
  const e = mk(); const posts = [];
  await reconcile(e, sheet(), { quiet: true });
  const some = {}; for (let i = 1; i <= DRIFT_ALERT; i++) some[i] = 'מגיע';
  const r1 = await reconcileNightly(e, deps(sheet(300, some), posts));
  assert.equal(r1.drift, DRIFT_ALERT); assert.equal(r1.ok, true); assert.equal(r1.posted, false); assert.equal(posts.length, 0, 'exactly at the threshold: quiet');
  const more = {}; for (let i = 1; i <= DRIFT_ALERT + 1; i++) more[i] = 'לא מגיע';
  const r2 = await reconcileNightly(e, deps(sheet(300, more), posts));
  assert.equal(r2.drift, DRIFT_ALERT + 1); assert.equal(r2.problem, 'drift'); assert.equal(r2.posted, true);
  assert.equal(posts.length, 1); assert.match(posts[0], /מראת D1/);
});

test('a count that does not match posts, before the pass or after it', async () => {
  const e = mk(); const posts = [];
  await reconcile(e, sheet(), { quiet: true });
  e.DB.db.prepare("INSERT INTO guests (key, raw, hash, first_seen, updated_at) VALUES ('stray', '[]', 'x', 'now', 'now')").run();
  const r = await reconcileNightly(e, deps(sheet(), posts));
  assert.equal(r.problem, 'count-mismatch-before'); assert.equal(posts.length, 1); assert.match(posts[0], /⚠️ guests/);
  assert.equal(reconcileProblem({ ok: false, mirror: { ok: true }, drift: 0 }), 'count-mismatch');
  assert.equal(reconcileProblem({ ok: false, mirror: { ok: false }, drift: 0 }), 'failed');
});

test('a night that could not be checked posts: D1 down, the sheet unreadable, a reader that throws. A switched-off mirror stays silent', async () => {
  const posts = [];
  const broken = { DB: fakeD1({ mode: 'reject' }), RATE: fakeKv(ON) };
  const r1 = await reconcileNightly(broken, deps(sheet(), posts));
  assert.equal(r1.ok, false); assert.equal(posts.length, 1); assert.match(posts[0], /המעבר נכשל/);
  const e = mk();
  const r2 = await reconcileNightly(e, { readSnapshot: async () => null, slackPost: async (_e, t) => { posts.push(t); } });
  assert.deepEqual(r2, { ok: false, skipped: 'no-snapshot', posted: true }); assert.equal(posts.length, 2); assert.match(posts[1], /הבדיקה לא רצה/);
  const r3 = await reconcileNightly(e, { readSnapshot: async () => { throw new Error('boom'); }, slackPost: async (_e, t) => { posts.push(t); } });
  assert.equal(r3.skipped, 'no-snapshot'); assert.equal(posts.length, 3);
  const off = { DB: fakeD1(), RATE: fakeKv() };
  assert.deepEqual(await reconcileNightly(off, deps(sheet(), posts)), { ok: false, skipped: 'off' });
  assert.equal(posts.length, 3, 'off = silent');
});

/* ── the sheet-cells P0 does NOT break quiet hours (Richard's decision, 31/12) ── */
const SA = JSON.stringify({ client_email: 'x@test.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEAuZ\n-----END PRIVATE KEY-----\n' });
async function withClock(iso, fn) {
  const D = Date, T = D.parse(iso);
  class FD extends D { constructor(...a) { a.length ? super(...a) : super(T); } static now() { return T; } }
  globalThis.Date = FD;
  try { return await fn(T); } finally { globalThis.Date = D; }
}
test('the sheet-cells P0 raised in quiet hours is queued, not posted, and goes out with the 09:00 flush; by day it posts at once', async () => {
  assert.equal(URGENT_ALERT_RE.test('הגיליון הראשי מתמלא 87.5% מהמקום בגיליון תפוס'), false, 'the P0 is not on the urgent (break quiet hours) list');
  const posts = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url).startsWith('https://hooks.slack.test/')) { posts.push(JSON.parse(init.body).text); return new Response('ok'); } return new Response('{}', { status: 404 }); };
  try {
    const grid = { tabs: [{ title: 'אורחים לוג הודעות יוצאות', cells: 17500000, rows: 17500000, cols: 1 }], total: 17500000 };
    const run = (env, now) => checkSheetCells(env, { now, alert, resolve: slackResolve, fetcher: async url => String(url).includes('oauth2') ? new Response(JSON.stringify({ access_token: 't', expires_in: 3600 })) : new Response(JSON.stringify({ sheets: grid.tabs.map(t => ({ properties: { title: t.title, gridProperties: { rowCount: t.rows, columnCount: t.cols } } })) })) });
    /* 04:00 UTC cron = 06:00 Israel in winter: quiet hours */
    const night = { GOOGLE_SA: SA, RATE: fakeKv({ 'gsa:token': JSON.stringify({ token: 't', exp: Date.parse('2027-02-01T00:00:00Z') }) }), SLACK_ALERT_HOOK: 'https://hooks.slack.test/x', SLACK_STRICT: '1' };
    await withClock('2027-01-04T04:00:00Z', async T => {
      assert.equal(slackQuietHours(new Date(T)), true);
      const r = await run(night, T);
      assert.equal(r.over, true, JSON.stringify(r));
      assert.equal(posts.length, 0, 'nothing reaches Slack at 06:00');
      const q = JSON.parse(night.RATE.m.get('slackq:list'));
      assert.equal(q.length, 1); assert.match(q[0], /הגיליון הראשי מתמלא/);
      assert.ok(night.RATE.m.has('slackstate:' + ALERT_KEY), 'the condition is open, so it is not lost');
    });
    await withClock('2027-01-04T07:00:00Z', async T => {
      const f = await flushSlackQueue(night, new Date(T));
      assert.equal(f.flushed, 1); assert.equal(posts.length, 1); assert.match(posts[0], /מה קרה בלילה/); assert.match(posts[0], /הגיליון הראשי מתמלא/);
    });
    /* the same alert by day posts at once */
    posts.length = 0;
    const day = { GOOGLE_SA: SA, RATE: fakeKv({ 'gsa:token': JSON.stringify({ token: 't', exp: Date.parse('2027-02-01T00:00:00Z') }) }), SLACK_ALERT_HOOK: 'https://hooks.slack.test/x', SLACK_STRICT: '1' };
    await withClock('2027-01-04T10:00:00Z', async T => {
      await run(day, T);
      assert.equal(posts.length, 1); assert.match(posts[0], /הגיליון הראשי מתמלא/); assert.equal(day.RATE.m.has('slackq:list'), false);
    });
  } finally { globalThis.fetch = realFetch; }
});
