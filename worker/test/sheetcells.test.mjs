// node --test worker/test/sheetcells.test.mjs — 31/12 the daily cell count of the main workbook (the 30/12 outage: Google's 20M-cell limit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { gridTotals, readGrid, checkSheetCells, handleSheetCells, CELL_LIMIT, ALERT_AT, LAST_KEY, ALERT_KEY, CHECK_FAIL_KEY } from '../sheetcells.js';
import { alert, slackResolve, slackImportant, TECH_ALERT_KEYS } from '../slack.js';
import { PROD_SHEET_ID } from '../gsheets.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const SA = JSON.stringify({ client_email: 'reader@test.iam.gserviceaccount.com', private_key: privateKey });
function kv(init = {}) {
  const m = new Map(Object.entries(init)); const n = { get: 0, put: 0 };
  return { m, n, get: async k => { n.get++; return m.has(k) ? m.get(k) : null; }, put: async (k, v) => { n.put++; m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
}
const tab = (title, rowCount, columnCount) => ({ properties: { title, gridProperties: { rowCount, columnCount } } });
/* the real workbook as Google answered on 31/12/2026 (titles and grid sizes only) */
const REAL = { sheets: [tab('אורחים', 11118, 32), tab('אירועים', 1081, 50), tab('לקוחות', 1067, 35), tab('לידים - לא סגרו', 1048, 27), tab(' לקוחות לוג הודעות יוצאות', 9302, 26),
  tab('אורחים לוג הודעות יוצאות', 71873, 19), tab('הסרות', 2538, 26), tab('מוח שירות', 100, 4), tab('יומן מערכת', 40798, 10), tab('חשבוניות', 998, 26), tab('תנועה יומית', 1000, 26),
  tab('לוג שיחות', 8216, 16), tab('תור שיחות', 7549, 26), tab('ביקורת', 2, 26), tab('משוב סוף אירוע', 1000, 26), tab('כספים', 493, 26), tab('סיכום', 231, 18)] };
/* a fake Google: the token endpoint and spreadsheets.get */
function google(body, { status = 200, log = [] } = {}) {
  const f = async (url, init) => {
    const u = String(url); log.push(u);
    if (u.includes('oauth2.googleapis.com')) return new Response(JSON.stringify({ access_token: 'T-1', expires_in: 3600 }), { status: 200 });
    assert.equal(init.headers.Authorization, 'Bearer T-1');
    return new Response(JSON.stringify(typeof body === 'function' ? body() : body), { status });
  };
  f.log = log; return f;
}
const NOON = Date.parse('2027-01-04T12:00:00+02:00');   /* a Monday noon in Israel: not quiet hours */
const DAY = 86400e3;

test('gridTotals: rows × columns of every tab, empty cells included; the real workbook of 31/12 is 2,979,980 cells', () => {
  const g = gridTotals(REAL);
  assert.equal(g.total, 2979980);
  assert.equal(g.tabs[0].title, 'אורחים לוג הודעות יוצאות'); assert.equal(g.tabs[0].cells, 71873 * 19);
  assert.equal(g.tabs.length, 17);
  assert.equal(gridTotals(null), null); assert.equal(gridTotals({}), null); assert.equal(gridTotals({ sheets: [] }), null);
  assert.equal(gridTotals({ sheets: [{ properties: { title: 'x', gridProperties: { rowCount: 'many', columnCount: 3 } } }] }), null, 'a malformed grid is no answer, not zero');
  assert.deepEqual(gridTotals({ sheets: [{ properties: { title: 'chart' } }, tab('a', 10, 5)] }), { total: 50, tabs: [{ title: 'a', rows: 10, cols: 5, cells: 50 }] });
});

test('readGrid: ONE cheap request (grid sizes only, no cell data) with the read-only token; nothing without the key', async () => {
  const f = google(REAL);
  const env = { GOOGLE_SA: SA, RATE: kv() };
  const g = await readGrid(env, f);
  assert.equal(g.total, 2979980);
  const calls = f.log.filter(u => u.includes('sheets.googleapis.com'));
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith(`https://sheets.googleapis.com/v4/spreadsheets/${PROD_SHEET_ID}?fields=`));
  assert.equal(decodeURIComponent(calls[0].split('fields=')[1]), 'sheets.properties(title,gridProperties(rowCount,columnCount))');
  assert.ok(!calls[0].includes('includeGridData') && !calls[0].includes('values'));
  assert.equal(await readGrid({ RATE: kv() }, f), null);
  assert.equal(await readGrid({ GOOGLE_SA: SA, RATE: kv() }, google({ error: 'x' }, { status: 500 })), null);
  assert.equal(await readGrid({ GOOGLE_SA: SA, RATE: kv(), SHEET_ID: 'OTHER' }, google({ sheets: [tab('a', 2, 2)] })).then(x => x.total), 4);
});

test('under 85%: no alert, the reading is stored, and the second call the same day reads Google not at all', async () => {
  const f = google(REAL); const alerts = [];
  const env = { GOOGLE_SA: SA, RATE: kv() };
  const deps = { fetcher: f, now: NOON, alert: async (...a) => { alerts.push(a); } };
  const r = await checkSheetCells(env, deps);
  assert.equal(r.ok, true); assert.equal(r.total, 2979980); assert.equal(r.pct, 14.9); assert.equal(r.over, false);
  assert.equal(alerts.length, 0);
  const last = JSON.parse(env.RATE.m.get(LAST_KEY));
  assert.equal(last.day, '2027-01-04'); assert.equal(last.total, 2979980); assert.equal(last.alerted, false); assert.equal(last.tabs.length, 5);
  const n = f.log.length;
  const again = await checkSheetCells(env, { ...deps, now: NOON + 3600e3 });
  assert.deepEqual(again, { ok: true, skipped: 'done-today', total: 2979980, pct: 14.9 });
  assert.equal(f.log.length, n, 'at most once a day');
  await checkSheetCells(env, { ...deps, now: NOON + DAY });
  assert.equal(f.log.filter(u => u.includes('sheets.googleapis.com')).length, 2, 'the next day it reads again');
});

test('the threshold is "more than 85% of 20,000,000": exactly 17,000,000 is quiet, 17,000,001 alerts P0 with the stable key', async () => {
  assert.equal(CELL_LIMIT, 20000000); assert.equal(ALERT_AT, 0.85);
  for (const [cells, expect] of [[17000000, 0], [17000001, 1]]) {
    const alerts = [];
    const env = { GOOGLE_SA: SA, RATE: kv() };
    const r = await checkSheetCells(env, { fetcher: google({ sheets: [tab('אורחים לוג הודעות יוצאות', cells - 1000, 1), tab('אורחים', 100, 10)] }), now: NOON, alert: async (...a) => { alerts.push(a); } });
    assert.equal(r.over, !!expect); assert.equal(alerts.length, expect, String(cells));
    if (expect) {
      const [, where, what, detail, opts] = alerts[0];
      assert.equal(where, 'הגיליון הראשי מתמלא');
      assert.match(what, /85% מהמקום בגיליון תפוס: 17,000,001 מתוך 20,000,000 תאים/);
      assert.match(detail, /אורחים לוג הודעות יוצאות: 16,999,001 תאים/);
      assert.equal(opts.key, ALERT_KEY); assert.equal(opts.key, 'sheet_cells'); assert.equal(opts.sev, 'P0'); assert.equal(opts.level, 85);
      assert.deepEqual(opts.bands, [85, 90, 95, 98]); assert.ok(opts.action);
      assert.equal(JSON.parse(env.RATE.m.get(LAST_KEY)).alerted, true);
    }
  }
});

test('through the REAL alert() and Slack gate (strict mode on, as in production): one post when it opens, silence while it stands, a post on each band up, closed once', async () => {
  assert.equal(slackImportant('⚠️ *הגיליון הראשי מתמלא*\n\n…', { key: 'sheet_cells' }), true, 'strict Slack lets this key through');
  assert.equal(TECH_ALERT_KEYS.includes('sheet_cells'), false, 'the P0 is never held in the quiet technical lane');
  const posts = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url).startsWith('https://hooks.slack.test/')) { posts.push(JSON.parse(init.body).text); return new Response('ok'); } return new Response('{}', { status: 404 }); };
  try {
    const env = { GOOGLE_SA: SA, RATE: kv(), SLACK_ALERT_HOOK: 'https://hooks.slack.test/x', SLACK_STRICT: '1' };
    let cells = 17500000;   /* 87.5% */
    const f = google(() => ({ sheets: [tab('אורחים לוג הודעות יוצאות', cells, 1)] }));
    const run = day => checkSheetCells(env, { fetcher: f, now: NOON + day * DAY, alert, resolve: slackResolve });
    await run(0);
    assert.equal(posts.length, 1, 'OPEN posts');
    assert.match(posts[0], /הגיליון הראשי מתמלא/); assert.match(posts[0], /87\.5% מהמקום בגיליון תפוס/); assert.match(posts[0], /מה לעשות/);
    await run(1); await run(2);
    assert.equal(posts.length, 1, 'the same condition the next days: silent');
    cells = 18100000;   /* 90.5%: a band up */
    await run(3);
    assert.equal(posts.length, 2, 'WORSE posts, even though the title was posted before'); assert.match(posts[1], /90\.5%/);
    cells = 19700000;   /* 98.5% */
    await run(4);
    assert.equal(posts.length, 3);
    cells = 9000000;    /* rows were deleted */
    assert.ok(env.RATE.m.has('slackstate:sheet_cells'), 'the condition is open in the gate');
    await run(5);
    /* CLOSE: the gate closes the condition once. In strict mode a "resolved" line is not a Slack post of its own: it goes to the
       notifications centre and the 09:00 digest ("נפתר בלילה"), like every other resolved condition. */
    assert.equal(env.RATE.m.has('slackstate:sheet_cells'), false, 'closed');
    assert.ok([...env.RATE.m.keys()].some(k => k.startsWith('slackclosed:')), 'and listed for the morning digest');
    assert.equal(posts.length, 3);
    assert.equal(JSON.parse(env.RATE.m.get(LAST_KEY)).alerted, false);
    await run(6);
    assert.equal(posts.length, 3);
    cells = 17500000;
    await run(7);
    assert.equal(posts.length, 4, 'it fills up again: a new OPEN posts');
    assert.equal(JSON.parse(env.RATE.m.get(LAST_KEY)).alerted, true);
  } finally { globalThis.fetch = realFetch; }
});

test('Google does not answer: no P0, a quiet technical alert, and the check is not repeated that day', async () => {
  assert.ok(TECH_ALERT_KEYS.includes(CHECK_FAIL_KEY));
  const alerts = [];
  const env = { GOOGLE_SA: SA, RATE: kv() };
  const f = google({ error: { code: 503 } }, { status: 503 });
  const r = await checkSheetCells(env, { fetcher: f, now: NOON, alert: async (...a) => { alerts.push(a); } });
  assert.deepEqual(r, { ok: false, error: 'read-failed' });
  assert.equal(alerts.length, 1); assert.equal(alerts[0][4].key, CHECK_FAIL_KEY); assert.notEqual(alerts[0][4].sev, 'P0');
  const n = f.log.length;
  assert.equal((await checkSheetCells(env, { fetcher: f, now: NOON + 60e3, alert: async (...a) => { alerts.push(a); } })).skipped, 'done-today');
  assert.equal(f.log.length, n); assert.equal(alerts.length, 1);
  /* a broken reading never erases the last good one's "alerted" state */
  const env2 = { GOOGLE_SA: SA, RATE: kv({ [LAST_KEY]: JSON.stringify({ day: '2027-01-03', total: 18000000, pct: 90, alerted: true }) }) };
  await checkSheetCells(env2, { fetcher: f, now: NOON, alert: async () => {} });
  assert.equal(JSON.parse(env2.RATE.m.get(LAST_KEY)).alerted, true);
});

test('not configured: without the Google key or without KV nothing is read and nothing is written; a throwing dependency is an answer', async () => {
  const f = google(REAL);
  const rate = kv();
  assert.deepEqual(await checkSheetCells({ RATE: rate }, { fetcher: f }), { ok: false, skipped: 'no-sa' });
  assert.deepEqual(await checkSheetCells({ GOOGLE_SA: SA }, { fetcher: f }), { ok: false, skipped: 'no-kv' });
  assert.equal(f.log.length, 0); assert.equal(rate.n.get, 0); assert.equal(rate.n.put, 0);
  const r = await checkSheetCells({ GOOGLE_SA: SA, RATE: kv() }, { fetcher: google({ sheets: [tab('a', 19000000, 1)] }), now: NOON, alert: async () => { throw new Error('slack down'); } });
  assert.equal(r.ok, true); assert.equal(r.over, true);
});

test('POST /api/sheet-cells: admin only; the last reading; run:true reads now even if today was done', async () => {
  const f = google(REAL); const realFetch = globalThis.fetch; globalThis.fetch = f;
  try {
    const env = { GOOGLE_SA: SA, RATE: kv() };
    const d = { isAdmin: (_e, k) => k === 'adm', deny: (s, why) => new Response(JSON.stringify({ ok: false, error: why }), { status: s }), okJson: p => new Response(JSON.stringify(p)), alert: async () => {}, resolve: async () => {} };
    const call = async b => { const r = await handleSheetCells(new Request('https://x/api/sheet-cells', { method: 'POST', body: JSON.stringify(b) }), env, '', d); return { status: r.status, body: await r.json() }; };
    assert.equal((await call({ admin_key: 'no', run: true })).status, 403);
    assert.equal(f.log.length, 0);
    assert.deepEqual((await call({ admin_key: 'adm' })).body, { ok: true, limit: 20000000, alert_at: 0.85, last: null });
    const r1 = await call({ admin_key: 'adm', run: true });
    assert.equal(r1.body.total, 2979980); assert.equal(r1.body.over, false);
    const r2 = await call({ admin_key: 'adm', run: true });
    assert.equal(r2.body.total, 2979980, 'run:true is not stopped by the once-a-day guard');
    assert.equal((await call({ admin_key: 'adm' })).body.last.total, 2979980);
  } finally { globalThis.fetch = realFetch; }
});
