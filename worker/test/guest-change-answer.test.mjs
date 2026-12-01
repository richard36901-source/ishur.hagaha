/* 01/12/2026 Richard (שליו רביבו at שוהם ושי): "מגיע" → "1" → shuttle question → "לא מגיע" was taken as "no shuttle",
   and a later "0" was only forwarded to the hosts. A changed answer or count must reach the record. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';

const N6673 = '1107514695777584';
const TOK = 'c1c5fcf5-0000-4000-8000-0000000000dd';
const PHONE = '972501114444';
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const tiers = JSON.stringify({ tier: 'TIER_250', numbers: [{ id: N6673, tier: 'TIER_250' }] });
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, { v: String(v) }]));
  return {
    m, peek: k => (m.has(k) ? m.get(k).v : null),
    get: async k => (m.has(k) ? m.get(k).v : null),
    put: async (k, v, o = {}) => { m.set(k, { v: String(v), meta: o.metadata }); },
    delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: m.get(name).meta })), list_complete: true }),
    getWithMetadata: async () => ({ value: null }),
  };
}
let realFetch, sent = [], sheetWrites = [];
function snapshot() {
  const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = 'לקוח'; ev[5] = 'חתונה'; ev[6] = '2099-01-01'; ev[7] = 'כן'; ev[34] = 'שוהם ושי';
  const g = Array(31).fill(''); g[28] = TOK; g[2] = 'G7'; g[3] = 'שליו'; g[4] = '0501114444'; g[15] = '';
  return { events: { values: [ev] }, guests: { values: [g] } };
}
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://hook.test/status') return new Response(JSON.stringify(snapshot()), { status: 200 });
    if (u === 'https://hook.test/events') { try { sheetWrites.push(JSON.parse(init.body)); } catch { sheetWrites.push(init.body); } return new Response('{}', { status: 200 }); }
    if (/graph\.facebook\.com\/v21\.0\/\d+\/messages$/.test(u)) { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ messages: [{ id: 'wamid.' + sent.length }] })); }
    return new Response('{}', { status: 200 });
  };
});
after(() => { globalThis.fetch = realFetch; });
const env0 = (store = {}) => ({ WA_PHONE_ID_GUESTS: N6673, WA_TOKEN_GUESTS: 't', WA_VERIFY: 'v', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events',
  RATE: kv({ 'wa:cap': tiers, [`gsend:${N6673}:${day}`]: '3', ...store }) });
let n = 0;
async function inbound(env, body) {
  const payload = { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: N6673 }, contacts: [{ wa_id: PHONE, profile: { name: 'שליו' } }],
    messages: [{ id: 'wamid.cg' + (++n), from: PHONE, type: 'text', text: { body } }] } }] }] };
  const r = await worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=v', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }), env, { waitUntil: () => {}, passThroughOnException: () => {} });
  assert.equal(r.status, 200);
}
const writesSince = i => JSON.stringify(sheetWrites.slice(i));
const shuttle = () => ({ ['evsettings:' + TOK]: JSON.stringify({ questions: { shuttle: { on: true, details: 'מבאר שבע' } } }) });

test('"לא מגיע" while the shuttle question is open is a no, not "no shuttle"', async () => {
  sent = []; sheetWrites = [];
  const env = env0(shuttle());
  await inbound(env, 'מגיע'); await inbound(env, '1');
  const i = sheetWrites.length;
  await inbound(env, 'לא מגיע');
  assert.match(writesSince(i), /לא מגיע/, 'the no reached the record: ' + writesSince(i));
});

test('a bare 0 after a yes is a no', async () => {
  sent = []; sheetWrites = [];
  const env = env0();
  await inbound(env, 'מגיע'); await inbound(env, '1');
  const i = sheetWrites.length;
  await inbound(env, '0');
  assert.match(writesSince(i), /לא מגיע/, writesSince(i));
});

test('a bare number later, with no open question, is the new count', async () => {
  sent = []; sheetWrites = [];
  const env = env0();
  await inbound(env, 'מגיע'); await inbound(env, '1');
  const i = sheetWrites.length;
  await inbound(env, '3');
  const w = writesSince(i);
  assert.match(w, /מגיע/, w); assert.match(w, /\b3\b/, w);
  assert.ok(sent.some(s => /נרשם, 3 מגיעים/.test((s.text && s.text.body) || (s.interactive && s.interactive.body && s.interactive.body.text) || '')), 'the guest was told');
});
