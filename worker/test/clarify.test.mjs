import test from 'node:test'; import assert from 'node:assert/strict';
import { handleClarify, runClarify, recipients, readRec, INDEX_KEY, FOOTER } from '../clarify.js';

const TOK = '11111111-2222-4333-8444-555555555555', PL = 'abcdef012345';
const row = (phone, name, ans, tok = TOK) => { const g = []; g[3] = name; g[4] = phone; g[15] = ans; g[28] = tok; return g; };
function mk({ status = 'PENDING', day = '2026-12-28', hm = '11:00', open = true, cap = 1000, guests } = {}) {
  const m = new Map(); const RATE = { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); } };
  const st = { status, day, hm, open, cap, sent: [], slack: [], meta: [], failFor: new Set(), blocked: new Set() };
  st.guests = guests || [row('0501110001', 'אורח בדיקה א', 'מגיע'), row('0501110002', 'אורח בדיקה ב', ''), row('0501110003', 'אורח בדיקה ג', 'לא מגיע'), row('0501110004', 'אורח בדיקה ד', 'אולי'), row('0501110002', 'כפול', ''), row('0509990000', 'אירוע אחר', '', 'other')];
  m.set('plrec:' + PL, JSON.stringify({ token: TOK, title: 'סבב הבהרה', sum: 50 }));
  const d = { deny: (c, e) => ({ status: c, error: e }), okJson: j => j, isAdmin: (e, k) => k === 'K', logEvent: async () => {}, slackSend: async (e, t) => { st.slack.push(t); },
    who: async () => 'בדיקה', now: () => ({ day: st.day, hm: st.hm }), noContact: () => false, sendWindowState: () => ({ open: st.open }), normPhone: p => String(p).replace(/\D/g, '').replace(/^0/, '972'),
    phoneBlocked: async (e, p) => st.blocked.has(p), wrongNum: async () => false, guestCapacity: async () => ({ remaining: st.cap }), pace: 25,
    sendTemplate: async (e, to, name, params, img, lang, ch, ctx) => { if (st.failFor.has(to)) return { ok: false, error: 'x' }; st.sent.push({ to, name, params, ch, wave: ctx.wave }); return { ok: true }; },
    meta: async (e, path, body) => { st.meta.push({ path, body }); return body ? { id: 'T1', status: 'PENDING' } : { status: st.status }; },
    eventFacts: async () => ({ gRows: st.guests, date: '2026-12-31' }) };
  const req = b => ({ json: async () => b });
  return { env: { RATE }, d, st, m, api: b => handleClarify(req({ admin_key: 'K', token: TOK, ...b }), { RATE }, '', d), pay: (ref = 'R1') => m.set('plrec:' + PL, JSON.stringify({ token: TOK, paid: { at: 'x', ref, sum: 50 } })) };
}
const TEXT = 'שלום זוהי הודעת הבהרה\nהאירוע הוא אירוע בוקר.\n\nמחכים לכם';

test('who gets it: everyone with a phone except "לא מגיע", one per phone, only this event', () => {
  const x = mk(); assert.deepEqual(recipients(x.st.guests, TOK, x.d.normPhone).map(g => g.phone), ['972501110001', '972501110002', '972501110004']);
});
test('create: body + house footer only, own template name, own key; the invitation wording key is not written', async () => {
  const x = mk(); const r = await x.api({ action: 'create', text: TEXT, plid: PL });
  assert.equal(r.ok, true); assert.equal(r.n, 3); assert.equal(r.clarify.cutoff, '2026-12-30'); assert.equal(r.clarify.paid, false);
  const sub = x.st.meta[0].body; assert.equal(sub.name, 'ishur_h_11111111_1'); assert.equal(sub.category, 'UTILITY');
  assert.deepEqual(sub.components, [{ type: 'BODY', text: TEXT }, { type: 'FOOTER', text: FOOTER }]);
  assert.equal(x.m.has('customtmpl:' + TOK), false); assert.deepEqual(JSON.parse(x.m.get(INDEX_KEY)), [TOK]);
  assert.equal((await x.api({ action: 'create', text: TEXT, plid: '000000000000' })).error, 'bad-plid');
  assert.equal((await handleClarify({ json: async () => ({ admin_key: 'no', token: TOK }) }, x.env, '', x.d)).status, 403);
});
test('the gate: nothing leaves until BOTH paid and approved; then once, and a second tick or a repeated payment sends nothing more', async () => {
  const x = mk(); await x.api({ action: 'create', text: TEXT, plid: PL });
  assert.equal((await runClarify(x.env, x.d)).events[0].waiting, 'template'); assert.equal(x.st.sent.length, 0, 'not approved, not paid');
  x.pay(); assert.equal((await runClarify(x.env, x.d)).events[0].waiting, 'template'); assert.equal(x.st.sent.length, 0, 'paid but not approved');
  const y = mk({ status: 'APPROVED' }); await y.api({ action: 'create', text: TEXT, plid: PL });
  assert.equal((await runClarify(y.env, y.d)).events[0].waiting, 'payment'); assert.equal(y.st.sent.length, 0, 'approved but not paid');
  y.pay('TEST-1'); assert.equal((await runClarify(y.env, y.d)).events[0].waiting, 'payment', 'a test payment is not a payment'); assert.equal(y.st.sent.length, 0);
  x.st.status = 'APPROVED'; const r = await runClarify(x.env, x.d);
  assert.deepEqual(x.st.sent.map(s => s.to), ['972501110001', '972501110002', '972501110004']); assert.equal(r.events[0].done, true);
  assert.deepEqual([...new Set(x.st.sent.map(s => `${s.name}|${s.ch}|${s.wave}|${s.params.length}`))], ['ishur_h_11111111_1|guests|clarify|0']);
  x.pay('R2'); await runClarify(x.env, x.d); assert.equal(x.st.sent.length, 3, 'nothing more'); const rec = await readRec(x.env, TOK);
  assert.deepEqual([rec.state, rec.total, rec.sent_n], ['done', 3, 3]); assert.deepEqual(JSON.parse(x.m.get(INDEX_KEY)), []);
  assert.equal((await x.api({ action: 'create', text: TEXT, plid: PL })).error, 'already-going', 'a finished round is not started again');
});
test('limits: closed window, after 19:00, hold, daily cap, the switch, and the cutoff (never late)', async () => {
  for (const [name, f, wait] of [['window', x => { x.st.open = false; }, 'window'], ['19:00', x => { x.st.hm = '19:00'; }, 'window'], ['hold', x => x.m.set('hold:' + TOK, '1'), 'hold'], ['cap', x => { x.st.cap = 0; }, 'cap']]) {
    const x = mk({ status: 'APPROVED' }); await x.api({ action: 'create', text: TEXT, plid: PL }); x.pay(); f(x);
    assert.equal((await runClarify(x.env, x.d)).events[0].waiting, wait, name); assert.equal(x.st.sent.length, 0, name);
  }
  const s = mk({ status: 'APPROVED' }); await s.api({ action: 'create', text: TEXT, plid: PL }); s.pay(); s.m.set('clarify:off', '1'); assert.equal((await runClarify(s.env, s.d)).off, true); assert.equal(s.st.sent.length, 0);
  const c = mk({ status: 'APPROVED' }); await c.api({ action: 'create', text: TEXT, plid: PL }); c.pay(); c.st.day = '2026-12-31';
  assert.equal((await runClarify(c.env, c.d)).events[0].expired, true); assert.equal(c.st.sent.length, 0); assert.equal((await readRec(c.env, TOK)).state, 'expired'); assert.equal(c.st.slack.length, 1);
  const p = mk({ status: 'APPROVED' }); await p.api({ action: 'create', text: TEXT, plid: PL }); p.pay(); p.st.cap = 2;
  await runClarify(p.env, p.d); assert.equal(p.st.sent.length, 2); assert.equal((await readRec(p.env, TOK)).state, 'sending'); p.st.cap = 50; await runClarify(p.env, p.d); assert.equal(p.st.sent.length, 3, 'the rest on the next tick, nobody twice');
});
test('a blocked number is skipped; a guest who answered "לא מגיע" before the send is left out; a rejected wording sends nothing; cancel', async () => {
  const x = mk({ status: 'APPROVED' }); await x.api({ action: 'create', text: TEXT, plid: PL }); x.pay(); x.st.blocked.add('972501110001'); x.st.guests[3][15] = 'לא מגיע';
  await runClarify(x.env, x.d); assert.deepEqual(x.st.sent.map(s => s.to), ['972501110002']); assert.equal((await readRec(x.env, TOK)).skipped_n, 1);
  const r = mk({ status: 'REJECTED' }); await r.api({ action: 'create', text: TEXT, plid: PL }); r.pay(); await runClarify(r.env, r.d); await runClarify(r.env, r.d);
  assert.equal(r.st.sent.length, 0); assert.equal(r.st.slack.length, 1, 'one alert, not one per tick');
  const c = mk({ status: 'APPROVED' }); await c.api({ action: 'create', text: TEXT, plid: PL }); assert.equal((await c.api({ action: 'cancel' })).ok, true); c.pay(); await runClarify(c.env, c.d); assert.equal(c.st.sent.length, 0);
});

test('27/12 a first day: paid + approved before it sends nothing; on that day it goes; the day cannot be after the cutoff or changed once sending', async () => {
  const x = mk({ status: 'APPROVED', day: '2026-12-28' }); await x.api({ action: 'create', text: TEXT, plid: PL }); x.pay();
  assert.equal((await x.api({ action: 'when', start: '2026-12-31' })).error, 'bad-start');
  assert.equal((await x.api({ action: 'when', start: '2026-12-29' })).clarify.start, '2026-12-29');
  assert.equal((await runClarify(x.env, x.d)).events[0].waiting, 'day'); assert.equal(x.st.sent.length, 0);
  x.st.day = '2026-12-29'; await runClarify(x.env, x.d); assert.equal(x.st.sent.length, 3);
  assert.equal((await x.api({ action: 'when', start: '2026-12-30' })).error, 'already-going', 'a finished round');
  /* a round that started can still be held back to a day: the guests who did not get it wait, nobody gets it twice */
  const y = mk({ status: 'APPROVED', day: '2026-12-27' }); await y.api({ action: 'create', text: TEXT, plid: PL }); y.pay(); y.st.cap = 1; await runClarify(y.env, y.d); assert.equal(y.st.sent.length, 1);
  y.st.cap = 50; assert.equal((await y.api({ action: 'when', start: '2026-12-29' })).ok, true); await runClarify(y.env, y.d); assert.equal(y.st.sent.length, 1, 'held');
  y.st.day = '2026-12-29'; await runClarify(y.env, y.d); assert.deepEqual(y.st.sent.map(s => s.to).sort(), ['972501110001', '972501110002', '972501110004']);
});
