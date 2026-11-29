/* 29/11 Richard: the address reminder's day (addrdate:<token>) — the day before (as always) or the event day itself, never
   Shabbat. Same offline harness as eventday-one-message.test.mjs: fake KV, sheet and Meta; clock Tue 03/11/2026 10:00 IL. */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { _runDailyEngine, _runEventDayBlasts } from '../index.js';
import { _resetBudgetMemory } from '../whatsapp.js';
import { addrDayCheck, addrOnEventDay, addrDayOf, ADDR_DAY_HE } from '../eventday.js';
import { buildDashboard } from '../dashboard.js';

const NOW = Date.parse('2026-11-03T08:00:00Z');   /* Tue 10:00 IL */
const TODAY = '2026-11-03', TOMORROW = '2026-11-04';
const OWNER = 'OWNER_SENTINEL_Eleonora';
const TOK = 'abcd1234-1111-4111-8111-111111111111';
const BIT = 'https://www.bitpay.co.il/app/me/ABC';
const NAV = 'https://waze.com/ul?q=Sky&navigate=yes';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m,
    get: async (k, type) => { if (!m.has(k)) return null; const v = m.get(k); return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
function eventRow({ token = TOK, date = TODAY, hosts = 'הדר ויצחק' } = {}) {
  const ev = new Array(50).fill('');
  ev[1] = token; ev[2] = OWNER; ev[3] = '0509999999'; ev[5] = 'חתונה'; ev[6] = date; ev[7] = 'כן';
  ev[31] = 'הכל כלול'; ev[34] = hosts; ev[36] = '19:30'; ev[37] = 'יקנעם'; ev[38] = 'אולמי סקיי'; ev[43] = 'כן';
  return ev;
}
function guestRow({ token = TOK, id, name, phone, rsvp = 'מגיע', table = '' }) {
  const g = new Array(31).fill(''); g[2] = id; g[3] = name; g[4] = phone; g[15] = rsvp; g[28] = token; g[30] = table; return g;
}
const DANA = '972501111111', YOSI = '972502222222';
const GUESTS = [guestRow({ id: 'g1', name: 'דנה', phone: '0501111111', table: '7' }), guestRow({ id: 'g2', name: 'יוסי', phone: '0502222222' })];

let sent, snapshot, approved, realFetch;
function installFetch() {
  realFetch = globalThis.fetch; sent = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
    if (u === 'https://hook.test/status') return json(snapshot);
    const m = u.match(/graph\.facebook\.com\/v\d+\.\d+\/([^/?]+)\/messages$/);
    if (m && init.method === 'POST') { sent.push({ pid: m[1], body: JSON.parse(init.body) }); return json({ messages: [{ id: 'wamid.E' + sent.length }] }); }
    if (/message_templates/.test(u)) {
      const name = decodeURIComponent((u.match(/name=([^&]+)/) || [])[1] || '');
      const ok = approved(name);
      return json({ data: [{ name, status: ok ? 'APPROVED' : 'PENDING', category: 'UTILITY', components: [] }] });
    }
    return json({});
  };
}
const env = (store = {}) => ({ RATE: kv(store), HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events',
  WA_PHONE_ID_GUESTS: 'A', WA_PHONE_IDS_GUESTS: 'B', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'tc', WA_PHONE_ID: 'C', ADMIN_KEY: 'k' });
const guestSends = () => sent.filter(s => s.body.type === 'template' && s.pid !== 'C');
const to = (ph) => guestSends().filter(s => s.body.to === ph);
const paramsOf = (b) => ((((b.template || {}).components || []).find(c => c.type === 'body') || { parameters: [] }).parameters || []).map(p => p.text);
const buttonsOf = (b) => ((b.template || {}).components || []).filter(c => c.type === 'button');
const JOB = JSON.stringify({ at: TODAY, time: '19:30', what: 'החתונה של הדר ויצחק', address: 'אולמי סקיי, יקנעם', nav: NAV, template: 'ishur_yom_haerua' });
const GIFT = JSON.stringify({ on: true, bit: BIT });

beforeEach((t) => { t.mock.timers.enable({ apis: ['Date'], now: NOW }); _resetBudgetMemory(); installFetch(); approved = () => true; });
afterEach((t) => { globalThis.fetch = realFetch; t.mock.timers.reset(); });


const D1 = /^ishur_(yom_lifnei|lifnei_)/;
const logsOf = e => [...e.RATE.m.entries()].filter(([k]) => k.startsWith('evlog:')).map(([, v]) => JSON.parse(v));

test('pure: only the day before or the event day; never Shabbat, the past, a holiday, or after 19:00 today', () => {
  const C = (date, eventDate, o = {}) => addrDayCheck({ date, eventDate, today: o.today || '2026-11-29', hm: o.hm || '10:00', noContact: o.noContact });
  assert.equal(C('2026-12-01', '2026-12-02'), '');                          /* Tue, the day before */
  assert.equal(C('2026-12-02', '2026-12-02'), '');                          /* Wed, the event day */
  assert.equal(C('2026-11-30', '2026-12-02'), 'only-day-before-or-event-day');   /* the wording says "מחר" / "היום" */
  assert.equal(C('2026-12-03', '2026-12-02'), 'after-event');
  assert.equal(C('2026-11-28', '2026-12-02'), 'date-in-past');
  assert.equal(C('2026-12-05', '2026-12-06'), 'shabbat');                   /* Sat 05/12, the day before a Sunday event */
  assert.equal(C('2026-12-05', '2026-12-05'), 'shabbat');                   /* a מוצאי שבת event: not on its day either */
  assert.equal(C('2026-12-04', '2026-12-05', { today: '2026-12-04', hm: '14:05' }), 'shabbat');   /* Friday after 14:00 */
  assert.equal(C('2026-12-04', '2026-12-05', { today: '2026-12-04', hm: '09:00' }), '');           /* Friday morning is fine */
  assert.equal(C('2026-11-29', '2026-11-29', { hm: '19:30' }), 'too-late-today');
  assert.equal(C('2026-12-01', '2026-12-02', { noContact: d => d === '2026-12-01' }), 'no-contact-day');
  assert.equal(C('1.12.26', '2026-12-02'), 'bad-date');
  for (const k of ['shabbat', 'only-day-before-or-event-day', 'no-eventday-template']) assert.ok(ADDR_DAY_HE[k]);
  assert.equal(addrOnEventDay('2026-12-02', '2026-12-02'), true);
  assert.equal(addrOnEventDay('2026-12-01', '2026-12-02'), false);
  assert.equal(addrOnEventDay('2026-12-02', '2026-12-09'), false, 'an event that moved: the old choice no longer applies');
  assert.equal(addrDayOf(null, '2026-12-02'), '2026-12-01');
  assert.equal(addrDayOf('2026-12-02', '2026-12-02'), '2026-12-02');
  assert.equal(addrDayOf(null, '2026-12-06'), '2026-12-06', 'the day before is Shabbat → the event day');
});

test('board row: "תזכורת עם הכתובת" shows the day it really goes out, and the event date beside it', () => {
  const row = Array(45).fill(''); row[1] = TOK; row[6] = '2099-12-02'; row[31] = 'הכל כלול';
  const raw = { events: { values: [Array(45).fill('h'), row] }, guests: { values: [] } };
  const r0 = buildDashboard(TOK, raw, 0, {}).sends.find(s => s.key === 'event_day');
  assert.equal(r0.date, '2099-12-01'); assert.equal(r0.event_date, '2099-12-02'); assert.equal(r0.addr_on_day, false);
  const r1 = buildDashboard(TOK, raw, 0, { addrDate: '2099-12-02' }).sends.find(s => s.key === 'event_day');
  assert.equal(r1.date, '2099-12-02'); assert.equal(r1.addr_on_day, true);
});

test('engine: the event day chosen → no day-before message at D-1', async () => {
  snapshot = { events: { values: [eventRow({ date: TOMORROW })] }, guests: { values: GUESTS } };
  await _runDailyEngine(env({ ['addrdate:' + TOK]: TOMORROW }), false, null, { force: true });
  assert.equal(guestSends().filter(s => D1.test(s.body.template.name)).length, 0);
});

test('engine: the day before chosen (or nothing) → the day-before goes out as always', async () => {
  snapshot = { events: { values: [eventRow({ date: TOMORROW })] }, guests: { values: GUESTS } };
  await _runDailyEngine(env({ ['addrdate:' + TOK]: TODAY }), false, null, { force: true });
  assert.equal(guestSends().filter(s => D1.test(s.body.template.name)).length, 2);
});

test('engine: the event day chosen → on the day every confirmed guest gets ONE message with the address, no "dropped" line', async () => {
  snapshot = { events: { values: [eventRow()] }, guests: { values: GUESTS } };
  const e = env({ ['addrdate:' + TOK]: TODAY });
  await _runDailyEngine(e, false, null, { force: true });
  for (const ph of [DANA, YOSI]) {
    const m = to(ph);
    assert.equal(m.length, 1, ph + ': ' + m.map(x => x.body.template.name).join(','));
    assert.match(m[0].body.template.name, /^ishur_yom_(combo|plain)_/);   /* the event-day family (plain = no nav link set) */
    assert.ok(paramsOf(m[0].body).some(p => /אולמי סקיי/.test(p)), 'carries the address');
  }
  assert.equal(logsOf(e).filter(l => l.action === 'יום-לפני דולג — האירוע היום').length, 0);
});

test('route: /api/board-move type addr stores the day; refuses Shabbat, other days, and the event day without an approved wording', async () => {
  const SUN = '2026-11-08';   /* the event on Sunday 08/11: the day before is Shabbat */
  snapshot = { events: { values: [eventRow({ date: '2026-11-05' }), eventRow({ token: 'ffff1234-1111-4111-8111-111111111111', date: SUN })] }, guests: { values: GUESTS } };
  const e = env();
  const move = async (tok8, date) => (await worker.fetch(new Request('https://go.ishur.io/api/board-move', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k', tok8, type: 'addr', date }) }), e, { waitUntil() {} })).json();
  let j = await move(TOK.slice(0, 8), '2026-11-05');
  assert.equal(j.ok, true, JSON.stringify(j)); assert.equal(j.on_event_day, true); assert.equal(e.RATE.m.get('addrdate:' + TOK), '2026-11-05');
  j = await move(TOK.slice(0, 8), '2026-11-04'); assert.equal(j.ok, true); assert.equal(e.RATE.m.get('addrdate:' + TOK), '2026-11-04');
  j = await move(TOK.slice(0, 8), TODAY); assert.equal(j.error, 'only-day-before-or-event-day'); assert.match(j.why_he, /מחר|היום/);
  j = await move('ffff1234', '2026-11-07'); assert.equal(j.error, 'shabbat'); assert.match(j.why_he, /שבת/);
  assert.equal(e.RATE.m.get('addrdate:ffff1234-1111-4111-8111-111111111111'), undefined);
  /* a fresh world where Meta has approved none of the event-day wordings (template status is cached per KV) */
  approved = () => false;
  const e2 = env({ ['addrdate:' + TOK]: '2026-11-04' });
  const j2 = await (await worker.fetch(new Request('https://go.ishur.io/api/board-move', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k', tok8: TOK.slice(0, 8), type: 'addr', date: '2026-11-05' }) }), e2, { waitUntil() {} })).json();
  assert.equal(j2.error, 'no-eventday-template', JSON.stringify(j2));
  assert.equal(e2.RATE.m.get('addrdate:' + TOK), '2026-11-04', 'a refused choice leaves the stored one');
});
