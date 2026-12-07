// node --test worker/test/std-text.test.mjs — 07/12 Richard: the Save the Date the board previews is the text that goes out
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stdMessage, stdCustomBody, stdCustomTemplateInput, parseStdTmpl, stdFill, STD_IMG_TEMPLATE, STD_SENDER_LINE } from '../std.js';
import { templatePayload } from '../tmpl-create.js';

const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const CLIENT = 'החתונה של נעם ונעמה מתקרבת\nמזמינים אתכם להיות חלק מהשמחה הגדולה\n📅 ט"ז שבט 24.1.2027\n🕐 קבלת פנים 19:00\n📍 הרמוניה בגן, צומת כנות\n\nנשמח לדעת אם תגיעו:';
const HOUSE = 'שלום {{1}},\n\nשמרו את התאריך! 🗓️\n{{2}} של {{3}} יתקיים ב-{{4}}.';

test('custom wording: preview text equals the BODY Meta approves, and the send has no body parameters', () => {
  const p = templatePayload(stdCustomTemplateInput({ name: 'ishur_std_abcd1234_1', clientText: CLIENT, headerHandle: 'h', example: 'pub' }));
  assert.equal(p.error, undefined);
  const body = p.payload.components.find(c => c.type === 'BODY').text;
  const custom = parseStdTmpl({ name: 'ishur_std_abcd1234_1', body: stdCustomBody(CLIENT) });
  const preview = stdMessage({ custom, name: 'דנה' });
  const send = stdMessage({ custom, name: 'משה כהן', occasion: 'חתונה', hosts: 'x', date: 'y' });
  assert.equal(preview.text, body);
  assert.equal(send.text, body);
  assert.equal(send.template, 'ishur_std_abcd1234_1');
  assert.deepEqual(send.params, []);
  assert.ok(body.startsWith(CLIENT));                       /* her words, unchanged */
  assert.ok(body.endsWith(STD_SENDER_LINE));
  assert.equal(p.payload.components[0].format, 'IMAGE');
  const btn = p.payload.components.find(c => c.type === 'BUTTONS').buttons[0];
  assert.equal(btn.type, 'URL'); assert.equal(btn.text, 'הוספה ליומן'); assert.equal(btn.url, 'https://go.ishur.io/cal/{{1}}');
});

test('house wording: preview text equals the house body filled with the send parameters', () => {
  const vals = { occasion: 'חתונה', hosts: 'נעם ונעמה', date: '24/01/2027' };
  const preview = stdMessage({ houseBody: HOUSE, name: 'דנה', ...vals });
  const send = stdMessage({ name: 'דנה', ...vals });
  assert.equal(send.template, STD_IMG_TEMPLATE);
  assert.equal(preview.text, stdFill(HOUSE, send.params));
});

test('index.js: send, gate and preview all go through stdMessage / stdtmpl', () => {
  assert.match(src, /sendTemplate\(env, phone, stdMessage\(\{ custom: stdCustom \}\)\.template, stdMessage\(\{ custom: stdCustom \}\)\.params, stdImg,/);
  assert.match(src, /templateApproved\(env, stdTmplName\)\)\) \{\n\s+out\.push\(\{ token, type: 'std_held', why: 'template-pending', template: stdTmplName \}\)/);
  assert.match(src, /stdMessage\(\{ custom: stdCustom, houseBody/);
});

test('parseStdTmpl rejects bad records', () => {
  assert.equal(parseStdTmpl(null), null);
  assert.equal(parseStdTmpl('{"name":"Bad Name","body":"x"}'), null);
  assert.equal(parseStdTmpl('{"name":"ishur_std_a_1","body":""}'), null);
});

import { stdRow, stdApprovalHe } from '../std.js';
test('board row shows the Meta review state while nothing has gone', () => {
  const rec = { on: true, date: '2026-12-09' };
  const o = { todayIso: '2026-12-07', ilHour: 12, img: 'x' };
  assert.match(stdRow(rec, { ...o, approval: 'PENDING' }).state_he, /ממתין לאישור Meta$/);
  assert.match(stdRow(rec, { ...o, approval: 'APPROVED' }).state_he, /אושר$/);
  assert.match(stdRow(rec, { ...o, approval: 'REJECTED' }).state_he, /נדחה$/);
  assert.equal(stdRow(rec, { ...o, approval: 'PENDING' }).approval_he, 'ממתין לאישור Meta');
  assert.doesNotMatch(stdRow(rec, { ...o, count: 5, total: 5, approval: 'PENDING' }).state_he, /Meta/);
  assert.equal(stdApprovalHe(''), '');
});
test('held Save the Date alerts the team on Slack once a day', () => {
  assert.match(src, /stdheldsl:\$\{token\}:\$\{today\}/);
  assert.match(src, /Save the Date מוחזק/);
});
