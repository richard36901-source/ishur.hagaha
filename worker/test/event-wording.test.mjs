// node --test worker/test/event-wording.test.mjs — the event's own wording for the reminders, the extra send and the
// thank-you (Richard 22/12/2026, event-wording.js). A fixed text as the event's own Meta template, with the house footer
// and buttons; used only once Meta approved it; the house wording until then, on a refusal, and after the lock.
// All names here are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../event-wording.js';
import * as ER from '../event-reminder.js';
import { waveTemplate, wavePreview } from '../send-preview.js';
import { nameFamily, decideGuestName } from '../guest-name.js';
import { msgTypeOf } from '../template-stats.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); } };
}
const TOKEN = 'abcdef12-0000-4000-8000-000000000001';
/* the first real request, word for word (the hosts' names are replaced by invented ones in every other test) */
const WANTED = 'שלום! הוזמנתם לבת מצווה של אליאור.\n\n📅 14.1.2027\n🕐 קבלת פנים 19:30\n📍 גלורי, עין המפרץ\n\nנשמח לדעת אם תגיעו\nשי ורויטל אבגי';
const TEXT = 'שלום! הוזמנתם לבר מצווה של דן.\n\n📅 1.3.2027\n🕐 קבלת פנים 19:00\n📍 אולם הדוגמה, חיפה\n\nנשמח לדעת אם תגיעו\nרות ויואב ישראלי';
const HOUSE = { name: 'hazmana_ishur_v2', category: 'MARKETING', language: 'he', components: [
  { type: 'BODY', text: 'שלום {{1}}! הוזמנתם ל{{2}} של {{3}}.\n\n📅 {{4}}\n🕐 קבלת פנים {{5}}\n📍 {{6}}\n\nנשמח לדעת אם תגיעו:' },
  { type: 'FOOTER', text: 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"' },
  { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'מגיע/ה' }, { type: 'QUICK_REPLY', text: 'לא מגיע/ה' }, { type: 'QUICK_REPLY', text: 'עדיין לא ידוע' }] }] };
const THANKS = { name: 'ishur_toda_orach_v2', category: 'MARKETING', language: 'he', components: [
  { type: 'BODY', text: 'היי {{1}}, תודה שהייתם איתנו ב{{2}} 🤍\n\n' + W.PROMO_LINE },
  { type: 'FOOTER', text: 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"' },
  { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'רוצים כזה לאירוע שלנו', url: 'https://ishur.io/?utm_source=whatsapp' }] }] };
const GIFT = { ...THANKS, name: 'ishur_toda_matana_v3', components: [THANKS.components[0], THANKS.components[1],
  { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'מתנה', url: 'https://go.ishur.io/gift/{{1}}', example: ['https://go.ishur.io/gift/c1c5fcf5'] }, { type: 'URL', text: 'רוצים כזה', url: 'https://ishur.io/?x=1' }] }] };
const BASES = { hazmana_ishur_v2: HOUSE, ishur_toda_orach_v2: THANKS };
/* a stand-in for Meta: answers template reads, records every write */
function meta(o = {}) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url), m = String(init.method || 'GET');
    calls.push({ u, m, body: init.body ? JSON.parse(init.body) : null });
    let j = {};
    if (m === 'POST') j = o.post || { id: 'T' + calls.length, status: 'PENDING', category: JSON.parse(init.body).category };
    else if (m === 'DELETE') j = { success: true };
    else if (/message_templates\?name=/.test(u)) { const n = decodeURIComponent(u.split('name=')[1].split('&')[0]); j = { data: BASES[n] ? [BASES[n]] : [] }; }
    else j = o.status || { status: 'APPROVED', category: 'UTILITY' };
    return { json: async () => j };
  };
  return { fetchFn, calls, writes: () => calls.filter(c => c.m !== 'GET') };
}
const env = (store = {}, extra = {}) => ({ RATE: kv({ invitetmpl: 'hazmana_ishur_v2', ...store }), WA_TOKEN_GUESTS: 't', ...extra });
const REC = (o = {}) => ({ kind: 'reminder', n: 1, name: W.nameFor(TOKEN, 'reminder', 1), base: 'hazmana_ishur_v2', text: TEXT, body: TEXT, footer: W.HOUSE_FOOTER, buttons: ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'], want: 'UTILITY', category: 'UTILITY', status: 'APPROVED', id: '900', ...o });
const EV = (() => { const r = []; r[1] = TOKEN; r[5] = 'בר מצווה'; r[6] = '2027-03-01'; r[34] = 'דן ישראלי'; r[36] = '19:00'; r[37] = 'חיפה'; r[38] = 'אולם הדוגמה'; return r; })();

test('the first real request: the body Meta gets is the wanted text, byte for byte, with the house footer and buttons', () => {
  const c = W.cleanWording(WANTED, 'reminder');
  assert.equal(c.text, WANTED);
  const b = W.buildPayload(HOUSE, W.nameFor('328675ec-0000-4000-8000-000000000000', 'reminder', 1), c.text, 'reminder');
  assert.deepEqual(b.payload, { name: 'ishur_c_328675ec_201', language: 'he', category: 'UTILITY', allow_category_change: false, components: [
    { type: 'BODY', text: WANTED },
    { type: 'FOOTER', text: 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"' },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'מגיע/ה' }, { type: 'QUICK_REPLY', text: 'לא מגיע/ה' }, { type: 'QUICK_REPLY', text: 'עדיין לא ידוע' }] }] });
  assert.ok(!/\{\{/.test(b.body));
});

test('the names: a fixed text without the guest name, counted by its wave; the thank-you stays a thank-you', () => {
  const r = W.nameFor(TOKEN, 'reminder', 2), x = W.nameFor(TOKEN, 'extra', 1), t = W.nameFor(TOKEN, 'thanks', 1);
  assert.equal(r, 'ishur_c_abcdef12_202'); assert.equal(x, 'ishur_c_abcdef12_301'); assert.equal(t, 'ishur_toda_orach_ev_abcdef12_1');
  for (const n of [r, x, t]) assert.ok(W.OWN_RE.test(n));
  assert.ok(!W.OWN_RE.test('ishur_c_abcdef12_1'), 'the invitation\'s own wording is not this file\'s');
  assert.equal(nameFamily(r), 'none');
  assert.deepEqual(decideGuestName({ name: t, params: [], on: false, twin: '' }), { action: 'keep', name: t, params: [] });
  assert.equal(msgTypeOf(r, 2), 'reminder'); assert.equal(msgTypeOf(x, 3), 'extra'); assert.equal(msgTypeOf(t, ''), 'thanks');
  assert.equal(W.kindOfWave(2), 'reminder'); assert.equal(W.kindOfWave(4), 'reminder'); assert.equal(W.kindOfWave(3), 'extra'); assert.equal(W.kindOfWave(1), '');
});

test('the text: blank lines kept, spaces tidied, and what Meta would refuse is refused here first', () => {
  assert.equal(W.cleanWording('  שלום  לכולם!  \r\n\r\n\r\n\r\nנשמח לראותכם באירוע שלנו \n', 'reminder').text, 'שלום לכולם!\n\nנשמח לראותכם באירוע שלנו');
  assert.equal(W.cleanWording('קצר', 'reminder').error, 'too-short');
  assert.equal(W.cleanWording('א'.repeat(901), 'reminder').error, 'too-long');
  assert.equal(W.cleanWording('שלום {{1}}, נשמח לדעת אם תגיעו לאירוע', 'reminder').error, 'no-placeholders');
  assert.equal(W.cleanWording('נשמח לדעת אם תגיעו, פרטים ב-https://example.com', 'reminder').error, 'no-links');
  assert.equal(W.cleanWording('נשמח לדעת אם תגיעו, פרטים באתר example.co.il', 'reminder').error, 'no-links');
  assert.equal(W.cleanWording('נשמח לדעת אם תגיעו. מבצע מיוחד למאשרים היום!', 'reminder').error, 'promotional');
  assert.equal(W.cleanWording('תודה שבאתם! 20% הנחה על האירוע הבא שלכם אצלנו', 'thanks').error, undefined, 'the thank-you is a marketing message already');
  assert.equal(W.cleanWording('נשמח לדעת אם תגיעו, יא אידיוט אחד שכמוך', 'reminder').error, 'abusive');
  assert.equal(W.cleanWording('נשמח לדעת אם תגיעו ' + '🎉'.repeat(11), 'reminder').error, 'too-many-emoji');
});

test('the copy keeps the base\'s footer and every button; a base it cannot copy safely is refused', () => {
  const noFooter = { ...HOUSE, components: HOUSE.components.filter(c => c.type !== 'FOOTER') };
  assert.equal(W.buildPayload(noFooter, 'n', TEXT, 'reminder').footer, W.HOUSE_FOOTER, 'never without the sender and opt-out line');
  const yn = { ...HOUSE, components: [HOUSE.components[0], HOUSE.components[1], { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'מגיע/ה' }, { type: 'QUICK_REPLY', text: 'לא מגיע/ה' }] }] };
  assert.deepEqual(W.buildPayload(yn, 'n', TEXT, 'reminder').buttons, ['מגיע/ה', 'לא מגיע/ה']);
  assert.equal(W.buildPayload({ ...HOUSE, components: [{ type: 'HEADER', format: 'IMAGE' }, ...HOUSE.components] }, 'n', TEXT, 'reminder').error, 'base-has-header');
  assert.equal(W.buildPayload({ ...HOUSE, components: HOUSE.components.slice(0, 2) }, 'n', TEXT, 'reminder').error, 'base-buttons');
  assert.equal(W.buildPayload(THANKS, 'n', TEXT, 'reminder').error, 'base-buttons', 'an RSVP message needs the answer buttons');
  assert.equal(W.buildPayload(HOUSE, 'n', 'א'.repeat(1025), 'reminder').error, 'too-long');
});

test('the thank-you: our promo line is always under the client\'s text and the site button stays', () => {
  const mine = 'תודה רבה שחגגתם איתנו, היה לנו ערב בלתי נשכח!';
  const b = W.buildPayload(THANKS, W.nameFor(TOKEN, 'thanks', 1), mine, 'thanks');
  assert.equal(b.body, mine + '\n\n' + W.PROMO_LINE);
  assert.equal(b.payload.category, 'MARKETING', 'the base\'s category');
  assert.deepEqual(b.payload.components[2].buttons, [{ type: 'URL', text: 'רוצים כזה לאירוע שלנו', url: 'https://ishur.io/?utm_source=whatsapp' }]);
  const g = W.buildPayload(GIFT, 'n', mine, 'thanks');
  assert.equal(g.payload.components[2].buttons[0].url, 'https://go.ishur.io/gift/{{1}}'); assert.deepEqual(g.payload.components[2].buttons[0].example, ['https://go.ishur.io/gift/c1c5fcf5']);
  /* a thank-you template without our site button can not be the base: the own wording would drop the link */
  const noSite = { ...THANKS, components: [THANKS.components[0], { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'מתנה', url: 'https://go.ishur.io/gift/{{1}}' }] }] };
  assert.equal(W.buildPayload(noSite, 'n', mine, 'thanks').error, 'base-no-promo');
});

test('used only when approved, in the category it was submitted with, and while the engine would send its base', () => {
  assert.equal(W.pick(REC(), { kind: 'reminder', chosen: 'hazmana_ishur_v2' }), 'ishur_c_abcdef12_201');
  for (const status of ['PENDING', 'REJECTED', 'FAILED', 'REPLACED', 'PAUSED', 'DISABLED']) assert.equal(W.pick(REC({ status }), { kind: 'reminder', chosen: 'hazmana_ishur_v2' }), '', status);
  assert.equal(W.pick(REC(), { kind: 'reminder', chosen: 'hazmana_ishur_v2_yn' }), '', 'a yes/no twin appeared later');
  assert.equal(W.pick(REC(), { kind: 'extra', chosen: 'hazmana_ishur_v2' }), '', 'another kind');
  assert.equal(W.pick(REC({ category: 'MARKETING' }), { kind: 'reminder', chosen: 'hazmana_ishur_v2' }), '', 'Meta re-priced it as marketing');
  assert.equal(W.pick(REC({ name: 'hazmana_ishur' }), { kind: 'reminder', chosen: 'hazmana_ishur_v2' }), '', 'not a name this file made');
  assert.equal(W.pick(null, { kind: 'reminder', chosen: 'x' }), '');
});

test('a wave: the own wording (no body values) first, then the older sign-off copy (six values), else the house', () => {
  const legacy = { n: 1, name: ER.tmplNameFor(TOKEN, 1), base: 'hazmana_ishur_v2', signoff: 'נתראה\nמשפחת ישראלי', status: 'APPROVED', id: '111' };
  const legacyName = ER.pickEventReminder(legacy, { wave: 2, chosen: 'hazmana_ishur_v2' });
  /* 27/12: an event with an approved sign-off record of today's shape and no own wording sends exactly what it sent before */
  assert.deepEqual(W.waveOwn({ own: null, legacyName, wave: 2, chosen: 'hazmana_ishur_v2' }), { name: 'hazmana_ishur_ev_abcdef12_1', fixed: false, src: 'signoff' });
  assert.deepEqual(W.waveOwn({ own: REC({ status: 'PENDING' }), legacyName, wave: 2, chosen: 'hazmana_ishur_v2' }), { name: 'hazmana_ishur_ev_abcdef12_1', fixed: false, src: 'signoff' }, 'a wording still at Meta changes nothing');
  assert.deepEqual(W.waveOwn({ own: REC({ status: 'REJECTED' }), legacyName, wave: 4, chosen: 'hazmana_ishur_v2' }), { name: 'hazmana_ishur_ev_abcdef12_1', fixed: false, src: 'signoff' });
  assert.deepEqual(W.waveOwn({ own: REC(), legacyName, wave: 2, chosen: 'hazmana_ishur_v2' }), { name: 'ishur_c_abcdef12_201', fixed: true, src: 'own' });
  assert.deepEqual(W.waveOwn({ own: REC(), legacyName: '', wave: 4, chosen: 'hazmana_ishur_v2' }), { name: 'ishur_c_abcdef12_201', fixed: true, src: 'own' });
  assert.deepEqual(W.waveOwn({ own: REC(), legacyName: '', wave: 3, chosen: 'hazmana_ishur_v2' }), { name: '', fixed: false, src: '' }, 'the reminder\'s wording is not the extra send\'s');
  assert.deepEqual(W.waveOwn({ own: REC(), legacyName: '', wave: 1, chosen: 'hazmana_ishur_v2' }), { name: '', fixed: false, src: '' });
});

test('the lock: open until 06:00 Israel time on the day of the next send of the kind', () => {
  const at = (today, hm) => ({ today, hm });
  assert.deepEqual(W.cutoff([{ date: '2026-12-27', sent: false }], at('2026-12-26', '23:59')), { open: true, until: '2026-12-27', why: '' });
  assert.deepEqual(W.cutoff([{ date: '2026-12-27', sent: false }], at('2026-12-27', '05:59')), { open: true, until: '2026-12-27', why: '' });
  assert.deepEqual(W.cutoff([{ date: '2026-12-27', sent: false }], at('2026-12-27', '06:00')), { open: false, until: '2026-12-27', why: 'locked' });
  assert.deepEqual(W.cutoff([{ date: '2026-12-27', sent: true }], at('2026-12-20', '10:00')), { open: false, until: '', why: 'already-sent' });
  /* the first reminder went, the second is still ahead: the wording is the second reminder's now */
  assert.deepEqual(W.cutoff([{ date: '2026-12-20', sent: true }, { date: '2027-01-05', sent: false }], at('2026-12-27', '12:00')), { open: true, until: '2027-01-05', why: '' });
  assert.deepEqual(W.cutoff([{ date: '2026-12-27', sent: false }, { date: '', sent: false }], at('2026-12-27', '12:00')), { open: true, until: '', why: '' }, 'a send with no day yet');
  assert.deepEqual(W.cutoff([], at('2026-12-27', '12:00')), { open: false, until: '', why: 'already-sent' });
});

test('the status in the board\'s words: ממתין לאישור / אושר / נדחה, and a reason only when it is a plain one', () => {
  assert.equal(W.statusHe(REC({ status: 'PENDING' })), 'ממתין לאישור');
  assert.equal(W.statusHe(REC()), 'אושר');
  assert.equal(W.statusHe(REC({ status: 'REJECTED' })), 'נדחה'); assert.equal(W.statusHe(REC({ status: 'FAILED' })), 'נדחה');
  assert.equal(W.statusHe(REC({ category: 'MARKETING' })), 'נדחה', 'approved but re-priced is not ours to send');
  assert.equal(W.reasonHe(REC({ status: 'REJECTED', reason: 'TAG_CONTENT_MISMATCH' })), 'וואטסאפ סיווגו את הנוסח כהודעה שיווקית');
  assert.equal(W.reasonHe(REC({ status: 'FAILED', reason: '(#100) Invalid parameter' })), '', 'a technical line is never shown to a client');
  const p = W.publicRec(REC({ status: 'FAILED', reason: '(#100) Invalid parameter', id: '5' }));
  assert.ok(!('reason' in p) && !('id' in p) && !('base' in p)); assert.equal(p.left, W.MAX_SUBMITS - 1);
});

test('submit: one template at Meta, the record waits, and the same words are never submitted twice', async () => {
  const e = env(), m = meta();
  const dry = await W.submitWording(e, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { dry: true, fetchFn: m.fetchFn });
  assert.equal(dry.payload.components[0].text, TEXT); assert.equal(m.writes().length, 0); assert.equal(e.RATE.m.has(W.KEY(TOKEN, 'reminder')), false, 'a dry run saves nothing');
  const out = await W.submitWording(e, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22', by: 'לקוח' });
  assert.equal(out.ok, true); assert.equal(out.rec.status, 'PENDING'); assert.equal(out.rec.name, 'ishur_c_abcdef12_201'); assert.equal(out.rec.n, 1);
  assert.equal(m.writes().length, 1); assert.equal(m.writes()[0].body.allow_category_change, false);
  assert.equal(await W.wordingFor(e, TOKEN, 'reminder'), null, 'pending is not for the engine');
  const again = await W.submitWording(e, TOKEN, 'reminder', TEXT + '  ', 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' });
  assert.equal(again.same, true); assert.equal(m.writes().length, 1);
  assert.equal((await W.submitWording(e, TOKEN, 'reminder', TEXT, 'no_such_template', { fetchFn: m.fetchFn })).why, 'base-not-found');
  assert.equal((await W.submitWording(e, TOKEN, 'reminder', 'קצר', 'hazmana_ishur_v2', { fetchFn: m.fetchFn })).why, 'too-short');
});

test('Meta refuses the submission: the record says so and the engine keeps the house wording', async () => {
  const e = env(), m = meta({ post: { error: { message: '(#100) Invalid parameter' } } });
  const out = await W.submitWording(e, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' });
  assert.equal(out.ok, false); assert.equal(out.rec.status, 'FAILED');
  assert.equal(await W.wordingFor(e, TOKEN, 'reminder'), null);
});

test('caps: five templates per event and kind for good (counted in the record), thirty a day for everybody', async () => {
  const e = env(), m = meta();
  for (let i = 1; i <= W.MAX_SUBMITS; i++) assert.equal((await W.submitWording(e, TOKEN, 'reminder', TEXT + '\nגרסה ' + i, 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' })).ok, true, 'submission ' + i);
  const over = await W.submitWording(e, TOKEN, 'reminder', TEXT + '\nגרסה שישית', 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' });
  assert.equal(over.why, 'too-many'); assert.equal(m.writes().length, W.MAX_SUBMITS);
  const rec = await W.wordingRaw(e, TOKEN, 'reminder');
  assert.equal(rec.n, W.MAX_SUBMITS); assert.equal(rec.name, 'ishur_c_abcdef12_205'); assert.equal(rec.hist.length, W.MAX_SUBMITS - 1);
  assert.equal((await W.submitWording(e, TOKEN, 'extra', TEXT, 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' })).rec.name, 'ishur_c_abcdef12_301', 'the extra send counts apart');
  const e2 = env({ 'evwordday:2026-12-22': String(W.MAX_DAY) }), m2 = meta();
  assert.equal((await W.submitWording(e2, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m2.fetchFn, today: '2026-12-22' })).why, 'busy'); assert.equal(m2.writes().length, 0);
});

test('going back to a wording the event already has at Meta points at it again: no new template, no count', async () => {
  const e = env(), m = meta({ status: { status: 'APPROVED', category: 'UTILITY' } });
  const a = await W.submitWording(e, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' });
  await W.submitWording(e, TOKEN, 'reminder', TEXT + '\nנוסח שני', 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' });
  const back = await W.submitWording(e, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' });
  assert.equal(back.reused, true); assert.equal(back.rec.name, a.rec.name); assert.equal(back.rec.n, 2); assert.equal(back.rec.status, 'APPROVED', 'Meta was asked at once');
  assert.equal(m.writes().length, 2);
  assert.deepEqual(back.rec.hist.map(h => h.name), ['ishur_c_abcdef12_202']);
});

test('staging never writes a template into the real WhatsApp account', async () => {
  const e = env({}, { STAGING: '1' }), m = meta();
  const out = await W.submitWording(e, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' });
  assert.equal(out.ok, true); assert.equal(out.staging, true); assert.equal(out.rec.status, 'PENDING'); assert.equal(out.rec.id, '');
  assert.equal(m.writes().length, 0);
  const c = await W.cleanupWordings(e, { kvPrefix: async () => ({ [TOKEN + ':reminder']: JSON.stringify(REC({ hist: [{ name: 'ishur_c_abcdef12_201', id: '7', deleted: false }] })) }), dry: false, fetchFn: m.fetchFn });
  assert.equal(c.dry, true); assert.equal(m.writes().length, 0);
});

test('no token: production says so; staging tries the flow against the house shape and reaches nobody; a bad text is named first', async () => {
  const m = meta();
  const prod = { RATE: kv({ invitetmpl: 'hazmana_ishur_v2' }) };
  assert.equal((await W.submitWording(prod, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m.fetchFn })).why, 'wa-not-configured');
  assert.equal((await W.submitWording(prod, TOKEN, 'reminder', 'שלום {{1}} נשמח לדעת אם תגיעו', 'hazmana_ishur_v2', { fetchFn: m.fetchFn })).why, 'no-placeholders');
  const stg = { RATE: kv({}), STAGING: '1' };
  const dry = await W.submitWording(stg, TOKEN, 'reminder', TEXT, 'hazmana_ishur', { dry: true, fetchFn: m.fetchFn });
  assert.equal(dry.payload.components[0].text, TEXT); assert.equal(dry.footer, W.HOUSE_FOOTER); assert.deepEqual(dry.buttons, ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע']);
  const set = await W.submitWording(stg, TOKEN, 'thanks', 'תודה רבה שחגגתם איתנו, היה ערב נפלא!', 'ishur_toda_orach_v2', { fetchFn: m.fetchFn });
  assert.equal(set.staging, true); assert.equal(set.rec.status, 'PENDING'); assert.ok(set.rec.body.endsWith(W.PROMO_LINE));
  assert.equal(m.calls.length, 0, 'not one call to Meta, read or write');
});

test('Meta answers: approved is for the engine; approved in another category is not', async () => {
  const e = env(), m = meta({ status: { status: 'APPROVED', category: 'UTILITY' } }), notes = [];
  await W.submitWording(e, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m.fetchFn, today: '2026-12-22' });
  const r = await W.checkWordings(e, { kvPrefix: async () => ({ [TOKEN + ':reminder']: e.RATE.m.get(W.KEY(TOKEN, 'reminder')) }), fetchFn: m.fetchFn, notify: async t => notes.push(t) });
  assert.equal(r.checked, 1); assert.equal(notes.length, 1); assert.match(notes[0], /אושר/);
  assert.equal(W.pick(await W.wordingFor(e, TOKEN, 'reminder'), { kind: 'reminder', chosen: 'hazmana_ishur_v2' }), 'ishur_c_abcdef12_201');
  const e2 = env(), m2 = meta({ status: { status: 'APPROVED', category: 'MARKETING' } });
  await W.submitWording(e2, TOKEN, 'reminder', TEXT, 'hazmana_ishur_v2', { fetchFn: m2.fetchFn, today: '2026-12-22' });
  await W.refreshWording(e2, TOKEN, await W.wordingRaw(e2, TOKEN, 'reminder'), { fetchFn: m2.fetchFn });
  assert.equal(W.pick(await W.wordingFor(e2, TOKEN, 'reminder'), { kind: 'reminder', chosen: 'hazmana_ishur_v2' }), '');
});

test('cleanup lists by default and deletes only with the switch: replaced templates, and an event\'s own a month after it', async () => {
  const rec = REC({ n: 2, name: 'ishur_c_abcdef12_202', id: '902', hist: [{ name: 'ishur_c_abcdef12_201', id: '901', h: 'x', base: 'hazmana_ishur_v2', status: 'APPROVED', deleted: false }, { name: 'hazmana_ishur', id: '1', deleted: false }] });
  const mk = sw => { const e = env(sw ? { 'cfg:evword_cleanup': 'on' } : {}); e.RATE.m.set(W.KEY(TOKEN, 'reminder'), JSON.stringify(rec)); return e; };
  const d = (e, m, o = {}) => ({ kvPrefix: async () => ({ [TOKEN + ':reminder']: e.RATE.m.get(W.KEY(TOKEN, 'reminder')) }), eventDate: async () => '2027-03-01', today: '2027-03-10', fetchFn: m.fetchFn, ...o });
  let e = mk(true), m = meta();
  let out = await W.cleanupWordings(e, d(e, m));
  assert.deepEqual(out.list, [{ token: 'abcdef12', kind: 'reminder', name: 'ishur_c_abcdef12_201', why: 'replaced' }]); assert.equal(m.writes().length, 0, 'a list only');
  e = mk(false); m = meta(); out = await W.cleanupWordings(e, d(e, m, { dry: false }));
  assert.equal(out.deleted, 0); assert.equal(m.writes().length, 0, 'the switch is off');
  e = mk(true); m = meta(); out = await W.cleanupWordings(e, d(e, m, { dry: false }));
  assert.equal(out.deleted, 1); assert.match(m.writes()[0].u, /hsm_id=901&name=ishur_c_abcdef12_201$/); assert.equal(m.writes()[0].m, 'DELETE');
  assert.equal((await W.wordingRaw(e, TOKEN, 'reminder')).hist[0].deleted, true); assert.equal((await W.wordingRaw(e, TOKEN, 'reminder')).status, 'APPROVED', 'the live one is untouched');
  e = mk(true); m = meta(); out = await W.cleanupWordings(e, d(e, m, { dry: false, today: '2027-04-05' }));
  assert.equal(out.deleted, 2); assert.equal((await W.wordingRaw(e, TOKEN, 'reminder')).status, 'REPLACED');
});

test('the board preview shows the own wording exactly as it was submitted, and the sign-off copy when there is no own wording', async () => {
  const D = { eventReminderFor: ER.eventReminderFor, wordingFor: W.wordingFor, heDate: s => s.split('-').reverse().join('.') };
  const e = env({ [W.KEY(TOKEN, 'reminder')]: JSON.stringify(REC()) });
  const w = await waveTemplate(e, TOKEN, EV, 2, D);
  assert.equal(w.template, 'ishur_c_abcdef12_201'); assert.deepEqual(w.params, []); assert.equal(w.src, 'own-wording');
  const p = await wavePreview(e, TOKEN, EV, 4, D);
  assert.equal(p.message.text, TEXT); assert.equal(p.message.footer, W.HOUSE_FOOTER); assert.deepEqual(p.message.buttons, ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע']);
  assert.equal((await waveTemplate(e, TOKEN, EV, 1, D)).template, 'hazmana_ishur_v2', 'the invitation is not touched');
  assert.equal((await waveTemplate(e, TOKEN, EV, 3, D)).template, 'hazmana_ishur_v2', 'nor the extra send');
  const legacy = { n: 1, name: ER.tmplNameFor(TOKEN, 1), base: 'hazmana_ishur_v2', signoff: 'נתראה', status: 'APPROVED', id: '111' };
  const e2 = env({ [ER.KEY(TOKEN)]: JSON.stringify(legacy), [W.KEY(TOKEN, 'reminder')]: JSON.stringify(REC({ status: 'PENDING' })) });
  const w2 = await waveTemplate(e2, TOKEN, EV, 2, D);
  assert.equal(w2.template, 'hazmana_ishur_ev_abcdef12_1'); assert.equal(w2.params.length, 6);
});

test('the 25-hour rule of the invitation: from 08:00 on the day before the send, the client is told it may not be approved in time', () => {
  const co = d => ({ open: true, until: d, why: '' });
  assert.equal(W.soonFor(co('2026-12-27'), { today: '2026-12-26', hm: '07:59' }), false);
  assert.equal(W.soonFor(co('2026-12-27'), { today: '2026-12-26', hm: '08:00' }), true);
  assert.equal(W.soonFor(co('2026-12-27'), { today: '2026-12-27', hm: '05:00' }), true);
  assert.equal(W.soonFor(co('2026-12-27'), { today: '2026-12-22', hm: '23:00' }), false);
  assert.equal(W.soonFor(co('2027-01-01'), { today: '2026-12-31', hm: '09:00' }), true, 'over the year end');
  assert.equal(W.soonFor(co(''), { today: '2026-12-26', hm: '12:00' }), false, 'no day yet');
  assert.equal(W.soonFor({ open: false, until: '2026-12-27', why: 'locked' }, { today: '2026-12-27', hm: '12:00' }), false);
});

/* the route, with the event's facts handed in */
function route(e, o = {}) {
  const info = async () => ({ ok: true, today: o.today || '2026-12-22', hm: o.hm || '12:00', kinds: {
    reminder: { base: 'hazmana_ishur_v2', legacy: !!o.legacy, house: { text: 'בית', footer: 'f', buttons: ['a'] }, sends: o.sends || [{ date: '2026-12-27', sent: false }] },
    extra: { base: 'hazmana_ishur_v2', on: false, house: null, sends: [{ date: '', sent: false }] },
    thanks: { base: 'ishur_toda_orach_v2', house: null, sends: [{ date: '2027-03-02', sent: false }] } } });
  const deps = { okJson: (j) => ({ status: 200, j }), deny: (status, why) => ({ status, j: { ok: false, error: why } }), isAdmin: (_e, k) => k === 'ADMIN', tokenRecord: async (_e, t) => (t === TOKEN ? {} : null),
    overBudget: async () => !!o.over, logEvent: async () => {}, notify: async () => {}, actor: async () => 'צוות', info, kvPrefix: async () => ({}), eventDate: async () => '', today: () => '2026-12-22' };
  return body => W.handleEventWording({ json: async () => body }, e, '', deps);
}

test('the route: the client reads the list, previews the exact message, and on staging nothing reaches Meta', async () => {
  const realFetch = globalThis.fetch, m = meta(); globalThis.fetch = m.fetchFn;
  try {
    const e = env({}, { STAGING: '1' }), call = route(e, { legacy: true });
    assert.equal((await call({ token: 'ffffffff-0000-4000-8000-000000000009' })).status, 404);
    const list = (await call({ token: TOKEN })).j;
    assert.deepEqual(list.kinds.map(k => k.kind), ['reminder', 'extra', 'thanks']);
    assert.equal(list.kinds[0].current, 'signoff'); assert.equal(list.kinds[0].rec, null); assert.equal(list.kinds[0].cutoff.until, '2026-12-27'); assert.ok(!('base' in list.kinds[0]), 'template names are the team\'s');
    const pv = (await call({ token: TOKEN, action: 'preview', kind: 'reminder', text: TEXT })).j;
    assert.deepEqual(pv.preview, { text: TEXT, footer: W.HOUSE_FOOTER, buttons: ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'] }); assert.ok(!('payload' in pv));
    assert.equal((await call({ token: TOKEN, admin_key: 'ADMIN', action: 'preview', kind: 'reminder', text: TEXT })).j.payload.name, 'ishur_c_abcdef12_201');
    const bad = (await call({ token: TOKEN, action: 'set', kind: 'reminder', text: 'שלום {{1}} נשמח לדעת אם תגיעו' })).j;
    assert.equal(bad.ok, false); assert.equal(bad.why_he, 'בלי סוגריים מסולסלים');
    const set = (await call({ token: TOKEN, action: 'set', kind: 'reminder', text: TEXT })).j;
    assert.equal(set.ok, true); assert.equal(set.rec.status_he, 'ממתין לאישור'); assert.equal(set.current, 'signoff', 'until Meta approves, what went out before keeps going out');
    assert.equal(m.writes().length, 0);
    assert.equal((await call({ token: TOKEN, action: 'check', kind: 'reminder' })).status, 403);
    const drop = (await call({ token: TOKEN, action: 'drop', kind: 'reminder' })).j;
    assert.equal(drop.rec, null);
    /* a dropped wording keeps its count and its place in the history: the next one is a new name, never the old one again */
    const kept = await W.wordingRaw(e, TOKEN, 'reminder');
    assert.equal(kept.status, 'REPLACED'); assert.equal(kept.n, 1);
    const next = (await call({ token: TOKEN, action: 'set', kind: 'reminder', text: TEXT + '\nנוסח שני' })).j;
    assert.equal((await W.wordingRaw(e, TOKEN, 'reminder')).name, 'ishur_c_abcdef12_202'); assert.equal(next.rec.left, W.MAX_SUBMITS - 2);
    assert.equal((await call({ token: TOKEN, action: 'set', kind: 'calls', text: TEXT })).status, 400);
  } finally { globalThis.fetch = realFetch; }
});

test('the route: a close send needs the client\'s "I understand", and it is kept like the invitation\'s', async () => {
  const realFetch = globalThis.fetch, m = meta(); globalThis.fetch = m.fetchFn;
  try {
    const e = env({}, { STAGING: '1' }), call = route(e, { today: '2026-12-26', hm: '10:00' });
    const list = (await call({ token: TOKEN })).j;
    assert.equal(list.kinds[0].soon, true); assert.equal(list.kinds[0].soon_he, W.SOON_HE); assert.equal(list.kinds[2].soon, false);
    assert.equal((await call({ token: TOKEN, action: 'preview', kind: 'reminder', text: TEXT })).j.ok, true, 'a preview is never stopped');
    const first = (await call({ token: TOKEN, action: 'set', kind: 'reminder', text: TEXT })).j;
    assert.equal(first.ok, false); assert.equal(first.why, 'ack-soon'); assert.equal(first.why_he, W.SOON_HE); assert.equal(e.RATE.m.has(W.KEY(TOKEN, 'reminder')), false);
    const second = (await call({ token: TOKEN, action: 'set', kind: 'reminder', text: TEXT, ack_soon: true })).j;
    assert.equal(second.ok, true);
    const acks = [...e.RATE.m.keys()].filter(k => k.startsWith('ctack:' + TOKEN + ':'));
    assert.equal(acks.length, 1); const ack = JSON.parse(e.RATE.m.get(acks[0]));
    assert.equal(ack.send, 'reminder'); assert.equal(ack.date, '2026-12-27'); assert.equal(ack.shown, W.SOON_HE);
    assert.equal((await call({ token: TOKEN, admin_key: 'ADMIN', action: 'set', kind: 'thanks', text: 'תודה רבה שחגגתם איתנו, היה ערב נפלא!' })).j.ok, true, 'far send, the team: nothing asked');
  } finally { globalThis.fetch = realFetch; }
});

test('the route: locked from 06:00 on the send day for the client, never open after the send went out, six a day', async () => {
  const realFetch = globalThis.fetch, m = meta(); globalThis.fetch = m.fetchFn;
  try {
    const e = env({}, { STAGING: '1' });
    const locked = route(e, { today: '2026-12-27', hm: '06:00' });
    const a = (await locked({ token: TOKEN, action: 'set', kind: 'reminder', text: TEXT })).j;
    assert.equal(a.ok, false); assert.equal(a.why, 'locked'); assert.equal(a.why_he, 'השליחה של היום כבר נעולה');
    assert.equal((await locked({ token: TOKEN, admin_key: 'ADMIN', action: 'set', kind: 'reminder', text: TEXT })).j.ok, true, 'the team may still fix it that morning');
    const sent = route(e, { sends: [{ date: '2026-12-20', sent: true }] });
    assert.equal((await sent({ token: TOKEN, admin_key: 'ADMIN', action: 'set', kind: 'reminder', text: TEXT + '!' })).j.why, 'already-sent');
    assert.equal((await route(e, { over: true })({ token: TOKEN, action: 'set', kind: 'reminder', text: TEXT + '?' })).status, 429);
  } finally { globalThis.fetch = realFetch; }
});
