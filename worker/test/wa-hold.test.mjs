/* 15/12/2026 Richard: a team message that meets Noa's closed 24h window is kept, a "message waiting" template goes
   out, and the person's next message sends what was kept. Never for a client, a lead or a guest. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { holdIfClosed, drainHeld, isTeamPhone, HOLD_TEMPLATE } from '../wa-hold.js';

function memKv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); } };
}
const OWNER = '972500005001', STAFF = '972500005002', CLIENT = '972500005003';
const NOW = Date.parse('2026-12-15T16:00:00Z'), H = 3600e3;
const tmpl = (ok = true) => { const calls = []; const f = async (e, to, name, params, img, lang, ch) => { calls.push({ to, name, ch }); return ok ? { ok: true } : { ok: false, error: 'template pending' }; }; f.calls = calls; return f; };

test('team only: the owner and a staff record; a client is not our case', async () => {
  const env = { RATE: memKv({ ['staff:' + STAFF]: '{}' }) };
  assert.equal(await isTeamPhone(env, OWNER, OWNER), true);
  assert.equal(await isTeamPhone(env, STAFF, OWNER), true);
  assert.equal(await isTeamPhone(env, CLIENT, OWNER), false);
  const t = tmpl();
  assert.equal(await holdIfClosed(env, CLIENT, 'שלום', { ownerPhone: OWNER, sendTemplate: t, now: NOW }), null);
  assert.equal(t.calls.length, 0); assert.equal(env.RATE.m.has('wahold:' + CLIENT), false);
});

test('an open window on Noa\'s line: nothing is kept, the text goes as usual', async () => {
  const env = { RATE: memKv({ ['conv:' + OWNER]: JSON.stringify({ last_in_ts: NOW - 2 * H, last_in_line: 'client' }) }) };
  assert.equal(await holdIfClosed(env, OWNER, 'שלום', { ownerPhone: OWNER, sendTemplate: tmpl(), now: NOW }), null);
});

test('a closed window: the text is kept and ONE template goes out, however many texts follow', async () => {
  const env = { RATE: memKv({ ['conv:' + OWNER]: JSON.stringify({ last_in_ts: NOW - 28 * H, last_in_line: 'client' }) }) };
  const t = tmpl();
  const a = await holdIfClosed(env, OWNER, 'הודעה 1', { ownerPhone: OWNER, sendTemplate: t, now: NOW });
  const b = await holdIfClosed(env, OWNER, 'הודעה 2', { ownerPhone: OWNER, sendTemplate: t, now: NOW });
  assert.deepEqual([a.held, a.asked, a.queued, b.queued, b.why], [true, true, 1, 2, 'already-asked']);
  assert.deepEqual(t.calls, [{ to: OWNER, name: HOLD_TEMPLATE, ch: 'client' }]);
  /* a last message to the guests' number does not open Noa's window */
  const env2 = { RATE: memKv({ ['conv:' + OWNER]: JSON.stringify({ last_in_ts: NOW - 1 * H, last_in_line: 'guests' }) }) };
  assert.equal((await holdIfClosed(env2, OWNER, 'x', { ownerPhone: OWNER, sendTemplate: tmpl(), now: NOW })).held, true);
});

test('the template is refused (still pending at Meta) or it is Shabbat: the text still waits, and the answer says why', async () => {
  const env = { RATE: memKv() };
  const r = await holdIfClosed(env, OWNER, 'x', { ownerPhone: OWNER, sendTemplate: tmpl(false), now: NOW });
  assert.deepEqual([r.held, r.asked, r.why], [true, false, 'template pending']);
  assert.equal(env.RATE.m.has('waholdask:' + OWNER), false, 'the next text tries the template again');
  const t = tmpl(); const s = await holdIfClosed({ RATE: memKv() }, OWNER, 'x', { ownerPhone: OWNER, sendTemplate: t, now: NOW, shabbat: true });
  assert.deepEqual([s.held, s.asked, s.why, t.calls.length], [true, false, 'shabbat', 0]);
});

test('their next message sends what was kept, in order, once; a text that fails stays for the next time', async () => {
  const env = { RATE: memKv() }; const t = tmpl();
  for (const x of ['א', 'ב', 'ג']) await holdIfClosed(env, OWNER, x, { ownerPhone: OWNER, sendTemplate: t, now: NOW });
  const sent = []; const sendText = async (e, to, text) => { sent.push(text); return { ok: text !== 'ב' }; };
  assert.equal(await drainHeld(env, OWNER, { sendText }), 2);
  assert.deepEqual(sent, ['א', 'ב', 'ג']);
  assert.deepEqual(JSON.parse(env.RATE.m.get('wahold:' + OWNER)).map(m => m.text), ['ב']);
  assert.equal(env.RATE.m.has('waholdask:' + OWNER), false);
  assert.equal(await drainHeld(env, CLIENT, { sendText }), 0);
});

test('wiring: the admin text send asks first, and an inbound message on Noa\'s line drains', () => {
  const idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(idx, /if \(String\(body\.channel \|\| ''\) !== 'guests'\) res = await holdIfClosed\(env, to, body\.text \|\| '', \{ ownerPhone: OWNER_PHONE, sendTemplate, shabbat: shabbatHold\(\) \}\);\n\s+if \(!res\) res = await sendText\(env, to, body\.text \|\| ''\);/);
  assert.match(idx, /if \(sendCh !== 'guests' && ch !== 'guests'\) await drainHeld\(env, from, \{ sendText \}\)/);
});
