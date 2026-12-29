/* ============================================================================
   ishur.io · board-send.js · the "+" of the send board: one added send, for a chosen day (29/12/2026)
   ----------------------------------------------------------------------------
   Richard 29/12: "תוסיף לי אפשרות בלוח שליחות של פלוס להוספת שליחה ליום מסוים": which event, which message
   (one the event already has, or a free text that goes to Meta for approval by itself), and who gets it
   (everyone, only those whose message failed, a selection, one guest).

   One record per added send: boardsend:<id> = { id, token, name (event), kind, rule, ids, day, last, state, text, tmpl,
     tmpl_id, meta, meta_reason, est, total, items[], sent_n, failed_n, skipped_n, reopened_n, wait, why_he, by, at, … }
   Index: boardsend:index = [id…] (never a KV list: lists lag). Per guest: bsm:<id>:<phone>, written BEFORE the send.

   kind    what leaves                                             through (nothing here builds a WhatsApp message)
   invite  the event's invitation, as "send it again" sends it     deps.resendInvitation (index.js resendInvitation)
   confirmed  the reminder without buttons, only to who is מגיע     deps.sendConfirmed    (index.js sendConfirmedReminder)
   custom  a free text, its own UTILITY template ishur_b_<tok8>_<n> deps.sendTemplate, no variables (like clarify.js)
   invite + "only who failed" does not send at all: on its day it reopens the refused guests exactly as "retry-failed"
   does (admin-actions.js planRetry + applyRetry) and the wave engine sends them the message that failed.

   state: scheduled → sending → done · waiting (the text is at Meta) → scheduled → … · rejected · cancelled · missed
   A send leaves only when ALL of these hold, read again on every pacer tick:
     switch board_add is on · sending is not paused and it is not a no-contact day (runPacer returns before this step) ·
     its day has come and its last day has not passed · a custom text is APPROVED at Meta · the event exists, is not
     cancelled, not over, not on hold / stopped (admin-actions.js eventGate) · still before the event's day (an
     invitation: not on the day before either, eventday.js retryDayAllowed) · the send window is open, before 19:00 ·
     room in the daily capacity. Per guest: not blocked / opted out, not a wrong number, not a dead number on any wave,
     did not answer "לא מגיע", and no other event wrote to this phone today (gday:).
   A custom text can be scheduled from tomorrow only. The server enforces it, whatever the screen sent.

   Routes: POST /api/board-send {admin_key, action}
     events | event {tok8} | preview {…} | create {…} | cancel {id} | list
   Who: the owner or the manager (crew.js accessOf().lead), the same people who may press "retry-failed".
   deps: boardSendDeps() in index.js. Nothing here talks to Meta or WhatsApp by itself.
   ========================================================================== */
import { FOOTER, cleanText } from './clarify.js';
import { eventOf, eventGate, planRetry, applyRetry, whoOf } from './admin-actions.js';
import { retryDayAllowed } from './eventday.js';
import { isOff } from './ops-run.js';

export const INDEX_KEY = 'boardsend:index';
export const SWITCH = 'board_add';
export const TAG = id => 'bs-' + id;                 /* the wave tag on the audit rows: no colon (the failure keys are split on it) */
export const TMPL_NAME = (token, n) => `ishur_b_${String(token).slice(0, 8)}_${n}`;
export const KIND_HE = { invite: 'ההזמנה', confirmed: 'תזכורת למי שאישר הגעה', custom: 'הודעה בנוסח חדש' };
export const KIND_SHORT = { invite: 'הזמנה', confirmed: 'תזכורת', custom: 'הודעה חדשה' };
export const RULE_HE = { all: 'כל האורחים', failed: 'רק מי שההודעה אליו נכשלה', pick: 'אורחים שאבחר', one: 'אורח אחד' };
export const STATE_HE = { scheduled: 'מתוזמן', waiting: 'ממתין לאישור', sending: 'בתהליך', done: 'בוצע', rejected: 'לא אושר', cancelled: 'בוטל', missed: 'לא יצא' };
export const META_HE = { PENDING: 'ממתין לאישור', APPROVED: 'מאושר', REJECTED: 'לא אושר' };
export const WAIT_HE = { template: 'ממתין לאישור הנוסח במטא', day: '', hold: 'האירוע עצור. יוצא כשמשחררים אותו', window: 'מחכה לחלון השליחה', cap: 'מחכה למקום במכסה היומית', list: 'רשימת האורחים לא נטענה, מנסה שוב', off: 'הוספת שליחות כבויה במסך האוטומציות' };
export const WHY_HE = {
  'not-allowed': 'הפעולה הזו פתוחה לבעלים ולמנהל בלבד', off: 'הוספת שליחות כבויה במסך האוטומציות',
  'bad-event': 'צריך לבחור אירוע', 'not-found': 'האירוע לא נמצא', 'event-passed': 'האירוע כבר עבר', 'event-cancelled': 'האירוע מבוטל',
  'event-stopped': 'האירוע עצור. משחררים אותו קודם', 'no-list': 'רשימת האורחים לא נטענה, נסו שוב בעוד דקה',
  'bad-kind': 'צריך לבחור הודעה', 'bad-rule': 'צריך לבחור למי', 'bad-date': 'צריך לבחור יום', 'date-in-past': 'אי אפשר יום שעבר',
  'custom-from-tomorrow': 'הודעה בנוסח חדש צריכה אישור של מטא, ולכן אפשר לתזמן אותה ממחר', 'too-late-today': 'היום כבר אחרי 19:00, בחרו יום אחר',
  shabbat: 'בשבת לא שולחים, בחרו יום אחר', 'no-contact-day': 'ביום הזה לא שולחים (חג או יום זיכרון)', 'too-far': 'אפשר לתזמן עד 60 יום קדימה',
  'too-close': 'מיום לפני האירוע כבר לא שולחים שוב הזמנה', 'event-day': 'ביום האירוע יוצאת רק הודעת יום האירוע. בחרו יום לפני',
  'text-too-short': 'ההודעה קצרה מדי (לפחות 20 תווים)', 'text-too-long': 'ההודעה ארוכה מדי (עד 900 תווים)', 'no-placeholders': 'בלי סוגריים מסולסלים בהודעה',
  'foreign-link': 'אפשר לשים בהודעה רק קישור של האירוע הזה ב-ishur.io', 'meta-submit': 'מטא לא קיבלה את הנוסח. נסו לנסח אחרת',
  nobody: 'אין למי לשלוח', 'no-guest': 'צריך לבחור אורח', 'too-many': 'יותר מדי אורחים בבחירה', 'bad-id': 'השליחה לא נמצאה',
  'already-going': 'השליחה כבר התחילה, אי אפשר לבטל אותה',
};
const TTL = { expirationTtl: 120 * 86400 }, MARK_TTL = { expirationTtl: 30 * 86400 };
const TOKEN_RE = /^[0-9a-f-]{36}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NO = 'לא מגיע', OPEN = new Set(['scheduled', 'waiting', 'sending']);
const DOW_SHORT = ["א'", "ב'", "ג'", "ד'", "ה'", "ו'", 'שבת'];
const jp = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const cell = (r, i) => String((r || [])[i] ?? '').trim();
export const addDays = (iso, n) => new Date(Date.parse(String(iso).slice(0, 10) + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dowOf = iso => new Date(iso + 'T12:00:00Z').getUTCDay();
const validDate = v => DATE_RE.test(String(v || '')) && !isNaN(Date.parse(v + 'T12:00:00Z')) && new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v;
export const dayHe = iso => (validDate(iso) ? `יום ${DOW_SHORT[dowOf(iso)]} ${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}` : '');
const kget = (env, k) => env.RATE.get(k).catch(() => null);

/* ── §1 pure ─────────────────────────────────────────────────────────────── */
/* the event's guests with a phone, one entry per phone (the first row wins, as clarify.js recipients) */
export function guestsOf(gRows, token, normPhone = p => String(p || '').replace(/\D/g, '')) {
  const out = [], seen = new Set();
  for (const g of gRows || []) {
    if (!g || cell(g, 28) !== token) continue;
    const phone = normPhone(cell(g, 4));
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    out.push({ phone, gid: cell(g, 2), name: cell(g, 3), rsvp: cell(g, 15) });
  }
  return out;
}
/* who may get an added send at all: a guest who said "לא מגיע" is out of every later message (the waves' own rule) */
export const eligible = list => (list || []).filter(g => g.rsvp !== NO);

/* the free text: what Meta accepts in a body, and no link except this event's own on ishur.io */
export function cleanBody(t) { return cleanText(String(t || '').replace(/\t/g, ' ').replace(/ {4,}/g, '   ')).slice(0, 1000); }
const LINK_RE = /(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|me|ly|link|app|site|info|biz|gl|co|il)\b[^\s]*/gi;
export function textError(text, token) {
  const t = cleanBody(text);
  if (t.length < 20) return 'text-too-short';
  if (t.length > 900) return 'text-too-long';
  if (/\{\{|\}\}/.test(t)) return 'no-placeholders';
  for (const raw of t.match(LINK_RE) || []) {
    const host = raw.replace(/^https?:\/\//i, '').split(/[/?#]/)[0].toLowerCase().replace(/[.,;:!)]+$/, '');
    if (!(host === 'ishur.io' || host.endsWith('.ishur.io'))) return 'foreign-link';
    const other = raw.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) || [];
    if (other.some(x => x.toLowerCase() !== String(token).toLowerCase())) return 'foreign-link';
  }
  return '';
}
/* the last day an added send may still leave: before the event's day (an invitation: two days before, the retry rule),
   and never more than three days after the day that was chosen (what a wave gets) */
export function lastDay(kind, evDate, day) {
  let last = addDays(day, 3);
  if (DATE_RE.test(String(evDate || ''))) { const lim = addDays(evDate, kind === 'invite' ? -2 : -1); if (lim < last) last = lim; }
  return last;
}
/* '' or why this day cannot be chosen (pure; the same answer for the screen and for the save) */
export function dayError({ kind, day, evDate, today, hm, noContact = () => false }) {
  if (!validDate(day)) return 'bad-date';
  if (day < today) return 'date-in-past';
  if (kind === 'custom' && day <= today) return 'custom-from-tomorrow';
  if (day === today && String(hm || '') >= '19:00') return 'too-late-today';
  if (day > addDays(today, 60)) return 'too-far';
  if (dowOf(day) === 6) return 'shabbat';
  if (noContact(day)) return 'no-contact-day';
  if (DATE_RE.test(String(evDate || ''))) {
    if (day >= evDate) return day === evDate ? 'event-day' : 'event-passed';
    if (kind === 'invite' && !retryDayAllowed(evDate, day)) return 'too-close';
  }
  return '';
}
export function whoHe(rule, n, oneName = '') {
  if (rule === 'one') return oneName || 'אורח אחד';
  if (rule === 'failed') return `${n} אורחים שנכשלו`;
  if (rule === 'pick') return `${n} אורחים שנבחרו`;
  return `${n} אורחים`;
}
export const summaryHe = ({ name, kind, rule, n, day, oneName }) => [name, KIND_SHORT[kind] || kind, whoHe(rule, n, oneName), dayHe(day)].filter(Boolean).join(' · ');

/* what the board and the screen see: never a phone, never the recipients' list */
export function publicJob(j) {
  if (!j) return null;
  const meta = j.kind === 'custom' ? String(j.meta || 'PENDING') : '';
  return { id: j.id, tok8: String(j.token || '').slice(0, 8), name: j.name || '', kind: j.kind, kind_he: KIND_HE[j.kind] || j.kind, kind_short: KIND_SHORT[j.kind] || j.kind,
    rule: j.rule, rule_he: RULE_HE[j.rule] || j.rule, who_he: whoHe(j.rule, j.total || j.est || 0, j.one_name || ''), day: j.day, last: j.last, state: j.state, state_he: STATE_HE[j.state] || j.state,
    meta, meta_he: meta ? META_HE[meta] || 'ממתין לאישור' : '', text: j.kind === 'custom' ? String(j.text || '') : '', tmpl: j.tmpl || '',
    est: j.est || 0, total: j.total || 0, sent_n: j.sent_n || 0, failed_n: j.failed_n || 0, skipped_n: j.skipped_n || 0, reopened_n: j.reopened_n || 0, reopen: !!j.reopen,
    wait: j.wait || '', wait_he: WAIT_HE[j.wait] || '', why_he: j.why_he || '', by: j.by || '', at: j.at || '', started_at: j.started_at || '', ended_at: j.ended_at || '',
    can_cancel: j.state === 'scheduled' || j.state === 'waiting', tag: TAG(j.id) };
}

/* ── §2 storage ──────────────────────────────────────────────────────────── */
export async function readJob(env, id) { return /^[a-z0-9]{6,20}$/.test(String(id || '')) ? jp(await kget(env, 'boardsend:' + id)) : null; }
async function writeJob(env, job) { await env.RATE.put('boardsend:' + job.id, JSON.stringify(job), TTL); }
export async function readIndex(env) { const v = jp(await kget(env, INDEX_KEY)); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; }
async function writeIndex(env, ids) { await env.RATE.put(INDEX_KEY, JSON.stringify(ids.slice(-400))); }
/* every added send still worth showing (the board's week / month): read by key, never by a list */
export async function listJobs(env) {
  if (!env || !env.RATE) return [];
  const ids = await readIndex(env), out = [];
  for (let i = 0; i < ids.length; i += 40) out.push(...(await Promise.all(ids.slice(i, i + 40).map(id => readJob(env, id)))).filter(Boolean));
  return out;
}
export async function listPublic(env) { return (await listJobs(env)).filter(j => j.state !== 'cancelled').map(publicJob); }

/* ── §3 who gets it (I/O through deps) ───────────────────────────────────── */
/* the failed, not dead, guests of one event: the one rule of undelivered.js, over this event's keys only */
async function failedOf(env, d, raw, token) {
  const all = ((await d.undelivered(env, raw, token)) || {})[token];
  const list = ((all && all.list) || []).filter(g => g && g.phone);
  const dead = new Set(list.filter(g => g.kind === 'dead').map(g => g.phone));
  return { phones: new Set(list.filter(g => g.kind !== 'dead' && !dead.has(g.phone)).map(g => g.phone)), dead: dead.size };
}
export async function resolveRecipients(env, d, raw, job) {
  const all = eligible(guestsOf((raw.guests && raw.guests.values) || [], job.token, d.normPhone));
  if (job.rule === 'all') return { list: all, dead: 0 };
  if (job.rule === 'failed') { const f = await failedOf(env, d, raw, job.token); return { list: all.filter(g => f.phones.has(g.phone)), dead: f.dead }; }
  const want = new Set((job.ids || []).map(String));
  return { list: all.filter(g => g.gid && want.has(g.gid)), dead: 0 };
}

/* ── §4 the routes ───────────────────────────────────────────────────────── */
async function tokenOf(raw, b) {
  const full = String(b.token || '').trim();
  if (TOKEN_RE.test(full)) return full;
  const t8 = String(b.tok8 || '').trim().slice(0, 8);
  if (!/^[0-9a-f]{8}$/.test(t8)) return '';
  return ((raw && raw.events && raw.events.values) || []).map(r => cell(r, 1)).find(t => t.slice(0, 8) === t8) || '';
}
/* everything a save needs, computed on the server from the list: → { error } | { ev, token, kind, rule, day, last, ids, n, text, oneName } */
export async function planJob(env, d, raw, b) {
  const now = d.now();
  const token = await tokenOf(raw, b);
  if (!token) return { error: 'bad-event' };
  const ev = eventOf(raw, token); if (ev) ev.token = token;
  const gate = await eventGate(env, ev, now.day); if (gate) return { error: gate };
  const kind = String(b.kind || ''); if (!KIND_HE[kind]) return { error: 'bad-kind' };
  const rule = String(b.rule || ''); if (!RULE_HE[rule]) return { error: 'bad-rule' };
  const day = String(b.day || '').slice(0, 10);
  const de = dayError({ kind, day, evDate: ev.date, today: now.day, hm: now.hm, noContact: d.noContact }); if (de) return { error: de };
  let text = '';
  if (kind === 'custom') { const te = textError(b.text, token); if (te) return { error: te }; text = cleanBody(b.text); }
  let ids = [];
  if (rule === 'pick' || rule === 'one') {
    ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(x => String(x || '').trim()).filter(Boolean))];
    if (!ids.length) return { error: 'no-guest' };
    if (rule === 'one' && ids.length !== 1) return { error: 'no-guest' };
    if (ids.length > 2000) return { error: 'too-many' };
  }
  const job = { token, kind, rule, ids };
  const r = await resolveRecipients(env, d, raw, job);
  if (!r.list.length) return { error: 'nobody', dead: r.dead };
  const oneName = rule === 'one' ? r.list[0].name : '';
  return { ev, token, kind, rule, day, last: lastDay(kind, ev.date, day), ids, n: r.list.length, dead: r.dead, text, oneName,
    summary: summaryHe({ name: ev.name, kind, rule, n: r.list.length, day, oneName }) };
}

export async function handleBoardSend(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const key = b.admin_key || (request.headers && request.headers.get && request.headers.get('x-admin-key')) || '';
  const acc = await d.access(request, env, key);
  if (!acc) return d.deny(403, 'bad-admin-key', origin);
  if (!acc.lead) return d.deny(403, 'not-allowed', origin);
  if (!env.RATE) return d.deny(503, 'not-configured', origin);
  const action = String(b.action || 'list'), now = d.now();
  const no = (error, extra = {}) => d.okJson({ ok: false, changed: false, error, he: WHY_HE[error] || 'לא בוצע', ...extra }, origin);
  const off = await isOff(env, SWITCH);

  if (action === 'list') return d.okJson({ ok: true, off, today: now.day, jobs: await listPublic(env) }, origin);

  if (action === 'cancel') {
    const job = await readJob(env, b.id);
    if (!job) return no('bad-id');
    if (job.state === 'cancelled') return d.okJson({ ok: true, changed: false, job: publicJob(job) }, origin);
    if (!(job.state === 'scheduled' || job.state === 'waiting')) return no('already-going', { job: publicJob(job) });
    const who = whoOf(acc);
    const next = { ...job, state: 'cancelled', why_he: 'בוטל מהלוח', cancelled_by: who, ended_at: new Date().toISOString() };
    await writeJob(env, next);
    await d.logEvent(env, { area: 'שליחה', action: 'שליחה שנוספה מהלוח בוטלה', ok: true, token: job.token, detail: `${who} · ${job.summary || job.id}`.slice(0, 400) }).catch(() => {});
    return d.okJson({ ok: true, changed: true, job: publicJob(next) }, origin);
  }

  const raw = await d.snapshot(env).catch(() => null);
  if (!raw) return no('no-list');

  if (action === 'events') {
    const out = [];
    for (const r of (raw.events && raw.events.values) || []) {
      const token = cell(r, 1); if (!TOKEN_RE.test(token)) continue;
      if (d.isTestEventRow && d.isTestEventRow(r)) continue;
      const ev = eventOf(raw, token);
      if (!ev || ev.cancelled || !DATE_RE.test(ev.date) || ev.date <= now.day) continue;   /* an added send leaves before the event's day */
      out.push({ tok8: token.slice(0, 8), name: ev.name, date: ev.date, occasion: cell(r, 5) });
    }
    out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.name.localeCompare(y.name, 'he')));
    return d.okJson({ ok: true, off, today: now.day, events: out.slice(0, 200) }, origin);
  }

  if (action === 'event') {
    const token = await tokenOf(raw, b); if (!token) return no('bad-event');
    const ev = eventOf(raw, token); if (ev) ev.token = token;
    const gate = await eventGate(env, ev, now.day); if (gate) return no(gate);
    const all = guestsOf((raw.guests && raw.guests.values) || [], token, d.normPhone), ok = eligible(all);
    const f = await failedOf(env, d, raw, token).catch(() => ({ phones: new Set(), dead: 0 }));
    const days = {};
    for (const kind of Object.keys(KIND_HE)) {
      const list = [];
      for (let i = 0, day = now.day; i <= 60 && list.length < 21; i++, day = addDays(now.day, i)) if (!dayError({ kind, day, evDate: ev.date, today: now.day, hm: now.hm, noContact: d.noContact })) list.push(day);
      days[kind] = list;
    }
    return d.okJson({ ok: true, off, today: now.day, tok8: token.slice(0, 8), name: ev.name, date: ev.date,
      messages: Object.keys(KIND_HE).map(k => ({ key: k, he: KIND_HE[k], short: KIND_SHORT[k], days: days[k],
        note: k === 'invite' ? 'כמו "שלח שוב": מי שכבר ענה מקבל את ההזמנה בלי כפתורים' : k === 'confirmed' ? 'יוצאת רק למי שמסומן מגיע' : 'נשלחת לאישור מטא לבד. אפשר לתזמן ממחר' })),
      counts: { all: ok.length, failed: ok.filter(g => f.phones.has(g.phone)).length, dead: f.dead, coming: ok.filter(g => g.rsvp === 'מגיע').length, declined: all.length - ok.length },
      guests: ok.filter(g => g.gid).map(g => ({ id: g.gid, name: g.name || 'בלי שם', tail: g.phone.slice(-4), rsvp: g.rsvp, failed: f.phones.has(g.phone) })) }, origin);
  }

  if (action !== 'preview' && action !== 'create') return d.deny(400, 'bad-action', origin);
  if (off) return no('off');
  const p = await planJob(env, d, raw, b);
  if (p.error) return no(p.error, p.error === 'nobody' && p.dead ? { he: `אין למי: ${p.dead} מספרים שנפסלו סופית לא מקבלים שליחה חוזרת`, dead: p.dead } : {});
  const reopen = p.kind === 'invite' && p.rule === 'failed';
  if (action === 'preview') return d.okJson({ ok: true, changed: false, summary: p.summary, n: p.n, dead: p.dead, day: p.day, last: p.last, reopen,
    note: [p.kind === 'custom' ? 'הנוסח נשלח עכשיו לאישור מטא. ההודעה יוצאת רק אחרי שאושר, בחלון השליחה.' : 'יוצא בחלון השליחה של אותו יום, לא בלילה ולא בשבת.',
      p.dead ? `${p.dead} מספרים שנפסלו סופית לא מקבלים שליחה חוזרת.` : ''].filter(Boolean).join(' ') }, origin);

  /* create */
  const who = whoOf(acc), at = new Date().toISOString();
  const id = now.day.replace(/-/g, '').slice(2) + Math.random().toString(36).slice(2, 7).padEnd(5, '0');
  const job = { id, token: p.token, name: p.ev.name, kind: p.kind, rule: p.rule, ids: p.ids, one_name: p.oneName, day: p.day, last: p.last, reopen,
    state: 'scheduled', text: p.text, tmpl: '', tmpl_id: '', meta: '', meta_reason: '', est: p.n, total: 0, items: [], sent_n: 0, failed_n: 0, skipped_n: 0, reopened_n: 0,
    wait: '', why_he: '', summary: p.summary, by: who, at };
  if (p.kind === 'custom') {
    const n = (Number(await kget(env, 'boardsend:n:' + p.token)) || 0) + 1, name = TMPL_NAME(p.token, n);
    await env.RATE.put('boardsend:n:' + p.token, String(n), TTL).catch(() => {});
    const j = await d.meta(env, `${d.waba}/message_templates`, { name, language: 'he', category: 'UTILITY', allow_category_change: false, components: [{ type: 'BODY', text: p.text }, { type: 'FOOTER', text: FOOTER }] }).catch(() => null) || {};
    if (!j.id) {
      const reason = String((j.error && (j.error.error_user_msg || j.error.message)) || 'submit-failed').slice(0, 200);
      await d.logEvent(env, { area: 'שליחה', action: 'שליחה מהלוח: ההגשה למטא נכשלה', ok: false, review: true, token: p.token, detail: `${who} · ${name} · ${reason}` }).catch(() => {});
      return no('meta-submit', { reason });
    }
    Object.assign(job, { tmpl: name, tmpl_id: String(j.id), meta: String(j.status || 'PENDING').toUpperCase(), state: 'waiting', wait: 'template' });
    if (job.meta === 'APPROVED') { job.state = 'scheduled'; job.wait = ''; }
  }
  await writeJob(env, job);
  const ids = (await readIndex(env)).filter(x => x !== id); ids.push(id); await writeIndex(env, ids);
  await d.logEvent(env, { area: 'שליחה', action: 'שליחה נוספה מהלוח', ok: true, token: p.token, detail: `${who} · ${p.summary}${job.tmpl ? ' · ' + job.tmpl + ' הוגש למטא' : ''}`.slice(0, 400) }).catch(() => {});
  return d.okJson({ ok: true, changed: true, job: publicJob(job), summary: p.summary }, origin);
}

/* ── §5 the pacer step (every 10 minutes) ────────────────────────────────── */
const FINAL_SKIP = new Set(['opted-out', 'wrong-number', 'not-a-guest', 'other-event', 'event-passed', 'cancelled', 'no-phone', 'not-confirmed', 'event-not-found']);
const STOP_WHY = new Set(['paused', 'outside-hours', 'reader-failed', 'snapshot-stale']);   /* nothing left, and the next guest would get the same answer: the tick stops */
const LATER_WHY = new Set(['too-many']);   /* resendInvitation's own limit, 3 an hour per phone: this guest waits for a later tick, no strike */
async function sendOne(env, d, job, g) {
  const ctx = { token: job.token, wave: TAG(job.id) };
  if (job.kind === 'custom') {
    const wa = await d.sendTemplate(env, g.phone, job.tmpl, [], '', 'he', 'guests', ctx);
    if (wa && wa.ok && d.addEvCost && d.msgCost) await d.addEvCost(env, job.token, d.msgCost(job.tmpl)).catch(() => {});
    return { ok: !!(wa && wa.ok), stop: !!(wa && (wa.held || wa.permanent)), permanent: !!(wa && wa.permanent), held: !!(wa && wa.held), error: String((wa && wa.error) || '') };
  }
  if (job.kind === 'confirmed') {
    const r = await d.sendConfirmed(env, job.token, g.gid, ctx) || {};
    return { ok: !!r.ok, skip: !!r.skip, stop: !!r.stop || STOP_WHY.has(String(r.error || '')), error: String(r.error || '') };
  }
  const r = await d.resendInvitation(env, g.phone, ctx) || {};
  const why = String(r.why || r.error || '');
  return { ok: !!r.ok, skip: !r.ok && FINAL_SKIP.has(why), stop: !r.ok && STOP_WHY.has(why), later: !r.ok && LATER_WHY.has(why), error: why };
}

export async function runBoardSends(env, d) {
  if (!env || !env.RATE) return { ok: false, why: 'no-kv' };
  if (await isOff(env, SWITCH)) return { ok: true, off: true };
  if (d.paused && await d.paused(env)) return { ok: true, paused: true };   /* runPacer already returned by now; kept here so the rule does not depend on the caller */
  const ids = await readIndex(env);
  if (!ids.length) return { ok: true, idle: true };
  const now = d.now(), out = [], keep = [];
  let raw, rawAsked = false;
  const snap = async () => { if (!rawAsked) { rawAsked = true; raw = await d.snapshot(env).catch(() => null); } return raw; };
  const cap = { asked: false, left: 0 };
  const room = async () => { if (!cap.asked) { cap.asked = true; const c = await d.guestCapacity(env).catch(() => null); cap.left = Math.max(0, Math.min(Number(d.pace) || 25, c && Number.isFinite(c.remaining) ? c.remaining : 0)); } return cap.left; };
  for (const id of ids) {
    let job = await readJob(env, id);
    if (!job) continue;
    /* a finished one stays in the index (the board shows it) until it is a month old */
    if (!OPEN.has(job.state)) { if (String(job.last || job.day) >= addDays(now.day, -35)) keep.push(id); continue; }
    keep.push(id);
    const t8 = String(job.token).slice(0, 8);
    const save = async patch => { job = { ...job, ...patch }; await writeJob(env, job); };
    const end = async (state, why_he, row = {}) => {
      await save({ state, why_he, wait: '', ended_at: new Date().toISOString() });
      await d.logEvent(env, { area: 'שליחה', action: `שליחה מהלוח: ${STATE_HE[state]}`, ok: state === 'done', review: state !== 'done', token: job.token, detail: `${job.summary || ''} · ${why_he}`.slice(0, 400), ...row }).catch(() => {});
      out.push({ id, state });
    };
    const wait = async w => { if (job.wait !== w) await save({ wait: w }); out.push({ id, waiting: w }); };

    /* 1. the free text: Meta's answer, read by the existing status check (10-minute cache) */
    if (job.kind === 'custom' && job.meta !== 'APPROVED') {
      const st = String((await d.templateStatus(env, job.tmpl).catch(() => '')) || '').toUpperCase();
      if (st && st !== job.meta) {
        await save({ meta: st, checked: new Date().toISOString() });
        await d.logEvent(env, { area: 'שליחה', action: `שליחה מהלוח: מטא ${st === 'APPROVED' ? 'אישרה' : st === 'REJECTED' ? 'לא אישרה' : st} את הנוסח`, ok: st !== 'REJECTED', review: st === 'REJECTED', token: job.token, detail: job.tmpl }).catch(() => {});
      }
      if (job.meta === 'REJECTED') {
        await end('rejected', 'מטא לא אישרה את הנוסח. שום דבר לא נשלח. אפשר להוסיף שליחה חדשה בנוסח אחר');
        if (d.slackSend) await d.slackSend(env, `🛑 *שליחה מהלוח: מטא לא אישרה את הנוסח* · ${job.name || t8}\n\nשום דבר לא נשלח. אפשר להוסיף שליחה חדשה בנוסח אחר.`, { key: 'boardsend:rej:' + id, sev: 'P1' }).catch(() => {});
        continue;
      }
      if (job.meta !== 'APPROVED') {
        if (now.day > job.last) { await end('missed', 'מטא לא אישרה את הנוסח עד היום האחרון לשליחה. שום דבר לא נשלח'); continue; }
        await wait('template'); continue;
      }
      if (job.state === 'waiting') await save({ state: 'scheduled', wait: '' });
    }
    /* 2. its day */
    if (now.day < job.day) { await wait('day'); continue; }
    if (now.day > job.last) { await end(job.sent_n > 0 || job.reopened_n > 0 ? 'done' : 'missed', job.sent_n > 0 ? `יצאו ${job.sent_n} מתוך ${job.total}. השאר לא נשלחו: היום האחרון לשליחה עבר` : 'לא יצא עד היום האחרון לשליחה. שום דבר לא נשלח באיחור'); continue; }
    /* 3. the event */
    const r0 = await snap();
    if (!r0) { await wait('list'); continue; }
    const ev = eventOf(r0, job.token); if (ev) ev.token = job.token;
    const gate = await eventGate(env, ev, now.day);
    if (gate === 'event-stopped') { await wait('hold'); continue; }
    if (gate) { await end(job.sent_n > 0 ? 'done' : 'missed', WHY_HE[gate] || 'האירוע לא פעיל'); continue; }
    if (DATE_RE.test(ev.date) && (now.day >= ev.date || (job.kind === 'invite' && !retryDayAllowed(ev.date, now.day)))) { await end(job.sent_n > 0 ? 'done' : 'missed', WHY_HE[job.kind === 'invite' ? 'too-close' : 'event-day']); continue; }
    /* 4. the window and the daily capacity */
    const win = d.sendWindowState();
    if (!win.open || now.hm >= '19:00' || d.noContact(now.day)) { await wait('window'); continue; }
    if (!(await room())) { await wait('cap'); continue; }

    /* 5. who: resolved now, once, and kept */
    if (job.state !== 'sending') {
      if (job.reopen) {
        /* the invitation to "only who failed" = the reopen step of "retry-failed"; the wave engine sends, the board shows it as the wave's resend */
        const p = await planRetry(env, r0, job.token, { undelivered: (e, rw) => d.undelivered(e, rw, job.token), blastsOff: d.blastsOff }, { today: now.day, now: now.ms || Date.now() });
        if (p.error === 'blasts-off') { await wait('off'); continue; }
        if (p.error) { await end(p.error === 'nobody' ? 'done' : 'missed', p.error === 'nobody' ? 'אין למי: אף אורח לא מחכה לשליחה חוזרת' : WHY_HE[p.error] || 'לא יצא'); continue; }
        await applyRetry(env, job.token, { ...p, sendDay: now.day }, now.day);
        await end('done', `${p.open.length} אורחים חזרו לתור. ההודעה יוצאת בגל, בחלון השליחה${p.dead ? ` · ${p.dead} מספרים שנפסלו סופית לא נכללו` : ''}`, { ok: true, review: false });
        await save({ reopened_n: p.open.length, total: p.open.length, started_at: job.ended_at });
        continue;
      }
      const r = await resolveRecipients(env, d, r0, job);
      if (!r.list.length) { await end('done', r.dead ? `אין למי: ${r.dead} מספרים שנפסלו סופית לא מקבלים שליחה חוזרת` : 'אין למי לשלוח'); continue; }
      await save({ state: 'sending', started_at: new Date().toISOString(), total: r.list.length, items: r.list.map(g => ({ phone: g.phone, gid: g.gid })), wait: '' });
      await d.logEvent(env, { area: 'שליחה', action: 'שליחה מהלוח התחילה לצאת', ok: true, token: job.token, detail: `${job.summary || ''} · ${r.list.length} אורחים`.slice(0, 400) }).catch(() => {});
    }
    /* 6. the guests: the marker is written BEFORE the send, so a tick that is cut off can never send twice */
    const rsvpNow = Object.fromEntries(guestsOf((r0.guests && r0.guests.values) || [], job.token, d.normPhone).map(g => [g.phone, g.rsvp]));
    let sent = 0, failed = 0, skipped = 0, open = 0, cut = false, cutWhy = 'cap';
    for (const g of job.items || []) {
      const mk = `bsm:${id}:${g.phone}`;
      if (await env.RATE.get(mk)) continue;
      if (cap.left <= 0) { cut = true; break; }
      const dead = (await Promise.all([1, 2, 3, 4].map(w => kget(env, `wdead:${job.token}:${w}:${g.phone}`)))).some(Boolean);
      if (dead || !(g.phone in rsvpNow) || rsvpNow[g.phone] === NO || await d.phoneBlocked(env, g.phone) || await d.wrongNum(env, job.token, g.phone)) { skipped++; await env.RATE.put(mk, 'skip', MARK_TTL).catch(() => {}); continue; }
      /* one message a day per person across events: another event wrote to this phone today → later today / the next day */
      const gd = await kget(env, `gday:${g.phone}:${now.day}`);
      if (gd && gd !== job.token) { open++; continue; }
      await env.RATE.put(mk, 'try', MARK_TTL);
      let res; try { res = await sendOne(env, d, job, g); } catch (e) { res = { ok: false, unknown: true, error: String((e && e.message) || e).slice(0, 80) }; }
      /* the sender broke in the middle: nobody knows if the message left. The marker stays, this guest is never tried again by this send */
      if (res.unknown) { failed++; cap.left--; await env.RATE.put(mk, 'unknown', MARK_TTL).catch(() => {}); await d.logEvent(env, { area: 'שליחה', action: 'שליחה מהלוח לאורח נקטעה, לא ינסה שוב', ok: false, review: true, token: job.token, phone: g.phone, detail: res.error }).catch(() => {}); continue; }
      if (res.ok) { sent++; cap.left--; await env.RATE.put(mk, '1', MARK_TTL).catch(() => {}); if (!gd) await env.RATE.put(`gday:${g.phone}:${now.day}`, job.token, { expirationTtl: 86400 }).catch(() => {}); continue; }
      if (res.skip) { skipped++; await env.RATE.put(mk, 'skip', MARK_TTL).catch(() => {}); continue; }
      if (res.later) { await env.RATE.delete(mk).catch(() => {}); open++; continue; }
      if (res.stop) {
        /* the sender refused before anything left (pause, hours, the number is held): this guest is open again */
        await env.RATE.delete(mk).catch(() => {}); open++; cut = true; cutWhy = 'window';
        if (res.permanent && d.slackSend) await d.slackSend(env, `🛑 *שליחה מהלוח נעצרה:* מטא סירבה (${res.error.slice(0, 80)}). מנסה שוב בפעימה הבאה · ${job.name || t8}`, { key: 'boardsend:perm:' + id, sev: 'P1' }).catch(() => {});
        break;
      }
      cap.left--; failed++;
      await d.logEvent(env, { area: 'שליחה', action: 'שליחה מהלוח לאורח נכשלה', ok: false, token: job.token, phone: g.phone, detail: res.error }).catch(() => {});
      const sk = `bsf:${id}:${g.phone}`, strikes = (Number(await kget(env, sk)) || 0) + 1;
      await env.RATE.put(sk, String(strikes), MARK_TTL).catch(() => {});
      if (strikes >= 3) await env.RATE.put(mk, 'fail', MARK_TTL).catch(() => {}); else { await env.RATE.delete(mk).catch(() => {}); open++; }
    }
    job = { ...job, sent_n: (job.sent_n || 0) + sent, failed_n: (job.failed_n || 0) + failed, skipped_n: (job.skipped_n || 0) + skipped, wait: cut ? cutWhy : '' };
    if (!cut && open === 0) {
      job = { ...job, state: 'done', wait: '', ended_at: new Date().toISOString(), why_he: `נשלחו ${job.sent_n} מתוך ${job.total}${job.skipped_n ? ` · ${job.skipped_n} דולגו (חסומים, מספר שגוי או ענו שלא מגיעים)` : ''}` };
      await d.logEvent(env, { area: 'שליחה', action: 'שליחה מהלוח הסתיימה', ok: true, token: job.token, detail: `${job.summary || ''} · ${job.why_he}`.slice(0, 400) }).catch(() => {});
    }
    await writeJob(env, job);
    out.push({ id, sent, failed, skipped, open, done: job.state === 'done' });
  }
  if (keep.length !== ids.length) { const cur = await readIndex(env); await writeIndex(env, cur.filter(x => keep.includes(x) || !ids.includes(x))).catch(() => {}); }
  return { ok: true, jobs: out };
}
