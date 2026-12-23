/* ============================================================================
   ishur.io · שיר — the calling agent's plumbing
   ----------------------------------------------------------------------------
   Three halves, all dormant until the RETELL_KEY / SHIR_FROM secrets exist:

   dispatch  — reads the same "נדרשת שיחה" queue the calls page uses, keeps
               the legal calling window and the 3-tries-on-separate-days rule,
               and asks Retell to place the calls.
   inbound   — somebody rings the number back. Retell asks us who they are
               BEFORE the agent speaks (inboundLookup / inboundVariables), so
               the opening sentence arrives already knowing their name.
   webhook   — Retell talks back here: the mid-call tool (record_rsvp_outcome)
               and the end-of-call report. Both funnel into the SAME
               call_result contract the calls page already writes through.

   Direction changes one rule and only one: an outbound dial spends one of the
   guest's three attempts, an inbound call does not. They rang us.

   Attempt semantics for the automated caller: EVERY completed dial consumes
   one of the 3 attempts — except voicemail, which hangs up silently and is
   deliberately free. This is what stops an undecided guest from being dialed
   every day forever. The human calls page keeps its own softer semantics.

   Pure logic lives in exported functions so node can test it without Retell.
   ========================================================================== */

import { callOutcome, planKeyOf, planMaxCallTries } from './dashboard.js';
import { findGuestByPhone } from './whatsapp.js';

/* ── the calling window, in Israel time ──
   Sun-Thu 10:00-20:30 · Fri: nothing (05/12) · Sat: nothing. */
export function callWindowState(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem', weekday: 'short',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = t => (parts.find(p => p.type === t) || {}).value || '';
  const day = get('weekday');                    // Sun … Sat
  const mins = Number(get('hour')) * 60 + Number(get('minute'));
  if (day === 'Sat') return { open: false, why: 'shabbat' };
  /* 05/12 Richard: no calls on Friday at all, messages only. Data 22/10–04/12: 5.1% of Friday dials ended with a final
     answer (6.6–14.7% on the other days), and 71% of those who picked up hung up within 12 seconds. */
  if (day === 'Fri') return { open: false, why: 'friday-window' };
  return mins >= 10 * 60 && mins <= 20 * 60 + 30
    ? { open: true } : { open: false, why: 'hours' };
}

/* How long until the calling window opens, in ms. 0 when it is already open,
   -1 when the wait is longer than an hour (not worth holding a cron for).
   The daily engine fires at 09:35 Israel time and the window opens at 10:00,
   so without this the dialler asked "is it open?", heard no, and gave up
   twenty five minutes early, every day. */
/* When it is acceptable to contact a person at all — messages included, not
   just calls. Sending starts an hour before the phones do, because a message
   waits politely and a phone call does not.
   Sun-Thu 09:00-20:30 · Fri 09:00-13:00 · Sat: nothing. */
/* 03/11 ops brain · edit-in-place: cfg:send_window narrows the guest window
   (cfg.js validates: start 09:00–12:00, end 13:00–20:30, Friday end 10:00–13:00 —
   it can never widen it). null = the defaults below. Set per isolate by withCfg(). */
let WINDOW_OVERRIDE = null;
export function setSendWindow(w) { WINDOW_OVERRIDE = w && typeof w === 'object' ? w : null; }
const hm = (s, dflt) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : dflt; };
export function sendWindowState(now = new Date()) {
  const W = WINDOW_OVERRIDE || {};
  const start = hm(W.start, 9 * 60), end = hm(W.end, 20 * 60 + 30), friEnd = hm(W.fri_end, 13 * 60);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem', weekday: 'short',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = t => (parts.find(p => p.type === t) || {}).value || '';
  const day = get('weekday');
  const mins = Number(get('hour')) * 60 + Number(get('minute'));
  if (day === 'Sat') return { open: false, why: 'shabbat' };
  if (day === 'Fri') {
    return mins >= start && mins <= friEnd
      ? { open: true } : { open: false, why: 'friday-window' };
  }
  return mins >= start && mins <= end
    ? { open: true } : { open: false, why: 'hours' };
}

/* 23/12 Richard ("תוציא לסוויסה עכשיו… רק לסוויסה"): the hard guest window (09:00–20:30, Fri 13:00, never Shabbat), without the
   narrower hours of cfg:send_window. Only for a one-event send the owner ordered by name; nothing automatic reads it. */
export function hardWindowState(now = new Date()) {
  const keep = WINDOW_OVERRIDE; WINDOW_OVERRIDE = null;
  try { return sendWindowState(now); } finally { WINDOW_OVERRIDE = keep; }
}

/* Jewish holidays and their eves, when nobody wants a call about an RSVP.
   Hard-coded rather than computed: a wrong Hebrew-calendar conversion that
   nobody notices is worse than a list somebody has to extend once a year.
   Eve of a holiday counts from the afternoon, which is why the eves are here
   as full days — losing half a day of dialling is cheaper than calling a
   family mid-kiddush. Extend before Rosh Hashana 5788. */
const NO_CONTACT_DAYS = new Set([
  /* 5787 · autumn 2026 */
  '2026-09-11', '2026-09-12', '2026-09-13',   // ערב ראש השנה + יומיים
  '2026-09-20', '2026-09-21',                 // ערב יום כיפור + יום כיפור
  '2026-09-25', '2026-09-26',                 // ערב סוכות + סוכות א
  '2026-10-02', '2026-10-03',                 // הושענא רבה + שמחת תורה
  /* 5787 · spring 2027 */
  '2027-04-21', '2027-04-22',                 // ערב פסח + פסח א
  '2027-04-27', '2027-04-28',                 // שביעי של פסח
  '2027-05-11', '2027-05-12',                 // ערב יום הזיכרון + יום הזיכרון
  '2027-06-10', '2027-06-11',                 // ערב שבועות + שבועות
]);

export function isNoContactDay(iso) {
  return NO_CONTACT_DAYS.has(String(iso || '').slice(0, 10));
}

export function msUntilCallWindow(now = new Date()) {
  if (callWindowState(now).open) return 0;
  for (let m = 1; m <= 60; m++) {
    if (callWindowState(new Date(now.getTime() + m * 60000)).open) return m * 60000;
  }
  return -1;
}

/* Today's date in Israel, YYYY-MM-DD — day buckets follow the local calendar,
   not UTC, so a late-night run cannot double-dial the same Israeli day. */
export function ilDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now);
}

/* Is this guest worth dialing today? Past events are dead — they would
   otherwise sort FIRST (soonest-date ordering) and eat the daily cap. */
export function shouldDial(guest, todayIso) {
  if (guest.capped) return false;
  if (guest.event_date && guest.event_date < todayIso) return false;
  return true;
}

/* Hebrew spoken date for the prompt: "15 באוקטובר" */
const HE_MONTHS = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני',
  'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר'];
export function spokenDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!m) return String(iso || '');
  return `${Number(m[3])} ${HE_MONTHS[Number(m[2]) - 1] || ''}`.trim();
}

/* Israeli phone in the one shape the sheets, the KV keys and Retell metadata
   all agree on: digits only, 972-prefixed. index.js and whatsapp.js each keep
   a private copy of this; the third lives here so the pure inbound functions
   below can be exercised by node with no siblings loaded. */
export function normIl(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('972')) return d;
  if (d.startsWith('0')) return '972' + d.slice(1);
  return d;
}

/* One אירועים row → the facts a script is allowed to say out loud.
   Column contract lives in dashboard.js; this is the only place that decodes
   it for the caller, so a column that moves breaks in one spot. */
export function eventFacts(ev) {
  const e = i => String((ev && ev[i]) || '').trim();
  return {
    token: e(1),
    client_name: e(2),
    client_phone: e(3),
    venue_name: e(4),
    occasion: e(5) || 'אירוע',
    event_date: e(6),
    paid: e(7) === 'כן',
    cancelled: e(27) === 'כן',
    event_name: e(34) || e(2),
    reception_time: e(36),
    venue_city: e(37),
    extra_phone: e(46),
    plan: planKeyOf(ev),
  };
}

/* Who is on the other end of an inbound call? Three sheets, in the order that
   matters: a guest first (that is what the number is FOR), then the client
   who is paying us, then somebody who once asked about the service.
   Pure — index.js hands it a snapshot, node hands it a fixture. */
export function inboundLookup(raw, phone, todayIso, opts = {}) {
  /* one person can be a client of ours AND a guest at somebody's wedding.
     The LINE they called decides who they are: Noa's line → client first,
     Shir's line → guest first. */
  if (opts.prefer === 'client') {
    const asGuest = inboundLookup(raw, phone, todayIso, {});
    const p0 = normIl(phone);
    const facts0 = [];
    for (const ev of (raw && raw.events && raw.events.values) || []) { const f = eventFacts(ev); if (f.token && !f.cancelled) facts0.push(f); }
    const host0 = facts0.find(f => normIl(f.client_phone) === p0 || normIl(f.extra_phone) === p0);
    if (host0) return { caller_kind: 'client', phone: p0, name: host0.client_name, token: host0.token, event: host0 };
    return asGuest;
  }
  const p = normIl(phone);
  const miss = { caller_kind: 'unknown', phone: p, name: '', event: null };
  if (!raw || !p) return miss;

  const facts = [];
  for (const ev of (raw.events && raw.events.values) || []) {
    const f = eventFacts(ev);
    if (f.token) facts.push(f);
  }
  const byToken = {};
  for (const f of facts) if (!byToken[f.token]) byToken[f.token] = f;

  /* 1 · a guest. findGuestByPhone already prefers the nearest upcoming event,
     which is the same rule the WhatsApp replies use — one definition of
     "which of this person's events did they mean", not two. */
  const g = findGuestByPhone(raw, p, todayIso, { preferContacted: true });   /* 15/11: the event that actually contacted them */
  if (g && g.guest_id) {
    const f = byToken[g.token];
    if (f && !f.cancelled) {
      return {
        caller_kind: 'guest', phone: p, name: g.name || '',
        guest_id: g.guest_id, token: g.token,
        tries: Number(g.tries) || 0,
        /* the plan caps calls for this event exactly as it does outbound;
           בסיס buys no calls at all, so an answered inbound still may not
           spawn a callback */
        max_tries: planMaxCallTries(f.plan),
        rsvp: g.rsvp || '', party: Number(g.party) || 0,
        event: f,
      };
    }
  }

  /* 2 · the host. Column AU (46) is the second allowed phone per event, the
     "two people, one dashboard" case — a groom ringing from his own number
     must not be a stranger. */
  let host = null;
  for (const f of facts) {
    if (f.cancelled) continue;
    if (normIl(f.client_phone) !== p && normIl(f.extra_phone) !== p) continue;
    if (!host) { host = f; continue; }
    const a = f.event_date >= todayIso, b = host.event_date >= todayIso;
    if (a && !b) host = f;
    else if (a === b && (a ? f.event_date < host.event_date : f.event_date > host.event_date)) host = f;
  }
  if (host) {
    return {
      caller_kind: 'client', phone: p, name: host.client_name,
      token: host.token, event: host,
    };
  }

  /* 3 · a lead who never paid. לידים: 1 שם · 2 טלפון */
  for (const r of (raw.leads && raw.leads.values) || []) {
    if (normIl(r && r[2]) !== p) continue;
    return { caller_kind: 'lead', phone: p, name: String((r && r[1]) || '').trim(), event: null };
  }
  return miss;
}

/* 08/11: the guest opener — one question, then silence. An undecided guest already answered on WhatsApp. */
/* A name from the guest list that can be said out loud without being wrong: one or two plain Hebrew words, as written
   (the whole entry, never a guessed first name: "סייג בנימין" is said as it is). Couples ("שושי וקותי"), descriptions
   ("רחל אחות של עדן", "אבא ותולי") and anything with digits, Latin letters or marks give no name at all. */
const NAME_STOP = new Set(['של', 'אבא', 'אמא', 'אימא', 'דוד', 'דודה', 'סבא', 'סבתא', 'משפחת', 'משפחה', 'חבר', 'חברה', 'אח', 'אחות', 'בן', 'בת', 'הרב', 'עוד', 'דר', 'זוג', 'ובעלה', 'ואשתו', 'ורעייתו', 'ובן', 'ובת', 'אורח']);
export function safeGuestName(name) {
  const raw = String(name || '').trim();
  if (!raw || /[^א-ת\s'׳-]/.test(raw)) return '';
  const w = raw.split(/\s+/);
  if (w.length < 1 || w.length > 2) return '';
  for (const x of w) { const c = x.replace(/['׳-]/g, ''); if (c.length < 2 || c.length > 9 || NAME_STOP.has(c) || (/^ו/.test(c) && c.length > 3 && w.length > 1 && x === w[1])) return ''; }
  return w.join(' ');
}
export function hostExtra(s) { return String(s || '').replace(/[{}<>\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140); }
/* callintro:<token> holds the addition as plain text, or as {"text":"…","from":"YYYY-MM-DD"} when it starts on a set
   day (Richard 24/11: "from tomorrow, not today"). day = the Israeli date of the call; no day = a rehearsal, always on. */
export function introFor(raw, day) {
  const s = String(raw || '').trim(); if (!s) return '';
  let o = null; if (s[0] === '{') { try { o = JSON.parse(s); } catch { return ''; } }
  if (!o) return hostExtra(s);
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(String(o.from || '')) && String(day) < o.from) return '';
  return hostExtra(o.text);
}
export function guestOpening(v = {}, opts = {}) {
  const host = String(v.host_name || '').trim(), occ = String(v.occasion || 'האירוע').trim(), when = String(v.event_date_spoken || '').trim();
  /* 24/11 (Richard, Aviv Pitusi's wedding): an event may add a few words right after the couple's names, e.g. the
     parents. Only the spoken first sentence changes; host_name and every other variable stay as they were. */
  /* 25/11 Richard, after the numbers (a longer opening lost more guests in the first 8 seconds): the event's extra
     words (the parents' names) are NOT in the opening any more. Shir says them only when the guest asks who it is:
     they ride in the host_details variable. */
  const by = host ? ` בשם ${host}` : '';
  /* 25/11 Richard: (1) the guest is greeted by name when the name on the list is safe to say; (2) a comma after "שיר",
     because "שיר מאישורי" was heard as "שירי". */
  /* until Richard has heard a rehearsal and said yes (cfg:opening_v2), real calls keep the wording they had */
  const hi = opts.legacy ? '' : safeGuestName(v.guest_name);
  const open = opts.legacy ? `היי, מדברת שיר מאישורי הגעה${by}` : `היי${hi ? ' ' + hi : ''}, מדברת שיר, מאישורי הגעה${by}`;
  if (v.guest_state === 'מתלבט') return `${open} — ראינו שעוד לא סגרתם לגבי ה${occ}${when ? ' ב-' + when : ''}. כבר יודעים אם מגיעים?`;
  return `${open} — מגיעים ל${occ}${when ? ' ב-' + when : ''}?`;
}

/* The first sentence, composed here rather than by the model.
   Retell speaks begin_message verbatim, so an opening built from data cannot
   hallucinate, cannot stall, and cannot arrive with a hole in it where a
   dynamic variable used to be — which is exactly what the outbound script did
   on an inbound call, since none of its variables were ever populated. */
export function openingLine(hit, opts = {}) {
  const h = hit || {};
  const ev = h.event || {};
  const first = String(h.name || '').trim().split(/\s+/)[0] || '';
  const hello = first ? `היי ${first}` : 'שלום';
  const who = 'מדברת שיר מאישורי הגעה';

  /* a call WE placed back to somebody who rang us and did not get through */
  if (opts.callback) {
    const w = opts.noa ? 'מדברת נועה מאישורי הגעה' : who;
    return `${hello}, ${w}. ראיתי שהתקשרתם אלינו ולא הספקנו לדבר, אז חזרתי אליכם. איך אפשר לעזור?`;
  }
  if (h.caller_kind === 'guest') {
    const hosts = ev.event_name || ev.client_name || '';
    const at = ev.occasion ? `ל${ev.occasion}${hosts ? ' של ' + hosts : ''}` : '';
    if (h.rsvp === 'מגיע') {
      return `${hello}, ${who}. רשומים אצלי כמגיעים ${at}. איך אפשר לעזור?`;
    }
    if (h.rsvp === 'לא מגיע') {
      return `${hello}, ${who}. רשום אצלי שלא מגיעים ${at}. איך אפשר לעזור?`;
    }
    return `${hello}, ${who}. ההזמנה שלכם ${at} עוד מחכה לתשובה — אתם מגיעים?`;
  }
  /* Separation rule (Richard 06/09): Shir speaks with guests only. A client,
     a lead or a stranger on her line hears who handles them, and Noa rings
     back (the callback queue routes by caller kind). */
  return `${hello}, ${who}. הקו הזה מיועד למוזמנים לאירועים. נועה מצוות השירות תחזור אליכם בהקדם, ואפשר גם לכתוב לה בוואטסאפ, 055-950-4499. תודה ויום טוב!`;
}

/* Everything the inbound script may say, as strings. Every key is always
   present: a variable Retell cannot resolve is spoken as literal braces. */
export function inboundVariables(hit, opts = {}) {
  const h = hit || {};
  const ev = h.event || {};
  return {
    opening_line: openingLine(h, opts),
    caller_kind: String(h.caller_kind || 'unknown'),
    caller_name: String(h.name || ''),
    known: h.caller_kind && h.caller_kind !== 'unknown' ? 'כן' : 'לא',
    is_callback: opts.callback ? 'כן' : 'לא',
    guest_name: h.caller_kind === 'guest' ? String(h.name || '') : '',
    current_rsvp: String(h.rsvp || ''),
    party_size_invited: String(h.party || ''),
    host_name: String(ev.event_name || ev.client_name || ''),
    occasion: String(ev.occasion || 'אירוע'),
    event_name: String(ev.event_name || ''),
    event_date_spoken: spokenDate(ev.event_date || ''),
    reception_time: String(ev.reception_time || ''),
    venue_name: String(ev.venue_name || ''),
    venue_city: String(ev.venue_city || ''),
  };
}

/* What rides on the call so the end-of-call webhook can write the sheet.
   A guest we placed gets the same guest_id/tries contract an outbound dial
   carries, which is the whole reason an inbound call can update the sheet. */
export function inboundMetadata(hit, opts = {}) {
  const h = hit || {};
  const m = {
    kind: opts.callback ? 'callback' : 'inbound',
    caller_kind: String(h.caller_kind || 'unknown'),
    from: String(h.phone || ''),
  };
  if (h.caller_kind === 'guest' && h.guest_id) {
    m.guest_id = String(h.guest_id);
    m.token = String(h.token || '');
    m.tries = String(h.tries || 0);
    m.max_tries = String(h.max_tries || 3);
  }
  return m;
}

/* One queue entry → the create-phone-call payload Retell expects.
   Dynamic variables must all be strings.

   Three shapes ride through here, chosen by `kind`:
     guest     — the RSVP chase. Unchanged; this is the only shape in use.
     callback  — we are ringing back somebody who rang us. Speaks the inbound
                 script, so it carries the inbound variables and needs
                 opts.override_agent_id to point at the inbound agent.
     lead      — the sales call. Wired, deliberately never dialled: see
                 runShirLeadDial in index.js for what is still missing. */
/* 29/11: ask_seats ('כן' / '' = the event does not ask how many) and custom_options (the answers the client offers to
   their own question) ride along; the script reads them only after its prompt is updated (docs/SHIR-ASK-SEATS.md) */
export const FOLLOWUP_KEYS = ['followup_questions', 'ask_shuttle', 'shuttle_details', 'ask_food', 'food_options', 'custom_question', 'custom_options', 'ask_seats'];
export function followupVars(f) {
  const x = f || {}, out = {};
  for (const k of FOLLOWUP_KEYS) out[k] = hostExtra(x[k] == null ? '' : x[k]);
  /* the combined line may be longer than hostExtra's 140: it is rebuilt from its parts by the caller, so keep it whole */
  /* 29/11: from + to + time + note is longer than 140; it is cleaned text already (event-settings cleanText) */
  if (x.shuttle_details) out.shuttle_details = String(x.shuttle_details).replace(/[{}<>\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260);
  if (x.followup_questions) out.followup_questions = String(x.followup_questions).replace(/[{}<>\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
  return out;
}
export function buildCallPayload(guest, fromNumber, opts = {}) {
  const kind = String(guest.kind || 'guest');
  const payload = {
    from_number: fromNumber,
    to_number: '+' + guest.phone,
    metadata: {
      guest_id: guest.guest_id,
      token: guest.token,
      tries: String(guest.tries || 0),
      max_tries: String(guest.max_tries || 3),
      /* One number can be a guest at somebody's wedding AND a lead of ours, so
         what a call WAS belongs to the call, not to the number. Every call
         carries it: 'guest' (RSVP), 'lead' (sales), 'inbound' (they rang us),
         'callback' (we rang them back after a missed inbound). */
      kind,
      /* 'requested' | 'abandoned' — only meaningful for kind:'lead', mirrors
         retell_llm_dynamic_variables.why below into the call's own record */
      ...(kind === 'lead' ? { why: guest.why === 'chase' ? 'chase' : guest.requested ? 'requested' : 'abandoned' } : {}),
    },
    retell_llm_dynamic_variables:
      kind === 'lead' ? leadVariables(guest)
        : kind === 'callback' ? inboundVariables(guest.hit || guest, { callback: true })
          : {
            guest_name: String(guest.name || ''),
            /* both hosts, so the other side's guests recognise it too (Richard 12/10) */
            /* 25/11 Richard (שוהם ושי: Shir read "שי" wrongly): an event can carry the hosts' names as they should be
               SPOKEN (callname:<token>, e.g. with vowel marks). Only what Shir says changes; event_name stays as written. */
            host_name: String(hostExtra(guest.host_spoken) || guest.event_name || guest.client_name || ''),
            occasion: String(guest.occasion || 'אירוע'),
            event_name: String(guest.event_name || ''),
            event_date_spoken: spokenDate(guest.event_date),
            reception_time: String(guest.reception_time || ''),
            venue_name: String(guest.venue_name || ''),
            venue_city: String(guest.venue_city || ''),
            party_size_invited: String(guest.party || ''),
            rsvp_deadline: spokenDate(guest.event_date),
            /* Richard 21/10: "מתלבט" guests are called too; Shir opens differently */
            guest_state: String(guest.rsvp || '') === 'מתלבט' ? 'מתלבט' : 'לא ענה',
            /* always sent, empty when the event has none: the script reads {{host_details}} and must never say braces */
            host_details: hostExtra(guest.host_extra),
            /* 25/11 הגדרות מתקדמות: the event's questions after a "yes" (event-settings.js shirFollowupVars). Always
               sent, empty when off, so the script never reads braces. */
            ...followupVars(guest.followups),
          },
  };
  /* one number, several scripts: the agent is chosen per call, not per number */
  if (opts.override_agent_id) payload.override_agent_id = String(opts.override_agent_id);
  /* 02/11 (noa-chase R8): what the agent learned from earlier calls, rendered
     by noa.js memoryBlock(). Always present — a prompt that references
     {{memory}} must never read literal braces out loud — and empty when the
     caller did not pass one, so every existing call site is unchanged. */
  payload.retell_llm_dynamic_variables.memory = String(opts.memory || '');
  /* 08/11 (Richard): Shir's begin_message is "{{opening}}" — spoken the moment the guest picks up,
     so nobody says "הלו" twice into silence and hangs up. Every call kind gets one (never literal braces). */
  const v = payload.retell_llm_dynamic_variables;
  if (!v.opening) {
    if (kind === 'callback') v.opening = openingLine(guest.hit || guest, { callback: true });
    else if (kind === 'lead') v.opening = 'היי, מדברת נועה מאישורי הגעה.';
    else v.opening = guestOpening({ ...v, host_extra: guest.host_extra }, { legacy: !!opts.legacy_opening });   /* host_extra is not sent as a variable: the script never reads it */
  }
  return payload;
}

/* The sales script's variables — a lead has no event, no host and no seat
   count, so feeding it the guest set would hand the model empty braces to
   read out loud. Nothing calls this yet on a live number; see requirement 5.
   לידים columns: 1 שם · 2 טלפון · 4 סוג · 6 שלב נטישה · 7 שולם? · 11 מקור */
/* The first sentence of the sales call, composed from data exactly like the
   inbound opener — Retell speaks it verbatim, so it can neither stall nor
   read out an empty variable. Noa, never Shir: this call crosses the
   guest/client line and the persona must cross with it.
   Two openings, picked by WHY the call is happening (Phase 4): a lead who
   never came back to checkout hears the abandoned-cart framing below; a
   lead or client who asked for this call on WhatsApp hears that instead —
   they are not being chased, they are being called back, and pushing them
   toward a sale reads as tone-deaf when they are the one who reached out. */
export function leadOpeningLine(lead) {
  const l = lead || {};
  const first = String(l.name || '').trim().split(/\s+/)[0] || '';
  const hello = first ? `היי ${first}` : 'היי';
  if (l.requested) return `${hello}, זו נועה מאישורי הגעה, ביקשת שאתקשר.`;
  /* 09/11 (Richard): chase = a lead who left details and did not answer us — not 'you asked me to call' */
  if (l.why === 'chase') { const o = l.occasion && l.occasion !== 'אירוע' ? `ה${l.occasion}` : 'האירוע'; return `${hello}, מדברת נועה מאישורי הגעה. התעניינתם אצלנו באישורי הגעה לאירוע — רציתי לדעת באיזה אירוע מדובר?`;   /* 09/11 (Shalev): never assume the occasion in the opener */ }
  const occ = l.occasion && l.occasion !== 'אירוע' ? `ל${l.occasion}` : 'לאירוע שלכם';
  return `${hello}, מדברת נועה מאישורי הגעה. ראיתם אותנו באתר והתחלתם הזמנה ${occ}, ונעצרתם רגע לפני הסוף. רציתי לשאול אם משהו לא היה ברור, ואם אפשר לעזור.`;
}

export function leadVariables(lead) {
  const l = lead || {};
  return {
    opening_line: leadOpeningLine(l),
    /* 'requested' | 'abandoned' — lets the agent's own prompt branch tone:
       a requested call has one job (answer, let them decide, no pushing),
       an abandoned-cart call is the sales outreach it always was */
    why: l.why === 'chase' ? 'chase' : l.requested ? 'requested' : 'abandoned',
    lead_name: String(l.name || ''),
    caller_name_for_transfer: String(l.name || 'לא נמסר שם'),
    caller_phone: String(l.phone || '').replace(/^972/, '0').replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3'),
    lead_first_name: String(l.name || '').trim().split(/\s+/)[0] || '',
    occasion: String(l.occasion || 'אירוע'),
    event_date_spoken: spokenDate(l.event_date || ''),
    /* how far they got before they stopped — the only real hook a sales call
       has: "ראיתי שהתחלתם והפסקתם לפני התשלום" */
    abandoned_stage: String(l.stage || ''),
    guest_count: String(l.guest_count || ''),
    source: String(l.source || ''),
  };
}

/* ── נועה · the inbound side of HER number ──────────────────────────────────
   Same lookup as Shir's line, different persona and different priorities:
   clients get service, leads get honest sales help, and a guest who somehow
   rang the sales line is gently pointed back to WhatsApp — Noa never does
   guest-speak. That is the separation rule, spoken. */
export function noaOpeningLine(hit) {
  const h = hit || {};
  const first = String(h.name || '').trim().split(/\s+/)[0] || '';
  const hello = first ? `היי ${first}` : 'שלום';
  if (h.caller_kind === 'client') {
    return `${hello}, מדברת נועה מאישורי הגעה. איך אפשר לעזור?`;
  }
  if (h.caller_kind === 'lead') {
    return `${hello}, הגעתם לאישורי הגעה, מדברת נועה. איך אפשר לעזור?`;
  }
  if (h.caller_kind === 'guest') {
    /* Noa never speaks guest-talk: a guest who rang the service line is
       handed to Shir, who rings back from her own number */
    return `${hello}, מדברת נועה מאישורי הגעה. לגבי ההזמנה לאירוע, שיר תחזור אליכם מיד מהמספר שלה. תודה!`;
  }
  return 'שלום, הגעתם לאישורי הגעה, מדברת נועה. איך אפשר לעזור?';
}

export function noaInboundVariables(hit) {
  const h = hit || {};
  const ev = h.event || {};
  return {
    opening_line: noaOpeningLine(h),
    caller_kind: String(h.caller_kind || 'unknown'),
    caller_name: String(h.name || ''),
    caller_name_for_transfer: String(h.name || 'לא נמסר שם'),
    caller_phone: String(h.phone || '').replace(/^\+?972/, '0').replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3'),
    known: h.caller_kind && h.caller_kind !== 'unknown' ? 'כן' : 'לא',
    occasion: String(ev.occasion || 'אירוע'),
    event_name: String(ev.event_name || ''),
    event_date_spoken: spokenDate(ev.event_date || ''),
  };
}

/* One lead row → the shape buildCallPayload wants. Pure, so the sales pipe
   can be proven end to end without a sales agent existing. */
export function leadFromRow(row) {
  const r = i => String((row && row[i]) || '').trim();
  return {
    kind: 'lead',
    phone: normIl(r(2)),
    name: r(1),
    occasion: r(4) || 'אירוע',
    stage: r(6),
    paid: r(7) === 'כן',
    source: r(11),
    guest_id: '', token: '', tries: 0, max_tries: 1,
  };
}

/* Retell webhook body → what to write. Returns null for noise.
   Only `call_analyzed` is honored as the end-of-call event — Retell also
   fires call_ended for the same call, and honoring both double-counts. */
export function retellToCallResult(body) {
  /* mid-call custom function: {name, args, call} */
  if (body && body.name === 'record_rsvp_outcome') {
    const meta = (body.call && body.call.metadata) || {};
    const args = body.args || {};
    const base = Number(meta.tries) || 0;
    /* the plan decides how many rounds this guest is entitled to; the cap
       rides in the call metadata so the webhook honours it too */
    const cap = Number(meta.max_tries) || 3;
    const result = callOutcome(String(args.outcome || '').trim(), base, cap);
    if (!result) return null;
    /* An inbound call from a number we could not place has no sheet row to
       write. Answer the tool anyway: returning null left Shir listening to
       silence mid-sentence, which is how a real caller decides we hung up. */
    if (!meta.guest_id) {
      return {
        kind: 'tool-noop',
        call_id: String((body.call && body.call.call_id) || ''),
        call_kind: String(meta.kind || ''),
        reply: 'נרשם',
      };
    }
    /* An automated dial consumes an attempt (callOutcome only increments for
       לא ענה, which is not a tool outcome). A call THEY placed does not — we
       did not spend one of their three tries by picking up the phone. */
    result.tries = isInbound(meta) ? base : base + 1;
    if (result.call_status === 'נדרשת שיחה' && result.tries >= cap) result.call_status = '';
    return {
      kind: 'tool',
      call_id: String((body.call && body.call.call_id) || ''),
      guest_id: String(meta.guest_id),
      result,
      party_size: args.party_size,
      reply: result.rsvp === 'מגיע' ? 'נרשם: מגיעים' : 'נרשם',
    };
  }
  /* end of call — call_analyzed only */
  if (body && body.event === 'call_analyzed' && body.call) {
    const call = body.call;
    const meta = call.metadata || {};
    /* No guest_id means no row to write — an inbound call from a stranger, or
       a call placed before the metadata contract existed. It is still a real
       call that cost real money and may owe somebody a ring back, so it is
       reported rather than dropped. Returning null here is what kept every
       inbound call out of the ledger entirely. */
    if (!meta.guest_id) {
      return {
        kind: 'end-untracked',
        call_id: String(call.call_id || ''),
        call_kind: String(meta.kind || (isInboundCall(call) ? 'inbound' : 'guest')),
        from_number: String(call.from_number || ''),
        reason: String(call.disconnection_reason || ''),
        cost_cents: costOf(call),
      };
    }
    const base = Number(meta.tries) || 0;
    const callId = String(call.call_id || '');
    const reason = String(call.disconnection_reason || '');
    if (reason === 'voicemail_reached') {
      /* hung up on voicemail — deliberately NOT counted as a try */
      return { kind: 'skip', why: 'voicemail', call_id: callId, guest_id: String(meta.guest_id), cost_cents: costOf(call) };
    }
    /* 08/11: the call never reached the guest's phone — the carrier refused it
       (telephony_provider_permission_denied: 37 of 94 calls on 04/11, Shilat) or
       Retell/telephony errored. Counting it as "dialed, no clear result" used the
       guest's only try without a single ring. NOT a try: the guest stays queued. */
    if (/^telephony_provider_|^error_|concurrency/.test(reason)) {
      return { kind: 'skip', why: 'not-connected:' + reason, call_id: callId, guest_id: String(meta.guest_id), cost_cents: costOf(call) };
    }
    if (reason === 'dial_no_answer' || reason === 'dial_busy' || reason === 'dial_failed') {
      /* a ring-back they did not pick up is not one of THEIR tries, and must
         not push "נדרשת שיחה" onto a guest who may already have answered —
         the callback queue owns the retry (review finding #11) */
      if (isInbound(meta)) {
        return { kind: 'skip', why: 'inbound-no-answer', call_id: callId, guest_id: String(meta.guest_id), cost_cents: costOf(call) };
      }
      const result = callOutcome('לא ענה', base);
      return { kind: 'end', call_id: callId, guest_id: String(meta.guest_id), result, cost_cents: costOf(call) };
    }
    /* the call was answered. If the tool already recorded an outcome the
       handler will downgrade this to cost-only; otherwise the dial still
       consumed an attempt — write it, or the guest loops forever. An inbound
       call is exempt for the same reason as above: they rang us. */
    /* An inbound/callback call with no recorded outcome writes nothing: the
       metadata carries no RSVP, so "נדרשת שיחה" here re-queued guests who had
       already confirmed on WhatsApp, and burned nothing else. A short or
       failed inbound still gets its ring-back through inboundCallVerdict
       (review finding #11). */
    if (isInbound(meta)) {
      return { kind: 'skip', why: 'inbound-no-outcome', call_id: callId, guest_id: String(meta.guest_id), cost_cents: costOf(call) };
    }
    const tries = base + 1;
    /* The mid-call tool is the primary record; Retell's post-call analysis
       (custom_analysis_data.outcome, same enum) is the backup when the tool
       never reached us (13/10: a week of refused webhooks). 'לא ברור' stays
       a no-outcome; 'לא ענה' from the analysis means they picked up and said
       nothing usable, which is the same thing. */
    const cad = (call.call_analysis && call.call_analysis.custom_analysis_data) || {};
    const ao = String(cad.outcome || '').trim();
    /* 25/11 Richard (נאוה בן ארצי: an 8-second call in which she said nothing, and the analysis wrote "מגיע"): the
       analysis is a model's summary. Its answer is written only when the guest's own words in the transcript say the
       same; the headcount is the number the guest said, never the summary's. Otherwise the call stays "ללא תוצאה
       ברורה" and goes to a person. A call that carries no transcript at all cannot be checked and is taken as before. */
    const sup = analysisSupported(call.transcript, ao, call.start_timestamp && call.end_timestamp ? call.end_timestamp - call.start_timestamp : NaN);
    let unsupported = '';
    if (ao && ao !== 'לא ברור' && ao !== 'לא ענה') {
      const cap = Number(meta.max_tries) || 3;
      const r = sup.ok ? callOutcome(ao, base, cap) : null;
      if (!sup.ok) unsupported = ao;
      if (r) {
        r.tries = tries;
        if (r.call_status === 'נדרשת שיחה' && r.tries >= cap) r.call_status = '';
        const ps = sup.checked ? Number(sup.party) : Number(cad.party_size);
        return { kind: 'end', call_id: callId, guest_id: String(meta.guest_id), result: r, party_size: ps > 0 ? ps : undefined, cost_cents: costOf(call), from_analysis: true };
      }
    }
    return {
      ...(unsupported ? { unsupported } : {}),
      kind: 'end-no-outcome', call_id: callId, guest_id: String(meta.guest_id),
      result: {
        rsvp: '__keep__', call_status: tries >= (Number(meta.max_tries) || 3) ? '' : 'נדרשת שיחה',
        answer: 'שיחה ללא תוצאה ברורה', tries,
      },
      cost_cents: costOf(call),
    };
  }
  return null;
}

/* Do the guest's own words in the transcript carry the answer a summary claims?
   → { ok, checked, party? }. checked:false = there was no transcript to read. */
const A_NUM = { 'אחד': 1, 'אחת': 1, 'שניים': 2, 'שתיים': 2, 'שני': 2, 'שתי': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8, 'תשע': 9, 'תשעה': 9, 'עשר': 10, 'עשרה': 10 };
const A_YES = new Set(['כן', 'מגיע', 'מגיעה', 'מגיעים', 'מגיעות', 'נגיע', 'אגיע', 'בטח', 'ברור']);
export function analysisSupported(transcript, rsvp, durMs) {
  const t = String(transcript || '');
  if (!t.trim()) return { ok: true, checked: false };
  let agentBefore = '', sawNo = false, askedBeforeNo = false; const words = [];
  for (const l of t.split('\n')) {
    const u = /^\s*User:\s*(.*)$/.exec(l), a = /^\s*Agent:\s*(.*)$/.exec(l);
    if (a && !sawNo) agentBefore += ' ' + a[1];
    if (!u) continue;
    const w = u[1].replace(/\([^)]*\)/g, ' ').split(/\s+/).map(x => x.replace(/[^א-ת\d]/g, '')).filter(Boolean);
    if (!sawNo && w.includes('לא')) { sawNo = true; askedBeforeNo = /מגיע|תגיע|סגרתם/.test(agentBefore); }
    words.push(...w);
  }
  const nums = words.map(x => (/^\d{1,2}$/.test(x) ? Number(x) : A_NUM[x] || 0)).filter(Boolean);
  if (rsvp === 'מגיע') {
    const ok = words.some(x => A_YES.has(x)) && !words.includes('לא') && nums.length === 1;
    return ok ? { ok: true, checked: true, party: nums[0] } : { ok: false, checked: true };
  }
  if (rsvp === 'לא מגיע') {
    const said = /(^|\s)לא(\s|$)/.test(words.join(' '));
    return { ok: said && askedBeforeNo && Number(durMs) >= 8000 && !words.some(x => /^(עוד|עדיין|יודע|יודעת|יודעים|אולי|בטוח|בטוחה|עכשיו)$/.test(x)), checked: true };
  }
  if (rsvp === 'מתלבט') return { ok: words.length > 0, checked: true };
  return { ok: true, checked: true };
}

/* 'inbound' (they rang us) and 'callback' (we rang back a missed inbound)
   both mean the guest reached out; neither may burn one of their three tries. */
function isInbound(meta) {
  const k = String((meta && meta.kind) || '');
  return k === 'inbound' || k === 'callback';
}

function isInboundCall(call) {
  return String((call && (call.direction || call.call_type)) || '').includes('inbound');
}

/* Did an inbound call get properly answered, or does this number deserve a
   ring back? Pure, so the rule is readable and testable in one place.

   Two ways to miss a caller: Retell never got them to an agent at all
   (concurrency, an error, a failed dial), or they hung up during the ring —
   which shows up as a very short call with no recorded outcome. A call that
   reached the tool recorded an answer, so by definition it was not missed. */
export const INBOUND_MISS_MS = 12000;

export function inboundCallVerdict(body, opts = {}) {
  if (!body || body.event !== 'call_analyzed' || !body.call) return null;
  const call = body.call;
  const meta = call.metadata || {};
  const kind = String(meta.kind || '');
  const inbound = kind === 'inbound' || kind === 'callback' || (!kind && isInboundCall(call));
  if (!inbound) return null;

  /* Whose number belongs in the callback queue: the OTHER party's.
     On a call they placed that is from_number; on a ring-back WE placed it is
     to_number, and reading from_number there would queue our own line and set
     Shir dialling herself in a loop. */
  const weDialled = kind === 'callback' || kind === 'lead';
  const phone = normIl(meta.from || (weDialled ? call.to_number : call.from_number) || '');
  if (!phone) return null;
  const reason = String(call.disconnection_reason || '');
  const ms = call.start_timestamp && call.end_timestamp
    ? Math.max(0, call.end_timestamp - call.start_timestamp) : 0;

  let missed = false, why = '';
  if (/^error|concurrency|dial_failed|dial_busy|dial_no_answer/.test(reason)) {
    missed = true; why = reason;
  } else if (!opts.outcomeRecorded && ms < INBOUND_MISS_MS) {
    missed = true; why = 'short-' + Math.round(ms / 1000) + 's';
  }
  return {
    phone, kind: kind || 'inbound', missed, why, reason, duration_ms: ms,
    caller_kind: String(meta.caller_kind || ''),
    guest_id: String(meta.guest_id || ''),
    token: String(meta.token || ''),
  };
}

function costOf(call) {
  const c = call && call.call_cost;
  const cents = c && typeof c.combined_cost === 'number' ? c.combined_cost : 0;
  /* a single RSVP call is minutes, not hours — clamp garbage */
  return Math.max(0, Math.min(cents, 100000));
}

/* HMAC check for X-Retell-Signature (hex HMAC-SHA256 of the raw body,
   keyed with the API key). Re-verified against a real webhook on demo day. */
export async function verifyRetellSignature(rawBody, signature, apiKey, now = Date.now()) {
  if (!signature || !apiKey) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(apiKey),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hmac = async msg => [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)))]
    .map(b => b.toString(16).padStart(2, '0')).join('');
  const same = (x, y) => {
    if (x.length !== y.length) return false;
    let diff = 0;
    for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
    return diff === 0;
  };
  /* Retell's current header is "v=<ms timestamp>,d=<hex>", the digest taken
     over body + timestamp. The old check compared the whole header to an
     HMAC of the body alone, so every webhook got a 403 and no call result
     (12/10: 15 unanswered calls, tries still 0) ever reached the sheet. */
  const m = /^v=(\d+),d=([0-9a-f]+)$/i.exec(String(signature).trim());
  if (m) {
    if (Math.abs(now - Number(m[1])) > 5 * 60 * 1000) return false;
    return same(await hmac(rawBody + m[1]), m[2].toLowerCase());
  }
  const given = String(signature).replace(/^v=|^sha256=/, '').toLowerCase();
  return same(await hmac(rawBody), given);
}

/* 23/11 Richard (נתני חגי: invited alone, a garbled sentence was recorded as 15 coming; סימה מירב 19/11: 1 → 10):
   a headcount heard on a PHONE CALL that is far above the number invited is not written. The answer itself (מגיע)
   is kept, the count stays what it was, and the call is flagged for a human. WhatsApp answers are typed by the
   guest and are not touched by this. Allowed: up to invited + 3, or double the invitation, whichever is larger. */
export function callPartyLimit(invited) {
  const inv = Math.max(1, Math.floor(Number(invited) || 1));
  return Math.max(inv + 3, inv * 2);
}
export function safeCallParty(reported, invited) {
  const n = Number(reported);
  if (!(n > 0)) return { party: undefined, held: false };
  if (n > callPartyLimit(invited)) return { party: undefined, held: true, reported: n, limit: callPartyLimit(invited) };
  return { party: n, held: false };
}
/* the number invited, as it was sent to the agent with the call */
export function invitedFromCall(body) {
  const c = (body && body.call) || body || {};
  const v = (c.retell_llm_dynamic_variables || {}).party_size_invited;
  return Math.max(1, Math.floor(Number(v) || 1));
}
