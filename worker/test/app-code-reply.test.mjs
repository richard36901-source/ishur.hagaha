// node --test worker/test/app-code-reply.test.mjs — 06/12 the app's "אין לי קוד" button answered on 4499 (cfg app_code_reply)
// Stubs only: no WhatsApp, Slack or sheet call leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { appCodeInbound, acrEnabled, triggerKind, norm, pickFrom, isCurrent, maskPhone, TEXTS, TRIGGER_TEXT, SITE_URL,
  PEND_PREFIX, DAY_PREFIX, HOUR_PREFIX, PEND_TTL, CODES_PER_PHONE_DAY, CODES_PER_EVENT_HOUR, PAST_GRACE_DAYS } from '../app-code-reply.js';
import { SETTINGS, validateEdit, editableFor, withCfg } from '../cfg.js';
import { pinFor } from '../account.js';

function fakeKv(init = {}) {
  const m = new Map(Object.entries(init)); const ttl = new Map(); let lists = 0;
  return { m, ttl, get lists() { return lists; }, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, String(v)); if (o && o.expirationTtl) ttl.set(k, o.expirationTtl); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => { lists++; return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; }, getWithMetadata: async () => ({ value: null }) };
}
const A = '972501110001', B = '972501110002', STRANGER = '972509990000';
const T1 = 'aaaaaaaa-1111-4000-8000-000000000001', T2 = 'bbbbbbbb-2222-4000-8000-000000000002';
const TODAY = '2026-12-06', PIN = '4826';
const ev = (token, name, date) => ({ token, event_name: name, occasion: 'חתונה', event_date: date, venue_name: '', venue_city: '' });
/* harness: byPhone = the events each phone owns. Everything that leaves is recorded. */
function harness({ on = true, byPhone = {}, kv = {}, events, pin = PIN, sendOk = true } = {}) {
  const RATE = fakeKv(kv);
  const env = { RATE, __cfg: { app_code_reply: on ? 'on' : 'off' } };
  const sent = [], slack = [], logs = [], asked = [];
  const deps = {
    send: async (phone, text) => { sent.push({ phone, text }); return { ok: sendOk }; },
    slack: async t => { slack.push(String(t)); }, log: async o => { logs.push(o); },
    events: events || (async phone => { asked.push(phone); return byPhone[phone] || []; }),
    pin: async () => pin, now: () => Date.parse('2026-12-06T10:00:00Z'), today: () => TODAY,
  };
  return { env, RATE, sent, slack, logs, asked, deps, say: (phone, text) => appCodeInbound(env, { phone, text }, deps) };
}
const noCodeAnywhere = (h, pin = PIN) => { for (const t of [...h.slack, ...h.logs.map(l => JSON.stringify(l))]) assert.ok(!t.includes(pin), 'the code must not be in Slack or the journal: ' + t); };

test('cfg app_code_reply: default off, on/off, its own node and confirm word; the sales_flow drawer is untouched', async () => {
  assert.equal(SETTINGS.app_code_reply.default, 'off'); assert.equal(SETTINGS.app_code_reply.type, 'onoff');
  assert.deepEqual(validateEdit('app_code_reply', '', 'on'), { ok: true, value: 'on' });
  const row = editableFor('app_code_reply', {})[0];
  assert.equal(row.value, 'off'); assert.equal(row.confirm, 'app_code_reply');
  assert.equal(editableFor('sales_flow', {}).length, 2);
  const kv = fakeKv(); await kv.put('cfg:app_code_reply', JSON.stringify({ value: 'on' }));
  assert.equal((await withCfg({ RATE: kv }, { fresh: true })).APP_CODE_REPLY, 'on');
  /* the webhook env carries no __cfg: the stored value is read directly */
  assert.equal(await acrEnabled({ RATE: kv }), true);
  assert.equal(await acrEnabled({ RATE: fakeKv() }), false);
  assert.equal(await acrEnabled({ RATE: fakeKv({ 'cfg:app_code_reply': JSON.stringify({ value: 'off' }) }), APP_CODE_REPLY: 'on' }), false, 'the stored value wins over the env var');
  assert.equal(await acrEnabled({ RATE: kv, __cfg: { app_code_reply: 'off' } }), false);
});

test('switch off: nothing is sent, read from the sheet or written, for the trigger and for a pending choice', async () => {
  const h = harness({ on: false, byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] }, kv: { [PEND_PREFIX + A]: JSON.stringify({ list: [{ token: T1, name: 'דנה ויואב', date: '' }] }) } });
  const before = [...h.RATE.m.keys()].sort().join();
  assert.deepEqual(await h.say(A, TRIGGER_TEXT), { handled: false, why: 'off' });
  assert.deepEqual(await h.say(A, '1'), { handled: false, why: 'off' });
  assert.equal(h.sent.length + h.slack.length + h.logs.length + h.asked.length, 0);
  assert.equal([...h.RATE.m.keys()].sort().join(), before);
});

test('trigger: the exact sentence and its whitespace / punctuation / gender variants match; near-misses do not', () => {
  for (const t of [TRIGGER_TEXT, 'שלום אני כבר לקוח/ה ואין לי קוד לאפליקציה', '  שלום,  אני כבר לקוח / ה ואין לי קוד לאפליקציה.  ', 'שלום, אני כבר לקוח ואין לי קוד לאפליקציה',
    'שלום, אני כבר לקוחה ואין לי קוד לאפליקציה!', 'שלום,\nאני כבר לקוח/ה\nואין לי קוד לאפליקציה', '‏שלום, אני כבר לקוח/ה ואין לי קוד לאפליקציה‏', 'שלום - אני כבר לקוח\\ה ואין לי קוד לאפליקציה 🙂'])
    assert.equal(triggerKind(t), 'exact', t);
  for (const t of ['', 'שלום', 'אין לי קוד', 'אין לי קוד לאפליקציה', 'היי, אני כבר לקוח/ה ואין לי קוד לאפליקציה', 'שלום, אני לקוח/ה ואין לי קוד לאפליקציה', 'שלום, אני כבר לקוח/ה ואין לי קוד',
    'שלום, אני כבר לקוחות ואין לי קוד לאפליקציה', 'שלום, אני כבר לקוח/ה ויש לי קוד לאפליקציה', 'שלום, אני כבר לקוח/ה ואין לי קוד לאפליקציות', 'היי, אני צריך/ה את קוד הכניסה לאפליקציה של ishur', 'חתונה 650', '1'])
    assert.equal(triggerKind(t), '', t);
  assert.equal(triggerKind(TRIGGER_TEXT + ' המספר שלי 0501234567'), 'extra');
  assert.equal(triggerKind('בשביל אמא שלי: ' + TRIGGER_TEXT), 'extra');
  assert.equal(norm('לקוחה'), 'לקוח'); assert.equal(norm('לקוח/ה'), 'לקוח'); assert.equal(norm('לקוח/הורה'), 'לקוח הורה');
});

test('any other message is untouched when nothing is pending', async () => {
  const h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] } });
  for (const t of ['שלום', 'אין לי קוד', '1', 'חתונה 650', 'מה הקוד שלי?']) assert.deepEqual(await h.say(A, t), { handled: false, why: 'not-ours' });
  assert.equal(h.sent.length + h.slack.length + h.logs.length + h.asked.length, 0);
});

test('one current event: the code goes to the sender only, with where to type it; journal masked; nothing in Slack', async () => {
  const h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] } });
  const r = await h.say(A, TRIGGER_TEXT);
  assert.equal(r.handled, true); assert.equal(r.action, 'code'); assert.equal(r.token, T1.slice(0, 8));
  assert.deepEqual(h.asked, [A], 'only the sender is looked up');
  assert.equal(h.sent.length, 1); assert.equal(h.sent[0].phone, A); assert.equal(h.sent[0].text, TEXTS.code(PIN));
  assert.match(h.sent[0].text, /במסך הכניסה של האפליקציה/); assert.match(h.sent[0].text, /שלכם/);
  assert.equal(h.slack.length, 0);
  assert.equal(h.logs.length, 1); assert.equal(h.logs[0].phone, '***0001'); assert.equal(h.logs[0].token, T1.slice(0, 8)); assert.equal(h.logs[0].ok, true);
  assert.ok(!JSON.stringify(h.logs).includes(A) && !JSON.stringify(h.logs).includes(T1), 'no full phone or token in the journal');
  noCodeAnywhere(h);
  assert.deepEqual(JSON.parse(h.RATE.m.get(DAY_PREFIX + A)), { day: TODAY, codes: 1, replies: 1, site: 0, over: 0 });
  assert.equal(JSON.parse(h.RATE.m.get(HOUR_PREFIX + T1)).n, 1);
  assert.equal(h.RATE.lists, 0, 'limits never count keys');
  assert.equal(maskPhone(A), '***0001');
});

test('the second (partner) phone of the event gets the code for its own phone', async () => {
  const h = harness({ byPhone: { [B]: [ev(T1, 'דנה ויואב', '2027-03-01')] } });
  const r = await h.say(B, 'שלום, אני כבר לקוחה ואין לי קוד לאפליקציה');
  assert.equal(r.action, 'code'); assert.deepEqual(h.sent.map(s => s.phone), [B]);
});

test('two events: a list of name + date only, then the choice from the same phone gets the code', async () => {
  const two = [ev(T1, 'דנה ויואב', '2027-03-01'), ev(T2, 'בר מצווה לאיתי', '15/04/2027')];
  let h = harness({ byPhone: { [A]: two } });
  let r = await h.say(A, TRIGGER_TEXT);
  assert.equal(r.action, 'choose'); assert.equal(r.n, 2);
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].text, TEXTS.choose(['1. דנה ויואב · 01/03/2027', '2. בר מצווה לאיתי · 15/04/2027']));
  assert.ok(!h.sent[0].text.includes(PIN) && !h.sent[0].text.includes(T1.slice(0, 8)) && !/\d{7,}/.test(h.sent[0].text), 'no code, token or phone in the list');
  assert.equal(h.RATE.ttl.get(PEND_PREFIX + A), PEND_TTL); assert.equal(PEND_TTL, 600);
  r = await h.say(A, ' 2. ');
  assert.equal(r.action, 'code'); assert.equal(r.token, T2.slice(0, 8));
  assert.equal(h.sent[1].phone, A); assert.equal(h.sent[1].text, TEXTS.code(PIN));
  assert.ok(!h.RATE.m.has(PEND_PREFIX + A), 'the choice is used once');
  assert.deepEqual(await h.say(A, '1'), { handled: false, why: 'not-ours' }, 'no pending choice any more');
  noCodeAnywhere(h);
  /* by the event's name */
  h = harness({ byPhone: { [A]: two } });
  await h.say(A, TRIGGER_TEXT);
  r = await h.say(A, 'בר מצווה לאיתי!');
  assert.equal(r.action, 'code'); assert.equal(r.token, T2.slice(0, 8));
  assert.equal(pickFrom([{ name: 'א' }, { name: 'א' }], 'א'), null, 'a name shared by two events picks nothing');
});

test('a choice from a different phone gets nothing; the pending choice of the first phone stays', async () => {
  const h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01'), ev(T2, 'בר מצווה לאיתי', '2027-04-15')] } });
  await h.say(A, TRIGGER_TEXT);
  for (const t of ['1', '2', 'דנה ויואב']) assert.deepEqual(await h.say(STRANGER, t), { handled: false, why: 'not-ours' });
  assert.equal(h.sent.length, 1, 'only the list to the first phone');
  assert.ok(h.RATE.m.has(PEND_PREFIX + A));
  assert.ok(!h.sent.some(s => s.text.includes(PIN)));
});

test('a reply that picks nothing: no code, the neutral line, Slack, and the pending choice is cleared', async () => {
  for (const t of ['3', '0', 'שניהם', 'האירוע של 0501110002', 'דנה']) {
    const h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01'), ev(T2, 'בר מצווה לאיתי', '2027-04-15')] } });
    await h.say(A, TRIGGER_TEXT);
    const r = await h.say(A, t);
    assert.equal(r.handled, true); assert.equal(r.action, 'team', t);
    assert.equal(h.sent[1].text, TEXTS.team);
    assert.equal(h.slack.length, 1); assert.match(h.slack[0], /קוד לאפליקציה/);
    assert.ok(!h.RATE.m.has(PEND_PREFIX + A));
    assert.ok(!h.sent.some(s => s.text.includes(PIN)));
    noCodeAnywhere(h);
  }
});

test('not a client: the site link once a day, the same answer whoever asks, no code and no lookup of another phone', async () => {
  const h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] } });
  let r = await h.say(STRANGER, TRIGGER_TEXT);
  assert.equal(r.handled, true); assert.equal(r.action, 'not-client');
  assert.equal(h.sent.length, 1); assert.equal(h.sent[0].phone, STRANGER); assert.equal(h.sent[0].text, TEXTS.notClient);
  assert.ok(h.sent[0].text.includes(SITE_URL)); assert.ok(!/\d{4}/.test(h.sent[0].text), 'no code');
  assert.equal(h.slack.length, 0);
  r = await h.say(STRANGER, TRIGGER_TEXT);
  assert.equal(r.handled, true); assert.equal(r.action, 'not-client-repeat'); assert.equal(h.sent.length, 1, 'once');
  assert.deepEqual(h.asked, [STRANGER, STRANGER]);
});

test('the sentence with another phone or other words after it: no code, neutral line, Slack; the named phone is never looked up', async () => {
  const h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] } });
  const r = await h.say(STRANGER, TRIGGER_TEXT + ' המספר שלי 0501110001');
  assert.equal(r.handled, true); assert.equal(r.action, 'team');
  assert.deepEqual(h.asked, [], 'no lookup at all');
  assert.deepEqual(h.sent, [{ phone: STRANGER, text: TEXTS.team }]);
  assert.equal(h.slack.length, 1);
  noCodeAnywhere(h);
  /* the same from the real client: still no code (the text is not the button's sentence) */
  const r2 = await h.say(A, TRIGGER_TEXT + ' לאירוע של דנה ויואב');
  assert.equal(r2.action, 'team'); assert.ok(!h.sent.some(s => s.text.includes(PIN)));
});

test('the sheet could not be read: never the site link, the neutral line + Slack', async () => {
  const h = harness({ events: async () => null });
  const r = await h.say(A, TRIGGER_TEXT);
  assert.equal(r.action, 'team'); assert.equal(h.sent[0].text, TEXTS.team); assert.equal(h.slack.length, 1);
});

test('daily limit: 3 codes per phone per day, then one neutral line + Slack, then silence', async () => {
  const h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] } });
  for (let i = 0; i < CODES_PER_PHONE_DAY; i++) assert.equal((await h.say(A, TRIGGER_TEXT)).action, 'code');
  assert.equal(CODES_PER_PHONE_DAY, 3);
  const r4 = await h.say(A, TRIGGER_TEXT);
  assert.equal(r4.handled, true); assert.equal(r4.action, 'team');
  const r5 = await h.say(A, TRIGGER_TEXT);
  assert.equal(r5.handled, true); assert.equal(r5.action, 'limit-phone');
  assert.equal(h.sent.filter(s => s.text === TEXTS.code(PIN)).length, 3);
  assert.equal(h.sent.length, 4); assert.equal(h.sent[3].text, TEXTS.team); assert.equal(h.slack.length, 1);
  assert.equal(JSON.parse(h.RATE.m.get(DAY_PREFIX + A)).codes, 3);
  assert.equal(h.RATE.lists, 0);
  noCodeAnywhere(h);
});

test('hourly limit per event: the 11th code in an hour is not sent', async () => {
  const hour = '2026-12-06T12';   /* 10:00 UTC = 12:00 in Israel */
  const h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] }, kv: { [HOUR_PREFIX + T1]: JSON.stringify({ hour, n: CODES_PER_EVENT_HOUR }) } });
  const r = await h.say(A, TRIGGER_TEXT);
  assert.equal(r.action, 'team'); assert.ok(!h.sent.some(s => s.text.includes(PIN))); assert.equal(CODES_PER_EVENT_HOUR, 10);
  /* an old hour's count does not block */
  const h2 = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] }, kv: { [HOUR_PREFIX + T1]: JSON.stringify({ hour: '2026-12-06T09', n: 10 }) } });
  assert.equal((await h2.say(A, TRIGGER_TEXT)).action, 'code');
});

test('past event: more than 7 days ago = the not-a-client answer; inside the 7 days it still counts', async () => {
  assert.equal(PAST_GRACE_DAYS, 7);
  assert.equal(isCurrent('2026-11-29', TODAY), true); assert.equal(isCurrent('2026-11-28', TODAY), false); assert.equal(isCurrent('', TODAY), true);
  let h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2026-10-01')] } });
  let r = await h.say(A, TRIGGER_TEXT);
  assert.equal(r.action, 'not-client'); assert.equal(h.sent[0].text, TEXTS.notClient);
  h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2026-12-01')] } });
  assert.equal((await h.say(A, TRIGGER_TEXT)).action, 'code');
  /* one past + one current = one current event: the code, no list */
  h = harness({ byPhone: { [A]: [ev(T1, 'ישן', '2026-10-01'), ev(T2, 'חדש', '2027-02-02')] } });
  r = await h.say(A, TRIGGER_TEXT);
  assert.equal(r.action, 'code'); assert.equal(r.token, T2.slice(0, 8));
});

test('a locked code, a missing code or a failed send: no error wording, nothing counted as a code', async () => {
  let h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] }, kv: { ['acctpinlock:' + A]: 'x' } });
  assert.equal((await h.say(A, TRIGGER_TEXT)).action, 'team'); assert.equal(h.sent[0].text, TEXTS.team);
  h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] }, pin: '' });
  assert.equal((await h.say(A, TRIGGER_TEXT)).action, 'team');
  h = harness({ byPhone: { [A]: [ev(T1, 'דנה ויואב', '2027-03-01')] }, sendOk: false });
  const r = await h.say(A, TRIGGER_TEXT);
  assert.equal(r.handled, true); assert.equal(r.action, 'send-failed');
  assert.ok(!h.RATE.m.has(DAY_PREFIX + A) || JSON.parse(h.RATE.m.get(DAY_PREFIX + A)).codes === 0);
  for (const t of [TEXTS.code('1234'), TEXTS.choose(['1. א']), TEXTS.notClient, TEXTS.team]) assert.ok(!/שגיאה|תקלה|נכשל|השתבש|לא הצלחנו|error/i.test(t), t);
  noCodeAnywhere(h);
});

/* ── through the real Worker fetch(): the wiring, the switch and the sales flow ── */
let realFetch, waSent = [], other = [], snap = { events: { values: [] }, guests: { values: [] } };
const evRow = (token, phone, name, date, phone2 = '') => { const r = Array(50).fill(''); r[1] = token; r[2] = 'לקוח'; r[3] = phone; r[5] = 'חתונה'; r[6] = date; r[7] = 'כן'; r[34] = name; r[46] = phone2; return r; };
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://hook.test/status') return new Response(JSON.stringify(snap), { status: 200 });
    if (/\/messages$/.test(u)) { waSent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ messages: [{ id: 'wamid.' + waSent.length + Math.random() }] })); }
    other.push({ u, body: String((init && init.body) || '') });
    return new Response('{}', { status: 200 });
  };
});
after(() => { globalThis.fetch = realFetch; });
const wctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const wenv = (kv = {}, extra = {}) => ({ ADMIN_KEY: 'k', WA_VERIFY: 'vt', WA_PHONE_ID_CLIENT: 'C', WA_TOKEN_CLIENT: 't', WA_PHONE_ID: 'C', WA_TOKEN: 't', HOOK_STATUS: 'https://hook.test/status', SLACK_WEBHOOK: 'https://hooks.slack.test/x', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x', RATE: fakeKv(kv), ...extra });
const inbound = (from, text) => ({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'C' }, contacts: [{ profile: { name: 'דנה' } }], messages: [{ id: 'wamid.in' + Math.random(), from, type: 'text', text: { body: text }, timestamp: String(Math.floor(Date.now() / 1000)) }] } }] }] });
const hit = (e, from, text) => worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=vt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inbound(from, text)) }), e, wctx);
const ON = { 'cfg:app_code_reply': JSON.stringify({ value: 'on' }) };
const far = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
const textsTo = phone => waSent.filter(m => m.type === 'text' && m.to === phone).map(m => m.text.body);

test('webhook, switch off: the sentence gets no code and no reply from this feature, no state is written', async () => {
  waSent = []; other = []; snap = { events: { values: [evRow(T1, '0501110001', 'דנה ויואב', far)] }, guests: { values: [] } };
  const e = wenv();
  const pin = await pinFor(e, A);
  assert.equal((await hit(e, A, TRIGGER_TEXT)).status, 200);
  assert.ok(!waSent.some(m => JSON.stringify(m).includes(pin)), 'no code leaves');
  assert.ok(!waSent.some(m => m.type === 'text' && [TEXTS.team, TEXTS.notClient].includes(m.text.body)));
  assert.ok(![...e.RATE.m.keys()].some(k => /^acr(day|hour|pend):/.test(k)), 'no state');
});

test('webhook, switch on (stored value): the client gets the code once, to the sender; the sales flow does not start; the code is not in Slack or the journal', async () => {
  waSent = []; other = []; snap = { events: { values: [evRow(T1, '0501110001', 'דנה ויואב', far, '0501110002')] }, guests: { values: [] } };
  const e = wenv(ON, { SALES_FLOW: 'on' });
  const pin = await pinFor(e, A);
  assert.match(pin, /^\d{4}$/);
  assert.equal((await hit(e, A, TRIGGER_TEXT)).status, 200);
  assert.deepEqual(textsTo(A), [TEXTS.code(pin)], 'exactly one message, the code');
  assert.equal(waSent.length, 1, 'nothing to any other phone');
  assert.ok(!e.RATE.m.has('sf:' + A), 'the sales flow did not start');
  assert.ok(!other.some(o => o.body.includes(pin) || o.u.includes(pin)), 'the code is in no Slack / hook call');
  for (const [k, v] of e.RATE.m) if (/^evlog:/.test(k)) assert.ok(!v.includes(pin), 'the code is not in the journal: ' + k);
  const row = [...e.RATE.m].filter(([k]) => /^evlog:/.test(k)).map(([, v]) => JSON.parse(v)).find(r => /קוד לאפליקציה נשלח/.test(r.action));
  assert.ok(row, 'the journal row exists'); assert.equal(row.phone, '***0001'); assert.equal(row.token, T1.slice(0, 8));
  /* the partner phone gets the code of ITS phone */
  waSent = [];
  await hit(e, B, 'שלום, אני כבר לקוחה ואין לי קוד לאפליקציה');
  assert.deepEqual(textsTo(B), [TEXTS.code(await pinFor(e, B))]);
});

test('webhook, switch on: a stranger gets the site link and never a code; with the sales flow on, the flow does not start for the sentence', async () => {
  waSent = []; other = []; snap = { events: { values: [evRow(T1, '0501110001', 'דנה ויואב', far)] }, guests: { values: [] } };
  const e = wenv(ON, { SALES_FLOW: 'on' });
  await hit(e, STRANGER, TRIGGER_TEXT);
  assert.deepEqual(textsTo(STRANGER), [TEXTS.notClient]);
  assert.ok(!e.RATE.m.has('sf:' + STRANGER), 'the sales flow did not start');
  const pinOfClient = await pinFor(e, A);
  assert.ok(!waSent.some(m => JSON.stringify(m).includes(pinOfClient)), 'no code');
  /* a different sentence from the same stranger flows on as today: the sales flow takes it */
  await hit(e, '972509990001', 'חתונה 650');
  assert.ok(e.RATE.m.has('sf:972509990001'), 'any other message is untouched');
});

test('webhook, switch on: two events → list, then "2" from the same phone → the code; "2" from another phone → nothing from this feature', async () => {
  waSent = []; other = []; snap = { events: { values: [evRow(T1, '0501110001', 'דנה ויואב', far), evRow(T2, '0501110001', 'בר מצווה לאיתי', far)] }, guests: { values: [] } };
  const e = wenv(ON);
  const pin = await pinFor(e, A);
  await hit(e, A, TRIGGER_TEXT);
  assert.equal(textsTo(A).length, 1); assert.match(textsTo(A)[0], /1\. דנה ויואב/); assert.match(textsTo(A)[0], /2\. בר מצווה לאיתי/);
  assert.ok(!textsTo(A)[0].includes(pin));
  await hit(e, STRANGER, '2');
  assert.ok(!waSent.some(m => m.to === STRANGER && JSON.stringify(m).includes(pin)), 'another phone gets no code');
  assert.ok(e.RATE.m.has(PEND_PREFIX + A));
  await hit(e, A, '2');
  assert.equal(textsTo(A)[1], TEXTS.code(pin));
  assert.ok(!other.some(o => o.body.includes(pin)), 'the code is in no Slack / hook call');
});

test('webhook, switch on, Noa off (noa:off): the code still goes out; a blocked number or a person in the chat gets nothing', async () => {
  waSent = []; other = []; snap = { events: { values: [evRow(T1, '0501110001', 'דנה ויואב', far, '0501110002')] }, guests: { values: [] } };
  let e = wenv({ ...ON, 'noa:off': '2026-12-01T00:00:00Z' }, { SALES_FLOW: 'on' });
  await hit(e, A, TRIGGER_TEXT);
  assert.deepEqual(textsTo(A), [TEXTS.code(await pinFor(e, A))]);
  assert.ok(!e.RATE.m.has('sf:' + A));
  for (const k of ['human:' + A, 'aioff:' + A, 'optout:' + A, 'block:' + A]) {
    waSent = []; e = wenv({ ...ON, [k]: '1' });
    await hit(e, A, TRIGGER_TEXT);
    assert.deepEqual(textsTo(A), [], k + ': nothing automatic leaves');
    assert.ok(![...e.RATE.m.keys()].some(x => /^acr(day|hour|pend):/.test(x)), k);
  }
});

test('where the code is kept after a real send: only the records of the outbound message itself, never an acr / evlog / Slack value', async () => {
  waSent = []; other = []; snap = { events: { values: [evRow(T1, '0501110001', 'דנה ויואב', far)] }, guests: { values: [] } };
  const e = wenv(ON);
  const pin = await pinFor(e, A);
  await hit(e, A, TRIGGER_TEXT);
  const prefixes = [...new Set([...e.RATE.m].filter(([k, v]) => v.includes(TEXTS.code(pin).slice(0, 40)) || v.includes(': ' + pin)).map(([k]) => k.split(':')[0]))].sort();
  console.log('KV prefixes that hold the outbound code message: ' + prefixes.join(', '));
  for (const p of prefixes) assert.ok(!/^(acrday|acrhour|acrpend|evlog)$/.test(p), p);
});

/* 06/12: an account linked to Apple/Google gets the person path, never the PIN */
test('linked Apple/Google account → no PIN, team line + Slack', async () => {
  const m = await import('../app-code-reply.js');
  const kv = new Map(); const env = { RATE: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); } }, APP_CODE_REPLY: 'on', __cfg: { app_code_reply: 'on' } };
  kv.set('cfg:app_code_reply', 'on');
  const sent = [], slack = [];
  const deps = { send: async (p, t) => { sent.push(t); return { ok: true }; }, slack: async t => { slack.push(t); }, log: async () => {}, pin: async () => '4821', today: () => '2026-12-06', silenced: async () => false,
    events: async () => [{ token: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'דנה ואבי', date: '2027-01-20' }], linked: async () => true };
  const r = await m.appCodeInbound(env, { phone: '972501112233', text: m.TRIGGER_TEXT }, deps);
  assert.ok(r.handled);
  assert.ok(sent.length === 1 && !/4821/.test(sent[0]), 'no PIN sent');
  assert.ok(slack.length === 1 && !/4821/.test(slack[0]), 'Slack line without the PIN');
});
