// node --test worker/test/rem2.test.mjs — 06/12 Richard: a second reminder to the undecided in every package
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rem2DateError } from '../index.js';
import { buildDashboard } from '../dashboard.js';
const TOK = 'aaaa1111-2222-4333-8444-555566667777';
const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const raw = (d1, d2) => { const r = Array(45).fill(''); r[1] = TOK; r[6] = '2099-12-20'; r[31] = 'בסיס'; r[39] = d1; r[40] = d2; return { events: { values: [Array(45).fill('h'), r] }, guests: { values: [] } }; };

test('day rules: after the invitation and the first reminder, before the event, never Saturday or past', () => {
  const o = { today: '2099-11-01', d1: '2099-12-01', d2: '2099-12-05', evDate: '2099-12-20' };
  assert.equal(rem2DateError('2099-12-08', o), '');
  assert.equal(rem2DateError('2099-12-05', o), 'shabbat');   /* 06/12 Richard: no order rule any more — only the day rules */
  assert.equal(rem2DateError('2099-12-03', { ...o, d2: '' }), '');
  assert.equal(rem2DateError('2099-12-01', { ...o, d2: '' }), '', '06/12: before the invitation is allowed (the board warns)');
  assert.equal(rem2DateError('2099-12-20', o), 'after-event');
  assert.equal(rem2DateError('2099-10-01', o), 'past');
  assert.equal(rem2DateError('2099-12-12', o), 'shabbat');
  assert.equal(rem2DateError('x', o), 'bad-date');
});

test('board: every event with an invitation day gets the row; no day → a picker, nothing scheduled by itself', () => {
  const pick = buildDashboard(TOK, raw('2099-12-01', '2099-12-05'), 0, {}).sends.find(s => s.key === 'reminder2');
  assert.equal(pick.label, 'תזכורת שנייה למתלבטים'); assert.equal(pick.pick, true); assert.equal(pick.date, '');
  const set = buildDashboard(TOK, raw('2099-12-01', '2099-12-05'), 0, { rem2: '2099-12-09' }).sends;
  const i = set.findIndex(s => s.key === 'reminder2');
  assert.equal(set[i].date, '2099-12-09'); assert.equal(set[i].status, 'scheduled'); assert.ok(!set[i].pick);
  assert.equal(set[i - 1].key, 'reminder', 'comes right after the first reminder');
  assert.equal(buildDashboard(TOK, raw('', ''), 0, {}).sends.some(s => s.key === 'reminder2'), false, 'no invitation day yet → no row');
});

test('engine: wave 4 = reminder template, only the undecided, only after wave 1, no sheet column; the paid extra send stays wave 3', () => {
  assert.match(src, /\{ key: 4, kv: 'rem2', onlyUnanswered: true \}/);
  assert.match(src, /\{ key: 3, col: 41, onlyUnanswered: false \}/);
  assert.match(src, /wave\.key === 2 \|\| wave\.key === 4 \? remindTmpl : inviteTmpl/);
  /* 07/12 fix: "after wave 1" = wave 1 went out (wave1WentOut, see wave1-went-out.test.mjs), not the all-success flag */
  assert.match(src, /if \(wave\.key === 4 && env\.RATE && !\(await wave1WentOut\(env, token, ev, today\)\)\) continue;/);
  assert.match(src, /send \|\| ''\)\.trim\(\) === 'reminder2'\) return rem2SetDate/);
  assert.match(src, /consentRefusal\(cgate\.reason, \{ cors \}, origin\);\n  \/\* 06\/12: the second reminder's day/, 'the setup form stores the day only after the consent gate');
});
