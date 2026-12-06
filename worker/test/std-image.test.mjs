// node --test worker/test/std-image.test.mjs — 06/12 Richard: "למה אני לא יכול לראות את התמונה של הסייב דה דייט".
// The Save the Date has its own image; with none, nothing sends and the board says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stdRow, STD_IMG_TEMPLATE, STD_NOIMG_HE } from '../std.js';
import { buildDashboard } from '../dashboard.js';
import { templatePayload } from '../tmpl-create.js';

const TOK = 'aaaa1111-2222-4333-8444-555566667777';
const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const IMG = 'https://go.ishur.io/img/std/pub?v=1';

test('board row: no image → "חסרה תמונה ל-Save the Date"; with an image → the normal state + the image', () => {
  const base = { todayIso: '2027-01-12', ilHour: 12, total: 100 };
  const no = stdRow({ on: true, date: '2027-01-14' }, base);
  assert.equal(no.noimg, true); assert.equal(no.img, ''); assert.match(no.state_he, new RegExp('^' + STD_NOIMG_HE));
  const nodate = stdRow({ on: true, date: '' }, base);
  assert.equal(nodate.noimg, true); assert.equal(nodate.pick, true, 'the day can still be picked');
  const passed = stdRow({ on: true, date: '2027-01-10' }, base);
  assert.equal(passed.noimg, true, 'its day passed without an image: still says why');
  const ok = stdRow({ on: true, date: '2027-01-14' }, { ...base, img: IMG });
  assert.equal(ok.noimg, false); assert.equal(ok.img, IMG); assert.match(ok.state_he, /מתוזמן ל-14\/01/);
  const sent = stdRow({ on: true, date: '2027-01-11' }, { ...base, count: 98, flag: true });
  assert.equal(sent.noimg, false, 'after it went, no "missing image" note');
});

test('buildDashboard passes the image to the row', () => {
  const row = Array(45).fill(''); row[1] = TOK; row[6] = '2099-12-02'; row[39] = '2099-11-01'; row[31] = 'פרמיום';
  const raw = { events: { values: [Array(45).fill('h'), row] }, guests: { values: [] } };
  const s = buildDashboard(TOK, raw, 0, { std: { rec: { on: true, date: '2099-10-20' }, count: 0, dead: 0, flag: false, img: IMG } }).sends[0];
  assert.equal(s.key, 'std'); assert.equal(s.img, IMG); assert.equal(s.noimg, false);
});

test('engine: image template with the image header; no image → held, before the template check', () => {
  assert.equal(STD_IMG_TEMPLATE, 'save_the_date_img');
  assert.match(src, /sendTemplate\(env, phone, STD_IMG_TEMPLATE, \[name, occasion, hosts, date\], stdImg,/);
  assert.match(src, /if \(!\(await stdImageUrl\(env, token\)\)\) out\.push\(\{ token, type: 'std_held', why: 'no-image' \}\);\n\s+else if \(!dry && !\(await templateApproved\(env, STD_IMG_TEMPLATE\)\)\)/);
  assert.doesNotMatch(src, /sendTemplate\(env, phone, STD_TEMPLATE,/, 'the text-only template is not sent any more');
});

test('upload: purpose std_image stores stdimg:<token>, only for a bought Save the Date, JPEG/PNG only', () => {
  const i = src.indexOf("if (purpose === 'std_image') {");
  assert.ok(i > 0);
  const blk = src.slice(i, i + 1600);
  assert.match(blk, /std-not-paid/);
  assert.match(blk, /sniffImage/);
  assert.match(blk, /env\.RATE\.put\('stdimg:' \+ token/);
  assert.match(blk, /already-sent/);
  assert.match(src, /const isStd = pathname\.startsWith\('\/img\/std\/'\)/);
});

test('template payload: IMAGE header + body + one dynamic URL button', () => {
  const p = templatePayload({ name: 'save_the_date_img', category: 'UTILITY', body: 'שלום {{1}} {{2}} {{3}} {{4}}', example: ['א', 'ב', 'ג', 'ד'],
    header_handle: 'H1', url_button: { text: 'הוספה ליומן', url: 'https://go.ishur.io/cal/{{1}}', example: 'x.ics' } });
  assert.equal(p.error, undefined);
  const c = p.payload.components;
  assert.deepEqual(c[0], { type: 'HEADER', format: 'IMAGE', example: { header_handle: ['H1'] } });
  assert.equal(c[1].type, 'BODY');
  assert.deepEqual(c[2], { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'הוספה ליומן', url: 'https://go.ishur.io/cal/{{1}}', example: ['https://go.ishur.io/cal/x.ics'] }] });
  assert.equal(templatePayload({ name: 'abc', body: 'x', url_button: { text: 'a', url: 'http://x' } }).error, 'bad-url-button');
  assert.equal(templatePayload({ name: 'abc', body: 'x', url_button: { text: 'a', url: 'https://x/{{1}}' } }).error, 'bad-url-button', 'a dynamic URL needs an example');
});
