// node --test worker/test/inbox-meta-time.test.mjs — 28/11 Richard: "שהכל יהיה מדוייק לפי שעות וסדר כרונולוגי".
// An inbound message and a phone-app echo are logged at Meta's own msg.timestamp, not at the webhook's arrival,
// so a late or batched delivery still lands in order in the thread and in the conversation list.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { msgTime, freeLogTs, chaseStopReason, PHONE_APP_WHO, MSG_TS_PAST_MS } from '../inbound.js';

function kv() {
  const m = new Map(), md = new Map();
  return { m, md, get: async k => m.has(k) ? m.get(k) : null, getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: md.get(k) || null }),
    put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) md.set(k, o.metadata); else md.delete(k); }, delete: async k => { m.delete(k); md.delete(k); },
    list: async ({ prefix = '', cursor, limit = 1000 } = {}) => { const all = [...m.keys()].filter(k => k.startsWith(prefix)).sort(); const s = Number(cursor) || 0; const keys = all.slice(s, s + limit).map(name => ({ name, ...(md.has(name) ? { metadata: md.get(name) } : {}) })); const done = s + limit >= all.length; return { keys, list_complete: done, ...(done ? {} : { cursor: String(s + limit) }) }; } };
}
let realFetch;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async () => new Response('{}', { status: 200 }); });
after(() => { globalThis.fetch = realFetch; });

const A = '972500000101', B = '972500000202', C = '972500000303', D = '972500000404', OURS = '972559504499';
function env() { return { ADMIN_KEY: 'k', WA_VERIFY: 'tok-client', SWR_OFF: '1', ADMIN_PHONES: [A, B, C, D].join(','), RATE: kv() }; }
async function call(e, req) {
  const pending = [];
  const ctx = { waitUntil: p => { if (p && p.catch) pending.push(p.catch(() => {})); }, passThroughOnException: () => {} };
  const r = await worker.fetch(req, e, ctx);
  await Promise.all(pending);
  return r;
}
const inbound = (from, id, sec, text) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'pid-client' }, contacts: [], messages: [{ from, id, timestamp: sec == null ? undefined : String(sec), type: 'text', text: { body: text } }] } }] }] });
const echo = (to, id, sec, text) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'smb_message_echoes', value: { metadata: { phone_number_id: 'pid-client' }, message_echoes: [{ from: OURS, to, id, timestamp: String(sec), type: 'text', text: { body: text } }] } }] }] });
const hook = (e, body) => call(e, new Request('https://go.ishur.io/api/wa-webhook?t=tok-client', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
const inbox = async (e, body = {}) => (await call(e, new Request('https://go.ishur.io/api/inbox', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k', ...body }) }))).json();
const logKeys = (e, phone) => [...e.RATE.m.keys()].filter(k => k.startsWith('log:' + phone + ':'));
const secAgo = s => Math.floor(Date.now() / 1000) - s;

test('msgTime: Meta seconds → ms with a stable sub-second offset; fallback for missing / far future / older than 7 days', () => {
  const now = Date.parse('2026-11-28T12:00:00Z'), sec = now / 1000 - 600;
  const t = msgTime({ id: 'wamid.X1', timestamp: String(sec) }, now);
  assert.ok(t >= sec * 1000 && t < sec * 1000 + 250, 'an inbound sits in the first quarter of Meta\'s second: ' + t);
  const te = msgTime({ id: 'wamid.X1', timestamp: String(sec) }, now, { echo: true });
  assert.ok(te >= sec * 1000 + 500 && te < sec * 1000 + 1000, 'an echo sits in the second half: ' + te);
  for (let i = 0; i < 200; i++) assert.ok(msgTime({ id: 'wamid.E' + i, timestamp: String(sec) }, now, { echo: true }) > msgTime({ id: 'wamid.I' + i, timestamp: String(sec) }, now), 'same second: echo after inbound, whatever the ids');
  assert.ok(msgTime({ id: 'wamid.X1', timestamp: String(sec) }, sec * 1000 + 10) <= sec * 1000 + 10, 'an inbound is never later than now');
  assert.equal(msgTime({ id: 'wamid.X1', timestamp: String(sec) }, now + 5000), t, 'same message, same time (a Meta retry lands on the same key)');
  assert.notEqual(msgTime({ id: 'wamid.X2', timestamp: String(sec) }, now), t, 'two messages in one second get different keys');
  assert.equal(msgTime({ id: 'a' }, now), now, 'no timestamp → arrival time');
  assert.equal(msgTime({ id: 'a', timestamp: 'abc' }, now), now, 'unreadable → arrival time');
  assert.equal(msgTime({ id: 'a', timestamp: String(now / 1000 + 3600) }, now), now, 'an hour ahead → arrival time');
  assert.equal(msgTime({ id: 'a', timestamp: String((now - MSG_TS_PAST_MS) / 1000 - 60) }, now), now, 'older than 7 days → arrival time');
  assert.equal(msgTime({ id: 'wamid.X1', timestamp: String(now / 1000 + 60) }, now), now, 'ahead of our clock (skew) → arrival time, never after our own reply');
  assert.equal(msgTime(null, now), now);
});

test('inbound and phone-app echo are logged at Meta\'s time, not at arrival; echo shows the neutral label', async () => {
  const e = env();
  const sIn = secAgo(1800), sEcho = secAgo(1700);
  await hook(e, inbound(A, 'wamid.IN1', sIn, 'שלום, יש לכם תאריך פנוי?'));
  await hook(e, echo(A, 'wamid.EC1', sEcho, 'כן, בשמחה'));
  const keys = logKeys(e, A).sort();
  assert.equal(keys.length, 2, keys.join(','));
  const ts = keys.map(k => Number(k.split(':').pop()));
  assert.ok(ts[0] >= sIn * 1000 && ts[0] < sIn * 1000 + 250, 'inbound at Meta\'s second');
  assert.ok(ts[1] >= sEcho * 1000 && ts[1] < sEcho * 1000 + 1000, 'echo at Meta\'s second');
  const vIn = JSON.parse(e.RATE.m.get(keys[0])), vEcho = JSON.parse(e.RATE.m.get(keys[1]));
  assert.equal(vIn.dir, 'in'); assert.equal(vEcho.dir, 'out');
  assert.equal(Date.parse(vIn.at), ts[0], 'the record\'s own at agrees with its key');
  assert.equal(Date.parse(vEcho.at), ts[1]);
  assert.equal(vEcho.who, PHONE_APP_WHO); assert.equal(PHONE_APP_WHO, 'מהטלפון (וואטסאפ)');
  assert.ok(vEcho.phone_app);
  const conv = JSON.parse(e.RATE.m.get('conv:' + A));
  assert.equal(conv.last_ts, ts[1]); assert.equal(conv.last_in_ts, ts[0]);
});

test('out-of-order arrival: the later message delivered first still reads back in Meta\'s order, list sorted by message time', async () => {
  const e = env();
  const s1 = secAgo(900), s2 = secAgo(840), s3 = secAgo(600);
  /* B's newest message arrives first, then A's, then B's older one (a delayed batch) */
  await hook(e, inbound(B, 'wamid.B2', s2, 'שנייה'));
  await hook(e, inbound(A, 'wamid.A3', s3, 'אחרונה'));
  await hook(e, inbound(B, 'wamid.B1', s1, 'ראשונה'));
  const t = await inbox(e, { phone: B });
  assert.deepEqual(t.messages.map(m => m.text), ['ראשונה', 'שנייה'], 'thread oldest first by Meta time');
  assert.ok(t.messages[0].ts < t.messages[1].ts);
  const convB = JSON.parse(e.RATE.m.get('conv:' + B));
  assert.equal(convB.last_text, 'שנייה', 'a late older message does not become the conversation\'s last');
  assert.ok(convB.last_ts >= s2 * 1000 && convB.last_ts < s2 * 1000 + 1000);
  const l = await inbox(e);
  assert.deepEqual(l.conversations.map(c => c.phone), [A, B], 'A wrote last (by Meta time) so it is first, though B\'s message arrived later');
  /* a phone-app echo for B that arrives now but was typed before B's second message */
  await hook(e, echo(B, 'wamid.BE', s1 + 20, 'תשובה מהטלפון'));
  const t2 = await inbox(e, { phone: B });
  assert.deepEqual(t2.messages.map(m => m.text), ['ראשונה', 'תשובה מהטלפון', 'שנייה']);
});

test('fallback: no timestamp or an absurd one is logged at arrival time', async () => {
  const e = env();
  const t0 = Date.now();
  await hook(e, inbound(A, 'wamid.N1', null, 'בלי זמן'));
  await hook(e, inbound(B, 'wamid.N2', Math.floor(t0 / 1000) + 86400, 'מהעתיד'));
  await hook(e, inbound(C, 'wamid.N3', Math.floor(t0 / 1000) - 30 * 86400, 'מלפני חודש'));
  const t1 = Date.now();
  const ts = [A, B, C].flatMap(p => logKeys(e, p)).map(k => Number(k.split(':').pop()));
  assert.equal(ts.length, 3);
  for (const x of ts) assert.ok(x >= t0 && x <= t1, 'arrival time: ' + x);
});

test('dedupe still holds: the same wamid twice is one entry; an echo of our own send is not logged again', async () => {
  const e = env();
  const s = secAgo(300);
  await hook(e, inbound(A, 'wamid.D1', s, 'פעם אחת'));
  await hook(e, inbound(A, 'wamid.D1', s, 'פעם אחת'));
  assert.equal(logKeys(e, A).length, 1);
  e.RATE.m.set('wamid:wamid.OURS', JSON.stringify({ phone: B }));
  await hook(e, echo(B, 'wamid.OURS', s, 'נשלח מהמערכת'));
  assert.equal(logKeys(e, B).length, 0, 'our own send echoed back is skipped');
  await hook(e, echo(B, 'wamid.E2', s, 'מהטלפון'));
  await hook(e, echo(B, 'wamid.E2', s, 'מהטלפון'));
  assert.equal(logKeys(e, B).length, 1, 'a retried echo lands on the same key');
});

test('the app\'s away message (echo delivered BEFORE its inbound, same Meta second) shows after the inbound', async () => {
  const e = env();
  const s = secAgo(120);
  await hook(e, echo(D, 'wamid.AWAY', s, 'היי 🙂 הגעתם לאישורי הגעה, נחזור אליכם בהקדם'));
  await hook(e, inbound(D, 'wamid.HI', s, 'היי, רציתי לשאול על מחיר'));
  const t = await inbox(e, { phone: D });
  assert.deepEqual(t.messages.map(m => m.dir), ['in', 'out'], t.messages.map(m => m.ts + ' ' + m.text).join(' | '));
  assert.equal(t.messages[1].who, 'הודעה אוטומטית (אפליקציית וואטסאפ)');
});

test('two messages that land on one key are both kept (a burst of photos in one second)', async () => {
  const e = env();
  const s = secAgo(60);
  const t0 = msgTime({ id: 'wamid.P1', timestamp: String(s) });
  /* another message already sits on the key this one would take */
  e.RATE.m.set('log:' + A + ':' + t0, JSON.stringify({ dir: 'in', text: 'תמונה קודמת', wid: 'wamid.OTHER' }));
  await hook(e, inbound(A, 'wamid.P1', s, 'תמונה'));
  const keys = logKeys(e, A).sort();
  assert.equal(keys.length, 2, keys.join(','));
  assert.equal(JSON.parse(e.RATE.m.get(keys[0])).text, 'תמונה קודמת', 'the earlier one is not overwritten');
  assert.equal(JSON.parse(e.RATE.m.get(keys[1])).text, 'תמונה');
  assert.equal(await freeLogTs(e, A, t0, 'wamid.OTHER'), t0, 'the same message keeps its own key');
});

test('lead chase: a WhatsApp-first lead whose webhook arrived late is still settled, not chased', () => {
  const now = Date.now();
  /* the message was sent 20 minutes before the lead record was stamped (late delivery) */
  const rec = { at: new Date(now).toISOString(), types: ['whatsapp_in'], page: 'whatsapp' };
  const conv = { last_in_ts: now - 20 * 60e3, last_dir: 'in', last_ts: now - 20 * 60e3 };
  assert.equal(chaseStopReason({ rec, conv, human: null }), 'whatsapp-first');
  /* a form lead who then answered on WhatsApp after the form */
  assert.equal(chaseStopReason({ rec: { at: new Date(now - 3600e3).toISOString(), types: ['form'] }, conv: { last_in_ts: now - 30 * 60e3 } }), 'answered');
});
