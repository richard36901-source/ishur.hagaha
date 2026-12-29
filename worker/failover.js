/* ── 30/11/26 (Richard): "If the first time a message did not reach a guest
   from our number 1, send it from our second number." ──────────────────────
   Pure rules + KV bookkeeping for the guest-number failover. No imports from
   whatsapp.js / index.js (both import this) — the send itself is injected.

   When a guest TEMPLATE sent from number A fails — synchronously (Graph error
   at send time, whatsapp.js post) or asynchronously (status webhook
   statuses[].status === 'failed', index.js) — the exact same template body is
   sent ONCE from the other guest number. Never twice for one message
   (fo:<wamid> claim), never back from the failover (fochild:<wamid>), never
   with a single guest number, never outside guest hours, never while
   GUEST_FAILOVER is anything but "on".

   Which codes fail over — Meta Cloud API error-code page, read 30/11/26.
   Both guest numbers sit on ONE WABA (1378764257421712), so anything scoped
   to the WABA, the app, the recipient or the content fails identically on the
   second number. Only codes scoped to the SENDING PHONE NUMBER fail over:
     131048  spam rate limit — restrictions on how many messages THIS number may send
     131056  pair rate limit — too many from this sender number to this recipient (B is a new pair)
     130429  throughput reached — Meta's page says "for the app"; our judgement, matching the
             existing per-number cap handling in index.js, is that MPS is metered per number
     131045  phone number registration error
     133010  phone number not registered on the platform
     133000  a previous deregistration attempt failed (number state)
   Never fail over (documented; anything not listed above is also a no):
     recipient  131026 not on WhatsApp / old client / terms · 131021 sender = recipient ·
                131047 24h window (free text, not templates) · 131049 per-user marketing
                limit ("healthy ecosystem") · 131050 user stopped marketing ·
                130472 user in Meta's marketing experiment · 131030 recipient not allowed
     content    131051 unsupported type · 131052/131053 media · 131008/131009/135000/100
                parameters · 132xxx template errors (templates are per WABA — same on B)
     WABA/app   131042 payment method · 368 / 131031 account restricted · 80007 WABA rate
                limit · 130497 country restriction · 131057 maintenance · 4 app rate limit
     unknown    131000 / 131016 / 133004 — platform-side, not number-specific; the
                existing retry path handles them
   Departures from the 30/11 brief: 131042, 80007, 368, 131031 were listed as
   fail-over examples, but Meta scopes them to the WABA, which both numbers
   share — a second send would fail the same way. 130472 was listed too; it is
   the recipient's marketing experiment (per user), so it is skipped. */
export const FAILOVER_CODES = new Set(['131048', '131056', '130429', '131045', '133010', '133000']);
export const NO_FAILOVER_CODES = new Set([
  '131026', '131021', '131047', '131049', '131050', '130472', '131030',
  '131051', '131052', '131053', '131008', '131009', '135000', '100',
  '131042', '368', '131031', '80007', '130497', '131057', '4',
  '131000', '131016', '133004',
]);
export function failoverCode(code) {
  const c = String(code || '').trim();
  if (!c || /^132\d{3}$/.test(c) || NO_FAILOVER_CODES.has(c)) return false;
  return FAILOVER_CODES.has(c);
}
/* "131048: Spam rate limit hit" → "131048"; "unreachable" / "500: …" → '' / '500' */
export function codeOf(err) { const m = /^\s*(\d+)/.exec(String(err || '')); return m ? m[1] : ''; }
/* kill switch: only an explicit "on" enables it (wrangler.toml sets "on" in both envs) */
export function failoverOn(env) { return String((env && env.GUEST_FAILOVER) || '').toLowerCase() === 'on'; }

/* Guest hours for a failover: 09:00–19:00 Israel (the guest window), Friday until
   13:00, never Saturday; on top, the Shabbat hold (Fri 14:00 → Sun 06:00, index.js
   shabbatHold) and sendWindowState (shir.js) are injected by the caller and must
   also say open. The local rule alone is the stricter of all three. */
export function failoverHoursOpen(now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)).map(x => [x.type, x.value]));
  const mins = Number(p.hour) * 60 + Number(p.minute);
  if (p.weekday === 'Sat') return false;
  if (p.weekday === 'Fri') return mins >= 9 * 60 && mins < 13 * 60;
  return mins >= 9 * 60 && mins < 19 * 60;
}
function ilDayOf(now) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(now)); }

/* Every gate a failover must pass. Returns '' when clear, else the reason.
   deps (all optional): now, shabbatHold(now), sendWindowState(Date) → {open},
   isNoContactDay(iso). */
export async function failoverBlocked(env, phone, deps = {}) {
  const now = deps.now != null ? deps.now : Date.now();
  if (!failoverOn(env)) return 'off';
  if (!failoverHoursOpen(now)) return 'hours';
  if (deps.shabbatHold && deps.shabbatHold(now)) return 'shabbat';
  if (deps.sendWindowState && !deps.sendWindowState(new Date(now)).open) return 'window';
  if (deps.isNoContactDay && deps.isNoContactDay(ilDayOf(now))) return 'no-contact-day';
  if (env.RATE) {
    const p = String(phone || '');
    const [paused, oo, bl, held] = await Promise.all(['paused', 'optout:' + p, 'block:' + p, 'wacap:guests'].map(k => env.RATE.get(k).catch(() => null)));
    if (paused) return 'paused';
    if (oo || bl) return 'optout';
    if (held) return 'cap-held';
  }
  return '';
}

/* KV keys */
/* ── 29/12/26 (Richard): "שאם נמסר ממספר א ונכשל פעם הבאה זה שולח ממספר ב. זה החוק" ──
   The next template to a guest whose last message FAILED from number A goes from the other
   guest number, whatever the code was. This adds no attempt: it only chooses the number for an
   attempt that the existing rules already allow (3 per wave, window, Shabbat, pause, opt-out,
   daily room, held numbers). A dead number (wdead:, e.g. 131026) is still never sent again.
   gfailpid:<phone> = the number the last failed message went out from, 30 days. A later
   failure from B overwrites it, so the attempt after that goes from A again. Same kill switch. */
export const LASTFAIL_TTL = 30 * 86400;
export const lastFailKey = phone => 'gfailpid:' + String(phone || '').replace(/\D/g, '');
export async function noteFailedFrom(env, phone, pid) {
  if (!env || !env.RATE || !phone || !pid) return;
  await env.RATE.put(lastFailKey(phone), String(pid), { expirationTtl: LASTFAIL_TTL }).catch(() => {});
}
export async function lastFailedFrom(env, phone) {
  if (!env || !env.RATE || !phone || !failoverOn(env)) return '';
  return String((await env.RATE.get(lastFailKey(phone)).catch(() => null)) || '');
}
/* which open number gets the template: not the one that failed last, when another one is open */
export function avoidFailedNumber(open = [], failed = '') {
  if (!failed) return '';
  const other = open.filter(r => r && r.id !== String(failed));
  return other.length ? other[0].id : '';
}
export const FO_TTL = 3 * 86400;
export const foClaimKey = wamid => 'fo:' + wamid;          /* this message already failed over (or tried) */
export const foChildKey = wamid => 'fochild:' + wamid;     /* this message IS a failover — never fail over again */
export const foSrcKey = wamid => 'fosrc:' + wamid;         /* the exact Graph body to replay */
