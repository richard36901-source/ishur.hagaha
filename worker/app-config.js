/* 07/12 ishur client app · minimum version gate.
   POST /api/app/config {platform, version} → {min_version, message?}. Public, no session, never counted by the IP guard
   (ipguard.js ALLOW_PATHS). The app compares itself; the answer also carries update:true when the given version is lower.
   KV appmin:<ios|android> {min_version, message, at, by}, set from the app-admin page (tab "גרסאות"). */
export const PLATFORMS = ['ios', 'android'];
const VER = /^\d{1,4}(\.\d{1,4}){0,3}$/;
export const validVersion = v => VER.test(String(v || '').trim());
/* numeric per part: 1.10 > 1.9, 1.2 == 1.2.0. → -1 | 0 | 1 */
export function cmpVersion(a, b) {
  const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
export async function readMin(env, platform) { try { return JSON.parse((await env.RATE.get('appmin:' + platform)) || 'null'); } catch { return null; } }
export async function configAnswer(env, b) {
  const platform = String((b && b.platform) || '').toLowerCase();
  if (!PLATFORMS.includes(platform)) return { status: 400, body: { ok: false, error: 'bad-platform' } };
  const rec = await readMin(env, platform);
  const min = rec && validVersion(rec.min_version) ? rec.min_version : '0';
  /* 07/12: Face ID shows in the app only when this answers true. Off by default; switched on per environment with
     KV apppasskeys = "on" once the passkey routes and the AASA are live there (staging first, production on Richard's go). */
  let passkeys = false; try { passkeys = (await env.RATE.get('apppasskeys')) === 'on'; } catch {}
  const body = { ok: true, min_version: min, passkeys };
  if (rec && rec.message) body.message = String(rec.message);
  if (validVersion(b.version)) body.update = cmpVersion(b.version, min) < 0;
  return { status: 200, body };
}
export async function setMin(env, platform, min_version, message, by = '') {
  if (!PLATFORMS.includes(platform)) return { ok: false, error: 'bad-platform' };
  if (!validVersion(min_version)) return { ok: false, error: 'bad-version' };
  const rec = { min_version: String(min_version).trim(), message: String(message || '').trim().slice(0, 300), at: new Date().toISOString(), by };
  await env.RATE.put('appmin:' + platform, JSON.stringify(rec));
  return { ok: true, rec };
}
