/* ============================================================================
   ishur.io · subevent.js · linked "RSVP variant" sub-events (Richard 03/11)
   ----------------------------------------------------------------------------
   A sub-event is a KV-backed VIRTUAL event that mirrors its parent's guest
   rows live (no copy, no drift) and sends exactly ONE message. First kind:
   'shabbat' (שבת חתן) — buttons עם לינה / בלי לינה / לא מגיע/ה.

   KV
     subevent:<sub>            = { parent, kind:'shabbat', template, name, created }
     subevents:<parent>        = [<sub>, ...]            (index for the parent board)
     shrsvp:<sub>:<phone>      = { status: with_stay|no_stay|no|undecided, n, at, raw, await }
     shsent:<sub>:<phone>      = { at, wamid, tmpl }     (idempotency: one message per guest)
     shwamid:<wamid>           = <sub>                   (a reply quoting our message → this sub)
     shctx:<phone>             = <sub>                   (free text after our message → this sub)
     shrem:<sub>:<phone>       = { at, wamid, tmpl }     (04/11 the ONE reminder to a non-responder)
     subevent:<sub>.reminder_at = 'YYYY-MM-DDTHH:MM' (IL) — the pacer starts the reminder wave then
   The parent's sheet columns (RSVP O/P …) are NEVER written from here.

   §1 pure (unit-tested) · §2 routes (I/O via deps, so this file never imports index.js)
   ========================================================================== */
import { partyFromText, isQuestion } from './whatsapp.js';
import { termsOf, termsSubevent } from './terms.js';

export const SUBEVENT_KINDS = { shabbat: { he: 'שבת חתן', type_he: 'שבת חתן · הודעה אחת' } };
export const SHABBAT_BUTTONS = ['מגיע/ה עם לינה', 'מגיע/ה בלי לינה', 'לא מגיע/ה'];
export const STATUS_HE = { with_stay: 'מגיעים עם לינה', no_stay: 'מגיעים בלי לינה', no: 'לא מגיעים', undecided: 'אולי', none: 'מתלבטים', scheduled: 'מתוזמן לשליחה' };
export const FALLBACK_NAME = 'אורחים יקרים';

const clean = t => String(t || '').replace(/[‎‏]/g, '').trim();

/* the ONLY template variable: {{1}} = the guest's own name (g[3]). Never the
   paying client (column C), never an event name. 02/11 "של Eleonora" incident. */
export function shabbatParams(guest, cleanParam = s => s) {
  const n = clean(cleanParam(String((guest && guest.name) || '')));
  return [n || FALLBACK_NAME];
}
export function renderBody(bodyText, params) {
  return String(bodyText || '').replace(/\{\{(\d+)\}\}/g, (m, i) => (params[Number(i) - 1] ?? m));
}

/* a tapped button → status ('' when not one of ours) */
export function statusFromButton(text) {
  const t = clean(text);
  if (t === SHABBAT_BUTTONS[0]) return 'with_stay';
  if (t === SHABBAT_BUTTONS[1]) return 'no_stay';
  if (t === SHABBAT_BUTTONS[2]) return 'no';
  return '';
}

/* free text → { status?, n? }. Order matters: doubt first ("אולי עם לינה"),
   then "בלי לינה" (before "לינה"), then a no, then "לינה". */
const UNSURE = /(אולי|לא\s*(יודע|יודעת|יודעים|בטוח|בטוחה|בטוחים|סגור|סגורים)|עוד לא|עדיין לא|נעדכן|אעדכן|נבדוק|אבדוק|מתלבט|מתלבטת|מתלבטים|תלוי|יכול להיות)/;
const NO_STAY = /((בלי|ללא|לא\s*צריכ\S*|לא\s*צריך|בלי\s*ל)\s*לינה|לא\s*(נישן|נלון|ישנים|לנים)|רק\s*(לסעודה|לתפילה|ליום|בשבת בבוקר))/;
const NO = /((^|\s)לא\s*(מגיע|מגיעה|מגיעים|נגיע|נבוא|אגיע|אבוא|נוכל|נצליח|אוכל|יכול|יכולה|יכולים)|לצערנו|לצערי|^לא[.!]?$|לא\s*מסתדר)/;
const WITH_STAY = /(עם\s*לינה|^לינה|\sלינה|נישן|נלון|ישנים אצל|לנים)/;
export function parseShabbatText(text) {
  const t = clean(text);
  if (!t) return null;
  const b = statusFromButton(t);
  if (b) return { status: b };
  if (isQuestion(t) || UNSURE.test(t)) return { status: 'undecided' };
  const n = partyFromText(t) || null;
  if (NO_STAY.test(t)) return n ? { status: 'no_stay', n } : { status: 'no_stay' };
  if (NO.test(t)) return { status: 'no' };
  if (WITH_STAY.test(t)) return n ? { status: 'with_stay', n } : { status: 'with_stay' };
  if (n) return { n };
  if (/^(כן|מגיע|מגיעה|מגיעים|נגיע|אגיע|בטח|ברור)[\s.!]*$/.test(t)) return { status: 'yes' };   /* coming, lodging unknown */
  return null;
}

/* merge a parsed reply into the stored record → { rec, reply } (reply = what
   Shir says; never an event name, Richard 03/11) */
export function applyShabbatReply(prev, parsed, raw, now = new Date().toISOString()) {
  const p = prev || {};
  if (!parsed) return { rec: null, reply: '' };
  let status = parsed.status || p.status || '';
  let n = parsed.n || 0;
  if (parsed.status === 'yes') status = (p.status === 'with_stay' || p.status === 'no_stay') ? p.status : 'yes';
  const coming = status === 'with_stay' || status === 'no_stay';
  if (status === 'no' || status === 'undecided') n = 0;
  else if (!n && coming) n = (p.status === status || p.status === 'yes') ? (p.n || 0) : 0;
  const rec = { status: status || 'undecided', n: n || 0, at: now, raw: String(raw || '').slice(0, 200), await: '' };
  let reply;
  if (status === 'no') reply = 'תודה שעדכנתם 🙏';
  else if (status === 'undecided') reply = 'אין לחץ, אפשר לעדכן כאן בכל רגע 🙂';
  else if (coming && n) reply = `מעולה, רשמנו ${n} 🙏`;
  else if (coming) { rec.await = 'count'; reply = 'איזה כיף! כמה תהיו בסך הכל?'; }
  else if (n) { rec.status = 'yes'; rec.await = 'stay'; reply = `רשמנו ${n}. עם לינה או בלי לינה?`; }
  else { rec.status = 'yes'; rec.await = 'stay'; reply = 'איזה כיף! עם לינה או בלי לינה?'; }
  return { rec, reply };
}
/* is this guest still in the middle of the conversation? (keeps shctx open) */
export function shabbatOpen(rec) { return !rec || !!rec.await; }

/* the dashboard summary. guests: [{phone,name}] (parent rows, live); rsvps: {phone: rec}
   tried: Set of phones the sub-event's message was sent or attempted to (shsent: / wst: / shfail:). Given → 29/11 Richard's rule:
   no reply and nothing sent yet = 'scheduled' ("מתוזמן לשליחה"), not counted as מתלבטים. Omitted → the old counts. */
/* 04/12 Richard ("מה זה מתוזמן"): once the one message has finished going out, a guest it never reached is not
   "scheduled" (nothing more is planned) — the row says לא נשלח. closed = the send is complete. */
export const UNSENT_HE = 'לא נשלח';
export function summarizeShabbat(guests, rsvps, tried = null, closed = false) {
  const s = { with_stay: { guests: 0, people: 0 }, no_stay: { guests: 0, people: 0 }, no: { guests: 0 }, undecided: { guests: 0 }, no_reply: { guests: 0 }, scheduled: { guests: 0 }, total: 0 };
  const list = []; const seen = new Set();
  for (const g of guests || []) {
    const ph = String(g.phone || ''); if (!ph || seen.has(ph)) continue; seen.add(ph);
    s.total++;
    const r = (rsvps || {})[ph];
    let st = r && r.status ? r.status : 'none';
    if (st === 'yes') st = 'undecided';   /* coming, lodging not said yet: not counted as a lodging answer */
    if (st === 'with_stay' || st === 'no_stay') { s[st].guests++; s[st].people += Math.max(1, Number(r.n) || 0); }
    else if (st === 'no') s.no.guests++;
    else if (st === 'undecided') s.undecided.guests++;
    else if (tried && !tried.has(ph)) { st = 'scheduled'; s.scheduled.guests++; }
    else s.no_reply.guests++;
    list.push({ name: g.name || '', phone: mask(ph), status: st, status_he: (st === 'scheduled' && closed ? UNSENT_HE : STATUS_HE[st]) || '', n: r && (st === 'with_stay' || st === 'no_stay') ? Math.max(1, Number(r.n) || 0) : 0, at: (r && r.at) || '' });
  }
  return { counts: s, guests: list };
}

/* who gets the ONE message. Pure.
   rows: raw parent guest rows [{phone,name,rawPhone}] (phone '' = empty/invalid) */
export function planShabbatSend({ approved, windowOpen, held, cancelled, eventPassed, rows, sentMarks = new Set(), blocked = new Set(), room = 0, max = 50, dry = true,
  phase = 'first', firstSent = new Set(), replied = new Set(), firstDone = true }) {
  const refuse = (why, extra = {}) => ({ refuse: true, why, list: [], counts: {}, ...extra });
  if (cancelled) return refuse('parent-cancelled');
  if (held) return refuse('parent-on-hold');
  if (eventPassed) return refuse('parent-event-passed');
  if (phase === 'reminder' && !firstDone && !dry) return refuse('first-send-not-completed');
  const empty = (rows || []).filter(r => !r.phone).map(r => r.name || '(ללא שם)');
  if (!approved && !dry) return refuse('template-not-approved');
  if (!dry && empty.length) return refuse('guest-rows-with-empty-phone', { empty_phone: empty });
  if (!dry && !windowOpen) return refuse('send-window-closed');
  const list = []; const seen = new Set(); let n = 0;
  const roomN = Math.max(0, Number(room) || 0), maxN = Math.max(0, Number(max) || 0);
  for (const g of rows || []) {
    if (!g.phone || seen.has(g.phone)) continue; seen.add(g.phone);
    const row = { phone: g.phone, name: g.name || '' };
    if (sentMarks.has(g.phone)) { list.push({ ...row, action: 'skip', reason: 'already-sent' }); continue; }
    if (phase === 'reminder' && !firstSent.has(g.phone)) { list.push({ ...row, action: 'skip', reason: 'no-first-message' }); continue; }
    if (phase === 'reminder' && replied.has(g.phone)) { list.push({ ...row, action: 'skip', reason: 'replied' }); continue; }
    if (blocked.has(g.phone)) { list.push({ ...row, action: 'skip', reason: 'optout-or-wrong-number' }); continue; }
    if (!approved) { list.push({ ...row, action: 'hold', reason: 'template-not-approved' }); continue; }
    if (n >= roomN) { list.push({ ...row, action: 'hold', reason: 'held: cap' }); continue; }
    if (n >= maxN) { list.push({ ...row, action: 'hold', reason: 'max-reached' }); continue; }
    n++; list.push({ ...row, action: 'send', reason: '' });
  }
  const counts = { send: 0, hold: 0, skip: 0, total: list.length };
  for (const x of list) counts[x.action]++;
  return { refuse: false, why: '', list, counts, empty_phone: empty };
}

/* which sub-event does an inbound guest message belong to? '' = the normal flow.
   ctxSub: shwamid:<context.id> value; ctxOther: context.id is one of OUR other
   messages (wamid:<id> exists, not a sub); openSub: shctx:<phone> value */
export function routeToSub({ ctxSub, ctxOther, openSub, type }) {
  if (ctxSub) return ctxSub;
  if (ctxOther) return '';
  if (openSub && (type === 'text' || type === 'button' || type === 'interactive')) return openSub;
  return '';
}

/* ── §2 KV helpers + routes ─────────────────────────────────────────────── */
export async function getSub(env, sub) {
  if (!env.RATE || !/^[0-9a-f-]{36}$/.test(String(sub || ''))) return null;
  try { const r = JSON.parse((await env.RATE.get('subevent:' + sub)) || 'null'); return r && r.parent ? { token: sub, ...r } : null; } catch { return null; }
}
export async function subsOf(env, parent) {
  try { return JSON.parse((await env.RATE.get('subevents:' + parent)) || '[]') || []; } catch { return []; }
}
export function parentGuests(raw, parent, normPhone) {
  const out = [];
  for (const g of (raw && raw.guests && raw.guests.values) || []) {
    if (String(g[28] || '').trim() !== parent) continue;
    out.push({ phone: normPhone(g[4] || '') || '', name: String(g[3] || '').trim(), id: String(g[2] || '').trim() });
  }
  return out;
}
function mask(p) { return String(p).replace(/^972/, '0').replace(/(\d{3})\d{4}(\d{3})$/, '$1-****-$2'); }

/* POST /api/subevent {admin_key, parent_token, kind, template, name} */
export async function handleSubeventCreate(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const parent = String(b.parent_token || '').trim(), kind = String(b.kind || '').trim(), template = String(b.template || '').trim(), name = String(b.name || '').trim().slice(0, 80);
  if (!/^[0-9a-f-]{36}$/.test(parent)) return d.deny(400, 'bad-parent', origin);
  if (!SUBEVENT_KINDS[kind]) return d.deny(400, 'bad-kind', origin);
  if (!/^[a-z0-9_]{3,512}$/.test(template)) return d.deny(400, 'bad-template', origin);
  if (!name) return d.deny(400, 'bad-name', origin);
  if (await getSub(env, parent)) return d.deny(400, 'parent-is-a-subevent', origin);
  const raw = await d.fetchSnapshot(env);
  if (!raw) return d.deny(502, 'reader-failed', origin);
  if (!d.eventRowOf(raw, parent)) return d.deny(404, 'unknown-parent', origin);
  const list = await subsOf(env, parent);
  for (const s of list) { const r = await getSub(env, s); if (r && r.kind === kind && r.template === template) return d.okJson({ ok: true, existed: true, token: s, ...r, dashboard: 'https://ishur.io/dashboard.html?t=' + s }, origin); }
  const sub = crypto.randomUUID();
  const rec = { parent, kind, template, name, created: new Date().toISOString() };
  await env.RATE.put('subevent:' + sub, JSON.stringify(rec));
  await env.RATE.put('subevents:' + parent, JSON.stringify(list.concat(sub)));
  await d.logEvent(env, { area: 'אירוע', action: 'נוצר תת-אירוע ' + SUBEVENT_KINDS[kind].he, ok: true, token: parent, detail: `${name} · ${template} · ${sub}` }).catch(() => {});
  return d.okJson({ ok: true, token: sub, ...rec, dashboard: 'https://ishur.io/dashboard.html?t=' + sub }, origin);
}

/* POST /api/subevent-send {admin_key, token, dry=true, max=50} — Richard's "שלח" is the START:
   the first real (dry:false) call stamps subevent:<token>.started_at; from then on the
   pacer (continueSubevents) finishes the rest without an open chat session. */
export async function handleSubeventSend(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const sub = await getSub(env, String(b.token || '').trim());
  if (!sub) return d.deny(404, 'unknown-subevent', origin);
  const dry = b.dry !== false;
  const max = Math.max(1, Math.min(500, Number(b.max) || 50));
  const r = await runSubeventSend(env, sub, { dry, max }, d);
  if (r.deny) return d.deny(r.deny, r.error, origin);
  if (!dry && !r.refused && !sub.started_at) await markSub(env, sub, { started_at: new Date().toISOString(), started_by: 'manual' });
  return d.okJson(r, origin);
}

/* ── 04/11 ONE reminder to non-responders ──────────────────────────────────
   POST /api/subevent-remind {admin_key, token, dry=true, max=50, when?, at?, cancel?, reminder_template?}
     when:'YYYY-MM-DD'  → only SCHEDULES: subevent:<sub>.reminder_at = when+'T'+(at||'10:00') (IL).
                          The pacer starts it on that day; nothing is sent by this call.
     cancel:true        → clears reminder_at (a started wave also stops: reminder_cancelled_at).
     no when, dry:false → starts the wave now (reminder_started_at); the pacer finishes it.
   Who: guests that got the first message (shsent), have no reply (shrsvp), are not
   opted out / wrong number, and have no shrem mark. Refuses until the first send completed. */
export const REMIND_DEFAULT_AT = '10:00';
export function ilStamp(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/* is the scheduled reminder due? Pure. */
export function reminderDue(rec, nowIl) {
  if (!rec || !rec.reminder_at || rec.reminder_completed_at || rec.reminder_cancelled_at) return false;
  if (rec.reminder_started_at) return true;
  return String(nowIl) >= String(rec.reminder_at);
}
export async function handleSubeventRemind(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const sub = await getSub(env, String(b.token || '').trim());
  if (!sub) return d.deny(404, 'unknown-subevent', origin);
  if (b.reminder_template != null) {
    const rt = String(b.reminder_template || '').trim();
    if (rt && !/^[a-z0-9_]{3,512}$/.test(rt)) return d.deny(400, 'bad-template', origin);
    await markSub(env, sub, { reminder_template: rt });
  }
  if (b.cancel === true) {
    await markSub(env, sub, { reminder_at: '', reminder_cancelled_at: sub.reminder_started_at ? new Date().toISOString() : '' });
    return d.okJson({ ok: true, token: sub.token, cancelled: true }, origin);
  }
  if (b.when != null) {
    const when = String(b.when || '').trim(), at = String(b.at || REMIND_DEFAULT_AT).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(when)) return d.deny(400, 'bad-when', origin);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) return d.deny(400, 'bad-at', origin);
    if (sub.reminder_started_at) return d.deny(409, 'reminder-already-started', origin);
    const reminder_at = when + 'T' + at;
    await markSub(env, sub, { reminder_at, reminder_cancelled_at: '', reminder_set_at: new Date().toISOString() });
    await d.logEvent(env, { area: 'שליחה', action: 'תת-אירוע · תזכורת מתוכננת', ok: true, token: sub.parent, detail: `${sub.name} · ${reminder_at}` }).catch(() => {});
    const plan = await runSubeventSend(env, sub, { dry: true, max: 500, phase: 'reminder' }, d);
    return d.okJson({ ok: true, token: sub.token, scheduled: reminder_at, first_completed: !!sub.completed_at,
      would_send: plan.counts ? plan.counts.send + plan.counts.hold : null, counts: plan.counts || null }, origin);
  }
  const dry = b.dry !== false;
  const max = Math.max(1, Math.min(500, Number(b.max) || 50));
  if (!dry && await d.isOff(env, 'subevent_reminder')) return d.deny(423, 'off:subevent_reminder', origin);
  const r = await runSubeventSend(env, sub, { dry, max, phase: 'reminder' }, d);
  if (r.deny) return d.deny(r.deny, r.error, origin);
  if (!dry && !r.refused && !sub.reminder_started_at) await markSub(env, sub, { reminder_started_at: new Date().toISOString(), reminder_started_by: 'manual', reminder_at: sub.reminder_at || ilStamp() });
  return d.okJson({ ...r, reminder_at: sub.reminder_at || '' }, origin);
}

async function markSub(env, sub, patch) {
  let cur = {}; try { cur = JSON.parse((await env.RATE.get('subevent:' + sub.token)) || '{}') || {}; } catch {}
  const next = { ...cur, ...patch };
  await env.RATE.put('subevent:' + sub.token, JSON.stringify(next)).catch(() => {});
  Object.assign(sub, patch);
  return next;
}
const FAIL_STRIKES = 3;   /* a guest whose send failed (not held) 3 times is skipped by the plan, so the pacer does not retry a dead number forever */

/* the shared send core (route + pacer). Returns the response body; {deny, error} on a hard error. */
export async function runSubeventSend(env, sub, { dry = true, max = 50, phase = 'first' } = {}, d) {
  const rem = phase === 'reminder';
  const MARK = rem ? 'shrem' : 'shsent', FAIL = rem ? 'shremfail' : 'shfail';
  const raw = await d.fetchSnapshot(env);
  if (!raw) return { deny: 502, error: 'reader-failed' };
  const ev = d.eventRowOf(raw, sub.parent);
  if (!ev) return { deny: 404, error: 'unknown-parent' };
  const today = d.ilDate();
  const evDate = String(ev[6] || '').trim().slice(0, 10);
  const cancelled = String(ev[27] || '').trim() === 'כן';
  const held = !!(await env.RATE.get('hold:' + sub.parent).catch(() => null));
  const rows = parentGuests(raw, sub.parent, d.normPhone);
  const sentMarks = new Set(), blocked = new Set(), firstSent = new Set(), replied = new Set();
  for (let i = 0; i < rows.length; i += 25) {
    await Promise.all(rows.slice(i, i + 25).map(async g => {
      if (!g.phone) return;
      if (await env.RATE.get(`${MARK}:${sub.token}:${g.phone}`).catch(() => null)) sentMarks.add(g.phone);
      if (rem && await env.RATE.get(`shsent:${sub.token}:${g.phone}`).catch(() => null)) firstSent.add(g.phone);
      if (rem && await env.RATE.get(`shrsvp:${sub.token}:${g.phone}`).catch(() => null)) replied.add(g.phone);
      if (await d.phoneBlocked(env, g.phone) || await d.wrongNum(env, sub.parent, g.phone)) blocked.add(g.phone);
      if ((Number(await env.RATE.get(`${FAIL}:${sub.token}:${g.phone}`).catch(() => 0)) || 0) >= FAIL_STRIKES) blocked.add(g.phone);
    }));
  }
  /* the reminder uses its own template only once Meta APPROVED it; otherwise the
     original (Meta allows the same template twice). */
  let tmplName = sub.template;
  if (rem && sub.reminder_template && sub.reminder_template !== sub.template) {
    const rt = await d.templateDetails(env, sub.reminder_template).catch(() => ({}));
    if (rt && rt.status === 'APPROVED') tmplName = sub.reminder_template;
  }
  const [tpl, cap, paused, capAll] = await Promise.all([
    d.templateDetails(env, tmplName),
    d.guestCapacity(env).catch(() => ({ remaining: 0, limit: 0, used: 0, scope: '' })),
    d.sendingPaused(env).catch(() => false),
    env.RATE.get('wacap:guests').catch(() => null),
  ]);
  const approved = tpl.status === 'APPROVED';
  const win = d.sendWindowState();
  const windowOpen = !!win.open && !d.isNoContactDay(today) && !paused && !capAll;
  const plan = planShabbatSend({ approved, windowOpen, held, cancelled, eventPassed: /^\d{4}-\d{2}-\d{2}$/.test(evDate) && evDate < today,
    rows, sentMarks, blocked, room: cap.remaining, max, dry, phase, firstSent, replied, firstDone: !!sub.completed_at });
  const head = { token: sub.token, parent: sub.parent.slice(0, 8), name: sub.name, kind: sub.kind, phase, template: tmplName, template_status: tpl.status || 'unknown', dry, max,
    window: { ...win, paused, no_contact_day: d.isNoContactDay(today), cap_all: !!capAll }, cap: { scope: cap.scope, limit: cap.limit, used: cap.used, remaining: cap.remaining },
    parent_hold: held, parent_cancelled: cancelled, empty_phone_rows: plan.empty_phone || [] };
  if (plan.refuse) return { ok: false, refused: plan.why, ...head, empty_phone_rows: plan.empty_phone || head.empty_phone_rows };
  if (dry) {
    const preview = plan.list.slice(0, 5).map(x => { const params = shabbatParams(x, d.cleanParam); return { name: x.name, params, body: renderBody(tpl.body, params) }; });
    return { ok: true, ...head, would_refuse_real: rem && !sub.completed_at ? 'first-send-not-completed' : !approved ? 'template-not-approved' : (plan.empty_phone || []).length ? 'guest-rows-with-empty-phone' : !windowOpen ? 'send-window-closed' : '',
      preview: { body_template: tpl.body || '', footer: tpl.footer || '', buttons: tpl.buttons && tpl.buttons.length ? tpl.buttons : SHABBAT_BUTTONS, guests: preview },
      counts: plan.counts, guests: plan.list.map(x => ({ ...x, phone: mask(x.phone) })) };
  }
  let sent = 0, failed = 0, heldStop = false; const results = [];
  for (const x of plan.list) {
    if (x.action !== 'send') { results.push({ ...x, phone: mask(x.phone) }); continue; }
    const gk = `${MARK}:${sub.token}:${x.phone}`;
    if (await env.RATE.get(gk).catch(() => null)) { results.push({ ...x, phone: mask(x.phone), action: 'skip', reason: 'already-sent' }); continue; }
    const params = shabbatParams(x, d.cleanParam);
    const wa = await d.sendTemplate(env, x.phone, tmplName, params, '', 'he', 'guests', { token: sub.token, wave: 'shabbat', name: params[0], who: 'שיר (' + SUBEVENT_KINDS[sub.kind].he + (rem ? ' · תזכורת' : '') + ')' });
    if (wa.ok) {
      sent++;
      await env.RATE.put(gk, JSON.stringify({ at: new Date().toISOString(), wamid: wa.id || '', tmpl: tmplName }), { expirationTtl: 120 * 86400 }).catch(() => {});
      if (wa.id) await env.RATE.put('shwamid:' + wa.id, sub.token, { expirationTtl: 60 * 86400 }).catch(() => {});
      await env.RATE.put('shctx:' + x.phone, sub.token, { expirationTtl: 14 * 86400 }).catch(() => {});
      await d.noteGuestSend(env, wa, sub.token, 'shabbat', x.phone, gk);
      results.push({ ...x, phone: mask(x.phone), result: 'sent', wamid: wa.id || '' });
    } else {
      failed++;
      results.push({ ...x, phone: mask(x.phone), result: wa.held ? 'held' : 'failed', error: String(wa.error || '').slice(0, 160) });
      if (wa.held) { heldStop = true; break; }
      /* 26/11 guest-name.js: the parent event sends without names and this template has no approved no-name form →
         the same answer for every guest: stop, no failure mark per guest (journal + Slack already said why) */
      if (wa.error === 'guest-name-hold') { heldStop = true; break; }
      const fk = `${FAIL}:${sub.token}:${x.phone}`;
      await env.RATE.put(fk, String((Number(await env.RATE.get(fk).catch(() => 0)) || 0) + 1), { expirationTtl: 30 * 86400 }).catch(() => {});
    }
  }
  await d.logEvent(env, { area: 'שליחה', action: 'תת-אירוע ' + SUBEVENT_KINDS[sub.kind].he + (rem ? ' · תזכורת אחת' : ' · הודעה אחת'), ok: !failed, review: !!failed, token: sub.parent, detail: `${sub.name} · נשלחו ${sent} · נכשלו ${failed} · ממתינים ${plan.counts.hold} · דולגו ${plan.counts.skip}` }).catch(() => {});
  return { ok: true, ...head, counts: { ...plan.counts, sent, failed }, held_stop: heldStop, guests: results };
}

/* ── the pacer half (04/11 "nothing depends on an open Claude session") ────
   Every pacer tick inside the send window: each sub-event that was STARTED by
   hand (started_at, or any shsent mark from before that field existed) and is
   not completed gets one more slice: max = min(25, cap room). When a slice
   leaves nothing held or failed (everyone left is sent/skipped) → completed_at,
   a change-log row and one Slack line. Never starts a sub-event on its own.
   Kill switch: auto:off:subevent_continue. */
export const SUB_SLICE = 25;
export async function continueSubevents(env, d) {
  if (await d.isOff(env, 'subevent_continue')) return { ok: true, skipped: 'off:subevent_continue' };
  const win = d.sendWindowState();
  if (!win.open || d.isNoContactDay(d.ilDate())) return { ok: true, skipped: 'window-closed', why: win.why || 'no-contact-day' };
  const all = await d.kvPrefix(env, 'subevent:').catch(() => ({}));
  const out = [];
  for (const [token, v] of Object.entries(all)) {
    let rec = null; try { rec = JSON.parse(v); } catch {}
    if (!rec || !rec.parent) continue;
    if (rec.completed_at) { const r = await continueReminder(env, { token, ...rec }, d); if (r) out.push(r); continue; }
    const sub = { token, ...rec };
    let started = !!rec.started_at;
    if (!started) started = Object.keys(await d.kvPrefix(env, `shsent:${token}:`).catch(() => ({}))).length > 0;
    if (!started) { out.push({ token: token.slice(0, 8), skipped: 'not-started' }); continue; }
    const cap = await d.guestCapacity(env).catch(() => ({ remaining: 0 }));
    const room = Math.max(0, Number(cap.remaining) || 0);
    if (!room) { out.push({ token: token.slice(0, 8), held: 'cap', remaining: 0 }); continue; }
    const r = await runSubeventSend(env, sub, { dry: false, max: Math.min(SUB_SLICE, room) }, d);
    if (r.deny || r.refused) { out.push({ token: token.slice(0, 8), refused: r.refused || r.error }); continue; }
    const c = r.counts || {};
    const row = { token: token.slice(0, 8), sent: c.sent || 0, failed: c.failed || 0, hold: c.hold || 0 };
    if (!rec.started_at) await markSub(env, sub, { started_at: new Date().toISOString(), started_by: 'legacy-marks' });
    if (!c.hold && !c.failed && !r.held_stop) {
      const total = Object.keys(await d.kvPrefix(env, `shsent:${token}:`).catch(() => ({}))).length;
      await markSub(env, sub, { completed_at: new Date().toISOString(), completed_sent: total });
      await d.recordChange(env, { kind: 'subevent', actor: 'system', summary_he: `${sub.name}: הושלם, נשלחו ${total}`, details: { token, parent: sub.parent, template: sub.template, sent: total } }).catch(() => {});
      await d.slackPost(env, `${sub.name}: הושלם, נשלחו ${total}`, { oneoff: true }).catch(() => {});   /* oneoff: completed once */
      row.completed = true; row.total = total;
    }
    out.push(row);
  }
  return { ok: true, subs: out };
}

/* the reminder half of the pacer (04/11): a completed sub-event with reminder_at
   whose IL time has come (or a wave already started) gets one slice per tick,
   same cap/window gates; done → reminder_completed_at + change-log + Slack.
   Kill switch auto:off:subevent_reminder (subevent_continue stops both). */
async function continueReminder(env, sub, d) {
  const nowIl = d.ilNow ? d.ilNow() : ilStamp();
  if (!reminderDue(sub, nowIl)) return sub.reminder_at && !sub.reminder_completed_at && !sub.reminder_cancelled_at ? { token: sub.token.slice(0, 8), phase: 'reminder', skipped: 'not-yet', at: sub.reminder_at } : null;
  const t8 = sub.token.slice(0, 8);
  if (await d.isOff(env, 'subevent_reminder')) return { token: t8, phase: 'reminder', skipped: 'off:subevent_reminder' };
  const cap = await d.guestCapacity(env).catch(() => ({ remaining: 0 }));
  const room = Math.max(0, Number(cap.remaining) || 0);
  if (!room) return { token: t8, phase: 'reminder', held: 'cap', remaining: 0 };
  const r = await runSubeventSend(env, sub, { dry: false, max: Math.min(SUB_SLICE, room), phase: 'reminder' }, d);
  if (r.deny || r.refused) return { token: t8, phase: 'reminder', refused: r.refused || r.error };
  const c = r.counts || {};
  const row = { token: t8, phase: 'reminder', sent: c.sent || 0, failed: c.failed || 0, hold: c.hold || 0 };
  if (!sub.reminder_started_at) await markSub(env, sub, { reminder_started_at: new Date().toISOString(), reminder_started_by: 'schedule' });
  if (!c.hold && !c.failed && !r.held_stop) {
    const total = Object.keys(await d.kvPrefix(env, `shrem:${sub.token}:`).catch(() => ({}))).length;
    await markSub(env, sub, { reminder_completed_at: new Date().toISOString(), reminder_sent: total });
    await d.recordChange(env, { kind: 'subevent', actor: 'system', summary_he: `${sub.name}: תזכורת הושלמה, נשלחו ${total}`, details: { token: sub.token, parent: sub.parent, phase: 'reminder', template: r.template, sent: total } }).catch(() => {});
    await d.slackPost(env, `${sub.name}: תזכורת הושלמה, נשלחו ${total}`, { oneoff: true }).catch(() => {});   /* oneoff: completed once */
    row.completed = true; row.total = total;
  }
  return row;
}

/* GET /api/subevent-summary?token=<sub> — client-safe (the token is the key,
   like the dashboard). Names and statuses only, no phones. */
export async function handleSubeventSummary(request, env, origin, d) {
  const u = new URL(request.url);
  const sub = await getSub(env, String(u.searchParams.get('token') || '').trim());
  if (!sub) return d.deny(404, 'unknown-subevent', origin);
  const raw = await d.snapshotCached(env);
  if (!raw) return d.deny(502, 'reader-failed', origin);
  const ev = d.eventRowOf(raw, sub.parent) || [];
  const rows = parentGuests(raw, sub.parent, d.normPhone);
  /* 04/12: the five reads run together; four of them need the key names only (was ~500 reads in a row, 23 s) */
  const keysOf = (prefix) => (d.kvPrefixKeys ? d.kvPrefixKeys(env, prefix) : d.kvPrefix(env, prefix).then(Object.keys)).catch(() => []);
  const [recs, sentKeys, wstKeys, failKeys, remKeys] = await Promise.all([
    (d.kvPrefixPar || d.kvPrefix)(env, `shrsvp:${sub.token}:`),
    keysOf(`shsent:${sub.token}:`), keysOf(`wst:${sub.token}:shabbat:`), keysOf(`shfail:${sub.token}:`), keysOf(`shrem:${sub.token}:`)]);
  const rsvps = {}; for (const [ph, v] of Object.entries(recs)) { try { rsvps[ph] = JSON.parse(v); } catch {} }
  const triedKeys = [...wstKeys, ...failKeys];   /* a failed send is not "scheduled" */
  const closed = !!sub.completed_at;
  const sum = summarizeShabbat(rows, rsvps, new Set([...sentKeys, ...triedKeys]), closed);   /* 29/11: nothing sent yet = מתוזמן לשליחה */
  const sentN = sentKeys.length;
  const remN = remKeys.length;
  const reminder = { at: sub.reminder_cancelled_at ? '' : (sub.reminder_at || ''), started_at: sub.reminder_started_at || '', completed_at: sub.reminder_completed_at || '', sent: remN };
  /* 28/11 terms.js: the words follow the parent event's flag */
  return d.okJson({ ok: true, subevent: termsSubevent({ token: sub.token, kind: sub.kind, kind_he: SUBEVENT_KINDS[sub.kind].he, name: sub.name, parent: sub.parent, hosts: String(ev[34] || '').trim(), sent: sentN, reminder, ...(closed ? { unsent_he: UNSENT_HE } : {}), ...sum }, await termsOf(env, sub.parent)) }, origin);
}

/* the inbound hook: returns true when the message was handled here */
export async function handleShabbatInbound(env, { sub, from, text, say, normPhone, logEvent }) {
  const p = normPhone(from);
  const k = `shrsvp:${sub}:${p}`;
  let prev = null; try { prev = JSON.parse((await env.RATE.get(k)) || 'null'); } catch {}
  let parsed = parseShabbatText(text);
  /* a bare number only means a count when we asked for one */
  if (parsed && !parsed.status && parsed.n && !(prev && prev.await)) parsed = { n: parsed.n };
  if (!parsed) { if (!prev || prev.await) { await say('לא הבנו 🙂 אפשר לענות: עם לינה / בלי לינה / לא מגיעים'); return true; } return false; }
  const { rec, reply } = applyShabbatReply(prev, parsed, text);
  await env.RATE.put(k, JSON.stringify(rec), { expirationTtl: 120 * 86400 });
  if (!shabbatOpen(rec)) await env.RATE.delete('shctx:' + p).catch(() => {});
  else await env.RATE.put('shctx:' + p, sub, { expirationTtl: 14 * 86400 }).catch(() => {});
  await say(reply);
  await logEvent(env, { area: 'ווצאפ', action: 'תת-אירוע · תשובת אורח: ' + (STATUS_HE[rec.status] || rec.status), ok: true, phone: p, token: sub, detail: `"${String(text).slice(0, 80)}"${rec.n ? ' · ' + rec.n : ''}` }).catch(() => {});
  return true;
}

/* the admin send-board row(s): one per sub-event, its single message type.
   Read-only. token filter matches the sub OR its parent (8+ chars). */
export async function subeventBoard(env, raw, { kvPrefix, normPhone, token = '' }) {
  const all = await kvPrefix(env, 'subevent:').catch(() => ({}));
  const out = [];
  for (const [sub, v] of Object.entries(all)) {
    let r = null; try { r = JSON.parse(v); } catch {}
    if (!r || !r.parent) continue;
    if (token && !sub.startsWith(token.slice(0, 8)) && !r.parent.startsWith(token.slice(0, 8))) continue;
    const rows = parentGuests(raw, r.parent, normPhone);
    const phones = [...new Set(rows.map(g => g.phone).filter(Boolean))];
    const [sentM, wst, replies] = await Promise.all([kvPrefix(env, `shsent:${sub}:`), kvPrefix(env, `wst:${sub}:shabbat:`), kvPrefix(env, `shrsvp:${sub}:`)]);
    const t = { invited: phones.length, sent: 0, delivered: 0, read: 0, failed: 0, pending: 0, replied: 0 };
    for (const p of phones) {
      const st = wst[p];
      if (sentM[p]) t.sent++; else t.pending++;
      if (st === 'delivered') t.delivered++;
      else if (st === 'read') { t.delivered++; t.read++; }
      else if (st === 'failed') t.failed++;
      if (replies[p]) t.replied++;
    }
    out.push({ token: sub, parent: r.parent, name: r.name, kind: r.kind, template: r.template, empty_phone_rows: rows.filter(g => !g.phone).length,
      types: [{ key: r.kind, he: (SUBEVENT_KINDS[r.kind] || {}).type_he || r.kind, ...t }] });
  }
  return out;
}
