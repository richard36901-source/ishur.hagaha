/* ============================================================================
   ishur.io · eventday.js · ONE message per guest on the event day (Richard 03/11)
   ----------------------------------------------------------------------------
   R1. The day-before reminder is never sent on the event day itself. If it
       did not go out the day before (cap, hold, window), it is dropped.
   R2. On the event day every guest gets exactly ONE message that carries
       everything that applies: address + navigation (always), the table
       number (event has seating and the guest has a table), the gift button
       (gift links on).
   R3. A guest the day-before never reached still gets just that one message.

   Templates (worker/templates/ishur_yom_combo_*.json, guests WABA, UTILITY):
     ishur_yom_combo_t   name, event, time, address, table   + nav button
     ishur_yom_combo_g   name, event, time, address          + nav + gift button
     ishur_yom_combo_tg  name, event, time, address, table   + nav + gift button
   Buttons are URL buttons on OUR domain with a dynamic suffix = the first 8
   characters of the token (same design as the *_matana gift button):
     index 0  https://go.ishur.io/nav/{{1}}   → 302 to the event's navigation
     index 1  https://go.ishur.io/gift/{{1}}  → the Bit / PayBox page

   Per-guest mark ed:<token>:<phone> (2 days): whichever event-day path sends
   first (the table stage of the engine or the event-day blast) sets it, and
   no other event-day path sends to that guest again that day.

   §1 pure (unit-tested) · §2 the resolver (I/O through deps)
   ========================================================================== */

export const COMBO = {
  t: 'ishur_yom_combo_t', g: 'ishur_yom_combo_g', tg: 'ishur_yom_combo_tg',
  /* 08/11 (Richard): every combination gets its own wording — nav only, and Bit-only / PayBox-only gift lines */
  n: 'ishur_yom_combo_n', gb: 'ishur_yom_combo_gb', gp: 'ishur_yom_combo_gp', tgb: 'ishur_yom_combo_tgb', tgp: 'ishur_yom_combo_tgp',
};
const NO_GIFT_BUTTON = new Set([COMBO.t, COMBO.n]);
const NO_TABLE_PARAM = new Set([COMBO.g, COMBO.gb, COMBO.gp, COMBO.n]);
export const COMBO_NAMES = Object.values(COMBO);
/* 15/12 (Richard, רומי: 39 guests got the event-day message twice): the event-day blast and the table stage both
   ran in the same minutes, each read "not sent yet" from KV before the other's claim landed (a KV read-then-write is
   not atomic), and both sent. One path owns each guest, so the two can never meet:
     a confirmed guest with a table            → the table stage
     everyone else, while a blast job exists   → the blast
     no blast job at all                       → the table stage (as before) */
export function eventDayOwner({ hasJob = false, table = '', confirmed = false } = {}) {
  if (String(table || '').trim() && confirmed) return 'table';
  return hasJob ? 'blast' : 'table';
}
export function edMarkKey(token, phone) { return `ed:${token}:${String(phone || '').replace(/\D/g, '')}`; }
export const ED_MARK_TTL = 2 * 86400;
export function navSlug(token) { return String(token || '').slice(0, 8); }
export function navPageUrl(token) { return 'https://go.ishur.io/nav/' + navSlug(token); }

/* R1: the day-before stage may run only BEFORE the event date. daysLeft = 1
   normally; >1 never happened (the window was 0..1). A Sunday event whose
   Friday/Saturday had no engine run loses its reminder — by decision. */
/* 04/12 Richard ("בשישי לשלוח אז, שיהיה קבוע"): the reminder of a SUNDAY event goes out on FRIDAY, because its day
   before is Shabbat. The wording for it says "ביום ראשון" instead of "מחר" (the ishur_rishon_* family). The switch is
   ON only while Meta has those templates approved (KV d2ready, refreshed by the daily engine, loaded per request by
   cfg.js withCfg → setFridayDayBefore). OFF = exactly as before: no reminder, the event-day message carries all. */
let FRIDAY = false;
export function setFridayDayBefore(on) { FRIDAY = !!on; }
export function fridayDayBeforeOn() { return FRIDAY; }
/* the ONE day the day-before reminder of an event may go out: D-1, or the Friday before a Sunday event when on */
export function dayBeforeSendDay(eventDate, { friday = FRIDAY } = {}) {
  const e = String(eventDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e)) return '';
  const back = n => new Date(Date.parse(e + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  return friday && new Date(e + 'T12:00:00Z').getUTCDay() === 0 ? back(2) : back(1);
}
/* is this the early (Friday) send of a Sunday event? */
export function dayBeforeEarly(today, eventDate, opts) {
  return !!today && today === dayBeforeSendDay(eventDate, opts) && Math.round((Date.parse(String(eventDate).slice(0, 10)) - Date.parse(today)) / 864e5) === 2;
}
export function dayBeforeAllowed(today, eventDate, opts) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) return false;
  return today === dayBeforeSendDay(eventDate, opts);
}
/* 22/12 (Richard, a client's request through the team): the day-before message of one event starts at a later hour.
   KV dbfrom:<token> = "HH:MM" Israel time; until then the engine leaves the event's day-before for a later tick.
   Anything that is not a valid HH:MM means no limit. */
export function dayBeforeNotYet(from, hm) {
  const f = String(from || '').trim(), h = String(hm || '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(f) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) return false;
  return h < f;
}
export function dayBeforeDropped(today, eventDate) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || '')) && String(today || '') >= eventDate;
}

/* which combos would carry what this guest needs, richest first.
   A table guest never falls to a no-table combo (that would drop the table number).
   gift = 'both' | 'bit' | 'paybox' — the wording names only the app(s) the host set;
   the generic "ביט או פייבוקס" twin is the fallback while a specific one waits at Meta.
   08/11: no table and no gift → the nav-only combo (before: nothing applied). */
export function comboCandidates({ hasTable, giftOn, gift = 'both' }) {
  const k = gift === 'bit' ? 'b' : gift === 'paybox' ? 'p' : '';
  if (hasTable && giftOn) return k ? [COMBO['tg' + k], COMBO.tg, COMBO.t] : [COMBO.tg, COMBO.t];
  if (hasTable) return [COMBO.t];
  if (giftOn) return k ? [COMBO['g' + k], COMBO.g, COMBO.n] : [COMBO.g, COMBO.n];
  return [COMBO.n];
}
/* which gift apps the host actually set: 'both' | 'bit' | 'paybox' | '' */
export function giftKindOf(gl, clean = x => String(x || '').trim()) {
  const b = !!(gl && clean(gl.bit)), p = !!(gl && clean(gl.paybox));
  return b && p ? 'both' : b ? 'bit' : p ? 'paybox' : '';
}

/* body params in template order; '' anywhere → not sendable (Meta 131008) */
export function comboParams(name, { guestName, eventName, time, address, table }) {
  const base = [guestName, eventName, time, address];
  return NO_TABLE_PARAM.has(name) ? base : [...base, table];
}
export function comboComponents(name, token) {
  const btn = (index) => ({ type: 'button', sub_type: 'url', index: String(index), parameters: [{ type: 'text', text: navSlug(token) }] });
  return NO_GIFT_BUTTON.has(name) ? [btn(0)] : [btn(0), btn(1)];
}

/* where the nav button lands: the client's validated nav link, then the
   event-day job's link, then a Waze search of the venue */
export function navTarget({ navlink = '', jobNav = '', venue = '' }, navLinkOk) {
  if (navlink && navLinkOk(navlink)) return navlink;
  if (jobNav && navLinkOk(jobNav)) return jobNav;
  const v = String(venue || '').trim();
  return v ? 'https://waze.com/ul?q=' + encodeURIComponent(v) + '&navigate=yes' : '';
}

/* ── §2 the resolver ─────────────────────────────────────────────────────
   eventDayMessageFor(env, ev, guest, deps, { job })
     ev    = the sheet event row; guest = { phone, name, table }
     deps  = { comboUsable(env,name), giftOn(env,token), guestEventName(ev,o), cleanParam }
   → { kind:'combo', template, params, components } — the one message to send
   → { kind:'legacy', why }  — no combo is approved (or a field is empty):
       the caller sends what it sent before 03/11, still under the ed: mark. */
export async function eventDayMessageFor(env, ev, guest, deps, { job = null } = {}) {
  const j = job || {};
  const clean = deps.cleanParam || (x => String(x || '').trim());
  const fields = {
    guestName: clean(String((guest && guest.name) || '').trim() || 'אורח יקר'),
    eventName: clean(deps.guestEventName(ev, { article: false })),
    time: clean(String(j.time || '').trim() || String(ev[36] || '').trim() || 'בשעות הערב'),
    address: clean(String(j.address || '').trim() || [String(ev[38] || '').trim(), String(ev[37] || '').trim()].filter(Boolean).join(', ')),
    table: clean(String((guest && guest.table) || '').trim()),
  };
  if (!fields.address) return { kind: 'legacy', why: 'no-address', hasTable: !!fields.table };
  return resolveFamily(env, 'day', ev, guest, deps, fields);
}
/* ══ 08/11 (Richard): ONE message per guest across TWO days ══════════════════
   D-1 is the preferred day. The day-before message carries the details plus
   whatever EXISTS on the client's board at that moment, nothing empty:
     · a nav button only when the client saved a Waze/Maps link (navlink:<token>)
     · the table line when the guest has a table
     · the gift line/button when gift links are on — Bit only / PayBox only /
       both, worded by what the host set
     · nothing of these → the standard reminder (ishur_yom_lifnei)
   What it carried is written to the day-before mark s5d:<token>:<phone> as
   JSON {nav, gift, table}. On the event day a guest gets ONE message only for
   what did not reach them on D-1 (eventDayNeeded): no D-1 at all, a table
   assigned/changed after it, gifts switched on after it, or a nav link that
   exists now but was not in the D-1 (e.g. the legacy mark '1'). Automatic —
   no hand-set job.
   Families (guests WABA, UTILITY), key = t? + (g|gb|gp)?:
     D-1   nav: ishur_lifnei_combo_<n|key>   plain: ishur_lifnei_plain_<key>, '' → ishur_yom_lifnei
     day   nav: ishur_yom_combo_<n|key>      plain: ishur_yom_plain_<s|key>
   params: [guest, event, (date on D-1), time, address, (table)]
   buttons: nav first (when nav), then gift (when gift) — both on our domain. */
const GIFT_KEYS = { both: 'g', bit: 'gb', paybox: 'gp' };
export function familyName(day, nav, key) {
  if (day === 'd1') return nav ? 'ishur_lifnei_combo_' + (key || 'n') : (key ? 'ishur_lifnei_plain_' + key : 'ishur_yom_lifnei');
  if (day === 'd2') return nav ? 'ishur_rishon_combo_' + (key || 'n') : 'ishur_rishon_plain_' + (key || 's');   /* 04/12: Friday, for a Sunday event */
  return nav ? 'ishur_yom_combo_' + (key || 'n') : 'ishur_yom_plain_' + (key || 's');
}
/* richest first; a table guest never loses the table; the generic gift wording only as fallback;
   with a nav link, the nav family first and the plain family as the last resort */
export function familyCandidates({ day, nav, hasTable, giftOn, gift = 'both' }) {
  const gk = GIFT_KEYS[gift] || 'g';
  let keys;
  if (hasTable && giftOn) keys = gk === 'g' ? ['tg', 't'] : ['t' + gk, 'tg', 't'];
  else if (hasTable) keys = ['t'];
  else if (giftOn) keys = gk === 'g' ? ['g', ''] : [gk, 'g', ''];
  else keys = [''];
  const fam = n => keys.map(k => familyName(day, n, k));
  return [...new Set(nav ? [...fam(true), ...fam(false)] : fam(false))];
}
const parseName = name => {
  const m = /^ishur_(lifnei|yom|rishon)_(combo|plain)_([a-z]+)$/.exec(String(name || ''));
  if (name === 'ishur_yom_lifnei') return { day: 'd1', nav: false, table: false, gift: false };
  if (!m) return null;
  const k = m[3];
  return { day: m[1] === 'yom' ? 'day' : 'd1', nav: m[2] === 'combo', table: k.startsWith('t'), gift: /g/.test(k) };
};
export function familyParams(name, f) {
  const p = parseName(name) || {};
  const base = p.day === 'd1' ? [f.guestName, f.eventName, f.date, f.time, f.address] : [f.guestName, f.eventName, f.time, f.address];
  return p.table ? [...base, f.table] : base;
}
export function familyComponents(name, token) {
  const p = parseName(name) || {};
  const btn = (index) => ({ type: 'button', sub_type: 'url', index: String(index), parameters: [{ type: 'text', text: navSlug(token) }] });
  const out = []; let i = 0;
  if (p.nav) out.push(btn(i++));
  if (p.gift) out.push(btn(i++));
  return out;
}
/* what a D-1 mark says reached the guest. '1' (legacy, before 08/11) = details only. */
export function carriedOf(mark) {
  if (!mark) return null;
  try { const j = JSON.parse(mark); if (j && typeof j === 'object') return { nav: !!j.nav, gift: !!j.gift, table: String(j.table || '') }; } catch {}
  return { nav: false, gift: false, table: '' };
}
export function carriedMark(name, { table = '' } = {}) {
  const p = parseName(name) || {};
  return JSON.stringify({ nav: !!p.nav, gift: !!p.gift, table: p.table ? String(table || '') : '', t: name });
}
/* does this guest still need an event-day message? only for what D-1 did not carry */
/* 25/11 Richard (a brit at 14:00 got "מחכים לראותכם היום" at 16:34, after a send hold was lifted): a message of the
   event day is never sent once the event has started. time = the event's reception time ("14:00"), now = "HH:MM" in
   Israel. An event with no time on record is not blocked. */
export function eventStarted(time, nowHm) {
  const a = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim()), b = /^(\d{1,2}):(\d{2})/.exec(String(nowHm || '').trim());
  if (!a || !b) return false;
  return Number(b[1]) * 60 + Number(b[2]) >= Number(a[1]) * 60 + Number(a[2]);
}
/* 25/11 Richard: the event-day message must REACH the guest at least two hours before the event. Whatever has not gone
   out by then (the first send, a cap-held guest, a retry of a failed send) is cancelled, never sent late.
   EVENT_DAY_CUTOFF_MIN is the one constant; time = the event's reception time ("19:30"), nowHm = "HH:MM" in Israel.
     · an event with no readable time is not cut (same as eventStarted)
     · an event before 02:00 (cutoff falls on the previous day) is cut for its whole day
     · a 10:00 event is cut from 08:00, i.e. before the 09:00 send window opens: nothing goes on the day */
export const EVENT_DAY_CUTOFF_MIN = 120;
export function eventDayCutoffAt(time, min = EVENT_DAY_CUTOFF_MIN) {
  const a = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim());
  if (!a) return null;
  return Number(a[1]) * 60 + Number(a[2]) - min;   /* minutes after midnight; may be negative */
}
export function pastEventDayCutoff(time, nowHm, min = EVENT_DAY_CUTOFF_MIN) {
  const cut = eventDayCutoffAt(time, min), b = /^(\d{1,2}):(\d{2})/.exec(String(nowHm || '').trim());
  if (cut == null || !b) return false;
  return Number(b[1]) * 60 + Number(b[2]) >= cut;
}
/* a hand-set event-day job whose event day is over: cancelled, never sent the next morning */
export function eventDayOver(eventDate, today) {
  const d = String(eventDate || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && /^\d{4}-\d{2}-\d{2}$/.test(String(today || '')) && d < today;
}
/* may a failed event-day send be reopened for a retry? not once the cutoff passed on the event day (or the day is over) */
export function eventDayRetryAllowed({ date = '', time = '' } = {}, today, nowHm, min = EVENT_DAY_CUTOFF_MIN) {
  if (eventDayOver(date, today)) return false;
  if (String(date || '').slice(0, 10) === today && pastEventDayCutoff(time, nowHm, min)) return false;
  return true;
}
export function eventDayNeeded({ dbMark, table = '', giftOn = false, navOn = false }) {
  const c = carriedOf(dbMark);
  if (!c) return true;
  if (navOn && !c.nav) return true;
  if (table && c.table !== String(table)) return true;
  if (giftOn && !c.gift) return true;
  return false;
}
async function resolveFamily(env, day, ev, guest, deps, fields) {
  const token = String((ev && ev[1]) || '').trim();
  const table = String((guest && guest.table) || '').trim();
  const giftOn = !!(await deps.giftOn(env, token));
  const gift = giftOn && deps.giftLinks ? (giftKindOf(await deps.giftLinks(env, token), deps.cleanLink) || 'both') : 'both';
  const nav = deps.navOn ? !!(await deps.navOn(env, token)) : true;
  /* 30/11 (Richard, Aviv Pitusi): an event with edextra:<token>.taxi gets the taxi-line twin of the event-day table message first */
  const extra = deps.edExtra ? (await deps.edExtra(env, token).catch(() => null)) || {} : {};
  let names = familyCandidates({ day, nav, hasTable: !!table, giftOn, gift });
  if (day === 'day' && extra.taxi) names = names.flatMap(n => n === 'ishur_yom_combo_t' ? ['ishur_yom_combo_tx', n] : [n]);
  for (const name of names) {
    if (!(await deps.comboUsable(env, name))) continue;
    return { kind: 'combo', template: name, params: familyParams(name, fields), components: familyComponents(name, token), mark: carriedMark(name, { table }), hasTable: !!table, giftOn, nav };
  }
  return { kind: 'legacy', why: 'combo-not-approved', hasTable: !!table, giftOn, nav };
}
/* the D-1 resolver */
export async function dayBeforeMessageFor(env, ev, guest, deps, { date = '', time = '', address = '', early = false } = {}) {
  const clean = deps.cleanParam || (x => String(x || '').trim());
  const fields = {
    guestName: clean(String((guest && guest.name) || '').trim() || 'אורח יקר'),
    eventName: clean(deps.guestEventName(ev, { article: false })),
    date: clean(date), time: clean(time || 'בשעות הערב'), address: clean(address), table: clean(String((guest && guest.table) || '').trim()),
  };
  if (!fields.address || !fields.date) return { kind: 'legacy', why: 'no-address' };
  return resolveFamily(env, early ? 'd2' : 'd1', ev, guest, deps, fields);   /* early: the "ביום ראשון" wording; a 'legacy' answer must NOT be sent (it says "מחר") */
}

/* 25/11 Richard: an invitation Meta refused (per-user marketing cap, experiment…) is tried again the next day,
   "רק אם זה לא יום לפני או אותו יום" — from the day before the event the day-before and event-day messages take over.
   An event without a readable date is retried as before. */
/* may the daily retry start? not when it ran today ('1'), and not while another tick scans (a 'run:<ms>' mark younger than 20 minutes) */
export function autoretryDue(mark, now) {
  if (!mark) return true;
  const m = /^run:(\d+)$/.exec(String(mark)); return !!m && now - Number(m[1]) > 20 * 60e3;
}
export function retryDayAllowed(eventDate, today) {
  const d = String(eventDate || '').slice(0, 10), t = String(today || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return true;
  const tomorrow = new Date(Date.parse(t + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  return d > tomorrow;
}

/* ── 29/11 Richard: the address reminder's day, chosen on the client card ("מצב האירוע") ────────────────────────
   What the engine really does without a choice: the ONE D-1 message (ishur_lifnei_* / ishur_yom_lifnei: date, time,
   address, nav, table, gift) the day before, and on the event day only what D-1 did not carry (ishur_yom_combo_*).
   The D-1 wording says "מחר" and the event-day wording says "היום", and no approved address template says neither,
   so the only two days that can be sent truthfully are the day before and the event day itself. KV addrdate:<token>.
     · the event day → the D-1 stage is skipped; the event-day message carries everything (eventDayNeeded, no s5d mark)
     · the day before (or nothing, or a day that no longer fits a moved event) → as always
   Never on Shabbat (Friday 14:00 → Sunday 06:00, shabbatHold) or a no-contact day. */
const ISO_D = /^\d{4}-\d{2}-\d{2}$/;
const addDay = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export function addrOnEventDay(addrDate, eventDate) {
  const a = String(addrDate || '').slice(0, 10), e = String(eventDate || '').slice(0, 10);
  return ISO_D.test(a) && ISO_D.test(e) && a === e;
}
/* '' = the date may be stored; otherwise the reason. hm = 'HH:MM' now (Israel). */
export function addrDayCheck({ date, eventDate, today, hm = '00:00', noContact = () => false }) {
  const d = String(date || '').slice(0, 10), e = String(eventDate || '').slice(0, 10);
  if (!ISO_D.test(d) || !ISO_D.test(e)) return 'bad-date';
  if (d < today) return 'date-in-past';
  if (d > e) return 'after-event';
  if (d !== e && d !== addDay(e, -1)) return 'only-day-before-or-event-day';
  const wd = new Date(d + 'T12:00:00Z').getUTCDay();
  if (wd === 6) return 'shabbat';
  if (wd === 5 && d === today && String(hm) >= '14:00') return 'shabbat';
  if (noContact(d)) return 'no-contact-day';
  if (d === today && String(hm) >= '19:00') return 'too-late-today';
  return '';
}
export const ADDR_DAY_HE = {
  'bad-date': 'תאריך לא תקין', 'date-in-past': 'התאריך כבר עבר', 'after-event': 'אחרי האירוע',
  'only-day-before-or-event-day': 'אפשר רק יום לפני האירוע או ביום האירוע (ההודעה אומרת "מחר" או "היום")',
  shabbat: 'לא שולחים בשבת (שישי מ-14:00 עד ראשון 06:00)', 'no-contact-day': 'זה יום חג, לא שולחים הודעות',
  'too-late-today': 'מאוחר מדי להיום', 'no-eventday-template': 'נוסח יום האירוע עוד לא אושר במטא, נשארים עם יום לפני',
};
/* the day the address reminder really goes out: the event day when chosen (or when the day before is Shabbat), else the day before */
export function addrDayOf(addrDate, eventDate) {
  const e = String(eventDate || '').slice(0, 10);
  if (!ISO_D.test(e)) return e;
  if (addrOnEventDay(addrDate, e)) return e;
  const d1 = addDay(e, -1);
  if (new Date(d1 + 'T12:00:00Z').getUTCDay() !== 6) return d1;
  return FRIDAY ? addDay(e, -2) : e;   /* 04/12: a Sunday event → Friday while the "ביום ראשון" wording is approved */
}
