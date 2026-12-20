/* ==========================================================================
   wa-health.js — two questions about a WhatsApp number, answered in ONE place.

   1. May a held guest number be released? (holdReleasable)
      20/12/26: Meta refused guest sends with 131042 at 09:28. The balance was
      paid within hours, but the hold stayed until it was deleted by hand at
      17:12, because every release path waited for can_send_message ===
      'AVAILABLE'. Meta's overall value for these numbers is 'LIMITED' in the
      normal state: the roll-up is LIMITED when any entity is limited, and the
      entities carry the calling codes 141010 / 138024 / 138025 that have
      nothing to do with messages (brain finding 20/12: "can_send_message=
      LIMITED" for both numbers during the whole hold).
      The rule now reads the REASON, not the word:
        AVAILABLE                                   → release
        LIMITED, every error code is a known-benign → release
        LIMITED with 131042 / a cap code / an unknown code → keep
        BLOCKED, empty, unreadable                  → keep (fail closed)
      An unknown code keeps the hold on purpose: a release that Meta refuses
      again costs each guest of that burst one of three cap strikes (wcapn).

   2. What is Meta's messaging limit? (metaLimit, graphPhone)
      `messaging_limit_tier` is deprecated and no longer returned. The limit
      is set per business portfolio, shared by all its numbers, and read from
      `whatsapp_business_manager_messaging_limit` on the phone number.
      No field → 'unknown' (limit null). Never a silent 250.
   ========================================================================== */
import { TIER_LIMITS } from './budget.js';

/* calling / SIP codes that sit in health_status all the time and do not stop messages */
export const HEALTH_OK_CODES = new Set(['141010', '138024', '138025']);
/* the refusals that put a guest number on hold (index.js capHit) */
export const HOLD_CODES = new Set(['131042', '131048', '130429']);
const CAP_TEXT = /business-initiated conversations/i;

/* every error_code and error_description anywhere inside a health_status object */
export function healthErrors(hs) {
  const codes = [], texts = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(walk);
    for (const [k, v] of Object.entries(o)) {
      if (k === 'error_code' && v != null) codes.push(String(v));
      else if (k === 'error_description' && v != null) texts.push(String(v));
      else walk(v);
    }
  };
  walk(hs);
  return { codes: [...new Set(codes)], texts };
}

/* → { ok, can, codes, blocking, why } */
export function holdReleasable(hs) {
  if (!hs || typeof hs !== 'object') return { ok: false, can: '', codes: [], blocking: [], why: 'unreadable' };
  const can = String(hs.can_send_message || '');
  const { codes, texts } = healthErrors(hs);
  if (can === 'AVAILABLE') return { ok: true, can, codes, blocking: [], why: 'available' };
  if (can !== 'LIMITED') return { ok: false, can, codes, blocking: codes.filter(c => !HEALTH_OK_CODES.has(c)), why: can ? can.toLowerCase() : 'unreadable' };
  const blocking = codes.filter(c => !HEALTH_OK_CODES.has(c));
  if (blocking.some(c => HOLD_CODES.has(c))) return { ok: false, can, codes, blocking, why: 'blocking-code' };
  if (texts.some(t => CAP_TEXT.test(t))) return { ok: false, can, codes, blocking, why: 'cap-text' };
  if (blocking.length) return { ok: false, can, codes, blocking, why: 'unknown-code' };
  return { ok: true, can, codes, blocking: [], why: 'limited-benign' };
}
/* The release decision. `hits` = how many times Meta refused this number in the last 24 h (wacapn).
   AVAILABLE releases always. LIMITED-benign is health saying "nothing wrong that I can see", and it is NOT proven
   that health_status shows a 131042 refusal at all (20/12: it read LIMITED from the morning on). So a release on
   LIMITED is allowed only while the number was refused at most MAX_BLIND_RELEASES times: every refused release costs
   the guests of that burst one cap strike (wcapn, dead on the 4th), and this bound keeps it to 3 at the very most.
   After that only AVAILABLE, a real accepted send (the template probe) or a person releases it.
   → { ok, v, keep_count }  keep_count: the release proved nothing, so the refusal counter must stay. */
export const MAX_BLIND_RELEASES = 2;
export function releaseDecision(hs, hits = 0) {
  const v = holdReleasable(hs);
  if (!v.ok) return { ok: false, v, keep_count: true, why: v.why };
  if (v.can === 'AVAILABLE') return { ok: true, v, keep_count: false, why: v.why };
  if ((Number(hits) || 0) > MAX_BLIND_RELEASES) return { ok: false, v, keep_count: true, why: 'refused-after-release' };
  return { ok: true, v, keep_count: true, why: v.why };
}
export function holdDetail(v) {
  return `can_send_message=${v.can || '?'} · codes=${v.codes.length ? v.codes.join(',') : '—'} · ${v.why}`;
}

/* Meta's limit out of a phone-number (or WABA) Graph object.
   → { tier: 'TIER_10K' | 'unknown', limit: number | null, unlimited, source } */
export const LIMIT_FIELD = 'whatsapp_business_manager_messaging_limit';
export function metaLimit(j) {
  const neu = j && j[LIMIT_FIELD], old = j && j.messaging_limit_tier;
  const name = String(neu || old || '');
  const n = name ? TIER_LIMITS[name] : undefined;
  if (n === undefined) return { tier: name || 'unknown', limit: null, unlimited: false, source: neu ? LIMIT_FIELD : old ? 'messaging_limit_tier' : 'none' };
  return { tier: name, limit: Number.isFinite(n) ? n : null, unlimited: !Number.isFinite(n), source: neu ? LIMIT_FIELD : 'messaging_limit_tier' };
}

/* GET <path>?fields=<the limit field>,<fields>. If Meta refuses the request (a field this Graph version does not
   know), ask again without the limit field, so the other fields are never lost with it. → the JSON, or null. */
export async function graphPhone(path, token, fields, fetchFn = fetch, diag = null) {
  const get = async (f, tag) => {
    const r = await fetchFn(`https://graph.facebook.com/v21.0/${path}?fields=${f}`, { headers: { Authorization: 'Bearer ' + token } }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (r && r.ok) return j;
    /* Meta's own words, so an "unknown" on the screen can be explained (code + message only, never the token) */
    if (diag) diag[tag] = r ? { status: r.status, code: (j && j.error && j.error.code) ?? null, message: String((j && j.error && j.error.message) || '').slice(0, 200) } : { status: 0, message: 'unreachable' };
    return null;
  };
  return (await get(`${LIMIT_FIELD},${fields}`, 'limit_field_error')) || (await get(fields, 'error'));
}
