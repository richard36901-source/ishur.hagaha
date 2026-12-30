/* ============================================================================
   ishur.io · client-file.js · the client's file ("תיק לקוח", 28/11/2026, Richard)
   ----------------------------------------------------------------------------
   "ואיפה נמצא תיעוד מלא של לקוח? … ממש ציר זמן מלא שלו … שאם נגיד הוא יגיד 'לא עשיתי את השינוי הזה,
    זה אתם' אז נוכל להוכיח שזה הוא, ואפילו לשלוח לו תיעוד."

   One time-ordered record of ONE client, put together from what the system already keeps:
     chat        log:<phone>:<ts>            Noa's line (ch 'client') only; no TTL
     audit       stream:<day>:<ms>:<rand>    board actions (client / team on the client's board), journal rows,
                                             payments, calls with the client's phone, lead history, consent lines; 400 days
     team        act:<day>:…                 what a signed-in team member did for this event (metadata only); 180 days
     app         appev:<day>:<uid>:…         the client's app sessions; 400 days
     anchors     token: paid: invoice: uploaded: clientstop: customtmpl: consentok: listfp: crm:n: crm:a: leadx: teamissueidx

   POST /api/client-file   { admin_key, token | phone, op?: 'timeline' (default) | 'export' | 'media' | 'archive' }
     timeline: { before?: 'YYYYMMDD', cursor?, days?, kinds?: [], actor?, only_client?, disputes?, q?, budget? }
       → { ok, identity, stamps, entries[], range:{from,to}, partial, cursor, incomplete_days[], ops, sources, retention }
     export:   { ids?: [], from?, to?, preset?: 'changes'|'all', … } → { ok, doc_id, sha256, filename, html, count }
     media:    { media_id | call_id } → { ok, url, expires }       a signed link, MEDIA_LINK_MIN minutes
     archive:  { days?: n }  (role admin) → runs the archive pass now
   GET  /api/client-file/media?id=&e=&s=      the signed link: a chat attachment (R2 copy first, Meta second)

   Who may: a signed-in team member with role admin or client_comms (the gate puts the user in x-ishur-user), or the
   bare admin key from a script. EVERY request is written to the audit stream with who asked and for which client.

   Entry: { id, at, ts, kind, actor:{type: client|team|system|guest, name, id, via, session, ip, ua, country, verified},
            title_he, detail, change:{before, after, source: 'recorded'|'derived'}|null, refs:{}, media:[], message?, call?,
            evidence_strength: 'chain' | 'hashed' | 'recorded' | 'derived' | 'weak', dispute, source }

   Speed: a day that the archive pass has sealed is read from R2 (one object per client per day); an open day is read
   from KV by list() metadata (only this client's records are fetched). Every KV / R2 operation is counted against the
   request's budget; when it runs out the answer is partial and carries a cursor. A slow or failing source never holds
   the answer: it is named in `sources` and the rest is returned.

   Retention (docs/CLIENT-FILE-2026-11-28.md): the audit stream lives 400 days, the terms promise 7 years. archiveTick()
   (the daily cron) copies every finished day to R2, one object per client per day under clientfile/<subject>/<YYYY-MM>/,
   written once and never rewritten, and keeps the bytes of chat attachments (Meta serves them for a few weeks only).
   ========================================================================== */

import { rolesOf } from './roles.js';
import { normEmail } from './auth.js';
import { uidFor } from './app-events.js';
import { refundsOf, refundLine } from './refunds.js';   /* 16/12 a refund is part of the client's record */

export const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const ALLOWED_ROLES = ['admin', 'client_comms'];
export const DEFAULT_BUDGET = 1200;
export const MAX_BUDGET = 4000;
export const DEFAULT_DAYS = 14;
export const MAX_DAYS = 45;
export const MAX_ENTRIES = 600;
export const MEDIA_LINK_MIN = 30;
export const AUDIT_START = '20261022';          /* the first day the audit stream has */
export const SEAL_AFTER_DAYS = 2;               /* a day is archived once it is over by two days (late webhooks) */
export const ARCHIVE_PREFIX = 'clientfile/';
export const ARCH_MARK = 'cfarch:';             /* KV cfarch:<YYYYMMDD> = {at, subjects, records}: this day is in R2 */
export const BLIND_MAX = 300;                    /* more records than this without list() metadata on one day: left to the archive pass */
export const ARCHIVE_RUN_CAP = 18000;            /* KV + R2 + Meta operations of one archive run, all days together */
export const MEDIA_MAX_BYTES = 25 * 1024 * 1024;
const BULK = new Set(['wa_out', 'wa_status', 'call']);         /* sends and calls to the guests: counted, not listed */
const SKIP_KINDS = new Set(['cron', 'slack', 'system', 'meta']);

const CREDIT_HE = { referral: 'הפניית חבר', review_google: 'ביקורת בגוגל', review_video: 'סרטון המלצה', review_text: 'המלצה בכתב' };
export const KIND_HE = {
  message: 'הודעה', call: 'שיחה', action: 'פעולה בלוח', view: 'כניסה ללוח', login: 'כניסה לאזור האישי', payment: 'תשלום',
  invoice: 'חשבונית', consent: 'אישור תקנון', upload: 'רשימת מוזמנים', note: 'הערת צוות', task: 'משימת צוות', lead: 'ליד',
  service: 'שירות לאורחים', app: 'אפליקציה', team: 'פעולת צוות', guest: 'אורח', system: 'מערכת',
};
/* what a dispute is usually about: settings, wording, dates, the list, a stop, a purchase, the terms */
const DISPUTE_PATHS = new Set(['/api/send-date', '/api/custom-template', '/api/event-settings', '/api/event-change', '/api/client-stop',
  '/api/guest-add', '/api/guest-edit', '/api/guest-delete', '/api/guest-rsvp', '/api/addon-pay', '/api/media', '/api/event', '/api/seatplan', '/api/design-flow']);
const DISPUTE_TEXT = /דחה את האירוע|ביטל|החזיר|החליף את רשימת|קובץ תוספת|הוסיף מוזמן|ערך פרטי אורח|הגדרות מתקדמות|תבנית בהתאמה|כפתור העצירה|עצירת הלקוח|מועד שליחה|אישר אורח ידנית|תיקן\/ה תשובת/;
const PATH_HE = {
  '/api/send-date': 'שינוי מועד שליחה', '/api/custom-template': 'נוסח הזמנה בהתאמה אישית', '/api/seatplan': 'סידור הושבה',
  '/api/media': 'תמונת/וידאו הזמנה', '/api/guest-edit': 'עריכת פרטי אורח', '/api/guest-add': 'הוספת אורח', '/api/guest-rsvp': 'עדכון תשובת אורח', '/api/guest-delete': 'מחיקה / שחזור של מוזמן',
  '/api/addon-pay': 'רכישת תוספת/שדרוג', '/api/event-settings': 'שינוי הגדרות האירוע', '/api/event-change': 'שינוי באירוע (דחייה / ביטול / החזרה)',
  '/api/client-stop': 'עצירת השליחות (כפתור העצירה)', '/api/design-flow': 'עיצוב הזמנה', '/api/checkin': 'סימון הגעה ביום האירוע',
  '/api/referral': 'הפניית חבר', '/api/interest': 'התעניינות במתנות באשראי', '/api/event': 'שמירת פרטי האירוע',
  '/api/invite-style': 'בחירת סגנון ההזמנה', '/api/giftlinks': 'קישורי מתנה (ביט / פייבוקס)', '/api/guest-lang': 'שפת ההודעות לאורח', '/api/venue-commit': 'אישור כמות מול האולם', '/api/account/board-pin': 'קוד הכניסה ללוח',
};

/* A board record is the REQUEST the server received, not its outcome. It is listed as a change only when the request
   itself is one: several routes answer a read and a write on the same path. Everything else is a visit, never a change. */
const ALWAYS = () => true;
export const CHANGE_IF = {
  '/api/send-date': ALWAYS, '/api/custom-template': ALWAYS, '/api/event-change': ALWAYS, '/api/client-stop': ALWAYS, '/api/guest-edit': ALWAYS,
  '/api/guest-rsvp': ALWAYS, '/api/addon-pay': ALWAYS, '/api/seatplan': ALWAYS, '/api/media': ALWAYS, '/api/venue-commit': ALWAYS, '/api/account/board-pin': ALWAYS,
  '/api/guest-add': b => !b.query,
  '/api/guest-delete': b => (b.action === 'delete' || b.action === 'restore') && b.dry !== true,
  '/api/event-settings': b => !!(b.settings && typeof b.settings === 'object'),
  '/api/invite-style': b => b.style !== undefined,
  '/api/guest-lang': b => !!b.mode,
  '/api/giftlinks': b => typeof b.bit === 'string' || typeof b.paybox === 'string' || typeof b.on === 'boolean',
  '/api/design-flow': b => !!b.action && b.action !== 'state',
};
export const isChangeRequest = (path, body) => !!(CHANGE_IF[path] && CHANGE_IF[path](body && typeof body === 'object' ? body : {}));

/* ── §1 pure helpers ─────────────────────────────────────────────────────── */
export const digits = s => String(s || '').replace(/\D/g, '');
export function normPhone(raw) { let d = digits(raw); if (d.startsWith('972')) return d; if (d.startsWith('0')) return '972' + d.slice(1); return d; }
export const localPhone = p => { const d = normPhone(p); return d.startsWith('972') ? '0' + d.slice(3) : d; };
/* every way a phone is written in the stream (Grow sends 05…, WhatsApp 9725…) */
export const phoneForms = p => { const n = normPhone(p); return n ? [...new Set([n, localPhone(n), '+' + n])] : []; };
export function maskPhone(p) { const d = localPhone(p); return d.length >= 7 ? d.slice(0, 3) + '•••••' + d.slice(-2) : '•••'; }
const PHONE_RX = /(?:\+?972[\s-]?|0)5\d(?:[\s-]?\d){7}/g;
/* free text: every phone that is not the client's own is masked (a guest's number sits inside details and bodies) */
export function maskText(s, own = new Set()) {
  return String(s == null ? '' : s).replace(PHONE_RX, m => (own.has(normPhone(m)) ? m : maskPhone(m)));
}
const EMAIL_RX = /([A-Za-z0-9._%+-]+)@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/* what a document for the client may say: no phone of anybody else, no e-mail address of a team member */
export const outText = (s, own) => maskText(s, own).replace(EMAIL_RX, '$1');
/* the team's own working records: never in a document made for the client */
export const INTERNAL_KINDS = new Set(['note', 'task', 'team', 'lead', 'system', 'service', 'app']);
export function maskDeep(v, own) {
  if (typeof v === 'string') return outText(v, own);
  if (Array.isArray(v)) return v.map(x => maskDeep(x, own));
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = maskDeep(v[k], own); return o; }
  return v;
}
export const ilDay = (ts = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts)).replace(/-/g, '');
export const dayIso = d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
export const addDays = (d, n) => new Date(Date.parse(dayIso(d) + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
export function ilStamp(ts) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date(ts));
  const g = t => (p.find(x => x.type === t) || {}).value || '';
  return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}:${g('second')}`;
}
export async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
/* JSON with the keys in order: the same content always hashes the same */
export function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cut = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const jparse = (v, d = null) => { try { const x = JSON.parse(v); return x == null ? d : x; } catch { return d; } };

/* the budget: every KV / R2 operation of a request is taken from it */
export function makeBudget(n) {
  const b = { total: n, left: n, used: 0, take(k = 1) { if (b.left < k) return false; b.left -= k; b.used += k; return true; } };
  return b;
}
export const encodeCursor = o => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
export function decodeCursor(s) {
  try { const o = JSON.parse(atob(String(s || '').replace(/-/g, '+').replace(/_/g, '/'))); return o && /^\d{8}$/.test(String(o.b || '')) ? o : null; } catch { return null; }
}
export const archiveKey = (subject, day) => `${ARCHIVE_PREFIX}${subject}/${day.slice(0, 4)}-${day.slice(4, 6)}/${day.slice(6, 8)}.json`;
export const dayObjectKey = day => archiveKey('_day', day);
export const mediaKey = id => `${ARCHIVE_PREFIX}media/${id}`;

/* ── §2 actors ───────────────────────────────────────────────────────────── */
const reqCtx = r => ({ ip: String(r.ip || ''), ua: String(r.ua || ''), country: String(r.country || ''), geo: String(r.geo || '') });
/* a board action: WHO, from the record's own fields. Team actions on the client's board are kind 'admin'
   (data.actor_kind 'admin-on-client'). Before 25/11/2026 the record did not say who: such a row is marked unverified,
   because a team member working on the client's board was written down as the client. */
export function boardActor(r) {
  const d = r.data || {};
  const base = reqCtx(r);
  if (d.actor_kind === 'admin-on-client' || r.area === 'צוות בלוח לקוח' || d.staff) {
    return { type: 'team', name: String(d.staff || '').replace(/@.*$/, '') || String(d.actor || 'צוות').replace(/^צוות:\s*/, ''), id: String(d.staff || ''), via: 'board', session: '', verified: true, ...base };
  }
  if (d.actor_kind === 'client') return { type: 'client', name: 'הלקוח', id: '', via: d.via === 'pin' ? 'pin' : 'link', session: String(d.session || ''), verified: true, ...base };
  if (r.kind === 'guest') return { type: 'guest', name: 'אורח', id: '', via: 'link', session: '', verified: true, ...base };
  return { type: 'client', name: 'הלקוח', id: '', via: 'link', session: '', verified: false, ...base };
}
export const actorBadge = a => (!a ? 'מערכת' : a.type === 'client' ? 'הלקוח' : a.type === 'team' ? 'צוות: ' + (a.name || 'צוות') : a.type === 'guest' ? 'אורח' : 'מערכת' + (a.name && a.name !== 'מערכת' ? ' · ' + a.name : ''));
const SYS = name => ({ type: 'system', name: name || 'מערכת', id: '', via: '', session: '', ip: '', ua: '', country: '', verified: true });
const TEAM = (name, id = '') => ({ type: 'team', name: name || 'צוות', id, via: '', session: '', ip: '', ua: '', country: '', verified: true });

/* ── §3 one source row → one entry ───────────────────────────────────────── */
const entry = (o) => ({ change: null, refs: {}, media: [], detail: '', dispute: false, evidence_strength: 'recorded', ...o, at: new Date(o.ts).toISOString() });
/* the request's fields in words a client can read (a field with no name here keeps its own) */
const FIELD_HE = { send: 'שליחה', date: 'תאריך', time: 'שעה', name: 'שם', phone: 'טלפון', seats: 'מקומות', party: 'מספר מגיעים', gid: 'מזהה אורח', guest_id: 'מזהה אורח', action: 'פעולה', text: 'נוסח', body: 'נוסח', reason: 'סיבה', note: 'הערה', mode: 'מצב', rsvp: 'תשובה', outcome: 'תשובה', table: 'שולחן', group: 'קבוצה', new_date: 'תאריך חדש', kind: 'סוג', addon: 'תוספת', amount: 'כמות', query: 'בדיקה' };
const VALUE_HE = { invite: 'הזמנה', reminder: 'תזכורת', dayof: 'יום האירוע', thanks: 'תודה', postpone: 'דחייה', cancel: 'ביטול', restore: 'החזרה', yes: 'מגיע', no: 'לא מגיע', maybe: 'אולי', true: 'כן', false: 'לא' };
export function bodyLine(body) {
  if (!body || typeof body !== 'object') return '';
  const skip = /^(token|sig|nonce|stamp_ts|app|ph|t|admin_key|board_session|view|lang)$/;
  const val = v => (typeof v === 'object' ? JSON.stringify(v) : (VALUE_HE[String(v)] || String(v)));
  return Object.keys(body).filter(k => !skip.test(k) && body[k] !== '' && body[k] != null).map(k => `${FIELD_HE[k] || k}: ${val(body[k])}`).join(' · ');
}
/* "old → new" inside a journal line */
export function recordedChange(detail) {
  const s = String(detail || '');
  const i = s.indexOf(' → ');
  if (i < 0) return null;
  return { before: s.slice(0, i).trim(), after: s.slice(i + 3).trim(), source: 'recorded' };
}

/* ctx: { token, phones:Set (972 form), names:{}, } */
export function fromStream(r, ctx) {
  if (!r || !r.ts) return null;
  const d = r.data || {};
  const id = 's' + r.ts + '_' + String(r.id || '').split('-').pop();
  const ph = normPhone(r.phone);
  const mine = ph && ctx.phones.has(ph);
  const refs = { audit: r.id || '', hash: r.hash || '' };
  const strength = r.hash ? 'hashed' : 'recorded';
  const kind = String(r.kind || '');
  if (SKIP_KINDS.has(kind)) return null;

  if ((kind === 'client' || kind === 'guest' || (kind === 'admin' && (r.area === 'צוות בלוח לקוח' || d.actor_kind))) && (d.path || /צפייה בלוח/.test(r.action || ''))) {
    const actor = boardActor(r);
    if (/צפייה בלוח הבקרה/.test(r.action || '')) {
      return entry({ id, ts: r.ts, kind: 'view', actor, title_he: 'כניסה ללוח הבקרה', detail: d.referer ? 'מגיע מ: ' + cut(d.referer, 120) : '', refs, evidence_strength: strength, source: 'audit' });
    }
    const path = String(d.path || '');
    const what = String(r.action || '').replace(/^(👤|🛠)\s*/, '').replace(/^.*? · /, '');
    if (d.chain_hash) refs.chain = d.chain_hash;
    const change = isChangeRequest(path, d.body);
    if (!change && actor.type !== 'guest') {
      /* a read on a board route (a quota check, a price quote, opening a tab): a visit, not a change */
      return entry({ id, ts: r.ts, kind: 'view', actor, title_he: 'פנייה מהלוח: ' + (what || path.replace('/api/', '')), detail: bodyLine(d.body), refs, path, evidence_strength: strength, source: 'audit' });
    }
    return entry({ id, ts: r.ts, kind: actor.type === 'guest' ? 'guest' : 'action', actor, title_he: PATH_HE[path] || what || path, detail: bodyLine(d.body) || cut(r.detail, 600),
      refs, path, request: true, body: d.body && typeof d.body === 'object' ? d.body : null, dispute: DISPUTE_PATHS.has(path) || change,
      evidence_strength: !actor.verified ? 'weak' : d.chain_hash ? 'chain' : strength, source: 'audit' });
  }
  if (kind === 'wa_in' || kind === 'wa_out') {
    if (!mine) return null;
    return entry({ id, ts: r.ts, kind: 'message', actor: kind === 'wa_in' ? { ...SYS(), type: 'client', name: 'הלקוח' } : SYS('נועה'), title_he: kind === 'wa_in' ? 'הודעה מהלקוח' : 'הודעה ללקוח',
      detail: cut(r.detail, 1000), message: { dir: kind === 'wa_in' ? 'in' : 'out', type: 'text', text: cut(r.detail, 1000), status: r.ok === false ? 'failed' : '', template: String(d.template || '') },
      refs: { ...refs, wamid: String(d.wamid || '') }, evidence_strength: strength, source: 'audit' });
  }
  if (kind === 'wa_status') return null;   /* folded into the message it belongs to (mergeTimeline) */
  if (kind === 'call') {
    const rep = d.kind === 'rep';
    /* an inbound call's row carries OUR number as its phone; the caller is data.from (written since 29/11/2026) */
    const inbound = !!d.from && ctx.phones.has(normPhone(d.from));
    if (!mine && !inbound && d.ref_token !== ctx.token) return null;
    const cid = String(d.call_id || d.id || '');
    return entry({ id, ts: r.ts, kind: 'call', actor: rep ? TEAM(d.rep_name || d.rep_email || 'נציג', d.rep_email || '') : SYS(d.agent || 'שיר'),
      title_he: rep ? 'שיחת נציג עם הלקוח' : inbound ? 'הלקוח התקשר (' + (d.agent || 'סוכנת קולית') + ' ענתה)' : 'שיחה עם הלקוח (' + (d.agent || 'סוכנת קולית') + ')', detail: cut(d.summary || r.detail, 800), inbound,
      call: { id: cid, duration_s: Number(d.duration_s) || 0, outcome: String(d.outcome || ''), answer: String(d.answer || ''), agent: String(d.agent || ''), has_recording: !!d.recording, recording_name: String(d.recording_name || ''), summary: String(d.summary || ''), transcript: String(d.transcript || (rep ? '' : r.detail) || '') },
      refs: { ...refs, call: cid }, evidence_strength: d.recording ? 'hashed' : strength, source: 'audit' });
  }
  if (kind === 'pay') {
    const ipn = (d.ipn && typeof d.ipn === 'object') ? d.ipn : {};
    return entry({ id, ts: r.ts, kind: 'payment', actor: { ...SYS('Grow'), ...reqCtx({}) }, title_he: cut(String(r.action || 'תשלום').replace(/^💳\s*/, ''), 120), detail: cut(r.detail, 400),
      refs: { ...refs, pay: String(ipn.asmachta || ipn.transactionId || '') }, dispute: true, evidence_strength: strength, source: 'audit' });
  }
  if (kind === 'lead') {
    const m = d.monday || {};
    return entry({ id, ts: r.ts, kind: 'lead', actor: m.user ? TEAM(String(m.user)) : SYS('מאנדיי'), title_he: cut(r.action || 'עדכון ליד', 140), detail: cut(r.detail, 600),
      change: m.previous != null && m.value != null ? { before: typeof m.previous === 'object' ? JSON.stringify(m.previous) : String(m.previous), after: typeof m.value === 'object' ? JSON.stringify(m.value) : String(m.value), source: 'recorded' } : null,
      refs, evidence_strength: strength, source: 'audit' });
  }
  if (kind === 'consent') {
    return entry({ id, ts: r.ts, kind: 'consent', actor: { type: /הלקוח/.test(r.action || '') ? 'client' : 'system', name: /הלקוח/.test(r.action || '') ? 'הלקוח' : 'מערכת', id: '', via: '', session: '', verified: true, ...reqCtx({ ip: d.ip || r.ip, ua: r.ua, country: r.country }) },
      title_he: cut(r.action || 'אישור תקנון', 140), detail: cut(r.detail, 500), refs: { ...refs, consent: String(d.consent_id || ''), chain: String(d.chain_hash || ''), terms: String(d.terms || '') }, dispute: true, evidence_strength: 'chain', source: 'audit' });
  }
  if (kind === 'event') {
    const area = String(r.area || ''), act = String(r.action || '');
    if (area === 'לידים' && /^ניסינו להשיג/.test(act)) {
      /* a press on "ניסינו להשיג" (tried-reach.js): who pressed is in the detail ("מי: …") */
      const whoM = /מי: ([^·]+)/.exec(String(r.detail || ''));
      const picked = /הליד (בחר|כתב)/.test(act);
      return entry({ id, ts: r.ts, kind: 'lead', actor: picked ? { ...SYS(), type: 'client', name: 'הלקוח', verified: true } : whoM ? TEAM(whoM[1].trim().replace(/@.*$/, '')) : SYS(), title_he: cut(act, 160), detail: cut(r.detail, 600), refs, evidence_strength: strength, source: 'audit' });
    }
    const byClient = /^(הלקוח|המארח)/.test(act);
    const byTeam = /צוות|תיקן\/ה|ע"י הצוות/.test(act);
    const actor = area === 'אזור אישי' ? { type: 'client', name: 'הלקוח', id: '', via: 'pin', session: '', verified: true, ...reqCtx(r) }
      : byTeam ? { ...TEAM(act.replace(/^צוות:\s*/, '').split(' ')[0] || 'צוות'), ...reqCtx(r) } : byClient ? { type: 'client', name: 'הלקוח', id: '', via: '', session: '', verified: false, ...reqCtx(r) } : SYS();
    const k = area === 'אזור אישי' ? 'login' : /^(תשלום|חשבוניות)$/.test(area) ? (area === 'חשבוניות' ? 'invoice' : 'payment') : area === 'העלאה' ? 'upload' : area === 'תקנון' ? 'consent' : (byClient || byTeam || /^(לוח לקוח|לוח|אירוע)$/.test(area)) ? 'action' : 'system';
    return entry({ id, ts: r.ts, kind: k, actor, title_he: cut(act, 160), detail: cut(r.detail, 800), change: recordedChange(r.detail), refs, journal: true,
      dispute: DISPUTE_TEXT.test(act) || k === 'payment' || k === 'upload', evidence_strength: byClient && !actor.verified ? 'recorded' : strength, source: 'audit' });
  }
  if (kind === 'admin') {
    const who = String(d.user || d.who || '');
    const bot = /^Claude/.test(String(r.action || ''));
    return entry({ id, ts: r.ts, kind: 'team', actor: bot ? SYS('בדיקה אוטומטית') : { ...TEAM(who.replace(/@.*$/, '') || 'צוות', who), ...reqCtx(r) }, title_he: cut(r.action || 'פעולת אדמין', 160), detail: cut(r.detail, 500), refs, evidence_strength: strength, source: 'audit' });
  }
  return entry({ id, ts: r.ts, kind: 'system', actor: SYS(), title_he: cut(r.action || kind, 160), detail: cut(r.detail, 400), refs, evidence_strength: strength, source: 'audit' });
}

/* one chat row (log:<phone>:<ts>) → a message entry. Only Noa's line is the client's own chat. */
export function fromLog(phone, ts, m) {
  if (!m || (m.ch && m.ch !== 'client')) return null;
  const out = m.dir === 'out';
  const actor = !out ? { ...SYS(), type: 'client', name: 'הלקוח', id: normPhone(phone) }
    : m.who ? TEAM(String(m.who), m.phone_app ? 'phone-app' : '') : SYS(m.tmpl ? 'הודעת מערכת' : 'נועה');
  const md = m.media && typeof m.media === 'object' && (m.media.id || m.media.url) ? [{ kind: String(m.media.kind || m.type || 'file'), id: String(m.media.id || ''), mime: String(m.media.mime || ''), name: String(m.media.name || ''), url: m.media.id ? '' : String(m.media.url || '') }] : [];
  const text = String(m.text || m.caption || '');
  return entry({ id: 'm' + ts + '_' + normPhone(phone).slice(-4), ts: Number(ts), kind: 'message', actor,
    title_he: out ? (m.tmpl ? 'הודעת מערכת ללקוח' : 'הודעה ללקוח') : (md.length ? 'הלקוח שלח קובץ' : 'הודעה מהלקוח'),
    detail: cut(text, 1000), media: md,
    message: { dir: out ? 'out' : 'in', type: String(m.type || 'text'), text: cut(text, 4000), status: String(m.status || (m.ok === false ? 'failed' : '')), template: String(m.tmpl || ''), error: String(m.error || ''), buttons: Array.isArray(m.buttons) ? m.buttons.map(b => String((b && b.text) || '')).filter(Boolean) : [], caption: String(m.caption || '') },
    refs: { log: 'log:' + phone + ':' + ts, wamid: String(m.id || m.wid || '') }, evidence_strength: 'recorded', source: 'chat' });
}

/* ── §4 merge ────────────────────────────────────────────────────────────── */
const DERIVE_KEY = { '/api/send-date': b => 'send:' + (b.send || ''), '/api/event-settings': () => 'settings', '/api/custom-template': b => 'tmpl:' + (b.kind || b.slot || ''), '/api/guest-edit': b => 'g:' + (b.gid || b.guest_id || b.phone || '') };
/* entries of several sources → one list, newest first:
   · the chat row is the message; the audit row of the same message (same WhatsApp id, or the same direction within
     8 seconds) only adds its reference; delivery reports are folded into the message
   · a board action and the journal line it produced (within 6 seconds) are one entry; the line's "old → new" is kept
   · where nothing recorded the old value, it is taken from the previous action of the same kind and marked 'derived' */
export function mergeTimeline(entries, statuses = []) {
  const list = entries.filter(Boolean);
  const chat = list.filter(e => e.source === 'chat');
  /* 16/12: a refund is one entry, on the day it was given (the refund record). The journal line written when it was recorded
     ("… · נרשם") is the same fact: its audit reference is kept on the entry and the line is not shown a second time. */
  const refundBy = new Map(list.filter(e => e.source === 'refund').map(e => [e.title_he, e]));
  const byWamid = new Map(chat.filter(e => e.refs.wamid).map(e => [e.refs.wamid, e]));
  const out = [];
  for (const e of list) {
    if (e.journal && e.kind === 'payment' && refundBy.size) { const r = refundBy.get(String(e.title_he || '').replace(/ · נרשם$/, '')); if (r) { if (e.refs && e.refs.audit) r.refs.audit = e.refs.audit; continue; } }
    if (e.kind === 'message' && e.source === 'audit') {
      let m = e.refs.wamid ? byWamid.get(e.refs.wamid) : null;
      if (!m) m = chat.find(c => c.message.dir === e.message.dir && Math.abs(c.ts - e.ts) <= 8000 && !c.refs.audit);
      if (m) { m.refs.audit = e.refs.audit; m.refs.hash = e.refs.hash; if (e.refs.hash) m.evidence_strength = 'hashed'; continue; }
    }
    out.push(e);
  }
  for (const s of statuses) {
    const m = s.wamid ? byWamid.get(s.wamid) : null;
    if (m) { (m.message.trail = m.message.trail || []).push({ status: s.status, at: new Date(s.ts).toISOString() }); if (s.status === 'read' || (s.status === 'delivered' && m.message.status !== 'read') || s.status === 'failed') m.message.status = s.status; }
  }
  /* a board request and the journal line(s) it produced within a few seconds are ONE entry. The journal line says what
     happened ("הלקוח דחה את האירוע") but not who pressed: the actor is the board record's. A journal line with no board
     record beside it keeps the actor its wording names, marked as not verified. */
  const actions = out.filter(e => e.kind === 'action' && e.path).sort((a, b) => a.ts - b.ts);
  const drop = new Set();
  for (const j of out) {
    if (!j.journal || !(j.kind === 'action' || j.kind === 'upload')) continue;
    let a = null;
    for (const x of actions) { if (x.ts <= j.ts + 1500 && j.ts - x.ts <= 6000 && (!a || Math.abs(j.ts - x.ts) < Math.abs(j.ts - a.ts))) a = x; }
    if (!a) continue;
    (a.outcomes = a.outcomes || []).push({ title: j.title_he, detail: j.detail, audit: j.refs.audit });
    if (j.change && !a.change) a.change = j.change;
    if (j.dispute) a.dispute = true;
    a.refs.journal = a.refs.journal ? a.refs.journal + ',' + j.refs.audit : j.refs.audit;
    drop.add(j);
  }
  const merged = out.filter(e => !drop.has(e)).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
  const last = new Map();
  for (const e of merged) {
    if (e.kind !== 'action' || !e.path || !e.body || !DERIVE_KEY[e.path]) continue;
    const k = e.path + '|' + DERIVE_KEY[e.path](e.body);
    const prev = last.get(k);
    if (!e.change && prev) { const b = bodyLine(prev.body), a = bodyLine(e.body); if (b !== a) e.change = { before: b, after: a, source: 'derived', from: prev.id }; }
    last.set(k, e);
  }
  for (const e of merged) { delete e.body; delete e.journal; }
  return merged.reverse();
}

/* "all changes to X": the board routes (and the journal words) that touch one subject */
export const TOPICS = {
  send_date: { he: 'מועדי השליחה', paths: ['/api/send-date'], text: /מועד שליחה/ },
  wording: { he: 'נוסח וסגנון ההזמנה', paths: ['/api/custom-template', '/api/invite-style', '/api/media', '/api/design-flow'], text: /נוסח|תבנית בהתאמה|סגנון/ },
  settings: { he: 'הגדרות האירוע', paths: ['/api/event-settings', '/api/guest-lang', '/api/giftlinks', '/api/venue-commit', '/api/account/board-pin'], text: /הגדרות מתקדמות/ },
  event: { he: 'תאריך האירוע, דחייה, ביטול ועצירה', paths: ['/api/event-change', '/api/client-stop'], text: /דחה את האירוע|ביטל|החזיר|כפתור העצירה|עצירת הלקוח/ },
  guests: { he: 'רשימת המוזמנים ותשובות', paths: ['/api/guest-add', '/api/guest-edit', '/api/guest-delete', '/api/guest-rsvp', '/api/seatplan'], kinds: ['upload'], text: /מוזמן|רשימת|אורח/ },
  money: { he: 'תשלומים ותוספות', paths: ['/api/addon-pay'], kinds: ['payment', 'invoice'], text: /תשלום|תוספת|חשבונית/ },
};
export function inTopic(e, topic) {
  const t = TOPICS[topic]; if (!t) return true;
  if (t.kinds && t.kinds.includes(e.kind)) return true;
  if (e.kind !== 'action') return false;
  if (e.path) return t.paths.includes(e.path);
  return t.text.test(e.title_he || '');
}
export function applyFilters(entries, f = {}) {
  const kinds = Array.isArray(f.kinds) && f.kinds.length ? new Set(f.kinds.map(String)) : null;
  const q = String(f.q || '').trim().toLowerCase();
  return entries.filter(e => {
    if (kinds && !kinds.has(e.kind)) return false;
    if (f.actor && e.actor.type !== f.actor) return false;
    if (f.only_client && e.actor.type !== 'client') return false;
    if (f.disputes && !e.dispute) return false;
    if (f.topic && !inTopic(e, f.topic)) return false;
    if (q) {
      const hay = [e.title_he, e.detail, e.actor.name, e.message && e.message.text, e.call && e.call.transcript, e.change && e.change.before, e.change && e.change.after, KIND_HE[e.kind]].filter(Boolean).join('\n').toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  });
}

/* ── §5 signed links ─────────────────────────────────────────────────────── */
export async function mediaSig(env, id, e) { return (await sha256Hex(`cfm|${id}|${e}|${env.ADMIN_KEY || ''}`)).slice(0, 32); }
export async function mediaLink(env, id, base = '', now = Date.now()) {
  const e = now + MEDIA_LINK_MIN * 60e3;
  return { url: `${base}/api/client-file/media?id=${encodeURIComponent(id)}&e=${e}&s=${await mediaSig(env, id, e)}`, expires: new Date(e).toISOString() };
}
function safeEq(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }

/* GET /api/client-file/media?id=&e=&s=   d: { deny, cors, mediaFetch(env, id) → {buf, mime}|null, now? } */
export async function handleClientFileMedia(request, env, origin, d) {
  const url = new URL(request.url);
  const id = String(url.searchParams.get('id') || ''), e = Number(url.searchParams.get('e') || 0), s = String(url.searchParams.get('s') || '');
  const now = d.now ? d.now() : Date.now();
  if (!/^\d{6,40}$/.test(id) || !env.ADMIN_KEY || !e || e < now || !safeEq(s, await mediaSig(env, id, e))) return d.deny(403, 'link-expired', origin);
  let buf = null, mime = '', name = '';
  if (env.AUDIT_R2) { const o = await env.AUDIT_R2.get(mediaKey(id)).catch(() => null); if (o) { buf = await o.arrayBuffer(); mime = (o.httpMetadata && o.httpMetadata.contentType) || ''; name = decodeURIComponent((o.customMetadata && o.customMetadata.name) || ''); } }
  if (!buf && d.mediaFetch) {
    const m = await d.mediaFetch(env, id).catch(() => null);
    if (m && m.buf) { buf = m.buf; mime = m.mime || ''; await keepMedia(env, id, m.buf, { mime: m.mime, at: new Date(now).toISOString() }); }
  }
  if (!buf) return d.deny(404, 'media-gone', origin);
  /* a client's file is never run on our origin: only a picture, a video or sound is shown in place; anything else (a
     document, HTML, SVG) is handed over as a download, as plain bytes */
  const show = /^(image\/(jpeg|png|webp|gif)|video\/|audio\/)/i.test(mime);
  return new Response(buf, { headers: { 'Content-Type': show ? mime : 'application/octet-stream', 'Content-Disposition': (show ? 'inline' : 'attachment') + (name ? `; filename*=UTF-8''${encodeURIComponent(name)}` : ''),
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, max-age=600', ...(d.cors ? d.cors(origin) : {}) } });
}
/* the bytes of one attachment, written once */
export async function keepMedia(env, id, buf, meta = {}) {
  if (!env.AUDIT_R2 || !buf || !buf.byteLength || buf.byteLength > MEDIA_MAX_BYTES) return false;
  try {
    if (await env.AUDIT_R2.head(mediaKey(id)).catch(() => null)) return true;
    await env.AUDIT_R2.put(mediaKey(id), buf, { httpMetadata: { contentType: meta.mime || 'application/octet-stream' }, customMetadata: { name: encodeURIComponent(String(meta.name || '').slice(0, 120)), at: String(meta.at || ''), subject: String(meta.subject || '') } });
    return true;
  } catch { return false; }
}

/* ── §6 reading ──────────────────────────────────────────────────────────── */
const keyTs = name => Number(String(name).split(':')[2]) || 0;
async function listAll(env, prefix, budget, cap = 30) {
  const keys = []; let cursor, pages = 0, complete = true;
  do {
    if (!budget.take(1)) { complete = false; break; }
    const page = await env.RATE.list({ prefix, limit: 1000, cursor }).catch(() => null);
    if (!page) { complete = false; break; }
    for (const k of page.keys || []) keys.push(k);
    cursor = page.list_complete ? null : page.cursor; pages++;
  } while (cursor && pages < cap);
  if (cursor) complete = false;
  return { keys, complete };
}
async function getMany(env, names, budget) {
  const out = []; let complete = true;
  for (let i = 0; i < names.length; i += 50) {
    const batch = names.slice(i, i + 50);
    if (!budget.take(batch.length)) { complete = false; break; }
    const vals = await Promise.all(batch.map(n => env.RATE.get(n).catch(() => undefined)));
    vals.forEach((v, j) => { if (v === undefined) complete = false; else if (v) out.push([batch[j], v]); });
  }
  return { rows: out, complete };
}
async function getJson(env, key, budget) { if (!budget.take(1)) return undefined; try { return jparse(await env.RATE.get(key)); } catch { return undefined; } }

/* which stream keys of a day belong to this client, by list() metadata {k, p, t}; and the day's counts of the
   guest-side records (sends, delivery reports, calls) of this event, which are counted and never fetched */
export function pickKeys(keys, tok8, forms, lines = new Set()) {
  const pick = [], counts = {}; let blind = 0;
  for (const k of keys) {
    const m = k.metadata;
    if (!m || typeof m !== 'object') { blind++; pick.push(k.name); continue; }   /* written before 02/11: must be read to be judged */
    const mineP = m.p && forms.has(String(m.p));
    if (SKIP_KINDS.has(m.k)) continue;
    if (tok8 && m.t === tok8) {
      if (BULK.has(m.k) && !mineP) { counts[m.k] = (counts[m.k] || 0) + 1; continue; }
      pick.push(k.name); continue;
    }
    if (mineP) pick.push(k.name);
    else if (m.k === 'call' && !m.t && m.p && lines.has(normPhone(m.p))) pick.push(k.name);   /* a call INTO one of our lines: the caller is inside the record */
  }
  return { pick, counts, blind };
}

/* one open (not archived) day, from KV. → { records, counts, acts, app, complete } */
export async function readLiveDay(env, day, ctx, budget) {
  const res = { records: [], counts: {}, acts: [], app: [], complete: true };
  if (day < AUDIT_START) return res;   /* the audit stream begins on AUDIT_START; an older day has only its chat lines */
  const l = await listAll(env, `stream:${day}:`, budget);
  if (!l.complete) res.complete = false;
  const { pick: picked, counts, blind } = pickKeys(l.keys, ctx.tok8, ctx.forms, ctx.lines);
  res.counts = counts;
  /* a day written before the records carried list() metadata (until 02/11/2026) can only be judged by reading every
     record of it: thousands of reads for one client's handful. The file does not do that; the archive pass does, once,
     and from then on the day is read from R2. Until then the day is named as not fully read. */
  let pick = picked;
  if (blind > BLIND_MAX) { const has = new Set(l.keys.filter(k => k.metadata && typeof k.metadata === 'object').map(k => k.name)); pick = picked.filter(n => has.has(n)); res.complete = false; res.unindexed = true; }
  const g = await getMany(env, pick, budget);
  if (!g.complete) res.complete = false;
  for (const [name, v] of g.rows) {
    const r = jparse(v); if (!r) continue;
    if (!r.ts) r.ts = keyTs(name);
    if (!r.id) { const p = name.split(':'); r.id = `${p[1]}-${p[2]}-${p[3]}`; }
    const tokOk = ctx.token && r.token === ctx.token, phOk = r.phone && ctx.forms.has(String(r.phone));
    if (!tokOk && !phOk && !(r.data && r.data.ref_token === ctx.token) && !(r.data && r.data.from && ctx.phones.has(normPhone(r.data.from)))) continue;   /* the full token decides, not its first 8 characters */
    res.records.push(r);
  }
  /* what the team did for this event from the back office (metadata only) */
  const a = await listAll(env, `act:${dayIso(day)}:`, budget, 5);
  for (const k of a.keys) { const m = k.metadata || {}; if (ctx.tok8 && m.t === ctx.tok8) res.acts.push({ ts: keyTs(k.name), u: m.u || '', a: m.a || '', p: m.p || '' }); }
  /* the client's app sessions */
  for (const uid of ctx.uids || []) {
    const ap = await listAll(env, `appev:${day}:${uid}:`, budget, 2);
    const gv = await getMany(env, ap.keys.map(k => k.name), budget);
    for (const [, v] of gv.rows) { const r = jparse(v); if (r) res.app.push(r); }
  }
  return res;
}

/* an archived day, from R2: the client's objects (token + each phone) and the day's shared object */
const DAYMEMO = new Map();
export async function readSealedDay(env, day, ctx, budget) {
  const res = { records: [], counts: {}, acts: [], app: [], complete: true, sealed: true };
  let subjects = [ctx.token, ...[...ctx.phones].map(p => 'p' + p)].filter(Boolean);
  if (ctx.sealedIdx) subjects = subjects.filter(s => ctx.sealedIdx.has(archiveKey(s, day)));
  if (!budget.take(subjects.length + 1)) { res.complete = false; return res; }
  const seen = new Set();
  const objs = await Promise.all(subjects.map(s => env.AUDIT_R2.get(archiveKey(s, day)).then(o => (o ? o.text() : null)).catch(() => undefined)));
  for (const t of objs) {
    if (t === undefined) { res.complete = false; continue; }
    const o = t ? jparse(t) : null;
    for (const r of (o && o.records) || []) { if (seen.has(r.id)) continue; seen.add(r.id); res.records.push(r); }
  }
  let dayObj = DAYMEMO.get(day);
  if (!dayObj) {
    const t = await env.AUDIT_R2.get(dayObjectKey(day)).then(o => (o ? o.text() : null)).catch(() => undefined);
    if (t === undefined) res.complete = false;
    dayObj = t ? jparse(t) : null;
    if (dayObj) { DAYMEMO.set(day, dayObj); if (DAYMEMO.size > 60) DAYMEMO.delete(DAYMEMO.keys().next().value); }
  }
  if (dayObj) {
    res.counts = (dayObj.counts && dayObj.counts[ctx.tok8]) || {};
    res.acts = (dayObj.acts || []).filter(a => a.t === ctx.tok8);
    res.app = (dayObj.app || []).filter(a => (ctx.uids || []).includes(a.uid));
  }
  return res;
}
export function _clearMemo() { DAYMEMO.clear(); }

/* what the archive holds for this client: one R2 list per subject (the event, each phone). → Set of object keys */
export async function sealedIndex(env, subjects, budget) {
  const have = new Set();
  if (!env.AUDIT_R2 || !env.AUDIT_R2.list) return null;
  for (const s of subjects) {
    let cursor, pages = 0;
    do {
      if (!budget.take(1)) return null;
      const page = await env.AUDIT_R2.list({ prefix: `${ARCHIVE_PREFIX}${s}/`, cursor, limit: 1000 }).catch(() => null);
      if (!page) return null;
      for (const o of page.objects || []) have.add(o.key);
      cursor = page.truncated ? page.cursor : null; pages++;
    } while (cursor && pages < 10);
  }
  return have;
}

/* a day's raw material → entries */
export function dayEntries(day, raw, ctx) {
  const entries = [], statuses = [];
  for (const r of raw.records) {
    if (r.kind === 'wa_status') { if (ctx.phones.has(normPhone(r.phone))) statuses.push({ ts: r.ts, wamid: String((r.data && (r.data.wamid || r.data.id)) || ''), status: /נקרא/.test(r.action) ? 'read' : /נמסר/.test(r.action) ? 'delivered' : /נכשל/.test(r.action) ? 'failed' : 'sent' }); continue; }
    if (r.area === 'תיק לקוח' && r.data && r.data.cont) continue;   /* a further window of a reading already listed */
    if (r.area === 'תיק לקוח') { entries.push(entry({ id: 's' + r.ts + '_' + String(r.id || '').split('-').pop(), ts: r.ts, kind: 'team', actor: TEAM(String((r.data && r.data.user) || 'צוות').replace(/@.*$/, ''), String((r.data && r.data.user) || '')), title_he: cut(r.action, 160), detail: cut(r.detail, 300), refs: { audit: r.id || '', hash: r.hash || '' }, evidence_strength: 'hashed', source: 'audit' })); continue; }
    const e = fromStream(r, ctx); if (e) entries.push(e);
  }
  const c = raw.counts || {};
  if (c.wa_out || c.call || c.wa_status) {
    const ts = Date.parse(dayIso(day) + 'T20:59:59Z');
    entries.push(entry({ id: 'v' + ts + '_' + day, ts, kind: 'service', actor: SYS(), title_he: 'סיכום יומי: השירות לאורחי האירוע',
      detail: [c.wa_out ? `${c.wa_out} הודעות יצאו לאורחים` : '', c.wa_status ? `${c.wa_status} דיווחי מסירה/קריאה` : '', c.call ? `${c.call} שיחות לאורחים` : ''].filter(Boolean).join(' · '),
      refs: { day }, counts: c, evidence_strength: 'recorded', source: 'audit-counts' }));
  }
  for (const a of raw.acts || []) entries.push(entry({ id: 't' + a.ts + '_' + String(a.u).slice(0, 3), ts: a.ts, kind: 'team', actor: TEAM(String(a.u).replace(/@.*$/, ''), String(a.u)), title_he: cut(a.a || 'פעולת צוות', 200), detail: a.p || '', refs: {}, evidence_strength: 'recorded', source: 'team-log' }));
  for (const a of raw.app || []) {
    const ts = Date.parse(a.at || '') || 0; if (!ts) continue;
    entries.push(entry({ id: 'p' + ts + '_' + String(a.uid || '').slice(0, 4), ts, kind: 'app', actor: { ...SYS(), type: 'client', name: 'הלקוח', via: 'app' }, title_he: 'שימוש באפליקציה (' + (a.plat || '') + ' ' + (a.ver || '') + ')', detail: (a.ev || []).map(x => x.n).filter(Boolean).slice(0, 30).join(' · '), refs: {}, evidence_strength: 'recorded', source: 'app' }));
  }
  return { entries, statuses };
}

/* ── §7 identity + anchors (the dated facts that live under the client's own keys) ─────────── */
/* snapshot row → the event (columns as in audit.refreshMeta / index.js eventsForPhone) */
function evOf(r) {
  const c = i => String((r || [])[i] ?? '').trim();
  return { token: c(1), client: c(2), phone: normPhone(c(3)), phone2: normPhone(c(46)), venue: c(4), occasion: c(5), date: c(6).slice(0, 10), paid: c(7) === 'כן', cancelled: c(27) === 'כן', plan: c(31), tier: c(32), event: c(34) || c(2) };
}
/* d.snapshot(env) is optional and may fail: the token record and evmeta are enough to open a file */
export async function resolveIdentity(env, input, d, budget) {
  let token = TOKEN_RE.test(String(input.token || '')) ? String(input.token) : '';
  let phone = normPhone(input.phone || '');
  const id = { token: '', name: '', phones: [], events: [], event: null, sources: [] };
  let rows = [];
  if (d.snapshot) {
    try { const raw = await Promise.race([d.snapshot(env), new Promise(r => setTimeout(() => r(null), d.snapshotMs || 2500))]); rows = ((raw && raw.events && raw.events.values) || []).map(evOf).filter(e => TOKEN_RE.test(e.token)); if (rows.length) id.sources.push('sheet'); } catch {}
  }
  if (!token && phone) {
    const mine = rows.filter(e => e.phone === phone || e.phone2 === phone).sort((a, b) => (a.date < b.date ? 1 : -1));
    if (mine.length) token = mine[0].token;
    else { const cl = budget.take(1) ? await env.RATE.get('claimlink:' + phone).catch(() => null) : null; if (cl && TOKEN_RE.test(cl)) token = cl; }
  }
  const tr = token ? await getJson(env, 'token:' + token, budget) : null;
  const em = token ? await getJson(env, 'evmeta:' + token, budget) : null;
  const row = rows.find(e => e.token === token) || null;
  if (tr) id.sources.push('token');
  if (em) id.sources.push('evmeta');
  if (!phone) phone = normPhone((row && row.phone) || (tr && tr.phone) || (em && em.client_phone) || '');
  const phones = [...new Set([phone, row && row.phone, row && row.phone2, tr && normPhone(tr.phone), em && normPhone(em.client_phone)].filter(Boolean))];
  id.token = token; id.phones = phones;
  id.pay_ref = String((tr && tr.ref) || '');
  id.name = (row && row.client) || (tr && tr.name) || (em && em.client) || '';
  id.event = token ? { token, name: (row && row.event) || (em && em.event) || '', occasion: (row && row.occasion) || (em && em.occasion) || '', date: (row && row.date) || (em && em.date) || '', venue: (row && row.venue) || (em && em.venue) || '', plan: (row && row.plan) || (em && em.plan) || '', tier: (row && row.tier) || (em && em.tier) || '', cancelled: !!((row && row.cancelled) || (em && em.cancelled)) } : null;
  id.events = rows.filter(e => phones.includes(e.phone) || (e.phone2 && phones.includes(e.phone2))).map(e => ({ token: e.token, name: e.event, date: e.date, occasion: e.occasion, paid: e.paid, cancelled: e.cancelled }));
  return id;
}

/* the page's first sight: who the client is and the four stamps. A handful of reads, no day is opened. */
export async function readHead(env, input, d = {}) {
  const budget = makeBudget(40);
  /* the head never opens the sheet snapshot when the client's own keys answer (a snapshot read can start a sheet
     refresh): token: + evmeta: name the client; by phone, claimlink: names the event, and only if it does not, the sheet */
  let id = await resolveIdentity(env, input, { ...d, snapshot: null }, budget);
  if (!id.token && d.snapshot) id = await resolveIdentity(env, input, d, budget);
  if (!id.token && !id.phones.length) return { ok: false, error: 'no-client' };
  const stamps = { terms: null, paid: null, list: null, event_date: (id.event && id.event.date) || '' };
  let consent = { available: false };
  if (id.token) {
    const [p, u, fp, ok, idx] = await Promise.all([getJson(env, 'paid:' + id.token, budget), budget.take(1) ? env.RATE.get('uploaded:' + id.token).catch(() => null) : null, getJson(env, 'listfp:' + id.token, budget), getJson(env, 'consentok:' + id.token, budget), getJson(env, 'consentidx:' + id.token, budget)]);
    if (p) stamps.paid = { at: p.at || '', sum: p.sum || '', plan: p.planText || p.plan || '', tier: p.tier || '' };
    if (u && Date.parse(u)) stamps.list = { at: u, rows: fp ? fp.rows : null, hash: fp ? fp.hash : '' };
    if (ok) stamps.terms = { at: ok.at || '', version: String(ok.hash || '').slice(0, 12), hash: String(ok.hash || ''), id: ok.id || '' };
    consent = { available: !!(ok || (Array.isArray(idx) && idx.length)), records: Array.isArray(idx) ? idx.length : 0, proof: { route: '/api/consent-proof', page: '/next/consent.html?t=' + id.token } };
  }
  return { ok: true, identity: id, stamps, consent, kinds: KIND_HE, topics: Object.fromEntries(Object.entries(TOPICS).map(([k, v]) => [k, v.he])), retention: RETENTION, ops: budget.used };
}

/* → { entries[], stamps, sources{} }. A source that fails is named and skipped. */
export async function readAnchors(env, id, budget) {
  const out = { entries: [], stamps: { terms: null, paid: null, list: null, event_date: (id.event && id.event.date) || '' }, sources: {}, consent: { available: false } };
  const tok = id.token;
  const src = async (name, fn) => { try { const n = await fn(); out.sources[name] = { ok: true, n: n || 0 }; } catch (e) { out.sources[name] = { ok: false, error: String((e && e.message) || e).slice(0, 80) }; } };
  const need = v => { if (v === undefined) throw new Error('budget'); return v; };
  if (tok) {
    await src('payment', async () => {
      const p = need(await getJson(env, 'paid:' + tok, budget)); if (!p) return 0;
      const ts = Date.parse(p.at || '') || 0;
      out.stamps.paid = { at: p.at || '', sum: p.sum || '', plan: p.planText || p.plan || '', tier: p.tier || '' };
      if (ts) out.entries.push(entry({ id: 'y' + ts + '_paid', ts, kind: 'payment', actor: SYS('Grow'), title_he: 'התשלום התקבל' + (p.sum ? ' · ' + p.sum + ' ₪' : ''), detail: [p.desc, p.planText || p.plan, p.tier].filter(Boolean).join(' · '), refs: { key: 'paid:' + tok, pay: id.pay_ref || '' }, dispute: true, source: 'paid' }));
      return 1;
    });
    await src('invoices', async () => {
      if (!budget.take(1)) throw new Error('budget');
      const page = await env.RATE.list({ prefix: 'invoice:' + tok, limit: 50 });
      const g = await getMany(env, (page.keys || []).map(k => k.name), budget);
      for (const [name, v] of g.rows) { const i = jparse(v); if (!i) continue; const ts = Date.parse(i.at || '') || 0; if (!ts) continue;
        out.entries.push(entry({ id: 'i' + ts + '_' + String(i.number || '').slice(-4), ts, kind: 'invoice', actor: SYS('חשבוניות'), title_he: 'חשבונית הונפקה' + (i.number ? ' · מס׳ ' + i.number : ''), detail: i.addon ? 'תוספת / שדרוג' : '', refs: { key: name, invoice: String(i.number || ''), url: String(i.url || '') }, dispute: true, source: 'invoice' })); }
      return g.rows.length;
    });
    /* 16/12 Richard: money given back (refunds.js). One entry per refund, on the day it was given. */
    await src('refunds', async () => {
      const all = need(await getJson(env, 'refunds', budget)); let n = 0;
      const paidSum = Number(String((out.stamps.paid && out.stamps.paid.sum) || '').replace(/[^\d.]/g, '')) || 0;
      const mine = refundsOf(Array.isArray(all) ? all : [], tok), total = mine.reduce((s, r) => s + Number(r.amount_ils), 0);
      for (const r of mine) { const ts = Date.parse(r.at || '') || 0; if (!ts) continue; n++;
        out.entries.push(entry({ id: 'r' + ts + '_' + String(r.credit_invoice_number || '').slice(-4), ts, kind: 'payment', actor: r.by ? TEAM(String(r.by).replace(/@.*$/, ''), String(r.by)) : SYS('חשבוניות'), title_he: refundLine(r),
          detail: [r.reason, r.original_invoice_number ? 'מול חשבונית ' + r.original_invoice_number : '', paidSum ? `שולם ₪${paidSum} · סה״כ זוכה ₪${Math.round(total * 100) / 100} · נשאר ₪${Math.round((paidSum - total) * 100) / 100}` : ''].filter(Boolean).join(' · '),
          refs: { key: 'refund:' + tok + ':' + String(r.credit_invoice_number || ''), invoice: String(r.credit_invoice_number || ''), url: String(r.credit_invoice_url || '') }, dispute: true, source: 'refund' })); }
      if (n) out.stamps.refund = { total_ils: Math.round(total * 100) / 100, n, net_paid_ils: paidSum ? Math.round((paidSum - total) * 100) / 100 : null };
      return n;
    });
    await src('list', async () => {
      const u = budget.take(1) ? await env.RATE.get('uploaded:' + tok) : undefined; need(u);
      const fp = await getJson(env, 'listfp:' + tok, budget);
      const ts = Date.parse(u || '') || 0;
      if (ts) { out.stamps.list = { at: u, rows: fp ? fp.rows : null, hash: fp ? fp.hash : '' };
        out.entries.push(entry({ id: 'u' + ts + '_list', ts, kind: 'upload', actor: { ...SYS(), type: 'client', name: 'הלקוח', verified: false }, title_he: 'רשימת המוזמנים הועלתה', detail: fp ? `${fp.rows} שורות · טביעת אצבע ${String(fp.hash || '').slice(0, 16)}${fp.file ? ' · ' + fp.file : ''}` : 'אין טביעת אצבע של הקובץ (לא נשמרה באותו זמן)', refs: { key: 'uploaded:' + tok, list_hash: fp ? String(fp.hash || '') : '' }, dispute: true, evidence_strength: fp ? 'hashed' : 'weak', source: 'upload' })); }
      return ts ? 1 : 0;
    });
    await src('stop', async () => {
      const s = need(await getJson(env, 'clientstop:' + tok, budget)); if (!s) return 0;
      const ts = Date.parse(s.at || '') || 0; if (!ts) return 0;
      out.entries.push(entry({ id: 'x' + ts + '_stop', ts, kind: 'action', actor: /צוות/.test(String(s.by || '')) ? TEAM(String(s.by).replace(/^צוות:\s*/, '')) : { ...SYS(), type: 'client', name: 'הלקוח', ip: String(s.ip || ''), verified: !!s.by }, title_he: 'עצירת השליחות (כפתור העצירה)' + (s.mode ? ' · ' + s.mode : ''), detail: [s.reason_he || s.reason, s.note, s.new_date ? 'תאריך חדש: ' + s.new_date : ''].filter(Boolean).join(' · '), refs: { key: 'clientstop:' + tok }, dispute: true, source: 'clientstop' }));
      return 1;
    });
    await src('wording', async () => {
      const c = need(await getJson(env, 'customtmpl:' + tok, budget)); if (!c) return 0;
      const ts = Date.parse(c.at || c.submitted_at || '') || 0; if (!ts) return 0;
      out.entries.push(entry({ id: 'w' + ts + '_tmpl', ts, kind: 'action', actor: { ...SYS(), type: 'client', name: 'הלקוח', verified: false }, title_he: 'נוסח הזמנה בהתאמה אישית (המצב השמור)', detail: cut(c.text || c.body || '', 800) + (c.status ? ' · ' + c.status : ''), refs: { key: 'customtmpl:' + tok }, dispute: true, source: 'customtmpl' }));
      return 1;
    });
    /* the terms: feature-detected by the keys consent.js writes (branch feat/terms-consent). Absent = no stamp, no error. */
    await src('consent', async () => {
      const ok = need(await getJson(env, 'consentok:' + tok, budget));
      const idx = await getJson(env, 'consentidx:' + tok, budget);
      if (ok) out.stamps.terms = { at: ok.at || '', version: String(ok.hash || '').slice(0, 12), hash: String(ok.hash || ''), id: ok.id || '' };
      out.consent = { available: !!(ok || (Array.isArray(idx) && idx.length)), records: Array.isArray(idx) ? idx.length : 0, proof: { route: '/api/consent-proof', page: '/next/consent.html?t=' + tok } };
      return Array.isArray(idx) ? idx.length : 0;
    });
    await src('crm', async () => {
      let n = 0;
      for (const [k, title] of [['crm:n:client:' + tok, 'הערת צוות על הלקוח'], ['crm:n:event:' + tok, 'הערת צוות על האירוע']]) {
        const a = need(await getJson(env, k, budget));
        for (const x of Array.isArray(a) ? a : []) { const ts = Date.parse(x.at || '') || 0; if (!ts) continue; n++;
          out.entries.push(entry({ id: 'n' + ts + '_' + String(x.id || '').slice(-4), ts, kind: 'note', actor: TEAM(String(x.author || 'צוות').replace(/@.*$/, ''), String(x.author || '')), title_he: title + (x.pinned ? ' (נעוצה)' : ''), detail: cut(x.text, 1500), refs: { key: k, note: String(x.id || '') }, source: 'crm' })); }
      }
      const acts = need(await getJson(env, 'crm:a:client:' + tok, budget));
      for (const x of Array.isArray(acts) ? acts : []) { const ts = Date.parse(x.at || '') || 0; if (!ts || /^(wa|message|whatsapp|call)$/.test(String(x.kind || ''))) continue; n++;
        out.entries.push(entry({ id: 'a' + ts + '_' + String(x.id || '').slice(-4), ts, kind: x.kind === 'payment' ? 'payment' : 'team', actor: x.kind === 'payment' ? SYS('Grow') : TEAM('צוות'), title_he: x.kind === 'payment' ? 'תשלום (כרטיס הלקוח)' : 'עדכון בכרטיס הלקוח', detail: cut(x.text, 800), change: recordedChange(String(x.text || '').replace(/^עריכת פרטים:\s*/, '')), refs: { key: 'crm:a:client:' + tok, pay: String(x.id || '').startsWith('pay:') ? String(x.id).slice(4) : '' }, dispute: x.kind === 'payment' || /עריכת פרטים/.test(String(x.text || '')), source: 'crm' })); }
      return n;
    });
    await src('tasks', async () => {
      const idx = need(await getJson(env, 'teamissueidx', budget));
      let n = 0; const nm = (id.event && id.event.name) || '';
      for (const it of Array.isArray(idx) ? idx : []) { if (!nm || it.ev !== nm) continue; const ts = Date.parse(it.created_at || '') || 0; if (!ts) continue; n++;
        out.entries.push(entry({ id: 'k' + ts + '_' + String(it.id || '').slice(-4), ts, kind: 'task', actor: TEAM(String(it.opener || 'צוות').replace(/@.*$/, ''), String(it.opener || '')), title_he: 'משימת צוות: ' + cut(it.title, 120), detail: [it.status, it.assignee ? 'אחראי/ת: ' + String(it.assignee).replace(/@.*$/, '') : '', it.n ? it.n + ' תגובות' : ''].filter(Boolean).join(' · '), refs: { task: String(it.id || '') }, evidence_strength: 'weak', source: 'teamissues' })); }
      return n;
    });
  }
  for (const p of id.phones) {
    /* 16/12: a credit for a future purchase (credit:<phone>, account.js). Not a refund: no money went back. */
    await src('credit:' + p.slice(-4), async () => {
      const L = need(await getJson(env, 'credit:' + p, budget)); let n = 0;
      const sum = a => (Array.isArray(a) ? a : []).reduce((s, x) => s + (Number(x && x.ils) || 0), 0), bal = Math.max(0, sum(L && L.entries) - sum(L && L.redeemed));
      for (const x of (L && Array.isArray(L.entries) ? L.entries : [])) { const ts = Date.parse((x && x.at) || '') || 0; if (!ts) continue; n++;
        out.entries.push(entry({ id: 'c' + ts + '_' + p.slice(-4), ts, kind: 'payment', actor: SYS(), title_he: 'זיכוי לרכישה עתידית ₪' + (Number(x.ils) || 0), detail: [CREDIT_HE[x.kind] || cut(x.kind, 200), 'יתרת זיכוי ₪' + bal].filter(Boolean).join(' · '), refs: { key: 'credit:' + p }, source: 'credit' })); }
      if (n) out.stamps.credit = { balance_ils: bal };
      return n;
    });
    await src('lead:' + p.slice(-4), async () => {
      const lx = need(await getJson(env, 'leadx:' + p, budget)); let n = 0;
      for (const x of (lx && Array.isArray(lx.notes) ? lx.notes : [])) { const ts = Date.parse((x && x.at) || '') || 0; if (!ts) continue; n++;
        out.entries.push(entry({ id: 'l' + ts + '_' + p.slice(-4), ts, kind: 'lead', actor: TEAM(String(x.by || x.who || 'צוות').replace(/@.*$/, '')), title_he: 'הערה על הליד (לפני הרכישה)', detail: cut(x.text || x.note || '', 800), refs: { key: 'leadx:' + p }, source: 'lead' })); }
      return n;
    });
  }
  return out;
}

/* ── §8 the timeline of a window ─────────────────────────────────────────── */
/* d: { snapshot?, mediaBase?, recordingLink?(env, id, days), now?, readonly? } */
export async function buildTimeline(env, input, d = {}) {
  const now = d.now ? d.now() : Date.now();
  const budget = makeBudget(Math.max(100, Math.min(MAX_BUDGET, Number(input.budget) || DEFAULT_BUDGET)));
  const t0 = Date.now(), wallMs = Number(d.wallMs) || 9000;
  const id = input._identity || await resolveIdentity(env, input, d, budget);
  if (!id.token && !id.phones.length) return { ok: false, error: 'no-client' };
  const forms = new Set(id.phones.flatMap(phoneForms));
  const uids = [];
  for (const p of id.phones) { try { uids.push(await uidFor(env, p)); } catch {} }
  const lines = new Set([env.NOA_FROM, env.SHIR_FROM, env.REP_CALLS_FROM].map(normPhone).filter(Boolean));
  const ctx = { token: id.token, tok8: id.token.slice(0, 8), phones: new Set(id.phones), forms, uids, lines, sealedIdx: input._sealedIdx || null };
  const cur = decodeCursor(input.cursor);
  const today = ilDay(now);
  const first = cur ? cur.b : (/^\d{8}$/.test(String(input.before || '')) ? String(input.before) : today);
  const span = Math.max(1, Math.min(MAX_DAYS, Number(input.days) || DEFAULT_DAYS));
  const strict = /^\d{8}$/.test(String(input.from || ''));   /* an export range: nothing from outside it */
  const whole = !!input._whole;                                /* the full download: every dated fact belongs */
  const memo = input._memo || {};   /* one download reads several windows: these are read once for all of them */
  const anchors = memo.anchors || (memo.anchors = await readAnchors(env, id, budget));

  /* which days are archived (one list, metadata-free) */
  let sealed = memo.sealed || new Set();
  if (!memo.sealed && env.AUDIT_R2) { const l = await listAll(env, ARCH_MARK, budget, 5); sealed = new Set(l.keys.map(k => k.name.slice(ARCH_MARK.length))); }
  memo.sealed = sealed;

  /* the chat: one list per phone for the whole thread; only the rows of the days answered are fetched */
  const chatKeys = memo.chatKeys || [];
  const sources = { ...anchors.sources, ...(memo.chatSources || {}) };
  if (!memo.chatKeys) {
    memo.chatSources = {};
    for (const p of id.phones) {
      const l = await listAll(env, `log:${p}:`, budget, 10);
      sources['chat:' + p.slice(-4)] = memo.chatSources['chat:' + p.slice(-4)] = { ok: l.complete, n: l.keys.length };
      for (const k of l.keys) chatKeys.push({ name: k.name, phone: p, ts: keyTs(k.name) });
    }
    memo.chatKeys = chatKeys;
  }

  /* how far back there is anything at all: the stream's first day, or an older chat line / dated fact */
  const oldestTs = Math.min(...chatKeys.map(k => k.ts).filter(Boolean), ...anchors.entries.map(e => e.ts), Date.parse(dayIso(AUDIT_START) + 'T12:00:00Z'));
  const floor = strict ? String(input.from) : ilDay(oldestTs);
  const days = []; for (let i = 0, dd = first; i < span && dd >= floor; i++, dd = addDays(dd, -1)) days.push(dd);
  const done = [], incomplete = [], rawEntries = [], statuses = [];
  let next = null, sealedN = 0;
  for (let i = 0; i < days.length; i += 4) {
    if (Date.now() - t0 > wallMs || budget.left < 20) { next = days[i]; break; }
    const batch = days.slice(i, i + 4);
    const share = Math.floor(budget.left / batch.length);
    const got = await Promise.all(batch.map(async day => {
      const b = makeBudget(share);
      const isSealed = sealed.has(day) && env.AUDIT_R2 && day <= addDays(today, -SEAL_AFTER_DAYS);
      let raw; try { raw = isSealed ? await readSealedDay(env, day, ctx, b) : await readLiveDay(env, day, ctx, b); } catch { raw = { records: [], counts: {}, acts: [], app: [], complete: false }; }
      /* this day's chat rows */
      const lo = Date.parse(dayIso(day) + 'T00:00:00Z') - 3 * 3600e3, hi = lo + 27 * 3600e3;
      const ck = chatKeys.filter(k => k.ts >= lo - 3600e3 && k.ts < hi && ilDay(k.ts) === day);
      const g = await getMany(env, ck.map(k => k.name), b);
      const chat = [];
      for (const [name, v] of g.rows) { const k = ck.find(x => x.name === name); const e = fromLog(k.phone, k.ts, jparse(v)); if (e) chat.push(e); }
      return { day, raw, chat, complete: raw.complete && g.complete, used: b.used, sealed: !!raw.sealed };
    }));
    let stop = false;
    for (const r of got) {
      budget.take(Math.min(r.used, budget.left));
      if (stop) continue;
      if (!r.complete) {
        /* a day that did not fit: answered later with a fresh budget. A day that does not fit a WHOLE budget (or that
           only the archive pass can read) is given as it is and named. */
        if (!r.raw.unindexed && (done.length || rawEntries.length)) { next = r.day; stop = true; continue; }
        incomplete.push(r.day);
      }
      const de = dayEntries(r.day, r.raw, ctx);
      rawEntries.push(...de.entries, ...r.chat); statuses.push(...de.statuses); done.push(r.day); if (r.sealed) sealedN++;
    }
    if (stop) break;
  }
  if (!next && days.length && done.length === days.length) { const after = addDays(days[days.length - 1], -1); if (after >= floor) next = after; }
  const from = done.length ? done[done.length - 1] : first, to = done.length ? done[0] : first;
  const inRange = e => { const dy = ilDay(e.ts); return dy >= from && dy <= to; };
  /* the dated facts under the client's own keys join the days they belong to (the oldest page also takes what is older) */
  const anch = anchors.entries.filter(e => inRange(e) || (!strict && !next && ilDay(e.ts) < from) || (!strict && !cur && (!input.before || whole) && ilDay(e.ts) > to));
  let entries = mergeTimeline([...rawEntries, ...anch], statuses);
  /* a payment known from two places is one entry */
  const pays = new Map();
  entries = entries.filter(e => { if (e.kind !== 'payment' || !e.refs.pay) return true; if (pays.has(e.refs.pay)) { Object.assign(pays.get(e.refs.pay).refs, { also: e.refs.audit || e.refs.key }); return false; } pays.set(e.refs.pay, e); return true; });
  const total = entries.length;
  entries = applyFilters(entries, input).slice(0, input._all ? 20000 : MAX_ENTRIES);
  /* signed links, only for what is answered */
  for (const e of entries) {
    for (const m of e.media) if (m.id && env.ADMIN_KEY) { const l = await mediaLink(env, m.id, d.mediaBase || '', now); m.url = l.url; m.expires = l.expires; }
    if (e.call && e.call.has_recording && e.call.id && d.recordingLink) { try { e.call.recording_url = await d.recordingLink(env, e.call.id, MEDIA_LINK_MIN / 1440); } catch {} }
  }
  return {
    ok: true, identity: id, stamps: anchors.stamps, consent: anchors.consent, entries, total_in_range: total,
    range: { from, to }, partial: !!next, cursor: next ? encodeCursor({ b: next }) : null, incomplete_days: incomplete,
    ops: budget.used, budget: budget.total, sealed_days: sealedN, sources, kinds: KIND_HE, retention: RETENTION,
  };
}

/* what is kept and for how long: shown at the foot of the page and of every export */
export const RETENTION = [
  { source: 'שיחת הוואטסאפ מול נועה', kept: 'ללא תפוגה', note: 'הקבצים עצמם (תמונה / סרטון / הקלטה) זמינים אצל מטא כמה שבועות בלבד; מיום הפעלת הארכיון נשמר עותק אצלנו.' },
  { source: 'יומן הביקורת (פעולות בלוח, תשלומים, שיחות, לידים)', kept: '400 יום ב-KV, 7 שנים בארכיון R2', note: 'קיים מ-22/10/2026. זיהוי "הלקוח / צוות" בפעולות הלוח קיים מ-25/11/2026; לפני כן פעולה של איש צוות בלוח הלקוח נרשמה כפעולת הלקוח.' },
  { source: 'הקלטות ותמלולי שיחות', kept: 'ללא תפוגה (R2)', note: '' },
  { source: 'תשלום וחשבוניות', kept: '400 יום ב-KV, 7 שנים בארכיון R2', note: 'המסמך המחייב הוא החשבונית עצמה.' },
  { source: 'אישור התקנון', kept: 'ללא תפוגה (KV + R2)', note: 'קיים רק מהיום שבו מנגנון האישור עלה לאוויר.' },
  { source: 'פעולות צוות במערכת הניהול', kept: '180 יום ב-KV, 7 שנים בארכיון R2', note: '' },
];

/* ── §9 the proof document ───────────────────────────────────────────────── */
const SOURCE_HE = { audit: 'יומן הביקורת של המערכת (כל רשומה נכתבת בזמן הפעולה, עם טביעת SHA-256 של תוכנה)', chat: 'יומן שיחת הוואטסאפ במספר השירות', paid: 'רשומת התשלום', invoice: 'רשומת החשבונית', upload: 'רשומת העלאת הרשימה', clientstop: 'רשומת כפתור העצירה', customtmpl: 'הנוסח השמור', crm: 'כרטיס הלקוח', 'team-log': 'יומן פעולות הצוות', app: 'יומן האפליקציה', lead: 'כרטיס הליד', teamissues: 'משימות הצוות', 'audit-counts': 'ספירה מתוך יומן הביקורת' };
const STRENGTH_HE = { chain: 'רשומה בשרשרת חתימות (כל רשומה חתומה יחד עם קודמתה)', hashed: 'רשומה עם טביעת SHA-256 שנשמרה בזמן הכתיבה', recorded: 'רשומה ביומן', derived: 'הערך הקודם חושב מהפעולה הקודמת', weak: 'רשומה ללא זיהוי מבצע מאומת' };
/* what leaves the building: only the client's own doings; other people's phones masked everywhere, team e-mails cut */
export function exportEntry(e, own) {
  const a = e.actor || {};
  const o = {
    id: e.id, at_utc: e.at, at_israel: ilStamp(e.ts), kind: e.kind, kind_he: KIND_HE[e.kind] || e.kind,
    actor: { type: a.type, label: outText(actorBadge({ ...a, name: String(a.name || '').replace(/@.*$/, '') }), own), via: a.via || '', session: a.session || '', ip: a.type === 'client' ? a.ip || '' : '', country: a.type === 'client' ? a.country || '' : '', device: a.type === 'client' ? a.ua || '' : '', verified: a.verified !== false },
    title: outText(e.title_he, own), detail: outText(e.detail, own), request: !!e.request,
    outcomes: (e.outcomes || []).map(o => ({ title: outText(o.title, own), detail: outText(o.detail, own) })),
    change: e.change ? { before: outText(e.change.before, own), after: outText(e.change.after, own), source: e.change.source } : null,
    message: e.message ? { dir: e.message.dir, type: e.message.type, text: outText(e.message.text, own), status: e.message.status || '', template: e.message.template || '' } : null,
    media: (e.media || []).map(m => ({ kind: m.kind, mime: m.mime, name: outText(m.name, own), id: m.id })),
    call: e.call ? { id: e.call.id, duration_s: e.call.duration_s, outcome: e.call.outcome, has_recording: !!e.call.has_recording } : null,
    refs: maskDeep(Object.fromEntries(Object.entries(e.refs || {}).filter(([k, v]) => v && !/^(url|log|key)$/.test(k))), own),
    evidence: e.evidence_strength, source: e.source,
  };
  return o;
}
export async function buildExport(identity, entries, meta = {}) {
  const own = new Set(identity.phones || []);
  const TITLE = meta.title || 'תיעוד פעולות';
  const rows = entries.slice().sort((a, b) => a.ts - b.ts).map(e => exportEntry(e, own));
  const content = { client: { name: identity.name || '', phones: (identity.phones || []).map(localPhone) }, event: identity.event ? { name: identity.event.name, date: identity.event.date, occasion: identity.event.occasion, ref: String(identity.token || '').slice(0, 8) } : null, entries: rows };
  const sha256 = await sha256Hex(canon(content));
  const made = new Date(meta.now || Date.now());
  const doc_id = 'CF-' + ilDay(made.getTime()) + '-' + sha256.slice(0, 10).toUpperCase();
  const used = [...new Set(rows.map(r => r.source))];
  const bubble = r => `<div class="b ${r.message.dir}"><div class="bt">${esc(r.message.text) || '<i>(' + esc(r.message.type) + ')</i>'}</div>${r.media.map(m => `<div class="att">קובץ מצורף: ${esc(m.name || m.kind)} ${m.mime ? '(' + esc(m.mime) + ')' : ''} · מזהה ${esc(m.id)}</div>`).join('')}<div class="bs">${r.message.dir === 'in' ? 'התקבל מהלקוח' : 'נשלח ללקוח'}${r.message.status ? ' · ' + esc({ read: 'נקרא', delivered: 'נמסר', sent: 'נשלח', failed: 'נכשל' }[r.message.status] || r.message.status) : ''}</div></div>`;
  const item = (r, i) => `<section class="e"><div class="eh"><span class="n">${i + 1}</span><b>${esc(r.title)}</b><span class="k">${esc(r.kind_he)}</span></div>
<table><tr><th>מועד (שעון ישראל)</th><td>${esc(r.at_israel)}</td><th>UTC</th><td class="mono">${esc(r.at_utc)}</td></tr>
<tr><th>מי ביצע</th><td>${esc(r.actor.label)}${r.actor.verified ? '' : ' <span class="w">(זיהוי המבצע לא נרשם במועד הפעולה)</span>'}${r.actor.via ? ' · ' + esc({ pin: 'כניסה בקוד אישי', link: 'מהקישור האישי', app: 'אפליקציה', board: 'לוח הלקוח' }[r.actor.via] || r.actor.via) : ''}${r.actor.session ? ' · מזהה מכשיר ' + esc(r.actor.session) : ''}</td><th>כתובת IP / מכשיר</th><td class="mono">${esc([r.actor.ip, r.actor.country].filter(Boolean).join(' · ') || '—')}${r.actor.device ? '<br>' + esc(cut(r.actor.device, 140)) : ''}</td></tr></table>
${r.change ? `<div class="ch"><div><span>לפני</span>${esc(r.change.before) || '—'}</div><div><span>אחרי</span>${esc(r.change.after) || '—'}</div>${r.change.source === 'derived' ? '<p class="w">הערך "לפני" חושב מהפעולה הקודמת מאותו סוג.</p>' : ''}</div>` : ''}
${r.request ? '<p class="q">הרשומה היא הבקשה כפי שהתקבלה בשרת מלוח הבקרה.</p>' : ''}${r.message ? bubble(r) : r.detail ? `<p class="d">${esc(r.detail)}</p>` : ''}
${r.outcomes.map(o => `<p class="d"><span class="ol">נרשם ביומן המערכת: </span>${esc(o.title)}${o.detail ? ' · ' + esc(o.detail) : ''}</p>`).join('')}
${r.call ? `<p class="d">שיחה · מזהה ${esc(r.call.id)} · ${Math.floor(r.call.duration_s / 60)}:${String(r.call.duration_s % 60).padStart(2, '0')} דקות${r.call.has_recording ? ' · קיימת הקלטה' : ''}</p>` : ''}
<p class="r">מזהה רשומה: <span class="mono">${esc(r.id)}</span>${r.refs.audit ? ' · יומן: <span class="mono">' + esc(r.refs.audit) + '</span>' : ''}${r.refs.hash ? ' · SHA-256: <span class="mono">' + esc(String(r.refs.hash).slice(0, 24)) + '…</span>' : ''}${r.refs.chain ? ' · שרשרת: <span class="mono">' + esc(String(r.refs.chain).slice(0, 16)) + '…</span>' : ''} · ${esc(STRENGTH_HE[r.evidence] || r.evidence)}</p></section>`;
  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(TITLE)} · ${esc(doc_id)}</title>
<style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#1B2620;font:14px/1.55 "Heebo","Arial Hebrew",Arial,sans-serif}main{max-width:820px;margin:0 auto;padding:28px 22px 40px}
header{border-bottom:2px solid #0F4C35;padding-bottom:14px;margin-bottom:18px}.brand{color:#0F4C35;font-weight:700;letter-spacing:.02em}h1{font-size:22px;margin:6px 0 2px;color:#0F4C35}.meta{color:#4E5C55;font-size:13px}
.idb{display:grid;grid-template-columns:repeat(2,1fr);gap:4px 18px;margin-top:10px;font-size:13px}.idb span{color:#7F8C86}
.e{border:1px solid #E1E4DE;border-radius:6px;padding:12px 14px;margin:0 0 12px;break-inside:avoid}.eh{display:flex;gap:8px;align-items:baseline;margin-bottom:8px}.n{color:#7F8C86;font-size:12px;min-width:20px}.k{margin-inline-start:auto;font-size:12px;color:#4E5C55;border:1px solid #E1E4DE;border-radius:4px;padding:0 6px}
table{width:100%;border-collapse:collapse;font-size:12.5px}th{text-align:start;color:#7F8C86;font-weight:500;white-space:nowrap;padding:2px 0 2px 10px;vertical-align:top;width:1%}td{padding:2px 0 2px 14px;vertical-align:top}
.mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11.5px;direction:ltr;unicode-bidi:embed;word-break:break-all}
.ch{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0 4px}.ch div{border:1px solid #E1E4DE;border-radius:6px;padding:8px 10px;white-space:pre-wrap;word-break:break-word}.ch span{display:block;font-size:11.5px;color:#7F8C86;margin-bottom:2px}.ch p{grid-column:1/-1;margin:0}
.d{margin:8px 0 2px;white-space:pre-wrap;word-break:break-word}.q,.ol{color:#7F8C86;font-size:12px}.q{margin:8px 0 0}.w{color:#A8402F;font-size:12px}.r{color:#7F8C86;font-size:11.5px;margin:8px 0 0}
.b{max-width:78%;border-radius:8px;padding:8px 11px;margin:10px 0 2px;white-space:pre-wrap;word-break:break-word}.b.in{background:#F0EFE9;margin-inline-end:auto}.b.out{background:#E3F1EA;margin-inline-start:auto}.bs{font-size:11px;color:#7F8C86;margin-top:4px}.att{font-size:12px;color:#4E5C55;margin-top:4px}
footer{border-top:1px solid #E1E4DE;margin-top:22px;padding-top:12px;font-size:12px;color:#4E5C55}footer li{margin-bottom:3px}
@media print{main{padding:0}.e{border-color:#bbb}@page{margin:16mm 14mm}}</style></head><body><main>
<header><div class="brand">ishur.io</div><h1>${esc(TITLE)}</h1>${meta.internal ? '<p class="w" id="internal-note">מסמך פנימי: כולל גם רשומות עבודה של הצוות (הערות, משימות, פעולות ניהול). לא לשליחה ללקוח כמו שהוא; למסמך ללקוח משתמשים ב"מסמך תיעוד".</p>' : ''}${meta.note ? `<p class="meta">${esc(meta.note)}</p>` : ''}<div class="meta">מסמך מס׳ <span class="mono">${esc(doc_id)}</span> · הופק ${esc(ilStamp(made.getTime()))} (שעון ישראל)</div>
<div class="idb"><div><span>לקוח: </span>${esc(content.client.name || '—')}</div><div><span>טלפון: </span>${esc(content.client.phones.join(', ') || '—')}</div>${content.event ? `<div><span>אירוע: </span>${esc(content.event.name || '—')}${content.event.occasion ? ' · ' + esc(content.event.occasion) : ''}</div><div><span>תאריך האירוע: </span>${esc(content.event.date || '—')} · <span>מזהה: </span><span class="mono">${esc(content.event.ref)}</span></div>` : ''}<div><span>רשומות במסמך: </span>${rows.length}</div><div><span>טווח: </span>${rows.length ? esc(rows[0].at_israel.slice(0, 10)) + ' עד ' + esc(rows[rows.length - 1].at_israel.slice(0, 10)) : '—'}</div></div></header>
${rows.map(item).join('\n') || '<p>לא נבחרו רשומות.</p>'}
<footer><b>מקור הרשומות</b><ul>${used.map(s => `<li>${esc(SOURCE_HE[s] || s)}</li>`).join('')}</ul>
<p>כל הזמנים נרשמו בשעון השרת בזמן הפעולה. מספרי טלפון של אנשים אחרים (מוזמנים) מוסתרים במסמך זה. רשומה שמסומן בה "זיהוי המבצע לא נרשם" נכתבה לפני שהמערכת התחילה לרשום מי ביצע את הפעולה בלוח.</p>
<p>טביעת האצבע של תוכן המסמך (SHA-256): <span class="mono" id="doc-hash">${sha256}</span><br>הטביעה מחושבת על נתוני הרשומות שבמסמך. עותק של רשימת הרשומות והטביעה נשמר אצלנו תחת מספר המסמך, כך שאפשר לאמת שהמסמך לא שונה.</p></footer>
</main></body></html>`;
  return { doc_id, sha256, html, count: rows.length, filename: `${meta.internal ? 'ishur-timeline' : 'ishur-tiud'}-${doc_id}.html`, content };
}

/* ── §9b the full timeline as one document, on demand ─────────────────────
   Richard 29/11: the page shows nothing heavy on its own; the whole timeline is a button that downloads it.
   · archived days come from R2 (one list per subject says which objects exist; only those are fetched), open days
     from KV; identity, anchors, the chat list and the archive marks are read once for the whole document
   · HARD budget per request (DOWNLOAD_BUDGET, KV + R2 together). Not finished → what was read is kept in R2
     (clientfile/cache/<subject>/<key>.part.json) and the answer is {partial, cursor, progress}; the next request
     with that cursor goes on from there
   · the finished document is kept in R2 (clientfile/cache/<subject>/<key>.json) under a key made of the client, the
     range, the filters, the last archived day and (when the range reaches days that are still open) a 15-minute slot:
     a second download costs the identity reads and one R2 get
   b: { token | phone, from?, to?, only_client?, topic?, cursor?, fresh? } */
export const DOWNLOAD_BUDGET = 4000;
export const CACHE_SLOT_MS = 15 * 60e3;
const cachePrefix = subject => `${ARCHIVE_PREFIX}cache/${subject}/`;
export async function buildDownload(env, b, d = {}, who = {}) {
  const now = d.now ? d.now() : Date.now();
  const budget = makeBudget(Math.max(200, Math.min(DOWNLOAD_BUDGET, Number(b.budget) || DOWNLOAD_BUDGET)));
  const identity = await resolveIdentity(env, b, d, budget);
  if (!identity.token && !identity.phones.length) return { ok: false, error: 'no-client' };
  const subject = identity.token || 'p' + identity.phones[0];
  const today = ilDay(now);
  const from = /^\d{8}$/.test(String(b.from || '')) ? String(b.from) : '', to = /^\d{8}$/.test(String(b.to || '')) && b.to <= today ? String(b.to) : today;
  if (from && from > to) return { ok: false, error: 'bad-range' };
  const topic = TOPICS[b.topic] ? String(b.topic) : '';
  const r2 = env.AUDIT_R2 || null;
  const memo = {};
  if (r2) { const l = await listAll(env, ARCH_MARK, budget, 5); memo.sealed = new Set(l.keys.map(k => k.name.slice(ARCH_MARK.length))); } else memo.sealed = new Set();
  const lastSealed = [...memo.sealed].sort().pop() || '';
  const open = to > addDays(today, -SEAL_AFTER_DAYS) || !memo.sealed.has(to);   /* the range reaches days that can still change */
  const key = (await sha256Hex(canon({ subject, from, to: b.to ? to : 'today:' + today, oc: !!b.only_client, topic, lastSealed, slot: open ? Math.floor(now / CACHE_SLOT_MS) : 0, v: 2 }))).slice(0, 24);
  const docKey = cachePrefix(subject) + key + '.json', partKey = cachePrefix(subject) + key + '.part.json';
  const r2json = async k => { if (!r2 || !budget.take(1)) return null; try { const o = await r2.get(k); return o ? jparse(await o.text()) : null; } catch { return null; } };
  if (!b.fresh && !b.cursor) {
    const hit = await r2json(docKey);
    if (hit && hit.html) return { ok: true, cached: true, identity, doc_id: hit.doc_id, sha256: hit.sha256, filename: hit.filename, count: hit.count, incomplete_days: hit.incomplete_days || [], html: hit.html, made_at: hit.at, ops: budget.used };
  }
  /* go on from where the last request stopped, or start */
  let part = b.cursor && String(b.cursor) === key ? await r2json(partKey) : null;
  if (!part) part = { next: null, started: false, entries: [], incomplete: [], days: 0 };
  const subjects = [identity.token, ...identity.phones.map(p => 'p' + p)].filter(Boolean);
  const sealedIdx = r2 && memo.sealed.size ? await sealedIndex(env, subjects, budget) : null;
  let cursor = part.next, done = part.started && !part.next, guard = 0;
  while (!done && budget.left > 150 && guard++ < 40) {
    const r = await buildTimeline(env, { token: identity.token, phone: identity.phones[0], before: to, cursor, from: from || undefined, days: MAX_DAYS, budget: budget.left, _identity: identity, _all: true, _memo: memo, _sealedIdx: sealedIdx, _whole: !from && !b.to }, d);
    budget.take(Math.min(r.ops || 0, budget.left));
    if (!r.ok) return { ok: false, error: r.error };
    part.entries.push(...r.entries); part.incomplete.push(...r.incomplete_days); part.days += 1; part.started = true;
    cursor = r.cursor; part.next = cursor; done = !cursor;
    part.reached = r.range.from;
  }
  if (!done) {
    /* the budget is spent: keep what was read, say how far it got */
    if (r2 && !d.readonly) await r2.put(partKey, JSON.stringify(part), { httpMetadata: { contentType: 'application/json' } }).catch(() => {});
    return { ok: true, partial: true, cursor: key, identity, progress: { reached: part.reached || to, entries: part.entries.length, resumable: !!r2 && !d.readonly }, ops: budget.used, budget: budget.total };
  }
  const seen = new Set();
  let entries = part.entries.filter(e => (seen.has(e.id) ? false : seen.add(e.id)));
  entries = applyFilters(entries, { only_client: !!b.only_client, topic });
  const incomplete_days = [...new Set(part.incomplete)].sort();
  const noteParts = [from || b.to ? `טווח: ${from ? dayIso(from) : 'מההתחלה'} עד ${dayIso(to)}` : 'כל ההיסטוריה', b.only_client ? 'רק פעולות הלקוח' : '', topic ? 'כל השינויים ב: ' + TOPICS[topic].he : '', incomplete_days.length ? `${incomplete_days.length} ימים לא נקראו במלואם (${dayIso(incomplete_days[0])} עד ${dayIso(incomplete_days[incomplete_days.length - 1])})` : ''].filter(Boolean);
  const doc = await buildExport(identity, entries, { now, internal: true, title: 'ציר הזמן המלא של הלקוח', note: noteParts.join(' · ') });
  if (r2 && !d.readonly) {
    await r2.put(docKey, JSON.stringify({ doc_id: doc.doc_id, sha256: doc.sha256, filename: doc.filename, count: doc.count, incomplete_days, at: new Date(now).toISOString(), by: who.user || who.label || '', html: doc.html }), { httpMetadata: { contentType: 'application/json' }, customMetadata: { sha256: doc.sha256, at: String(now) } }).catch(() => {});
    await r2.delete(partKey).catch(() => {});
    /* yesterday's kept copies of this client are of no use (this is a cache, not the archive) */
    try { const l = await r2.list({ prefix: cachePrefix(subject), limit: 200 }); for (const o of l.objects || []) { const at = Number((o.customMetadata || {}).at) || (o.uploaded ? new Date(o.uploaded).getTime() : now); if (o.key !== docKey && now - at > 864e5) await r2.delete(o.key).catch(() => {}); } } catch {}
  }
  return { ok: true, cached: false, identity, doc_id: doc.doc_id, sha256: doc.sha256, filename: doc.filename, count: doc.count, incomplete_days, html: doc.html, ops: budget.used, budget: budget.total };
}

/* ── §10 the route ───────────────────────────────────────────────────────── */
/* d: { okJson, deny, cors, isAdmin, stream(env, rec), snapshot?, recordingLink?, mediaBase?, mediaFetch?, now? } */
export async function authorize(request, env, body, d) {
  const key = (body && body.admin_key) || request.headers.get('x-admin-key') || '';
  if (!d.isAdmin(env, key)) return { ok: false, status: 403, error: 'bad-admin-key' };
  const user = normEmail(request.headers.get('x-ishur-user') || '');
  if (!user) return { ok: true, user: '', roles: ['admin'], label: 'מפתח מנהל (ללא משתמש)' };
  const roles = await rolesOf(env, user);
  if (!roles.some(r => ALLOWED_ROLES.includes(r))) return { ok: false, status: 403, error: 'role-required', user, roles };
  return { ok: true, user, roles, label: user };
}
async function logAccess(env, d, request, who, op, id, extra = {}) {
  if (!d.stream) return;
  const OP = { head: 'פתח/ה את דף תיק הלקוח', download: 'הוריד/ה את ציר הזמן המלא', timeline: 'הציג/ה את ציר הזמן של הלקוח', export: 'הפיק/ה מסמך תיעוד מתיק הלקוח', media: 'פתח/ה קובץ מתיק הלקוח', archive: 'הריץ/ה את ארכוב תיקי הלקוחות', denied: 'ניסיון גישה לתיק לקוח נדחה' };
  await d.stream(env, { kind: 'admin', area: 'תיק לקוח', action: `📂 ${who.label || who.user || 'לא מזוהה'} · ${OP[op] || op}`, ok: op !== 'denied', review: op === 'denied', token: (id && id.token) || '', phone: '', req: request,
    detail: [id && id.name, extra.detail].filter(Boolean).join(' · ').slice(0, 300), data: { user: who.user || '', roles: who.roles || [], op, ...extra.data } }).catch(() => {});
}

export async function handleClientFile(request, env, origin, d) {
  let b = {};
  if (request.method !== 'POST') return d.deny(405, 'post-only', origin);   /* a client's token or phone never rides in a URL of the API */
  try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (d.mediaBase === undefined) { try { d = { ...d, mediaBase: new URL(request.url).origin }; } catch {} }
  const who = await authorize(request, env, b, d);
  if (!who.ok) { if (who.user) await logAccess(env, d, request, who, 'denied', { token: TOKEN_RE.test(String(b.token || '')) ? b.token : '' }, { detail: who.error }); return d.deny(who.status, who.error, origin); }
  if (!env.RATE) return d.deny(503, 'no-store', origin);
  const op = ['timeline', 'export', 'media', 'archive', 'head', 'download'].includes(b.op) ? b.op : 'timeline';
  const now = d.now ? d.now() : Date.now();

  if (op === 'archive') {
    if (!who.roles.includes('admin')) return d.deny(403, 'admin-only', origin);
    const r = await archiveTick(env, d, { maxDays: Math.max(1, Math.min(6, Number(b.days) || 2)) });
    await logAccess(env, d, request, who, 'archive', null, { detail: `${r.days.length} ימים`, data: { days: r.days.map(x => x.day) } });
    return d.okJson(r, origin);
  }
  if (!TOKEN_RE.test(String(b.token || '')) && !normPhone(b.phone || '')) return d.deny(400, 'token-or-phone', origin);

  if (op === 'head') {
    const h = await readHead(env, b, d);
    if (!h.ok) return d.deny(404, h.error, origin);
    await logAccess(env, d, request, who, 'head', h.identity);
    return d.okJson({ ...h, viewer: { user: who.user, roles: who.roles } }, origin);
  }
  if (op === 'download') {
    const r = await buildDownload(env, b, d, who);
    if (!r.ok) return d.deny(r.error === 'bad-range' ? 400 : 404, r.error, origin);
    await logAccess(env, d, request, who, 'download', r.identity, { detail: r.partial ? 'חלקי, ממשיך' : `${r.doc_id} · ${r.count} רשומות${r.cached ? ' · מהעותק השמור' : ''}`, data: { doc_id: r.doc_id || '', sha256: r.sha256 || '', count: r.count || 0, cached: !!r.cached, partial: !!r.partial, cont: !!b.cursor, from: b.from || '', to: b.to || '', only_client: !!b.only_client, topic: b.topic || '' } });
    const { identity, ...rest } = r;
    return d.okJson(rest, origin);
  }
  if (op === 'media') {
    const id = await resolveIdentity(env, b, { ...d, snapshot: null }, makeBudget(20));
    let out = null;
    if (/^\d{6,40}$/.test(String(b.media_id || ''))) out = await mediaLink(env, String(b.media_id), d.mediaBase || '', now);
    else if (/^[A-Za-z0-9_]{8,80}$/.test(String(b.call_id || '')) && d.recordingLink) out = { url: await d.recordingLink(env, String(b.call_id), MEDIA_LINK_MIN / 1440), expires: new Date(now + MEDIA_LINK_MIN * 60e3).toISOString() };
    if (!out) return d.deny(400, 'bad-id', origin);
    await logAccess(env, d, request, who, 'media', id, { data: { media_id: String(b.media_id || ''), call_id: String(b.call_id || '') } });
    return d.okJson({ ok: true, ...out }, origin);
  }

  if (op === 'export') {
    /* the days the chosen entries live in are read again here: the document is made from the store, not from what the page holds */
    const ids = Array.isArray(b.ids) ? b.ids.map(String).slice(0, 2000) : [];
    const tsOf = s => Number((/^[a-z](\d{12,14})_/.exec(s) || [])[1]) || 0;
    let from = /^\d{8}$/.test(String(b.from || '')) ? b.from : '', to = /^\d{8}$/.test(String(b.to || '')) ? b.to : '';
    if (ids.length) { const ts = ids.map(tsOf).filter(Boolean); if (!ts.length) return d.deny(400, 'bad-ids', origin); from = ilDay(Math.min(...ts)); to = ilDay(Math.max(...ts)); }
    if (!from || !to || from > to) return d.deny(400, 'bad-range', origin);
    const all = []; let identity = null, cursor = null, before = to, guard = 0, partial = false;
    do {
      const r = await buildTimeline(env, { token: b.token, phone: b.phone, before, cursor, from, days: MAX_DAYS, budget: MAX_BUDGET, _identity: identity, _all: true }, d);
      if (!r.ok) return d.deny(404, r.error, origin);
      identity = r.identity; all.push(...r.entries); cursor = r.cursor; if (r.incomplete_days.length) partial = true;
    } while (cursor && ++guard < 12);
    if (cursor) partial = true;   /* the range was not read to its end: the answer says so */
    const want = new Set(ids);
    let chosen = ids.length ? all.filter(e => want.has(e.id)) : applyFilters(all, b.preset === 'changes' ? { disputes: true } : { kinds: b.kinds, actor: b.actor, only_client: b.only_client, disputes: b.disputes, q: b.q });
    /* the team's working records (notes, tasks, back-office actions, lead history) stay inside, whatever was ticked */
    const internal = chosen.filter(e => INTERNAL_KINDS.has(e.kind)).length;
    chosen = chosen.filter(e => !INTERNAL_KINDS.has(e.kind));
    const seen = new Set(); chosen = chosen.filter(e => (seen.has(e.id) ? false : seen.add(e.id)));
    const doc = await buildExport(identity, chosen, { now });
    const missing = ids.filter(i => !seen.has(i) && !all.some(e => e.id === i));
    if (env.AUDIT_R2 && !d.readonly) await env.AUDIT_R2.put(`${ARCHIVE_PREFIX}exports/${identity.token || 'p' + identity.phones[0]}/${doc.doc_id}.json`, JSON.stringify({ doc_id: doc.doc_id, sha256: doc.sha256, at: new Date(now).toISOString(), by: who.user || who.label, ids: chosen.map(e => e.id), content: doc.content }), { httpMetadata: { contentType: 'application/json' }, customMetadata: { sha256: doc.sha256, by: String(who.user || '') } }).catch(() => {});
    await logAccess(env, d, request, who, 'export', identity, { detail: `${doc.doc_id} · ${doc.count} רשומות`, data: { doc_id: doc.doc_id, sha256: doc.sha256, count: doc.count } });
    return d.okJson({ ok: true, doc_id: doc.doc_id, sha256: doc.sha256, filename: doc.filename, count: doc.count, missing, internal_left_out: internal, partial, html: doc.html }, origin);
  }

  const r = await buildTimeline(env, b, d);
  if (!r.ok) return d.deny(404, r.error, origin);
  /* every window that is read is written down. The later windows of one reading are marked (cont), so the file shows
     the reading as one line; the audit log has them all. */
  await logAccess(env, d, request, who, 'timeline', r.identity, { detail: [b.cursor ? 'המשך קריאה' : '', b.q ? 'חיפוש' : '', b.only_client ? 'רק פעולות הלקוח' : '', b.disputes ? 'רלוונטי למחלוקת' : ''].filter(Boolean).join(' · '), data: { range: r.range, cont: !!b.cursor } });
  return d.okJson({ ...r, viewer: { user: who.user, roles: who.roles } }, origin);
}

/* ── §11 the archive (cron) ──────────────────────────────────────────────── */
/* One finished day → R2, written once:
     clientfile/<token>/<YYYY-MM>/<DD>.json      the client's audit records of that day ({v, subject, day, records[], sha256})
     clientfile/p<phone>/<YYYY-MM>/<DD>.json     records that carry the client's phone and no event (chat lines, payment, lead history)
     clientfile/_day/<YYYY-MM>/<DD>.json         { counts: {tok8: {kind: n}}, acts: [team actions with an event], app: [app sessions] }
     clientfile/media/<meta media id>            the bytes of a chat attachment on Noa's line
   then KV cfarch:<day>. Sends and calls to the guests are counted, not copied: the guests' own threads have no expiry.
   A day whose read was cut is not marked and is tried again on the next run. Nothing is ever rewritten or deleted here. */
export async function archiveDay(env, day, d = {}) {
  /* one cap for the whole run (archiveTick passes it): KV, R2 and Meta calls all count. The Worker allows 50,000
     subrequests per invocation and the morning cron has other jobs in it (wrangler.toml, the 04/11 incident). */
  const budget = d.budget || makeBudget(Number(d.archiveBudget) || ARCHIVE_RUN_CAP);
  const out = { day, ok: false, subjects: 0, records: 0, media: 0 };
  if (!env.AUDIT_R2 || !env.RATE) return { ...out, error: 'no-bucket' };
  const l = await listAll(env, `stream:${day}:`, budget, 60);
  if (!l.complete) return { ...out, error: 'list-cut' };
  const clients = new Set(d.clientPhones || []);
  const counts = {}, names = [];
  for (const k of l.keys) {
    const m = k.metadata;
    if (!m || typeof m !== 'object') { names.push(k.name); continue; }
    if (SKIP_KINDS.has(m.k)) continue;
    const mineP = m.p && clients.has(normPhone(m.p));
    if (m.t && BULK.has(m.k) && !mineP) { (counts[m.t] = counts[m.t] || {})[m.k] = (counts[m.t][m.k] || 0) + 1; continue; }
    if (!m.t && !m.p) continue;
    names.push(k.name);
  }
  const g = await getMany(env, names, budget);
  if (!g.complete) return { ...out, error: 'read-cut' };
  const bySubject = new Map(), linePhones = new Set();
  const add = (s, r) => { if (!bySubject.has(s)) bySubject.set(s, []); bySubject.get(s).push(r); };
  for (const [name, v] of g.rows) {
    const r = jparse(v); if (!r || SKIP_KINDS.has(r.kind)) continue;
    if (!r.ts) r.ts = keyTs(name);
    if (!r.id) { const p = name.split(':'); r.id = `${p[1]}-${p[2]}-${p[3]}`; }
    const ph = normPhone(r.phone), tok = TOKEN_RE.test(String(r.token || '')) ? r.token : '';
    const guestLine = r.area === 'שיר' && !clients.has(ph);
    if (tok && !(BULK.has(r.kind) && !clients.has(ph))) add(tok, r);
    else if (tok) { (counts[tok.slice(0, 8)] = counts[tok.slice(0, 8)] || {})[r.kind] = (counts[tok.slice(0, 8)][r.kind] || 0) + 1; }
    /* by phone: only a paying client's phone (client:<phone>). A lead who never bought is not copied for seven years. */
    if (ph && !guestLine && clients.has(ph)) { add('p' + ph, r); if (r.kind === 'wa_in' || r.kind === 'wa_out') linePhones.add(ph); }
    if (r.data && TOKEN_RE.test(String(r.data.ref_token || ''))) add(r.data.ref_token, r);
    if (r.kind === 'call' && r.data && r.data.from && clients.has(normPhone(r.data.from)) && normPhone(r.data.from) !== ph) add('p' + normPhone(r.data.from), r);
  }
  for (const [s, recs] of bySubject) {
    recs.sort((a, b) => a.ts - b.ts);
    const key = archiveKey(s, day);
    if (!budget.take(2)) return { ...out, error: 'run-cap' };
    if (await env.AUDIT_R2.head(key).catch(() => null)) continue;
    const body = { v: 1, subject: s, day, sealed_at: new Date(d.now ? d.now() : Date.now()).toISOString(), count: recs.length, sha256: await sha256Hex(canon(recs)), records: recs };
    await env.AUDIT_R2.put(key, JSON.stringify(body), { httpMetadata: { contentType: 'application/json' }, customMetadata: { sha256: body.sha256, count: String(recs.length) } });
    out.subjects++; out.records += recs.length;
  }
  /* the day's shared object: guest-side counts, team actions that name an event, app sessions */
  const acts = [];
  const al = await listAll(env, `act:${dayIso(day)}:`, budget, 10);
  for (const k of al.keys) { const m = k.metadata || {}; if (m.t) acts.push({ ts: keyTs(k.name), u: m.u || '', a: m.a || '', p: m.p || '', t: m.t }); }
  const app = [];
  const ap = await listAll(env, `appev:${day}:`, budget, 10);
  const ag = await getMany(env, ap.keys.map(k => k.name), budget);
  for (const [, v] of ag.rows) { const r = jparse(v); if (r) app.push(r); }
  if (!al.complete || !ap.complete || !ag.complete) return { ...out, error: 'day-object-cut' };
  if (!budget.take(2)) return { ...out, error: 'run-cap' };
  if (!(await env.AUDIT_R2.head(dayObjectKey(day)).catch(() => null))) await env.AUDIT_R2.put(dayObjectKey(day), JSON.stringify({ v: 1, day, counts, acts, app }), { httpMetadata: { contentType: 'application/json' } });
  /* the attachments of that day on Noa's line, while Meta still serves them */
  if (d.mediaFetch) {
    const lo = Date.parse(dayIso(day) + 'T00:00:00Z') - 4 * 3600e3, hi = lo + 30 * 3600e3;
    let left = Number(d.mediaPerDay) || 40;
    for (const ph of linePhones) {
      if (left <= 0) break;
      /* keys are log:<phone>:<13-digit ms>: the first 5 digits narrow the list to about a day */
      const prefixes = [...new Set([String(lo).slice(0, 5), String(hi).slice(0, 5)])];
      for (const px of prefixes) {
        const kl = await listAll(env, `log:${ph}:${px}`, budget, 3);
        const rows = await getMany(env, kl.keys.filter(k => { const t = keyTs(k.name); return t >= lo && t < hi; }).map(k => k.name), budget);
        for (const [, v] of rows.rows) {
          const m = jparse(v); const mid = m && m.media && m.media.id ? String(m.media.id) : '';
          if (!mid || (m.ch && m.ch !== 'client') || left <= 0) continue;
          if (!budget.take(5)) { left = 0; continue; }   /* head + two Meta calls + put */
          if (await env.AUDIT_R2.head(mediaKey(mid)).catch(() => null)) continue;
          const f = await d.mediaFetch(env, mid).catch(() => null);
          if (f && f.buf && await keepMedia(env, mid, f.buf, { mime: f.mime || m.media.mime, name: m.media.name, at: m.at, subject: 'p' + ph })) { out.media++; left--; }
        }
      }
    }
  }
  await env.RATE.put(ARCH_MARK + day, JSON.stringify({ at: new Date(d.now ? d.now() : Date.now()).toISOString(), subjects: out.subjects, records: out.records, media: out.media }));
  out.ok = true; out.ops = budget.used;
  return out;
}

/* the cron: the oldest finished days that are not in R2 yet, a few per run. d: { mediaFetch?, now?, start? } */
export async function archiveTick(env, d = {}, { maxDays = 2 } = {}) {
  const res = { ok: true, days: [], pending: 0 };
  if (!env.AUDIT_R2 || !env.RATE) return { ok: false, error: 'no-bucket', days: [], pending: 0 };
  const now = d.now ? d.now() : Date.now();
  const last = addDays(ilDay(now), -SEAL_AFTER_DAYS);
  const b = makeBudget(200);
  const marks = new Set((await listAll(env, ARCH_MARK, b, 5)).keys.map(k => k.name.slice(ARCH_MARK.length)));
  /* never older than the stream itself: 400 days back at most */
  let day = d.start || AUDIT_START; const oldest = addDays(ilDay(now), -399); if (day < oldest) day = oldest;
  const todo = []; for (; day <= last; day = addDays(day, 1)) if (!marks.has(day)) todo.push(day);
  if (!todo.length) return res;
  /* the paying clients' phones (client:<phone>, list only): their records are kept whole even when they carry an event */
  const cl = await listAll(env, 'client:', makeBudget(40), 40);
  const clientPhones = cl.keys.map(k => normPhone(k.name.slice(7))).filter(Boolean);
  const cap = makeBudget(Number(d.runCap) || ARCHIVE_RUN_CAP);
  for (const dd of todo.slice(0, maxDays)) {
    if (cap.left < 2500) break;   /* not enough left for a day: it waits for the next run */
    let r; try { r = await archiveDay(env, dd, { ...d, clientPhones, budget: cap }); } catch (e) { r = { day: dd, ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    res.days.push(r);
    if (!r.ok) break;   /* a day that was cut is tried again next time, before the days after it */
  }
  res.ops = cap.used;
  res.pending = todo.length - res.days.filter(x => x.ok).length;
  return res;
}
