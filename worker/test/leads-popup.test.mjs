// node --test worker/test/leads-popup.test.mjs — 05/12 the leads screen's updates window (crm.js callLog, the offer and the
// send on a board row m<itemId>, the lead send hours). monday is a fake in this file; every other outgoing request is answered
// with {} and counted, so nothing here can message or call anyone.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { MCOL, BOARD } from '../leads-sync.js';
import { callNoteOf, leadSendOpen, CALL_OUTCOMES } from '../crm.js';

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
    if (u === 'https://api.monday.com/v2') { const { query, variables } = JSON.parse(body); return new Response(JSON.stringify(mondayAnswer(query, variables || {}))); }
    return new Response('{}');
  };
});
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { calls = []; M = { items: new Map([item(101, 'דנה לוי'), item(103, 'מיכל', { phone: '' })].map(i => [i.id, i])) }; });
const env = () => ({ ADMIN_KEY: 'k', MONDAY_API_TOKEN: 'tok', MONDAY_WEBHOOK_SECRET: 'whsecret', RATE: kv() });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const get = (e, p) => worker.fetch(new Request('https://go.ishur.io' + p, { headers: { 'X-Admin-Key': 'k' } }), e, ctx);
const post = (e, p, b, key = 'k') => worker.fetch(new Request('https://go.ishur.io' + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key, ...b }) }), e, ctx);
const mutations = () => calls.filter(c => c.u === 'https://api.monday.com/v2' && /change_multiple_column_values/.test(c.body)).map(c => JSON.parse(c.body));
const outside = () => calls.filter(c => !/api\.monday\.com/.test(c.u));
const board = async e => (await get(e, '/api/crm/leads/board')).json();

test('the call note (pure): the outcome, the words and the event facts make one line; unknown outcomes and empty facts are left out', () => {
  const a = callNoteOf({ outcome: 'ענה', note: '  רוצה הצעה  ', facts: { event: 'חתונה', guests: '300', records: 150, event_date: '2027-03-04' } });
  assert.equal(a.text, 'שיחה: ענה · רוצה הצעה · אירוע: חתונה · מוזמנים: 300 · רשומות: 150 · תאריך האירוע: 04.03.2027');
  assert.deepEqual(a.facts, { event: 'חתונה', guests: 300, records: 150, event_date: '2027-03-04' });
  const b = callNoteOf({ outcome: 'מכרתי הכל', note: '', facts: { guests: 'הרבה', event_date: '4/3' } });
  assert.deepEqual([b.text, b.outcome, b.facts], ['', '', {}]);
  assert.equal(callNoteOf({ outcome: 'לא ענה' }).text, 'שיחה: לא ענה'); assert.ok(CALL_OUTCOMES.includes('לא ענה'));
  assert.equal(callNoteOf(null).text, '');
});

test('lead send hours (pure): 10:00–20:00 Israel, never Friday 14:00 → Sunday morning', () => {
  const at = s => Date.parse(s);   /* winter time: Israel = UTC+2 */
  assert.equal(leadSendOpen(at('2026-12-09T10:00:00Z')), true, 'Wednesday 12:00');
  assert.equal(leadSendOpen(at('2026-12-09T07:30:00Z')), false, 'Wednesday 09:30');
  assert.equal(leadSendOpen(at('2026-12-09T18:30:00Z')), false, 'Wednesday 20:30');
  assert.equal(leadSendOpen(at('2026-12-11T11:00:00Z')), true, 'Friday 13:00');
  assert.equal(leadSendOpen(at('2026-12-11T13:00:00Z')), false, 'Friday 15:00');
  assert.equal(leadSendOpen(at('2026-12-12T10:00:00Z')), false, 'Shabbat noon');
  assert.equal(leadSendOpen(at('2026-12-12T17:30:00Z')), false, 'Motzei Shabbat 19:30');
  assert.equal(leadSendOpen(at('2026-12-13T08:30:00Z')), true, 'Sunday 10:30');
});

test('POST /api/crm/leads/m<id>/call-log: one save writes the status, the next call and the note to monday in ONE mutation, with the name of who wrote on our timeline', async () => {
  const e = env(); await board(e); calls = [];
  const r = await post(e, '/api/crm/leads/m101/call-log', { outcome: 'ענה', note: 'רוצה הצעה לחתונה', status: 'שיחה חוזרת', next: '2026-12-08', base: { status: 'חדש', next: '' }, facts: { guests: 320, records: 160 }, call: true });
  const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.ok, true);
  assert.deepEqual([j.lead.status, j.lead.next], ['שיחה חוזרת', '2026-12-08']); assert.deepEqual(j.facts, { guests: 320, records: 160 }); assert.equal(j.reach, null);
  const mu = mutations(); assert.equal(mu.length, 1, 'one request to monday');
  const cols = JSON.parse(mu[0].variables.v);
  assert.deepEqual(Object.keys(cols).sort(), [MCOL.status, MCOL.next, MCOL.notes].sort());
  assert.match(cols[MCOL.notes].text, /שיחה: ענה · רוצה הצעה לחתונה · מוזמנים: 320 · רשומות: 160$/);
  assert.equal(outside().length, 0, 'no message and no call left the machine');
  const det = await (await get(e, '/api/crm/leads/m101')).json();
  assert.equal(det.notes.length, 1); assert.equal(det.notes[0].author, 'admin'); assert.match(det.notes[0].text, /^שיחה: ענה/);
  assert.ok(det.activities.some(a => a.kind === 'call' && a.text === 'שיחה: ענה' && a.meta.who === 'admin'), 'the call is on the history');
  assert.deepEqual(det.facts, { guests: 320, records: 160 });
  /* a second save keeps the earlier facts and adds the new one */
  const j2 = await (await post(e, '/api/crm/leads/m101/call-log', { note: 'ביקשה דיילות', facts: { event: 'חינה' } })).json();
  assert.deepEqual(j2.facts, { guests: 320, records: 160, event: 'חינה' });
});

test('call-log refusals: nothing to save, a wrong key, a GET, a status monday does not have, and a field changed in monday meanwhile (409, nothing written)', async () => {
  const e = env(); await board(e); calls = [];
  let r = await post(e, '/api/crm/leads/m101/call-log', { outcome: 'משהו', note: '  ' }); assert.equal(r.status, 400); assert.equal((await r.json()).error, 'nothing-to-update');
  r = await post(e, '/api/crm/leads/m101/call-log', { note: 'x' }, 'bad'); assert.equal(r.status, 403);
  r = await get(e, '/api/crm/leads/m101/call-log'); assert.equal(r.status, 405);
  r = await post(e, '/api/crm/leads/m101/call-log', { status: 'won' }); assert.equal(r.status, 400);
  M.items.get('101').cols[MCOL.status] = 'סגר';   /* somebody moved it in monday; the screen still shows חדש */
  r = await post(e, '/api/crm/leads/m101/call-log', { outcome: 'לא ענה', status: 'לא ענה', base: { status: 'חדש' }, reach: true });
  const j = await r.json();
  assert.equal(r.status, 409); assert.equal(j.error, 'conflict'); assert.equal(j.lead.status, 'סגר');
  assert.equal(mutations().length, 0); assert.equal(outside().length, 0, 'a refused save sends no "ניסינו להשיג"');
});

test('the offer and the send on a board row: m<id> is resolved to our lead of the same phone; an item without a phone is refused; a send is never made without the 24h window', async () => {
  const e = env(); await board(e); calls = [];
  let r = await post(e, '/api/crm/leads/m103/quote', { plan: 'basic', records: 100 }); assert.equal(r.status, 404); assert.equal((await r.json()).error, 'no-phone');
  r = await post(e, '/api/crm/leads/m999/send', { text: 'שלום' }); assert.equal(r.status, 404);
  r = await get(e, '/api/crm/leads/m101/quote'); assert.equal(r.status, 405);
  r = await post(e, '/api/crm/leads/m101/quote', { plan: 'basic', records: 100, occasion: 'wedding' });
  const q = await r.json();
  assert.notEqual(q.error, 'not-found', 'the board row reaches the offer'); assert.notEqual(q.error, 'unknown-crm-route');
  const own = await (await get(e, '/api/crm/leads/L972501234567')).json();
  assert.equal(own.ok, true); assert.equal(own.lead.phone, '972501234567'); assert.equal(own.lead.name, 'דנה לוי');
  calls = [];
  r = await post(e, '/api/crm/leads/m101/send', { text: 'היי, זו ההצעה', lead_hours: true, confirm: true });
  const s = await r.json();
  assert.equal(s.ok, false); assert.ok(['lead-hours', 'needs_template'].includes(s.error), s.error);
  assert.equal(calls.filter(c => /graph\.facebook\.com/.test(c.u)).length, 0, 'nothing was sent');
});

test('a call note makes NO lead record: the fixed fields are kept beside the board row and come back with the lead; a long note never cuts them', async () => {
  const e = env(); const b = await board(e); const l = b.items.find(x => x.id === 'm101'); calls = [];
  let r = await post(e, '/api/crm/leads/m101/call-log', { outcome: 'ענה', note: 'רוצה הצעה', base: l.rev, call: true, facts: { event: 'חתונה', guests: 300, records: 150 } });
  assert.equal(r.status, 200); assert.deepEqual((await r.json()).facts, { event: 'חתונה', guests: 300, records: 150 });
  r = await get(e, '/api/crm/leads/L972501234567'); assert.equal((await r.json()).ok, false, 'no lead record was made by a call note');
  const one = await (await get(e, '/api/crm/leads/m101')).json();
  assert.deepEqual(one.facts, { event: 'חתונה', guests: 300, records: 150 });
  assert.ok(one.activities.some(a => a.kind === 'call'), 'the call is on the timeline without a record');
  const long = callNoteOf({ outcome: 'מספר שגוי', note: 'א'.repeat(900), facts: { event: 'ב'.repeat(40), guests: 9999, records: 9999, event_date: '2027-03-04' } });
  assert.ok(long.text.length <= 600, String(long.text.length)); assert.ok(long.text.endsWith('תאריך האירוע: 04.03.2027'));
});

test('the board owns the status: an offer on a row that monday holds as "סגר" makes our record closed, never "חדש"', async () => {
  const e = env(); M.items.set('105', item(105, 'רון', { status: 'סגר', phone: '052-111-2233' })); await board(e); calls = [];
  await post(e, '/api/crm/leads/m105/quote', { plan: 'basic', records: 100, occasion: 'wedding' });
  const own = await (await get(e, '/api/crm/leads/L972521112233')).json();
  assert.equal(own.lead.status, 'closed');
  assert.equal(mutations().length, 0, 'nothing was written to monday');
});

test('05/12 the recommended package and with/without calls are fixed fields of a call; what was sent in an offer is written by the send itself', async () => {
  const { offerSentNote, callFactsOf, REC_PKGS } = await import('../crm.js');
  const a = callNoteOf({ outcome: 'ענה', note: 'x', facts: { pkg: 'פרמיום', calls: 'עם שיחות' } });
  assert.equal(a.text, 'שיחה: ענה · x · חבילה שהומלצה: פרמיום · שיחות: עם שיחות'); assert.deepEqual(a.facts, { pkg: 'פרמיום', calls: 'עם שיחות' });
  assert.deepEqual(callNoteOf({ note: 'x', facts: { pkg: 'זהב', calls: 'אולי' } }).facts, {}, 'only our own packages and the two answers');
  assert.deepEqual(REC_PKGS, ['בסיס', 'פרמיום', 'הכל כלול']);
  const e = env(); await e.RATE.put('leadfacts:101', JSON.stringify({ event: 'חתונה' }));
  const quote = { url: 'https://pay.example/abc', sum: 990, description: '300 רשומות בסיס', plan: 'basic', lines: [{ key: 'pkg', label: '300 רשומות בסיס' }, { key: 'calls', label: 'שיחות AI למתלבטים' }] };
  await offerSentNote(e, 'm101', { quote }, 'היי דנה\nhttps://pay.example/abc', 'שלו', Date.parse('2026-12-06T10:00:00Z'));
  let f = await callFactsOf(e, 'm101');
  assert.deepEqual([f.event, f.pkg, f.calls, f.offer.sum, f.offer.description, f.offer.who, f.offer.at], ['חתונה', 'בסיס', 'עם שיחות', 990, '300 רשומות בסיס', 'שלו', '2026-12-06T10:00:00.000Z']);
  assert.ok(f.offer.text.includes('https://pay.example/abc'));
  await offerSentNote(e, 'm101', { quote: { ...quote, lines: [quote.lines[0]] } }, 'הודעה בלי הקישור', 'שלו');
  f = await callFactsOf(e, 'm101');
  assert.equal(f.offer.sum, undefined, 'a text without the pay link is kept as text only'); assert.equal(f.pkg, 'בסיס', 'and the package stays');
  const one = await (async () => { await board(e); return (await get(e, '/api/crm/leads/m101')).json(); })();
  assert.equal(one.facts.offer.text, 'הודעה בלי הקישור');
});
