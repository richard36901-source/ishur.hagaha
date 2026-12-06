// node --test worker/test/ella-schedule.test.mjs — 06/12 Richard: "כל תאריך אני רוצה לשנות כל עוד זה לא שבת"
// every row's day can change (admin + board), no order rule between sends, call rounds per-round days, never on/after the event
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rem2DateError, callDayError, roundDayOk } from '../index.js';
import { buildDashboard } from '../dashboard.js';

const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const TOK = 'aaaa1111-2222-4333-8444-555566667777';

test('no order rule: the second reminder before the first one is saved', () => {
  assert.equal(rem2DateError('2027-01-11', { today: '2027-01-01', d1: '2026-12-27', d2: '2027-01-17', evDate: '2027-01-24' }), '');
  assert.doesNotMatch(src, /return deny\(422, 'out-of-order'/);
  assert.match(src, /warn: 'order'/);
});

test('call days: never Friday, Shabbat, past, or on/after the event', () => {
  const o = { today: '2027-01-01', evDate: '2027-01-24' };
  assert.equal(callDayError('2027-01-12', o), '');
  assert.equal(callDayError('2027-01-15', o), 'friday-calls');
  assert.equal(callDayError('2027-01-16', o), 'shabbat');
  assert.equal(callDayError('2026-12-30', o), 'past');
  assert.equal(callDayError('2027-01-24', o), 'after-event');
});

test('dialer: a round set by hand waits for its day (next round = tries + 1)', () => {
  const rd = { [TOK + ':2']: '2027-01-17' };
  assert.equal(roundDayOk(rd, { token: TOK, tries: 1 }, '2027-01-14'), false, 'round 2 waits for 17/01');
  assert.equal(roundDayOk(rd, { token: TOK, tries: 1 }, '2027-01-17'), true);
  assert.equal(roundDayOk(rd, { token: TOK, tries: 0 }, '2027-01-14'), true, 'round 1 is not touched');
  assert.equal(roundDayOk(rd, { token: TOK, tries: 2 }, '2027-01-14'), true, 'round 3 has no day of its own');
});

const evRow = () => { const r = Array(47).fill(''); r[1] = TOK; r[6] = '2099-01-24'; r[31] = 'הכל כלול'; r[39] = '2098-12-27'; r[40] = '2099-01-06'; return r; };
const raw = () => ({ events: { values: [Array(47).fill('h'), evRow()] }, guests: { values: [] } });

test('board: every call round is editable; a round day set by hand shows, the next one follows it', () => {
  const sends = buildDashboard(TOK, raw(), 0, { rem2: '2099-01-11', callRoundDays: { 2: '2099-01-19' } }).sends;
  const c = Object.fromEntries(sends.filter(s => /^calls/.test(s.key)).map(s => [s.key, s]));
  assert.equal(c.calls.date, '2099-01-12'); assert.equal(c.calls_r2.date, '2099-01-19'); assert.equal(c.calls_r3.date, '2099-01-20');
  for (const k of ['calls', 'calls_r2', 'calls_r3']) { assert.equal(c[k].editable, true, k); assert.equal(c[k].own, true, k); }
  const r2 = sends.find(s => s.key === 'reminder2'); assert.equal(r2.editable, true);
});

test('call rounds never on the event day or after it', () => {
  const sends = buildDashboard(TOK, raw(), 0, { rem2: '2099-01-20' }).sends.filter(s => /^calls/.test(s.key));
  assert.ok(sends.length >= 1);
  for (const c of sends) assert.ok(c.date < '2099-01-24', c.key + ' ' + c.date);
});

test('admin board-move and send-date take every row', () => {
  assert.match(src, /\/\^\(calls\|calls_r\[2-4\]\|std\|reminder2\)\$\/\.test\(String\(b\.type/);
  assert.match(src, /const m = \/\^calls\(\?:_r\(\[2-4\]\)\)\?\$\/\.exec/);
  assert.match(src, /queue = queue\.filter\(g => roundDayOk\(rd, g, t0\)\)/);
});
