// node --test worker/test/std-staff.test.mjs — 07/12 Richard: Save the Date wording seen and edited from ניהול לקוח
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleStdText, cleanStdText, stdTextError, nextStdName } from '../std-staff.js';
import { STD_SENDER_LINE, parseStdTmpl, stdMessage } from '../std.js';

const TOK = 'abcd1234-1111-2222-3333-444455556666';
function deps(o = {}) {
  const kv = new Map(o.kv || []), created = [], logs = [];
  return { kv, created, logs, d: {
    isAdmin: (e, k) => k === 'K', kvGet: async k => kv.get(k) ?? null, kvPut: async (k, v) => { kv.set(k, v); },
    status: async name => (o.status || {})[name] || '', imageUrl: async () => (o.img === undefined ? 'https://go.ishur.io/img/std/p1?v=1' : o.img),
    pubId: async () => 'p1', headerHandle: async () => (o.handle === undefined ? 'H' : o.handle),
    createTemplate: async p => { created.push(p); return o.refuse ? { ok: false, meta: { error: 'x' } } : { ok: true, meta: { id: '1', status: 'PENDING' } }; },
    log: async x => { logs.push(x); }, now: () => '2026-12-07T20:00:00Z' } };
}

test('staff only: a wrong key is refused, nothing is read or created', async () => {
  const t = deps(); const r = await handleStdText({}, { admin_key: 'no', token: TOK, action: 'save', text: 'שלום' }, t.d);
  assert.equal(r.status, 403); assert.equal(t.created.length, 0);
});

test('get: house template and its live state when the event has no wording of its own', async () => {
  const t = deps({ status: { save_the_date_img: 'APPROVED' } });
  const r = await handleStdText({}, { admin_key: 'K', token: TOK, action: 'get' }, t.d);
  assert.equal(r.body.ok, true); assert.equal(r.body.custom, false); assert.equal(r.body.approval_he, 'אושר');
});

test('save: a new template (image + text + house line + calendar button), KV points at it, state pending; nothing sent', async () => {
  const t = deps({ kv: [['stdtmpl:' + TOK, JSON.stringify({ name: 'ishur_std_abcd1234_2', body: 'x\n\n' + STD_SENDER_LINE, client_text: 'x' })]] });
  const text = 'החתונה של נעם ונעמה\n📅 24.1.2027\n\n' + STD_SENDER_LINE;   /* a pasted house line is not doubled */
  const r = await handleStdText({}, { admin_key: 'K', token: TOK, action: 'save', text }, t.d);
  assert.equal(r.body.ok, true); assert.equal(r.body.approval_he, 'ממתין לאישור Meta'); assert.equal(r.body.template, 'ishur_std_abcd1234_3');
  const p = t.created[0], body = p.components.find(c => c.type === 'BODY').text;
  assert.equal(p.name, 'ishur_std_abcd1234_3'); assert.equal(p.components[0].format, 'IMAGE');
  assert.equal(body, 'החתונה של נעם ונעמה\n📅 24.1.2027\n\n' + STD_SENDER_LINE);
  assert.equal(body.split(STD_SENDER_LINE).length, 2);
  assert.ok(body.endsWith(STD_SENDER_LINE));
  const rec = parseStdTmpl(t.kv.get('stdtmpl:' + TOK));
  assert.equal(rec.name, 'ishur_std_abcd1234_3');
  assert.equal(stdMessage({ custom: rec }).text, body);   /* what the board previews and the send uses */
});

test('save refuses: empty, variables, too long, no image, Meta refused (KV unchanged)', async () => {
  for (const [text, err] of [['  ', 'empty'], ['שלום {{1}}', 'no-variables'], ['א'.repeat(901), 'too-long']]) {
    const t = deps(); const r = await handleStdText({}, { admin_key: 'K', token: TOK, action: 'save', text }, t.d);
    assert.equal(r.body.error, err); assert.equal(t.created.length, 0);
  }
  let t = deps({ img: '' }); assert.equal((await handleStdText({}, { admin_key: 'K', token: TOK, action: 'save', text: 'שלום' }, t.d)).body.error, 'no-image');
  t = deps({ refuse: true }); const r = await handleStdText({}, { admin_key: 'K', token: TOK, action: 'save', text: 'שלום' }, t.d);
  assert.equal(r.body.error, 'meta-refused'); assert.equal(t.kv.has('stdtmpl:' + TOK), false);
});

test('helpers', () => {
  assert.equal(cleanStdText('שלום\r\n\r\nנשלח ע״י ishur.io · הגיע בטעות? השיבו ״טעות״'), 'שלום');
  assert.equal(stdTextError('ok'), '');
  assert.equal(nextStdName(TOK, null), 'ishur_std_abcd1234_1');
  assert.equal(nextStdName(TOK, 'other_name'), 'ishur_std_abcd1234_1');
});

test('index.js wires /api/admin/std-text to handleStdText with the guests WABA', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /url\.pathname === '\/api\/admin\/std-text'/);
  assert.match(src, /handleStdText\(env, b, \{/);
});
