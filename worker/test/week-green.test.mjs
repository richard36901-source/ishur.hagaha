// node --test worker/test/week-green.test.mjs
// 22/12/2026 (Richard, on the week board: "why is what was sent not green?"). Two defects, from the live numbers:
//   1. a day that is over and on which the messages went out (481 of 484, 2 still queued) was "in progress"
//      → grey "יצא חלקית" on the board. It is DONE, and it says what is left.
//   2. the second reminder (wave 4, KV rem2:) was counted as wave 1: a wa_out row carried no wave number and
//      neither the audit typing nor the send board knew a wave 4.
// Fake names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composePlan, farShort, FAR_MIN, FAR_SHARE, TYPE_HE, PLAN_DAY_KEY } from '../ops-plan.js';
import { sendsByDay, reasonOf } from '../ops.js';
import { aggregateSendBoard, typeOf, TYPES } from '../send-board.js';

const TODAY = '2026-12-22', NOW = Date.parse('2026-12-22T10:00:00Z');   /* Tuesday 12:00 in Israel, the window is open */
const A = 'aaaa1111', B = 'bbbb2222';
const base = (over = {}) => ({ period: 'week', today: TODAY, now: NOW, events: [], sends: [], capacity: { days: [] }, board: { events: [] }, send_window: { open: true }, call_window: { open: true }, crons: [], ...over });
const find = (p, id) => p.days.flatMap(d => d.items).find(i => i.id === id);

/* ── defect 1: the past-day rule ─────────────────────────────────────────── */
test('the rule: far short = at least 10 guests AND at least 5% of the audience', () => {
  assert.equal(FAR_MIN, 10); assert.equal(FAR_SHARE, 0.05);
  assert.equal(farShort(2, 484), false); assert.equal(farShort(24, 484), false); assert.equal(farShort(25, 484), true);
  assert.equal(farShort(9, 40), false); assert.equal(farShort(10, 40), true);
  assert.equal(farShort(10, null), true); assert.equal(farShort(0, 0), false);
});

test('a past day on which 481 of 484 went out is DONE and says what is left (2 continue, 32 failed)', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-21', tok8: A, type: 'w1', sent: 481, failed: 32 }],
    board: { events: [{ short: A, name: 'משפחת ישראלי', types: [{ key: 'w1', due: '2026-12-21', audience: 484, sent: 482, failed: { total: 30 }, pending: { total: 2, queue: 2 } }] }] },
  }));
  const it = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(it.status, 'done'); assert.equal(it.status_he, 'בוצע');
  assert.equal(it.done_n, 481); assert.equal(it.of, 484); assert.equal(it.failed_n, 32); assert.equal(it.carry_n, 2);
  assert.equal(it.reason_he, '481 נשלחו · 2 ממשיכים ביום השליחה הבא · 32 נכשלו');
  assert.equal(it.needs_you, false);
});

test('the leftover belongs to the last send day only: 205 of 206 on 20/12, retries on 21/12 and today → both past days DONE, today in progress', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-20', tok8: B, type: 'w1', sent: 205, failed: 24 }, { day: '2026-12-21', tok8: B, type: 'w1', sent: 16, failed: 4 }, { day: TODAY, tok8: B, type: 'w1', sent: 5, failed: 4 }],
    board: { events: [{ short: B, name: 'משפחת כהן-דוגמה', types: [{ key: 'w1', due: '2026-12-20', audience: 206, sent: 193, failed: { total: 3 }, pending: { total: 21, reopened: 20, queue: 1 } }] }] },
  }));
  const d20 = find(p, `send:${B}|w1:2026-12-20`), d21 = find(p, `send:${B}|w1:2026-12-21`), d22 = find(p, `send:${B}|w1:${TODAY}`);
  assert.equal(d20.status, 'done'); assert.equal(d20.reason_he, '24 נכשלו'); assert.equal(d20.carry_n, 0);
  assert.equal(d21.status, 'done'); assert.equal(d21.reason_he, '4 נכשלו'); assert.equal(d21.carry_n, 0);
  assert.equal(d22.status, 'in_progress', 'today stays in progress until it is finished (standing rule)');
});

test('partial stays partial when the day really stopped far short: 300 of 800, 500 waiting for the cap', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-21', tok8: A, type: 'w1', sent: 300, failed: 0 }],
    board: { events: [{ short: A, name: 'משפחת ישראלי', types: [{ key: 'w1', due: '2026-12-21', audience: 800, sent: 300, failed: 0, pending: { total: 500, cap: 500 } }] }] },
  }));
  const it = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(it.status, 'in_progress'); assert.match(it.reason_he, /נשלחו 300 מתוך 800 · ממשיך \(מכסה\)/); assert.equal(it.block, 'cap');
});

test('an earlier day that was cut and went on the next day is partial and names the day; the day that finished it is done', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-20', tok8: A, type: 'w1', sent: 300, failed: 0 }, { day: '2026-12-21', tok8: A, type: 'w1', sent: 500, failed: 6 }],
    board: { events: [{ short: A, name: 'משפחת ישראלי', types: [{ key: 'w1', due: '2026-12-20', audience: 800, sent: 800, failed: { total: 6 }, pending: { total: 0 } }] }] },
  }));
  const d20 = find(p, `send:${A}|w1:2026-12-20`), d21 = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(d20.status, 'in_progress'); assert.equal(d20.reason_he, 'נשלחו 300 מתוך 800 · ההמשך ב-21/12');
  assert.equal(d21.status, 'done'); assert.equal(d21.reason_he, '6 נכשלו');
});

test('failed-and-reopened guests are retries, not a day that stopped: 427 went out, 39 failed and wait for a retry → DONE', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-21', tok8: A, type: 'w2', sent: 427, failed: 39 }],
    board: { events: [{ short: A, name: 'משפחת ישראלי', types: [{ key: 'w2', due: '2026-12-21', audience: 429, sent: 427, failed: { total: 0 }, pending: { total: 41, reopened: 39, queue: 2 } }] }] },
  }));
  const it = find(p, `send:${A}|w2:2026-12-21`);
  assert.equal(it.status, 'done'); assert.equal(it.carry_n, 41); assert.equal(it.reason_he, '427 נשלחו · 41 ממשיכים ביום השליחה הבא · 39 נכשלו');
});

test('a small leftover on a held event is done and says "held"; a day with nothing sent is still "missed"', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-21', tok8: A, type: 'w1', sent: 100, failed: 0 }],
    board: { events: [{ short: A, name: 'משפחת ישראלי', held: true, types: [{ key: 'w1', due: '2026-12-21', audience: 103, sent: 100, failed: 0, pending: { total: 3, hold: 3 } }] },
      { short: B, name: 'משפחת כהן-דוגמה', types: [{ key: 'w1', due: '2026-12-21', audience: 50, sent: 0, failed: 0, pending: { total: 50, queue: 50 } }] }] },
  }));
  const a = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(a.status, 'done'); assert.equal(a.reason_he, '100 נשלחו · 3 מוחזקים (hold)');
  assert.equal(find(p, `send:${B}|w1:2026-12-21`).status, 'missed');
});

/* ── defect 2: wave 4 (the second reminder) is its own type ──────────────── */
const TOK = '5b5b5b5b-0000-4000-8000-000000000001', T8 = TOK.slice(0, 8);
const ph = n => '9725000' + String(n).padStart(5, '0');
const outRow = (iso, n, wamid, tmpl, data = {}) => ({ kind: 'wa_out', ts: Date.parse(iso) + n, at: new Date(Date.parse(iso) + n).toISOString(), ok: true, token: TOK, phone: ph(n), detail: '', data: { phone_id: '111', wamid, template: tmpl, error: '', ...data } });
const stRow = (iso, n, wamid, status, wave, detail = '') => ({ kind: 'wa_status', ts: Date.parse(iso) + n + 5000, at: '', token: TOK, phone: ph(n), detail: status === 'failed' ? detail || '131049 ecosystem' : 'marketing', data: { wamid, status, wave } });
const D21 = '2026-12-21T10:00:00Z', D22 = '2026-12-22T08:00:00Z';

test('typeOf: wave 4 is w4; with no wave number the second reminder day decides, unless a later wave 2 / 3 has started', () => {
  assert.equal(typeOf({ template: 'hazmana_ishur_v2', wave: 4 }), 'w4');
  assert.equal(typeOf({ template: 'hazmana_ishur_v2', wave: '4' }), 'w4');
  const ev = { waves: { 1: '2026-12-21', 2: '', 3: '', 4: '2026-12-22' } };
  assert.equal(typeOf({ template: 'hazmana_ishur_v2', at: Date.parse(D21) }, ev), 'w1');
  assert.equal(typeOf({ template: 'hazmana_ishur_v2', at: Date.parse(D22) }, ev), 'w4');
  const ev3 = { waves: { 1: '2026-12-10', 2: '2026-12-14', 3: '2026-12-20', 4: '2026-12-17' } };
  assert.equal(typeOf({ template: 'hazmana_ishur_v2', at: Date.parse('2026-12-15T10:00:00Z') }, ev3), 'w2');
  assert.equal(typeOf({ template: 'hazmana_ishur_v2', at: Date.parse('2026-12-18T10:00:00Z') }, ev3), 'w4');
  assert.equal(typeOf({ template: 'hazmana_ishur_v2', at: Date.parse('2026-12-21T10:00:00Z') }, ev3), 'w3');
  assert.equal(typeOf({ template: 'hazmana_ishur_v2', at: Date.parse(D22) }, { waves: { 1: '2026-12-21', 2: '', 3: '' } }), 'w1', 'no wave-4 day known: as before');
});

test('sendsByDay: the house template with no wave on the row is typed by the delivery row — wave 4 lands in w4, not in w1', () => {
  const ev = { token: TOK, waves: { 1: '2026-12-21', 2: '', 3: '' } };   /* the sheet knows no wave-4 day */
  const o = [], s = [];
  for (let n = 1; n <= 6; n++) { o.push(outRow(D21, n, 'W1-' + n, 'hazmana_ishur_v2')); s.push(stRow(D21, n, 'W1-' + n, 'delivered', 1)); }
  for (let n = 1; n <= 4; n++) { o.push(outRow(D22, n, 'W4-' + n, 'hazmana_ishur_v2')); s.push(stRow(D22, n, 'W4-' + n, n === 4 ? 'failed' : 'delivered', 4)); }
  o.push(outRow(D22, 6, 'W1-retry', 'hazmana_ishur_v2')); s.push(stRow(D22, 6, 'W1-retry', 'delivered', 1));   /* a wave-1 retry on the same day */
  const r = sendsByDay(o, s, { events: [ev] });
  const by = Object.fromEntries(r.map(x => [`${x.day}|${x.type}`, x]));
  assert.deepEqual(Object.keys(by).sort(), ['2026-12-21|w1', '2026-12-22|w1', '2026-12-22|w4']);
  assert.equal(by['2026-12-21|w1'].sent, 6);
  assert.equal(by['2026-12-22|w4'].sent, 4); assert.equal(by['2026-12-22|w4'].failed, 1); assert.equal(by['2026-12-22|w4'].template, 'hazmana_ishur_v2');
  assert.equal(by['2026-12-22|w1'].sent, 1, 'only the wave-1 retry stays in wave 1');
});

test('sendsByDay: the same for the reminder waves on an event\'s own template (ishur_c_<tok8>_N, hazmana_ishur_ev_<tok8>_N)', () => {
  const ev = { token: TOK, waves: { 1: '2026-12-21', 2: '', 3: '' } };
  const own = `ishur_c_${T8}_2`, evt = `hazmana_ishur_ev_${T8}_3`;
  const o = [outRow(D22, 1, 'X1', own), outRow(D22, 2, 'X2', evt), outRow(D22, 3, 'X3', own), outRow(D22, 4, 'X4', evt), outRow(D22, 5, 'X5', own, { wave: '3' })];
  const s = [stRow(D22, 1, 'X1', 'delivered', 2), stRow(D22, 2, 'X2', 'read', 3), stRow(D22, 3, 'X3', 'delivered', 4), stRow(D22, 4, 'X4', 'sent', 4), stRow(D22, 5, 'X5', 'delivered', 1)];
  const by = Object.fromEntries(sendsByDay(o, s, { events: [ev] }).map(x => [x.type, x.sent]));
  assert.deepEqual(by, { w2: 1, w3: 2, w4: 2 }, 'X5: the wave written on the send row itself wins over the delivery row');
});

test('sendsByDay: a row with no wave anywhere falls back to the second reminder day (from the board), and a row that carries its wave needs nothing', () => {
  const o = [outRow(D22, 1, 'N1', 'hazmana_ishur_v2'), outRow(D22, 2, 'N2', 'hazmana_ishur_v2', { wave: '4' }), outRow(D22, 3, '', 'hazmana_ishur_v2', { wave: 4 })];
  const withDay = sendsByDay(o, [], { events: [{ token: TOK, waves: { 1: '2026-12-21', 4: '2026-12-22' } }] });
  assert.deepEqual(withDay.map(x => [x.type, x.sent]), [['w4', 3]]);
  const noDay = Object.fromEntries(sendsByDay(o, [], { events: [{ token: TOK, waves: { 1: '2026-12-21' } }] }).map(x => [x.type, x.sent]));
  assert.deepEqual(noDay, { w1: 1, w4: 2 });
  assert.equal(reasonOf({ data: { template: 'hazmana_ishur_v2', wave: '4' } }), 'wave');
});

test('send board: wave 4 has its own row (audience, sent, failed) and wave 1 keeps its own numbers and its own first day', () => {
  assert.deepEqual(TYPES.map(t => t.key).slice(0, 4), ['w1', 'w2', 'w3', 'w4']);
  assert.equal(TYPES.find(t => t.key === 'w4').marker(TOK, '9725'), `wsent:${TOK}:4:9725`);
  const ev = { token: TOK, name: 'משפחת ישראלי', date: '2026-12-24', plan: 'premium', waves: { 1: '2026-12-21', 2: '', 3: '', 4: '2026-12-22' }, held: false, eventday: null };
  const guests = { [TOK]: [1, 2, 3, 4, 5, 6].map(n => ({ name: 'אורח ' + n, phone: ph(n), id: 'G' + n, rsvp: n <= 2 ? 'מגיע' : '', table: '' })) };
  const waOut = [], waStatus = [];
  for (let n = 1; n <= 6; n++) { waOut.push(outRow(D21, n, 'W1-' + n, 'hazmana_ishur_v2')); waStatus.push(stRow(D21, n, 'W1-' + n, 'delivered', 1)); }
  for (let n = 3; n <= 6; n++) { waOut.push(outRow(D22, n, 'W4-' + n, 'hazmana_ishur_v2')); waStatus.push(stRow(D22, n, 'W4-' + n, n === 6 ? 'failed' : 'delivered', 4, '131026 undeliverable')); }
  const r = aggregateSendBoard({ today: TODAY, now: NOW, events: [ev], guests, waOut, waStatus, gates: { paused: false, cap_all: false, window: { open: true } }, coverageFrom: '2026-12-19' });
  const types = Object.fromEntries(r.events[0].types.map(t => [t.key, t]));
  assert.deepEqual(Object.keys(types).filter(k => k[0] === 'w'), ['w1', 'w4']);
  assert.equal(types.w1.audience, 6); assert.equal(types.w1.sent, 6); assert.equal(types.w1.failed.total, 0); assert.equal(types.w1.pending.total, 0);
  assert.equal(new Date(types.w1.first_at).toISOString().slice(0, 10), '2026-12-21', 'wave 1 did not "start today"');
  assert.equal(types.w4.due, '2026-12-22'); assert.equal(types.w4.audience, 4, 'the undecided only'); assert.equal(types.w4.sent, 4); assert.equal(types.w4.failed.total, 1);
  assert.equal(types.w4.templates.hazmana_ishur_v2, 4);
});

test('send board: a send that Meta refused at once has no delivery row — the wave written on the send row itself types it', () => {
  const ev = { token: TOK, name: 'משפחת ישראלי', date: '2026-12-24', plan: 'premium', waves: { 1: '2026-12-21', 2: '', 3: '' }, held: false, eventday: null };
  const guests = { [TOK]: [{ name: 'אורח 1', phone: ph(1), id: 'G1', rsvp: '', table: '' }] };
  const refused = { ...outRow(D22, 1, '', 'hazmana_ishur_v2', { wave: '4', error: '131026 undeliverable' }), ok: false };
  const r = aggregateSendBoard({ today: TODAY, now: NOW, events: [ev], guests, waOut: [outRow(D21, 1, 'W1-1', 'hazmana_ishur_v2'), refused], waStatus: [stRow(D21, 1, 'W1-1', 'delivered', 1)], gates: { paused: false, cap_all: false, window: { open: true } }, coverageFrom: '2026-12-19' });
  const types = Object.fromEntries(r.events[0].types.map(t => [t.key, t]));
  assert.equal(types.w1.sent, 1); assert.equal(types.w1.delivered, 1); assert.equal(types.w1.failed.total + types.w1.pending.total, 0, 'the refusal is not put on wave 1');
  assert.equal(types.w4.audience, 1); assert.equal(types.w4.sent, 0); assert.equal(types.w4.failed.total + types.w4.pending.total, 1);
});

test('the week plan from the live numbers: wave 1 on 21/12 is done at 481 of 484, today\'s 427 are the second reminder with its own audience', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-21', tok8: T8, type: 'w1', sent: 481, failed: 32 }, { day: TODAY, tok8: T8, type: 'w4', sent: 427, failed: 39 }],
    board: { events: [{ short: T8, name: 'משפחת ישראלי', types: [
      { key: 'w1', due: '2026-12-21', audience: 484, sent: 482, failed: { total: 30 }, pending: { total: 2, queue: 2 } },
      { key: 'w4', due: TODAY, audience: 429, sent: 427, failed: { total: 0 }, pending: { total: 0 } }] }] },
  }));
  const w1 = find(p, `send:${T8}|w1:2026-12-21`), w4 = find(p, `send:${T8}|w4:${TODAY}`);
  assert.equal(w1.status, 'done'); assert.equal(w1.done_n, 481); assert.equal(w1.of, 484); assert.equal(w1.carry_n, 2);
  assert.equal(find(p, `send:${T8}|w1:${TODAY}`), undefined, 'nothing of today is counted as wave 1');
  assert.equal(TYPE_HE.w4, 'גל 4 · תזכורת שנייה למתלבטים');
  assert.equal(w4.label_he, 'גל 4 · תזכורת שנייה למתלבטים · משפחת ישראלי'); assert.equal(w4.type, 'w4');
  assert.equal(w4.status, 'done'); assert.equal(w4.done_n, 427); assert.equal(w4.of, 429); assert.equal(w4.failed_n, 39); assert.equal(w4.reason_he, '39 נכשלו');
});

test('a second reminder that has not gone out yet is on its day (the capacity planner does not carry wave 4): tomorrow = waiting, today = waiting', () => {
  const p = composePlan(base({
    board: { events: [
      { short: A, name: 'משפחת ישראלי', types: [{ key: 'w4', due: '2026-12-23', audience: 120, sent: 0, failed: 0, pending: { total: 120, scheduled: 120 } }] },
      { short: B, name: 'משפחת כהן-דוגמה', types: [{ key: 'w4', due: TODAY, audience: 60, sent: 0, failed: 0, pending: { total: 60, queue: 60 } }] }] },
  }));
  const a = find(p, `send:${A}|w4:2026-12-23`), b = find(p, `send:${B}|w4:${TODAY}`);
  assert.equal(a.status, 'waiting'); assert.equal(a.planned_n, 120);
  assert.equal(b.status, 'waiting'); assert.equal(b.planned_n, 60); assert.equal(b.done_n, 0);
});

test('the kept past days are versioned: a day kept with the old typing (wave 4 inside wave 1) is not read back', () => {
  assert.equal(PLAN_DAY_KEY('2026-12-21'), 'plan:day:v2:2026-12-21');
});
