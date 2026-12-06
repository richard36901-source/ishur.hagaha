/* ============================================================================
   ishur.io · app-code-reply.js · 06/12/2026
   ----------------------------------------------------------------------------
   The client app has a button for a client who has no sign-in code. It opens
   WhatsApp to Noa's number (4499) with one fixed sentence (TRIGGER_TEXT). This
   file answers that sentence, and only that sentence, without a person:

     · the sender's own WhatsApp number is the only identity. A phone or an
       event named inside the text is never used;
     · one current event on that number  → the sign-in code, to that number;
     · two or more                       → a short list (name + date), and the
       next message from the SAME number that picks one gets the code;
     · the number has no current event   → the site link, once a day;
     · anything else (extra words after the sentence, a reply that picks
       nothing, the sheet could not be read, a limit was reached)
                                         → one neutral line + a Slack line.

   "The code" is the client's fixed 4-digit PIN (account.js pinFor): it is per
   phone, typed in the app together with the phone number. It is derived, never
   stored hashed, so it can be shown. It is the same for every event of a phone.

   It runs before the "Noa is off" gate of the webhook (like tried-reach.js): it is
   the fixed answer to a button, not Noa's AI. A blocked number and a chat a person
   took over (human: / aioff:) are left alone.
   Switch: cfg app_code_reply (cfg.js), default OFF. With it off this file
   returns { handled:false } before it reads or writes anything else.
   Limits: CODES_PER_PHONE_DAY code replies per phone per day, CODES_PER_EVENT_HOUR
   per event per hour, REPLIES_PER_PHONE_DAY replies of any kind per phone per day.
   Each counter is ONE JSON value under its own key (never a key count).
   The code is never written to Slack or to the journal by this file.
   ========================================================================== */
import { isoDay } from './account.js';

export const TRIGGER_TEXT = 'שלום, אני כבר לקוח/ה ואין לי קוד לאפליקציה';
export const SITE_URL = 'https://ishur.io';
export const PEND_PREFIX = 'acrpend:';      /* acrpend:<phone> = { list:[{token,name,date}], at }  · TTL PEND_TTL */
export const DAY_PREFIX = 'acrday:';        /* acrday:<phone>  = { day, codes, replies, site, over } · one JSON value */
export const HOUR_PREFIX = 'acrhour:';      /* acrhour:<token> = { hour, n }                        · one JSON value */
export const PEND_TTL = 600;
export const CODES_PER_PHONE_DAY = 3;
export const CODES_PER_EVENT_HOUR = 10;
export const REPLIES_PER_PHONE_DAY = 8;
/* an event whose date passed more than this many days ago is not "current" (gifts.js closes at the same 7 days) */
export const PAST_GRACE_DAYS = 7;
export const LIST_MAX = 9;

/* every text a client can receive from this file */
export const TEXTS = {
  code: pin => `היי 🙂 קוד הכניסה שלכם לאפליקציה של ishur: ${pin}\nמקלידים אותו במסך הכניסה של האפליקציה, יחד עם מספר הטלפון הזה.`,
  choose: lines => `היי 🙂 יש כמה אירועים על המספר הזה:\n${lines.join('\n')}\nלאיזה אירוע צריך את הקוד? אפשר לענות במספר מהרשימה.`,
  notClient: `היי 🙂 הזמנה חדשה עושים כאן: ${SITE_URL}\nנשמח לעזור בכל שאלה.`,
  team: 'תודה על ההודעה 🙏 מישהו מהצוות יחזור אליכם בהקדם.',
};

/* ── the switch ──────────────────────────────────────────────────────────── */
/* The WhatsApp webhook does not pass through cfg.js withCfg, so the stored value is read here directly. */
export async function acrEnabled(env) {
  const v = env && env.__cfg && env.__cfg.app_code_reply;
  if (v !== undefined) return v === 'on';
  try {
    const raw = env && env.RATE ? await env.RATE.get('cfg:app_code_reply') : null;
    const r = raw ? JSON.parse(raw) : null;
    if (r && r.value !== undefined) return r.value === 'on';
  } catch {}
  return String((env && env.APP_CODE_REPLY) || '') === 'on';
}

/* ── the trigger ─────────────────────────────────────────────────────────── */
/* letters and digits only, one space between words; "לקוח/ה" and "לקוחה" read as "לקוח" */
export function norm(s) {
  return String(s == null ? '' : s).normalize('NFKC')
    .replace(/[֑-ׇ]/g, '')
    .replace(/לקוח\s*[\/\\]\s*ה(?![א-ת])/g, 'לקוח')
    .replace(/[^א-תa-zA-Z0-9]+/g, ' ')
    .replace(/(^| )לקוחה(?= |$)/g, '$1לקוח')
    .trim().replace(/ +/g, ' ').toLowerCase();
}
const CANON = norm(TRIGGER_TEXT);
/* 'exact' = the sentence and nothing else · 'extra' = the sentence plus other words (never a code) · '' = not ours */
export function triggerKind(text) {
  const n = norm(text);
  if (!n) return '';
  if (n === CANON) return 'exact';
  return (' ' + n + ' ').includes(' ' + CANON + ' ') ? 'extra' : '';
}

/* ── which events count ──────────────────────────────────────────────────── */
function dayDiff(a, b) { return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5); }
/* an unreadable date is kept: a client is not turned away because of a cell we could not read */
export function isCurrent(eventDate, today) {
  const d = isoDay(eventDate);
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) return true;
  return dayDiff(today, d) <= PAST_GRACE_DAYS;
}
export function heDate(eventDate) { const d = isoDay(eventDate); return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : ''; }
function listOf(evs) {
  return evs.slice(0, LIST_MAX).map(e => ({ token: String(e.token || ''), name: String(e.event_name || e.occasion || 'אירוע').replace(/\s+/g, ' ').trim().slice(0, 60), date: heDate(e.event_date) }));
}
export function listLines(list) { return list.map((e, i) => `${i + 1}. ${e.name}${e.date ? ' · ' + e.date : ''}`); }

/* the reply to the list: a bare number from the list, or exactly one event's name. Anything else picks nothing. */
export function pickFrom(list, text) {
  const n = norm(text);
  if (!n) return null;
  if (/^\d{1,2}$/.test(n)) { const i = Number(n); return i >= 1 && i <= list.length ? list[i - 1] : null; }
  const hits = list.filter(e => norm(e.name) === n);
  return hits.length === 1 ? hits[0] : null;
}

/* ── helpers ─────────────────────────────────────────────────────────────── */
export const maskPhone = p => '***' + String(p || '').replace(/\D/g, '').slice(-4);
const local = p => String(p || '').replace(/^972/, '0').replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');
const slackSafe = t => String(t || '').replace(/[<>*_`|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
async function kvJson(env, k) { try { return JSON.parse(await env.RATE.get(k)) || null; } catch { return null; } }
function ilHourKey(now) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
  const g = t => (f.find(x => x.type === t) || {}).value || '';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}`;
}
function fill(d = {}) {
  return { send: d.send || (async () => ({ ok: false })), slack: d.slack || (async () => {}), log: d.log || (async () => {}),
    events: d.events || (async () => null), pin: d.pin || (async () => ''), silenced: d.silenced || (async () => false), linked: d.linked || (async () => false), now: d.now || Date.now, today: d.today || (() => ilHourKey(Date.now()).slice(0, 10)) };
}

/* ── one inbound text on 4499 ────────────────────────────────────────────────
   ctx: { phone (the WhatsApp "from", normalised), text (the raw body) }
   deps: { send(phone,text)→{ok}, slack(text,opts), log(obj), events(phone)→rows|null, pin(phone)→'1234', silenced(phone)→bool, now(), today() }
   → { handled, action } · handled:true = nothing else may answer this message (the sales flow included). Never throws. */
export async function appCodeInbound(env, ctx, depsIn) {
  if (!env || !env.RATE) return { handled: false, why: 'no-kv' };
  if (!(await acrEnabled(env))) return { handled: false, why: 'off' };
  const phone = String((ctx && ctx.phone) || ''), text = String((ctx && ctx.text) || '');
  if (!/^972\d{8,9}$/.test(phone) || !text.trim()) return { handled: false, why: 'empty' };
  const kind = triggerKind(text);
  let pend = null;
  if (kind !== 'exact') pend = await kvJson(env, PEND_PREFIX + phone);
  if (!kind && !pend) return { handled: false, why: 'not-ours' };
  /* a blocked number, or a person already in this chat (human: / aioff:): nothing automatic leaves, the message flows on as today */
  const d0 = fill(depsIn);
  if (await d0.silenced(phone).catch(() => true)) return { handled: false, why: 'silenced' };
  try { return await run(env, phone, text, kind, pend, fill(depsIn)); }
  catch { return { handled: true, action: 'failed' }; }
}

async function run(env, phone, text, kind, pend, deps) {
  const now = deps.now(), today = deps.today();
  const dayKey = DAY_PREFIX + phone;
  let day = await kvJson(env, dayKey);
  if (!day || day.day !== today) day = { day: today, codes: 0, replies: 0, site: 0, over: 0 };
  const saveDay = () => env.RATE.put(dayKey, JSON.stringify(day), { expirationTtl: 2 * 86400 }).catch(() => {});
  /* one reply, counted. Past REPLIES_PER_PHONE_DAY nothing more leaves to this phone today. */
  const reply = async (body) => {
    if (day.replies >= REPLIES_PER_PHONE_DAY) return { ok: false, capped: true };
    const r = await deps.send(phone, body).catch(() => null);
    if (r && r.ok) { day.replies += 1; await saveDay(); }
    return { ok: !!(r && r.ok) };
  };
  const team = async (why, { slack = true } = {}) => {
    await env.RATE.delete(PEND_PREFIX + phone).catch(() => {});
    const r = await reply(TEXTS.team);
    if (slack && !r.capped) await deps.slack(`🔑 *קוד לאפליקציה · צריך אדם* · ${local(phone)} · ${why} · כתב/ה: ${slackSafe(text)} · https://ishur.io/inbox.html`);
    await deps.log({ area: 'אזור אישי', action: 'קוד לאפליקציה: לא נשלח קוד, הועבר לצוות', ok: true, review: true, phone: maskPhone(phone), detail: why });
    return { handled: true, action: 'team', why, sent: r.ok };
  };

  if (kind === 'extra') return team('ההודעה כוללת טקסט נוסף מעבר למשפט מהאפליקציה');

  /* the code for one event, inside the limits */
  const sendCode = async (ev) => {
    const tok8 = String(ev.token || '').slice(0, 8);
    if (day.codes >= CODES_PER_PHONE_DAY) {
      const first = !day.over; day.over = 1; await saveDay();
      return first ? team('יותר מ-' + CODES_PER_PHONE_DAY + ' בקשות קוד היום מאותו מספר') : { handled: true, action: 'limit-phone' };
    }
    const hk = HOUR_PREFIX + ev.token, hour = ilHourKey(now);
    let h = await kvJson(env, hk);
    if (!h || h.hour !== hour) h = { hour, n: 0 };
    if (h.n >= CODES_PER_EVENT_HOUR) return team('יותר מ-' + CODES_PER_EVENT_HOUR + ' קודים בשעה לאותו אירוע');
    if (await env.RATE.get('acctpinlock:' + phone).catch(() => null)) return team('הקוד הקבוע של המספר נעול אחרי ניסיונות שגויים');
    /* 06/12: an account linked to Apple/Google is refused the PIN in the app (use-identity), so a person handles it */
    if (deps.linked && await deps.linked(phone).catch(() => false)) return team('החשבון מחובר ל-Apple או ל-Google, הקוד הקבוע לא יעבוד לו באפליקציה');
    const pin = String(await deps.pin(phone).catch(() => '') || '');
    if (!/^\d{4}$/.test(pin)) return team('לא נמצא קוד למספר');
    await env.RATE.delete(PEND_PREFIX + phone).catch(() => {});
    const r = await reply(TEXTS.code(pin));
    if (r.ok) {
      day.codes += 1; await saveDay();
      h.n += 1; await env.RATE.put(hk, JSON.stringify(h), { expirationTtl: 2 * 3600 }).catch(() => {});
    }
    await deps.log({ area: 'אזור אישי', action: r.ok ? 'קוד לאפליקציה נשלח בוואטסאפ (בקשה מהאפליקציה)' : 'קוד לאפליקציה לא נשלח', ok: r.ok, review: !r.ok, phone: maskPhone(phone), token: tok8 });
    return { handled: true, action: r.ok ? 'code' : 'send-failed', token: tok8 };
  };

  /* the answer to the list we sent to this same phone */
  if (kind !== 'exact' && pend) {
    const list = Array.isArray(pend.list) ? pend.list : [];
    const ev = pickFrom(list, text);
    if (!ev) return team('התשובה לרשימת האירועים לא בחרה אירוע');
    /* the list is ten minutes old at most; the phone must still own the event it picked */
    const rows = await deps.events(phone).catch(() => null);
    if (!Array.isArray(rows)) return team('הגיליון לא נקרא');
    const still = rows.find(e => e.token === ev.token && isCurrent(e.event_date, today));
    if (!still) return team('האירוע שנבחר כבר לא רשום על המספר');
    return sendCode(still);
  }

  /* the sentence itself */
  const rows = await deps.events(phone).catch(() => null);
  if (!Array.isArray(rows)) return team('הגיליון לא נקרא');
  const cur = rows.filter(e => e && e.token && isCurrent(e.event_date, today));
  if (!cur.length) {
    await env.RATE.delete(PEND_PREFIX + phone).catch(() => {});
    if (day.site) return { handled: true, action: 'not-client-repeat' };
    const r = await reply(TEXTS.notClient);
    if (r.ok) { day.site = 1; await saveDay(); }
    await deps.log({ area: 'אזור אישי', action: 'קוד לאפליקציה: המספר לא רשום כלקוח, נשלח קישור לאתר', ok: true, phone: maskPhone(phone) });
    return { handled: true, action: 'not-client', sent: r.ok };
  }
  if (cur.length === 1) return sendCode(cur[0]);
  const list = listOf(cur);
  await env.RATE.put(PEND_PREFIX + phone, JSON.stringify({ list, at: now }), { expirationTtl: PEND_TTL });
  const r = await reply(TEXTS.choose(listLines(list)));
  if (!r.ok) await env.RATE.delete(PEND_PREFIX + phone).catch(() => {});
  return { handled: true, action: 'choose', n: list.length, sent: r.ok };
}
