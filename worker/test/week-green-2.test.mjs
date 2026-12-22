// node --test worker/test/week-green-2.test.mjs
// 22/12/2026, second round (the live plan after the first fix): the all-events send board came back with most of its
// per-guest markers missing (a wave the journal shows went out to 481 guests read "sent 187, 282 in the queue", and the
// audience fell from 484 to 469), and the week board believed it: "481 of 469 · in progress", "427 of 683", a single
// late send shown as "1 of 577 · in progress". The rules pinned here:
//   · the journal wins: a row never shows sent > audience, never planned < sent;
//   · a past day on which messages went out is DONE unless it is short by ≥ 10 guests and ≥ 5% (last send day), or was
//     cut and the send went on later;
//   · today: planned = sent + what still goes;
//   · a few sends after the wave's own day are top-ups: "N נשלחו (השלמות)";
//   · a marker the listing shows but whose read failed is "sent, value unknown" — never "in the queue".
// Fake names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composePlan } from '../ops-plan.js';
import { plannedMarks } from '../calendar-log.js';
import { sendBoardData } from '../send-board.js';

const TODAY = '2026-12-22', NOW = Date.parse('2026-12-22T10:00:00Z');
const A = 'aaaa1111', B = 'bbbb2222';
const base = (over = {}) => ({ period: 'week', today: TODAY, now: NOW, events: [], sends: [], capacity: { days: [] }, board: { events: [] }, send_window: { open: true }, call_window: { open: true }, crons: [], ...over });
const find = (p, id) => p.days.flatMap(d => d.items).find(i => i.id === id);
const sendRows = p => p.days.flatMap(d => d.items.filter(i => i.kind === 'send').map(i => ({ ...i, day: d.day })));
const type = (key, due, audience, sent, pending = {}, failed = 0) => ({ key, due, audience, sent, failed: { total: failed }, pending: { total: 0, reopened: 0, hold: 0, cap: 0, window: 0, scheduled: 0, queue: 0, ...pending } });
const boardOf = (...evs) => ({ events: evs.map(([short, name, ...types]) => ({ short, name, types })) });
const capToday = (rolled = [], extra = []) => ({ days: [{ day: TODAY, capacity: 7000, planned: rolled.reduce((a, x) => a + x.n, 0), overflow: 0, out: 0, rolled, by_event: [] }, ...extra] });
/* the invariants of the pass condition, on any plan */
function invariants(p) {
  for (const i of sendRows(p)) {
    assert.ok(i.planned_n >= i.done_n, `${i.id}: planned_n ${i.planned_n} < done_n ${i.done_n}`);
    if (i.of != null) assert.ok(i.done_n <= i.of, `${i.id}: done_n ${i.done_n} > of ${i.of}`);
    if (i.day === TODAY) assert.equal(i.planned_n, i.done_n + i.remaining_n, `${i.id}: today planned_n != done_n + remaining_n`);
    if (i.day < TODAY && i.done_n > 0 && i.status !== 'done') assert.ok(i.planned_n - i.done_n >= Math.max(10, Math.ceil((i.of || 0) * 0.05)), `${i.id}: partial but short by only ${i.planned_n - i.done_n}`);
  }
}

test('the live case: the board lost its markers (sent 187, 282 "in the queue", audience 469) — the journal says 481 → DONE, 481 of 481', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-21', tok8: A, type: 'w1', sent: 481, failed: 32 }],
    capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w1', '2026-12-21', 469, 187, { total: 282, queue: 282 }, 11)]),
  }));
  const it = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(it.status, 'done'); assert.equal(it.done_n, 481); assert.equal(it.planned_n, 481); assert.equal(it.of, 481);
  assert.equal(it.carry_n, 0); assert.equal(it.reason_he, '32 נכשלו');
  assert.equal(it.total_sent, null, 'a wave total the journal contradicts is not shown'); assert.equal(it.left, null);
  invariants(p);
});

test('the same day with a whole board (484 / 481 / 3 open) and no planner → DONE, 481 of 484, 3 continue', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-21', tok8: A, type: 'w1', sent: 481, failed: 32 }],
    board: boardOf([A, 'משפחת ישראלי', type('w1', '2026-12-21', 484, 481, { total: 3, queue: 3 }, 30)]),
  }));
  const it = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(it.status, 'done'); assert.equal(it.of, 484); assert.equal(it.planned_n, 484); assert.equal(it.carry_n, 3);
  assert.equal(it.reason_he, '481 נשלחו · 3 ממשיכים ביום השליחה הבא · 32 נכשלו'); assert.equal(it.total_sent, 481);
  invariants(p);
});

test('waves 1-3 with the planner present: only the planner says that something still goes (3 open on the board, nothing planned → no "continues")', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-21', tok8: A, type: 'w1', sent: 481, failed: 0 }],
    capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w1', '2026-12-21', 484, 481, { total: 3, queue: 3 })]),
  }));
  const it = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(it.status, 'done'); assert.equal(it.carry_n, 0); assert.equal(it.planned_n, 481); assert.equal(it.of, 484);
  invariants(p);
});

test('the second reminder today: 427 in the journal, a broken board (406 / 151 / 255 open) → planned is 427, never 683; DONE', () => {
  const p = composePlan(base({
    sends: [{ day: TODAY, tok8: A, type: 'w4', sent: 427, failed: 39 }],
    capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w4', TODAY, 406, 151, { total: 255, queue: 255 }, 14)]),
  }));
  const it = find(p, `send:${A}|w4:${TODAY}`);
  assert.equal(it.status, 'done'); assert.equal(it.done_n, 427); assert.equal(it.planned_n, 427); assert.equal(it.remaining_n, 0); assert.equal(it.of, 427);
  assert.match(it.label_he, /תזכורת שנייה/);
  invariants(p);
});

test('the second reminder today with a whole board (428 / 425 / 3 open): DONE, "427 נשלחו · 3 ממשיכים"; half way (200 of 428) it is in progress with planned 428', () => {
  const done = find(composePlan(base({ sends: [{ day: TODAY, tok8: A, type: 'w4', sent: 427, failed: 39 }], capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w4', TODAY, 428, 425, { total: 3, queue: 3 }, 39)]) })), `send:${A}|w4:${TODAY}`);
  assert.equal(done.status, 'done'); assert.equal(done.planned_n, 427); assert.equal(done.carry_n, 3); assert.equal(done.of, 428);
  assert.equal(done.reason_he, '427 נשלחו · 3 ממשיכים · 39 נכשלו');
  const mid = composePlan(base({ sends: [{ day: TODAY, tok8: A, type: 'w4', sent: 200, failed: 0 }], capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w4', TODAY, 428, 200, { total: 228, queue: 228 })]) }));
  const it = find(mid, `send:${A}|w4:${TODAY}`);
  assert.equal(it.status, 'in_progress'); assert.equal(it.remaining_n, 228); assert.equal(it.planned_n, 428);
  invariants(mid);
});

test('the second reminder is running and the board is behind or holed: in progress, never "done N of N"', () => {
  for (const [sent, aud, bsent, open, rest] of [[200, 428, 150, 278, 228], [50, 406, 20, 386, 356]]) {
    const p = composePlan(base({ sends: [{ day: TODAY, tok8: A, type: 'w4', sent, failed: 0 }], capacity: capToday(),
      board: boardOf([A, 'משפחת ישראלי', type('w4', TODAY, aud, bsent, { total: open, queue: open })]) }));
    const it = find(p, `send:${A}|w4:${TODAY}`);
    assert.equal(it.status, 'in_progress'); assert.equal(it.remaining_n, rest); assert.equal(it.planned_n, aud);
    invariants(p);
  }
});

test('a past second reminder whose board has holes (audience 247, sent 14) and a journal of 315 → done; with 600 in the audience → partial', () => {
  const mk = aud => find(composePlan(base({ sends: [{ day: '2026-12-21', tok8: A, type: 'w4', sent: 315, failed: 23 }], capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w4', '2026-12-21', aud, 14, { total: aud - 14, queue: aud - 14 })]) })), `send:${A}|w4:2026-12-21`);
  const a = mk(247); assert.equal(a.status, 'done'); assert.equal(a.of, 315); assert.equal(a.planned_n, 315); assert.equal(a.total_sent, null);
  const b = mk(600); assert.equal(b.status, 'in_progress'); assert.equal(b.planned_n, 600);
});

test('today, wave 1 still running: the planner has 300 more → in progress, planned = 200 sent + 300', () => {
  const p = composePlan(base({ sends: [{ day: TODAY, tok8: A, type: 'w1', sent: 200, failed: 0 }], capacity: capToday([{ tok8: A, type: 'w1', n: 300, event: 'משפחת ישראלי' }]),
    board: boardOf([A, 'משפחת ישראלי', type('w1', TODAY, 500, 200, { total: 300, queue: 300 })]) }));
  const it = find(p, `send:${A}|w1:${TODAY}`);
  assert.equal(it.status, 'in_progress'); assert.equal(it.planned_n, 500); assert.equal(it.remaining_n, 300);
  invariants(p);
});

test('late single sends of a wave that finished long ago are top-ups: done, "N נשלחו (השלמות)", never "5 of 577 in progress"', () => {
  const p = composePlan(base({
    sends: [{ day: '2026-12-20', tok8: A, type: 'w1', sent: 5, failed: 2 }, { day: '2026-12-21', tok8: A, type: 'w1', sent: 1, failed: 0 }, { day: TODAY, tok8: B, type: 'w1', sent: 1, failed: 0 }],
    capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w1', '2026-12-15', 577, 310, { total: 271, reopened: 3, queue: 268 }, 15)], [B, 'משפחת כהן', type('w1', '2026-12-08', 204, 1, { total: 203, queue: 203 })]),
  }));
  const a = find(p, `send:${A}|w1:2026-12-20`), b = find(p, `send:${A}|w1:2026-12-21`), c = find(p, `send:${B}|w1:${TODAY}`);
  assert.equal(a.status, 'done'); assert.equal(a.planned_n, 5); assert.equal(a.reason_he, '5 נשלחו (השלמות) · 2 נכשלו'); assert.equal(a.of, 577);
  assert.equal(b.status, 'done'); assert.equal(b.planned_n, 1); assert.equal(b.reason_he, '1 נשלחו (השלמות)');
  assert.equal(c.status, 'done'); assert.equal(c.planned_n, 1); assert.equal(c.remaining_n, 0);
  invariants(p);
});

test('"1 sent · 7 of 7 continue" is gone: one late reminder to an audience of 7 that the board calls all open → done, 1 sent, no leftover claimed', () => {
  const p = composePlan(base({ sends: [{ day: '2026-12-20', tok8: A, type: 'w2', sent: 1, failed: 0 }], capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w2', '2026-12-14', 7, 0, { total: 7, queue: 7 })]) }));
  const it = find(p, `send:${A}|w2:2026-12-20`);
  assert.equal(it.status, 'done'); assert.equal(it.carry_n, 0); assert.equal(it.planned_n, 1); assert.equal(it.reason_he, '1 נשלחו (השלמות)');
  invariants(p);
});

test('still partial when it really stopped far short: the last send day of a second reminder, 300 of 600 and 300 never sent', () => {
  const p = composePlan(base({ sends: [{ day: '2026-12-21', tok8: A, type: 'w4', sent: 300, failed: 0 }], capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w4', '2026-12-21', 600, 300, { total: 300, queue: 300 })]) }));
  const it = find(p, `send:${A}|w4:2026-12-21`);
  assert.equal(it.status, 'in_progress'); assert.equal(it.planned_n, 600); assert.match(it.reason_he, /^נשלחו 300 מתוך 600 · ממשיך/);
  invariants(p);
});

test('a day cut by the cap: 300 of 600 on 20/12, the other 300 on 21/12 → 20/12 partial ("ההמשך ב-21/12"), 21/12 done', () => {
  const p = composePlan(base({ sends: [{ day: '2026-12-20', tok8: A, type: 'w1', sent: 300, failed: 0 }, { day: '2026-12-21', tok8: A, type: 'w1', sent: 300, failed: 0 }], capacity: capToday(),
    board: boardOf([A, 'משפחת ישראלי', type('w1', '2026-12-20', 600, 600)]) }));
  const a = find(p, `send:${A}|w1:2026-12-20`), b = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(a.status, 'in_progress'); assert.match(a.reason_he, /^נשלחו 300 מתוך 600 · ההמשך ב-21\/12/); assert.equal(a.planned_n, 600);
  assert.equal(b.status, 'done'); assert.equal(b.planned_n, 300);
  invariants(p);
});

test('wave 1 went out on a past day and the planner still has 250 for tomorrow → that day is partial and says when it goes on', () => {
  const p = composePlan(base({ sends: [{ day: '2026-12-21', tok8: A, type: 'w1', sent: 250, failed: 0 }],
    capacity: capToday([], [{ day: '2026-12-23', capacity: 8000, planned: 250, overflow: 0, out: 250, rolled: [{ tok8: A, type: 'w1', n: 250, event: 'משפחת ישראלי' }], by_event: [] }]),
    board: boardOf([A, 'משפחת ישראלי', type('w1', '2026-12-21', 500, 250, { total: 250, queue: 250 })]) }));
  const it = find(p, `send:${A}|w1:2026-12-21`);
  assert.equal(it.status, 'in_progress'); assert.equal(it.reason_he, 'נשלחו 250 מתוך 500 · ההמשך ב-23/12'); assert.equal(it.planned_n, 500);
  invariants(p);
});

test('a board that is not whole proves nothing about "never sent": no missed row is made from it alone', () => {
  const b = boardOf([A, 'משפחת ישראלי', type('w3', '2026-12-21', 113, 0, { total: 113, queue: 113 })]);
  const whole = composePlan(base({ board: b }));
  assert.equal(find(whole, `send:${A}|w3:2026-12-21`).status, 'missed', 'a whole board: due yesterday and nothing went → missed');
  const contradicted = composePlan(base({ sends: [{ day: '2026-12-21', tok8: B, type: 'w1', sent: 481, failed: 0 }],
    board: boardOf([A, 'משפחת ישראלי', type('w3', '2026-12-21', 113, 0, { total: 113, queue: 113 })], [B, 'משפחת כהן', type('w1', '2026-12-21', 469, 187, { total: 282, queue: 282 })]) }));
  assert.equal(find(contradicted, `send:${A}|w3:2026-12-21`).status, 'missed', 'another event\'s holes do not hide this alarm');
  const own = composePlan(base({ sends: [{ day: '2026-12-20', tok8: A, type: 'w1', sent: 100, failed: 0 }],
    board: boardOf([A, 'משפחת ישראלי', type('w1', '2026-12-04', 113, 0, { total: 113, queue: 113 }), type('w3', '2026-12-21', 113, 0, { total: 113, queue: 113 })]) }));
  assert.equal(find(own, `send:${A}|w3:2026-12-21`), undefined, 'this event\'s board counts fewer sends than its own journal shows');
});

test('plannedMarks: a marker the listing shows whose read fails (or comes back empty) is reported, not turned into "no marker"', async () => {
  const keys = ['wsent:t:1:97250001', 'wsent:t:1:97250002', 'wsent:t:1:97250003', 'wsent:t:1:97250004'];
  const have = { 'wsent:t:1:97250001': '1', 'wsent:t:1:97250002': '1', 'wsent:t:1:97250003': '1' };
  const kv = { list: async ({ prefix }) => ({ keys: Object.keys(have).filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }),
    get: async k => { if (k.endsWith('2')) throw new Error('kv down'); if (k.endsWith('3')) return null; return have[k] ?? null; } };
  const r = await plannedMarks({ RATE: kv }, keys);
  assert.deepEqual(r.marks, ['1', null, null, null]);
  assert.deepEqual([...r.failed].sort(), [1, 2]); assert.equal(r.stats.failed, 2);
  /* the listing itself down: the reads are asked one by one; a read that throws is counted, but nothing is known about it */
  const down = { list: async () => { throw new Error('list down'); }, get: kv.get };
  const d = await plannedMarks({ RATE: down }, keys);
  assert.equal(d.stats.failed, 1); assert.equal(d.failed.size, 0); assert.deepEqual(d.marks, ['1', null, null, null]);
});

/* the send board, end to end on a fake KV */
const T1 = 'cccc3333-0000-4000-8000-000000000001';
function raw(w3 = '') {
  const e = Array(50).fill(''); e[1] = T1; e[2] = 'לקוח'; e[5] = 'חתונה'; e[6] = '2026-12-28'; e[7] = 'כן'; e[43] = 'כן'; e[34] = 'אירוע בדיקה'; e[39] = '2026-12-20'; e[40] = ''; e[41] = w3;
  const guests = []; for (let i = 0; i < 40; i++) { const g = Array(31).fill(''); g[28] = T1; g[2] = 'G' + i; g[3] = 'אורח ' + i; g[4] = '0520000' + String(i).padStart(3, '0'); g[15] = ''; guests.push(g); }
  return { events: { values: [e] }, guests: { values: guests } };
}
const ph = i => '972520000' + String(i).padStart(3, '0');
function kvOf(extra = {}, failGet = () => false) {
  const m = new Map(Object.entries(extra)); for (let i = 0; i < 40; i++) m.set(`wsent:${T1}:1:${ph(i)}`, '1');
  return { m, get: async k => { if (failGet(k)) throw new Error('kv down'); return m.has(k) ? m.get(k) : null; }, put: async () => {},
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }) };
}
const deps = w3 => ({ snapshotCached: async () => raw(w3), auditQuery: async () => [], isTestEventRow: () => false, planKeyOf: () => 'premium', ilDate: () => TODAY,
  sendWindowState: () => ({ open: true }), sendingPaused: async () => false, kvPrefix: async () => ({}), guestPhoneIds: () => ['A'], normPhone: x => x });
const w = (b, key) => b.events[0].types.find(t => t.key === key);

test('send board: 40 guests were sent wave 1; 25 marker reads fail → still 40 sent and nobody "in the queue", and the board says its reads failed', async () => {
  const ok = await sendBoardData({ RATE: kvOf() }, deps(), { force: true, days: 3, detail: false });
  assert.equal(w(ok, 'w1').sent, 40); assert.equal(w(ok, 'w1').pending.total, 0); assert.equal(ok.marks.failed, 0);
  const bad = await sendBoardData({ RATE: kvOf({}, k => /^wsent:.*:1:/.test(k) && Number(k.slice(-3)) >= 15) }, deps(), { force: true, days: 3, detail: false });
  assert.equal(w(bad, 'w1').sent, 40); assert.equal(w(bad, 'w1').audience, 40); assert.equal(w(bad, 'w1').pending.total, 0);
  assert.equal(bad.marks.failed, 25);
});

test('send board: a wave 3 date without the paid add-on is not a due send (the engine holds it); with the add-on it is', async () => {
  const unpaid = await sendBoardData({ RATE: kvOf() }, deps('2026-12-21'), { force: true, days: 3, detail: false });
  assert.equal(w(unpaid, 'w3'), undefined);
  const paid = await sendBoardData({ RATE: kvOf({ ['extrasend:' + T1]: '{"at":"2026-12-19T10:00:00Z","scope":"all"}' }) }, deps('2026-12-21'), { force: true, days: 3, detail: false });
  assert.equal(w(paid, 'w3').due, '2026-12-21'); assert.equal(w(paid, 'w3').pending.total, 40);
});
