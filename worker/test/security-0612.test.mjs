// node --test worker/test/security-0612.test.mjs — 06/12/2026 security review, one test (or more) per finding.
// Every request goes through the real door: worker.fetch → authGate → the route. Nothing leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../index.js';
import { createSession, actGroupOf } from '../auth.js';
import { pinFor, PIN_HOUR, PIN_DAY } from '../account.js';
import { CACHE_KEY } from '../bills.js';
import { withAccepted } from '../consent.js';
import { swrReset } from '../swr.js';

const J = JSON.stringify;
const OWNER = 'richardtomskiy@gmail.com', MANAGER = 'shalevdrix3@gmail.com', REP = 'dana@x.co', PAYER = 'noy@x.co';
const TOK = '11111111-2222-3333-4444-555555555555', PHONE = '972521234567', GID = 'G-11111111-1', GID_OTHER = 'G-99999999-1';
const TOK_B = '99999999-2222-3333-4444-555555555555';
const SECRET_PAY = 987654;   /* a staff-pay figure that must never reach a person without the pay permission */
function kv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, meta,
    get: async k => (m.has(k) ? m.get(k) : null),
    put: async (k, v, o = {}) => { m.set(k, typeof v === 'string' ? v : String(v)); if (o.metadata) meta.set(k, o.metadata); },
    delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(name => ({ name, metadata: meta.get(name) })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) };
}
/* events: [_, token, name, phone(D), venue, occasion, date(G), paid(H)…]; guests: id = [2], name = [3], phone = [4], token = [28] */
const evRow = (tok, name, phone) => { const r = Array(47).fill(''); r[1] = tok; r[2] = name; r[3] = phone; r[4] = 'אולם'; r[5] = 'חתונה'; r[6] = '2026-12-20'; r[7] = 'כן'; r[34] = name; return r; };
const gRow = (tok, id, name) => { const r = Array(40).fill(''); r[1] = 'דנה'; r[2] = id; r[3] = name; r[4] = '0520000001'; r[5] = '2'; r[28] = tok; return r; };
const SNAP = { events: { values: [evRow(TOK, 'דנה', '0521234567'), evRow(TOK_B, 'יוסי', '0529999999')] }, guests: { values: [gRow(TOK, GID, 'אורח אחד'), gRow(TOK_B, GID_OTHER, 'אורח של אירוע אחר')] }, leads: { values: [] } };
let realFetch, snapReads = 0;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async (url) => { if (String(url) === 'https://hook.test/status') { snapReads++; return new Response(J(SNAP)); } return new Response('{}', { status: 502 }); }; });
after(() => { globalThis.fetch = realFetch; });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const user = (email, pages, extra = {}) => ['user:' + email, J({ email, name: email.split('@')[0], role: 'staff', pages, layers: [], active: true, ...extra })];
async function world(init = {}) {
  swrReset();
  const e = { ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', RATE: kv(withAccepted({ ...Object.fromEntries([
    user(OWNER, 'all', { role: 'owner', layers: 'all' }), user(MANAGER, 'all', { layers: 'all' }),
    user(REP, ['clients', 'sales']),                                   /* a worker: none of the three action groups */
    user(PAYER, ['clients'], { acts: ['payment', 'delete', 'guest_send'] }),   /* a worker the owner opened all three for */
    ['token:' + TOK, J({ phone: PHONE, name: 'דנה', clientId: 'c1' })], ['token:' + TOK_B, J({ phone: '972529999999', name: 'יוסי', clientId: 'c2' })],
  ]), ...init })) };
  const tok = {}; for (const who of [OWNER, MANAGER, REP, PAYER]) tok[who] = await createSession(e, who);
  const send = async (path, { headers = {}, body = '', method = 'POST' } = {}) => {
    const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method, headers: { Origin: 'https://ishur.io', 'CF-Connecting-IP': '1.2.3.4', ...headers }, ...(method === 'POST' ? { body } : {}) }), e, ctx);
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t };
  };
  /* the ways a signed-in person's request arrives */
  const post = (who, path, body = {}) => send(path, { headers: { 'Content-Type': 'application/json' }, body: J(who ? { ...body, session: tok[who] } : { ...body, admin_key: 'k' }) });
  const postHdr = (who, path, body = {}, type = 'application/json') => send(path, { headers: { 'Content-Type': type, 'x-ishur-session': tok[who] }, body: J(body) });
  const postBearer = (who, path, body = {}, type = 'application/json') => send(path, { headers: { 'Content-Type': type, Authorization: 'Bearer ' + tok[who] }, body: J(body) });
  return { e, tok, send, post, postHdr, postBearer };
}
const blocked = (r, group) => r.s === 403 && !!r.j && r.j.ok === false && r.j.error === 'action-blocked' && (!group || r.j.group === group);
const stamped = async (e, body) => { const nonce = 'n' + Math.random().toString(16).slice(2), ts = String(Date.now()); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${e.APP_KEY}|${nonce}|${ts}`)); return { ...body, app: 'x', nonce, stamp_ts: ts, sig: [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('') }; };

/* ── 1 · the batch route asks its inner calls as the signed-in person ─────────────────────────────────────────── */
const billsCache = () => J({ ok: true, at: new Date().toISOString(), calls: {}, totals: { income: null },
  staff: { month: '2026-12', earned: SECRET_PAY, planned: 0, hours: 10, roles: [] },
  expense_mix: { month: '2026-12', rows: [{ key: 'staff_rep', he: 'מוקדניות', staff: true, ils: SECRET_PAY }, { key: 'meta', he: 'מטא', ils: 100 }] } });
test('1 · /api/admin/home → /api/ops/bills: a person without the pay permission never gets staff pay, however her session arrives', async () => {
  const { e, tok, send, post, postHdr } = await world({ [CACHE_KEY]: billsCache() });
  const calls = [{ p: '/api/ops/bills', m: 'GET' }];
  const inner = r => { assert.equal(r.s, 200, r.t.slice(0, 200)); assert.equal(r.j.results.length, 1); return r.j.results[0]; };
  const own = inner(await post(OWNER, '/api/admin/home', { calls })); assert.equal(own.s, 200); assert.ok(own.t.includes(String(SECRET_PAY)), 'the owner sees it (the fixture is read)');
  const key = inner(await post('', '/api/admin/home', { calls })); assert.ok(key.t.includes(String(SECRET_PAY)), 'the bare key (automation) is the owner, as before');
  const rep = inner(await post(REP, '/api/admin/home', { calls })); assert.equal(rep.s, 403, 'not the admin role: no bills at all'); assert.ok(!rep.t.includes(String(SECRET_PAY)));
  const mgr = inner(await post(MANAGER, '/api/admin/home', { calls })); assert.equal(mgr.s, 200); assert.ok(!mgr.t.includes(String(SECRET_PAY)), 'the manager without the pay switch: bills without staff pay'); assert.equal(JSON.parse(mgr.t).staff_hidden, true);
  for (const who of [REP, MANAGER]) {
    const viaHdr = inner(await postHdr(who, '/api/admin/home', { calls })); assert.ok(!viaHdr.t.includes(String(SECRET_PAY)), who + ' · session in the header');
    const plain = await send('/api/admin/home', { headers: { 'Content-Type': 'text/plain' }, body: J({ calls, session: tok[who] }) });
    assert.ok(!plain.t.includes(String(SECRET_PAY)), who + ' · JSON sent as text/plain, session in the body');
    const plainK = await send('/api/admin/home', { headers: { 'Content-Type': 'text/plain' }, body: J({ calls, admin_key: tok[who] }) });
    assert.ok(!plainK.t.includes(String(SECRET_PAY)), who + ' · JSON sent as text/plain, session in the key slot');
    const spoof = await send('/api/admin/home', { headers: { 'Content-Type': 'application/json', 'x-ishur-user': OWNER }, body: J({ calls, session: tok[who] }) });
    assert.ok(!spoof.t.includes(String(SECRET_PAY)), who + ' · a hand-written x-ishur-user is dropped');
    const direct = await send('/api/ops/bills', { method: 'GET', headers: { 'x-ishur-session': tok[who] } }); assert.ok(!direct.t.includes(String(SECRET_PAY)), who + ' · the route itself');
  }
});
test('1 · the copies swr.js keeps are shared by every signed-in person: the list of routes it serves is pinned, and the inbox copy stays behind its scope check', async () => {
  const { SWR_ROUTES, OVERVIEW } = await import('../swr.js');
  /* a kept copy is built once and handed to every signed-in person, so a route with a per-person rule must not be on these lists
     (index.js keeps /api/inbox away from a person without the inbox page before the hook). A new route here = decide that first. */
  assert.deepEqual([...Object.keys(SWR_ROUTES), ...Object.keys(OVERVIEW)].sort(), ['/api/answers-log', '/api/call-board', '/api/calls-log', '/api/campaign-stats', '/api/cost-log', '/api/design-list', '/api/feedback-list', '/api/floor', '/api/future-log', '/api/inbox', '/api/leads', '/api/ops-stats', '/api/partner/list', '/api/referrals', '/api/traffic']);
  const idx = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(idx, /url\.pathname === '\/api\/inbox' && \(await inboxScope\(request, env\)\) !== 'full' \? null : await swrHook\(/, 'the inbox copy is never handed to a person held to leads');
});
test('1 · wiring only (no behaviour to observe today): the client card\'s inner calls carry the signed-in person', () => {
  const idx = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(idx, /handleCrm\(request, env, origin, url, crmDeps\(ctx, request\)\)/);
  assert.match(idx, /function crmDeps\(ctx, request = null\) \{[\s\S]{0,700}request\.headers\.get\('x-ishur-user'\)[\s\S]{0,400}'User-Agent': 'ishur-crm', \.\.\.asUser/);
});

/* ── 2 · a fixed action path is an action whatever the body claims ───────────────────────────────────────────── */
test('2 · actGroupOf: a fixed path decides its group before any read verb; only what the route itself treats as a read is a read', () => {
  for (const b of [{}, { action: 'list' }, { op: 'status' }, { dry: true }, { action: 'preview', dry: true }]) {
    assert.equal(actGroupOf('/api/guests-reset', b), 'delete', J(b)); assert.equal(actGroupOf('/api/grant-addon', b), 'payment', J(b)); assert.equal(actGroupOf('/api/ads-delete', b), 'delete', J(b));
    assert.equal(actGroupOf('/api/resend', b), 'guest_send', J(b)); assert.equal(actGroupOf('/api/shir-dispatch', b), 'guest_send', J(b)); assert.equal(actGroupOf('/api/send-date', b), 'guest_send', J(b));
    assert.equal(actGroupOf('/api/wave-rest', b), 'guest_send', J(b)); assert.equal(actGroupOf('/api/wave-retry', b), 'guest_send', 'its dry run deletes markers · ' + J(b));
  }
  /* dry is honoured by the route → a preview; a read verb is not looked at there */
  for (const p of ['/api/sms-blast', '/api/gift-blast', '/api/subevent-send', '/api/subevent-remind']) { assert.equal(actGroupOf(p, { dry: true }), '', p); assert.equal(actGroupOf(p, { action: 'list' }), 'guest_send', p); assert.equal(actGroupOf(p, { action: 'list', dry: false }), 'guest_send', p); assert.equal(actGroupOf(p, { dry: 'true' }), 'guest_send', p); }
  assert.equal(actGroupOf('/api/subevent-remind', { dry: true, when: '2026-12-10' }), 'guest_send', 'scheduling is not a preview'); assert.equal(actGroupOf('/api/subevent-remind', { dry: true, cancel: true }), 'guest_send');
  assert.equal(actGroupOf('/api/guest-remove-dup', { dry: true }), ''); assert.equal(actGroupOf('/api/guest-remove-dup', { action: 'list' }), 'delete');
  /* the route answers by its verb → the read verbs are reads; dry is not looked at there */
  for (const [p, g] of [['/api/oneoff', 'guest_send'], ['/api/oneoff-invite', 'guest_send'], ['/api/call-round', 'guest_send'], ['/api/ops/call-round', 'guest_send'], ['/api/promo', 'payment'], ['/api/event-cost', 'payment'], ['/api/ledger', 'payment'], ['/api/vendor-expense', 'payment']]) {
    assert.equal(actGroupOf(p, { action: 'list' }), '', p); assert.equal(actGroupOf(p, { action: 'status' }), '', p);
    assert.equal(actGroupOf(p, { action: 'create', dry: true }), g, p + ' · dry is ignored by the route'); assert.equal(actGroupOf(p, { action: 'add', dry: true }), g, p); assert.equal(actGroupOf(p, {}), g, p + ' · as before');
  }
  /* /api/fixedcost never looks at an action: a list of items is the write */
  assert.equal(actGroupOf('/api/fixedcost', {}), ''); assert.equal(actGroupOf('/api/fixedcost', { action: 'list' }), '');
  assert.equal(actGroupOf('/api/fixedcost', { month: '2026-12', items: [] }), 'payment'); assert.equal(actGroupOf('/api/fixedcost', { action: 'list', month: '2026-12', items: [{ name: 'x', ils: 1 }] }), 'payment');
  /* a path decided by its verb: dry does not turn a delete into a read (none of these routes has a dry run) */
  assert.equal(actGroupOf('/api/admin/action', { action: 'call-round', dry: true }), 'guest_send'); assert.equal(actGroupOf('/api/client-file', { action: 'delete-note', dry: true }), 'delete');
  assert.equal(actGroupOf('/api/admin/action', { action: 'status' }), ''); assert.equal(actGroupOf('/api/client-file', { action: 'read' }), ''); assert.equal(actGroupOf('/api/inbox/send', { dry: true }), '');
});
test('2 · through the gate: a worker without the permission cannot reset a list or grant an add-on by adding action:"list" or dry:true', async () => {
  const { e, post, postHdr } = await world({ ['uploaded:' + TOK]: '1' });
  for (const b of [{ token: TOK, action: 'list' }, { token: TOK, dry: true }, { token: TOK, force: true, op: 'status' }]) {
    assert.ok(blocked(await post(REP, '/api/guests-reset', b), 'delete'), 'guests-reset ' + J(b)); assert.ok(blocked(await postHdr(REP, '/api/guests-reset', b), 'delete'));
    assert.ok(blocked(await post(REP, '/api/grant-addon', { ...b, kind: 'design' }), 'payment'), 'grant-addon ' + J(b));
  }
  assert.equal(e.RATE.m.get('uploaded:' + TOK), '1', 'the list was not touched'); assert.ok(![...e.RATE.m.keys()].some(k => /^(design|extrasend|callsaddon|hostess):/.test(k)), 'no add-on was written');
  assert.ok(blocked(await post(REP, '/api/wave-retry', { token: TOK, wave: 1, dry: true }), 'guest_send'));
  assert.ok(blocked(await post(REP, '/api/subevent-remind', { token: TOK, dry: true, when: '2026-12-10' }), 'guest_send'));
  /* the "it is only a read" list of the batch route and of the action log is not a way round either */
  assert.ok(blocked(await post(REP, '/api/fixedcost', { month: '2026-12', items: [{ name: 'שכירות', ils: 1 }] }), 'payment')); assert.equal(e.RATE.m.get('fixedcost:2026-12'), undefined, 'nothing was stored');
  assert.ok(blocked(await post(REP, '/api/client-file', { token: TOK, action: 'delete-note', id: 'n1' }), 'delete'));
  /* a real read stays open, and the person the owner opened the group for goes through to the route */
  for (const [p, b] of [['/api/fixedcost', {}], ['/api/event-cost', { action: 'list' }], ['/api/oneoff', { action: 'list' }], ['/api/vendor-expense', { action: 'list' }], ['/api/admin/action', { action: 'status', token: TOK }], ['/api/client-file', { token: TOK, action: 'read' }]]) {
    const r = await post(REP, p, b); assert.ok(!blocked(r), p + ' is a read: ' + r.t.slice(0, 120)); }
  assert.equal((await post(REP, '/api/fixedcost', {})).s, 200); assert.equal((await post(REP, '/api/event-cost', { action: 'list' })).j.ok, true);
  const open = await post(PAYER, '/api/fixedcost', { month: '2026-12', items: [{ name: 'שכירות', ils: 1 }] }); assert.equal(open.s, 200); assert.ok(e.RATE.m.get('fixedcost:2026-12'), 'opened by the owner: stored');
  assert.ok(!blocked(await post(PAYER, '/api/guests-reset', { token: TOK, action: 'list' })) && !blocked(await post(OWNER, '/api/grant-addon', { token: TOK, kind: 'nope' })));
});

/* ── 3 · the same limits on the client card ─────────────────────────────────────────────────────────────────── */
test('3 · POST /api/crm/clients/<token>/action: grant_addon / add_hostess need payment, reset_guests needs delete, extra_send needs guest_send', async () => {
  const { e, post, postHdr, postBearer } = await world({ ['uploaded:' + TOK]: '1' });
  const path = '/api/crm/clients/' + TOK + '/action';
  assert.equal(actGroupOf(path, { action: 'grant_addon' }), 'payment'); assert.equal(actGroupOf(path, { action: 'add_hostess', dry: true }), 'payment'); assert.equal(actGroupOf(path, { action: 'reset_guests', op: 'list' }), 'delete'); assert.equal(actGroupOf(path, { action: 'extra_send' }), 'guest_send');
  assert.equal(actGroupOf(path, { action: 'hold' }), ''); assert.equal(actGroupOf(path, {}), ''); assert.equal(actGroupOf('/api/crm/clients/' + TOK, { action: 'grant_addon' }), '', 'the card itself is a read'); assert.equal(actGroupOf('/api/crm/leads/' + TOK + '/action', { action: 'reset_guests' }), '');
  const VERBS = [['grant_addon', 'payment', { kind: 'design', confirm: 'תוסף' }], ['add_hostess', 'payment', { confirm: 'דיילת' }], ['reset_guests', 'delete', { confirm: '1' }], ['extra_send', 'guest_send', { confirm: 'שלח' }]];
  for (const [verb, group, extra] of VERBS) {
    const b = { action: verb, who: 'ops', ...extra };
    assert.ok(blocked(await post(REP, path, b), group), verb + ' · session in the body'); assert.ok(blocked(await postHdr(REP, path, b), group), verb + ' · session header');
    assert.ok(blocked(await postBearer(REP, path, b), group), verb + ' · Authorization: Bearer'); assert.ok(blocked(await post(REP, path, { ...b, dry: true }), group), verb + ' · dry:true');
    assert.ok(blocked(await postBearer(REP, path, b, 'text/plain'), group), verb + ' · sent as text/plain'); assert.ok(blocked(await postHdr(REP, path, { ...b, op: 'list' }, 'text/plain'), group), verb + ' · text/plain + a read verb beside it');
  }
  assert.equal(e.RATE.m.get('uploaded:' + TOK), '1'); assert.ok(![...e.RATE.m.keys()].some(k => /^(design|extrasend|callsaddon|hostess):/.test(k)), 'the worker wrote nothing');
  for (const [verb, , extra] of VERBS) { const b = { action: verb, who: 'ops', ...extra };
    assert.ok(!blocked(await post(PAYER, path, b)), verb + ' · open to the person the owner opened it for'); assert.ok(!blocked(await post('', path, b)), verb + ' · the bare key is not a person'); }
  assert.ok(!blocked(await post(REP, path, { action: 'hold', who: 'ops' })), 'a verb outside the three groups is not held here');
});

/* ── 4 · the board gate (phone + fixed code) shares the PIN limits ──────────────────────────────────────────── */
const gate = async (w, code) => w.send('/api/status', { headers: { 'Content-Type': 'application/json' }, body: J(await stamped(w.e, { phone: '0521234567', code })) });
const pinLogin = (w, pin) => w.send('/api/account/pin-login', { headers: { 'Content-Type': 'application/json' }, body: J({ phone: '0521234567', pin }) });
test('4 · board gate: wrong codes are limited like the PIN route (6 an hour), and a right code after the limit is refused too', async () => {
  const w = await world(), pin = await pinFor(w.e, PHONE), wrong = pin === '0001' ? '0002' : '0001';
  for (let i = 0; i < PIN_HOUR; i++) { const r = await gate(w, wrong); assert.equal(r.s, 403, 'wrong try ' + (i + 1)); assert.equal(r.j.error, 'bad-login'); }
  const over = await gate(w, wrong); assert.equal(over.s, 429, 'the 7th wrong try in the hour'); assert.equal(over.j.error, 'rate-limited');
  const right = await gate(w, pin); assert.equal(right.s, 429, 'guessing right after the limit does not open the board'); assert.ok(!right.j.board_session);
  assert.equal((await pinLogin(w, pin)).s, 429, 'the other way in is closed by the same count');
});
test('4 · board gate: the two ways in share one count, so alternating them does not double the tries', async () => {
  const w = await world(), pin = await pinFor(w.e, PHONE), wrong = pin === '0001' ? '0002' : '0001';
  for (let i = 0; i < PIN_HOUR / 2; i++) { assert.equal((await pinLogin(w, wrong)).s, 403); assert.equal((await gate(w, wrong)).s, 403); }
  assert.equal((await gate(w, wrong)).s, 429); assert.equal((await pinLogin(w, wrong)).s, 429); assert.equal((await gate(w, pin)).s, 429);
});
test('4 · board gate: the day limit locks the PIN on this path too; a locked PIN is refused even when right', async () => {
  const w = await world({ ['rl:acctpind:' + PHONE]: String(PIN_DAY) }), pin = await pinFor(w.e, PHONE), wrong = pin === '0001' ? '0002' : '0001';
  const r = await gate(w, wrong); assert.equal(r.s, 429); assert.equal(r.j.error, 'pin-locked'); assert.ok(w.e.RATE.m.get('acctpinlock:' + PHONE), 'the lock is written');
  const again = await gate(w, pin); assert.equal(again.s, 429); assert.equal(again.j.error, 'pin-locked');
});
test('4 · board gate: a client whose saved code is right is never counted (the board re-sends it on every reload)', async () => {
  const w = await world(), pin = await pinFor(w.e, PHONE);
  for (let i = 0; i < 10; i++) { const r = await gate(w, pin); assert.equal(r.s, 200, 'reload ' + i + ' ' + r.t.slice(0, 120)); assert.match(r.j.board_session, /^acct\./); }
  assert.equal(w.e.RATE.m.get('rl:acctpinh:' + PHONE), undefined); assert.equal(w.e.RATE.m.get('rl:acctpind:' + PHONE), undefined); assert.equal(w.e.RATE.m.get('acctpinlock:' + PHONE), undefined);
});

/* ── 5 · the gate reads the verb whatever the Content-Type or the size ───────────────────────────────────────── */
test('5 · a session caller cannot hide the verb from the gate: text/plain, an oversized body, an escaped key name', async () => {
  const { e, tok, send, postHdr, postBearer } = await world();
  const act = { action: 'call-round', token: TOK };
  assert.ok(blocked(await postHdr(REP, '/api/admin/action', act), 'guest_send'), 'the baseline: JSON is refused');
  assert.ok(blocked(await postHdr(REP, '/api/admin/action', act, 'text/plain'), 'guest_send'), 'text/plain + session header');
  assert.ok(blocked(await postHdr(REP, '/api/admin/action', act, ''), 'guest_send'), 'no Content-Type at all');
  assert.ok(blocked(await send('/api/admin/action', { headers: { 'Content-Type': 'text/plain' }, body: J({ ...act, session: tok[REP] }) }), 'guest_send'), 'text/plain + session in the body');
  assert.ok(blocked(await send('/api/admin/action', { headers: { 'Content-Type': 'text/plain' }, body: J({ ...act, admin_key: tok[REP] }) }), 'guest_send'), 'text/plain + session in the key slot');
  assert.ok(blocked(await postHdr(REP, '/api/client-file', { token: TOK, action: 'delete-note', id: 'n1' }, 'text/plain'), 'delete'));
  assert.ok(blocked(await postHdr(REP, '/api/guests-reset', { token: TOK }, 'text/plain'), 'delete'));
  /* a body past the gate's old 256 KB reading limit */
  const big = J({ ...act, pad: 'x'.repeat(300000) });
  assert.ok(blocked(await send('/api/admin/action', { headers: { 'Content-Type': 'application/json', 'Content-Length': String(big.length), 'x-ishur-session': tok[REP] }, body: big }), 'guest_send'), 'oversized body + session header');
  const bigCrm = J({ action: 'reset_guests', confirm: '1', who: 'ops', pad: 'x'.repeat(300000) });
  assert.ok(blocked(await send('/api/crm/clients/' + TOK + '/action', { headers: { 'Content-Type': 'application/json', 'Content-Length': String(bigCrm.length), Authorization: 'Bearer ' + tok[REP] }, body: bigCrm }), 'delete'), 'oversized body on the client card');
  /* the key name written with an escape, so the text does not contain "admin_key" */
  const esc = J({ action: 'reset_guests', confirm: '1', who: 'ops', admin_key: tok[REP] }).replace('"admin_key"', '"admin\\u005fkey"');
  assert.ok(!esc.includes('"admin_key"') && JSON.parse(esc).admin_key === tok[REP]);
  assert.ok(blocked(await send('/api/crm/clients/' + TOK + '/action', { headers: { 'Content-Type': 'application/json' }, body: esc }), 'delete'), 'an escaped key name on the client card');
  /* nothing changes for a read, for the bare key, or for a body that is not JSON at all */
  assert.ok(!blocked(await postHdr(REP, '/api/admin/action', { action: 'status', token: TOK }, 'text/plain')));
  const bare = await send('/api/guests-reset', { headers: { 'Content-Type': 'text/plain' }, body: J({ admin_key: 'k', token: 'zz' }) }); assert.equal(bare.s, 400); assert.equal(bare.j.error, 'bad-token');
  assert.equal((await postBearer(REP, '/api/crm/clients', {}, 'text/plain')).s === 403 && (await postBearer(REP, '/api/crm/clients', {}, 'text/plain')).j.error === 'action-blocked', false);
  assert.equal(e.RATE.m.get('uploaded:' + TOK), undefined);
});
test('5 · more ways round, closed: a multipart label on a JSON body, the batch route, and a client-card path written another way', async () => {
  const { e, tok, send, post } = await world({ ['uploaded:' + TOK]: '1' });
  const mp = 'multipart/form-data; boundary=x', crm = '/api/crm/clients/' + TOK + '/action', reset = { action: 'reset_guests', confirm: '1', who: 'ops' };
  assert.ok(blocked(await send('/api/admin/action', { headers: { 'Content-Type': mp, 'x-ishur-session': tok[REP] }, body: J({ action: 'call-round', token: TOK }) }), 'guest_send'), 'multipart label + session header');
  assert.ok(blocked(await send(crm, { headers: { 'Content-Type': mp, 'x-ishur-session': tok[REP] }, body: J(reset) }), 'delete'), 'multipart label on the client card');
  assert.ok(blocked(await send(crm, { headers: { 'Content-Type': mp }, body: J({ ...reset, admin_key: tok[REP] }) }), 'delete'), 'multipart label, session in the key slot');
  assert.ok(blocked(await send('/api/fixedcost', { headers: { 'Content-Type': mp, 'x-ishur-session': tok[REP] }, body: J({ month: '2026-12', items: [{ name: 'x', ils: 1 }] }) }), 'payment'));
  /* the batch route only carries reads: a write to /api/fixedcost does not ride in it */
  const batch = await post(REP, '/api/admin/home', { calls: [{ p: '/api/fixedcost', m: 'POST', b: { month: '2026-12', items: [{ name: 'x', ils: 1 }] } }] });
  assert.equal(e.RATE.m.get('fixedcost:2026-12'), undefined, 'nothing stored through the batch: ' + batch.t.slice(0, 160));
  for (const [type, key] of [['text/plain', 'session'], ['text/plain', 'admin_key'], [mp, 'admin_key']]) {
    const r = await send('/api/admin/home', { headers: { 'Content-Type': type }, body: J({ calls: [{ p: '/api/fixedcost', m: 'POST', b: { month: '2026-11', items: [{ name: 'x', ils: 1 }] } }], [key]: tok[REP] }) });
    assert.equal(e.RATE.m.get('fixedcost:2026-11'), undefined, type + ' / ' + key + ': ' + r.t.slice(0, 120)); }
  assert.equal((await post(REP, '/api/admin/home', { calls: [{ p: '/api/fixedcost', m: 'POST', b: {} }] })).j.results[0].s, 200, 'a read still rides in the batch');
  /* crm.js drops empty parts and decodes each one: the gate reads the path the same way */
  for (const p of ['/api/crm/clients/' + TOK + '/action/', '/api/crm//clients/' + TOK + '//action', '/api/crm/clients/' + TOK + '/%61ction', '/api/crm/%63lients/' + TOK + '/action'])
    assert.ok(blocked(await post(REP, p, reset), 'delete'), p);
  assert.equal(e.RATE.m.get('uploaded:' + TOK), '1', 'the list was not touched');
});

/* ── 6 · check-in writes only for a guest of this event ─────────────────────────────────────────────────────── */
test('6 · /api/checkin: an id that is not on the event\'s guest list writes nothing; a real guest works as before, with one sheet read a minute', async () => {
  const w = await world(); const ci = b => w.send('/api/checkin', { headers: { 'Content-Type': 'application/json' }, body: J({ token: TOK, ...b }) });
  const arrivedKeys = () => [...w.e.RATE.m.keys()].filter(k => k.startsWith('arrived:'));
  for (const id of ['nope', GID_OTHER, GID + ':extra', '../' + GID, 'G-11111111-999']) { const r = await ci({ guest_id: id, arrived: 2 }); assert.equal(r.s, 404, id.slice(0, 20)); assert.equal(r.j.error, 'unknown-guest'); }
  assert.equal((await ci({ guest_id: 'x'.repeat(400), arrived: 2 })).s, 400, 'an over-long id is refused before anything is read');
  assert.deepEqual(arrivedKeys(), [], 'no key was written for an invented id');
  const before = snapReads;
  let r = await ci({ guest_id: GID, arrived: 2 }); assert.equal(r.s, 200); assert.deepEqual([r.j.ok, r.j.guest_id, r.j.arrived], [true, GID, 2]); assert.equal(w.e.RATE.m.get(`arrived:${TOK}:${GID}`), '2');
  r = await ci({ guest_id: GID, arrived: 3 }); assert.equal(r.s, 200); assert.equal(w.e.RATE.m.get(`arrived:${TOK}:${GID}`), '3');
  r = await ci({ guest_id: GID, arrived: 0 }); assert.equal(r.s, 200); assert.deepEqual(arrivedKeys(), [], 'arrived 0 clears the mark');
  for (let i = 0; i < 20; i++) await ci({ guest_id: GID, arrived: 1 });
  assert.ok(snapReads - before <= 1, 'a door full of taps does not read the sheet per tap (' + (snapReads - before) + ')');
  assert.equal((await w.send('/api/checkin', { headers: { 'Content-Type': 'application/json' }, body: J({ token: '00000000-2222-3333-4444-555555555555', guest_id: GID, arrived: 1 }) })).s, 404, 'an unknown event, as before');
});
test('6 · /api/checkin on a day the sheet cannot be read: the last list still answers; with no list only an id built for this event is taken', async () => {
  const ciOf = w => b => w.send('/api/checkin', { headers: { 'Content-Type': 'application/json' }, body: J({ token: TOK, ...b }) });
  /* a world whose sheet was never read and cannot be: an hour-old list is all there is */
  let w = await world({ ['ciids:' + TOK]: J({ at: Date.now() - 3600e3, ids: [GID] }) }); w.e.HOOK_STATUS = 'https://hook.test/down'; let ci = ciOf(w);
  const before = snapReads;
  assert.equal((await ci({ guest_id: GID, arrived: 4 })).s, 200, 'a known guest is marked from the kept list'); assert.equal(w.e.RATE.m.get(`arrived:${TOK}:${GID}`), '4');
  assert.equal((await ci({ guest_id: 'G-11111111-L7', arrived: 1 })).s, 404, 'not on the kept list'); assert.equal((await ci({ guest_id: 'nope', arrived: 1 })).s, 404);
  w = await world(); w.e.HOOK_STATUS = 'https://hook.test/down'; ci = ciOf(w);
  assert.equal((await ci({ guest_id: 'G-11111111-L7', arrived: 1 })).s, 200, 'no list at all: the id carries this event'); assert.equal((await ci({ guest_id: GID_OTHER, arrived: 1 })).s, 404, 'another event\'s id'); assert.equal((await ci({ guest_id: 'whatever', arrived: 1 })).s, 404);
  assert.equal(snapReads, before, 'the sheet really was out of reach in this test');
});

/* ── 7 · the feedback link alone does not tell the client's credit ───────────────────────────────────────────── */
test('7 · /api/feedback {state:true}: no balance with the event token alone; with the board session of that client it is there', async () => {
  const w = await world({ ['credit:' + PHONE]: J({ entries: [{ kind: 'review_video', ils: 30 }], redeemed: [] }) });
  const fb = b => w.send('/api/feedback', { headers: { 'Content-Type': 'application/json' }, body: J({ token: TOK, ...b }) });
  const scored = await fb({ nps: 9, exp: 9 }); assert.equal(scored.s, 200, scored.t.slice(0, 160));
  const st = await fb({ state: true }); assert.equal(st.s, 200); assert.equal(st.j.scored, true); assert.equal(st.j.route, 'high', 'the page still gets what it shows');
  assert.ok(!('balance_ils' in st.j), 'the credit is not told to whoever holds the link');
  const login = await gate(w, await pinFor(w.e, PHONE)); assert.match(login.j.board_session, /^acct\./);
  assert.equal((await fb({ state: true, board_session: login.j.board_session })).j.balance_ils, 30, 'the client herself');
  assert.ok(!('balance_ils' in (await fb({ state: true, board_session: 'acct.' + PHONE + '.' + '0'.repeat(32) + '.' + '0'.repeat(32) })).j), 'a forged session');
  const other = await w.send('/api/status', { headers: { 'Content-Type': 'application/json' }, body: J(await stamped(w.e, { phone: '0529999999', code: await pinFor(w.e, '972529999999') })) });
  assert.match(other.j.board_session, /^acct\./); assert.ok(!('balance_ils' in (await fb({ state: true, board_session: other.j.board_session })).j), 'another client\'s session');
});

/* ── 8 · the inbox page takes no key from the address ───────────────────────────────────────────────────────── */
test('8 · next/inbox.html: a ?key= in the link is never stored as the session', () => {
  const html = fs.readFileSync(new URL('../../next/inbox.html', import.meta.url), 'utf8');
  assert.ok(!/searchParams?\([^)]*\)\.get\(\s*['"]key['"]\s*\)|\.get\(\s*['"]key['"]\s*\)/.test(html), 'the page does not read ?key=');
  assert.ok(!/setItem\(\s*'ishur_calls_key'\s*,\s*qk\s*\)/.test(html), 'and does not overwrite the stored session from it');
  assert.match(html, /history\.replaceState\(null, '', location\.pathname \+ location\.hash\)/, 'a key that still arrives in an old link is taken out of the address bar');
  assert.match(html, /adminKey = localStorage\.getItem\('ishur_calls_key'\)/, 'the session still comes from the sign-in');
});
