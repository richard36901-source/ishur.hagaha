// node --test worker/test/scheduled.test.mjs — Richard 29/11 (permanent rule, "חוק קבוע"):
// a guest with no answer reads "מתלבטים" only after an invitation was sent to them. Before that it reads
// "מתוזמן לשליחה" and the מתלבטים counter is 0 until the first send (worker/scheduled.js).
// Pure helpers + buildDashboard + the real Worker /api/status (per-guest WhatsApp state from KV).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { withAccepted } from '../consent.js';
import { termsKey } from '../terms.js';
import { buildDashboard, buildBizStats } from '../dashboard.js';
import { isScheduled, applyScheduled, splitRows, SCHEDULED_HE } from '../scheduled.js';
import { recommend } from '../venue-commit.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, typeof v === 'string' ? v : String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
const OLD = '41630865-537d-446c-abf0-a8bb24cd7019';   /* Shoham's event: kept on the old wording (terms:legacy) */
const NEW = 'aaaaaaaa-2222-3333-4444-555555555555';
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + n * 864e5));
const evRow = (tok, inviteDay) => { const r = Array(47).fill(''); r[1] = tok; r[2] = 'שוהם'; r[3] = '0521234567'; r[4] = 'אולם'; r[5] = 'חתונה'; r[6] = day(30); r[7] = 'כן'; r[31] = 'הכל כלול'; r[34] = 'החתונה'; r[39] = inviteDay; r[40] = day(12); return r; };
/* guests: id [2] · name [3] · phone [4] · seats [5] · send dates [8..10] · rsvp [15] · event [28] */
const gRow = (tok, i, rsvp, sentDate = '') => { const r = Array(47).fill(''); r[2] = 'G' + tok.slice(0, 2) + i; r[3] = 'אורח ' + i; r[4] = '05000000' + String(10 + i); r[5] = '2'; r[8] = sentDate; r[15] = rsvp; r[28] = tok; return r; };
const PH = i => '9725000000' + String(10 + i);
const guestsOf = (tok, sentDate = '') => [gRow(tok, 1, 'מגיע', sentDate), gRow(tok, 2, 'מתלבט', sentDate), gRow(tok, 3, ''), gRow(tok, 4, ''), gRow(tok, 5, '')];
let SNAP;
const snapPre = () => ({ events: { values: [evRow(OLD, day(5)), evRow(NEW, day(5))] }, guests: { values: [...guestsOf(OLD), ...guestsOf(NEW)] }, leads: { values: [] } });
const snapPost = () => ({ events: { values: [evRow(OLD, day(-3)), evRow(NEW, day(-3))] }, guests: { values: [...guestsOf(OLD), ...guestsOf(NEW)] }, leads: { values: [] } });

let realFetch;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async url => new Response(String(url) === 'https://hook.test/status' ? JSON.stringify(SNAP) : '{}'); });
after(() => { globalThis.fetch = realFetch; });
const tokenRec = JSON.stringify({ phone: '972521234567', name: 'שוהם', clientId: 'c1' });
const env = (init = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', RAFFLE: JSON.stringify({ on: false }),
  RATE: kv(withAccepted({ ['token:' + OLD]: tokenRec, ['token:' + NEW]: tokenRec, [termsKey(OLD)]: 'legacy', ...init })) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const post = (e, path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.8' }, body: JSON.stringify(body) }), e, ctx).then(r => r.json().then(j => ({ status: r.status, ...j })));
const stamped = async (e, body) => { const nonce = 'n' + Math.random(), ts = String(Date.now()); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${e.APP_KEY}|${nonce}|${ts}`)); return { ...body, app: 'x', nonce, stamp_ts: ts, sig: [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('') }; };
const status = async (e, tok) => post(e, '/api/status', await stamped(e, { token: tok }));
const byName = j => Object.fromEntries(j.guests.map(g => [g.name, g]));
/* wave 1 went out: the flag + an accepted send (wsent:) for the given guests */
const sentKV = (tok, idx) => Object.fromEntries([['wave:' + tok + ':1', '1'], ...idx.map(i => ['wsent:' + tok + ':1:' + PH(i), '1'])]);

/* ── the rule itself ── */
test('isScheduled: no answer + nothing sent (KV state, sheet date) + we will send to them', () => {
  assert.equal(SCHEDULED_HE, 'מתוזמן לשליחה');
  assert.equal(isScheduled({ status: 'pending', sent: 'none' }), true);
  assert.equal(isScheduled({ status: 'pending' }), true, 'no per-guest state at all (no KV)');
  assert.equal(isScheduled({ status: 'pending', sent: 'sent' }), false);
  assert.equal(isScheduled({ status: 'pending', sent: 'failed' }), false, 'a failed send is "לא נמסר", never scheduled');
  assert.equal(isScheduled({ status: 'pending', sent: 'retrying' }), false);
  assert.equal(isScheduled({ status: 'pending', sheet_sent: true }), false, 'a send date in the sheet = it went out');
  assert.equal(isScheduled({ status: 'pending', sent: 'none', never: true }), false, 'wrong number / opted out / no phone: nothing will be sent, stays מתלבטים');
  for (const st of ['confirmed', 'declined', 'undecided', 'awaiting_call']) assert.equal(isScheduled({ status: st, sent: 'none' }), false, st);
});

test('buildDashboard before the first send: מתלבטים 0, every unanswered guest scheduled; the flag never leaks the sheet mark', () => {
  const s = buildDashboard(NEW, snapPre(), 0, {});
  assert.equal(s.sends.find(x => x.key === 'invite').status, 'scheduled');
  assert.equal(s.totals.pending, 0); assert.equal(s.totals.scheduled, 3); assert.equal(s.totals.scheduled_seats, 6);
  assert.equal(s.totals.confirmed, 1); assert.equal(s.totals.undecided, 1);
  assert.deepEqual(s.guests.map(g => g.scheduled), [false, false, true, true, true]);
  assert.ok(!JSON.stringify(s).includes('_sheet_sent'), 'the sheet mark is not on the wire');
  /* the venue tile still counts everyone invited */
  assert.equal(recommend(s.totals).n, Math.round((2 /* confirmed seats */ + 1 /* undecided record */ + 6 /* scheduled seats */) * 0.7));
  assert.equal(recommend({ ...s.totals, scheduled: 0, scheduled_seats: 0 }).n, Math.round(3 * 0.7), "without the scheduled people the tile would drop them");
});

test('buildDashboard after the first send (sheet dates): the unanswered are מתלבטים, nobody scheduled', () => {
  const raw = snapPost(); for (const r of raw.guests.values) r[8] = day(-3) + ' 10:00';
  const s = buildDashboard(NEW, raw, 0, { 1: true });
  assert.equal(s.sends.find(x => x.key === 'invite').status, 'sent');
  assert.equal(s.totals.pending, 3); assert.equal(s.totals.scheduled, 0);
  assert.ok(s.guests.every(g => g.scheduled === false));
});

test('applyScheduled: idempotent, recounts; an unsent guest after wave 1 is scheduled, one we never message is not', () => {
  const snap = { sends: [{ key: 'invite', status: 'sent' }], totals: { pending: 3 }, guests: [
    { name: 'a', status: 'pending', phone: '0500000013', seats: 2, sent: 'sent' },
    { name: 'b', status: 'pending', phone: '0500000014', seats: 3, sent: 'none' },
    { name: 'c', status: 'pending', phone: '0500000015', seats: 1, sent: 'none' },
    { name: 'd', status: 'pending', phone: '0500000016', seats: 1, sent: 'failed', sent_code: '131026' }] };
  const norm = p => '972' + String(p).replace(/\D/g, '').replace(/^0/, '');
  applyScheduled(snap, { never: new Set(['972500000015']), normPhone: norm });
  applyScheduled(snap, { never: new Set(['972500000015']), normPhone: norm });
  assert.deepEqual(snap.guests.map(g => g.scheduled), [false, true, false, false]);
  assert.equal(snap.totals.scheduled, 1); assert.equal(snap.totals.scheduled_seats, 3); assert.equal(snap.totals.pending, 3);
});

test('sheet-only counts (personal area, ops, admin list): while no guest of the event has a send date, the unanswered are scheduled', () => {
  const pre = guestsOf(NEW), post = guestsOf(NEW).map((r, i) => { if (i === 2) r[8] = '2026-11-01 10:00'; return r; });
  assert.deepEqual(splitRows(pre), { pending: 0, scheduled: 3 }, 'nothing sent (the invitation day passing alone changes nothing)');
  assert.deepEqual(splitRows(post), { pending: 3, scheduled: 0 }, 'one send date = the wave went out; failures are not visible here, so all count as מתלבטים');
  assert.deepEqual(splitRows(undefined), { pending: 0, scheduled: 0 });
  const biz = buildBizStats(snapPre()).events.find(e => e.token === NEW);
  assert.equal(biz.pending, 0); assert.equal(biz.scheduled, 3);
});

/* ── through the Worker: /api/status with the per-guest WhatsApp state ── */
test('/api/status before the first send: מתלבטים 0, 3 scheduled; the legacy-terms event the same (its own words elsewhere)', async () => {
  SNAP = snapPre();
  const e = env();
  for (const tok of [NEW, OLD]) {
    const j = await status(e, tok);
    assert.equal(j.status, 200, JSON.stringify(j).slice(0, 200));
    assert.equal(j.totals.pending, 0, tok); assert.equal(j.totals.scheduled, 3, tok);
    const g = byName(j);
    assert.equal(g['אורח 3'].scheduled, true); assert.equal(g['אורח 3'].status, 'pending', 'the wire keeps status pending');
    assert.equal(g['אורח 1'].scheduled, false); assert.equal(g['אורח 2'].scheduled, false);
    if (tok === OLD) assert.equal(j.terms, 'legacy');
  }
});

test('/api/status after the first send: sent → מתלבטים, failed (131026) and retrying stay failed, nobody scheduled', async () => {
  SNAP = snapPost();
  const e = env({ ...sentKV(NEW, [1, 2, 3]), ['wdead:' + NEW + ':1:' + PH(4)]: '131026', ['wfail:' + NEW + ':1:' + PH(5)]: '1' });
  const j = await status(e, NEW);
  assert.equal(j.status, 200);
  const g = byName(j);
  assert.equal(g['אורח 3'].sent, 'sent'); assert.equal(g['אורח 3'].scheduled, false);
  assert.equal(g['אורח 4'].sent, 'failed'); assert.equal(g['אורח 4'].sent_code, '131026'); assert.equal(g['אורח 4'].scheduled, false);
  assert.equal(g['אורח 5'].sent, 'retrying'); assert.equal(g['אורח 5'].scheduled, false);
  assert.equal(j.totals.pending, 3); assert.equal(j.totals.scheduled, 0);
});

test('/api/status: a guest added after wave 1 (late invite still owed) → scheduled; once sent → מתלבטים', async () => {
  SNAP = snapPost();
  const e = env({ ...sentKV(NEW, [1, 2, 3, 4]), ['lateinv:' + NEW + ':' + PH(5)]: JSON.stringify({ name: 'אורח 5', why: 'outside-hours' }) });
  let j = await status(e, NEW);
  assert.equal(byName(j)['אורח 5'].scheduled, true); assert.equal(j.totals.scheduled, 1); assert.equal(j.totals.pending, 2);
  /* the late invite went out (a fresh Worker env: the board keeps a short cache of its own answer) */
  j = await status(env({ ...sentKV(NEW, [1, 2, 3, 4, 5]) }), NEW);
  assert.equal(byName(j)['אורח 5'].scheduled, false); assert.equal(j.totals.scheduled, 0); assert.equal(j.totals.pending, 3);
});

test('/api/status: the invitation day passed but nothing went out (hold / pause) → still scheduled, מתלבטים 0', async () => {
  SNAP = snapPost();
  const e = env();
  const j = await status(e, NEW);
  assert.equal(j.sends.find(x => x.key === 'invite').status, 'passed');
  assert.equal(j.totals.pending, 0); assert.equal(j.totals.scheduled, 3);
});

test('/api/status: wrong number ("טעות") or opted out after wave 1 → not scheduled (nothing will be sent), stays מתלבטים', async () => {
  SNAP = snapPost();
  const e = env({ ...sentKV(NEW, [1, 2, 3]), ['wrong:' + NEW + ':' + PH(4)]: '1', ['optout:' + PH(5)]: '1' });
  const j = await status(e, NEW), g = byName(j);
  assert.equal(g['אורח 4'].scheduled, false); assert.equal(g['אורח 5'].scheduled, false);
  assert.equal(j.totals.scheduled, 0); assert.equal(j.totals.pending, 3);
});
