/* 28/11 Richard: the client's own answer buttons in the custom wording (btn-map.js §1/§5, assets/custom-buttons.js) */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { validateButtons, mapFromButtons, normBtnMap, btnAnswerOf, applyBtnMap, listParts, onCustomTemplateStatus, buttonsComponent, choiceCounts, handleGuestChoice, DEFAULT_BUTTONS, MAX_BUTTONS } from '../btn-map.js';

const TOK = 'aaaaaaaa-1111-4222-8333-444444444444', OTHER = 'bbbbbbbb-1111-4222-8333-444444444444';
function fakeKV(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, { v, meta: undefined }]));
  return { m, async get(k) { return m.has(k) ? m.get(k).v : null; }, async put(k, v, o = {}) { m.set(k, { v: String(v), meta: o.metadata }); }, async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: m.get(name).meta })), list_complete: true }; } };
}
const OWN = [
  { text: 'מגיע לחופה', mean: 'yes', label: 'חופה' },
  { text: 'מגיע רק למסיבה', mean: 'yes', label: '' },
  { text: 'לא מגיע/ה', mean: 'no' },
  { text: 'אולי אגיע מאוחר', mean: 'maybe', label: 'מאוחר' },
];
const btn = t => ({ type: 'button', button: { text: t, payload: t } });

/* the browser module, loaded the way the board loads it */
function loadAsset(extra = {}) {
  const win = { ...extra };
  const ctx = vm.createContext({ window: win, document: { getElementById: () => null }, Array, Object, String, Number, JSON, fetch: async () => ({ json: async () => ({ ok: true }) }) });
  vm.runInContext(fs.readFileSync(new URL('../../assets/custom-buttons.js', import.meta.url), 'utf8'), ctx);
  return win;
}

test('validation: limits, length, emoji-only, duplicates, required meaning, one coming + one not coming', () => {
  assert.deepEqual(validateButtons(DEFAULT_BUTTONS).buttons.map(b => b.text), ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע']);
  assert.ok(validateButtons(OWN).buttons);
  const cases = [
    [[], 'no-buttons'],
    [Array.from({ length: MAX_BUTTONS + 1 }, (_, i) => ({ text: 'כפתור ' + i, mean: i ? 'no' : 'yes' })), 'too-many'],
    [[{ text: 'א'.repeat(26), mean: 'yes' }, { text: 'לא', mean: 'no' }], 'too-long'],
    [[{ text: '🎉🎉', mean: 'yes' }, { text: 'לא', mean: 'no' }], 'emoji-only'],
    [[{ text: 'מגיע', mean: 'yes' }, { text: 'מגיעה!', mean: 'yes' }, { text: 'לא', mean: 'no' }], 'duplicate'],
    [[{ text: 'מגיע', mean: '' }, { text: 'לא', mean: 'no' }], 'no-meaning'],
    [[{ text: 'אולי', mean: 'maybe' }, { text: 'לא', mean: 'no' }], 'need-yes'],
    [[{ text: 'מגיע', mean: 'yes' }, { text: 'אולי', mean: 'maybe' }], 'need-no'],
    [[{ text: '', mean: 'yes' }, { text: 'לא', mean: 'no' }], 'empty'],
  ];
  for (const [l, e] of cases) assert.equal(validateButtons(l).error, e, e);
  assert.equal(MAX_BUTTONS, 6);
  assert.equal(validateButtons([{ text: 'א'.repeat(25), mean: 'yes' }, { text: 'לא', mean: 'no' }]).error, undefined, '25 is allowed');
});
test('the board editor validates exactly like the worker (same answer for every case)', () => {
  const w = loadAsset();
  const lists = [DEFAULT_BUTTONS, OWN, [], [{ text: '🎉', mean: 'yes' }, { text: 'לא', mean: 'no' }], [{ text: 'מגיע', mean: 'yes' }, { text: 'מגיעים', mean: 'yes' }, { text: 'לא', mean: 'no' }],
    [{ text: 'א'.repeat(26), mean: 'yes' }], [{ text: 'מגיע', mean: 'yes' }, { text: 'אולי', mean: 'maybe' }], Array.from({ length: 7 }, (_, i) => ({ text: 'b' + i, mean: i ? 'no' : 'yes' })), [{ text: 'מגיע {x}', mean: 'yes' }, { text: 'לא', mean: 'no' }]];
  for (const l of lists) assert.deepEqual(JSON.parse(JSON.stringify(w.IshurCustomButtons.validate(l))), validateButtons(l), JSON.stringify(l).slice(0, 60));
});
test('the template gets the client buttons as QUICK_REPLY; none sent = the house three', () => {
  assert.deepEqual(buttonsComponent(OWN).buttons.map(b => b.text), OWN.map(b => b.text));
  assert.ok(buttonsComponent(OWN).buttons.every(b => b.type === 'QUICK_REPLY'));
  assert.deepEqual(buttonsComponent(null).buttons.map(b => b.text), ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע']);
  assert.equal(buttonsComponent([{ text: 'x', mean: 'yes' }]), null);
  const s = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(s, /components\.push\(buttonsComponent\(buttons\) \|\| buttonsComponent\(null\)\);/);
  assert.match(s, /if \(b\.buttons !== undefined\) \{ const v = validateButtons\(b\.buttons\); if \(v\.error\) return okJson\(\{ ok: false, error: 'buttons'/);
});
test('the map is saved ONLY when Meta approves; pending / rejected keep the old buttons', async () => {
  const OLD = JSON.stringify({ template: 'old', buttons: { 'מגיע לכותל': { rsvp: 'מגיע', part: 'kotel' } }, labels: { kotel: 'כותל' } });
  for (const st of ['PENDING', 'REJECTED', 'FAILED']) {
    const env = { RATE: fakeKV({ ['btnmap:' + TOK]: OLD }) };
    assert.equal(await onCustomTemplateStatus(env, TOK, { status: st, name: 'ishur_c_x_2', buttons: OWN }), null, st);
    assert.equal(await env.RATE.get('btnmap:' + TOK), OLD, st);
  }
  const env = { RATE: fakeKV({ ['btnmap:' + TOK]: OLD }) };
  const m = await onCustomTemplateStatus(env, TOK, { status: 'APPROVED', name: 'ishur_c_x_2', buttons: OWN });
  assert.deepEqual(m.choices, [{ id: 'c1', label: 'חופה', mean: 'yes' }, { id: 'c2', label: 'מגיע רק למסיבה', mean: 'yes' }, { id: 'c3', label: 'מאוחר', mean: 'maybe' }]);
  assert.equal(JSON.parse(await env.RATE.get('btnmap:' + TOK)).template, 'ishur_c_x_2');
  assert.ok(!('לא מגיע/ה' in m.buttons), 'house buttons stay with the generic parser');
  /* approved with only the house buttons: a custom map goes, a hand-made one (Esti) stays */
  await onCustomTemplateStatus(env, TOK, { status: 'APPROVED', name: 'ishur_c_x_3', buttons: DEFAULT_BUTTONS });
  assert.equal(await env.RATE.get('btnmap:' + TOK), null);
  const env2 = { RATE: fakeKV({ ['btnmap:' + TOK]: OLD }) };
  await onCustomTemplateStatus(env2, TOK, { status: 'APPROVED', name: 'n', buttons: DEFAULT_BUTTONS });
  assert.equal(await env2.RATE.get('btnmap:' + TOK), OLD);
  assert.equal(await onCustomTemplateStatus(env2, TOK, { status: 'APPROVED', name: 'n' }), null, 'a template without a button list changes nothing');
  const s = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.equal((s.match(/await onCustomTemplateStatus\(env, (token|tok), (rec|cur), \{ logEvent \}\)/g) || []).length, 2, 'the cron check and the admin check both run it');
});
test('tap or typed words → RSVP + choice; "coming" goes to the normal flow (seats question), "maybe" and "no" too', async () => {
  const m = mapFromButtons('ishur_c_x_2', OWN);
  const env = { RATE: fakeKV({ ['btnmap:' + TOK]: JSON.stringify(m) }) };
  const G = id => ({ token: TOK, guest_id: id, name: 'דנה' });
  assert.deepEqual(await applyBtnMap(env, G('g1'), btn('מגיע לחופה')), { kind: 'rsvp', outcome: 'מגיע' }, 'no party → "כמה תהיו?" as today');
  assert.deepEqual(await applyBtnMap(env, G('g2'), { type: 'text', text: { body: 'מגיעה רק למסיבה!' } }), { kind: 'rsvp', outcome: 'מגיע' });
  assert.deepEqual(await applyBtnMap(env, G('g3'), btn('אולי אגיע מאוחר')), { kind: 'rsvp', outcome: 'מתלבט' });
  assert.equal(await applyBtnMap(env, G('g4'), btn('לא מגיע/ה')), null, 'a house button is the generic parser\'s');
  assert.deepEqual(await listParts(env, TOK), { g1: 'c1', g2: 'c2', g3: 'c3' });
  assert.deepEqual(btnAnswerOf(m, 'מגיע לחופה'), { rsvp: 'מגיע', choice: 'c1' });
  assert.equal(await applyBtnMap(env, { token: OTHER, guest_id: 'g1' }, btn('מגיע לחופה')), null, 'other events unaffected');
  const s = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(s, /if \(parsed\.outcome === 'מגיע' && !parsed\.party\) \{/, 'the seats question path the RSVP goes into');
});
test('the first record (Esti, live) is still read the same way', () => {
  const live = { template: 'ishur_parts_07bb5cc1', labels: { kotel: 'כותל', restaurant: 'מסעדה', both: 'כותל + מסעדה' }, buttons: { 'מגיע לכותל': { rsvp: 'מגיע', part: 'kotel' }, 'לא מגיע': { rsvp: 'לא מגיע', part: null } } };
  const n = normBtnMap(live);
  assert.deepEqual(n.choices, [{ id: 'kotel', label: 'כותל', mean: 'yes' }]);
  assert.deepEqual(btnAnswerOf(live, 'מגיע לכותל'), { rsvp: 'מגיע', choice: 'kotel' });
  assert.deepEqual(btnAnswerOf(live, 'לא מגיע'), { rsvp: 'לא מגיע', choice: null });
});
test('counts: a choice counts only while the answer matches; never-answered guests are never under a custom button', () => {
  const ch = mapFromButtons('t', OWN).choices;
  const guests = [{ id: 'a', status: 'confirmed', seats: 3 }, { id: 'b', status: 'declined' }, { id: 'c', status: 'undecided' }, { id: 'd', status: 'pending' }, { id: 'e', status: 'confirmed', seats: 2 }];
  const c = choiceCounts(guests, { a: 'c1', b: 'c1', c: 'c3', d: 'c2' }, ch);
  assert.deepEqual(c, { c1: { n: 1, seats: 3 }, c2: { n: 0, seats: 0 }, c3: { n: 1, seats: 0 }, none: { n: 1, seats: 2 } });
});
test('manual set from the guest sheet: only a choice that matches the guest answer, cleared with ""', async () => {
  const m = mapFromButtons('t', OWN);
  const env = { RATE: fakeKV({ ['btnmap:' + TOK]: JSON.stringify(m) }) };
  const row = (id, rsvp) => { const r = []; r[2] = id; r[3] = 'אורח'; r[15] = rsvp; r[28] = TOK; return r; };
  const d = { tokenRecord: async (e, t) => t === TOK, deny: (s, e) => ({ s, e }), okJson: j => j, overBudget: async () => false, logEvent: async () => {}, readSnapshot: async () => ({ guests: { values: [row('g1', 'מגיע'), row('g2', 'לא מגיע')] } }) };
  const call = b => handleGuestChoice({ json: async () => ({ token: TOK, ...b }) }, env, '', d);
  const r1 = await call({ guest_id: 'g1', choice: 'c2' }); assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.deepEqual(await listParts(env, TOK), { g1: 'c2' });
  assert.equal((await call({ guest_id: 'g2', choice: 'c1' })).error, 'answer-mismatch');
  assert.equal((await call({ guest_id: 'g1', choice: 'zz' })).e, 'bad-choice');
  assert.equal((await call({ guest_id: 'g1', choice: '' })).ok, true);
  assert.deepEqual(await listParts(env, TOK), {});
  assert.equal((await handleGuestChoice({ json: async () => ({ token: OTHER, guest_id: 'g1', choice: 'c1' }) }, env, '', d)).e, 'unknown-token');
});
test('board module: group tiles, chips, row choice, "אישר/ה, בלי בחירה", and the no-answer word is the terms word', () => {
  const T0 = s => s, TL = s => ({ 'מתלבטים': 'לא ענו', 'אולי': 'לא בטוחים' }[s] || s);
  for (const [terms, pend, maybeW] of [[T0, 'מתלבטים', 'אולי'], [TL, 'לא ענו', 'לא בטוחים']]) {
    const w = loadAsset({ IshurTerms: { t: terms }, IshurIcons: { svg: n => '<i data-ic="' + n + '"></i>' } });
    const C = w.IshurChoices, ch = mapFromButtons('t', OWN).choices;
    const data = { parts: { choices: ch, answers: { a: 'c1', c: 'c3', d: 'c2' } }, guests: [{ id: 'a', status: 'confirmed', seats: 3 }, { id: 'b', status: 'confirmed', seats: 1 }, { id: 'c', status: 'undecided' }, { id: 'd', status: 'pending' }] };
    const s = C.summary(data);
    assert.match(s, /<b data-noi18n>חופה<\/b> <span class="bp-n">1 רשומות · 3 אנשים<\/span>/);
    assert.match(s, /<span>אישר\/ה, בלי בחירה<\/span> <span class="bp-n">1 רשומות · 1 אנשים<\/span>/);
    assert.match(s, new RegExp('>' + maybeW + '</span><span data-bp="c3"><b data-noi18n>מאוחר</b>'));
    assert.ok(!/data-bp-group="no"/.test(s), 'a group with no own buttons shows nothing');
    assert.equal(C.line(data, data.guests[3]), '', 'a guest who never answered shows no custom choice');
    /* 29/11 (Richard): the buttons are the statuses — the row chip, not a second line */
    assert.equal(C.line(data, data.guests[1]), ''); assert.equal(C.statusText(data, data.guests[1]), 'מגיעים · בלי בחירה'); assert.equal(C.statusText(data, data.guests[0]), 'מגיעים חופה');
    assert.equal(C.statusText(data, data.guests[3]), null, 'never answered: always the terms word, never a button');
    assert.deepEqual(JSON.parse(JSON.stringify(C.chips(data, data.guests).map(o => [o.k, o.n]))), [['bp-c1', 1], ['bp-c2', 0], ['bp-none', 1]]);
    assert.equal(C.csv(data, data.guests[0]), 'חופה');
    assert.match(C.editField(data, data.guests[0]), /<option data-noi18n value="c1" selected>חופה<\/option><option data-noi18n value="c2">מגיע רק למסיבה<\/option><\/select>/);
    assert.equal(C.editField(data, data.guests[3]), '', 'nothing to choose for a guest with no answer');
    assert.equal(terms('מתלבטים'), pend);
  }
});
