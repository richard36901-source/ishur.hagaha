/* ============================================================================
   ishur.io · tried-reach.js · "ניסינו להשיג אותך" (25/11/2026)
   ----------------------------------------------------------------------------
   One button on a lead (the leads screen, the app, or a monday button) sends,
   from Noa's number (4499, the clients/leads channel, never a guests number):
     "היי {name}, ניסינו להשיג אותך בנוגע לאישורי הגעה — אל דאגה, ננסה שוב
      בהמשך, או כתבו לנו מתי הכי נוח שנחייג 🙂"

   · inside the lead's 24h window → the same words as free text;
   · outside it → the approved template noa_tried_reach ({{1}} = first name).
     The template is NOT at Meta yet (PROPOSED below is what to submit, as
     UTILITY). Until it is approved a template send fails at Meta, and the
     button shows the calm "לא נשלח" line, like any other failure.
   · lead hours 10:00–20:00 Israel (and never on Shabbat). Pressed outside
     them → queued (KV reachq:<phone>) and sent by the 10-minute cron at the
     next 10:00.
   · a press within COOLDOWN_MS of a sent/queued one for the same phone is the
     same press (page double-click, monday retries): nothing new goes out.
   · every press → the lead's history (store activity on L<phone>) + the journal
     (logEvent); a failure → one Slack alert per error code (keyed, deduped).
   · off switch: TRIED_REACH="off" (env or cfg) → nothing is sent or queued.

   Routes:
     POST /api/crm/leads/<m<itemId>|L<phone>>/tried-reach   {admin_key}  (handleCrm → crmDeps.triedReach)
     POST /webhooks/monday-tried-reach?k=<MONDAY_WEBHOOK_SECRET>   (a monday automation)

   monday setup (28/11: step 1 is done — column button_mm9hewj3, MONDAY_REACH_COLUMN in wrangler.toml;
   steps 2–3 are one call after deploy: POST /api/leads-monday {admin_key, webhook:'reach-register'}):
     1. add a Button column "ניסינו להשיג";
     2. Integrate → Webhooks → "When a column changes, send a webhook", column =
        that button column, URL = https://go.ishur.io/webhooks/monday-tried-reach?k=<MONDAY_WEBHOOK_SECRET>
        (monday sends a challenge first; the route answers it);
     3. REQUIRED: set MONDAY_REACH_COLUMN=<the button column id>. Until it is set
        the route answers the challenge and ignores everything else.
     If the button recipe misbehaves (monday has fired a button automation for
     every item), use a status column instead: a label "ניסינו להשיג" →
     "When status changes to something, send a webhook", and set
     MONDAY_REACH_LABEL="ניסינו להשיג" (+ MONDAY_REACH_COLUMN = the status column).
     A burst is cut after about MONDAY_CAP presses per 10 minutes (a KV counter:
     approximate when many requests land at the same instant).

   28/11/2026 · the message now asks WHEN to call back (Richard: "שישלח עם כפתורים של
   'תחזרו אליי בבקשה בשעה'… שלאלה שלא עונים יהיה קצת יותר סיכוי לקבוע איתם"):
   · three quick-reply buttons 10:00–13:00 · 13:00–17:00 · 17:00–20:00 (SLOTS).
     Inside the 24h window → an interactive button message (ids tr:1..3); outside →
     the template noa_tried_reach_slots (PROPOSED_SLOTS; payloads tr:1..3, and the
     button title is matched too).
   · a tap (handleReachReply, called by the WhatsApp webhook BEFORE the "Noa is off"
     gate — a fixed answer, not the AI) → resolveCallback(): today when the window has
     not passed and the day is a calling day, else the next one (Friday only the
     first window, never Shabbat) → KV reachcb:<phone> + the lead in our store
     (callback_* + next_action_at) + monday (סטטוס "שיחה חוזרת", "מתי לחייג" date+time)
     + Slack "📞 … ביקש/ה שנחזור בין X ל-Y" + an in-app notification (rule
     lead_callback) + the answer "מעולה, נחזור אליך {היום/מחר} בין X ל-Y 🙏".
     One tap is handled once (reach:tap:<message id>).
   · typed words after our message ("אחרי 6", "מחר בבוקר") are NOT parsed: kept raw
     on the lead (callback_text), Slack asks a person to set the time; no auto answer.
   · remindCallbacks (the 10-minute cron): Slack ~10 minutes before a window starts.
   · never started Friday 14:00 → Sunday 06:00 (same rule as index.js shabbatHold):
     a press then waits for Sunday 10:00 (state queued, reason shabbat).
   · TRIED_REACH=off stops every send from here (the press, the queue, the answer to a
     tap); a tap is still recorded and the team still hears about it.
   Page contract: docs/TRIED-REACH-SLOTS-2026-11-28.md
   ========================================================================== */
import { clientHoursOpen, windowOpen, phoneOf, leadIdOf } from './crm.js';
import { storedLead, readItem, itemIdOf, touchLead, BOARD, MCOL } from './leads-sync.js';
import { mondayGql } from './monday.js';
import { logEvent } from './evlog.js';
import { safeEqual } from './lib.js';
import { notifyEvent } from './notify.js';

export const TEMPLATE = 'noa_tried_reach';                 /* 25/11 wording, never submitted to Meta; kept for the record */
export const TEMPLATE_SLOTS = 'noa_tried_reach_slots';     /* 28/11: what a press sends outside the 24h window */
export const REACH_OPEN_H = 10, REACH_CLOSE_H = 20;
export const COOLDOWN_MS = 10 * 60e3;
export const QUEUE_TTL = 4 * 86400;
export const MONDAY_CAP = 6;                 /* monday-originated presses per 10 minutes (a button automation once fired for every item) */
export const FAIL_HE = 'לא נשלח — נסו שוב מאוחר יותר';
const K = { q: 'reachq:', last: 'reach:last:', cap: 'reach:mcap:', wait: 'reach:await:', tap: 'reach:tap:', cb: 'reachcb:' };
export const textFor = first => `היי ${first}, ניסינו להשיג אותך בנוגע לאישורי הגעה — אל דאגה, ננסה שוב בהמשך, או כתבו לנו מתי הכי נוח שנחייג 🙂`;
/* what Richard submits to Meta (on Noa's WABA). Not submitted from here. */
export const PROPOSED = {
  name: TEMPLATE, category: 'UTILITY', language: 'he',
  body: 'היי {{1}}, ניסינו להשיג אותך בנוגע לאישורי הגעה — אל דאגה, ננסה שוב בהמשך, או כתבו לנו מתי הכי נוח שנחייג 🙂',
  example: ['דנה'],
};

/* 28/11 the callback windows. Titles are the button texts (WhatsApp: ≤20 characters in a session button, ≤25 in a template). */
export const SLOTS = [
  { id: 'tr:1', from: 10, to: 13, title: '10:00–13:00' },
  { id: 'tr:2', from: 13, to: 17, title: '13:00–17:00' },
  { id: 'tr:3', from: 17, to: 20, title: '17:00–20:00' },
];
export const bodyFor = first => `היי ${first}, ניסינו להשיג אותך בנוגע לאישורי ההגעה לאירוע 🙂 אל דאגה, נחייג שוב בהמשך. מתי נוח שנחזור אליך?`;
export const PROPOSED_SLOTS = {
  line: 'noa', name: TEMPLATE_SLOTS, category: 'UTILITY', language: 'he',
  body: 'היי {{1}}, ניסינו להשיג אותך בנוגע לאישורי ההגעה לאירוע 🙂 אל דאגה, נחייג שוב בהמשך. מתי נוח שנחזור אליך?',
  example: ['דנה'], buttons: SLOTS.map(s => s.title),
};
export const WAIT_TTL = 7 * 86400;          /* how long our message keeps waiting for an answer */
export const TYPED_MS = 72 * 3600e3;        /* typed words count as an answer to it this long */
export const SLOT_MARGIN_MS = 15 * 60e3;    /* a window with less than this left has passed */
export const REMIND_MS = 12 * 60e3;         /* the 10-minute tick that lands about ten minutes before a window */
export const CB_TTL = 14 * 86400;
const pad = n => String(n).padStart(2, '0'), hm = h => pad(h) + ':00';

const jparse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const kvJson = async (env, k) => (env.RATE ? jparse(await env.RATE.get(k).catch(() => null)) : null);
const mask = p => String(p || '').replace(/^972(\d{2})\d+(\d{3})$/, '0$1*****$2');

/* ══ §1 pure ═══════════════════════════════════════════════════════════════ */
/* "דנה לוי - חתונה" → "דנה"; nothing usable → "שלום" (Meta refuses an empty variable) */
export function firstName(name) {
  const w = String(name || '').replace(/[-–—|,/()]+/g, ' ').trim().split(/\s+/)[0] || '';
  const t = w.replace(/[^\p{L}'׳]/gu, '').slice(0, 20);
  return t.length >= 2 ? t : 'שלום';
}
function ilHour(ts) { return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour: 'numeric', hourCycle: 'h23' }).format(new Date(ts))); }
/* Friday 14:00 → Sunday 06:00 Israel: nothing we start goes out (the same rule as index.js shabbatHold; a test holds them together) */
export function shabbatQuiet(ts) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  const h = Number(p.hour);
  return (p.weekday === 'Fri' && h >= 14) || p.weekday === 'Sat' || (p.weekday === 'Sun' && h < 6);
}
export function reachOpen(ts) { const h = ilHour(ts); return clientHoursOpen(ts) && !shabbatQuiet(ts) && h >= REACH_OPEN_H && h < REACH_CLOSE_H; }
/* the next moment inside 10:00–20:00 (quarter-hour steps, so it lands on 10:00 sharp); ts itself when open */
export function nextReachAt(ts) {
  if (reachOpen(ts)) return ts;
  let t = Math.ceil(ts / 900e3) * 900e3;
  for (let i = 0; i < 4 * 24 * 4; i++, t += 900e3) if (reachOpen(t)) return t;
  return ts;
}
/* what one press does → { action: 'send'|'queue'|'refuse', via, due, reason } */
export function decide({ now, inWindow = false, paused = false, optout = false, off = false }) {
  if (off) return { action: 'refuse', reason: 'off' };
  if (optout) return { action: 'refuse', reason: 'optout' };
  if (!reachOpen(now)) return { action: 'queue', due: nextReachAt(now) };
  if (paused) return { action: 'refuse', reason: 'paused' };
  return { action: 'send', via: inWindow ? 'text' : 'template' };
}
/* the press the cooldown swallows: a sent/queued one for the same phone a moment ago (a failed one may be retried at once) */
export function isRepeat(last, now) { return !!last && (last.state === 'sent' || last.state === 'queued') && now - Number(last.at || 0) < COOLDOWN_MS; }

/* ── 28/11 the callback window ────────────────────────────────────────────── */
function ilParts(ts) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), min: Number(p.minute) };
}
/* the instant of hh:00 Israel time on a calendar day */
export function ilMs(date, hour) {
  const [y, m, d] = String(date).split('-').map(Number), guess = Date.UTC(y, m - 1, d, hour);
  const p = ilParts(guess), off = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - guess;
  return guess - off;
}
const DAY_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
/* a calling day for this window: Sunday–Thursday all three; Friday the first one only; Shabbat never */
export function slotAllowed(dow, slot) { return dow <= 4 || (dow === 5 && slot.to <= 14); }
export const slotOf = id => SLOTS.find(s => s.id === id) || null;
/* a window + the moment it was asked for → the day we call.
   → { slot, date:'YYYY-MM-DD', from:'13:00', to:'17:00', start, end (ms), day:'today'|'tomorrow'|'later', day_he, label } */
export function resolveCallback(slotId, now) {
  const slot = slotOf(slotId); if (!slot) return null;
  const t = ilParts(now);
  for (let k = 0; k < 8; k++) {
    const dt = new Date(Date.UTC(t.y, t.m - 1, t.d + k)), dow = dt.getUTCDay();
    if (!slotAllowed(dow, slot)) continue;
    const date = `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
    const start = ilMs(date, slot.from), end = ilMs(date, slot.to);
    if (k === 0 && now > end - SLOT_MARGIN_MS) continue;          /* today's window has passed */
    const day = k === 0 ? 'today' : k === 1 ? 'tomorrow' : 'later';
    const day_he = k === 0 ? 'היום' : k === 1 ? 'מחר' : 'ביום ' + DAY_HE[dow];
    const from = hm(slot.from), to = hm(slot.to);
    return { slot: slot.id, date, from, to, start, end, day, day_he, label: `${day_he} ${from}–${to}` };
  }
  return null;
}
export const replyFor = cb => `מעולה, נחזור אליך ${cb.day_he} בין ${cb.from} ל-${cb.to} 🙏`;
export const slackFor = (name, cb) => `📞 ${name || 'ליד'} ביקש/ה שנחזור בין ${cb.from} ל-${cb.to} (${cb.day === 'later' ? cb.day_he.replace(/^ב/, '') + ' ' + cb.date.slice(8) + '.' + cb.date.slice(5, 7) : cb.day_he})`;
const dashes = s => String(s || '').replace(/[\s\u200e\u200f]/g, '').replace(/[-–—־]/g, '-');
/* which window an inbound message picks: our button id / template payload, or a button whose title is one of ours */
export function slotFromMessage(msg) {
  const ir = msg && msg.interactive && msg.interactive.button_reply, b = msg && msg.button;
  const id = String((ir && ir.id) || (b && b.payload) || '');
  if (slotOf(id)) return id;
  const title = dashes((ir && ir.title) || (b && b.text) || '');
  const hit = title && (ir || b) ? SLOTS.find(s => dashes(s.title) === title) : null;
  return hit ? hit.id : '';
}
/* what the page shows for a stored callback (state by the clock) */
export function callbackView(c, now = Date.now()) {
  if (!c || !(c.date || c.text)) return null;
  if (!c.date) return { text: c.text, needs_time: true, at: c.at || '', he: 'כתב/ה מתי לחזור: ' + c.text };
  const start = ilMs(c.date, Number(String(c.from).slice(0, 2))), end = ilMs(c.date, Number(String(c.to).slice(0, 2)));
  const t = ilParts(now), today = `${t.y}-${pad(t.m)}-${pad(t.d)}`, tm = new Date(Date.UTC(t.y, t.m - 1, t.d + 1)), tomorrow = `${tm.getUTCFullYear()}-${pad(tm.getUTCMonth() + 1)}-${pad(tm.getUTCDate())}`;
  const day_he = c.date === today ? 'היום' : c.date === tomorrow ? 'מחר' : `${c.date.slice(8)}.${c.date.slice(5, 7)}`;
  return { date: c.date, from: c.from, to: c.to, slot: c.slot || '', start: new Date(start).toISOString(), end: new Date(end).toISOString(), at: c.at || '',
    state: now >= end ? 'past' : now >= start ? 'now' : 'upcoming', day_he, he: `ביקש/ה שנחזור: ${day_he} ${c.from}–${c.to}` };
}
/* the callback fields of a store lead row → the same view (leads-sync.js withCrm) */
export function callbackOfLead(l, now = Date.now()) {
  if (!l) return null;
  return callbackView({ date: l.callback_date || '', from: l.callback_from || '', to: l.callback_to || '', slot: l.callback_slot || '', text: l.callback_text || '', at: l.callback_at || '' }, now);
}
const hhmm = ts => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts));

/* ══ §2 I/O ════════════════════════════════════════════════════════════════ */
async function history(env, store, phone, { text, state, via = '', who = '', source = '', error = '' }, now) {
  if (store) {
    try { await store.appendActivity({ entity_type: 'lead', entity_id: leadIdOf(phone), kind: 'reach', dir: 'out', text, at: new Date(now).toISOString(), meta: { state, via: via || undefined, who: who || undefined, source: source || undefined, error: error || undefined } }); } catch { /* history only */ }
  }
  await logEvent(env, { area: 'לידים', action: 'ניסינו להשיג · ' + ({ sent: 'נשלח', queued: 'ממתין ל-10:00', failed: 'לא נשלח', repeat: 'לחיצה כפולה' }[state] || state), ok: state !== 'failed', review: state === 'failed', phone, detail: [text, who && 'מי: ' + who, source && 'מאיפה: ' + source, error].filter(Boolean).join(' · ') }).catch(() => {});
}

async function isOff(env) {
  if (String(env.TRIED_REACH || '') === 'off') return true;
  return env.RATE ? (await env.RATE.get('cfg:tried_reach').catch(() => null)) === 'off' : false;
}
async function optedOut(env, phone) {
  if (!env.RATE) return false;
  return !!(await env.RATE.get('optout:' + phone).catch(() => null)) || !!(await env.RATE.get('block:' + phone).catch(() => null));
}

/* one real send attempt (hours already checked) → { ok, via, error } */
async function deliver(env, d, store, { phone, name, item_id = '' }, who, now) {
  if (d.sendingPaused && await d.sendingPaused(env).catch(() => false)) return { ok: false, error: 'paused' };
  let crmLead = null; try { crmLead = store ? await store.get('leads', leadIdOf(phone)) : null; } catch { crmLead = null; }
  const conv = await kvJson(env, 'conv:' + phone);
  const first = firstName(name), via = windowOpen(crmLead, conv, now) ? 'buttons' : 'template';
  const ctx = { who: 'ניסינו להשיג · ' + (who || 'admin'), name: name || '' };
  let r;
  try {
    if (via === 'buttons') r = d.sendReplyButtons ? await d.sendReplyButtons(env, phone, bodyFor(first), SLOTS.map(s => ({ id: s.id, title: s.title })), 'client', ctx) : { ok: false, error: 'no-buttons-dep' };
    /* the template's three quick replies carry the same ids as the session buttons */
    else r = await d.sendClient(env, phone, TEMPLATE_SLOTS, [first], { ...ctx, components: SLOTS.map((s, i) => ({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: s.id }] })) });
  } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
  /* our question is out: a tap or typed words from this number are its answer for a week */
  if (r && r.ok) await env.RATE.put(K.wait + phone, JSON.stringify({ at: now, name: name || '', item_id: String(item_id || ''), wamid: r.id || '', who: who || '' }), { expirationTtl: WAIT_TTL }).catch(() => {});
  return r && r.ok ? { ok: true, via, id: r.id || '' } : { ok: false, via, error: String((r && r.error) || 'unknown').slice(0, 160) };
}
async function alertFail(env, d, phone, error, source) {
  const code = (/\b(\d{6})\b/.exec(error) || [])[1] || String(error).split(/[\s:]/)[0] || 'unknown';
  const text = `ניסינו להשיג · ההודעה לליד לא נשלחה\n${mask(phone)} · ${error.slice(0, 120)}${source ? ' · ' + source : ''}`;
  try { if (d.slackSend) await d.slackSend(env, text, { key: 'tried_reach:' + code, sev: 'P2', action: code === '131042' ? 'החשבון של נועה ב-Meta חסום לתשלום (131042): לסדר אמצעי תשלום ב-Business Manager' : 'לבדוק את המספר של נועה ואת התבנית ' + TEMPLATE_SLOTS }); } catch { /* alert only */ }
}

/* one press. lead = { phone, name }; who = the person (or 'מאנדיי'); source = 'screen' | 'monday' | 'app'.
   → { status, body: { ok, state:'sent'|'queued'|'repeat'|'failed', via?, due?, he } } */
export async function triedReach(env, d, { lead, who = 'admin', source = 'screen' }, { now = Date.now(), store = null } = {}) {
  const phone = phoneOf(lead && lead.phone);
  if (!phone) return { status: 400, body: { ok: false, error: 'no-phone', he: 'אין לליד מספר טלפון' } };
  if (!env.RATE) return { status: 503, body: { ok: false, error: 'no-store', he: FAIL_HE } };
  const name = String((lead && lead.name) || '').trim(), item_id = String((lead && lead.item_id) || '');
  const last = await kvJson(env, K.last + phone);
  if (isRepeat(last, now)) {
    await history(env, store, phone, { text: 'לחיצה חוזרת, לא נשלח שוב', state: 'repeat', who, source }, now);
    return { status: 200, body: { ok: true, state: 'repeat', prior: last.state, due: last.due ? new Date(last.due).toISOString() : undefined, he: last.state === 'queued' ? 'כבר ממתין לשליחה ב-' + hhmm(last.due) : 'כבר נשלח לפני כמה דקות' } };
  }
  const pending = await kvJson(env, K.q + phone);
  const dec = decide({ now, off: await isOff(env), optout: await optedOut(env, phone) });
  if (dec.action === 'refuse') {
    await history(env, store, phone, { text: dec.reason === 'optout' ? 'הליד ביקש לא לקבל הודעות' : 'הכפתור כבוי', state: 'failed', who, source, error: dec.reason }, now);
    return { status: 200, body: { ok: false, state: 'failed', error: dec.reason, he: dec.reason === 'optout' ? 'הליד ביקש לא לקבל הודעות' : FAIL_HE } };
  }
  if (dec.action === 'queue' || pending) {
    const due = pending ? Number(pending.due) : dec.due;
    const reason = pending ? pending.reason || 'hours' : shabbatQuiet(now) || shabbatQuiet(due - 1) ? 'shabbat' : 'hours';   /* Friday 20:30 is past the hours AND waits through Shabbat */
    if (!pending) await env.RATE.put(K.q + phone, JSON.stringify({ phone, name, item_id, who, source, at: now, due, reason }), { expirationTtl: QUEUE_TTL });
    await env.RATE.put(K.last + phone, JSON.stringify({ state: 'queued', at: now, due }), { expirationTtl: 86400 });
    await history(env, store, phone, { text: (reason === 'shabbat' ? 'שבת' : 'מחוץ לשעות 10:00–20:00') + ' · יישלח ב-' + hhmm(due), state: 'queued', who, source }, now);
    return { status: 200, body: { ok: true, state: 'queued', reason, due: new Date(due).toISOString(), he: 'יישלח ב-' + hhmm(due) } };
  }
  return sendNow(env, d, store, { phone, name, item_id }, who, source, now);
}

async function sendNow(env, d, store, lead, who, source, now) {
  const r = await deliver(env, d, store, lead, who, now);
  if (r.ok) {
    await env.RATE.put(K.last + lead.phone, JSON.stringify({ state: 'sent', at: now, via: r.via }), { expirationTtl: 86400 });
    await history(env, store, lead.phone, { text: r.via === 'buttons' ? 'נשלח (כפתורים, בתוך 24 שעות)' : 'נשלח (תבנית ' + TEMPLATE_SLOTS + ')', state: 'sent', via: r.via, who, source }, now);
    return { status: 200, body: { ok: true, state: 'sent', via: r.via, he: 'נשלח' } };
  }
  await env.RATE.put(K.last + lead.phone, JSON.stringify({ state: 'failed', at: now, error: r.error }), { expirationTtl: 86400 });
  await history(env, store, lead.phone, { text: 'לא נשלח', state: 'failed', via: r.via, who, source, error: r.error }, now);
  await alertFail(env, d, lead.phone, r.error, source);
  return { status: 200, body: { ok: false, state: 'failed', error: 'send-failed', why: r.error, he: FAIL_HE } };
}

/* the 10-minute cron: queued presses whose time came. Inside the hours only; a queued press gets one attempt. */
export async function drainTriedReach(env, d, { now = Date.now(), store = null, max = 20 } = {}) {
  if (!env.RATE || !env.RATE.list) return { ok: false, why: 'no-kv' };
  if (!reachOpen(now)) return { ok: true, skipped: 'hours', sent: 0 };
  const pg = await env.RATE.list({ prefix: K.q, limit: 200 }).catch(() => null);
  const out = { ok: true, sent: 0, failed: 0, waiting: 0 };
  for (const k of (pg && pg.keys) || []) {
    if (out.sent + out.failed >= max) break;
    const e = await kvJson(env, k.name);
    if (!e) continue;
    if (Number(e.due) > now) { out.waiting++; continue; }
    await env.RATE.delete(k.name);   /* before the attempt: a slow tick and the next one never both send it */
    if (await isOff(env) || await optedOut(env, e.phone)) { await history(env, store, e.phone, { text: 'בוטל לפני השליחה (כבוי / ביקש לא לקבל)', state: 'failed', who: e.who, source: 'queue' }, now); out.failed++; continue; }
    const r = await sendNow(env, d, store, { phone: e.phone, name: e.name, item_id: e.item_id || '' }, e.who, 'queue', now);
    if (r.body.ok) out.sent++; else out.failed++;
  }
  return out;
}

/* the lead behind a screen id: m<itemId> → the monday mirror (live read when the mirror lacks it); L<phone> → our store */
export async function leadForId(env, id, { store = null, gql = mondayGql } = {}) {
  const itemId = itemIdOf(id);
  if (itemId) {
    let l = await storedLead(env, itemId).catch(() => null);
    if (!l && env.MONDAY_API_TOKEN) { const r = await readItem(env, gql, itemId).catch(() => null); l = r && r.lead; }
    return l ? { phone: l.phone, name: l.name, item_id: itemId } : null;
  }
  if (/^L972\d{8,9}$/.test(String(id)) && store) { const l = await store.get('leads', String(id)).catch(() => null); return l ? { phone: String(id).slice(1), name: l.name || '', item_id: String(l.monday_item_id || '') } : null; }
  return null;
}

/* ══ §2 monday → us: a button (or a status) on the leads board ══════════════
   Same door as /webhooks/monday-leads: closed without MONDAY_WEBHOOK_SECRET, the
   secret in ?k=, the challenge answered, only board 18432553641, and the item
   read back from monday (the payload is a signal, never the data). After the
   key check the answer is always 200: monday retries a non-200 for 30 minutes
   and the cooldown already makes a retry harmless.
   Optional narrowing: MONDAY_REACH_COLUMN (only that column id), MONDAY_REACH_LABEL
   (a status column fires only when it changes TO that label). */
const jres = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
export async function handleMondayReach(request, env, url, d, { gql = mondayGql, now = Date.now(), store = null } = {}) {
  if (request.method !== 'POST') return jres({ ok: false, error: 'method' }, 405);
  if (!env.MONDAY_WEBHOOK_SECRET) return jres({ ok: false, error: 'not-configured' }, 503);
  if (!safeEqual(String(url.searchParams.get('k') || ''), String(env.MONDAY_WEBHOOK_SECRET))) return jres({ ok: false, error: 'forbidden' }, 403);
  let body = null; try { body = await request.json(); } catch { return jres({ ok: false, error: 'bad-json' }, 400); }
  if (body && typeof body.challenge === 'string') return jres({ challenge: body.challenge });
  const ev = (body && body.event) || {};
  /* closed until the button column is named: no other change on the board (a new item, a status edited from our own screen) may ever send */
  if (!env.MONDAY_REACH_COLUMN) return jres({ ok: true, ignored: 'not-configured' });
  if (String(ev.boardId || '') !== BOARD) return jres({ ok: true, ignored: 'board' });
  if (ev.type && !/column_value/.test(String(ev.type))) return jres({ ok: true, ignored: 'event' });
  if (String(ev.columnId || '') !== String(env.MONDAY_REACH_COLUMN)) return jres({ ok: true, ignored: 'column' });
  if (env.MONDAY_REACH_LABEL) { const lab = ev.value && ev.value.label; const txt = typeof lab === 'string' ? lab : lab && lab.text; if (String(txt || '') !== String(env.MONDAY_REACH_LABEL)) return jres({ ok: true, ignored: 'label' }); }
  const itemId = String(ev.pulseId || ev.itemId || '').replace(/\D/g, '');
  if (!itemId) return jres({ ok: true, ignored: 'no-item' });
  if (!env.MONDAY_API_TOKEN || !env.RATE) return jres({ ok: false, error: 'no-token' });
  /* a burst (an automation that fires for the whole board) stops after about MONDAY_CAP in ten minutes (KV counter: approximate under truly simultaneous requests) */
  const bucket = K.cap + Math.floor(now / 600e3), n = Number(await env.RATE.get(bucket).catch(() => 0)) || 0;
  if (n >= MONDAY_CAP) {
    if (n === MONDAY_CAP) { await env.RATE.put(bucket, String(n + 1), { expirationTtl: 1200 }); await logEvent(env, { area: 'לידים', action: 'ניסינו להשיג · יותר מדי לחיצות ממאנדיי, נעצר', ok: false, review: true, detail: `יותר מ-${MONDAY_CAP} בעשר דקות` }).catch(() => {}); if (d.slackSend) await d.slackSend(env, `ניסינו להשיג · יותר מ-${MONDAY_CAP} לחיצות ממאנדיי בעשר דקות, השאר לא נשלחו`, { key: 'tried_reach:burst', sev: 'P2', action: 'לבדוק את האוטומציה של הכפתור במאנדיי' }).catch(() => {}); }
    return jres({ ok: false, error: 'burst-cap' });
  }
  await env.RATE.put(bucket, String(n + 1), { expirationTtl: 1200 });
  let read; try { read = await readItem(env, gql, itemId); } catch { return jres({ ok: false, error: 'monday-read-failed' }); }
  if (read.gone || !read.lead) return jres({ ok: true, ignored: 'gone' });
  const r = await triedReach(env, d, { lead: { ...read.lead, item_id: itemId }, who: 'מאנדיי', source: 'monday' }, { now, store });
  return jres({ ...r.body, id: 'm' + itemId });
}

/* ══ §3 28/11 the lead answers: a window button, or typed words ═════════════
   Called by the WhatsApp webhook for every message on Noa's line (not an echo),
   before the "Noa is off / a person is in the chat" gate: the answer below is a
   fixed line to a button we sent, not the AI.
   → null (not ours) | { handled:true, kind:'slot', callback, … } (the caller stops)
     | { handled:false, kind:'text' } (kept + flagged; the message goes on as usual) */
const waLink = p => `<https://wa.me/${p}|${String(p).replace(/^972/, '0').replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}>`;
const syncOn = env => String((env && env.CRM_MONDAY_SYNC) || 'on') !== 'off';
/* monday keeps a date column's time in UTC */
export function mondayCallbackColumns(cb) {
  const iso = new Date(cb.start).toISOString();
  return { [MCOL.status]: { label: CALLBACK_STATUS }, [MCOL.next]: { date: iso.slice(0, 10), time: iso.slice(11, 19) } };
}
export const CALLBACK_STATUS = 'שיחה חוזרת';
async function mondayCallback(env, d, gql, phone, itemId, cb) {
  if (!syncOn(env) || !env.MONDAY_API_TOKEN) return { ok: false, why: !syncOn(env) ? 'sync-off' : 'no-token' };
  let id = String(itemId || '').replace(/\D/g, '');
  if (!id && d.mondayFindLead) { const f = await d.mondayFindLead(env, phone).catch(() => null); id = f && f.found && f.id ? String(f.id) : ''; }
  if (!id) return { ok: false, why: 'not-found' };
  try {
    await gql(env, 'mutation($b:ID!,$i:ID!,$v:JSON!){ change_multiple_column_values(board_id:$b,item_id:$i,column_values:$v){ id updated_at } }', { b: BOARD, i: id, v: JSON.stringify(mondayCallbackColumns(cb)) });
    return { ok: true, id };
  } catch (e) { return { ok: false, id, why: String((e && e.message) || e).slice(0, 160) }; }
}
export async function handleReachReply(env, d, { from, msg, name: profileName = '', kind = '' }, { now = Date.now(), store = null, gql = mondayGql } = {}) {
  const phone = phoneOf(from);
  if (!phone || !env.RATE || !msg) return null;
  const wait = await kvJson(env, K.wait + phone);
  const slotId = slotFromMessage(msg);
  const byId = !!slotOf(String((msg.interactive && msg.interactive.button_reply && msg.interactive.button_reply.id) || (msg.button && msg.button.payload) || ''));
  /* ── typed words: not parsed. Once per question, only while it is fresh, never a "הסר" / "לא להתקשר" ── */
  if (!slotId) {
    const text = String((msg.type === 'text' && msg.text && msg.text.body) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!text || !wait || wait.answered || now - Number(wait.at || 0) > TYPED_MS || kind === 'optout' || kind === 'nocall') return null;
    const name = wait.name || profileName || '';
    await env.RATE.put(K.wait + phone, JSON.stringify({ ...wait, answered: 'text', answered_at: now }), { expirationTtl: WAIT_TTL }).catch(() => {});
    await env.RATE.put(K.cb + phone, JSON.stringify({ phone, name, item_id: wait.item_id || '', text, at: now, reminded: true }), { expirationTtl: CB_TTL }).catch(() => {});
    if (store) {
      try {
        if (await store.get('leads', leadIdOf(phone))) await store.upsert('leads', { id: leadIdOf(phone), callback_text: text, callback_date: '', callback_from: '', callback_to: '', callback_slot: '', callback_at: new Date(now).toISOString() });
        await store.appendActivity({ entity_type: 'lead', entity_id: leadIdOf(phone), kind: 'reach', dir: 'in', text: 'כתב/ה מתי לחזור: ' + text, at: new Date(now).toISOString(), meta: { state: 'callback_text' } });
      } catch { /* history only */ }
    }
    await logEvent(env, { area: 'לידים', action: 'ניסינו להשיג · הליד כתב מתי לחזור (לקבוע ידנית)', ok: true, review: true, phone, detail: text }).catch(() => {});
    if (d.slackPost) await d.slackPost(env, `✍️ ${name || 'ליד'} כתב/ה מתי לחזור: "${text}"\n${waLink(phone)} · לקבוע שעה ידנית בלידים`, { oneoff: true }).catch(() => {});
    await notifyEvent(env, d, 'lead_callback', { title_he: `${name || 'ליד'} כתב/ה מתי לחזור`, body_he: text, entity: 'lead:' + phone + ':text:' + now, deep_link: '', data: { phone, text } }, now);
    if (wait.item_id) await touchLead(env, wait.item_id, now).catch(() => {});   /* an open leads page shows it on its next poll */
    return { handled: false, kind: 'text', text };
  }
  /* a title-only match (no id of ours) counts only while our question is waiting */
  if (!byId && !wait) return null;
  /* one message id is one tap */
  const mid = String(msg.id || '').slice(0, 200);
  if (mid) {
    if (await env.RATE.get(K.tap + mid).catch(() => null)) return { handled: true, kind: 'slot', repeat: true };
    await env.RATE.put(K.tap + mid, '1', { expirationTtl: 7 * 86400 }).catch(() => {});
  }
  const cb = resolveCallback(slotId, now);
  if (!cb) return null;
  const name = (wait && wait.name) || profileName || '', itemId = (wait && wait.item_id) || '';
  const started = now >= cb.start;
  await env.RATE.put(K.cb + phone, JSON.stringify({ phone, name, item_id: itemId, slot: cb.slot, date: cb.date, from: cb.from, to: cb.to, start: cb.start, end: cb.end, at: now, reminded: started }), { expirationTtl: CB_TTL });
  if (wait) await env.RATE.put(K.wait + phone, JSON.stringify({ ...wait, answered: cb.slot, answered_at: now }), { expirationTtl: WAIT_TTL }).catch(() => {});
  /* our store: the callback the page shows + the follow-up the agenda shows */
  if (store) {
    try {
      if (await store.get('leads', leadIdOf(phone))) await store.upsert('leads', { id: leadIdOf(phone), callback_date: cb.date, callback_from: cb.from, callback_to: cb.to, callback_slot: cb.slot, callback_text: '', callback_at: new Date(now).toISOString(),
        callback_status: CALLBACK_STATUS, next_action_at: new Date(cb.start).toISOString(), next_action_text: `שיחה חוזרת ${cb.from}–${cb.to} (ביקש/ה בוואטסאפ)` });
      await store.appendActivity({ entity_type: 'lead', entity_id: leadIdOf(phone), kind: 'reach', dir: 'in', text: `ביקש/ה שנחזור ${cb.label}`, at: new Date(now).toISOString(), meta: { state: 'callback', slot: cb.slot, date: cb.date } });
    } catch { /* history only */ }
  }
  const mon = await mondayCallback(env, d, gql, phone, itemId, cb);
  if (mon.id || itemId) await touchLead(env, mon.id || itemId, now).catch(() => {});   /* an open leads page shows it on its next poll, whether or not monday's webhook comes back */
  await logEvent(env, { area: 'לידים', action: 'ניסינו להשיג · הליד בחר מתי לחזור', ok: true, phone, detail: `${cb.label} (${cb.date})` + (mon.ok ? ' · עודכן במאנדיי' : ' · מאנדיי לא עודכן: ' + mon.why) }).catch(() => {});
  if (d.slackPost) await d.slackPost(env, `${slackFor(name, cb)}\n${waLink(phone)}${mon.ok ? ' · במאנדיי: שיחה חוזרת' : ''}`, { oneoff: true }).catch(() => {});
  await notifyEvent(env, d, 'lead_callback', { title_he: `${name || 'ליד'} ביקש/ה שנחזור ${cb.label}`, body_he: '', entity: `lead:${phone}:${cb.date}:${cb.slot}`, deep_link: '', data: { phone, date: cb.date, from: cb.from, to: cb.to } }, now);
  /* the answer to the lead: they just wrote, the window is open. Off switch / opt-out / paused → recorded, not answered. */
  let replied = false;
  if (!(await isOff(env)) && !(await optedOut(env, phone)) && !(d.sendingPaused && await d.sendingPaused(env).catch(() => false))) {
    const r = await d.sendText(env, phone, replyFor(cb), 'client', { who: 'ניסינו להשיג (מענה לכפתור)', name }).catch(() => null);
    replied = !!(r && r.ok);
  }
  return { handled: true, kind: 'slot', callback: cb, monday: mon, replied };
}

/* the 10-minute cron: one Slack line about ten minutes before a requested window starts */
export async function remindCallbacks(env, d, { now = Date.now() } = {}) {
  if (!env.RATE || !env.RATE.list) return { ok: false, why: 'no-kv' };
  const pg = await env.RATE.list({ prefix: K.cb, limit: 200 }).catch(() => null);
  const out = { ok: true, reminded: 0 };
  for (const k of (pg && pg.keys) || []) {
    const c = await kvJson(env, k.name);
    if (!c || c.reminded || !c.start) continue;
    if (c.start - now > REMIND_MS || now >= c.end) continue;
    await env.RATE.put(k.name, JSON.stringify({ ...c, reminded: true }), { expirationTtl: CB_TTL });   /* before the post: two ticks never both remind */
    if (d.slackPost) await d.slackPost(env, `⏰ בעוד כ-10 דקות: לחזור ל${c.name || 'ליד'} (ביקש/ה בין ${c.from} ל-${c.to})\n${waLink(c.phone)}`, { oneoff: true }).catch(() => {});
    out.reminded++;
  }
  return out;
}
/* the stored callback of one phone, for a single-lead read */
export async function callbackFor(env, phone, now = Date.now()) { return callbackView(await kvJson(env, K.cb + phoneOf(phone)), now); }

/* monday → us for the button column: registered from here because the URL carries the Worker's secret.
   POST /api/leads-monday {admin_key, webhook:'reach-register'|'reach-status'|'reach-remove'} (leads-monday.js) */
export const REACH_HOOK_KEY = 'mlb:reachhook';
export const reachHookUrl = env => 'https://go.ishur.io/webhooks/monday-tried-reach?k=' + encodeURIComponent(String(env.MONDAY_WEBHOOK_SECRET || ''));
export async function reachWebhook(env, gql, action) {
  const have = await kvJson(env, REACH_HOOK_KEY);
  const col = String(env.MONDAY_REACH_COLUMN || '');
  if (action === 'reach-status') return { ok: true, secret_set: !!env.MONDAY_WEBHOOK_SECRET, column: col, registered: have || null };
  if (action === 'reach-register') {
    if (!env.MONDAY_WEBHOOK_SECRET) return { ok: false, error: 'no-webhook-secret' };
    if (!col) return { ok: false, error: 'no-reach-column' };
    if (have && have.id && have.column === col) return { ok: true, already: true, registered: have };
    try {
      const r = await gql(env, 'mutation($b:ID!,$u:String!,$c:JSON){ create_webhook(board_id:$b,url:$u,event:change_specific_column_value,config:$c){ id } }', { b: BOARD, u: reachHookUrl(env), c: JSON.stringify({ columnId: col }) });
      const id = r && r.create_webhook && r.create_webhook.id;
      if (!id) return { ok: false, error: 'monday-refused' };
      const rec = { id: String(id), column: col, at: new Date().toISOString() };
      await env.RATE.put(REACH_HOOK_KEY, JSON.stringify(rec));
      return { ok: true, registered: rec };
    } catch (e) { return { ok: false, error: 'monday-failed', why: String((e && e.message) || e).slice(0, 200) }; }
  }
  if (action === 'reach-remove') {
    if (!have || !have.id) return { ok: true, registered: null };
    try { await gql(env, 'mutation($i:ID!){ delete_webhook(id:$i){ id } }', { i: have.id }); } catch (e) { return { ok: false, error: 'monday-failed', why: String((e && e.message) || e).slice(0, 200) }; }
    await env.RATE.delete(REACH_HOOK_KEY);
    return { ok: true, registered: null };
  }
  return null;
}
