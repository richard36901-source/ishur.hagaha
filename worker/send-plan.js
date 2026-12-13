/* ============================================================================
   ishur.io · send-plan.js · who an added round goes to, when it may run, and
   how the board says where each round stands (25/11/2026, track-board)
   ----------------------------------------------------------------------------
   Audience of an added message round / calls round (KV extrasend:<token>,
   callsaddon:<token>, field `scope`):
     all         כולם (messages only; never a guest with a final "לא מגיע")
     unanswered  מתלבטים + אולי   (the value the paid path always wrote, kept)
     noanswer    רק מתלבטים
     undecided   אולי בלבד
   A calls round never rings a guest with a final answer, so 'all' on a calls
   round is clamped to 'unanswered'.

   Record shape (old values stay readable):
     extrasend:<token>  ISO date (old) | {at, scope, ref, client_decides?}
     callsaddon:<token> ISO date (old) | {at, ref, sum?, scope?, start?, client_decides?}
       at    = when it was granted / paid
       start = the day the calls round may start (YYYY-MM-DD), '' = the engine picks
   ========================================================================== */
import { planMaxCallTries } from './dashboard.js';

export const AUDIENCES = ['all', 'unanswered', 'noanswer', 'undecided'];
export const AUDIENCE_HE = { all: 'כולם', unanswered: 'מתלבטים + אולי', noanswer: 'רק מתלבטים', undecided: 'אולי' };

export function normAudience(v, { calls = false } = {}) {
  const s = AUDIENCES.includes(String(v || '')) ? String(v) : (calls ? 'unanswered' : 'all');
  return calls && s === 'all' ? 'unanswered' : s;
}

/* rsvp = the sheet's column P: '' (no answer yet), 'מתלבט', 'מגיע', 'לא מגיע' */
export function audienceIncludes(aud, rsvp) {
  const r = String(rsvp || '').trim();
  if (r === 'לא מגיע') return false;   /* a declined guest is out of every round, always */
  switch (aud) {
    case 'unanswered': return r === '' || r === 'מתלבט';
    case 'noanswer': return r === '';
    case 'undecided': return r === 'מתלבט';
    default: return true;
  }
}

/* either add-on record → one shape */
export function parseAddon(stored) {
  const out = { at: '', start: '', scope: '', client_decides: false, ref: '' };
  if (stored == null || stored === '') return null;
  let j = null; try { j = JSON.parse(String(stored)); } catch {}
  if (!j || typeof j !== 'object') { out.at = String(stored); return out; }
  out.at = String(j.at || ''); out.ref = String(j.ref || '');
  out.scope = AUDIENCES.includes(String(j.scope || '')) ? String(j.scope) : '';
  out.start = /^\d{4}-\d{2}-\d{2}$/.test(String(j.start || '')) ? String(j.start) : '';
  out.client_decides = j.client_decides === true;
  return out;
}

/* "HH:MM" in Israel */
export function ilHM(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
}

/* Rule 5: no date in the past, and today only while it is before 19:00 (the guests' send window closes at 19:00).
   → '' when the date is fine, else the refusal code. */
export const LAST_HM_TODAY = '19:00';
export function dateGuard(date, { today, hm }) {
  const d = String(date || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return 'bad-date';
  if (d < today) return 'date-in-past';
  if (d === today && String(hm || '') >= LAST_HM_TODAY) return 'too-late-today';
  return '';
}

/* runShirDispatch: may this queued guest be dialled now, as far as a calls add-on is concerned?
   A guest still inside the plan's own tries is the plan's business. Past them the dial belongs to the
   add-on round: it waits for its day (or for the client to pick one) and rings only its audience. */
export function addonDialOk(stored, g, today) {
  const spec = parseAddon(stored);
  if (!spec) return true;
  if ((Number(g.tries) || 0) < planMaxCallTries(g.plan)) return true;
  if (spec.client_decides && !spec.start) return false;
  if (spec.start && spec.start > today) return false;
  return audienceIncludes(normAudience(spec.scope, { calls: true }), g.rsvp);
}

/* 02/12 (Richard, יהונתן אשר זגורי): a bought call round is ONE MORE call to each guest it covers, whatever the tries
   counter says. His guests each had a carrier-refused dial of 23/11 counted as a try, so the round he paid for on
   01/12 found everybody "used up" and nobody was dialled for two days. A guest at the cap is still owed the call when
   no dial went out to them since the purchase day. Never started on the event day itself. */
export function ilDayOf(iso) {
  const t = Date.parse(String(iso || '')); if (!t) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(t));
}
export function addonOwesDial(stored, { tries, cap, dialedDay, served, eventDate, today } = {}) {
  const spec = parseAddon(stored);
  const bought = spec ? ilDayOf(spec.at) : '';
  if (!bought) return false;
  if ((Number(tries) || 0) < (Number(cap) || 0)) return false;   /* not at the cap: the ordinary queue dials them */
  if (served) return false;
  if (eventDate && String(eventDate).slice(0, 10) <= today) return false;
  const dd = String(dialedDay || '').slice(0, 10);
  return !dd || dd < bought;
}
/* the watchdog's question: was this bought round given at least one real call since it was bought? */
export function addonUnserved(stored, { realAt, now, today, eventDate, minWaitMs = 2 * 3600e3 } = {}) {
  const spec = parseAddon(stored);
  const boughtMs = spec ? Date.parse(spec.at) || 0 : 0;
  if (!boughtMs) return false;
  if (!addonDayReady(stored, today)) return false;
  if (!eventDate || String(eventDate).slice(0, 10) < today) return false;
  if (now - boughtMs < minWaitMs) return false;
  const real = Date.parse(String(realAt || '')) || 0;
  return !(real && real >= boughtMs);
}

/* the engine's add-on escalation: is the bought round's own day here? */
export function addonDayReady(stored, today) {
  const spec = parseAddon(stored);
  if (!spec) return false;
  if (spec.client_decides && !spec.start) return false;
  return !(spec.start && spec.start > today);
}

/* ── the board: one line per round saying exactly where it stands ─────────── */
const dm = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}` : ''; };
const isCallRow = k => k === 'calls' || k === 'calls2' || /^calls_r\d$/.test(k);

/* row: a buildDashboard send row (+ sent_at 'YYYY-MM-DD HH:MM', delivered_n, sent_n, pick).
   ctx: { today, stopped } */
export function rowStateHe(row, ctx = {}) {
  const s = row || {};
  const call = isCallRow(s.key);
  const day = String(s.date || '').slice(0, 10);
  if (ctx.stopped && s.status !== 'sent' && s.status !== 'passed') return 'נעצר לבקשתכם';
  if (s.pick || (!day && s.status !== 'sent')) return 'ממתין לבחירת תאריך';
  if (s.status === 'sent') {
    if (call) {
      const t = s.stats || {};
      return `בוצע${day ? ' ב-' + dm(day) : ''}` + (t.dialed != null ? ` · חויגו ${t.dialed}` : '') + (t.answered != null ? ` · ענו ${t.answered}` : '');
    }
    const at = String(s.sent_at || '');
    const when = at ? `${dm(at)} ${at.slice(11, 16)}`.trim() : dm(day);
    const n = Number(s.delivered_n) || 0, sentN = Number(s.sent_n) || 0;
    return `נשלח${when ? ' ב-' + when : ''}` + (n ? ` · ${n} נמסרו` : sentN ? ` · ${sentN} נשלחו` : '');
  }
  if (s.status === 'running') {
    if (call) return `בתהליך · שיחות עד ${winEnd(true, day)}${s.queued ? ' · ממתינים ' + s.queued : ''}`;
    return `בשליחה עכשיו · עד ${winEnd(false, day)}${Number(s.sent_n) ? ' · נשלחו ' + s.sent_n : ''}`;
  }
  if (s.status === 'passed') return `המועד עבר (${dm(day)})`;
  /* 01/12 (Richard): every row shows the whole window, so the client sees it runs all day, not only at 09:00 */
  if (s.key === 'event_day') return `מתוזמן ל-${dm(day)} · 09:00 עד לפני האירוע`;
  return `מתוזמן ל-${dm(day)} · ${call ? '10:00' : '09:00'}–${winEnd(call, day)}`;
}
/* window end shown to the client: messages 20:00, calls 20:30, Friday 13:00 */
function winEnd(call, day) {
  const fri = /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day + 'T12:00:00Z').getUTCDay() === 5;
  return fri ? '13:00' : call ? '20:30' : '20:00';
}

/* POST /api/calls-addon-date {token, date} — the client picks the day of a calls round the team added with
   "הלקוח יחליט". → {ok, date}. d: { okJson, deny, tokenRecord, overBudget, logEvent, clientStopOf, eventDate(token), ilDate, now? } */
export async function handleCallsAddonDate(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const token = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(token) || !(await d.tokenRecord(env, token))) return d.deny(404, 'unknown-token', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  if (await d.overBudget(env, 'rl:callsdate:' + token, 20, 3600)) return d.deny(429, 'slow-down', origin);
  if (await d.clientStopOf(env, token)) return d.deny(409, 'client-stopped', origin);
  const stored = await env.RATE.get('callsaddon:' + token).catch(() => null);
  const spec = parseAddon(stored);
  if (!spec) return d.deny(402, 'no-calls-addon', origin);
  if (await env.RATE.get('esc2:' + token).catch(() => null)) return d.deny(409, 'already-started', origin);
  const date = String(b.date || '').trim().slice(0, 10);
  const now = d.now ? d.now() : new Date();
  const why = dateGuard(date, { today: d.ilDate(now), hm: ilHM(now) });
  if (why) return d.deny(422, why, origin);
  const evDate = String((await Promise.resolve(d.eventDate(token)).catch(() => '')) || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(evDate) && date >= evDate) return d.deny(422, 'after-event', origin);
  if (new Date(date + 'T12:00:00Z').getUTCDay() === 6) return d.deny(422, 'shabbat', origin);
  let j = {}; try { j = JSON.parse(String(stored)); } catch {}
  if (!j || typeof j !== 'object') j = { at: String(stored || '') };
  await env.RATE.put('callsaddon:' + token, JSON.stringify({ ...j, start: date }), { expirationTtl: 200 * 86400 });
  await d.logEvent(env, { area: 'לוח', action: 'הלקוח בחר את יום סבב השיחות הנוסף', ok: true, token, detail: date }).catch(() => {});
  return d.okJson({ ok: true, date }, origin);
}

/* how many guests of one wave Meta reported delivered or read. Counted when the status arrives (the WhatsApp webhook
   calls bumpDelivered once per guest, on the first delivered/read), so the board reads ONE key instead of every guest.
   KV is not atomic: two statuses in the same instant can lose one count — this is a display number, not billing.
   No counter (a wave sent before 25/11) → null, and the board says "N נשלחו" instead. */
/* 13/12 Richard (כחלון: the invitation row said "109 נמסרו" while 197 guests carried delivery ticks): the wdlvn counter is a
   read-then-write on KV, so webhooks that land together lose counts. The guests' own ticks are the truth: the invitation
   row shows the larger of the two, never above what was sent. Only the invitation row (a later wave's ticks cannot be told
   apart per guest). Pure; changes the row in place and returns it. */
export function inviteDeliveredFromGuests(sends, guests, ctx = {}) {
  const row = (sends || []).find(x => x && x.key === 'invite' && x.status === 'sent');
  if (!row) return null;
  const reached = (guests || []).filter(g => g && (g.delivery === 'delivered' || g.delivery === 'read')).length;
  const sentN = Number(row.sent_n) || 0, cap = sentN ? Math.min(reached, sentN) : reached;
  if (cap > (Number(row.delivered_n) || 0)) { row.delivered_n = cap; if (row.state_he && /נמסרו|נשלחו/.test(row.state_he)) row.state_he = rowStateHe(row, ctx); }
  return row;
}
export async function deliveredCount(env, token, n) {
  const v = await env.RATE.get(`wdlvn:${token}:${n}`).catch(() => null);
  return v == null || v === '' ? null : Number(v) || 0;
}
export async function bumpDelivered(env, token, n) {
  const k = `wdlvn:${token}:${n}`;
  const cur = Number(await env.RATE.get(k).catch(() => 0)) || 0;
  await env.RATE.put(k, String(cur + 1), { expirationTtl: 120 * 86400 });
}

/* 'YYYY-MM-DD HH:MM' (Israel) of the first wsent: key of a wave — its expiration minus the TTL it was written with.
   29/11 (Shoham's extra round said "נשלח ב-27/08 23:22" on the day it went out): not every wsent: key is a send. A
   hand-written skip marker (30 days, 25/11) or an /api/skip one (400 days) has another TTL, so its derived time is
   before the wave could run or in the future. Only a time from the row's own day (notBefore, YYYY-MM-DD; a wave is
   never claimed before its date) up to now counts. */
export function firstSentAt(expirations, ttlS, { notBefore = '', now = Date.now() } = {}) {
  const lo = /^\d{4}-\d{2}-\d{2}$/.test(String(notBefore || '').slice(0, 10)) ? Date.parse(String(notBefore).slice(0, 10) + 'T00:00:00+03:00') : -Infinity;
  const hi = Number(now) + 60e3;
  const t = (expirations || []).filter(x => Number(x) > 0).map(x => x * 1000 - ttlS * 1000).filter(x => x >= lo && x <= hi).sort((a, b) => a - b)[0];
  if (!t) return '';
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t));
  const g = k => (p.find(x => x.type === k) || {}).value || '';
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}
