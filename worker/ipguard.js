/* 07/12 Richard: "מפתחות מזוייפים ... ברגע שנוגעים בהם ... חוסמים את האי פי".
   One guard at the very top of fetch():
   1. A blocked IP (KV blk:ip:<ip>, with its own TTL) gets 403 on every /api route.
   2. A trap path (/.env, /wp-login.php …) or the fake key planted in robots.txt and in one public JS file
      blocks the IP for 7 days, writes the audit line, and sends ONE Slack line per IP per day (never WhatsApp).
   Never blocked: the webhook and callback paths of Grow, Make, Meta/WhatsApp, Retell, Telnyx, Apple/Google
   sign-in, health checks, and requests without an IP (internal / tests).
   KV: blk:ip:<ip> {at, why, path, ua, until}  ·  blkalert:<ip>:<day> (1 Slack line a day). */

export const FAKE_KEY = 'ish_live_adm_7Q2xK9pVr4TzW8mNc3Lb';   /* bait only: it opens nothing anywhere */
export const BLOCK_DAYS = 7;
export const TRAP_PATHS = ['/.env', '/wp-login.php', '/wp-admin', '/.git/config', '/api/v1/admin', '/phpmyadmin', '/admin-backup/keys'];
const TRAP_RE = new RegExp('^(' + TRAP_PATHS.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(/|$)', 'i');

/* paths a partner system calls; a block on them would stop money, messages or calls */
export const ALLOW_PATHS = [
  /^\/api\/grow-ipn/, /^\/api\/health$/, /^\/webhooks?\//, /^\/api\/webhook/, /^\/api\/wa-webhook/, /^\/api\/meta/,
  /^\/api\/retell/, /^\/api\/telnyx/, /^\/api\/make/, /^\/api\/auth\//, /^\/api\/account\/(apple|google|id-login)/, /^\/api\/app\/apple/, /^\/api\/app\/config$/,   /* 07/12 the app's version check: never counted or blocked */
];
export const allowedPath = p => ALLOW_PATHS.some(r => r.test(String(p || '')));
export const isTrap = p => TRAP_RE.test(String(p || ''));
export const ipOf = request => String(request.headers.get('CF-Connecting-IP') || '').trim();

const ilDay = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(now));

export async function blockIp(env, ip, { why = 'manual', path = '', ua = '', days = BLOCK_DAYS, now = Date.now() } = {}) {
  if (!env.RATE || !ip) return null;
  const rec = { ip, at: new Date(now).toISOString(), why, path: String(path).slice(0, 120), ua: String(ua).slice(0, 160), until: new Date(now + days * 86400e3).toISOString() };
  await env.RATE.put('blk:ip:' + ip, JSON.stringify(rec), { expirationTtl: Math.max(60, Math.round(days * 86400)) });
  return rec;
}
export async function unblockIp(env, ip) { if (!env.RATE || !ip) return false; await env.RATE.delete('blk:ip:' + ip); return true; }
export async function listBlocked(env) {
  if (!env.RATE) return [];
  const out = []; let cursor;
  for (let i = 0; i < 20; i++) {
    const r = await env.RATE.list({ prefix: 'blk:ip:', cursor, limit: 1000 });
    for (const k of r.keys || []) { let v = null; try { v = JSON.parse(await env.RATE.get(k.name)); } catch {} out.push(v || { ip: k.name.slice(7) }); }
    if (r.list_complete || !r.cursor) break; cursor = r.cursor;
  }
  return out.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}

/* → a Response to return at once, or null to go on. d: { slack(env, text, { oneoff: true }), audit(env, rec), now } */
export async function guard(request, env, d = {}) {
  if (!env.RATE) return null;
  const url = new URL(request.url), path = url.pathname, ip = ipOf(request);
  if (!ip || allowedPath(path)) return null;
  const now = d.now || Date.now();
  const trapped = isTrap(path) || hasFakeKey(request, url);
  if (trapped) {
    const ua = request.headers.get('User-Agent') || '';
    await blockIp(env, ip, { why: isTrap(path) ? 'trap-path' : 'fake-key', path, ua, now });
    try { if (d.audit) await d.audit(env, { area: 'אבטחה', action: 'IP נחסם ל-7 ימים: נגע במלכודת', ok: false, review: true, detail: `${ip} · ${path}`.slice(0, 200) }); } catch {}
    const ak = 'blkalert:' + ip + ':' + ilDay(now);
    if (!(await env.RATE.get(ak))) {
      await env.RATE.put(ak, '1', { expirationTtl: 2 * 86400 });
      try { if (d.slack) await d.slack(env, `🛡️ *IP נחסם ל-7 ימים* · ${ip} · ${path.slice(0, 60)} · ${isTrap(path) ? 'נתיב מלכודת' : 'מפתח מזויף'}`, { oneoff: true }); } catch {}
    }
    return new Response('Not found', { status: 404 });
  }
  if (!path.startsWith('/api/')) return null;
  const rec = await env.RATE.get('blk:ip:' + ip);
  if (!rec) return null;
  return new Response(JSON.stringify({ ok: false, error: 'blocked' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
}
function hasFakeKey(request, url) {
  const h = request.headers.get('x-admin-key') || request.headers.get('Authorization') || '';
  return h.includes(FAKE_KEY) || url.search.includes(FAKE_KEY);
}
/* the POST body is checked too, but only for a small JSON body (the gate below reads it anyway) */
export async function bodyHasFakeKey(request) {
  if (request.method !== 'POST') return false;
  const n = Number(request.headers.get('Content-Length') || 0); if (n > 65536) return false;
  try { return (await request.clone().text()).includes(FAKE_KEY); } catch { return false; }
}
