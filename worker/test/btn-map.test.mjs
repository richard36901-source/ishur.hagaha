/* 28/11 btn-map.js: an event's own invitation buttons (Esti Ziv's bar mitzvah: כותל / מסעדה / שניהם / לא מגיע) */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { btnAnswerOf, normBtnMap, applyBtnMap, listParts, partCounts, sendHoursOpen, handleBtnMap } from '../btn-map.js';
import { addParts } from '../answers-log.js';
import { templatePayload } from '../tmpl-create.js';
import { parseInboundReply } from '../whatsapp.js';
import { nameFamily } from '../guest-name.js';

const REC = JSON.parse(fs.readFileSync(new URL('../../scripts/esti-4btn-template.json', import.meta.url), 'utf8'));
const MAP = REC.map, TOK = REC.token, OTHER = '11111111-2222-4333-8444-555555555555';

function fakeKV(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, { v, meta: undefined }]));
  return { m,
    async get(k) { return m.has(k) ? m.get(k).v : null; },
    async put(k, v, o = {}) { m.set(k, { v: String(v), meta: o.metadata }); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: m.get(name).meta })), list_complete: true }; } };
}
const btn = t => ({ type: 'button', button: { text: t, payload: t } });
const txt = t => ({ type: 'text', text: { body: t } });
const G = (token, id = 'g1') => ({ token, guest_id: id, name: 'דנה' });

test('the map keys are exactly the template buttons (one source), each ≤ 25 characters', () => {
  assert.deepEqual(Object.keys(MAP.buttons), REC.submit.buttons);
  for (const b of REC.submit.buttons) assert.ok([...b].length <= 25, b);
  assert.ok(normBtnMap(MAP));
});
test('tap → rsvp + part', () => {
  assert.deepEqual(btnAnswerOf(MAP, 'מגיע לכותל'), { rsvp: 'מגיע', choice: 'kotel' });
  assert.deepEqual(btnAnswerOf(MAP, 'מגיע למסעדה'), { rsvp: 'מגיע', choice: 'restaurant' });
  assert.deepEqual(btnAnswerOf(MAP, 'מגיע גם לכותל וגם למסעדה'), { rsvp: 'מגיע', choice: 'both' });
  assert.deepEqual(btnAnswerOf(MAP, 'לא מגיע'), { rsvp: 'לא מגיע', choice: null });
});
test('typing the same words works (gender, marks, emoji, spacing); other words do not', () => {
  assert.deepEqual(btnAnswerOf(MAP, '‏מגיעה   לכותל!'), { rsvp: 'מגיע', choice: 'kotel' });
  assert.deepEqual(btnAnswerOf(MAP, 'מגיעים גם לכותל וגם למסעדה 🎉'), { rsvp: 'מגיע', choice: 'both' });
  assert.deepEqual(btnAnswerOf(MAP, 'לא מגיעה'), { rsvp: 'לא מגיע', choice: null });
  for (const t of ['מגיע', 'כותל', 'מגיע לכותל ואולי למסעדה', 'אנחנו 4', '']) assert.equal(btnAnswerOf(MAP, t), null, t);
});
test('the hook: a tap records the part and hands the existing flow a plain RSVP without a count', async () => {
  const env = { RATE: fakeKV({ ['btnmap:' + TOK]: JSON.stringify(MAP) }) };
  assert.deepEqual(await applyBtnMap(env, G(TOK), btn('מגיע למסעדה')), { kind: 'rsvp', outcome: 'מגיע' });
  assert.deepEqual(await listParts(env, TOK), { g1: 'restaurant' });
  assert.deepEqual(await applyBtnMap(env, G(TOK, 'g2'), txt('מגיעה לכותל')), { kind: 'rsvp', outcome: 'מגיע' });
  assert.deepEqual(await listParts(env, TOK), { g1: 'restaurant', g2: 'kotel' });
});
test('idempotent: the same tap twice gives the same state; a later "לא מגיע" clears the part', async () => {
  const env = { RATE: fakeKV({ ['btnmap:' + TOK]: JSON.stringify(MAP) }) };
  await applyBtnMap(env, G(TOK), btn('מגיע לכותל')); const a = await listParts(env, TOK);
  await applyBtnMap(env, G(TOK), btn('מגיע לכותל')); assert.deepEqual(await listParts(env, TOK), a);
  assert.equal(env.RATE.m.size, 2);
  assert.deepEqual(await applyBtnMap(env, G(TOK), btn('לא מגיע')), { kind: 'rsvp', outcome: 'לא מגיע' });
  assert.deepEqual(await listParts(env, TOK), {});
});
test('other events are unaffected: no map → null, nothing written, the generic parser decides as before', async () => {
  const env = { RATE: fakeKV({ ['btnmap:' + TOK]: JSON.stringify(MAP) }) };
  for (const t of ['מגיע לכותל', 'מגיע/ה', 'לא מגיע/ה']) assert.equal(await applyBtnMap(env, G(OTHER), btn(t)), null);
  assert.equal([...env.RATE.m.keys()].filter(k => k.startsWith('bpart:')).length, 0);
  assert.equal(await applyBtnMap(env, G(TOK), btn('מגיע/ה')), null, 'the generic button on the mapped event still goes the generic way');
  assert.equal(await applyBtnMap({}, G(TOK), btn('מגיע לכותל')), null);
});
test('fallback if the map is missing: the generic parser still reads all four as the right RSVP', () => {
  const want = ['מגיע', 'מגיע', 'מגיע', 'לא מגיע'];
  REC.submit.buttons.forEach((b, i) => { const p = parseInboundReply(btn(b)); assert.equal(p.kind, 'rsvp', b); assert.equal(p.outcome, want[i], b); assert.ok(!p.party, b); });
});
test('index.js: the hook runs after the guest is known and before the follow-up / extra-question / party blocks', () => {
  const s = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const hook = s.indexOf('await applyBtnMap(env, guest, msg'), noGuest = s.indexOf('await serviceReply(env, from, textOf(parsed), {'), fq = s.indexOf('await handleFollowupReply(env, guest, from, msg');
  const party = s.indexOf("await env.RATE.get('awaitparty:' + guest.guest_id)"), rsvp = s.indexOf("if (parsed.kind === 'rsvp') {\n      /* never confirm");
  assert.ok(noGuest > 0 && hook > noGuest && hook < fq && fq < party && party < rsvp, [noGuest, hook, fq, party, rsvp].join(','));
  assert.match(s, /if \(limitedView\) delete snapshot\.parts;/);
});
test('part counts: confirmed only, records and seats, plus "confirmed, no part"', () => {
  const guests = [{ id: 'a', status: 'confirmed', seats: 3 }, { id: 'b', status: 'confirmed', seats: 2 }, { id: 'c', status: 'declined', seats: 0 }, { id: 'd', status: 'confirmed', seats: 1 }, { id: 'e', status: 'confirmed', seats: 4 }];
  const c = partCounts(guests, { a: 'kotel', b: 'both', c: 'restaurant', d: 'both' });
  assert.deepEqual(c, { kotel: { n: 1, seats: 3 }, restaurant: { n: 0, seats: 0 }, both: { n: 2, seats: 3 }, none: { n: 1, seats: 4 } });
});
test('answers log rows carry the part only when confirmed', () => {
  const rows = addParts([{ id: 'a', rsvp: 'מגיע' }, { id: 'b', rsvp: 'לא מגיע' }, { id: 'c', rsvp: 'מגיע' }], { a: 'kotel', b: 'restaurant' }, MAP.labels);
  assert.deepEqual(rows.map(r => r.part_he), ['כותל', '', '']);
});
test('tmpl-create: quick-reply buttons go into the payload; the old body-only call is unchanged', () => {
  const p = templatePayload(REC.submit).payload;
  assert.deepEqual(p.components.map(c => c.type), ['BODY', 'BUTTONS']);
  assert.deepEqual(p.components[1].buttons, REC.submit.buttons.map(text => ({ type: 'QUICK_REPLY', text })));
  assert.equal(p.category, 'UTILITY'); assert.equal(p.allow_category_change, false);
  assert.deepEqual(p.components[0].example, { body_text: [['דנה']] });
  assert.equal(templatePayload({ ...REC.submit, buttons: ['x'.repeat(26)] }).error, 'bad-buttons');
  assert.equal(templatePayload({ ...REC.submit, buttons: ['a', 'a'] }).error, 'bad-buttons');
  const old = templatePayload({ name: 'abc_def', body: 'שלום' }).payload;
  assert.deepEqual(old, { name: 'abc_def', category: 'UTILITY', language: 'he', components: [{ type: 'BODY', text: 'שלום' }] });
});
test('template name is a name-first family (guest_name off → neutral word, never held)', () => assert.equal(nameFamily(REC.submit.name), 'first'));
test('house hours: Fri 14:00 → Sun 06:00 closed, 09:00–20:00 only', () => {
  const at = s => new Date(s + '+02:00');   /* December: Israel is UTC+2 */
  assert.equal(sendHoursOpen(at('2026-12-04T13:59:00')), true, 'Fri 13:59');
  assert.equal(sendHoursOpen(at('2026-12-04T14:00:00')), false, 'Fri 14:00');
  assert.equal(sendHoursOpen(at('2026-12-05T12:00:00')), false, 'Sat');
  assert.equal(sendHoursOpen(at('2026-12-06T05:59:00')), false, 'Sun 05:59');
  assert.equal(sendHoursOpen(at('2026-12-06T08:59:00')), false, 'Sun 08:59');
  assert.equal(sendHoursOpen(at('2026-12-06T09:00:00')), true, 'Sun 09:00');
  assert.equal(sendHoursOpen(at('2026-12-07T19:59:00')), true, 'Mon 19:59');
  assert.equal(sendHoursOpen(at('2026-12-07T20:00:00')), false, 'Mon 20:00');
});
test('send route: once per guest, opt-out / wrong number skipped, never without a map', async () => {
  const RATE = fakeKV({ ['btnmap:' + TOK]: JSON.stringify(MAP), 'optout:972500000002': '1' });
  const sent = [];
  const raw = { guests: { values: [[0, 0, 'g1', 'דנה', '0500000001'], [0, 0, 'g2', 'יוסי', '0500000002']].map(r => { r[28] = TOK; return r; }) } };
  const d = { now: () => new Date('2026-12-07T10:00:00+02:00'), isAdmin: () => true, deny: (s, e) => ({ s, e }), okJson: j => j, logEvent: async () => {}, readSnapshot: async () => raw, templateApproved: async () => true,
    normPhone: p => '972' + String(p).replace(/\D/g, '').slice(1), sendTemplate: async (e, to, name, params) => { sent.push([to, name, params]); return { ok: true }; } };
  const call = b => handleBtnMap({ json: async () => ({ admin_key: 'k', token: TOK, action: 'send', ...b }) }, { RATE }, '', d);
  const r1 = await call({ guest_id: 'g1' });
  assert.equal(r1.sent, true); assert.deepEqual(sent[0], ['972500000001', 'ishur_parts_07bb5cc1', ['דנה']]);
  assert.equal((await call({ guest_id: 'g1' })).error, 'already-sent'); assert.equal(sent.length, 1);
  assert.equal((await call({ guest_id: 'g2' })).error, 'optout'); assert.equal(sent.length, 1);
  d.now = () => new Date('2026-12-04T15:00:00+02:00');   /* Friday afternoon */
  assert.equal((await call({ guest_id: 'g3' })).error, 'hours'); assert.equal(sent.length, 1);
  d.now = () => new Date('2026-12-07T10:00:00+02:00');
  assert.equal((await handleBtnMap({ json: async () => ({ admin_key: 'k', token: OTHER, action: 'send', guest_id: 'g1' }) }, { RATE }, '', d)).error, 'no-map');
});
test('already confirmed with a count: keeps the count, records the part, short thanks (no seats question)', async () => {
  const env = { RATE: fakeKV({ ['btnmap:' + TOK]: JSON.stringify(MAP) }) };
  const r = await applyBtnMap(env, { ...G(TOK), rsvp: 'מגיע', party: 4 }, btn('מגיע למסעדה'));
  assert.equal(r.kind, 'part'); assert.equal(r.party, 4); assert.match(r.reply, /מסעדה/); assert.doesNotMatch(r.reply, /כמה/);
  assert.deepEqual(await listParts(env, TOK), { g1: 'restaurant' });
  const s = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(s, /if \(bm && bm\.kind === 'part'\) \{ await say\(bm\.reply\); continue; \}/);
});
test('new, unanswered, undecided or declined guests still get the normal RSVP (seats question)', async () => {
  const env = { RATE: fakeKV({ ['btnmap:' + TOK]: JSON.stringify(MAP) }) };
  for (const st of [{}, { rsvp: '', party: 2 }, { rsvp: 'מתלבט', party: 2 }, { rsvp: 'לא מגיע', party: 0 }, { rsvp: 'מגיע', party: 0 }])
    assert.deepEqual(await applyBtnMap(env, { ...G(TOK), ...st }, btn('מגיע לכותל')), { kind: 'rsvp', outcome: 'מגיע' }, JSON.stringify(st));
  assert.deepEqual(await applyBtnMap(env, { ...G(TOK), rsvp: 'מגיע', party: 3 }, btn('לא מגיע')), { kind: 'rsvp', outcome: 'לא מגיע' }, 'a confirmed guest who now declines goes the normal way');
});
