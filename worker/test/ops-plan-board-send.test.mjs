// node --test worker/test/ops-plan-board-send.test.mjs — the send board shows EVERY send of a day (Richard 29/12):
// the resend to guests whose message failed, on the day it really leaves, and the sends added with the board's "+".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composePlan, RESEND_HE } from '../ops-plan.js';
import { typeOf } from '../send-board.js';
import { publicJob } from '../board-send.js';
import { noteReopen, readReopens } from '../undelivered.js';

const TODAY = '2026-12-29', YEST = '2026-12-28', TOMORROW = '2026-12-30';   /* Tuesday */
const NOW = Date.parse('2026-12-29T09:00:00Z');                             /* 11:00 Israel */
const TOK = 'aaaaaaaa-1111-4222-8333-444444444444';
const flat = p => p.days.flatMap(d => d.items);
const day = (p, d) => p.days.find(x => x.day === d).items.filter(i => i.kind === 'send');
const capDay = d => ({ day: d, open: true, capacity: 230, planned: 0, overflow: 0, out: 0, rolled: [], by_event: [] });
const W1 = (pending = { total: 25, reopened: 25 }) => ({ key: 'w1', due: '2026-12-27', audience: 200, sent: 175, failed: 25, pending });
const INPUT = (over = {}) => ({ period: 'week', today: TODAY, now: NOW, send_window: { open: true }, call_window: { open: true }, paused: false, sends_why: 'will-send', next_tick_at: '2026-12-29T09:10:00.000Z',
  events: [{ token: TOK, name: 'נעמה ונעם בדיקה', date: '2027-01-10', time: '19:30', occasion: 'חתונה', waves: { 1: '2026-12-27' } }],
  sends: [], capacity: { days: [capDay(TODAY), capDay(TOMORROW)] }, board: { events: [{ short: 'aaaaaaaa', name: 'נעמה ונעם בדיקה', types: [W1()] }] },
  subs: [], subrecs: {}, call_rounds: null, rt: null, lead_sends: { by_day: {} }, crons: [], assignments: [], ...over });
const resendRow = p => day(p, TODAY).find(i => i.type === 'w1');

test('a wave whose day passed (27/12) with 25 reopened guests: a row on TODAY before anything left', () => {
  const p = composePlan(INPUT({ reopens: { [TODAY]: { aaaaaaaa: { w1: 25 } } } }));
  const it = resendRow(p);
  assert.ok(it, 'the resend is on today\'s column');
  assert.equal(it.resend, true); assert.equal(it.resend_n, 25);
  assert.equal(it.label_he, `${RESEND_HE} · 25 · נעמה ונעם בדיקה`);
  assert.equal(it.planned_n, 25); assert.equal(it.done_n, 0); assert.equal(it.failed_n, 0); assert.equal(it.delivered_n, 0);
  assert.notEqual(it.status, 'done'); assert.match(it.wave_he, /^גל 1/); assert.equal(it.due, '2026-12-27');
});

test('the same row while it goes out: planned 25 · sent 10 · delivered 8 · failed 1, from the journal rows of today', () => {
  const p = composePlan(INPUT({ reopens: { [TODAY]: { aaaaaaaa: { w1: 25 } } }, sends: [{ day: TODAY, tok8: 'aaaaaaaa', type: 'w1', sent: 10, failed: 1, delivered: 8 }],
    board: { events: [{ short: 'aaaaaaaa', name: 'נעמה ונעם בדיקה', types: [W1({ total: 15, reopened: 15, queue: 15 })] }] } }));
  const it = resendRow(p);
  assert.deepEqual([it.planned_n, it.done_n, it.delivered_n, it.failed_n], [25, 10, 8, 1]);
  assert.equal(it.status, 'in_progress'); assert.equal(it.resend, true);
  assert.equal(day(p, TODAY).filter(i => i.type === 'w1').length, 1, 'one row, one source per number');
});

test('no retry record yet: the engine\'s own "open again" markers put the row on today', () => {
  const it = resendRow(composePlan(INPUT()));
  assert.ok(it); assert.equal(it.resend, true); assert.equal(it.resend_n, 25); assert.equal(it.planned_n, 25);
});

test('the board never promises what the retry refuses: the day before the event, no resend row from the markers', () => {
  const p = composePlan(INPUT({ events: [{ token: TOK, name: 'נעמה ונעם בדיקה', date: TOMORROW, waves: { 1: '2026-12-27' } }] }));
  const it = resendRow(p);
  assert.ok(!it || !it.resend);
});

test('a wave on its own day is not called a resend', () => {
  const p = composePlan(INPUT({ events: [{ token: TOK, name: 'נעמה ונעם בדיקה', date: '2027-01-10', waves: { 1: TODAY } }], reopens: { [TODAY]: { aaaaaaaa: { w1: 3 } } },
    board: { events: [{ short: 'aaaaaaaa', name: 'נעמה ונעם בדיקה', types: [{ key: 'w1', due: TODAY, audience: 200, sent: 0, failed: 0, pending: { total: 200, queue: 200 } }] }] } }));
  const it = resendRow(p);
  assert.ok(it); assert.ok(!it.resend); assert.doesNotMatch(it.label_he, new RegExp(RESEND_HE));
});

test('yesterday\'s resend stays on yesterday with what really left; a past day on which nothing left gets no row', () => {
  const p = composePlan(INPUT({ period: 'week', reopens: { [YEST]: { aaaaaaaa: { w1: 30 } } }, sends: [{ day: YEST, tok8: 'aaaaaaaa', type: 'w1', sent: 5, failed: 2, delivered: 5 }],
    board: { events: [{ short: 'aaaaaaaa', name: 'נעמה ונעם בדיקה', types: [W1({ total: 0 })] }] } }));
  const y = (p.days.find(x => x.day === YEST) || { items: [] }).items.find(i => i.type === 'w1');
  if (p.days.find(x => x.day === YEST)) { assert.ok(y); assert.equal(y.resend, true); assert.equal(y.resend_n, 30); assert.equal(y.done_n, 5); assert.equal(y.delivered_n, 5); assert.equal(y.failed_n, 2); }
  const q = composePlan(INPUT({ reopens: { [YEST]: { aaaaaaaa: { w1: 30 } } }, board: { events: [{ short: 'aaaaaaaa', name: 'נעמה ונעם בדיקה', types: [W1({ total: 0 })] }] } }));
  assert.ok(!flat(q).some(i => i.id === `send:aaaaaaaa|w1:${YEST}`));
});

test('the journal types a board send by its own tag, whatever template it used', () => {
  assert.equal(typeOf({ template: 'ishur_hazmana_v3', wave: 'bs-261229abcde', at: '2026-12-29T09:00:00Z' }, {}), 'bs-261229abcde');
  assert.equal(typeOf({ template: 'ishur_b_aaaaaaaa_1', wave: 'bs-261229abcde' }, {}), 'bs-261229abcde');
});

const JOB = (over = {}) => publicJob({ id: '261229abcde', token: TOK, name: 'נעמה ונעם בדיקה', kind: 'custom', rule: 'failed', day: TOMORROW, last: '2027-01-02', state: 'waiting', meta: 'PENDING', est: 25, total: 0, text: 'x', tmpl: 'ishur_b_aaaaaaaa_1', by: 'בודק', ...over });

test('a send added with "+": on its day, with Meta\'s state, cancellable; then its numbers from the journal', () => {
  const p = composePlan(INPUT({ board_sends: [JOB()] }));
  const it = day(p, TOMORROW).find(i => i.type === 'board');
  assert.ok(it); assert.equal(it.label_he, 'הודעה בנוסח חדש · 25 אורחים שנכשלו'); assert.equal(it.planned_n, 25); assert.equal(it.status, 'waiting');
  assert.equal(it.reason_he, 'ממתין לאישור מטא'); assert.equal(it.manual.meta_he, 'ממתין לאישור'); assert.equal(it.manual.can_cancel, true);
  assert.equal(it.event.tok8, 'aaaaaaaa');

  const go = composePlan(INPUT({ board_sends: [JOB({ day: TODAY, state: 'sending', meta: 'APPROVED', total: 25, sent_n: 10 })], sends: [{ day: TODAY, tok8: 'aaaaaaaa', type: 'bs-261229abcde', sent: 10, failed: 1, delivered: 7 }] }));
  const g = day(go, TODAY).find(i => i.type === 'board');
  assert.deepEqual([g.planned_n, g.done_n, g.delivered_n, g.failed_n, g.status], [25, 10, 7, 1, 'in_progress']);
  assert.ok(!flat(go).some(i => /^send:aaaaaaaa\|bs-/.test(i.id)), 'the tagged rows are not a second row');

  const rej = composePlan(INPUT({ board_sends: [JOB({ state: 'rejected', meta: 'REJECTED', why_he: 'מטא לא אישרה את הנוסח. שום דבר לא נשלח' })] }));
  const r = day(rej, TOMORROW).find(i => i.type === 'board');
  assert.equal(r.status, 'missed'); assert.match(r.reason_he, /מטא לא אישרה/); assert.equal(r.manual.meta_he, 'לא אושר'); assert.equal(r.manual.can_cancel, false);

  assert.equal(flat(composePlan(INPUT({ board_sends: [JOB({ state: 'cancelled' })] }))).filter(i => i.type === 'board').length, 0);
  const ok = composePlan(INPUT({ board_sends: [JOB({ state: 'scheduled', meta: 'APPROVED' })] }));
  assert.equal(day(ok, TOMORROW).find(i => i.type === 'board').manual.meta_he, 'מאושר');
});

test('noteReopen counts a guest once per day and wave; readReopens returns the days that have a record', async () => {
  const m = new Map(), env = { RATE: { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } } };
  const A = [{ wave: '1', phone: '972500001001' }, { wave: '1', phone: '972500001002' }, { wave: 2, phone: '972500001003' }, { wave: 'x', phone: '972500001004' }];
  await noteReopen(env, TODAY, TOK, A);
  await noteReopen(env, TODAY, TOK, A);   /* the tick was cut and the step ran again: the same guests are not counted twice */
  await noteReopen(env, TODAY, TOK, [{ wave: '1', phone: '972500001009' }]);
  assert.deepEqual(await readReopens(env, [YEST, TODAY]), { [TODAY]: { aaaaaaaa: { w1: 3, w2: 1 } } });
});

test('the brain\'s "stuck" check: a send that waits for Meta or for its turn is not stuck; one that is going out and stops is', async () => {
  const { stuckCandidates } = await import('../brain.js');
  const row = (state, extra = {}) => ({ id: 'bs:x:' + TODAY, kind: 'send', type: 'board', status: state === 'sending' ? 'in_progress' : 'waiting', planned_n: 25, done_n: 0, planned_at: new Date(NOW - 36e5).toISOString(), manual: { state }, ...extra });
  const cand = st => stuckCandidates({ days: [{ items: [st] }] }, { sendOpen: true, now: NOW }).length;
  assert.equal(cand(row('waiting')), 0); assert.equal(cand(row('scheduled')), 0); assert.equal(cand(row('sending')), 1);
  assert.equal(cand({ id: 'send:a|w1:' + TODAY, kind: 'send', type: 'w1', status: 'waiting', planned_n: 25, done_n: 0, planned_at: new Date(NOW - 36e5).toISOString(), resend: true, resend_soft: true }), 0);
  const p = composePlan(INPUT());
  assert.equal(resendRow(p).resend_soft, true, 'a row made from the markers alone says so');
  assert.ok(!resendRow(composePlan(INPUT({ reopens: { [TODAY]: { aaaaaaaa: { w1: 25 } } } }))).resend_soft);
});
