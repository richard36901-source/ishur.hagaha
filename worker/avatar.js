/* ============================================================================
   07/12/2026 Richard: a picture (photo or logo) for every staff user, in place of the letter.
   POST /api/auth/avatar  {session, action}
     · 'all'                     → every active user: {email, name, img (data URL or '')}. Any signed-in user.
     · 'set'   {email?, image}   → one picture. Your own; another user's only for a manager.
     · 'clear' {email?}          → takes the picture off. Same rule.
     · 'name'  {email, name}     → the display name. A manager only.
   A manager = the owner, or a user with the "ניהול" role (roles.js 'admin'): Richard and Shalev.
   The browser makes the picture about 128px (a canvas) before it sends it. Here: JPEG, PNG or WebP only, checked by
   its first bytes (never SVG: it can carry a script), at most 512 KB. Kept in KV avatar:<email>, never on an open URL:
   the picture only leaves this route, and the route only answers a valid session (read here, not from the gate,
   which lets a request through when it fails).
   ============================================================================ */
import { readSession, getUser, listUsers, normEmail, logAction } from './auth.js';
import { rolesOf } from './roles.js';
import { okJson, deny } from './lib.js';

export const AVATAR_KEY = email => 'avatar:' + normEmail(email);
export const AVATAR_MAX = 512 * 1024;   /* 08/12 Richard: full quality — 512px pictures, up to 512 KB */
const TYPES = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46] };

/* a data URL → {ok, mime, b64} or {ok:false, error} */
export function checkImage(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return { ok: false, error: 'bad-type' };
  let bytes;
  try { bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0)); } catch { return { ok: false, error: 'bad-image' }; }
  if (!bytes.length) return { ok: false, error: 'bad-image' };
  if (bytes.length > AVATAR_MAX) return { ok: false, error: 'too-big' };
  const sig = TYPES[m[1]];
  if (!sig.every((b, i) => bytes[i] === b)) return { ok: false, error: 'bad-image' };
  if (m[1] === 'image/webp' && String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP') return { ok: false, error: 'bad-image' };
  return { ok: true, mime: m[1], b64: m[2] };
}

export async function isManager(env, user) {
  if (!user || user.active === false) return false;
  if (user.role === 'owner') return true;
  try { return (await rolesOf(env, user)).includes('admin'); } catch { return false; }
}

const cleanName = v => String(v || '').replace(/[<>"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
async function readImg(env, email) { try { const v = JSON.parse((await env.RATE.get(AVATAR_KEY(email))) || 'null'); return v && v.b64 ? 'data:' + v.mime + ';base64,' + v.b64 : ''; } catch { return ''; } }

export async function handleAvatar(request, env, origin) {
  if (!env.RATE) return deny(503, 'no-store', origin);
  if (request.method !== 'POST') return deny(405, 'post-only', origin);
  if (Number(request.headers.get('Content-Length') || 0) > 200000) return deny(413, 'too-big', origin);
  let b = {}; try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return deny(400, 'bad-json', origin);
  const token = request.headers.get('x-ishur-session') || (typeof b.session === 'string' ? b.session : '');
  const me = await readSession(env, token);
  if (!me || me.active === false) return deny(401, 'no-session', origin);
  const action = String(b.action || 'all');

  if (action === 'all') {
    const users = (await listUsers(env)).filter(u => u && u.active !== false);
    const out = await Promise.all(users.map(async u => ({ email: u.email, name: u.name || '', img: await readImg(env, u.email) })));
    return okJson({ ok: true, me: me.email, manager: await isManager(env, me), users: out }, origin);
  }
  if (!['set', 'clear', 'name'].includes(action)) return deny(400, 'bad-action', origin);
  const target = normEmail(b.email || me.email);
  if (!target) return deny(400, 'bad-email', origin);
  const self = target === me.email;
  if ((action === 'name' || !self) && !(await isManager(env, me))) return deny(403, 'manager-only', origin);
  const user = self ? me : await getUser(env, target);
  if (!user) return deny(404, 'no-user', origin);

  if (action === 'set') {
    const c = checkImage(b.image);
    if (!c.ok) return deny(c.error === 'too-big' ? 413 : 400, c.error, origin);
    await env.RATE.put(AVATAR_KEY(target), JSON.stringify({ mime: c.mime, b64: c.b64, at: new Date().toISOString(), by: me.email }));
  } else if (action === 'clear') {
    await env.RATE.delete(AVATAR_KEY(target));
  } else {
    const name = cleanName(b.name);
    if (!name) return deny(400, 'bad-name', origin);
    const fresh = (await getUser(env, target)) || user;
    await env.RATE.put('user:' + fresh.email, JSON.stringify({ ...fresh, name }));
  }
  await logAction(env, { u: me.email, a: 'auth/avatar · ' + action + ' · ' + target, p: '/api/auth/avatar' }).catch(() => {});
  return okJson({ ok: true, email: target, action }, origin);
}
