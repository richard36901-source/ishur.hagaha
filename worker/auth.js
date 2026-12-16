/* ============================================================================
   ishur.io · back-office login, users, page permissions and the action log (16/11/2026)
   ----------------------------------------------------------------------------
   OFF BY DEFAULT. Nothing here is enforced until KV `cfg:auth_enforce` = 'on'.
   While it is off, a request that carries no user session passes through authGate()
   as the very same Request object, with no KV read and no KV write: the shared
   admin key works exactly as before.

   What exists:
     · Google sign-in: the browser gets an ID token from Google Identity Services and posts
       it here; the signature is checked against Google's public keys (no client secret).
     · Users in KV   user:<email>  = {email, name, role, pages, layers, active, created_at, last_login}
     · Sessions      usess:<hex>   = {email, at}   30 days. The browser holds `us.<64 hex>`.
     · Action log    act:<ILday>:<ts>:<rand>  metadata {u, a, p}   (180 days)
     · authGate()    the ONE enforcement point, called from the Worker's outer fetch().

   How a session reaches the 100+ existing admin checks without touching them: the same
   trick resolveAdminSession() in index.js uses for `sess.` tokens. A valid user session
   is swapped for the real admin key (header and JSON body) before any handler runs.
   isAdmin() itself is not changed.

   STILL OPEN (see authGate): page permissions are not enforced per API route; keys in a
   query string (?k= / ?key=) are not covered; "browser" is recognised by headers only.
   ========================================================================== */
import { okJson, deny, cors } from './lib.js';

export const PAGES = [
  { id: 'data', label: 'נתונים' },
  { id: 'money', label: 'כספים' },
  { id: 'sales', label: 'מכירות' },
  { id: 'clients', label: 'לקוחות' },
  { id: 'sends', label: 'שליחות ושיחות' },
  { id: 'journal', label: 'יומן' },
  { id: 'control', label: 'שליטה' },
  { id: 'system', label: 'מערכת' },
];
export const LAYERS = [
  { id: 'sends', label: 'שליחות' },
  { id: 'money', label: 'עלויות ורווח' },
  { id: 'hostesses', label: 'דיילות' },
];
/* 05/12 Richard: the users screen follows the side rail. Each section is one page id above; its tabs are the row under the
   top bar (the same hrefs next/assets/adminbar.js writes). A tab with `page` belongs to another page id (the money screens
   sit under נתונים). user.hide = the tabs this person does not get in that row. */
export const MENU = [
  { id: 'data', label: 'נתונים', tabs: [
    { href: 'admin.html', label: 'סקירה' }, { href: 'today.html', label: 'מה חסר היום' }, { href: 'admin.html?view=money', label: 'כספים · רווח והפסד', page: 'money' }, { href: 'admin.html?view=camp', label: 'קמפיינים' },
    { href: 'ad-report.html', label: 'דוח מודעות מלא' }, { href: 'leads-stats.html', label: 'ניתוח לידים' }, { href: 'report.html', label: 'דוח תקופתי', page: 'money' }, { href: 'bills.html', label: 'חשבונות לתשלום', page: 'money' } ] },
  { id: 'sales', label: 'מכירות', tabs: [
    { href: 'leads.html', label: 'לידים' }, { href: 'leads.html#script', label: 'תסריטי שיחה' }, { href: 'leads.html#paylink', label: 'קישורים' },
    { href: 'clients.html#referrals', label: 'הפניות ושגרירים' }, { href: 'team.html', label: 'מוקד' } ] },
  { id: 'clients', label: 'לקוחות', tabs: [
    { href: 'clients.html', label: 'לקוחות' }, { href: 'clients.html#designs', label: 'עיצובים' }, { href: 'admin.html?view=feedback', label: 'משוב' } ] },
  { id: 'sends', label: 'שליחות ושיחות', tabs: [
    { href: 'admin.html?view=week', label: 'השבוע' }, { href: 'inbox.html', label: 'אינבוקס' }, { href: 'admin.html?view=calls', label: 'יומן שיחות' } ] },
  { id: 'journal', label: 'צוות', tabs: [ { href: 'calendar.html', label: 'דיילות' } ] },   /* 05/12 evening, Richard: the hostess screen sits in the new צוות section (the staff page itself asks its own roles, worker/crew.js) */
  { id: 'control', label: 'שליטה', tabs: [], corner: true },
  { id: 'system', label: 'מערכת', tabs: [], corner: true },
];
export const TAB_HREFS = MENU.flatMap(m => m.tabs.map(t => t.href));
export const hiddenTabs = user => (user && user.role !== 'owner' && Array.isArray(user.hide) ? user.hide.filter(h => TAB_HREFS.includes(h)) : []);
/* 09/12 Richard: the page a person lands on when they enter (phone app and site). Default = the week board; the owner
   picks another one per user on the users screen. A page the person may not open falls back to the first one they may. */
export const HOME_DEFAULT = 'admin.html?view=week';
export function homeOf(user, key = 'home') {   /* key 'home_m' = the phone; it follows the computer's page until set */
  if (!user) return HOME_DEFAULT;
  const hid = hiddenTabs(user);
  const open = MENU.flatMap(m => (canSee(user, m.id) ? m.tabs.filter(t => (!t.page || canSee(user, t.page)) && !hid.includes(t.href)).map(t => t.href) : []));
  return [user[key], user.home, HOME_DEFAULT, ...open].find(h => h && open.includes(h)) || HOME_DEFAULT;
}
const PAGE_IDS = PAGES.map(p => p.id);
const LAYER_IDS = LAYERS.map(l => l.id);
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 86400 * 1000;
const ACTION_DAYS = 180;
const TOK_RE = /^us\.[0-9a-f]{64}$/;
const GOOGLE_ISS = ['accounts.google.com', 'https://accounts.google.com'];
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const SEED_USERS = [
  { email: 'richardtomskiy@gmail.com', name: 'ריצארד', role: 'owner', pages: 'all', layers: 'all' },
  { email: 'shalevdrix3@gmail.com', name: 'שלו', role: 'staff', pages: 'all', layers: 'all' },
];

/* ── pure ─────────────────────────────────────────────────────────────────── */
export function normEmail(v) {
  const e = String(v || '').trim().toLowerCase();
  return /^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/.test(e) && e.length <= 120 ? e : '';
}
export function isSessionToken(v) { return TOK_RE.test(String(v || '')); }

function b64urlBytes(s) {
  const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function parseJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts.some(p => !p)) return null;
  try {
    const dec = new TextDecoder();
    return { header: JSON.parse(dec.decode(b64urlBytes(parts[0]))), payload: JSON.parse(dec.decode(b64urlBytes(parts[1]))),
      signed: new TextEncoder().encode(parts[0] + '.' + parts[1]), sig: b64urlBytes(parts[2]) };
  } catch { return null; }
}
/* '' when the claims are acceptable, otherwise the reason */
export function claimsError(p, { clientId, now = Date.now() } = {}) {
  if (!p || typeof p !== 'object') return 'bad-token';
  if (!GOOGLE_ISS.includes(p.iss)) return 'bad-issuer';
  if (!clientId || p.aud !== clientId) return 'bad-audience';
  if (!(Number(p.exp) * 1000 > now)) return 'expired';
  if (p.email_verified !== true && p.email_verified !== 'true') return 'email-not-verified';
  if (!normEmail(p.email)) return 'no-email';
  return '';
}
/* → {ok:true, email, name} or {ok:false, error}. `keys` = the JWKS key list. RS256 only. */
export async function verifyGoogleJwt(token, { clientId, keys, now = Date.now() } = {}) {
  const j = parseJwt(token);
  if (!j) return { ok: false, error: 'bad-token' };
  if (j.header.alg !== 'RS256') return { ok: false, error: 'bad-alg' };
  const jwk = (Array.isArray(keys) ? keys : []).find(k => k && k.kid === j.header.kid && k.kty === 'RSA');
  if (!jwk) return { ok: false, error: 'unknown-key' };
  let good = false;
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, j.sig, j.signed);
  } catch { good = false; }
  if (!good) return { ok: false, error: 'bad-signature' };
  const err = claimsError(j.payload, { clientId, now });
  if (err) return { ok: false, error: err };
  return { ok: true, email: normEmail(j.payload.email), name: String(j.payload.name || '').slice(0, 80) };
}

const listOf = (v, ids) => (v === 'all' ? 'all' : [...new Set((Array.isArray(v) ? v : []).map(String).filter(x => ids.includes(x)))]);
export function canSee(user, pageId) {
  if (!user || user.active === false || !PAGE_IDS.includes(pageId)) return false;
  if (user.role === 'owner' || user.pages === 'all') return true;
  return Array.isArray(user.pages) && user.pages.includes(pageId);
}
export function canLayer(user, layerId) {
  if (!user || user.active === false || !LAYER_IDS.includes(layerId)) return false;
  if (user.role === 'owner' || user.layers === 'all') return true;
  return Array.isArray(user.layers) && user.layers.includes(layerId);
}
/* ── 05/12/2026 Richard: "להגביל מה כל עובד יכול לעשות בניהול לקוח". Three groups of actions a signed-in person may be
   kept from. `acts` on the user record = the groups she MAY do: 'all' or a list. With nothing stored: the owner and a
   person with every page keep everything (nobody loses what she does today); anyone else starts with none of the three,
   and the owner opens what he wants on the users screen. Checked in the gate below, before the request reaches a handler,
   so a hidden button is never the only lock. A request that only reads is never refused. */
export const ACTS = [
  { id: 'guest_send', label: 'שליחה וחיוג לאורחים' },
  { id: 'delete', label: 'מחיקה ואיפוס' },
  { id: 'payment', label: 'תשלומים, הטבות ועלויות' },
  /* 07/12 Richard: per-person switches on the users screen */
  /* 07/12 v3: 'manual_client' left this list: creating a client by hand follows the manager role (index.js, crew.js accessOf().lead) */
  { id: 'manual_lead', label: 'יצירת ליד ידנית' },
  { id: 'status_labels', label: 'ניהול סטטוסים של לידים' },
  { id: 'quote_texts', label: 'עריכת נוסחי הצעת מחיר והסכם' },
];
const ACT_IDS = ACTS.map(a => a.id);
const BASE_ACTS = ['guest_send', 'delete', 'payment'];
/* who has the 07/12 switches before the owner touches them: a manual client and the status labels → Richard and Shalev only;
   a manual lead → everyone who sees the sales screens (the phone agents) */
const PRIV_EMAILS = new Set(SEED_USERS.map(u => u.email));
function actDefault(user, id) {
  if (BASE_ACTS.includes(id)) return user.pages === 'all';
  if (id === 'manual_lead') return canSee(user, 'sales');
  return PRIV_EMAILS.has(normEmail(user.email));
}
const ACT_PATHS = {
  guest_send: ['/api/resend', '/api/wave-retry', '/api/wave-rest', '/api/oneoff', '/api/oneoff-invite', '/api/sms-blast', '/api/sms-fallback', '/api/gift-blast', '/api/subevent-send', '/api/subevent-remind', '/api/call-round', '/api/ops/call-round', '/api/shir-dispatch', '/api/send-date'],
  delete: ['/api/guests-reset', '/api/guest-remove-dup', '/api/ads-delete'],
  payment: ['/api/grant-addon', '/api/promo', '/api/event-cost', '/api/fixedcost', '/api/ledger', '/api/vendor-expense', '/api/refund'],
};
const ACT_OF = Object.fromEntries(Object.entries(ACT_PATHS).flatMap(([g, list]) => list.map(p => [p, g])));
const DELETE_VERB = /^(delete|remove|del|wipe|reset|purge)([-_.:]|$)/i, DELETE_PATHS = new Set(['/api/admin/action', '/api/client-file', '/api/event', '/api/event-change', '/api/client-flags']);
/* the owner's own buttons in ניהול לקוח (admin-actions.js): each by its action */
const ADMIN_ACTION = { 'call-round': 'guest_send', 'retry-failed': 'guest_send', 'invoice-number': 'payment', 'pay-wait': 'payment' };
const READ_VERB = /^(list|status|preview|get|read|info|check|summary|dry)$/i;
/* 06/12 security review: "action:'list'" or "dry:true" beside a reset or a free add-on was read as "not an action", although
   those routes look at neither field. A fixed path now decides its group first, and is a read only where the ROUTE ITSELF
   treats the request as one (each handler was read; a path that is on no list below is always its action):
     READ_BY_VERB  the handler answers by its action name, and the read names only list or are refused there (dry is ignored)
     READ_BY_DRY   the handler has a real dry run (dry:true and nothing else is a preview; a read verb is ignored there)
   /api/wave-retry is on neither: its dry run deletes markers. /api/fixedcost never reads an action: a list of items is the write. */
const READ_BY_VERB = new Set(['/api/oneoff', '/api/oneoff-invite', '/api/call-round', '/api/ops/call-round', '/api/promo', '/api/event-cost', '/api/ledger', '/api/vendor-expense']);
const READ_BY_DRY = new Set(['/api/sms-blast', '/api/sms-fallback', '/api/gift-blast', '/api/subevent-send', '/api/subevent-remind', '/api/guest-remove-dup']);
const fixedRead = (p, b, verb) => (READ_BY_VERB.has(p) ? READ_VERB.test(verb)
  : READ_BY_DRY.has(p) ? b.dry === true && !(p === '/api/subevent-remind' && (b.when != null || b.cancel === true))
  : p === '/api/fixedcost' ? !Array.isArray(b.items) : false);
/* the client card (crm.js clientAction) reaches the same routes with the Worker's own key: the same groups, by its verb */
/* crm.js drops empty path parts and decodes each one, so the path is read here the same way (…/action/, //, %61ction) */
const CRM_ACTION_RE = { test: p => { if (!/^\/api\/crm(\/|$)/.test(p)) return false; try { const s = p.replace(/^\/api\/crm\/?/, '').split('/').filter(Boolean).map(decodeURIComponent); return s[0] === 'clients' && s[2] === 'action'; } catch { return false; } } };
const CRM_ACTION = { grant_addon: 'payment', add_hostess: 'payment', reset_guests: 'delete', extra_send: 'guest_send' };
/* a path on which an action can be asked at all: the gate reads the body of these whatever its type or size */
export const actPath = path => { const p = String(path || ''); return !!ACT_OF[p] || p === '/api/admin/action' || p === '/api/admin/manual-client' || p === '/api/leads-monday' || p === '/api/lead-quote' || p === '/api/admin/home' || DELETE_PATHS.has(p) || CRM_ACTION_RE.test(p); };
export function actGroupOf(path, body) {
  const p = String(path || ''), b = body && typeof body === 'object' ? body : {}, verb = String(b.action || b.op || '');
  if (ACT_OF[p]) return fixedRead(p, b, verb) ? '' : ACT_OF[p];
  if (CRM_ACTION_RE.test(p)) return CRM_ACTION[String(b.action || '')] || '';
  if (p === '/api/admin/action') return ADMIN_ACTION[verb] || (DELETE_VERB.test(verb) ? 'delete' : '');
  if (p === '/api/lead-quote') return b.texts === 'save' ? 'quote_texts' : '';
  if (p === '/api/leads-monday') return b.create_lead ? 'manual_lead' : b.labels === 'save' ? 'status_labels' : '';
  if (DELETE_PATHS.has(p) && DELETE_VERB.test(verb)) return 'delete';
  return '';
}
export function allowedActs(user) {
  if (!user || user.active === false) return [];
  if (user.role === 'owner') return [...ACT_IDS];
  if (user.acts === 'all') return ACT_IDS.filter(id => BASE_ACTS.includes(id) || actDefault(user, id));
  /* an array saved since 07/12 comes with acts_v 2: what is not in it is off. An older array decides only the first three. */
  if (Array.isArray(user.acts)) return ACT_IDS.filter(id => user.acts.includes(id) || (user.acts_v !== 2 && !BASE_ACTS.includes(id) && actDefault(user, id)));
  return ACT_IDS.filter(id => actDefault(user, id));
}
export const actBlocked = (user, path, body) => { const g = actGroupOf(path, body); return g && !allowedActs(user).includes(g) ? g : ''; };
export const allowedPages = user => PAGE_IDS.filter(id => canSee(user, id));
export const allowedLayers = user => LAYER_IDS.filter(id => canLayer(user, id));

/* The rules of a user change. actor = who asks, patch = what they sent, existing = the stored
   record (or null), all = every stored user. → {ok:true, user} (the record to store) or {ok:false, error}. */
export const userPhone = v => { let x = String(v == null ? '' : v).replace(/\D/g, ''); if (/^0\d{8,9}$/.test(x)) x = '972' + x.slice(1); return /^972\d{8,9}$/.test(x) ? x : ''; };
export function planUserChange(actor, patch, existing, all = [], now = Date.now()) {
  if (!actor || actor.active === false || actor.role !== 'owner') return { ok: false, error: 'owner-only' };
  const email = normEmail(patch && patch.email);
  if (!email) return { ok: false, error: 'bad-email' };
  const p = patch || {};
  if (p.phone !== undefined && String(p.phone == null ? '' : p.phone).trim() && !userPhone(p.phone)) return { ok: false, error: 'bad-phone' };   /* a mistyped number never wipes the stored one */
  const next = {
    email,
    name: String(p.name !== undefined ? p.name : (existing && existing.name) || '').replace(/[<>]/g, '').slice(0, 80),
    role: p.role !== undefined ? (p.role === 'owner' ? 'owner' : 'staff') : (existing && existing.role) || 'staff',
    pages: p.pages !== undefined ? listOf(p.pages, PAGE_IDS) : existing ? existing.pages : [],
    layers: p.layers !== undefined ? listOf(p.layers, LAYER_IDS) : existing ? existing.layers : [],
    ...(p.acts !== undefined ? { acts: listOf(p.acts, ACT_IDS), acts_v: 2 } : existing && existing.acts !== undefined ? { acts: existing.acts, ...(existing.acts_v ? { acts_v: existing.acts_v } : {}) } : {}),
    hide: p.hide !== undefined ? [...new Set((Array.isArray(p.hide) ? p.hide : []).map(String))].filter(h => TAB_HREFS.includes(h)) : (existing && Array.isArray(existing.hide) ? existing.hide : []),
    ...Object.fromEntries(['home', 'home_m'].map(k => [k, p[k] !== undefined ? (TAB_HREFS.includes(String(p[k])) ? String(p[k]) : '') : (existing && existing[k]) || '']).filter(e => e[1])),
    /* 16/12 the person's WhatsApp number (972…), for a new-task message (task-notify.js); '' removes it */
    ...(ph => (ph ? { phone: ph } : {}))(p.phone !== undefined ? userPhone(p.phone) : (existing && existing.phone) || ''),
    active: p.active !== undefined ? p.active !== false : existing ? existing.active !== false : true,
    created_at: (existing && existing.created_at) || new Date(now).toISOString(),
    last_login: (existing && existing.last_login) || null,
  };
  const wasOwner = existing && existing.role === 'owner' && existing.active !== false;
  const staysOwner = next.role === 'owner' && next.active;
  if (wasOwner && !staysOwner && !all.some(u => u && u.email !== email && u.role === 'owner' && u.active !== false)) return { ok: false, error: 'last-owner' };
  return { ok: true, user: next };
}
export const publicUser = u => (u ? { email: u.email, name: u.name || '', role: u.role, pages: u.pages, layers: u.layers, acts: (x => (x.length === ACT_IDS.length ? 'all' : x))(allowedActs(u)), hide: hiddenTabs(u), home: homeOf(u), home_m: homeOf(u, 'home_m'), active: u.active !== false, created_at: u.created_at || null, last_login: u.last_login || null, ...(u.phone ? { phone: u.phone } : {}) } : null);

export function ilDay(ts = Date.now()) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts)); }
const randHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
export function looksLikeBrowser(request) {
  const h = request.headers;
  return !!(h.get('Origin') || h.get('Sec-Fetch-Site') || h.get('Sec-Fetch-Mode'));
}
export function actionName(pathname, body) {
  const a = body && typeof body === 'object' && (body.action || body.act);
  return (String(pathname || '').replace(/^\/api\//, '') + (a ? ' · ' + String(a) : '')).slice(0, 120);
}

/* ── KV ───────────────────────────────────────────────────────────────────── */
async function kvJson(env, k) { try { return JSON.parse(await env.RATE.get(k)) || null; } catch { return null; } }
export async function getUser(env, email) { const e = normEmail(email); return e && env.RATE ? kvJson(env, 'user:' + e) : null; }
async function putUser(env, u) { await env.RATE.put('user:' + u.email, JSON.stringify(u)); }
export async function listUsers(env) {
  const out = [];
  if (!env.RATE || !env.RATE.list) return out;
  let cursor;
  for (let i = 0; i < 5; i++) {
    const page = await env.RATE.list({ prefix: 'user:', cursor, limit: 1000 }).catch(() => null);
    if (!page) break;
    for (const k of page.keys) { const u = await kvJson(env, k.name); if (u && u.email) out.push(u); }
    if (page.list_complete) break;
    cursor = page.cursor;
  }
  return out;
}
/* The two first users, written once and only when the store holds no user at all. A marker key
   decides "already done" (a KV list lags its own writes); an existing record is never overwritten. */
export async function ensureSeed(env, now = Date.now()) {
  if (!env.RATE) return false;
  if (await env.RATE.get('auth:seeded').catch(() => '1')) return false;
  const page = env.RATE.list ? await env.RATE.list({ prefix: 'user:', limit: 1 }).catch(() => null) : null;
  let wrote = false;
  if (!page || !page.keys.length) {
    for (const s of SEED_USERS) {
      if (await env.RATE.get('user:' + s.email).catch(() => null)) continue;
      await putUser(env, { ...s, active: true, created_at: new Date(now).toISOString(), last_login: null });
      wrote = true;
    }
  }
  await env.RATE.put('auth:seeded', new Date(now).toISOString());
  return wrote;
}

export async function createSession(env, email, now = Date.now()) {
  const id = randHex(32);
  await env.RATE.put('usess:' + id, JSON.stringify({ email, at: new Date(now).toISOString() }), { expirationTtl: SESSION_DAYS * 86400 });
  return 'us.' + id;
}
/* → the user behind the token, or null. The user record is re-read every time, so
   switching a user off ends every session of theirs at once. */
export async function readSession(env, token, now = Date.now()) {
  const tok = String(token || '');
  if (!TOK_RE.test(tok) || !env.RATE) return null;
  const rec = await kvJson(env, 'usess:' + tok.slice(3));
  if (!rec || !rec.email) return null;
  const at = Date.parse(rec.at || '');
  if (!Number.isFinite(at) || now - at >= SESSION_MS) return null;
  const user = await getUser(env, rec.email);
  return user && user.active !== false ? user : null;
}
export async function destroySession(env, token) {
  const tok = String(token || '');
  if (TOK_RE.test(tok) && env.RATE) await env.RATE.delete('usess:' + tok.slice(3)).catch(() => {});
}

export async function logAction(env, { u, a, p, m, t }, now = Date.now()) {
  if (!env.RATE || !u) return '';
  const key = 'act:' + ilDay(now) + ':' + now + ':' + randHex(4);
  /* 25/11 m:1 = a meaningful change described in words (team-log.js), t = the event's first 8 chars */
  const meta = { u: String(u).slice(0, 120), a: String(a || '').slice(0, m ? 240 : 120), p: String(p || '').slice(0, 120) };
  if (m) { meta.m = 1; if (t) meta.t = String(t).slice(0, 8); }
  await env.RATE.put(key, '1', { expirationTtl: ACTION_DAYS * 86400, metadata: meta });
  return key;
}
/* the last `days` Israel days, newest first; `user` narrows it to one email */
export async function queryActions(env, { days = 7, user = '', limit = 500, now = Date.now(), meaningful = false } = {}) {
  const out = [];
  if (!env.RATE || !env.RATE.list) return out;
  const n = Math.max(1, Math.min(90, Number(days) || 7)), who = normEmail(user), max = Math.max(1, Math.min(2000, Number(limit) || 500));
  for (let i = 0; i < n; i++) {
    const day = ilDay(now - i * 86400000);
    let cursor;
    for (let pg = 0; pg < 5; pg++) {
      const page = await env.RATE.list({ prefix: 'act:' + day + ':', cursor, limit: 1000 }).catch(() => null);
      if (!page) break;
      for (const k of page.keys) {
        const m = k.metadata || {};
        if (who && m.u !== who) continue;
        if (meaningful && !m.m) continue;
        out.push({ ts: Number(k.name.split(':')[2]) || 0, day, u: m.u || '', a: m.a || '', p: m.p || '', ...(m.m ? { m: 1, t: m.t || '' } : {}) });
      }
      if (page.list_complete) break;
      cursor = page.cursor;
    }
  }
  out.sort((x, y) => y.ts - x.ts);
  return out.slice(0, max);
}

export async function getJwks(env, { fetchFn = fetch, force = false, now = Date.now() } = {}) {
  /* force = a token named a key we do not hold. Google rotates keys, so look again, but not more
     than once a minute: a stranger posting junk tokens must not turn every call into a fetch. */
  if (env.RATE) {
    const hit = await kvJson(env, 'auth:jwks');
    if (hit && Array.isArray(hit.keys) && now - hit.at < (force ? 60 : 3600) * 1000) return hit.keys;
  }
  const r = await fetchFn(JWKS_URL);
  const j = await r.json();
  const keys = Array.isArray(j && j.keys) ? j.keys : [];
  if (keys.length && env.RATE) await env.RATE.put('auth:jwks', JSON.stringify({ at: now, keys }), { expirationTtl: 3600 }).catch(() => {});
  return keys;
}
export async function enforceOn(env) {
  if (!env.RATE) return false;
  /* 'on' = required now; an ISO time (2026-11-16T18:00:00Z) = required from that moment, so the switch does not wait for
     anybody to be awake to flip it; anything else = off */
  try { const v = String((await env.RATE.get('cfg:auth_enforce')) || '').trim(); if (v === 'on') return true; const t = /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : NaN; return Number.isFinite(t) && Date.now() >= t; } catch { return false; }
}

/* ══ authGate — THE enforcement point ════════════════════════════════════════
   Called once, from the Worker's outer fetch(), before anything else. Cron jobs and the
   Worker's own internal calls enter through fetchMain and never pass here.
   → {request}  (possibly rewritten)  or  {response}  (a refusal).

     1. The request carries a user session (`x-ishur-session` header, body `session`, or a
        `us.…` token in the admin-key slot) and it is valid → the real admin key is put
        in its place, the session field is removed, and a state-changing POST is written
        to the action log under the user's email.
     2. No valid session, and the request presents no admin key at all → untouched.
     3. No valid session, an admin key is presented:
          switch off (default)            → untouched, as before
          switch on, not a browser        → untouched (automation, curl, Make keep working)
          switch on, a browser            → 401 login-required

   OPEN, to close before the switch is turned on:
     · the existing pages do not send the session yet (adminbar.js / the pages' own fetch)
     · page permissions are advisory: any valid session gets the whole admin API
     · a key in a query string (?k= / ?key=, the recording players) is not looked at
     · "browser" = an Origin or Sec-Fetch header. A person who knows the shared key can
       still use it from a script; the key has to be rotated to really retire it
     · the older phone-code sessions (`sess.…`) count as "a shared key" under the switch
     · any error inside the gate lets the request through unchanged (fail-open)          */
export async function authGate(request, env, ctx, d = {}) {
  /* downstream handlers may read who is signed in from `x-ishur-user`; only this gate may set it, so a copy sent by a client is dropped */
  const strip = r => { try { if (r && r.request && !r.user && r.request.headers.has('x-ishur-user')) { const h = new Headers(r.request.headers); h.delete('x-ishur-user'); return { ...r, request: new Request(r.request, { headers: h }) }; } } catch {} return r; };
  try { return strip(await gate(request, env, ctx, d)); } catch { return strip({ request }); }
}
async function gate(request, env, ctx, d) {
  if (request.method === 'OPTIONS') return { request };
  const url = new URL(request.url), path = url.pathname;
  if (path.startsWith('/api/auth/') || path.startsWith('/api/grow-ipn')) return { request };
  /* /api/ops/ and /api/crm/ also take the key as `Authorization: Bearer …` */
  const bearer = path.startsWith('/api/ops/') || path.startsWith('/api/crm/') ? String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '') : '';
  const hdrSess = request.headers.get('x-ishur-session') || '', hdrKey = request.headers.get('x-admin-key') || bearer;
  let text = null, body = null;
  /* 06/12 security review: the body is read for what it IS, not for what its Content-Type says (every handler parses it with
     request.json() whatever the type, so JSON sent as text/plain reached the handler with a verb the gate never saw). An upload
     form is left alone, except on an action path (none of those routes takes a form; the label alone hid a JSON body). On a path where an action can be asked (actPath) the body is read up to 8 MB and always parsed, so
     neither padding it past 256 KB nor writing the key name with an escape hides the verb; past 8 MB see `unread` below. */
  const onAct = request.method === 'POST' && actPath(path), ctype = String(request.headers.get('Content-Type') || '').toLowerCase(), clen = Number(request.headers.get('Content-Length') || 0);
  const unread = onAct && clen > 8388608;
  if (request.method === 'POST' && (onAct || !ctype.includes('multipart/form-data')) && !unread && (onAct || clen <= 262144) &&
      (onAct || ctype.includes('application/json') || hdrSess || isSessionToken(hdrKey))) {
    try { text = await request.clone().text(); } catch { text = null; }
    if (text && (onAct || hdrSess || isSessionToken(hdrKey) || text.includes('"admin_key"') || text.includes('"session"'))) {
      try { const j = JSON.parse(text); if (j && typeof j === 'object' && !Array.isArray(j)) body = j; } catch { body = null; }
    }
  }
  const token = [hdrSess, body && body.session, body && body.admin_key, hdrKey].map(v => (typeof v === 'string' ? v : '')).find(isSessionToken) || '';
  const user = token && env.ADMIN_KEY ? await readSession(env, token) : null;
  if (user) {
    const headers = new Headers(request.headers);
    headers.delete('x-ishur-session');
    if (bearer) headers.delete('Authorization');
    headers.set('x-admin-key', env.ADMIN_KEY);
    headers.set('x-ishur-user', user.email);
    let init = { headers };
    if (body) {
      const nb = { ...body, admin_key: env.ADMIN_KEY };
      if (isSessionToken(nb.session)) delete nb.session;
      const s = JSON.stringify(nb);
      headers.delete('Content-Length');
      init = { headers, body: s };
    }
    const isRead = path === '/api/admin/home' || (typeof d.isRead === 'function' && d.isRead(path, 'POST', body || {}));
    /* 05/12 an action this person is kept from stops here, with its own answer (the page says so in words) */
    /* 06/12: asked for every POST, not only for one the log calls an action: "it is a read" (isRead) is the batch route's and the
       action log's list, and a write rode through it (/api/fixedcost with items, a delete on /api/client-file). A body the gate
       did not read (unread) on an action path is refused for a person who does not hold all three groups. */
    /* the batch route runs its calls in-process, past this gate: each call it carries is asked here, by the same rule */
    const batchG = () => { for (const c of (body && Array.isArray(body.calls) ? body.calls : []).slice(0, 40)) { const g = c && c.m !== 'GET' ? actBlocked(user, String(c.p || '').split('?')[0], c.b || {}) : ''; if (g) return g; } return ''; };
    if (request.method === 'POST') { const g = path === '/api/admin/home' ? batchG() : unread ? ACT_IDS.find(id => !allowedActs(user).includes(id)) || '' : actBlocked(user, path, body || {}); if (g) {
      const job = logAction(env, { u: user.email, a: 'blocked:' + g, p: path }).catch(() => {}); if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
      return { response: new Response(JSON.stringify({ ok: false, error: 'action-blocked', group: g, message_he: 'הפעולה הזו לא פתוחה למשתמש שלך. פנו לריצארד.' }), { status: 403, headers: { 'Content-Type': 'application/json', ...cors(request.headers.get('Origin') || '') } }) }; } }
    if (request.method === 'POST' && !isRead) {
      const job = logAction(env, { u: user.email, a: actionName(path, body), p: path }).catch(() => {});
      if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
    }
    return { request: new Request(request, init), user };
  }
  const presented = hdrKey || (body && typeof body.admin_key === 'string' && body.admin_key) || '';
  if (!presented || !looksLikeBrowser(request)) return { request };
  if (!(await enforceOn(env))) return { request };
  const origin = request.headers.get('Origin') || '';
  return { response: new Response(JSON.stringify({ ok: false, error: 'login-required', login: '/next/login.html' }), { status: 401, headers: { 'Content-Type': 'application/json', ...cors(origin) } }) };
}

/* ══ /api/auth/* ═════════════════════════════════════════════════════════════ */
export async function handleAuth(request, env, origin, url, d = {}) {
  const path = url.pathname.slice('/api/auth/'.length);
  if (!env.RATE) return deny(503, 'no-store', origin);
  const clientId = String((await env.RATE.get('cfg:google_client_id').catch(() => '')) || '').trim();
  if (path === 'config') return okJson({ ok: true, configured: !!clientId, client_id: clientId, enforce: await enforceOn(env) }, origin);
  if (request.method !== 'POST') return deny(405, 'post-only', origin);
  let b = {}; try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); }
  if (!b || typeof b !== 'object') return deny(400, 'bad-json', origin);

  if (path === 'google') {
    if (!clientId) return deny(503, 'not-configured', origin);
    const cred = String(b.credential || '');
    if (!cred || cred.length > 4096) return deny(400, 'bad-token', origin);
    const fetchFn = d.fetch || fetch;
    let v = await verifyGoogleJwt(cred, { clientId, keys: await getJwks(env, { fetchFn }).catch(() => []) });
    if (!v.ok && v.error === 'unknown-key') v = await verifyGoogleJwt(cred, { clientId, keys: await getJwks(env, { fetchFn, force: true }).catch(() => []) });
    if (!v.ok) return deny(401, v.error, origin);
    await ensureSeed(env);
    const user = await getUser(env, v.email);
    if (!user || user.active === false) return deny(403, 'not-allowed', origin);
    user.last_login = new Date().toISOString();
    if (!user.name && v.name) user.name = v.name.replace(/[<>]/g, '');
    await putUser(env, user);
    const session = await createSession(env, user.email);
    await logAction(env, { u: user.email, a: 'login', p: url.pathname }).catch(() => {});
    return okJson({ ok: true, session, user: publicUser(user), pages: allowedPages(user), layers: allowedLayers(user) }, origin);
  }

  const token = request.headers.get('x-ishur-session') || (typeof b.session === 'string' ? b.session : '');
  if (path === 'logout') { await destroySession(env, token); return okJson({ ok: true }, origin); }
  const me = await readSession(env, token);
  if (!me) return deny(401, 'no-session', origin);
  if (path === 'me') return okJson({ ok: true, user: publicUser(me), pages: allowedPages(me), layers: allowedLayers(me), all_pages: PAGES, all_layers: LAYERS, all_acts: ACTS, menu: MENU, enforce: await enforceOn(env) }, origin);

  if (path === 'users') {
    if (me.role !== 'owner') return deny(403, 'owner-only', origin);
    const action = String(b.action || 'list');
    let all = await listUsers(env);
    if (action === 'upsert' || action === 'deactivate') {
      const patch = action === 'deactivate' ? { email: b.user && b.user.email || b.email, active: false } : (b.user || {});
      const email = normEmail(patch.email);
      const existing = email ? (all.find(u => u.email === email) || await getUser(env, email)) : null;
      if (action === 'deactivate' && !existing) return deny(404, 'no-user', origin);
      const plan = planUserChange(me, patch, existing, all);
      if (!plan.ok) return deny(plan.error === 'owner-only' ? 403 : 400, plan.error, origin);
      await putUser(env, plan.user);
      await logAction(env, { u: me.email, a: 'auth/users · ' + action + ' · ' + plan.user.email, p: url.pathname }).catch(() => {});
      all = [...all.filter(u => u.email !== plan.user.email), plan.user];
    } else if (action !== 'list') return deny(400, 'bad-action', origin);
    all.sort((x, y) => (x.role === y.role ? x.email.localeCompare(y.email) : x.role === 'owner' ? -1 : 1));
    return okJson({ ok: true, users: all.map(publicUser), all_pages: PAGES, all_layers: LAYERS, all_acts: ACTS, menu: MENU }, origin);
  }
  /* the full per-user log: screens opened and buttons pressed, sent by the bar in small batches */
  if (path === 'track') {
    const items = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
    let n = 0;
    for (const it of items) { const act = String((it && it.a) || '').replace(/[<>]/g, '').slice(0, 100); if (!act) continue; await logAction(env, { u: me.email, a: act, p: String((it && it.p) || '').replace(/[<>]/g, '').slice(0, 110) }, Date.now() + n); n++; }
    return okJson({ ok: true, logged: n }, origin);
  }
  if (path === 'actions') {
    if (me.role !== 'owner') return deny(403, 'owner-only', origin);
    return okJson({ ok: true, actions: await queryActions(env, { days: b.days, user: b.user, limit: b.limit, meaningful: b.meaningful === true }) }, origin);
  }
  return deny(404, 'no-route', origin);
}
