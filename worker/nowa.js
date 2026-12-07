/* 07/12/26 (Richard, לירז ביטון's board): guests were painted "אין וואטסאפ" who do
   have WhatsApp. Cause: ONE Meta 131026 ("Message undeliverable") made the guest
   terminal and the board turned failed+131026 into "no WhatsApp". 131026 is not
   proof: Meta also returns it for old app versions, users who blocked the
   business, terms not accepted, and as a throttle on marketing templates — on
   03/12 one guest got failed 131026 AND delivered AND read on the same wamid.

   The rule now (one place, pure, tested):
     "no WhatsApp" only when 131026 came back on at least NOWA_MIN_DAYS different
     days for that phone, and nothing ever contradicted it: no delivered/read, no
     inbound message, no marketing-limit code (131049/130472/131050) on the phone.
   Everything else is "לא נמסר" with the reason.

   KV (per phone, all events — the phone's WhatsApp does not depend on the event):
     w26:<phone>   JSON array of IL days a 131026 came back (max 10, TTL 120 d)
     wok:<phone>   a delivered/read/inbound was seen (TTL 120 d) — veto
     wveto:<phone> a marketing-limit code was seen (TTL 120 d) — veto

   This module changes LABELS and adds evidence keys only. It does not reopen,
   resend or retry anyone: the send engine's wdead: keys are untouched. */

export const NOWA_MIN_DAYS = 2;
export const NOWA_CODE = '131026';
export const MARKETING_LIMIT_CODES = /^(131049|130472|131050)$/;
const TTL = 120 * 86400;

/* pure: is this guest really "no WhatsApp"? */
export function noWaVerdict({ code, strikeDays = [], reachable = false, veto = false } = {}) {
  if (String(code || '') !== NOWA_CODE) return false;
  if (reachable || veto) return false;
  return new Set((strikeDays || []).filter(Boolean)).size >= NOWA_MIN_DAYS;
}

/* the board / app label for a failed guest */
export function failLabel(noWa) { return noWa ? 'אין וואטסאפ' : 'לא נמסר'; }

/* pure: per-event "no WhatsApp" rate findings. rows = [{token, name, sent, nowa}] */
export function noWaRateFindings(rows, { threshold = 0.08, minSent = 20 } = {}) {
  return (rows || []).filter(r => (r.sent || 0) >= minSent && (r.nowa || 0) / r.sent > threshold)
    .map(r => ({ ...r, rate: Math.round((r.nowa / r.sent) * 1000) / 10 }));
}

const parse = s => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

/* webhook side: a failed status for a guest phone */
export async function recordFailure(env, phone, code, day) {
  if (!env || !env.RATE || !phone) return;
  const c = String(code || '');
  if (c === NOWA_CODE) {
    const days = parse(await env.RATE.get('w26:' + phone).catch(() => null));
    if (!days.includes(day)) { days.push(day); await env.RATE.put('w26:' + phone, JSON.stringify(days.slice(-10)), { expirationTtl: TTL }).catch(() => {}); }
  } else if (MARKETING_LIMIT_CODES.test(c)) {
    await env.RATE.put('wveto:' + phone, c, { expirationTtl: TTL }).catch(() => {});
  }
}

/* webhook side: delivered / read / an inbound message proves the phone has WhatsApp */
export async function markReachable(env, phone, why = 'delivered') {
  if (!env || !env.RATE || !phone) return;
  await env.RATE.put('wok:' + phone, String(why), { expirationTtl: TTL }).catch(() => {});
}

/* board side: the evidence for one phone */
export async function noWaFor(env, phone, code) {
  if (String(code || '') !== NOWA_CODE || !env || !env.RATE || !phone) return false;
  const [d, ok, veto] = await Promise.all(['w26:', 'wok:', 'wveto:'].map(p => env.RATE.get(p + phone).catch(() => null)));
  return noWaVerdict({ code, strikeDays: parse(d), reachable: !!ok, veto: !!veto });
}
