// node --test worker/test/calls-totals.test.mjs
// Synthetic data only: no real names or phones (public repo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callView, aggregateDay, periodsOf, sumPeriods, buildTotals, handleCallsTotals, handleCallLink, aggKey, mmss, MAX_BUILD, _resetMem } from '../calls-totals.js';
import { rowFromAudit, toCsv, handleCallsLog } from '../calls-log.js';

const at = (day, hh, mm = 0) => Date.parse(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+02:00`);
let seq = 0;
const rec = (day, hh, data = {}, extra = {}) => { const id = ++seq; return { kind: 'call', ts: at(day, hh), area: 'שיר', phone: '972500000' + String(id).padStart(3, '0').slice(-3), token: 'aaaaaaaa-0000', cost: 0, detail: '',
  data: { call_id: 'call_t' + String(id).padStart(6, '0'), guest_name: 'אורח ' + id, guest_id: 'G' + id, event_name: 'אירוע א', outcome: '', answer: '', duration_s: 0, disconnection: 'dial_no_answer', agent: 'שיר', ...data }, ...extra }; };
const answered = (day, hh, sec, cost, data = {}) => rec(day, hh, { outcome: 'מגיע', answer: 'ענה', duration_s: sec, disconnection: 'user_hangup', ...data }, { cost });

function kvMock(init = {}) {
  const m = new Map(Object.entries(init)); const log = { get: 0, put: [] };
  return { m, log, get: async k => { log.get++; return m.has(k) ? m.get(k) : null; }, put: async (k, v) => { log.put.push(k); m.set(k, v); }, delete: async k => { m.delete(k); } };
}
const okJson = o => o, deny = (s, why) => ({ denied: s, why });

/* ── per-call view ── */
test('callView: the audit cost is already ₪ and is not converted again; no stored cost → null', () => {
  assert.equal(callView(rowFromAudit(answered('2026-11-20', 10, 65, 0.74))).cost_ils, 0.74);
  assert.equal(callView(rowFromAudit(answered('2026-11-20', 10, 65, 0))).cost_ils, null);
  assert.equal(callView(rowFromAudit(rec('2026-11-20', 10))).cost_ils, null);
  assert.equal(callView({ src: 'sheet', cost: 0.2, duration_s: 10 }).cost_ils, null, 'the old sheet tab is another unit: never shown as ₪');
});
test('callView: duration mm:ss', () => {
  assert.equal(callView(rowFromAudit(answered('2026-11-20', 10, 65, 0.5))).duration, '1:05');
  assert.equal(mmss(0), '0:00'); assert.equal(mmss(599.6), '10:00');
});
test('callView: the result in plain Hebrew, one vocabulary with the ops call centre', () => {
  const v = (data, extra) => callView(rowFromAudit(rec('2026-11-20', 10, data, extra)));
  assert.deepEqual([v({ outcome: 'מגיע', answer: 'ענה', duration_s: 30, disconnection: 'user_hangup', party: 3 }).result_he, v({ outcome: 'מגיע', answer: 'ענה', duration_s: 30, disconnection: 'user_hangup' }).result_he], ['מגיע 3', 'מגיע']);
  assert.equal(v({ outcome: 'לא מגיע', answer: 'ענה', duration_s: 20, disconnection: 'user_hangup' }).result_he, 'לא מגיע');
  assert.equal(v({ outcome: 'מתלבט', answer: 'ענה', duration_s: 20, disconnection: 'user_hangup' }).result_he, 'אולי');
  assert.equal(v({ answer: 'לא ענה' }).result_he, 'לא ענה');
  assert.equal(v({ disconnection: 'voicemail_reached', duration_s: 12 }).result_he, 'תא קולי');
  assert.equal(v({ disconnection: 'dial_failed' }).result_he, 'נכשלה');
  const unclear = v({ outcome: '__keep__', answer: 'שיחה ללא תוצאה ברורה', duration_s: 22, disconnection: 'user_hangup' });
  assert.deepEqual([unclear.result, unclear.result_he], ['review', 'לבדיקה']);
  assert.equal(v({ answer: 'לחייג שוב', duration_s: 15, disconnection: 'user_hangup' }).result_he, 'לחזור אליו');
});
test('rowFromAudit carries the party size the call recorded (0 when the record has none)', () => {
  assert.equal(rowFromAudit(rec('2026-11-20', 10, { party: 4 })).party, 4);
  assert.equal(rowFromAudit(rec('2026-11-20', 10)).party, 0);
});

/* ── aggregation ── */
test('aggregateDay: calls, answered, seconds, ₪; the QA notes (area בקרה) are not calls; another day is not counted', () => {
  const recs = [answered('2026-11-20', 10, 60, 0.5), answered('2026-11-20', 11, 90, 0.7), rec('2026-11-20', 12),
    { kind: 'call', ts: at('2026-11-20', 13), area: 'בקרה', data: { call_id: 'call_x', agent: 'שיר' } }, answered('2026-11-19', 10, 600, 9)];
  assert.deepEqual(aggregateDay(recs, '2026-11-20'), { calls: 3, answered: 2, sec: 150, cost: 1.2 });
});
test('periods: today, the last 7 days, the calendar month, since the log began — clamped to the start', () => {
  assert.deepEqual(periodsOf('2026-11-28'), { today: ['2026-11-28', '2026-11-28'], week: ['2026-11-22', '2026-11-28'], month: ['2026-11-01', '2026-11-28'], all: ['2026-10-22', '2026-11-28'] });
  assert.deepEqual(periodsOf('2026-10-24').week, ['2026-10-22', '2026-10-24']);
  assert.deepEqual(periodsOf('2026-10-24').month, ['2026-10-22', '2026-10-24']);
  assert.deepEqual(periodsOf('2026-12-01').month, ['2026-12-01', '2026-12-01']);
  assert.deepEqual(periodsOf('2026-12-01').week, ['2026-11-25', '2026-12-01']);
});
test('sumPeriods: week and month boundaries; cost from the Retell usage rows (USD cents × 3.7 / 100)', () => {
  const a = (calls, sec) => ({ calls, answered: calls, sec, cost: 1 });
  const aggs = {}; for (const d of ['2026-11-28', '2026-11-27', '2026-11-22', '2026-11-21', '2026-11-01', '2026-10-31', '2026-10-22']) aggs[d] = a(1, 60);
  const full = {}; let d = '2026-10-22'; while (d <= '2026-11-28') { full[d] = aggs[d] || a(0, 0); d = new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10); }
  const usd = { '2026-11-28': 100, '2026-11-22': 50, '2026-11-21': 1000, '2026-10-31': 200, '2026-10-01': 99999 };
  const p = sumPeriods(full, usd, '2026-11-28');
  assert.deepEqual([p.today.calls, p.today.minutes, p.today.cost_ils], [1, 1, 3.7]);
  assert.deepEqual([p.week.calls, p.week.minutes, p.week.cost_ils], [3, 3, 5.55], '22/11 is inside the week, 21/11 is not');
  assert.deepEqual([p.month.calls, p.month.cost_ils], [5, 42.55], '01/11 is inside the month, 31/10 is not');
  assert.deepEqual([p.all.calls, p.all.seconds, p.all.minutes, p.all.cost_ils], [7, 420, 7, 49.95]);
  assert.ok(p.today.complete && p.week.complete && p.month.complete && p.all.complete);
  delete full['2026-10-25'];
  const q = sumPeriods(full, usd, '2026-11-28');
  assert.equal(q.all.complete, false); assert.equal(q.month.complete, true);
});

/* ── the builder: KV stays cheap ── */
function world(today, db, { cutDays = [] } = {}) {
  const reads = [];
  const deps = { isAdmin: (e, k) => k === 'k', okJson, deny, ilDate: () => today,
    auditQueryEx: async (env, q) => { const day = `${q.from.slice(0, 4)}-${q.from.slice(4, 6)}-${q.from.slice(6, 8)}`; reads.push(day); assert.equal(q.from, q.to, 'one IL day per read'); assert.equal(q.kind, 'call');
      return { items: db[day] || [], truncated: cutDays.includes(day), failed: 0 }; },
    kvPrefix: async (env, p) => { assert.equal(p, 'shircost:'); return { '2026-10-30': '100', '2026-10-28': '50' }; } };
  return { deps, reads };
}
test('buildTotals: seals only days that are over by two days and were read whole; today and yesterday are always read live', async () => {
  const db = { '2026-10-30': [answered('2026-10-30', 10, 120, 0.9)], '2026-10-29': [answered('2026-10-29', 10, 60, 0.4)], '2026-10-28': [answered('2026-10-28', 10, 30, 0.2), rec('2026-10-28', 11)], '2026-10-25': [answered('2026-10-25', 10, 600, 3)] };
  const { deps, reads } = world('2026-10-30', db, { cutDays: ['2026-10-25'] });
  const env = { RATE: kvMock() };
  const out = await buildTotals(env, deps, { maxBuild: 10 });   /* the bound has its own test below */
  assert.equal(reads.length, 9, '22/10…30/10, each once');
  assert.deepEqual(env.RATE.log.put.sort(), ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-26', '2026-10-27', '2026-10-28'].map(aggKey), 'not today, not yesterday, not the day whose read was cut');
  assert.equal(out.partial, true); assert.equal(out.pending, 1);
  assert.equal(out.periods.all.complete, false);
  assert.deepEqual([out.periods.today.calls, out.periods.today.seconds, out.periods.today.cost_ils, out.periods.today.cost_rows_ils], [1, 120, 3.7, 0.9]);
  assert.deepEqual([out.periods.week.calls, out.periods.week.answered, out.periods.week.seconds], [4, 3, 210]);
  /* second request: the cut day reads whole now; sealed days are not read from the audit again */
  const w2 = world('2026-10-30', db); const out2 = await buildTotals(env, w2.deps);
  assert.deepEqual(w2.reads.sort(), ['2026-10-25', '2026-10-29', '2026-10-30']);
  assert.equal(out2.partial, false);
  assert.deepEqual([out2.periods.all.calls, out2.periods.all.seconds, out2.periods.all.minutes, out2.periods.all.cost_ils], [5, 810, 13.5, 5.55]);
});
test('buildTotals: at most MAX_BUILD missing past days per request, newest first; the rest is reported as pending', async () => {
  const { deps, reads } = world('2026-11-28', {});
  const env = { RATE: kvMock() };
  const out = await buildTotals(env, deps);
  assert.equal(reads.length, 2 + MAX_BUILD);
  assert.deepEqual(reads.slice(0, 3), ['2026-11-28', '2026-11-27', '2026-11-26']);
  assert.equal(out.partial, true); assert.equal(out.pending, 38 - 2 - MAX_BUILD);
  assert.equal(out.periods.today.complete, true); assert.equal(out.periods.week.complete, true); assert.equal(out.periods.all.complete, false);
});

/* ── the routes ── */
test('/api/calls-totals: admin only; a complete answer is kept, a partial one is not', async () => {
  _resetMem();
  const db = { '2026-10-24': [answered('2026-10-24', 10, 90, 0.5)] };
  const w = world('2026-10-24', db); const env = { RATE: kvMock() };
  const req = b => ({ json: async () => b });
  assert.equal((await handleCallsTotals(req({ admin_key: 'no' }), env, '', w.deps)).denied, 403);
  const a = await handleCallsTotals(req({ admin_key: 'k' }), env, '', w.deps);
  assert.equal(a.ok, true); assert.equal(a.partial, false); assert.equal(a.periods.all.minutes, 1.5); assert.equal(a.cached, undefined);
  const n = w.reads.length;
  const b2 = await handleCallsTotals(req({ admin_key: 'k' }), env, '', w.deps);
  assert.equal(b2.cached, true); assert.equal(w.reads.length, n, 'the second request reads nothing from the audit');
  _resetMem();
  const b3 = await handleCallsTotals(req({ admin_key: 'k' }), env, '', w.deps);
  assert.equal(b3.cached, true, 'another isolate answers from the kept copy'); assert.equal(w.reads.length, n);
  const b4 = await handleCallsTotals(req({ admin_key: 'k', fresh: true }), env, '', w.deps);
  assert.equal(b4.cached, undefined); assert.ok(w.reads.length > n);
  /* partial: never kept */
  _resetMem();
  const w2 = world('2026-11-28', {}); const env2 = { RATE: kvMock() };
  const p = await handleCallsTotals(req({ admin_key: 'k' }), env2, '', w2.deps);
  assert.equal(p.partial, true); assert.ok(!env2.RATE.m.has('callagg:answer'));
  _resetMem();
});
test('/api/call-link: a signed expiring link, only for a call whose recording we hold', async () => {
  const env = { RATE: kvMock({ 'recmeta:call_abcdef123456': JSON.stringify({ bytes: 5000, token: 'aaaaaaaa-1' }), 'recmeta:call_norecording1': JSON.stringify({ bytes: 0 }) }) };
  const asked = [], logged = [];
  const deps = { isAdmin: (e, k) => k === 'k', okJson, deny, recordingLink: async (e, id, days) => { asked.push([id, days]); return `https://go.ishur.io/rec/${id}?e=${Date.parse('2026-12-05T00:00:00Z')}&s=${'a'.repeat(32)}`; }, logEvent: async (e, r) => { logged.push(r); } };
  const req = b => ({ json: async () => b });
  assert.equal((await handleCallLink(req({ admin_key: 'x', id: 'call_abcdef123456' }), env, '', deps)).denied, 403);
  assert.equal((await handleCallLink(req({ admin_key: 'k', id: '../etc' }), env, '', deps)).denied, 400);
  assert.equal((await handleCallLink(req({ admin_key: 'k', id: 'call_norecording1' }), env, '', deps)).denied, 404);
  assert.equal((await handleCallLink(req({ admin_key: 'k', id: 'call_unknown00000' }), env, '', deps)).denied, 404);
  const ok = await handleCallLink(req({ admin_key: 'k', id: 'call_abcdef123456' }), env, '', deps);
  assert.match(ok.url, /\/rec\/call_abcdef123456\?e=\d+&s=[a-f0-9]{32}$/);
  assert.equal(ok.expires, '2026-12-05T00:00:00.000Z'); assert.deepEqual(asked, [['call_abcdef123456', 7]]); assert.equal(logged.length, 1);
  await handleCallLink(req({ admin_key: 'k', id: 'call_abcdef123456', days: 400 }), env, '', deps);
  assert.equal(asked[1][1], 30, 'never longer than 30 days');
});

/* ── the log route carries the view, the CSV the new columns ── */
test('/api/calls-log rows carry result / cost_ils / duration through deps.decorate; CSV: new columns appended at the end', async () => {
  const db = { '2026-11-01': [answered('2026-11-01', 10, 65, 0.74, { party: 2 }), rec('2026-11-01', 11)] };
  const deps = { isAdmin: () => true, okJson, deny, cors: () => ({}), ilDate: () => '2026-11-01', callWindowState: () => ({ open: false }),
    auditQuery: async (e, q) => db[`${q.from.slice(0, 4)}-${q.from.slice(4, 6)}-${q.from.slice(6, 8)}`] || [], decorate: r => ({ ...r, ...callView(r) }) };
  const out = await handleCallsLog({ json: async () => ({ admin_key: 'k', from: '2026-11-01', to: '2026-11-01' }) }, {}, '', deps);
  assert.deepEqual(out.rows.map(r => [r.result_he, r.cost_ils, r.duration, r.cost]), [['לא ענה', null, '0:00', 0], ['מגיע 2', 0.74, '1:05', 0.74]]);
  const res = await handleCallsLog({ json: async () => ({ admin_key: 'k', from: '2026-11-01', to: '2026-11-01', format: 'csv' }) }, {}, '', deps);
  const lines = (await res.text()).split('\r\n');
  const head = lines[0].replace(/^﻿/, '').split(',');
  assert.deepEqual(head.slice(0, 3), ['"תאריך"', '"שעה"', '"סוכנת"'], 'the old columns keep their place');
  assert.deepEqual(head.slice(-3), ['"משך (דק׳:שנ׳)"', '"תוצאה בעברית"', '"מגיעים"']);
  assert.ok(head.includes('"עלות ₪"') && head.includes('"משך (שנ\')"'));
  const cost = head.indexOf('"עלות ₪"');
  assert.equal(lines[2].split(',')[cost], '"0.74"'); assert.equal(lines[1].split(',')[cost], '""', 'no stored cost: empty, not 0');
  assert.deepEqual(lines[2].split(',').slice(-3), ['"1:05"', '"מגיע 2"', '"2"']);
  assert.equal(toCsv([{ ts: 0, duration_s: 0 }]).split('\r\n')[1].split(',').slice(-3).join(), '"0:00","",""');
});
