/* ============================================================================
   ishur.io · sms-fallback.js · one SMS to a guest WhatsApp could not reach (15/12/2026)
   ----------------------------------------------------------------------------
   Richard: "We also need SMS. Only for the numbers that failed, so we will not
   have to call them. The fallback is SMS, and whoever answers by SMS drops out
   of the calls."

   A guest whose invitation (wave 1) failed for good carries wdead:<token>:1:<phone>
   (index.js, the Meta status webhook). For an event with the `smsfb` flag on, that
   guest gets ONE SMS with a personal answer link. The link opens rsvp.html with
   the name filled in; the answer is written through the same writer a WhatsApp
   answer uses (writeGuestReply → rsvpfinal:<guest id>), so the dialer skips the
   guest exactly as it does after a WhatsApp answer.

   Telnyx facts (checked 15/12): SMS to Israel works only with an alphanumeric
   sender + a messaging profile, and it is ONE-WAY (the guest cannot reply by SMS,
   hence the link). About $0.04 per part; Hebrew is UCS-2: 70 characters in one
   part, 67 per part after that. So the text is built to fit one part when it can.

   22/12 Richard ("תדליק אסמס לכל האירועים... רק למי שווצאפ אליו נכשל שלוש פעמים... שלב לפני שהם עוברים
   לשיחה... לכלול עלויות"): with env.SMS_ALL_EVENTS === '1' every event is in without a tick; smsoff:<token> takes
   one event out (it wins over everything). WHO qualifies (smsWhy): the invitation failed three counted times, or
   Meta said 131026 (the number is not on WhatsApp: final by nature, a retry cannot help). NOT: 131048 / 130429 /
   131042 (the cap or the payment of OUR number, the guest never failed), 131050 or a nomkt:<phone> mark (asked
   WhatsApp to stop our marketing). The SMS is the step BEFORE the calls round: the dialer does not ring a guest for
   SMS_CALL_GAP_H hours (default 4) after their SMS went out (smsCallHold), and never rings one who answered.
   Money: SMS is paid from the SAME Telnyx balance as the calls, so nothing goes out when that balance is under
   SMS_BALANCE_FLOOR USD (default 10): the calls keep their money. The price is Telnyx's own number when the answer
   carries it, else env.SMS_PART_CENTS per part (measured 15/12: $0.231 a part to Israel, not the $0.04 first
   assumed), written to the guest's mark, the event cost (addEvCost) and smscost:<day> (USD cents, the money pages).

   OFF unless env.SMS_FALLBACK === '1' AND (the event flag smsfb:<token> is on OR env.SMS_ALL_EVENTS === '1').
   Never: 21:00–09:00, Friday 14:00 → Sunday 06:00, a no-contact day, a paused
   system, a past / cancelled / held / client-stopped / hostess-only event, the
   event day and the day before it (the same rule as the invitation retry), staging.

   KV: smsfb:<token>            the event flag (/api/event-flag flag:'smsfb')
       smsoff:<token>           this event gets no SMS (/api/event-flag flag:'smsoff')
       smsfb:<token>:<phone>    the SMS for this guest: written BEFORE the request, never twice. THE one record of
                                an SMS: {at, g, st, id, error, text, parts, cents}
       smscost:<day>            what the day's SMS cost, USD cents
       nomkt:<phone>            Meta answered 131050 for this phone once (index.js, the status webhook)
       smsg:<key>               the personal link → {t: token, g: guest id, p: phone}, 60 days
       smsans:<token>:<phone>   the guest answered through the link (channel 'sms')
       smsfbtick:<day>:<hour>   the pacer asked this hour
       log:<phone>:<ts>         22/12: the SMS and the link answer, in the inbox thread (sms-inbox.js)
   Nothing here imports index.js: its helpers arrive as deps (d).
   ========================================================================== */
import { normPhone, isTestPhone, sendingPaused, okJson, deny } from './lib.js';
import { isStaging, isAllowedPhone, BLOCKED } from './staging-guard.js';
import { isQuiet } from './notify.js';
import { sendWindowState, isNoContactDay, ilDate, callPartyLimit } from './shir.js';
import { retryDayAllowed } from './eventday.js';
import { logSmsOut, logSmsAnswer } from './sms-inbox.js';   /* 22/12: every SMS and every link answer in the inbox thread */

export const SMS_ANSWER_LABEL = 'ענה בקישור SMS';   /* column "answer" on the guest row: how reports tell the channel */
export const SMS_PART_CENTS = 4;
/* USD cents per part: production sets SMS_PART_CENTS = 23.1 (Telnyx's detail record of 15/12, rate 0.231, Israel) */
export const smsPartCents = env => { const v = Number(env && env.SMS_PART_CENTS); return v > 0 && v < 200 ? v : SMS_PART_CENTS; };
export const SMS_CALL_GAP_H = 4, SMS_BALANCE_FLOOR = 10;
const CAP_CODES = /^(131048|130429|131042)$/;
/* why a guest with a wdead mark gets NO SMS ('' = they qualify). wdead is written by the status webhook in three
   cases only: the third counted failure, 131026 on the first, and a fourth cap answer. */
export function smsWhy(code) {
  const c = String(code || '').trim();
  if (c === '131050') return 'stopped-marketing';
  if (CAP_CODES.test(c)) return 'whatsapp-cap';
  return '';
}
export const smsReason = code => String(code || '').trim() === '131026' ? 'לא בוואטסאפ (131026, סופי)' : 'וואטסאפ נכשל 3 פעמים';
/* is this event in? → '' | 'event-off' | 'flag-off' */
export async function smsEventWhy(env, token) {
  if (await env.RATE.get('smsoff:' + token).catch(() => null)) return 'event-off';
  if (env.SMS_ALL_EVENTS === '1') return '';
  return (await env.RATE.get('smsfb:' + token).catch(() => null)) ? '' : 'flag-off';
}
/* the Telnyx balance the calls live on (bill:telnyx, written every 10 minutes by telnyxBalanceWatch). null = unknown */
export async function smsBalance(env) {
  try { const j = JSON.parse((await env.RATE.get('bill:telnyx')) || 'null'); return j && Number.isFinite(Number(j.available)) ? Number(j.available) : null; } catch { return null; }
}
export const smsFloor = env => { const v = Number(env && env.SMS_BALANCE_FLOOR); return v >= 0 && String((env && env.SMS_BALANCE_FLOOR) ?? '') !== '' ? v : SMS_BALANCE_FLOOR; };
/* the dialer's question: did this guest get an SMS less than the gap ago? Only a mark that says 'sent' holds a call:
   a guest the SMS could not reach, or did not qualify for, is never held. */
export async function smsCallHold(env, token, phone, now = Date.now()) {
  if (!env.RATE || env.SMS_FALLBACK !== '1') return false;
  const gap = Number(env.SMS_CALL_GAP_H); const hours = gap >= 0 && String(env.SMS_CALL_GAP_H ?? '') !== '' ? gap : SMS_CALL_GAP_H;
  if (!hours) return false;
  try {
    const j = JSON.parse((await env.RATE.get(`smsfb:${token}:${normPhone(phone || '')}`)) || 'null');
    const at = j && j.st === 'sent' ? Date.parse(j.at) : NaN;
    return Number.isFinite(at) && now - at >= 0 && now - at < hours * 3600e3;
  } catch { return false; }
}
async function addDayCost(env, day, cents) {
  if (!cents) return;
  const cur = Number(await env.RATE.get('smscost:' + day).catch(() => 0)) || 0;
  await env.RATE.put('smscost:' + day, String(Math.round((cur + cents) * 100) / 100), { expirationTtl: 400 * 86400 }).catch(() => {});
}
const MARK_TTL = 120 * 86400, KEY_TTL = 60 * 86400;
const TOKEN_RE = /^[0-9a-f-]{36}$/, KEY_RE = /^[A-Za-z0-9]{8,16}$/;

/* ── the text ─────────────────────────────────────────────────────────────── */
/* GSM-7 basic set; anything else (Hebrew) makes the message UCS-2 */
const GSM7 = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà]*$/;
export function smsParts(text) {
  const s = String(text || ''); if (!s) return 0;
  const [one, multi] = GSM7.test(s) ? [160, 153] : [70, 67];
  return s.length <= one ? 1 : Math.ceil(s.length / multi);
}
const shortDate = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? Number(m[3]) + '.' + Number(m[2]) : ''; };
const tidy = (v, n) => String(v || '').replace(/[‎‏\r\n<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/* One short Hebrew line: whose event, when, "לאישור הגעה:" and the link. `event` = {hosts, occasion, date}; hosts are
   the names the guests know (column AI), never the paying client. The fullest wording that fits ONE part wins; when
   none does (long names), the warm wording in two parts. */
export function smsText(event, link, opt) {
  const hosts = tidy(event && event.hosts, 40), occ = tidy(event && event.occasion, 20), d = shortDate(event && event.date);
  const ask = 'לאישור הגעה: ' + String(link || '');
  const what = occ ? 'ל' + occ : 'לאירוע';
  const forms = hosts
    ? [`הוזמנתם ${what} של ${hosts}${d ? ' ב-' + d : ''}. ${ask}`,
      `${occ ? 'ה' + occ : 'האירוע'} של ${hosts}${d ? ' ' + d : ''}. ${ask}`,
      `${hosts}${d ? ' ' + d : ''} ${ask}`]
    : [`הוזמנתם ${what}${d ? ' ב-' + d : ''}. ${ask}`, `${occ ? 'ה' + occ : 'האירוע'}${d ? ' ' + d : ''} ${ask}`];
  const one = forms.find(t => smsParts(t) === 1);
  if (one || !(opt && opt.onePart)) return one || forms.find(t => smsParts(t) === 2) || forms[forms.length - 1];
  /* 22/12 Richard: "שיצא רק חלק אחד תמיד" (SMS_ONE_PART=1). Long names: a shorter ask, then no ask, then no date,
     then the names cut to what one part holds. The link is never cut. */
  const L = String(link || ''), dd = d ? ' ' + d : '';
  const short = [`${hosts}${dd} לאישור: ${L}`, `${hosts}${dd} ${L}`, `${hosts} ${L}`].find(t => smsParts(t) === 1);
  if (short) return short;
  const room = 70 - L.length - 1;
  if (room <= 0) return L;
  let cut = hosts.slice(0, room);   /* never half a word */
  if (hosts[room] && hosts[room] !== ' ' && cut.lastIndexOf(' ') > 0) cut = cut.slice(0, cut.lastIndexOf(' '));
  return `${cut.trim()} ${L}`;
}
export const smsOnePart = env => ({ onePart: !!env && env.SMS_ONE_PART === '1' });

/* ── the personal link ────────────────────────────────────────────────────── */
/* https://ishur.io/rsvp.html?g=<8 random characters>. The key says nothing about the phone or the event (it is a
   random id, KV holds what it means) and 62^8 cannot be guessed inside the route's rate limit. Only `g` rides in the
   link: with the 36-character public id next to it the SMS could never fit one part. */
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function randomKey(n = 8) {
  let out = '';
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) { if (b < 248 && out.length < n) out += ALPHA[b % 62]; }
  return out;
}
export const smsLink = key => 'https://ishur.io/rsvp.html?g=' + key;
export async function mintGuestKey(env, { token, guest_id, phone }) {
  for (let i = 0; i < 4; i++) {
    const key = randomKey();
    if (await env.RATE.get('smsg:' + key)) continue;
    await env.RATE.put('smsg:' + key, JSON.stringify({ t: token, g: guest_id, p: normPhone(phone) }), { expirationTtl: KEY_TTL });
    return key;
  }
  return '';
}
export async function resolveGuestKey(env, key) {
  if (!env.RATE || !KEY_RE.test(String(key || ''))) return null;
  try { const j = JSON.parse((await env.RATE.get('smsg:' + key)) || 'null'); return j && TOKEN_RE.test(j.t) && j.g ? { token: j.t, guest_id: String(j.g), phone: String(j.p || '') } : null; } catch { return null; }
}

/* the name the SMS leaves from (alphanumeric: Israel gets no reply path) */
export const smsSender = env => String((env && (smsProvider(env) === 'textme' ? env.TEXTME_SENDER : env.TELNYX_SMS_SENDER)) || 'ishur');
/* 22/12 Richard: "תמצא לי ספק אסמס זול יותר". SMS_PROVIDER=textme sends through TextMe (Israel, about 5 agorot a
   message, its own prepaid package) in place of Telnyx (about 85 agorot, the calls' balance). Anything else = Telnyx. */
export const smsProvider = env => (env && String(env.SMS_PROVIDER || '').toLowerCase() === 'textme' ? 'textme' : 'telnyx');
export const smsConfigured = env => !!env && (smsProvider(env) === 'textme' ? !!(env.TEXTME_TOKEN && env.TEXTME_USER) : !!(env.TELNYX_KEY && env.TELNYX_SMS_PROFILE));
/* TextMe: POST https://my.textme.co.il/api, Bearer token, JSON root "sms". The answer is HTTP 200 either way: only
   status 0 with a shipment_id is a send. There is no idempotency key, so this request is never retried. */
async function sendTextme(env, p, body, d) {
  const r = await (d.fetch || fetch)('https://my.textme.co.il/api', { method: 'POST',
    headers: { Authorization: 'Bearer ' + env.TEXTME_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sms: { user: { username: String(env.TEXTME_USER) }, source: smsSender(env), destinations: { phone: '0' + p.slice(3) }, message: body } }) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  if (j && j.error === BLOCKED) return { ok: false, blocked: true, error: BLOCKED };
  const id = r && r.ok && j && Number(j.status) === 0 && j.shipment_id ? String(j.shipment_id) : '';
  if (!id) return { ok: false, error: (j && j.status != null ? 'textme-' + j.status + (j.message ? ' ' + String(j.message) : '') : (r ? 'http-' + r.status : 'unreachable')).slice(0, 160) };
  return { ok: true, id, parts: smsParts(body) };
}

/* ── the sender ───────────────────────────────────────────────────────────── */
/* → {ok, id, parts} | {ok:false, error, blocked?}. d.allowTest is for unit tests only: no route and no cron passes it.
   Staging: only an allow-listed phone gets as far as the request, and there the egress guard refuses every write to
   api.telnyx.com — that comes back as blocked, never as a send. */
export async function sendSms(env, to, text, d = {}) {
  const p = normPhone(to || ''), body = String(text || '');
  if (!/^9725\d{8}$/.test(p)) return { ok: false, error: 'not-il-mobile' };
  if (!body) return { ok: false, error: 'no-text' };
  if (isTestPhone(env, p) && !d.allowTest) return { ok: false, error: 'test-phone' };
  if (!smsConfigured(env)) return { ok: false, error: 'not-configured' };
  if (isStaging(env) && !isAllowedPhone(env, p)) return { ok: false, blocked: true, error: 'staging-not-allowlisted' };
  if (smsProvider(env) === 'textme') return isStaging(env) ? { ok: false, blocked: true, error: BLOCKED } : sendTextme(env, p, body, d);
  const r = await (d.fetch || fetch)('https://api.telnyx.com/v2/messages', { method: 'POST',
    headers: { Authorization: 'Bearer ' + env.TELNYX_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: smsSender(env), messaging_profile_id: String(env.TELNYX_SMS_PROFILE), to: '+' + p, text: body }) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  if (j && j.error === BLOCKED) return { ok: false, blocked: true, error: BLOCKED };
  const id = r && r.ok && j && j.data && j.data.id ? String(j.data.id) : '';
  if (!id) return { ok: false, error: String((j && j.errors && j.errors[0] && (j.errors[0].detail || j.errors[0].title)) || (r ? 'http-' + r.status : 'unreachable')).slice(0, 160) };
  /* Telnyx's own price for this message when the answer carries it (data.cost.amount, USD) and its own part count */
  const usd = j.data.cost && String(j.data.cost.currency || 'USD').toUpperCase() === 'USD' ? Number(j.data.cost.amount) : NaN;
  const parts = Number(j.data.parts) > 0 ? Number(j.data.parts) : smsParts(body);
  return usd > 0 ? { ok: true, id, parts, cents: Math.round(usd * 10000) / 100 } : { ok: true, id, parts };   /* no price in the answer: the caller prices it by parts */
}

/* ── when nothing may go out (the house rules, one place) ─────────────────── */
/* '' = open. No Shabbat check wired = closed (the same choice as rep-calls.js). */
export async function smsGate(env, d = {}) {
  const now = d.now != null ? Number(d.now) : Date.now();
  if (await sendingPaused(env)) return 'paused';
  if (isNoContactDay(ilDate(new Date(now)))) return 'no-contact-day';
  if (!d.shabbatHold || d.shabbatHold(now)) return 'shabbat';
  if (isQuiet(now)) return 'quiet-hours';
  const w = sendWindowState(new Date(now));
  return w.open ? '' : (w.why || 'window');
}
/* why this event gets no SMS ('' = it may) */
export async function eventBlock(env, raw, token, today) {
  const ev = ((raw && raw.events && raw.events.values) || []).find(r => String((r || [])[1] || '').trim() === token);
  if (!ev) return 'event-not-found';
  if (String(ev[27] || '').trim() === 'כן') return 'cancelled';
  const date = String(ev[6] || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'no-date';
  if (date < today) return 'past';
  if (!retryDayAllowed(date, today)) return 'event-too-close';
  for (const [k, why] of [['hold:', 'hold'], ['clientstop:', 'client-stop'], ['hostonly:', 'host-only']]) if (await env.RATE.get(k + token).catch(() => null)) return why;
  return '';
}
async function names(env, prefix) {
  const out = []; let cursor;
  for (let i = 0; i < 20; i++) {
    const page = await env.RATE.list({ prefix, cursor, limit: 1000 }).catch(() => null);
    if (!page) break;
    for (const k of page.keys) out.push(k.name.slice(prefix.length));
    if (page.list_complete) break;
    cursor = page.cursor;
  }
  return out;
}

/* ── the trigger, one event ───────────────────────────────────────────────── */
/* d: { dry, cap, now, raw | readSnapshot(env), shabbatHold(ms), phoneBlocked(env, phone), wrongNum(env, token, phone),
        logEvent(env, row), addEvCost(env, token, cents), fetch, allowTest (unit tests only: index.js never passes it) }
   A dry run shows who WOULD get it and which gates are closed, and sends nothing; it also works while the feature is off. */
export async function smsFallbackTick(env, token, d = {}) {
  const dry = d.dry === true, out = { ok: true, token: String(token || '').slice(0, 8), dry, sent: 0, failed: 0, dead: 0, skipped: {}, list: [] };
  if (!env.RATE || !TOKEN_RE.test(String(token || ''))) return { ...out, ok: false, why: 'bad-request' };
  const gates = [];
  if (env.SMS_FALLBACK !== '1') gates.push('off');
  if (isStaging(env)) gates.push('staging');
  const evWhy = await smsEventWhy(env, token); if (evWhy) gates.push(evWhy);
  if (!smsConfigured(env)) gates.push('not-configured');
  if (!dry && gates.length) return { ...out, skipped_why: gates[0], gates };
  const g0 = await smsGate(env, d); if (g0) gates.push(g0);
  if (!dry && gates.length) return { ...out, skipped_why: gates[0], gates };
  /* the calls' money: under the floor nothing goes out (an unknown balance does not close the gate, the send does) */
  /* TextMe has its own package: the Telnyx floor does not apply, an empty package fails the send (status 4) */
  const bal = smsProvider(env) === 'textme' ? null : await smsBalance(env), floor = smsFloor(env), rate = smsPartCents(env);
  if (bal != null && bal < floor) gates.push('balance-low');
  if (!dry && gates.length) return { ...out, skipped_why: gates[0], gates };
  let spent = 0;
  const raw = d.raw || (d.readSnapshot ? await d.readSnapshot(env).catch(() => null) : null);
  if (!raw) return { ...out, ok: false, why: 'no-snapshot', gates };
  const now = d.now != null ? Number(d.now) : Date.now(), today = ilDate(new Date(now));
  const eb = await eventBlock(env, raw, token, today); if (eb) gates.push(eb);
  out.gates = gates;
  if (eb === 'event-not-found' || (!dry && gates.length)) return { ...out, skipped_why: gates[0] };
  const ev = raw.events.values.find(r => String((r || [])[1] || '').trim() === token);
  const event = { hosts: String(ev[34] || '').trim(), occasion: String(ev[5] || '').trim(), date: String(ev[6] || '').trim().slice(0, 10) };
  const rows = new Map();
  for (const r of (raw.guests && raw.guests.values) || []) if (String((r || [])[28] || '').trim() === token) { const p = normPhone(r[4] || ''); if (p && !rows.has(p)) rows.set(p, r); }
  const dead = (d.deadList || await names(env, `wdead:${token}:1:`)).map(x => x.replace(/\D/g, '')).filter(Boolean).sort();
  out.dead = dead.length;
  const cap = Math.max(1, Math.min(50, Number(d.cap != null ? d.cap : env.SMS_FALLBACK_CAP) || 20));
  const skip = why => { out.skipped[why] = (out.skipped[why] || 0) + 1; };
  let streak = 0;
  for (const phone of dead) {
    const row = rows.get(phone);
    if (!row) { skip('not-on-list'); continue; }
    const gid = String(row[2] || '').trim(), name = String(row[3] || '').trim();
    if (!gid) { skip('not-on-list'); continue; }
    if (String(row[15] || '').trim()) { skip('answered'); continue; }
    if (await env.RATE.get(`smsfb:${token}:${phone}`).catch(() => null)) { skip('already-sent'); continue; }   /* one read settles a guest who already had theirs */
    if (await env.RATE.get('rsvpfinal:' + gid).catch(() => null)) { skip('answered'); continue; }
    if (!/^9725\d{8}$/.test(phone)) { skip('not-il-mobile'); continue; }
    if (isTestPhone(env, phone) && d.allowTest !== true) { skip('test-phone'); continue; }   /* allowTest: unit tests only */
    if (d.phoneBlocked && await d.phoneBlocked(env, phone)) { skip('optout'); continue; }   /* asked not to hear from us: on any channel */
    if (d.wrongNum && await d.wrongNum(env, token, phone)) { skip('wrong-number'); continue; }
    /* 131050 = this person told WhatsApp to stop marketing messages from us: not somebody to reach another way */
    const code = String((await env.RATE.get(`wdead:${token}:1:${phone}`).catch(() => '')) || '');
    const why = smsWhy(code) || ((await env.RATE.get('nomkt:' + phone).catch(() => null)) ? 'stopped-marketing' : '');
    if (why) { skip(why); continue; }
    /* a dry run counts everybody who qualifies (eligible, est_cents) and lists the first `cap` of them */
    if (dry) {
      const text = smsText(event, smsLink('XXXXXXXX'), smsOnePart(env)), cents = Math.round(rate * smsParts(text) * 100) / 100;
      out.eligible = (out.eligible || 0) + 1; out.est_cents = Math.round(((out.est_cents || 0) + cents) * 100) / 100;
      if (out.list.length >= cap) { out.truncated = true; continue; }
      out.list.push({ name, phone, code, reason: smsReason(code), would: true, text, parts: smsParts(text), cents }); continue;
    }
    if (out.list.length >= cap) { out.truncated = true; break; }
    if (bal != null && bal - spent / 100 < floor) { out.stopped = 'balance-low'; break; }
    const key = await mintGuestKey(env, { token, guest_id: gid, phone });
    if (!key) { skip('no-key'); continue; }
    const text = smsText(event, smsLink(key), smsOnePart(env)), at = new Date(now).toISOString();
    /* the mark goes in BEFORE the request: whatever happens next, this guest is never texted twice */
    await env.RATE.put(`smsfb:${token}:${phone}`, JSON.stringify({ at, g: key, st: 'sending', text }), { expirationTtl: MARK_TTL });
    const r = await sendSms(env, phone, text, { fetch: d.fetch, allowTest: d.allowTest === true });
    const cents = r.ok ? (Number(r.cents) > 0 ? Number(r.cents) : Math.round(rate * (r.parts || 1) * 100) / 100) : 0;
    await env.RATE.put(`smsfb:${token}:${phone}`, JSON.stringify({ at, g: key, st: r.ok ? 'sent' : 'failed', id: r.id || '', error: r.error || '', text, parts: r.parts || 0, cents, code }), { expirationTtl: MARK_TTL }).catch(() => {});
    /* 22/12 the inbox: the SMS in this guest's thread, from which sender, how many parts (sms-inbox.js) */
    await logSmsOut(env, { phone, text, from: smsSender(env), id: r.id || '', ok: r.ok, error: r.error || '', parts: r.parts || smsParts(text), cents, token, kind: 'fallback', now: d.now != null ? now : undefined }).catch(() => {});
    out.list.push({ name, phone, code, ok: r.ok, error: r.error || '', cents });
    if (r.ok) { out.sent++; streak = 0; spent += cents; out.cents = Math.round(((out.cents || 0) + cents) * 100) / 100;
      if (d.addEvCost) await d.addEvCost(env, token, cents).catch(() => {});
      await addDayCost(env, today, cents); }
    else { out.failed++; streak++; }
    if (d.logEvent) await d.logEvent(env, { area: 'SMS', action: r.ok ? '📤 SMS לאורח שלא קיבל את ההזמנה בוואטסאפ' : 'SMS לאורח לא יצא', ok: r.ok, review: !r.ok, token, phone,
      detail: r.ok ? text : `${name} · ${r.error || ''}`, data: { channel: 'sms', id: r.id || '' } }).catch(() => {});
    /* three in a row = the carrier, not the guests: stop, so a bad hour does not spend every guest's one SMS */
    if (streak >= 3) { out.stopped = 'carrier'; break; }
  }
  return out;
}

/* ── the trigger, every flagged event (the pacer, once an hour) ───────────── */
/* The env switch is the first thing read: while it is off this costs nothing. Flags are read with direct gets per
   future event (never list('smsfb:'): the per-guest marks share that prefix, and list() lags its own writes). */
export async function runSmsFallback(env, d = {}) {
  if (env.SMS_FALLBACK !== '1') return { ok: true, skipped: 'off' };
  if (!env.RATE) return { ok: false, why: 'no-kv' };
  if (isStaging(env)) return { ok: true, skipped: 'staging' };
  const g0 = await smsGate(env, d); if (g0) return { ok: true, skipped: g0 };
  const now = d.now != null ? Number(d.now) : Date.now(), today = ilDate(new Date(now));
  const tick = 'smsfbtick:' + today + ':' + new Date(now).getUTCHours();
  if (await env.RATE.get(tick).catch(() => null)) return { ok: true, skipped: 'this-hour-done' };
  await env.RATE.put(tick, '1', { expirationTtl: 2 * 86400 }).catch(() => {});
  const raw = d.raw || (d.readSnapshot ? await d.readSnapshot(env).catch(() => null) : null);
  if (!raw) return { ok: false, why: 'no-snapshot' };
  let left = Math.max(1, Math.min(50, Number(d.cap != null ? d.cap : env.SMS_FALLBACK_CAP) || 20));
  const out = { ok: true, events: 0, sent: 0, failed: 0 };
  /* the nearest event first: its guests have the least time before the calls round and the event itself */
  const future = [];
  for (const ev of (raw.events && raw.events.values) || []) {
    const token = String((ev || [])[1] || '').trim(), date = String((ev || [])[6] || '').trim().slice(0, 10);
    if (!TOKEN_RE.test(token) || !(date > today) || String(ev[27] || '').trim() === 'כן') continue;
    future.push({ token, date });
  }
  future.sort((a, b) => a.date.localeCompare(b.date));
  for (const { token } of future) {
    if (left <= 0) break;
    /* one list per event settles the usual case (nobody failed) before anything else is read */
    const deadList = await names(env, `wdead:${token}:1:`);
    if (!deadList.length || await smsEventWhy(env, token)) continue;
    const r = await smsFallbackTick(env, token, { ...d, raw, now, dry: false, cap: left, deadList });
    /* an event with nobody to text and nothing closed is not counted: with every event in, most have no failed guest */
    if (!(r.list || []).length && !r.stopped && !r.skipped_why) continue;
    out.events++; out.sent += r.sent || 0; out.failed += r.failed || 0; left -= (r.list || []).length;
    if (r.cents) out.cents = Math.round(((out.cents || 0) + r.cents) * 100) / 100;
    if (r.stopped) { out.stopped = r.stopped; break; }
  }
  return out;
}

/* ── the dry run of every future event: who would get an SMS now, why, the text and the price. Sends and writes nothing. ── */
export async function smsDryAll(env, d = {}) {
  const raw = d.raw || (d.readSnapshot ? await d.readSnapshot(env).catch(() => null) : null);
  if (!raw) return { ok: false, why: 'no-snapshot' };
  const now = d.now != null ? Number(d.now) : Date.now(), today = ilDate(new Date(now));
  const out = { ok: true, dry: true, at: new Date(now).toISOString(), events: [], eligible: 0, est_cents: 0, future_events: 0, balance_usd: await smsBalance(env), floor_usd: smsFloor(env), part_cents: smsPartCents(env) };
  const future = [];
  for (const ev of (raw.events && raw.events.values) || []) {
    const token = String((ev || [])[1] || '').trim(), date = String((ev || [])[6] || '').trim().slice(0, 10);
    if (!TOKEN_RE.test(token) || !(date > today) || String(ev[27] || '').trim() === 'כן') continue;
    future.push({ token, date, name: String(ev[34] || ev[2] || '').trim().slice(0, 60) });
  }
  future.sort((a, b) => a.date.localeCompare(b.date));
  out.future_events = future.length;
  for (const e of future) {
    const deadList = await names(env, `wdead:${e.token}:1:`);
    if (!deadList.length) continue;
    const r = await smsFallbackTick(env, e.token, { ...d, raw, now, dry: true, cap: 50, deadList, allowTest: false });
    out.events.push({ tok8: e.token.slice(0, 8), name: e.name, date: e.date, dead: r.dead, eligible: r.eligible || 0, est_cents: r.est_cents || 0, gates: r.gates || [], skipped: r.skipped,
      list: (r.list || []).map(x => ({ name: x.name, phone: '…' + String(x.phone || '').slice(-4), code: x.code, reason: x.reason, parts: x.parts, cents: x.cents })), text: ((r.list || [])[0] || {}).text || '' });
    out.eligible += r.eligible || 0; out.est_cents = Math.round((out.est_cents + (r.est_cents || 0)) * 100) / 100;
  }
  return out;
}

/* ── the guest page: POST /api/rsvp-g {g, answer?, party?} ────────────────── */
/* d: { readSnapshot(env), pubIdOf(env, token), overBudget(env, key, n, sec), writeAnswer(env, guest, outcome, party), logEvent }
   Without `answer`: who this link belongs to — the event's PUBLIC id (the page loads rsvp-info with it), the guest's
   name and current answer. Never the event token, never the phone.
   With `answer` yes | no | maybe: the answer goes on that guest's row through writeAnswer (index.js writeGuestReply),
   the writer every WhatsApp answer uses, labelled SMS_ANSWER_LABEL. */
const OUTCOME = { yes: 'מגיע', no: 'לא מגיע', maybe: 'מתלבט' };
const answerOf = v => { const s = String(v || '').trim(); return s === 'מגיע' ? 'yes' : s === 'לא מגיע' ? 'no' : s ? 'maybe' : ''; };
export async function handleSmsRsvp(request, env, origin, d = {}) {
  let b = {}; try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); }
  const ip = request.headers.get('CF-Connecting-IP') || 'x';
  if (d.overBudget && await d.overBudget(env, 'rl:rsvpg:' + ip, 60, 3600)) return deny(429, 'slow-down', origin);
  const rec = await resolveGuestKey(env, String(b.g || '').trim());
  if (!rec) return deny(404, 'bad-link', origin);
  const raw = await d.readSnapshot(env).catch(() => null);
  const ev = ((raw && raw.events && raw.events.values) || []).find(r => String((r || [])[1] || '').trim() === rec.token);
  if (!ev || String(ev[27] || '').trim() === 'כן') return deny(404, 'bad-link', origin);
  const row = ((raw.guests && raw.guests.values) || []).find(r => String((r || [])[28] || '').trim() === rec.token && String(r[2] || '').trim() === rec.guest_id);
  if (!row) return deny(404, 'bad-link', origin);
  const name = String(row[3] || '').replace(/[<>]/g, '').trim().slice(0, 60);
  const invited = Math.max(1, parseInt(row[5], 10) || 1);
  if (b.answer == null || b.answer === '') {
    return okJson({ ok: true, t: await d.pubIdOf(env, rec.token), name, invited, answer: answerOf(row[15]), party: parseInt(row[13], 10) || 0 }, origin);
  }
  const outcome = OUTCOME[String(b.answer)];
  if (!outcome) return deny(400, 'bad-answer', origin);
  const now = d.now != null ? Number(d.now) : Date.now();
  if (String(ev[6] || '').trim().slice(0, 10) < ilDate(new Date(now))) return deny(410, 'event-passed', origin);
  const party = outcome === 'מגיע' ? Math.max(1, Math.min(20, callPartyLimit(invited), parseInt(b.party, 10) || 1)) : undefined;
  const saved = await d.writeAnswer(env, { guest_id: rec.guest_id, token: rec.token, phone: rec.phone, name, answer_label: SMS_ANSWER_LABEL }, outcome, party);
  if (!saved) return deny(502, 'writer-failed', origin);
  if (rec.phone) await env.RATE.put(`smsans:${rec.token}:${rec.phone}`, JSON.stringify({ a: outcome, party: party || 0, at: new Date(now).toISOString() }), { expirationTtl: MARK_TTL }).catch(() => {});
  if (rec.phone) await logSmsAnswer(env, { phone: rec.phone, outcome, party: party || 0, token: rec.token, now }).catch(() => {});   /* 22/12 the inbox thread */
  if (d.logEvent) await d.logEvent(env, { area: 'SMS', action: 'אורח ענה דרך הקישור האישי ב-SMS', ok: true, token: rec.token, phone: rec.phone,
    detail: `${name} · ${outcome}${party ? ' · ' + party : ''}`, data: { channel: 'sms' } }).catch(() => {});
  return okJson({ ok: true, answer: String(b.answer), party: party || 0 }, origin);
}

/* ── the team: POST /api/sms-fallback {admin_key, token, dry} ─────────────── */
/* dry unless dry:false. A real run passes every gate the pacer passes (no force). The answer also counts what was
   sent and answered for the event so far. d adds { isAdmin(env, key) } to the tick's deps. */
export async function handleSmsFallback(request, env, origin, d = {}) {
  let b = {}; try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); }
  if (!d.isAdmin || !d.isAdmin(env, b.admin_key)) return deny(403, 'bad-admin-key', origin);
  const token = String(b.token || '').trim();
  /* 22/12 {all:true}: the dry run of every future event. Always dry: there is no "send to everybody" by hand. */
  if (b.all === true && !token) { if (b.dry === false || !env.RATE) return deny(400, 'bad-request', origin); return okJson(await smsDryAll(env, d), origin); }
  if (!TOKEN_RE.test(token) || !env.RATE) return deny(400, 'bad-request', origin);
  const r = await smsFallbackTick(env, token, { ...d, dry: b.dry !== false, cap: b.cap != null ? Number(b.cap) : undefined, allowTest: false });
  const [sent, answered] = await Promise.all([names(env, `smsfb:${token}:`), names(env, `smsans:${token}:`)]);
  /* the team sees a name and the last 4 digits, enough to recognise the guest */
  const list = (r.list || []).map(x => ({ ...x, phone: '…' + String(x.phone || '').slice(-4) }));
  return okJson({ ...r, list, stats: { sms_marked: sent.length, sms_answered: answered.length } }, origin);
}
