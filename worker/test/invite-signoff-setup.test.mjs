// node --test worker/test/invite-signoff-setup.test.mjs — the setup save itself, through the real Worker fetch()
// (Shalev 21/12, invite-signoff.js): a בריתה with a family name and the parents' names writes the hosts as "משפחת …"
// and submits the invitation with the sign-off to Meta once, marked auto. A wedding submits nothing. Invented names.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import * as C from '../consent.js';
import * as SO from '../invite-signoff.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, typeof v === 'string' ? v : String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
function r2() { const m = new Map(); return { m, put: async (k, v, o) => { m.set(k, { v: String(v), o }); }, get: async k => (m.has(k) ? { text: async () => m.get(k).v } : null), head: async k => (m.has(k) ? {} : null), delete: async k => { m.delete(k); } }; }
const TOK = 'abcdef12-1111-4222-8333-444444444444';
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + n * 864e5));
const heDate = s => String(s).slice(0, 10).split('-').reverse().join('.');
const evRow = () => { const r = Array(47).fill(''); r[1] = TOK; r[2] = 'דנה ישראלי'; r[3] = '0521234567'; r[5] = 'ברית'; r[6] = day(30); r[7] = 'כן'; return r; };
const HOUSE = 'שלום {{1}}! הוזמנתם ל{{2}} של {{3}}.\n\n📅 בתאריך {{4}}\n🕐 קבלת פנים בשעה {{5}}\n📍 {{6}}\n\nנשמח לדעת אם תגיעו:';
let realFetch, calls = [];
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async (url, o) => { const u = String(url); calls.push({ u, method: (o && o.method) || 'GET', body: o && o.body });
  if (u === 'https://hook.test/status') return new Response(JSON.stringify({ events: { values: [evRow()] }, guests: { values: [] }, leads: { values: [] } }));
  if (/graph\.facebook\.com\/.*message_templates\?name=hazmana_ishur_v2/.test(u)) return new Response(JSON.stringify({ data: [{ name: 'hazmana_ishur_v2', components: [{ type: 'BODY', text: HOUSE }] }] }));
  if (/graph\.facebook\.com\/.*\/message_templates$/.test(u) && o && o.method === 'POST') return new Response(JSON.stringify({ id: '777', status: 'PENDING', category: 'UTILITY' }));
  return new Response('{}'); }; });
after(() => { globalThis.fetch = realFetch; });
const env = () => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events', WA_TOKEN_GUESTS: 't', AUDIT_R2: r2(),
  RATE: kv({ ['token:' + TOK]: JSON.stringify({ phone: '972521234567', name: 'דנה ישראלי', clientId: 'c1' }), invitetmpl: 'hazmana_ishur_v2' }) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const HDR = { 'CF-Connecting-IP': '9.9.9.9', 'CF-IPCountry': 'IL', 'User-Agent': 'Mozilla/5.0 (iPhone) Test', Origin: 'https://ishur.io' };
const now = () => new Date().toISOString();
const tick = () => ({ ticked: true, sentence: C.sentenceOf('he', 'setup'), lang: 'he', page: 'https://ishur.io/upload.html?t=' + TOK, via: 'inline', screen: '390x844@3', opened: now(), opens: 1, end: now(), tick: now(), go: now() });
const setup = async (e, fields) => {
  const nonce = 'n' + Math.random(), ts = String(Date.now()); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${e.APP_KEY}|${nonce}|${ts}`));
  const fd = new FormData();
  const f = { event_type: 'event_setup', token: TOK, event_date: day(30), reception_time: '15:00', venue_name: 'אולם הדוגמה', venue_addr: 'הרחוב 1', venue_city: 'חיפה', style: 'happy', consent: JSON.stringify(tick()),
    app: 'x', nonce, stamp_ts: ts, sig: [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''), ...fields };
  for (const [k, v] of Object.entries(f)) fd.append(k, v);
  return worker.fetch(new Request('https://go.ishur.io/api/event', { method: 'POST', headers: HDR, body: fd }), e, ctx);
};
const metaPosts = () => calls.filter(c => /\/message_templates$/.test(c.u) && c.method === 'POST').map(c => JSON.parse(c.body));
const written = () => calls.filter(c => c.u === 'https://hook.test/events').map(c => JSON.parse(c.body));

test('a בריתה saved with a family name and the parents: hosts "משפחת …" to the sheet, one invitation with the sign-off to Meta, marked auto', async () => {
  calls = []; const e = env();
  const fields = { occasion: 'brita', occasion_label: 'בריתה', name1: 'ישראלי', name2: '', event_title: 'משפחת ישראלי', parents_hosts: 'דן ורות ישראלי' };
  const r = await setup(e, fields);
  assert.equal(r.status, 200, await r.clone().text());
  const w = written().at(-1);
  assert.deepEqual([w.event_title, w.occasion_label, w.name2], ['משפחת ישראלי', 'בריתה', undefined]);
  const posts = metaPosts();
  assert.equal(posts.length, 1, 'one template');
  const body = posts[0].components.find(c => c.type === 'BODY').text;
  assert.equal(body, `שלום! הוזמנתם לבריתה של משפחת ישראלי.\n\n📅 בתאריך ${heDate(day(30))}\n🕐 קבלת פנים בשעה 15:00\n📍 אולם הדוגמה הרחוב 1, חיפה\n\nנשמח לראותכם,\nדן ורות ישראלי\n\n${SO.CTA}`);
  assert.deepEqual(posts[0].components.find(c => c.type === 'BUTTONS').buttons.map(b => b.text), ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע']);
  const rec = JSON.parse(e.RATE.m.get('customtmpl:' + TOK));
  assert.deepEqual([rec.status, rec.auto, rec.parents, rec.id, rec.base], ['PENDING', true, 'דן ורות ישראלי', '777', 'hazmana_ishur_v2']);
  assert.ok(rec.sig.includes('בריתה|משפחת ישראלי|'));
  /* the same save again: nothing more goes to Meta */
  assert.equal((await setup(e, fields)).status, 200);
  assert.equal(metaPosts().length, 1);
});

test('a ברית without the parents, and a wedding with them, submit nothing', async () => {
  for (const fields of [{ occasion: 'brit', occasion_label: 'ברית', name1: 'ישראלי', event_title: 'משפחת ישראלי', parents_hosts: '' },
    { occasion: 'wedding', occasion_label: 'חתונה', name1: 'דנה', name2: 'יוסי', event_title: 'דנה ויוסי', parents_hosts: 'דן ורות ישראלי' }]) {
    calls = []; const e = env();
    assert.equal((await setup(e, fields)).status, 200);
    assert.equal(metaPosts().length, 0); assert.equal(e.RATE.m.has('customtmpl:' + TOK), false);
  }
});
