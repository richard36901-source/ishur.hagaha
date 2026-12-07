// node --test worker/test/lead-quote.test.mjs — 07/12 the quote / agreement popup of a lead (lead-quote.js + crm.js sendLead).
// monday and Meta are fakes; Date.now is pinned so the lead hours are known.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { MCOL, BOARD } from '../leads-sync.js';
import { parseImage, QUOTE_SEED } from '../lead-quote.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
const SETTINGS = { [MCOL.status]: { labels: { 0: 'חדש', 1: 'סגר', 2: 'לא ענה', 3: 'לא רלוונטי', 4: 'שיחה חוזרת', 5: 'נשלח פרטים' } }, [MCOL.owner]: { labels: { 0: 'ריצארד', 1: 'נועה', 5: 'שלו' } }, [MCOL.ad]: { labels: [] } };
let M, calls, realFetch;
function item(id, name, o = {}) {
  return { id: String(id), name, state: 'active', created_at: '2026-11-10T08:00:00Z', updated_at: '2026-11-16T08:00:00Z', group: { id: 'topics', title: 'פעילים' }, board: { id: BOARD },
    cols: { [MCOL.status]: o.status ?? 'חדש', [MCOL.owner]: 'שלו', [MCOL.phone]: o.phone ?? '050-123-4567', [MCOL.guests]: '200', [MCOL.event]: 'חתונה', [MCOL.package]: '', [MCOL.source]: 'fb / paid', [MCOL.price]: '', [MCOL.dial]: '', [MCOL.ad]: '', [MCOL.notes]: o.notes ?? '', [MCOL.next]: '', [MCOL.updates]: '' } };
}
const gqlItem = it => ({ id: it.id, name: it.name, state: it.state, created_at: it.created_at, updated_at: it.updated_at, group: it.group, board: it.board,
  column_values: Object.entries(it.cols).map(([id, text]) => ({ id, text, value: JSON.stringify(text), ...(id === MCOL.status || id === MCOL.owner ? { label: text, index: 0 } : {}) })) });
function mondayAnswer(q, v) {
  if (/create_webhook|create_item|create_column|delete_item|archive_item/.test(q)) throw new Error('never: ' + q.slice(0, 60));
  if (/change_multiple_column_values/.test(q)) {
    const it = M.items.get(String(v.i)); const cv = JSON.parse(v.v);
    for (const [c, val] of Object.entries(cv)) it.cols[c] = val == null ? '' : typeof val === 'string' ? val : val.label ?? val.date ?? val.text ?? '';
    it.updated_at = new Date(Date.parse(it.updated_at) + 1000).toISOString().replace('.000Z', 'Z');
    return { data: { change_multiple_column_values: { id: it.id, updated_at: it.updated_at } } };
  }
  if (/settings_str/.test(q)) return { data: { boards: [{ columns: Object.entries(SETTINGS).map(([id, s]) => ({ id, settings_str: JSON.stringify(s) })) }] } };
  if (/items_page/.test(q)) return { data: { boards: [{ items_page: { cursor: null, items: [...M.items.values()].map(gqlItem) } }] } };
  if (/items\(ids/.test(q)) return { data: { items: (v.i || []).map(i => M.items.get(String(i))).filter(Boolean).map(gqlItem) } };
  return { data: {} };
}
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), body = init.body ? String(init.body) : '';
    calls.push({ u, body });
    if (/graph\.facebook\.com\/.*\/media$/.test(u)) return new Response(JSON.stringify({ id: '777' }));
    if (/graph\.facebook\.com\/.*\/messages$/.test(u)) return new Response(JSON.stringify({ messages: [{ id: 'wamid.X' }] }));
    if (u === 'https://api.monday.com/v2') { const { query, variables } = JSON.parse(body); return new Response(JSON.stringify(mondayAnswer(query, variables || {}))); }
    return new Response('{}');
  };
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { calls = []; M = { items: new Map([item(101, 'דנה לוי'), item(103, 'מיכל', { phone: '' })].map(i => [i.id, i])) }; });
const env = () => ({ ADMIN_KEY: 'k', MONDAY_API_TOKEN: 'tok', MONDAY_WEBHOOK_SECRET: 'whsecret', WA_TOKEN: 'wt', WA_PHONE_ID_CLIENT: 'PID', RATE: kv() });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const get = (e, p) => worker.fetch(new Request('https://go.ishur.io' + p, { headers: { 'X-Admin-Key': 'k' } }), e, ctx);
const post = (e, p, b, key = 'k') => worker.fetch(new Request('https://go.ishur.io' + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key, ...b }) }), e, ctx);
const mutations = () => calls.filter(c => c.u === 'https://api.monday.com/v2' && /change_multiple_column_values/.test(c.body)).map(c => JSON.parse(c.body));
const board = async e => (await get(e, '/api/crm/leads/board')).json();
/* Sunday 07/12/2026 12:00 Israel = 10:00Z; 21:00 Israel = 19:00Z; Saturday 12/12 12:00 Israel */
const SUN_NOON = Date.parse('2026-12-07T10:00:00Z'), SUN_NIGHT = Date.parse('2026-12-07T19:00:00Z'), SAT = Date.parse('2026-12-12T10:00:00Z');
let realNow; const at = t => { Date.now = () => t; };
before(() => { realNow = Date.now; }); after(() => { Date.now = realNow; });
const sends = () => calls.filter(c => /graph\.facebook\.com\/.*\/messages$/.test(c.u)).map(c => JSON.parse(c.body));
const PNG = 'data:image/png;base64,' + Buffer.from('\x89PNG fake').toString('base64');
const openWindow = async (e, t) => e.RATE.put('conv:972501234567', JSON.stringify({ last_in_ts: t - 3600e3, last_dir: 'in' }));

test('quote texts: only the hostesses text is seeded, the other four are empty; save needs a known key', async () => {
  const e = env(); let r = await post(e, '/api/lead-quote', { texts: 'get' }); const j = await r.json();
  assert.equal(j.texts.hostesses, QUOTE_SEED.hostesses); assert.match(j.texts.hostesses, /סה״כ: 1990 ש״ח$/);
  for (const k of ['basic', 'pro', 'premium', 'all']) assert.equal(j.texts[k], '', k);
  assert.equal(j.agreement, '', 'no agreement wording is invented');
  assert.equal((await post(e, '/api/lead-quote', { texts: 'get' }, 'bad')).status, 403);
  assert.equal((await post(e, '/api/lead-quote', { texts: 'save', key: 'gold', text: 'x' })).status, 400);
  await post(e, '/api/lead-quote', { texts: 'save', key: 'basic', text: 'בסיס 500' });
  assert.equal((await (await post(e, '/api/lead-quote', { texts: 'get' })).json()).texts.basic, 'בסיס 500');
  assert.equal(sends().length, 0);
});

test('quote send: nothing before the explicit confirm; empty text refused; image optional; logged as a lead update', async () => {
  at(SUN_NOON); const e = env(); await board(e); await openWindow(e, SUN_NOON); calls = [];
  let r = await post(e, '/api/crm/leads/m101/send', { text: ' ', lead_hours: true, quote_kind: 'hostesses' }); assert.equal(r.status, 400); assert.equal((await r.json()).error, 'empty-text');
  r = await post(e, '/api/crm/leads/m101/send', { text: 'הצעה', lead_hours: true, quote_kind: 'hostesses', image: 'data:text/html;base64,PGI+' }); assert.equal(r.status, 400);
  r = await post(e, '/api/crm/leads/m101/send', { text: 'הצעה', lead_hours: true, quote_kind: 'hostesses' }); let j = await r.json();
  assert.equal(j.confirm_required, true); assert.equal(sends().length, 0, 'a preview sends nothing');
  r = await post(e, '/api/crm/leads/m101/send', { text: 'הצעה', lead_hours: true, quote_kind: 'hostesses', confirm: true }); j = await r.json();
  assert.equal(j.sent, true, JSON.stringify(j)); let s = sends(); assert.equal(s.length, 1); assert.equal(s[0].type, 'text'); assert.equal(s[0].to, '972501234567');
  calls = [];
  r = await post(e, '/api/crm/leads/m101/send', { text: 'הצעה עם תמונה', lead_hours: true, quote_kind: 'hostesses', image: PNG, confirm: true }); j = await r.json();
  assert.equal(j.sent, true, JSON.stringify(j)); s = sends(); assert.equal(s.length, 1); assert.equal(s[0].type, 'image'); assert.equal(s[0].image.id, '777'); assert.equal(s[0].image.caption, 'הצעה עם תמונה');
  const one = await (await get(e, '/api/crm/leads/m101')).json();
  assert.ok(JSON.stringify(one).includes('הצעת מחיר נשלחה בוואטסאפ: דיילות'), 'a lead update was written');
});

test('quote send: the lead hours gate (night, Shabbat) and the 24h window block it; an item that is not a lead is refused', async () => {
  const e = env(); at(SUN_NOON); await board(e);
  for (const t of [SUN_NIGHT, SAT]) { at(t); await openWindow(e, t); calls = [];
    const j = await (await post(e, '/api/crm/leads/m101/send', { text: 'הצעה', lead_hours: true, quote_kind: 'all', confirm: true })).json();
    assert.equal(j.error, 'lead-hours'); assert.equal(sends().length, 0); }
  at(SUN_NOON); await e.RATE.delete('conv:972501234567'); calls = [];
  let j = await (await post(e, '/api/crm/leads/m101/send', { text: 'הצעה', lead_hours: true, quote_kind: 'all', confirm: true })).json();
  assert.equal(j.error, 'needs_template'); assert.equal(sends().length, 0);
  let r = await post(e, '/api/crm/leads/m999/send', { text: 'הצעה', lead_hours: true, confirm: true }); assert.equal(r.status, 404);
  r = await post(e, '/api/crm/leads/m103/send', { text: 'הצעה', lead_hours: true, confirm: true }); assert.equal(r.status, 404);
  assert.equal(sends().length, 0);
});

test('pure: an attachment is a png/jpeg/webp image or a pdf, at most 4 MB', () => {
  assert.equal(parseImage(PNG).mime, 'image/png'); assert.equal(parseImage('data:application/pdf;base64,JVBERg==').mime, 'application/pdf');
  assert.equal(parseImage('data:image/svg+xml;base64,PHN2Zz4=').error, 'bad-image');
});
