// 17/12/2026 · a paid order whose handler died half-way (no event row, no alert) is found by the ten-minute sweep,
// run once more with the same token, and never twice; nothing is re-run when an invoice may already exist
import test from 'node:test';
import assert from 'node:assert/strict';
import { sweepLostPayments, RAW_PREFIX, MARK_PREFIX, SEEN_KEY, MIN_AGE_MS, MAX_AGE_MS, ALERT_KEY } from '../pay-recover.js';
import { pendKey } from '../pay-direct.js';
import { TECH_ALERT_KEYS, techAlertHold } from '../slack.js';

const kv = (init = {}) => { const m = new Map(Object.entries(init)); return { m,
  get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
  list: async ({ prefix = '', limit = 1000, cursor } = {}) => { const all = [...m.keys()].filter(k => k.startsWith(prefix)).sort(); const from = cursor ? Number(cursor) : 0; const keys = all.slice(from, from + limit).map(name => ({ name })); const end = from + limit >= all.length; return { keys, list_complete: end, cursor: end ? undefined : String(from + limit) }; } }; };

const NOW = Date.parse('2026-12-17T10:00:00Z');
const TOKEN = '11111111-2222-4333-8444-555555555555';
const FLAT = { asmachta: '77001', paymentSum: '99', paymentDesc: '50 מוזמנים בסיס', fullName: 'בדיקה אלף', payerPhone: '0541112233' };
const row = (token, ref) => { const r = new Array(46).fill(''); r[1] = token; r[45] = ref; return r; };

/* the state the 17/12 incident left: the notice, grow:<ref> → token, paid:<token>, token:<token>; no event row */
function lost({ ageMs = 30 * 60e3, flat = FLAT, token = TOKEN, extra = {} } = {}) {
  const at = NOW - ageMs;
  return { RATE: kv({ [RAW_PREFIX + at]: JSON.stringify(flat), ['grow:' + flat.asmachta]: token,
    ['paid:' + token]: JSON.stringify({ tier: 50, sum: '99', at: new Date(at).toISOString() }), ['token:' + token]: JSON.stringify({ phone: '972541112233', ref: flat.asmachta }), ...extra }) };
}
function deps({ rows = [row('other-token', '123')], snapAt = NOW - 60e3, stale = false, result = () => new Response('ok', { status: 200 }) } = {}) {
  const ran = [], alerts = [], logs = [], closed = [];
  const raw = rows ? { events: { values: rows } } : null;
  return { ran, alerts, logs, closed, now: NOW, closeLead: async (e, x) => { closed.push(x); return ['board']; },
    process: async f => { ran.push(f); return result(f); },
    readSnapshot: async () => raw, snapInfo: () => ({ at: new Date(snapAt).toISOString(), stale }),
    isTestPhone: (e, p) => /^9725000050\d\d$/.test(p),
    alert: async (e, where, what, detail, opts) => { alerts.push({ where, what, detail, opts: opts || {} }); },
    log: async (e, x) => { logs.push(x); } };
}
const mark = env => JSON.parse(env.RATE.m.get(MARK_PREFIX + '77001') || 'null');

test('a lost payment is run once more with the same token, and one quiet alert says it was recovered', async () => {
  const env = lost(); const d = deps();
  const r = await sweepLostPayments(env, d);
  assert.deepEqual({ lost: r.lost, recovered: r.recovered, failed: r.failed, held: r.held }, { lost: 1, recovered: 1, failed: 0, held: 0 });
  assert.equal(d.ran.length, 1);
  assert.equal(d.ran[0]._token, TOKEN, 'the token the client already holds');
  assert.equal(d.ran[0]._simulated && d.ran[0]._force, true, 'the forced replay of /api/ipn-replay');
  assert.deepEqual(d.closed.map(x => [x.phone, x.token, x.ref]), [['972541112233', TOKEN, '77001']], 'the lead of a recovered payment is closed, once');
  assert.equal(d.ran[0].asmachta, '77001'); assert.equal(d.ran[0].paymentDesc, FLAT.paymentDesc, 'the notice as Grow sent it');
  assert.equal(mark(env).state, 'done');
  assert.equal(d.alerts.length, 1); assert.equal(d.alerts[0].opts.key, ALERT_KEY); assert.match(d.alerts[0].what, /שוחזר אוטומטית/); assert.match(d.alerts[0].what, /77001/);
  assert.ok(TECH_ALERT_KEYS.includes(ALERT_KEY), 'recovered = the quiet technical lane');
  assert.equal(await techAlertHold({ RATE: kv() }, ALERT_KEY, {}, NOW), true, 'held out of Slack');
  assert.equal(d.logs.filter(l => l.ok).length, 1);
});

test('a second sweep does nothing: no second run, no second alert (with the row still missing, and after the marker alone is left)', async () => {
  const env = lost(); const d = deps();
  await sweepLostPayments(env, d);
  const r2 = await sweepLostPayments(env, { ...d, now: NOW + 10 * 60e3 });
  assert.equal(d.ran.length, 1); assert.equal(d.alerts.length, 1); assert.equal(r2.recovered, 0); assert.equal(r2.looked, 0, 'a settled notice is not opened again');
  env.RATE.m.delete(SEEN_KEY);   /* the memo is a saving, not the guard: the marker alone stops a second run */
  const r3 = await sweepLostPayments(env, { ...d, now: NOW + 20 * 60e3 });
  assert.equal(d.ran.length, 1); assert.equal(d.alerts.length, 1); assert.equal(r3.looked, 1); assert.equal(r3.lost, 0);
});

test('Grow repeating the notice (two raw copies of one reference) still means one run', async () => {
  const env = lost(); env.RATE.m.set(RAW_PREFIX + (NOW - 25 * 60e3), JSON.stringify(FLAT));
  const d = deps();
  const r = await sweepLostPayments(env, d);
  assert.equal(d.ran.length, 1); assert.equal(r.recovered, 1); assert.equal(d.alerts.length, 1);
});

test('younger than 10 minutes, or older than 48 hours: untouched', async () => {
  for (const ageMs of [0, 60e3, MIN_AGE_MS - 1000, MAX_AGE_MS + 1000]) {
    const env = lost({ ageMs }); const d = deps(); const before = env.RATE.m.size;
    const r = await sweepLostPayments(env, d);
    assert.equal(d.ran.length, 0, 'age ' + ageMs); assert.equal(d.alerts.length, 0); assert.equal(r.looked, 0); assert.equal(env.RATE.m.size, before, 'nothing written');
  }
  const env = lost({ ageMs: MIN_AGE_MS + 1000 }); const d = deps();
  await sweepLostPayments(env, d); assert.equal(d.ran.length, 1, 'just past 10 minutes it is taken');
});

test('test payments are skipped: a TEST- reference, a test phone, a simulated notice', async () => {
  for (const flat of [{ ...FLAT, asmachta: 'TEST-9' }, { ...FLAT, asmachta: 'test-10' }, { ...FLAT, payerPhone: '0500005012' }, { ...FLAT, _simulated: true }]) {
    const env = lost({ flat }); const d = deps();
    const r = await sweepLostPayments(env, d);
    assert.equal(d.ran.length, 0, JSON.stringify(flat)); assert.equal(d.alerts.length, 0); assert.equal(r.lost, 0);
    assert.equal([...env.RATE.m.keys()].some(k => k.startsWith(MARK_PREFIX) && k !== SEEN_KEY), false, 'no marker');
  }
});

test('an invoice already exists for the event: no second run (so no second invoice), one loud alert instead, once', async () => {
  for (const extra of [{ ['invoice:' + TOKEN]: JSON.stringify({ number: 4012 }) }, { ['invq:' + TOKEN]: '{}' }, { ['pend:' + TOKEN]: '{}' }, { ['paywa:77001']: '{}' }, { [pendKey('77001')]: JSON.stringify({ ref: '77001' }) }]) {
    const env = lost({ extra }); const d = deps();
    const r = await sweepLostPayments(env, d);
    assert.equal(d.ran.length, 0, Object.keys(extra)[0] + ': the payment path (which issues the invoice) is not entered');
    assert.equal(r.held, 1); assert.equal(mark(env).state, 'held');
    assert.equal(d.alerts.length, 1); assert.notEqual(d.alerts[0].opts.key, ALERT_KEY); assert.equal(d.alerts[0].opts.important, true); assert.match(d.alerts[0].what, /לא הורץ שוב/);
    env.RATE.m.delete(SEEN_KEY);
    await sweepLostPayments(env, { ...d, now: NOW + 10 * 60e3 });
    assert.equal(d.ran.length, 0); assert.equal(d.alerts.length, 1, 'said once');
  }
});

test('the event row exists (by reference or by token): nothing happens', async () => {
  for (const rows of [[row(TOKEN, '')], [row('another', '77001')], [row('another', 77001)]]) {
    const env = lost(); const d = deps({ rows });
    const r = await sweepLostPayments(env, d);
    assert.equal(d.ran.length, 0); assert.equal(d.alerts.length, 0); assert.equal(r.lost, 0); assert.equal(mark(env), null);
  }
});

test('the sheet is unknown (not read, stale, or a copy older than the payment): nothing runs and nothing is marked, the next run looks again', async () => {
  for (const o of [{ rows: null }, { stale: true }, { snapAt: NOW - 3 * 3600e3 }]) {
    const env = lost(); const d = deps(o);
    const r = await sweepLostPayments(env, d);
    assert.equal(d.ran.length, 0); assert.equal(d.alerts.length, 0); assert.equal(r.unknown, 1); assert.equal(mark(env), null); assert.equal(env.RATE.m.has(SEEN_KEY), false);
    const d2 = deps(); await sweepLostPayments(env, d2); assert.equal(d2.ran.length, 1, 'once the sheet is readable it is recovered');
  }
});

test('not a new package (add-on, design, no dedupe key): never run', async () => {
  for (const g of ['addon', 'design', 'design_round', null]) {
    const env = lost(); if (g) env.RATE.m.set('grow:77001', g); else env.RATE.m.delete('grow:77001');
    const d = deps(); await sweepLostPayments(env, d);
    assert.equal(d.ran.length, 0); assert.equal(d.alerts.length, 0);
  }
});

test('the re-run fails or throws: one loud alert, marked, never tried again', async () => {
  for (const result of [() => new Response('writer-failed', { status: 502 }), () => { throw new Error('boom'); }, () => new Response('duplicate', { status: 200 })]) {
    const env = lost(); const d = deps({ result });
    const r = await sweepLostPayments(env, d);
    assert.equal(r.failed, 1); assert.equal(mark(env).state, 'failed'); assert.equal(d.closed.length, 0, 'no lead is closed for a payment that was not recovered');
    assert.equal(d.alerts.length, 1); assert.equal(d.alerts[0].opts.important, true); assert.match(d.alerts[0].what, /נכשל/);
    env.RATE.m.delete(SEEN_KEY);
    await sweepLostPayments(env, { ...d, now: NOW + 10 * 60e3 });
    assert.equal(d.ran.length, 1); assert.equal(d.alerts.length, 1);
  }
});

test('the marker is written before the re-run; a re-run that died too is reported once and not started again', async () => {
  const env = lost(); let during = null;
  const d = deps({ result: () => { during = mark(env); return new Response('ok', { status: 200 }); } });
  await sweepLostPayments(env, d);
  assert.equal(during.state, 'started', 'marked before the payment path is entered');
  /* a re-run that never came back leaves "started" behind */
  const env2 = lost({ extra: { [MARK_PREFIX + '77001']: JSON.stringify({ state: 'started', at: NOW - 20 * 60e3, token: TOKEN }) } }); const d2 = deps();
  const r = await sweepLostPayments(env2, d2);
  assert.equal(d2.ran.length, 0); assert.equal(r.hung, 1); assert.equal(d2.alerts.length, 1); assert.match(d2.alerts[0].what, /לא הסתיימה/); assert.equal(d2.alerts[0].opts.important, true);
  env2.RATE.m.delete(SEEN_KEY);
  await sweepLostPayments(env2, { ...d2, now: NOW + 10 * 60e3 });
  assert.equal(d2.ran.length, 0); assert.equal(d2.alerts.length, 1);
});

test('the listing is read to its end (more than one page), and at most three payments are re-run per sweep', async () => {
  const env = { RATE: kv() };
  for (let i = 0; i < 1100; i++) env.RATE.m.set(RAW_PREFIX + (NOW - 13 * 86400e3 + i), '{}');   /* old notices fill the first page */
  for (let i = 0; i < 5; i++) {
    const at = NOW - 30 * 60e3 + i, tok = TOKEN.slice(0, 35) + i;
    env.RATE.m.set(RAW_PREFIX + at, JSON.stringify({ ...FLAT, asmachta: '8800' + i })); env.RATE.m.set('grow:8800' + i, tok);
  }
  const d = deps();
  const r = await sweepLostPayments(env, d);
  assert.equal(r.lost, 5); assert.equal(d.ran.length, 3);
  const r2 = await sweepLostPayments(env, { ...d, now: NOW + 10 * 60e3 });
  assert.equal(d.ran.length, 5); assert.equal(r2.recovered, 2);
  assert.deepEqual(new Set(d.ran.map(f => f.asmachta)).size, 5);
});
