// node --test worker/test/invite-signoff.test.mjs — the parents' sign-off on a ברית / בריתה invitation (Shalev 21/12, invite-signoff.js).
// The house text + "נשמח לראותכם," + the parents, as the event's own wording (customtmpl:<token>, flagged auto). Used by wave 1
// only once Meta approved it and only while the event still has the values written into the text. All names are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SO from '../invite-signoff.js';
import { waveTemplate, wavePreview } from '../send-preview.js';
import { setupCells } from '../sheetsdirect.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); }, list: async () => ({ keys: [] }) };
}
const TOKEN = 'abcdef12-0000-4000-8000-000000000002';
const heDate = s => String(s).slice(0, 10).split('-').reverse().join('.');
/* the two house invitations as Meta holds them (read 21/12/2026) */
const HOUSE_TEXT = 'שלום {{1}}! הוזמנתם ל{{2}} של {{3}}.\n\n📅 בתאריך {{4}}\n🕐 קבלת פנים בשעה {{5}}\n📍 {{6}}\n\nנשמח לדעת אם תגיעו. לחצו על אחת התשובות למטה, ואפשר לעדכן אותנו שוב בכל שלב:';
const HOUSE_IMG = 'שלום {{1}}! הוזמנתם ל{{2}} של {{3}}.\n\n📅 {{4}}\n🕐 קבלת פנים {{5}}\n📍 {{6}}\n\nנשמח לדעת אם תגיעו:';
const OUT = { occasion: 'brit', occasion_label: 'ברית', event_title: 'משפחת ישראלי', name1: 'ישראלי', event_date: '2027-02-10', reception_time: '15:00', venue_name: 'אולם הדוגמה', venue_addr: 'הרחוב 1', venue_city: 'חיפה' };
const PARENTS = 'דן ורות ישראלי';
const VALS = SO.valuesFromSetup(OUT, { heDate });
/* the sheet row the setup writes (sheetsdirect.js setupCells), so the two readings are compared for real */
const ROW = (o = OUT) => { const r = []; r[1] = TOKEN; for (const [c, v] of setupCells(o)) r[c] = v == null ? '' : v; return r; };

test('the family name becomes "משפחת <שם>", whatever was typed', () => {
  assert.equal(SO.familyHosts('ישראלי'), 'משפחת ישראלי');
  assert.equal(SO.familyHosts('  משפחת   ישראלי '), 'משפחת ישראלי');
  assert.equal(SO.familyHosts(''), '');
});

test('the parents are one clean line: no line break, no markup, no variables, 2–60 characters', () => {
  assert.equal(SO.cleanParents(' דן ורות\nישראלי '), 'דן ורות ישראלי');
  assert.equal(SO.cleanParents('*דן* ורות <b>'), 'דן ורות b');
  assert.equal(SO.cleanParents('{{1}} ורות'), '');
  assert.equal(SO.cleanParents('ד'), '');
  assert.equal(SO.cleanParents('א'.repeat(61)), '');
});

test('the text: the house invitation with the event written in, the sign-off right after the address, no guest name', () => {
  const t = SO.composeInvite(HOUSE_IMG, VALS, PARENTS);
  assert.equal(t, 'שלום! הוזמנתם לברית של משפחת ישראלי.\n\n📅 10.02.2027\n🕐 קבלת פנים 15:00\n📍 אולם הדוגמה הרחוב 1, חיפה\n\nנשמח לראותכם,\nדן ורות ישראלי\n\nאנא אשרו הגעה באחת התשובות למטה:');
  const t2 = SO.composeInvite(HOUSE_TEXT, VALS, PARENTS);
  const lines = t2.split('\n');
  assert.equal(lines[lines.indexOf('📍 אולם הדוגמה הרחוב 1, חיפה') + 2], 'נשמח לראותכם,');
  assert.equal(lines[lines.indexOf('נשמח לראותכם,') + 1], PARENTS);
  assert.ok(!/\{\{/.test(t2) && !/נשמח לדעת/.test(t2), 'no variable left, and "נשמח" is not said twice');
  assert.match(SO.composeInvite(HOUSE_IMG, { ...VALS, occasion: 'בריתה' }, PARENTS), /הוזמנתם לבריתה של משפחת ישראלי\./);
});

test('a body this cannot be done to safely gives no text (then nothing is submitted)', () => {
  assert.equal(SO.composeInvite('שלום {{1}}, {{2}} של {{3}} ב{{4}} {{5}}', VALS, PARENTS), '', 'no address variable');
  assert.equal(SO.composeInvite('שלום {{1}}! {{2}} של {{3}} {{4}} {{5}} ב{{6}} ומחכים לכם', VALS, PARENTS), '', 'the address is in the middle of a line');
  assert.equal(SO.composeInvite(HOUSE_IMG + ' {{7}}', VALS, PARENTS), '', 'an unknown variable');
  assert.equal(SO.composeInvite(HOUSE_IMG, VALS, ''), '', 'no parents');
  assert.equal(SO.composeInvite('', VALS, PARENTS), '');
});

test('decide: only ברית / בריתה with parents, before wave 1, never over a client\'s own wording', () => {
  const text = SO.composeInvite(HOUSE_IMG, VALS, PARENTS);
  const base = { occasionKey: 'brit', parents: PARENTS, text, prev: null, waveSent: false, customText: false };
  assert.equal(SO.decide(base).act, 'submit');
  assert.equal(SO.decide({ ...base, occasionKey: 'brita' }).act, 'submit');
  assert.equal(SO.decide({ ...base, occasionKey: 'wedding' }).act, 'none');
  assert.equal(SO.decide({ ...base, parents: '' }).act, 'none');
  assert.deepEqual(SO.decide({ ...base, waveSent: true }), { act: 'none', why: 'already-sent' });
  assert.deepEqual(SO.decide({ ...base, customText: true }), { act: 'none', why: 'client-wording' });
  /* the wording somebody wrote and Meta approved (21/12: ishur_c_5b999f48_1) is never replaced by a save of the setup */
  assert.deepEqual(SO.decide({ ...base, prev: { n: 1, name: 'ishur_c_abcdef12_1', text: 'x', status: 'APPROVED' } }), { act: 'none', why: 'client-wording' });
  assert.deepEqual(SO.decide({ ...base, prev: { n: 1, text: 'x', status: 'PENDING' } }), { act: 'none', why: 'client-wording' });
  /* its own record: the same text is not submitted twice; a changed text is; a seventh is not */
  assert.deepEqual(SO.decide({ ...base, prev: { n: 1, auto: true, text, status: 'PENDING' } }), { act: 'none', why: 'same' });
  assert.equal(SO.decide({ ...base, prev: { n: 1, auto: true, text: 'ישן', status: 'APPROVED' } }).act, 'submit');
  assert.equal(SO.decide({ ...base, prev: { n: 1, auto: true, text, status: 'REJECTED' } }).act, 'submit');
  assert.deepEqual(SO.decide({ ...base, prev: { n: SO.MAX_AUTO, auto: true, text: 'ישן', status: 'APPROVED' } }), { act: 'none', why: 'too-many' });
  /* the parents were cleared, or the type changed: its own record goes, anybody else's stays */
  assert.deepEqual(SO.decide({ ...base, parents: '', prev: { n: 1, auto: true, text, status: 'APPROVED' } }), { act: 'drop', why: 'no-signoff' });
  assert.equal(SO.decide({ ...base, occasionKey: 'bday', prev: { n: 1, auto: true, text, status: 'PENDING' } }).act, 'drop');
  assert.equal(SO.decide({ ...base, parents: '', prev: { n: 1, text, status: 'APPROVED' } }).act, 'none');
});

test('the form\'s values and the sheet row read the same, so an approved text is recognised at send time', () => {
  assert.deepEqual(SO.valuesFromRow(ROW(), { heDate }), VALS);
  assert.equal(SO.sigOf(SO.valuesFromRow(ROW(), { heDate })), SO.sigOf(VALS));
});

test('usable: its own record only while the event has the values in its text; anybody else\'s record always', () => {
  const rec = { name: 'ishur_c_abcdef12_1', status: 'APPROVED', auto: true, sig: SO.sigOf(VALS) };
  assert.equal(SO.usable(rec, VALS), rec);
  assert.equal(SO.usable(rec, { ...VALS, date: '11.02.2027' }), null, 'the date moved: the static text is stale');
  assert.equal(SO.usable(rec, { ...VALS, venue: 'מקום אחר' }), null);
  assert.equal(SO.usable({ ...rec, sig: '' }, VALS), null);
  const theirs = { name: 'ishur_c_abcdef12_1', status: 'APPROVED' };
  assert.equal(SO.usable(theirs, { ...VALS, date: 'x' }), theirs);
  assert.equal(SO.usable(null, VALS), null);
});

/* ── the setup step ── */
const deps = (o = {}) => {
  const calls = [];
  return { calls, heDate, isStaging: false, ev: null, baseFor: async () => 'hazmana_ishur_img_u', bodyOf: async () => HOUSE_IMG,
    submit: async (env, token, text, ev, buttons, extra) => { calls.push({ token, text, buttons, extra }); const rec = { n: 1, name: 'ishur_c_abcdef12_1', text, status: 'PENDING', id: '9', header: 'NONE', ...extra }; await env.RATE.put('customtmpl:' + token, JSON.stringify(rec)); return { ok: true, rec }; }, ...o };
};

test('setup: a ברית with parents submits once, marked auto with the values; the same save again submits nothing', async () => {
  const env = { RATE: kv() }, d = deps();
  const r = await SO.setupSignoff(env, TOKEN, OUT, PARENTS, false, d);
  assert.equal(r.act, 'submit'); assert.equal(d.calls.length, 1);
  assert.deepEqual(d.calls[0].extra, { auto: true, parents: PARENTS, sig: SO.sigOf(VALS), base: 'hazmana_ishur_img_u' });
  assert.equal(d.calls[0].buttons, undefined, 'the house answer buttons');
  assert.match(d.calls[0].text, /נשמח לראותכם,\nדן ורות ישראלי/);
  const again = await SO.setupSignoff(env, TOKEN, OUT, PARENTS, false, d);
  assert.deepEqual([again.act, again.why, d.calls.length], ['none', 'same', 1]);
  /* the date moved in the setup: a new text goes to Meta */
  await SO.setupSignoff(env, TOKEN, { ...OUT, event_date: '2027-02-11' }, PARENTS, false, d);
  assert.equal(d.calls.length, 2); assert.match(d.calls[1].text, /11\.02\.2027/);
});

test('setup: nothing for a wedding, for no parents, after wave 1, or when the client writes their own text', async () => {
  for (const [out, parents, custom, store] of [[{ ...OUT, occasion: 'wedding', occasion_label: 'חתונה' }, PARENTS, false, {}], [OUT, '', false, {}], [OUT, PARENTS, false, { ['wave:' + TOKEN + ':1']: '1' }], [OUT, PARENTS, true, {}]]) {
    const env = { RATE: kv(store) }, d = deps();
    const r = await SO.setupSignoff(env, TOKEN, out, parents, custom, d);
    assert.equal(r.act, 'none'); assert.equal(d.calls.length, 0); assert.equal(env.RATE.m.has('customtmpl:' + TOKEN), false);
  }
});

test('setup: a wording that is already on the event and is not ours is left exactly as it is', async () => {
  const theirs = JSON.stringify({ n: 1, name: 'ishur_c_abcdef12_1', text: 'נוסח של הלקוח', status: 'APPROVED', id: '5', header: 'IMAGE' });
  const env = { RATE: kv({ ['customtmpl:' + TOKEN]: theirs }) }, d = deps();
  const r = await SO.setupSignoff(env, TOKEN, OUT, PARENTS, false, d);
  assert.deepEqual([r.act, r.why, d.calls.length], ['none', 'client-wording', 0]);
  assert.equal(env.RATE.m.get('customtmpl:' + TOKEN), theirs);
});

test('setup: the parents were cleared → our record is dropped (REPLACED), so the house invitation goes out', async () => {
  const env = { RATE: kv() }, d = deps();
  await SO.setupSignoff(env, TOKEN, OUT, PARENTS, false, d);
  const r = await SO.setupSignoff(env, TOKEN, OUT, '', false, d);
  assert.equal(r.act, 'drop');
  assert.equal(JSON.parse(env.RATE.m.get('customtmpl:' + TOKEN)).status, 'REPLACED');
});

test('setup on staging: the record is kept as waiting and nothing is written to Meta', async () => {
  const env = { RATE: kv() }, d = deps({ isStaging: true });
  const r = await SO.setupSignoff(env, TOKEN, OUT, PARENTS, false, d);
  assert.equal(d.calls.length, 0); assert.equal(r.why, 'staging-no-meta');
  const rec = JSON.parse(env.RATE.m.get('customtmpl:' + TOKEN));
  assert.deepEqual([rec.status, rec.auto, rec.id, rec.staging], ['PENDING', true, '', true]);
});

test('setup: a template body that cannot take the sign-off submits nothing; an exception never escapes', async () => {
  const env = { RATE: kv() }, d = deps({ bodyOf: async () => 'שלום {{1}}' });
  assert.deepEqual([(await SO.setupSignoff(env, TOKEN, OUT, PARENTS, false, d)).why, d.calls.length], ['no-text', 0]);
  const r = await SO.setupSignoff(env, TOKEN, OUT, PARENTS, false, deps({ baseFor: async () => { throw new Error('boom'); } }));
  assert.equal(r.act, 'none'); assert.match(r.why, /^error:/);
});

/* ── what wave 1 sends and what the preview shows (send-preview.js, the same decisions as sendWave) ── */
const tmplText = async name => ({ hazmana_ishur_img_u: { body: HOUSE_IMG, footer: 'נשלח ע"י ishur.io', buttons: ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'], header_format: '' }, hazmana_ishur_v2: { body: HOUSE_TEXT, footer: 'נשלח ע"י ishur.io', buttons: ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'], header_format: '' } }[name] || null);
const recOf = (status, o = {}) => JSON.stringify({ n: 1, name: 'ishur_c_abcdef12_1', text: SO.composeInvite(HOUSE_TEXT, VALS, PARENTS), status, id: '9', header: 'NONE', auto: true, parents: PARENTS, sig: SO.sigOf(VALS), ...o });
const customTemplateFor = async (env, token) => { try { const r = JSON.parse((await env.RATE.get('customtmpl:' + token)) || 'null'); return r && r.status === 'APPROVED' ? r : null; } catch { return null; } };
const D = { tmplText, customTemplateFor, heDate, guestNameOn: true };

test('preview and send: the house invitation while Meta has not approved, the sign-off after the address once it has', async () => {
  const pending = { RATE: kv({ invitetmpl: 'hazmana_ishur_v2', ['customtmpl:' + TOKEN]: recOf('PENDING') }) };
  const p = await wavePreview(pending, TOKEN, ROW(), 1, D);
  assert.equal(p.template, 'hazmana_ishur_v2');
  assert.match(p.message.text, /^שלום דנה! הוזמנתם לברית של משפחת ישראלי\./);
  assert.ok(!/נשמח לראותכם/.test(p.message.text));

  const approved = { RATE: kv({ invitetmpl: 'hazmana_ishur_v2', ['customtmpl:' + TOKEN]: recOf('APPROVED') }) };
  const w = await waveTemplate(approved, TOKEN, ROW(), 1, D);
  assert.deepEqual([w.template, w.params, w.src], ['ishur_c_abcdef12_1', [], 'custom']);
  const a = await wavePreview(approved, TOKEN, ROW(), 1, D);
  const lines = a.message.text.split('\n');
  assert.equal(lines[0], 'שלום! הוזמנתם לברית של משפחת ישראלי.');
  assert.deepEqual(lines.slice(lines.findIndex(l => l.startsWith('📍')), lines.findIndex(l => l.startsWith('📍')) + 4), ['📍 אולם הדוגמה הרחוב 1, חיפה', '', 'נשמח לראותכם,', 'דן ורות ישראלי']);
  /* the reminders are not touched by this */
  assert.equal((await waveTemplate(approved, TOKEN, ROW(), 2, D)).template, 'hazmana_ishur_v2');
});

test('the event\'s date moved after the approval: the stale text is not sent, the house invitation with the new date is', async () => {
  const env = { RATE: kv({ invitetmpl: 'hazmana_ishur_v2', ['customtmpl:' + TOKEN]: recOf('APPROVED') }) };
  const p = await wavePreview(env, TOKEN, ROW({ ...OUT, event_date: '2027-02-17' }), 1, D);
  assert.equal(p.template, 'hazmana_ishur_v2');
  assert.match(p.message.text, /17\.02\.2027/);
});

test('an older event with the joint label and a client\'s own approved wording is sent exactly as before', async () => {
  const theirs = JSON.stringify({ n: 1, name: 'ishur_c_abcdef12_1', text: 'נוסח שהלקוח כתב בעצמו, עשרים תווים ויותר', status: 'APPROVED', id: '5', header: 'NONE' });
  const env = { RATE: kv({ invitetmpl: 'hazmana_ishur_v2', ['customtmpl:' + TOKEN]: theirs }) };
  const old = ROW({ ...OUT, occasion_label: 'ברית / בריתה', event_title: 'דן ורות' });
  assert.equal((await waveTemplate(env, TOKEN, old, 1, D)).template, 'ishur_c_abcdef12_1');
  const none = { RATE: kv({ invitetmpl: 'hazmana_ishur_v2' }) };
  assert.match((await wavePreview(none, TOKEN, old, 1, D)).message.text, /^שלום דנה! הוזמנתם לברית \/ בריתה של דן ורות\./);
});
