/* 22/12/2026 Richard: "באינבוקס גם נראה למי נשלח אסמסים וכל ההתכתבות איתם בדיוק כמו שעשינו לווצאפ, כולל מאיזה מספר".
   An SMS and the answer through its link sit in the same thread as the WhatsApp messages, marked SMS, with the sender.
   Telnyx is a stub: no SMS and no WhatsApp leaves this file. Fake names and test phones only (9725000050xx). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { shabbatHold } from '../index.js';
import { smsFallbackTick, mintGuestKey, smsSender, SMS_PART_CENTS } from '../sms-fallback.js';
import { logSmsOut, logSmsAnswer, SMS_WHO, SMS_LINK_ANSWER } from '../sms-inbox.js';
import { leadsView } from '../inbox-scope.js';
import { windowState } from '../inbox-send.js';
import { threadView } from '../ops-inbox.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
const TOK = 'aaaaaaaa-1111-2222-3333-444444444444';
const P = n => '9725000050' + String(n).padStart(2, '0');
const TUE_NOON = Date.parse('2026-12-15T10:00:00Z');   /* Tuesday 12:00 in Israel */
const evRow = () => { const r = Array(48).fill(''); r[1] = TOK; r[2] = 'לקוח בדיקה'; r[5] = 'חתונה'; r[6] = '2027-01-20'; r[7] = 'כן'; r[34] = 'דנה ויוסי'; return r; };
const gRow = (n, name) => { const r = Array(31).fill(''); r[2] = 'G-aaaaaaaa-' + n; r[3] = name || 'אורח בדיקה ' + n; r[4] = '0' + P(n).slice(3); r[5] = '2'; r[28] = TOK; return r; };
const snap = guests => ({ events: { values: [evRow()] }, guests: { values: guests }, leads: { values: [] } });
const telnyx = () => { const calls = []; const f = async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return new Response(JSON.stringify({ data: { id: 'msg-' + calls.length } }), { status: 200 }); }; f.calls = calls; return f; };

let realFetch, SNAP;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async url => (String(url) === 'https://hook.test/status' ? new Response(JSON.stringify(SNAP)) : new Response('{}')); });
after(() => { globalThis.fetch = realFetch; });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
let ipN = 0;
const post = (e, path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.8.6.' + (++ipN) }, body: JSON.stringify(body) }), e, ctx);
const logKeys = (e, n) => [...e.RATE.m.keys()].filter(k => k.startsWith('log:' + P(n) + ':')).sort();

/* the guest's WhatsApp history before the SMS: the invitation that failed, as whatsapp.js logs it */
const WA_TS = TUE_NOON - 3 * 3600e3;
const env0 = (extra = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events', SWR_OFF: '1',
  SMS_FALLBACK: '1', TELNYX_KEY: 'k-test', TELNYX_SMS_PROFILE: 'prof-test',
  RATE: kv({ ['token:' + TOK]: JSON.stringify({ clientId: 'C1', name: 'לקוח בדיקה' }), ['smsfb:' + TOK]: '1', [`wdead:${TOK}:1:${P(1)}`]: '131026',
    ['log:' + P(1) + ':' + WA_TS]: JSON.stringify({ dir: 'out', type: 'template', text: 'הזמנה לחתונה', ok: true, ch: 'guests', id: 'wamid.T1', status: 'failed', error: '131026', tmpl: 'ishur_hazmana', at: new Date(WA_TS).toISOString() }),
    ['conv:' + P(1)]: JSON.stringify({ phone: P(1), msgs: 1, first_ts: WA_TS, last_ts: WA_TS, last_dir: 'out', last_text: 'הזמנה לחתונה', ch: ['guests'] }), ...extra }) });

test('PASS CONDITION: one fallback run for one fake guest stores ONE SMS record, and the thread API returns it (channel sms, sender, text, time) followed by the link answer', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 30/12 clock pin: the fixture event is on 2027-01-20 and the link refuses an answer after the event; a week after the SMS (TUE_NOON), before the event */
  SNAP = snap([gRow(1, 'רותם בדיקה')]);
  const e = env0(), f = telnyx();
  const r = await smsFallbackTick(e, TOK, { now: TUE_NOON, shabbatHold, allowTest: true, raw: SNAP, fetch: f });
  assert.deepEqual([r.sent, r.failed, f.calls.length], [1, 0, 1]);
  /* one stored record, next to the WhatsApp row, in the same log */
  const keys = logKeys(e, 1);
  assert.deepEqual(keys, ['log:' + P(1) + ':' + WA_TS, 'log:' + P(1) + ':' + TUE_NOON]);
  const rec = JSON.parse(e.RATE.m.get(keys[1]));
  assert.deepEqual([rec.dir, rec.type, rec.ch, rec.ok, rec.status, rec.id, rec.who, rec.tok], ['out', 'sms', 'sms', true, 'sent', 'msg-1', SMS_WHO, 'aaaaaaaa']);
  assert.equal(rec.text, f.calls[0].body.text, 'the exact text Telnyx was given');
  assert.deepEqual(rec.sms, { from: 'ishur', parts: 1, cents: SMS_PART_CENTS, kind: 'fallback', provider: 'telnyx' });
  assert.equal(rec.sms.from, f.calls[0].body.from, 'the sender it really left from');
  assert.equal(rec.at, new Date(TUE_NOON).toISOString());
  assert.ok(!('delivered' in rec) && rec.status !== 'delivered', 'no delivery status is invented');

  /* the guest answers through the personal link of that SMS */
  const key = rec.text.split('?g=')[1];
  const ans = await (await post(e, '/api/rsvp-g', { g: key, answer: 'yes', party: 2 })).json();
  assert.deepEqual([ans.ok, ans.answer, ans.party], [true, 'yes', 2]);

  /* the inbox thread of that person */
  const res = await post(e, '/api/inbox', { admin_key: 'k', phone: P(1) }); const t = await res.json();
  assert.equal(res.status, 200); assert.equal(t.ok, true);
  assert.equal(t.messages.length, 3);
  const [wa, sms, link] = t.messages;
  assert.deepEqual([wa.ch, wa.type, wa.ts], ['guests', 'template', WA_TS], 'the WhatsApp message stays first, in the same timeline');
  assert.deepEqual([sms.ch, sms.dir, sms.type, sms.sms.from, sms.text, sms.ts], ['sms', 'out', 'sms', 'ishur', rec.text, TUE_NOON]);
  assert.deepEqual([link.ch, link.dir, link.type, link.via, link.text], ['sms', 'in', 'sms_answer', 'sms-link', 'מגיע · 2']);
  assert.ok(link.ts > sms.ts, 'the answer comes after the SMS');
});

test('the SMS and the link answer never look like a WhatsApp message that came in: no 24-hour window, no "waiting for an answer", the WhatsApp lines unchanged', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 30/12 clock pin: the fixture event is on 2027-01-20 and the link refuses an answer after the event; a week after the SMS (TUE_NOON), before the event */
  SNAP = snap([gRow(1)]);
  const e = env0(), f = telnyx();
  await smsFallbackTick(e, TOK, { now: TUE_NOON, shabbatHold, allowTest: true, raw: SNAP, fetch: f });
  let c = JSON.parse(e.RATE.m.get('conv:' + P(1)));
  assert.deepEqual([c.msgs, c.sms_ts, c.last_dir, c.last_who, c.ch, c.last_in_ts, c.last_in_line], [2, TUE_NOON, 'out', SMS_WHO, ['guests'], undefined, undefined]);
  assert.ok(c.last_text.startsWith('SMS: '));
  const key = f.calls[0].body.text.split('?g=')[1];
  await post(e, '/api/rsvp-g', { g: key, answer: 'no' });
  c = JSON.parse(e.RATE.m.get('conv:' + P(1)));
  assert.deepEqual([c.msgs, c.last_dir, c.ch, c.last_in_ts, c.last_in_line, c.last_who], [3, 'sms', ['guests'], undefined, undefined, undefined]);
  assert.ok(c.sms_ans > c.sms_ts);
  assert.equal(c.last_text, SMS_LINK_ANSWER + ': לא מגיע');
  assert.equal(windowState(c.last_in_ts, Date.now()).open, false, 'the reply box stays what WhatsApp allows: no free text to a number WhatsApp could not reach');
  /* the ops copy of the thread computes its window from the rows: an SMS row opens nothing there either */
  const t = await (await post(e, '/api/inbox', { admin_key: 'k', phone: P(1) })).json();
  const v = threadView(t, { now: Date.now() });
  assert.deepEqual([v.window.open, v.window.last_in_at, v.channel], [false, null, 'guests']);
  assert.equal(v.messages.length, 3);
  assert.deepEqual(v.messages.slice(1).map(m => m.text.split(':')[0]), ['SMS (נשלח מ', 'תשובה דרך הקישור שב-SMS'], 'the ops copy says SMS in the words of each row');
});

test('the other readers of the log: the guest card says SMS, and a rebuild of the index keeps the SMS marks and never hands the guest to 4499', async () => {
  const { waLine } = await import('../guest-card.js');
  assert.equal(waLine('log:x:5', { dir: 'out', type: 'sms', ch: 'sms', text: 'א' }).text, 'SMS: א');
  assert.equal(waLine('log:x:6', { dir: 'in', type: 'sms_answer', ch: 'sms', text: 'מגיע' }).text, 'תשובה דרך הקישור שב-SMS: מגיע');
  assert.equal(waLine('log:x:7', { dir: 'out', type: 'text', ch: 'guests', text: 'ב' }).text, 'ב');
  SNAP = snap([gRow(1)]);
  const e = env0(), f = telnyx();
  await smsFallbackTick(e, TOK, { now: TUE_NOON, shabbatHold, allowTest: true, raw: SNAP, fetch: f });
  await logSmsOut(e, { phone: P(6), text: 'ב', from: 'ishur', id: 'm9', ok: true, parts: 1, token: TOK, now: TUE_NOON });   /* a person with an SMS and nothing else */
  e.RATE.m.delete('conv:' + P(6));
  const r = await (await post(e, '/api/inbox-reindex', { admin_key: 'k' })).json();
  assert.equal(r.ok, true);
  const c1 = JSON.parse(e.RATE.m.get('conv:' + P(1))), c6 = JSON.parse(e.RATE.m.get('conv:' + P(6)));
  assert.deepEqual([c1.sms_ts, c1.ch, c1.last_dir, c1.msgs], [TUE_NOON, ['guests'], 'out', 2]);
  assert.deepEqual([c6.sms_ts, c6.ch], [TUE_NOON, ['guests']]);
  assert.ok(!('last_sms' in c1) && !('last_key' in c1));
});

test('"who got an SMS": the list carries the mark, the sms filter lists exactly them, and the counts say how many', async () => {
  SNAP = snap([gRow(1, 'רותם בדיקה'), gRow(2, 'נועם בדיקה')]);
  const e = env0({ ['conv:' + P(2)]: JSON.stringify({ phone: P(2), msgs: 1, first_ts: WA_TS, last_ts: WA_TS, last_dir: 'out', last_text: 'הזמנה לחתונה', ch: ['guests'] }),
    ['conv:' + P(3)]: JSON.stringify({ phone: P(3), msgs: 1, first_ts: WA_TS, last_ts: WA_TS, last_dir: 'in', last_in_ts: WA_TS, last_text: 'שלום', ch: ['client'] }) });
  await smsFallbackTick(e, TOK, { now: TUE_NOON, shabbatHold, allowTest: true, raw: SNAP, fetch: telnyx() });
  const all = await (await post(e, '/api/inbox', { admin_key: 'k' })).json();
  assert.deepEqual(all.counts, { all: 3, client: 1, guests: 2, sms: 1 });
  const row = all.conversations.find(x => x.phone === P(1));
  assert.deepEqual([row.sms_ts, row.sms_ans, row.name], [TUE_NOON, 0, 'רותם בדיקה']);
  assert.equal(all.conversations.find(x => x.phone === P(2)).sms_ts, 0);
  const only = await (await post(e, '/api/inbox', { admin_key: 'k', channel: 'sms' })).json();
  assert.deepEqual(only.conversations.map(x => x.phone), [P(1)]);
  /* the WhatsApp filters are what they were: the SMS adds no line to anybody */
  assert.deepEqual((await (await post(e, '/api/inbox', { admin_key: 'k', channel: 'guests' })).json()).conversations.map(x => x.phone).sort(), [P(1), P(2)]);
  assert.deepEqual((await (await post(e, '/api/inbox', { admin_key: 'k', channel: 'client' })).json()).conversations.map(x => x.phone), [P(3)]);
});

test('scope: a person who sees only the conversation of a lead never gets an SMS row (the 4499 line only)', () => {
  const t = { ok: true, phone: P(1), messages: [{ ts: 1, dir: 'out', ch: 'client', text: 'a' }, { ts: 2, dir: 'out', type: 'sms', ch: 'sms', text: 'b' }, { ts: 3, dir: 'in', type: 'sms_answer', ch: 'sms', text: 'c' }, { ts: 4, dir: 'out', ch: 'guests', text: 'd' }] };
  assert.deepEqual(leadsView(t).messages.map(m => m.text), ['a']);
});

test('an SMS that did not leave is kept as failed, with the reason and no cost; the sender name follows the setting', async () => {
  SNAP = snap([gRow(1)]);
  const e = env0(); e.TELNYX_SMS_SENDER = 'ishurio';
  const down = async () => new Response(JSON.stringify({ errors: [{ detail: 'Invalid destination' }] }), { status: 400 });
  const r = await smsFallbackTick(e, TOK, { now: TUE_NOON, shabbatHold, allowTest: true, raw: SNAP, fetch: down });
  assert.deepEqual([r.sent, r.failed], [0, 1]);
  const rec = JSON.parse(e.RATE.m.get(logKeys(e, 1)[1]));
  assert.deepEqual([rec.ok, rec.status, rec.error, rec.id, rec.sms.from, rec.sms.cents], [false, 'failed', 'Invalid destination', '', 'ishurio', 0]);
  assert.equal(smsSender(e), 'ishurio'); assert.equal(smsSender({}), 'ishur');
});

test('a dry run and a switched-off feature write no inbox row', async () => {
  SNAP = snap([gRow(1)]);
  for (const [extra, d] of [[{}, { dry: true }], [{ SMS_FALLBACK: undefined }, {}]]) {
    const e = { ...env0(), ...extra }, f = telnyx(), size = e.RATE.m.size;
    await smsFallbackTick(e, TOK, { now: TUE_NOON, shabbatHold, allowTest: true, raw: SNAP, fetch: f, ...d });
    assert.deepEqual([f.calls.length, e.RATE.m.size, logKeys(e, 1).length], [0, size, 1]);
  }
});

test('the writers: two rows in the same millisecond keep two keys; a person with no WhatsApp history is offered the guests line, never 4499', async () => {
  const e = { RATE: kv() };
  const k1 = await logSmsOut(e, { phone: P(4), text: 'א', from: 'ishur', id: 'm1', ok: true, parts: 1, cents: 4, token: TOK, now: 1000 });
  const k2 = await logSmsAnswer(e, { phone: P(4), outcome: 'מגיע', party: 3, token: TOK, now: 1000 });
  assert.deepEqual([k1, k2], ['log:' + P(4) + ':1000', 'log:' + P(4) + ':1001']);
  const c = JSON.parse(e.RATE.m.get('conv:' + P(4)));
  assert.deepEqual([c.ch, c.msgs, c.sms_ts, c.sms_ans, c.last_dir, c.last_in_ts], [['guests'], 2, 1000, 1001, 'sms', undefined]);
  assert.equal(await logSmsOut(e, { phone: '', text: 'x' }), ''); assert.equal(await logSmsOut(e, { phone: P(4), text: '' }), '');
  assert.equal(await logSmsAnswer(e, { phone: P(4), outcome: '' }), '');
});

test('the page: an SMS tab and badge, the SMS bubble with its sender, an honest status, and NO way to write an SMS', () => {
  const page = readFileSync(new URL('../../next/inbox.html', import.meta.url), 'utf8');
  assert.ok(page.includes('id="tabSms" data-ch="sms"') && page.includes('id="cSms"'));
  assert.ok(page.includes("if (m.ch === 'sms') { smsRow(host, m); return; }"));
  assert.ok(page.includes('נשלח מ: <bdi>') && page.includes('תשובה דרך הקישור שב-SMS'));
  assert.ok(page.includes('התקבל אצל הספק · אין אישור מסירה'), 'never a delivered / read tick for an SMS');
  assert.ok(page.includes('SMS הוא חד-כיווני: תשובה ב-SMS לא מגיעה למערכת'));
  assert.ok(page.includes("m.type !== 'reaction' && m.ch !== 'sms'"), 'the header line counts WhatsApp turns only');
  const row = page.slice(page.indexOf('function smsRow'), page.indexOf('/* media a customer sent'));
  assert.ok(!/resend|<button|<input|<textarea/.test(row), 'no resend and no reply control on an SMS');
  assert.ok(!/sms-fallback|sms-blast|sms-send/.test(page), 'the page calls no SMS sender');
  /* one timeline for every channel: a WhatsApp bubble carries its channel and line, and the reply box names the channel it writes in */
  assert.ok(page.includes("'<span class=\"chm\">' + chMark(m) + '</span></span>'") && page.includes("c === 'client' ? ' · נועה 4499' : c === 'guests' ? ' · מספר האורחים' : ''"));
  assert.ok(page.includes('ההודעה הבאה: <b>וואטסאפ</b> · נשלח מ: <b id="cbLine">'));
});
