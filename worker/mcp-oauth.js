/* 16/12/2026 Richard: the sign-in layer of the MCP server (mcp.js), so Claude can add https://go.ishur.io/mcp as a
   custom connector. This is the "OAuth glue" mcp.js waits for: it serves the authorization server and hands
   `resolveToken` to mcpRoute. Written by hand on the Worker's own KV (env.RATE, keys under mcpo:) because the library
   the Garmin connector uses (@cloudflare/workers-oauth-provider) imports cloudflare:workers and cannot load under
   `node --test`; the paths, metadata, answers and lifetimes are the library's, so a client sees the same server.

   MCP authorization spec 2025-11-25 (OAuth 2.1, RFC 8414, RFC 7591, RFC 9728, RFC 8707):
     GET  /.well-known/oauth-protected-resource[/mcp]   mcp.js, unchanged
     GET  /.well-known/oauth-authorization-server       metadata (S256 only, public clients only)
     POST /oauth/register                               dynamic client registration; only Claude's callback or a loopback
     GET  /authorize                                    the consent page (Google sign-in, owners only)
     POST /authorize                                    approve / deny
     POST /oauth/token                                  authorization_code (PKCE S256) and refresh_token (rotating)

   What protects it:
     1. OFF with the same switch as mcp.js (MCP_ON = "1" and KV cfg:mcp is not "off"), on the same two hosts. When off,
        none of the sign-in paths is claimed: the Worker answers them exactly as it did before this file existed.
     2. Only an ACTIVE OWNER (user:<email>, role owner) can approve, proven by a fresh Google sign-in on the consent
        page itself: the back-office client id, verified by auth.js, and bound to this one request by a nonce.
        Re-checked when the code is exchanged, on every refresh and (mcp.js) on every call.
     3. redirect_uri must equal a registered one, character for character. PKCE S256 is required. A code lives 2
        minutes and works once; a second use ends the grant it made. An access token lives 1 hour. A refresh token is
        replaced on every use (the one before it stays good until the new one is used, as in the library, so a lost
        answer does not disconnect Claude); 90 days idle, 180 days at most.
     4. A token is bound to this host's /mcp (the audience) and is refused on the other host.
     5. Codes and tokens are kept only as SHA-256 hashes, each with its own TTL. Nothing here writes a log line with a
        token, a code or a phone in it; the journal gets "who approved which app".
     6. Every sign-in endpoint is counted per IP (deps.overBudget).
   KV is not a transaction store: "works once" holds within one location at once and everywhere within about a minute.
   End every connection at once: put an ISO time in KV cfg:mcp_revoke_before (grants made before it stop refreshing; their
   access tokens run out within the hour), or switch the server off. */
import { mcpRoute, mcpOn, isMcpPath, ownerUser, ownerFromGoogle, registrationGate, MCP_SCOPE, MCP_HOSTS } from './mcp.js';
import { parseJwt, normEmail } from './auth.js';

export const ACT_SCOPE = 'ishur.act';
export const SCOPES = [MCP_SCOPE, ACT_SCOPE];
const AS_META = '/.well-known/oauth-authorization-server';
export const OAUTH_PATHS = ['/authorize', '/oauth/token', '/oauth/register', AS_META];
export const isOauthPath = p => OAUTH_PATHS.includes(p);
export const TTL = { request: 600, code: 120, access: 3600, refreshIdle: 90 * 86400, refreshMax: 180 * 86400, client: 400 * 86400 };
const K = { client: 'mcpo:c:', request: 'mcpo:r:', code: 'mcpo:k:', grant: 'mcpo:g:', access: 'mcpo:a:' };

/* ── small tools ──────────────────────────────────────────────────────────── */
const enc = new TextEncoder();
const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
const randHex = n => [...rand(n)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async s => crypto.subtle.digest('SHA-256', enc.encode(String(s)));
export const hashHex = async s => [...new Uint8Array(await sha(s))].map(b => b.toString(16).padStart(2, '0')).join('');
export const s256 = async verifier => b64u(await sha(verifier));
const same = (a, b) => { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const kvGet = async (env, key) => { try { const v = await env.RATE.get(key); return v ? JSON.parse(v) : null; } catch { return null; } };
const kvPut = (env, key, val, ttl) => env.RATE.put(key, JSON.stringify(val), { expirationTtl: Math.max(60, Math.round(ttl)) });
const kvDel = (env, key) => env.RATE.delete(key).catch(() => {});
const NO_STORE = { 'cache-control': 'no-store', pragma: 'no-cache' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, authorization, mcp-protocol-version', 'access-control-max-age': '86400' };   /* public, token-less endpoints a browser client (MCP Inspector) reads; never /authorize, never /mcp */
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...NO_STORE, ...CORS, ...headers } });
const oerr = (error, description, status = 400) => json({ error, error_description: description }, status);
const text = (msg, status) => new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...NO_STORE } });
const ipOf = request => String(request.headers.get('CF-Connecting-IP') || '').trim() || 'x';
async function tooMany(deps, env, request, name, limit, windowSec) {
  if (typeof deps.overBudget !== 'function') return false;
  try { return !!(await deps.overBudget(env, 'rl:mcpo:' + name + ':' + ipOf(request), limit, windowSec)); } catch { return false; }   /* a counter that cannot be written never fails the request it counts (index.js overBudget) */
}
const slow = () => json({ error: 'slow_down', error_description: 'too many requests' }, 429, { 'retry-after': '60' });
const journal = (deps, env, ctx, rec) => { if (!deps.audit) return; const job = Promise.resolve().then(() => deps.audit(env, { area: 'MCP', ...rec })).catch(() => {}); if (ctx && ctx.waitUntil) ctx.waitUntil(job); return job; };

/* the audience: this host's MCP endpoint. A client may name it with another letter case or a closing slash. */
const resourceOf = origin => origin + '/mcp';
export function resourceOk(value, origin) {
  let u; try { u = new URL(String(value)); } catch { return false; }
  if (u.hash || u.search || u.username || u.password) return false;
  return u.origin === origin && (u.pathname === '/mcp' || u.pathname === '/mcp/');
}
/* the scopes a request may get: the known ones it names; none named = read. → null when it names only unknown ones */
export function scopesOf(value) {
  const asked = String(value || '').split(/\s+/).filter(Boolean);
  if (!asked.length) return [MCP_SCOPE];
  const known = SCOPES.filter(s => asked.includes(s));
  return known.length ? [...new Set([MCP_SCOPE, ...known])] : null;   /* act never comes without read */
}
/* the second switch: the action tools (mcp-actions.js). Off unless MCP_ACT_ON = "1"; KV cfg:mcp_act = off closes it without a deploy. */
export async function actOn(env) {
  if (!env || env.MCP_ACT_ON !== '1' || !(await mcpOn(env))) return false;
  let v = ''; try { v = String((await env.RATE.get('cfg:mcp_act')) || '').trim(); } catch { return false; }
  if (v.startsWith('{')) { try { v = String(JSON.parse(v).value || ''); } catch { v = 'off'; } }
  return v !== 'off';
}

/* ── metadata (RFC 8414) ──────────────────────────────────────────────────── */
export const serverMetadata = origin => ({
  issuer: origin, authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/oauth/token', registration_endpoint: origin + '/oauth/register',
  protected_resources: [resourceOf(origin)], scopes_supported: SCOPES, response_types_supported: ['code'], response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'], token_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'],
  authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: false,
});

/* ── POST /oauth/register (RFC 7591) ──────────────────────────────────────── */
async function register(request, env, deps) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST, OPTIONS' } });
  if (await tooMany(deps, env, request, 'reg', 20, 3600)) return slow();
  const raw = await request.text().catch(() => '');
  if (raw.length > 8192) return oerr('invalid_client_metadata', 'the registration is too large', 413);
  let m; try { m = JSON.parse(raw); } catch { m = null; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return oerr('invalid_client_metadata', 'a JSON object is required');
  const refused = registrationGate({ clientMetadata: m });
  if (refused) return oerr(refused.code || 'invalid_redirect_uri', refused.description);
  const uris = m.redirect_uris.map(String);
  if (uris.length > 5 || uris.some(u => u.length > 300 || u.includes('#'))) return oerr('invalid_redirect_uri', 'at most 5 redirect_uris, each without a fragment');
  if (m.grant_types != null && (!Array.isArray(m.grant_types) || !m.grant_types.includes('authorization_code') || m.grant_types.some(g => !['authorization_code', 'refresh_token'].includes(g)))) return oerr('invalid_client_metadata', 'grant_types may be authorization_code and refresh_token');
  if (m.response_types != null && (!Array.isArray(m.response_types) || m.response_types.some(t => t !== 'code'))) return oerr('invalid_client_metadata', 'response_types may be code');
  const id = 'mcpc_' + randHex(16), at = Math.floor(Date.now() / 1000);
  const client = { id, name: String(m.client_name || 'MCP client').replace(/[\u0000-\u001f<>]/g, '').slice(0, 80), uris, at };
  await kvPut(env, K.client + id, client, TTL.client);
  /* every client here is a public one (no secret): Claude asks for "none", and a client that asked for a secret is told it got none */
  return json({ client_id: id, redirect_uris: uris, client_name: client.name, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', client_id_issued_at: at }, 201);
}

/* ── /authorize ───────────────────────────────────────────────────────────── */
const PAGE_HEADERS = nonce => ({ 'content-type': 'text/html; charset=utf-8', ...NO_STORE, 'x-frame-options': 'DENY', 'cross-origin-opener-policy': 'same-origin-allow-popups', 'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}' https://accounts.google.com/gsi/client; frame-src https://accounts.google.com/gsi/; connect-src https://accounts.google.com/gsi/; style-src 'unsafe-inline' https://accounts.google.com/gsi/style; img-src data:; frame-ancestors 'none'; base-uri 'none'` });
const READS = 'אירועים ופרטיהם, רשימות אורחים (שם, תשובה, שולחן; טלפון רק 4 ספרות אחרונות), לוח השליחות, ביקורת סבבים, עצירות, משימות צוות, יומן שיחות, הכנסות והוצאות.';
const ACTS = 'שליחת הודעת WhatsApp ללקוח או לליד מהקו של נועה, הערה וסטטוס של ליד, הגדרות אירוע, תשובת אורח, משימת צוות. כל פעולה מוצגת קודם לאישור שלך ועוברת את כל הכללים של המערכת (שעות שקטות, שבת, תבניות, תקרות).';
export function consentPage({ handle, clientName, redirectHost, loopback, googleClientId, gNonce, scopes, actOpen, note = '' }, nonce) {
  const act = scopes.includes(ACT_SCOPE) && actOpen;
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark">
<title>חיבור Claude · ishur.io</title>
<style>:root{--ink:#1B2620;--ink2:#4E5C55;--paper:#FBFAF7;--card:#fff;--line:#E1E4DE;--pine:#0F4C35;--on:#fff;--warn:#A8402F}
@media (prefers-color-scheme:dark){:root{--ink:#E8ECE9;--ink2:#B5BFB9;--paper:#121815;--card:#1A221E;--line:#2C3832;--pine:#6FBF9B;--on:#121815;--warn:#E08A7B}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,-apple-system,'Segoe UI',Arial,sans-serif;padding:1rem}
main{width:min(440px,100%);background:var(--card);border:1px solid var(--line);border-radius:8px;padding:1.5rem 1.4rem}
h1{font-size:1.25rem;margin:0 0 .6rem;color:var(--pine)}h2{font-size:.95rem;margin:1.1rem 0 .2rem}p{margin:.35rem 0;color:var(--ink2);font-size:.92rem}
.host{direction:ltr;unicode-bidi:isolate;font-weight:600;color:var(--ink)}.warn{color:var(--warn)}.box{border:1px solid var(--line);border-radius:8px;padding:.7rem .85rem;margin:.6rem 0}
label.chk{display:flex;gap:.6rem;align-items:flex-start;min-height:44px;cursor:pointer;color:var(--ink)}label.chk input{width:1.25rem;height:1.25rem;margin-top:.15rem;flex:none}
#gbtn{display:flex;justify-content:center;min-height:44px;margin:1rem 0 .4rem}#who{direction:ltr;unicode-bidi:isolate;font-weight:600}
.acts{display:flex;gap:.6rem;margin-top:1rem}button{font:inherit;min-height:44px;padding:0 1.2rem;border-radius:8px;border:1px solid var(--pine);background:var(--pine);color:var(--on);cursor:pointer;flex:1}
button.no{background:transparent;color:var(--ink);border-color:var(--line)}button:disabled{opacity:.45;cursor:default}[hidden]{display:none!important}</style></head>
<body><main>
<h1>לחבר את ${esc(clientName)} ל-ishur.io?</h1>
<p>הגישה תישלח אל <span class="host">${esc(redirectHost)}</span>.</p>
${loopback ? '<p class="warn"><strong>הגישה נשלחת לאפליקציה במחשב הזה.</strong> ממשיכים רק אם התחלת את החיבור ממנה עכשיו.</p>' : ''}
<div class="box"><h2 style="margin-top:0">קריאה בלבד</h2><p>${READS}</p><p>בלי מפתחות, בלי קישורי לוח, בלי מספרי טלפון מלאים.</p></div>
<form method="post" action="/authorize" id="f">
<input type="hidden" name="handle" value="${esc(handle)}"><input type="hidden" name="credential" id="cred" value="">
${act ? `<div class="box"><label class="chk"><input type="checkbox" name="act" value="1"><span><strong>גם פעולות</strong><br><span style="color:var(--ink2);font-size:.92rem">${ACTS}</span></span></label></div>` : ''}
${note ? `<p class="warn" role="alert">${esc(note)}</p>` : ''}
<p>רק בעלים של המערכת יכול לאשר. נכנסים עם חשבון Google של הבק אופיס ואז מאשרים.</p>
<div id="gbtn"></div><p id="signed" hidden>מחובר/ת: <span id="who"></span></p><p id="msg" class="warn" role="status" aria-live="polite"></p>
<div class="acts"><button id="ok" name="decision" value="approve" disabled>אישור</button><button class="no" name="decision" value="deny" formnovalidate>ביטול</button></div>
</form></main>
<script nonce="${nonce}">(function(){var $=function(i){return document.getElementById(i)};function say(t){$('msg').textContent=t||''}
function got(r){var c=r&&r.credential;if(!c){say('הכניסה לא הצליחה');return}$('cred').value=c;var e='';try{e=JSON.parse(decodeURIComponent(escape(atob(c.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))))).email||''}catch(x){}
$('who').textContent=e;$('signed').hidden=false;$('gbtn').hidden=true;$('ok').disabled=false;say('');$('ok').focus()}
var s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.nonce=${JSON.stringify(nonce)};
s.onload=function(){google.accounts.id.initialize({client_id:${JSON.stringify(googleClientId)},callback:got,nonce:${JSON.stringify(gNonce)},auto_select:false,ux_mode:'popup'});google.accounts.id.renderButton($('gbtn'),{theme:'outline',size:'large',shape:'rectangular',text:'signin_with',locale:'he',width:280})};
s.onerror=function(){say('לא הצלחנו לטעון את הכניסה של Google')};document.head.appendChild(s)})();</script></body></html>`;
}
const back = (redirectUri, origin, params) => { const u = new URL(redirectUri); for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v); u.searchParams.set('iss', origin); return new Response(null, { status: 302, headers: { location: u.toString(), ...NO_STORE } }); };
const START_AGAIN = 'הבקשה לא תקינה או שפג תוקפה. מתחילים שוב את החיבור מתוך Claude.';

async function authorize(request, env, ctx, deps, url) {
  const origin = url.origin;
  if (request.method === 'GET') {
    if (await tooMany(deps, env, request, 'authz', 60, 600)) return text('יותר מדי ניסיונות. מנסים שוב בעוד כמה דקות.', 429);
    const q = url.searchParams, clientId = String(q.get('client_id') || ''), redirectUri = String(q.get('redirect_uri') || '');
    /* the client and its redirect are checked first: until both are known, nothing is ever sent to a redirect */
    const client = /^mcpc_[0-9a-f]{32}$/.test(clientId) ? await kvGet(env, K.client + clientId) : null;
    if (!client) return text('האפליקציה הזאת לא רשומה כאן. מתחילים שוב את החיבור מתוך Claude.', 400);
    if (!redirectUri || !client.uris.includes(redirectUri)) return text('כתובת החזרה לא תואמת לזו שנרשמה. מתחילים שוב את החיבור מתוך Claude.', 400);
    const state = q.get('state') || '';
    const fail = (error, description) => back(redirectUri, origin, { error, error_description: description, state });
    if (state.length > 1024) return text(START_AGAIN, 400);
    if (q.get('response_type') !== 'code') return fail('unsupported_response_type', 'response_type must be code');
    const challenge = String(q.get('code_challenge') || '');
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || q.get('code_challenge_method') !== 'S256') return fail('invalid_request', 'PKCE with code_challenge_method=S256 is required');
    if (q.getAll('resource').length > 1 || (q.has('resource') && !resourceOk(q.get('resource'), origin))) return fail('invalid_target', 'resource must be ' + resourceOf(origin));
    const scopes = scopesOf(q.get('scope'));
    if (!scopes) return fail('invalid_scope', 'the scopes here are ' + SCOPES.join(' '));
    const googleClientId = String((await env.RATE.get('cfg:google_client_id').catch(() => '')) || '').trim();
    if (!googleClientId) return text('הכניסה עם Google עוד לא הופעלה במערכת.', 503);
    const handle = b64u(rand(32)), gNonce = randHex(16);
    await kvPut(env, K.request + await hashHex(handle), { client_id: clientId, redirect_uri: redirectUri, state, challenge, scopes, nonce: gNonce, tries: 0 }, TTL.request);
    const ru = new URL(redirectUri), nonce = b64u(rand(16));
    /* every app may be offered the actions while that switch is open: Claude asks only for the scope the 401 names (read), and the owner adds the rest here */
    const offered = (await actOn(env)) ? SCOPES : [MCP_SCOPE];
    return new Response(consentPage({ handle, clientName: client.name, redirectHost: ru.host, loopback: ru.protocol === 'http:', googleClientId, gNonce, scopes: offered, actOpen: offered.includes(ACT_SCOPE) }, nonce), { headers: PAGE_HEADERS(nonce) });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'GET, POST' } });
  if (await tooMany(deps, env, request, 'approve', 20, 600)) return text('יותר מדי ניסיונות. מנסים שוב בעוד כמה דקות.', 429);
  const raw = await request.text().catch(() => '');
  if (raw.length > 16384) return text(START_AGAIN, 413);
  const form = new URLSearchParams(raw), handle = String(form.get('handle') || '');
  const rkey = K.request + await hashHex(handle), rq = /^[A-Za-z0-9_-]{43}$/.test(handle) ? await kvGet(env, rkey) : null;
  if (!rq) return text(START_AGAIN, 400);
  /* everything about the request comes from the stored record; the form carries only the handle, the decision and the sign-in */
  const client = await kvGet(env, K.client + rq.client_id);
  if (!client || !client.uris.includes(rq.redirect_uri)) { await kvDel(env, rkey); return text(START_AGAIN, 400); }
  if (form.get('decision') !== 'approve') { await kvDel(env, rkey); return back(rq.redirect_uri, origin, { error: 'access_denied', error_description: 'the owner did not approve', state: rq.state }); }
  const actOpen = await actOn(env), ru = new URL(rq.redirect_uri);
  const again = async (note, status = 403) => {
    rq.tries = (Number(rq.tries) || 0) + 1;
    if (rq.tries >= 5) { await kvDel(env, rkey); return text(START_AGAIN, 403); }
    await kvPut(env, rkey, rq, TTL.request);
    const googleClientId = String((await env.RATE.get('cfg:google_client_id').catch(() => '')) || '').trim(), nonce = b64u(rand(16));
    return new Response(consentPage({ handle, clientName: client.name, redirectHost: ru.host, loopback: ru.protocol === 'http:', googleClientId, gNonce: rq.nonce, scopes: actOpen ? SCOPES : [MCP_SCOPE], actOpen, note }, nonce), { status, headers: PAGE_HEADERS(nonce) });
  };
  const cred = String(form.get('credential') || '');
  const who = await ownerFromGoogle(env, cred, { fetchFn: deps.fetch || fetch });
  if (!who.ok) {
    if (who.error === 'owner-only') { const p = parseJwt(cred); journal(deps, env, ctx, { action: 'חיבור נדחה: לא בעלים', ok: false, review: true, detail: `${normEmail(p && p.payload && p.payload.email)} · ${client.name}`.slice(0, 200) }); }
    return again(who.error === 'owner-only' ? 'רק בעלים של המערכת יכול לאשר חיבור. החשבון הזה אינו בעלים.' : who.error === 'not-configured' ? 'הכניסה עם Google עוד לא הופעלה במערכת.' : 'הכניסה עם Google לא אומתה. נכנסים שוב.', who.error === 'not-configured' ? 503 : 403);
  }
  /* the sign-in must have been made on THIS page for THIS request: a Google token taken from the back-office login carries no nonce */
  const jwt = parseJwt(cred);
  if (!jwt || !rq.nonce || !same(String(jwt.payload.nonce || ''), rq.nonce)) return again('הכניסה עם Google לא שייכת לבקשה הזאת. נכנסים שוב.');
  const scopes = [MCP_SCOPE, ...(actOpen && form.get('act') === '1' ? [ACT_SCOPE] : [])];
  await kvDel(env, rkey);
  const code = b64u(rand(32)), grant = randHex(16), now = Date.now();
  await kvPut(env, K.code + await hashHex(code), { grant, client_id: rq.client_id, redirect_uri: rq.redirect_uri, challenge: rq.challenge, email: who.email, scopes, resource: resourceOf(origin), exp: now + TTL.code * 1000 }, TTL.code);
  await kvPut(env, K.client + client.id, client, TTL.client).catch(() => {});   /* an app in use does not run out */
  await journal(deps, env, ctx, { action: 'חיבור אושר' + (scopes.includes(ACT_SCOPE) ? ' (קריאה ופעולות)' : ' (קריאה)'), ok: true, detail: `${who.email} · ${client.name} · ${ru.host}`.slice(0, 200) });
  return back(rq.redirect_uri, origin, { code, state: rq.state });
}

/* ── POST /oauth/token ────────────────────────────────────────────────────── */
async function revokedBefore(env) { let v = ''; try { v = String((await env.RATE.get('cfg:mcp_revoke_before')) || '').trim(); } catch { return Infinity; } const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : 0; }   /* a mark that cannot be read = nothing is renewed */
async function issue(env, g, now, viaPrev = false) {
  const access = 'mcpa_' + b64u(rand(32)), refresh = 'mcpr_' + g.id + '.' + b64u(rand(32));
  if (!viaPrev && g.rt) g.prev = g.rt;   /* the token just used stays good until the new one is used; one used through `prev` leaves `prev` as it is */
  g.rt = await hashHex(refresh);
  await kvPut(env, K.grant + g.id, g, Math.min(TTL.refreshIdle, Math.floor((g.max - now) / 1000)));
  await kvPut(env, K.access + await hashHex(access), { grant: g.id, email: g.email, client_id: g.client_id, scopes: g.scopes, resource: g.resource, exp: now + TTL.access * 1000 }, TTL.access);
  return json({ access_token: access, token_type: 'bearer', expires_in: TTL.access, refresh_token: refresh, scope: g.scopes.join(' ') });
}
async function token(request, env, ctx, deps, url) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST, OPTIONS' } });
  if (await tooMany(deps, env, request, 'token', 120, 600)) return slow();
  const raw = await request.text().catch(() => '');
  if (raw.length > 16384) return oerr('invalid_request', 'the request is too large', 413);
  if (!String(request.headers.get('content-type') || '').toLowerCase().includes('application/x-www-form-urlencoded')) return oerr('invalid_request', 'the body must be application/x-www-form-urlencoded');
  const f = new URLSearchParams(raw), origin = url.origin, now = Date.now(), grantType = f.get('grant_type'), clientId = String(f.get('client_id') || '');
  if (!clientId) return oerr('invalid_client', 'client_id is required', 401);
  if (f.has('resource') && !resourceOk(f.get('resource'), origin)) return oerr('invalid_target', 'resource must be ' + resourceOf(origin));
  const bad = d => oerr('invalid_grant', d);

  if (grantType === 'authorization_code') {
    const code = String(f.get('code') || ''), ckey = K.code + await hashHex(code);
    const rec = /^[A-Za-z0-9_-]{43}$/.test(code) ? await kvGet(env, ckey) : null;
    if (!rec) return bad('the code is not valid');
    if (rec.used) { await kvDel(env, K.grant + rec.grant); return bad('the code was already used'); }   /* a second use: the grant the first use made ends here */
    if (!(rec.exp > now)) { await kvDel(env, ckey); return bad('the code has expired'); }
    if (rec.client_id !== clientId) return bad('the code belongs to another client');
    if (String(f.get('redirect_uri') || '') !== rec.redirect_uri) return bad('redirect_uri does not match the authorization request');
    const verifier = String(f.get('code_verifier') || '');
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !same(await s256(verifier), rec.challenge)) return bad('the PKCE code_verifier does not match');
    if (rec.resource !== resourceOf(origin)) return oerr('invalid_target', 'the code was made for another host');
    await kvPut(env, ckey, { used: true, grant: rec.grant }, TTL.code);
    if (!(await ownerUser(env, rec.email))) return bad('the account is not an active owner');
    return issue(env, { id: rec.grant, email: rec.email, client_id: rec.client_id, scopes: rec.scopes, resource: rec.resource, at: now, max: now + TTL.refreshMax * 1000 }, now);
  }
  if (grantType === 'refresh_token') {
    const m = /^mcpr_([0-9a-f]{32})\.[A-Za-z0-9_-]{43}$/.exec(String(f.get('refresh_token') || ''));
    const g = m ? await kvGet(env, K.grant + m[1]) : null;
    if (!g) return bad('the refresh token is not valid');
    const h = await hashHex(m[0]);
    if (!same(h, g.rt) && !(g.prev && same(h, g.prev))) return bad('the refresh token is not valid');
    if (g.client_id !== clientId) return bad('the refresh token belongs to another client');
    if (g.resource !== resourceOf(origin)) return oerr('invalid_target', 'the token was made for another host');
    if (!(g.max > now + 60000) || g.at < await revokedBefore(env) || !(await ownerUser(env, g.email)) || !(await kvGet(env, K.client + g.client_id))) { await kvDel(env, K.grant + g.id); return bad('the connection has ended; connect again'); }
    if (f.has('scope')) { const want = String(f.get('scope')).split(/\s+/).filter(Boolean); if (want.some(s => !g.scopes.includes(s))) return oerr('invalid_scope', 'a refresh cannot add a scope'); }
    return issue(env, g, now, !same(h, g.rt));   /* through the token before the current one = its answer was lost on the way */
  }
  return oerr('unsupported_grant_type', 'grant_type may be authorization_code or refresh_token');
}

/* ── the token a call to /mcp carries → who it is. null = 401. ────────────── */
export async function resolveToken(env, tok, request) {
  if (!/^mcpa_[A-Za-z0-9_-]{43}$/.test(String(tok || ''))) return null;
  const rec = await kvGet(env, K.access + await hashHex(tok));
  if (!rec || !(rec.exp > Date.now())) return null;
  if (rec.resource !== resourceOf(new URL(request.url).origin)) return null;   /* the audience: a token of the other host is not ours */
  if (!(await kvGet(env, K.grant + rec.grant))) return null;   /* the grant was ended (a code used twice, the owner switched off, revoke-before) */
  return { email: rec.email, scope: rec.scopes, grant: rec.grant };
}

/* → null when the path is not ours or the server is off (the Worker goes on as before), otherwise the answer.
   deps: what mcpRoute takes (index.js mcpDeps) + overBudget(env, key, limit, windowSec) and, in tests, fetch for Google's keys. */
export async function mcpOauthRoute(request, env, ctx, deps = {}) {
  const url = new URL(request.url), path = url.pathname, oauth = isOauthPath(path);
  if (!oauth && !isMcpPath(path)) return null;
  if (!oauth) return mcpRoute(request, env, ctx, { ...deps, resolveToken });   /* /mcp and its metadata: mcp.js, with the resolver only this file may add */
  if (!MCP_HOSTS.includes(url.hostname) || !(await mcpOn(env))) return null;
  if (path !== '/authorize' && request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (path === AS_META) return request.method === 'GET' ? json(serverMetadata(url.origin)) : new Response(null, { status: 405, headers: { allow: 'GET, OPTIONS' } });
  if (path === '/oauth/register') return register(request, env, deps);
  if (path === '/oauth/token') return token(request, env, ctx, deps, url);
  return authorize(request, env, ctx, deps, url);
}
