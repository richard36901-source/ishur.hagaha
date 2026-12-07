// node --test worker/test/lead-quick.test.mjs — 07/12 quick outcomes on a lead (lead-quick.js): one monday update, no status change, nothing sent.
// monday and Meta are fakes; Date.now is pinned so the lead hours are known.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { MCOL, BOARD } from '../leads-sync.js';
import { NA_LIMIT } from '../lead-quick.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
const SETTINGS = { [MCOL.status]: { labels: { 0: 'חדש', 1: 'סגר', 2: 'לא ענה', 3: 'לא רלוונטי', 4: 'שיחה חוזרת', 5: 'נשלח פרטים' } }, [MCOL.owner]: { labels: { 0: 'ריצארד', 1: 'נועה', 5: 'שלו' } }, [MCOL.ad]: { labels: [] } };
let M, calls, realFetch, UPD = 0;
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
    if (u === 'https://api.monday.com/v2' && /create_update/.test(body)) return new Response(JSON.stringify({ data: { create_update: { id: 'U' + (++UPD) } } }));
    if (u === 'https://api.monday.com/v2' && /delete_update/.test(body)) return new Response(JSON.stringify({ data: { delete_update: { id: 'x' } } }));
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

const mq = re => calls.filter(c => c.u === 'https://api.monday.com/v2' && re.test(c.body));
const statusWrites = () => mq(/change_multiple_column_values/).filter(c => JSON.stringify(JSON.parse(c.body).variables).includes(MCOL.status));
const wa = () => calls.filter(c => /graph\.facebook\.com/.test(c.u));

test('a quick outcome: exactly one monday update, no status change, nothing sent; a bad outcome is refused', async () => {
  const e = env(); await board(e); calls = [];
  let r = await post(e, '/api/crm/leads/m101/quick', { outcome: 'ממתינה' }); let j = await r.json();
  assert.equal(j.ok, true); assert.equal(mq(/create_update/).length, 1); assert.equal(mq(/change_multiple_column_values/).length, 0); assert.equal(wa().length, 0);
  assert.match(JSON.parse(mq(/create_update/)[0].body).variables.b, /ממתינה/); assert.equal(j.na, 0, '"ממתינה" is not counted');
  r = await post(e, '/api/crm/leads/m101/quick', { outcome: 'לא ענה' }); j = await r.json(); assert.equal(j.na, 1); assert.equal(j.moved, false);
  assert.equal((await post(e, '/api/crm/leads/m101/quick', { outcome: 'ענה' })).status, 400);
  assert.equal((await post(e, '/api/crm/leads/m101/quick', { outcome: 'לא ענה' }, 'bad')).status, 403);
  assert.equal(statusWrites().length, 0); assert.equal(wa().length, 0);
});

test('undo deletes that update and takes it off the count', async () => {
  const e = env(); await board(e); calls = [];
  const j = await (await post(e, '/api/crm/leads/m101/quick', { outcome: 'לא ענה' })).json();
  const u = await (await post(e, '/api/crm/leads/m101/quick', { undo: j.uid })).json();
  assert.equal(u.undone, true); assert.equal(u.na, 0); assert.equal(mq(/delete_update/).length, 1);
  assert.equal(JSON.parse(mq(/delete_update/)[0].body).variables.u, JSON.parse(JSON.stringify('U' + UPD)));
  assert.equal((await post(e, '/api/crm/leads/m101/quick', { undo: j.uid })).status, 404, 'once');
});

test(`the ${NA_LIMIT}th "לא ענה" moves the status once; the next ones do not write it again`, async () => {
  const e = env(); await board(e); calls = [];
  for (let i = 1; i < NA_LIMIT; i++) { const j = await (await post(e, '/api/crm/leads/m101/quick', { outcome: 'לא ענה' })).json(); assert.equal(j.moved, false); }
  assert.equal(statusWrites().length, 0);
  let j = await (await post(e, '/api/crm/leads/m101/quick', { outcome: 'לא ענה' })).json();
  assert.equal(j.na, NA_LIMIT); assert.equal(j.moved, true); assert.equal(statusWrites().length, 1);
  assert.equal(M.items.get('101').cols[MCOL.status], 'לא ענה');
  assert.ok(mq(/create_update/).some(c => /עבר אוטומטית ללא ענה אחרי 10 ניסיונות/.test(c.body)));
  j = await (await post(e, '/api/crm/leads/m101/quick', { outcome: 'לא ענה' })).json(); assert.equal(j.moved, false); assert.equal(statusWrites().length, 1);
  assert.equal(wa().length, 0);
  assert.equal((await (await get(e, '/api/crm/leads/m101/quick')).json()).na, NA_LIMIT + 1);
});
