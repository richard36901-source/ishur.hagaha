// node --test worker/test/pay-direct.test.mjs — a paid order becomes an event row without Make (pay-direct.js, 04/12/2026).
// Offline: fake KV, fake Google Sheets (an in-memory tab that applies appends the way USER_ENTERED does), fake Make hook.
// Proves: the row has exactly the columns Make scenario 7150277 writes; one payment never makes two rows (replay, Grow
// retry after an unknown outcome, a row Make already wrote); the switch is off by default and then nothing is written
// here; a failed write is journaled and alerted and never throws; the watchdog opens after 5 minutes and closes itself.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { payDirectWrite, payDirectOn, payTokenFor, payWatch, eventRow, leadMatches, leadFill, findPaidRow, refKey, COL, CFG_KEY, PEND_PREFIX, WATCH_AFTER_MS, slackKeyOf } from '../pay-direct.js';
import { runBrain, CHECKS } from '../brain.js';
import { slackImportant, slackSend, slackResolve } from '../slack.js';
import * as reg from '../automations-registry.js';

const MIN = 60e3;
const TOK = 'aaaaaaaa-1111-4222-8333-444444444444', TOK2 = 'bbbbbbbb-1111-4222-8333-444444444444';
const ON = { [CFG_KEY]: JSON.stringify({ value: 'on' }) };
const GTOK = { 'gsa:tokenrw': JSON.stringify({ token: 'T', exp: Date.now() + 3600e3 }), 'gsa:token': JSON.stringify({ token: 'T', exp: Date.now() + 3600e3 }) };

function kv(init = {}, opt = {}) {
  const m = new Map(Object.entries(init));
  return { m,
    get: async k => { if (opt.failGet && opt.failGet(k)) throw new Error('kv down'); return m.has(k) ? m.get(k) : null; },
    put: async (k, v) => { if (opt.failPut && opt.failPut(k)) throw new Error('kv put failed'); m.set(k, String(v)); },
    delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
/* the cell a USER_ENTERED write leaves behind: digits become a number, null leaves the cell empty */
const entered = v => (v == null ? '' : (/^\d+$/.test(String(v)) && String(v).length < 16 ? Number(v) : v));
function sheet({ events = [], leads = [] } = {}) {
  const st = { events, leads, calls: [], appends: 0, appendMode: 'ok', readMode: 'ok', leadsMode: 'ok' };
  st.fetch = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    st.calls.push({ u, method: init.method || 'GET' });
    if (u.includes('oauth2.googleapis.com')) return json({ access_token: 'T', expires_in: 3600 });
    if (!u.includes('sheets.googleapis.com')) return st.other ? st.other(u, init) : json({});
    assert.match(u, /\/spreadsheets\/SID\//, 'the sheet id comes from env.SHEET_ID');
    assert.equal(init.headers.Authorization, 'Bearer T');
    if (u.includes(':append')) {
      st.appends++;
      assert.match(u, /values\/אירועים!A1:append\?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS$/);
      const mode = typeof st.appendMode === 'function' ? st.appendMode(st.appends) : st.appendMode;
      if (mode === 'throw') throw new Error('network');
      if (mode === '403') return json({ error: 'forbidden' }, 403);
      if (mode === '500') return json({ error: 'backend' }, 500);
      const rows = JSON.parse(init.body).values;
      for (const r of rows) st.events.push(r.map(entered));
      if (mode === '500-applied') return json({ error: 'backend' }, 500);
      const n = st.events.length + 1;
      return json({ updates: { updatedRows: rows.length, updatedRange: `אירועים!A${n}:AT${n}` } });
    }
    if (u.includes('/values/אירועים!A2:AT')) {
      assert.match(u, /valueRenderOption=UNFORMATTED_VALUE/);
      const mode = typeof st.readMode === 'function' ? st.readMode() : st.readMode;
      if (mode === 'throw') throw new Error('network');
      if (mode === '403') return json({}, 403);
      if (mode === '500') return json({}, 500);
      return json({ range: 'אירועים!A2:AT', values: st.events });
    }
    if (u.includes('/values/לידים - לא סגרו!A2:Z')) return st.leadsMode === '500' ? json({}, 500) : json({ values: st.leads });
    return json({}, 404);
  };
  return st;
}
const envOf = (store = {}, extra = {}, opt = {}) => ({ GOOGLE_SA: '{"client_email":"x","private_key":"y"}', SHEET_ID: 'SID', RATE: kv({ ...GTOK, ...store }, opt), ...extra });
const cleanOf = (over = {}) => ({ kind: 'payment', ref: 'GROW-7001', token: TOK, phone: '972501234567', sum: '299', name: 'דנה כהן', email: 'd@x.il', payMethod: 'אשראי',
  plan: '300 מוזמנים פרמיום', planText: 'פרמיום', tier: '300', taxId: '', clientId: 'C-501234567', isNewClient: 'yes', paidAt: '2026-12-04T10:00:00.000Z', ...over });
function harness(store = {}, sheetInit = {}, extra = {}, opt = {}) {
  const g = sheet(sheetInit); const e = envOf(store, extra, opt);
  const made = [], logs = [], alerts = [];
  const deps = { fetcher: g.fetch, makePost: async () => { made.push(1); return h.makeOk; }, logEvent: async (_, r) => { logs.push(r); }, alert: async (_, where, what, detail, o) => { alerts.push({ where, what, detail, o }); } };
  const h = { g, e, made, logs, alerts, deps, makeOk: true, write: (c, more = {}) => payDirectWrite(e, c, { ...deps, ...more }) };
  return h;
}
const runsOf = (e, aid) => [...e.RATE.m.entries()].filter(([k]) => k.startsWith('opsrun:')).map(([, v]) => JSON.parse(v)).filter(r => r.automation_id === aid);
const pend = e => [...e.RATE.m.entries()].filter(([k]) => k.startsWith(PEND_PREFIX)).map(([, v]) => JSON.parse(v));

/* ── the row ─────────────────────────────────────────────────────────────── */
test('the event row has exactly the columns Make\'s addRow writes (A B C D H I Z AF AG AT), everything else is left alone', () => {
  const row = eventRow(cleanOf());
  assert.equal(row.length, 46);
  const filled = Object.fromEntries(row.map((v, i) => [i, v]).filter(([, v]) => v !== null));
  assert.deepEqual(filled, { 0: 'C-501234567', 1: TOK, 2: 'דנה כהן', 3: '972501234567', 7: 'כן', 8: '299',
    25: 'נוצר אוטומטית מתשלום Grow · 2026-12-04T10:00:00.000Z', 31: 'פרמיום', 32: '300', 45: 'GROW-7001' });
  assert.deepEqual({ ...COL }, { clientId: 0, token: 1, name: 2, phone: 3, occasion: 5, paid: 7, sum: 8, note: 25, plan: 31, tier: 32, ref: 45 });
});

test('a payer name that starts like a formula is stripped, as on the way to Make; an empty plan/tier writes nothing', () => {
  const row = eventRow(cleanOf({ name: '=HYPERLINK("http://x","דנה")', planText: '', tier: '' }));
  assert.equal(row[2], 'HYPERLINK("http://x","דנה")');
  assert.equal(row[31], null); assert.equal(row[32], null);
});

test('lead enrichment follows Make: column C contains the phone without 972, only what is missing, occasion for new clients only', () => {
  const L = (name, phone, occ, tier, plan) => { const r = Array(14).fill(''); r[1] = name; r[2] = phone; r[4] = occ; r[5] = tier; r[13] = plan; return r; };
  const leads = [L('אחר', '0509999999', 'ברית', '50', 'בסיס'), L('דנה מהליד', '0501234567', 'חתונה', '200', 'הכל כלול')];
  const hit = leadMatches(leads, '972501234567');
  assert.equal(hit.length, 1);
  assert.deepEqual(leadFill(cleanOf(), hit), { occasion: 'חתונה' }, 'name, plan and tier came with the payment');
  assert.deepEqual(leadFill(cleanOf({ name: '', planText: '', tier: '' }), hit), { name: 'דנה מהליד', occasion: 'חתונה', plan: 'הכל כלול', tier: '200' });
  assert.deepEqual(leadFill(cleanOf({ isNewClient: 'no' }), hit), {}, 'a returning client keeps an empty occasion');
  assert.deepEqual(leadMatches(leads, '972'), [], 'a phone too short to match is never matched against everything');
  const row = eventRow(cleanOf({ planText: '', tier: '' }), leadFill(cleanOf({ planText: '', tier: '' }), hit));
  assert.equal(row[5], 'חתונה'); assert.equal(row[31], 'הכל כלול'); assert.equal(row[32], '200');
});

test('findPaidRow: by reference (a number in the sheet, leading zeros gone) or by token', () => {
  const r = Array(46).fill(''); r[1] = TOK; r[45] = 12345;
  assert.deepEqual(findPaidRow([[], r], { ref: '0012345', token: 'x' }), { row: 3, token: TOK, by: 'ref' });
  assert.equal(findPaidRow([[], r], { ref: 'OTHER', token: TOK }).by, 'token');
  assert.equal(findPaidRow([[], r], { ref: 'OTHER', token: TOK2 }).row, 0);
  assert.equal(findPaidRow([[], r], { ref: '', token: '' }).row, 0, 'empty keys never match an empty cell');
  assert.equal(refKey(' 000 '), '0');
});

/* ── the switch ──────────────────────────────────────────────────────────── */
test('default OFF: the payment goes to Make exactly once and Google is never called', async () => {
  const h = harness();
  assert.equal(await payDirectOn(h.e), false);
  const out = await h.write(cleanOf());
  assert.deepEqual(out, { ok: true, via: 'make' });
  assert.equal(h.made.length, 1); assert.equal(h.g.calls.length, 0); assert.equal(h.g.events.length, 0);
  assert.equal(runsOf(h.e, 'pay_direct').length, 0, 'no ledger run while it is off');
  assert.equal(await payTokenFor(h.e, 'GROW-7001'), null, 'off: tokens are minted as before');
  h.makeOk = false;
  assert.deepEqual(await h.write(cleanOf({ ref: 'GROW-7002' })), { ok: false, via: 'make' });
});

test('the switch needs both the KV flag and GOOGLE_SA; a broken flag reads as off', async () => {
  assert.equal(await payDirectOn(envOf(ON)), true);
  assert.equal(await payDirectOn({ ...envOf(ON), GOOGLE_SA: '' }), false);
  assert.equal(await payDirectOn(envOf({ [CFG_KEY]: '{"value":"off"}' })), false);
  assert.equal(await payDirectOn(envOf({ [CFG_KEY]: 'on' })), false);
  assert.equal(await payDirectOn(envOf(ON, {}, { failGet: k => k === CFG_KEY })), false);
});

/* ── the write ───────────────────────────────────────────────────────────── */
test('ON: one payment → exactly one row with Make\'s columns, Make is not called, the run and the journal record it', async () => {
  const h = harness(ON);
  const out = await h.write(cleanOf());
  assert.equal(out.ok, true); assert.equal(out.via, 'direct'); assert.equal(out.row, 2);
  assert.equal(h.made.length, 0, 'ON means instead of Make');
  assert.equal(h.g.events.length, 1);
  const r = h.g.events[0];
  assert.deepEqual([r[0], r[1], r[2], r[3], r[7], r[8], r[25], r[31], r[32], r[45]],
    ['C-501234567', TOK, 'דנה כהן', 972501234567, 'כן', 299, 'נוצר אוטומטית מתשלום Grow · 2026-12-04T10:00:00.000Z', 'פרמיום', 300, 'GROW-7001']);
  for (const i of [4, 5, 6, 9, 24, 26, 30, 33, 44]) assert.equal(r[i], '', 'column ' + i + ' untouched');
  const runs = runsOf(h.e, 'pay_direct');
  assert.equal(runs.length, 1); assert.equal(runs[0].status, 'ok'); assert.equal(runs[0].triggered_by, 'ipn');
  assert.equal(JSON.parse(runs[0].counts_json).written, 1);
  assert.doesNotMatch(runs[0].summary, /דנה|97250/, 'no payer details in the run summary');
  assert.equal(h.logs.length, 1); assert.equal(h.logs[0].ok, true); assert.match(h.logs[0].action, /נכתבה לגיליון ישירות/);
  assert.equal(h.alerts.length, 0);
  assert.deepEqual(pend(h.e), [], 'a row we saw written is not watched');
  assert.equal(await payTokenFor(h.e, 'GROW-7001'), TOK);
});

test('ON: the same payment again (admin replay, same token) → no second row', async () => {
  const h = harness(ON);
  await h.write(cleanOf());
  const again = await h.write(cleanOf());
  assert.equal(again.ok, true); assert.equal(again.dup, true); assert.equal(again.row, 2);
  assert.equal(h.g.events.length, 1); assert.equal(h.g.appends, 1); assert.equal(h.made.length, 0);
  assert.match(h.logs[1].action, /כבר בגיליון/);
});

test('ON: the same reference with another token (a retry that minted a new one) → still one row, found by the reference', async () => {
  const h = harness(ON);
  await h.write(cleanOf());
  const again = await h.write(cleanOf({ token: TOK2 }));
  assert.equal(again.dup, true); assert.equal(again.by, 'ref');
  assert.equal(h.g.events.length, 1);
});

test('ON: Make already wrote this payment (numeric reference stored as a number) → nothing is appended', async () => {
  const made = Array(46).fill(''); made[1] = TOK2; made[45] = 4455667;
  const h = harness(ON, { events: [made] });
  const out = await h.write(cleanOf({ ref: '04455667' }));
  assert.equal(out.dup, true); assert.equal(h.g.appends, 0); assert.equal(h.g.events.length, 1); assert.equal(h.made.length, 0);
});

test('ON: the lead\'s details fill what the payment did not bring; an unreadable leads tab does not stop the row', async () => {
  const lead = Array(14).fill(''); lead[1] = 'דנה מהליד'; lead[2] = '0501234567'; lead[4] = 'חתונה'; lead[5] = '200'; lead[13] = 'הכל כלול';
  const h = harness(ON, { leads: [lead] });
  await h.write(cleanOf({ planText: '', tier: '' }));
  assert.deepEqual([h.g.events[0][2], h.g.events[0][5], h.g.events[0][31], h.g.events[0][32]], ['דנה כהן', 'חתונה', 'הכל כלול', 200]);
  h.g.leadsMode = '500';
  const out = await h.write(cleanOf({ ref: 'GROW-7003', token: TOK2 }));
  assert.equal(out.ok, true); assert.equal(h.g.events.length, 2); assert.equal(h.g.events[1][5], '');
  assert.match(h.logs[1].detail, /בלי העשרה/);
});

/* ── failures ────────────────────────────────────────────────────────────── */
test('ON: the append fails and the row is not there → journal + alert, no throw, Make is NOT called; the retry reuses the first token and writes one row', async () => {
  const h = harness(ON);
  h.g.appendMode = '500';
  const out = await h.write(cleanOf());
  assert.equal(out.ok, false); assert.equal(out.via, 'direct'); assert.match(out.why, /^append-500/);
  assert.equal(h.made.length, 0, 'an append with an unknown outcome is never handed to a second writer');
  assert.equal(h.g.events.length, 0);
  assert.equal(h.logs.length, 1); assert.equal(h.logs[0].ok, false); assert.equal(h.logs[0].review, true); assert.match(h.logs[0].action, /נכשלה/);
  assert.equal(h.alerts.length, 1); assert.equal(h.alerts[0].where, 'תשלום Grow'); assert.match(h.alerts[0].detail, /ref=GROW-7001/);
  assert.equal(runsOf(h.e, 'pay_direct')[0].status, 'partial');
  assert.equal(pend(h.e).length, 1, 'the watchdog keeps looking for this payment');
  /* Grow retries: the handler asks for the token first */
  assert.equal(await payTokenFor(h.e, 'GROW-7001'), TOK);
  h.g.appendMode = 'ok';
  const retry = await h.write(cleanOf({ token: await payTokenFor(h.e, 'GROW-7001') }));
  assert.equal(retry.ok, true); assert.equal(h.g.events.length, 1); assert.equal(h.g.events[0][1], TOK);
  assert.deepEqual(pend(h.e), []);
});

test('ON: the append answers 500 but was applied → found on the re-read, success, one row; the retry adds nothing', async () => {
  const h = harness(ON);
  h.g.appendMode = '500-applied';
  const out = await h.write(cleanOf());
  assert.equal(out.ok, true); assert.equal(out.confirmed_by, 'reread'); assert.equal(h.g.events.length, 1); assert.equal(h.alerts.length, 0);
  h.g.appendMode = 'ok';
  await h.write(cleanOf({ token: TOK2 }));
  assert.equal(h.g.events.length, 1);
});

test('ON: the network throws on the append and on the re-read → a failure that is reported, never an exception', async () => {
  const h = harness(ON);
  h.g.appendMode = 'throw'; let reads = 0; h.g.readMode = () => (++reads > 1 ? 'throw' : 'ok');
  const out = await h.write(cleanOf());
  assert.equal(out.ok, false); assert.match(out.why, /reread-failed/); assert.equal(h.alerts.length, 1); assert.equal(h.made.length, 0);
});

test('ON: Google refuses (403) on the first attempt → nothing was written, Make takes it once', async () => {
  for (const where of ['read', 'append']) {
    const h = harness(ON);
    if (where === 'read') h.g.readMode = '403'; else h.g.appendMode = '403';
    const out = await h.write(cleanOf());
    assert.deepEqual(out, { ok: true, via: 'make-fallback', why: 'google-refused' }, where);
    assert.equal(h.made.length, 1); assert.equal(h.g.events.length, 0);
    assert.match(h.logs[0].action, /הועבר ל-Make/); assert.equal(h.logs[0].review, true, 'a fallback is always shown for review: the switch is on and Google did not take the write');
    assert.equal(pend(h.e).length, 1, 'a row Make was asked to write is watched');
  }
});

test('ON: no Google token on the first attempt → Make; Make also down → not ok, and the handler\'s own alert covers it', async () => {
  const h = harness(ON); h.e.RATE.m.delete('gsa:tokenrw'); h.e.GOOGLE_SA = '{"client_email":"x"}';
  h.e.RATE.m.set(CFG_KEY, JSON.stringify({ value: 'on' }));
  /* GOOGLE_SA is set but unusable: the flag reads on, the token cannot be made */
  h.makeOk = false;
  const out = await h.write(cleanOf());
  assert.equal(out.via, 'make-fallback'); assert.equal(out.ok, false); assert.equal(out.why, 'no-google-token');
  assert.equal(h.logs[0].review, true);
});

test('ON: a retry (the reference already has a token) that cannot read the sheet is NOT sent to Make', async () => {
  const h = harness(ON);
  h.g.appendMode = '500';
  await h.write(cleanOf());
  h.g.readMode = '500';
  const out = await h.write(cleanOf());
  assert.equal(out.ok, false); assert.match(out.why, /retry-not-sent-to-make/);
  assert.equal(h.made.length, 0); assert.equal(h.alerts.length, 2);
});

test('ON: Google refuses and Make is down too → the retry asks Make AGAIN (a refusal wrote nothing, so the fallback stays open)', async () => {
  const h = harness(ON);
  h.g.appendMode = '403'; h.makeOk = false;
  const first = await h.write(cleanOf());
  assert.deepEqual(first, { ok: false, via: 'make-fallback', why: 'google-refused' });
  h.makeOk = true;   /* Make is back, Google still refuses */
  const retry = await h.write(cleanOf());
  assert.deepEqual(retry, { ok: true, via: 'make-fallback', why: 'google-refused' });
  assert.equal(h.made.length, 2); assert.equal(h.g.events.length, 0);
  /* and a refusal AFTER an append with an unknown outcome is not handed to Make */
  const h2 = harness(ON);
  h2.g.appendMode = '500'; await h2.write(cleanOf());
  h2.g.appendMode = '403';
  const r2 = await h2.write(cleanOf());
  assert.equal(r2.ok, false); assert.match(r2.why, /google-refused:retry-not-sent-to-make/); assert.equal(h2.made.length, 0);
});

test('a KV that throws, or deps that throw, never crash the payment path', async () => {
  const h = harness(ON, {}, {}, { failPut: k => k.startsWith('paypend') || k.startsWith('paydirect') || k.startsWith('opsrun') });
  const out = await h.write(cleanOf(), { logEvent: async () => { throw new Error('journal down'); } });
  assert.equal(out.ok, true); assert.equal(h.g.events.length, 1);
  const off = harness();
  assert.deepEqual(await off.write(cleanOf(), { makePost: async () => { throw new Error('hook down'); } }), { ok: false, via: 'make' });
  assert.deepEqual(await payDirectWrite(off.e, cleanOf()), { ok: false, via: 'make' }, 'no makePost given');
});

/* ── the watchdog ────────────────────────────────────────────────────────── */
test('watchdog: nothing before 5 minutes, one finding after, kept while the sheet is unreadable, gone when the row appears', async () => {
  const h = harness();   /* switch off: the watchdog protects the Make-only path too */
  const T = Date.parse('2026-12-04T10:00:00Z');
  await h.write(cleanOf(), { now: T });
  assert.equal(pend(h.e).length, 1);
  const watch = now => payWatch(h.e, { now, fetcher: h.g.fetch });
  let r = await watch(T + 4 * MIN);
  assert.deepEqual(r.findings, []); assert.equal(h.g.calls.length, 0, 'inside the 5 minutes the sheet is not even read');
  r = await watch(T + WATCH_AFTER_MS + 1000);
  assert.equal(r.findings.length, 1);
  const f = r.findings[0];
  assert.equal(f.id, 'paid_no_row:GROW-7001'); assert.equal(f.status, 'fail'); assert.equal(f.severity, 'P1'); assert.equal(f.slack_key, 'stuck:paid:GROW-nggh');
  assert.match(f.title_he, /שולם ואין אירוע: דנה כהן · ₪299/);
  assert.equal(slackImportant('🚨 *מוח · ' + f.title_he + '*', { key: f.slack_key }), true, 'the key passes the strict Slack gate');
  assert.deepEqual((await watch(T + 20 * MIN)).findings.map(x => x.id), ['paid_no_row:GROW-7001'], 'same id on every tick: one open finding');
  /* the sheet cannot be read: unknown → the open one stays, nothing closes */
  h.g.readMode = '500';
  r = await watch(T + 30 * MIN);
  assert.equal(r.findings.length, 1); assert.match(r.log, /לא נקרא/); assert.equal(pend(h.e).length, 1);
  /* the row arrives (Make caught up, or ipn-replay) */
  h.g.readMode = 'ok';
  const row = Array(46).fill(''); row[1] = TOK; row[45] = 'GROW-7001'; h.g.events.push(row);
  r = await watch(T + 40 * MIN);
  assert.deepEqual(r.findings, []); assert.deepEqual(pend(h.e), []);
  assert.deepEqual((await watch(T + 50 * MIN)).findings, []);
});

test('watchdog: an unreadable sheet never opens a new finding; a row found inside the 5 minutes is simply dropped at the first look', async () => {
  const h = harness();
  const T = Date.parse('2026-12-04T10:00:00Z');
  await h.write(cleanOf(), { now: T });
  h.g.readMode = 'throw';
  assert.deepEqual((await payWatch(h.e, { now: T + 10 * MIN, fetcher: h.g.fetch })).findings, []);
  h.g.readMode = 'ok';
  await h.write(cleanOf({ ref: 'GROW-7009', token: TOK2 }), { now: T + 9 * MIN });
  const row = Array(46).fill(''); row[1] = TOK2; row[45] = 'GROW-7009'; h.g.events.push(row);
  const r = await payWatch(h.e, { now: T + 10 * MIN, fetcher: h.g.fetch });
  assert.deepEqual(r.findings.map(f => f.id), ['paid_no_row:GROW-7001']);
  assert.deepEqual(pend(h.e).map(e => e.ref), ['GROW-7001']);
});

test('watchdog: without GOOGLE_SA it reads the snapshot the brain already has; a retry with a new token replaces the entry and keeps its age', async () => {
  const e = { RATE: kv() };
  const T = Date.parse('2026-12-04T10:00:00Z');
  await payDirectWrite(e, cleanOf(), { now: T, makePost: async () => false });
  await payDirectWrite(e, cleanOf({ token: TOK2 }), { now: T + 2 * MIN, makePost: async () => true });
  assert.deepEqual(pend(e).map(x => [x.ref, x.token, x.at]), [['GROW-7001', TOK2, T]]);
  const row = Array(46).fill(''); row[1] = 'other';
  let snap = { events: { values: [row] } };
  const d = { now: T + 6 * MIN, fetchSnapshot: async () => snap };
  assert.equal((await payWatch(e, d)).findings.length, 1);
  assert.equal((await payWatch(e, { ...d, fetchSnapshot: async () => null })).findings.length, 1, 'no snapshot = unknown');
  const mine = Array(46).fill(''); mine[1] = TOK2; snap = { events: { values: [row, mine] } };
  assert.deepEqual((await payWatch(e, d)).findings, []);
});

test('brain check paid_no_row: one Slack line when it opens, silent while open, one close under the same key', async () => {
  assert.ok(CHECKS.some(c => c.id === 'paid_no_row'));
  assert.ok(reg.AUTOMATIONS.find(n => n.id === 'brain_health').checks.includes('paid_no_row'));
  assert.ok(reg.AUTOMATIONS.some(n => n.id === 'pay_direct'));
  const h = harness();
  const T = Date.parse('2026-12-04T10:00:00Z');
  await h.write(cleanOf(), { now: T });
  const slack = [], resolved = [];
  const d = { ilDate: () => '2026-12-04', fetch: h.g.fetch, auditQueryEx: async () => ({ items: [] }), snapshotCached: async () => null,
    slackSend: async (_, t, o) => { slack.push({ t, key: o.key }); }, resolveSlack: async (_, k) => { resolved.push(k); } };
  const tick = now => runBrain(h.e, d, { only: 'paid_no_row', now, sleep: async () => {} });
  await tick(T + 2 * MIN);
  assert.equal(slack.length, 0);
  await tick(T + 10 * MIN);
  assert.equal(slack.length, 1); assert.equal(slack[0].key, 'stuck:paid:GROW-nggh'); assert.match(slack[0].t, /שולם ואין אירוע/);
  await tick(T + 20 * MIN); await tick(T + 30 * MIN);
  assert.equal(slack.length, 1, 'one alert');
  const row = Array(46).fill(''); row[1] = TOK; row[45] = 'GROW-7001'; h.g.events.push(row);
  await tick(T + 40 * MIN);
  assert.deepEqual(resolved, ['stuck:paid:GROW-nggh']);
  assert.equal(JSON.parse(h.e.RATE.m.get('brain:finding:paid_no_row:GROW-7001')).state, 'resolved');
});

/* ── through the real payment notice ─────────────────────────────────────── */
let realFetch, G, hookCalls;
beforeEach(() => { realFetch = globalThis.fetch; G = sheet(); hookCalls = [];
  G.other = (u, init) => { if (u === 'https://hook.test/growin') { hookCalls.push(JSON.parse(init.body)); return new Response('Accepted'); } return json({}); };
  globalThis.fetch = G.fetch; });
afterEach(() => { globalThis.fetch = realFetch; });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const ipn = (e, body) => worker.fetch(new Request('https://go.ishur.io/api/grow-ipn?k=gk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), e, ctx);
const PAY = { paymentDesc: '100 מוזמנים בסיס', paymentSum: '99', asmachta: 'GROW-8801', payerPhone: '0501234567', fullName: 'רון לוי' };

test('the real Slack gate in strict mode: two payments with all-digit references and the same payer text → two lines, two separate closes', async () => {
  const h = harness({}, {}, { SLACK_ALERT_HOOK: 'https://hook', SLACK_STRICT: '1' });
  const posts = [];
  G.other = (u, init) => { if (u === 'https://hook') posts.push(JSON.parse(init.body).text); return json({}); };
  const T = Date.parse('2026-12-04T10:00:00Z');
  await h.write(cleanOf({ ref: '48211907', name: '', token: TOK }), { now: T });
  await h.write(cleanOf({ ref: '48211908', name: '', token: TOK2 }), { now: T });
  assert.notEqual(slackKeyOf('48211907'), slackKeyOf('48211908'));
  assert.doesNotMatch(slackKeyOf('48211907'), /\d/, 'no digit left for the mute to collapse');
  const d = { ilDate: () => '2026-12-04', fetch: h.g.fetch, auditQueryEx: async () => ({ items: [] }), snapshotCached: async () => null,
    slackSend: (e, t, o) => slackSend(e, t, o), resolveSlack: (e, k) => slackResolve(e, k) };
  const tick = now => runBrain(h.e, d, { only: 'paid_no_row', now, sleep: async () => {} });
  await tick(T + 10 * MIN);
  assert.equal(posts.filter(t => /שולם ואין אירוע/.test(t)).length, 2, 'each payment gets its own line');
  await tick(T + 20 * MIN);
  assert.equal(posts.filter(t => /שולם ואין אירוע/.test(t)).length, 2, 'and only one');
  const row = Array(46).fill(''); row[1] = TOK; row[45] = 48211907; h.g.events.push(row);
  /* closes are read from the gate's own state: the "נפתר" line itself is not urgent, so at night it waits for 09:00 */
  const open = ref => h.e.RATE.m.has('slackstate:' + slackKeyOf(ref));
  assert.equal(open('48211907') && open('48211908'), true);
  await tick(T + 30 * MIN);
  assert.equal(open('48211907'), false, 'the first closes alone'); assert.equal(open('48211908'), true);
  assert.equal(pend(h.e).length, 1);
  const row2 = Array(46).fill(''); row2[1] = TOK2; row2[45] = 48211908; h.g.events.push(row2);
  await tick(T + 40 * MIN);
  assert.equal(open('48211908'), false);
  assert.equal(pend(h.e).length, 0);
});


test('/api/grow-ipn, switch ON: the payment lands as one row in the sheet, Make is not posted to, and the same notice again adds nothing', async () => {
  const e = envOf(ON, { GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/growin', ADMIN_KEY: 'k' });
  const r = await ipn(e, PAY);
  assert.equal(r.status, 200); assert.equal(await r.text(), 'ok');
  const tok = e.RATE.m.get('grow:GROW-8801');
  assert.match(String(tok), /^[0-9a-f-]{36}$/);
  assert.equal(hookCalls.length, 0);
  assert.equal(G.events.length, 1);
  const row = G.events[0];
  assert.deepEqual([row[0], row[1], row[2], row[3], row[7], row[8], row[31], row[32], row[45]], ['C-501234567', tok, 'רון לוי', 972501234567, 'כן', 99, 'בסיס', 100, 'GROW-8801']);
  assert.match(row[25], /^נוצר אוטומטית מתשלום Grow · 20\d\d-/);
  assert.match(JSON.parse(e.RATE.m.get('token:' + tok)).phone, /^972501234567$/, 'the token record is the handler\'s, unchanged');
  const again = await ipn(e, PAY);
  assert.equal(await again.text(), 'duplicate');
  assert.equal(G.events.length, 1);
});

test('/api/grow-ipn, switch ON, the write fails then Grow retries: 502 first, then the SAME token and exactly one row', async () => {
  const e = envOf(ON, { GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/growin', ADMIN_KEY: 'k' });
  G.appendMode = '500';
  const r1 = await ipn(e, PAY);
  assert.equal(r1.status, 502);
  assert.equal(e.RATE.m.has('grow:GROW-8801'), false, 'the dedupe key is forgotten so the retry is accepted');
  const first = await payTokenFor(e, 'GROW-8801');
  assert.match(String(first), /^[0-9a-f-]{36}$/);
  G.appendMode = 'ok';
  const r2 = await ipn(e, PAY);
  assert.equal(r2.status, 200);
  assert.equal(e.RATE.m.get('grow:GROW-8801'), first);
  assert.equal(G.events.length, 1); assert.equal(G.events[0][1], first);
  assert.equal(hookCalls.length, 0);
});

test('/api/grow-ipn, switch OFF (the default): Make gets the same clean payload as before and Google is not touched', async () => {
  const e = envOf({}, { GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/growin', ADMIN_KEY: 'k' });
  const r = await ipn(e, PAY);
  assert.equal(r.status, 200); assert.equal(await r.text(), 'ok');
  assert.equal(hookCalls.length, 1);
  const c = hookCalls[0];
  assert.deepEqual([c.kind, c.ref, c.phone, c.sum, c.name, c.planText, c.tier, c.clientId, c.isNewClient], ['payment', 'GROW-8801', '972501234567', '99', 'רון לוי', 'בסיס', '100', 'C-501234567', 'yes']);
  assert.equal(c.token, e.RATE.m.get('grow:GROW-8801'));
  assert.equal(G.calls.filter(x => x.u.includes('sheets.googleapis.com')).length, 0);
  assert.equal(G.events.length, 0);
  assert.equal(pend(e).length, 1, 'the watchdog is told about the payment in the Make-only mode too');
});
