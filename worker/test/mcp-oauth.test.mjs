/* 16/12/2026 Richard: the MCP sign-in (mcp-oauth.js) — OAuth 2.1 for Claude's custom connector. Off with the server's
   switch; only an active owner approves (Google sign-in bound to the request); exact redirect, PKCE S256, one-use codes,
   hashed tokens, rotating refresh, the audience. Test data: invented names, .test addresses, test phones. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto, createHash, randomBytes } from 'node:crypto';
import { mcpOauthRoute, resolveToken, serverMetadata, resourceOk, scopesOf, actOn, isOauthPath, hashHex, TTL, SCOPES, ACT_SCOPE } from '../mcp-oauth.js';
import { MCP_SCOPE, challenge } from '../mcp.js';
import worker, { homeReadOk } from '../index.js';

const OWNER = 'owner@example.test', STAFF = 'staff@example.test', GONE = 'gone@example.test', GCID = 'test-client.apps.googleusercontent.com';
const KEY = 'test-admin-key-0123456789', HOST = 'https://go-staging.ishur.io', PROD = 'https://go.ishur.io';
const CLAUDE_CB = 'https://claude.ai/api/mcp/auth_callback', LOOP_CB = 'http://127.0.0.1:53682/callback';

function memKv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map(), puts = [];
  return { m, puts, get: async k => (m.has(k) ? m.get(k) : null), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }),
    put: async (k, v, o = {}) => { m.set(k, String(v)); if (o.metadata) meta.set(k, o.metadata); puts.push({ k, ttl: o.expirationTtl, exp: o.expiration }); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }) };
}
const b64u = v => Buffer.from(v).toString('base64url');
const pair = await webcrypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const JWKS = [{ ...(await webcrypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'kid1', use: 'sig' }];
/* a Google ID token as the button on the consent page would hand it over */
const gjwt = async (claims = {}) => { const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'kid1', typ: 'JWT' })) + '.' + b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud: GCID, exp: Math.floor(Date.now() / 1000) + 600, email: OWNER, email_verified: true, name: 'T', ...claims }));
  return head + '.' + b64u(new Uint8Array(await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(head)))); };
const store = () => ({
  ['user:' + OWNER]: JSON.stringify({ email: OWNER, name: 'בעלים לבדיקה', role: 'owner', active: true }),
  ['user:' + STAFF]: JSON.stringify({ email: STAFF, name: 'עובדת לבדיקה', role: 'staff', pages: 'all', layers: 'all', active: true }),
  ['user:' + GONE]: JSON.stringify({ email: GONE, name: 'בעלים שכובה', role: 'owner', active: false }),
  'cfg:google_client_id': GCID, 'auth:jwks': JSON.stringify({ at: Date.now(), keys: JWKS }),   /* Google's keys, as the back office caches them */
});
const envOn = (extra = {}, kv = {}) => ({ MCP_ON: '1', ADMIN_KEY: KEY, RATE: memKv({ ...store(), ...kv }), ...extra });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
function mkDeps(over = {}) {
  const audits = [], calls = [];
  return { audits, calls, homeReadOk, audit: async (env, r) => { audits.push(r); }, overBudget: async () => false,
    fetchMain: async rq => { calls.push(new URL(rq.url).pathname); return new Response(JSON.stringify({ ok: true, worker: 'stub', version: 'v1' })); },
    listEvents: async () => [{ t8: 'aaaaaaaa', name: 'חתונת בדיקה א', date: '2026-12-20' }], guestRows: async () => null, ...over };
}
/* one caller: the module's route with stub deps, or the real Worker entry */
const viaRoute = (env, d) => async (path, init = {}, host = HOST) => (await mcpOauthRoute(new Request(host + path, init), env, ctx, d)) || new Response('passed on', { status: 599 });
const viaWorker = env => (path, init = {}, host = PROD) => worker.fetch(new Request(host + path, { redirect: 'manual', ...init }), env, ctx);
const form = o => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
const jpost = o => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
const pkce = () => { const verifier = b64u(randomBytes(32)); return { verifier, challenge: b64u(createHash('sha256').update(verifier).digest()) }; };
const rpc = (tok, method, params, id = 1) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) });

async function register(at, uris = [CLAUDE_CB], name = 'Claude') {
  const r = await at('/oauth/register', jpost({ client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }));
  return { r, client: r.status === 201 ? await r.json() : null };
}
const authUrl = (client, p, over = {}, origin = HOST) => '/authorize?' + new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: client.redirect_uris[0], scope: MCP_SCOPE, state: 'st-123', code_challenge: p.challenge, code_challenge_method: 'S256', resource: origin + '/mcp', ...over });
async function consent(at, client, p, over, origin) {
  const r = await at(authUrl(client, p, over, origin)); const html = r.status === 200 ? await r.text() : '';
  return { r, html, handle: (html.match(/name="handle" value="([^"]+)"/) || [])[1], gnonce: (html.match(/nonce:"([0-9a-f]{32})"/) || [])[1] };
}
/* register → the consent page → the owner signs in with Google and approves → the code */
async function approve(at, { email = OWNER, uris, act, origin } = {}) {
  const { client } = await register(at, uris), p = pkce(), c = await consent(at, client, p, {}, origin);
  const r = await at('/authorize', form({ handle: c.handle, decision: 'approve', credential: await gjwt({ email, nonce: c.gnonce }), ...(act ? { act: '1' } : {}) }));
  const loc = r.headers.get('location') || ''; const u = loc ? new URL(loc) : null;
  return { client, p, c, r, loc, code: u && u.searchParams.get('code'), u };
}
const exchange = (at, a, over = {}, origin = HOST) => at('/oauth/token', form({ grant_type: 'authorization_code', code: a.code, redirect_uri: a.client.redirect_uris[0], client_id: a.client.client_id, code_verifier: a.p.verifier, resource: origin + '/mcp', ...over }));
async function connect(at, opt = {}, origin = HOST) { const a = await approve(at, { ...opt, origin }); const r = await exchange(at, a, {}, origin); assert.equal(r.status, 200); return { ...a, tok: await r.json() }; }
const refresh = (at, c, rt, over = {}) => at('/oauth/token', form({ grant_type: 'refresh_token', refresh_token: rt, client_id: c.client.client_id, ...over }));
const oauthKeys = env => [...env.RATE.m.keys()].filter(k => k.startsWith('mcpo:'));

test('switch off or another host: no sign-in path is claimed and nothing is written; through the Worker they answer as any unknown path', async () => {
  const d = mkDeps();
  for (const p of ['/authorize', '/oauth/token', '/oauth/register', '/.well-known/oauth-authorization-server']) assert.equal(isOauthPath(p), true);
  for (const p of ['/oauth', '/oauth/token/', '/authorize/x', '/api/status', '/oauth/revoke']) { assert.equal(isOauthPath(p), false); assert.equal(await mcpOauthRoute(new Request(HOST + p), envOn(), ctx, d), null); }
  for (const env of [{ ADMIN_KEY: KEY, RATE: memKv(store()) }, envOn({ MCP_ON: '0' }), envOn({}, { 'cfg:mcp': 'off' }), envOn({}, { 'cfg:mcp': '{"value":"off"}' })]) {
    const n = env.RATE.m.size;
    for (const [p, init] of [['/authorize?client_id=x', {}], ['/oauth/token', form({ grant_type: 'authorization_code' })], ['/oauth/register', jpost({ redirect_uris: [CLAUDE_CB] })], ['/.well-known/oauth-authorization-server', {}], ['/oauth/token', { method: 'OPTIONS' }]])
      assert.equal(await mcpOauthRoute(new Request(HOST + p, init), env, ctx, d), null, p);
    /* /mcp itself keeps phase A's answer: 404 */
    assert.equal((await mcpOauthRoute(new Request(HOST + '/mcp', rpc('mcpa_' + 'a'.repeat(43), 'tools/list')), env, ctx, d)).status, 404);
    assert.equal(env.RATE.m.size, n); assert.equal(env.RATE.puts.length, 0);
  }
  /* on, but on a host that is not ours */
  assert.equal(await mcpOauthRoute(new Request('https://ishur-webhooks.example.workers.dev/oauth/register', jpost({ redirect_uris: [CLAUDE_CB] })), envOn(), ctx, d), null);
  /* the real entry, switch off: the same answer a path nobody serves gets, and no key of ours appears */
  const off = { ADMIN_KEY: KEY, RATE: memKv(store()) }, at = viaWorker(off);
  for (const [p, init] of [['/oauth/register', jpost({ redirect_uris: [CLAUDE_CB] })], ['/oauth/token', form({ grant_type: 'refresh_token' })], ['/authorize', {}], ['/.well-known/oauth-authorization-server', {}]]) {
    const ours = await at(p, init), other = await at('/oauth-nobody-serves-this', init);
    assert.equal(ours.status, other.status, p); assert.equal(await ours.text(), await other.text(), p);
  }
  assert.equal((await at('/mcp', rpc('', 'tools/list'))).status, 404);
  assert.deepEqual(oauthKeys(off), []);
});

test('metadata: the authorization server (RFC 8414) and the protected resource (RFC 9728) point at each other', async () => {
  const at = viaRoute(envOn(), mkDeps());
  const r = await at('/.well-known/oauth-authorization-server'); assert.equal(r.status, 200); const m = await r.json();
  assert.deepEqual(m, serverMetadata(HOST));
  assert.deepEqual([m.issuer, m.authorization_endpoint, m.token_endpoint, m.registration_endpoint], [HOST, HOST + '/authorize', HOST + '/oauth/token', HOST + '/oauth/register']);
  assert.deepEqual(m.code_challenge_methods_supported, ['S256'], 'S256 only: no plain');
  assert.deepEqual([m.response_types_supported, m.grant_types_supported, m.token_endpoint_auth_methods_supported], [['code'], ['authorization_code', 'refresh_token'], ['none']]);
  assert.deepEqual(m.scopes_supported, ['ishur.read', 'ishur.act']); assert.equal(m.client_id_metadata_document_supported, false);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.equal((await at('/.well-known/oauth-authorization-server', { method: 'POST' })).status, 405);
  const prm = await (await at('/.well-known/oauth-protected-resource/mcp')).json();
  assert.deepEqual([prm.resource, prm.authorization_servers], [HOST + '/mcp', [m.issuer]]);
  /* a preflight for the token-less endpoints; never for the consent page */
  const pre = await at('/oauth/token', { method: 'OPTIONS' }); assert.equal(pre.status, 204); assert.match(pre.headers.get('access-control-allow-headers'), /content-type/);
  assert.equal((await at('/authorize', { method: 'OPTIONS' })).status, 405);
  /* the 401 of /mcp carries the challenge that leads here */
  const un = await at('/mcp', rpc('', 'tools/list')); assert.equal(un.status, 401); assert.equal(un.headers.get('WWW-Authenticate'), challenge(HOST, false));
  assert.equal(un.headers.get('access-control-allow-origin'), null, '/mcp gets no CORS');
});

test('registration: Claude and loopback only, public clients, bounded; the client is kept with a TTL', async () => {
  const env = envOn(), at = viaRoute(env, mkDeps());
  const { r, client } = await register(at, [CLAUDE_CB, LOOP_CB]);
  assert.equal(r.status, 201); assert.match(client.client_id, /^mcpc_[0-9a-f]{32}$/);
  assert.deepEqual([client.redirect_uris, client.token_endpoint_auth_method, client.grant_types, client.response_types, client.client_name], [[CLAUDE_CB, LOOP_CB], 'none', ['authorization_code', 'refresh_token'], ['code'], 'Claude']);
  assert.equal('client_secret' in client, false); assert.equal(typeof client.client_id_issued_at, 'number');
  assert.equal(env.RATE.puts.find(p => p.k === 'mcpo:c:' + client.client_id).ttl, TTL.client);
  /* a client that asks for a secret is registered as a public one and told so */
  const sec = await (await at('/oauth/register', jpost({ redirect_uris: [CLAUDE_CB], token_endpoint_auth_method: 'client_secret_post' }))).json(); assert.equal(sec.token_endpoint_auth_method, 'none'); assert.equal('client_secret' in sec, false);
  for (const [uris, code] of [[['https://evil.example/cb'], 'invalid_redirect_uri'], [['https://claude.ai.evil.example/cb'], 'invalid_redirect_uri'], [['http://claude.ai/cb'], 'invalid_redirect_uri'], [[CLAUDE_CB, 'https://evil.example/cb'], 'invalid_redirect_uri'],
    [[CLAUDE_CB + '#frag'], 'invalid_redirect_uri'], [Array.from({ length: 6 }, (_, i) => CLAUDE_CB + '?n=' + i), 'invalid_redirect_uri'], [[], 'invalid_redirect_uri'], [undefined, 'invalid_redirect_uri']]) {
    const bad = await at('/oauth/register', jpost({ client_name: 'x', redirect_uris: uris })); assert.equal(bad.status, 400, JSON.stringify(uris)); assert.equal((await bad.json()).error, code);
  }
  for (const body of [{ redirect_uris: [CLAUDE_CB], grant_types: ['client_credentials'] }, { redirect_uris: [CLAUDE_CB], grant_types: ['authorization_code', 'password'] }, { redirect_uris: [CLAUDE_CB], response_types: ['token'] }])
    assert.equal((await (await at('/oauth/register', jpost(body))).json()).error, 'invalid_client_metadata');
  assert.equal((await at('/oauth/register', { method: 'POST', body: '{not json' })).status, 400);
  assert.equal((await at('/oauth/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [CLAUDE_CB], pad: 'x'.repeat(9000) }) })).status, 413);
  assert.equal((await at('/oauth/register')).status, 405);
  /* a name cannot carry markup into the consent page */
  const { client: x } = await register(at, [CLAUDE_CB], '<script>alert(1)</script>"\'&'); const c = await consent(at, x, pkce());
  assert.doesNotMatch(c.html, /<script>alert/); assert.match(c.html, /scriptalert\(1\)\/script&#34;&#39;&#38;/);
});

test('rate limit: each sign-in endpoint is counted per IP and answers 429 when over', async () => {
  const seen = [], env = envOn();
  const at = viaRoute(env, mkDeps({ overBudget: async (e, key, limit, win) => { seen.push([key, limit, win]); return true; } }));
  const ip = { 'CF-Connecting-IP': '203.0.113.7' };
  assert.equal((await at('/oauth/register', { ...jpost({ redirect_uris: [CLAUDE_CB] }), headers: { 'content-type': 'application/json', ...ip } })).status, 429);
  const t = await at('/oauth/token', { ...form({ grant_type: 'refresh_token' }), headers: { 'content-type': 'application/x-www-form-urlencoded', ...ip } }); assert.equal(t.status, 429); assert.equal(t.headers.get('retry-after'), '60');
  assert.equal((await at('/authorize?client_id=x', { headers: ip })).status, 429);
  assert.equal((await at('/authorize', { ...form({ handle: 'x' }), headers: { 'content-type': 'application/x-www-form-urlencoded', ...ip } })).status, 429);
  assert.deepEqual(seen, [['rl:mcpo:reg:203.0.113.7', 20, 3600], ['rl:mcpo:token:203.0.113.7', 120, 600], ['rl:mcpo:authz:203.0.113.7', 60, 600], ['rl:mcpo:approve:203.0.113.7', 20, 600]]);
  assert.deepEqual(oauthKeys(env), [], 'a refused request stores nothing');
  /* /mcp and the metadata are not counted (no KV write per call) */
  seen.length = 0; await at('/mcp', rpc('', 'ping')); await at('/.well-known/oauth-authorization-server'); assert.deepEqual(seen, []);
  /* a counter that throws does not fail the request */
  const at2 = viaRoute(envOn(), mkDeps({ overBudget: async () => { throw new Error('kv'); } })); assert.equal((await register(at2)).r.status, 201);
});

test('the authorization request: unknown client and wrong redirect never redirect; PKCE S256, the resource and the scope are checked', async () => {
  const env = envOn(), at = viaRoute(env, mkDeps()), { client } = await register(at, [CLAUDE_CB, LOOP_CB]), p = pkce();
  const get = over => at(authUrl(client, p, over));
  for (const over of [{ client_id: 'mcpc_' + '0'.repeat(32) }, { client_id: 'nope' }, { redirect_uri: 'https://evil.example/cb' }, { redirect_uri: CLAUDE_CB + '/' }, { redirect_uri: CLAUDE_CB + '?x=1' }, { redirect_uri: 'https://CLAUDE.ai/api/mcp/auth_callback' }, { redirect_uri: 'http://127.0.0.1:9999/callback' }, { redirect_uri: '' }]) {
    const r = await get(over); assert.equal(r.status, 400, JSON.stringify(over)); assert.equal(r.headers.get('location'), null);
  }
  const redir = async (over, error) => { const r = await get(over); assert.equal(r.status, 302, error); const u = new URL(r.headers.get('location')); assert.equal(u.origin + u.pathname, CLAUDE_CB); assert.deepEqual([u.searchParams.get('error'), u.searchParams.get('state'), u.searchParams.get('iss'), u.searchParams.get('code')], [error, 'st-123', HOST, null]); };
  await redir({ response_type: 'token' }, 'unsupported_response_type');
  await redir({ code_challenge_method: 'plain' }, 'invalid_request');
  await redir({ code_challenge: '' }, 'invalid_request');
  await redir({ code_challenge: 'short' }, 'invalid_request');
  await redir({ resource: 'https://evil.example/mcp' }, 'invalid_target');
  await redir({ resource: PROD + '/mcp' }, 'invalid_target');
  await redir({ resource: HOST + '/api/board' }, 'invalid_target');
  await redir({ scope: 'admin everything' }, 'invalid_scope');
  assert.deepEqual(oauthKeys(env).filter(k => k.startsWith('mcpo:r:')), [], 'a refused request leaves no pending record');
  assert.deepEqual([resourceOk(HOST + '/mcp', HOST), resourceOk('HTTPS://GO-STAGING.ISHUR.IO/mcp', HOST), resourceOk(HOST + '/mcp/', HOST), resourceOk(HOST, HOST), resourceOk(HOST + '/mcp#x', HOST), resourceOk(HOST + '/mcp?x=1', HOST), resourceOk('nope', HOST)], [true, true, true, false, false, false, false]);
  assert.deepEqual([scopesOf(''), scopesOf('ishur.read'), scopesOf('ishur.act'), scopesOf('ishur.read ishur.act zzz'), scopesOf('zzz')], [['ishur.read'], ['ishur.read'], ['ishur.read', 'ishur.act'], ['ishur.read', 'ishur.act'], null]);

  /* the good request: the page, no resource and no scope asked is fine too */
  for (const over of [{}, { resource: undefined, scope: undefined }]) {
    const q = new URLSearchParams(authUrl(client, p).split('?')[1]); for (const [k, v] of Object.entries(over)) if (v === undefined) q.delete(k);
    const r = await at('/authorize?' + q); assert.equal(r.status, 200);
    const html = await r.text(), csp = r.headers.get('content-security-policy'), nonce = (csp.match(/'nonce-([^']+)'/) || [])[1];
    assert.match(html, /name="handle" value="[A-Za-z0-9_-]{43}"/); assert.match(html, /<span class="host">claude\.ai<\/span>/); assert.match(html, /קריאה בלבד/); assert.match(html, /רק בעלים/);
    assert.ok(html.includes(GCID)); assert.ok(nonce && html.includes(`<script nonce="${nonce}">`)); assert.match(html, /id="ok" name="decision" value="approve" disabled/, 'approve is closed until the Google sign-in');
    assert.doesNotMatch(html, /name="act"/, 'the actions are not offered while their switch is off');
    assert.doesNotMatch(html, new RegExp(p.challenge), 'the request itself stays on the server');
    assert.match(csp, /frame-ancestors 'none'/); assert.match(csp, /default-src 'none'/); assert.equal(r.headers.get('x-frame-options'), 'DENY'); assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('access-control-allow-origin'), null);
  }
  const pend = oauthKeys(env).filter(k => k.startsWith('mcpo:r:')); assert.equal(pend.length, 2);
  assert.equal(env.RATE.puts.find(x => x.k === pend[0]).ttl, TTL.request);
  /* the loopback redirect is called out */
  const lc = await consent(at, { ...client, redirect_uris: [LOOP_CB] }, p); assert.match(lc.html, /127\.0\.0\.1:53682/); assert.match(lc.html, /לאפליקציה במחשב הזה/);
  assert.equal((await at('/authorize', { method: 'PUT' })).status, 405);
});

test('only an owner approves: staff, a switched-off owner, a stranger, a token from the login page, a bad token — no code; deny says so', async () => {
  const env = envOn(), d = mkDeps(), at = viaRoute(env, d), { client } = await register(at), p = pkce();
  const codes = () => oauthKeys(env).filter(k => k.startsWith('mcpo:k:'));
  const c = await consent(at, client, p);
  const send = (cred, extra = {}) => at('/authorize', form({ handle: c.handle, decision: 'approve', credential: cred, ...extra }));
  for (const [cred, words] of [[await gjwt({ email: STAFF, nonce: c.gnonce }), /אינו בעלים/], [await gjwt({ email: GONE, nonce: c.gnonce }), /אינו בעלים/], [await gjwt({ email: 'stranger@example.test', nonce: c.gnonce }), /אינו בעלים/]]) {
    const r = await send(cred); assert.equal(r.status, 403); assert.equal(r.headers.get('location'), null); const html = await r.text(); assert.match(html, words); assert.ok(html.includes(c.handle), 'the same request can be retried with the right account');
  }
  assert.deepEqual(d.audits.map(a => [a.area, a.action, a.ok]), Array(3).fill(['MCP', 'חיבור נדחה: לא בעלים', false]));
  assert.match(d.audits[0].detail, /^staff@example\.test · Claude$/);
  /* the owner's own Google token, but not made on this page for this request */
  let r = await send(await gjwt({})); assert.equal(r.status, 403); assert.match(await r.text(), /לא שייכת לבקשה הזאת/);
  assert.deepEqual(codes(), []);
  /* the fifth failed try ends the request */
  r = await send(await gjwt({ nonce: 'f'.repeat(32) })); assert.equal(r.status, 403); assert.doesNotMatch(await r.text(), /name="handle"/);
  assert.equal((await send(await gjwt({ nonce: c.gnonce }))).status, 400, 'the handle is gone, even for the owner');
  assert.deepEqual(codes(), []);

  const c2 = await consent(at, client, p), send2 = cred => at('/authorize', form({ handle: c2.handle, decision: 'approve', credential: cred }));
  for (const cred of ['', 'not.a.jwt', (await gjwt({ nonce: c2.gnonce })).slice(0, -6) + 'AAAAAA', await gjwt({ nonce: c2.gnonce, aud: 'someone-else' }), await gjwt({ nonce: c2.gnonce, exp: 1 }), await gjwt({ nonce: c2.gnonce, email_verified: false })].slice(0, 4)) {
    const x = await send2(cred); assert.equal(x.status, 403); assert.equal(x.headers.get('location'), null);
  }
  assert.deepEqual(codes(), []);
  /* deny: back to the client with access_denied, and the request is over */
  const c3 = await consent(at, client, p);
  r = await at('/authorize', form({ handle: c3.handle, decision: 'deny' })); assert.equal(r.status, 302);
  const u = new URL(r.headers.get('location')); assert.deepEqual([u.origin + u.pathname, u.searchParams.get('error'), u.searchParams.get('state'), u.searchParams.get('code')], [CLAUDE_CB, 'access_denied', 'st-123', null]);
  assert.equal((await at('/authorize', form({ handle: c3.handle, decision: 'approve', credential: await gjwt({ nonce: c3.gnonce }) }))).status, 400);
  /* unknown or malformed handle; a form cannot name its own redirect */
  for (const h of ['', 'x', 'A'.repeat(43)]) assert.equal((await at('/authorize', form({ handle: h, decision: 'approve', credential: await gjwt({}) }))).status, 400);
  const c4 = await consent(at, client, p);
  r = await at('/authorize', form({ handle: c4.handle, decision: 'approve', credential: await gjwt({ nonce: c4.gnonce }), redirect_uri: 'https://evil.example/cb', client_id: 'x', state: 'evil', code_challenge: 'x', scope: 'ishur.act', act: '1' }));
  assert.equal(r.status, 302); const ok = new URL(r.headers.get('location'));
  assert.deepEqual([ok.origin + ok.pathname, ok.searchParams.get('state'), ok.searchParams.get('iss')], [CLAUDE_CB, 'st-123', HOST]); assert.match(ok.searchParams.get('code'), /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await at('/authorize', form({ handle: c4.handle, decision: 'approve', credential: await gjwt({ nonce: c4.gnonce }) }))).status, 400, 'a handle approves once');
  assert.deepEqual(d.audits.at(-1), { area: 'MCP', action: 'חיבור אושר (קריאה)', ok: true, detail: OWNER + ' · Claude · claude.ai' });
  const rec = JSON.parse(env.RATE.m.get(codes()[0])); assert.deepEqual(rec.scopes, ['ishur.read'], 'act asked while its switch is off is not granted');
});

test('the code: PKCE, the redirect, the client and the host must match; it lives 2 minutes and works once; a second use ends the grant', async () => {
  const env = envOn(), at = viaRoute(env, mkDeps());
  const a = await approve(at);
  const bad = async (over, why) => { const r = await exchange(at, a, over); assert.equal(r.status, 400, why); const j = await r.json(); assert.equal(j.error, 'invalid_grant', why); return j; };
  await bad({ code_verifier: 'wrong-' + a.p.verifier }, 'wrong verifier');
  await bad({ code_verifier: '' }, 'no verifier');
  await bad({ code_verifier: a.p.challenge }, 'the challenge is not the verifier');
  await bad({ redirect_uri: LOOP_CB }, 'another redirect');
  await bad({ redirect_uri: '' }, 'no redirect');
  await bad({ client_id: 'mcpc_' + 'b'.repeat(32) }, 'another client');
  await bad({ code: 'A'.repeat(43) }, 'unknown code');
  assert.equal((await (await exchange(at, a, { resource: 'https://evil.example/mcp' })).json()).error, 'invalid_target');
  assert.equal((await exchange(at, a, { client_id: '' })).status, 401);
  assert.equal((await (await at('/oauth/token', form({ grant_type: 'password', client_id: a.client.client_id }))).json()).error, 'unsupported_grant_type');
  assert.equal((await at('/oauth/token', jpost({ grant_type: 'authorization_code', code: a.code, client_id: a.client.client_id }))).status, 400, 'JSON is not a token request');
  assert.equal((await at('/oauth/token')).status, 405);
  /* the code made on staging is not good on production */
  assert.equal((await (await at('/oauth/token', form({ grant_type: 'authorization_code', code: a.code, redirect_uri: CLAUDE_CB, client_id: a.client.client_id, code_verifier: a.p.verifier }), PROD)).json()).error, 'invalid_target');
  /* the failures above did not burn it; now the real exchange */
  const ckey = 'mcpo:k:' + await hashHex(a.code); assert.equal(env.RATE.puts.find(x => x.k === ckey).ttl, 120);
  const r = await exchange(at, a); assert.equal(r.status, 200); const tok = await r.json();
  assert.deepEqual(Object.keys(tok).sort(), ['access_token', 'expires_in', 'refresh_token', 'scope', 'token_type']);
  assert.deepEqual([tok.token_type, tok.expires_in, tok.scope], ['bearer', 3600, 'ishur.read']); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match(tok.access_token, /^mcpa_[A-Za-z0-9_-]{43}$/); assert.match(tok.refresh_token, /^mcpr_[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/);
  assert.equal((await at('/mcp', rpc(tok.access_token, 'ping'))).status, 200);
  /* the second use: refused, and what the first use made stops working */
  await bad({}, 'reuse');
  assert.equal((await at('/mcp', rpc(tok.access_token, 'ping'))).status, 401);
  assert.equal((await (await refresh(at, a, tok.refresh_token)).json()).error, 'invalid_grant');

  /* an expired code */
  const b = await approve(at), bkey = 'mcpo:k:' + await hashHex(b.code), rec = JSON.parse(env.RATE.m.get(bkey));
  assert.ok(rec.exp - Date.now() <= 120000 && rec.exp - Date.now() > 110000);
  env.RATE.m.set(bkey, JSON.stringify({ ...rec, exp: Date.now() - 1 }));
  const e = await exchange(at, b); assert.equal((await e.json()).error_description, 'the code has expired'); assert.equal(env.RATE.m.has(bkey), false);
  /* the owner is switched off between the approval and the exchange */
  const c = await approve(at); await env.RATE.put('user:' + OWNER, JSON.stringify({ email: OWNER, role: 'owner', active: false }));
  assert.equal((await (await exchange(at, c)).json()).error, 'invalid_grant'); assert.deepEqual(oauthKeys(env).filter(k => k.startsWith('mcpo:a:')).length, 1, 'no new token was made');
});

test('at rest: codes and tokens are kept only as hashes, each with a TTL; nothing of them reaches the journal', async () => {
  const env = envOn(), d = mkDeps(), at = viaRoute(env, d), c = await connect(at);
  const r2 = await (await refresh(at, c, c.tok.refresh_token)).json();
  const secrets = [c.code, c.c.handle, c.tok.access_token, c.tok.refresh_token, c.tok.refresh_token.split('.')[1], r2.access_token, r2.refresh_token, r2.refresh_token.split('.')[1], c.p.verifier];
  const dump = JSON.stringify([...env.RATE.m.entries()]) + JSON.stringify(d.audits);
  for (const s of secrets) assert.equal(dump.includes(s), false);
  assert.ok(env.RATE.m.has('mcpo:a:' + await hashHex(c.tok.access_token)));
  const grant = JSON.parse(env.RATE.m.get('mcpo:g:' + c.tok.refresh_token.slice(5, 37)));
  assert.equal(grant.rt, await hashHex(r2.refresh_token)); assert.equal(grant.prev, await hashHex(c.tok.refresh_token)); assert.deepEqual([grant.email, grant.resource, grant.scopes], [OWNER, HOST + '/mcp', ['ishur.read']]);
  for (const p of env.RATE.puts.filter(x => x.k.startsWith('mcpo:'))) assert.ok(p.ttl >= 60 && p.ttl <= TTL.client, p.k.slice(0, 7) + ' has a TTL');
  assert.deepEqual([...new Set(env.RATE.puts.filter(x => x.k.startsWith('mcpo:a:')).map(x => x.ttl))], [3600]);
  assert.deepEqual([...new Set(env.RATE.puts.filter(x => x.k.startsWith('mcpo:g:')).map(x => x.ttl))], [90 * 86400]);
  /* this file never logs */
  const src = readFileSync(new URL('../mcp-oauth.js', import.meta.url), 'utf8'); assert.doesNotMatch(src, /console\.(log|warn|error|info)/); assert.doesNotMatch(src, /\.RATE\.list\(/, 'nothing is counted by listing keys');
});

test('the access token: one hour, this host only, an active owner only; an expired, foreign, made-up or ended one is 401', async () => {
  const env = envOn(), at = viaRoute(env, mkDeps()), c = await connect(at), A = c.tok.access_token;
  assert.equal((await at('/mcp', rpc(A, 'ping'))).status, 200);
  assert.deepEqual(await resolveToken(env, A, new Request(HOST + '/mcp')), { email: OWNER, scope: ['ishur.read'], grant: c.tok.refresh_token.slice(5, 37) });
  /* the audience: the same store behind the other host refuses it */
  const foreign = await at('/mcp', rpc(A, 'ping'), PROD); assert.equal(foreign.status, 401); assert.equal(foreign.headers.get('WWW-Authenticate'), challenge(PROD, true));
  assert.equal(await resolveToken(env, A, new Request(PROD + '/mcp')), null);
  for (const t of ['mcpa_' + 'a'.repeat(43), A.slice(0, -1) + (A.endsWith('A') ? 'B' : 'A'), A + 'x', c.tok.refresh_token, KEY, 'us.' + 'a'.repeat(64), await gjwt({})]) assert.equal((await at('/mcp', rpc(t, 'ping'))).status, 401);
  assert.equal((await at('/mcp?access_token=' + A, rpc('', 'ping'))).status, 401, 'a token in the URL is not read');
  /* expired */
  const akey = 'mcpo:a:' + await hashHex(A), rec = JSON.parse(env.RATE.m.get(akey));
  assert.ok(rec.exp - Date.now() <= 3600000 && rec.exp - Date.now() > 3590000);
  env.RATE.m.set(akey, JSON.stringify({ ...rec, exp: Date.now() - 1 }));
  const ex = await at('/mcp', rpc(A, 'ping')); assert.equal(ex.status, 401); assert.match(ex.headers.get('WWW-Authenticate'), /error="invalid_token"/);
  env.RATE.m.set(akey, JSON.stringify(rec)); assert.equal((await at('/mcp', rpc(A, 'ping'))).status, 200);
  /* the owner becomes staff on the users screen: the next call is refused (mcp.js re-reads the user) */
  await env.RATE.put('user:' + OWNER, JSON.stringify({ email: OWNER, role: 'staff', active: true }));
  assert.equal((await at('/mcp', rpc(A, 'ping'))).status, 403);
  await env.RATE.put('user:' + OWNER, store()['user:' + OWNER]);
  /* the grant is ended: its access token dies with it */
  env.RATE.m.delete('mcpo:g:' + rec.grant); assert.equal((await at('/mcp', rpc(A, 'ping'))).status, 401);
  /* the switch goes off: 404, token or not */
  await env.RATE.put('cfg:mcp', 'off'); assert.equal((await at('/mcp', rpc(A, 'ping'))).status, 404);
});

test('the refresh token: replaced on every use; the one before works until the new one is used; older ones, another client, more scope, an ended owner are refused', async () => {
  const env = envOn(), at = viaRoute(env, mkDeps()), c = await connect(at), R0 = c.tok.refresh_token;
  let r = await refresh(at, c, R0); assert.equal(r.status, 200); const t1 = await r.json();
  assert.notEqual(t1.refresh_token, R0); assert.notEqual(t1.access_token, c.tok.access_token); assert.deepEqual([t1.expires_in, t1.scope, t1.token_type], [3600, 'ishur.read', 'bearer']);
  assert.equal((await at('/mcp', rpc(t1.access_token, 'ping'))).status, 200);
  /* the answer was lost: Claude sends R0 again and gets a new pair */
  r = await refresh(at, c, R0); assert.equal(r.status, 200); const t1b = await r.json(); assert.notEqual(t1b.refresh_token, t1.refresh_token);
  assert.equal((await (await refresh(at, c, t1.refresh_token)).json()).error, 'invalid_grant', 'the pair that was lost is not good any more');
  /* the new one is used: R0 is now two steps back and dead */
  r = await refresh(at, c, t1b.refresh_token); assert.equal(r.status, 200); const t2 = await r.json();
  assert.equal((await (await refresh(at, c, R0)).json()).error, 'invalid_grant');
  assert.equal((await refresh(at, c, t1b.refresh_token)).status, 200, 'one step back still works');
  const cur = async () => { const g = JSON.parse(env.RATE.m.get('mcpo:g:' + R0.slice(5, 37))); return g; };
  /* wrong shapes and wrong owners of the token */
  const t3 = await (await refresh(at, c, t1b.refresh_token)).json();
  for (const [rt, over, err] of [['', {}, 'invalid_grant'], ['mcpr_' + '0'.repeat(32) + '.' + 'A'.repeat(43), {}, 'invalid_grant'], [R0.slice(0, 38) + 'A'.repeat(43), {}, 'invalid_grant'], [c.tok.access_token, {}, 'invalid_grant'],
    [t3.refresh_token, { client_id: 'mcpc_' + 'c'.repeat(32) }, 'invalid_grant'], [t3.refresh_token, { scope: 'ishur.read ishur.act' }, 'invalid_scope'], [t3.refresh_token, { resource: 'https://evil.example/mcp' }, 'invalid_target']]) {
    const x = await refresh(at, c, rt, over); assert.equal(x.status, 400); assert.equal((await x.json()).error, err, JSON.stringify(over));
  }
  assert.equal((await (await at('/oauth/token', form({ grant_type: 'refresh_token', refresh_token: t3.refresh_token, client_id: c.client.client_id }), PROD)).json()).error, 'invalid_target', 'the other host');
  assert.equal((await refresh(at, c, t3.refresh_token, { scope: 'ishur.read' })).status, 200, 'the same scope may be named');
  /* 180 days at most */
  const g = await cur(); assert.ok(g.max - g.at === 180 * 86400 * 1000);
  /* revoke-before: grants made before the mark do not renew */
  const d2 = await connect(at);
  await env.RATE.put('cfg:mcp_revoke_before', new Date(Date.now() + 1000).toISOString());
  assert.equal((await (await refresh(at, d2, d2.tok.refresh_token)).json()).error, 'invalid_grant'); assert.equal(env.RATE.m.has('mcpo:g:' + d2.tok.refresh_token.slice(5, 37)), false);
  assert.equal((await at('/mcp', rpc(d2.tok.access_token, 'ping'))).status, 401, 'and its access token ends with the grant');
  env.RATE.m.delete('cfg:mcp_revoke_before');
  /* the owner is switched off: the refresh is refused and the grant removed */
  const e = await connect(at); await env.RATE.put('user:' + OWNER, JSON.stringify({ email: OWNER, role: 'owner', active: false }));
  assert.equal((await (await refresh(at, e, e.tok.refresh_token)).json()).error, 'invalid_grant'); assert.equal(env.RATE.m.has('mcpo:g:' + e.tok.refresh_token.slice(5, 37)), false);
  await env.RATE.put('user:' + OWNER, store()['user:' + OWNER]);
  /* past its last day */
  const f = await connect(at), fk = 'mcpo:g:' + f.tok.refresh_token.slice(5, 37); env.RATE.m.set(fk, JSON.stringify({ ...JSON.parse(env.RATE.m.get(fk)), max: Date.now() - 1 }));
  assert.equal((await (await refresh(at, f, f.tok.refresh_token)).json()).error, 'invalid_grant');
});

test('the second scope: offered on the consent page only while its own switch is open, granted only when the owner ticks it', async () => {
  assert.deepEqual(SCOPES, ['ishur.read', 'ishur.act']); assert.equal(ACT_SCOPE, 'ishur.act');
  for (const env of [envOn(), envOn({ MCP_ACT_ON: '0' }), envOn({ MCP_ACT_ON: '1' }, { 'cfg:mcp_act': 'off' }), envOn({ MCP_ACT_ON: '1', MCP_ON: '0' }), envOn({ MCP_ACT_ON: '1' }, { 'cfg:mcp': 'off' }), { MCP_ON: '1', MCP_ACT_ON: '1', RATE: { get: async () => { throw new Error('kv'); } } }]) assert.equal(await actOn(env), false);
  const env = envOn({ MCP_ACT_ON: '1' }); assert.equal(await actOn(env), true);
  const at = viaRoute(env, mkDeps());
  const { client } = await register(at), c = await consent(at, client, pkce());
  assert.match(c.html, /<input type="checkbox" name="act" value="1">/); assert.doesNotMatch(c.html, /name="act" value="1" checked/, 'not ticked for him'); assert.match(c.html, /גם פעולות/); assert.match(c.html, /קריאה בלבד/);
  const plain = await connect(at); assert.equal(plain.tok.scope, 'ishur.read');
  const both = await connect(at, { act: true }); assert.equal(both.tok.scope, 'ishur.read ishur.act');
  assert.deepEqual((await resolveToken(env, both.tok.access_token, new Request(HOST + '/mcp'))).scope, ['ishur.read', 'ishur.act']);
  assert.equal((await (await refresh(at, both, both.tok.refresh_token)).json()).scope, 'ishur.read ishur.act');
  assert.equal((await (await refresh(at, plain, plain.tok.refresh_token, { scope: 'ishur.read ishur.act' })).json()).error, 'invalid_scope');
});

test('end to end through the real Worker entry: register, authorize as the owner, token, initialize, tools/list, a tool call, refresh', async () => {
  const env = envOn(), at = viaWorker(env);
  /* 1. Claude calls /mcp with nothing and is told where to look */
  let r = await at('/mcp', rpc('', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } }));
  assert.equal(r.status, 401); const www = r.headers.get('WWW-Authenticate'); assert.equal(www, challenge(PROD, false));
  const prmUrl = /resource_metadata="([^"]+)"/.exec(www)[1], prm = await (await worker.fetch(new Request(prmUrl), env, ctx)).json();
  assert.equal(prm.resource, PROD + '/mcp');
  const asm = await (await worker.fetch(new Request(prm.authorization_servers[0] + '/.well-known/oauth-authorization-server'), env, ctx)).json();
  assert.ok(asm.code_challenge_methods_supported.includes('S256'));
  const pathOf = u => { const x = new URL(u); assert.equal(x.origin, PROD); return x.pathname; };
  /* 2. register */
  r = await at(pathOf(asm.registration_endpoint), jpost({ client_name: 'Claude', redirect_uris: [CLAUDE_CB], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }));
  assert.equal(r.status, 201); const client = await r.json();
  /* 3. authorize: the consent page, the owner signs in with Google on it and approves */
  const p = pkce(), state = b64u(randomBytes(8));
  r = await at(pathOf(asm.authorization_endpoint) + '?' + new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: CLAUDE_CB, scope: /scope="([^"]+)"/.exec(www)[1], state, code_challenge: p.challenge, code_challenge_method: 'S256', resource: prm.resource }));
  assert.equal(r.status, 200); assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff'); assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const html = await r.text(), handle = /name="handle" value="([^"]+)"/.exec(html)[1], gnonce = /nonce:"([0-9a-f]{32})"/.exec(html)[1];
  r = await at('/authorize', form({ handle, decision: 'approve', credential: await gjwt({ email: STAFF, nonce: gnonce }) })); assert.equal(r.status, 403, 'a staff account cannot approve');
  r = await at('/authorize', form({ handle, decision: 'approve', credential: await gjwt({ nonce: gnonce }) })); assert.equal(r.status, 302);
  const cb = new URL(r.headers.get('location')); assert.deepEqual([cb.origin + cb.pathname, cb.searchParams.get('state'), cb.searchParams.get('iss')], [CLAUDE_CB, state, asm.issuer]);
  /* 4. token */
  const tokenPath = pathOf(asm.token_endpoint);
  r = await at(tokenPath, form({ grant_type: 'authorization_code', code: cb.searchParams.get('code'), redirect_uri: CLAUDE_CB, client_id: client.client_id, code_verifier: 'x'.repeat(43), resource: prm.resource })); assert.equal(r.status, 400, 'bad PKCE');
  r = await at(tokenPath, form({ grant_type: 'authorization_code', code: cb.searchParams.get('code'), redirect_uri: CLAUDE_CB, client_id: client.client_id, code_verifier: p.verifier, resource: prm.resource }));
  assert.equal(r.status, 200); const tok = await r.json(); assert.equal(tok.scope, 'ishur.read');
  /* 5. the MCP session */
  const mcp = async (t, method, params) => { const x = await at('/mcp', rpc(t, method, params)); return { status: x.status, j: x.status === 200 ? await x.json() : null }; };
  const init = await mcp(tok.access_token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
  assert.equal(init.status, 200); assert.deepEqual([init.j.result.protocolVersion, init.j.result.serverInfo.name], ['2025-06-18', 'ishur']);
  assert.equal((await at('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + tok.access_token }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).status, 202);
  const list = await mcp(tok.access_token, 'tools/list'); assert.equal(list.j.result.tools.length, 10); assert.ok(list.j.result.tools.every(t => t.annotations.readOnlyHint === true));
  const health = await mcp(tok.access_token, 'tools/call', { name: 'health', arguments: {} });
  assert.equal(health.j.result.isError, false); assert.equal(JSON.parse(health.j.result.content[0].text).worker, 'ishur-webhooks');
  const flags = await mcp(tok.access_token, 'tools/call', { name: 'event_flags', arguments: {} });
  assert.deepEqual(JSON.parse(flags.j.result.content[0].text), { paused_all: false }, 'a read that goes through the back office\'s own handler, as the owner');
  /* 6. refresh: a new pair works, the journal has the approval and the call, and no token */
  r = await at(tokenPath, form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: client.client_id, resource: prm.resource })); assert.equal(r.status, 200); const tok2 = await r.json();
  assert.notEqual(tok2.access_token, tok.access_token); assert.notEqual(tok2.refresh_token, tok.refresh_token);
  assert.equal((await mcp(tok2.access_token, 'ping')).status, 200);
  assert.equal((await mcp('mcpa_' + 'z'.repeat(43), 'ping')).status, 401);
  const dump = JSON.stringify([...env.RATE.m.entries()]);
  for (const s of [tok.access_token, tok.refresh_token, tok2.access_token, tok2.refresh_token, cb.searchParams.get('code'), p.verifier]) assert.equal(dump.includes(s), false);
  /* the rest of the Worker is as it was */
  const h = await at('/api/health'); assert.equal(h.status, 200); assert.equal((await h.json()).worker, 'ishur-webhooks');
});

test('wiring: the sign-in route sits right before mcp.js\'s own line, adds the resolver itself, and the switch stays off in the repo', () => {
  const idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8'), src = readFileSync(new URL('../mcp-oauth.js', import.meta.url), 'utf8'), toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(idx, /\{ const og = await mcpOauthRoute\(request, env, ctx, mcpOauthDeps\(\)\); if \(og\) return hardenResponse\(og\); \}[^\n]*\n\s+\{ const mr = await mcpRoute\(request, env, ctx, mcpDeps\(\)\);/);
  assert.match(idx, /function mcpOauthDeps\(\) \{\n  return \{ \.\.\.mcpDeps\(\), overBudget, /);
  assert.match(src, /mcpRoute\(request, env, ctx, \{ \.\.\.deps, resolveToken, actions \}\)/);
  assert.deepEqual([...src.matchAll(/^import .* from '([^']+)';/gm)].map(m => m[1]), ['./mcp.js', './auth.js', './mcp-actions.js'], 'no OAuth library, nothing that needs cloudflare:workers');
  assert.doesNotMatch(toml, /^\s*MCP_(ACT_)?ON\s*=/m);
});
