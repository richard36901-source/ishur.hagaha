// node --test worker/test/inbox-scope.test.mjs — 06/12/2026 (Richard): a rep without the inbox page still reads the WhatsApp
// conversation of ANY lead inside the lead card, and only of leads. The lock is on the server: every request below goes
// session → authGate → the real route (worker.fetch), never a hand-set x-ishur-user.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { createSession } from '../auth.js';
import { inboxScope, isLeadPhone, leadsView, NOT_OPEN } from '../inbox-scope.js';
import { swrReset } from '../swr.js';

const J = JSON.stringify, OWNER = 'richardtomskiy@gmail.com', MANAGER = 'shalevdrix3@gmail.com', REP = 'dana@x.co', REP_HID = 'maya@x.co', INBOXER = 'noy@x.co';
const LEAD = '972521111111', CLIENT = '972522222222', GUEST = '972523333333', MEDIA = '8800112233';
function kv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, meta,
    get: async k => (m.has(k) ? m.get(k) : null),
    put: async (k, v, o = {}) => { m.set(k, String(v)); if (o.metadata) meta.set(k, o.metadata); },
    delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(name => ({ name, metadata: meta.get(name) })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) };
}
const realFetch = globalThis.fetch; let outside = 0;
globalThis.fetch = async () => { outside++; return new Response('{}', { status: 502 }); };   /* nothing leaves the test: Meta is never asked */
test.after(() => { globalThis.fetch = realFetch; });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const user = (email, pages, extra = {}) => ['user:' + email, J({ email, name: email.split('@')[0], role: 'staff', pages, layers: [], active: true, ...extra })];
async function world() {
  swrReset();   /* the kept copy of the inbox list lives in the module: every test starts without one */
  const e = { ADMIN_KEY: 'k', RATE: kv(Object.fromEntries([
    user(OWNER, 'all', { role: 'owner', layers: 'all' }), user(MANAGER, 'all', { layers: 'all' }),   /* the two seed users, as ensureSeed writes them */
    user(REP, ['sales']), user(REP_HID, ['sales', 'sends'], { hide: ['inbox.html'] }), user(INBOXER, ['sales', 'sends']),
    ['mlb:snap', J({ started: 1, at: 1, labels: {}, items: { 101: { id: 'm101', item_id: '101', name: 'ליד לדוגמה', phone: LEAD, status: 'חדש' } } })],
    ['log:' + LEAD + ':1000', J({ dir: 'in', type: 'text', ch: 'client', text: 'שלום, רציתי פרטים' })],
    ['log:' + LEAD + ':2000', J({ dir: 'in', type: 'image', ch: 'client', text: '', media_id: MEDIA })],
    ['log:' + LEAD + ':3000', J({ dir: 'in', type: 'text', ch: 'guests', text: 'מגיעים 2' })],
    ['log:' + CLIENT + ':1000', J({ dir: 'in', type: 'text', ch: 'client', text: 'לקוח כותב' })],
    ['log:' + GUEST + ':1000', J({ dir: 'in', type: 'text', ch: 'guests', text: 'אורח כותב' })],
    ['conv:' + LEAD, J({ phone: LEAD, msgs: 3, last_ts: 3000, last_dir: 'in', ch: ['client'], last_in_line: 'client', last_in_kind: 'client', last_in_ts: Date.now() })],
    ['conv:' + CLIENT, J({ phone: CLIENT, msgs: 1, last_ts: 1000, last_dir: 'in', ch: ['client'] })],
    ['conv:' + GUEST, J({ phone: GUEST, msgs: 1, last_ts: 1000, last_dir: 'in', ch: ['guests'], last_in_line: 'guests', last_in_kind: 'guests' })],
  ])) };
  const tok = {}; for (const who of [OWNER, MANAGER, REP, REP_HID, INBOXER]) tok[who] = await createSession(e, who);
  const post = async (who, path, body = {}) => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, body: J(who ? { ...body, session: tok[who] } : { ...body, admin_key: 'k' }) }), e, ctx); let j = null; try { j = await r.clone().json(); } catch {} return { s: r.status, j }; };
  const get = async (who, path) => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { headers: { 'x-ishur-session': tok[who], Origin: 'https://ishur.io' } }), e, ctx); let j = null; try { j = await r.clone().json(); } catch {} return { s: r.status, j }; };
  return { e, post, get };
}
const refused = r => r.s === 403 && r.j && r.j.ok === false && r.j.error === NOT_OPEN;

test('who is held to leads only: a person without the page "sends", or with the inbox tab switched off; never the owner, the manager, the bare key', async () => {
  const { e } = await world();
  const as = who => inboxScope(new Request('https://x/', { headers: who ? { 'x-ishur-user': who } : {} }), e);
  assert.equal(await as(''), 'full', 'the shared key, a script, a cron');
  assert.equal(await as(OWNER), 'full'); assert.equal(await as(MANAGER), 'full'); assert.equal(await as(INBOXER), 'full', 'holds the inbox page');
  assert.equal(await as(REP), 'leads'); assert.equal(await as(REP_HID), 'leads', 'the inbox tab was switched off for her');
  assert.equal(await as('stranger@x.co'), 'leads', 'an unknown person never gets more');
  assert.equal(await isLeadPhone(e, LEAD), true); assert.equal(await isLeadPhone(e, CLIENT), false); assert.equal(await isLeadPhone(e, GUEST), false); assert.equal(await isLeadPhone(e, ''), false);
});

test('rep without the inbox page + a lead phone: the conversation is read, its 4499 line only', async () => {
  const { post } = await world();
  for (const who of [REP, REP_HID]) {
    const r = await post(who, '/api/inbox', { phone: LEAD });
    assert.equal(r.s, 200); assert.equal(r.j.ok, true); assert.equal(r.j.phone, LEAD); assert.equal(r.j.scope, 'leads');
    assert.deepEqual(r.j.messages.map(m => m.text), ['שלום, רציתי פרטים', ''], 'the message on the guests line is not handed to her');
  }
  const viaLocal = await post(REP, '/api/inbox', { phone: '0' + LEAD.slice(3) });
  assert.equal(viaLocal.s, 200, 'the same phone written 05x…');
});

test('rep without the inbox page + a phone that is not a lead: refused, whatever she puts in the request', async () => {
  const { post } = await world();
  for (const p of [CLIENT, GUEST, '972529999999']) {
    const r = await post(REP, '/api/inbox', { phone: p });
    assert.ok(refused(r), 'thread of ' + p); assert.equal(r.j.messages, undefined);
    assert.ok(refused(await post(REP, '/api/inbox/state', { phone: p })), 'state of ' + p);
    assert.ok(refused(await post(REP, '/api/inbox/templates', { phone: p })), 'templates of ' + p);
    assert.ok(refused(await post(REP, '/api/inbox/send', { phone: p, kind: 'text', text: 'היי' })), 'send to ' + p);
    assert.ok(refused(await post(REP, '/api/human', { phone: p, ai: false })), 'Noa switch of ' + p);
  }
  assert.ok(refused(await post(REP, '/api/inbox', { phone: CLIENT, scope: 'full', only: 0, channel: 'client' })));
});

test('rep without the inbox page: no list of conversations, no search, by no road', async () => {
  const { e, post, get } = await world();
  for (const body of [{}, { channel: 'client' }, { channel: 'guests' }, { q: 'לקוח' }, { phone: '' }, { phone: 'abc' }]) {
    const r = await post(REP, '/api/inbox', body);
    assert.ok(refused(r), J(body)); assert.equal(r.j.conversations, undefined);
  }
  /* the list the owner just loaded is kept for speed (swr.js): that copy is not handed to her either */
  assert.equal((await post(OWNER, '/api/inbox', {})).s, 200); assert.equal((await post(OWNER, '/api/inbox', { channel: 'client' })).s, 200);
  assert.ok(refused(await post(REP, '/api/inbox', {})), 'after the owner warmed the copy'); assert.ok(refused(await post(REP, '/api/inbox', { channel: 'client' })));
  /* the batch route asks the inner call as the same person */
  const home = await post(REP, '/api/admin/home', { calls: [{ p: '/api/inbox', m: 'POST', b: {} }, { p: '/api/inbox', m: 'POST', b: { phone: CLIENT } }, { p: '/api/inbox', m: 'POST', b: { phone: LEAD } }, { p: '/api/ops/inbox', m: 'GET' }] });
  assert.equal(home.s, 200); assert.deepEqual(home.j.results.map(x => x.s), [403, 403, 200, 403]);
  assert.ok(!J(home.j).includes('לקוח כותב') && !J(home.j).includes('אורח כותב'));
  /* the ops copies of the inbox */
  for (const p of ['/api/ops/inbox', '/api/ops/thread?phone=' + CLIENT, '/api/ops/thread?phone=' + LEAD, '/api/ops/messages']) assert.ok(refused(await get(REP, p)), p);
  assert.equal([...e.RATE.m.keys()].filter(k => k.startsWith('human:') || k.startsWith('aioff:')).length, 0);
});

test('rep without the inbox page: in the lead conversation she gets the composer state; a file only when it belongs to that conversation', async () => {
  const { post } = await world();
  const st = await post(REP, '/api/inbox/state', { phone: LEAD });
  assert.equal(st.s, 200); assert.equal(st.j.ok, true); assert.equal(st.j.line.channel, 'client'); assert.equal(st.j.who.email, REP);
  const sent = await post(REP, '/api/inbox/send', { phone: LEAD, kind: 'text', text: 'היי, מדברת דנה' });
  assert.ok(!refused(sent), 'a reply to a lead on the 4499 line passes the rule (the send itself is stubbed here: nothing leaves the test)');
  assert.equal((await post(REP, '/api/inbox/templates', { phone: LEAD })).s, 200);
  assert.ok(refused(await post(REP, '/api/media-dl', { id: MEDIA })), 'no phone');
  assert.ok(refused(await post(REP, '/api/media-dl', { id: MEDIA, phone: CLIENT })), 'a client phone');
  assert.ok(refused(await post(REP, '/api/media-dl', { id: '7700112233', phone: LEAD })), 'a file that is not in the lead conversation');
  assert.ok(refused(await post(REP, '/api/media-dl', { id: MEDIA, phone: LEAD, ch: 'guests' })), 'the guests line');
  const ok = await post(REP, '/api/media-dl', { id: MEDIA, phone: LEAD });
  assert.ok(!refused(ok), 'her own lead file passes the rule (the download itself needs Meta)');
});

test('a lead whose last message came on the guests line: read stays, a reply is refused (never the guests number)', async () => {
  const { e, post } = await world();
  e.RATE.m.set('conv:' + LEAD, J({ phone: LEAD, msgs: 3, last_ts: 3000, last_dir: 'in', ch: ['client', 'guests'], last_in_line: 'guests', last_in_kind: 'guests' }));
  assert.equal((await post(REP, '/api/inbox', { phone: LEAD })).s, 200);
  assert.ok(refused(await post(REP, '/api/inbox/send', { phone: LEAD, kind: 'text', text: 'היי' })));
});

test('owner, manager, a person with the inbox page and the bare key: unchanged (list, any thread, the guests line too)', async () => {
  const { post, get } = await world();
  for (const who of [OWNER, MANAGER, INBOXER, '']) {
    const list = await post(who, '/api/inbox', {});
    assert.equal(list.s, 200, (who || 'key') + ' ' + J(list.j)); assert.deepEqual(list.j.conversations.map(c => c.phone).sort(), [LEAD, CLIENT, GUEST].sort()); assert.equal(list.j.scope, undefined);
    for (const p of [LEAD, CLIENT, GUEST]) { const t = await post(who, '/api/inbox', { phone: p }); assert.equal(t.s, 200); assert.equal(t.j.scope, undefined); assert.equal(t.j.messages.length, p === LEAD ? 3 : 1, 'every line of the thread'); }
    const st = await post(who, '/api/inbox/state', { phone: CLIENT }); assert.equal(st.s, 200); assert.equal(st.j.ok, true);
    const h = await post(who, '/api/human', { phone: CLIENT }); assert.equal(h.s, 200);
  }
  const ops = await get(OWNER, '/api/ops/inbox'); assert.notEqual(ops.s, 403);
  const home = await post(MANAGER, '/api/admin/home', { calls: [{ p: '/api/inbox', m: 'POST', b: {} }] });
  assert.equal(home.j.results[0].s, 200);
});

test('leadsView keeps the 4499 line only and marks the answer', () => {
  const v = leadsView({ ok: true, messages: [{ ch: 'client', text: 'a' }, { ch: 'guests', text: 'b' }, { text: 'c' }] });
  assert.deepEqual(v.messages.map(m => m.text), ['a'], 'a row that names no line is not shown either'); assert.equal(v.scope, 'leads'); assert.equal(leadsView(null), null);
});

test('a session the gate does not swap is still the same person: the key in an upload form, a JSON body sent as text/plain, the batch route', async () => {
  const { e, post } = await world();
  const rep = (await post(REP, '/api/auth/me', {})).j.user.email; assert.equal(rep, REP);
  const tokOf = async who => { const k = [...e.RATE.m.entries()].find(([n, v]) => n.startsWith('usess:') && JSON.parse(v).email === who)[0]; return 'us.' + k.slice(6); };
  const tok = await tokOf(REP), otok = await tokOf(OWNER);
  const form = (t, phone) => { const f = new FormData(); f.append('admin_key', t); f.append('phone', phone); f.append('file', new File([new Uint8Array(2048)], 'a.pdf', { type: 'application/pdf' })); return f; };
  const up = async (t, phone, inHeader) => { const r = await worker.fetch(new Request('https://go.ishur.io/api/inbox/media', { method: 'POST', headers: inHeader ? { 'x-admin-key': t } : {}, body: form(inHeader ? '' : t, phone) }), e, ctx); return { s: r.status, j: await r.json().catch(() => null) }; };
  assert.ok(refused(await up(tok, CLIENT, false)), 'upload to a client, key in the form'); assert.ok(refused(await up(tok, CLIENT, true)), 'upload to a client, key in the header');
  assert.ok(refused(await up(tok, GUEST, false)));
  assert.ok(!refused(await up(tok, LEAD, false)), 'upload into a lead conversation passes the rule'); assert.ok(!refused(await up(otok, CLIENT, false)), 'the owner is not held');
  const plain = async (t, path, body) => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: J({ ...body, admin_key: t }) }), e, ctx); return { s: r.status, j: await r.json().catch(() => null) }; };
  for (const path of ['/api/inbox/state', '/api/inbox/templates', '/api/inbox/send']) assert.ok(refused(await plain(tok, path, { phone: CLIENT, kind: 'text', text: 'x' })), path + ' as text/plain');
  assert.equal((await plain(tok, '/api/inbox/state', { phone: LEAD })).s, 200); assert.equal((await plain(otok, '/api/inbox/state', { phone: CLIENT })).s, 200);
  assert.notEqual((await plain(tok, '/api/inbox', {})).s, 200, 'the list never answers a bare session');
  const home = await plain(tok, '/api/admin/home', { calls: [{ p: '/api/inbox', m: 'POST', b: {} }, { p: '/api/ops/inbox', m: 'GET' }, { p: '/api/ops/thread?phone=' + CLIENT, m: 'GET' }] });
  assert.ok(home.s !== 200 || home.j.results.every(x => x.s !== 200), 'the batch route as text/plain: ' + J(home.j).slice(0, 200));
  for (const p of ['/api/ops/inbox', '/api/ops/thread?phone=' + CLIENT]) { const r = await worker.fetch(new Request('https://go.ishur.io' + p, { headers: { 'x-admin-key': tok } }), e, ctx); assert.notEqual(r.status, 200, p + ' with the session as the key'); }
});
