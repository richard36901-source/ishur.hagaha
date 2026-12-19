// node --test worker/test/leads-own.test.mjs — 19/12 Richard: "ממחר לא משתמשים במונדי … הכל עובד כמו שעבד עד עכשיו פשוט בלי מונדי".
// Pass condition: with LEADS_OWN="on", every path the leads screen, intake, payment, Noa and tried-reach use
// answers from our own copy, keeps its response keys, and makes ZERO requests to api.monday.com.
// monday is a fake here (used only for the one-time import, before the switch). Fake names only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { leadsBoardRoute, BOARD, MCOL, reconcileLeads, handleMondayWebhook } from '../leads-sync.js';
import { importFromMonday, fold, ownGql, nextWeek, leadToItem, patchFromColumns } from '../leads-own.js';
import { mondayUpsertLead, mondayMarkWon, mondayLeadNotes, mondayFindLead, mondayGql } from '../monday.js';
import { quickOutcome } from '../lead-quick.js';
import { handleLeadsMonday } from '../leads-monday.js';
import { writeBackMonday } from '../noa.js';
import { mondayCallbackColumns } from '../tried-reach.js';

function kv() {
  const m = new Map(), meta = new Map();
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) };
}

/* ── the fake monday board, used only by the import ── */
const STATUS = { 0: 'חדש', 1: 'סגר', 2: 'לא ענה', 3: 'לא רלוונטי', 4: 'שיחה חוזרת', 7: 'לחייג שבוע הבא' };
const OWNER = { 0: 'ריצארד', 1: 'נועה', 5: 'שלו' };
const settings = labels => JSON.stringify({ labels, labels_colors: Object.fromEntries(Object.keys(labels).map(k => [k, { color: '#00c875' }])) });
const ITEMS = [
  { id: '11111111111', name: 'דנה בדיקה', status: 'חדש', owner: 'שלו', phone: '050-111-2233', event: 'חתונה' },
  { id: '11111111112', name: 'יוסי ניסוי', status: 'לא ענה', owner: 'שלו', phone: '052-444-5566', event: 'בר מצווה', dial: true },
];
for (let i = 0; i < 20; i++) ITEMS.push({ id: String(11111112000 + i), name: 'ליד דמה ' + i, status: 'חדש', owner: 'שלו', phone: '054-000-' + String(1000 + i), event: 'אירוע' });
const col = (id, text, extra = {}) => ({ id, text, value: JSON.stringify(text), ...extra });
const gqlIt = it => ({ id: it.id, name: it.name, state: 'active', created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-10T08:00:00Z', group: { id: 'g', title: 'לידים' }, board: { id: BOARD },
  column_values: [col(MCOL.status, it.status, { label: it.status, index: Number(Object.keys(STATUS).find(k => STATUS[k] === it.status)) }), col(MCOL.owner, it.owner, { label: it.owner }),
    col(MCOL.phone, it.phone), col(MCOL.event, it.event), { id: MCOL.dial, text: it.dial ? 'v' : '', value: JSON.stringify(it.dial ? { checked: 'true' } : {}) }] });
async function fakeMonday(env, q, v) {
  if (/settings_str/.test(q)) {
    const want = (/columns\(ids:\[([^\]]*)\]/.exec(q) || [])[1] || '';
    const cols = [];
    if (want.includes(MCOL.status)) cols.push({ id: MCOL.status, revision: '9', settings_str: settings(STATUS) });
    if (want.includes(MCOL.owner)) cols.push({ id: MCOL.owner, revision: '9', settings_str: settings(OWNER) });
    return { boards: [{ columns: cols }] };
  }
  if (/items_page/.test(q)) return { boards: [{ items_page: { cursor: null, items: ITEMS.map(gqlIt) } }] };
  if (/items\(ids/.test(q) && /updates/.test(q)) return { items: (v.i || []).map(id => ({ id, updates: id === '11111111111' ? [{ id: '900', text_body: 'שלו · התקשרתי, תחזור מחר', body: '', created_at: '2026-12-15T10:00:00Z', creator: { name: 'שלו' }, replies: [] }] : [] })) };
  throw new Error('fake monday: unexpected ' + q.slice(0, 60));
}

let env, mondayHits = 0, realFetch;
const NOW = Date.now() - 60000;   // the real clock: the intake helpers stamp with Date.now()
before(async () => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (u, init) => { if (String(u).includes('monday.com')) { mondayHits++; throw new Error('monday must not be called'); } return realFetch(u, init); };
  env = { RATE: kv(), MONDAY_API_TOKEN: 'test', MONDAY_WEBHOOK_SECRET: 'k', ADMIN_KEY: 'adm' };
  const r = await importFromMonday(env, { gql: fakeMonday, reconcile: reconcileLeads, now: NOW });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.items, ITEMS.length);
  assert.equal(r.updates, 1);
  assert.deepEqual(r.labeldefs, { status: 6, owner: 3 });
  env.LEADS_OWN = 'on';
  mondayHits = 0;
});
after(() => { globalThis.fetch = realFetch; });

test('the import keeps every item with no expiry, and its update thread', async () => {
  const keys = [...env.RATE.m.keys()].filter(k => k.startsWith('mlb:i:'));
  assert.equal(keys.length, ITEMS.length);
  assert.match(env.RATE.m.get('mlu:11111111111'), /תחזור מחר/);
});

test('board, changes and one lead: same keys, from our copy, monday=ok', async () => {
  const b = await leadsBoardRoute(env, { b: 'board', q: () => '', store: null, now: NOW + 1000 });
  assert.equal(b.status, 200);
  for (const k of ['ok', 'monday', 'items', 'cursor', 'synced_at', 'statuses', 'owners', 'colors']) assert.ok(k in b.body, k);
  assert.equal(b.body.monday, 'ok');
  assert.equal(b.body.items.length, ITEMS.length);
  const c = await leadsBoardRoute(env, { b: 'changes', q: k => (k === 'since' ? String(NOW + 500) : ''), store: null, now: NOW + 2000 });
  assert.equal(c.status, 200); assert.ok('items' in c.body && 'deleted' in c.body);
  const one = await leadsBoardRoute(env, { b: 'm11111111111', q: () => '', store: null, now: NOW + 3000 });
  assert.equal(one.status, 200); assert.equal(one.body.lead.name, 'דנה בדיקה');
});

test('a screen edit: status + note saved here, note in the thread, conflict still detected', async () => {
  const r = await leadsBoardRoute(env, { b: 'm11111111111', isPost: true, body: { fields: { status: 'סגר', note: 'נסגר בטלפון' } }, store: null, who: 'שלו', now: NOW + 4000 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const k of ['ok', 'lead', 'rev', 'saved_at']) assert.ok(k in r.body, k);
  assert.equal(r.body.lead.status, 'סגר');
  assert.match(env.RATE.m.get('mlu:11111111111'), /נסגר בטלפון/);
  const bad = await leadsBoardRoute(env, { b: 'm11111111111', isPost: true, body: { fields: { status: 'לא ענה' }, base: { status: 'חדש' } }, store: null, now: NOW + 5000 });
  assert.equal(bad.status, 409);
});

test('monday automation kept: "לחייג שבוע הבא" sets the call date seven days ahead', async () => {
  const r = await leadsBoardRoute(env, { b: 'm11111112000', isPost: true, body: { fields: { status: 'לחייג שבוע הבא' } }, store: null, now: NOW + 6000 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.lead.next, nextWeek(NOW + 6000));
});

test('quick outcome and its undo, in our thread', async () => {
  const r = await quickOutcome(env, 'm11111111112', { outcome: 'לא ענה' }, { gql: mondayGql, who: 'שלו', now: NOW + 7000 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(env.RATE.m.get('mlu:11111111112'), /לא ענה/);
  const u = await quickOutcome(env, 'm11111111112', { undo: r.body.uid }, { gql: mondayGql, now: NOW + 8000 });
  assert.equal(u.status, 200);
  assert.doesNotMatch(env.RATE.m.get('mlu:11111111112'), /לא ענה/);
});

const call = async b => {
  const d = { isAdmin: (e, k) => k === 'adm', okJson: o => o, deny: (s, why) => ({ denied: s, why }), gql: mondayGql, findLead: mondayFindLead, onLeadCreated: async () => { call.created = (call.created || 0) + 1; } };
  return handleLeadsMonday({ json: async () => ({ admin_key: 'adm', ...b }) }, env, '*', d);
};
test('the screen side reads: update thread, counts, a manual lead, labels with a rename', async () => {
  const t = await call({ updates_of: '11111111111' });
  assert.equal(t.ok, true); assert.ok(t.updates.length >= 1);
  const n = await call({ update_counts: 1, fresh: true });
  assert.equal(n.ok, true); assert.ok(n.counts);
  const c = await call({ create_lead: { name: 'רותם דמה', phone: '0509998877', event: 'ברית' } });
  assert.equal(c.ok, true); assert.match(c.id, /^\d{15}$/); assert.equal(call.created, 1);
  const g = await call({ labels: 'get' });
  assert.equal(g.ok, true); assert.equal(g.labels.length, 6);
  const list = g.labels.map(l => ({ id: l.id, label: l.label === 'לא ענה' ? 'לא ענה (1)' : l.label, color: Object.keys(g.palette)[g.labels.indexOf(l)] }));
  const s = await call({ labels: 'save', list, revision: g.revision });
  assert.equal(s.ok, true, JSON.stringify(s));
  const b = await leadsBoardRoute(env, { b: 'board', q: () => '', store: null, now: NOW + 9000 });
  assert.ok(b.body.statuses.includes('לא ענה (1)'));
});

test('intake, payment and notes: create by phone, match by phone, close, read notes', async () => {
  const a = await mondayUpsertLead(env, '972501112233', { name: 'דנה בדיקה', types: ['lead'], guests: '250' });
  assert.equal(a.ok, true); assert.equal(a.created, false); assert.equal(a.id, '11111111111');
  const b = await mondayUpsertLead(env, '972533334444', { name: 'עמית חדש', types: ['lead_partial'], source: 'fb', page: 'ishur.io' });
  assert.equal(b.ok, true); assert.equal(b.created, true);
  const f = await mondayFindLead(env, '0533334444'); assert.equal(f.found, true); assert.equal(f.id, b.id);
  const w = await mondayMarkWon(env, '972533334444', 'שילם ₪590'); assert.equal(w.ok, true);
  const one = await leadsBoardRoute(env, { b: 'm' + b.id, q: () => '', store: null, now: NOW + 10000 });
  assert.equal(one.body.lead.status, 'סגר'); assert.match(one.body.lead.notes, /שילם/);
  const notes = await mondayLeadNotes(env, '972501112233'); assert.equal(notes.found, true); assert.ok(notes.updates.length >= 1);
});

test('Noa write-back and the tried-reach callback write to our copy', async () => {
  const r = await writeBackMonday(env, '972524445566', { outcome: 'שיחה חוזרת', callback_date: '2026-12-24', line: 'ביקש מחר', item_id: '11111111112' }, { force: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  const cb = mondayCallbackColumns({ start: '2026-12-22T09:30:00Z' });
  await mondayGql(env, 'mutation($b:ID!,$i:ID!,$v:JSON!){ change_multiple_column_values(board_id:$b,item_id:$i,column_values:$v){ id updated_at } }', { b: BOARD, i: '11111111112', v: JSON.stringify(cb) });
  const one = await leadsBoardRoute(env, { b: 'm11111111112', q: () => '', store: null, now: NOW + 11000 });
  assert.equal(one.body.lead.status, 'שיחה חוזרת');
  assert.equal(one.body.lead.next, '2026-12-22T11:30');
});

test('anything unknown or for another board is refused, never sent', async () => {
  await assert.rejects(() => mondayGql(env, 'mutation($b:ID!,$n:String!){ create_item(board_id:$b,item_name:$n){ id } }', { b: '18433947622', n: 'x' }), /monday-off/);
  await assert.rejects(() => mondayGql(env, 'query{ users{ name } }', {}), /monday-off/);
  const res = await handleMondayWebhook({ method: 'POST', headers: new Headers(), json: async () => ({ event: { boardId: BOARD, pulseId: 11111111111 } }) }, env, new URL('https://x/?k=k'));
  assert.equal((await res.json()).ignored, 'own');
});

test('fold rebuilds the snapshot from our keys; the round trip of column values holds', async () => {
  const r = await fold(env, NOW + 12000);
  assert.equal(r.ok, true); assert.equal(r.count, ITEMS.length + 2);
  const l = { item_id: '1', name: 'א', status: 'חדש', owner: 'שלו', phone: '972501234567', phone_text: '050-123-4567', next: '2026-12-22T11:30', dial: true, notes: 'x' };
  const p = patchFromColumns(Object.fromEntries(leadToItem(l).column_values.filter(c => [MCOL.next, MCOL.dial].includes(c.id)).map(c => [c.id, JSON.parse(c.value)])), { status: [], owner: [] }, l);
  assert.equal(p.next, l.next); assert.equal(p.dial, true);
});

test('ZERO requests reached api.monday.com in own mode', () => { assert.equal(mondayHits, 0); });

/* every query our modules send for the leads board (copied from crm.js, dial.js, noa.js, leads-sync.js, index.js), answered in own mode */
test('the query sweep: every leads-board query shape gets an answer, none refused', async () => {
  const ids = `["${MCOL.phone}","${MCOL.status}","${MCOL.owner}","${MCOL.notes}","${MCOL.guests}"]`;
  const before = [...env.RATE.m.keys()].filter(k => k.startsWith('mlb:refused:')).length;
  const Q = [
    [`query($b:[ID!]){ boards(ids:$b){ items_page(limit:100){ cursor items{ id name created_at column_values(ids:${ids}){ id text } } } } }`, { b: [BOARD] }, r => r.boards[0].items_page.items.length > 20],
    [`query($i:[ID!]){ items(ids:$i){ column_values(ids:["${MCOL.notes}"]){ id text } } }`, { i: ['11111111111'] }, r => r.items.length === 1],
    [`mutation($b:ID!,$i:ID!,$v:JSON!){ change_multiple_column_values(board_id:$b,item_id:$i,column_values:$v){ id } }`, { b: BOARD, i: '11111111111', v: JSON.stringify({ [MCOL.notes]: { text: 'הערה מה-CRM' } }) }, r => r.change_multiple_column_values.id === '11111111111'],
    [`query($i:[ID!]){ items(ids:$i){ id name column_values(ids:["${MCOL.phone}"]){ id text value } } }`, { i: ['11111111112'] }, r => /052/.test(r.items[0].column_values.find(c => c.id === MCOL.phone).text)],
    [`query($b:[ID!]){ boards(ids:$b){ items_page(limit:100, query_params:{rules:[{column_id:"status", compare_value:[2]}]}){ cursor items{ id name column_values(ids:["status"]){ id text value ... on StatusValue{ index label } } } } } }`, { b: [BOARD] }, r => r.boards[0].items_page.items.every(i => i.column_values[0].label === 'לא ענה')],
    [`query($i:[ID!]){ items(ids:$i){ id column_values(ids:["status","boolean_mm945ymc"]){ id text value ... on StatusValue{ index label } } } }`, { i: ['11111111112'] }, r => r.items[0].column_values.find(c => c.id === 'status').index != null],
    [`query($b:ID!,$c:String!,$v:[String]!){ items_page_by_column_values(board_id:$b,limit:1,columns:[{column_id:$c,column_values:$v}]){ items{ id name } } }`, { b: BOARD, c: MCOL.phone, v: ['0524445566'] }, r => r.items_page_by_column_values.items[0].id === '11111111112'],
    [`query($b:[ID!]){ boards(ids:$b){ items_page(limit:100){ cursor items{ id name column_values(ids:["status","phone_mm7g3mjv","color_mm7g6y7g","long_text_mm7gh65j"]){ id text } updates(limit:30){ text_body created_at } } } } }`, { b: ['18432553641'] }, r => r.boards[0].items_page.items.some(i => i.updates && i.updates.length)],
  ];
  for (const [q, v, ok] of Q) { const r = await mondayGql(env, q, v); assert.ok(ok(r), q.slice(0, 70)); }
  const afterN = [...env.RATE.m.keys()].filter(k => k.startsWith('mlb:refused:')).length;
  assert.equal(afterN - before, 0);
});

test('the "נועה תחייג" tick: set from our screen in own mode only', async () => {
  const r = await leadsBoardRoute(env, { b: 'm11111112001', isPost: true, body: { fields: { dial: true } }, store: null, now: Date.now() });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.lead.dial, true);
  const { validateEdit } = await import('../leads-sync.js');
  assert.deepEqual(validateEdit({ dial: true }), { error: 'field-not-editable', field: 'dial' });   /* with monday it stays monday-only */
});
