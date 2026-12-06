// node --test worker/test/std.test.mjs — 06/12 Richard: the Save the Date add-on (₪35, one send before the invitation, calendar button only)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStd, stdDateError, stdDue, stdRow, stdButton, STD_PRICE, STD_TEMPLATE } from '../std.js';
import { buildDashboard } from '../dashboard.js';
import { classifyAddons } from '../manage-pay.js';

const TOK = 'aaaa1111-2222-4333-8444-555566667777';
const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');

test('price and template are fixed', () => {
  assert.equal(STD_PRICE, 35);
  assert.equal(STD_TEMPLATE, 'save_the_date_ishur');
});

test('parseStd: only an "on" record counts; a bad date becomes empty', () => {
  assert.equal(parseStd(null), null);
  assert.equal(parseStd('{"on":false}'), null);
  assert.deepEqual(parseStd('{"on":true,"date":"x"}').date, '');
  assert.equal(parseStd('{"on":true,"date":"2027-01-10","ref":"r1"}').date, '2027-01-10');
});

test('the day must come before the invitation and the event, never past, never Saturday', () => {
  const o = { today: '2026-12-06', invite: '2027-01-20', evDate: '2027-03-01' };
  assert.equal(stdDateError('2027-01-10', o), '');
  assert.equal(stdDateError('2027-01-20', o), '', '06/12 Richard: no order rule (the board warns)');
  assert.equal(stdDateError('2027-01-25', o), '');
  assert.equal(stdDateError('2026-12-01', o), 'past');
  assert.equal(stdDateError('2027-01-09', o), 'shabbat');
  assert.equal(stdDateError('2027-03-02', { today: '2026-12-06', evDate: '2027-03-01' }), 'after-event');
  assert.equal(stdDateError('nope', o), 'bad-date');
  assert.equal(stdDateError('2027-01-10', { today: '2026-12-06' }), '', 'no invitation date yet: only the other rules');
});

test('stdDue: its day (claimable 3 days), not before the invitation went, not after the event', () => {
  const rec = { on: true, date: '2027-01-10' };
  assert.equal(stdDue(rec, { today: '2027-01-09', invite: '2027-01-20' }), false);
  assert.equal(stdDue(rec, { today: '2027-01-10', invite: '2027-01-20' }), true);
  assert.equal(stdDue(rec, { today: '2027-01-13', invite: '2027-01-20' }), true);
  assert.equal(stdDue(rec, { today: '2027-01-14', invite: '2027-01-20' }), false);
  assert.equal(stdDue({ on: true, date: '' }, { today: '2027-01-10' }), false, 'no day picked → nothing');
  assert.equal(stdDue(rec, { today: '2027-01-11', invite: '2027-01-11' }), true, '06/12: the order is free — its own day sends it');
});

test('board row: delivery state only, never answers', () => {
  /* 06/12: with its image uploaded (the no-image state is in std-image.test.mjs) */
  const base = { todayIso: '2027-01-12', ilHour: 12, total: 100, img: 'https://go.ishur.io/img/std/p?v=1' };
  const pick = stdRow({ on: true, date: '' }, base);
  assert.equal(pick.key, 'std'); assert.equal(pick.pick, true); assert.equal(pick.state_he, 'עוד לא נקבע תאריך');
  const sch = stdRow({ on: true, date: '2027-01-14' }, base);
  assert.equal(sch.status, 'scheduled'); assert.equal(sch.editable, true); assert.match(sch.state_he, /מתוזמן ל-14\/01/);
  const run = stdRow({ on: true, date: '2027-01-12' }, { ...base, count: 40, dead: 2 });
  assert.equal(run.status, 'running'); assert.equal(run.state_he, 'בשליחה · נשלח ל-40 מתוך 100 · לא נמסרו 2');
  const done = stdRow({ on: true, date: '2027-01-11' }, { ...base, count: 98, flag: true });
  assert.equal(done.status, 'sent'); assert.equal(done.state_he, 'נשלח ל-98 מתוך 100');
  for (const r of [pick, sch, run, done]) { assert.equal(r.stats, undefined, 'no answers ever'); assert.doesNotMatch(r.state_he, /מגיע|ענו/); }
  assert.equal(stdRow(null, base), null);
});

test('the calendar button carries the public id, not the event token', () => {
  assert.deepEqual(stdButton('pub-1'), [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'pub-1.ics' }] }]);
  assert.match(src, /components: stdButton\(stdPub\)/);
  assert.match(src, /const stdPub = wave\.std \? await pubIdOf\(env, token\)/);
});

test('buildDashboard: the Save the Date row comes first, before the invitation', () => {
  const row = Array(45).fill(''); row[1] = TOK; row[6] = '2099-12-02'; row[39] = '2099-11-01'; row[31] = 'פרמיום';
  const raw = { events: { values: [Array(45).fill('h'), row] }, guests: { values: [] } };
  const without = buildDashboard(TOK, raw, 0, {}).sends;
  assert.equal(without.some(s => s.key === 'std'), false);
  const sends = buildDashboard(TOK, raw, 0, { std: { rec: { on: true, date: '2099-10-20' }, count: 0, dead: 0, flag: false } }).sends;
  assert.equal(sends[0].key, 'std'); assert.equal(sends[1].key, 'invite');
  assert.equal(sends[0].label, 'Save the Date');
});

test('engine: own template, no sheet write-back, no A/B or yes/no twin, held until Meta approves', () => {
  assert.match(src, /if \(!dry && okRows\.length && !wave\.std && wave\.key !== 4\)/);
  assert.match(src, /const abv = wave\.std \|\|/);
  assert.match(src, /const ynTwin = !wave\.std &&/);
  /* 06/12: the image template now (std-image.test.mjs covers the image gate) */
  assert.match(src, /templateApproved\(env, STD_IMG_TEMPLATE\)\)\) out\.push\(\{ token, type: 'std_held'/);
  assert.match(src, /if \(\/save the date\/i\.test\(d\)\) return \{ kind: 'std'/);
  assert.match(src, /std: +\{ label: STD_LABEL, n: total, price: total \? STD_PRICE : 0 \}/);
});

test('manage-pay lists a bought Save the Date', () => {
  const out = classifyAddons({ std: JSON.stringify({ on: true, ref: 'admin', at: '2026-12-06T10:00:00Z' }) });
  assert.equal(out.filter(x => x.kind === 'std').length, 1);
});
