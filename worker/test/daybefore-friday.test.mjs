/* 04/12/2026 (Richard: "בשישי לשלוח אז, שיהיה קבוע"): the day-before reminder of a SUNDAY event goes out on FRIDAY,
   with the "ביום ראשון" wording (ishur_rishon_*), only while Meta has that wording approved (KV d2ready →
   setFridayDayBefore). Off, or a guest the approved wording does not cover → nothing on Friday (never "מחר"), and the
   event-day message carries everything as before. Offline: fake KV, fake sheet, fake Meta. Clock: Friday 11/12/2026 10:00 IL. */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { _runDailyEngine } from '../index.js';
import { _resetBudgetMemory } from '../whatsapp.js';
import { dayBeforeSendDay, dayBeforeAllowed, dayBeforeEarly, setFridayDayBefore, addrDayOf, familyCandidates, familyParams, familyComponents, carriedMark, carriedOf, eventDayNeeded } from '../eventday.js';
import { projectItems } from '../ops.js';
import { withCfg } from '../cfg.js';
import { nameFamily } from '../guest-name.js';

const NOW = Date.parse('2026-12-11T08:00:00Z');   /* Fri 10:00 IL */
const FRI = '2026-12-11', SAT = '2026-12-12', SUN = '2026-12-13';
const TOK = 'abcd1234-1111-4111-8111-111111111111';
function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m,
    get: async (k, type) => { if (!m.has(k)) return null; const v = m.get(k); return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
function eventRow(date) {
  const ev = new Array(50).fill('');
  ev[1] = TOK; ev[2] = 'OWNER'; ev[3] = '0509999999'; ev[5] = 'חתונה'; ev[6] = date; ev[7] = 'כן';
  ev[31] = 'הכל כלול'; ev[34] = 'נטלי ויוחאי'; ev[36] = '19:30'; ev[37] = 'יקנעם'; ev[38] = 'אולמי סקיי'; ev[43] = 'כן';
  return ev;
}
const guestRow = ({ id, name, phone, rsvp = 'מגיע', table = '' }) => { const g = new Array(31).fill(''); g[2] = id; g[3] = name; g[4] = phone; g[15] = rsvp; g[28] = TOK; g[30] = table; return g; };
const GUESTS = [guestRow({ id: 'g1', name: 'דנה', phone: '0501111111', table: '7' }), guestRow({ id: 'g2', name: 'יוסי', phone: '0502222222' }), guestRow({ id: 'g3', name: 'רון', phone: '0503333333', rsvp: 'מתלבט' })];
let sent, snapshot, approved, realFetch;
function installFetch() {
  realFetch = globalThis.fetch; sent = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
    if (u === 'https://hook.test/status') return json(snapshot);
    const m = u.match(/graph\.facebook\.com\/v\d+\.\d+\/([^/?]+)\/messages$/);
    if (m && init.method === 'POST') { sent.push({ pid: m[1], body: JSON.parse(init.body) }); return json({ messages: [{ id: 'wamid.E' + sent.length }] }); }
    if (/message_templates/.test(u)) { const name = decodeURIComponent((u.match(/name=([^&]+)/) || [])[1] || ''); return json({ data: [{ name, status: approved(name) ? 'APPROVED' : 'PENDING', category: 'UTILITY', components: [] }] }); }
    return json({});
  };
}
const env = (store = {}) => ({ RATE: kv(store), HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events',
  WA_PHONE_ID_GUESTS: 'A', WA_PHONE_IDS_GUESTS: 'B', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'tc', WA_PHONE_ID: 'C', ADMIN_KEY: 'k' });
const guestSends = () => sent.filter(s => s.body.type === 'template' && s.pid !== 'C');
const names = () => guestSends().map(s => s.body.template.name);

beforeEach((t) => { t.mock.timers.enable({ apis: ['Date'], now: NOW }); _resetBudgetMemory(); installFetch(); approved = () => true; setFridayDayBefore(false); });
afterEach((t) => { globalThis.fetch = realFetch; t.mock.timers.reset(); setFridayDayBefore(false); });

test('the send day: D-1 as always; a Sunday event → Friday only when the switch is on', () => {
  assert.equal(dayBeforeSendDay(SUN), SAT, 'off: as before');
  assert.equal(dayBeforeSendDay(SUN, { friday: true }), FRI);
  assert.equal(dayBeforeSendDay('2026-12-10', { friday: true }), '2026-12-09', 'a Thursday event is untouched');
  assert.equal(dayBeforeSendDay('2026-12-14', { friday: true }), SUN, 'a Monday event is untouched');
  assert.equal(dayBeforeSendDay('13/12/2026'), '');
  assert.equal(dayBeforeAllowed(FRI, SUN), false, 'off: Friday is two days before');
  assert.equal(dayBeforeAllowed(FRI, SUN, { friday: true }), true);
  assert.equal(dayBeforeAllowed(SAT, SUN, { friday: true }), false, 'never on Shabbat');
  assert.equal(dayBeforeAllowed(SUN, SUN, { friday: true }), false, 'never on the event day');
  assert.equal(dayBeforeEarly(FRI, SUN, { friday: true }), true);
  assert.equal(dayBeforeEarly('2026-12-09', '2026-12-10', { friday: true }), false);
  setFridayDayBefore(true);
  assert.equal(dayBeforeSendDay(SUN), FRI); assert.equal(dayBeforeAllowed(FRI, SUN), true);
  assert.equal(addrDayOf('', SUN), FRI, 'the board row "תזכורת עם הכתובת" shows Friday');
  assert.equal(addrDayOf(SUN, SUN), SUN, 'the team chose the event day → the event day');
  setFridayDayBefore(false);
  assert.equal(addrDayOf('', SUN), SUN, 'off: the event day, as before');
});

test('the "ביום ראשון" family: same shape as the "מחר" family, and every file says ביום ראשון and never מחר', () => {
  assert.deepEqual(familyCandidates({ day: 'd2', nav: true, hasTable: true, giftOn: false }), ['ishur_rishon_combo_t', 'ishur_rishon_plain_t']);
  assert.deepEqual(familyCandidates({ day: 'd2', nav: true, hasTable: false, giftOn: false }), ['ishur_rishon_combo_n', 'ishur_rishon_plain_s']);
  assert.deepEqual(familyCandidates({ day: 'd2', nav: false, hasTable: false, giftOn: true, gift: 'bit' }), ['ishur_rishon_plain_gb', 'ishur_rishon_plain_g', 'ishur_rishon_plain_s']);
  const f = { guestName: 'דנה', eventName: 'החתונה', date: '13.12', time: '19:30', address: 'אולם', table: '7' };
  assert.deepEqual(familyParams('ishur_rishon_combo_t', f), ['דנה', 'החתונה', '13.12', '19:30', 'אולם', '7']);
  assert.deepEqual(familyParams('ishur_rishon_plain_s', f), ['דנה', 'החתונה', '13.12', '19:30', 'אולם']);
  assert.equal(familyComponents('ishur_rishon_combo_tg', TOK).length, 2); assert.equal(familyComponents('ishur_rishon_plain_s', TOK).length, 0);
  assert.deepEqual(carriedOf(carriedMark('ishur_rishon_combo_t', { table: '7' })), { nav: true, gift: false, table: '7' });
  assert.equal(eventDayNeeded({ dbMark: carriedMark('ishur_rishon_combo_t', { table: '7' }), table: '7', navOn: true }), false, 'what Friday carried is not sent again on Sunday');
  assert.equal(nameFamily('ishur_rishon_combo_n'), 'first');
  const dir = new URL('../templates/', import.meta.url);
  const files = readdirSync(dir).filter(n => /^ishur_rishon_/.test(n));
  assert.equal(files.length, 16);
  for (const n of files) {
    const j = JSON.parse(readFileSync(new URL(n, dir), 'utf8')); const body = j.payload.components.find(c => c.type === 'BODY').text;
    assert.equal(j.payload.name + '.json', n); assert.equal(j.payload.category, 'UTILITY');
    assert.match(body, /ביום ראשון חוגגים/); assert.doesNotMatch(body, /מחר/);
    const twin = n === 'ishur_rishon_plain_s.json' ? null : JSON.parse(readFileSync(new URL(n.replace('rishon', 'lifnei'), dir), 'utf8')).payload.components.find(c => c.type === 'BODY').text;
    if (twin) assert.equal(body, twin.replace('מחר חוגגים', 'ביום ראשון חוגגים'), n + ' differs from its approved twin only in that word');
  }
});

test('cfg: KV d2ready turns the switch on for the request, and its absence turns it off', async () => {
  await withCfg({ RATE: kv({ d2ready: FRI }) }); assert.equal(dayBeforeSendDay(SUN), FRI);
  await withCfg({ RATE: kv({}) }); assert.equal(dayBeforeSendDay(SUN), SAT);
});

test('the capacity plan puts the reminder of a Sunday event on Friday when on, and as "dropped" on the event day when off', () => {
  const events = [{ token: TOK, name: 'נטלי ויוחאי', date: SUN, waves: {} }];
  const guests = { [TOK]: [{ phone: '972501111111', rsvp: 'מגיע' }, { phone: '972502222222', rsvp: 'מגיע' }] };
  const db = () => projectItems({ events, guests, flags: {}, today: '2026-12-09', days: 10 }).filter(i => i.type === 'daybefore');
  assert.deepEqual(db().map(i => [i.day, !!i.dropped]), [[SUN, true]], 'off: as before');
  setFridayDayBefore(true);
  assert.deepEqual(db().map(i => [i.day, i.count, !!i.dropped]), [[FRI, 2, false]]);
});

test('engine, Friday, switch on: confirmed guests of a Sunday event get the "ביום ראשון" message once; nothing with "מחר"', async () => {
  setFridayDayBefore(true);
  snapshot = { events: { values: [eventRow(SUN)] }, guests: { values: GUESTS } };
  const e = env({ d2ready: FRI });
  await _runDailyEngine(e, false, null, { force: true });
  const db = names().filter(n => /^ishur_(rishon|lifnei|yom_lifnei)/.test(n));
  assert.equal(db.length, 2, 'two confirmed guests: ' + names().join(','));
  assert.ok(db.every(n => /^ishur_rishon_/.test(n)), db.join(','));
  assert.ok(db.some(n => /_t$/.test(n)), 'the table guest got the table wording');
  assert.ok(e.RATE.m.get(`s5d:${TOK}:972501111111`), 'the mark that keeps Sunday from repeating it');
  sent = [];
  await _runDailyEngine(e, false, null, { force: true });
  assert.equal(names().filter(n => /^ishur_(rishon|lifnei|yom_lifnei)/.test(n)).length, 0, 'not twice');
});

test('engine, Friday, switch on but the wording is not approved: nothing goes on Friday, and nothing that says "מחר"', async () => {
  setFridayDayBefore(true); approved = n => !/^ishur_rishon_/.test(n);
  snapshot = { events: { values: [eventRow(SUN)] }, guests: { values: GUESTS } };
  const e = env({ d2ready: FRI });
  await _runDailyEngine(e, false, null, { force: true });
  assert.equal(names().filter(n => /^ishur_(rishon|lifnei|yom_lifnei)/.test(n)).length, 0, names().join(','));
  assert.equal(e.RATE.m.get(`s5d:${TOK}:972501111111`), undefined);
});

test('engine, Friday, switch off: a Sunday event gets no day-before (as before)', async () => {
  snapshot = { events: { values: [eventRow(SUN)] }, guests: { values: GUESTS } };
  await _runDailyEngine(env(), false, null, { force: true });
  assert.equal(names().filter(n => /^ishur_(rishon|lifnei|yom_lifnei)/.test(n)).length, 0, names().join(','));
});

test('engine, Friday, switch on: a Saturday event still gets the normal "מחר" message on Friday', async () => {
  setFridayDayBefore(true);
  snapshot = { events: { values: [eventRow(SAT)] }, guests: { values: GUESTS } };
  await _runDailyEngine(env({ d2ready: FRI }), false, null, { force: true });
  const db = names().filter(n => /^ishur_(rishon|lifnei|yom_lifnei)/.test(n));
  assert.equal(db.length, 2); assert.ok(db.every(n => !/rishon/.test(n)), db.join(','));
});
