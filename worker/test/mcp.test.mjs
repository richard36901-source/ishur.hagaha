/* 15/12/2026 Richard: the MCP server, phase A (read only). Off unless MCP_ON = "1"; a bearer token of an active owner
   or nothing; fixed read requests only; phones and event tokens never leave whole. Test data: invented names, test phones. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { mcpRoute, mcpOn, isMcpPath, TOOLS, toolList, scrub, maskPhone, ownerUser, ownerFromGoogle, registrationGate, challenge, MCP_SCOPE } from '../mcp.js';
import worker, { homeReadOk } from '../index.js';
/* 22/12: the money routes price USD by the Bank of Israel table. A fixed table here, so no test in this file reads the bank live. */
{ const f0 = globalThis.fetch; globalThis.fetch = async (u, i) => (/boi\.gov\.il/.test(String(u && u.url || u)) ? new Response('SERIES,TIME_PERIOD,OBS_VALUE\nx,2026-09-01,3.3') : f0(u, i)); }

const OWNER = 'owner@example.test', STAFF = 'staff@example.test', GONE = 'gone@example.test', CLIENT_ID = 'test-client.apps.googleusercontent.com';
const KEY = 'test-admin-key-0123456789', TOKEN = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb', T8 = 'aaaaaaaa';
const P1 = '972500005001', P2 = '972500005002', P3 = '972500005003', TS = 1765814400000;
const HOST = 'https://go-staging.ishur.io';

function memKv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }) };
}
const users = () => ({
  ['user:' + OWNER]: JSON.stringify({ email: OWNER, name: 'בעלים לבדיקה', role: 'owner', active: true }),
  ['user:' + STAFF]: JSON.stringify({ email: STAFF, name: 'עובדת לבדיקה', role: 'staff', pages: 'all', layers: 'all', active: true }),
  ['user:' + GONE]: JSON.stringify({ email: GONE, name: 'בעלים שכובה', role: 'owner', active: false }),
  'cfg:google_client_id': CLIENT_ID,
});
const envOn = (extra = {}, kv = {}) => ({ MCP_ON: '1', ADMIN_KEY: KEY, RATE: memKv({ ...users(), ...kv }), ...extra });

/* the stub store: what the Worker's own read routes would answer, with everything that must not leak planted in it */
const FIX = {
  'GET /api/health': { ok: true, staging: true, worker: 'ishur-webhooks-staging', version: 'abcd1234', commit: 'deadbeef', branch: 'staging', crons: 'off' },
  'POST /api/board-event': { ok: true, token: TOKEN, name: 'חתונת בדיקה א', client: 'לקוחה לבדיקה', client_phone: '0500005001', occasion: 'חתונה', date: '2026-12-20', time: '19:30', venue: 'אולם בדיקה', city: 'עיר בדיקה', address: 'רחוב הבדיקה 1',
    paid: true, cancelled: false, plan: 'full', waves: { 1: '2026-12-10', 2: '2026-12-14', 3: '' }, hold: true, holdtill: '2026-12-16', prio_share: 0, order: -1, custom: { name: 'tmpl_test', status: 'APPROVED', text: 'טקסט פנימי' },
    stats: { guests: 3, coming: 1, diners: 2, not: 1, maybe: 0, none: 1, tables: 0, scheduled: 0 }, links: { dashboard: 'https://ishur.io/dashboard.html?t=' + TOKEN } },
  'POST /api/send-board': { ok: true, today: '2026-12-15', generated_at: '2026-12-15T10:00:00.000Z', events: [{ token: TOKEN, name: 'חתונת בדיקה א', waves: [{ n: 1, date: '2026-12-10', sent: 2, failed: [{ phone: P2, why: 'failed to ' + P2 + ' see https://wa.me/' + P3 }] }], at: TS, [P1]: 'a phone as a key' }],
    cap: { limit: 250, used: 12, remaining: 238, numbers: [{ phone: '+972 50-000-5003', used: 12 }] } },
  'POST /api/wave-audit': { ok: true, events: [{ token: T8, name: 'חתונת בדיקה א', guests: 3, sent: 2, answered: 1, missing: [P3, 972500005002] }] },
  'POST /api/pause': { ok: true, paused: false },
  'POST /api/team': { ok: true, items: [{ id: 'ti1', title: 'משימת בדיקה', text: 'להתקשר ל-050-000-5001 בקשר ל-' + TOKEN, status: 'open', updated_at: '2026-12-15T09:00:00Z' }, { id: 'ti2', title: 'משימה שנייה', status: 'open' }], all: false, counts: { open: 2 } },
  'POST /api/calls-log': { ok: true, from: '2026-12-09', to: '2026-12-15', rows: [{ ts: TS, to: P1, from: '+972500005004', name: 'אורח לבדיקה', outcome: 'answered', duration_s: 42, call_id: 'call_123', admin_key: KEY }] },
  'GET /api/ops/finance': { ok: true, range: { from: '2026-09-17', to: '2026-12-15' }, totals: { income: 1000, costs: 200, profit: 800 }, events: [{ token: TOKEN, name: 'חתונת בדיקה א', income: 1000 }] },
};
function deps(over = {}) {
  const calls = [], audits = [];
  const d = {
    calls, audits, homeReadOk,
    fetchMain: async rq => { const u = new URL(rq.url); const body = rq.method === 'POST' ? await rq.json() : null; calls.push({ m: rq.method, p: u.pathname + u.search, body, user: rq.headers.get('x-ishur-user'), key: rq.headers.get('x-admin-key') });
      const hit = FIX[rq.method + ' ' + u.pathname]; return new Response(JSON.stringify(hit || { ok: false, error: 'no-route' }), { status: hit ? 200 : 404 }); },
    listEvents: async () => [{ t8: T8, name: 'חתונת בדיקה א', date: '2026-12-20', at: '2026-12-01' }, { t8: 'cccccccc', name: 'בר מצווה בדיקה ב', date: '2027-01-05', at: '2026-11-20' }],
    guestRows: async (env, t8) => (t8 !== T8 ? null : [{ name: 'אורח בדיקה אחת', phone: P1, rsvp: 'מגיע', people: '2', table: '4' }, { name: 'אורחת בדיקה שתיים', phone: '0500005002', rsvp: 'לא מגיע', people: '', table: '' }, { name: 'אורח בדיקה שלוש', phone: P3, rsvp: '', people: '', table: '' }]),
    audit: async (env, r) => { audits.push(r); },
    resolveToken: async (env, tok) => ({ 'tok-owner': { email: OWNER, scope: [MCP_SCOPE] }, 'tok-staff': { email: STAFF, scope: [MCP_SCOPE] }, 'tok-gone': { email: GONE, scope: [MCP_SCOPE] }, 'tok-noscope': { email: OWNER, scope: [] } })[tok] || null,
    ...over,
  };
  return d;
}
const ctx = { waitUntil: () => {} };
const post = (body, tok = 'tok-owner', url = HOST + '/mcp') => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const call = async (name, args, d = deps(), env = envOn()) => { const r = await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), env, ctx, d); assert.equal(r.status, 200); const j = await r.json(); return { ...j.result, text: j.result.content[0].text, d }; };
const LEAKS = [/9725000050\d\d/, /0500005\d{3}/, /050-000-50/, /50-000-5003/, new RegExp(TOKEN), new RegExp(KEY), /bbbbbbbbbbbb/];
const noLeak = text => { for (const re of LEAKS) assert.doesNotMatch(text, re); };

test('switch off: every MCP path answers 404, with or without a token; other paths are not ours', async () => {
  const d = deps();
  for (const env of [{ ADMIN_KEY: KEY, RATE: memKv(users()) }, envOn({ MCP_ON: '0' }), envOn({ MCP_ON: 'true' }), envOn({}, { 'cfg:mcp': 'off' }), envOn({}, { 'cfg:mcp': '{"value":"off"}' })]) {
    assert.equal(await mcpOn(env), false);
    for (const p of ['/mcp', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) assert.equal((await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 'tok-owner', HOST + p), env, ctx, d)).status, 404);
  }
  assert.equal(d.calls.length, 0);
  assert.equal(await mcpOn(envOn()), true);
  assert.equal(await mcpOn({ MCP_ON: '1', RATE: { get: async () => { throw new Error('kv down'); } } }), false, 'a switch that cannot be read is closed');
  /* on, but not on our two hosts */
  assert.equal((await mcpRoute(post({}, 'tok-owner', 'https://ishur-webhooks.example.workers.dev/mcp'), envOn(), ctx, d)).status, 404);
  /* not an MCP path: the Worker goes on as before, and the sign-in paths are not claimed while they are not built */
  for (const p of ['/api/status', '/mcp/', '/mcpx', '/authorize', '/oauth/token', '/oauth/register']) { assert.equal(isMcpPath(p), false); assert.equal(await mcpRoute(new Request(HOST + p), envOn(), ctx, d), null); }
});

test('no token, an unknown token, a token without the scope: 401 with the challenge that points at the metadata', async () => {
  const d = deps(), env = envOn();
  const r0 = await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, ''), env, ctx, d);
  assert.equal(r0.status, 401);
  assert.equal(r0.headers.get('WWW-Authenticate'), 'Bearer realm="OAuth", resource_metadata="https://go-staging.ishur.io/.well-known/oauth-protected-resource/mcp", scope="ishur.read"');
  for (const tok of ['nope', 'tok-noscope']) { const r = await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, tok), env, ctx, d); assert.equal(r.status, 401); assert.equal(r.headers.get('WWW-Authenticate'), challenge(HOST, true)); assert.match(r.headers.get('WWW-Authenticate'), /error="invalid_token"/); }
  /* a GET is asked for the token first too */
  assert.equal((await mcpRoute(new Request(HOST + '/mcp'), env, ctx, d)).status, 401);
  /* as wired today (no OAuth glue hands in resolveToken): nothing is accepted, whatever is presented */
  const { resolveToken, ...bare } = d;
  for (const tok of ['tok-owner', KEY, 'us.' + 'a'.repeat(64)]) assert.equal((await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, tok), env, ctx, bare)).status, 401);
  /* a key in the URL or in the body is not a way in */
  assert.equal((await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'tools/list', admin_key: KEY }, '', HOST + '/mcp?k=' + KEY), env, ctx, d)).status, 401);
  assert.equal(d.calls.length, 0);
  const meta = await mcpRoute(new Request(HOST + '/.well-known/oauth-protected-resource/mcp'), env, ctx, d);
  assert.deepEqual(await meta.json(), { resource: HOST + '/mcp', authorization_servers: [HOST], scopes_supported: ['ishur.read'], bearer_methods_supported: ['header'], resource_name: 'ishur.io' });
});

test('only an active owner: a staff account, a switched-off owner and a stranger are refused, on every call', async () => {
  const d = deps(), env = envOn();
  for (const tok of ['tok-staff', 'tok-gone']) { const r = await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_events' } }, tok), env, ctx, d); assert.equal(r.status, 403); }
  assert.equal(d.calls.length, 0);
  assert.equal((await ownerUser(env, OWNER)).email, OWNER);
  for (const e of [STAFF, GONE, 'stranger@example.test', '', null]) assert.equal(await ownerUser(env, e), null);
  /* the owner is switched off on the users screen: the very next call is refused, the token did not change */
  assert.equal((await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'ping' }), env, ctx, d)).status, 200);
  await env.RATE.put('user:' + OWNER, JSON.stringify({ email: OWNER, role: 'owner', active: false }));
  assert.equal((await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'ping' }), env, ctx, d)).status, 403);
});

test('Google sign-in for /authorize: the owner passes; a staff Google account, a stranger and a bad token do not', async () => {
  const b64u = v => Buffer.from(v).toString('base64url');
  const gen = () => webcrypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pair = await gen(), other = await gen();
  const JWKS = [{ ...(await webcrypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'kid1', use: 'sig' }];
  const jwt = async (claims = {}, key = pair.privateKey) => { const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'kid1', typ: 'JWT' })) + '.' + b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 600, email: OWNER, email_verified: true, name: 'T', ...claims }));
    return head + '.' + b64u(new Uint8Array(await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head)))); };
  const fetchFn = async () => new Response(JSON.stringify({ keys: JWKS }));
  const env = envOn();
  assert.deepEqual(await ownerFromGoogle(env, await jwt(), { fetchFn }), { ok: true, email: OWNER });
  assert.deepEqual(await ownerFromGoogle(env, await jwt({ email: STAFF }), { fetchFn }), { ok: false, error: 'owner-only' });
  assert.deepEqual(await ownerFromGoogle(env, await jwt({ email: GONE }), { fetchFn }), { ok: false, error: 'owner-only' });
  assert.deepEqual(await ownerFromGoogle(env, await jwt({ email: 'stranger@example.test' }), { fetchFn }), { ok: false, error: 'owner-only' });
  assert.equal((await ownerFromGoogle(env, await jwt({ aud: 'someone-else' }), { fetchFn })).error, 'bad-audience');
  assert.equal((await ownerFromGoogle(env, await jwt({ email_verified: false }), { fetchFn })).error, 'email-not-verified');
  assert.equal((await ownerFromGoogle(env, await jwt({}, other.privateKey), { fetchFn })).error, 'bad-signature');
  assert.equal((await ownerFromGoogle(env, '', { fetchFn })).error, 'bad-token');
  assert.equal((await ownerFromGoogle({ RATE: memKv({ ['user:' + OWNER]: users()['user:' + OWNER] }) }, await jwt(), { fetchFn })).error, 'not-configured');
});

test('only Claude, or an app on this computer, may register as a client', () => {
  const g = uris => registrationGate({ clientMetadata: { redirect_uris: uris } });
  assert.equal(g(['https://claude.ai/api/mcp/auth_callback']), undefined);
  assert.equal(g(['http://localhost:53682/callback', 'http://127.0.0.1:1/cb']), undefined);
  for (const bad of [['https://evil.example/cb'], ['https://claude.ai.evil.example/cb'], ['http://claude.ai/cb'], ['https://claude.ai/cb', 'https://evil.example/cb'], ['not a url'], [], undefined]) assert.ok(g(bad), JSON.stringify(bad));
});

test('JSON-RPC: initialize, ping, tools/list shape, unknown method, notification, parse error, batch limits, GET', async () => {
  const d = deps(), env = envOn();
  const one = async m => (await mcpRoute(post(m), env, ctx, d));
  const init = await (await one({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).json();
  assert.equal(init.result.protocolVersion, '2025-06-18'); assert.equal(init.result.serverInfo.name, 'ishur'); assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
  assert.deepEqual((await (await one({ jsonrpc: '2.0', id: 2, method: 'ping' })).json()).result, {});
  const list = (await (await one({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).json()).result.tools;
  assert.deepEqual(list.map(t => t.name), ['health', 'list_events', 'event_board', 'list_guests', 'send_board', 'wave_audit', 'event_flags', 'team_tasks', 'calls_log', 'finance']);
  for (const t of list) {
    assert.deepEqual(Object.keys(t).sort(), ['annotations', 'description', 'inputSchema', 'name', 'title']);
    assert.equal(t.inputSchema.type, 'object'); assert.equal(t.inputSchema.additionalProperties, false); assert.ok(t.description.length > 20);
    assert.deepEqual([t.annotations.readOnlyHint, t.annotations.destructiveHint], [true, false]);
    assert.doesNotMatch(t.name, /^(create|update|delete|set|propose|write|pause|hold|resume)_|_(send|create|update|delete|set|write|comment|note)$|propose/);   /* phase A: no write tool, no proposal tool */
    assert.equal(JSON.stringify(t.inputSchema).includes('token'), false);
  }
  assert.deepEqual(list, toolList()); assert.equal(TOOLS.length, 10);
  assert.equal((await (await one({ jsonrpc: '2.0', id: 4, method: 'tools/destroy' })).json()).error.code, -32601);
  assert.equal((await (await one({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'wa_send' } })).json()).error.code, -32602);
  assert.equal((await one({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.equal((await one('{not json')).status, 400);
  assert.equal((await one([])).status, 400);
  assert.equal((await one(Array.from({ length: 11 }, (_, i) => ({ jsonrpc: '2.0', id: i, method: 'ping' })))).status, 400);
  assert.equal((await (await one([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/x' }])).json()).length, 1);
  assert.equal((await one('x'.repeat(70000))).status, 413);
  assert.equal((await mcpRoute(new Request(HOST + '/mcp', { headers: { Authorization: 'Bearer tok-owner' } }), env, ctx, d)).status, 405);
});

test('each tool against the stub store: the answer, and the exact read it asked for', async () => {
  let r = await call('health'); assert.deepEqual(JSON.parse(r.text), { staging: true, worker: 'ishur-webhooks-staging', version: 'abcd1234', commit: 'deadbeef', branch: 'staging', crons: 'off' });
  assert.deepEqual(r.d.calls, [{ m: 'GET', p: '/api/health', body: null, user: null, key: null }]);

  r = await call('list_events'); assert.deepEqual(JSON.parse(r.text), { total: 2, events: [{ event_id: T8, name: 'חתונת בדיקה א', date: '2026-12-20' }, { event_id: 'cccccccc', name: 'בר מצווה בדיקה ב', date: '2027-01-05' }] });
  assert.equal(JSON.parse((await call('list_events', { q: 'בר מצווה', limit: 1 })).text).events[0].event_id, 'cccccccc'); assert.equal(r.d.calls.length, 0);

  r = await call('event_board', { event_id: T8 }); let j = JSON.parse(r.text);
  assert.deepEqual([j.event_id, j.name, j.client_phone, j.hold, j.holdtill, j.stats.coming, j.waves['1']], [T8, 'חתונת בדיקה א', '***5001', true, '2026-12-16', 1, '2026-12-10']);
  assert.deepEqual(j.custom_template, { name: 'tmpl_test', status: 'APPROVED' }); assert.equal('links' in j, false); assert.equal('token' in j, false);
  assert.deepEqual(r.d.calls.map(c => [c.m, c.p, c.body, c.user]), [['POST', '/api/board-event', { tok8: T8, admin_key: KEY }, OWNER]]);

  r = await call('list_guests', { event_id: T8 }); j = JSON.parse(r.text);
  assert.deepEqual(j, { event_id: T8, total: 3, offset: 0, guests: [{ name: 'אורח בדיקה אחת', phone: '***5001', answer: 'coming', people: 2, table: '4' }, { name: 'אורחת בדיקה שתיים', phone: '***5002', answer: 'not_coming', people: 0, table: '' }, { name: 'אורח בדיקה שלוש', phone: '***5003', answer: 'no_answer', people: 0, table: '' }] });
  assert.deepEqual(JSON.parse((await call('list_guests', { event_id: T8, answer: 'no_answer', limit: 1 })).text).guests.map(g => g.phone), ['***5003']);
  assert.equal(JSON.parse((await call('list_guests', { event_id: T8, offset: 2, limit: 5 })).text).guests.length, 1);
  assert.equal((await call('list_guests', { event_id: 'dddddddd' })).text, 'Error: event-not-found');

  r = await call('send_board', { event_id: T8, days: 5 }); j = JSON.parse(r.text);
  assert.deepEqual(r.d.calls.map(c => [c.p, c.body]), [['/api/send-board', { token: T8, days: 5, detail: false, admin_key: KEY }]]);
  assert.equal(j.events[0].event_id, T8); assert.equal(j.events[0].at, TS); assert.equal(j.cap.remaining, 238); assert.equal(j.events_total, 1);
  assert.deepEqual((await call('send_board')).d.calls[0].body, { token: '', days: 3, detail: false, admin_key: KEY });

  r = await call('wave_audit'); j = JSON.parse(r.text); assert.deepEqual(j.events[0], { event_id: T8, name: 'חתונת בדיקה א', guests: 3, sent: 2, answered: 1, missing: ['***5003', '***5002'] });
  assert.deepEqual(r.d.calls.map(c => [c.p, c.body]), [['/api/wave-audit', { admin_key: KEY }]]);

  r = await call('event_flags'); assert.deepEqual(JSON.parse(r.text), { paused_all: false });
  assert.deepEqual(r.d.calls.map(c => [c.p, c.body]), [['/api/pause', { admin_key: KEY }]]);
  r = await call('event_flags', { event_id: T8 }); assert.deepEqual(JSON.parse(r.text), { paused_all: false, event_id: T8, hold: true, holdtill: '2026-12-16', cancelled: false });
  assert.deepEqual(r.d.calls.map(c => c.p), ['/api/pause', '/api/board-event']);

  r = await call('team_tasks', { limit: 1 }); j = JSON.parse(r.text); assert.deepEqual([j.total, j.items.length, j.items[0].id, j.counts.open], [2, 1, 'ti1', 2]);
  assert.deepEqual(r.d.calls.map(c => [c.p, c.body, c.user]), [['/api/team', { op: 'list', admin_key: KEY }, OWNER]]);

  r = await call('calls_log', { q: 'אורח', limit: 10 }); j = JSON.parse(r.text);
  assert.deepEqual(j.rows[0], { ts: TS, to: '***5001', from: '***5004', name: 'אורח לבדיקה', outcome: 'answered', duration_s: 42, call_id: 'call_123' });
  assert.deepEqual([j.from, j.to], ['2026-12-09', '2026-12-15'], 'a date under a key named from/to is not a phone');
  assert.deepEqual(r.d.calls.map(c => [c.p, c.body]), [['/api/calls-log', { limit: 10, q: 'אורח', admin_key: KEY }]]);

  r = await call('finance'); j = JSON.parse(r.text); assert.deepEqual(j.totals, { income: 1000, costs: 200, profit: 800 }); assert.equal(j.events[0].event_id, T8);
  assert.deepEqual(r.d.calls.map(c => [c.m, c.p, c.key]), [['GET', '/api/ops/finance?range=90d', KEY]]);
});

test('every request a tool builds passes the admin page\'s own read rule, and never names a write route or a write field', async () => {
  const d = deps(), env = envOn();
  const ARGS = { event_board: { event_id: T8 }, list_guests: { event_id: T8 }, send_board: { event_id: T8, days: 10 }, event_flags: { event_id: T8 }, team_tasks: { limit: 200 }, calls_log: { q: 'x', limit: 100 } };
  for (const t of TOOLS) assert.equal((await call(t.name, ARGS[t.name], d, env)).isError, false, t.name);
  assert.ok(d.calls.length >= 9);
  for (const c of d.calls) {
    if (c.m === 'GET' && c.p === '/api/health') continue;
    const { admin_key, ...body } = c.body || {};
    assert.equal(homeReadOk(c.p, c.m, body), true, c.p);
    assert.doesNotMatch(c.p, /event-flag|wa-send|inbox|blast|resend|oneoff|grant|call-round|client-stop/);
    for (const k of ['on', 'paused', 'action', 'act', 'force', 'fresh', 'set_manual', 'confirm', 'confirm_quiet', 'text', 'to']) assert.equal(k in body, false, c.p + ' ' + k);
  }
  /* a request that the read rule refuses does not run */
  const strict = deps({ homeReadOk: () => false });
  assert.match((await call('event_board', { event_id: T8 }, strict)).text, /^Error: not-a-read/); assert.equal(strict.calls.length, 0);
});

test('a caller\'s arguments never reach a request: unknown ones are refused, typed ones are checked', async () => {
  for (const [name, args] of [['event_flags', { event_id: T8, on: true }], ['event_flags', { paused: true }], ['send_board', { force: true }], ['team_tasks', { action: 'create' }], ['finance', { fresh: '1' }], ['calls_log', { to: P1 }], ['event_board', { event_id: T8, token: TOKEN }], ['health', { admin_key: KEY }]]) {
    const r = await call(name, args); assert.equal(r.isError, true, name); assert.match(r.text, /^Error: unknown argument/); assert.equal(r.d.calls.length, 0);
  }
  for (const [name, args] of [['event_board', {}], ['event_board', { event_id: TOKEN }], ['event_board', { event_id: 'AAAAAAAA' }], ['event_board', { event_id: 12345678 }], ['list_guests', { event_id: T8, limit: 1000 }], ['list_guests', { event_id: T8, answer: 'מגיע' }], ['send_board', { days: 99 }], ['list_events', { limit: '5; drop' }]]) {
    const r = await call(name, args); assert.equal(r.isError, true, name + JSON.stringify(args)); assert.equal(r.d.calls.length, 0); noLeak(r.text);
  }
  assert.equal((await call('list_events', [1])).isError, true);
});

test('phones are masked everywhere: a field, a number, a key, free text, a wa.me link; times and ids stay', async () => {
  assert.deepEqual([maskPhone(P1), maskPhone('050-000-5002'), maskPhone('+972 50 000 5003'), maskPhone(''), maskPhone('12')], ['***5001', '***5002', '***5003', '', '***']);
  const s = scrub({ phone: P1, client_phone: '0500005002', n: 972500005003, [P2]: { x: 1 }, note: 'חזרו אל 050-000-5001 או +972500005002, https://wa.me/972500005003?text=hi', list: [P1, '0500005002'],
    ts: TS, ts_s: String(TS), id: 'call_1765814400', amount: 1050, order: '0512', from: '2026-12-09', to: P3, intl: 'call +9725000050019 now', nested: { mobile: '+972 (50) 000-5005' } });
  const text = JSON.stringify(s); noLeak(text);
  assert.deepEqual([s.phone, s.client_phone, s.n, s.to, s.nested.mobile], ['***5001', '***5002', '***5003', '***5003', '***5005']);
  assert.deepEqual(s['***5002'], { x: 1 });
  assert.equal(s.note, 'חזרו אל ***5001 או ***5002, https://wa.me/***5003?text=hi');
  assert.deepEqual([s.ts, s.ts_s, s.id, s.amount, s.order, s.from, s.intl], [TS, String(TS), 'call_1765814400', 1050, '0512', '2026-12-09', 'call ***0019 now']);
  /* through the tools: every fixture carries test phones in all those places */
  for (const [name, args] of [['event_board', { event_id: T8 }], ['list_guests', { event_id: T8 }], ['send_board', {}], ['wave_audit', {}], ['team_tasks', {}], ['calls_log', {}], ['finance', {}]]) noLeak((await call(name, args)).text);
  const sb = JSON.parse((await call('send_board')).text);
  assert.equal(sb.events[0]['***5001'], 'a phone as a key'); assert.equal(sb.events[0].waves[0].failed[0].why, 'failed to ***5002 see https://wa.me/***5003'); assert.equal(sb.cap.numbers[0].phone, '***5003');
});

test('no token and no key in any answer: a field, a link, free text, an error', async () => {
  const s = scrub({ token: TOKEN, admin_key: KEY, session: 'us.' + 'a'.repeat(64), links: { dashboard: 'https://ishur.io/dashboard.html?t=' + TOKEN }, url: 'https://ishur.io/dashboard.html?t=' + TOKEN, note: 'key ' + KEY + ' token ' + TOKEN }, [KEY]);
  assert.deepEqual(s, { event_id: T8, url: 'https://ishur.io/dashboard.html?t=' + T8, note: 'key [hidden] token ' + T8 });
  const tasks = JSON.parse((await call('team_tasks')).text); assert.equal(tasks.items[0].text, 'להתקשר ל-***5001 בקשר ל-' + T8);
  assert.equal('admin_key' in JSON.parse((await call('calls_log')).text).rows[0], false);
  /* a route that fails with the token and the key in its words */
  const bad = deps({ fetchMain: async () => new Response(JSON.stringify({ ok: false, error: 'boom ' + TOKEN + ' ' + KEY + ' ' + P1 }), { status: 500 }) });
  const r = await call('event_board', { event_id: T8 }, bad); assert.equal(r.isError, true); noLeak(r.text); assert.match(r.text, /^Error: read-failed 500 boom aaaaaaaa \[hidden\] \*\*\*5001$/);
  const thrown = deps({ fetchMain: async () => { throw new Error('fetch https://x/?k=' + KEY + '&t=' + TOKEN); } });
  noLeak((await call('finance', {}, thrown)).text);
  /* an answer too large for a transcript is refused, not cut in the middle */
  const big = deps({ fetchMain: async () => new Response(JSON.stringify({ ok: true, rows: Array.from({ length: 4000 }, (_, i) => ({ i, name: 'שורת בדיקה ארוכה מאוד מספר ' + i })) })) });
  assert.match((await call('calls_log', {}, big)).text, /^Error: the answer is too large/);
});

test('each tool call leaves one journal line: who, which tool, which event', async () => {
  const r = await call('event_board', { event_id: T8 });
  assert.equal(r.d.audits.length, 1);
  assert.deepEqual([r.d.audits[0].area, r.d.audits[0].action, r.d.audits[0].ok], ['MCP', 'קריאה: event_board', true]);
  assert.match(r.d.audits[0].detail, new RegExp('^' + OWNER.replace('.', '\\.') + ' · ' + T8 + ' · \\d+ms$'));
  const f = await call('event_board', { event_id: 'zz' }); assert.equal(f.d.audits[0].ok, false);
  const d = deps(); await mcpRoute(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), envOn(), ctx, d); assert.equal(d.audits.length, 0);
});

test('wiring: mcp.js answers before the back-office gate, with no token resolver yet, and imports no OAuth library', () => {
  const idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8'), src = readFileSync(new URL('../mcp.js', import.meta.url), 'utf8');
  assert.match(idx, /\{ const mr = await mcpRoute\(request, env, ctx, mcpDeps\(\)\); if \(mr\) return hardenResponse\(mr\); \}[^\n]*\n\s+const g = await authGate\(request, env, ctx,/);
  const fn = idx.slice(idx.indexOf('function mcpDeps()'), idx.indexOf('function swrDeps()'));
  assert.ok(fn.length > 100 && fn.length < 2500);
  assert.doesNotMatch(fn, /resolveToken\s*:/, 'the OAuth glue is the only thing that may add it');
  assert.match(fn, /homeReadOk, listEvents: teamEvents/);
  assert.deepEqual([...src.matchAll(/^import .* from '([^']+)';/gm)].map(m => m[1]), ['./auth.js']);
  assert.doesNotMatch(src, /\.RATE\.(put|delete|list)\(/, 'mcp.js itself writes nothing and lists nothing');
  assert.doesNotMatch(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /^\s*MCP_ON\s*=/m, 'the switch is not turned on in the repo');
});

test('through the real Worker entry: off = 404, on = 401 with the challenge, and other paths answer as before', async () => {
  const at = (path, env, init = {}) => worker.fetch(new Request('https://go.ishur.io' + path, init), env, { waitUntil: () => {}, passThroughOnException: () => {} });
  const off = { ADMIN_KEY: KEY, RATE: memKv(users()) }, on = envOn();
  assert.equal((await at('/mcp', off, { method: 'POST', headers: { Authorization: 'Bearer ' + KEY }, body: '{}' })).status, 404);
  assert.equal((await at('/.well-known/oauth-protected-resource/mcp', off)).status, 404);
  for (const tok of ['', KEY, 'tok-owner']) {
    const r = await at('/mcp', on, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    assert.equal(r.status, 401); assert.equal(r.headers.get('WWW-Authenticate'), challenge('https://go.ishur.io', !!tok));
    assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff', 'the answer leaves with the Worker\'s usual headers');
  }
  assert.equal((await (await at('/.well-known/oauth-protected-resource/mcp', on)).json()).resource, 'https://go.ishur.io/mcp');
  for (const env of [off, on]) { const h = await at('/api/health', env); assert.equal(h.status, 200); assert.equal((await h.json()).worker, 'ishur-webhooks'); }
});

test('the inner request is one the real handlers accept: health, the pause read, the team list and the calls log, on an empty store', async () => {
  const env = envOn(), d = deps({ fetchMain: (r, e, c) => worker.fetchMain(r, e, c) });
  assert.equal(JSON.parse((await call('health', {}, d, env)).text).worker, 'ishur-webhooks');
  assert.deepEqual(JSON.parse((await call('event_flags', {}, d, env)).text), { paused_all: false });
  await env.RATE.put('paused', '2026-12-15T10:00:00Z');
  assert.deepEqual(JSON.parse((await call('event_flags', {}, d, env)).text), { paused_all: true });
  assert.equal(env.RATE.m.get('paused'), '2026-12-15T10:00:00Z', 'reading the stop does not lift it');
  const team = JSON.parse((await call('team_tasks', {}, d, env)).text); assert.deepEqual([team.total, team.items], [0, []]); assert.equal(typeof team.counts, 'object');
  const log = JSON.parse((await call('calls_log', {}, d, env)).text); assert.deepEqual(log.rows, []); assert.match(log.from, /^\d{4}-\d{2}-\d{2}$/);
  /* no event behind the id: the real route says so, and the words reach the caller as an error */
  assert.equal((await call('event_board', { event_id: T8 }, d, env)).text, 'Error: read-failed 404 event-not-found');
});
